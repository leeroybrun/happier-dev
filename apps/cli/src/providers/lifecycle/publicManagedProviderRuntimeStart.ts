import { readNativeStartupFailureDetail } from '@/agent/runtime/session/errors/nativeStartupFailureDetail';
import { isPluginError } from '@happier-dev/cli-common/plugins/errors';
import { constants } from 'node:os';
import { projectActionFailureCauseV1, readUnexpectedActionErrorDiagnosticV1, type ActionFailureCauseV1 } from '@happier-dev/protocol/actions/actionExecutionResult';
import { isConnectedAccountSourceReconnectRequiredError } from '@/daemon/connectedServices/purposeBindings/sourceHealth';
import { ConnectedServiceSpawnNoEligibleMemberError } from '@/daemon/connectedServices/accountGroups/selection/ConnectedServiceSpawnNoEligibleMemberError';
import { readCarriedActionFailureCause } from '@happier-dev/protocol/actions/executor/normalizeActionExecutorThrownError';
import { normalizeActionExecutorThrownError } from '@happier-dev/protocol/actions/executor/resultProjection';
import type {
  ConnectedAccountsService } from '@happier-dev/plugin-sdk/connected-accounts';
import type {
  ManagedProviderStartRequest } from '@happier-dev/plugin-sdk/providers';
import type {
  ManagedServiceHandle,
  ManagedServices,
} from '@happier-dev/plugin-sdk/managed-services';
import { PROVIDER_WIRE_PROTOCOL_LIMITS_V1 } from '@happier-dev/protocol/providers/capabilities/v1';
import { ProviderConnectionIdSchema } from '@happier-dev/protocol/providers/ids';
import type { PluginContributionIdentityV1 } from '@happier-dev/protocol';

import type { ResolvedManagedProviderRuntime } from '@/plugins/projection/registry/types';
import { logger } from '@/ui/logger';

import type {
  ProviderLaunchCleanup,
  ProviderLaunchResource,
  ProviderLaunchResourceScope,
} from './resourceScope';

export type PublicManagedProviderRuntimeStartFailureCode =
  | 'managed_provider_request_invalid'
  | 'managed_provider_runtime_unavailable'
  | 'managed_provider_authorization_changed'
  | 'managed_provider_start_aborted'
  | 'managed_provider_start_failed'
  | 'managed_provider_result_invalid'
  | 'managed_provider_endpoint_access_unavailable'
  | 'managed_provider_custody_adoption_failed';

export type PublicManagedProviderRuntimeStartFailure = Readonly<{
  ok: false;
  code: PublicManagedProviderRuntimeStartFailureCode;
  startupFailure?: PublicManagedProviderRuntimeStartupFailure;
}>;

export type PublicManagedProviderRuntimeStartupFailure = Readonly<{
  phase: 'runtime_start';
  errorClass: ReturnType<typeof readUnexpectedActionErrorDiagnosticV1>['errorClass'];
  failureCause: ActionFailureCauseV1;
  errorCode?: string;
  message?: string;
  stderrLine?: string;
  exitCode?: number;
  signal?: string;
}>;

// Public ManagedServices translates supervisor failures into this host-owned
// vocabulary. Diagnostic prose passes through the native failure projection.
const MANAGED_START_ERROR_CODES: ReadonlySet<string> = new Set([
  'plugin_managed_service_establishment_failed', 'plugin_managed_service_health_timeout',
  'plugin_managed_service_spec_invalid', 'plugin_managed_service_unavailable',
  'plugin_managed_server_custody_failed', 'plugin_managed_server_termination_incomplete',
  'plugin_packaged_runtime_binary_unavailable', 'plugin_operation_aborted', 'native_tool_unavailable',
]);

function readStartupFailure(error: unknown): PublicManagedProviderRuntimeStartupFailure {
  // The runtime can aggregate its startup failure with a subsequent cleanup
  // error; the first entry remains the original failed startup.
  const cause = error instanceof AggregateError ? error.errors[0] : error;
  const diagnostic = readUnexpectedActionErrorDiagnosticV1(cause);
  const pluginError = isPluginError(cause) ? cause : null;
  const errorCode = pluginError && MANAGED_START_ERROR_CODES.has(pluginError.code)
    ? pluginError.code : diagnostic.errorCode;
  const details = pluginError?.details;
  const establishment = details && typeof details === 'object' && !Array.isArray(details) && 'establishmentFailure' in details
    ? details.establishmentFailure : null;
  const terminal = establishment && typeof establishment === 'object' && !Array.isArray(establishment)
    ? establishment : null;
  const exitCode = terminal && 'exitCode' in terminal ? terminal.exitCode : undefined;
  const signal = terminal && 'signal' in terminal ? terminal.signal : undefined;
  const message = readNativeStartupFailureDetail(cause).providerErrorMessage;
  const stderrLine = terminal && 'lastStderrLine' in terminal
    ? readNativeStartupFailureDetail(terminal.lastStderrLine).providerErrorMessage : undefined;
  return Object.freeze({
    phase: 'runtime_start', errorClass: diagnostic.errorClass,
    failureCause: readCarriedActionFailureCause(error)
      ?? (isConnectedAccountSourceReconnectRequiredError(cause)
        ? projectActionFailureCauseV1(cause, 'providers.runtime_start', { allowUnknownErrorCode: true })
        : normalizeActionExecutorThrownError(cause, 'providers.runtime_start').failureCause),
    ...(message ? { message } : {}),
    ...(stderrLine ? { stderrLine } : {}),
    ...(errorCode ? { errorCode } : {}),
    ...(typeof exitCode === 'number' && Number.isSafeInteger(exitCode) ? { exitCode } : {}),
    ...(typeof signal === 'string' && Object.hasOwn(constants.signals, signal) ? { signal } : {}),
  });
}

export type PublicManagedProviderEndpointPath = Readonly<{
  endpointTemplateId: string;
  servicePath: string;
}>;

export type PublicManagedProviderEndpointAccessProjection<TAccess> = Readonly<{
  /** Host-private opaque access. Bearers and capability paths stay with SVC09. */
  access: TAccess;
  isCurrent(): boolean;
  cleanup?: ProviderLaunchCleanup | ProviderLaunchResource;
}>;

/**
 * Scope-placed SVC09 custody supplied by the daemon operation or persistent
 * Session runner. The Provider coordinator never allocates a second service.
 */
export type PublicManagedProviderRuntimeCustody<TAccess> = Readonly<{
  managedServices: ManagedServices;
  /** A shared consumer retains access only; its physical service stays in the daemon. */
  lifetime?: 'runnerProcess' | 'sharedConsumer';
  /** Session-only commit boundary. Implementations must persist the full
   * runner-local endpoint/access outcome before this resolves. */
  adoptService?(serviceId: string): Promise<void>;
  /** Exact Session-only settlement read used when the commit response is
   * ambiguous. The custody implementation remains the outcome owner. */
  readAdoptedPublicOutcome?(): Promise<unknown>;
  projectEndpointAccess(input: Readonly<{
    service: ManagedServiceHandle;
    endpoints: readonly PublicManagedProviderEndpointPath[];
    signal: AbortSignal;
    isCurrent(): boolean;
  }>): Promise<PublicManagedProviderEndpointAccessProjection<TAccess> | null>;
}>;

export type PublicManagedProviderRuntimeStartResult<TAccess> =
  | Readonly<{
      ok: true;
      access: TAccess;
      isCurrent(): boolean;
    }>
  | PublicManagedProviderRuntimeStartFailure;

export type AcquirePublicManagedProviderRuntime = (
  identity: Readonly<{ pluginId: string; localId: string }>,
) => Promise<ResolvedManagedProviderRuntime | null>;

const MANAGED_SERVER_CUSTODY_HELPER_UNAVAILABLE_MESSAGE =
  'Managed server process-tree custody helper is unavailable on Windows';

function isPermanentManagedRuntimeInstallationFailure(error: unknown): boolean {
  if (!isPluginError(error)) return false;
  if (error.code === 'plugin_packaged_runtime_binary_unavailable') return true;
  return error.code === 'plugin_managed_server_custody_failed'
    && error.message === MANAGED_SERVER_CUSTODY_HELPER_UNAVAILABLE_MESSAGE;
}

function readsCurrent(check: () => boolean): boolean {
  try {
    return check() === true;
  } catch {
    return false;
  }
}

function readRecord(value: unknown): Readonly<Record<string, unknown>> | null {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
    ? value as Readonly<Record<string, unknown>>
    : null;
}

function isManagedServiceHandle(value: unknown): value is ManagedServiceHandle {
  const handle = readRecord(value);
  return !!handle
    && typeof handle.snapshot === 'function'
    && typeof handle.observe === 'function'
    && typeof handle.waitUntilHealthy === 'function'
    && typeof handle.request === 'function'
    && typeof handle.stop === 'function'
    && typeof handle.dispose === 'function';
}

function normalizeStartRequest(
  request: ManagedProviderStartRequest,
): ManagedProviderStartRequest | null {
  const record = readRecord(request);
  if (!record) return null;
  const reason = record.reason;
  const rawEndpointTemplateIds = record.endpointTemplateIds;
  if (
    !Array.isArray(rawEndpointTemplateIds)
    || rawEndpointTemplateIds.length < 1
    || rawEndpointTemplateIds.length
      > PROVIDER_WIRE_PROTOCOL_LIMITS_V1.maxProtocolsPerDeclaration
    || new Set(rawEndpointTemplateIds).size !== rawEndpointTemplateIds.length
    || rawEndpointTemplateIds.some((id: unknown) => (
      typeof id !== 'string'
      || id.length === 0
      || id !== id.trim()
    ))
  ) return null;
  const endpointTemplateIds = Object.freeze([...rawEndpointTemplateIds]);
  if (reason === 'explicitStartLocal') return Object.freeze({ reason, endpointTemplateIds });
  if (reason !== 'catalogProbe' && reason !== 'sessionDemand') return null;
  const connectionId = ProviderConnectionIdSchema.safeParse(record.connectionId);
  const connectionRevision = record.connectionRevision;
  if (
    !connectionId.success
    || typeof connectionRevision !== 'number'
    || !Number.isSafeInteger(connectionRevision)
    || connectionRevision < 0
  ) return null;
  return Object.freeze({
    reason,
    connectionId: connectionId.data,
    connectionRevision,
    endpointTemplateIds,
  });
}

function readHealthyLoopbackBaseUrl(service: ManagedServiceHandle): URL | null {
  try {
    const snapshot = service.snapshot();
    if (
      snapshot.state !== 'healthy'
      || snapshot.baseUrl === null
    ) return null;
    const baseUrl = new URL(snapshot.baseUrl);
    const host = baseUrl.hostname.replace(/^\[|\]$/gu, '');
    const port = baseUrl.port === '' ? 80 : Number(baseUrl.port);
    if (
      baseUrl.protocol !== 'http:'
      || baseUrl.username !== ''
      || baseUrl.password !== ''
      || baseUrl.search !== ''
      || baseUrl.hash !== ''
      || (host !== '127.0.0.1' && host !== '::1')
      || !Number.isSafeInteger(port)
      || port < 1
      || port > 65_535
    ) return null;
    return baseUrl;
  } catch {
    return null;
  }
}

function projectEndpointPaths(input: Readonly<{
  service: ManagedServiceHandle;
  endpoints: unknown;
  endpointTemplateIds: readonly string[];
}>): readonly PublicManagedProviderEndpointPath[] | null {
  const baseUrl = readHealthyLoopbackBaseUrl(input.service);
  if (!baseUrl || !Array.isArray(input.endpoints)) return null;
  if (
    input.endpoints.length < 1
    || input.endpoints.length > input.endpointTemplateIds.length
  ) return null;
  const projected: PublicManagedProviderEndpointPath[] = [];
  let previousRequestedIndex = -1;
  for (let index = 0; index < input.endpoints.length; index += 1) {
    const value = readRecord(input.endpoints[index]);
    if (!value) return null;
    const endpointTemplateId = value.endpointTemplateId;
    if (typeof endpointTemplateId !== 'string') return null;
    const requestedIndex = input.endpointTemplateIds.indexOf(endpointTemplateId);
    if (requestedIndex <= previousRequestedIndex) return null;
    previousRequestedIndex = requestedIndex;
    const endpoint = readRecord(value.endpoint);
    if (!endpoint) return null;
    const servicePath = endpoint.path;
    if (
      endpoint.kind !== 'servicePath'
      || typeof servicePath !== 'string'
      || servicePath.length < 1
      || servicePath !== servicePath.trim()
      || !servicePath.startsWith('/')
      || servicePath.includes('?')
      || servicePath.includes('#')
    ) return null;
    try {
      const resolved = new URL(servicePath, baseUrl);
      if (
        resolved.origin !== baseUrl.origin
        || resolved.username !== ''
        || resolved.password !== ''
        || resolved.search !== ''
        || resolved.hash !== ''
      ) return null;
    } catch {
      return null;
    }
    projected.push(Object.freeze({
      endpointTemplateId,
      servicePath,
    }));
  }
  return Object.freeze(projected);
}

function matchesExactAdoptedPublicOutcome(input: Readonly<{
  outcome: unknown;
  serviceId: string;
  endpoints: readonly PublicManagedProviderEndpointPath[];
}>): boolean {
  const outcome = readRecord(input.outcome);
  if (!outcome || outcome.serviceId !== input.serviceId) return false;
  const { endpointTemplateIds, endpoints } = outcome;
  if (
    !Array.isArray(endpointTemplateIds)
    || !Array.isArray(endpoints)
    || endpointTemplateIds.length !== input.endpoints.length
    || endpoints.length !== input.endpoints.length
  ) return false;
  return input.endpoints.every((expected, index) => {
    const actual = readRecord(endpoints[index]);
    return endpointTemplateIds[index] === expected.endpointTemplateId
      && actual?.endpointTemplateId === expected.endpointTemplateId
      && actual.servicePath === expected.servicePath;
  });
}

async function revalidate(
  input: Readonly<{
    signal: AbortSignal;
    isAuthorizationCurrent(): boolean;
    revalidateAuthorization(): Promise<boolean>;
  }>,
): Promise<'current' | 'aborted' | 'changed'> {
  if (input.signal.aborted) return 'aborted';
  if (!readsCurrent(input.isAuthorizationCurrent)) return 'changed';
  const current = await input.revalidateAuthorization();
  if (input.signal.aborted) return 'aborted';
  return current && readsCurrent(input.isAuthorizationCurrent)
    ? 'current'
    : 'changed';
}

function revalidationFailureCode(
  state: Exclude<Awaited<ReturnType<typeof revalidate>>, 'current'>,
): PublicManagedProviderRuntimeStartFailureCode {
  return state === 'aborted'
    ? 'managed_provider_start_aborted'
    : 'managed_provider_authorization_changed';
}

/**
 * Single host-private production coordinator for all new public managed
 * Provider claims. It calls the exact acquired public runtime and composes it
 * with caller-supplied SVC09 custody; it owns no registry or service allocator.
 */
export async function startPublicManagedProviderRuntime<TAccess>(input: Readonly<{
  identity: PluginContributionIdentityV1;
  request: ManagedProviderStartRequest;
  acquireRuntime: AcquirePublicManagedProviderRuntime;
  connectedAccounts: ConnectedAccountsService;
  custody: PublicManagedProviderRuntimeCustody<TAccess>;
  isAuthorizationCurrent(): boolean;
  revalidateAuthorization(): Promise<boolean>;
  signal: AbortSignal;
  launchResourceScope: ProviderLaunchResourceScope;
}>): Promise<PublicManagedProviderRuntimeStartResult<TAccess>> {
  let retireInvocation: (() => void) | null = null;
  const reportRollbackFailure = (code: PublicManagedProviderRuntimeStartFailureCode, error: unknown): void => {
    const { errorClass, errorCode } = readUnexpectedActionErrorDiagnosticV1(error);
    try {
      logger.warnLocalFile('[Provider] Managed runtime rollback failed', { startFailureCode: code, errorClass, errorCode });
    } catch {
      // The startup result survives a failure to write its diagnostics.
    }
  };
  const fail = async (
    code: PublicManagedProviderRuntimeStartFailureCode,
    startupFailure?: PublicManagedProviderRuntimeStartupFailure,
  ): Promise<PublicManagedProviderRuntimeStartFailure> => {
    retireInvocation?.();
    try {
      await input.launchResourceScope.release();
    } catch (error) {
      reportRollbackFailure(code, error);
    }
    return Object.freeze({ ok: false, code, ...(startupFailure ? { startupFailure } : {}) });
  };

  const failFrom = async (code: PublicManagedProviderRuntimeStartFailureCode, error: unknown) => {
    const cause = error instanceof AggregateError ? error.errors[0] : error;
    if (cause instanceof ConnectedServiceSpawnNoEligibleMemberError) {
      await fail(code);
      throw cause;
    }
    return await fail(code, readStartupFailure(error));
  };

  let request: ManagedProviderStartRequest | null = null;
  try {
    if (
      input.identity.pluginId.length > 0
      && input.identity.localId.length > 0
      && input.identity.pluginId === input.identity.pluginId.trim()
      && input.identity.localId === input.identity.localId.trim()
    ) request = normalizeStartRequest(input.request);
  } catch {
    request = null;
  }
  if (!request) return await fail('managed_provider_request_invalid');
  if (input.signal.aborted) return await fail('managed_provider_start_aborted');

  const invocationAbort = new AbortController();
  const abortInvocation = (): void => invocationAbort.abort(input.signal.reason);
  let invocationRetired = false;
  retireInvocation = () => {
    if (invocationRetired) return;
    invocationRetired = true;
    input.signal.removeEventListener('abort', abortInvocation);
    invocationAbort.abort('managed Provider launch scope retired');
  };
  if (input.signal.aborted) abortInvocation();
  else input.signal.addEventListener('abort', abortInvocation, { once: true });
  input.launchResourceScope.register(retireInvocation);

  let acquired: ResolvedManagedProviderRuntime | null;
  try {
    acquired = await input.acquireRuntime(Object.freeze({
      pluginId: input.identity.pluginId,
      localId: input.identity.localId,
    }));
  } catch (error) {
    return await failFrom(input.signal.aborted ? 'managed_provider_start_aborted' : 'managed_provider_runtime_unavailable', error);
  }
  if (input.signal.aborted) {
    return await fail('managed_provider_start_aborted');
  }
  if (!acquired || !readsCurrent(acquired.isCurrent)) {
    return await fail('managed_provider_runtime_unavailable');
  }
  // Admit this finite start once, before the effect. Runtime identity and local
  // cancellation remain current; later operations receive their own admission.
  try {
    const initialAuthorization = await revalidate(input);
    if (initialAuthorization !== 'current') {
      return await fail(revalidationFailureCode(initialAuthorization));
    }
  } catch (error) {
    return await failFrom(input.signal.aborted ? 'managed_provider_start_aborted' : 'managed_provider_authorization_changed', error);
  }

  let endpoint: Awaited<ReturnType<typeof acquired.runtime.start>>;
  try {
    endpoint = await acquired.runtime.start(request, Object.freeze({
      connectedAccounts: input.connectedAccounts,
      managedServices: input.custody.managedServices,
      signal: invocationAbort.signal,
    }));
  } catch (error) {
    const runtimeInstallationUnavailable = isPermanentManagedRuntimeInstallationFailure(error);
    const code = invocationAbort.signal.aborted
      ? 'managed_provider_start_aborted'
      : runtimeInstallationUnavailable
        ? 'managed_provider_runtime_unavailable'
        : 'managed_provider_start_failed';
    if (error instanceof AggregateError) {
      // Managed runtimes append their rollback failures after the primary cause.
      for (const cleanupError of error.errors.slice(1)) reportRollbackFailure(code, cleanupError);
    }
    return await failFrom(code, error);
  }
  let service: ManagedServiceHandle;
  let endpoints: readonly PublicManagedProviderEndpointPath[] | null;
  let custodyProvedUnadoptedCleanup = false;
  try {
    const result = readRecord(endpoint);
    if (!result) {
      return await fail(
        input.signal.aborted
          ? 'managed_provider_start_aborted'
          : 'managed_provider_result_invalid',
      );
    }
    const candidateService = result.service;
    if (!isManagedServiceHandle(candidateService)) {
      return await fail(
        input.signal.aborted
          ? 'managed_provider_start_aborted'
          : 'managed_provider_result_invalid',
      );
    }
    service = candidateService;
    // Register the returned handle before validating endpoint rows so a
    // malformed result cannot orphan an already-started service.
    input.launchResourceScope.register({
      onFailure: () => custodyProvedUnadoptedCleanup
        ? undefined
        : service.dispose(),
      // A successful Session-demand launch transfers process custody to the
      // persistent runner. Retiring only this daemon invocation must not tear
      // down that adopted service; the runner remains its exact cleanup owner.
      onExit: request.reason === 'sessionDemand' && input.custody.lifetime !== 'sharedConsumer'
        ? () => undefined
        : () => service.dispose(),
    });
    if (input.signal.aborted) {
      return await fail('managed_provider_start_aborted');
    }
    endpoints = projectEndpointPaths({
      service,
      endpoints: result.endpoints,
      endpointTemplateIds: request.endpointTemplateIds,
    });
  } catch (error) {
    return await failFrom(
      input.signal.aborted ? 'managed_provider_start_aborted' : 'managed_provider_result_invalid',
      error,
    );
  }
  if (!endpoints) return await fail('managed_provider_result_invalid');

  const isRuntimeCurrent = (): boolean => (
    !invocationAbort.signal.aborted
    && readsCurrent(input.isAuthorizationCurrent)
    && readsCurrent(acquired.isCurrent)
  );
  // The admitted start keeps its admission; only the local liveness of the
  // acquired runtime and Account custody (the "still active" read) is consulted.
  if (!isRuntimeCurrent()) {
    return await fail(input.signal.aborted ? 'managed_provider_start_aborted' : 'managed_provider_authorization_changed');
  }
  let projection: PublicManagedProviderEndpointAccessProjection<TAccess> | null;
  try {
    projection = await input.custody.projectEndpointAccess({
      service,
      endpoints,
      signal: invocationAbort.signal,
      isCurrent: isRuntimeCurrent,
    });
  } catch (error) {
    return await failFrom(input.signal.aborted ? 'managed_provider_start_aborted' : 'managed_provider_endpoint_access_unavailable', error);
  }
  if (!projection) {
    return await fail(
      input.signal.aborted
        ? 'managed_provider_start_aborted'
        : 'managed_provider_endpoint_access_unavailable',
    );
  }
  input.launchResourceScope.register(projection.cleanup);
  const isCurrent = (): boolean => (
    isRuntimeCurrent()
    && readsCurrent(projection.isCurrent)
  );
  if (!isCurrent()) {
    return await fail(
      input.signal.aborted
        ? 'managed_provider_start_aborted'
        : 'managed_provider_authorization_changed',
    );
  }
  if (request.reason === 'sessionDemand' && input.custody.lifetime !== 'sharedConsumer') {
    const adoptService = input.custody.adoptService;
    if (!adoptService) {
      return await fail('managed_provider_custody_adoption_failed');
    }
    try {
      await adoptService(service.snapshot().id);
    } catch (error) {
      const readAdoptedPublicOutcome =
        input.custody.readAdoptedPublicOutcome;
      let adoptedPublicOutcome: unknown = undefined;
      let adoptionOutcomeReadCompleted = false;
      if (readAdoptedPublicOutcome) {
        try {
          adoptedPublicOutcome = await readAdoptedPublicOutcome();
          adoptionOutcomeReadCompleted = true;
        } catch {
          adoptedPublicOutcome = undefined;
        }
      }
      if (!matchesExactAdoptedPublicOutcome({
        outcome: adoptedPublicOutcome,
        serviceId: service.snapshot().id,
        endpoints,
      })) {
        // The canonical runner read removes every unadopted entry before
        // returning null. Do not ask the now-detached daemon proxy to repeat
        // that already-settled cleanup.
        custodyProvedUnadoptedCleanup =
          adoptionOutcomeReadCompleted
          && adoptedPublicOutcome === null;
        return await failFrom('managed_provider_custody_adoption_failed', error);
      }
    }
  }

  // Transferred cleanup is reverse-order. Register the same exact-once fence
  // last so a successful lifetime aborts before service/credential cleanup;
  // failure paths invoke it directly before releasing the scope.
  input.launchResourceScope.register(retireInvocation);

  return Object.freeze({
    ok: true,
    access: projection.access,
    isCurrent,
  });
}
