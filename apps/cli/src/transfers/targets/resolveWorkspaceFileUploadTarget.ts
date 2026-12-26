import type { FilesystemEffectFailureDetailsV1 } from '@happier-dev/protocol/actions/filesystemActionFamily';
import { configuration } from '@/configuration';
import { validatePath } from '@/rpc/handlers/pathSecurity';
import {
    OS_USER_FILESYSTEM_ACCESS_POLICY,
    type FilesystemAccessPolicy,
} from '@/rpc/handlers/fileSystem/accessPolicy/filesystemAccessPolicy';

import {
    isServerRoutedTransferOverSizeLimit,
    SERVER_ROUTED_FILE_TRANSFER_SIZE_LIMIT_ERROR,
} from '../policy/serverRoutedTransferPolicy';
import {
    finalizeWorkspaceFileUpload,
    type WorkspaceFileFinalizeOperations,
} from './finalizeWorkspaceFileUpload';
import type { UploadTransferTarget } from '@happier-dev/transfers/node';
import { currentWorkspaceSource, runWithWorkspaceSource } from '@/workspaces/source/workspaceSource';

export type WorkspaceFileUploadTarget = UploadTransferTarget & Readonly<{
    destPath: string;
}>;

export type WorkspaceFinalizeFileOperationsFactory = (input: Readonly<{
    uploadId: string;
    tempPath: string;
    destPath: string;
    overwrite: boolean;
}>) => WorkspaceFileFinalizeOperations | null;

type WorkspaceFileUploadTargetResult =
    | Readonly<{ success: true; target: WorkspaceFileUploadTarget }>
    | WorkspaceFileUploadTargetFailure;

export type WorkspaceFileUploadTargetFailure = Readonly<{
    success: false;
    error: string;
    errorCode?: string;
    details?: FilesystemEffectFailureDetailsV1;
}>;

function normalizeSizeBytes(value: unknown): number | null {
    const raw = typeof value === 'number' ? value : Number(value);
    if (!Number.isFinite(raw)) return null;
    const sizeBytes = Math.floor(raw);
    if (sizeBytes < 0) return null;
    return sizeBytes;
}

export function resolveWorkspaceFileUploadTarget(input: Readonly<{
    workingDirectory: string;
    path: unknown;
    sizeBytes: unknown;
    overwrite: unknown;
    expectedHash?: unknown;
    accessPolicy?: FilesystemAccessPolicy;
    additionalAllowedWriteDirs?: readonly string[];
    sessionRpcTransferMaxBytes?: number | null;
    finalizeFileOperations?: WorkspaceFinalizeFileOperationsFactory;
}>): WorkspaceFileUploadTargetResult {
    const path = typeof input.path === 'string' ? input.path : '';
    const sizeBytes = normalizeSizeBytes(input.sizeBytes);
    const expectedHash = input.expectedHash === null ? null
        : typeof input.expectedHash === 'string' ? input.expectedHash : undefined;
    const overwrite = expectedHash === null ? false : typeof expectedHash === 'string' || Boolean(input.overwrite);

    if (!path) {
        return { success: false, error: 'Missing path' };
    }
    if (sizeBytes === null) {
        return { success: false, error: 'Invalid sizeBytes' };
    }
    const serverRoutedMaxBytes = input.sessionRpcTransferMaxBytes;
    if (serverRoutedMaxBytes != null && isServerRoutedTransferOverSizeLimit(sizeBytes, serverRoutedMaxBytes)) {
        return { success: false, error: SERVER_ROUTED_FILE_TRANSFER_SIZE_LIMIT_ERROR, errorCode: 'request_too_large',
            details: { reason: 'upload_size_limit', maxBytes: serverRoutedMaxBytes } };
    }
    const machineMaxBytes = configuration.filesUploadMaxFileBytes;
    if (sizeBytes > machineMaxBytes) {
        return { success: false, error: 'File exceeds upload size limit', errorCode: 'request_too_large',
            details: { reason: 'upload_size_limit', maxBytes: machineMaxBytes } };
    }

    const validation = validatePath(
        path,
        input.workingDirectory,
        input.additionalAllowedWriteDirs,
        input.accessPolicy ?? OS_USER_FILESYSTEM_ACCESS_POLICY,
    );
    if (!validation.valid || !validation.resolvedPath) {
        return { success: false, error: validation.error ?? 'Access denied' };
    }
    const destPath = validation.resolvedPath;
    // Finalize is a later phase; it publishes into the source admitted at init.
    const source = currentWorkspaceSource();

    return {
        success: true,
        target: {
            destPath,
            destDisplayPath: path,
            expectedSizeBytes: sizeBytes,
            overwrite,
            finalizeUpload: async ({ uploadId, tempPath, sizeBytes: finalizedSizeBytes, sha256 }) =>
                await runWithWorkspaceSource(source, () => finalizeWorkspaceFileUpload({
                    tempPath,
                    destPath,
                    destDisplayPath: path,
                    overwrite,
                    expectedHash,
                    sha256,
                    sizeBytes: finalizedSizeBytes,
                    fileOperations: input.finalizeFileOperations?.({
                        uploadId,
                        tempPath,
                        destPath,
                        overwrite,
                    }) ?? null,
                })),
        },
    };
}
