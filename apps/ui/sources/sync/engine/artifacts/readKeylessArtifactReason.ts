import type { AuthCredentials } from '@/auth/storage/tokenStorage';
import { fetchAccountEncryptionMode } from '@/sync/api/account/apiAccountEncryptionMode';
import type { Artifact, ArtifactLockedReason } from '@/sync/domains/artifacts/artifactTypes';
import type { ServerFetch } from '@/sync/http/client';
import type { CapturedServerReadTransport } from '@/sync/runtime/orchestration/serverScopedRpc/capturedServerReadTransport';
import { throwIfAborted } from '@/utils/runtime/abortSignals';

export type KeylessArtifactReader = Readonly<{
    /** Already read by a caller that needed it. */
    accountMode?: 'plain' | 'e2ee';
    credentials?: AuthCredentials;
    request?: ServerFetch;
    readTransport?: CapturedServerReadTransport;
    signal?: AbortSignal;
}>;

/**
 * Why the reader holds no key for rows their Home sends without one. Nobody can pass a key to an Account with
 * Home-managed storage, so waiting never helps it. The Account mode is asked only when such a row is there;
 * a mode that can't be read keeps the ordinary reason.
 */
export async function readKeylessArtifactReason<Row extends Pick<Artifact, 'access'> & Partial<Pick<Artifact, 'encryptionMode'>>>(
    rows: readonly Row[], reader: KeylessArtifactReader,
): Promise<(row: Row) => ArtifactLockedReason> {
    const needsPassedKey = (row: Row) => row.access !== 'owner' && row.encryptionMode !== 'plain';
    const readMode = async () => {
        if (!reader.credentials) return null;
        const read = await fetchAccountEncryptionMode(reader.credentials, {
            usage: 'identity', retry: 'none', request: reader.request, readTransport: reader.readTransport, signal: reader.signal,
        }).catch(() => null);
        throwIfAborted(reader.signal);
        return read?.mode ?? null;
    };
    const plain = rows.some(needsPassedKey) && (reader.accountMode ?? await readMode()) === 'plain';
    return row => plain && needsPassedKey(row) ? 'plain_account' : 'key_not_held';
}
