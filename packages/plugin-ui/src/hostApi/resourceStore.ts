import { createCanonicalJsonSigningInput, isPluginError, readPluginErrorRequestIdV1, type PluginErrorData, type Disposable } from '@happier-dev/plugin-sdk';
import { projectActionFailureCauseV1 } from '@happier-dev/plugin-sdk/errors';
import type {
  PluginUiHostApi,
  ResourceContent,
  ResourceSubscriptionEvent,
} from '@happier-dev/plugin-sdk/ui';

import { settleResourceWatchTermination } from './watchTermination.js';

type PluginDiagnosticData = Parameters<PluginUiHostApi['diagnostic']>[0];

import {
  HAPPIER_RENDERABLE_IMAGE_CONTENT_TYPE,
  materializeHappierRenderableImage,
} from '../presentation/content/renderableImage.js';

export type PluginUiResourceReference = Parameters<PluginUiHostApi['readResource']>[0];
/** Same-process producers invalidate without acquiring bytes to manufacture a digest hint. */
type PluginUiResourceClientEvent = ResourceSubscriptionEvent | Readonly<{
  kind: 'invalidated'; digest?: undefined; contentIdentity?: object;
  messageSeqs?: readonly number[];
  /** Transport recovery replaces an interrupted read; ordinary pushes coalesce. */
  supersede?: true;
}> | Readonly<{ kind: 'watch-refused'; code: string }>;

/**
 * The smallest client boundary the mounted Resource store needs. Surface host
 * APIs adapt to it at their private edge; contextual consumers bind the same
 * contract directly without manufacturing a Surface identity.
 */
export type PluginUiResourceClient = Readonly<{
  /** Finite continuation pages arrive on the demanded watch; reads supply only the initial window. */
  delivery?: 'pages';
  /** Live watch establishment settles the initial baseline without firing an eager initial readResource. */
  skipInitialReadOnLiveWatch?: true | ((resource: PluginUiResourceReference) => boolean);
  readResource: (resource: PluginUiResourceReference,
    options?: Parameters<PluginUiHostApi['readResource']>[1] & Readonly<{
      /** Host-private progress is admitted by this read's existing entry and lifetime. */
      onProgress?: (value: ResourceContent) => void;
      /** Host-private, retained presentation of this read's terminal failure. */
      onFailureContent?: (value: ResourceContent) => void;
    }>) => ReturnType<PluginUiHostApi['readResource']>;
  /** A host client may normalize Action-specific semantic input through its canonical owner. */
  resourceKey?: (resource: PluginUiResourceReference) => string;
  /** Same-process immutable facts already reconciled by their producer. Wire clients use the byte digest. */
  contentIdentity?: (content: ResourceContent) => object | undefined;
  /**
   * Contextual app clients may attach the admitted byte digest or same-process
   * identity to the disposable. The public Host API need not synthesize it.
   */
  watchResource?: (resource: PluginUiResourceReference, listener: (event: PluginUiResourceClientEvent) => void,
    options?: Parameters<PluginUiHostApi['watchResource']>[2]) => Promise<
    Disposable & Readonly<{ admittedDigest?: string; admittedIdentity?: object; initialSnapshot?: ResourceContent }>
  >;
  /** Host-private Machine push/reconnect signal for a refused transient watch admission. */
  onWatchRecovery?: (listener: () => void) => Disposable;
  /**
   * The author-facing diagnostic channel for this mount. A refused renderable
   * image is invisible on every user-facing surface by design, so without this
   * the author of the image has no way to learn that a bound rejected it.
   */
  diagnostic?: PluginUiHostApi['diagnostic'];
}>;

/**
 * Adapt the public Surface host API once at the surface boundary. The store
 * itself deliberately has no knowledge of `version()` or any unrelated host
 * method, so a non-Surface contextual mount uses the same Resource owner.
 *
 * Watch admission is deliberately NOT sampled from `version().methods` here.
 * That list is the stable structural set admitted for the mount, while the
 * method call itself owns transient daemon availability. The host therefore
 * decides each open attempt: `unsupported_method` when the mount can never
 * serve the subscription, or `unavailable` while the daemon cannot serve it
 * yet. Both transports refuse an unadvertised method locally, so this costs no
 * round trip.
 */
export function createPluginUiHostApiResourceClient(
  hostApi: PluginUiHostApi,
): PluginUiResourceClient {
  const watchResource = typeof hostApi.watchResource === 'function'
    ? hostApi.watchResource.bind(hostApi)
    : undefined;
  const diagnostic = typeof hostApi.diagnostic === 'function'
    ? hostApi.diagnostic.bind(hostApi)
    : undefined;
  return Object.freeze({
    readResource: hostApi.readResource.bind(hostApi),
    ...(watchResource ? { watchResource } : {}),
    ...(diagnostic ? { diagnostic } : {}),
  });
}

export type PluginUiResourceError = Readonly<Pick<PluginErrorData, 'details' | 'failureCause' | 'effectAttempted'> & {
  code?: string;
  requestId?: string;
  /** Preserve the producer's retry decision when a host joins this read. */
  retryable?: boolean;
  /** A settled mount prerequisite prevented the Resource from being dispatched. */
  readinessCause?: 'machine_not_ready' | 'requester_not_ready';
  /**
   * Host-provided machine-readable detail for a generic public error code.
   * For example, the mounted `unavailable` envelope distinguishes an
   * undeclared Resource from an offline daemon transport here.
   */
  diagnostics?: readonly string[];
  message: string;
}>;

/**
 * The author-facing Resource state. Value, freshness, pending work, error and
 * subscription status are deliberately independent: a refresh failure must not
 * erase an admitted value just to express that it is stale.
 */
export type PluginUiResourceSnapshot = Readonly<{
  value?: ResourceContent;
  /** Wire content digest; same-process typed content need not materialize its transport. */
  digest?: string;
  freshness: 'unknown' | 'fresh' | 'stale';
  pending: 'idle' | 'initial' | 'refresh';
  error?: PluginUiResourceError;
  subscription: 'unsupported' | 'establishing' | 'live' | 'reconnecting' | 'ended';
}>;

/** Keep one descriptor identity for consumers sharing the same admitted model. */
export type PluginUiResourceProjection<T> = Readonly<{
  decode(content: ResourceContent, previous: T | undefined, source: 'read' | 'pages'): T;
}>;

export type PluginUiResourceProjectionSnapshot<T> = Readonly<Omit<PluginUiResourceSnapshot, 'value'> & {
  value?: T;
}>;

export type PluginUiResourceSelection<T> = Readonly<{
  getSnapshot(): T;
  subscribe(listener: () => void, live: boolean): () => void;
  refresh(options?: PluginUiResourceRefreshOptions): Promise<void>;
}>;

/** Explicit recovery may retire an unresolved read; ordinary invalidations coalesce. */
export type PluginUiResourceRefreshOptions = Readonly<{
  supersede?: boolean;
  /** Continue a finite host-owned window on explicit demand. */
  continuation?: boolean;
}>;

/** The artifact-local currentness facade consumed by this mounted Resource store. */
export type PluginUiResourceAccountLifetime = Readonly<{
  isCurrent(): boolean;
  onRetire(cancel: () => void): Disposable;
}>;

export type PluginUiResourceEntry = Readonly<{
  getSnapshot(): PluginUiResourceSnapshot;
  subscribe(listener: (messageSeqs?: readonly number[]) => void, live: boolean): () => void;
  /** Settles after this refresh and its queued convergence reads, including failure or retirement. */
  refresh(options?: PluginUiResourceRefreshOptions): Promise<PluginUiResourceSnapshot>;
  select<T, Selected>(projection: PluginUiResourceProjection<T>,
    selector: (snapshot: PluginUiResourceProjectionSnapshot<T>) => Selected): PluginUiResourceSelection<Selected>;
}>;

export type PluginUiResourceStore = Readonly<{
  getEntry(resource: PluginUiResourceReference): PluginUiResourceEntry;
  /** Host-private declaration placement; omission preserves daemon admission. */
  requiresMachine?: (resource: PluginUiResourceReference) => boolean;
  dispose(): void;
}>;

type MutableEntry = {
  readonly key: string;
  readonly resource: PluginUiResourceReference;
  readonly deferInitialReadOnLiveWatch: boolean;
  facade?: PluginUiResourceEntry;
  readonly listeners: Set<(messageSeqs?: readonly number[]) => void>;
  readonly projections: Map<object, Readonly<{ update(snapshot: PluginUiResourceSnapshot): void; getSnapshot(): unknown }>>;
  snapshot: PluginUiResourceSnapshot;
  contentSource: 'read' | 'pages';
  subscriberCount: number;
  liveSubscriberCount: number;
  disposed: boolean;
  reading: boolean;
  readQueued: boolean;
  /** Whether a queued invalidation read must converge after a transient failure. */
  readQueuedRetryOnFailure: boolean;
  /**
   * An establishment digest can satisfy a queued resync when the in-flight
   * baseline read lands on those exact bytes. `null` means a normal refresh
   * must always run. Invalidations deliberately never populate this field:
   * their digest is only a convergence hint, not byte authority.
   */
  readQueuedExpectedDigest: string | null;
  readController: AbortController | null;
  refreshWaiters: Set<(snapshot: PluginUiResourceSnapshot) => void>;
  queuedRefreshWaiters: Set<(snapshot: PluginUiResourceSnapshot) => void>;
  watchController: AbortController | null;
  watch: Disposable | null;
  watchEstablishing: boolean;
  watchUnsupported: boolean;
  /** A terminal protocol/failure arm is not retried for this mount scope. */
  watchFailureTerminal: boolean;
  watchRecovery: Disposable | null;
  rereadRetryTimer: ReturnType<typeof setTimeout> | null;
  rereadRetryAttempts: number;
};

const RESOURCE_REREAD_RETRY_BACKOFF_MS = [250, 1_000, 2_500, 5_000] as const;

/**
 * A bare Resource id is shorthand for the mounted plugin's contribution. Turn
 * it into that exact qualified identity before it reaches the store or host
 * API so alternate public spellings share one entry, read, watch, and
 * last-known-good/currentness owner. Without the mounted plugin identity,
 * preserve a bare id as distinct rather than guessing a cross-plugin alias.
 */
export function normalizePluginUiResourceReference(
  reference: PluginUiResourceReference,
  mountedPluginId: string | null,
): PluginUiResourceReference {
  if (typeof reference === 'string') {
    return mountedPluginId === null
      ? reference
      : Object.freeze({ pluginId: mountedPluginId, localId: reference });
  }
  return reference;
}

export function pluginUiResourceReferenceKey(
  reference: PluginUiResourceReference,
  mountedPluginId: string | null,
): string {
  const normalized = normalizePluginUiResourceReference(reference, mountedPluginId);
  return typeof normalized === 'string'
    ? `bare:${normalized}`
    : 'hostRead' in normalized
      ? `host:${normalized.hostRead}\u0000${createCanonicalJsonSigningInput(
        normalized.hostRead === 'machines.services.logs' || normalized.hostRead === 'deployments.logs'
          || normalized.hostRead === 'telemetry.capture' ? normalized : normalized.input)}`
      : `qualified:${normalized.pluginId}\u0000${normalized.localId}`;
}

/** The author-readable name of a Resource; the entry key is a NUL-joined map key. */
export function pluginUiResourceReferenceLabel(reference: PluginUiResourceReference): string {
  return typeof reference === 'string'
    ? reference
    : 'hostRead' in reference ? reference.hostRead : `${reference.pluginId}/${reference.localId}`;
}

function readError(error: unknown): PluginUiResourceError {
  const candidate = error && typeof error === 'object'
    ? error as Readonly<{ code?: unknown; diagnostics?: unknown; message?: unknown; retryable?: unknown;
      failureCause?: unknown; requestId?: unknown; effectAttempted?: unknown }>
    : null;
  const pluginError = isPluginError(error) ? error : undefined;
  const failureCause = candidate?.failureCause ?? pluginError?.data.failureCause;
  const requestId = typeof candidate?.requestId === 'string' ? candidate.requestId : readPluginErrorRequestIdV1(error);
  const effectAttempted = candidate?.effectAttempted ?? pluginError?.data.effectAttempted
    ?? (pluginError?.details && typeof pluginError.details === 'object' && !Array.isArray(pluginError.details)
      && 'effectAttempted' in pluginError.details
      ? pluginError.details.effectAttempted : undefined);
  // React Native adapters carry the bounded codes directly, while the
  // hosted-web SDK client preserves them in typed `PluginDiagnosticData`
  // objects. Normalize only that stable code in the Resource state so callers
  // can distinguish an undeclared Resource from a transport outage without a
  // second error parser or an adapter-specific branch.
  const diagnostics = Array.isArray(candidate?.diagnostics)
    ? candidate.diagnostics.flatMap((diagnostic) => {
      if (typeof diagnostic === 'string' && diagnostic.trim().length > 0) return [diagnostic];
      if (!diagnostic || typeof diagnostic !== 'object' || Array.isArray(diagnostic)) return [];
      const code = (diagnostic as Readonly<{ code?: unknown }>).code;
      return typeof code === 'string' && code.trim().length > 0 ? [code] : [];
    })
    : [];
  return Object.freeze({
    ...(typeof candidate?.code === 'string' ? { code: candidate.code } : {}),
    ...(typeof candidate?.retryable === 'boolean' ? { retryable: candidate.retryable } : {}),
    ...(pluginError?.details === undefined ? {} : { details: pluginError.details }),
    ...(failureCause === undefined ? {} : { failureCause: projectActionFailureCauseV1({ failureCause }) }),
    ...(requestId === undefined ? {} : { requestId }),
    ...(typeof effectAttempted === 'boolean' ? { effectAttempted } : {}),
    ...(diagnostics.length > 0 ? { diagnostics: Object.freeze(diagnostics) } : {}),
    message: typeof candidate?.message === 'string'
      ? candidate.message
      : 'Plugin UI resource is unavailable.',
  });
}

function classifyWatchOpenFailure(error: unknown): Readonly<{
  unsupported: boolean;
  retryable: boolean;
}> {
  const candidate = error && typeof error === 'object'
    ? error as Readonly<{ code?: unknown; retryable?: unknown }>
    : null;
  const code = candidate?.code;
  const unsupported = code === 'unsupported_method'
    || code === 'unsupported_host_method'
    || code === 'plugin_ui_method_unavailable'
    || code === 'plugin_resource_transport_not_supported';
  return {
    unsupported,
    retryable: candidate?.retryable === false ? false : !unsupported,
  };
}

function isRetryableResourceReadFailure(error: unknown): boolean {
  const candidate = error && typeof error === 'object'
    ? error as Readonly<{ retryable?: unknown }>
    : null;
  return candidate?.retryable !== false;
}

const LOST_RESOURCE_READ_AUTHORITY_CODES: ReadonlySet<string> = new Set([
  'denied',
  'permission_denied',
  'deployment_access_denied',
  'credential_scope_denied',
  'action_disabled',
  'action_forbidden',
  'action_home_signed_out',
  'stale_surface',
  'expired_resource',
  'plugin_resource_session_access_unavailable',
  'plugin_resource_context_unavailable',
  'plugin_resource_path_denied',
  'plugin_generation_stale',
  'plugin_surface_retired',
  'plugin_resource_not_found',
]);

function readLostResourceReadAuthorityCode(error: PluginUiResourceError): string | undefined {
  // Public subscription refusals and the daemon's exact contextual admission
  // failures invalidate disclosed bytes. Retryability alone is not authority:
  // a sleeping transport may be nonretryable for this invocation.
  if (error.code !== undefined && LOST_RESOURCE_READ_AUTHORITY_CODES.has(error.code)) {
    return error.code;
  }
  const diagnostics = error.diagnostics;
  if (diagnostics !== undefined) {
    for (let i = 0; i < diagnostics.length; i += 1) {
      const code = diagnostics[i]!;
      if (LOST_RESOURCE_READ_AUTHORITY_CODES.has(code)) return code;
    }
  }
  return undefined;
}

function hasLostResourceReadAuthority(error: PluginUiResourceError): boolean {
  return readLostResourceReadAuthorityCode(error) !== undefined;
}

/** Whether the Resource owner has withdrawn authority to disclose retained output. */
export function isPluginUiResourceReadAuthorityLost(snapshot: PluginUiResourceSnapshot): boolean {
  return snapshot.error !== undefined && hasLostResourceReadAuthority(snapshot.error);
}

function sameError(
  left: PluginUiResourceError | undefined,
  right: PluginUiResourceError | undefined,
): boolean {
  return left === right || (
    left?.code === right?.code
    && left?.retryable === right?.retryable
    && left?.requestId === right?.requestId
    && left?.effectAttempted === right?.effectAttempted
    && (left?.failureCause === right?.failureCause || (left?.failureCause !== undefined && right?.failureCause !== undefined
      && createCanonicalJsonSigningInput(left.failureCause) === createCanonicalJsonSigningInput(right.failureCause)))
    && (left?.details === right?.details || (left?.details !== undefined && right?.details !== undefined
      && createCanonicalJsonSigningInput(left.details) === createCanonicalJsonSigningInput(right.details)))
    && left?.message === right?.message
    && left?.diagnostics?.length === right?.diagnostics?.length
    && left?.diagnostics?.every((diagnostic, index) => diagnostic === right?.diagnostics?.[index]) !== false
  );
}

function sameSnapshot<T>(left: PluginUiResourceProjectionSnapshot<T>, right: PluginUiResourceProjectionSnapshot<T>): boolean {
  return left.value === right.value
    && left.digest === right.digest
    && left.freshness === right.freshness
    && left.pending === right.pending
    && left.subscription === right.subscription
    && sameError(left.error, right.error);
}

function initialSnapshot(): PluginUiResourceSnapshot {
  return Object.freeze({
    freshness: 'unknown' as const,
    pending: 'initial' as const,
    subscription: 'unsupported' as const,
  });
}

/**
 * Create the one Resource state owner for one mounted client. `client` is
 * intentionally retained by identity, not copied into an author-visible key;
 * a replacement controller cannot publish into the prior mount's store.
 */
export function createPluginUiResourceStore(input: Readonly<{
  client: PluginUiResourceClient;
  accountLifetime?: PluginUiResourceAccountLifetime | null;
  pluginId?: string;
  /** Host-private dependency release at this entry's existing demand/retirement boundary. */
  onDemandEnd?: (resource: PluginUiResourceReference) => void;
}>): PluginUiResourceStore & Readonly<{
  /** Withdraw or replace retained content on a host-owned authority change. */
  replaceRetainedValues(replace: (value: ResourceContent, refreshIfDemanded: () => void, key: string) => ResourceContent): void;
}> {
  const accountLifetime = input.accountLifetime ?? null;
  const pluginId = input.pluginId ?? null;
  const entries = new Map<string, MutableEntry>();
  let disposed = false;
  let accountRetirement: Readonly<{ dispose(): void }> | undefined;

  const isStoreCurrent = (): boolean => !disposed && (accountLifetime?.isCurrent() ?? true);
  const isEntryCurrent = (entry: MutableEntry): boolean => !entry.disposed && isStoreCurrent();
  const contentIdentity = (value: ResourceContent | undefined) => value && input.client.contentIdentity?.(value);
  const sameContent = (left: ResourceContent | undefined, right: ResourceContent | undefined): boolean => {
    if (left === right) return true;
    if (!left || !right) return false;
    const leftIdentity = contentIdentity(left);
    const rightIdentity = contentIdentity(right);
    return leftIdentity || rightIdentity ? leftIdentity !== undefined && leftIdentity === rightIdentity
      : left.digest === right.digest;
  };

  /** Fire-and-forget: a diagnostic sink must never fail a Resource read. */
  function reportDiagnostic(data: PluginDiagnosticData): void {
    try {
      input.client.diagnostic?.(data);
    } catch {
      // The mounted host owns delivery; a sink failure cannot change the
      // Resource state this read just resolved.
    }
  }

  function publish(entry: MutableEntry, next: PluginUiResourceSnapshot, deferredListeners?: Set<() => void>): void {
    const previousError = entry.snapshot.error;
    const previousLoss = previousError && readLostResourceReadAuthorityCode(previousError);
    // Pending work, control events and transport failures do not re-admit
    // withdrawn bytes. Only admitValue introduces a freshly admitted value,
    // including progress and a successful empty read.
    if (!entry.disposed && previousError && previousLoss !== undefined
      && !(next.value !== undefined && next.freshness === 'fresh')
      && !(next.error && hasLostResourceReadAuthority(next.error))) {
      next = { ...next, error: next.error ? Object.freeze({ ...next.error,
        diagnostics: Object.freeze([...(next.error.diagnostics ?? []), previousLoss]),
      }) : previousError };
    }
    if (sameSnapshot(entry.snapshot, next)) return;
    entry.snapshot = Object.freeze(next);
    // Reset withdrawn baselines even if no consumer reads the refusal. Author
    // decoders run only on snapshot demand, after a facade checks admission.
    if (entry.snapshot.value === undefined) {
      for (const projection of entry.projections.values()) projection.update(entry.snapshot);
    }
    for (const listener of [...entry.listeners]) {
      if (deferredListeners) deferredListeners.add(listener);
      else listener();
    }
  }

  function getProjection<T>(entry: MutableEntry, projection: PluginUiResourceProjection<T>) {
    const existing = entry.projections.get(projection);
    if (existing) {
      // The descriptor identity associates its value type with this entry's cell.
      return existing as Readonly<{ getSnapshot(): PluginUiResourceProjectionSnapshot<T> }>;
    }
    let attemptedContent: ResourceContent | undefined;
    let value: T | undefined;
    let decodeError: PluginUiResourceError | undefined;
    let sourceSnapshot: PluginUiResourceSnapshot | undefined;
    let snapshot: PluginUiResourceProjectionSnapshot<T> = Object.freeze({ freshness: 'unknown', pending: 'initial', subscription: 'unsupported' });
    const cell = {
      getSnapshot() {
        cell.update(entry.snapshot);
        return snapshot;
      },
      update(next: PluginUiResourceSnapshot): void {
        if (next === sourceSnapshot) return;
        sourceSnapshot = next;
        if (next.value === undefined) {
          attemptedContent = undefined;
          value = undefined;
          decodeError = undefined;
        } else if (next.value !== attemptedContent) {
          attemptedContent = next.value;
          try {
            value = projection.decode(next.value, value, entry.contentSource);
            decodeError = undefined;
          } catch (error) {
            decodeError = readError(error);
          }
        }
        const { value: _bytes, ...dimensions } = next;
        const projected = { ...dimensions, ...(value === undefined ? {} : { value }),
          ...(!decodeError || next.error ? {} : { error: decodeError,
            freshness: value === undefined ? 'unknown' as const : 'stale' as const }),
        };
        if (!sameSnapshot(snapshot, projected)) snapshot = Object.freeze(projected);
      },
    };
    entry.projections.set(projection, cell);
    return cell;
  }

  function settleRefreshWaiters(entry: MutableEntry, queued = false, code?: string): void {
    const waiters = queued ? entry.queuedRefreshWaiters : entry.refreshWaiters;
    const snapshot = code ? Object.freeze({ ...entry.snapshot, pending: 'idle' as const,
      freshness: entry.snapshot.value === undefined ? 'unknown' as const : 'stale' as const,
      error: Object.freeze({ code, message: 'Resource operation was retired.' }),
    }) : entry.snapshot;
    for (const resolve of waiters) resolve(snapshot);
    waiters.clear();
  }

  /**
   * A refused watch's typed failure explains why the subscription is
   * reconnecting. Finite reads in that window neither repair nor erase it; a
   * live watch retires it. Lost read authority is withdrawn, never retained.
   */
  function heldWatchRefusal(snapshot: PluginUiResourceSnapshot): Pick<PluginUiResourceSnapshot, 'error'> {
    return snapshot.subscription === 'reconnecting' && snapshot.error && !hasLostResourceReadAuthority(snapshot.error)
      ? { error: snapshot.error } : {};
  }

  function snapshotForPending(entry: MutableEntry, pending: 'initial' | 'refresh'): PluginUiResourceSnapshot {
    const previous = entry.snapshot;
    const hasValue = previous.value !== undefined;
    return {
      ...(hasValue ? { value: previous.value, digest: previous.digest } : {}),
      freshness: hasValue ? 'stale' : 'unknown',
      pending,
      ...heldWatchRefusal(previous),
      subscription: previous.subscription,
    };
  }

  function clearWatchRecovery(entry: MutableEntry): void {
    entry.watchRecovery?.dispose();
    entry.watchRecovery = null;
  }

  function clearRereadRetry(entry: MutableEntry): void {
    if (entry.rereadRetryTimer !== null) {
      clearTimeout(entry.rereadRetryTimer);
      entry.rereadRetryTimer = null;
    }
    entry.rereadRetryAttempts = 0;
  }

  function stopWatch(entry: MutableEntry, terminal: boolean): void {
    // A watch wake waiting behind a finite read has not admitted its next
    // read yet. Static retention keeps that finite read, not withdrawn live
    // demand. Explicit refresh Actions retain their queued waiters.
    if (entry.liveSubscriberCount === 0 && entry.queuedRefreshWaiters.size === 0) {
      entry.readQueued = false;
      entry.readQueuedRetryOnFailure = false;
      entry.readQueuedExpectedDigest = null;
    }
    const hadWatchLifecycle = entry.watch !== null
      || entry.watchEstablishing
      || entry.watchRecovery !== null;
    clearWatchRecovery(entry);
    // A reread retry is meaningful only while this exact watch remains live.
    // Terminal watch events, zero subscribers, disposal, and Account retirement
    // all pass through this owner and therefore cancel it here.
    clearRereadRetry(entry);
    entry.watchController?.abort();
    entry.watchController = null;
    const watch = entry.watch;
    entry.watch = null;
    entry.watchEstablishing = false;
    try {
      void Promise.resolve(watch?.dispose()).catch(() => {});
    } catch {
      // The mounted host owns transport cleanup; a local failure cannot retain
      // a stale entry or prevent Account retirement.
    }
    // `unsupported` is a capability fact, not a watch lifecycle phase. A
    // zero-consumer pause must not rewrite it as `ended`, because a later
    // subscriber still has a useful read-through snapshot source.
    if (terminal && hadWatchLifecycle && !entry.disposed && !entry.watchUnsupported) {
      const snapshot = entry.snapshot;
      // A paused snapshot keeps its bytes, but the retired watch can no longer
      // confirm them. Delivered pages have their own append-only lifecycle.
      const freshness = input.client.delivery !== 'pages' && snapshot.freshness === 'fresh'
        ? 'stale' : snapshot.freshness;
      publish(entry, { ...snapshot, freshness, subscription: 'ended' });
    }
  }

  function disposeEntry(entry: MutableEntry, clearValue: boolean): void {
    if (entry.disposed) return;
    entry.disposed = true;
    entry.readController?.abort();
    entry.readController = null;
    stopWatch(entry, false);
    input.onDemandEnd?.(entry.resource);
    if (clearValue) {
      publish(entry, Object.freeze({
        freshness: 'unknown',
        pending: 'idle',
        subscription: 'ended',
      }));
    }
    settleRefreshWaiters(entry, false, 'plugin_surface_retired');
    settleRefreshWaiters(entry, true, 'plugin_surface_retired');
    entries.delete(entry.key);
  }

  function retireRead(entry: MutableEntry): void {
    entry.readController?.abort();
    entry.readController = null;
    entry.reading = false;
    entry.readQueued = false;
    entry.readQueuedRetryOnFailure = false;
    entry.readQueuedExpectedDigest = null;
  }

  function deactivateEntry(entry: MutableEntry): void {
    if (entry.disposed) return;
    retireRead(entry);
    clearRereadRetry(entry);
    stopWatch(entry, true);
    input.onDemandEnd?.(entry.resource);
    settleRefreshWaiters(entry, false, 'plugin_resource_aborted');
    settleRefreshWaiters(entry, true, 'plugin_resource_aborted');
  }

  function publishResourceFailure(
    entry: MutableEntry,
    error: PluginUiResourceError,
    subscription: PluginUiResourceSnapshot['subscription'],
    pending: PluginUiResourceSnapshot['pending'] = 'idle',
    replace?: () => void,
    failureContent?: ResourceContent,
  ): void {
    const authorityLost = hasLostResourceReadAuthority(error);
    const previous = entry.snapshot;
    if (authorityLost) {
      // A pending read began under the withdrawn authority. Its late success
      // cannot restore disclosure; only a newly admitted read may do that.
      retireRead(entry);
      stopWatch(entry, false);
    }
    const value = authorityLost ? undefined : failureContent ?? previous.value;
    publish(entry, {
      ...(value === undefined ? {} : { value, digest: value === previous.value ? previous.digest
        : contentIdentity(value) === undefined ? value.digest : undefined }),
      freshness: value === undefined ? 'unknown' : 'stale',
      pending: replace ? 'initial' : authorityLost ? 'idle' : pending,
      error,
      subscription: authorityLost && !replace ? 'ended' : subscription,
    });
    if (authorityLost && !replace) {
      settleRefreshWaiters(entry);
      settleRefreshWaiters(entry, true);
    }
    replace?.();
  }

  function admitContent(entry: MutableEntry, value: ResourceContent, pending: PluginUiResourceSnapshot['pending'],
    source: 'read' | 'pages'): void {
    const previous = entry.snapshot;
    // Reuse the producer's reconciled identity or the wire byte digest.
    // An unchanged Resource keeps its reference and avoids a rerender.
    const unchanged = source === 'read' && sameContent(previous.value, value);
    entry.contentSource = source;
    // Admission, not render, is where a renderable image becomes a platform
    // source. Encoding is linear in the byte length and the Resource
    // ceiling is 16 MiB, so a render that derived it would block the UI for
    // seconds. This resolution is already off the render path, and the
    // image owner alone decides the renderable type and the product size
    // and decode ceilings.
    if (!unchanged && value.contentType === HAPPIER_RENDERABLE_IMAGE_CONTENT_TYPE) {
      const admission = materializeHappierRenderableImage(value.bytes);
      if (!admission.admitted) {
        // A refused image is indistinguishable from an absent one on every
        // user-facing surface, so the only place an author can learn about
        // it is their own diagnostic channel. The owner decided the code,
        // severity and numbers; this adds the Resource identity, which is
        // the one fact only this entry knows.
        reportDiagnostic({
        ...admission.refusal,
        details: { ...admission.refusal.details, resource: pluginUiResourceReferenceLabel(entry.resource) },
        });
      }
    }
    publish(entry, {
      value: unchanged ? previous.value : value,
      ...(contentIdentity(value) === undefined ? { digest: value.digest } : {}),
      freshness: 'fresh',
      pending,
      ...heldWatchRefusal(previous),
      subscription: previous.subscription,
    });
  }

  function supersedeRead(entry: MutableEntry): void {
    if (!entry.reading) return;
    // Keep the live watch and admitted value while retiring only this read.
    retireRead(entry);
    settleRefreshWaiters(entry, false, 'plugin_resource_aborted');
    settleRefreshWaiters(entry, true, 'plugin_resource_aborted');
  }

  function requestRead(
    entry: MutableEntry,
    requestedPending: 'initial' | 'refresh',
    options?: Readonly<{
      retainFreshSnapshot?: boolean;
      /** An establishment digest that can satisfy this queued baseline resync. */
      expectedDigest?: string;
      /** Retry a transient failure of this invalidation-triggered reread. */
      retryOnFailure?: boolean;
    }>,
  ): void {
    if (!isEntryCurrent(entry)) return;
    const retainsFreshSnapshot = options?.retainFreshSnapshot === true
      && entry.snapshot.value !== undefined
      && entry.snapshot.freshness === 'fresh';
    if (entry.reading) {
      const expectedDigest = options?.expectedDigest ?? null;
      if (entry.readQueued) {
        // A normal refresh and every invalidation must win over an
        // establishment-only digest optimization.
        entry.readQueuedRetryOnFailure = entry.readQueuedRetryOnFailure || options?.retryOnFailure === true;
        // Only an establishment digest proves a baseline read crossed the
        // watch-open boundary. A caller refresh and every invalidation remain
        // unconditional canonical reads, even when their digest matches LKG.
        if (entry.readQueuedExpectedDigest !== null) {
          entry.readQueuedExpectedDigest = expectedDigest;
        }
      } else {
        entry.readQueuedRetryOnFailure = options?.retryOnFailure === true;
        entry.readQueuedExpectedDigest = expectedDigest;
      }
      entry.readQueued = true;
      return;
    }
    entry.reading = true;
    if (entry.rereadRetryTimer !== null) {
      clearTimeout(entry.rereadRetryTimer);
      entry.rereadRetryTimer = null;
    }
    if (!retainsFreshSnapshot) {
      publish(entry, snapshotForPending(entry, requestedPending));
    }
    const controller = new AbortController();
    entry.readController = controller;
    const admitValue = (value: ResourceContent, pending: PluginUiResourceSnapshot['pending']): void => {
      if (!isEntryCurrent(entry) || controller.signal.aborted || entry.readController !== controller) return;
      admitContent(entry, value, pending, 'read');
    };
    let failureContent: ResourceContent | undefined;
    void input.client.readResource(entry.resource, { signal: controller.signal,
      onProgress: value => admitValue(value, requestedPending),
      onFailureContent: value => { failureContent = value; },
    }).then(
      (value) => {
        if (!isEntryCurrent(entry) || controller.signal.aborted || entry.readController !== controller) return;
        // A queued canonical read is still part of this refresh. Publishing
        // idle here would immediately publish refresh again, even when that
        // read returns the same bytes. Only watch-establishment admission can
        // prove the queued read is already satisfied; invalidations still read.
        const hasQueuedRead = entry.readQueued
          && (entry.readQueuedExpectedDigest === null || entry.readQueuedExpectedDigest !== value.digest);
        if (!hasQueuedRead || !sameContent(entry.snapshot.value, value)) {
          admitValue(value, hasQueuedRead ? requestedPending : 'idle');
        }
        clearRereadRetry(entry);
        if (!hasQueuedRead) settleRefreshWaiters(entry);
      },
      (error) => {
        if (!isEntryCurrent(entry) || controller.signal.aborted) return;
        const previous = entry.snapshot;
        const retryable = isRetryableResourceReadFailure(error);
        publishResourceFailure(entry, readError(error), previous.subscription, 'idle', undefined, failureContent);
        settleRefreshWaiters(entry);
        if (!retryable) {
          // A terminal read failure cannot be made current by replaying a
          // queued invalidation. Drop that wakeup and its retry intent.
          entry.readQueued = false;
          entry.readQueuedRetryOnFailure = false;
          entry.readQueuedExpectedDigest = null;
          settleRefreshWaiters(entry, true);
        }
        if (
          options?.retryOnFailure === true
          && retryable
          && entry.watch !== null
          && entry.liveSubscriberCount > 0
        ) {
          scheduleRereadRetry(entry);
        }
      },
    ).finally(() => {
      if (entry.readController !== controller) return;
      entry.readController = null;
      entry.reading = false;
      if (!isEntryCurrent(entry) || !entry.readQueued) return;
      const queuedRetryOnFailure = entry.readQueuedRetryOnFailure;
      const queuedExpectedDigest = entry.readQueuedExpectedDigest;
      entry.readQueued = false;
      entry.readQueuedRetryOnFailure = false;
      entry.readQueuedExpectedDigest = null;
      // A contextual watch establishment gives us a real admission digest. If
      // this in-flight canonical read already returned those bytes, its
      // resync has happened without another transport round-trip. An
      // invalidation never reaches this branch with a digest because its
      // digest cannot prove current bytes.
      if (
        queuedExpectedDigest !== null
        && entry.snapshot.freshness === 'fresh'
        && entry.snapshot.digest === queuedExpectedDigest
      ) {
        return;
      }
      for (const resolve of entry.queuedRefreshWaiters) entry.refreshWaiters.add(resolve);
      entry.queuedRefreshWaiters.clear();
      requestRead(
        entry,
        entry.snapshot.value === undefined ? 'initial' : 'refresh',
        {
          retainFreshSnapshot: true,
          ...(queuedRetryOnFailure ? { retryOnFailure: true } : {}),
        },
      );
    });
  }

  function scheduleRereadRetry(entry: MutableEntry): void {
    if (
      !isEntryCurrent(entry)
      || entry.liveSubscriberCount === 0
      || entry.watch === null
      || entry.rereadRetryTimer !== null
    ) return;
    const delayMs = RESOURCE_REREAD_RETRY_BACKOFF_MS[
      Math.min(entry.rereadRetryAttempts, RESOURCE_REREAD_RETRY_BACKOFF_MS.length - 1)
    ]!;
    entry.rereadRetryAttempts += 1;
    entry.rereadRetryTimer = setTimeout(() => {
      entry.rereadRetryTimer = null;
      if (!isEntryCurrent(entry) || entry.liveSubscriberCount === 0 || entry.watch === null) return;
      requestRead(entry, entry.snapshot.value === undefined ? 'initial' : 'refresh', { retryOnFailure: true });
    }, delayMs);
  }

  function receiveWatchEvent(entry: MutableEntry, event: PluginUiResourceClientEvent, replacing: boolean): void {
    if (!isEntryCurrent(entry)) return;
    if (event.kind === 'watch-refused') {
      stopWatch(entry, false);
      publishResourceFailure(entry, { code: event.code, message: event.code, retryable: true }, 'reconnecting');
      waitForWatchRecovery(entry, event.code);
      return;
    }
    if (event.kind === 'pages') {
      if (event.pages.length === 0) return;
      // Once the watch delivers admitted continuation bytes, its independent
      // initial read cannot replace them with a later-settling snapshot.
      retireRead(entry);
      clearRereadRetry(entry);
      for (const page of event.pages) admitContent(entry, page, 'idle', 'pages');
      settleRefreshWaiters(entry);
      settleRefreshWaiters(entry, true);
      return;
    }
    if (event.kind === 'invalidated') {
      if (event.messageSeqs) {
        for (const listener of [...entry.listeners]) listener(event.messageSeqs);
        return;
      }
      if ('supersede' in event && event.supersede === true) supersedeRead(entry);
      const retainsFreshSnapshot = (
        (event.digest !== undefined ? entry.snapshot.digest === event.digest
          : 'contentIdentity' in event && event.contentIdentity !== undefined
            && contentIdentity(entry.snapshot.value) === event.contentIdentity)
        && entry.snapshot.freshness === 'fresh'
        && entry.snapshot.pending === 'idle'
      );
      // An invalidation identity is only a convergence hint: it can be stale
      // relative to the canonical Resource value. Always reread. When the
      // hint matches an already-fresh snapshot, retain that presentation until
      // the read proves a semantic change, avoiding a stale/pending flash for
      // a genuinely duplicate wakeup.
      requestRead(
        entry,
        entry.snapshot.value === undefined ? 'initial' : 'refresh',
        {
          ...(retainsFreshSnapshot ? { retainFreshSnapshot: true } : {}),
          retryOnFailure: true,
        },
      );
      return;
    }
    // These events retire the current subscription id, not the Resource's
    // watch capability for the rest of the mounted provider lifetime. A later
    // live consumer may establish a fresh subscription; only a terminal
    // watch-open refusal latches against reopening this exact mount.
    settleResourceWatchTermination({
      event,
      snapshot: entry.snapshot,
      established: entry.watch !== null,
      // An unadmitted replacement cannot restart the same recovery. A
      // replacement that delivered a baseline and went live can retire later.
      canReplace: entry.liveSubscriberCount > 0
        && (!replacing || (entry.watch !== null && entry.snapshot.value !== undefined)),
      stop: () => stopWatch(entry, false),
      publish: snapshot => publish(entry, snapshot),
      fail: error => publishResourceFailure(entry, error, 'ended'),
      recover: (error, reopenWatch) => publishResourceFailure(entry, error, reopenWatch ? 'ended' : 'reconnecting', 'initial', () => {
        for (const resolve of entry.queuedRefreshWaiters) entry.refreshWaiters.add(resolve);
        entry.queuedRefreshWaiters.clear();
        if (reopenWatch) startWatch(entry, { replacing: true });
        requestRead(entry, 'initial');
      }),
    });
  }

  function waitForWatchRecovery(entry: MutableEntry, code: string | undefined): void {
    if (
      !isEntryCurrent(entry)
      || entry.liveSubscriberCount === 0
      || entry.watch !== null
      || entry.watchEstablishing
      || entry.watchUnsupported
      || entry.watchFailureTerminal
      || entry.watchRecovery !== null
    ) {
      return;
    }
    entry.watchRecovery = input.client.onWatchRecovery?.(() => {
      startWatch(entry, { recoveredCode: code });
    }) ?? null;
  }

  function startWatch(entry: MutableEntry, recovery?: Readonly<{ recoveredCode?: string; replacing?: boolean }>): boolean {
    if (
      !isEntryCurrent(entry)
      || entry.liveSubscriberCount === 0
      || entry.watch
      || entry.watchEstablishing
    ) return false;
    if (entry.watchUnsupported || entry.watchFailureTerminal) return false;
    clearWatchRecovery(entry);
    const watchResource = input.client.watchResource;
    if (!watchResource) {
      entry.watchUnsupported = true;
      publish(entry, { ...entry.snapshot, subscription: 'unsupported' });
      return false;
    }
    const baseline = entry.snapshot;
    const retainedBaseline = baseline.value !== undefined && (baseline.freshness === 'fresh'
      || (baseline.subscription === 'ended' && baseline.pending === 'idle' && baseline.error === undefined));
    entry.watchEstablishing = true;
    publish(entry, { ...entry.snapshot, subscription: 'establishing' });
    const controller = new AbortController();
    entry.watchController = controller;
    void watchResource(
      entry.resource,
      (event) => {
        if (controller.signal.aborted || entry.watchController !== controller) return;
        receiveWatchEvent(entry, event, recovery?.replacing === true);
      },
      { signal: controller.signal },
    ).then(
      (watch) => {
        if (!isEntryCurrent(entry) || controller.signal.aborted || entry.liveSubscriberCount === 0) {
          try {
            void Promise.resolve(watch.dispose()).catch(() => {});
          } catch {
            // A late establishment cannot make the retired store current.
          }
          return;
        }
        entry.watch = watch;
        entry.watchEstablishing = false;
        // Watch admission can confirm a retained baseline by identity or
        // digest. A newer read or refusal takes precedence over that baseline.
        const { error: heldError, ...established } = entry.snapshot;
        const snapshotAlreadyMatchesAdmission = !entry.reading
          && (established.freshness === 'fresh' || (retainedBaseline && established.value === baseline.value
            && established.pending === 'idle' && heldError === undefined))
          && (watch.admittedIdentity !== undefined
            ? contentIdentity(established.value) === watch.admittedIdentity
            : watch.admittedDigest !== undefined && established.digest === watch.admittedDigest);
        // Fresh bytes carry an error only as a retained watch refusal; a live
        // watch retires it. Stale bytes keep theirs until a read admits.
        const freshness = snapshotAlreadyMatchesAdmission ? 'fresh' : established.freshness;
        publish(entry, { ...established, freshness, ...(heldError && freshness !== 'fresh' ? { error: heldError } : {}),
          subscription: 'live' });
        if (watch.initialSnapshot !== undefined) {
          admitContent(entry, watch.initialSnapshot, 'idle', 'read');
          settleRefreshWaiters(entry);
        } else if (entry.deferInitialReadOnLiveWatch
          && entry.snapshot.value === undefined
          && watch.admittedDigest !== undefined
          && !entry.reading) {
          publish(entry, { ...entry.snapshot, digest: watch.admittedDigest, pending: 'idle', subscription: 'live' });
          settleRefreshWaiters(entry);
        } else if (input.client.delivery === 'pages') {
          if (entry.snapshot.pending === 'refresh') publish(entry, { ...entry.snapshot, pending: 'idle' });
          settleRefreshWaiters(entry);
        } else if (!snapshotAlreadyMatchesAdmission
          && (entry.snapshot.error?.retryable !== false || entry.snapshot.error.code === recovery?.recoveredCode)) {
          requestRead(
            entry,
            entry.snapshot.value === undefined ? 'initial' : 'refresh',
            watch.admittedDigest === undefined ? undefined : { expectedDigest: watch.admittedDigest },
          );
        }
      },
      (error) => {
        if (!isEntryCurrent(entry) || controller.signal.aborted) return;
        entry.watchController = null;
        entry.watchEstablishing = false;
        const failure = classifyWatchOpenFailure(error);
        const resourceError = readError(error);
        entry.watchUnsupported = failure.unsupported;
        entry.watchFailureTerminal = !failure.unsupported && !failure.retryable;
        const previous = entry.snapshot;
        const hasValue = previous.value !== undefined;
        const deferredInitialRead = entry.deferInitialReadOnLiveWatch && !hasValue && !entry.reading;
        const pending = (input.client.delivery === 'pages' || deferredInitialRead) && !entry.reading ? 'idle' : previous.pending;
        if (!failure.unsupported) {
          publishResourceFailure(entry, resourceError, failure.retryable ? 'reconnecting' : 'ended', pending);
        } else {
          publish(entry, {
            ...(hasValue ? { value: previous.value, digest: previous.digest } : {}),
            freshness: hasValue ? 'stale' : 'unknown',
            pending,
            subscription: 'unsupported',
          });
        }
        // The mount started its canonical read independently of watch
        // admission. Do not queue a second read merely because opening the
        // invalidation channel failed: if that baseline is still pending it
        // remains current, and if it has settled it is already authoritative.
        if (input.client.delivery !== 'pages' && !entry.reading
          && (retainedBaseline && (failure.unsupported || failure.retryable) || deferredInitialRead)
          && !hasLostResourceReadAuthority(resourceError)) {
          if (deferredInitialRead) settleRefreshWaiters(entry);
          requestRead(entry, entry.snapshot.value === undefined ? 'initial' : 'refresh');
        } else if (deferredInitialRead) {
          settleRefreshWaiters(entry);
        }
        if (input.client.delivery === 'pages' && !entry.reading) settleRefreshWaiters(entry);
        if (failure.unsupported || !failure.retryable || hasLostResourceReadAuthority(resourceError)) return;
        // A transient live transport failure never makes Resource bytes
        // unavailable. Keep one LKG owner and wait for the host's existing
        // Machine push/reconnect or an explicit Refresh, never an idle timer.
        waitForWatchRecovery(entry, resourceError.code);
      },
    );
    return retainedBaseline;
  }

  function createEntry(resource: PluginUiResourceReference, key: string): MutableEntry {
    const canonicalResource = normalizePluginUiResourceReference(resource, pluginId);
    const deferInitialRead = input.client.skipInitialReadOnLiveWatch;
    return {
      key,
      resource: canonicalResource,
      deferInitialReadOnLiveWatch: deferInitialRead === true || deferInitialRead?.(canonicalResource) === true,
      listeners: new Set(),
      projections: new Map(),
      snapshot: initialSnapshot(),
      contentSource: 'read',
      subscriberCount: 0,
      liveSubscriberCount: 0,
      disposed: false,
      reading: false,
      readQueued: false,
      readQueuedRetryOnFailure: false,
      readQueuedExpectedDigest: null,
      readController: null,
      refreshWaiters: new Set(),
      queuedRefreshWaiters: new Set(),
      watchController: null,
      watch: null,
      watchEstablishing: false,
      watchUnsupported: false,
      watchFailureTerminal: false,
      watchRecovery: null,
      rereadRetryTimer: null,
      rereadRetryAttempts: 0,
    };
  }

  const store = Object.freeze({
    getEntry(resource: PluginUiResourceReference): PluginUiResourceEntry {
      const canonicalResource = normalizePluginUiResourceReference(resource, pluginId);
      const key = input.client.resourceKey?.(canonicalResource) ?? pluginUiResourceReferenceKey(canonicalResource, pluginId);
      let entry = entries.get(key);
      if (!entry) {
        entry = createEntry(canonicalResource, key);
        entries.set(key, entry);
      }
      if (entry.facade) return entry.facade;
      const resolvedEntry = entry;
      const facade: PluginUiResourceEntry = Object.freeze({
        getSnapshot: () => resolvedEntry.snapshot,
        subscribe(listener: (messageSeqs?: readonly number[]) => void, live: boolean): () => void {
          if (!isEntryCurrent(resolvedEntry)) return () => {};
          const wasUnsubscribed = resolvedEntry.subscriberCount === 0;
          const hadNoLiveSubscribers = resolvedEntry.liveSubscriberCount === 0;
          resolvedEntry.listeners.add(listener);
          resolvedEntry.subscriberCount += 1;
          if (live) resolvedEntry.liveSubscriberCount += 1;
          if (wasUnsubscribed) {
            if (live) {
              // A live watch supplies invalidations, not the authoritative
              // snapshot. Start it before the baseline read so it cannot
              // miss a concurrent invalidation, but do not let a pending
              // admission suppress the mounted Resource's current bytes.
              const waitsForBaselineAdmission = startWatch(resolvedEntry);
              // An admitted snapshot can wait for the watch's current digest.
              // Matching admission reuses its bytes; changed or generic watch
              // admission refreshes through startWatch's canonical read path.
              // Cold reads and unavailable watches still start independently.
              if ((input.client.delivery !== 'pages' || resolvedEntry.snapshot.value === undefined)
                && !(resolvedEntry.deferInitialReadOnLiveWatch && resolvedEntry.snapshot.value === undefined && resolvedEntry.watchEstablishing)
                && !waitsForBaselineAdmission) {
                requestRead(resolvedEntry, resolvedEntry.snapshot.value === undefined ? 'initial' : 'refresh');
              }
            } else if (!resolvedEntry.reading && (input.client.delivery !== 'pages' || resolvedEntry.snapshot.value === undefined)) {
              // A static subscriber may retain a read already requested by an
              // Action. That current read supplies its baseline; joining it
              // must not queue a second read or shorten the Action's lifetime.
              requestRead(resolvedEntry, resolvedEntry.snapshot.value === undefined ? 'initial' : 'refresh');
            }
          } else if (live && hadNoLiveSubscribers) {
            startWatch(resolvedEntry);
            // A static subscriber can keep the entry alive indefinitely. Its
            // old snapshot is not a live-admission baseline, so promote the
            // first live subscriber through the same canonical read path.
            if (input.client.delivery !== 'pages' || resolvedEntry.snapshot.value === undefined)
              requestRead(resolvedEntry, resolvedEntry.snapshot.value === undefined ? 'initial' : 'refresh');
          }
          let unsubscribed = false;
          return () => {
            if (unsubscribed) return;
            unsubscribed = true;
            resolvedEntry.listeners.delete(listener);
            resolvedEntry.subscriberCount -= 1;
            if (live) resolvedEntry.liveSubscriberCount -= 1;
            if (resolvedEntry.subscriberCount === 0) {
              // React may replace a useSyncExternalStore subscription without
              // recomputing the memoized entry wrapper (for example when a
              // hook switches from snapshot to live mode). Keep that wrapper
              // valid for this provider lifetime while stopping all
              // unobserved work.
              deactivateEntry(resolvedEntry);
            } else if (resolvedEntry.liveSubscriberCount === 0) {
              stopWatch(resolvedEntry, true);
            }
          };
        },
        refresh(options?: PluginUiResourceRefreshOptions): Promise<PluginUiResourceSnapshot> {
          return new Promise(resolve => {
            if (!isEntryCurrent(resolvedEntry)) {
              resolve(Object.freeze({ freshness: 'unknown', pending: 'idle', subscription: 'ended',
                error: Object.freeze({ code: 'plugin_surface_retired', message: 'Resource surface is retired.' }) }));
              return;
            }
            if (input.client.delivery === 'pages') {
              resolvedEntry.refreshWaiters.add(resolve);
              stopWatch(resolvedEntry, true);
              publish(resolvedEntry, snapshotForPending(resolvedEntry, resolvedEntry.snapshot.value === undefined ? 'initial' : 'refresh'));
              startWatch(resolvedEntry);
              if (resolvedEntry.snapshot.value === undefined && !resolvedEntry.reading) requestRead(resolvedEntry, 'initial');
              return;
            }
            if (options?.supersede) supersedeRead(resolvedEntry);
            const { subscription, error } = resolvedEntry.snapshot;
            (resolvedEntry.reading ? resolvedEntry.queuedRefreshWaiters : resolvedEntry.refreshWaiters).add(resolve);
            if (subscription === 'reconnecting' || (subscription === 'ended' && error?.code === 'expired_resource')) {
              startWatch(resolvedEntry);
            }
            requestRead(resolvedEntry, resolvedEntry.snapshot.value === undefined ? 'initial' : 'refresh');
          });
        },
        select<T, Selected>(projection: PluginUiResourceProjection<T>,
          selector: (snapshot: PluginUiResourceProjectionSnapshot<T>) => Selected): PluginUiResourceSelection<Selected> {
          const cell = getProjection(resolvedEntry, projection);
          let hasSnapshot = false;
          let lastProjectionSnapshot: PluginUiResourceProjectionSnapshot<T> | undefined;
          let lastSelected: Selected;
          const getSnapshot = (): Selected => {
            const projectionSnapshot = cell.getSnapshot();
            if (hasSnapshot && projectionSnapshot === lastProjectionSnapshot) {
              return lastSelected;
            }
            const selected = selector(projectionSnapshot);
            lastProjectionSnapshot = projectionSnapshot;
            lastSelected = selected;
            hasSnapshot = true;
            return selected;
          };
          return Object.freeze({
            getSnapshot,
            subscribe(listener: () => void, live: boolean): () => void {
              let previous = getSnapshot();
              return facade.subscribe(() => {
                const next = getSnapshot();
                if (Object.is(previous, next)) return;
                previous = next;
                listener();
              }, live);
            },
            refresh: async (options?: PluginUiResourceRefreshOptions) => { await facade.refresh(options); },
          });
        },
      });
      resolvedEntry.facade = facade;
      return facade;
    },
    replaceRetainedValues(replace: Parameters<ReturnType<typeof createPluginUiResourceStore>['replaceRetainedValues']>[0]): void {
      if (!isStoreCurrent()) return;
      const listeners = new Set<() => void>();
      const replacements: MutableEntry[] = [];
      for (const entry of entries.values()) {
        const current = entry.snapshot.value;
        if (!isEntryCurrent(entry) || current === undefined) continue;
        const value = replace(current, () => {
          if (entry.subscriberCount > 0 || entry.refreshWaiters.size > 0 || entry.queuedRefreshWaiters.size > 0) {
            replacements.push(entry);
          }
        }, entry.key);
        if (value !== current) publish(entry, { ...entry.snapshot, value,
          digest: input.client.delivery === 'pages' ? value.digest : undefined, freshness: 'stale' }, listeners);
      }
      for (const listener of listeners) listener();
      for (const entry of replacements) void store.getEntry(entry.resource).refresh({ supersede: false });
    },
    dispose(): void {
      if (disposed) return;
      disposed = true;
      for (const entry of [...entries.values()]) disposeEntry(entry, true);
      accountRetirement?.dispose();
    },
  });

  accountRetirement = accountLifetime?.onRetire(() => { store.dispose(); });
  return store;
}
