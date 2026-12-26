import { createHash } from 'node:crypto';
import { createInterface } from 'node:readline';
import type { Readable, Writable } from 'node:stream';
import { z } from 'zod/mini';
import { FilesystemEffectFailureDetailsV1Schema, FilesystemEntryTreeDescriptorSchema } from '@happier-dev/protocol/actions/filesystemActionFamily';

import type { DirectTransferImportSessionManager } from '@/machines/transfer/directTransferImportSession';
import type { TransferPayloadSource } from '@/machines/transfer/transferPayloadSource';
import type { FiniteCarrierAdmission } from '@happier-dev/transfers';
import type { NativeTransferSessionOwner } from '@happier-dev/transfers/node';
import { createFiniteUploadSender } from '@happier-dev/transfers/node';
import type { FilesystemEffectConfiguration } from './filesystemEffectOperation';
import type { createWorkspaceEntryExportSource } from '@/machines/transfer/prepareWorkspaceFileExport';
import type { createFilesystemEffectEntryOwner } from './filesystemEffectEntries';
import { restorePluginCodeFailure } from '@/plugins/runtime/moduleFailure';
import { DeploymentRestoreCompletedUploadSchema } from '@/transfers/targets/deploymentRestoreUpload';
import { DirectoryPreflightRefusalSchema, recordDirectoryPreflightRefusal,
  type DirectoryPreflightRefusal } from '@/session/creation/directoryPreflightDiagnostic';
import type { WorktreeCheckout } from './worktreeCheckout';
import { readInlineFilesystemWriteLimit } from './writeFileForRpc';

export type FilesystemEffectChannel = Readonly<{
  privateUploadAdmission?: FiniteCarrierAdmission;
  request: (request: unknown) => Promise<unknown>;
  dispose: () => Promise<void>;
}>;

const failure = (code = 'filesystem_identity_custody_unavailable') => restorePluginCodeFailure(code) ?? Object.assign(
  new Error('Native filesystem operation is unavailable'), { code });
const envelopeSchema = z.discriminatedUnion('ok', [
  z.strictObject({ ok: z.literal(true), value: z.unknown(), directoryPreflightRefusal: z.optional(z.unknown()) }),
  z.strictObject({ ok: z.literal(false), code: z.string() }),
]);

/** Serialized requests on the SAME supervised native operation. The caller
 * supplies its real pipes and physical-settlement cleanup; this is not a spawn,
 * admission, retry, timeout or identity owner. */
export function createFilesystemEffectChannel(input: Readonly<{
  output: Readable; input: Writable; signal?: AbortSignal; dispose: () => Promise<void>;
  privateUploadAdmission?: FiniteCarrierAdmission;
  onDirectoryPreflightRefused?: (diagnostic: DirectoryPreflightRefusal) => void;
}>): FilesystemEffectChannel {
  const lines = createInterface({ input: input.output, crlfDelay: Infinity });
  let pending: Readonly<{ resolve(value: unknown): void; reject(error: unknown): void }> | undefined;
  let terminal: unknown;
  let tail = Promise.resolve();
  let disposal: Promise<void> | undefined;
  const fail = (error: unknown) => {
    terminal ??= error;
    pending?.reject(terminal);
    pending = undefined;
  };
  lines.on('line', line => {
    if (!pending) { fail(failure()); return; }
    const response = pending;
    pending = undefined;
    try {
      const envelope = envelopeSchema.parse(JSON.parse(line));
      if (envelope.ok) {
        if (envelope.directoryPreflightRefusal !== undefined) {
          const diagnostic = DirectoryPreflightRefusalSchema.safeParse(envelope.directoryPreflightRefusal);
          if (diagnostic.success) {
            try { (input.onDirectoryPreflightRefused ?? recordDirectoryPreflightRefusal)(diagnostic.data); }
            catch { /* A diagnostic sink cannot change the operation result. */ }
          }
        }
        response.resolve(envelope.value);
      }
      else response.reject(failure(envelope.code));
    } catch { response.reject(failure()); fail(failure()); }
  });
  lines.once('close', () => { fail(failure()); });
  const abort = () => { fail(input.signal?.reason ?? failure('cancelled')); };
  input.signal?.addEventListener('abort', abort, { once: true });
  input.output.on('error', fail);
  input.input.on('error', fail);
  return {
    privateUploadAdmission: input.privateUploadAdmission,
    request(request) {
      const result = tail.then(async () => {
        input.signal?.throwIfAborted();
        if (terminal) throw terminal;
        return await new Promise<unknown>((resolve, reject) => {
          pending = { resolve, reject };
          input.input.write(`${JSON.stringify(request)}\n`, error => { if (error) fail(error); });
        });
      });
      tail = result.then(() => undefined, () => undefined);
      return result;
    },
    dispose() {
      disposal ??= (async () => {
        fail(failure());
        input.signal?.removeEventListener('abort', abort);
        let pipeFailure: unknown;
        try { lines.close(); input.input.end(); } catch (error) { pipeFailure = error; }
        try { await input.dispose(); if (pipeFailure !== undefined) throw pipeFailure; }
        finally { input.output.removeListener('error', fail); input.input.removeListener('error', fail); }
      })();
      return disposal;
    },
  };
}

const initializeResponseSchema = z.strictObject({ ready: z.literal(true) });

export async function initializeFilesystemEffectChannel(channel: FilesystemEffectChannel,
  configuration: FilesystemEffectConfiguration): Promise<void> {
  initializeResponseSchema.parse(await channel.request({ kind: 'initialize', ...configuration }));
}

const successSchema = z.strictObject({ success: z.literal(true) });
const rejectedSchema = z.object({ success: z.literal(false), error: z.string(), errorCode: z.optional(z.string()) });
const uploadOpenSchema = z.union([z.extend(rejectedSchema, { details: z.optional(FilesystemEffectFailureDetailsV1Schema) }), z.strictObject({ success: z.literal(true), response: z.strictObject({
  uploadId: z.string(), destDisplayPath: z.string(), expectedSizeBytes: z.number(), chunkSizeBytes: z.number(),
  recipientPublicKeyBase64: z.string(), expiresAt: z.number(),
}) })]);
const uploadChunkResponseSchema = z.strictObject({
  response: z.union([successSchema, rejectedSchema]),
  expiresAt: z.nullable(z.number()),
});
const uploadAbortResponseSchema = z.strictObject({ aborted: z.boolean() });
const stageIdResponseSchema = z.strictObject({ stageId: z.string() });
const worktreeOpenResponseSchema = z.boolean();
const worktreeReadFilesResponseSchema = z.array(z.nullable(z.string()));
const worktreeReadFileRangeResponseSchema = z.nullable(z.strictObject({ sizeBytes: z.number(), contentBase64: z.string() }));
const worktreeListDirectoryResponseSchema = z.nullable(
  z.array(z.strictObject({ name: z.string(), kind: z.enum(['file', 'directory']) })),
);
const worktreeReplaceFileResponseSchema = z.discriminatedUnion('success', [
  z.strictObject({ success: z.literal(true), hash: z.string() }),
  z.strictObject({ success: z.literal(false), errorCode: z.string(), error: z.string() }),
]);
const chunkContentBase64Schema = z.strictObject({ contentBase64: z.string() });
const uploadFinalizeSchema = z.union([z.object({ success: z.literal(false), error: z.string(), errorCode: z.optional(z.string()),
  keepSession: z.optional(z.boolean()), expiresAt: z.optional(z.number()) }),
z.strictObject({ success: z.literal(true), sha256: z.string(), finalized: z.strictObject({
  success: z.literal(true), path: z.string(), sizeBytes: z.number(), result: z.optional(z.unknown()),
}) })]);

export type NativeFilesystemImport = Pick<DirectTransferImportSessionManager,
  'openTrustedImportSession' | 'finalizeImportTransferSession' | 'abortImportTransferSession'> & Readonly<{
    writeImportTransferChunk: (input: Parameters<DirectTransferImportSessionManager['writeImportTransferChunk']>[0]) => Promise<
      Awaited<ReturnType<DirectTransferImportSessionManager['writeImportTransferChunk']>> & Readonly<{ expiresAt?: number }>>;
  }>;

/** Existing mounted import owner keeps its HTTP token, settlement and scope.
 * Its byte and commit callbacks call this exact retained native process. */
export function createFilesystemEffectImportAdapter(channel: FilesystemEffectChannel, stageId?: string): NativeFilesystemImport {
  return {
    async openTrustedImportSession(input, _scope, _stagingDirectory, finite) {
      return uploadOpenSchema.parse(await channel.request({ kind: 'upload.open', input,
        ...(stageId ? { stageId } : {}), ...(finite !== undefined ? { finite } : {}) }));
    },
    async writeImportTransferChunk(input) {
      const result = uploadChunkResponseSchema.parse(await channel.request({ kind: 'upload.chunk', ...input }));
      return { ...result.response, ...(result.expiresAt === null ? {} : { expiresAt: result.expiresAt }) };
    },
    async finalizeImportTransferSession(input) {
      return uploadFinalizeSchema.parse(await channel.request({ kind: 'upload.finalize', ...input, ...(stageId ? { stageId } : {}) }));
    },
    async abortImportTransferSession(input) {
      const response = await channel.request({ kind: 'upload.abort', ...input });
      if (response !== undefined) return uploadAbortResponseSchema.parse(response);
      return undefined;
    },
  };
}

/** Session media bytes the parent already holds, persisted by the member's own media owner.
 * The bytes cross through the existing upload staging into the operation's private custody. */
export async function persistFilesystemEffectSessionMedia(channel: FilesystemEffectChannel, input: Readonly<{
  bytes: Buffer;
  media: Readonly<{ sessionId: string; messageLocalId: string; role: 'input' | 'output';
    category: 'attachment' | 'generated' | 'tool-artifact'; origin: Readonly<Record<string, unknown>> & Readonly<{ source: string }>;
    mimeType: string; fileNameHint?: string; suggestedName?: string; createdAtMs?: number }>;
}>): Promise<unknown> {
  const stage = await stageFilesystemEffectBytes(channel, input.bytes, 'session_media_stage_failed');
  return await channel.request({ kind: 'session.media.persist', stageId: stage.stageId, uploadId: stage.uploadId, input: input.media });
}

async function stageFilesystemEffectBytes(channel: FilesystemEffectChannel, bytes: Uint8Array, fallbackCode: string) {
  const admission = channel.privateUploadAdmission;
  if (!admission) throw failure();
  const { stageId } = stageIdResponseSchema.parse(await channel.request({ kind: 'upload.prepareStage' }));
  const uploads = createFilesystemEffectImportAdapter(channel, stageId);
  const rejected = (result: Readonly<{ error: string; errorCode?: string }>) =>
    Object.assign(new Error(result.error), { code: result.errorCode ?? fallbackCode });
  // The stage lives as long as this operation's process: its disposal removes the staged payload.
  const opened = await uploads.openTrustedImportSession({ t: 'session_file_upload_v1', workingDirectory: '/', path: 'payload',
    sizeBytes: bytes.byteLength, overwrite: false, sha256: createHash('sha256').update(bytes).digest('hex') });
  if (!opened.success) throw rejected(opened);
  const { uploadId, chunkSizeBytes } = opened.response;
  const sender = createFiniteUploadSender(opened.response, admission);
  for (let offset = 0, index = 0; offset < bytes.byteLength; offset += chunkSizeBytes, index += 1) {
    const sealed = await sender.prepareChunk(index, bytes.subarray(offset, offset + chunkSizeBytes));
    const written = await uploads.writeImportTransferChunk({ uploadId, index, admission, ...sealed });
    if (!written.success) throw rejected(written);
  }
  const finalized = await uploads.finalizeImportTransferSession({ uploadId, admission, ...await sender.prepareFinalize() });
  if (!finalized.success) throw rejected(finalized);
  return { stageId, uploadId, sha256: finalized.sha256 };
}

export async function openFilesystemEffectWorktreeCheckout(channel: FilesystemEffectChannel, rootPath: string): Promise<Required<WorktreeCheckout> | undefined> {
  const opened = worktreeOpenResponseSchema.parse(await channel.request({ kind: 'worktree.open', rootPath }));
  if (!opened) return undefined;
  return {
    async readFiles(paths) {
      const entries = worktreeReadFilesResponseSchema.parse(await channel.request({ kind: 'worktree.readFiles', paths }));
      return entries.map(value => value === null ? undefined : Buffer.from(value, 'base64'));
    },
    async readFileRange(input) {
      const range = worktreeReadFileRangeResponseSchema.parse(await channel.request({ kind: 'worktree.readFileRange', ...input }));
      return range ? { sizeBytes: range.sizeBytes, bytes: Buffer.from(range.contentBase64, 'base64') } : undefined;
    },
    async listDirectory(path) {
      const entries = worktreeListDirectoryResponseSchema.parse(await channel.request({ kind: 'worktree.listDirectory', path }));
      return entries ?? undefined;
    },
    async replaceFile({ bytes, ...input }) {
      const source = bytes.byteLength > readInlineFilesystemWriteLimit()
        ? { kind: 'staged' as const, ...await stageFilesystemEffectBytes(channel, bytes, 'file_replace_failed') }
        : { kind: 'bytes' as const, contentBase64: Buffer.from(bytes).toString('base64') };
      return worktreeReplaceFileResponseSchema.parse(await channel.request({ kind: 'worktree.replaceFile', ...input, source }));
    },
  };
}

export type NativeFilesystemPayloadSource = Extract<TransferPayloadSource, { kind: 'native' }> & Readonly<{ name: string; dispose: () => Promise<void> }>;

const sourceDescriptorSchema = z.strictObject({ sourceId: z.string(), name: z.string(),
  sizeBytes: z.number().check(z.int(), z.nonnegative()), manifestHash: z.string() });
const downloadOpenResponseSchema = z.union([rejectedSchema, z.strictObject({ success: z.literal(true), sourceId: z.string(), name: z.string(),
  sizeBytes: z.number().check(z.int(), z.nonnegative()), manifestHash: z.string() })]);
const entryExportResponseSchema = z.extend(sourceDescriptorSchema, { entryTree: FilesystemEntryTreeDescriptorSchema });
const entryApplyResponseSchema = z.union([
  z.strictObject({ status: z.enum(['installed', 'restored']) }),
  z.strictObject({ status: z.literal('recovery_needed'), recoveryPath: z.string() }),
]);
const rpcInvokeResponseSchema = z.strictObject({
  response: z.unknown(),
  expiresAt: z.optional(z.number()),
  completedUpload: z.optional(DeploymentRestoreCompletedUploadSchema),
});
const rpcDescribeDownloadResponseSchema = z.strictObject({
  nextIndex: z.number().check(z.int(), z.nonnegative()),
  sizeBytes: z.number().check(z.int(), z.nonnegative()),
  recipientPublicKeyBase64: z.optional(z.string()),
  manifestHash: z.optional(z.string()),
});
function nativePayloadSource(channel: FilesystemEffectChannel, response: z.infer<typeof sourceDescriptorSchema>): NativeFilesystemPayloadSource {
  let closed = false;
  return {
    kind: 'native', sizeBytes: response.sizeBytes, name: response.name, manifestHash: response.manifestHash,
    async readChunk({ offset, length }) {
      if (closed) throw failure();
      const chunk = chunkContentBase64Schema.parse(
        await channel.request({ kind: 'download.read', sourceId: response.sourceId, offset, length }),
      );
      return Buffer.from(chunk.contentBase64, 'base64');
    },
    async dispose() {
      if (closed) return;
      closed = true;
      successSchema.parse(await channel.request({ kind: 'download.close', sourceId: response.sourceId }));
    },
  };
}

export async function openFilesystemEffectDownload(channel: FilesystemEffectChannel,
  request: Readonly<{ path: string; asZip: boolean }>): Promise<NativeFilesystemPayloadSource> {
  const response = downloadOpenResponseSchema.parse(await channel.request({ kind: 'download.open', ...request }));
  if (!response.success) throw Object.assign(new Error(response.error), { code: response.errorCode ?? 'filesystem_transfer_failed' });
  return nativePayloadSource(channel, response);
}

export async function openFilesystemEffectEntryExport(channel: FilesystemEffectChannel,
  input: Readonly<{ rootPath: string; path: string; operationId: string }>): ReturnType<typeof createWorkspaceEntryExportSource> {
  const response = entryExportResponseSchema.parse(await channel.request({ kind: 'entry.export', input }));
  const allowed = new Set(response.entryTree.blobs.map(blob => blob.transferId));
  return { payloadSource: nativePayloadSource(channel, response), name: response.name,
    sizeBytes: response.sizeBytes, manifestHash: response.manifestHash, entryTree: response.entryTree,
    onDemandScope: {
      allowTransferId: transferId => allowed.has(transferId), maxResolvedTransfers: allowed.size,
      resolvePayloadSourceOnOpen: async ({ transferId }) => {
        if (!allowed.has(transferId)) throw failure('access_denied');
        const payload = sourceDescriptorSchema.parse(await channel.request({ kind: 'entry.resolve', sourceId: response.sourceId, transferId }));
        return nativePayloadSource(channel, payload);
      },
    } };
}

export type NativeFilesystemEntryDestination = Readonly<{
  stageId: string; importSession: NativeFilesystemImport;
  apply: (payloads: readonly Readonly<{ transferId: string; uploadId: string }>[]) => ReturnType<ReturnType<typeof createFilesystemEffectEntryOwner>['apply']>;
  dispose: (retain: boolean) => Promise<void>;
}>;
export async function prepareFilesystemEffectEntryDestination(channel: FilesystemEffectChannel,
  input: Parameters<ReturnType<typeof createFilesystemEffectEntryOwner>['prepare']>[0]): Promise<NativeFilesystemEntryDestination> {
  const { stageId } = stageIdResponseSchema.parse(await channel.request({ kind: 'entry.prepare', input }));
  return { stageId, importSession: createFilesystemEffectImportAdapter(channel, stageId),
    async apply(payloads) {
      return entryApplyResponseSchema.parse(await channel.request({ kind: 'entry.apply', stageId, payloads }));
    },
    async dispose(retain) { successSchema.parse(await channel.request({ kind: 'entry.close', stageId, retain })); },
  };
}

/** One adapter bound to the parent-selected operation, reused by mounted IO. */
export function createFilesystemEffectTransferAdapter(channel: FilesystemEffectChannel) {
  return {
    importSession: createFilesystemEffectImportAdapter(channel),
    openDownload: (input: Parameters<typeof openFilesystemEffectDownload>[1]) => openFilesystemEffectDownload(channel, input),
    openEntryExport: (input: Parameters<typeof openFilesystemEffectEntryExport>[1]) => openFilesystemEffectEntryExport(channel, input),
    prepareEntryDestination: (input: Parameters<typeof prepareFilesystemEffectEntryDestination>[1]) => prepareFilesystemEffectEntryDestination(channel, input),
  };
}

export function createFilesystemEffectRpcOwner(channel: FilesystemEffectChannel,
  verifyInvocation: NativeTransferSessionOwner['verifyInvocation'],
  promote: NativeTransferSessionOwner['promote']): NativeTransferSessionOwner {
  let expiresAt: number | undefined;
  let completedUpload: ReturnType<NonNullable<NativeTransferSessionOwner['readCompletedUpload']>> = null;
  return { async invoke(method, input) {
      const result = rpcInvokeResponseSchema.parse(await channel.request({ kind: 'rpc', method, input }));
      expiresAt = result.expiresAt;
      completedUpload = result.completedUpload ?? null;
      return result.response;
    },
    verifyInvocation, promote, readExpiry: () => expiresAt, readCompletedUpload: () => completedUpload, dispose: () => channel.dispose(),
    async readCompletedUploadChunk(uploadId, { offset, length }) {
      const chunk = chunkContentBase64Schema.parse(
        await channel.request({ kind: 'rpc.upload.readCompleted', uploadId, offset, length }),
      );
      return Buffer.from(chunk.contentBase64, 'base64');
    },
    async describeDownload(downloadId, includeManifest) {
      return rpcDescribeDownloadResponseSchema.parse(
        await channel.request({ kind: 'rpc.download.describe', downloadId, includeManifest }),
      );
    },
  };
}
