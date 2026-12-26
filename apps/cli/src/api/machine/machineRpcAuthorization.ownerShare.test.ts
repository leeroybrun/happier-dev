import { expect, it } from 'vitest';
import type { RestrictedMachineCredentialScopeV1 } from '@happier-dev/protocol/auth/authToken';
import { openAccountRecoveryHistoryV1, sealAccountRecoveryHistoryV1 } from '@happier-dev/protocol/auth/recoveryHistoryV1';
import { deriveAccountContentRootV2 } from '@happier-dev/protocol/crypto/keyDerivation';
import { EXTERNAL_ACTION_DAEMON_RPC_METHOD_V1, RPC_METHODS } from '@happier-dev/protocol/rpc/methods';
import { ACTION_API_SERVER_ORIGIN } from '@happier-dev/protocol/socketRpc';
import { computeExternalActionRequestEnvelopeDigestV1 } from '@happier-dev/protocol/actions/externalActionExecutionAuthorization';
import { SESSION_SPAWN_NEW_ACTION_ID_V1 } from '@happier-dev/protocol/actions/actionIds';
import { ACTION_OPERATION_CANCEL_ACTION_ID_V1, ACTION_OPERATION_GET_ACTION_ID_V1, ACTION_OPERATION_LIST_ACTION_ID_V1 } from '@happier-dev/protocol/actions/operations/actionIdsV1';
import { MACHINE_CAPABILITIES_DETECT_ACTION_ID } from '@happier-dev/protocol/actions/specs/machineConnectionActionIdsV1';
import { updateMachineOwnerShareStatementV1 } from '@happier-dev/protocol/machines/machineOwnerShareStatementV1';
import type { MachineMetadataFieldPortV1 } from '@happier-dev/protocol/machines/machineMetadataFieldV1';
import { authorizeMachineRpcRequest, type MachineRpcAdmissionBoundary } from './machineRpcAuthorization';

it('admits a named guest at the Machine ingress and keeps local owner work available', async () => {
    const identity = { homeId: 'srv_home', accountId: 'owner', machineId: 'machine', installationId: 'installation' };
    const installed = { token: `header.${Buffer.from(JSON.stringify({ sub: identity.accountId })).toString('base64url')}.signature` };
    let metadata: Record<string, unknown> = {};
    let metadataVersion = 0;
    let receivedMetadata: typeof metadata = {};
    let receivedMetadataVersion = 0;
    const applyPushedMetadata = () => {
        receivedMetadata = metadata;
        receivedMetadataVersion = metadataVersion;
    };
    const port: MachineMetadataFieldPortV1 = {
        read: async () => ({ status: 'ready', metadata, metadataVersion }),
        compareAndSwap: async input => {
            metadata = input.metadata;
            return { status: 'applied', metadata, metadataVersion: ++metadataVersion };
        },
    };
    const previousRoot = new Uint8Array(32).fill(22);
    const recoverySecret = new Uint8Array(32).fill(24);
    const scope = { homeId: identity.homeId, accountId: identity.accountId, locator: new Uint8Array(32).fill(27) };
    let nonce = 0;
    const randomBytes = (n: number) => new Uint8Array(n).fill(++nonce);
    const capsule = sealAccountRecoveryHistoryV1({ scope, recoverySecret, legacyContentKey: new Uint8Array(32).fill(28),
        legacySecretboxKey: new Uint8Array(32).fill(29), predecessorContentRoots: [previousRoot], randomBytes });
    let contentRoot: Uint8Array = previousRoot;
    const readHistory = async () => contentRoot === previousRoot ? null : openAccountRecoveryHistoryV1({ capsule, scope, contentRoot });
    const boundary = {
        machineId: identity.machineId,
        resolveInstallationId: () => identity.installationId,
        resolveCustodianAccountId: async () => identity.accountId,
        resolveHomeServerIdentityId: async () => identity.homeId,
        verifyMachineAdmission: async () => true,
        readOwnerShareCustody: () => ({
            installed, read: async () => ({ accountId: identity.accountId, contentRoot, readHistory, statement: receivedMetadata.ownerShareStatement, metadataVersion: receivedMetadataVersion }),
        }),
    };
    const stamp = (actorAccountId: string, role: 'use' | 'manage', admittedTeamIds?: string[]) => ({
        machineId: identity.machineId, installationId: identity.installationId,
        custodianAccountId: identity.accountId, actorAccountId, role, encryptionMode: 'e2ee' as const, admittedTeamIds, metadataVersion,
    });
    const admit = (actorAccountId: string, role: 'use' | 'manage' = 'use', admittedTeamIds?: string[],
        receivingMachineAdmission?: ReturnType<typeof stamp>) => authorizeMachineRpcRequest({
        method: `${identity.machineId}:${RPC_METHODS.CAPABILITIES_DETECT}`,
        params: {},
        machineAdmission: stamp(actorAccountId, role, admittedTeamIds),
        receivingMachineAdmission,
    }, boundary, 'authenticated_home_socket');
    const admitAction = (role: 'use' | 'manage' | undefined, receivingMachineAdmission: ReturnType<typeof stamp>,
        method: string = EXTERNAL_ACTION_DAEMON_RPC_METHOD_V1, actionBoundary: MachineRpcAdmissionBoundary = boundary,
        operationRead?: Readonly<{ admittedMachineTeamIds: string[] }>, startedByApiTokenId?: string,
        operationActionId: string = ACTION_OPERATION_GET_ACTION_ID_V1) => {
        const { homeId, machineId, installationId, accountId: custodianAccountId } = identity;
        const target = { kind: 'machine' as const, machineId };
        const principal = startedByApiTokenId
            ? { accountId: 'guest', authentication: { kind: 'terminal' as const, tokenEpoch: 1 }, authority: 'account_automation' as const }
            : { accountId: 'guest', authentication: { kind: 'account' as const, tokenEpoch: 1 }, authority: 'present_user' as const };
        const actionId = startedByApiTokenId ? SESSION_SPAWN_NEW_ACTION_ID_V1 : operationRead ? operationActionId : MACHINE_CAPABILITIES_DETECT_ACTION_ID;
        const envelope = operationRead
            ? { v: 2 as const, requestId: 'machine-share-test-action', target, requesterOperationRead: true as const,
                payload: { t: 'encrypted' as const, c: 'sealed-operation-address' } }
            : { v: 1 as const, requestId: 'machine-share-test-action', target, input: {} };
        return authorizeMachineRpcRequest({
            method: machineId + ':' + method, authorization: ACTION_API_SERVER_ORIGIN,
            machineAdmission: stamp(principal.accountId, role ?? 'use', ['engineering']),
            receivingMachineAdmission,
            params: {
                actionId, principal, envelope, placement: { machineId, target },
                executionAuthorization: {
                    v: 1, token: 'validated-by-the-action-executor',
                    binding: {
                        actionId, accountId: principal.accountId, authentication: principal.authentication, target, machineId,
                        installationId, custodianAccountId, serverIdentityId: homeId, admittedMachineRole: role,
                        requestId: envelope.requestId, requestEnvelopeDigest: computeExternalActionRequestEnvelopeDigestV1(envelope),
                        ...(startedByApiTokenId ? { startedByApiTokenId, accountEncryptionMode: 'plain' as const, restrictedTarget: true as const } : {}),
                        ...(operationRead ? { requesterOperationRead: true as const, ...operationRead } : {}),
                    },
                },
            },
        }, actionBoundary, 'authenticated_home_socket');
    };
    expect(await admit('owner')).toMatchObject({ ok: true });
    expect(await admit('guest', 'use', undefined, stamp('owner', 'manage'))).toMatchObject({ ok: false });

    expect(await admit('guest', 'manage', ['engineering'])).toMatchObject({
        ok: false, errorCode: 'machine_owner_share_required',
    });
    const team = { kind: 'team', teamId: 'engineering' } as const;
    const change = (role?: 'use' | 'manage') => updateMachineOwnerShareStatementV1({ port, identity, contentRoot, randomBytes, readHistory,
        change: { principal: team, role }, readRemaining: async () => ({ manage: role === 'manage' ? [team] : [], use: role === 'use' ? [team] : [] }) });
    expect(await change('manage')).toBe('applied');
    expect(await admit('guest', 'manage', ['engineering'])).toMatchObject({ ok: false, errorCode: 'machine_share_sync_pending' });
    applyPushedMetadata();
    expect(await admit('guest', 'manage', ['engineering'])).toMatchObject({ ok: true });
    contentRoot = deriveAccountContentRootV2(recoverySecret);
    expect(await admit('guest', 'manage', ['engineering'])).toMatchObject({ ok: true });
    expect(await change('use')).toBe('applied');
    applyPushedMetadata();
    expect(await admit('guest', 'use', ['engineering'])).toMatchObject({ ok: true });
    expect(await admit('guest', 'manage', ['engineering'])).toMatchObject({
        ok: true, machineAdmission: { actorAccountId: 'guest', role: 'use' },
    });
    expect(await admitAction('use', stamp('guest', 'use', ['engineering']))).toMatchObject({ ok: true });
    expect(await admitAction('use', stamp('owner', 'manage', ['engineering']))).toMatchObject({ ok: false });
    // A start by the guest's own API key passes the same record as one from their app.
    const startByKey = () => admitAction('use', stamp('guest', 'use', ['engineering']), undefined, undefined, undefined, 'guest-key');
    expect(await startByKey()).toMatchObject({ ok: true });
    // Reading or stopping one's own operation is signed without a role; the operation's own record picks what is answered.
    const readOwnOperation = (admittedMachineTeamIds: string[]) => admitAction(undefined, stamp('guest', 'use'), undefined, undefined, { admittedMachineTeamIds });
    expect(await readOwnOperation(['engineering'])).toMatchObject({ ok: true });
    expect(await readOwnOperation(['another-team'])).toMatchObject({ ok: false, errorCode: 'machine_owner_share_required' });
    // Finding and stopping one's own Environment read passes on only that the record doesn't name the person.
    const findOrStop = (actionId: string, admittedMachineTeamIds: string[], method?: string, metadataVersion?: number) => admitAction(undefined,
        { ...stamp('guest', 'use'), ...(metadataVersion === undefined ? {} : { metadataVersion }) }, method, undefined,
        { admittedMachineTeamIds }, undefined, actionId);
    for (const actionId of [ACTION_OPERATION_LIST_ACTION_ID_V1, ACTION_OPERATION_CANCEL_ACTION_ID_V1]) {
        expect(await findOrStop(actionId, ['engineering'])).toEqual({ ok: true });
        expect(await findOrStop(actionId, ['another-team'])).toEqual({ ok: true, ownerShareUnlisted: true });
        expect(await findOrStop(actionId, ['another-team'], undefined, receivedMetadataVersion + 1))
            .toMatchObject({ ok: false, errorCode: 'machine_share_sync_pending' });
        expect(await findOrStop(actionId, ['another-team'], RPC_METHODS.DAEMON_PLUGIN_UI_HOST_RESOURCE_FOLLOW))
            .toMatchObject({ ok: false, errorCode: 'machine_owner_share_required' });
    }
    expect(await admitAction('use', stamp('guest', 'use', ['engineering']), undefined, {
        ...boundary, readOwnerShareCustody: () => ({ installed, restrictedScope: null }),
    })).toMatchObject({ ok: false, errorCode: 'machine_owner_share_required' });
    // A Restricted computer can't open the share record. The guest still follows and stops what they started on this one.
    const readOnRestricted = (scope: Partial<RestrictedMachineCredentialScopeV1> = {}) => admitAction(undefined, stamp('guest', 'use'), undefined, {
        ...boundary, readOwnerShareCustody: () => ({ installed, restrictedScope: { v: 1, homeId: identity.homeId,
            machineId: identity.machineId, installationId: identity.installationId, ...scope } }),
    }, { admittedMachineTeamIds: [] });
    expect(await readOnRestricted()).toMatchObject({ ok: true });
    expect(await readOnRestricted({ installationId: 'another-installation' })).toMatchObject({ ok: false, errorCode: 'machine_owner_share_required' });
    expect(await admitAction('manage', stamp('guest', 'use', ['engineering']))).toMatchObject({
        ok: false, errorCode: 'machine_owner_share_required',
        error: 'The owner has to share this computer again.',
        failureCause: { errorCode: 'machine_owner_share_required' },
    });
    expect(await admitAction(undefined, stamp('guest', 'use', ['engineering']), RPC_METHODS.DAEMON_PLUGIN_UI_HOST_RESOURCE_FOLLOW))
        .toMatchObject({ ok: false });
    expect(await change()).toBe('applied');
    applyPushedMetadata();
    expect(await admit('guest', 'use', ['engineering'])).toMatchObject({ ok: false, errorCode: 'machine_owner_share_required' });
    expect(await readOwnOperation(['engineering'])).toMatchObject({ ok: false, errorCode: 'machine_owner_share_required' });
    // Only the Home still names the guest.
    expect(await startByKey()).toMatchObject({ ok: false, errorCode: 'machine_owner_share_required' });
});
