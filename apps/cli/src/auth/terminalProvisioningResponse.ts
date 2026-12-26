import type { PairingProvisioningFailure } from '@happier-dev/protocol/crypto/pairingProvisioning';
import { claimTerminalProvisioningV3Response, type TerminalProvisioningV2Response } from '@happier-dev/protocol/crypto/terminalProvisioningV2';

export type TerminalPairingAuthentication = Readonly<{
  secret: Uint8Array;
  createdAtMs: number;
  expiresAtMs: number;
  /** Effective approval deadline; absent/null when an older relay does not report it. */
  requestExpiresAtMs?: number | null;
}>;

export type OpenTerminalProvisioningResponseResult = TerminalProvisioningV2Response & Readonly<{ authenticated: true }>;

const TERMINAL_PAIRING_AUTHENTICATION_TTL_MS = 60 * 60 * 1_000;

export function createTerminalPairingAuthentication(params: Readonly<{
  nowMs: number;
  randomBytes: (length: number) => Uint8Array;
}>): TerminalPairingAuthentication {
  const secret = params.randomBytes(32);
  if (secret.length !== 32 || !Number.isSafeInteger(params.nowMs) || params.nowMs < 0) {
    throw new Error('Unable to create terminal pairing authentication');
  }
  return {
    secret,
    createdAtMs: params.nowMs,
    expiresAtMs: params.nowMs + TERMINAL_PAIRING_AUTHENTICATION_TTL_MS,
  };
}

export function applyTerminalAuthRequestExpiry(
  pairing: TerminalPairingAuthentication,
  response: unknown,
): TerminalPairingAuthentication {
  const expiresAt = response && typeof response === 'object' && 'expiresAt' in response
    ? response.expiresAt
    : undefined;
  if (typeof expiresAt !== 'number' || !Number.isSafeInteger(expiresAt) || expiresAt <= pairing.createdAtMs) {
    return { ...pairing, requestExpiresAtMs: null };
  }
  const expiresAtMs = Math.min(pairing.expiresAtMs, expiresAt);
  return { ...pairing, expiresAtMs, requestExpiresAtMs: expiresAtMs };
}

function formatMinutes(durationMs: number): string {
  const minutes = Math.max(1, Math.round(durationMs / 60_000));
  return minutes === 1 ? '1 minute' : `${minutes} minutes`;
}

/** `waitTimeoutMs`: how long this terminal itself keeps waiting, when that ends before the link does. */
export function formatTerminalPairingExpiryNotice(pairing: TerminalPairingAuthentication, waitTimeoutMs: number | null = null): string {
  const linkMs = pairing.requestExpiresAtMs == null ? null : pairing.requestExpiresAtMs - Date.now();
  const usableMs = waitTimeoutMs === null ? linkMs : Math.min(linkMs ?? waitTimeoutMs, waitTimeoutMs);
  return `${usableMs === null ? 'This link expires soon.' : `This link works for ${formatMinutes(usableMs)}.`} If it stops working, run the command again.`;
}

const TERMINAL_PAIRING_FAILURES = {
  unknown_pairing_envelope: {
    code: 'AUTH_PAIRING_V3_REQUIRED',
    message: 'Unsupported terminal pairing response. Update Happier on both devices and start a new pairing request.',
  },
  wrong_pairing_transcript: {
    code: 'AUTH_RESPONSE_INVALID',
    message: 'The response could not be verified for this terminal pairing request. Start a new pairing request.',
  },
  expired: {
    code: 'AUTH_REQUEST_EXPIRED',
    message: 'Authentication request expired. Start a new pairing request.',
  },
} as const satisfies Record<PairingProvisioningFailure, { code: string; message: string }>;

type TerminalPairingFailure = (typeof TERMINAL_PAIRING_FAILURES)[PairingProvisioningFailure];

export function openTerminalProvisioningResponse(params: Readonly<{
  payload: Uint8Array;
  terminalSecretKey: Uint8Array;
  terminalPublicKey: Uint8Array;
  pairing: TerminalPairingAuthentication | null;
  nowMs: number;
  supportsTokenOnly?: boolean;
  /** Only for a caller that registers a restricted sign-in through its verified binding. */
  supportsRestrictedMachine?: true;
}>): OpenTerminalProvisioningResponseResult | (TerminalPairingFailure & { type: 'failure' }) {
  if (!params.pairing) return { type: 'failure', ...TERMINAL_PAIRING_FAILURES.unknown_pairing_envelope };
  const context = {
    payload: params.payload,
    recipientSecretKey: params.terminalSecretKey,
    terminalEphemeralPublicKey: params.terminalPublicKey,
    pairingSecret: params.pairing.secret,
    createdAtMs: params.pairing.createdAtMs,
    expiresAtMs: params.pairing.expiresAtMs,
    nowMs: params.nowMs,
  };
  const claim = params.supportsRestrictedMachine
    ? claimTerminalProvisioningV3Response({ ...context, supportsRestrictedMachine: true })
    : claimTerminalProvisioningV3Response(context);
  if (!claim.ok) return { type: 'failure', ...TERMINAL_PAIRING_FAILURES[claim.reason] };
  return claim.material.type === 'tokenOnly' && params.supportsTokenOnly !== true
    ? { type: 'failure', ...TERMINAL_PAIRING_FAILURES.unknown_pairing_envelope }
    : { ...claim.material, authenticated: true };
}
