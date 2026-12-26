import { usesBackgroundSessionTitleV1, type CodingPromptBehaviorV1 } from '@happier-dev/protocol/prompts/codingPromptBehaviorV1';
import { createActionExecuteFailureError, type ActionExecuteFailure } from '@happier-dev/protocol/actions/actionExecutionResult';
import { normalizeActionsSettingsV1 } from '@happier-dev/protocol/actions/actionSettings';
import { resolveProfiledActionsSettingsV1, resolveSessionApprovalProfileReferenceV1, type BoundApprovalProfileV1, type ReadableApprovalProfileV1 } from '@happier-dev/protocol/actions/approvalProfiles';
import { bindApprovalProfileV1, listReadableApprovalProfilesV1, readBoundApprovalProfileV1 } from '@happier-dev/protocol/actions/approvalProfileArtifactV1';
import type { SessionPersonChoicesV1 } from '@happier-dev/protocol/sessions/control/sessionPersonChoicesV1';
import type { AccountSettings, ActionsSettingsV1 } from '@happier-dev/protocol';
import type { AccountRoleOverridesReadV1 } from '@happier-dev/protocol/prompts/roles/roleOverrideRecordV1';
import type { StoredCredentials } from '@/persistence';
import { runWithServerHttpBaseUrl } from '@/api/client/serverHttpBaseUrl';
import type { SavedSecretOperationContextV1 } from './secrets/savedSecretOperationContext';

import { getActiveAccountSettingsSnapshot, getActiveAccountSettingsSnapshotLifetimeToken, readActiveAccountRoleOverrides, readAccountRoleOverridesFromSnapshot, type ActiveAccountSettingsSnapshot } from './accountSettings/activeAccountSettingsSnapshot';
import { readActionsSettingsOverrideFromEnv } from './actionsSettingsOverride';

type ApprovalPolicyRows = readonly Pick<ReadableApprovalProfileV1, 'id' | 'profile'>[];

export const SESSION_APPROVAL_PROFILE_UNAVAILABLE = {
  ok: false, errorCode: 'approval_context_unavailable',
  error: "This computer can't read which approvals this Session needs, so its Happier tools don't work. Stop it and start a new Session.",
} as const satisfies ActionExecuteFailure;

export function bindAdmittedApprovalProfile(rows: ApprovalPolicyRows, id: string): BoundApprovalProfileV1 | ActionExecuteFailure {
  const binding = bindApprovalProfileV1(rows, id);
  return binding.resolution.status === 'available' ? binding : SESSION_APPROVAL_PROFILE_UNAVAILABLE;
}

/** Narrow host-reviewed policy accepted by ordinary and restricted runtime constructors. */
export type RuntimeActionSettingsProvider = Readonly<{
  getActionsSettings: () => ActionsSettingsV1;
  getAccountSettings?: () => AccountSettings | null;
  /** The settings owner answered that nothing was read and no copy is stored; `getActionsSettings` returns the defaults. */
  areAccountSettingsUnread?: () => boolean;
  getAccountRoleOverrides?: () => AccountRoleOverridesReadV1;
  getApprovalProfiles?: () => ApprovalPolicyRows | undefined;
  readAdmittedApprovalProfile?: (id: string) => BoundApprovalProfileV1;
  prepareApprovalProfiles?: (signal?: AbortSignal) => Promise<void>;
  readApprovalProfile?: (id: string, signal?: AbortSignal) => Promise<BoundApprovalProfileV1>;
}>;

export type ActionSettingsProvider = Readonly<{
  getAccountSettings: () => AccountSettings | null;
  areAccountSettingsUnread: () => boolean;
  getActionsSettings: () => ActionsSettingsV1;
  getAccountRoleOverrides: () => AccountRoleOverridesReadV1;
  getApprovalProfiles: () => ApprovalPolicyRows | undefined;
  readAdmittedApprovalProfile?: (id: string) => BoundApprovalProfileV1;
  prepareApprovalProfiles?: (signal?: AbortSignal) => Promise<void>;
  readApprovalProfile?: (id: string, signal?: AbortSignal) => Promise<BoundApprovalProfileV1>;
}>;

async function readApprovalProfileResource(credentials: StoredCredentials, id: string, signal?: AbortSignal) {
  const { createCredentialedAccountArtifactStore } = await import('@/api/artifacts/accountArtifactStore');
  return await createCredentialedAccountArtifactStore(credentials).read(id, { signal, prepareRecipients: false, includeSharedAudience: false });
}

/** The saved row itself, with the revision and access that a connection's profile binding needs. */
export async function readCliSavedApprovalProfile(credentials: StoredCredentials, id: string, signal?: AbortSignal) {
  const row = await readApprovalProfileResource(credentials, id, signal);
  return row ? listReadableApprovalProfilesV1([row])[0] : undefined;
}

async function readColdApprovalProfile(credentials: StoredCredentials, id: string, signal?: AbortSignal) {
  return await readBoundApprovalProfileV1(id, artifactId => readApprovalProfileResource(credentials, artifactId, signal));
}

export function readBoundCliApprovalProfile(provider: RuntimeActionSettingsProvider, id: string, signal?: AbortSignal,
  readColdProfile?: RuntimeActionSettingsProvider['readApprovalProfile']) {
  if (provider.readAdmittedApprovalProfile) return provider.readAdmittedApprovalProfile(id);
  if (provider.readApprovalProfile) return provider.readApprovalProfile(id, signal);
  const catalog = provider.getApprovalProfiles?.();
  if (catalog === undefined && readColdProfile) return readColdProfile(id, signal);
  return bindApprovalProfileV1(catalog ?? [], id);
}

export async function readInvocationApprovalProfile(operation: SavedSecretOperationContextV1, id: string, signal?: AbortSignal) {
  const snapshot = operation.readSnapshot();
  if (!snapshot) throw new Error('approval_context_unavailable');
  if (snapshot.approvalProfileCatalog !== undefined) return bindApprovalProfileV1(snapshot.approvalProfileCatalog, id);
  const profile = await runWithServerHttpBaseUrl(operation.serverHttpBaseUrl,
    () => readColdApprovalProfile(operation.credentials, id, signal));
  if (!await operation.isCurrent(signal)) throw new Error('approval_context_unavailable');
  return profile;
}

/** Invocation-owned policy follows its retained Account reader, never the focused host Account. */
export function createSnapshotActionSettingsProvider(readSnapshot: () => ActiveAccountSettingsSnapshot,
  operationContext?: SavedSecretOperationContextV1): ActionSettingsProvider {
  return {
    getActionsSettings: () => readSnapshot().settings.actionsSettingsV1,
    getAccountSettings: () => readSnapshot().settings,
    areAccountSettingsUnread: () => readSnapshot().source === 'none',
    getAccountRoleOverrides: () => readAccountRoleOverridesFromSnapshot(readSnapshot()),
    getApprovalProfiles: () => { const snapshot = readSnapshot(); return snapshot.source === 'none' ? undefined : snapshot.approvalProfileCatalog; },
    ...(operationContext ? {
      readApprovalProfile: (id: string, signal?: AbortSignal) => readInvocationApprovalProfile(operationContext, id, signal),
      prepareApprovalProfiles: async (signal?: AbortSignal) => {
        if (readSnapshot().approvalProfileCatalog !== undefined) return;
        const { refreshActiveApprovalProfileCatalog } = await import('./profiles/hydrateProfileCatalog');
        await refreshActiveApprovalProfileCatalog({ credentials: operationContext.credentials, operationContext, signal });
      },
    } : {}),
  };
}

function readAccountSettingsSafely(getAccountSettings?: (() => AccountSettings | null) | null): AccountSettings | null {
  if (!getAccountSettings) return null;
  try {
    return getAccountSettings() ?? null;
  } catch {
    return null;
  }
}

/**
 * Credential-scoped runtimes consume only their bound Account policy. Unscoped
 * ordinary CLI consumers retain the explicit environment override, then the
 * live/injected Account snapshot and defaults.
 */
export function createActionSettingsProvider(params: Readonly<{
  accountSettings?: AccountSettings | null;
  getAccountSettings?: (() => AccountSettings | null) | null;
  /** Credential-derived Account scope for long-lived runtime policy. */
  scopeKey?: string | null;
  /** Session ingress retains host policy rather than standalone CLI environment policy. */
  allowEnvironmentOverride?: boolean;
  credentials?: StoredCredentials | null;
  /** The selected policy came with this Session's start. */
  admittedApprovalProfiles?: ApprovalPolicyRows;
  getFollowedApprovalProfile?: () => SessionPersonChoicesV1['approvalProfile'];
}> = {}): ActionSettingsProvider {
  const initialSnapshot = getActiveAccountSettingsSnapshot();
  const scopeKey = params.scopeKey ?? null;
  const lifetimeToken = getActiveAccountSettingsSnapshotLifetimeToken();
  let catalogLifetimeToken = initialSnapshot?.scopeKey === scopeKey ? lifetimeToken : undefined;
  let boundSettings = scopeKey && initialSnapshot?.scopeKey === scopeKey && initialSnapshot.source !== 'none'
    ? initialSnapshot.settings
    : params.accountSettings ?? null;
  const getAccountSettings = (): AccountSettings | null => {
    const current = getActiveAccountSettingsSnapshot();
    // A different active Account cannot retarget an already constructed runtime.
    // Unscoped snapshots cannot prove correspondence with a later publication.
    if (scopeKey) {
      // A private invocation's admitted getter is its bound authority. A retired
      // getter must not fall back to a focused Account or cached preferences.
      if (params.getAccountSettings) return readAccountSettingsSafely(params.getAccountSettings);
      if (current?.scopeKey === scopeKey) boundSettings = current.source === 'none' ? null : current.settings;
      return boundSettings;
    }
    return readAccountSettingsSafely(params.getAccountSettings)
      ?? (current && current.source !== 'none' ? current.settings : null)
      ?? params.accountSettings
      ?? null;
  };
  const catalogLifetimeRetired = () => catalogLifetimeToken !== undefined
    && (getActiveAccountSettingsSnapshot()?.scopeKey !== scopeKey
      || getActiveAccountSettingsSnapshotLifetimeToken() !== catalogLifetimeToken);
  let followed: SessionPersonChoicesV1['approvalProfile'];
  let followedRows: ApprovalPolicyRows | undefined;
  const getApprovalProfiles = (): ApprovalPolicyRows | undefined => {
    if (params.admittedApprovalProfiles !== undefined) {
      const row = params.getFollowedApprovalProfile?.();
      if (row === undefined) return params.admittedApprovalProfiles;
      if (row !== followed) {
        followed = row;
        followedRows = row ? [{ id: row.id, profile: row }] : [];
      }
      return followedRows;
    }
    const current = getActiveAccountSettingsSnapshot();
    if (catalogLifetimeToken === undefined && current?.scopeKey === scopeKey) catalogLifetimeToken = getActiveAccountSettingsSnapshotLifetimeToken();
    return current?.source !== 'none' && (!scopeKey || current?.scopeKey === scopeKey
      && !catalogLifetimeRetired()) ? current?.approvalProfileCatalog : undefined;
  };
  const admittedApprovalProfiles = params.admittedApprovalProfiles;
  const credentials = admittedApprovalProfiles === undefined ? params.credentials : undefined;
  const readOverride = () => !scopeKey && params.allowEnvironmentOverride !== false ? readActionsSettingsOverrideFromEnv() : null;
  return {
    getAccountSettings,
    areAccountSettingsUnread: () => {
      if (getAccountSettings() !== null || readOverride()) return false;
      const current = getActiveAccountSettingsSnapshot();
      return current?.source === 'none' && (!scopeKey || current.scopeKey === scopeKey);
    },
    getApprovalProfiles,
    ...(admittedApprovalProfiles ? {
      readAdmittedApprovalProfile: (id: string) => {
        const binding = bindAdmittedApprovalProfile(getApprovalProfiles() ?? [], id);
        if ('ok' in binding) throw createActionExecuteFailureError(binding);
        return binding;
      },
    } : {}),
    ...(credentials ? {
      readApprovalProfile: async (id: string, signal?: AbortSignal) => {
        const catalog = getApprovalProfiles();
        if (catalog !== undefined || catalogLifetimeRetired()) return bindApprovalProfileV1(catalog ?? [], id);
        const profile = await readColdApprovalProfile(credentials, id, signal);
        if (catalogLifetimeRetired()) throw new Error('approval_context_unavailable');
        return profile;
      },
      prepareApprovalProfiles: async (signal?: AbortSignal) => {
        if (catalogLifetimeRetired()) return;
        if (getActiveAccountSettingsSnapshot()?.scopeKey === scopeKey && getActiveAccountSettingsSnapshot()?.approvalProfileCatalog !== undefined) return;
        const { refreshActiveApprovalProfileCatalog } = await import('./profiles/hydrateProfileCatalog');
        await refreshActiveApprovalProfileCatalog({ credentials, signal });
      },
    } : {}),
    getAccountRoleOverrides: () => {
      const current = getActiveAccountSettingsSnapshot();
      const roleScope = scopeKey ?? current?.scopeKey;
      if (!roleScope) return { status: 'unavailable', reason: 'source-unavailable' };
      return readActiveAccountRoleOverrides({ scopeKey: roleScope,
        lifetimeToken: scopeKey ? lifetimeToken : getActiveAccountSettingsSnapshotLifetimeToken() });
    },
    getActionsSettings: () => {
      const accountSettings = getAccountSettings();
      // AccountSettings was admitted by the Account source. Re-read its current
      // projection without re-parsing and rebuilding the whole policy per check.
      return readOverride() ?? accountSettings?.actionsSettingsV1 ?? normalizeActionsSettingsV1(undefined);
    },
  };
}

/**
 * A bound Session's advertisement view: the Account settings with that Session's approval
 * profile applied, so a profile's Off hides the tool. Approval routing keeps the Account
 * settings plus the profile reference and applies the same overlay itself.
 */
const VOICE_HANDOFF_ACTION_SETTINGS = normalizeActionsSettingsV1(undefined);

export function createSessionActionSettingsView(provider: RuntimeActionSettingsProvider,
  readSessionMetadata: () => Readonly<{ approvalProfileId?: unknown; approvalProfileTeamOrGroupDerived?: unknown; createdAsBot?: unknown }> | null | undefined,
  surface?: 'agent' | 'voice',
  readCodingPromptBehavior?: () => CodingPromptBehaviorV1 | null | undefined,
): RuntimeActionSettingsProvider {
  // A Voice Run Session is the carrier. The App default executor reads the bound Session's profile at admission.
  if (surface === 'voice') return { ...provider, getActionsSettings: () => VOICE_HANDOFF_ACTION_SETTINGS };
  let last: Readonly<{ settings: ActionsSettingsV1; profileId: unknown; derived: boolean;
    catalog: ApprovalPolicyRows | undefined; hideDirectTitle: boolean; effective: ActionsSettingsV1 }> | undefined;
  return { ...provider, getActionsSettings: () => {
    const settings = provider.getActionsSettings();
    const metadata = readSessionMetadata();
    const catalog = provider.getApprovalProfiles?.();
    const behavior = readCodingPromptBehavior?.();
    // A Session reader can withdraw a stale plan. Wait for its current decision
    // before advertising a direct title tool.
    const hideDirectTitle = readCodingPromptBehavior !== undefined
      && (behavior == null || usesBackgroundSessionTitleV1(behavior, metadata?.createdAsBot === true));
    // Enablement runs once per tool per listing; rebuild only when a fact changed.
    if (last?.settings === settings && last.profileId === metadata?.approvalProfileId
      && last.catalog === catalog && last.hideDirectTitle === hideDirectTitle && last.derived === (metadata?.approvalProfileTeamOrGroupDerived === true)) return last.effective;
    const approvalProfileId = metadata ? resolveSessionApprovalProfileReferenceV1(metadata) : null;
    const profiled = resolveProfiledActionsSettingsV1(settings, approvalProfileId,
      { boundProfile: approvalProfileId ? bindApprovalProfileV1(catalog ?? [], approvalProfileId) : null,
        approvalProfileTeamOrGroupDerived: metadata?.approvalProfileTeamOrGroupDerived === true }).settings;
    const title = profiled.actions?.['session.title.set'];
    const effective: ActionsSettingsV1 = hideDirectTitle ? {
      ...profiled,
      actions: {
        ...profiled.actions,
        'session.title.set': {
          ...title,
          toolExposureModes: { ...title?.toolExposureModes, agent: 'discoverable_only' },
        },
      },
    } : profiled;
    last = { settings, profileId: metadata?.approvalProfileId, derived: metadata?.approvalProfileTeamOrGroupDerived === true,
      catalog, hideDirectTitle, effective };
    return last.effective;
  } };
}
