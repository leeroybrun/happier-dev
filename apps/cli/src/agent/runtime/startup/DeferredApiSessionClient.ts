import type {
  DeferredSessionBufferEntry,
  DeferredSessionBufferLimits,
  DeferredSessionBufferStats,
} from './deferredSessionBuffer';
import { RPC_ERROR_CODES, RPC_ERROR_MESSAGES } from '@happier-dev/protocol/rpcErrors';
import type { RpcHandler, RpcHandlerManagerLike } from '@/api/rpc/types';
import type { AgentState, Metadata, Session, UserMessage } from '@/api/types';
import type { ApiSessionClient } from '@/api/session/sessionClient';
import type {
  MaterializeNextPendingOptions,
  MaterializeNextPendingResult,
} from '@/api/session/sessionClientPort';
import type { DurableProviderInputAcceptanceV1 } from '@happier-dev/agent-session-host/providerInputOutcome';
import type { SessionRuntimeControls } from '@/rpc/handlers/sessionControls';
import type { RegisteredSessionStateFieldMutationV1 } from '@/api/session/client/transport/mutations/sessionClientDurableMutationTypes';
import {
  createEphemeralSendFailure,
  type EphemeralSendResult,
} from '@/api/session/client/transcript/ephemeralSendOutcome';
import { DurableRegisteredSessionStateFieldDeliveryUnavailableError } from '../state/registeredFieldDurability';

export type DeferredApiSessionTarget = Readonly<{
  sessionId: string;
  rpcHandlerManager: RpcHandlerManagerLike;
  enqueueSessionEventCommitted?: ApiSessionClient['enqueueSessionEventCommitted'];
  sendAgentMessageEphemeral?: ApiSessionClient['sendAgentMessageEphemeral'];
  sendAgentMessageEphemeralDelta?: ApiSessionClient['sendAgentMessageEphemeralDelta'];
  getEphemeralStreamConnectionEpoch?: () => number;
  enqueueAgentMessageCommitted?: ApiSessionClient['enqueueAgentMessageCommitted'];
  enqueueUserTextMessageCommitted?: ApiSessionClient['enqueueUserTextMessageCommitted'];
  onUserMessage?: (callback: (data: UserMessage) => boolean | void) => void;
  on?: (eventName: 'metadata-updated', listener: () => void) => unknown;
  off?: (eventName: 'metadata-updated', listener: () => void) => unknown;
  subscribeExecutionRunActivitySnapshots?: (
    listener: (activeCount: number) => void,
  ) => () => void;
  subscribeToSessionConnectionState?: ApiSessionClient['subscribeToSessionConnectionState'];
  subscribeToHomeSaving?: ApiSessionClient['subscribeToHomeSaving'];
  readTurnStartPublication?: ApiSessionClient['readTurnStartPublication'];
  readRpcHandlerAvailability?: ApiSessionClient['readRpcHandlerAvailability'];
  subscribeToRpcHandlerAvailability?: ApiSessionClient['subscribeToRpcHandlerAvailability'];
  bindPromptLibraryAccountOperation?: ApiSessionClient['bindPromptLibraryAccountOperation'];
  enqueueRegisteredSessionStateFieldMutation?: (
    mutation: RegisteredSessionStateFieldMutationV1,
  ) => void | Promise<void>;
  updateMetadata: (updater: (metadata: Metadata) => Metadata) => void | Promise<void>;
  updateAgentState: (updater: (state: AgentState) => AgentState) => void | Promise<void>;
  updateAgentStateRequestSettlement: (updater: (state: AgentState) => AgentState) => Promise<void>;
  keepAlive: (thinking: boolean, mode: 'local' | 'remote') => void;
  getMetadataSnapshot: () => Metadata | null;
  getProjectKey?: () => Session['projectKey'];
  isTranscriptKeptOutsideHome?: () => boolean;
  setOwnConversationAddress?: ApiSessionClient['setOwnConversationAddress'];
  getProtectedSessionSettings?: ApiSessionClient['getProtectedSessionSettings'];
  getFollowedApprovalProfile?: ApiSessionClient['getFollowedApprovalProfile'];
  getPendingMessageEditHoldIds?: () => readonly string[] | null;
  getAgentStateSnapshot: () => AgentState | null;
  fetchLatestUserPermissionIntentFromTranscript?: (
    opts?: { take?: number },
  ) => Promise<{ intent: import('@/api/types').PermissionMode; updatedAt: number } | null>;
  refreshSessionSnapshotFromServerBestEffort?: (opts?: { reason?: 'connect' | 'waitForMetadataUpdate' }) => Promise<void>;
  waitForMetadataUpdate: (abortSignal?: AbortSignal) => Promise<boolean>;
  popPendingMessage: () => Promise<boolean>;
  shouldAttemptPendingMaterialization?: () => boolean;
  reconcilePendingProviderInputCustodyBeforeMaterialization?: (opts?: Readonly<{ beforeClaim?: boolean }>) => Promise<boolean>;
  readDurableProviderInputAcceptanceV1?: (
    localId: string,
  ) => Promise<DurableProviderInputAcceptanceV1>;
  reconcilePendingQueueState?: (opts?: { force?: boolean }) => Promise<boolean>;
  materializeNextPendingMessageSafely?: (opts?: MaterializeNextPendingOptions) => Promise<MaterializeNextPendingResult>;
  wakePendingMaterialization?: () => void;
  peekPendingMessageQueueV2Count: () => Promise<number>;
  setSessionRuntimeControls: (controls: SessionRuntimeControls | null) => void;
  flush: () => Promise<void>;
  endSessionAndClose?: () => Promise<void>;
  close: () => Promise<void>;
}>;

export type DeferredApiSessionAttachOptions = Readonly<{
  beforeBufferedDrain?: (
    target: DeferredApiSessionTarget,
  ) => void | Promise<void>;
}>;

type DeferredExecutionRunActivitySubscription = {
  readonly listener: (activeCount: number) => void;
  unsubscribeTarget: (() => void) | null;
};

/**
 * Deferred session client that buffers writes until a real ApiSessionClient is available.
 */
export class DeferredApiSessionClient {
  sessionId: string;
  private readonly placeholderSessionId: string;
  private readonly limits: DeferredSessionBufferLimits;
  readonly rpcHandlerManager: RpcHandlerManagerLike;
  private readonly registeredHandlers = new Map<string, RpcHandler>();
  private readonly userMessageHandlers: Array<(data: UserMessage) => boolean | void> = [];
  private readonly metadataUpdatedHandlers = new Set<() => void>();
  private readonly boundMetadataUpdatedHandlers = new Set<() => void>();
  private readonly executionRunActivitySubscriptions =
    new Set<DeferredExecutionRunActivitySubscription>();
  private readonly transportSubscriptions = new Map<(target: DeferredApiSessionTarget) => (() => void) | null, (() => void) | null>();
  private target: DeferredApiSessionTarget | null = null;
  private attachPromise: Promise<void> | null = null;
  private flushInFlight: Promise<void> | null = null;
  private buffer: Array<DeferredSessionBufferEntry<DeferredApiSessionTarget> | undefined> = [];
  private bufferHead = 0;
  private bufferBytes = 0;
  private overflowed = false;
  private overflowWarningSent = false;
  private flushHadErrors = false;
  private flushErrorWarningSent = false;
  private cancelled = false;
  private pendingPresence: Readonly<{ thinking: boolean; mode: 'local' | 'remote' }> | null = null;
  private pendingWakeDebt = false;
  private attachWaiters: Array<(attached: boolean) => void> = [];
  private runtimeControlsSnapshot: SessionRuntimeControls | null | undefined;

  constructor(opts: { placeholderSessionId: string; limits: DeferredSessionBufferLimits }) {
    this.sessionId = opts.placeholderSessionId;
    this.placeholderSessionId = opts.placeholderSessionId;
    this.limits = opts.limits;
    this.rpcHandlerManager = {
      registerHandler: <TRequest = any, TResponse = any>(
        method: string,
        handler: RpcHandler<TRequest, TResponse>,
      ) => {
        this.registeredHandlers.set(method, handler as RpcHandler);
        const target = this.target;
        if (target) {
          target.rpcHandlerManager.registerHandler(method, handler);
        }
      },
      invokeLocal: async (method: string, params: unknown): Promise<unknown> => {
        const handler = this.registeredHandlers.get(method);
        if (!handler) {
          return { error: RPC_ERROR_MESSAGES.METHOD_NOT_FOUND, errorCode: RPC_ERROR_CODES.METHOD_NOT_FOUND };
        }
        return await handler(params);
      },
    };
  }

  enqueueSessionEventCommitted(
    _event: Parameters<ApiSessionClient['enqueueSessionEventCommitted']>[0],
    _id?: string,
  ): Promise<Readonly<{ persisted: boolean; delivered: boolean }>> {
    const target = this.target;
    if (target && !this.flushInFlight) {
      return this.enqueueSessionEventCommittedOnTarget(target, _event, _id);
    }

    const deferred = createDeferredPromise<Readonly<{ persisted: boolean; delivered: boolean }>>();
    if (this.cancelled) {
      deferred.resolve({ persisted: false, delivered: false });
      return deferred.promise;
    }

    this.pushBufferedCall(
      async (t) => {
        deferred.resolve(await this.enqueueSessionEventCommittedOnTarget(t, _event, _id));
      },
      { hint: 'enqueueSessionEventCommitted' },
      { onDrop: () => deferred.resolve({ persisted: false, delivered: false }) },
    );
    return deferred.promise;
  }

  sendAgentMessageEphemeral(_provider: Parameters<ApiSessionClient['sendAgentMessageEphemeral']>[0],
    _body: Parameters<ApiSessionClient['sendAgentMessageEphemeral']>[1],
    _opts: Parameters<ApiSessionClient['sendAgentMessageEphemeral']>[2]): EphemeralSendResult {
    const target = this.target;
    if (target && !this.flushInFlight) {
      const send = target.sendAgentMessageEphemeral;
      return typeof send === 'function'
        ? send.call(target, _provider, _body, _opts)
        : createEphemeralSendFailure('transport_unavailable', target.getEphemeralStreamConnectionEpoch?.() ?? 0);
    }
    // Live state has one buffer/coalescer in the streamed transcript writer. Buffering here would
    // replay a stale snapshot after attach and race the writer's required recovery checkpoint.
    return createEphemeralSendFailure('transport_unavailable', this.getEphemeralStreamConnectionEpoch());
  }

  sendAgentMessageEphemeralDelta(_provider: Parameters<ApiSessionClient['sendAgentMessageEphemeralDelta']>[0],
    _body: Parameters<ApiSessionClient['sendAgentMessageEphemeralDelta']>[1],
    _opts: Parameters<ApiSessionClient['sendAgentMessageEphemeralDelta']>[2]): EphemeralSendResult {
    const target = this.target;
    if (target && !this.flushInFlight) {
      const send = target.sendAgentMessageEphemeralDelta;
      return typeof send === 'function'
        ? send.call(target, _provider, _body, _opts)
        : createEphemeralSendFailure('transport_unavailable', target.getEphemeralStreamConnectionEpoch?.() ?? 0);
    }

    // Never buffer deltas: they carry partial appended text chained to live assembly state that no
    // receiver holds while we are detached. Receivers resync from the next full-snapshot checkpoint.
    return createEphemeralSendFailure('transport_unavailable', this.getEphemeralStreamConnectionEpoch());
  }

  getEphemeralStreamConnectionEpoch(): number {
    return this.target?.getEphemeralStreamConnectionEpoch?.() ?? 0;
  }

  enqueueAgentMessageCommitted(
    _provider: Parameters<ApiSessionClient['enqueueAgentMessageCommitted']>[0],
    _body: Parameters<ApiSessionClient['enqueueAgentMessageCommitted']>[1],
    _opts: Parameters<ApiSessionClient['enqueueAgentMessageCommitted']>[2],
  ): Promise<Readonly<{ persisted: boolean; delivered: boolean }>> {
    const target = this.target;
    if (target && !this.flushInFlight) {
      if (typeof target.enqueueAgentMessageCommitted === 'function') {
        return target.enqueueAgentMessageCommitted(_provider, _body, _opts);
      }
      return Promise.resolve({ persisted: false, delivered: false });
    }

    const deferred = createDeferredPromise<Readonly<{ persisted: boolean; delivered: boolean }>>();
    if (this.cancelled) {
      deferred.resolve({ persisted: false, delivered: false });
      return deferred.promise;
    }

    this.pushBufferedCall(
      async (t) => {
        if (typeof t.enqueueAgentMessageCommitted === 'function') {
          deferred.resolve(await t.enqueueAgentMessageCommitted(_provider, _body, _opts));
          return;
        }
        deferred.resolve({ persisted: false, delivered: false });
      },
      { hint: 'enqueueAgentMessageCommitted' },
      { onDrop: () => deferred.resolve({ persisted: false, delivered: false }) },
    );
    return deferred.promise;
  }

  enqueueUserTextMessageCommitted(
    _text: string,
    _opts: Parameters<ApiSessionClient['enqueueUserTextMessageCommitted']>[1],
  ): Promise<Readonly<{ persisted: boolean; delivered: boolean }>> {
    const target = this.target;
    if (target && !this.flushInFlight) {
      return typeof target.enqueueUserTextMessageCommitted === 'function'
        ? target.enqueueUserTextMessageCommitted(_text, _opts)
        : Promise.resolve({ persisted: false, delivered: false });
    }

    const deferred = createDeferredPromise<Readonly<{ persisted: boolean; delivered: boolean }>>();
    if (this.cancelled) {
      deferred.resolve({ persisted: false, delivered: false });
      return deferred.promise;
    }

    this.pushBufferedCall(
      async (t) => {
        deferred.resolve(
          typeof t.enqueueUserTextMessageCommitted === 'function'
            ? await t.enqueueUserTextMessageCommitted(_text, _opts)
            : { persisted: false, delivered: false },
        );
      },
      { hint: 'enqueueUserTextMessageCommitted' },
      { onDrop: () => deferred.resolve({ persisted: false, delivered: false }) },
    );
    return deferred.promise;
  }

  onUserMessage(callback: (data: UserMessage) => boolean | void): void {
    this.userMessageHandlers.push(callback);

    const target = this.target;
    if (target?.onUserMessage && !this.flushInFlight) {
      target.onUserMessage(callback);
    }
  }

  on(eventName: 'metadata-updated', listener: () => void): this {
    this.metadataUpdatedHandlers.add(listener);
    const target = this.target;
    if (target && !this.flushInFlight) {
      try {
        this.bindMetadataUpdatedHandler(target, listener);
      } catch (error) {
        this.metadataUpdatedHandlers.delete(listener);
        throw error;
      }
    }
    return this;
  }

  off(eventName: 'metadata-updated', listener: () => void): this {
    this.metadataUpdatedHandlers.delete(listener);
    if (this.boundMetadataUpdatedHandlers.delete(listener)) {
      this.target?.off?.(eventName, listener);
    }
    return this;
  }

  subscribeExecutionRunActivitySnapshots(
    listener: (activeCount: number) => void,
  ): () => void {
    const subscription: DeferredExecutionRunActivitySubscription = {
      listener,
      unsubscribeTarget: null,
    };
    this.executionRunActivitySubscriptions.add(subscription);

    const target = this.target;
    if (target && !this.flushInFlight) {
      try {
        this.bindExecutionRunActivitySubscription(target, subscription);
      } catch (error) {
        this.executionRunActivitySubscriptions.delete(subscription);
        throw error;
      }
    } else {
      listener(0);
    }

    return () => {
      if (!this.executionRunActivitySubscriptions.delete(subscription)) {
        return;
      }
      subscription.unsubscribeTarget?.();
      subscription.unsubscribeTarget = null;
    };
  }

  subscribeToSessionConnectionState(listener: Parameters<ApiSessionClient['subscribeToSessionConnectionState']>[0]): () => void {
    return this.subscribeToTransport(target => target.subscribeToSessionConnectionState?.(listener) ?? null);
  }

  subscribeToHomeSaving(listener: () => void): () => void {
    return this.subscribeToTransport(target => target.subscribeToHomeSaving?.(listener) ?? null);
  }

  readTurnStartPublication(turnId: string): Promise<void> | undefined {
    return this.target?.readTurnStartPublication?.(turnId);
  }

  readRpcHandlerAvailability(method: string): boolean | undefined {
    return this.target ? this.target.readRpcHandlerAvailability?.(method) : false;
  }

  subscribeToRpcHandlerAvailability(method: string, listener: () => void): () => void {
    return this.subscribeToTransport(target => target.subscribeToRpcHandlerAvailability?.(method, listener) ?? null);
  }

  bindPromptLibraryAccountOperation(read: Parameters<ApiSessionClient['bindPromptLibraryAccountOperation']>[0]): () => void {
    return this.subscribeToTransport(target => target.bindPromptLibraryAccountOperation?.(read) ?? null);
  }

  private subscribeToTransport(bind: (target: DeferredApiSessionTarget) => (() => void) | null): () => void {
    if (this.cancelled) return () => {};
    this.transportSubscriptions.set(bind, null);
    if (this.target) this.bindTransportSubscription(this.target, bind);
    return () => {
      this.transportSubscriptions.get(bind)?.();
      this.transportSubscriptions.delete(bind);
    };
  }

  private bindTransportSubscription(target: DeferredApiSessionTarget, bind: (target: DeferredApiSessionTarget) => (() => void) | null): void {
    const unsubscribe = bind(target);
    if (this.transportSubscriptions.has(bind)) this.transportSubscriptions.set(bind, unsubscribe);
    else unsubscribe?.();
  }

  async enqueueRegisteredSessionStateFieldMutation(
    mutation: RegisteredSessionStateFieldMutationV1,
  ): Promise<void> {
    const target = this.target;
    if (target && !this.flushInFlight) {
      try {
        await this.enqueueRegisteredSessionStateFieldMutationOnTarget(
          target,
          mutation,
        );
      } catch (error) {
        if (mutation.deliveryClass === 'durable_required') {
          throw this.createDurableRegisteredFieldUnavailableError(mutation);
        }
        throw error;
      }
      return;
    }

    if (this.cancelled) {
      if (mutation.deliveryClass === 'durable_required') {
        throw this.createDurableRegisteredFieldUnavailableError(mutation);
      }
      return;
    }

    if (mutation.deliveryClass === 'durable_required') {
      const deferred = createDeferredPromise<void>();
      this.pushBufferedCall(
        async (attachedTarget) => {
          await this.enqueueRegisteredSessionStateFieldMutationOnTarget(
            attachedTarget,
            mutation,
          );
          deferred.resolve();
        },
        { hint: 'enqueueRegisteredSessionStateFieldMutation' },
        {
          onDrop: () => deferred.reject(
            this.createDurableRegisteredFieldUnavailableError(mutation),
          ),
          onError: () => deferred.reject(
            this.createDurableRegisteredFieldUnavailableError(mutation),
          ),
        },
      );
      return deferred.promise;
    }

    this.pushBufferedCall(
      (attachedTarget) =>
        this.enqueueRegisteredSessionStateFieldMutationOnTarget(
          attachedTarget,
          mutation,
        ),
      { hint: 'enqueueRegisteredSessionStateFieldMutation' },
    );
  }

  updateMetadata(_updater: (metadata: Metadata) => Metadata): void | Promise<void> {
    const target = this.target;
    if (target && !this.flushInFlight) {
      return target.updateMetadata(_updater);
    }

    const deferred = createDeferredPromise<void>();
    if (this.cancelled) {
      deferred.resolve();
      return deferred.promise;
    }

    this.pushBufferedCall(
      async (t) => {
        await Promise.resolve(t.updateMetadata(_updater));
        deferred.resolve();
      },
      { hint: 'updateMetadata' },
      {
        onDrop: () => deferred.resolve(),
        onError: (error) => deferred.reject(error),
      },
    );
    return deferred.promise;
  }

  updateAgentState(_updater: (state: AgentState) => AgentState): void | Promise<void> {
    const target = this.target;
    if (target && !this.flushInFlight) {
      return target.updateAgentState(_updater);
    }

    const deferred = createDeferredPromise<void>();
    if (this.cancelled) {
      deferred.resolve();
      return deferred.promise;
    }

    this.pushBufferedCall(
      async (t) => {
        await Promise.resolve(t.updateAgentState(_updater));
        deferred.resolve();
      },
      { hint: 'updateAgentState' },
      {
        onDrop: () => deferred.resolve(),
        onError: (error) => deferred.reject(error),
      },
    );
    return deferred.promise;
  }

  updateAgentStateRequestSettlement(updater: (state: AgentState) => AgentState): Promise<void> {
    const target = this.target;
    if (target && !this.flushInFlight) return target.updateAgentStateRequestSettlement(updater);
    const deferred = createDeferredPromise<void>();
    const unavailable = () => deferred.reject(new Error('Request settlement unavailable before Session attachment'));
    if (this.cancelled) {
      unavailable();
      return deferred.promise;
    }
    this.pushBufferedCall(async attached => {
      await attached.updateAgentStateRequestSettlement(updater);
      deferred.resolve();
    }, { hint: 'updateAgentStateRequestSettlement' }, {
      onDrop: unavailable,
      onError: error => deferred.reject(error),
    });
    return deferred.promise;
  }

  keepAlive(_thinking: boolean, _mode: 'local' | 'remote'): void {
    const target = this.target;
    if (target && !this.flushInFlight) {
      target.keepAlive(_thinking, _mode);
      return;
    }
    if (this.cancelled) return;
    this.pendingPresence = { thinking: _thinking, mode: _mode };
  }

  getMetadataSnapshot(): Metadata | null {
    const target = this.target;
    if (!target) return null;
    return target.getMetadataSnapshot();
  }

  isTranscriptKeptOutsideHome(): boolean {
    return this.target?.isTranscriptKeptOutsideHome?.() ?? false;
  }

  setOwnConversationAddress(address: Parameters<ApiSessionClient['setOwnConversationAddress']>[0]): void {
    this.target?.setOwnConversationAddress?.(address);
  }

  getProjectKey(): Session['projectKey'] {
    return this.target?.getProjectKey?.();
  }

  getFollowedApprovalProfile(): ReturnType<ApiSessionClient['getFollowedApprovalProfile']> {
    return this.target?.getFollowedApprovalProfile?.();
  }

  getProtectedSessionSettings(): ReturnType<ApiSessionClient['getProtectedSessionSettings']> {
    return this.target?.getProtectedSessionSettings?.();
  }

  getPendingMessageEditHoldIds(): readonly string[] | null {
    return this.target?.getPendingMessageEditHoldIds?.() ?? null;
  }

  getAgentStateSnapshot(): AgentState | null {
    return this.target?.getAgentStateSnapshot() ?? null;
  }

  async fetchLatestUserPermissionIntentFromTranscript(
    opts?: { take?: number },
  ): Promise<{ intent: import('@/api/types').PermissionMode; updatedAt: number } | null> {
    const target = this.target;
    if (target && !this.flushInFlight && typeof target.fetchLatestUserPermissionIntentFromTranscript === 'function') {
      return await Promise.resolve(target.fetchLatestUserPermissionIntentFromTranscript(opts));
    }

    return null;
  }

  async refreshSessionSnapshotFromServerBestEffort(opts?: { reason?: 'connect' | 'waitForMetadataUpdate' }): Promise<void> {
    const target = this.target;
    if (target && !this.flushInFlight) {
      if (typeof target.refreshSessionSnapshotFromServerBestEffort === 'function') {
        await target.refreshSessionSnapshotFromServerBestEffort(opts);
      }
      return;
    }

    if (!target && !this.attachPromise) {
      return;
    }

    const deferred = createDeferredPromise<void>();
    if (this.cancelled) {
      deferred.resolve();
      return deferred.promise;
    }

    // Buffer the refresh until attach finishes so callers can reliably wait for a fresh snapshot
    // even when the session client is still in deferred startup mode.
    this.pushBufferedCall(
      async (t) => {
        if (typeof t.refreshSessionSnapshotFromServerBestEffort === 'function') {
          await t.refreshSessionSnapshotFromServerBestEffort(opts);
        }
        deferred.resolve();
      },
      { hint: 'refreshSessionSnapshotFromServerBestEffort' },
      { onDrop: () => deferred.resolve() },
    );
    return deferred.promise;
  }

  async waitForMetadataUpdate(abortSignal?: AbortSignal): Promise<boolean> {
    if (abortSignal?.aborted) return false;
    const target = this.target;
    if (target && !this.flushInFlight) {
      return await Promise.resolve(target.waitForMetadataUpdate(abortSignal));
    }

    const attached = await this.waitForAttach(abortSignal);
    if (!attached) {
      return false;
    }

    const attachedTarget = this.target;
    if (!attachedTarget) {
      return false;
    }
    return await Promise.resolve(attachedTarget.waitForMetadataUpdate(abortSignal));
  }

  async popPendingMessage(): Promise<boolean> {
    return await this.withAttachedTarget((t) => t.popPendingMessage(), false);
  }

  shouldAttemptPendingMaterialization(): boolean {
    return this.target?.shouldAttemptPendingMaterialization?.() ?? true;
  }

  async reconcilePendingProviderInputCustodyBeforeMaterialization(opts?: Readonly<{ beforeClaim?: boolean }>): Promise<boolean> {
    return await this.withAttachedTarget(
      (target) => target.reconcilePendingProviderInputCustodyBeforeMaterialization?.(opts) ?? Promise.resolve(true),
      true,
    );
  }

  /**
   * Fails closed to `unknown` while no target is attached: an unattached binding has no durable
   * Pending authority, and guessing either outcome would either duplicate or destroy a replay seed.
   */
  async readDurableProviderInputAcceptanceV1(
    localId: string,
  ): Promise<DurableProviderInputAcceptanceV1> {
    return await this.withAttachedTarget(
      (target) =>
        target.readDurableProviderInputAcceptanceV1?.(localId)
        ?? Promise.resolve<DurableProviderInputAcceptanceV1>('unknown'),
      'unknown' as DurableProviderInputAcceptanceV1,
    );
  }

  async reconcilePendingQueueState(opts?: { force?: boolean }): Promise<boolean> {
    return await this.withAttachedTarget((t) => t.reconcilePendingQueueState?.(opts) ?? Promise.resolve(false), false);
  }

  async materializeNextPendingMessageSafely(opts?: MaterializeNextPendingOptions): Promise<MaterializeNextPendingResult> {
    const deferred = { type: 'deferred' as const, reason: 'supervisor_offline' as const };
    if (!this.target && !this.attachPromise) return deferred;
    return await this.withAttachedTarget(
      (t) => t.materializeNextPendingMessageSafely?.(opts) ?? Promise.resolve({ type: 'no_pending' as const }),
      deferred,
    );
  }

  async peekPendingMessageQueueV2Count(): Promise<number> {
    return await this.withAttachedTarget((t) => t.peekPendingMessageQueueV2Count(), 0);
  }

  setSessionRuntimeControls(controls: SessionRuntimeControls | null): void {
    this.runtimeControlsSnapshot = controls;
    this.target?.setSessionRuntimeControls(controls);
  }

  async flush(): Promise<void> {
    await this.withAttachedTarget((t) => t.flush(), undefined);
  }

  endSessionAndClose(): Promise<void> {
    const target = this.target;
    if (target && !this.flushInFlight) {
      return typeof target.endSessionAndClose === 'function'
        ? target.endSessionAndClose()
        : Promise.reject(new Error('Attached session target does not support semantic termination'));
    }

    const deferred = createDeferredPromise<void>();
    if (this.cancelled) {
      deferred.reject(new Error('Cannot terminate a cancelled deferred session'));
      return deferred.promise;
    }
    this.pushBufferedCall(
      async (attached) => {
        if (typeof attached.endSessionAndClose !== 'function') {
          throw new Error('Attached session target does not support semantic termination');
        }
        await attached.endSessionAndClose();
        deferred.resolve();
      },
      { hint: 'endSessionAndClose' },
      {
        onDrop: () => deferred.reject(new Error('Deferred semantic session end lost before durable attachment')),
        onError: (error) => deferred.reject(error),
      },
    );
    return deferred.promise;
  }

  async close(): Promise<void> {
    await this.withAttachedTarget((t) => t.close(), undefined);
  }

  wakePendingMaterialization(): void {
    if (this.cancelled) return;
    const target = this.target;
    if (target && !this.flushInFlight) {
      target.wakePendingMaterialization?.();
      return;
    }
    this.pendingWakeDebt = true;
  }

  attach(
    _real: DeferredApiSessionTarget,
    options: DeferredApiSessionAttachOptions = {},
  ): Promise<void> {
    const existingPromise = this.attachPromise;
    if (existingPromise) {
      return existingPromise;
    }

    if (this.cancelled) {
      this.attachPromise = Promise.resolve();
      return this.attachPromise;
    }

    // Establish the delivery barrier before binding any real-session callback.
    // Some observer registrations synchronously publish their current snapshot.
    this.flushInFlight = Promise.resolve();
    this.target = _real;
    this.sessionId = _real.sessionId;

    const preparationAndDrain = Promise.resolve().then(async () => {
      this.assertRetainedTargetObserverSupport(_real);
      for (const [method, handler] of this.registeredHandlers.entries()) {
        _real.rpcHandlerManager.registerHandler(method, handler);
      }
      this.bindRetainedTargetObservers(_real);
      if (this.runtimeControlsSnapshot !== undefined) {
        _real.setSessionRuntimeControls(this.runtimeControlsSnapshot);
      }

      await options.beforeBufferedDrain?.(_real);
      if (this.cancelled) return;

      // Include observers registered while preparation was awaiting authority.
      this.bindRetainedTargetObservers(_real);
      await this.drainBufferedCallsUntilEmpty();
      if (this.cancelled) return;

      // Authority is established and the generic FIFO is empty. Release the
      // delivery barrier before user-input catch-up, presence, and pending wake.
      if (this.flushInFlight === preparationAndDrain) {
        this.flushInFlight = null;
      }
      for (const handler of this.userMessageHandlers) {
        _real.onUserMessage?.(handler);
      }
      const pendingPresence = this.pendingPresence;
      this.pendingPresence = null;
      if (pendingPresence) {
        _real.keepAlive(pendingPresence.thinking, pendingPresence.mode);
      }
      if (this.pendingWakeDebt) {
        this.pendingWakeDebt = false;
        _real.wakePendingMaterialization?.();
      }
    });
    this.flushInFlight = preparationAndDrain;
    const attachPromise = preparationAndDrain
      .then(() => {
        this.flushAttachWaiters(true);
      })
      .catch((error: unknown) => {
        this.detachRetainedTargetObservers(_real);
        if (this.target === _real) {
          this.target = null;
          this.sessionId = this.placeholderSessionId;
        }
        this.flushAttachWaiters(false);
        throw error;
      })
      .finally(() => {
        if (this.flushInFlight === preparationAndDrain) {
          this.flushInFlight = null;
        }
      });
    const retryableAttachPromise = attachPromise.catch((error: unknown) => {
      this.attachPromise = null;
      throw error;
    });
    this.attachPromise = retryableAttachPromise;
    return retryableAttachPromise;
  }

  cancel(): void {
    if (this.cancelled) return;
    this.cancelled = true;
    this.pendingPresence = null;
    this.pendingWakeDebt = false;
    const target = this.target;
    if (target) {
      this.detachRetainedTargetObservers(target);
    }
    this.transportSubscriptions.clear();

    const entries = this.takeBufferedEntries();

    for (const entry of entries) {
      try {
        entry.onDrop?.();
      } catch {
        // ignore
      }
    }

    this.flushAttachWaiters(false);
  }

  getBufferStats(): DeferredSessionBufferStats {
    return {
      entryCount: this.buffer.length - this.bufferHead,
      approxBytes: this.bufferBytes,
      overflowed: this.overflowed,
    };
  }

  private takeBufferedEntries(): DeferredSessionBufferEntry<DeferredApiSessionTarget>[] {
    const entries: DeferredSessionBufferEntry<DeferredApiSessionTarget>[] = [];
    for (let index = this.bufferHead; index < this.buffer.length; index += 1) {
      const entry = this.buffer[index];
      if (entry) entries.push(entry);
    }
    this.buffer = [];
    this.bufferHead = 0;
    this.bufferBytes = 0;
    return entries;
  }

  private async flushBufferedCalls(): Promise<void> {
    const target = this.target;
    if (!target) return;

    const entries = this.takeBufferedEntries();

    let hadError = false;
    for (const entry of entries) {
      try {
        await Promise.resolve(entry.flush(target));
      } catch (error) {
        hadError = true;
        try {
          if (entry.onError) entry.onError(error);
          else entry.onDrop?.();
        } catch {
          // ignore
        }
      }
    }
    if (hadError) {
      this.flushHadErrors = true;
    }
  }

  private bindRetainedTargetObservers(target: DeferredApiSessionTarget): void {
    this.assertRetainedTargetObserverSupport(target);
    for (const listener of this.metadataUpdatedHandlers) {
      this.bindMetadataUpdatedHandler(target, listener);
    }
    for (const subscription of this.executionRunActivitySubscriptions) {
      this.bindExecutionRunActivitySubscription(target, subscription);
    }
    for (const [bind, unsubscribe] of this.transportSubscriptions) {
      if (!unsubscribe) this.bindTransportSubscription(target, bind);
    }
  }

  private assertRetainedTargetObserverSupport(
    target: DeferredApiSessionTarget,
  ): void {
    if (
      this.metadataUpdatedHandlers.size > 0 &&
      (
        typeof target.on !== 'function' ||
        typeof target.off !== 'function'
      )
    ) {
      throw new Error(
        'Attached session target does not support metadata observer binding and detachment',
      );
    }
    if (
      this.executionRunActivitySubscriptions.size > 0 &&
      typeof target.subscribeExecutionRunActivitySnapshots !== 'function'
    ) {
      throw new Error(
        'Attached session target does not support execution activity snapshots',
      );
    }
  }

  private bindMetadataUpdatedHandler(
    target: DeferredApiSessionTarget,
    listener: () => void,
  ): void {
    if (this.boundMetadataUpdatedHandlers.has(listener)) {
      return;
    }
    if (
      typeof target.on !== 'function' ||
      typeof target.off !== 'function'
    ) {
      throw new Error(
        'Attached session target does not support metadata observer binding and detachment',
      );
    }

    this.boundMetadataUpdatedHandlers.add(listener);
    try {
      target.on('metadata-updated', listener);
    } catch (error) {
      this.boundMetadataUpdatedHandlers.delete(listener);
      throw error;
    }
  }

  private bindExecutionRunActivitySubscription(
    target: DeferredApiSessionTarget,
    subscription: DeferredExecutionRunActivitySubscription,
  ): void {
    if (subscription.unsubscribeTarget) {
      return;
    }
    if (typeof target.subscribeExecutionRunActivitySnapshots !== 'function') {
      throw new Error(
        'Attached session target does not support execution activity snapshots',
      );
    }

    const unsubscribeTarget =
      target.subscribeExecutionRunActivitySnapshots(subscription.listener);
    if (!this.executionRunActivitySubscriptions.has(subscription)) {
      unsubscribeTarget();
      return;
    }
    subscription.unsubscribeTarget = unsubscribeTarget;
  }

  private detachRetainedTargetObservers(target: DeferredApiSessionTarget): void {
    for (const [bind, unsubscribe] of this.transportSubscriptions) {
      unsubscribe?.();
      // Attachment can be retried; only retire the target binding here.
      this.transportSubscriptions.set(bind, null);
    }
    for (const listener of this.boundMetadataUpdatedHandlers) {
      target.off?.('metadata-updated', listener);
    }
    this.boundMetadataUpdatedHandlers.clear();

    for (const subscription of this.executionRunActivitySubscriptions) {
      subscription.unsubscribeTarget?.();
      subscription.unsubscribeTarget = null;
    }
  }

  private async enqueueRegisteredSessionStateFieldMutationOnTarget(
    target: DeferredApiSessionTarget,
    mutation: RegisteredSessionStateFieldMutationV1,
  ): Promise<void> {
    if (typeof target.enqueueRegisteredSessionStateFieldMutation !== 'function') {
      throw new Error(
        'Attached session target does not support registered session-state mutations',
      );
    }
    await target.enqueueRegisteredSessionStateFieldMutation(
      mutation.sessionId === this.placeholderSessionId
        ? { ...mutation, sessionId: target.sessionId }
        : mutation,
    );
  }

  private createDurableRegisteredFieldUnavailableError(
    mutation: RegisteredSessionStateFieldMutationV1,
  ): DurableRegisteredSessionStateFieldDeliveryUnavailableError {
    return new DurableRegisteredSessionStateFieldDeliveryUnavailableError({
      ok: false,
      reason: 'durable_delivery_unavailable',
      fieldId: mutation.fieldId,
      deliveryClass: 'durable_required',
    });
  }

  private enqueueSessionEventCommittedOnTarget(
    target: DeferredApiSessionTarget,
    event: Parameters<ApiSessionClient['enqueueSessionEventCommitted']>[0],
    id?: string,
  ): Promise<Readonly<{ persisted: boolean; delivered: boolean }>> {
    if (typeof target.enqueueSessionEventCommitted !== 'function') {
      return Promise.reject(
        new Error('Attached session target does not support committed session-event admission'),
      );
    }
    return target.enqueueSessionEventCommitted(event, id);
  }

  private async drainBufferedCallsUntilEmpty(): Promise<void> {
    const target = this.target;
    if (!target) return;

    while (!this.cancelled) {
      if (this.overflowed && !this.overflowWarningSent) {
        this.overflowWarningSent = true;
        try {
          await this.enqueueSessionEventCommittedOnTarget(target, {
            type: 'message',
            message: '[startup-buffer-overflow] Buffered startup events were dropped due to memory limits.',
          });
        } catch {
          // ignore
        }
      }

      if (this.flushHadErrors && !this.flushErrorWarningSent) {
        this.flushErrorWarningSent = true;
        try {
          await this.enqueueSessionEventCommittedOnTarget(target, {
            type: 'message',
            message: '[startup-buffer-flush-error] Some buffered startup events failed to flush; continuing in best-effort mode.',
          });
        } catch {
          // ignore
        }
      }

      if (this.buffer.length - this.bufferHead === 0) return;
      await this.flushBufferedCalls();
    }
  }

  private async withAttachedTarget<T>(
    fn: (target: DeferredApiSessionTarget) => Promise<T> | T,
    fallback: T,
  ): Promise<T> {
    if (this.cancelled) return fallback;

    const target = this.target;
    if (target && !this.flushInFlight) {
      return await Promise.resolve(fn(target));
    }

    const inFlight = this.attachPromise;
    if (inFlight) {
      try {
        await inFlight;
      } catch {
        // ignore
      }
    }

    const after = this.target;
    if (!after) return fallback;
    return await Promise.resolve(fn(after));
  }

  private async waitForAttach(abortSignal?: AbortSignal): Promise<boolean> {
    if (this.cancelled) return false;
    if (this.target) return true;
    if (abortSignal?.aborted) return false;

    return await new Promise<boolean>((resolve) => {
      let settled = false;
      const finish = (attached: boolean) => {
        if (settled) return;
        settled = true;
        abortSignal?.removeEventListener('abort', onAbort);
        resolve(attached);
      };
      const onAbort = () => finish(false);

      this.attachWaiters.push(finish);
      abortSignal?.addEventListener('abort', onAbort, { once: true });

      if (this.cancelled) {
        finish(false);
      } else if (this.target) {
        finish(true);
      } else if (abortSignal?.aborted) {
        finish(false);
      }
    });
  }

  private flushAttachWaiters(attached: boolean): void {
    const waiters = this.attachWaiters;
    this.attachWaiters = [];
    for (const waiter of waiters) {
      try {
        waiter(attached);
      } catch {
        // ignore
      }
    }
  }

  private pushBufferedCall(
    flush: (target: DeferredApiSessionTarget) => void | Promise<void>,
    opts: { hint: string },
    extra?: { onDrop?: () => void; onError?: (error: unknown) => void },
  ): void {
    const approxBytes = approxBytesForHint(opts.hint);
    this.buffer.push({ approxBytes, flush, onDrop: extra?.onDrop, onError: extra?.onError });
    this.bufferBytes += approxBytes;

    this.enforceBufferLimits();
  }

  private enforceBufferLimits(): void {
    const { maxEntries, maxBytes } = this.limits;

    while ((this.buffer.length - this.bufferHead) > maxEntries || this.bufferBytes > maxBytes) {
      if (this.bufferHead >= this.buffer.length) break;
      const dropped = this.buffer[this.bufferHead];
      this.buffer[this.bufferHead] = undefined;
      this.bufferHead += 1;
      if (!dropped) continue;
      this.bufferBytes -= dropped.approxBytes;
      if (!this.overflowed) {
        this.overflowed = true;
      }
      try {
        dropped.onDrop?.();
      } catch {
        // ignore
      }
    }

    if (this.bufferHead >= this.buffer.length) {
      this.buffer = [];
      this.bufferHead = 0;
    } else if (this.bufferHead >= 64 && this.bufferHead * 2 >= this.buffer.length) {
      this.buffer = this.buffer.slice(this.bufferHead);
      this.bufferHead = 0;
    }
  }
}

function createDeferredPromise<T>(): { promise: Promise<T>; resolve: (value: T) => void; reject: (reason?: unknown) => void } {
  let resolveFn: ((value: T) => void) | null = null;
  let rejectFn: ((reason?: unknown) => void) | null = null;
  const promise = new Promise<T>((resolve, reject) => {
    resolveFn = resolve;
    rejectFn = reject;
  });
  return {
    promise,
    resolve: (value: T) => resolveFn?.(value),
    reject: (reason?: unknown) => rejectFn?.(reason),
  };
}

function approxBytesForHint(hint: string): number {
  // Conservative fixed estimate to avoid JSON.stringify overhead in hot paths.
  // This is only used for best-effort buffer limit enforcement.
  return 64 + hint.length;
}
