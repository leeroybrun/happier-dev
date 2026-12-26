import type { DecryptedArtifact } from '@/sync/domains/artifacts/artifactTypes';
import { t } from '@/text';

type LockedArtifactFacts = Pick<Extract<DecryptedArtifact, { isDecrypted: false }>, 'availability' | 'access'>;

/** `title` and `body` are the item's own page; a row or a line elsewhere says `title` and the shorter `hint`. */
export type LockedArtifactPresentation = Readonly<{ title: string; body?: string; hint?: string }>;

/** What a person reads where an Artifact they may see can't be opened yet. */
export function presentLockedArtifact(artifact: LockedArtifactFacts): LockedArtifactPresentation {
    const { reason } = artifact.availability;
    if (reason === 'question_not_confirmed') {
        return { title: t('artifacts.browser.locked.questionTitle'), body: t('artifacts.browser.locked.questionBody'), hint: t('artifacts.browser.locked.questionBody') };
    }
    // No key can come to an Account with Home-managed storage, so it reads what it can change itself.
    if (reason === 'plain_account') {
        return { title: t('artifacts.browser.locked.plainTitle'), body: t('artifacts.browser.locked.plainBody'), hint: t('artifacts.browser.locked.plainHint') };
    }
    // Someone else's item: a person who manages it passes the key on. Your own item needs your own recovery.
    if (reason === 'key_not_held' && artifact.access !== 'owner') {
        return { title: t('artifacts.browser.locked.title'), body: t('artifacts.browser.locked.body'), hint: t('artifacts.browser.locked.hint') };
    }
    if (reason === 'key_not_held' || reason === 'encryption_material_unavailable') {
        return { title: t('settingsAccount.restoreRequiredTitle'), body: t('settingsAccount.secretKeyMissing'), hint: t('settingsAccount.secretKeyMissing') };
    }
    return { title: t('artifacts.browser.locked.unreadableTitle') };
}

/** The same words on one line, for a menu row or a status line. */
export function lockedArtifactLine(locked: LockedArtifactPresentation): string {
    return [locked.title, locked.hint].filter(Boolean).join(' · ');
}
