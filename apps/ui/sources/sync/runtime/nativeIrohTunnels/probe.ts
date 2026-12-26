import type { LoopbackTunnelProbeResult } from '@/sync/runtime/nativeLoopbackTunnels/types';

import { createEndpointReadinessProbe } from '@/sync/runtime/connectivity/createEndpointReadinessProbe';
import type { ServerReachabilityLease } from '@/sync/runtime/connectivity/serverReachabilitySupervisorPool';
import { readServerFeaturesCertificateFailure, verifyHomeEndpointIdentity } from '@/sync/api/capabilities/serverFeaturesClient';
import { resolveHomeClientCertificateOrigin } from '@/sync/domains/server/url/serverUrlCanonical';
import { captureHomeCredentialRecovery } from '@/sync/runtime/orchestration/homeAccountChange';
import { throwIfAborted } from '@/utils/runtime/abortSignals';
import type { PreparedHomeCertificateEndpoint } from '@/sync/runtime/homeClientCertificates/runtime';
import { HomeClientCertificateTransportError, readHomeClientCertificateFailureCode } from '@/sync/runtime/homeClientCertificates/types';
import type { IrohHomeTunnelRequest } from './types';

export type IrohHomeTunnelProbeFailureReason =
    | 'health-unavailable'
    | 'auth-failed'
    | 'identity-mismatch'
    | 'features-unavailable';

/**
 * Shared Home endpoint verification for a native lease, a declared HTTPS address, or the
 * plain-HTTP address of a Home saved with its identity, in order:
 * 1. public `/v1/features` through the exact transport origin, whose
 *    `serverIdentityId` must equal the expected Home identity; a different Home,
 *    or an answer that is not a Happier Home, is refused before any credential
 *    leaves. The identity is public, so this does not authenticate the listener:
 *    it catches a different Home, not an impostor, and loopback carries the same
 *    local-machine trust as other loopback endpoints (docs/peer-mediation.md);
 * 2. real endpoint readiness against that same origin: `/v1/auth/ping` with the
 *    scoped token for an enrolled caller, or `/health` for pre-token enrollment
 *    (authenticated readiness subsumes health).
 *
 * Both existing probe owners are composed (never duplicated): the combined
 * mode-aware readiness probe and the explicit-endpoint feature probe with the
 * canonical URL kept as the cache/profile key and the selected origin as transport.
 */
export async function probeIrohHomeTunnelOrigin(
    url: string,
    request: Pick<IrohHomeTunnelRequest, 'homeServerIdentityId' | 'canonicalServerUrl' | 'remoteHostId' | 'verification'>,
    options?: Readonly<{
        onReadyLease?: (lease: ServerReachabilityLease) => void;
        certificateEndpoint?: PreparedHomeCertificateEndpoint;
        redirect?: 'error';
        reuseVerifiedHttps?: true;
        signal?: AbortSignal;
    }>,
): Promise<LoopbackTunnelProbeResult<IrohHomeTunnelProbeFailureReason>> {
    const homeServerIdentityId = request.homeServerIdentityId.trim();
    const token = request.verification.kind === 'authenticated'
        ? request.verification.token.trim()
        : null;
    if (!homeServerIdentityId || (request.verification.kind === 'authenticated' && !token)) {
        // Authenticated acquisition requires its scoped token; both modes
        // require the expected Home identity before any request is made.
        return { ok: false, reason: 'auth-failed' };
    }

    const readCurrentCredentials = token
        ? captureHomeCredentialRecovery(homeServerIdentityId, token, true).readCurrentCredentials
        : undefined;
    const identity = await verifyHomeEndpointIdentity({
        canonicalServerUrl: request.canonicalServerUrl,
        runtimeOrigin: url,
        serverIdentityId: homeServerIdentityId,
        serverId: request.remoteHostId,
        force: true,
        redirect: options?.redirect,
        // A caller asking for its own readiness lease still needs the readiness check.
        reuseVerifiedHttps: options?.reuseVerifiedHttps && !options.onReadyLease,
        certificateEndpoint: options?.certificateEndpoint,
        signal: options?.signal,
    });
    throwIfAborted(options?.signal);
    if (identity.kind === 'identity_mismatch') return { ok: false, reason: 'identity-mismatch' };
    if (identity.kind === 'unavailable') {
        const { observation } = identity;
        const certificateFailure = resolveHomeClientCertificateOrigin(url)
            ? readServerFeaturesCertificateFailure(observation)
            : observation.status === 'error' ? observation.certificateFailure : undefined;
        if (certificateFailure) throw new HomeClientCertificateTransportError(certificateFailure.code);
        // An unavailable origin and a listener that cannot prove it is Happier have different fallback policy.
        return {
            ok: false,
            reason: observation.status === 'error' && observation.reason !== 'identity_conflict'
                ? 'features-unavailable' : 'identity-mismatch',
        };
    }
    if (identity.hasPublishedReadiness) return { ok: true };

    const readiness = await createEndpointReadinessProbe({
        endpoint: url,
        token: readCurrentCredentials?.()?.token ?? token,
        ...(readCurrentCredentials ? { readToken: () => readCurrentCredentials()?.token ?? null } : {}),
        purpose: 'home_carrier_admission',
        ...(options?.signal ? { signal: options.signal } : {}),
        ...(options?.onReadyLease ? { onReadyLease: options.onReadyLease } : {}),
        ...(options?.certificateEndpoint ? { certificateEndpoint: options.certificateEndpoint } : {}),
    })();
    if (readiness.status === 'server_unreachable') {
        const failure = readHomeClientCertificateFailureCode(readiness.failure?.code);
        if (failure) throw new HomeClientCertificateTransportError(failure.code);
    }
    if (readiness.status === 'auth_failed') {
        return { ok: false, reason: 'auth-failed' };
    }
    if (readiness.status !== 'ready') {
        return { ok: false, reason: 'health-unavailable' };
    }
    return { ok: true };
}
