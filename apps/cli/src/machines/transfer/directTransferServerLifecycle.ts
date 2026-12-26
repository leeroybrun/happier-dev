import type { TransferEndpointCandidate } from '@happier-dev/protocol';
import type { PreparedTransferRpcRequestV1, PreparedTransferRpcResponseV1 } from '@happier-dev/protocol/machines/transfer/preparedTransferRpcV1';
import { bindTransferEnvelope, type FiniteCarrierAdmission, type TransferEnvelope } from '@happier-dev/transfers';

import {
  buildDirectPeerTransferEndpointPath,
  buildDirectTransferImportSessionEndpointCandidates,
  buildDirectTransferImportSessionEndpointPath,
  createDirectPeerTransferRegistry,
  filterDirectTransferEndpointCandidatesForAdvertisement,
  requestDirectPeerTransferToFile,
  startDirectPeerTransferServer,
  type PublishDirectPeerTransferInput,
  type PublishedDirectPeerTransfer,
  type PreparedFilesystemExportSettlement,
} from './directPeerTransport';
import type { DirectTransferImportOpenRequest, PreparedImportTransferSettlement } from './directTransferImportSession';
import type { PreparedFilesystemTransferScope } from './preparedFilesystemTransferScope';
import { writeTransferPayloadSourceToFile, type TransferPayloadFileResult } from './transferPayloadFileSink';
import { DIRECT_PEER_LOOPBACK_HOST } from './transferRuntimeConfig';
import type { FilesystemAccessPolicy } from '@/rpc/handlers/fileSystem/accessPolicy/filesystemAccessPolicy';
import type { ComposerMediaStageUploadTargetDeps } from '@/transfers/targets/resolveComposerMediaStageUploadTarget';
import type { TransferUploadInitAttachmentDeps } from '@/transfers/targets/resolveTransferUploadInitTarget';
import type { LiveWorkProducerV1, LiveWorkInventoryV1, LiveWorkItemV1 } from '@/daemon/lifecycle/managedActivity';
import { startFirstBytesLocalCapabilityProxy, type FirstBytesLocalCapabilityProxy } from '@/daemon/peer/mediation/loopback/firstBytesLocalCapability';
import { machineCarrierUnavailableError } from '@/daemon/peer/iroh/machineCarrier';

type TransferCarrierActor = Omit<FiniteCarrierAdmission, 'grantId'>;

export type DirectTransferListenerClass =
  | 'loopback_http'
  | 'tailscale_serve_https';

export type DirectTransferServerLifecycleState = Readonly<{
  status: 'stopped' | 'starting' | 'running';
  listenerClasses: readonly DirectTransferListenerClass[];
  port?: number;
  publishedTransferCount: number;
}>;

export type DirectTransferServerLifecycle = Readonly<{
  activity: LiveWorkProducerV1;
  /** Starts/reuses the canonical loopback listener and returns its actual bound port. */
  ensureListening: () => Promise<number>;
  resolveFiniteTransferApplicationTarget: (grantId: string, signal: AbortSignal, actor?: TransferCarrierActor) =>
    Promise<Readonly<{ port: number; localCapability?: string }>>;
  requestPreparedTransfer: (input: PreparedTransferRpcRequestV1, admission?: FiniteCarrierAdmission) => Promise<PreparedTransferRpcResponseV1>;
  publishTransfer: (input: PublishDirectPeerTransferInput) => PublishedDirectPeerTransfer;
  publishTransferWhenReady: (input: PublishDirectPeerTransferInput) => Promise<PublishedDirectPeerTransfer>;
  prepareImportSession: (input: DirectTransferImportOpenRequest, filesystemScope?: PreparedFilesystemTransferScope, privateStagingDirectory?: string, finite?: boolean) => Promise<Readonly<{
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
  ) => Promise<void | Readonly<{ aborted: boolean }>>;
  waitForImportTransferSettlement: (uploadId: string, filesystemScope: PreparedFilesystemTransferScope) => Promise<PreparedImportTransferSettlement>;
  /** `envelope: null` reads a payload that this listener published itself, without a carrier. */
  requestPayloadFile: (input: Readonly<{
    transferId: string;
    envelope?: TransferEnvelope | null;
    endpointCandidates: readonly TransferEndpointCandidate[];
    destinationPath: string;
    expectedSizeBytes?: number;
    expectedManifestHash?: string;
    openBody?: unknown;
    fetchFn?: typeof fetch;
    now?: () => number;
    timeoutMs?: number;
    signal?: AbortSignal;
  }>) => Promise<TransferPayloadFileResult>;
  clearPublishedTransfer: (transferId: string, filesystemScope?: PreparedFilesystemTransferScope | null, requesterAccountId?: string) => boolean;
  waitForFilesystemExportSettlement: (transferId: string, filesystemScope: PreparedFilesystemTransferScope) => Promise<PreparedFilesystemExportSettlement>;
  stop: () => Promise<void>;
  getState: () => DirectTransferServerLifecycleState;
}>;

type RunningDirectPeerTransferServer = Awaited<ReturnType<typeof startDirectPeerTransferServer>>;
type StartDirectPeerTransferServer = (
  params: Parameters<typeof startDirectPeerTransferServer>[0],
) => Promise<
  Omit<RunningDirectPeerTransferServer, 'cleanupExpiredImportSessions' | 'getNextImportSessionExpiryAt' | 'activity' | 'releasePublishedTransferHandles'>
  & Partial<Pick<RunningDirectPeerTransferServer, 'cleanupExpiredImportSessions' | 'getNextImportSessionExpiryAt' | 'activity' | 'releasePublishedTransferHandles'>>
>;
type DirectPeerTransferRegistry = ReturnType<typeof createDirectPeerTransferRegistry>;
type RequestDirectPeerTransferToFile = typeof requestDirectPeerTransferToFile;

function stripTrailingSlashes(value: string): string {
  return value.replace(/\/+$/, '');
}

function normalizeTailscaleServeHttpsBaseUrl(raw: string): string | null {
  const trimmed = String(raw ?? '').trim();
  if (!trimmed) return null;

  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'https:') {
      return null;
    }
    parsed.username = '';
    parsed.password = '';
    parsed.search = '';
    parsed.hash = '';
    return stripTrailingSlashes(parsed.toString());
  } catch {
    return null;
  }
}

function joinBaseUrlWithPathPrefix(baseUrl: string, pathname: string): string {
  const normalizedBase = stripTrailingSlashes(baseUrl);
  const normalizedPath = pathname.startsWith('/') ? pathname : `/${pathname}`;
  return `${normalizedBase}${normalizedPath}`;
}

function resolveAdvertisedEndpointCandidates(params: Readonly<{
  listenerClasses: readonly DirectTransferListenerClass[];
  endpointCandidates: readonly TransferEndpointCandidate[];
  canonicalPathname: string;
  expiresAt: number;
  authorizationToken?: string;
  resolveTailscaleServeHttpsBaseUrl?: (() => string | null) | null;
}>) {
  const merged: TransferEndpointCandidate[] = [...params.endpointCandidates];
  const baseUrl = params.listenerClasses.includes('tailscale_serve_https')
    ? normalizeTailscaleServeHttpsBaseUrl(params.resolveTailscaleServeHttpsBaseUrl?.() ?? '')
    : null;
  if (baseUrl && params.canonicalPathname.startsWith('/machine-transfers/')) {
    merged.push({
      kind: 'https',
      url: joinBaseUrlWithPathPrefix(baseUrl, params.canonicalPathname),
      ...(params.authorizationToken ? { authorizationToken: params.authorizationToken } : {}),
      expiresAt: params.expiresAt,
    });
  }

  // Dedupe exact candidates.
  const seen = new Set<string>();
  return filterDirectTransferEndpointCandidatesForAdvertisement(merged.filter((entry) => {
    const key = `${entry.kind}:${entry.url}:${entry.authorizationToken ?? ''}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  }));
}

export function createDirectTransferServerLifecycle(params: Readonly<{
  admissionDrain?: Parameters<StartDirectPeerTransferServer>[0]['admissionDrain'];
  attachmentUpload?: TransferUploadInitAttachmentDeps;
  bindPort: number;
  accessPolicy?: FilesystemAccessPolicy;
  listenerClasses: readonly DirectTransferListenerClass[];
  advertisedHosts?: readonly string[];
  idleStopMs?: number;
  now?: () => number;
  startServer?: StartDirectPeerTransferServer;
  requestPayloadFile?: RequestDirectPeerTransferToFile;
  onStateChange?: (state: DirectTransferServerLifecycleState) => void | Promise<void>;
  resolveTailscaleServeHttpsBaseUrl?: (() => string | null) | null;
  composerMediaStage?: ComposerMediaStageUploadTargetDeps;
}>): DirectTransferServerLifecycle {
  const now = params.now ?? Date.now;
  const idleStopMs = Math.max(0, Math.floor(params.idleStopMs ?? 30_000));
  const startServer = params.startServer ?? startDirectPeerTransferServer;
  const requestPayloadFile = params.requestPayloadFile ?? requestDirectPeerTransferToFile;
  // These hosts are endpoint-candidate inputs, not listener-bind configuration. Preserve an
  // explicit list so the candidate safety owner rejects nonloopback HTTP instead of silently
  // rewriting a remote candidate to this process's loopback listener.
  const advertisedHosts = params.advertisedHosts && params.advertisedHosts.length > 0
    ? params.advertisedHosts
    : [DIRECT_PEER_LOOPBACK_HOST];
  const listenerClasses: readonly DirectTransferListenerClass[] = [
    'loopback_http',
    ...(params.listenerClasses.includes('tailscale_serve_https')
      ? ['tailscale_serve_https' as const]
      : []),
  ];

  let server: Awaited<ReturnType<StartDirectPeerTransferServer>> | null = null;
  let startPromise: Promise<Awaited<ReturnType<StartDirectPeerTransferServer>>> | null = null;
  let lifecycleTimer: ReturnType<typeof setTimeout> | null = null;
  let idleDeadlineAt: number | null = null;
  let shouldStopWhenStarted = false;
  let activeImportSessionCount = 0;
  let serverStopInProgress = false;
  let terminalStopped = false;
  let terminalStopPromise: Promise<void> | null = null;
  const stoppedServers = new WeakSet<object>();
  const inFlightServerStops = new WeakMap<object, Promise<void>>();
  const pendingServerStops = new Set<Promise<void>>();
  const activityListeners = new Set<() => void>();
  const notifyActivity = (): void => {
    for (const listener of activityListeners) {
      try { listener(); } catch { /* Observation cannot change listener custody. */ }
    }
  };

  const hasActivity = (): boolean =>
    registry.hasPublishedTransfers() || activeImportSessionCount > 0;

  const emitState = async (status: DirectTransferServerLifecycleState['status']): Promise<void> => {
    notifyActivity();
    if (!params.onStateChange) {
      return;
    }
    try {
      await params.onStateChange({
        status,
        listenerClasses,
        ...(server ? { port: server.port } : {}),
        publishedTransferCount: registry?.countPublishedTransfers?.() ?? 0,
      });
    } catch {
      // Best-effort only; lifecycle observers must never break transfer request handling.
    }
  };

  const clearLifecycleTimer = (): void => {
    if (lifecycleTimer) {
      clearTimeout(lifecycleTimer);
      lifecycleTimer = null;
    }
  };

  const stopServerOnce = (
    target: Awaited<ReturnType<StartDirectPeerTransferServer>>,
  ): Promise<void> => {
    if (stoppedServers.has(target)) {
      return Promise.resolve();
    }
    // Concurrent cleanup shares one attempt, but the stopped marker is only
    // written after the listener actually stopped: a rejected stop leaves the
    // listener owned here so a later idle stop or disposal retries it.
    const inFlight = inFlightServerStops.get(target);
    if (inFlight) {
      return inFlight;
    }
    const stopping = target.stop().then(() => {
      stoppedServers.add(target);
    }).finally(() => {
      inFlightServerStops.delete(target);
      pendingServerStops.delete(stopping);
      notifyActivity();
    });
    inFlightServerStops.set(target, stopping);
    pendingServerStops.add(stopping);
    notifyActivity();
    return stopping;
  };

  const stopServerBestEffort = async (): Promise<void> => {
    clearLifecycleTimer();
    idleDeadlineAt = null;
    shouldStopWhenStarted = false;
    const currentServer = server;
    if (!currentServer) {
      void emitState('stopped');
      return;
    }
    serverStopInProgress = true;
    try {
      await stopServerOnce(currentServer);
      if (server === currentServer) {
        server = null;
      }
      void emitState('stopped');
    } catch {
      // The listener is still live. Keep owning it so the next idle stop or
      // terminal disposal retries instead of leaking a second owner.
    } finally {
      serverStopInProgress = false;
      if (!terminalStopped && hasActivity()) {
        scheduleLifecycleTimer();
      }
    }
  };

  const scheduleLifecycleTimer = (): void => {
    clearLifecycleTimer();
    if (terminalStopped || serverStopInProgress) {
      return;
    }

    const nowMs = now();
    const currentlyActive = hasActivity();
    if (currentlyActive) {
      idleDeadlineAt = null;
      shouldStopWhenStarted = false;
    } else if (idleDeadlineAt === null) {
      idleDeadlineAt = nowMs + idleStopMs;
    }

    if (!currentlyActive && !server) {
      // Outgoing custody is observable without an incoming listener. Only
      // dispose a listener whose startup is already owned by a publication.
      shouldStopWhenStarted = startPromise !== null;
      return;
    }

    const publicationExpiryAt = registry.getNextPublishedTransferExpiryAt?.() ?? null;
    const importExpiryAt = server?.getNextImportSessionExpiryAt?.() ?? null;
    let nextDeadlineAt = publicationExpiryAt;
    if (importExpiryAt !== null) {
      nextDeadlineAt = nextDeadlineAt === null
        ? importExpiryAt
        : Math.min(nextDeadlineAt, importExpiryAt);
    }
    if (idleDeadlineAt !== null) {
      nextDeadlineAt = nextDeadlineAt === null
        ? idleDeadlineAt
        : Math.min(nextDeadlineAt, idleDeadlineAt);
    }
    if (nextDeadlineAt === null) {
      return;
    }

    const delayMs = Math.min(2_147_483_647, Math.max(0, nextDeadlineAt - nowMs));
    // Activity inspection may synchronously publish an expiry change and re-enter this scheduler.
    // Clear the nested timer before this scheduling pass installs the authoritative handle.
    clearLifecycleTimer();
    lifecycleTimer = setTimeout(() => {
      lifecycleTimer = null;
      const deadlineNow = now();
      registry.cleanupExpiredPublishedTransfers?.(deadlineNow);
      server?.cleanupExpiredImportSessions?.(deadlineNow);
      if (!hasActivity() && idleDeadlineAt !== null && idleDeadlineAt <= deadlineNow) {
        void stopServerBestEffort();
        return;
      }
      scheduleLifecycleTimer();
    }, delayMs);
    lifecycleTimer.unref?.();
  };

  const carrierConnections = new Map<number, Readonly<{ grantId: string; envelope: TransferEnvelope }>>();
  const carrierProxies = new Map<FirstBytesLocalCapabilityProxy, string | undefined>();
  const registry: DirectPeerTransferRegistry = createDirectPeerTransferRegistry({
    // The same registry survives lazy listener restarts; port zero is only a bind request.
    get advertisedPort() { return server?.port ?? params.bindPort; },
    now,
    beforeDisposePayloadSource: async transferToken => { await server?.releasePublishedTransferHandles?.(transferToken); },
    onPublishedTransfersChanged: () => {
      for (const [proxy, grantId] of carrierProxies) {
        if (grantId !== undefined && registry.readCarrierPublicationEnvelopeFormat(grantId) === undefined) void proxy.close();
      }
      scheduleLifecycleTimer();
      void emitState(server ? 'running' : startPromise ? 'starting' : 'stopped');
    },
  });

  const ensureServerStarted = async (): Promise<Awaited<ReturnType<StartDirectPeerTransferServer>>> => {
    if (terminalStopped) {
      throw new Error('Direct transfer server lifecycle is stopped');
    }
    if (startPromise) {
      return await startPromise;
    }
    if (server) {
      return server;
    }
    startPromise = (async () => {
      void emitState('starting');
      const started = await startServer({
        admissionDrain: params.admissionDrain,
        ...(params.attachmentUpload ? { attachmentUpload: params.attachmentUpload } : {}),
        readPublishedTransfer: (input) => registry?.readPublishedTransfer(input) ?? null,
        readFiniteCarrierGrantId: socket => socket.remoteAddress === '127.0.0.1' && socket.remotePort !== undefined
          ? carrierConnections.get(socket.remotePort)?.grantId : undefined,
        readTransferEnvelope: socket => socket.remoteAddress === '127.0.0.1' && socket.remotePort !== undefined
          ? carrierConnections.get(socket.remotePort)?.envelope : undefined,
        completeFilesystemExport: (input) => registry.completeFilesystemExport(input),
        ...(typeof params.bindPort === 'number' && params.bindPort >= 0
          ? { bindPort: params.bindPort }
          : {}),
        resolveOnDemandTransfer: async (input) => registry?.resolveOnDemandTransferOnOpen(input) ?? null,
        accessPolicy: params.accessPolicy,
        ...(params.composerMediaStage ? { composerMediaStage: params.composerMediaStage } : {}),
        onImportSessionCountChanged: (count) => {
          activeImportSessionCount = count;
          scheduleLifecycleTimer();
          void emitState(server ? 'running' : 'starting');
        },
        onImportSessionActivity: () => { scheduleLifecycleTimer(); notifyActivity(); },
      });
      if (terminalStopped) {
        return started;
      }
      server = started;
      await emitState('running');
      scheduleLifecycleTimer();
      if (shouldStopWhenStarted && !registry.hasPublishedTransfers()) {
        shouldStopWhenStarted = false;
        try {
          await stopServerOnce(started);
          if (server === started) {
            server = null;
          }
          void emitState('stopped');
        } catch {
          // Retain the started listener so a later stop can retry it.
        }
      }
      return started;
    })();
    try {
      return await startPromise;
    } finally {
      startPromise = null;
      notifyActivity();
    }
  };

  const activity: LiveWorkProducerV1 = Object.freeze({
    async read(): Promise<Omit<LiveWorkInventoryV1, 'idleSince'>> {
      const published = registry.activity ? await registry.activity.read() : { items: [], coverage: 'unknown' as const };
      const receiving = server?.activity ? await server.activity.read()
        : { items: [], coverage: server ? 'unknown' as const : 'complete' as const };
      const items: LiveWorkItemV1[] = [...published.items, ...receiving.items,
        ...[...(startPromise ? [startPromise] : []), ...pendingServerStops].map(ownerRef => ({
          category: 'transfer' as const, ownerRef, attribution: { kind: 'unknown' as const }, state: 'active' as const,
        }))];
      return { items, coverage: published.coverage === 'unknown' || receiving.coverage === 'unknown' ? 'unknown' : 'complete' };
    },
    subscribe(listener: () => void): () => void {
      activityListeners.add(listener);
      return () => { activityListeners.delete(listener); };
    },
  });
  const writeOwnPublicationToFile = async (
    input: Omit<Parameters<DirectTransferServerLifecycle['requestPayloadFile']>[0], 'envelope'>,
  ): Promise<TransferPayloadFileResult> => {
    for (const { authorizationToken } of input.endpointCandidates) {
      if (!authorizationToken) continue;
      const lookup = { transferId: input.transferId, transferToken: authorizationToken };
      if (!registry.readPublishedTransfer(lookup)) {
        await registry.resolveOnDemandTransferOnOpen({ ...lookup, requestBody: input.openBody });
      }
      const published = registry.readPublishedTransfer(lookup);
      // A filesystem publication belongs to one requester, which only an admitted carrier proves.
      if (!published || published.filesystemScope) continue;
      await published.payloadSource.assertCurrentAuthority?.();
      return await writeTransferPayloadSourceToFile({ source: published.payloadSource, destinationPath: input.destinationPath,
        ...(input.expectedSizeBytes === undefined ? {} : { expectedSizeBytes: input.expectedSizeBytes }),
        ...(input.expectedManifestHash === undefined ? {} : { expectedManifestHash: input.expectedManifestHash }),
        ...(input.signal ? { signal: input.signal } : {}) });
    }
    throw machineCarrierUnavailableError();
  };
  return {
    activity,
    requestPreparedTransfer: async (input, admission) => {
      if (terminalStopped) throw new Error('Direct transfer server lifecycle is stopped');
      clearLifecycleTimer();
      idleDeadlineAt = null;
      const started = await ensureServerStarted();
      try {
        if (terminalStopped) throw new Error('Direct transfer server lifecycle is stopped');
        return await started.requestPreparedTransfer(input, admission);
      } finally {
        scheduleLifecycleTimer();
      }
    },
    ensureListening: async () => (await ensureServerStarted()).port,
    resolveFiniteTransferApplicationTarget: async (grantId, signal, actor) => {
      const { port } = await ensureServerStarted();
      signal.throwIfAborted();
      const publicationFormat = registry.readCarrierPublicationEnvelopeFormat(grantId);
      const envelope = bindTransferEnvelope(actor && { ...actor, grantId });
      if (envelope.format === 'unavailable') throw machineCarrierUnavailableError();
      const connection = { grantId, envelope };
      let sourcePort: number | undefined;
      const proxy = await startFirstBytesLocalCapabilityProxy({
        targetPort: port, abortSignalUntilClaimed: signal,
        onTargetConnected: ({ localPort }) => {
          sourcePort = localPort;
          carrierConnections.set(localPort, connection);
        },
      });
      if (terminalStopped || (publicationFormat !== undefined && registry.readCarrierPublicationEnvelopeFormat(grantId) !== publicationFormat)) {
        await proxy.close();
        return { port };
      }
      carrierProxies.set(proxy, publicationFormat !== undefined ? grantId : undefined);
      void proxy.closed.then(() => {
        carrierProxies.delete(proxy);
        if (sourcePort !== undefined && carrierConnections.get(sourcePort) === connection) carrierConnections.delete(sourcePort);
      });
      return { port: proxy.port, localCapability: proxy.localCapability };
    },
    publishTransfer(input) {
      if (terminalStopped) {
        throw new Error('Direct transfer server lifecycle is stopped');
      }
      clearLifecycleTimer();
      idleDeadlineAt = null;
      if (!server && !startPromise) {
        void ensureServerStarted().catch(() => undefined);
      }
      const published = registry.publishTransfer(input);
      scheduleLifecycleTimer();
      void emitState('running');
      return {
        ...published,
        endpointCandidates: input.finiteCarrierGrantId !== undefined ? published.endpointCandidates : resolveAdvertisedEndpointCandidates({
          listenerClasses,
          endpointCandidates: published.endpointCandidates,
          canonicalPathname: buildDirectPeerTransferEndpointPath(published.transferId),
          authorizationToken: published.transferToken,
          expiresAt: published.expiresAt,
          resolveTailscaleServeHttpsBaseUrl: params.resolveTailscaleServeHttpsBaseUrl,
        }),
      };
    },
    publishTransferWhenReady: async (input) => {
      if (terminalStopped) {
        throw new Error('Direct transfer server lifecycle is stopped');
      }
      clearLifecycleTimer();
      idleDeadlineAt = null;
      await ensureServerStarted();
      if (terminalStopped) {
        throw new Error('Direct transfer server lifecycle is stopped');
      }
      const published = registry.publishTransfer(input);
      scheduleLifecycleTimer();
      void emitState('running');
      return {
        ...published,
        endpointCandidates: input.finiteCarrierGrantId !== undefined ? published.endpointCandidates : resolveAdvertisedEndpointCandidates({
          listenerClasses,
          endpointCandidates: published.endpointCandidates,
          canonicalPathname: buildDirectPeerTransferEndpointPath(published.transferId),
          authorizationToken: published.transferToken,
          expiresAt: published.expiresAt,
          resolveTailscaleServeHttpsBaseUrl: params.resolveTailscaleServeHttpsBaseUrl,
        }),
      };
    },
    prepareImportSession: async (input, filesystemScope, privateStagingDirectory, finite) => {
      if (terminalStopped) {
        throw new Error('Direct transfer server lifecycle is stopped');
      }
      clearLifecycleTimer();
      idleDeadlineAt = null;
      const started = await ensureServerStarted();
      if (terminalStopped) {
        throw new Error('Direct transfer server lifecycle is stopped');
      }
      const prepared = await started.openTrustedImportSession(input, filesystemScope, privateStagingDirectory, finite);
      if (!prepared.success) {
        throw Object.assign(new Error(prepared.error), { errorCode: prepared.errorCode, details: prepared.details });
      }
      void emitState('running');
      scheduleLifecycleTimer();
      const endpointCandidates = resolveAdvertisedEndpointCandidates({
        listenerClasses,
        endpointCandidates: buildDirectTransferImportSessionEndpointCandidates({
          advertisedPort: started.port,
          uploadId: prepared.response.uploadId,
          expiresAt: prepared.response.expiresAt,
          advertisedHosts,
        }),
        canonicalPathname: buildDirectTransferImportSessionEndpointPath(prepared.response.uploadId),
        expiresAt: prepared.response.expiresAt,
        resolveTailscaleServeHttpsBaseUrl: params.resolveTailscaleServeHttpsBaseUrl,
      });
      return {
        ...prepared.response,
        endpointCandidates,
      };
    },
    abortImportSession: async (input, filesystemScope) => {
      if (terminalStopped) {
        return { aborted: false };
      }
      const started = server ?? (startPromise ? await startPromise : null);
      if (!started) {
        return { aborted: false };
      }
      const result = await started.abortImportTransferSession(input, filesystemScope);
      scheduleLifecycleTimer();
      void emitState(server ? 'running' : 'stopped');
      return result;
    },
    requestPayloadFile: async (input) => {
      if (terminalStopped) throw new Error('Direct transfer server lifecycle is stopped');
      const { envelope, ...payload } = input;
      const request = envelope === null ? writeOwnPublicationToFile(payload)
        : requestPayloadFile({ ...payload, ...(envelope ? { envelope } : {}) });
      return registry.retainPayloadFileRequest ? await registry.retainPayloadFileRequest(request) : await request;
    },
    waitForImportTransferSettlement: async (uploadId, filesystemScope) => {
      const started = server ?? (startPromise ? await startPromise : null);
      if (!started) return { success: false, error: 'Prepared import transfer owner is unavailable', errorCode: 'indeterminate' };
      return await started.waitForImportTransferSettlement(uploadId, filesystemScope);
    },
    clearPublishedTransfer: (transferId, filesystemScope, requesterAccountId) => {
      const changed = registry.clearPublishedTransfer(transferId, filesystemScope, requesterAccountId);
      scheduleLifecycleTimer();
      void emitState(server ? 'running' : 'stopped');
      return changed;
    },
    waitForFilesystemExportSettlement: (transferId, filesystemScope) => registry.waitForFilesystemExportSettlement(transferId, filesystemScope),
    stop: () => {
      if (terminalStopPromise) {
        return terminalStopPromise;
      }

      terminalStopped = true;
      clearLifecycleTimer();
      idleDeadlineAt = null;
      shouldStopWhenStarted = false;
      const pendingStart = startPromise;

      const running = (async () => {
        const registryDisposal = registry.dispose();
        await Promise.all([...carrierProxies.keys()].map(async proxy => await proxy.close()));
        const serversToStop = new Set<Awaited<ReturnType<StartDirectPeerTransferServer>>>();
        const currentServer = server;
        if (currentServer) {
          serversToStop.add(currentServer);
        }
        if (pendingStart) {
          try {
            serversToStop.add(await pendingStart);
          } catch {
            // A failed listener start owns no live server resource.
          }
        }
        let listenerStopError: unknown = null;
        for (const started of serversToStop) {
          try {
            await stopServerOnce(started);
          } catch (error) {
            listenerStopError ??= error;
          }
        }
        const settledServerStops = await Promise.allSettled([...pendingServerStops]);
        for (const result of settledServerStops) {
          if (result.status === 'rejected') {
            listenerStopError ??= result.reason;
          }
        }
        await registryDisposal;
        if (listenerStopError) {
          // Ownership of the still-live listener stays here; only the disposal
          // attempt failed, and `terminalStopped` keeps refusing new work.
          throw listenerStopError;
        }
        if (server && stoppedServers.has(server)) {
          server = null;
        }
        void emitState('stopped');
      })();

      terminalStopPromise = running.catch((error: unknown) => {
        // A failed disposal remains retryable through a later stop; new work
        // stays refused because the lifecycle is already terminal.
        terminalStopPromise = null;
        throw error;
      });
      return terminalStopPromise;
    },
    getState: () => ({
      status: terminalStopped ? 'stopped' : startPromise ? 'starting' : server ? 'running' : 'stopped',
      listenerClasses,
      ...(server ? { port: server.port } : {}),
      publishedTransferCount: registry?.countPublishedTransfers?.() ?? 0,
    }),
  };
}
