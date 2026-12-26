import { createV2SessionOwnerRowSelect, mapV2SessionOwnerRow } from '@/app/session/listing/rows';
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import type { Socket } from 'socket.io';
import type { IncomingHttpHeaders } from 'node:http';
import fastify, { type FastifyRequest, type InjectOptions } from 'fastify';
import { serializerCompiler, validatorCompiler, type ZodTypeProvider } from 'fastify-type-provider-zod';
import { MachineProvisionerContributionV1Schema, defineMachineProvisionerSchemas, MachineProvisionerCheckResultProtocolV1Schema,
    MachineProvisionerBootstrapCarrierV1Schema, MachineProvisionerObservationV1Schema, MachineProvisionerPowerResultV1Schema } from '@happier-dev/protocol/plugins/contributions/machineProvisioners';
import { defineProtocolObject, defineProtocolString } from '@happier-dev/protocol/plugins/actions/protocol-composable-schema';
import { narrowCredentialAuthority } from '@/app/auth/effectiveCredentialAuthority';
import { db } from '@/storage/db';
import { createLightSqliteHarness, type LightSqliteHarness } from '@/testkit/lightSqliteHarness';
import { registerManagedMachineRoutes } from './managedRoutes';
import { createMachinePreset, getMachinePreset } from './machinePresetService';
import { createManagedMachinePresetAcquireOverrideV1, sealManagedMachinePresetContentV1 } from '@happier-dev/protocol/machines/managed/managedMachinePresetContentV1';
import tweetnacl from 'tweetnacl';
import { decodeBase64 } from 'privacy-kit';
import { encodePlainMachineStoredContent, MACHINE_PLAIN_DATA_KEY_MARKER, createManagedPolicyProofV1, encodeManagedPolicyProofV1,
    MANAGED_POLICY_PROOF_HEADER } from '@happier-dev/protocol';
import { inTx } from '@/storage/inTx';
import { setEligibleMachineAccessGrantInTx } from '@/testkit/machineAccessGrant.testkit';
import { resolveEffectiveMachineRoleInTx, resolveMachineAdmission } from '@/app/machines/machineAccess';
import { getManagedMachine } from './managedRead';
import { readManagedPendingActivationHoldReasonInTx } from './managedWake';
import { validateManagedCreationBirthInTx } from './managedCreationBirth';
import { ExternalActionExecutionAuthorizationV1Schema } from '@happier-dev/protocol/actions/externalActionApi';
import { readExternalActionManagedAcquireResourceInTx, resolveManagedActionMachineAdmissionInTx } from '@/app/auth/externalActionManagedAdmission';
import { resolveMachineSetup } from './machineSetup';
import { admitManagedInstallationPurpose } from './managedInstallation';
import { resolveManagedGuestActivityAdmissionInTx } from './managedGuestActivity';
import { readMachineDevcontainerWorkspaceSyncEndpointInTx } from './managedRows';
import { admitManagedControl, reportManagedIntent } from './managedMutations';
import { storeOpaquePresetLaunch } from './managedMachineProjection';
import { createSessionMachineAccessKeyInTx } from '@/app/accessKeys/sessionMachineAccessKeyMutations';
import { createSessionPublisherPresence } from '@/app/presence/sessionPublisherPresence';
import { MANAGED_ACTIVITY_READ_RPC_METHOD, MANAGED_ADMISSION_DRAIN_CONFIRM_RPC_METHOD } from '@happier-dev/protocol/machines/managed/managedIntentV1';
import { ManagedAdmissionOutputV1Schema, managedMachineActionEndpointPathV1, type ManagedControllerIntentReportV1 } from '@happier-dev/protocol/machines/managed/actionsV1';
import { isOriginalTerminalExecutionAction, resolveExternalActionExecutionMachineAdmissionInTx } from '@/app/auth/externalActionExecutionAuthorization';
import { getActivePrismaRuntime } from '@/storage/prisma';
import { PluginManifestV2Schema } from '@happier-dev/protocol/plugins/manifest';
import { createReleaseLessDeclarationV1 } from '@/app/plugins/availability/currentDeclaration';
import { registerSocketRpcHandlers } from '@/app/api/socket/rpc/registerSocketRpcHandlers';
import { createFakeSocket, createSocketRoomDiscoveryHarness, triggerSocketHandler } from '@/app/api/testkit/socketHarness';
import { RPC_METHODS } from '@happier-dev/protocol/rpc/methods';
import { RPC_ERROR_CODES } from '@happier-dev/protocol/rpcErrors';
import { SOCKET_RPC_EVENTS } from '@happier-dev/protocol/socketRpc';
import { evaluateAccountStoredContentSocketCompatibility } from '@/app/clientCompatibility/accountStoredContentCompatibility';

describe('Account-owned managed control without a controller', () => {
    const homeId = `srv_${'a'.repeat(32)}`;
    let harness: LightSqliteHarness;
    beforeAll(async () => {
        harness = await createLightSqliteHarness({ tempDirPrefix: 'happier-managed-account-', initAuth: false,
            initEncrypt: true, env: { HAPPIER_SERVER_IDENTITY_ID: homeId } });
    }, 120_000);
    afterAll(async () => { if (harness) await harness.close(); });

    async function createRetainedGuestFixture(withController: boolean) {
        const owner = await db.account.create({ data: { encryptionMode: 'plain' } });
        const other = await db.account.create({ data: { encryptionMode: 'plain' } });
        const createMachine = () => db.machine.create({ data: { id: randomUUID(), accountId: owner.id,
            installationId: randomUUID(), installationPublicKey: new Uint8Array(tweetnacl.sign.keyPair().publicKey),
            metadata: encodePlainMachineStoredContent({ host: 'guest', platform: 'linux', happyCliVersion: 'test',
                homeDir: '/home/guest', happyHomeDir: '/home/guest/.happier' }),
            dataEncryptionKey: decodeBase64(MACHINE_PLAIN_DATA_KEY_MARKER, 'base64') } });
        const controllerMachine = withController ? await createMachine() : undefined;
        const controller = controllerMachine ? { machineId: controllerMachine.id, installationId: controllerMachine.installationId! } : undefined;
        const guest = await createMachine();
        const resource = { contributionRef: { pluginId: 'fixture.portable', localId: 'cloud' }, schemaVersion: 1,
            value: { id: randomUUID() } };
        const row = await db.managedMachine.create({ data: { homeId, custodianAccountId: owner.id,
            controllerMachineId: controller?.machineId, controllerInstallationId: controller?.installationId,
            admittedActionRequestId: randomUUID(), admittedInput: { enrollmentAccountId: owner.id }, allocation: 'bound',
            creationState: 'active', desired: 'start', desiredWhen: 'now',
            launch: { provider: resource.contributionRef, schemaVersion: 1, name: 'Cloud', choices: {} }, resource,
            retention: { kind: 'unused', afterMs: 1_000, effect: 'stop' }, wakeOnAcceptedMessage: true } });
        await inTx(tx => setEligibleMachineAccessGrantInTx(tx, { actorAccountId: owner.id, machineId: guest.id,
            principal: { kind: 'account', accountId: other.id }, level: 'admin' }));
        return { owner, other, guest, controller, row, resource };
    }

    it.each([true, false])('withdraws four enrolled guest Session publishers on confirmed Stop (Machine active: %s)', async machineActive => {
        const test = await createRetainedGuestFixture(true);
        const requestId = randomUUID();
        const controller = test.controller!;
        const presence = createSessionPublisherPresence();
        async function publishSession(accountId: string, machineId: string) {
            const session = await db.session.create({ data: { accountId, tag: randomUUID(),
                metadata: '{}', encryptionMode: 'plain' } });
            for (const targetMachineId of new Set([test.guest.id, machineId])) {
                expect(await inTx(tx => createSessionMachineAccessKeyInTx(tx, { accountId,
                    sessionId: session.id, machineId: targetMachineId, data: 'fixture-key' }))).toMatchObject({ ok: true });
            }
            const socket = { data: {} };
            expect(await presence.registerPublisher({ socket, binding: { accountId, machineId, sessionId: session.id },
                completeActivitySnapshot: { state: 'idle', activeCount: 0 } })).toMatchObject({ status: 'registered' });
            return session.id;
        }
        const stoppedSessionIds: string[] = [];
        for (const accountId of [test.owner.id, test.owner.id, test.owner.id, test.other.id]) {
            stoppedSessionIds.push(await publishSession(accountId, test.guest.id));
        }
        // A historical key on the guest must not retire a publisher placed on the controller.
        const controllerSessionId = await publishSession(test.owner.id, controller.machineId);
        const activeGuestPublishers = () => db.session.count({ where: { id: { in: stoppedSessionIds }, active: true } });
        expect(await activeGuestPublishers()).toBe(4);
        await db.machine.update({ where: { id: test.guest.id }, data: { active: machineActive, lastActiveAt: new Date() } });
        await db.managedMachine.update({ where: { id: test.row.id }, data: {
            enrolledMachineId: test.guest.id, desired: 'stop', desiredWhen: 'now',
            admittedInput: { enrollmentAccountId: test.owner.id, currentAdmission: {
                kind: 'control', actorAccountId: test.other.id,
                request: { action: 'machines.managed.power.set', requestId,
                    input: { homeId, managedId: test.row.id, expectedRevision: test.row.intentRevision, when: 'now', intent: 'stop' } },
            }, submittedEffect: {
                homeId, managedId: test.row.id, expectedIntentRevision: test.row.intentRevision,
                requestId, intent: 'stop', controller,
            } },
        } });

        const reported = await reportManagedIntent({ homeId, managedId: test.row.id,
            expectedIntentRevision: test.row.intentRevision, requestId, controller,
            result: { kind: 'confirmed' }, observation: { observedAt: Date.now(), availability: 'present', power: 'stopped' } });

        expect(reported.machine.observation).toMatchObject({ availability: 'present', power: 'stopped' });
        expect(await db.homeAdministrationEvent.findMany({ where: { action: 'machine.infrastructure_action', targetId: test.row.id } }))
            .toEqual([expect.objectContaining({ actorKind: 'account', actorAccountId: test.other.id,
                targetKind: 'machine', summary: { operation: 'stop' } })]);
        expect(await db.machine.findUniqueOrThrow({ where: { id: test.guest.id }, select: { active: true } })).toEqual({ active: false });
        expect(await activeGuestPublishers()).toBe(0);
        expect(await db.session.findUniqueOrThrow({ where: { id: controllerSessionId }, select: { active: true } }))
            .toEqual({ active: true });
    });

    it('ends retained turns, including disconnected and archived Sessions placed on a deleted guest', async () => {
        const test = await createRetainedGuestFixture(true);
        const controller = test.controller!;
        const requestId = randomUUID();
        const now = Date.now();
        async function createWorkingSession(accountId: string, active: boolean, target = test.guest,
            status: 'in_progress' | 'waiting' = 'in_progress', archivedAt?: Date) {
            const sessionId = randomUUID();
            const turnId = randomUUID();
            await db.session.create({ data: { id: sessionId, accountId, tag: sessionId, metadata: '{}',
                encryptionMode: 'plain', active, archivedAt, latestTurnId: turnId, latestTurnStatus: status,
                latestTurnStatusObservedAt: BigInt(now),
                runtimeMachineTarget: { homeId, accountId, sessionId, machineId: target.id, installationId: target.installationId },
                turns: { create: { turnId, status, startedAt: BigInt(now), updatedAt: BigInt(now) } },
            } });
            return sessionId;
        }
        const active = await createWorkingSession(test.owner.id, true);
        const disconnected = await createWorkingSession(test.other.id, false);
        const waiting = await createWorkingSession(test.other.id, true, test.guest, 'waiting');
        const archived = await createWorkingSession(test.other.id, false, test.guest, 'in_progress', new Date(now));
        const elsewhere = await createWorkingSession(test.other.id, true, { ...test.guest,
            id: controller.machineId, installationId: controller.installationId });
        await db.managedMachine.update({ where: { id: test.row.id }, data: {
            enrolledMachineId: test.guest.id, desired: 'delete', desiredWhen: 'now',
            admittedInput: { enrollmentAccountId: test.owner.id, submittedEffect: {
                homeId, managedId: test.row.id, expectedIntentRevision: test.row.intentRevision,
                requestId, intent: 'delete', controller,
            } },
        } });
        const report = { homeId, managedId: test.row.id, expectedIntentRevision: test.row.intentRevision, requestId, controller,
            result: { kind: 'confirmed' }, observation: { observedAt: now + 1, availability: 'absent' } } as const;
        const reported = await reportManagedIntent(report);
        expect(reported.machine.allocation).toBe('confirmed-absent');
        expect(await db.homeAdministrationEvent.findMany({ where: { action: 'machine.infrastructure_action', targetId: test.row.id } }))
            .toEqual([expect.objectContaining({ targetKind: 'machine', summary: { operation: 'delete' } })]);
        for (const id of [active, disconnected, waiting, archived]) {
            expect(await db.session.findUniqueOrThrow({ where: { id }, include: { turns: true } }))
                .toMatchObject({ active: false, latestTurnStatus: 'cancelled',
                    runtimeMachineTarget: { lifecycleStateReason: 'machine_deleted' },
                    turns: [{ status: 'cancelled' }] });
        }
        expect(await db.session.findUniqueOrThrow({ where: { id: elsewhere } }))
            .toMatchObject({ active: true, latestTurnStatus: 'in_progress' });
        const ownerRow = await db.session.findUniqueOrThrow({ where: { id: active },
            select: createV2SessionOwnerRowSelect(test.owner.id) });
        expect(mapV2SessionOwnerRow(ownerRow, { ownerAccountMode: "plain" })).toMatchObject({
            active: false, latestTurnStatus: 'cancelled', lifecycleStateReason: 'machine_deleted',
        });
        await expect(reportManagedIntent(report)).rejects.toMatchObject({ code: 'request_conflict' });
    });

    it.each([false, true])('keeps a container workspace on the admitted guest without a host-root alias (controller present=%s)', async withController => {
        const test = await createRetainedGuestFixture(withController);
        const provider = { pluginId: 'happier.devcontainer', localId: 'devcontainer' };
        await db.managedMachine.update({ where: { id: test.row.id }, data: { enrolledMachineId: test.guest.id,
            launch: { provider, schemaVersion: 1, name: 'Guest', choices: {} },
            resource: { contributionRef: provider, schemaVersion: 1, value: {},
                devcontainerObservation: { nativeResourceId: 'native', user: 'coder', workspaceFolder: '/work',
                    storage: { kind: 'bind', hostPath: '/host/work', childPath: '/work' } } } } });
        expect(await inTx(tx => readMachineDevcontainerWorkspaceSyncEndpointInTx(tx, {
            accountServerId: homeId, machineId: test.guest.id, rootPath: '/work',
            operation: { actorAccountId: test.owner.id, callerAuthority: 'present_user', rpcMethod: 'daemon.workspaceSync.handoffSourcePhase.v1' },
        }))).toEqual({ custodianAccountId: test.owner.id, machineId: test.guest.id,
            installationId: test.guest.installationId });
    });

    it.each(['native', 'child', 'bind', 'sealed'] as const)('routes a member folder to the enrolled guest daemon (%s storage)', async storage => {
        const test = await createRetainedGuestFixture(true);
        const provider = { pluginId: 'happier.devcontainer', localId: 'devcontainer' };
        await db.machine.update({ where: { id: test.guest.id }, data: {
            operationProtocolCapabilities: { requesterExecutionIsolation: { protocolVersions: [1] },
                externalActionExecutionAuthorization: { protocolVersions: [1] } }, operationProtocolCapabilitiesRevision: 1,
        } });
        await inTx(tx => setEligibleMachineAccessGrantInTx(tx, { actorAccountId: test.owner.id, machineId: test.guest.id,
            principal: { kind: 'account', accountId: test.other.id }, level: 'view' }));
        await db.managedMachine.update({ where: { id: test.row.id }, data: { enrolledMachineId: test.guest.id,
            // An encrypted preset keeps the resource inside its sealed launch.
            ...(storage === 'sealed' ? { resource: getActivePrismaRuntime().DbNull } : storage === 'native' ? {} : { launch: { provider, schemaVersion: 1, name: 'Guest', choices: {} },
                resource: { contributionRef: provider, schemaVersion: 1, value: {}, devcontainerObservation: {
                    nativeResourceId: 'native', user: 'coder', workspaceFolder: '/work',
                    storage: storage === 'bind' ? { kind: 'bind', hostPath: '/host/work', childPath: '/work' }
                        : { kind: 'child', childPath: '/work' },
                } } }),
        } });
        const operation = { actorAccountId: test.other.id, callerAuthority: 'present_user' as const,
            rpcMethod: RPC_METHODS.DAEMON_DIRECT_TRANSFER_IMPORT_PREPARE };
        expect(await resolveMachineAdmission({ actorAccountId: test.other.id, callerAuthority: 'present_user',
            machineId: test.guest.id, requiredRole: 'use', operationRpcMethod: operation.rpcMethod }))
            .toMatchObject({ kind: 'admitted', role: 'use' });
        expect(await inTx(tx => readMachineDevcontainerWorkspaceSyncEndpointInTx(tx, {
            accountServerId: homeId, machineId: test.guest.id, rootPath: '/home/member/workspaces/copy', operation,
        }))).toEqual({ custodianAccountId: test.owner.id, machineId: test.guest.id,
            installationId: test.guest.installationId });
        expect(await inTx(tx => readMachineDevcontainerWorkspaceSyncEndpointInTx(tx, {
            accountServerId: 'another-home', machineId: test.guest.id, rootPath: '/home/member/workspaces/copy', operation,
        }))).toBeNull();
        for (const gone of [{ allocation: 'may-exist' }, { allocation: 'bound', archivedAt: new Date() }] as const) {
            await db.managedMachine.update({ where: { id: test.row.id }, data: gone });
            expect(await inTx(tx => readMachineDevcontainerWorkspaceSyncEndpointInTx(tx, {
                accountServerId: homeId, machineId: test.guest.id, rootPath: '/home/member/workspaces/copy', operation,
            }))).toBeNull();
        }
    });

    it.each([false, true])('admits exact installation custody with controller present=%s', async withController => {
        const test = await createRetainedGuestFixture(withController);
        const purpose = { homeId, managedId: test.row.id, controller: test.controller,
            expectedIntentRevision: test.row.intentRevision, requestId: test.row.admittedActionRequestId,
            resource: test.resource, operationId: randomUUID(), taskId: randomUUID(),
            expectedPromptKind: 'auth.approveRemoteProvisioning' as const, phase: 'delivery' as const };
        expect(await admitManagedInstallationPurpose({ actorAccountId: test.owner.id, purpose }))
            .toMatchObject({ actorAccountId: test.owner.id, custodianAccountId: test.owner.id, purpose });
        await expect(admitManagedInstallationPurpose({ actorAccountId: test.other.id, purpose }))
            .rejects.toMatchObject({ code: 'permission_denied' });
        await expect(admitManagedInstallationPurpose({ actorAccountId: test.owner.id,
            purpose: { ...purpose, controller: test.controller ? undefined : { machineId: test.guest.id, installationId: test.guest.installationId! } } }))
            .rejects.toMatchObject({ code: 'permission_denied' });
        // An enrolled computer is signed in once more only while its sign-in is restricted.
        await db.managedMachine.update({ where: { id: test.row.id }, data: { enrolledMachineId: test.guest.id } });
        await expect(admitManagedInstallationPurpose({ actorAccountId: test.owner.id, purpose }))
            .rejects.toMatchObject({ code: 'permission_denied' });
        await db.machine.update({ where: { id: test.guest.id }, data: { accessClass: 'restricted' } });
        expect(await admitManagedInstallationPurpose({ actorAccountId: test.owner.id, purpose })).toMatchObject({ purpose });
        await expect(admitManagedInstallationPurpose({ actorAccountId: test.other.id, purpose }))
            .rejects.toMatchObject({ code: 'permission_denied' });
    });

    it('forwards installation responses using admitted socket authority and retains enrollment and installation refusals', async () => {
        const test = await createRetainedGuestFixture(true);
        if (!test.controller) throw new Error('Installed controller required');
        const method = `${test.controller.machineId}:${RPC_METHODS.CAPABILITIES_INVOKE}`;
        const effect = vi.fn(async () => ({ answered: true }));
        const target = { id: 'installation-controller', data: { clientType: 'machine-scoped', userId: test.owner.id,
            machineId: test.controller.machineId, verifiedMachineInstallationId: test.controller.installationId,
            accountStoredContentCompatibility: evaluateAccountStoredContentSocketCompatibility({
                accountStoredContentCompatibility: { v: 1, protocolVersion: 2 },
            }).evaluation },
            timeout: () => ({ emitWithAck: effect }) };
        const io = createSocketRoomDiscoveryHarness(async room => room === target.id || room === `rpc:${test.owner.id}:${method}` ? [target] : []);
        const caller = createFakeSocket({ data: { userId: test.owner.id, authTokenKind: 'account', authAuthority: 'present_user' } });
        registerSocketRpcHandlers({ userId: test.owner.id, socket: caller as unknown as Socket, io });
        const params = { id: 'tool.systemTasks', method: 'respond', params: { homeId, managedId: test.row.id,
            controller: test.controller, expectedIntentRevision: test.row.intentRevision, requestId: test.row.admittedActionRequestId,
            resource: test.resource, operationId: randomUUID(), taskId: randomUUID(),
            expectedPromptKind: 'auth.approveRemoteProvisioning', answer: { approved: true } } };
        const call = async (responseParams: unknown = params.params) => {
            const response = vi.fn();
            await triggerSocketHandler(caller, SOCKET_RPC_EVENTS.CALL, { method, params: { ...params, params: responseParams } }, response);
            return response.mock.calls[0]?.[0];
        };
        expect(await call()).toEqual({ ok: true, result: { answered: true } });
        expect(effect).toHaveBeenCalledOnce();
        for (const credential of [
            { userId: test.other.id, authTokenKind: 'account', authAuthority: 'present_user' },
            { userId: test.owner.id, authTokenKind: 'account', authAuthority: 'account_automation' },
            { userId: test.owner.id, authTokenKind: 'terminal', authAuthority: 'present_user' },
            { userId: test.owner.id, authTokenKind: 'terminal', authAuthority: 'account_automation', clientType: 'user-scoped' },
        ]) {
            Object.assign(caller.data!, credential);
            expect(await call()).toMatchObject({ ok: false, errorCode: RPC_ERROR_CODES.FORBIDDEN });
        }
        Object.assign(caller.data!, { userId: test.owner.id, authTokenKind: 'account', authAuthority: 'present_user' });
        target.data.verifiedMachineInstallationId = randomUUID();
        expect(await call()).toMatchObject({ ok: false });
        target.data.verifiedMachineInstallationId = test.controller.installationId;
        await db.managedMachine.update({ where: { id: test.row.id }, data: { admittedInput: { enrollmentAccountId: test.other.id } } });
        expect(await call()).toMatchObject({ ok: false, errorCode: RPC_ERROR_CODES.FORBIDDEN });
        Object.assign(caller.data!, { authTokenKind: 'terminal', authAuthority: 'present_user', clientType: 'user-scoped' });
        expect(await call()).toMatchObject({ ok: false, errorCode: RPC_ERROR_CODES.FORBIDDEN });
        await db.managedMachine.update({ where: { id: test.row.id }, data: { admittedInput: { enrollmentAccountId: test.owner.id } } });
        expect(await call({ ...params.params, expectedPromptKind: 'ssh.trustHost', answer: { trusted: true } }))
            .toMatchObject({ ok: false, errorCode: RPC_ERROR_CODES.FORBIDDEN });
        expect(effect).toHaveBeenCalledOnce();
    });

    it.each([false, true])('refuses power without revealing controller absence to an Account without a role (guest access=%s)', async guestAccess => {
        const test = await createRetainedGuestFixture(false);
        if (guestAccess) await db.managedMachine.update({ where: { id: test.row.id }, data: { enrolledMachineId: test.guest.id } });
        const app = fastify({ logger: false }).withTypeProvider<ZodTypeProvider>();
        app.setValidatorCompiler(validatorCompiler); app.setSerializerCompiler(serializerCompiler);
        // Authentication is the external boundary; role resolution and Home admission stay real.
        app.decorate('authenticate', async (request: FastifyRequest) => {
            request.userId = test.other.id;
            request.authTokenKind = 'account';
            request.authTokenLegacy = false;
            request.authAuthority = 'account_automation';
        });
        registerManagedMachineRoutes(app as Parameters<typeof registerManagedMachineRoutes>[0]);
        try {
            const response = await app.inject({ method: 'POST', url: '/v1/machines/managed/controller/admit-control',
                payload: { action: 'machines.managed.power.set', requestId: randomUUID(), input: {
                    homeId, managedId: test.row.id, when: 'after-idle', intent: 'stop', afterMs: 0,
                } } });
            // SEC-1111H H2: no role must be refused before controller state can be disclosed.
            expect(response.statusCode, response.body).toBe(guestAccess ? 409 : 403);
            expect(response.json()).toEqual({ code: guestAccess ? 'managed_power_required' : 'permission_denied' });
            expect(await db.managedMachine.findUniqueOrThrow({ where: { id: test.row.id } }))
                .toMatchObject({ desired: 'start', desiredWhen: 'now', intentRevision: test.row.intentRevision });
        } finally { await app.close(); }
    });

    it.each([false, true])('admits content-free guest activity using the managed role with controller present=%s', async withController => {
        const test = await createRetainedGuestFixture(withController);
        await db.managedMachine.update({ where: { id: test.row.id }, data: { enrolledMachineId: test.guest.id } });
        const target = { homeId, managedId: test.row.id, expectedRevision: test.row.intentRevision, controller: test.controller };
        const read = (actorAccountId: string, rpcMethod = MANAGED_ACTIVITY_READ_RPC_METHOD,
            request: typeof target & { action?: 'begin' | 'resume' } = target) => inTx(tx => resolveManagedGuestActivityAdmissionInTx(tx,
                { actorAccountId, machineId: test.guest.id, rpcMethod, target: request }));
        expect(await read(test.owner.id)).toMatchObject({ kind: 'admitted', machineId: test.guest.id, actorAccountId: test.owner.id });
        expect(await read(test.owner.id, MANAGED_ADMISSION_DRAIN_CONFIRM_RPC_METHOD, { ...target, action: 'begin' }))
            .toMatchObject({ kind: 'admitted', machineId: test.guest.id });
        // Manage on the guest itself reaches its activity (bdef36011b9); an Account without a grant gets nothing.
        expect(await read(test.other.id)).toMatchObject({ kind: 'admitted', actorAccountId: test.other.id, role: 'manage' });
        const stranger = await db.account.create({ data: { encryptionMode: 'plain' } });
        expect(await read(stranger.id)).toBeNull();
        expect(await read(test.owner.id, MANAGED_ACTIVITY_READ_RPC_METHOD, { ...target,
            controller: test.controller ? undefined : { machineId: test.guest.id, installationId: test.guest.installationId! } })).toBeNull();
        await db.managedMachine.update({ where: { id: test.row.id }, data: { intentRevision: test.row.intentRevision + 1 } });
        expect(await read(test.owner.id)).toBeNull();
        expect(await read(test.owner.id, MANAGED_ADMISSION_DRAIN_CONFIRM_RPC_METHOD, { ...target, action: 'resume' }))
            .toMatchObject({ kind: 'admitted', machineId: test.guest.id });
    });

    it('retains reviewed cloud facts before allocation and confines unsigned follow-ups to the present-user custodian', async () => {
        const owner = await db.account.create({ data: { encryptionMode: 'plain' } });
        const other = await db.account.create({ data: { encryptionMode: 'plain' } });
        const provisioner = MachineProvisionerContributionV1Schema.parse({
            id: 'cloud', title: 'Cloud', icon: 'machine', resourceKind: 'vm', schemaVersion: 1,
            launchSchema: { type: 'object', properties: {}, additionalProperties: false },
            resourceSchema: { type: 'object', properties: { id: { type: 'string' } }, required: ['id'], additionalProperties: false },
            platforms: ['linux'], prerequisites: [], billing: { location: 'cloud', stoppedBilling: 'not-billed' },
            retention: { supportedIntents: ['start', 'stop', 'delete'] },
            actions: { check: 'check', acquire: 'acquire', bootstrap: 'bootstrap', inspect: 'inspect', power: 'power', destroy: 'destroy' },
        });
        const launch = { provider: { pluginId: 'fixture.portable', localId: provisioner.id }, schemaVersion: 1, name: 'Cloud', choices: {} };
        const reviewedFacts = { launch, provisioner, optionStatus: 'current', billing: provisioner.billing,
            prerequisites: [], retentionCapabilities: provisioner.retention, retention: { kind: 'until-delete' }, wakeOnAcceptedMessage: true };
        const requestId = randomUUID();
        const input = { requestId, requestEnvelopeDigest: 'a'.repeat(43), continuationPresent: false, input: { enrollmentIdentity: { kind: 'existingUser' as const, role: 'adopted' as const },
            selection: { kind: 'one-off', homeId, launch, retention: reviewedFacts.retention, wakeOnAcceptedMessage: true }, reviewedFacts } };
        const app = fastify().withTypeProvider<ZodTypeProvider>();
        app.setValidatorCompiler(validatorCompiler);
        app.setSerializerCompiler(serializerCompiler);
        // Authentication is the system boundary. All route admission, schemas, storage and publications remain real.
        app.decorate('authenticate', async (request: FastifyRequest) => {
            const kind = request.headers['x-test-auth-token-kind'] ?? request.headers['x-fixture-token-kind'];
            request.authTokenKind = kind === 'terminal' || kind === 'api_token' || kind === 'ephemeral_session_runner' ? kind : 'account';
            request.authTokenLegacy = false;
            // The sign-in of a person, not of one of their computers (4f265f343b5).
            request.authMachineId = null;
            request.userId = typeof request.headers['x-test-user-id'] === 'string' ? request.headers['x-test-user-id'] : owner.id;
            request.authAuthority = narrowCredentialAuthority(request.authTokenKind === 'account' ? 'present_user' : 'account_automation',
                request.headers['x-fixture-authority-ceiling']);
        });
        registerManagedMachineRoutes(app);
        await app.ready();
        const headers = { 'x-test-user-id': owner.id };
        const post = (path: string, payload: InjectOptions['payload'], extra: IncomingHttpHeaders = {}) => app.inject({ method: 'POST',
            url: `/v1/machines/managed/controller/${path}`, payload, headers: { ...headers, ...extra } });
        try {
            const admitted = await post('admit', input);
            expect(admitted.statusCode, admitted.body).toBe(200);
            const machine = admitted.json().machine;
            expect(machine).toMatchObject({ custodianAccountId: owner.id, enrollmentAccountId: owner.id,
                allocation: 'unsubmitted', reviewedFacts });
            expect(machine.controller).toBeUndefined();
            expect(await db.machine.count({ where: { accountId: owner.id } })).toBe(0);
            expect(await db.accountPluginIntent.count({ where: { accountId: owner.id } })).toBe(0);
            expect((await post('admit', input)).json()).toMatchObject({ replayed: true, machine: { id: machine.id } });
            expect((await post('admit', { ...input, requestEnvelopeDigest: 'b'.repeat(43) })).statusCode).toBe(409);
            const presetId = randomUUID();
            const sealed = sealManagedMachinePresetContentV1({ presetId, mode: 'plain', content: { v: 1, name: 'Portable cloud', launch } });
            const saved = await createMachinePreset({ accountId: owner.id, input: { id: presetId, homeId,
                owner: { kind: 'account', accountId: owner.id }, contentEncryptionMode: 'plain', ...sealed, recipients: [...sealed.recipients] } });
            if (saved.kind !== 'saved') throw new Error('Expected the owner preset to save');
            const preset = { id: saved.preset.id, revision: saved.preset.revision };
            const presetContentOverride = createManagedMachinePresetAcquireOverrideV1({ presetId, mode: 'plain',
                projection: { content: sealed.content, recipientEnvelope: null },
                enrollmentIdentity: input.input.enrollmentIdentity });
            if (!presetContentOverride) throw new Error('Expected the owner preset acquire override');
            const presetAdmission = await post('admit', { requestId: randomUUID(), requestEnvelopeDigest: 'c'.repeat(43), continuationPresent: false,
                input: { selection: { kind: 'preset', homeId, ...preset }, presetContentOverride,
                    retention: reviewedFacts.retention, wakeOnAcceptedMessage: true } });
            expect(presetAdmission.statusCode, presetAdmission.body).toBe(200);
            expect(presetAdmission.json()).toMatchObject({ machine: { preset, custodianAccountId: owner.id },
                presetContent: sealed, presetContentOverride });
            expect(presetAdmission.json().machine).not.toHaveProperty('launch');
            expect(presetAdmission.json().machine.controller).toBeUndefined();
            expect(await db.machine.count({ where: { accountId: owner.id } })).toBe(0);
            const current = { homeId, managedId: machine.id, expectedIntentRevision: 0, requestId };
            const resource = { contributionRef: launch.provider, schemaVersion: 1, value: { id: 'native-same-resource' } };
            const credential = { resourceId: randomUUID(), displayName: 'Bootstrap', kind: 'other', encryptionMode: 'plain',
                storedContent: { t: 'plain', v: { v: 1, name: 'Bootstrap', kind: 'other', value: 'fixture-private-bootstrap' } } };
            const denied = [{ 'x-test-auth-token-kind': 'terminal' }, { 'x-test-auth-token-kind': 'api_token' },
                { 'x-fixture-token-kind': 'ephemeral_session_runner' }, { 'x-fixture-authority-ceiling': 'account_automation' },
                { 'x-test-user-id': other.id }];
            for (const credentials of denied) {
                expect((await post('current', current, credentials)).statusCode).toBe(403);
                expect((await post('submit', current, credentials)).statusCode).toBe(403);
                expect((await post('report', { ...current, result: { kind: 'bound', resource } }, credentials)).statusCode).toBe(403);
                expect((await post('create-bootstrap-credential', { ...current, credential }, credentials)).statusCode).toBe(403);
            }
            expect((await post('current', { ...current, requestId: randomUUID() })).statusCode).toBe(409);
            expect((await post('submit', current)).json()).toMatchObject({ submitted: true, machine: { allocation: 'may-exist' } });
            const report = await post('report', { ...current, result: { kind: 'bound', resource } });
            expect(report.statusCode, report.body).toBe(200);
            expect(report.json().machine).toMatchObject({ id: machine.id, resource, allocation: 'bound' });
            const bootstrap = await post('create-bootstrap-credential', { ...current, credential });
            expect(bootstrap.statusCode, bootstrap.body).toBe(200);
            expect(bootstrap.json().machine).toMatchObject({ bootstrapCredentialRef: { kind: 'shared_resource', resourceId: credential.resourceId } });
            const keys = tweetnacl.sign.keyPair();
            const guest = await db.machine.create({ data: { id: randomUUID(), accountId: owner.id, installationId: randomUUID(),
                installationPublicKey: new Uint8Array(keys.publicKey), metadata: encodePlainMachineStoredContent({ host: 'guest', platform: 'linux', happyCliVersion: 'test',
                    homeDir: '/home/guest', happyHomeDir: '/home/guest/.happier' }),
                dataEncryptionKey: decodeBase64(MACHINE_PLAIN_DATA_KEY_MARKER, 'base64') } });
            await db.managedMachine.update({ where: { id: machine.id }, data: { enrolledMachineId: guest.id,
                retention: { kind: 'deadline', at: 1, effect: 'stop' },
                observation: { observedAt: 1, availability: 'present', power: 'stopped', storage: 'retained' } } });
            const binding = ExternalActionExecutionAuthorizationV1Schema.parse({ v: 1, token: 'fixture-signed-root', binding: {
                serverIdentityId: homeId, accountId: owner.id, custodianAccountId: owner.id,
                authentication: { kind: 'account', tokenEpoch: owner.tokenEpoch }, accountEncryptionMode: 'plain',
                machineId: guest.id, installationId: guest.installationId, actionId: 'machines.managed.acquire', requestId,
                target: { kind: 'machine', machineId: guest.id }, requestEnvelopeDigest: input.requestEnvelopeDigest,
            } }).binding;
            expect(await inTx(tx => readExternalActionManagedAcquireResourceInTx(tx, binding))).toMatchObject({ id: machine.id });
            expect(await inTx(tx => resolveManagedActionMachineAdmissionInTx(tx, { actorAccountId: owner.id, machineId: guest.id,
                actionId: 'machines.managed.acquire', executionBinding: binding }))).toMatchObject({ kind: 'admitted', custodianAccountId: owner.id });
            await inTx(tx => setEligibleMachineAccessGrantInTx(tx, { actorAccountId: owner.id, machineId: guest.id,
                principal: { kind: 'account', accountId: other.id }, level: 'admin' }));
            expect(await inTx(tx => resolveEffectiveMachineRoleInTx(tx, { actorAccountId: other.id, machineId: guest.id }))).toBe('manage');
            // A grant on the guest gives Use of the row, without the names of its credentials (bdef36011b9).
            const seenByGuestGrantee = await getManagedMachine({ actorAccountId: other.id, input: { homeId, managedId: machine.id } });
            expect(seenByGuestGrantee).toMatchObject({ id: machine.id, guestActivityRole: 'manage' });
            expect(seenByGuestGrantee).not.toHaveProperty('bootstrapCredentialRef');
            expect(await inTx(tx => readManagedPendingActivationHoldReasonInTx(tx, { actorAccountId: other.id, machineId: guest.id,
                homeId, resumeRequested: true }))).toBeUndefined();
            await db.managedMachine.update({ where: { id: machine.id }, data: { wakeOnAcceptedMessage: false } });
            expect(await inTx(tx => readManagedPendingActivationHoldReasonInTx(tx, { actorAccountId: other.id, machineId: guest.id,
                homeId, resumeRequested: true }))).toBe('managed_power_required');
            await db.managedMachine.update({ where: { id: machine.id }, data: { wakeOnAcceptedMessage: true } });
            expect(await inTx(tx => validateManagedCreationBirthInTx(tx, { accountId: owner.id,
                birth: { homeId, managedId: machine.id }, executionMachineId: guest.id }))).toMatchObject({ id: machine.id });
            const unrelated = await db.managedMachine.create({ data: { homeId, custodianAccountId: owner.id,
                admittedActionRequestId: randomUUID(), admittedInput: { enrollmentAccountId: owner.id }, launch, reviewedFacts,
                allocation: 'bound', resource: { ...resource, value: { id: 'other-paid-resource' } },
                retention: { kind: 'deadline', at: 1, effect: 'stop' }, wakeOnAcceptedMessage: true } });
            const purpose = { kind: 'retention' as const };
            const policy = { ...current, requestId: randomUUID(), controller: { machineId: guest.id, installationId: guest.installationId! }, purpose };
            const policyPost = (path: string, body: typeof policy | Omit<typeof policy, 'purpose'> | ManagedControllerIntentReportV1 & { controller: typeof policy.controller },
                nativeResource = resource) => post(path, body, { 'x-test-auth-token-kind': 'terminal',
                    [MANAGED_POLICY_PROOF_HEADER]: encodeManagedPolicyProofV1(createManagedPolicyProofV1({ correlation: {
                        homeId: body.homeId, managedId: body.managedId, expectedIntentRevision: body.expectedIntentRevision,
                        requestId: body.requestId, controller: body.controller }, purpose,
                        resource: nativeResource, custodianAccountId: owner.id, path: `/v1/machines/managed/controller/${path}`, body, privateKey: keys.secretKey })) });
            const foreignPolicy = await policyPost('admit-policy', { ...policy, managedId: unrelated.id }, { ...resource, value: { id: 'other-paid-resource' } });
            expect(foreignPolicy.statusCode, foreignPolicy.body).toBe(403);
            const ownPolicy = await policyPost('admit-policy', policy);
            expect(ownPolicy.statusCode, ownPolicy.body).toBe(200);
            expect(ownPolicy.json().machine).toMatchObject({ id: machine.id, desired: 'stop' });
            const activePolicy = { ...policy, expectedIntentRevision: ownPolicy.json().machine.intentRevision };
            const { purpose: _purpose, ...correlation } = activePolicy;
            expect((await policyPost('submit-intent', correlation)).statusCode).toBe(200);
            // Retiring the signing installation after submission closes new
            // policy admission, not the admitted request's native facts.
            await db.machine.update({ where: { id: guest.id }, data: { revokedAt: new Date() } });
            const observation = { observedAt: Date.now(), availability: 'present' as const, power: 'stopped' as const };
            const observed = await policyPost('report-intent', { ...correlation, result: { kind: 'unknown' }, observation });
            expect(observed.statusCode, observed.body).toBe(200);
            expect(observed.json().machine.submittedNativeEffect).toBeUndefined();
            const settled = await policyPost('report-intent', { ...correlation, result: { kind: 'confirmed' }, observation });
            expect(settled.statusCode, settled.body).toBe(200);
            expect(settled.json().machine).toMatchObject({ desired: 'stop', observation });
            expect((await policyPost('report-intent', { ...correlation, requestId: randomUUID(), result: { kind: 'confirmed' }, observation })).statusCode).toBe(409);
            const freshPolicy = await policyPost('admit-policy', { ...policy, requestId: randomUUID(),
                expectedIntentRevision: settled.json().machine.intentRevision });
            expect(freshPolicy.statusCode, freshPolicy.body).toBe(409);
            expect(freshPolicy.json()).toEqual({ code: 'controller_retired' });
        } finally { await app.close(); }
    });

    const securityProvisioner = MachineProvisionerContributionV1Schema.parse({
        id: 'cloud', title: 'Cloud', icon: 'machine', resourceKind: 'vm', schemaVersion: 1,
        launchSchema: { type: 'object', properties: {}, additionalProperties: false },
        resourceSchema: { type: 'object', properties: { id: { type: 'string' } }, required: ['id'], additionalProperties: false },
        platforms: ['linux'], prerequisites: [], billing: { location: 'cloud', stoppedBilling: 'not-billed' },
        retention: { supportedIntents: ['start', 'stop', 'delete'] },
        actions: { check: 'check', acquire: 'acquire', bootstrap: 'bootstrap', inspect: 'inspect', power: 'power', destroy: 'destroy' },
    });
    const securityLaunch = { provider: { pluginId: 'fixture.portable', localId: 'cloud' }, schemaVersion: 1, name: 'Cloud', choices: {} };
    const securityFacts = { launch: securityLaunch, provisioner: securityProvisioner, optionStatus: 'current', billing: securityProvisioner.billing,
        prerequisites: [], retentionCapabilities: securityProvisioner.retention, retention: { kind: 'until-delete' }, wakeOnAcceptedMessage: true };
    const securityResource = { contributionRef: securityLaunch.provider, schemaVersion: 1, value: { id: 'paid' } };
    const securityRoles = defineMachineProvisionerSchemas({ launch: defineProtocolObject({}, { policy: 'closed' }),
        resource: defineProtocolObject({ id: defineProtocolString() }, { policy: 'closed' }) });
    const securityRoleActions = [
        { id: 'check', inputSchema: securityRoles.checkInput.jsonSchema, resultSchema: MachineProvisionerCheckResultProtocolV1Schema.jsonSchema },
        { id: 'acquire', inputSchema: securityRoles.acquireInput.jsonSchema, resultSchema: securityRoles.acquireResult.jsonSchema },
        { id: 'bootstrap', inputSchema: securityRoles.bootstrapInput.jsonSchema, resultSchema: MachineProvisionerBootstrapCarrierV1Schema.jsonSchema },
        { id: 'inspect', inputSchema: securityRoles.resourceInput.jsonSchema, resultSchema: MachineProvisionerObservationV1Schema.jsonSchema },
        { id: 'power', inputSchema: securityRoles.powerInput.jsonSchema, resultSchema: MachineProvisionerPowerResultV1Schema.jsonSchema },
        { id: 'destroy', inputSchema: securityRoles.resourceInput.jsonSchema, resultSchema: MachineProvisionerPowerResultV1Schema.jsonSchema },
    ];
    const securityDeclaration = createReleaseLessDeclarationV1(PluginManifestV2Schema.parse({
        schemaVersion: 2, id: securityLaunch.provider.pluginId, version: '1.0.0', displayName: 'Security fixture',
        engines: { happier: '^1.0.0' }, runtime: { apiVersion: 1 }, contributes: { machineProvisioners: [securityProvisioner],
            actions: securityRoleActions.map(action => ({ ...action, title: action.id, execution: { target: 'daemon' },
                surfaces: ['plugin'], scopes: ['global'], dangerLevel: 'safe' })) },
    }));
    const securityMachine = async (accountId: string) => {
        const host = await db.machine.create({ data: { id: randomUUID(), accountId, installationId: randomUUID(),
        pluginMaterializationRevision: BigInt(1),
        installationPublicKey: new Uint8Array(tweetnacl.sign.keyPair().publicKey),
        metadata: encodePlainMachineStoredContent({ host: 'host', platform: 'linux', happyCliVersion: 'test', homeDir: '/home/test', happyHomeDir: '/home/test/.happier' }),
        dataEncryptionKey: decodeBase64(MACHINE_PLAIN_DATA_KEY_MARKER, 'base64') } });
        await db.accountPluginIntent.upsert({ where: { accountId_pluginId: { accountId, pluginId: securityLaunch.provider.pluginId } },
            create: { accountId, pluginId: securityLaunch.provider.pluginId, enabled: true, writableCollections: [], releaseLessDeclaration: securityDeclaration },
            update: {} });
        await db.pluginMachineMaterialization.create({ data: { accountId, serverIdentityId: homeId, machineId: host.id,
            materializationId: host.installationId!, pluginId: securityLaunch.provider.pluginId, version: '1.0.0', sourceClass: 'bundledFirstParty',
            portableRelease: false, archiveDigestSha256: securityDeclaration.manifestDigestSha256, uiArtifacts: [], enabled: true,
            trustState: 'trusted', observedAt: new Date() } });
        return host;
    };
    const securityRow = (custodianAccountId: string, controller?: { id: string; installationId: string | null }, enrolledMachineId?: string) =>
        db.managedMachine.create({ data: { homeId, custodianAccountId, admittedActionRequestId: randomUUID(),
            admittedInput: { enrollmentAccountId: custodianAccountId }, launch: securityLaunch, reviewedFacts: securityFacts,
            allocation: 'bound', resource: securityResource, retention: { kind: 'until-delete' }, wakeOnAcceptedMessage: true,
            ...(controller ? { controllerMachineId: controller.id, controllerInstallationId: controller.installationId } : {}),
            ...(enrolledMachineId ? { enrolledMachineId } : {}) } });
    const securityServer = async () => {
        const app = fastify().withTypeProvider<ZodTypeProvider>();
        app.setValidatorCompiler(validatorCompiler);
        app.setSerializerCompiler(serializerCompiler);
        // Verified authentication/signature is the boundary; real admission, rows and mutations remain underneath.
        app.decorate('authenticate', async (request: FastifyRequest) => {
            const read = (name: string) => { const value = request.headers[name]; return typeof value === 'string' ? value : undefined; };
            request.userId = read('x-user')!;
            request.authTokenKind = read('x-kind') === 'account' ? 'account' : 'terminal';
            request.authTokenLegacy = read('x-legacy') === 'true';
            request.authMachineId = null;
            request.authAuthority = request.authTokenKind === 'account' ? 'present_user' : 'account_automation';
            if (!read('x-machine')) return;
            request.externalActionExecutionAuthorized = true;
            request.externalActionExecutionMachineId = read('x-machine');
            request.externalActionExecutionCustodianAccountId = read('x-custodian');
            request.externalActionExecutionRequestId = read('x-request');
            request.externalActionEffectActionId = read('x-effect');
        });
        registerManagedMachineRoutes(app);
        await app.ready();
        return app;
    };
    const signedHeaders = (accountId: string, machineId: string, action: string, requestId: string = randomUUID()) => ({
        'x-user': accountId, 'x-custodian': accountId, 'x-machine': machineId, 'x-effect': action, 'x-request': requestId,
    });

    it.each(['stop', 'delete', 'retire'] as const)('settles owner %s without a controller or enrolled guest and denies another Account', async intent => {
        const owner = await db.account.create({ data: { encryptionMode: 'plain' } });
        const stranger = await db.account.create({ data: { encryptionMode: 'plain' } });
        await securityMachine(owner.id);
        const row = await securityRow(owner.id);
        const requestId = randomUUID();
        const action = intent === 'stop' ? 'machines.managed.power.set' as const
            : intent === 'delete' ? 'machines.managed.delete' as const : 'machines.managed.retire' as const;
        const input = intent === 'retire'
            ? { homeId, managedId: row.id, expectedIntentRevision: 0, manualResponsibility: true }
            : { homeId, managedId: row.id, when: 'now', intent, expectedRevision: 0,
                ...(intent === 'delete' ? { reviewedDependencies: true } : {}) };
        const app = await securityServer();
        const post = (path: string, payload: InjectOptions['payload'], accountId = owner.id) => app.inject({ method: 'POST',
            url: `/v1/machines/managed/controller/${path}`, payload, headers: { 'x-user': accountId, 'x-kind': 'account' } });
        try {
            const denied = await post('admit-control', { action, input, requestId }, stranger.id);
            expect(denied.statusCode, denied.body).toBe(403);
            expect(denied.json()).toEqual({ code: 'permission_denied' });
            expect(await db.managedMachine.findUniqueOrThrow({ where: { id: row.id } })).toMatchObject({ intentRevision: 0 });
            const admitted = await post('admit-control', { action, input, requestId });
            if (intent === 'stop') {
                expect(admitted.statusCode, admitted.body).toBe(409);
                expect(admitted.json()).toEqual({ code: 'controller_unavailable' });
                expect(await db.managedMachine.findUniqueOrThrow({ where: { id: row.id } }))
                    .toMatchObject({ intentRevision: 0, desired: row.desired });
                return;
            }
            expect(admitted.statusCode, admitted.body).toBe(200);
            expect(admitted.json().machine).toMatchObject({ id: row.id, intentRevision: 1 });
            expect(admitted.json().machine.controller).toBeUndefined();
            expect(admitted.json().machine.enrolledMachineId).toBeUndefined();
            if (intent === 'retire') {
                expect(admitted.json().machine).toMatchObject({ cleanup: { disposition: 'unavailable', reason: 'manual_responsibility' } });
                expect(admitted.json().machine.archivedAt).toBeTypeOf('number');
            } else {
                const correlation = { homeId, managedId: row.id, expectedIntentRevision: 1, requestId };
                expect((await post('submit-intent', correlation, stranger.id)).statusCode).toBe(403);
                const submitted = await post('submit-intent', correlation);
                expect(submitted.statusCode, submitted.body).toBe(200);
                expect(submitted.json()).toMatchObject({ submitted: true, machine: { desired: intent } });
                const observation = { observedAt: 1, availability: 'absent' };
                expect((await post('report-intent', { ...correlation, result: { kind: 'confirmed' }, observation }, stranger.id)).statusCode).toBe(403);
                const reported = await post('report-intent', { ...correlation, result: { kind: 'confirmed' }, observation });
                expect(reported.statusCode, reported.body).toBe(200);
                expect(reported.json().machine).toMatchObject({ desired: intent, observation,
                    allocation: 'confirmed-absent' });
                expect(reported.json().machine.submittedNativeEffect).toBeUndefined();
            }
        } finally { await app.close(); }
    });

    it('ends an ended computer’s sign-in when it is deleted after it was archived', async () => {
        const test = await createRetainedGuestFixture(true);
        const signIn = await db.accountSignIn.create({ data: { accountId: test.owner.id, kind: 'terminal' } });
        await db.machine.update({ where: { id: test.guest.id }, data: { signInId: signIn.id } });
        await db.managedMachine.update({ where: { id: test.row.id }, data: { enrolledMachineId: test.guest.id,
            allocation: 'confirmed-absent', archivedAt: new Date() } });
        const { machine } = await admitManagedControl({ actorAccountId: test.owner.id, custodianAccountId: test.owner.id,
            input: { action: 'machines.managed.delete', requestId: randomUUID(), input: { homeId, managedId: test.row.id, intent: 'delete',
                when: 'now', expectedRevision: test.row.intentRevision, reviewedDependencies: true } } });
        expect(machine).toMatchObject({ allocation: 'confirmed-absent', desired: 'delete' });
        expect(await db.accountSignIn.count({ where: { id: signIn.id } })).toBe(0);
    });

    it('applies the person’s last Start, Stop or keep from an older page, only on the computer it names', async () => {
        const test = await createRetainedGuestFixture(true);
        const other = await createRetainedGuestFixture(true);
        for (const { row, resource } of [test, other]) await db.managedMachine.update({ where: { id: row.id }, data: {
            presetId: `preset-${row.id}`, presetRevision: 1, desired: 'stop', intentRevision: row.intentRevision + 1,
            launch: storeOpaquePresetLaunch({ contentEncryptionMode: 'plain', recipients: [], content: { t: 'plain', v: {
                v: 1, name: 'Cloud', launch: { provider: resource.contributionRef, schemaVersion: 1, name: 'Cloud', choices: {} } } } }) } });
        const seenRevision = test.row.intentRevision;
        const admit = (input: Pick<Parameters<typeof admitManagedControl>[0]['input'], 'action' | 'input'>, wake?: true) => admitManagedControl({
            actorAccountId: test.owner.id, custodianAccountId: test.owner.id, ...(wake ? { admittedWake: true as const } : {}),
            input: { ...input, requestId: randomUUID() } as Parameters<typeof admitManagedControl>[0]['input'] });
        const power = (intent: 'start' | 'stop') => ({ action: 'machines.managed.power.set' as const, input: { homeId,
            managedId: test.row.id, when: 'now' as const, intent, expectedRevision: seenRevision } });
        const stored = () => db.managedMachine.findUniqueOrThrow({ where: { id: test.row.id } });
        const untouched = await db.managedMachine.findUniqueOrThrow({ where: { id: other.row.id } });

        // The computer stopped itself after this page was shown. An automatic wake still needs the state it was admitted for.
        await expect(admit(power('start'), true)).rejects.toMatchObject({ code: 'intent_changed' });
        await admit(power('start'));
        expect(await stored()).toMatchObject({ desired: 'start', intentRevision: seenRevision + 2 });
        await admit(power('stop'));
        expect(await stored()).toMatchObject({ desired: 'stop', intentRevision: seenRevision + 3 });
        await admit({ action: 'machines.managed.retention.update', input: { homeId, managedId: test.row.id,
            expectedIntentRevision: seenRevision, retention: { kind: 'until-delete' }, wakeOnAcceptedMessage: false } });
        expect(await stored()).toMatchObject({ retention: { kind: 'until-delete' }, wakeOnAcceptedMessage: false, desired: 'stop' });
        expect(await db.managedMachine.findUniqueOrThrow({ where: { id: other.row.id } })).toEqual(untouched);

        // A press from before a Delete doesn't bring the computer back.
        await db.managedMachine.update({ where: { id: test.row.id }, data: { desired: 'delete', intentRevision: { increment: 1 } } });
        await expect(admit(power('start'))).rejects.toMatchObject({ code: 'intent_changed' });
        expect(await stored()).toMatchObject({ desired: 'delete' });
    });

    describe('someone who may only use the computer', () => {
        const opaque = (row: { id: string }, extra: object = {}) => db.managedMachine.update({ where: { id: row.id }, data: {
            presetId: `preset-${row.id}`, presetRevision: 1, desired: 'stop', bootstrapCredentialRef: { kind: 'shared_resource', resourceId: 'private-key' },
            launch: storeOpaquePresetLaunch({ contentEncryptionMode: 'plain', recipients: [], content: { t: 'plain', v: { v: 1, name: 'Cloud' } } }), ...extra } });
        const controls = (managedId: string, expectedRevision: number) => {
            const power = (intent: 'start' | 'resume' | 'stop' | 'suspend', when: 'now' | 'after-idle' = 'now') => ({ action: 'machines.managed.power.set' as const,
                input: when === 'now' ? { homeId, managedId, when, intent, expectedRevision } : { homeId, managedId, when, intent, afterMs: 0 } });
            return { start: power('start'), others: [power('stop'), power('suspend'), power('start', 'after-idle'),
                { action: 'machines.managed.resize' as const, input: { homeId, managedId, size: { cpuCores: 2 } } },
                { action: 'machines.managed.retention.update' as const, input: { homeId, managedId, expectedIntentRevision: expectedRevision,
                    retention: { kind: 'until-delete' as const }, wakeOnAcceptedMessage: true } },
                { action: 'machines.managed.delete' as const, input: { homeId, managedId, when: 'now' as const, intent: 'delete' as const,
                    expectedRevision, reviewedDependencies: true as const } }] };
        };
        type ControlInput = Parameters<typeof admitManagedControl>[0]['input'];
        const request = (control: { action: string; input: object }) => ({ ...control, requestId: randomUUID() }) as ControlInput;

        it('starts it when its owner lets messages start it, and changes nothing else', async () => {
            const test = await createRetainedGuestFixture(true);
            await opaque(test.row, { enrolledMachineId: test.guest.id, wakeOnAcceptedMessage: false });
            const { start, others } = controls(test.row.id, test.row.intentRevision);
            const admit = (actorAccountId: string, control: typeof start | typeof others[number], signed = true) => admitManagedControl({ actorAccountId,
                custodianAccountId: test.owner.id, ...(signed ? { signedController: true as const } : {}), input: request(control) });
            const stored = () => db.managedMachine.findUniqueOrThrow({ where: { id: test.row.id } });
            await expect(admit(test.other.id, start)).rejects.toMatchObject({ code: 'permission_denied' });

            await db.managedMachine.update({ where: { id: test.row.id }, data: { wakeOnAcceptedMessage: true } });
            for (const control of others) await expect(admit(test.other.id, control)).rejects.toMatchObject({ code: 'permission_denied' });
            // Without its controller's signature nobody would carry it out, and the answer holds the owner's preset.
            await expect(admit(test.other.id, start, false)).rejects.toMatchObject({ code: 'permission_denied' });
            const stranger = await db.account.create({ data: { encryptionMode: 'plain' } });
            await expect(admit(stranger.id, start)).rejects.toMatchObject({ code: 'permission_denied' });
            expect(await stored()).toMatchObject({ desired: 'stop', intentRevision: test.row.intentRevision });

            // A message doesn't take back the owner's Delete, so their Start doesn't either.
            await db.managedMachine.update({ where: { id: test.row.id }, data: { desired: 'delete' } });
            await expect(admit(test.other.id, start)).rejects.toMatchObject({ code: 'permission_denied' });
            expect(await stored()).toMatchObject({ desired: 'delete', intentRevision: test.row.intentRevision });
            await db.managedMachine.update({ where: { id: test.row.id }, data: { desired: 'stop' } });

            await admit(test.other.id, start);
            expect(await stored()).toMatchObject({ desired: 'start', intentRevision: test.row.intentRevision + 1 });
        });

        it.each([
            { who: 'the member', starts: true },
            { who: 'the member', now: 'left the Team', starts: false },
            { who: 'the member', now: 'waits for its Delete', starts: false },
            { who: 'the member', now: 'may not start it with a message', starts: false },
            { who: 'another member', starts: false },
        ])('starts one a Team preset made for a member only for that member, while they may start from the preset ($who, now=$now)', async ({ who, now, starts }) => {
            const test = await createRetainedGuestFixture(true);
            const team = await db.team.create({ data: { name: 'Harbour works' } });
            const colleague = await db.account.create({ data: { encryptionMode: 'plain' } });
            await db.teamMembership.createMany({ data: [{ teamId: team.id, accountId: test.owner.id, role: 'owner' },
                { teamId: team.id, accountId: test.other.id, role: 'member' }, { teamId: team.id, accountId: colleague.id, role: 'member' }] });
            const preset = await db.managedMachinePreset.create({ data: { id: randomUUID(), homeId, teamId: team.id, name: 'Build computer',
                launch: test.row.launch as object, controllerMachineId: test.controller!.machineId,
                controllerInstallationId: test.controller!.installationId, teamAcquireDelegated: true } });
            // Both may use the computer itself.
            await inTx(tx => setEligibleMachineAccessGrantInTx(tx, { actorAccountId: test.owner.id, machineId: test.guest.id,
                principal: { kind: 'account', accountId: colleague.id }, level: 'admin' }));
            await opaque(test.row, { enrolledMachineId: test.guest.id, presetId: preset.id, admittedInput: { enrollmentAccountId: test.other.id },
                ...(now === 'waits for its Delete' ? { desired: 'delete' } : {}),
                ...(now === 'may not start it with a message' ? { wakeOnAcceptedMessage: false } : {}) });
            if (now === 'left the Team') await db.teamMembership.deleteMany({ where: { teamId: team.id, accountId: test.other.id } });
            const { start, others } = controls(test.row.id, test.row.intentRevision);
            const admit = (control: typeof start | typeof others[number]) => admitManagedControl({ signedController: true,
                actorAccountId: who === 'the member' ? test.other.id : colleague.id, custodianAccountId: test.owner.id, input: request(control) });
            for (const control of others.filter(other => other.action !== 'machines.managed.delete')) {
                await expect(admit(control)).rejects.toMatchObject({ code: 'permission_denied' });
            }
            if (starts) await admit(start);
            else await expect(admit(start)).rejects.toMatchObject({ code: 'permission_denied' });
            expect((await db.managedMachine.findUniqueOrThrow({ where: { id: test.row.id } })).intentRevision)
                .toBe(test.row.intentRevision + (starts ? 1 : 0));
        });

        it.each([true, false])('starts one only the Home runs with no controller, without naming the owner’s key (home runs it=%s)', async homeRuns => {
            const test = await createRetainedGuestFixture(false);
            await opaque(test.row, { enrolledMachineId: test.guest.id, ...(homeRuns ? {} : { bootstrapCredentialRef: { kind: 'account_saved_secret' } }) });
            const answer = admitManagedControl({ actorAccountId: test.other.id, custodianAccountId: test.owner.id,
                input: request(controls(test.row.id, test.row.intentRevision).start) });
            if (!homeRuns) return expect(await answer.catch(error => error)).toMatchObject({ code: 'managed_power_required' });
            const admitted = ManagedAdmissionOutputV1Schema.parse(await answer);
            expect(admitted.machine).toMatchObject({ id: test.row.id, intentRevision: test.row.intentRevision + 1 });
            expect(JSON.stringify(admitted)).not.toContain('private-key');
        });
    });

    it.each(['machines.managed.power.set', 'machines.managed.delete'] as const)('admits the signed owning Account independently of controller custody for %s', async action => {
        const owner = await db.account.create({ data: { encryptionMode: 'plain' } });
        const other = await db.account.create({ data: { encryptionMode: 'plain' } });
        const host = await securityMachine(owner.id);
        await inTx(tx => setEligibleMachineAccessGrantInTx(tx, { actorAccountId: owner.id, machineId: host.id,
            principal: { kind: 'account', accountId: other.id }, level: 'admin' }));
        const row = await securityRow(owner.id);
        const requestId = randomUUID();
        const input = action === 'machines.managed.delete' ? { intent: 'delete', reviewedDependencies: true } : { intent: 'stop' };
        const app = await securityServer();
        const control = (actor: string) => app.inject({ method: 'POST', url: '/v1/machines/managed/controller/admit-control',
            headers: { ...signedHeaders(actor, host.id, action, requestId), 'x-custodian': owner.id, 'x-kind': 'account' },
            payload: { action, requestId, input: { ...input, homeId, managedId: row.id, when: 'now', expectedRevision: 0 } } });
        try {
            expect((await control(other.id)).statusCode).toBe(403);
            const response = await control(owner.id);
            if (action === 'machines.managed.power.set') {
                expect(response.statusCode, response.body).toBe(409);
                expect(response.json()).toEqual({ code: 'controller_unavailable' });
                expect(await db.managedMachine.findUniqueOrThrow({ where: { id: row.id } })).toEqual(row);
            } else {
                expect(response.statusCode, response.body).toBe(200);
                expect(response.json().machine).toMatchObject({ id: row.id, allocation: 'bound', desired: 'delete',
                    intentRevision: 1, cleanup: { disposition: 'pending' } });
                const correlation = { homeId, managedId: row.id, requestId, expectedIntentRevision: 1 };
                const settle = (actor: string, path: string, payload: InjectOptions['payload']) => app.inject({ method: 'POST',
                    url: `/v1/machines/managed/controller/${path}`, payload,
                    headers: { ...signedHeaders(actor, host.id, action, requestId), 'x-custodian': owner.id, 'x-kind': 'account' } });
                expect((await settle(other.id, 'submit-intent', correlation)).statusCode).toBe(403);
                const submitted = await settle(owner.id, 'submit-intent', correlation);
                expect(submitted.statusCode, submitted.body).toBe(200);
                expect(submitted.json()).toMatchObject({ submitted: true });
                const reported = await settle(owner.id, 'report-intent', { ...correlation, result: { kind: 'confirmed' },
                    observation: { observedAt: 1, availability: 'absent' } });
                expect(reported.statusCode, reported.body).toBe(200);
                expect(reported.json().machine).toMatchObject({ allocation: 'confirmed-absent' });
            }
        } finally { await app.close(); }
    });

    it('reattaches the custodian’s exact shared controller after clearing it', async () => {
        const owner = await db.account.create({ data: { encryptionMode: 'plain' } });
        const other = await db.account.create({ data: { encryptionMode: 'plain' } });
        const host = await securityMachine(owner.id);
        const row = await securityRow(owner.id, host);
        await inTx(tx => setEligibleMachineAccessGrantInTx(tx, { actorAccountId: owner.id, machineId: host.id,
            principal: { kind: 'account', accountId: other.id }, level: 'admin' }));
        const app = await securityServer();
        const action = 'machines.managed.controller.update';
        const update = (actor: string, expectedIntentRevision: number, controller: { machineId: string; installationId: string } | null) => {
            const requestId = randomUUID();
            return app.inject({ method: 'POST', url: '/v1/machines/managed/controller/admit-control',
                headers: { ...signedHeaders(actor, host.id, action, requestId), 'x-custodian': owner.id },
                payload: { action, requestId, input: { homeId, managedId: row.id, expectedIntentRevision, controller, reviewedPendingEffects: true } } });
        };
        try {
            const cleared = await update(owner.id, 0, null);
            expect(cleared.statusCode, cleared.body).toBe(200);
            const controller = { machineId: host.id, installationId: host.installationId! };
            expect((await update(other.id, 1, controller)).statusCode).toBe(403);
            const restored = await update(owner.id, 1, controller);
            expect(restored.statusCode, restored.body).toBe(200);
            expect(restored.json().machine).toMatchObject({ controller, intentRevision: 2 });
        } finally { await app.close(); }
    });

    it.each(['submit-intent', 'submit', 'report', 'create-bootstrap-credential'])('refuses stranger-signed %s without changing the row or creating a credential', async path => {
        const owner = await db.account.create({ data: { encryptionMode: 'plain' } });
        const stranger = await db.account.create({ data: { encryptionMode: 'plain' } });
        const host = await securityMachine(stranger.id);
        const row = await securityRow(owner.id);
        await db.managedMachine.update({ where: { id: row.id }, data: { desired: 'stop', desiredWhen: 'now',
            ...(path === 'submit-intent' ? {} : { allocation: 'may-exist', resource: getActivePrismaRuntime().DbNull }) } });
        const before = await db.managedMachine.findUniqueOrThrow({ where: { id: row.id } });
        const resourceId = randomUUID();
        const current = { homeId, managedId: row.id, expectedIntentRevision: 0, requestId: row.admittedActionRequestId };
        const payload = path === 'report' ? { ...current, result: { kind: 'bound', resource: securityResource } }
            : path === 'create-bootstrap-credential' ? { ...current, credential: { resourceId, displayName: 'Bootstrap', kind: 'other', encryptionMode: 'plain',
                storedContent: { t: 'plain', v: { v: 1, name: 'Bootstrap', kind: 'other', value: 'fixture-private-bootstrap' } } } } : current;
        const app = await securityServer();
        try {
            const response = await app.inject({ method: 'POST', url: `/v1/machines/managed/controller/${path}`, payload,
                headers: signedHeaders(stranger.id, host.id, path === 'submit-intent' ? 'machines.managed.power.set' : 'machines.managed.acquire') });
            expect(response.statusCode, response.body).toBe(403);
            expect(response.json()).toEqual({ code: 'permission_denied' });
            expect(await db.managedMachine.findUniqueOrThrow({ where: { id: row.id } })).toEqual(before);
            expect(await db.savedSecretResource.count({ where: { id: resourceId } })).toBe(0);
        } finally { await app.close(); }
    });

    it.each([[false, true], [true, true], [false, false], [true, false]])('refuses a guest controlling another row with controller present=%s, guest shared=%s', async (pairPresent, shared) => {
        const owner = await db.account.create({ data: { encryptionMode: 'plain' } });
        const recipient = await db.account.create({ data: { encryptionMode: 'plain' } });
        const guest = await securityMachine(owner.id);
        await securityRow(owner.id, undefined, guest.id);
        if (shared) await inTx(tx => setEligibleMachineAccessGrantInTx(tx, { actorAccountId: owner.id, machineId: guest.id,
            principal: { kind: 'account', accountId: recipient.id }, level: 'admin' }));
        expect(isOriginalTerminalExecutionAction('machines.managed.delete')).toBe(true);
        expect(await inTx(tx => resolveExternalActionExecutionMachineAdmissionInTx(tx, { actorAccountId: owner.id, machineId: guest.id,
            actionId: 'machines.managed.delete', callerAuthority: 'account_automation' }))).toMatchObject({ kind: 'admitted' });
        const controller = pairPresent ? await securityMachine(owner.id) : undefined;
        const row = await securityRow(owner.id, controller);
        const before = await db.managedMachine.findUniqueOrThrow({ where: { id: row.id } });
        const app = await securityServer();
        try {
            for (const action of ['machines.managed.power.set', 'machines.managed.delete', 'machines.managed.retention.update', 'machines.managed.controller.update'] as const) {
                const requestId = randomUUID();
                const input = action === 'machines.managed.power.set' ? { homeId, managedId: row.id, when: 'now', expectedRevision: 0, intent: 'stop' }
                    : action === 'machines.managed.retention.update'
                    ? { homeId, managedId: row.id, expectedIntentRevision: 0, retention: { kind: 'until-delete' }, wakeOnAcceptedMessage: false }
                    : action === 'machines.managed.delete'
                    ? { homeId, managedId: row.id, when: 'now', expectedRevision: 0, intent: 'delete', reviewedDependencies: true }
                    : { homeId, managedId: row.id, expectedIntentRevision: 0, controller: { machineId: guest.id, installationId: guest.installationId! }, reviewedPendingEffects: true };
                const response = await app.inject({ method: 'POST', url: '/v1/machines/managed/controller/admit-control',
                    headers: signedHeaders(owner.id, guest.id, action, requestId), payload: { action, requestId, input } });
                expect(response.statusCode, response.body).toBe(403);
                expect(await db.managedMachine.findUniqueOrThrow({ where: { id: row.id } })).toEqual(before);
            }
        } finally { await app.close(); }
    });

    it.each([false, true])('refuses shared own daemon at null-row %s admission', async initial => {
        const owner = await db.account.create({ data: { encryptionMode: 'plain' } });
        const recipient = await db.account.create({ data: { encryptionMode: 'plain' } });
        const daemon = await securityMachine(owner.id);
        await inTx(tx => setEligibleMachineAccessGrantInTx(tx, { actorAccountId: owner.id, machineId: daemon.id,
            principal: { kind: 'account', accountId: recipient.id }, level: 'admin' }));
        const row = await securityRow(owner.id);
        const before = await db.managedMachine.findUniqueOrThrow({ where: { id: row.id } });
        const requestId = initial ? randomUUID() : row.admittedActionRequestId;
        const payload = initial ? { requestId, requestEnvelopeDigest: 'a'.repeat(43), continuationPresent: false, input: {
            enrollmentIdentity: { kind: 'existingUser', role: 'adopted' }, selection: { kind: 'one-off', homeId, launch: securityLaunch,
                retention: securityFacts.retention, wakeOnAcceptedMessage: true }, reviewedFacts: securityFacts } }
            : { homeId, managedId: row.id, expectedIntentRevision: 0, requestId };
        const app = await securityServer();
        try {
            const response = await app.inject({ method: 'POST', url: `/v1/machines/managed/controller/${initial ? 'admit' : 'current'}`,
                headers: signedHeaders(owner.id, daemon.id, 'machines.managed.acquire', requestId), payload });
            expect(response.statusCode, response.body).toBe(403);
            expect(await db.managedMachine.findUniqueOrThrow({ where: { id: row.id } })).toEqual(before);
            expect(await db.managedMachine.count({ where: { custodianAccountId: owner.id } })).toBe(1);
        } finally { await app.close(); }
    });

    it.each(['daemon', 'guest'] as const)('retains signed %s access to its own null row', async executor => {
        const owner = await db.account.create({ data: { encryptionMode: 'plain' } });
        const host = await securityMachine(owner.id);
        const row = await securityRow(owner.id, undefined, executor === 'guest' ? host.id : undefined);
        const app = await securityServer();
        try {
            const response = await app.inject({ method: 'POST', url: '/v1/machines/managed/controller/current',
                headers: signedHeaders(owner.id, host.id, 'machines.managed.acquire'),
                payload: { homeId, managedId: row.id, expectedIntentRevision: 0, requestId: row.admittedActionRequestId } });
            expect(response.statusCode, response.body).toBe(200);
            expect(response.json().machine.id).toBe(row.id);
        } finally { await app.close(); }
    });

    it('retains signed unshared own-daemon initial acquire admission', async () => {
        const owner = await db.account.create({ data: { encryptionMode: 'plain' } });
        const daemon = await securityMachine(owner.id);
        const requestId = randomUUID();
        const app = await securityServer();
        try {
            const response = await app.inject({ method: 'POST', url: '/v1/machines/managed/controller/admit',
                headers: signedHeaders(owner.id, daemon.id, 'machines.managed.acquire', requestId), payload: {
                    requestId, requestEnvelopeDigest: 'a'.repeat(43), continuationPresent: false, input: {
                        enrollmentIdentity: { kind: 'existingUser', role: 'adopted' }, selection: { kind: 'one-off', homeId, launch: securityLaunch,
                            retention: securityFacts.retention, wakeOnAcceptedMessage: true }, reviewedFacts: securityFacts } } });
            expect(response.statusCode, response.body).toBe(200);
            expect(response.json().machine).toMatchObject({ custodianAccountId: owner.id, allocation: 'unsubmitted' });
            const conflict = await app.inject({ method: 'POST', url: '/v1/machines/managed/controller/admit',
                headers: signedHeaders(owner.id, daemon.id, 'machines.managed.acquire', requestId), payload: {
                    requestId: randomUUID(), requestEnvelopeDigest: 'a'.repeat(43), continuationPresent: false, input: {
                        enrollmentIdentity: { kind: 'existingUser', role: 'adopted' }, selection: { kind: 'one-off', homeId, launch: securityLaunch,
                            retention: securityFacts.retention, wakeOnAcceptedMessage: true }, reviewedFacts: securityFacts } } });
            expect(conflict.statusCode, conflict.body).toBe(409);
            expect(conflict.json()).toMatchObject({ code: 'request_conflict' });
            expect(await db.managedMachine.count({ where: { custodianAccountId: owner.id } })).toBe(1);
        } finally { await app.close(); }
    });

    it.each([false, true])('retains a new unshared own daemon as Move destination, current controller present=%s', async pairPresent => {
        const owner = await db.account.create({ data: { encryptionMode: 'plain' } });
        const current = pairPresent ? await securityMachine(owner.id) : undefined;
        const destination = await securityMachine(owner.id);
        const row = await securityRow(owner.id, current);
        const requestId = randomUUID();
        const app = await securityServer();
        try {
            const response = await app.inject({ method: 'POST', url: '/v1/machines/managed/controller/admit-control',
                headers: signedHeaders(owner.id, destination.id, 'machines.managed.controller.update', requestId), payload: {
                    action: 'machines.managed.controller.update', requestId, input: { homeId, managedId: row.id,
                        expectedIntentRevision: 0, controller: { machineId: destination.id, installationId: destination.installationId! }, reviewedPendingEffects: true } } });
            expect(response.statusCode, response.body).toBe(200);
            expect(await db.managedMachine.findUniqueOrThrow({ where: { id: row.id } }))
                .toMatchObject({ controllerMachineId: destination.id, controllerInstallationId: destination.installationId });
        } finally { await app.close(); }
    });

    it.each([false, true].flatMap(pairPresent => [
        { suffix: 'cancel', positive: 'account', pairPresent },
        { suffix: 'cancel', positive: 'signed', pairPresent },
        { suffix: 'setup.skip', positive: 'account', pairPresent },
        { suffix: 'setup.skip', positive: 'signed', pairPresent },
    ] as const))(
        'requires present-user or signed custody for $suffix and retains $positive access with controller present=$pairPresent', async ({ suffix, positive, pairPresent }) => {
        const owner = await db.account.create({ data: { encryptionMode: 'plain' } });
        const guest = await securityMachine(owner.id);
        const controller = pairPresent ? await securityMachine(owner.id) : undefined;
        const row = await securityRow(owner.id, controller, suffix === 'setup.skip' ? guest.id : undefined);
        await db.managedMachine.update({ where: { id: row.id }, data: suffix === 'cancel'
            ? { allocation: 'may-exist', resource: getActivePrismaRuntime().DbNull }
            : { creationState: 'active', presetId: randomUUID(), presetRevision: 0, machineSetup: { setup: {}, state: 'pending' } } });
        const before = await db.managedMachine.findUniqueOrThrow({ where: { id: row.id } });
        const payload = { homeId, managedId: row.id, expectedIntentRevision: 0 };
        const app = await securityServer();
        try {
            const denied = [{ 'x-user': owner.id }, { 'x-user': owner.id, 'x-kind': 'account', 'x-legacy': 'true' },
                ...(pairPresent ? [signedHeaders(owner.id, guest.id, `machines.managed.${suffix}`)] : [])];
            for (const headers of denied) {
                const response = await app.inject({ method: 'POST', url: managedMachineActionEndpointPathV1(`machines.managed.${suffix}`), payload, headers });
                expect(response.statusCode, response.body).toBe(403);
                expect(await db.managedMachine.findUniqueOrThrow({ where: { id: row.id } })).toEqual(before);
            }
            const response = await app.inject({ method: 'POST', url: managedMachineActionEndpointPathV1(`machines.managed.${suffix}`), payload,
                headers: positive === 'account' ? { 'x-user': owner.id, 'x-kind': 'account' }
                    : signedHeaders(owner.id, controller?.id ?? guest.id, `machines.managed.${suffix}`) });
            expect(response.statusCode, response.body).toBe(200);
        } finally { await app.close(); }
    });

    it('refuses a legacy present-user token at Account acquire admission', async () => {
        const owner = await db.account.create({ data: { encryptionMode: 'plain' } });
        const app = await securityServer();
        try {
            const response = await app.inject({ method: 'POST', url: '/v1/machines/managed/controller/admit',
                headers: { 'x-user': owner.id, 'x-kind': 'account', 'x-legacy': 'true' }, payload: {
                    requestId: randomUUID(), requestEnvelopeDigest: 'a'.repeat(43), continuationPresent: false, input: {
                        enrollmentIdentity: { kind: 'existingUser', role: 'adopted' }, selection: { kind: 'one-off', homeId, launch: securityLaunch,
                            retention: securityFacts.retention, wakeOnAcceptedMessage: true }, reviewedFacts: securityFacts } } });
            expect(response.statusCode, response.body).toBe(403);
            expect(await db.managedMachine.count({ where: { custodianAccountId: owner.id } })).toBe(0);
        } finally { await app.close(); }
    });

    it('saves an Account launch preset without installed Machines and keeps it private to its owner', async () => {
        const owner = await db.account.create({ data: { encryptionMode: 'plain' } });
        const other = await db.account.create({ data: { encryptionMode: 'plain' } });
        const id = randomUUID();
        const sealed = sealManagedMachinePresetContentV1({ presetId: id, mode: 'plain', content: { v: 1, name: 'Cloud preset',
            launch: { provider: { pluginId: 'fixture.portable', localId: 'cloud' }, schemaVersion: 1, name: 'Cloud', choices: {} } } });
        const input = { id, homeId, owner: { kind: 'account' as const, accountId: owner.id }, contentEncryptionMode: 'plain' as const,
            ...sealed, recipients: [...sealed.recipients] };
        const saved = await createMachinePreset({ accountId: owner.id, input });
        expect(saved).toMatchObject({ kind: 'saved', preset: input });
        expect(await getMachinePreset({ accountId: owner.id, input: { homeId, id: input.id } })).toMatchObject({ kind: 'found', preset: { id: input.id } });
        expect(await getMachinePreset({ accountId: other.id, input: { homeId, id: input.id } })).toMatchObject({ kind: 'refused', code: 'preset_not_found' });
        expect(await db.machine.count({ where: { accountId: owner.id } })).toBe(0);
    });

    it('resolves opaque portable setup only for its preset owner, including on a shared target', async () => {
        const owner = await db.account.create({ data: { encryptionMode: 'plain' } });
        const other = await db.account.create({ data: { encryptionMode: 'plain' } });
        const metadata = encodePlainMachineStoredContent({ host: 'guest', platform: 'linux', happyCliVersion: 'test', homeDir: '/home/guest', happyHomeDir: '/home/guest/.happier' });
        const dataEncryptionKey = decodeBase64(MACHINE_PLAIN_DATA_KEY_MARKER, 'base64');
        const guest = await db.machine.create({ data: { id: randomUUID(), accountId: owner.id, installationId: randomUUID(), metadata, dataEncryptionKey } });
        const shared = await db.machine.create({ data: { id: randomUUID(), accountId: other.id, installationId: randomUUID(), metadata, dataEncryptionKey } });
        await inTx(tx => setEligibleMachineAccessGrantInTx(tx, { actorAccountId: other.id, machineId: shared.id,
            principal: { kind: 'account', accountId: owner.id }, level: 'admin' }));
        expect(await inTx(tx => resolveEffectiveMachineRoleInTx(tx, { actorAccountId: owner.id, machineId: shared.id }))).toBe('manage');
        const setup = { secretRefs: { v: 1 as const, bindings: { TOKEN: { ref: 'personal-token' } } } };
        const presetId = randomUUID();
        const sealed = sealManagedMachinePresetContentV1({ presetId, mode: 'plain', content: { v: 1, name: 'Portable private setup', setup } });
        const saved = await createMachinePreset({ accountId: owner.id, input: { id: presetId, homeId,
            owner: { kind: 'account', accountId: owner.id }, contentEncryptionMode: 'plain', ...sealed, recipients: [...sealed.recipients] } });
        if (saved.kind !== 'saved') throw new Error('Expected the owner setup preset to save');
        const sources = [{ kind: 'accountPresetOpaque' as const, presetId, presetRevision: saved.preset.revision, contentEncryptionMode: 'plain' as const },
            { kind: 'direct' as const, setup: {} }];
        expect(await resolveMachineSetup({ actorAccountId: owner.id, custodianAccountId: owner.id, input: { homeId, machineId: guest.id, sources } }))
            .toMatchObject({ sources: [{ ...sources[0], presetContent: { content: sealed.content, recipientEnvelope: null } }, sources[1]] });
        expect(await resolveMachineSetup({ actorAccountId: owner.id, custodianAccountId: other.id,
            input: { homeId, machineId: shared.id, sources } }))
            .toMatchObject({ sources: [{ ...sources[0], presetContent: { content: sealed.content, recipientEnvelope: null } }, sources[1]] });
        await expect(resolveMachineSetup({ actorAccountId: other.id, custodianAccountId: other.id,
            input: { homeId, machineId: shared.id, sources } })).rejects.toMatchObject({ code: 'preset_not_found' });
    });
});
