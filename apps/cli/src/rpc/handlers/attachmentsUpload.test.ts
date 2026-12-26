import { afterEach, describe, expect, it, vi } from 'vitest';
import type { RpcHandlerManager } from '@/api/rpc/RpcHandlerManager';
import { configuration, reloadConfiguration } from '@/configuration';
import { RPC_METHODS } from '@happier-dev/protocol/rpc';
import { mkdtemp, readFile, rm, writeFile, mkdir } from 'fs/promises';
import { tmpdir } from 'os';
import { join, resolve } from 'path';
import { stat } from 'fs/promises';
import {
  createEncryptedTransferChunkEnvelope,
  createTransferRecipientKeyPair,
  decryptEncryptedTransferChunkEnvelope,
} from '@happier-dev/transfers/node';

import { createTransferPathAllowanceRegistry } from '@/transfers/targets/createTransferPathAllowanceRegistry';
import { TransferSessionStore } from '@happier-dev/transfers/node';
import { SERVER_ROUTED_FILE_TRANSFER_SIZE_LIMIT_ERROR } from '@/transfers/policy/serverRoutedTransferPolicy';
import { registerTransferDownloadRpcHandlers } from '@/transfers/rpc/registerTransferDownloadRpcHandlers';
import { registerTransferUploadRpcHandlers } from '@/transfers/rpc/registerTransferUploadRpcHandlers';
import { restoreProcessEnv, snapshotProcessEnv } from '@/testkit/env/envSnapshot';

type Handler = (data: unknown) => Promise<unknown> | unknown;

function createEncryptedUploadChunkRequest(input: Readonly<{
  uploadId: string;
  index: number;
  payload: Buffer;
  recipientPublicKeyBase64: string;
}>) {
  const encryptedChunk = createEncryptedTransferChunkEnvelope({
    transferId: input.uploadId,
    sequence: input.index,
    payload: input.payload,
    recipientPublicKeyBase64: input.recipientPublicKeyBase64,
  });

  return {
    uploadId: input.uploadId,
    index: input.index,
    payloadBase64: encryptedChunk.payloadBase64,
    encryptedDataKeyEnvelopeBase64: encryptedChunk.encryptedDataKeyEnvelopeBase64,
  };
}

function createRpcHandlerManager(): { handlers: Map<string, Handler>; registerHandler: (method: string, handler: Handler) => void } {
  const handlers = new Map<string, Handler>();
  return {
    handlers,
    registerHandler(method, handler) {
      handlers.set(method, handler);
    },
  };
}

const attachmentTransferStores: TransferSessionStore[] = [];

function registerAttachmentTransferHandlers(params: Readonly<{
  mgr: RpcHandlerManager;
  workingDirectory: string;
  getAdditionalAllowedReadDirs?: () => ReadonlyArray<string>;
  getAdditionalAllowedWriteDirs?: () => ReadonlyArray<string>;
  sessionRpcTransferMaxBytes?: number | null;
  resolveSessionWorkingDirectory?: (sessionId: string) => Promise<string | null>;
  attachmentUpload?: Readonly<{
    pathAllowanceRegistry: ReturnType<typeof createTransferPathAllowanceRegistry>;
  }>;
}>): void {
  const store = new TransferSessionStore({ ttlMs: configuration.filesTransferSessionTtlMs });
  attachmentTransferStores.push(store);

  registerTransferUploadRpcHandlers(params.mgr as unknown as RpcHandlerManager, {
    workingDirectory: params.workingDirectory,
    store,
    getAdditionalAllowedWriteDirs: params.getAdditionalAllowedWriteDirs,
    sessionRpcTransferMaxBytes: params.sessionRpcTransferMaxBytes ?? null,
    ...(params.attachmentUpload ? { attachmentUpload: {
      ...params.attachmentUpload,
      resolveSessionWorkingDirectory: params.resolveSessionWorkingDirectory
        ?? (async (sessionId: string) => sessionId === 'session-a' ? params.workingDirectory : null),
    } } : {}),
  });
  registerTransferDownloadRpcHandlers(params.mgr as unknown as RpcHandlerManager, {
    workingDirectory: params.workingDirectory,
    store,
    getAdditionalAllowedReadDirs: params.getAdditionalAllowedReadDirs,
    sessionRpcTransferMaxBytes: params.sessionRpcTransferMaxBytes ?? null,
  });
}

describe('attachments upload (chunked)', () => {
  const envBackup = snapshotProcessEnv();

  afterEach(async () => {
    const stores = attachmentTransferStores.splice(0);
    await Promise.all(stores.map(async (store) => {
      await store.dispose();
    }));
    restoreProcessEnv(envBackup);
    vi.unstubAllEnvs();
    reloadConfiguration();
  });

  it('fails closed when messageLocalId contains path traversal segments', async () => {
    const workingDirectory = await mkdtemp(join(tmpdir(), 'happier-attach-traversal-'));
    const readAllowedDirs: { current: string[] } = { current: [] };
    const writeAllowedDirs: { current: string[] } = { current: [] };

    try {
      await mkdir(join(workingDirectory, '.git'), { recursive: true });
      await writeFile(join(workingDirectory, '.git', 'HEAD'), 'ref: refs/heads/main\n', 'utf8');
      await writeFile(join(workingDirectory, '.gitignore'), '# existing\n', 'utf8');

      const mgr = createRpcHandlerManager();
      const pathAllowanceRegistry = createTransferPathAllowanceRegistry({
        onReadDirsChange: (dirs) => {
          readAllowedDirs.current = [...dirs];
        },
        onWriteDirsChange: (dirs) => {
          writeAllowedDirs.current = [...dirs];
        },
      });
      registerAttachmentTransferHandlers({
        mgr: mgr as unknown as RpcHandlerManager,
        workingDirectory,
        getAdditionalAllowedReadDirs: () => readAllowedDirs.current,
        getAdditionalAllowedWriteDirs: () => writeAllowedDirs.current,
        attachmentUpload: {
          pathAllowanceRegistry,
        },
      });

      const init = mgr.handlers.get(RPC_METHODS.DAEMON_TRANSFER_UPLOAD_INIT);
      if (!init) throw new Error('expected attachments upload handlers to be registered');

      const initRes = await init({
        t: 'session_attachment_upload_v1',
        sessionId: 'session-a',
        messageLocalId: '../../escape',
        fileName: 'hello.txt',
        sizeBytes: 11,
        uploadLocation: 'workspace',
        workspaceRelativeDir: '.happier/uploads',
        vcsIgnoreStrategy: 'gitignore',
        vcsIgnoreWritesEnabled: true,
      });

      expect(initRes).toEqual({ success: false, error: 'Invalid messageLocalId' });
      expect(readAllowedDirs.current).toEqual([]);
      expect(writeAllowedDirs.current).toEqual([]);
      await expect(readFile(join(workingDirectory, '.gitignore'), 'utf8')).resolves.toBe('# existing\n');
    } finally {
      await rm(workingDirectory, { recursive: true, force: true }).catch(() => {});
    }
  });

  it('rejects oversize attachment init at the session-routed limit without mutating ignore files or path allowances', async () => {
    const workingDirectory = await mkdtemp(join(tmpdir(), 'happier-attach-routed-limit-'));
    const readAllowedDirs: { current: string[] } = { current: [] };
    const writeAllowedDirs: { current: string[] } = { current: [] };

    try {
      await writeFile(join(workingDirectory, '.gitignore'), '# existing\n', 'utf8');

      const mgr = createRpcHandlerManager();
      const pathAllowanceRegistry = createTransferPathAllowanceRegistry({
        onReadDirsChange: (dirs) => {
          readAllowedDirs.current = [...dirs];
        },
        onWriteDirsChange: (dirs) => {
          writeAllowedDirs.current = [...dirs];
        },
      });
      registerAttachmentTransferHandlers({
        mgr: mgr as unknown as RpcHandlerManager,
        workingDirectory,
        getAdditionalAllowedReadDirs: () => readAllowedDirs.current,
        getAdditionalAllowedWriteDirs: () => writeAllowedDirs.current,
        sessionRpcTransferMaxBytes: 4,
        attachmentUpload: {
          pathAllowanceRegistry,
        },
      });

      const init = mgr.handlers.get(RPC_METHODS.DAEMON_TRANSFER_UPLOAD_INIT);
      if (!init) throw new Error('expected attachments upload handlers to be registered');

      const initRes = await init({
        t: 'session_attachment_upload_v1',
        sessionId: 'session-a',
        messageLocalId: 'message-1',
        fileName: 'hello.txt',
        sizeBytes: 5,
        uploadLocation: 'os_temp',
        vcsIgnoreStrategy: 'none',
        vcsIgnoreWritesEnabled: false,
      });

      expect(initRes).toEqual({
        success: false,
        error: SERVER_ROUTED_FILE_TRANSFER_SIZE_LIMIT_ERROR,
        errorCode: 'request_too_large',
        details: { reason: 'upload_size_limit', maxBytes: 4 },
      });
      expect(readAllowedDirs.current).toEqual([]);
      expect(writeAllowedDirs.current).toEqual([]);
      await expect(readFile(join(workingDirectory, '.gitignore'), 'utf8')).resolves.toBe('# existing\n');
    } finally {
      await rm(workingDirectory, { recursive: true, force: true }).catch(() => {});
    }
  });

  it('rejects oversize attachment init at the files upload max without mutating ignore files or path allowances', async () => {
    const workingDirectory = await mkdtemp(join(tmpdir(), 'happier-attach-config-limit-'));
    const readAllowedDirs: { current: string[] } = { current: [] };
    const writeAllowedDirs: { current: string[] } = { current: [] };

    try {
      await writeFile(join(workingDirectory, '.gitignore'), '# existing\n', 'utf8');
      vi.stubEnv('HAPPIER_FILES_UPLOAD_MAX_FILE_BYTES', '4');
      reloadConfiguration();

      const mgr = createRpcHandlerManager();
      const pathAllowanceRegistry = createTransferPathAllowanceRegistry({
        onReadDirsChange: (dirs) => {
          readAllowedDirs.current = [...dirs];
        },
        onWriteDirsChange: (dirs) => {
          writeAllowedDirs.current = [...dirs];
        },
      });
      registerAttachmentTransferHandlers({
        mgr: mgr as unknown as RpcHandlerManager,
        workingDirectory,
        getAdditionalAllowedReadDirs: () => readAllowedDirs.current,
        getAdditionalAllowedWriteDirs: () => writeAllowedDirs.current,
        attachmentUpload: {
          pathAllowanceRegistry,
        },
      });

      const init = mgr.handlers.get(RPC_METHODS.DAEMON_TRANSFER_UPLOAD_INIT);
      if (!init) throw new Error('expected attachments upload handlers to be registered');

      const initRes = await init({
        t: 'session_attachment_upload_v1',
        sessionId: 'session-a',
        messageLocalId: 'message-1',
        fileName: 'hello.txt',
        sizeBytes: 5,
        uploadLocation: 'os_temp',
        vcsIgnoreStrategy: 'none',
        vcsIgnoreWritesEnabled: false,
      });

      expect(initRes).toEqual({
        success: false,
        error: 'File exceeds upload size limit',
        errorCode: 'request_too_large',
        details: { reason: 'upload_size_limit', maxBytes: 4 },
      });
      expect(readAllowedDirs.current).toEqual([]);
      expect(writeAllowedDirs.current).toEqual([]);
      await expect(readFile(join(workingDirectory, '.gitignore'), 'utf8')).resolves.toBe('# existing\n');
    } finally {
      await rm(workingDirectory, { recursive: true, force: true }).catch(() => {});
    }
  });

  it('does not create a .git directory when configuring git_info_exclude in a non-git folder', async () => {
    const workingDirectory = await mkdtemp(join(tmpdir(), 'happier-attach-nogit-'));
    const readAllowedDirs: { current: string[] } = { current: [] };
    const writeAllowedDirs: { current: string[] } = { current: [] };

    try {
      const mgr = createRpcHandlerManager();
      const pathAllowanceRegistry = createTransferPathAllowanceRegistry({
        onReadDirsChange: (dirs) => {
          readAllowedDirs.current = [...dirs];
        },
        onWriteDirsChange: (dirs) => {
          writeAllowedDirs.current = [...dirs];
        },
      });
      registerAttachmentTransferHandlers({
        mgr: mgr as unknown as RpcHandlerManager,
        workingDirectory,
        getAdditionalAllowedReadDirs: () => readAllowedDirs.current,
        getAdditionalAllowedWriteDirs: () => writeAllowedDirs.current,
        attachmentUpload: {
          pathAllowanceRegistry,
        },
      });

      const init = mgr.handlers.get(RPC_METHODS.DAEMON_TRANSFER_UPLOAD_INIT);
      if (!init) throw new Error('expected attachments upload handlers to be registered');

      const initRes = await init({
        t: 'session_attachment_upload_v1',
        sessionId: 'session-a',
        messageLocalId: 'message-1',
        fileName: 'hello.txt',
        sizeBytes: 11,
        uploadLocation: 'workspace',
        workspaceRelativeDir: '.happier/uploads',
        vcsIgnoreStrategy: 'git_info_exclude',
        vcsIgnoreWritesEnabled: true,
      });
      expect(initRes).toMatchObject({ success: true, recipientPublicKeyBase64: expect.any(String) });

      await expect(stat(join(workingDirectory, '.git'))).rejects.toMatchObject({ code: 'ENOENT' });
    } finally {
      await rm(workingDirectory, { recursive: true, force: true }).catch(() => {});
    }
  });

  it('writes a local-only ignore rule to .git/info/exclude when requested', async () => {
    const workingDirectory = await mkdtemp(join(tmpdir(), 'happier-attach-git-'));
    const readAllowedDirs: { current: string[] } = { current: [] };
    const writeAllowedDirs: { current: string[] } = { current: [] };

    try {
      await mkdir(join(workingDirectory, '.git', 'info'), { recursive: true });
      await writeFile(join(workingDirectory, '.git', 'info', 'exclude'), '# existing\n', 'utf8');

      const mgr = createRpcHandlerManager();
      const pathAllowanceRegistry = createTransferPathAllowanceRegistry({
        onReadDirsChange: (dirs) => {
          readAllowedDirs.current = [...dirs];
        },
        onWriteDirsChange: (dirs) => {
          writeAllowedDirs.current = [...dirs];
        },
      });
      registerAttachmentTransferHandlers({
        mgr: mgr as unknown as RpcHandlerManager,
        workingDirectory,
        getAdditionalAllowedReadDirs: () => readAllowedDirs.current,
        getAdditionalAllowedWriteDirs: () => writeAllowedDirs.current,
        attachmentUpload: {
          pathAllowanceRegistry,
        },
      });

      const init = mgr.handlers.get(RPC_METHODS.DAEMON_TRANSFER_UPLOAD_INIT);
      if (!init) throw new Error('expected attachments upload handlers to be registered');

      const initRes = await init({
        t: 'session_attachment_upload_v1',
        sessionId: 'session-a',
        messageLocalId: 'message-1',
        fileName: 'hello.txt',
        sizeBytes: 11,
        uploadLocation: 'workspace',
        workspaceRelativeDir: '.happier/uploads',
        vcsIgnoreStrategy: 'git_info_exclude',
        vcsIgnoreWritesEnabled: true,
      });
      expect(initRes).toMatchObject({ success: true, recipientPublicKeyBase64: expect.any(String) });

      const excludeContents = await readFile(join(workingDirectory, '.git', 'info', 'exclude'), 'utf8');
      expect(excludeContents).toContain('# existing');
      expect(excludeContents).toContain('/.happier/uploads/');
    } finally {
      await rm(workingDirectory, { recursive: true, force: true }).catch(() => {});
    }
  });

  it('writes an ignore rule to .gitignore when requested', async () => {
    const workingDirectory = await mkdtemp(join(tmpdir(), 'happier-attach-gitignore-'));
    const readAllowedDirs: { current: string[] } = { current: [] };
    const writeAllowedDirs: { current: string[] } = { current: [] };

    try {
      await mkdir(join(workingDirectory, '.git'), { recursive: true });
      await writeFile(join(workingDirectory, '.git', 'HEAD'), 'ref: refs/heads/main\n', 'utf8');
      await writeFile(join(workingDirectory, '.gitignore'), '# existing\n', 'utf8');

      const mgr = createRpcHandlerManager();
      const pathAllowanceRegistry = createTransferPathAllowanceRegistry({
        onReadDirsChange: (dirs) => {
          readAllowedDirs.current = [...dirs];
        },
        onWriteDirsChange: (dirs) => {
          writeAllowedDirs.current = [...dirs];
        },
      });
      registerAttachmentTransferHandlers({
        mgr: mgr as unknown as RpcHandlerManager,
        workingDirectory,
        getAdditionalAllowedReadDirs: () => readAllowedDirs.current,
        getAdditionalAllowedWriteDirs: () => writeAllowedDirs.current,
        attachmentUpload: {
          pathAllowanceRegistry,
        },
      });

      const init = mgr.handlers.get(RPC_METHODS.DAEMON_TRANSFER_UPLOAD_INIT);
      if (!init) throw new Error('expected attachments upload handlers to be registered');

      const initRes = await init({
        t: 'session_attachment_upload_v1',
        sessionId: 'session-a',
        messageLocalId: 'message-1',
        fileName: 'hello.txt',
        sizeBytes: 11,
        uploadLocation: 'workspace',
        workspaceRelativeDir: '.happier/uploads',
        vcsIgnoreStrategy: 'gitignore',
        vcsIgnoreWritesEnabled: true,
      });
      expect(initRes).toMatchObject({ success: true, recipientPublicKeyBase64: expect.any(String) });

      const ignoreContents = await readFile(join(workingDirectory, '.gitignore'), 'utf8');
      expect(ignoreContents).toContain('# existing');
      expect(ignoreContents).toContain('/.happier/uploads/');
    } finally {
      await rm(workingDirectory, { recursive: true, force: true }).catch(() => {});
    }
  });

  it('stores attachments from both messages under their Session directory', async () => {
    const workingDirectory = await mkdtemp(join(tmpdir(), 'happier-attach-files-upload-'));
    const readAllowedDirs: { current: string[] } = { current: [] };
    const writeAllowedDirs: { current: string[] } = { current: [] };

    try {
      const mgr = createRpcHandlerManager();
      const pathAllowanceRegistry = createTransferPathAllowanceRegistry({
        onReadDirsChange: (dirs) => {
          readAllowedDirs.current = [...dirs];
        },
        onWriteDirsChange: (dirs) => {
          writeAllowedDirs.current = [...dirs];
        },
      });
      registerAttachmentTransferHandlers({
        mgr: mgr as unknown as RpcHandlerManager,
        workingDirectory,
        getAdditionalAllowedReadDirs: () => readAllowedDirs.current,
        getAdditionalAllowedWriteDirs: () => writeAllowedDirs.current,
        attachmentUpload: {
          pathAllowanceRegistry,
        },
      });

      expect(mgr.handlers.has(RPC_METHODS.DAEMON_TRANSFER_UPLOAD_INIT)).toBe(true);
      expect(mgr.handlers.has(RPC_METHODS.DAEMON_TRANSFER_UPLOAD_CHUNK)).toBe(true);
      expect(mgr.handlers.has(RPC_METHODS.DAEMON_TRANSFER_UPLOAD_FINALIZE)).toBe(true);
      expect(mgr.handlers.has(RPC_METHODS.DAEMON_TRANSFER_UPLOAD_ABORT)).toBe(true);
      expect(mgr.handlers.has(['daemon.sessionAttachments.', 'upload.init'].join(''))).toBe(false);

      const init = mgr.handlers.get(RPC_METHODS.DAEMON_TRANSFER_UPLOAD_INIT);
      const chunk = mgr.handlers.get(RPC_METHODS.DAEMON_TRANSFER_UPLOAD_CHUNK);
      const finalize = mgr.handlers.get(RPC_METHODS.DAEMON_TRANSFER_UPLOAD_FINALIZE);
      if (!init || !chunk || !finalize) {
        throw new Error('expected attachment upload handlers to be registered');
      }

      for (const messageLocalId of ['first-message', 'follow-up-message']) {
        const initResult: any = await init({
          t: 'session_attachment_upload_v1',
          sessionId: 'session-a',
          messageLocalId,
          fileName: 'hello.txt',
          sizeBytes: 11,
          uploadLocation: 'workspace',
          workspaceRelativeDir: '.happier/uploads',
          vcsIgnoreStrategy: 'none',
          vcsIgnoreWritesEnabled: false,
        });
        expect(initResult).toMatchObject({ success: true, recipientPublicKeyBase64: expect.any(String) });

        expect(await chunk(createEncryptedUploadChunkRequest({
          uploadId: initResult.uploadId,
          index: 0,
          payload: Buffer.from('hello world', 'utf8'),
          recipientPublicKeyBase64: initResult.recipientPublicKeyBase64,
        }))).toEqual({ success: true });

        const finalizeResult: any = await finalize({ uploadId: initResult.uploadId });
        expect(finalizeResult).toMatchObject({
          success: true,
          path: expect.stringMatching(/^\.happier\/uploads\/messages\/session-a\/[^/]+\/[0-9a-f]{8}-hello\.txt$/),
          sizeBytes: 11,
        });
        expect(finalizeResult.path.split('/').at(-2)).toBe(messageLocalId);
        await expect(readFile(resolve(workingDirectory, finalizeResult.path), 'utf8')).resolves.toBe('hello world');
      }
    } finally {
      await rm(workingDirectory, { recursive: true, force: true }).catch(() => {});
    }
  });

  it('resolves workspace attachment uploads relative to explicit workspaceRootPath instead of the handler working directory', async () => {
    const handlerWorkingDirectory = await mkdtemp(join(tmpdir(), 'happier-attach-home-root-'));
    const sessionWorkspaceRoot = await mkdtemp(join(tmpdir(), 'happier-attach-session-root-'));
    const readAllowedDirs: { current: string[] } = { current: [] };
    const writeAllowedDirs: { current: string[] } = { current: [] };

    try {
      await mkdir(join(sessionWorkspaceRoot, '.git'), { recursive: true });
      await writeFile(join(sessionWorkspaceRoot, '.git', 'HEAD'), 'ref: refs/heads/main\n', 'utf8');
      await writeFile(join(sessionWorkspaceRoot, '.gitignore'), '# existing\n', 'utf8');

      const mgr = createRpcHandlerManager();
      const pathAllowanceRegistry = createTransferPathAllowanceRegistry({
        onReadDirsChange: (dirs) => {
          readAllowedDirs.current = [...dirs];
        },
        onWriteDirsChange: (dirs) => {
          writeAllowedDirs.current = [...dirs];
        },
      });
      registerAttachmentTransferHandlers({
        mgr: mgr as unknown as RpcHandlerManager,
        workingDirectory: handlerWorkingDirectory,
        resolveSessionWorkingDirectory: async (sessionId) => sessionId === 'session-a' ? sessionWorkspaceRoot : null,
        getAdditionalAllowedReadDirs: () => readAllowedDirs.current,
        getAdditionalAllowedWriteDirs: () => writeAllowedDirs.current,
        attachmentUpload: {
          pathAllowanceRegistry,
        },
      });

      const init = mgr.handlers.get(RPC_METHODS.DAEMON_TRANSFER_UPLOAD_INIT);
      const chunk = mgr.handlers.get(RPC_METHODS.DAEMON_TRANSFER_UPLOAD_CHUNK);
      const finalize = mgr.handlers.get(RPC_METHODS.DAEMON_TRANSFER_UPLOAD_FINALIZE);
      if (!init || !chunk || !finalize) {
        throw new Error('expected attachment upload handlers to be registered');
      }

      const initResult: any = await init({
        t: 'session_attachment_upload_v1',
        sessionId: 'session-a',
        messageLocalId: 'message-4',
        fileName: 'hello.txt',
        sizeBytes: 5,
        uploadLocation: 'workspace',
        workspaceRootPath: sessionWorkspaceRoot,
        workspaceRelativeDir: '.happier/uploads',
        vcsIgnoreStrategy: 'gitignore',
        vcsIgnoreWritesEnabled: true,
      });
      expect(initResult).toMatchObject({ success: true, recipientPublicKeyBase64: expect.any(String) });

      expect(await chunk(createEncryptedUploadChunkRequest({
        uploadId: initResult.uploadId,
        index: 0,
        payload: Buffer.from('hello', 'utf8'),
        recipientPublicKeyBase64: initResult.recipientPublicKeyBase64,
      }))).toEqual({ success: true });

      const finalizeResult: any = await finalize({ uploadId: initResult.uploadId });
      expect(finalizeResult).toMatchObject({
        success: true,
        path: expect.stringMatching(/^\.happier\/uploads\/messages\/session-a\/message-4\/[0-9a-f]{8}-hello\.txt$/),
        sizeBytes: 5,
      });

      await expect(readFile(resolve(sessionWorkspaceRoot, finalizeResult.path), 'utf8')).resolves.toBe('hello');
      await expect(stat(resolve(handlerWorkingDirectory, finalizeResult.path))).rejects.toMatchObject({ code: 'ENOENT' });
      const ignoreContents = await readFile(join(sessionWorkspaceRoot, '.gitignore'), 'utf8');
      expect(ignoreContents).toContain('# existing');
      expect(ignoreContents).toContain('/.happier/uploads/');
      await expect(stat(join(handlerWorkingDirectory, '.gitignore'))).rejects.toMatchObject({ code: 'ENOENT' });
    } finally {
      await rm(handlerWorkingDirectory, { recursive: true, force: true }).catch(() => {});
      await rm(sessionWorkspaceRoot, { recursive: true, force: true }).catch(() => {});
    }
  });

  it('supports os_temp attachment uploads and subsequent file download through the dedicated transfer handlers', async () => {
    const workingDirectory = await mkdtemp(join(tmpdir(), 'happier-attach-os-temp-'));
    const readAllowedDirs: { current: string[] } = { current: [] };
    const writeAllowedDirs: { current: string[] } = { current: [] };

    try {
      const mgr = createRpcHandlerManager();
      const pathAllowanceRegistry = createTransferPathAllowanceRegistry({
        onReadDirsChange: (dirs) => {
          readAllowedDirs.current = [...dirs];
        },
        onWriteDirsChange: (dirs) => {
          writeAllowedDirs.current = [...dirs];
        },
      });
      registerAttachmentTransferHandlers({
        mgr: mgr as unknown as RpcHandlerManager,
        workingDirectory,
        getAdditionalAllowedReadDirs: () => readAllowedDirs.current,
        getAdditionalAllowedWriteDirs: () => writeAllowedDirs.current,
        attachmentUpload: {
          pathAllowanceRegistry,
        },
      });

      const init = mgr.handlers.get(RPC_METHODS.DAEMON_TRANSFER_UPLOAD_INIT);
      const chunk = mgr.handlers.get(RPC_METHODS.DAEMON_TRANSFER_UPLOAD_CHUNK);
      const finalize = mgr.handlers.get(RPC_METHODS.DAEMON_TRANSFER_UPLOAD_FINALIZE);
      const downloadInit = mgr.handlers.get(RPC_METHODS.DAEMON_TRANSFER_DOWNLOAD_INIT);
      const downloadChunk = mgr.handlers.get(RPC_METHODS.DAEMON_TRANSFER_DOWNLOAD_CHUNK);
      const downloadFinalize = mgr.handlers.get(RPC_METHODS.DAEMON_TRANSFER_DOWNLOAD_FINALIZE);
      if (!init || !chunk || !finalize || !downloadInit || !downloadChunk || !downloadFinalize) {
        throw new Error('expected dedicated attachment upload and file download handlers to be registered');
      }

      const initResult: any = await init({
        t: 'session_attachment_upload_v1',
        sessionId: 'session-a',
        messageLocalId: 'message-2',
        fileName: 'note.txt',
        sizeBytes: 3,
        uploadLocation: 'os_temp',
        workspaceRelativeDir: '.happier/uploads',
        vcsIgnoreStrategy: 'git_info_exclude',
        vcsIgnoreWritesEnabled: true,
      });
      expect(initResult).toMatchObject({ success: true, recipientPublicKeyBase64: expect.any(String) });

      const downloadRecipientKeyPair = createTransferRecipientKeyPair();

      expect(await chunk(createEncryptedUploadChunkRequest({
        uploadId: initResult.uploadId,
        index: 0,
        payload: Buffer.from('hey', 'utf8'),
        recipientPublicKeyBase64: initResult.recipientPublicKeyBase64,
      }))).toEqual({ success: true });

      const finalizeResult: any = await finalize({ uploadId: initResult.uploadId });
      expect(finalizeResult).toMatchObject({
        success: true,
        path: expect.stringMatching(/\/messages\/session-a\/message-2\/[0-9a-f]{8}-note\.txt$/),
        sizeBytes: 3,
      });

      const downloadInitResult: any = await downloadInit({
        t: 'session_file_download_v1',
        path: finalizeResult.path,
        recipientPublicKeyBase64: downloadRecipientKeyPair.recipientPublicKeyBase64,
      });
      expect(downloadInitResult).toMatchObject({ success: true });

      const downloadChunkResult: any = await downloadChunk({
        downloadId: downloadInitResult.downloadId,
        index: 0,
      });
      expect(downloadChunkResult).toMatchObject({ success: true, isLast: true });
      expect(
        decryptEncryptedTransferChunkEnvelope({
          transferId: downloadInitResult.downloadId,
          sequence: 0,
          payloadBase64: String(downloadChunkResult.payloadBase64 ?? ''),
          encryptedDataKeyEnvelopeBase64: String(downloadChunkResult.encryptedDataKeyEnvelopeBase64 ?? ''),
          recipientSecretKeySeed: downloadRecipientKeyPair.recipientSecretKeySeed,
        }).toString('utf8'),
      ).toBe('hey');
      await expect(downloadFinalize({ downloadId: downloadInitResult.downloadId })).resolves.toEqual({ success: true });
    } finally {
      await rm(workingDirectory, { recursive: true, force: true }).catch(() => {});
    }
  });

  it('fails closed before decrypt when an encrypted upload chunk exceeds the configured chunk size', async () => {
    const workingDirectory = await mkdtemp(join(tmpdir(), 'happier-attach-chunk-too-large-'));
    const readAllowedDirs: { current: string[] } = { current: [] };
    const writeAllowedDirs: { current: string[] } = { current: [] };

    try {
      const mgr = createRpcHandlerManager();
      const pathAllowanceRegistry = createTransferPathAllowanceRegistry({
        onReadDirsChange: (dirs) => {
          readAllowedDirs.current = [...dirs];
        },
        onWriteDirsChange: (dirs) => {
          writeAllowedDirs.current = [...dirs];
        },
      });
      registerAttachmentTransferHandlers({
        mgr: mgr as unknown as RpcHandlerManager,
        workingDirectory,
        getAdditionalAllowedReadDirs: () => readAllowedDirs.current,
        getAdditionalAllowedWriteDirs: () => writeAllowedDirs.current,
        attachmentUpload: {
          pathAllowanceRegistry,
        },
      });

      const init = mgr.handlers.get(RPC_METHODS.DAEMON_TRANSFER_UPLOAD_INIT);
      const chunk = mgr.handlers.get(RPC_METHODS.DAEMON_TRANSFER_UPLOAD_CHUNK);
      if (!init || !chunk) {
        throw new Error('expected attachment upload handlers to be registered');
      }

      const initResult: any = await init({
        t: 'session_attachment_upload_v1',
        sessionId: 'session-a',
        messageLocalId: 'message-3',
        fileName: 'big.bin',
        sizeBytes: 11,
        uploadLocation: 'workspace',
        workspaceRelativeDir: '.happier/uploads',
        vcsIgnoreStrategy: 'none',
        vcsIgnoreWritesEnabled: false,
      });
      expect(initResult).toMatchObject({ success: true, recipientPublicKeyBase64: expect.any(String) });

      const decodedBytesDefinitelyTooLarge = configuration.filesTransferChunkBytes + 1000;
      const encodedChars = Math.ceil(decodedBytesDefinitelyTooLarge / 3) * 4;
      const oversizedPayloadBase64 = 'A'.repeat(encodedChars);

      await expect(chunk({
        uploadId: initResult.uploadId,
        index: 0,
        payloadBase64: oversizedPayloadBase64,
        encryptedDataKeyEnvelopeBase64: 'AAAA',
      })).resolves.toEqual({ success: false, error: 'Chunk exceeds configured chunk size' });
    } finally {
      await rm(workingDirectory, { recursive: true, force: true }).catch(() => {});
    }
  });
});
