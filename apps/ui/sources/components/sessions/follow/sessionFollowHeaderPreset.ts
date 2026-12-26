import {
  projectSessionFollowDefaultPolicyV1,
  resolveEffectiveAccountFollowPolicyV1,
  type SessionAutoFollowPreferencesV1,
} from '@happier-dev/protocol/sessions/follow/accountFollow';
import type { FollowPolicyV1 } from '@happier-dev/protocol/sessions/follow/sessionFollowPolicyV1';
import { isSessionPersonallyTrackedForViewerV1 } from '@happier-dev/protocol/sessions/personal/tracking';

import { normalizeSessionViewerCompatibility } from '@/sync/domains/session/readState/sessionViewer';
import { isSessionAccessOwner } from '@/sync/engine/sessions/normalizeSessionAccessProjection';
import { t } from '@/text';

/** What the header chip says: the effective delivery preset, or `none` when delivery is off. */
export type SessionFollowHeaderPreset = FollowPolicyV1['preset'] | 'none';

/** The Follow level in words, shared by the header chip, the menus and Info's Follow row. */
export function sessionFollowPresetLabel(preset: SessionFollowHeaderPreset): string {
  switch (preset) {
    case 'none': return t('session.follow.follow');
    case 'everything': return t('session.follow.policy.everything');
    case 'important': return t('session.follow.policy.important');
    case 'quiet': return t('session.follow.policy.quiet');
    case 'custom': return t('session.follow.policy.custom');
  }
}

/**
 * The personal Follow level the header chip shows, from the synced viewer facts through the Home's own
 * owners: owner-or-active-Follow tracking, then the effective policy (an owner without a stored
 * choice is Important), then the Account's built-in Follow for assigned or shared work, which the
 * Home delivers without a stored choice. A malformed current projection is unknown (null), never a claimed level.
 */
export function readSessionFollowHeaderPreset(
  session: Parameters<typeof normalizeSessionViewerCompatibility>[0] & Readonly<{ archivedAt?: number | null }>,
  defaultPreferences?: SessionAutoFollowPreferencesV1,
): SessionFollowHeaderPreset | null {
  const normalized = normalizeSessionViewerCompatibility(session);
  if (normalized.kind === 'legacy_owner') return 'important';
  if (normalized.kind !== 'current')
    return session.viewer === undefined ? 'none' : null;
  const isSessionOwner = isSessionAccessOwner(
    session.access,
    session.accessLevel,
  );
  const facts = normalized.viewer.follow;
  if (
    !isSessionPersonallyTrackedForViewerV1({
      isSessionOwner,
      followFacts: facts,
    })
  )
    return (defaultPreferences && session.archivedAt == null
      ? projectSessionFollowDefaultPolicyV1({
          preferences: defaultPreferences,
          relationships: facts.defaultRelationships ?? {},
          hasPersistentFollow: facts.notificationLevel !== null,
        })?.preset
      : undefined) ?? 'none';
  return resolveEffectiveAccountFollowPolicyV1({ facts, isSessionOwner })?.preset ?? 'none';
}
