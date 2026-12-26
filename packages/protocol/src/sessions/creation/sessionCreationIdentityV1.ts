import { lazyZodSchema } from '../../lazyZodSchema.js';
import { sha256 } from '@noble/hashes/sha2.js';
import { z } from '../../zodRuntimePolicy.js';

import { encodeBase64 } from '../../crypto/base64.js';
import { readNonEmptyString } from '../../inputs/inputRecords.js';

const textEncoder = new TextEncoder();

export const PRESENT_USER_SESSION_CREATION_NAMESPACE = 'user' as const;

export const SESSION_CREATION_TAG_V1_PREFIX = 'create:v1:' as const;

/**
 * Public durable identity for one logical Session creation. The host derives
 * its namespace and never accepts a final server tag from callers.
 */
export const SessionCreationKeyV1Schema = lazyZodSchema(() => z.string().check(z.trim(), z.minLength(1))
  .brand<'SessionCreationKeyV1'>());
export type SessionCreationKeyV1 = z.infer<typeof SessionCreationKeyV1Schema>;

const SessionCreationNamespaceV1Schema = lazyZodSchema(() => z.string().check(z.trim(), z.minLength(1)));

export const SessionCreationTagV1Schema = lazyZodSchema(() => z.string().check(z.regex(/^create:v1:[A-Za-z0-9_-]{43}$/u, 'Session creation tags must be canonical opaque V1 SHA-256 identifiers.')).brand<'SessionCreationTagV1'>());
export type SessionCreationTagV1 = z.infer<typeof SessionCreationTagV1Schema>;

/**
 * Produces the sole persisted Session tag from a host-owned caller namespace
 * and one validated public creation key. The raw key remains out of server
 * indexes, logs, and API payloads.
 */
export function deriveSessionCreationTagV1(params: Readonly<{
  callerCreationNamespace: string;
  creationKey: string;
}>): SessionCreationTagV1 {
  const namespace = SessionCreationNamespaceV1Schema.parse(
    params.callerCreationNamespace,
  );
  const creationKey = SessionCreationKeyV1Schema.parse(params.creationKey);
  const digest = encodeBase64(
    sha256(textEncoder.encode(`${namespace}\0${creationKey}`)),
    'base64url',
  );
  return SessionCreationTagV1Schema.parse(
    `${SESSION_CREATION_TAG_V1_PREFIX}${digest}`,
  );
}

/** A signed Action's request identity is the fallback when the author supplied no key. */
export function resolveSessionSpawnCreationKeyV1(creationKey: unknown, actionRequestId: unknown): SessionCreationKeyV1 | null {
  const explicit = SessionCreationKeyV1Schema.safeParse(creationKey);
  if (explicit.success) return explicit.data;
  const requestId = readNonEmptyString(actionRequestId);
  return requestId ? SessionCreationKeyV1Schema.parse(`action-request:${requestId}`) : null;
}

/** Address of the prepared birth for a scoped Start. The signed birth tag still binds its exact envelope. */
export function deriveScopedStartSessionIdV1(params: Readonly<{
  homeId: string;
  accountId: string;
  machineId: string;
  requestId: string;
}>): string {
  const tag = deriveSessionCreationTagV1({
    callerCreationNamespace: JSON.stringify(['scoped-start-session', params.homeId, params.accountId, params.machineId]),
    creationKey: params.requestId,
  });
  return `scoped-start-${tag.slice(SESSION_CREATION_TAG_V1_PREFIX.length)}`;
}

/** Native Workflow startup and its canonical Action retain the same birth identity. */
export function deriveWorkflowSessionCreationTag(serverId: string, runId: string, creationKey: string): SessionCreationTagV1 {
  return deriveSessionCreationTagV1({ callerCreationNamespace: JSON.stringify(['workflow', serverId, runId]), creationKey });
}
