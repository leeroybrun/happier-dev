import { canonicalSessionDraftAddressV2, isAccountOwnedDraftAddressV2 } from '@happier-dev/protocol/drafts/sessionDraftsV2';

import { getRandomBytes } from '@/platform/cryptoRandom';
import { listAccountDraftsForEncryptionConversion } from '@/sync/api/account/apiSessionDrafts';
import type { AccountScopedStorageContext } from '@/sync/encryption/accountStorageContext';
import { createSessionDraftCipher } from '@/sync/encryption/sessionDraftEncryption';
import type { ServerFetch } from '@/sync/http/client';
import { HappyError } from '@/utils/errors/errors';

import type { AccountEncryptionSessionDraftMigrationCandidate } from './buildAccountEncryptionSessionDraftsDirective';

export async function fetchAccountEncryptionSessionDraftMigrationCandidates(params: Readonly<{
    request: ServerFetch;
    storage: AccountScopedStorageContext;
    assertCurrent: () => void;
}>): Promise<readonly AccountEncryptionSessionDraftMigrationCandidate[]> {
    const cipher = createSessionDraftCipher({
        accountStorage: () => params.storage,
        getSessionContext: () => null,
        randomBytes: getRandomBytes,
    });
    const candidates: AccountEncryptionSessionDraftMigrationCandidate[] = [];
    let after: string | undefined;
    do {
        const page = await listAccountDraftsForEncryptionConversion(params.request, after);
        params.assertCurrent();
        for (const { address, content, revision } of page.items) {
            if (content === null || !isAccountOwnedDraftAddressV2(address)) continue;
            const document = await cipher.open(address, content);
            params.assertCurrent();
            if (!document) throw new HappyError(`Unable to open session draft ${canonicalSessionDraftAddressV2(address)}`, false);
            candidates.push({ address, baseRevision: revision, document });
        }
        after = page.nextAfter;
    } while (after !== undefined);
    return candidates;
}
