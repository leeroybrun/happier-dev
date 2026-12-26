import * as React from 'react';
import { ACCOUNT_CLOUD_MACHINE_DEFAULT_ACCESS_PATH_V1, CloudMachineDefaultAccessV1Schema, type MachineAccessClassV1 } from '@happier-dev/protocol/machines/machineAccessV1';
import { fetchAccountEncryptionMode } from '@/sync/api/account/apiAccountEncryptionMode';
import { useAccountEncryptionMode } from '@/components/settings/account/useAccountEncryptionMode';
import { resolveServerScopedMachine } from '@/sync/domains/machines/resolveServerScopedMachine';
import type { ServerAccountScope, ServerAccountScopeLifetime } from '@/sync/domains/scope/serverAccountScope';
import type { ManagedMachinePresetAcquireOriginDraft } from '@/sync/domains/state/newSessionManagedMachineDraft';
import { storage, useMachineListForServerSelection } from '@/sync/domains/state/storage';
import type { Machine } from '@/sync/domains/state/storageTypes';
import { useMachinePoolView } from '@/sync/engine/machines/useMachinePoolProjections';
import { serverFetch } from '@/sync/http/client';
import { runWithServerRequestAuthorityForServerAccountScope } from '@/sync/runtime/orchestration/serverScopedRpc/createServerRequestWithServerScope';

/** Reads or saves what this Account chose for its new cloud Machines; `null` when the Home doesn't offer the choice. */
export async function requestCloudMachineDefaultAccess(account: ServerAccountScopeLifetime, signal: AbortSignal,
    next?: MachineAccessClassV1): Promise<MachineAccessClassV1 | null> {
    return await runWithServerRequestAuthorityForServerAccountScope({
        scope: account.scope, signal, activeRequest: serverFetch,
    }, async authority => {
        if (signal.aborted || !account.isCurrent()) return null;
        const response = await authority.request(ACCOUNT_CLOUD_MACHINE_DEFAULT_ACCESS_PATH_V1,
            next === undefined ? { method: 'GET', signal } : {
                method: 'PUT',
                signal,
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ cloudMachineDefaultAccess: next }),
            }, { retry: 'none' });
        if (next === undefined && (response.status === 404 || response.status === 403)) return null;
        if (!response.ok) throw new Error('Cloud Machine default request failed');
        return CloudMachineDefaultAccessV1Schema.parse(await response.json()).cloudMachineDefaultAccess;
    });
}

/** Whether this Account was made without a key of its own: a computer signs into it as a whole, or not at all. */
async function isPlainAccount(scope: ServerAccountScope, signal: AbortSignal): Promise<boolean> {
    return await runWithServerRequestAuthorityForServerAccountScope({ scope, signal, activeRequest: serverFetch }, async authority =>
        (await fetchAccountEncryptionMode(authority.context.credentials ?? { token: authority.context.token }, { request: authority.request, signal,
            ...(authority.readTransport ? { readTransport: authority.readTransport } : {}) })).mode === 'plain');
}

/**
 * Whether a computer somebody else manages gets Full access to this Account although it chose Restricted. Only a plain
 * Account's does; an encrypted Account's starts without its key. Nothing is read without an account; unread counts as no.
 */
export function useGetsFullAccessDespiteRestricted(account: ServerAccountScopeLifetime | null): boolean {
    const [restrictedFor, setRestrictedFor] = React.useState<ServerAccountScopeLifetime | null>(null);
    React.useEffect(() => {
        if (!account) return;
        const abort = new AbortController();
        requestCloudMachineDefaultAccess(account, abort.signal).then(async choice => {
            const despite = choice === 'restricted' && await isPlainAccount(account.scope, abort.signal);
            if (!abort.signal.aborted) setRestrictedFor(despite ? account : null);
        }, () => { /* The sentence without the choice stays true. */ });
        return () => abort.abort();
    }, [account]);
    return account !== null && restrictedFor === account;
}

/** Whether somebody else's computer makes the machines of a Preset: known from that computer or Pool, else from its Team delegation. */
export function isPresetManagedBySomebodyElse(preset: Readonly<{ delegated: boolean; pooled: boolean }>,
    known: Readonly<{ controllerShared: boolean | undefined; managesPool: boolean }>): boolean {
    return preset.pooled ? preset.delegated && !known.managesPool : known.controllerShared ?? preset.delegated;
}

type PresetOrigin = Pick<ManagedMachinePresetAcquireOriginDraft, 'controller' | 'controllerPoolId' | 'teamAcquireDelegated'>;

function readPresetManagedBySomebodyElse(preset: PresetOrigin, controllerShared: boolean | undefined, managesPool: boolean): boolean {
    return isPresetManagedBySomebodyElse({ delegated: preset.teamAcquireDelegated === true, pooled: preset.controllerPoolId !== undefined },
        { controllerShared, managesPool });
}

/**
 * Whether the computer this Preset makes starts without this Account's key, so it runs no Workflow until its page gave it
 * full access. `null` until the Account's encryption is read.
 */
export function useStartsWithoutAccountKey(serverId: string | null, preset: PresetOrigin | undefined): boolean | null {
    const controllerId = preset?.controller?.machineId;
    const controllerShared = useMachineListForServerSelection(controllerId ? serverId : null,
        React.useCallback((machines: readonly Machine[]) => machines.find(({ id }) => id === controllerId)?.isShared, [controllerId]));
    const poolView = useMachinePoolView(serverId ?? '', serverId && preset?.teamAcquireDelegated ? preset.controllerPoolId : undefined);
    const byOthers = preset !== undefined && readPresetManagedBySomebodyElse(preset, controllerShared, poolView?.access?.canManage === true);
    const mode = useAccountEncryptionMode({ enabled: byOthers });
    return !byOthers ? false : mode === null ? null : mode === 'e2ee';
}

/** The same answer after a refused creation; an Account that can't be read counts as no. */
export async function readStartsWithoutAccountKey(scope: ServerAccountScope, preset: PresetOrigin, signal: AbortSignal): Promise<boolean> {
    const state = storage.getState();
    const managesPool = state.machinePoolListByServerId[scope.serverId]?.find(({ pool }) => pool.id === preset.controllerPoolId)?.access?.canManage === true;
    const controllerShared = preset.controller && resolveServerScopedMachine(state, scope.serverId, preset.controller.machineId)?.isShared;
    return readPresetManagedBySomebodyElse(preset, controllerShared, managesPool) && !await isPlainAccount(scope, signal).catch(() => true);
}
