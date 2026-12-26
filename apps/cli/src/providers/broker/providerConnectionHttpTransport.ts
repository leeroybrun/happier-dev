import { ConnectedServiceSpawnNoEligibleMemberError } from '@/daemon/connectedServices/accountGroups/selection/ConnectedServiceSpawnNoEligibleMemberError';
import type { ManagedServiceRequest, ManagedServiceResponse } from '@happier-dev/plugin-sdk/managed-services';
import { projectActionFailureCauseV1 } from '@happier-dev/protocol/actions/actionExecutionResult';
import { normalizeProviderOriginRelativePathSyntax } from '@happier-dev/protocol/providers/safety/url';
import { ProviderErrorV1Schema } from '@happier-dev/protocol/providers/errors';

import { openPinnedHttpStream, type PinnedHttpStreamResponse, type PinnedHttpStreamTransport } from '@/network/pinnedHttp';
import type { ManagedProviderEndpointAccessProjection } from '@/plugins/runtime/invocation/services/managedServicesAdapter';
import type { resolveRuntimeProviderCredential } from '@/providers/spawn/runtimeCredential';

import { ProviderBrokerApplicationFailureError, providerBrokerApplicationFailureBody } from './providerBrokerApplicationFailure';
import { preserveBrokerSourceHealthFailure } from './sourceFailure';
import { withProviderBrokerGenerationHeaderDefaultsV1 } from './requestPolicyV1';
import { markBrokerAccountExhausted, replayBrokerPoolRequest, type BrokerPoolRequestAttempt } from './replayBrokerPoolRequest';

type RuntimeCredentialLease = Extract<Awaited<ReturnType<typeof resolveRuntimeProviderCredential>>, { ok: true }>['lease'];
export type RequestCredentialLease = Omit<RuntimeCredentialLease, 'credential'> & Readonly<{
  credential?: RuntimeCredentialLease['credential'];
  poolAccountId?: string;
  queryParameters?: Readonly<Record<string, string>>;
  /** `readBody` keeps what it reads, so the caller still receives the whole response. */
  onResponse?(response: Readonly<{
    status: number;
    headers: PinnedHttpStreamResponse['headers'];
    readBody(): Promise<string>;
  }>, signal: AbortSignal): Promise<Readonly<{ exhaustedAccountId: string }> | void>;
}>;

type OpenInput = Readonly<{
  applicationEndpointTemplateId: string;
  applicationBaseUrl: string;
  endpoint: Readonly<{
    normalizedUrl: string;
    resolvedAddresses: readonly string[];
    publicHeaders: Readonly<Record<string, string>>;
  }>;
  signal: AbortSignal;
  isCurrent(signal?: AbortSignal): Promise<boolean>;
  acquireRequestCredential(signal?: AbortSignal): Promise<RequestCredentialLease | null>;
}>;

export type ProviderConnectionHttpTransport = Readonly<{
  open(input: OpenInput): Promise<(ManagedProviderEndpointAccessProjection & Readonly<{
    retire(): Promise<void>;
  }>) | null>;
}>;

const PRIVATE_HEADERS = new Set([
  'authorization', 'proxy-authorization', 'x-api-key', 'api-key', 'x-goog-api-key',
  'host', 'connection', 'keep-alive', 'proxy-authenticate', 'te', 'trailer',
  'transfer-encoding', 'upgrade', 'content-length', 'accept-encoding',
  'cookie', 'set-cookie', 'set-cookie2',
]);

function mayForwardHeader(name: string): boolean {
  return !PRIVATE_HEADERS.has(name) && !name.startsWith('x-happier-');
}

function sourceUnavailable(): ProviderBrokerApplicationFailureError {
  return new ProviderBrokerApplicationFailureError({ ok: false, reasonCode: 'source_unavailable' });
}

const UPSTREAM_UNAVAILABLE = 'Upstream unavailable';

export function isProviderConnectionTransportFailure(response: ManagedServiceResponse): boolean {
  return response.statusText === UPSTREAM_UNAVAILABLE;
}

function upstreamUnavailable(cause?: unknown): ManagedServiceResponse {
  const failure = cause === undefined ? null : providerBrokerApplicationFailureBody({
    ok: false, reasonCode: 'broker_unavailable', failureCause: projectActionFailureCauseV1(cause),
  }, undefined);
  return {
    ok: false, status: 502, statusText: UPSTREAM_UNAVAILABLE,
    headers: failure ? { 'content-type': 'application/json' } : {},
    body: failure ? new Response(JSON.stringify(failure)).body : null,
  };
}

function requestTarget(input: OpenInput, basePath: string, pathAndQuery: string): URL {
  const acceptedPath = normalizeProviderOriginRelativePathSyntax(pathAndQuery, { allowQuery: true });
  const queryStart = acceptedPath.indexOf('?');
  const path = queryStart === -1 ? acceptedPath : acceptedPath.slice(0, queryStart);
  if (basePath && path !== basePath && !path.startsWith(`${basePath}/`)) throw sourceUnavailable();
  const target = new URL(input.endpoint.normalizedUrl);
  target.pathname = `${target.pathname.replace(/\/$/u, '')}${path.slice(basePath.length) || '/'}`;
  target.search = queryStart === -1 ? '' : acceptedPath.slice(queryStart);
  return target;
}

function requestHeaders(input: OpenInput, request: ManagedServiceRequest, lease: RequestCredentialLease): Readonly<Record<string, string>> {
  const material = new Map<string, string>();
  for (const credential of lease.credential ? [lease.credential, ...(lease.credential.additionalCredentials ?? [])] : []) {
    const name = credential.name.toLowerCase();
    if (credential.kind !== 'httpHeader' || !credential.value || /[\u0000-\u001f\u007f]/u.test(credential.value)
      || material.has(name) || Object.hasOwn(input.endpoint.publicHeaders, name)) throw sourceUnavailable();
    material.set(name, credential.value);
  }
  const headers: Record<string, string> = Object.create(null);
  for (const [rawName, value] of Object.entries(request.headers ?? {})) {
    const name = rawName.toLowerCase();
    if (!mayForwardHeader(name) || material.has(name)) continue;
    if (Object.hasOwn(input.endpoint.publicHeaders, name)) {
      if (value !== input.endpoint.publicHeaders[name]) throw sourceUnavailable();
      continue;
    }
    headers[name] = value;
  }
  return withProviderBrokerGenerationHeaderDefaultsV1(request,
    Object.assign(headers, input.endpoint.publicHeaders, Object.fromEntries(material), { 'accept-encoding': 'identity' }));
}

/** Reads a refusal to its end and hands the same chunks to the next reader. */
async function bufferResponse(response: PinnedHttpStreamResponse): Promise<Readonly<{ response: PinnedHttpStreamResponse; body: string }>> {
  const chunks: Uint8Array[] = [];
  for (let chunk = await response.read(); chunk !== null; chunk = await response.read()) chunks.push(chunk);
  const body = Buffer.concat(chunks).toString('utf8');
  return { body, response: { ...response, cancel: () => response.cancel(), read: async () => chunks.shift() ?? null } };
}

function streamResponseBody(response: PinnedHttpStreamResponse, signal: AbortSignal, lease: RequestCredentialLease): ReadableStream<Uint8Array> {
  const sanitizer = lease.createStreamingSanitizer();
  const encoder = new TextEncoder();
  let settled = false;
  const settle = () => {
    if (settled) return;
    settled = true;
    signal.removeEventListener('abort', settle);
    response.cancel();
    lease.close();
  };
  signal.addEventListener('abort', settle, { once: true });
  if (signal.aborted) settle();
  return new ReadableStream<Uint8Array>({
    async pull(controller) {
      try {
        signal.throwIfAborted();
        for (;;) {
          const chunk = await response.read();
          if (settled) {
            signal.throwIfAborted();
            return;
          }
          if (chunk === null) {
            const tail = sanitizer.flush();
            if (tail) controller.enqueue(encoder.encode(tail));
            controller.close();
            settle();
            return;
          }
          const safe = sanitizer.push(chunk);
          if (safe) {
            controller.enqueue(encoder.encode(safe));
            return;
          }
        }
      } catch (error) {
        settle();
        controller.error(error);
      }
    },
    cancel: settle,
  });
}

/** Opens scoped access from admitted source facts. The source owner provides a
 * fresh credential for each request and the network owner dials its admitted IPs. */
export function createProviderConnectionHttpTransport(
  options: Readonly<{ openHttp?: PinnedHttpStreamTransport }> = {},
): ProviderConnectionHttpTransport {
  const openHttp = options.openHttp ?? openPinnedHttpStream;
  return {
    async open(input) {
      if (Object.keys(input.endpoint.publicHeaders).some(name => !mayForwardHeader(name))) return null;
      if (!await input.isCurrent(input.signal)) return null;
      const scope = new AbortController();
      const lifetime = AbortSignal.any([scope.signal, input.signal]);
      const basePath = new URL(input.applicationBaseUrl).pathname.replace(/\/$/u, '');
      const request = async (requestInput: ManagedServiceRequest): Promise<ManagedServiceResponse> => {
        const signal = requestInput.signal ? AbortSignal.any([lifetime, requestInput.signal]) : lifetime;
        signal.throwIfAborted();
        const target = requestTarget(input, basePath, requestInput.pathAndQuery);
        const acquireLease = () => input.acquireRequestCredential(signal).catch(error => {
          signal.throwIfAborted();
          if (error instanceof ConnectedServiceSpawnNoEligibleMemberError) throw error;
          const providerError = ProviderErrorV1Schema.safeParse(error);
          if (providerError.success) throw providerError.data;
          preserveBrokerSourceHealthFailure(error);
          throw new ProviderBrokerApplicationFailureError({ ok: false, reasonCode: 'source_unavailable',
            failureCause: projectActionFailureCauseV1(error) });
        });
        const firstLease = await acquireLease();
        if (!firstLease) throw sourceUnavailable();
        const send = async (lease: RequestCredentialLease): Promise<BrokerPoolRequestAttempt<ManagedServiceResponse>> => {
          let response: PinnedHttpStreamResponse | undefined;
          try {
            const headers = requestHeaders(input, requestInput, lease);
            const url = new URL(target);
            for (const [name, value] of Object.entries(lease.queryParameters ?? {})) url.searchParams.set(name, value);
            signal.throwIfAborted();
            let received = await openHttp({
              url: url.href, validatedAddresses: input.endpoint.resolvedAddresses, headers,
              method: requestInput.method, body: requestInput.body, signal,
            });
            response = received;
            const encoding = received.headers['content-encoding'];
            if (signal.aborted || (received.status >= 300 && received.status < 400)
              || (encoding !== undefined && encoding.toLowerCase() !== 'identity')) {
              received.cancel();
              lease.close();
              return { result: upstreamUnavailable() };
            }
            let bodyFailure: unknown;
            const recovery = await lease.onResponse?.({ status: received.status, headers: received.headers, readBody: async () => {
              try {
                const buffered = await bufferResponse(received);
                received = buffered.response;
                return buffered.body;
              } catch (error) {
                bodyFailure = error;
                throw error;
              }
            } }, signal).catch(error => {
              if (error instanceof ConnectedServiceSpawnNoEligibleMemberError) throw error;
            });
            if (bodyFailure !== undefined) throw bodyFailure;
            signal.throwIfAborted();
            const filtered = Object.fromEntries(Object.entries(received.headers).flatMap(([name, value]) => (
              value !== undefined && mayForwardHeader(name) && !lease.containsSensitiveValue(value) ? [[name, value]] : []
            )));
            const body = streamResponseBody(received, signal, lease);
            const result = { status: received.status, ok: received.status >= 200 && received.status < 300,
              statusText: '', headers: filtered, body };
            if (recovery?.exhaustedAccountId !== undefined) markBrokerAccountExhausted(result, recovery.exhaustedAccountId);
            return lease.poolAccountId !== undefined && recovery?.exhaustedAccountId === lease.poolAccountId
              ? { result, refusal: { memberKey: lease.poolAccountId, discard: () => body.cancel() } }
              : { result };
          } catch (error) {
            response?.cancel();
            lease.close();
            throw error;
          }
        };
        try {
          return await replayBrokerPoolRequest(await send(firstLease), async refused => {
            const next = await acquireLease().catch(error => {
              signal.throwIfAborted();
              if (error instanceof ConnectedServiceSpawnNoEligibleMemberError) throw error;
              return null;
            });
            if (next?.poolAccountId !== undefined && !refused.has(next.poolAccountId)) return send(next);
            next?.close();
            return null;
          }, signal);
        } catch (error) {
          if (error instanceof ProviderBrokerApplicationFailureError || error instanceof ConnectedServiceSpawnNoEligibleMemberError) throw error;
          return upstreamUnavailable(error);
        }
      };
      return {
        access: {
          endpointUrl: id => id === input.applicationEndpointTemplateId ? input.applicationBaseUrl : null,
          request,
        },
        isCurrent: () => !lifetime.aborted,
        cleanup: () => scope.abort(),
        retire: async () => scope.abort(),
      };
    },
  };
}
