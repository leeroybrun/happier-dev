import { APPROVAL_PROFILE_ARTIFACT_KIND_V1 } from '@happier-dev/protocol/actions/approvalProfileArtifactV1';
import { projectSessionApprovalProfilePolicyV1 } from '@happier-dev/protocol/actions/approvalProfileActionRowV1';
import { SESSION_RPC_METHODS } from '@happier-dev/protocol/rpc/methods';
import { projectRequesterActionChoicesV1 } from '@happier-dev/protocol/sessions/creation/sessionRequesterBootstrapV1';
import type { SessionPersonChoicesV1 } from '@happier-dev/protocol/sessions/control/sessionPersonChoicesV1';
import { resolvePermissionIntentFromSessionMetadata } from '@happier-dev/agents';

import { resolveServerScopedMachine } from '@/sync/domains/machines/resolveServerScopedMachine';
import { serverAccountScopeKeySuffix, type ServerAccountScope, type ServerAccountScopeLifetime } from '@/sync/domains/scope/serverAccountScope';
import { getActiveServerId } from '@/sync/domains/server/serverProfiles';
import { isMachineStartedByWaitingInput } from '@/sync/domains/session/input/pendingActivationWakeDecision';
import { readSessionOwnerMetadataView, SESSION_OWNER_METADATA_PROJECTION } from '@/sync/domains/session/readSessionOwnerMetadataView';
import { selectHomeQualifiedSession } from '@/sync/domains/session/selectHomeQualifiedSession';
import { resolveExecutorActionsSettingsV1 } from '@/sync/domains/settings/actionsSettings';
import { settingsParse } from '@/sync/domains/settings/settings';
import { getStorage } from '@/sync/domains/state/storage';
import { isSessionAccessOwner } from '@/sync/engine/sessions/normalizeSessionAccessProjection';
import { readBoundApprovalProfile } from '@/sync/engine/settings/approvalProfileCatalog';
import { subscribeHomeAccountChange } from '@/sync/runtime/orchestration/homeAccountChange';
import { captureLazyActionAccountContext, type LazyActionAccountContext } from '@/sync/ops/actions/actionAccountContext';
import { sessionRpcWithServerAccountScope } from '@/sync/runtime/orchestration/serverScopedRpc/serverScopedSessionRpc';

/** The Off and Ask choices this device last brought to each computer. */
const broughtChoices = new Map<string, string>();
/** The Sessions this device is telling now, or as soon as they run. */
const telling = new Map<string, (lifetime: ServerAccountScopeLifetime) => void>();

/** An own Session on a computer that can't read this person's record and Settings. A Plain one can. */
export function readSessionElsewhere(scope: ServerAccountScope, sessionId: string) {
    const state = getStorage().getState();
    const session = selectHomeQualifiedSession(state, sessionId, scope.serverId, getActiveServerId());
    if (!session || session.encryptionMode !== 'e2ee' || !isSessionAccessOwner(session.access, session.accessLevel)) return null;
    const metadata = readSessionOwnerMetadataView(session);
    const machineId = metadata?.machineId;
    if (!machineId || !isMachineStartedByWaitingInput(resolveServerScopedMachine(state, scope.serverId, machineId))) return null;
    const ownerMetadata = session[SESSION_OWNER_METADATA_PROJECTION]?.ownerMetadata;
    return { machineId, active: session.active, mode: resolvePermissionIntentFromSessionMetadata(metadata), approvalProfileId: metadata?.approvalProfileId,
        scopedInstallation: ownerMetadata?.sessionId === sessionId ? ownerMetadata.scopedInstallation : undefined };
}

export function readRunningElsewhere(scope: ServerAccountScope, sessionId: string) {
    const session = readSessionElsewhere(scope, sessionId);
    return session?.active ? session : null;
}

/** As the Home saved them: a change that isn't saved yet doesn't count. */
async function readSavedChoices({ scope }: ServerAccountScopeLifetime) {
    const account = await captureLazyActionAccountContext(scope.serverId);
    try {
        if (account.accountId !== scope.accountId) return null;
        const { raw, version } = await account.readRawSettingsSnapshot();
        return projectRequesterActionChoicesV1(resolveExecutorActionsSettingsV1(settingsParse(raw)), version);
    } finally { account.dispose(); }
}

async function sendChoices(lifetime: ServerAccountScopeLifetime, payload: SessionPersonChoicesV1, signal?: AbortSignal): Promise<boolean> {
    if (!lifetime.isCurrent()) return false;
    const answer = await sessionRpcWithServerAccountScope<{ ok?: unknown } | null, SessionPersonChoicesV1>({
        sessionId: payload.sessionId, scope: lifetime.scope, method: SESSION_RPC_METHODS.SESSION_PERSON_CHOICES_FOLLOW_V1,
        payload, signal });
    return lifetime.isCurrent() && answer?.ok === true;
}

async function tellApprovalProfile(account: LazyActionAccountContext, sessionId: string, id: string | null,
    isSelected: () => boolean, signal?: AbortSignal): Promise<boolean> {
    const bound = id === null ? null : await readBoundApprovalProfile(account, id, signal);
    if (bound && (!bound.profile || bound.profile.id !== id)) return false;
    const approvalProfile = bound?.profile ? projectSessionApprovalProfilePolicyV1(bound.profile) : null;
    return isSelected() && await sendChoices(account.accountLifetime, { v: 1, sessionId, approvalProfile }, signal);
}

/** Wait for the scoped runner to take the row before saving the running Session's choice. */
export async function tellSessionApprovalProfileElsewhere(account: LazyActionAccountContext, sessionId: string, id: string | null,
    signal?: AbortSignal): Promise<boolean> {
    const running = () => readRunningElsewhere(account.accountLifetime.scope, sessionId) !== null;
    if (!running()) return false;
    return await tellApprovalProfile(account, sessionId, id, running, signal).catch(() => false);
}

async function tell(lifetime: ServerAccountScopeLifetime, sessionId: string, { machineId, mode }: NonNullable<ReturnType<typeof readRunningElsewhere>>) {
    const choices = await readSavedChoices(lifetime).catch(() => null);
    const computer = `${serverAccountScopeKeySuffix(lifetime.scope)}:${machineId}`;
    const saved = choices && JSON.stringify(choices.settings);
    const payload: SessionPersonChoicesV1 = { v: 1, sessionId,
        ...(mode ? { permissionMode: { mode: mode.intent, updatedAt: mode.updatedAt } } : {}),
        ...(choices && broughtChoices.get(computer) !== saved ? { actionChoices: choices } : {}) };
    if (!payload.permissionMode && !payload.actionChoices) return;
    const brought = await sendChoices(lifetime, payload);
    if (saved && payload.actionChoices && brought) broughtChoices.set(computer, saved);
}

async function tellSavedApprovalProfile(lifetime: ServerAccountScopeLifetime, sessionId: string, id: string) {
    if (!lifetime.isCurrent()) return;
    const account = await captureLazyActionAccountContext(lifetime.scope.serverId);
    try {
        if (account.accountId !== lifetime.scope.accountId) return;
        await tellApprovalProfile(account, sessionId, id, () => lifetime.isCurrent()
            && readRunningElsewhere(lifetime.scope, sessionId)?.approvalProfileId === id);
    } finally { account.dispose(); }
}

/**
 * Another person's computer can't read this person's saved permission mode, nor which Actions they switched off or want
 * to be asked about. This device tells their Session there, or does it once the Session runs. When that computer
 * can't be reached, the person's next message there tries again.
 */
export function tellSessionElsewhere(lifetime: ServerAccountScopeLifetime, sessionId: string): void {
    const key = `${serverAccountScopeKeySuffix(lifetime.scope)}:${sessionId}`;
    const already = telling.get(key);
    if (already) { already(lifetime); return; }
    let current = lifetime;
    let busy = false;
    let changed = false;
    const check = () => {
        const running = busy ? null : readRunningElsewhere(current.scope, sessionId);
        if (!running) return;
        busy = true;
        changed = false;
        void tell(current, sessionId, running).catch(() => undefined).then(() => { busy = false; if (changed) check(); else end(); });
    };
    const unsubscribe = getStorage().subscribe(check, { sessions: [sessionId] });
    const end = () => { unsubscribe(); telling.delete(key); };
    telling.set(key, next => { current = next; changed = true; check(); });
    check();
}

/** After the Home saved this person's Settings, one running Session on each such computer brings the Off and Ask choices there. */
export function observeActionChoicesElsewhere(lifetime: ServerAccountScopeLifetime): () => void {
    const { scope } = lifetime;
    const stopSettings = getStorage().subscribe(() => {
        const byComputer = new Map<string, string>();
        for (const sessionId of Object.keys(getStorage().getState().sessions)) {
            const running = readRunningElsewhere(scope, sessionId);
            if (running && !byComputer.has(running.machineId)) byComputer.set(running.machineId, sessionId);
        }
        for (const sessionId of byComputer.values()) tellSessionElsewhere(lifetime, sessionId);
    }, { settingsVersion: true });
    const stopEdits = subscribeHomeAccountChange(event => {
        for (const sessionId of Object.keys(getStorage().getState().sessions)) {
            const id = readRunningElsewhere(scope, sessionId)?.approvalProfileId;
            if (id && (!event.entityIds || event.entityIds.includes(id))) {
                void tellSavedApprovalProfile(lifetime, sessionId, id).catch(() => undefined);
            }
        }
    }, { serverIds: [scope.serverId], artifactKinds: [APPROVAL_PROFILE_ARTIFACT_KIND_V1] });
    return () => { stopSettings(); stopEdits(); };
}
