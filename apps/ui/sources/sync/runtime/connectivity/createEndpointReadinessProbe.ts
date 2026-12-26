import type { PreparedHomeCertificateEndpoint } from '@/sync/runtime/homeClientCertificates/runtime';
import type { ManagedConnectionState, ReadinessProbeResult } from '@happier-dev/connection-supervisor';

import { Platform } from 'react-native';
import { isDesktopHost } from '@/utils/platform/desktopHost';
import { classifyAccessEndpointHostedHttpsCompatibility } from '@/sync/domains/accessEndpoints/classify';
import { sanitizeEndpointErrorMessage } from './sanitizeEndpointErrorMessage';
import { throwIfAborted } from '@/utils/runtime/abortSignals';
import { isRuntimeActive, waitForRuntimeActive } from '@/utils/runtime/isRuntimeActive';
import { acquireServerReachabilitySupervisor, subscribeServerReachabilityState, type ServerReachabilityLease } from './serverReachabilitySupervisorPool';

/** Probe-local browser refusal detail, independent of the message shown to people. */
export type EndpointReadinessProbeResult = ReadinessProbeResult & Readonly<{
    blockedBy?: 'inactive' | 'mixed_content';
}>;

type EndpointReadinessProbePurpose = 'home_address_connection' | 'home_carrier_admission';

function normalizeAbsoluteHttpBaseUrl(raw: string): string | null {
    const value = String(raw ?? '').trim();
    if (!value) return null;
    try {
        const url = new URL(value);
        if (url.protocol !== 'http:' && url.protocol !== 'https:') {
            return null;
        }
        if (url.username || url.password) {
            url.username = '';
            url.password = '';
        }
        url.hash = '';
        url.search = '';
        return url.toString().replace(/\/+$/, '');
    } catch {
        return null;
    }
}

export function isWebMixedContentBlocked(baseUrl: string): boolean {
    if (Platform.OS !== 'web') return false;
    const pageProtocol = (globalThis as unknown as { location?: { protocol?: string } }).location?.protocol;
    return classifyAccessEndpointHostedHttpsCompatibility({
        httpBaseUrl: baseUrl,
        clientContext: pageProtocol === 'https:' ? 'hosted-https-web' : 'web',
    }) === 'mixed-content-blocked';
}

export function readEndpointReadinessResultFromState(state: ManagedConnectionState): EndpointReadinessProbeResult | null {
    if (state.phase === 'online') return { status: 'ready' };
    const errorMessage = sanitizeEndpointErrorMessage(state.lastErrorMessage);
    const detail = errorMessage ? { errorMessage } : {};
    if (state.phase === 'auth_failed') return { status: 'auth_failed', ...detail };
    if (state.phase !== 'offline') return null;
    if (state.reason === 'probe_failed' || state.reason === 'server_restarting') {
        return {
            status: 'retry_later',
            reason: state.reason,
            ...(state.nextRetryAt === null ? {} : { retryAfterMs: Math.max(0, state.nextRetryAt - Date.now()) }),
            ...detail,
        };
    }
    return { status: 'server_unreachable', ...detail, ...(state.failure ? { failure: state.failure } : {}) };
}

export function readEndpointReadinessBlockedResult(
    endpoint: string,
    purpose?: EndpointReadinessProbePurpose,
): EndpointReadinessProbeResult | null {
    const backgroundRetryAfterMs = 60_000;
    // A desktop app window can acquire its Home before native reveals the window.
    const canVerifyHiddenCarrier = purpose === 'home_carrier_admission' && isDesktopHost();
    if (!canVerifyHiddenCarrier && !isRuntimeActive()) {
        return { status: 'retry_later', retryAfterMs: backgroundRetryAfterMs, blockedBy: 'inactive', errorMessage: 'Runtime is inactive' };
    }
    const normalized = normalizeAbsoluteHttpBaseUrl(endpoint);
    if (!normalized) return { status: 'server_unreachable', errorMessage: 'Invalid endpoint URL' };
    if (isWebMixedContentBlocked(normalized)) {
        return {
            status: 'retry_later',
            retryAfterMs: backgroundRetryAfterMs,
            blockedBy: 'mixed_content',
            errorMessage: 'Browser blocked mixed content (HTTPS app cannot reach HTTP endpoint)',
        };
    }
    return null;
}

export function createEndpointReadinessProbe(params: Readonly<{
    endpoint: string;
    token: string | null | (() => string | null) | (() => Promise<string | null>);
    readToken?: () => string | null;
    signal?: AbortSignal;
    certificateEndpoint?: PreparedHomeCertificateEndpoint;
    purpose?: EndpointReadinessProbePurpose;
    onAdmitted?: () => void;
    /** Transfers ownership of the verified online reachability lease instead of releasing it immediately. */
    onReadyLease?: (lease: ServerReachabilityLease) => void;
}>): () => Promise<EndpointReadinessProbeResult> {
    const endpoint = normalizeAbsoluteHttpBaseUrl(params.endpoint);
    const resolveToken = async (): Promise<string | null> => {
        try {
            const raw = typeof params.token === 'function' ? params.token() : params.token;
            const resolved = raw instanceof Promise ? await raw : raw;
            const value = typeof resolved === 'string' ? resolved.trim() : '';
            return value.length > 0 ? value : null;
        } catch {
            return null;
        }
    };

    return async () => {
        let blocked = readEndpointReadinessBlockedResult(params.endpoint, params.purpose);
        // Keep an explicit Home connection pending until it can observe readiness.
        while (params.purpose === 'home_address_connection' && blocked?.blockedBy === 'inactive') {
            await waitForRuntimeActive(params.signal);
            throwIfAborted(params.signal);
            blocked = readEndpointReadinessBlockedResult(params.endpoint, params.purpose);
        }
        if (blocked) return blocked;
        // The guard above establishes an absolute HTTP endpoint.
        if (!endpoint) throw new Error('Invalid endpoint URL');
        throwIfAborted(params.signal);
        params.onAdmitted?.();
        return await new Promise<EndpointReadinessProbeResult>((resolve, reject) => {
            let settled = false;
            let leaseTransferred = false;
            let unsubscribe = () => {};
            let release = () => {};
            const cleanup = () => {
                unsubscribe();
                if (!leaseTransferred) release();
                params.signal?.removeEventListener('abort', onAbort);
            };
            const onAbort = () => {
                if (settled) return;
                settled = true;
                cleanup();
                const error = new Error('Aborted');
                error.name = 'AbortError';
                reject(error);
            };
            params.signal?.addEventListener('abort', onAbort, { once: true });
            if (params.signal?.aborted) {
                onAbort();
                return;
            }
            void resolveToken().then((token) => {
                if (settled) return;
                // The Home pool owns the network probe. This caller observes its
                // verdict and releases only its own demand, including on abort.
                // An endpoint probe names its exact address: it is the transport.
                const leasePromise = acquireServerReachabilitySupervisor({ serverUrl: endpoint, token, runtimeOrigin: endpoint,
                    certificateEndpoint: params.certificateEndpoint, signal: params.signal,
                    ...(params.readToken ? { readToken: params.readToken } : {}),
                });
                release = () => {
                    void leasePromise.then((lease) => lease.release()).catch(() => {});
                };
                const finish = (result: EndpointReadinessProbeResult) => {
                    if (settled) return;
                    settled = true;
                    if (result.status === 'ready' && params.onReadyLease) {
                        leaseTransferred = true;
                        unsubscribe();
                        void leasePromise.then((lease) => {
                            params.signal?.removeEventListener('abort', onAbort);
                            if (params.signal?.aborted) {
                                void lease.release().catch(() => {});
                                const error = new Error('Aborted');
                                error.name = 'AbortError';
                                reject(error);
                                return;
                            }
                            try {
                                params.onReadyLease!(lease);
                            } catch {
                                void lease.release().catch(() => {});
                            }
                            resolve(result);
                        }, (error: unknown) => {
                            params.signal?.removeEventListener('abort', onAbort);
                            if (params.signal?.aborted) reject(error);
                            else resolve(result);
                        });
                        return;
                    }
                    cleanup();
                    resolve(result);
                };
                const detach = subscribeServerReachabilityState(endpoint, (state) => {
                    const result = readEndpointReadinessResultFromState(state);
                    if (result) finish(result);
                }, token, params.certificateEndpoint);
                unsubscribe = detach;
                if (settled) unsubscribe();
                void leasePromise.catch((error: unknown) => {
                    if (settled) return;
                    settled = true;
                    cleanup();
                    reject(error);
                });
            });
        });
    };
}
