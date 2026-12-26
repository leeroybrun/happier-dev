import type { ConnectedAccountMaterialization } from '../../connectedAccounts/establishedRuntimeTypes.js';

/** Validate provider-produced headers before admitting them to the recipient request. */
export function projectRecipientOperationCredentialHeaders(
  projection: Readonly<{ allowedHeaderNames: readonly string[]; requiredHeaderNames: readonly string[] }>,
  materialization: ConnectedAccountMaterialization,
): Readonly<{ kind: 'ready'; headers: Readonly<Record<string, string>> }> | Readonly<{ kind: 'invalid' | 'missing' }> {
  if (materialization.kind !== 'httpHeaders') return { kind: 'invalid' };
  const allowed = new Set(projection.allowedHeaderNames.map(name => name.toLowerCase()));
  const headers = new Map<string, string>();
  for (const [rawName, value] of Object.entries(materialization.headers)) {
    const name = rawName.trim().toLowerCase();
    if (!/^[a-z0-9!#$%&'*+.^_`|~-]+$/u.test(name) || typeof value !== 'string'
      || value.length === 0 || /[\r\n]/u.test(value) || headers.has(name) || !allowed.has(name)) {
      return { kind: 'invalid' };
    }
    headers.set(name, value);
  }
  if (projection.requiredHeaderNames.some(name => !headers.has(name.toLowerCase()))) return { kind: 'missing' };
  return { kind: 'ready', headers: Object.freeze(Object.fromEntries(headers)) };
}
