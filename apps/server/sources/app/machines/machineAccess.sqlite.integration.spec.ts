import { readCurrentAccountResourceRecipientsInTx } from '@/app/encryption/accountContentKeyAdmission';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import type { Socket } from 'socket.io';
import tweetnacl from 'tweetnacl';
import { encodeBase64 } from 'privacy-kit';
import { MACHINE_PLAIN_DATA_KEY_MARKER, computeContentPublicKeyFingerprint, sealEncryptedDataKeyEnvelopeV1, encodePlainMachineStoredContent } from '@happier-dev/protocol';
import { db } from '@/storage/db';
import { inTx } from '@/storage/inTx';
import { resolveSessionAccessForOperation } from '@/app/session/access/sessionAccess';
import { createLightSqliteHarness, type LightSqliteHarness } from '@/testkit/lightSqliteHarness';
import { createSignedAccountContentBinding } from '@/testkit/accountEncryption';
import { makeShareEligibleForTest } from '@/testkit/shareEligibility.testkit';
import { captureSqliteTransactionModes, observeSqliteRequests } from '@/testkit/observeSqliteRequests';
import { observePrismaReads } from '@/testkit/observePrismaReads';
import { computeMachineOwnerEnvelopeFingerprintV1 } from '@happier-dev/protocol/machines/machineOwnerEnvelopeFingerprintV1';
import * as access from './machineAccess';
import { resourceTeamShareScopeV1 } from '@happier-dev/protocol/teams/resourceGrantAccessV1';
import { applyMachineReplacement } from './applyMachineReplacement';
import { validateMachineReplacement } from './validateMachineReplacement';
import { ACTION_OPERATION_RPC_METHODS_V1, ACTION_OPERATION_RPC_METHODS_V2 } from '@happier-dev/protocol/actions/operations/v1';
import { RPC_METHODS, SESSION_RPC_METHODS } from '@happier-dev/protocol/rpc';
import { RPC_ERROR_CODES } from '@happier-dev/protocol/rpcErrors';
import { DaemonPluginStructuredMessageActionExecuteRequestSchema, readStructuredMessageActionRoutingV1 } from '@happier-dev/protocol/plugins/actions/daemonInvocationV1';
import { SOCKET_RPC_EVENTS, SessionActionRpcOriginV1Schema, SocketRpcMachineAdmissionContextV1Schema } from '@happier-dev/protocol/socketRpc';
import { rpcHandler } from '@/app/api/socket/rpcHandler';
import { createAuthenticatedFakeSocket, createSocketRoomDiscoveryHarness, getSocketHandler } from '@/app/api/testkit/socketHarness';
import { evaluateAccountStoredContentCompatibility } from '@/app/clientCompatibility/accountStoredContentCompatibility';
import { CURRENT_ACCOUNT_STORED_CONTENT_COMPATIBILITY_DECLARATION } from '@happier-dev/protocol/clientCompatibility/accountStoredContentCompatibilityV1';
import { signMachineInstallationProof } from '@happier-dev/protocol/machines/identity/installationIdentity';
import { registerPeerMediationGrantRoutes } from '@/app/api/routes/machines/peer/mediation/registerPeerMediationGrantRoutes';
import { registerMachineAdmissionRoutes } from '@/app/api/routes/machines/registerMachineAdmissionRoutes';
import { createRouteTestBuilder } from '@/app/api/testkit/routeTestBuilder';
import type { Fastify } from '@/app/api/types';
import { getOrCreateServerIdentityId } from '@/app/serverIdentity/serverIdentity';
import { FEATURE_ENV_KEYS } from '@/app/features/catalog/featureEnvSchema';
import { NpmRegistryProfileActionOutputSchemasV1 } from '@happier-dev/protocol/actions/npmRegistryProfileActionFamily';
import type { JsonValue } from '@happier-dev/protocol/json/strictJsonValue';
import { projectExternalActionMachineAdmissionRefusalCause, resolveExternalActionExecutionMachineAdmissionInTx } from '@/app/auth/externalActionExecutionAuthorization';
import { ANALYTICS_VIEW_ACTION_IDS, ANALYTICS_VIEWS_PLUGIN_ID } from '@happier-dev/protocol/artifacts/artifactActionIdsV1';
import { storedPlainPrivateLabel } from '@/testkit/privateLabelFixture';
import { AGENT_MODELS_LIST_ACTION_ID_V1, SESSION_MESSAGE_SEND_ACTION_ID_V1, WORKFLOW_RUN_START_ACTION_ID_V1 } from '@happier-dev/protocol/actions/actionIds';
import { SESSION_LIFECYCLE_ACTION_SPECS } from '@happier-dev/protocol/actions/actionSpecs';
import { DATABASE_ACCESS_READ_ACTION_ID_V1, DATABASE_ACTIVITY_CANCEL_ACTION_ID_V1, DATABASE_CELL_READ_ACTION_ID_V1,
    DATABASE_DESCRIBE_ACTION_ID_V1, DATABASE_EDITS_APPLY_ACTION_ID_V1, DATABASE_INSIGHTS_FINDINGS_LIST_ACTION_ID_V1,
    DATABASE_TARGETS_CONNECT_ACTION_ID_V1, DATABASE_TARGETS_FORGET_ACTION_ID_V1,
    DATABASE_INSIGHTS_FINDINGS_READ_ACTION_ID_V1, DATABASE_INSIGHTS_SOURCES_READ_ACTION_ID_V1, DATABASE_RELATIONS_LIST_ACTION_ID_V1,
    DATABASE_ROWS_READ_ACTION_ID_V1, DATABASE_SCHEMAS_LIST_ACTION_ID_V1, DATABASE_STATEMENT_EXPLAIN_ACTION_ID_V1,
    DATABASE_STATEMENT_RUN_ACTION_ID_V1, DATABASE_STATS_ENABLE_ACTION_ID_V1, DATABASE_STATS_READ_ACTION_ID_V1,
    DATABASE_STRUCTURE_READ_ACTION_ID_V1, DATABASE_TARGETS_LIST_ACTION_ID_V1 } from '@happier-dev/protocol/actions/actionIdsDatabaseV1';
import { parseQualifiedPluginActionId } from '@happier-dev/protocol/plugins/actions/qualifiedActionId';
import { DATABASE_CAPTURE_CLEAR_ACTION_ID_V1, DATABASE_CAPTURE_CONFIGURE_ACTION_ID_V1, DATABASE_CAPTURE_ENDPOINTS_LIST_ACTION_ID_V1,
    DATABASE_CAPTURE_LOGS_LIST_ACTION_ID_V1, DATABASE_CAPTURE_QUERIES_LIST_ACTION_ID_V1, DATABASE_CAPTURE_QUERY_GET_ACTION_ID_V1,
    DATABASE_CAPTURE_STATUS_ACTION_ID_V1, DATABASE_CAPTURE_TRACE_GET_ACTION_ID_V1, DATABASE_CAPTURE_TRACES_LIST_ACTION_ID_V1 } from '@happier-dev/protocol/actions/actionIdsDatabaseV1';
import { MANAGED_ACQUIRE_ACTION_ID_V1 } from '@happier-dev/protocol/machines/managed/actionIdsV1';
import { PROJECT_DEFINITION_ACTION_IDS, PROJECT_DEFINITION_ACTION_RPC_METHODS_V1 } from '@happier-dev/protocol/actions/projectDefinitionActionIdsV1';
import { DEPLOYMENT_ACTION_IDS_V1, DEPLOYMENT_DATA_SIZE_ACTION_ID_V1, isStoredDeploymentExecutionActionIdV1 } from '@happier-dev/protocol/deployments/deploymentActionIdsV1';

import { createRotatedE2eeAccount } from '@/testkit/rotatedAccount';
import { loadXWingDraft11 } from '@happier-dev/protocol/crypto/xWingDraft11';
import { decodeBase64 } from '@happier-dev/protocol/crypto/base64';
import { openEncryptedDataKeyEnvelopeV1 } from '@happier-dev/protocol/crypto/encryptedDataKeyEnvelopeV1';
import { resolveVerifiedResourceRecipientV1, sealAccountRecipientDataKey } from '@happier-dev/protocol/teams/resourceRecipientKeyPreparationV1';
import type { ResourceRecipientCensusRowV1 } from '@happier-dev/protocol/teams/resourceGrantAccessV1';


const capabilitiesUnconfirmed = { kind: 'denied', code: 'machine_unavailable', diagnostic: {
    reason: 'machine_operation_capability_unconfirmed', requiredFact: 'machine_operation_capability', remedy: 'reconnect_machine',
} };

describe('Machine current access (real SQLite)', () => {
    let harness: LightSqliteHarness;
    beforeAll(async () => { harness = await createLightSqliteHarness({ tempDirPrefix: 'happier-machine-access-', initAuth: false }); }, 180_000);
    afterAll(async () => { if (harness) await harness.close(); });
    async function account(mode: 'plain' | 'e2ee' = 'plain') {
        const keys = tweetnacl.box.keyPair();
        const row = await db.account.create({ data: { encryptionMode: mode, ...(mode === 'e2ee' ? createSignedAccountContentBinding(keys.publicKey) : {}) } });
        return { ...row, keys };
    }
    async function fixture(mode: 'plain' | 'e2ee' = 'plain') {
        const owner = await account(mode);
        const key = tweetnacl.randomBytes(32);
        const envelope = mode === 'plain' ? null : new Uint8Array(sealEncryptedDataKeyEnvelopeV1({ purpose: 'machine', suite: 'legacy', dataKey: key, recipientPublicKey: owner.keys.publicKey, randomBytes: tweetnacl.randomBytes }));
        const machine = await db.machine.create({ data: { id: crypto.randomUUID(), accountId: owner.id,
            metadata: mode === 'plain' ? encodePlainMachineStoredContent({ host: 'host', platform: 'linux', happyCliVersion: 'test', homeDir: '/home/test', happyHomeDir: '/home/test/.happier' }) : 'metadata',
            daemonState: mode === 'plain' ? encodePlainMachineStoredContent({ status: 'running' }) : 'state', installationId: 'install', active: false,
            operationProtocolCapabilities: { requesterExecutionIsolation: { protocolVersions: [1] } }, operationProtocolCapabilitiesRevision: 1,
            dataEncryptionKey: mode === 'plain' ? new Uint8Array(Buffer.from(MACHINE_PLAIN_DATA_KEY_MARKER, 'base64')) : envelope } });
        return { owner, machine, key };
    }
    async function sealCurrentRecipientEnvelope(recipientId: string, key: Uint8Array) {
        const current = (await inTx(tx => readCurrentAccountResourceRecipientsInTx(tx, [recipientId]))).get(recipientId);
        if (!current) throw new Error('Expected the signed current recipient');
        return sealAccountRecipientDataKey({ purpose: 'machine', dataKey: key,
            recipient: { kind: 'other', recipient: current.recipient }, randomBytes: tweetnacl.randomBytes });
    }
    const grant = async (actorAccountId: string, machineId: string, accountId: string, level: 'view' | 'admin' = 'view') => {
        await makeShareEligibleForTest(actorAccountId, accountId);
        return inTx(tx => access.setMachineAccessGrantInTx(tx, { actorAccountId, machineId, principal: { kind: 'account', accountId }, level }));
    };

    it('stamps the owner share facts only for a guest of a computer that says it reads them', async () => {
        const { owner, machine, key } = await fixture('e2ee');
        const guest = await account('e2ee');
        await grant(owner.id, machine.id, guest.id);
        const team = await db.team.create({ data: { name: 'Share readers' } });
        await db.teamMembership.createMany({ data: [owner.id, guest.id].map(accountId => ({ teamId: team.id, accountId, role: 'member' })) });
        expect(await inTx(tx => access.setMachineAccessGrantInTx(tx, { actorAccountId: owner.id, machineId: machine.id,
            principal: { kind: 'team', teamId: team.id }, level: 'view' }))).toMatchObject({ kind: 'saved' });
        await db.machineKeyEnvelope.create({ data: { machineId: machine.id, recipientAccountId: guest.id,
            encryptedDataKey: new Uint8Array(sealEncryptedDataKeyEnvelopeV1({ purpose: 'machine', suite: 'legacy',
                dataKey: key, recipientPublicKey: guest.keys.publicKey, randomBytes: tweetnacl.randomBytes })),
            machineOwnerEnvelopeFingerprint: computeMachineOwnerEnvelopeFingerprintV1(machine.dataEncryptionKey!),
            recipientContentPublicKeyFingerprint: computeContentPublicKeyFingerprint(guest.keys.publicKey) } });
        const admit = async (actorAccountId: string) => {
            const admission = await access.resolveMachineAdmission({ actorAccountId, machineId: machine.id });
            expect(admission).toMatchObject({ kind: 'admitted' });
            return admission;
        };
        // A computer on an earlier 0.3 build refuses a stamp with a field it doesn't know, from its own owner too.
        for (const accountId of [owner.id, guest.id]) {
            const admission = await admit(accountId);
            expect(admission).not.toHaveProperty('metadataVersion');
            expect(admission).not.toHaveProperty('admittedTeamIds');
        }
        await db.machine.update({ where: { id: machine.id }, data: { operationProtocolCapabilities: {
            requesterExecutionIsolation: { protocolVersions: [1] }, ownerShareAdmission: { protocolVersions: [1] } } } });
        expect(await admit(guest.id)).toMatchObject({ metadataVersion: machine.metadataVersion, admittedTeamIds: [team.id] });
        // The owner's own stamp can reach another of their computers, and nothing reads these facts for the owner.
        const own = await admit(owner.id);
        expect(own).not.toHaveProperty('metadataVersion');
        expect(own).not.toHaveProperty('admittedTeamIds');
    });

    it('refuses enrolled PQ requester custody through Actions and raw RPC before forwarding while preserving predecessor E2EE grants', async () => {
        const { owner, machine, key } = await fixture('e2ee');
        const requester = await account('e2ee');
        await grant(owner.id, machine.id, requester.id);
        // The current writer requires PQ OTHER envelopes; this retained LEGACY
        // tuple is the predecessor storage shape whose read admission must survive.
        await db.machineKeyEnvelope.create({ data: { machineId: machine.id, recipientAccountId: requester.id,
            encryptedDataKey: new Uint8Array(sealEncryptedDataKeyEnvelopeV1({ purpose: 'machine', suite: 'legacy',
                dataKey: key, recipientPublicKey: requester.keys.publicKey, randomBytes: tweetnacl.randomBytes })),
            machineOwnerEnvelopeFingerprint: computeMachineOwnerEnvelopeFingerprintV1(machine.dataEncryptionKey!),
            recipientContentPublicKeyFingerprint: computeContentPublicKeyFingerprint(requester.keys.publicKey) } });
        const own = await db.machine.create({ data: { id: crypto.randomUUID(), accountId: requester.id,
            installationId: 'own-install', metadata: 'encrypted', daemonState: 'encrypted',
            dataEncryptionKey: new Uint8Array(sealEncryptedDataKeyEnvelopeV1({ purpose: 'machine', suite: 'legacy',
                dataKey: tweetnacl.randomBytes(32), recipientPublicKey: requester.keys.publicKey, randomBytes: tweetnacl.randomBytes })) } });
        const custodyActions = ['session.spawn_new', 'session.handoff', 'template.instantiate', 'execution.run.start', 'workflow.run.start', 'review.start'];
        for (const actionId of custodyActions) {
            const denied = await access.resolveMachineAdmission({ actorAccountId: requester.id, machineId: machine.id, actionId });
            expect(denied, actionId).toEqual({ kind: 'denied', code: 'pq_account_foreign_machine', accountUpgradeRequired: true });
            if (denied.kind !== 'denied') throw new Error('Expected refusal');
            expect(projectExternalActionMachineAdmissionRefusalCause(denied)).toMatchObject({
                errorCode: 'pq_account_foreign_machine', nativeErrorReason: 'account_upgrade_required' });
            expect(await access.resolveMachineAdmission({ actorAccountId: requester.id, machineId: own.id, actionId }), actionId)
                .toMatchObject({ kind: 'admitted' });
        }
        for (const [accountId, kind] of [[requester.id, 'denied'], [owner.id, 'admitted']] as const) {
            expect(await inTx(tx => access.resolveMachineAdmissionInTx(tx, { actorAccountId: accountId, machineId: machine.id,
                actionId: 'session.spawn_new', requesterStart: { kind: 'session', signIn: 'terminal' } }))).toMatchObject({ kind });
        }
        const rpcMethods = [RPC_METHODS.SPAWN_HAPPY_SESSION, RPC_METHODS.SPAWN_HAPPY_SESSION_PROVIDER_SAFE,
            RPC_METHODS.SESSION_SPAWN_NEW, 'session.spawn_new', RPC_METHODS.DAEMON_SESSION_HANDOFF_PREPARE_TARGET_V3,
            RPC_METHODS.DAEMON_SESSION_HANDOFF_CAPABILITY_V3_GET,
            RPC_METHODS.DAEMON_SESSION_HANDOFF_EXISTING_STATE_CHECK_V3, RPC_METHODS.DAEMON_SESSION_HANDOFF_WORKSPACE_CAPTURE_V3,
            RPC_METHODS.DAEMON_WORKFLOW_REQUESTER_CUSTODY, SESSION_RPC_METHODS.EXECUTION_RUN_START];
        await db.machine.update({ where: { id: machine.id }, data: { active: true } });
        const accountStoredContentCompatibility = evaluateAccountStoredContentCompatibility({ status: 'valid',
            declaration: CURRENT_ACCOUNT_STORED_CONTENT_COMPATIBILITY_DECLARATION });
        const emitWithAck = vi.fn(async () => ({ status: 'source-result' }));
        const target = { id: 'custody-daemon',
            data: { clientType: 'machine-scoped', machineId: machine.id, verifiedMachineInstallationId: 'install', accountStoredContentCompatibility },
            timeout: () => ({ emitWithAck }) };
        const io = createSocketRoomDiscoveryHarness(async room => room === target.id
            || rpcMethods.some(method => room === `rpc:${owner.id}:${machine.id}:${method}`) ? [target] : []);
        const call = async (rpcMethod: string) => {
            const socket = createAuthenticatedFakeSocket({ data: { accountStoredContentCompatibility } });
            rpcHandler(requester.id, socket as unknown as Socket, { io });
            const reply = vi.fn();
            await getSocketHandler(socket, SOCKET_RPC_EVENTS.CALL)({ method: `${machine.id}:${rpcMethod}`, params: {} }, reply);
            return reply;
        };
        expect(await call(RPC_METHODS.DAEMON_WORKFLOW_REQUESTER_CUSTODY)).toHaveBeenCalledWith(expect.objectContaining({ ok: false,
            errorCode: RPC_ERROR_CODES.FORBIDDEN, effectAttempted: false,
            failureCause: expect.objectContaining({ errorCode: 'pq_account_foreign_machine' }) }));
        emitWithAck.mockClear();
        await createRotatedE2eeAccount({ existingAccountId: requester.id, seed: 103, beforeRotation: async () => {
            for (const actionId of custodyActions) {
                expect(await access.resolveMachineAdmission({ actorAccountId: requester.id, machineId: own.id, actionId }), actionId)
                    .toMatchObject({ kind: 'admitted' });
                const denied = await access.resolveMachineAdmission({ actorAccountId: requester.id, machineId: machine.id, actionId });
                expect(denied, actionId).toEqual({ kind: 'denied', code: 'pq_account_foreign_machine' });
                if (denied.kind !== 'denied') throw new Error('Expected refusal');
                expect(projectExternalActionMachineAdmissionRefusalCause(denied)).toEqual({
                    phase: 'execution_authorization', errorClass: 'Error', httpStatus: null, errorCode: 'pq_account_foreign_machine',
                });
            }
            // Keeping a schedule there brings no Account key, so only the computer's own key for this guest is still missing.
            expect(await access.resolveMachineAdmission({ actorAccountId: requester.id, machineId: machine.id,
                rpcMethod: RPC_METHODS.DAEMON_WORKFLOW_REQUESTER_CUSTODY })).toEqual({ kind: 'denied', code: 'recipient_key_pending' });
            for (const rpcMethod of rpcMethods.filter(method => method !== RPC_METHODS.DAEMON_WORKFLOW_REQUESTER_CUSTODY)) {
                expect(await access.resolveMachineAdmission({ actorAccountId: requester.id, machineId: machine.id, rpcMethod }), rpcMethod)
                    .toEqual({ kind: 'denied', code: 'pq_account_foreign_machine' });
                const reply = await call(rpcMethod);
                if (rpcMethod === 'session.spawn_new') {
                    // This Action ID is not a registered raw socket method.
                    expect(reply).toHaveBeenCalledWith(expect.objectContaining({ ok: false,
                        errorCode: RPC_ERROR_CODES.METHOD_NOT_AVAILABLE }));
                } else expect(reply, rpcMethod).toHaveBeenCalledWith(expect.objectContaining({ ok: false,
                    errorCode: RPC_ERROR_CODES.FORBIDDEN, effectAttempted: false,
                    failureCause: expect.objectContaining({ errorCode: 'pq_account_foreign_machine' }) }));
            }
            expect(emitWithAck).not.toHaveBeenCalled();
            expect(await access.resolveMachineAdmission({ actorAccountId: requester.id, machineId: machine.id,
                requiredRole: 'use', operationRpcMethod: RPC_METHODS.SPAWN_HAPPY_SESSION }))
                .toEqual({ kind: 'denied', code: 'pq_account_foreign_machine' });
            expect(await access.resolveMachineAdmission({ actorAccountId: requester.id, machineId: machine.id,
                actionId: 'execution.run.list', operationRpcMethod: SESSION_RPC_METHODS.EXECUTION_RUN_START }))
                .toEqual({ kind: 'denied', code: 'pq_account_foreign_machine' });
            expect(await inTx(tx => access.resolveMachineAdmissionInTx(tx, { actorAccountId: requester.id,
                machineId: machine.id, purpose: 'workflow' })))
                .toEqual({ kind: 'denied', code: 'pq_account_foreign_machine' });
        } });
    });

    it('lets a handoff ask an encrypted Account’s own computer, and a plain Account’s shared one, whether they can take it', async () => {
        const rpcMethod = RPC_METHODS.DAEMON_SESSION_HANDOFF_CAPABILITY_V3_GET;
        const encrypted = await fixture('e2ee');
        await db.machine.update({ where: { id: encrypted.machine.id }, data: { active: true } });
        const asksOwn = () => access.resolveMachineAdmission({ actorAccountId: encrypted.owner.id, machineId: encrypted.machine.id, rpcMethod });
        expect(await asksOwn()).toMatchObject({ kind: 'admitted', custodianAccountId: encrypted.owner.id });
        await createRotatedE2eeAccount({ existingAccountId: encrypted.owner.id, seed: 106, beforeRotation: async () => {
            expect(await asksOwn()).toMatchObject({ kind: 'admitted', custodianAccountId: encrypted.owner.id });
        } });
        const plain = await fixture();
        await db.machine.update({ where: { id: plain.machine.id }, data: { active: true } });
        const guest = await account();
        await grant(plain.owner.id, plain.machine.id, guest.id);
        expect(await access.resolveMachineAdmission({ actorAccountId: guest.id, machineId: plain.machine.id, rpcMethod }))
            .toMatchObject({ kind: 'admitted', role: 'use', custodianAccountId: plain.owner.id });
    });

    it('refuses PQ Session custody reached through Team grants', async () => {
        const { owner, machine } = await fixture();
        const requester = await createRotatedE2eeAccount({ seed: 104 });
        const team = await db.team.create({ data: { name: 'PQ custody Team' } });
        await db.teamMembership.createMany({ data: [owner.id, requester.accountId].map(accountId => ({
            teamId: team.id, accountId, role: 'member',
        })) });
        expect(await inTx(tx => access.setMachineAccessGrantInTx(tx, { actorAccountId: owner.id, machineId: machine.id,
            principal: { kind: 'team', teamId: team.id }, level: 'view', accessClass: 'full' })))
            .toMatchObject({ kind: 'saved' });
        expect(await access.resolveMachineAdmission({ actorAccountId: requester.accountId, machineId: machine.id,
            actionId: 'session.spawn_new' })).toEqual({ kind: 'denied', code: 'pq_account_foreign_machine' });
    });

    it('admits an encrypted member’s reviewed Workflow Start only with Full access and names the upgrade only when it is due', async () => {
        const { owner, machine } = await fixture();
        const classical = await account('e2ee');
        const postQuantum = await createRotatedE2eeAccount({ seed: 105 });
        const team = await db.team.create({ data: { name: 'Reviewed Workflow placement Team' } });
        await db.teamMembership.createMany({ data: [owner.id, classical.id, postQuantum.accountId].map(accountId => ({
            teamId: team.id, accountId, role: 'member',
        })) });
        expect(await inTx(tx => access.setMachineAccessGrantInTx(tx, { actorAccountId: owner.id, machineId: machine.id,
            principal: { kind: 'team', teamId: team.id }, level: 'view', accessClass: 'full' }))).toMatchObject({ kind: 'saved' });
        const start = { machineId: machine.id, actionId: WORKFLOW_RUN_START_ACTION_ID_V1 } as const;
        const admitReviewedWorkflow = (actorAccountId: string, custodianAccountId = owner.id) => inTx(tx =>
            access.resolveMachineAdmissionInTx(tx, { ...start, actorAccountId, requesterStart: { kind: 'workflow_review', custodianAccountId } }));
        expect(await admitReviewedWorkflow(classical.id))
            .toEqual({ kind: 'denied', code: 'pq_account_foreign_machine', accountUpgradeRequired: true });
        // The reviewed Run brings only its own key, so the member's Account content stays closed there.
        expect(await admitReviewedWorkflow(postQuantum.accountId)).toMatchObject({ kind: 'admitted', role: 'use',
            custodianAccountId: owner.id, requesterStart: { placement: 'full', effectiveAccessClass: 'full' } });
        // Without the member's review, or with a review for another owner's computer, nothing starts.
        const refused = { kind: 'denied', code: 'pq_account_foreign_machine' };
        expect(await access.resolveMachineAdmission({ ...start, actorAccountId: postQuantum.accountId })).toEqual(refused);
        expect(await admitReviewedWorkflow(postQuantum.accountId, classical.id)).toEqual(refused);
        // A Restricted share gives no Full place, reviewed or not.
        await db.machineGrant.updateMany({ where: { machineId: machine.id, teamId: team.id }, data: { accessClass: 'restricted' } });
        expect(await admitReviewedWorkflow(postQuantum.accountId)).toEqual(refused);
    });

    it('admits an encrypted member’s schedule on a Full computer, and keeps every other kept or unsigned start refused', async () => {
        const { owner, machine } = await fixture();
        await db.machine.update({ where: { id: machine.id }, data: { active: true } });
        const outsider = await createRotatedE2eeAccount({ seed: 121 });
        const guest = await createRotatedE2eeAccount({ seed: 122 });
        const team = await db.team.create({ data: { name: 'Kept schedule Team' } });
        await db.teamMembership.createMany({ data: [owner.id, guest.accountId].map(accountId => ({
            teamId: team.id, accountId, role: 'member',
        })) });
        expect(await inTx(tx => access.setMachineAccessGrantInTx(tx, { actorAccountId: owner.id, machineId: machine.id,
            principal: { kind: 'team', teamId: team.id }, level: 'view', accessClass: 'full' }))).toMatchObject({ kind: 'saved' });
        const keep = (actorAccountId: string, rpcMethod: string = RPC_METHODS.DAEMON_WORKFLOW_REQUESTER_CUSTODY) =>
            access.resolveMachineAdmission({ actorAccountId, machineId: machine.id, rpcMethod });
        const due = (actorAccountId: string) => inTx(tx => access.resolveMachineAdmissionInTx(tx, { actorAccountId,
            machineId: machine.id, purpose: 'workflow', requesterStart: { kind: 'kept_workflow' } }));
        expect(await keep(guest.accountId)).toMatchObject({ kind: 'admitted', role: 'use', custodianAccountId: owner.id });
        expect(await due(guest.accountId)).toMatchObject({ kind: 'admitted', custodianAccountId: owner.id });
        const refused = { kind: 'denied', code: 'pq_account_foreign_machine' };
        // A direct Run brings its own signed start; without it nothing starts. A Session start keeps its own road.
        expect(await inTx(tx => access.resolveMachineAdmissionInTx(tx, { actorAccountId: guest.accountId,
            machineId: machine.id, purpose: 'workflow' }))).toEqual(refused);
        expect(await keep(guest.accountId, RPC_METHODS.SPAWN_HAPPY_SESSION)).toEqual(refused);
        for (const decide of [keep, due]) {
            expect(await decide(outsider.accountId)).toEqual({ kind: 'denied', code: 'access_denied' });
        }
        await db.machineGrant.updateMany({ where: { machineId: machine.id, teamId: team.id }, data: { accessClass: 'restricted' } });
        expect(await keep(guest.accountId)).toEqual(refused);
        // The saved schedule's page says that their access ended.
        expect(await due(guest.accountId)).toEqual({ kind: 'denied', code: 'access_denied' });
    });

    it('resolves Machine access and admission without reaching the SQLite writer', async () => {
        const { owner, machine } = await fixture();
        const outsider = await account();
        const input = { actorAccountId: owner.id, machineId: machine.id };
        const operations = [
            ['machine access', () => access.resolveMachineAccess(input), { owned: true, role: 'manage' }],
            ['machine admission', () => access.resolveMachineAdmission(input), { kind: 'admitted', role: 'manage' }],
        ] as const;
        const measurements = [];
        for (const [operation, run, expected] of operations) {
            const { result, ...transactions } = await captureSqliteTransactionModes('Machine', async () => run());
            expect(result).toMatchObject(expected);
            measurements.push({ operation, ...transactions });
        }
        expect(await access.resolveMachineAccess({ ...input, actorAccountId: outsider.id })).toBeNull();
        expect(await access.resolveMachineAdmission({ ...input, actorAccountId: outsider.id }))
            .toEqual({ kind: 'denied', code: 'access_denied' });
        console.info('machine-access-read-modes', measurements);
        expect(measurements).toEqual(operations.map(([operation]) => ({ operation, readSnapshots: 1, writeTransactions: 0 })));
    });

    it('admits Collection candidate staging only for the installed Account', async () => {
        const { owner, machine } = await fixture();
        const requester = await account();
        await grant(owner.id, machine.id, requester.id);
        const operation = { machineId: machine.id, rpcMethod: RPC_METHODS.DAEMON_PLUGIN_COLLECTION_CANDIDATE_PREPARATION_EXECUTE };

        await expect(access.resolveMachineAdmission({ ...operation, actorAccountId: owner.id }))
            .resolves.toMatchObject({ kind: 'admitted', role: 'manage', actorAccountId: owner.id });
        await expect(access.resolveMachineAdmission({ ...operation, actorAccountId: requester.id }))
            .resolves.toMatchObject({ kind: 'denied', code: 'custodian_only' });
    });

    it.each(SESSION_LIFECYCLE_ACTION_SPECS.filter(spec => spec.id === 'session.handoff' || spec.id.startsWith('session.handoff.')))(
        'admits signed handoff Action $id at Use while refusing non-members and raw RPCs',
        async spec => {
            const { owner, machine } = await fixture();
            const requester = await account();
            const outsider = await account();
            await grant(owner.id, machine.id, requester.id);
            if (!spec.bindings || !('rpcMethod' in spec.bindings) || !spec.bindings.rpcMethod) {
                throw new Error(`Handoff Action ${spec.id} has no RPC binding`);
            }
            const selection = { machineId: machine.id, actionId: spec.id };
            await expect(access.resolveMachineAdmission({ ...selection, actorAccountId: requester.id }))
                .resolves.toMatchObject({ kind: 'admitted', role: 'use', actorAccountId: requester.id, custodianAccountId: owner.id });
            await expect(access.resolveMachineAdmission({ ...selection, actorAccountId: outsider.id }))
                .resolves.toMatchObject({ kind: 'denied', code: 'access_denied' });
            const aliases = 'rpcMethodAliases' in spec.bindings ? spec.bindings.rpcMethodAliases : [];
            for (const rpcMethod of [spec.bindings.rpcMethod, ...aliases]) {
                await expect(access.resolveMachineAdmission({
                    machineId: machine.id, actorAccountId: requester.id, rpcMethod,
                }), rpcMethod).resolves.toMatchObject({ kind: 'denied', code: 'custodian_only' });
            }
        },
    );

    it('decodes stored content once per selected Machine field across repeated placement targets', async () => {
        const { owner, machine } = await fixture();
        const secondMachineId = crypto.randomUUID();
        const unselectedMachineIds = Array.from({ length: 3 }, () => crypto.randomUUID());
        await db.machine.createMany({ data: [secondMachineId, ...unselectedMachineIds].map(id => ({
            id, accountId: owner.id, installationId: 'install',
            metadata: machine.metadata, daemonState: machine.daemonState, dataEncryptionKey: machine.dataEncryptionKey,
        })) });
        const targets = [machine.id, secondMachineId, machine.id, secondMachineId, machine.id]
            .map(machineId => ({ actorAccountId: owner.id, machineId }));
        const decode = vi.spyOn(TextDecoder.prototype, 'decode');
        try {
            const admissions = await inTx(tx => access.resolveMachineTargetAdmissionsInTx(tx, targets));
            expect(admissions).toMatchObject(targets.map(({ machineId }) => ({
                kind: 'admitted', machineId, encryptionMode: 'plain', role: 'manage',
            })));
            const envelopeDecodes = decode.mock.results.filter(result => result.type === 'return'
                && typeof result.value === 'string' && result.value.startsWith('{"t":"plain","v":{'));
            expect(envelopeDecodes).toHaveLength(4);
        } finally {
            decode.mockRestore();
        }
        await db.machine.update({ where: { id: machine.id }, data: { metadata: 'not-plain-content' } });
        const admissions = await inTx(tx => access.resolveMachineTargetAdmissionsInTx(tx, targets));
        expect(admissions).toMatchObject(targets.map(({ machineId }) => machineId === machine.id
            ? { kind: 'denied', code: 'encryption_material_unavailable' }
            : { kind: 'admitted', machineId, encryptionMode: 'plain', role: 'manage' }));
    });

    it('shares batch facts while preserving operation-specific Manage refusals and requester identity', async () => {
        const f = await fixture();
        const requester = await account();
        await grant(f.owner.id, f.machine.id, requester.id, 'view');
        const actor = { actorAccountId: requester.id, machineId: f.machine.id };
        const request = { actorAccountId: requester.id, machineIds: [f.machine.id], requiredRole: 'manage' as const };
        const batch = await inTx(tx => access.resolveMachineAdmissionsInTx(tx, request));
        expect(batch.get(f.machine.id)).toEqual({ kind: 'denied', code: 'access_denied', requiredRole: 'manage' });
        expect(batch.get(f.machine.id)).toEqual(await inTx(tx => access.resolveMachineAdmissionInTx(tx, { ...actor, requiredRole: 'manage' })));
        expect((await inTx(tx => access.resolveMachineAdmissionsInTx(tx, { ...request, requiredRole: 'use' }))).get(f.machine.id))
            .toMatchObject({ kind: 'admitted', actorAccountId: requester.id, custodianAccountId: f.owner.id, role: 'use' });
        await grant(f.owner.id, f.machine.id, requester.id, 'admin');
        expect((await inTx(tx => access.resolveMachineAdmissionsInTx(tx, request))).get(f.machine.id))
            .toMatchObject({ kind: 'admitted', actorAccountId: requester.id, custodianAccountId: f.owner.id, role: 'manage' });
    });

    it('selects the native Sync Stop carrier for the Use requester’s Worker Session', async () => {
        const source = await fixture();
        const worker = await fixture();
        const outsider = await account();
        await grant(source.owner.id, source.machine.id, worker.owner.id);
        const actionId = 'workspace.sync.relationship.terminate';
        const sessionActionOrigin = SessionActionRpcOriginV1Schema.parse({ v: 1, caller: { kind: 'session',
            sessionId: 'cmwnmxwc000i1oymc7mu36eff', starterDepth: 0, turnDepth: 0 }, sourceTurnId: 'worker-turn',
            callerPermissionMode: null, requestId: '0b2a5c10-82d2-41f5-9ed1-d222b9f55c26' });
        const select = (actorAccountId: string, carrier: 'select' | 'home_relay') => inTx(tx =>
            resolveExternalActionExecutionMachineAdmissionInTx(tx, { actorAccountId, machineId: source.machine.id,
                actionId, carrier, callerAuthority: 'account_automation', sessionActionOrigin,
                sessionActionSource: { machineId: worker.machine.id, installationId: worker.machine.installationId! },
                envelope: { v: 1, requestId: sessionActionOrigin.requestId,
                    target: { kind: 'machine', machineId: source.machine.id },
                    input: { relationshipId: 'committed-link', controllerMachineId: source.machine.id } },
            }));
        expect(await select(worker.owner.id, 'select')).toMatchObject({ kind: 'admitted', role: 'use',
            actorAccountId: worker.owner.id, custodianAccountId: source.owner.id });
        expect(await select(outsider.id, 'select')).toEqual({ kind: 'denied', code: 'access_denied' });
        expect(await select(worker.owner.id, 'home_relay')).toEqual({ kind: 'denied', code: 'access_denied' });
    });

    it('carries installed Session client Actions for a Use recipient without granting custodian RPC access', async () => {
        const f = await fixture();
        const requester = await account();
        const outsider = await account();
        await grant(f.owner.id, f.machine.id, requester.id, 'view');
        const sessionActionOrigin = { v: 1 as const, caller: { kind: 'session' as const,
            sessionId: 'cmwnmxwc000i1oymc7mu36eff', starterDepth: 0, turnDepth: 0 }, sourceTurnId: 'pet-turn',
            callerPermissionMode: null, requestId: '0b2a5c10-82d2-41f5-9ed1-d222b9f55c26' };
        const sessionActionSource = { machineId: f.machine.id, installationId: f.machine.installationId! };
        expect(await access.resolveMachineAdmission({ actorAccountId: requester.id, machineId: f.machine.id }))
            .toMatchObject({ kind: 'admitted', actorAccountId: requester.id, custodianAccountId: f.owner.id, role: 'use' });
        for (const actionId of ['pet.import', 'pet.delete', 'search.conversations']) {
            const input = { machineId: f.machine.id, actionId, callerAuthority: 'account_automation' as const,
                sessionActionOrigin, sessionActionSource };
            // The captured import travels through the same signed Action ingress
            // as other App effects; it never invokes a custodian's private RPC.
            expect(await inTx(tx => resolveExternalActionExecutionMachineAdmissionInTx(tx, {
                ...input, actorAccountId: requester.id,
                envelope: { v: 1, requestId: sessionActionOrigin.requestId,
                    input: { source: { kind: 'machine', machineId: f.machine.id,
                        packagePath: '/home/happier/pet-runs/PET-LIVE-OWNER-1118-existing-gemini-luna' } } },
            })), actionId).toMatchObject({ kind: 'admitted', actorAccountId: requester.id,
                custodianAccountId: f.owner.id, role: 'use' });
            expect(await inTx(tx => resolveExternalActionExecutionMachineAdmissionInTx(tx, {
                ...input, actorAccountId: outsider.id,
            })), actionId).toMatchObject({ kind: 'denied', code: 'access_denied' });
            expect(await access.resolveMachineAdmission({ actorAccountId: requester.id,
                machineId: f.machine.id, actionId }), actionId)
                .toMatchObject({ kind: 'denied', code: 'unsupported_operation' });
        }
    });

    it.each(['machines.agents.list', 'review.engines.list'])('admits %s for a Use recipient while refusing foreign Accounts and unsupported Actions', async actionId => {
        const f = await fixture();
        const requester = await account();
        const outsider = await account();
        await grant(f.owner.id, f.machine.id, requester.id, 'view');
        expect(await access.resolveMachineAdmission({ actorAccountId: requester.id, machineId: f.machine.id, actionId }))
            .toMatchObject({ kind: 'admitted', actorAccountId: requester.id, custodianAccountId: f.owner.id, role: 'use' });
        expect(await access.resolveMachineAdmission({ actorAccountId: outsider.id, machineId: f.machine.id, actionId }))
            .toMatchObject({ kind: 'denied', code: 'access_denied' });
        expect(await access.resolveMachineAdmission({ actorAccountId: requester.id, machineId: f.machine.id,
            actionId: 'unsupported.inventory.read' }))
            .toMatchObject({ kind: 'denied', code: 'unsupported_operation' });
    });

    // One spec declaration decides requester ingress for every migrated family; Providers project
    // their Action owner's role into it. A requester who is not the Machine owner is admitted at the
    // declared role only, a person without that role is refused, and an outsider's own Manage grant
    // on another Machine never reaches this one.
    it.each([
        ['projects.worker.status', 'use'], ['projects.open', 'use'], ['projects.trust.list', 'use'], ['projects.trust.revoke', 'use'],
        ['machines.agents.list', 'use'], ['agents.models.list', 'use'], ['agents.config_options.list', 'use'],
        ['review.engines.list', 'use'], ['providers.models.list', 'use'], ['providers.usage.refresh', 'use'],
        ['projects.worker.copy.inspect', 'manage'],
    ] as const)('admits declared requester ingress for %s at %s only', async (actionId, role) => {
        const f = await fixture();
        const other = await fixture();
        const requester = await account();
        const lacking = await account();
        const outsider = await account();
        await grant(f.owner.id, f.machine.id, requester.id, role === 'manage' ? 'admin' : 'view');
        if (role === 'manage') await grant(f.owner.id, f.machine.id, lacking.id, 'view');
        await grant(other.owner.id, other.machine.id, outsider.id, 'admin');
        const admit = (actorAccountId: string) => access.resolveMachineAdmission({ actorAccountId, machineId: f.machine.id, actionId });
        expect(await admit(requester.id), actionId)
            .toMatchObject({ kind: 'admitted', actorAccountId: requester.id, custodianAccountId: f.owner.id, role });
        expect(await admit(lacking.id), actionId).toMatchObject({ kind: 'denied', code: 'access_denied' });
        expect(await admit(outsider.id), actionId).toMatchObject({ kind: 'denied', code: 'access_denied' });
    });

    it('admits a granted requester to read native models through signed Action ingress', async () => {
        const { owner, machine } = await fixture();
        const requester = await account();
        const outsider = await account();
        await db.machine.update({ where: { id: machine.id }, data: { active: true } });
        await grant(owner.id, machine.id, requester.id, 'view');
        const input = { actionId: AGENT_MODELS_LIST_ACTION_ID_V1, machineId: machine.id,
            carrier: 'select' as const, callerAuthority: 'present_user' as const };
        expect(await inTx(tx => resolveExternalActionExecutionMachineAdmissionInTx(tx, {
            ...input, actorAccountId: requester.id,
        }))).toMatchObject({ kind: 'admitted', actorAccountId: requester.id, custodianAccountId: owner.id, role: 'use' });
        expect(await inTx(tx => resolveExternalActionExecutionMachineAdmissionInTx(tx, {
            ...input, actorAccountId: outsider.id,
        }))).toMatchObject({ kind: 'denied', code: 'access_denied' });
    });

    // The signed Action is the requester's own Project work (its spec declares requester_own_work);
    // the raw RPC carries no requester custody and stays the custodian's.
    it.each(PROJECT_DEFINITION_ACTION_IDS)('admits requester %s while retaining private raw RPC custody', async actionId => {
        const f = await fixture();
        const requester = await account();
        const outsider = await account();
        await grant(f.owner.id, f.machine.id, requester.id, 'view');
        const input = { machineId: f.machine.id, actionId };
        expect(await access.resolveMachineAdmission({ ...input, actorAccountId: f.owner.id }))
            .toMatchObject({ kind: 'admitted', role: 'manage' });
        expect(await access.resolveMachineAdmission({ ...input, actorAccountId: requester.id }))
            .toMatchObject({ kind: 'admitted', actorAccountId: requester.id, custodianAccountId: f.owner.id, role: 'use' });
        expect(await access.resolveMachineAdmission({ ...input, actorAccountId: outsider.id }))
            .toMatchObject({ kind: 'denied', code: 'access_denied' });
        expect(await access.resolveMachineAdmission({ ...input, actorAccountId: requester.id,
            rpcMethod: PROJECT_DEFINITION_ACTION_RPC_METHODS_V1[actionId] }))
            .toMatchObject({ kind: 'denied', code: 'custodian_only' });
        await inTx(tx => access.removeMachineAccessGrantInTx(tx, { actorAccountId: f.owner.id, machineId: f.machine.id,
            principal: { kind: 'account', accountId: requester.id } }));
        expect(await access.resolveMachineAdmission({ ...input, actorAccountId: requester.id }))
            .toEqual({ kind: 'denied', code: 'access_denied' });
    });

    describe('deployment roots on a granted Machine', () => {
        async function grantees() {
            const f = await fixture();
            const other = await fixture();
            const manager = await account();
            const user = await account();
            const outsider = await account();
            await grant(f.owner.id, f.machine.id, manager.id, 'admin');
            await grant(f.owner.id, f.machine.id, user.id, 'view');
            return { f, other, manager, user, outsider };
        }

        it.each(DEPLOYMENT_ACTION_IDS_V1)('%s: Manage admits, Use only for a stored definition, no grant refused', async actionId => {
            const { f, other, manager, user, outsider } = await grantees();
            const admit = (actorAccountId: string, machineId = f.machine.id) =>
                access.resolveMachineAdmission({ actorAccountId, machineId, actionId });
            expect(await admit(manager.id)).toMatchObject({ kind: 'admitted', actorAccountId: manager.id,
                custodianAccountId: f.owner.id, machineId: f.machine.id, role: 'manage' });
            expect(await admit(user.id)).toMatchObject(isStoredDeploymentExecutionActionIdV1(actionId)
                ? { kind: 'admitted', actorAccountId: user.id, role: 'use' }
                : { kind: 'denied', code: 'access_denied', requiredRole: 'manage' });
            expect(await admit(outsider.id)).toEqual({ kind: 'denied', code: 'access_denied' });
            expect(await admit(manager.id, other.machine.id)).toEqual({ kind: 'denied', code: 'access_denied' });
        });

        it('refuses an unknown Action for a Manage grantee', async () => {
            const { f, manager } = await grantees();
            expect(await access.resolveMachineAdmission({ actorAccountId: manager.id, machineId: f.machine.id,
                actionId: 'unknown.qualified.action' })).toEqual({ kind: 'denied', code: 'unsupported_operation' });
        });

        it('admits the signed Environment update and Create of a Manage grantee and refuses a Use grantee', async () => {
            const { f, manager, user } = await grantees();
            const admit = (actorAccountId: string, actionId: string) =>
                inTx(tx => resolveExternalActionExecutionMachineAdmissionInTx(tx, { actorAccountId, machineId: f.machine.id, actionId }));
            for (const actionId of ['deployments.environments.update', 'deployments.environments.create', 'deployments.templates.instantiate']) {
                expect(await admit(manager.id, actionId), actionId).toMatchObject({ kind: 'admitted', actorAccountId: manager.id,
                    custodianAccountId: f.owner.id, role: 'manage' });
                expect(await admit(user.id, actionId), actionId).toMatchObject({ kind: 'denied', code: 'access_denied', requiredRole: 'manage' });
            }
            // An Account-only root keeps the Use carrier; its Account route decides the effect.
            expect(await admit(user.id, 'deployments.environments.get')).toMatchObject({ kind: 'admitted', actorAccountId: user.id, role: 'use' });
        });
    });

    it('acquires encrypted recipient material once for a batch while refusing missing envelopes', async () => {
        const first = await fixture('e2ee');
        const second = await fixture('e2ee');
        const recipient = await account('e2ee');
        for (const f of [first, second]) await grant(f.owner.id, f.machine.id, recipient.id);
        await inTx(async tx => {
            const observed = observePrismaReads(tx, ['machine', 'account', 'machineKeyEnvelope']);
            const decisions = await access.resolveMachineAdmissionsInTx(observed.tx, {
                actorAccountId: recipient.id, machineIds: [first.machine.id, second.machine.id],
            });
            expect([...decisions.values()]).toEqual([
                { kind: 'denied', code: 'recipient_key_pending' }, { kind: 'denied', code: 'recipient_key_pending' },
            ]);
            expect(observed.reads.filter(read => read === 'account.findUnique')).toHaveLength(1);
            expect(observed.reads.filter(read => read === 'machineKeyEnvelope.findMany')).toHaveLength(1);
            expect(observed.reads.filter(read => read === 'machine.findMany')).toHaveLength(1);
        });
    });

    it('admits Machine storage administration and skill installation for Manage, refusing Use and foreign Accounts', async () => {
        const f = await fixture();
        const viewer = await account();
        const manager = await account();
        const foreign = await account();
        await grant(f.owner.id, f.machine.id, viewer.id, 'view');
        await grant(f.owner.id, f.machine.id, manager.id, 'admin');
        // Both the public Action and raw RPC reach the same current grant owner.
        for (const rpcMethod of [RPC_METHODS.DAEMON_STORAGE_SUGGESTIONS_LIST, RPC_METHODS.DAEMON_STORAGE_SUGGESTIONS_DECLINE,
            RPC_METHODS.DAEMON_STORAGE_SIZE_REFRESH, RPC_METHODS.DAEMON_STORAGE_WORKTREES_LIST,
            RPC_METHODS.DAEMON_STORAGE_SCAN_START, RPC_METHODS.DAEMON_STORAGE_SCAN_GET,
            RPC_METHODS.DAEMON_STORAGE_SCAN_CANCEL, RPC_METHODS.DAEMON_STORAGE_SCAN_SKIP,
            RPC_METHODS.DAEMON_STORAGE_PROTECTED_ADD, RPC_METHODS.DAEMON_STORAGE_PROTECTED_REMOVE,
            RPC_METHODS.DAEMON_STORAGE_DOCKER_PRUNE, RPC_METHODS.SKILLS_MACHINE_INSTALL, RPC_METHODS.SKILLS_MACHINE_UNINSTALL]) {
            for (const actorAccountId of [f.owner.id, manager.id]) {
                expect(await access.resolveMachineAdmission({ actorAccountId, machineId: f.machine.id, rpcMethod }), rpcMethod)
                    .toMatchObject({ kind: 'admitted', role: 'manage', actorAccountId, custodianAccountId: f.owner.id });
            }
            for (const actorAccountId of [viewer.id, foreign.id]) {
                expect(await access.resolveMachineAdmission({ actorAccountId, machineId: f.machine.id, rpcMethod }), rpcMethod)
                    .toEqual({ kind: 'denied', code: 'access_denied',
                        ...(actorAccountId === viewer.id ? { requiredRole: 'manage' } : {}) });
            }
        }
        for (const actionId of ['machines.storage.scan.start', 'machines.storage.protected.add', 'machines.storage.docker.prune',
            'skills.machine.install', 'skills.machine.uninstall']) {
            expect(await access.resolveMachineAdmission({ actorAccountId: manager.id, machineId: f.machine.id, actionId }), actionId)
                .toMatchObject({ kind: 'admitted', role: 'manage', custodianAccountId: f.owner.id });
            expect(await access.resolveMachineAdmission({ actorAccountId: viewer.id, machineId: f.machine.id, actionId }), actionId)
                .toEqual({ kind: 'denied', code: 'access_denied', requiredRole: 'manage' });
        }
    });

    it('does not carry a Manage grant on one Machine to another Machine', async () => {
        const granted = await fixture();
        const other = await fixture();
        const manager = await account();
        await grant(granted.owner.id, granted.machine.id, manager.id, 'admin');
        for (const operation of [{ rpcMethod: RPC_METHODS.SKILLS_MACHINE_INSTALL }, { actionId: 'machines.storage.docker.prune' }]) {
            expect(await access.resolveMachineAdmission({ actorAccountId: manager.id, machineId: granted.machine.id, ...operation }))
                .toMatchObject({ kind: 'admitted', role: 'manage', custodianAccountId: granted.owner.id });
            expect(await access.resolveMachineAdmission({ actorAccountId: manager.id, machineId: other.machine.id, ...operation }))
                .toEqual({ kind: 'denied', code: 'access_denied' });
        }
    });

    it('admits Can use as the carrier of a database Action on an Environment or own database target', async () => {
        // P3 M7: a chosen editor without Machine Manage writes an Environment database. The
        // Environment owner admits the person at mint; the Machine only carries the exact Action.
        const f = await fixture();
        const requester = await account();
        const stranger = await account();
        await grant(f.owner.id, f.machine.id, requester.id, 'view');
        const action = parseQualifiedPluginActionId(DATABASE_EDITS_APPLY_ACTION_ID_V1)!;
        const environmentTarget = { kind: 'deployment_service', environment: { serverId: 'home', projectSourceId: 'source',
            environmentId: 'environment' }, deploymentId: 'deployment', targetLinkId: 'link', serviceId: 'database', database: 'app' };
        const admit = (actorAccountId: string, target: JsonValue) => inTx(tx => resolveExternalActionExecutionMachineAdmissionInTx(tx, {
            actorAccountId, machineId: f.machine.id, actionId: 'action.invoke',
            envelope: { v: 1, requestId: crypto.randomUUID(), target: { kind: 'machine', machineId: f.machine.id },
                input: { action, input: { operation: 'edits.apply', target, relation: { schema: 'public', name: 'note' }, changes: [] } } },
            authentication: { authenticationAuthority: 'present_user' },
        }));
        expect(await admit(requester.id, environmentTarget)).toMatchObject({ kind: 'admitted', role: 'use',
            actorAccountId: requester.id, custodianAccountId: f.owner.id });
        // A database of the requester's own Worktree or connection: the database owner decides, Use carries it.
        expect(await admit(requester.id, { kind: 'manual', associationId: 'association' }))
            .toMatchObject({ kind: 'admitted', role: 'use', actorAccountId: requester.id });
        expect(await admit(stranger.id, environmentTarget)).toMatchObject({ kind: 'denied' });
        // The mounted Environment → Data page lists the Environment's databases first (sealed in E2EE;
        // its cleartext admission is what Home sees).
        const listAction = parseQualifiedPluginActionId(DATABASE_TARGETS_LIST_ACTION_ID_V1)!;
        const list = (scope: JsonValue) => inTx(tx => resolveExternalActionExecutionMachineAdmissionInTx(tx, {
            actorAccountId: requester.id, machineId: f.machine.id, actionId: 'action.invoke',
            envelope: { v: 1, requestId: crypto.randomUUID(), target: { kind: 'machine', machineId: f.machine.id },
                input: { action: listAction, input: { scope } } },
            authentication: { authenticationAuthority: 'present_user' },
        }));
        expect(await list({ kind: 'environment', environment: environmentTarget.environment }))
            .toMatchObject({ kind: 'admitted', role: 'use', actorAccountId: requester.id });
        expect(await list({ kind: 'worktree' })).toMatchObject({ kind: 'admitted', role: 'use', actorAccountId: requester.id });
        // The Data page's per-service size read is the same Environment database's stats read; Home
        // places it on the controller itself. A backup read is no database target and keeps Manage.
        const placed = (actionId: string, input: JsonValue) => inTx(tx => resolveExternalActionExecutionMachineAdmissionInTx(tx, {
            actorAccountId: requester.id, machineId: f.machine.id, actionId, carrier: 'home_relay',
            envelope: { v: 1, requestId: crypto.randomUUID(), target: { kind: 'machine', machineId: f.machine.id }, input },
            authentication: { authenticationAuthority: 'present_user' },
        }));
        const serviceRead = { serverId: 'home', environmentId: 'environment', deploymentId: 'deployment', targetLinkId: 'link',
            machineId: f.machine.id, installationId: 'install' };
        expect(await placed(DEPLOYMENT_DATA_SIZE_ACTION_ID_V1, { ...serviceRead, expectedRevision: 1, service: 'database' }))
            .toMatchObject({ kind: 'admitted', role: 'use', actorAccountId: requester.id });
        expect(await placed('deployments.backups.inventory', serviceRead)).toEqual({ kind: 'denied', code: 'access_denied', requiredRole: 'manage' });
        // Every mounted Workbench request on that Environment database names its target, so Use carries each.
        const mounted: readonly (readonly [string, Readonly<Record<string, JsonValue>>])[] = [
            [DATABASE_DESCRIBE_ACTION_ID_V1, { operation: 'describe' }],
            [DATABASE_SCHEMAS_LIST_ACTION_ID_V1, { operation: 'schemas.list' }],
            [DATABASE_RELATIONS_LIST_ACTION_ID_V1, { operation: 'relations.list', schema: 'public' }],
            [DATABASE_STRUCTURE_READ_ACTION_ID_V1, { operation: 'structure.read', relation: { schema: 'public', name: 'note' } }],
            [DATABASE_ROWS_READ_ACTION_ID_V1, { operation: 'rows.read', relation: { schema: 'public', name: 'note' } }],
            [DATABASE_CELL_READ_ACTION_ID_V1, { operation: 'cell.read' }],
            [DATABASE_STATEMENT_RUN_ACTION_ID_V1, { operation: 'statement.run', mode: 'read' }],
            [DATABASE_STATEMENT_RUN_ACTION_ID_V1, { operation: 'statement.run', mode: 'write' }],
            [DATABASE_STATEMENT_EXPLAIN_ACTION_ID_V1, { operation: 'statement.explain' }],
            [DATABASE_EDITS_APPLY_ACTION_ID_V1, { operation: 'edits.apply' }],
            [DATABASE_ACCESS_READ_ACTION_ID_V1, {}],
            [DATABASE_STATS_READ_ACTION_ID_V1, { operation: 'stats.read' }],
            [DATABASE_STATS_ENABLE_ACTION_ID_V1, { operation: 'stats.enable' }],
            [DATABASE_ACTIVITY_CANCEL_ACTION_ID_V1, { operation: 'activity.cancel' }],
            [DATABASE_INSIGHTS_FINDINGS_LIST_ACTION_ID_V1, {}],
            [DATABASE_INSIGHTS_FINDINGS_READ_ACTION_ID_V1, {}],
            [DATABASE_INSIGHTS_SOURCES_READ_ACTION_ID_V1, { role: 'detail' }],
        ];
        for (const [actionId, operands] of mounted) {
            const action = parseQualifiedPluginActionId(actionId)!;
            expect(await placed('action.invoke', { action, input: { ...operands, target: environmentTarget } }), actionId)
                .toMatchObject({ kind: 'admitted', role: 'use', actorAccountId: requester.id });
        }
    });

    it('admits Capture Status and Configure with Machine Use and keeps the original Account', async () => {
        const f = await fixture();
        const member = await account();
        const foreign = await account();
        const project = { serverId: 'home', machineId: f.machine.id, projectId: 'capture-project' };
        const source = { kind: 'worktree', ...project, workspaceId: 'capture-worktree' };
        const admit = (actorAccountId: string, targetActionId: string, input: JsonValue) =>
            inTx(tx => resolveExternalActionExecutionMachineAdmissionInTx(tx, {
                actorAccountId, machineId: f.machine.id, actionId: 'action.invoke', carrier: 'select',
                envelope: { v: 1, requestId: crypto.randomUUID(), target: { kind: 'machine', machineId: f.machine.id },
                    input: { action: parseQualifiedPluginActionId(targetActionId)!, input } },
                authentication: { authenticationAuthority: 'present_user' },
            }));
        const status = (actorAccountId: string) => admit(actorAccountId, DATABASE_CAPTURE_STATUS_ACTION_ID_V1, { source });
        expect(await status(f.owner.id)).toMatchObject({ kind: 'admitted', role: 'manage' });
        expect(await status(member.id)).toEqual({ kind: 'denied', code: 'access_denied' });
        await grant(f.owner.id, f.machine.id, member.id, 'view');
        expect(await status(foreign.id)).toEqual({ kind: 'denied', code: 'access_denied' });
        expect(await admit(member.id, DATABASE_CAPTURE_CONFIGURE_ACTION_ID_V1, { project, enabled: true }))
            .toMatchObject({ kind: 'admitted', role: 'use', actorAccountId: member.id, custodianAccountId: f.owner.id });
        expect(await admit(foreign.id, DATABASE_CAPTURE_CONFIGURE_ACTION_ID_V1, { project, enabled: true }))
            .toEqual({ kind: 'denied', code: 'access_denied' });
        expect(await status(member.id)).toMatchObject({ kind: 'admitted', role: 'use',
            actorAccountId: member.id, custodianAccountId: f.owner.id });
    });

    it('admits a guest’s reads and clearing of their own recorded requests with Machine Use', async () => {
        const f = await fixture();
        const guest = await account();
        const outsider = await account();
        await grant(f.owner.id, f.machine.id, guest.id, 'view');
        const project = { serverId: 'home', machineId: f.machine.id, projectId: 'guest-project' };
        const source = { kind: 'worktree', ...project, workspaceId: 'guest-worktree' };
        const range = { from: 0, to: 1 };
        const admit = (actorAccountId: string, actionId: string, input: JsonValue) =>
            inTx(tx => resolveExternalActionExecutionMachineAdmissionInTx(tx, {
                actorAccountId, machineId: f.machine.id, actionId: 'action.invoke', carrier: 'select',
                envelope: { v: 1, requestId: crypto.randomUUID(), target: { kind: 'machine', machineId: f.machine.id },
                    input: { action: parseQualifiedPluginActionId(actionId)!, input } },
                authentication: { authenticationAuthority: 'present_user' },
            }));
        // The capture owner still selects the requester's own partition.
        const reads: ReadonlyArray<readonly [string, JsonValue]> = [
            [DATABASE_CAPTURE_QUERIES_LIST_ACTION_ID_V1, { source, range }],
            [DATABASE_CAPTURE_QUERY_GET_ACTION_ID_V1, { source, id: 'query' }],
            [DATABASE_CAPTURE_TRACES_LIST_ACTION_ID_V1, { source, range }],
            [DATABASE_CAPTURE_TRACE_GET_ACTION_ID_V1, { source, traceId: 'trace' }],
            [DATABASE_CAPTURE_LOGS_LIST_ACTION_ID_V1, { source, range }],
            [DATABASE_CAPTURE_ENDPOINTS_LIST_ACTION_ID_V1, { source, range }],
            [DATABASE_CAPTURE_CLEAR_ACTION_ID_V1, { source }],
        ];
        for (const [actionId, input] of reads) {
            expect(await admit(guest.id, actionId, input), actionId).toMatchObject({ kind: 'admitted', role: 'use',
                actorAccountId: guest.id, custodianAccountId: f.owner.id });
            expect(await admit(outsider.id, actionId, input), actionId).toEqual({ kind: 'denied', code: 'access_denied' });
        }
    });

    it('admits a shared analytics View read with Machine Use for a recipient and its guest Session, refusing no-grant callers', async () => {
        const f = await fixture();
        const recipient = await account();
        const outsider = await account();
        await grant(f.owner.id, f.machine.id, recipient.id, 'view');
        const guestOrigin = SessionActionRpcOriginV1Schema.parse({ v: 1, caller: { kind: 'session',
            sessionId: 'cmxe5iz3501crymmcind4gqq8', starterDepth: 0, turnDepth: 0 }, sourceTurnId: 'guest-turn',
            callerPermissionMode: null, requestId: '6f3c1a52-1d8e-4c55-9a43-2b7e0d1f9c11' });
        const admit = (actorAccountId: string, localId: string, input: JsonValue, guest = false) =>
            inTx(tx => resolveExternalActionExecutionMachineAdmissionInTx(tx, {
                actorAccountId, machineId: f.machine.id, actionId: 'action.invoke', carrier: 'select',
                envelope: { v: 1, requestId: guest ? guestOrigin.requestId : crypto.randomUUID(),
                    target: { kind: 'machine', machineId: f.machine.id },
                    input: { action: { pluginId: ANALYTICS_VIEWS_PLUGIN_ID, localId }, input } },
                ...(guest ? { callerAuthority: 'account_automation' as const, sessionActionOrigin: guestOrigin,
                    sessionActionSource: { machineId: f.machine.id, installationId: f.machine.installationId! } }
                    : { authentication: { authenticationAuthority: 'present_user' as const } }),
            }));
        const read = (actorAccountId: string, guest = false) =>
            admit(actorAccountId, ANALYTICS_VIEW_ACTION_IDS.read, { artifactId: 'shared-view', includeTrust: true }, guest);
        expect(await read(f.owner.id)).toMatchObject({ kind: 'admitted', role: 'manage' });
        for (const guest of [false, true]) {
            // Machine Use admits only the carrier; the View and database owners still decide the read.
            expect(await read(recipient.id, guest), `guest=${guest}`).toMatchObject({ kind: 'admitted', role: 'use',
                actorAccountId: recipient.id, custodianAccountId: f.owner.id });
            const refused = await read(outsider.id, guest);
            expect(refused, `guest=${guest}`).toEqual({ kind: 'denied', code: 'access_denied' });
            if (refused.kind === 'denied') expect(projectExternalActionMachineAdmissionRefusalCause(refused)).toBeUndefined();
        }
        const create = await admit(recipient.id, ANALYTICS_VIEW_ACTION_IDS.create, { title: 'Recipient view' });
        expect(create).toEqual({ kind: 'denied', code: 'access_denied', requiredRole: 'manage' });
        if (create.kind === 'denied') expect(projectExternalActionMachineAdmissionRefusalCause(create))
            .toMatchObject({ phase: 'execution_authorization', errorCode: 'machine_manage_required' });
    });

    it('admits the list of the databases a person can reach with Machine Use, as it does each read after it', async () => {
        const f = await fixture();
        const guest = await account();
        const outsider = await account();
        await grant(f.owner.id, f.machine.id, guest.id, 'view');
        const list = (actorAccountId: string) =>
            inTx(tx => resolveExternalActionExecutionMachineAdmissionInTx(tx, {
                actorAccountId, machineId: f.machine.id, actionId: 'action.invoke', carrier: 'select',
                envelope: { v: 1, requestId: crypto.randomUUID(), target: { kind: 'machine', machineId: f.machine.id },
                    input: { action: parseQualifiedPluginActionId(DATABASE_TARGETS_LIST_ACTION_ID_V1)!, input: { scope: { kind: 'worktree',
                        accountId: guest.id, installationId: f.machine.installationId!, projectKey: 'guest-project',
                        workspace: { serverId: 'home', machineId: f.machine.id, workspaceId: 'guest-worktree' } } } } },
                authentication: { authenticationAuthority: 'present_user' },
            }));
        // Machine Use admits only the carrier; the worktree owner still answers for the requester's own Worktree alone.
        expect(await list(guest.id)).toMatchObject({ kind: 'admitted', role: 'use', actorAccountId: guest.id, custodianAccountId: f.owner.id });
        expect(await list(outsider.id)).toEqual({ kind: 'denied', code: 'access_denied' });
    });

    it('admits a person with Machine Use to connect, query and edit; the database owner decides about the database', async () => {
        const f = await fixture();
        const recipient = await account();
        const outsider = await account();
        await grant(f.owner.id, f.machine.id, recipient.id, 'view');
        const target = { kind: 'connection', ownerAccountId: f.owner.id, connectionId: 'shared-connection' };
        const admit = (actorAccountId: string, actionId: string, input: JsonValue) =>
            inTx(tx => resolveExternalActionExecutionMachineAdmissionInTx(tx, {
                actorAccountId, machineId: f.machine.id, actionId: 'action.invoke', carrier: 'select',
                envelope: { v: 1, requestId: crypto.randomUUID(), target: { kind: 'machine', machineId: f.machine.id },
                    input: { action: parseQualifiedPluginActionId(actionId)!, input } },
                authentication: { authenticationAuthority: 'present_user' },
            }));
        // The database owner's connection admission still decides the requester's grant on each read.
        for (const actionId of [DATABASE_DESCRIBE_ACTION_ID_V1, DATABASE_STRUCTURE_READ_ACTION_ID_V1]) {
            expect(await admit(recipient.id, actionId, { operation: 'describe', target }), actionId)
                .toMatchObject({ kind: 'admitted', role: 'use', actorAccountId: recipient.id, custodianAccountId: f.owner.id });
            expect(await admit(outsider.id, actionId, { operation: 'describe', target }), actionId)
                .toEqual({ kind: 'denied', code: 'access_denied' });
        }
        const calls: ReadonlyArray<readonly [string, JsonValue]> = [
            [DATABASE_TARGETS_CONNECT_ACTION_ID_V1, { label: 'Shop' }],
            [DATABASE_STATEMENT_RUN_ACTION_ID_V1, { operation: 'statement.run', mode: 'read', target, statement: { sql: 'SELECT 1', parameters: [] } }],
            [DATABASE_STATEMENT_RUN_ACTION_ID_V1, { operation: 'statement.run', mode: 'write', target, statement: { sql: 'UPDATE observations SET value = 1', parameters: [] } }],
            [DATABASE_EDITS_APPLY_ACTION_ID_V1, { target }],
            [DATABASE_TARGETS_FORGET_ACTION_ID_V1, { target }],
        ];
        for (const [actionId, input] of calls) {
            expect(await admit(recipient.id, actionId, input), actionId)
                .toMatchObject({ kind: 'admitted', role: 'use', actorAccountId: recipient.id, custodianAccountId: f.owner.id });
            expect(await admit(outsider.id, actionId, input), actionId).toEqual({ kind: 'denied', code: 'access_denied' });
        }
    });

    it('admits machine-scoped plugin daemon Actions for Manage through authenticated ingress, refusing Can use', async () => {
        const f = await fixture();
        const requester = await account();
        await grant(f.owner.id, f.machine.id, requester.id, 'admin');
        await db.machine.update({ where: { id: f.machine.id }, data: { active: true } });
        const accountStoredContentCompatibility = evaluateAccountStoredContentCompatibility({ status: 'valid',
            declaration: CURRENT_ACCOUNT_STORED_CONTENT_COMPATIBILITY_DECLARATION });
        // Only the daemon network boundary is replaced; Home routing, current
        // grants and the public Action admission owner remain real.
        const emitWithAck = vi.fn(async (_event: string, _payload: unknown) => ({ installed: true }));
        const target = { id: 'plugin-install-daemon',
            data: { clientType: 'machine-scoped', machineId: f.machine.id, verifiedMachineInstallationId: 'install', accountStoredContentCompatibility },
            timeout: () => ({ emitWithAck }) };
        const io = createSocketRoomDiscoveryHarness(async room => room === target.id
            || room === `rpc:${f.owner.id}:${f.machine.id}:action.invoke` ? [target] : []);
        const call = async (actorAccountId: string) => {
            const socket = createAuthenticatedFakeSocket({ data: { accountStoredContentCompatibility, authAuthority: 'present_user' } });
            rpcHandler(actorAccountId, socket as unknown as Socket, { io });
            const reply = vi.fn();
            await getSocketHandler(socket, SOCKET_RPC_EVENTS.CALL)({ method: `${f.machine.id}:action.invoke`,
                params: { action: { pluginId: 'happier.machine.crabbox', localId: 'install' }, input: {} } }, reply);
            return reply;
        };
        expect(await call(f.owner.id)).toHaveBeenCalledWith({ ok: true, result: { installed: true } });
        expect(await call(requester.id)).toHaveBeenCalledWith({ ok: true, result: { installed: true } });
        expect(emitWithAck.mock.calls.at(-1)?.[1]).toMatchObject({ machineAdmission: {
            actorAccountId: requester.id, custodianAccountId: f.owner.id, machineId: f.machine.id, role: 'manage',
        } });
        expect(await inTx(tx => resolveExternalActionExecutionMachineAdmissionInTx(tx, {
            actorAccountId: requester.id, machineId: f.machine.id, actionId: 'action.invoke',
            authentication: { authenticationAuthority: 'present_user' },
        }))).toMatchObject({ kind: 'admitted', role: 'manage', actorAccountId: requester.id, custodianAccountId: f.owner.id });
        await grant(f.owner.id, f.machine.id, requester.id, 'view');
        expect(await inTx(tx => resolveExternalActionExecutionMachineAdmissionInTx(tx, {
            actorAccountId: requester.id, machineId: f.machine.id, actionId: 'action.invoke',
            authentication: { authenticationAuthority: 'present_user' },
        }))).toEqual({ kind: 'denied', code: 'access_denied', requiredRole: 'manage' });
        emitWithAck.mockClear();
        expect(await call(requester.id)).toHaveBeenCalledWith(expect.objectContaining({ ok: false, errorCode: RPC_ERROR_CODES.FORBIDDEN }));
        expect(emitWithAck).not.toHaveBeenCalled();
        await inTx(tx => access.removeMachineAccessGrantInTx(tx, { actorAccountId: f.owner.id, machineId: f.machine.id,
            principal: { kind: 'account', accountId: requester.id } }));
        expect(await call(requester.id)).toHaveBeenCalledWith(expect.objectContaining({ ok: false, errorCode: RPC_ERROR_CODES.FORBIDDEN }));
        expect(emitWithAck).not.toHaveBeenCalled();
    });

    it.each(['plain', 'e2ee'] as const)('refuses raw structured plugin Actions before daemon delivery while preserving Session composer Use and raw Manage (%s)', async mode => {
        const f = await fixture(mode);
        const requester = await account(mode);
        await grant(f.owner.id, f.machine.id, requester.id, 'view');
        if (mode === 'e2ee') {
            const census = await inTx(tx => access.readMachineRecipientCensusInTx(tx, { actorAccountId: f.owner.id, machineId: f.machine.id }));
            if ('kind' in census) throw new Error(census.code);
            // Retained predecessor ciphertext keeps this RPC authorization case
            // independent of the current PQ writer and its custody restrictions.
            await db.machineKeyEnvelope.create({ data: {
                machineId: f.machine.id, recipientAccountId: requester.id,
                machineOwnerEnvelopeFingerprint: census.machineOwnerEnvelopeFingerprint!,
                encryptedDataKey: new Uint8Array(sealEncryptedDataKeyEnvelopeV1({ purpose: 'machine', suite: 'legacy',
                    dataKey: f.key, recipientPublicKey: requester.keys.publicKey, randomBytes: tweetnacl.randomBytes })),
                recipientContentPublicKeyFingerprint: computeContentPublicKeyFingerprint(requester.keys.publicKey),
            } });
        }
        await db.machine.update({ where: { id: f.machine.id }, data: { active: true } });
        const installation = tweetnacl.sign.keyPair();
        await db.machine.update({ where: { id: f.machine.id }, data: { installationPublicKey: new Uint8Array(installation.publicKey) } });
        const session = await db.session.create({ data: { accountId: requester.id, tag: crypto.randomUUID(), metadata: '{}', encryptionMode: 'plain', active: true } });
        const accountStoredContentCompatibility = evaluateAccountStoredContentCompatibility({ status: 'valid',
            declaration: CURRENT_ACCOUNT_STORED_CONTENT_COMPATIBILITY_DECLARATION });
        // The real Home admission and current grants run; only daemon IO is replaced.
        const emitWithAck = vi.fn(async (_event: string, _payload: unknown) => ({ ok: true, result: { executed: true } }));
        const target = { id: 'plugin-daemon', data: { clientType: 'machine-scoped', machineId: f.machine.id,
            verifiedMachineInstallationId: 'install', accountStoredContentCompatibility }, timeout: () => ({ emitWithAck }) };
        const io = createSocketRoomDiscoveryHarness(async room => room === target.id
            || room.startsWith(`rpc:${f.owner.id}:${f.machine.id}:`) ? [target] : []);
        const call = async (method: string, params: unknown, routing?: unknown) => {
            const socket = createAuthenticatedFakeSocket({ data: { accountStoredContentCompatibility, authAuthority: 'present_user' } });
            rpcHandler(requester.id, socket as unknown as Socket, { io });
            const reply = vi.fn();
            await getSocketHandler(socket, SOCKET_RPC_EVENTS.CALL)({ method: `${f.machine.id}:${method}`, params, ...(routing === undefined ? {} : { structuredMessageRouting: routing }) }, reply);
            return reply;
        };
        const callProjected = async (method: string, params: unknown) => {
            if (mode === 'plain') return call(method, params);
            const nonce = tweetnacl.randomBytes(tweetnacl.secretbox.nonceLength);
            const ciphertext = encodeBase64(tweetnacl.secretbox(new TextEncoder().encode(JSON.stringify(params)), nonce, f.key));
            return call(method, ciphertext, readStructuredMessageActionRoutingV1(method, params) ?? undefined);
        };
        const raw = { machineId: f.machine.id, qualifiedActionId: 'happier.machine.crabbox/install',
            expectedContributorOccurrenceId: 'crabbox-current', executionSurface: 'ui', input: {}, presentUserIntent: 'confirmed' };
        expect(await call(RPC_METHODS.DAEMON_PLUGIN_STRUCTURED_MESSAGE_ACTION_EXECUTE, raw))
            .toHaveBeenCalledWith(expect.objectContaining({ ok: false, errorCode: RPC_ERROR_CODES.FORBIDDEN }));
        expect(emitWithAck).not.toHaveBeenCalled();
        const claimedBinding = { pluginId: 'happier.channels', contributionLocalId: 'connections', occurrenceId: 'channels-current' };
        const boundRequests = [
            { ...raw, invocation: { kind: 'mountedPluginSurface', mountedBinding: claimedBinding } },
            { ...raw, invocation: { kind: 'clientPluginAction', clientActionBinding: claimedBinding } },
        ].map(request => DaemonPluginStructuredMessageActionExecuteRequestSchema.parse(request));
        for (const request of boundRequests) {
            expect(await callProjected(RPC_METHODS.DAEMON_PLUGIN_STRUCTURED_MESSAGE_ACTION_EXECUTE, request), request.invocation?.kind)
                .toHaveBeenCalledWith(expect.objectContaining({ ok: false, errorCode: RPC_ERROR_CODES.FORBIDDEN }));
            expect(emitWithAck).not.toHaveBeenCalled();
        }
        expect(await call(RPC_METHODS.DAEMON_PLUGIN_STRUCTURED_MESSAGE_ACTION_EXECUTE, boundRequests[0],
            { v: 1, machineId: f.machine.id, invocationKind: 'hostPresentedComposer', sessionIds: [] }))
            .toHaveBeenCalledWith(expect.objectContaining({ ok: false, errorCode: RPC_ERROR_CODES.FORBIDDEN }));
        expect(emitWithAck).not.toHaveBeenCalled();
        const boundWatch = { machineId: f.machine.id, callerPluginId: 'happier.channels', expectedCallerOccurrenceId: 'channels-current',
            subscriptionId: 'bound-action-read', resource: { actionRead: { ...boundRequests[1],
                qualifiedActionId: 'happier.channels/read', expectedContributorOccurrenceId: 'channels-current', requiredReadOnly: true } } };
        expect(await callProjected(RPC_METHODS.DAEMON_PLUGIN_UI_RESOURCE_WATCH_OPEN, boundWatch))
            .toHaveBeenCalledWith(expect.objectContaining({ ok: false, errorCode: RPC_ERROR_CODES.FORBIDDEN }));
        expect(emitWithAck).not.toHaveBeenCalled();
        const ownersSession = await db.session.create({ data: { accountId: f.owner.id, tag: crypto.randomUUID(),
            metadata: '{}', encryptionMode: 'plain', active: true } });
        expect(await call(RPC_METHODS.DAEMON_PLUGIN_STRUCTURED_MESSAGE_ACTION_EXECUTE, { ...raw,
            qualifiedActionId: 'acme.composer/submit', invocation: { kind: 'hostPresentedComposer',
                currentComposerIntent: { composer: { kind: 'session', sessionId: ownersSession.id }, revision: 1 } } }))
            .toHaveBeenCalledWith(expect.objectContaining({ ok: false, errorCode: RPC_ERROR_CODES.FORBIDDEN }));
        expect(emitWithAck).not.toHaveBeenCalled();
        const privateMessageRequest = DaemonPluginStructuredMessageActionExecuteRequestSchema.parse({ ...raw,
            executionSurface: 'cli', resolveClientMessageContext: true,
            messageActionReference: { v: 1, sessionId: ownersSession.id, messageId: 'private-message', observedRevision: '1' },
            invocation: { kind: 'clientPluginAction', clientActionBinding: {
                pluginId: 'acme.composer', contributionLocalId: 'submit', occurrenceId: 'composer-current',
            } } });
        const watch = { machineId: f.machine.id, callerPluginId: 'acme.composer', expectedCallerOccurrenceId: 'composer-current',
            subscriptionId: 'action-read', resource: { actionRead: { ...privateMessageRequest,
                qualifiedActionId: 'acme.composer/submit', expectedContributorOccurrenceId: 'composer-current', requiredReadOnly: true } } };
        expect(await call(RPC_METHODS.DAEMON_PLUGIN_UI_RESOURCE_WATCH_OPEN,
            { ...watch, resource: { pluginId: 'acme.composer', localId: 'ordinary-resource' } }))
            .toHaveBeenCalledWith(expect.objectContaining({ ok: true }));
        expect(emitWithAck.mock.calls.at(-1)?.[1]).not.toHaveProperty('machineAdmission.structuredMessageRouting');
        emitWithAck.mockClear();
        expect(await call(RPC_METHODS.DAEMON_PLUGIN_STRUCTURED_MESSAGE_ACTION_EXECUTE, { ...raw,
            qualifiedActionId: 'acme.composer/submit', sessionId: session.id, invocation: { kind: 'hostPresentedComposer',
                currentComposerIntent: { composer: { kind: 'session', sessionId: session.id }, revision: 1 } } }))
            .toHaveBeenCalledWith(expect.objectContaining({ ok: true }));
        expect(emitWithAck.mock.calls.at(-1)?.[1]).toMatchObject({ machineAdmission: {
            actorAccountId: requester.id, custodianAccountId: f.owner.id, role: 'use',
        } });
        emitWithAck.mockClear();
        const ownMessageReference = { v: 1, sessionId: session.id, messageId: 'requester-message', observedRevision: '1' };
        expect(await callProjected(RPC_METHODS.DAEMON_PLUGIN_STRUCTURED_MESSAGE_ACTION_EXECUTE,
            DaemonPluginStructuredMessageActionExecuteRequestSchema.parse({ ...raw,
                qualifiedActionId: 'acme.composer/message', messageActionReference: ownMessageReference,
                invocation: { kind: 'hostPresentedMessage', currentMessageIntent: ownMessageReference } })))
            .toHaveBeenCalledWith(expect.objectContaining({ ok: true }));
        expect(emitWithAck.mock.calls.at(-1)?.[1]).toMatchObject({ machineAdmission: { actorAccountId: requester.id, role: 'use' } });
        emitWithAck.mockClear();
        // Home sees only the routing projection; the complete Action stays ciphertext.
        const composerRequest = { ...raw, qualifiedActionId: 'acme.composer/submit', sessionId: session.id,
            invocation: { kind: 'hostPresentedComposer', currentComposerIntent: {
                composer: { kind: 'session', sessionId: session.id }, revision: 1 } } };
        const nonce = tweetnacl.randomBytes(tweetnacl.secretbox.nonceLength);
        const ciphertext = encodeBase64(tweetnacl.secretbox(new TextEncoder().encode(JSON.stringify(composerRequest)), nonce, f.key));
        expect(await call(RPC_METHODS.DAEMON_PLUGIN_STRUCTURED_MESSAGE_ACTION_EXECUTE, ciphertext))
            .toHaveBeenCalledWith(expect.objectContaining({ ok: false, errorCode: RPC_ERROR_CODES.FORBIDDEN }));
        expect(await call(RPC_METHODS.DAEMON_PLUGIN_STRUCTURED_MESSAGE_ACTION_EXECUTE, ciphertext,
            { v: 1, machineId: f.machine.id, invocationKind: 'hostPresentedComposer', sessionIds: [ownersSession.id] }))
            .toHaveBeenCalledWith(expect.objectContaining({ ok: false, errorCode: RPC_ERROR_CODES.FORBIDDEN }));
        expect(emitWithAck).not.toHaveBeenCalled();
        // Plain input is Home's routing authority; a valid but inconsistent
        // client header is discarded rather than imposing another decision.
        expect(await call(RPC_METHODS.DAEMON_PLUGIN_STRUCTURED_MESSAGE_ACTION_EXECUTE, composerRequest,
            { v: 1, machineId: f.machine.id, invocationKind: 'clientPluginAction', sessionIds: [] }))
            .toHaveBeenCalledWith(expect.objectContaining({ ok: true }));
        expect(emitWithAck.mock.calls.at(-1)?.[1]).toMatchObject({ machineAdmission: {
            actorAccountId: requester.id, role: 'use', structuredMessageRouting: {
                v: 1, machineId: f.machine.id, invocationKind: 'hostPresentedComposer', sessionIds: [session.id] },
        } });
        emitWithAck.mockClear();
        expect(await call(RPC_METHODS.DAEMON_PLUGIN_STRUCTURED_MESSAGE_ACTION_EXECUTE, ciphertext,
            { v: 1, machineId: f.machine.id, invocationKind: 'hostPresentedComposer', sessionIds: [session.id] }))
            .toHaveBeenCalledWith(expect.objectContaining({ ok: true }));
        expect(emitWithAck.mock.calls.at(-1)?.[1]).toMatchObject({ params: ciphertext, machineAdmission: {
            actorAccountId: requester.id, role: 'use', structuredMessageRouting: {
                v: 1, machineId: f.machine.id, invocationKind: 'hostPresentedComposer', sessionIds: [session.id] },
        } });
        const forwarded = emitWithAck.mock.calls.at(-1)?.[1];
        const context = SocketRpcMachineAdmissionContextV1Schema.parse(
            forwarded && typeof forwarded === 'object' && 'machineAdmission' in forwarded ? forwarded.machineAdmission : undefined);
        const method = `${f.machine.id}:${RPC_METHODS.DAEMON_PLUGIN_STRUCTURED_MESSAGE_ACTION_EXECUTE}`;
        const proofPayload = { version: 1 as const, machineId: f.machine.id, installationId: 'install', accountId: f.owner.id,
            rpcAdmission: { context, method } };
        const verifier = createRouteTestBuilder({ method: 'POST', path: '/v1/machines/:id/admission/verify',
            // The fake route app records only the registered handlers; it is not a full Fastify instance.
            registerRoutes: app => registerMachineAdmissionRoutes(app as unknown as Fastify) });
        const verified = await verifier.invoke({ userId: f.owner.id, params: { id: f.machine.id },
            body: { v: 1, context, method, proof: signMachineInstallationProof({ payload: proofPayload, privateKey: installation.secretKey }) } });
        expect(verified.reply.statusCode).toBe(200);
        // This computer doesn't say it reads the owner share facts, so its reply keeps the shape it knows.
        expect(verified.reply.send).toHaveBeenCalledWith({ v: 1, ok: true });
        if (mode === 'e2ee') {
            const { operationProtocolCapabilities } = await db.machine.findUniqueOrThrow({ where: { id: f.machine.id } });
            await db.machine.update({ where: { id: f.machine.id }, data: { operationProtocolCapabilities: {
                requesterExecutionIsolation: { protocolVersions: [1] }, ownerShareAdmission: { protocolVersions: [1] } } } });
            const current = await verifier.invoke({ userId: f.owner.id, params: { id: f.machine.id },
                body: { v: 1, context, method, proof: signMachineInstallationProof({ payload: proofPayload, privateKey: installation.secretKey }) } });
            expect(current.reply.send).toHaveBeenCalledWith({ v: 1, ok: true,
                receivingMachineAdmission: expect.objectContaining({ actorAccountId: requester.id, role: 'use', metadataVersion: expect.any(Number) }) });
            await db.machine.update({ where: { id: f.machine.id }, data: { operationProtocolCapabilities: operationProtocolCapabilities! } });
        }
        emitWithAck.mockClear();
        await grant(f.owner.id, f.machine.id, requester.id, 'admin');
        // Manage on the Machine cannot borrow the custodian's private Session,
        // whether the caller omits or supplies its own top-level Session.
        for (const sessionId of [undefined, session.id]) {
            const privateRequest = DaemonPluginStructuredMessageActionExecuteRequestSchema.parse({
                ...privateMessageRequest, sessionId,
                // The client-resolution shortcut requires matching selectors;
                // ordinary Action dispatch can carry both explicit references.
                ...(sessionId ? { resolveClientMessageContext: undefined } : {}),
            });
            expect(await callProjected(RPC_METHODS.DAEMON_PLUGIN_STRUCTURED_MESSAGE_ACTION_EXECUTE,
                privateRequest))
                .toHaveBeenCalledWith(expect.objectContaining({ ok: false, errorCode: RPC_ERROR_CODES.FORBIDDEN }));
            expect(await callProjected(RPC_METHODS.DAEMON_PLUGIN_UI_RESOURCE_WATCH_OPEN,
                { ...watch, resource: { actionRead: { ...privateRequest,
                    qualifiedActionId: 'acme.composer/submit', expectedContributorOccurrenceId: 'composer-current', requiredReadOnly: true } } }))
                .toHaveBeenCalledWith(expect.objectContaining({ ok: false, errorCode: RPC_ERROR_CODES.FORBIDDEN }));
            expect(emitWithAck).not.toHaveBeenCalled();
        }
        for (const request of boundRequests) {
            expect(await callProjected(RPC_METHODS.DAEMON_PLUGIN_STRUCTURED_MESSAGE_ACTION_EXECUTE, request), request.invocation?.kind)
                .toHaveBeenCalledWith(expect.objectContaining({ ok: true }));
            expect(emitWithAck.mock.calls.at(-1)?.[1]).toMatchObject({ machineAdmission: { actorAccountId: requester.id, role: 'manage' } });
        }
        expect(await callProjected(RPC_METHODS.DAEMON_PLUGIN_UI_RESOURCE_WATCH_OPEN, boundWatch))
            .toHaveBeenCalledWith(expect.objectContaining({ ok: true }));
        expect(emitWithAck.mock.calls.at(-1)?.[1]).toMatchObject({ machineAdmission: { actorAccountId: requester.id, role: 'manage' } });
        expect(await call('action.invoke', { action: { pluginId: 'happier.machine.crabbox', localId: 'install' }, input: {} }))
            .toHaveBeenCalledWith(expect.objectContaining({ ok: true }));
        expect(emitWithAck.mock.calls.at(-1)?.[1]).toMatchObject({ machineAdmission: {
            actorAccountId: requester.id, custodianAccountId: f.owner.id, role: 'manage',
        } });
        expect(await access.resolveMachineAdmission({ actorAccountId: requester.id, machineId: f.machine.id,
            actionId: 'localServices.actions.copyUrl' })).toMatchObject({ kind: 'admitted', role: 'manage' });
        await grant(f.owner.id, f.machine.id, requester.id, 'view');
        expect(await access.resolveMachineAdmission({ actorAccountId: requester.id, machineId: f.machine.id,
            actionId: 'localServices.actions.copyUrl' })).toMatchObject({ kind: 'admitted', role: 'use' });
    });

    it('admits requester-scoped sync reads while distinguishing a daemon upgrade requirement', async () => {
        const f = await fixture();
        const requester = await account();
        await grant(f.owner.id, f.machine.id, requester.id);
        expect(await access.resolveMachineAdmission({ actorAccountId: requester.id, machineId: f.machine.id,
            rpcMethod: RPC_METHODS.DAEMON_WORKSPACE_SYNC_LIST })).toMatchObject({ kind: 'admitted', role: 'use' });
        await db.machine.update({ where: { id: f.machine.id }, data: { operationProtocolCapabilities: {} } });
        // Stopped, its versions are not known: that computer is offline. Connected without them, it is outdated.
        expect(await access.resolveMachineAdmission({ actorAccountId: requester.id, machineId: f.machine.id,
            actionId: 'session.open' })).toEqual({ kind: 'denied', code: 'machine_unavailable',
            diagnostic: { reason: 'machine_offline', requiredFact: 'machine_online', remedy: 'reconnect_machine' } });
        await db.machine.update({ where: { id: f.machine.id }, data: { active: true } });
        expect(await access.resolveMachineAdmission({ actorAccountId: requester.id, machineId: f.machine.id,
            actionId: 'session.spawn_new' })).toEqual(capabilitiesUnconfirmed);
        expect(await access.resolveMachineAdmission({ actorAccountId: f.owner.id, machineId: f.machine.id,
            rpcMethod: RPC_METHODS.DAEMON_WORKSPACE_SYNC_LIST })).toMatchObject({ kind: 'admitted', actorAccountId: f.owner.id });
    });

    it('admits an installed plugin read, watch and finite Action through Use without granting plugin installation', async () => {
        const f = await fixture();
        const requester = await account();
        const actor = { actorAccountId: requester.id, machineId: f.machine.id };
        await grant(f.owner.id, f.machine.id, requester.id);
        const methods = [
            RPC_METHODS.DAEMON_MERGED_CONTRIBUTION_REGISTRY_PROJECTION_DESCRIBE,
            RPC_METHODS.DAEMON_PLUGIN_UI_RESOURCE_READ,
            RPC_METHODS.DAEMON_PLUGIN_UI_RESOURCE_WATCH_OPEN,
            RPC_METHODS.DAEMON_PLUGIN_UI_RESOURCE_WATCH_NEXT,
            RPC_METHODS.DAEMON_PLUGIN_UI_RESOURCE_WATCH_CLOSE,
            RPC_METHODS.DAEMON_PLUGIN_STRUCTURED_MESSAGE_ACTION_EXECUTE,
        ];
        for (const rpcMethod of methods) {
            expect(await access.resolveMachineAdmission({ ...actor, rpcMethod }), rpcMethod)
                .toMatchObject({ kind: 'admitted', role: 'use', actorAccountId: requester.id,
                    custodianAccountId: f.owner.id, machineId: f.machine.id });
        }
        expect(await access.resolveMachineAdmission({ ...actor, actionId: 'plugins.install' }))
            .toEqual({ kind: 'denied', code: 'unsupported_operation' });
        await inTx(tx => access.removeMachineAccessGrantInTx(tx, { actorAccountId: f.owner.id, machineId: f.machine.id,
            principal: { kind: 'account', accountId: requester.id } }));
        for (const rpcMethod of methods) {
            expect(await access.resolveMachineAdmission({ ...actor, rpcMethod }), rpcMethod)
                .toEqual({ kind: 'denied', code: 'access_denied' });
        }
    });

    it('admits installed plugin diagnostics with the exact Account for the custodian and a guest', async () => {
        const { owner, machine } = await fixture();
        const guest = await account();
        await grant(owner.id, machine.id, guest.id);
        const admit = (actorAccountId: string) => access.resolveMachineAdmission({
            actorAccountId, machineId: machine.id, rpcMethod: RPC_METHODS.DAEMON_PLUGIN_INVOCATION_LOGS_READ,
        });
        await expect(admit(owner.id)).resolves.toMatchObject({ kind: 'admitted', actorAccountId: owner.id });
        await expect(admit(guest.id)).resolves.toMatchObject({ kind: 'admitted', role: 'use',
            actorAccountId: guest.id, custodianAccountId: owner.id });
    });

    it('admits host Computer controls and raw relay Start only for the custodian and Manage grantees', async () => {
        const f = await fixture();
        const viewer = await account();
        const manager = await account();
        await grant(f.owner.id, f.machine.id, viewer.id, 'view');
        await grant(f.owner.id, f.machine.id, manager.id, 'admin');
        for (const rpcMethod of [RPC_METHODS.DAEMON_COMPUTER_ACTION_EXECUTE, RPC_METHODS.DAEMON_LIVE_STREAM_RELAY_START]) {
            expect(await access.resolveMachineAdmission({ actorAccountId: viewer.id, machineId: f.machine.id, rpcMethod }))
                .toEqual({ kind: 'denied', code: 'access_denied', requiredRole: 'manage' });
            expect(await access.resolveMachineAdmission({ actorAccountId: manager.id, machineId: f.machine.id, rpcMethod }))
                .toMatchObject({ kind: 'admitted', role: 'manage', custodianAccountId: f.owner.id });
            expect(await access.resolveMachineAdmission({ actorAccountId: f.owner.id, machineId: f.machine.id, rpcMethod }))
                .toMatchObject({ kind: 'admitted', role: 'manage' });
        }
    });

    // A raw managed acquire carries no signed root, so its controller runs it with its
    // custodian's own sign-in. Home forwards one only where Manage already means full
    // Machine control; a Use guest or a Team member relying on delegation needs the root (BL72).
    it('forwards a raw managed acquire only for the custodian and Manage grantees, refusing Use and ungranted Accounts', async () => {
        const f = await fixture();
        const guest = await account();
        const manager = await account();
        const member = await account();
        await grant(f.owner.id, f.machine.id, guest.id, 'view');
        await grant(f.owner.id, f.machine.id, manager.id, 'admin');
        const admit = (actorAccountId: string) => access.resolveMachineAdmission({ actorAccountId, machineId: f.machine.id,
            rpcMethod: MANAGED_ACQUIRE_ACTION_ID_V1 });
        expect(await admit(guest.id)).toEqual({ kind: 'denied', code: 'access_denied', requiredRole: 'manage' });
        expect(await admit(member.id)).toEqual({ kind: 'denied', code: 'access_denied' });
        expect(await admit(manager.id)).toMatchObject({ kind: 'admitted', role: 'manage', custodianAccountId: f.owner.id });
        expect(await admit(f.owner.id)).toMatchObject({ kind: 'admitted', role: 'manage' });
    });

    it('admits extension discovery with Use and profile mutations only with Manage', async () => {
        const f = await fixture();
        const viewer = await account();
        const manager = await account();
        await grant(f.owner.id, f.machine.id, viewer.id, 'view');
        await grant(f.owner.id, f.machine.id, manager.id, 'admin');
        for (const operation of ['install', 'update', 'enable', 'disable', 'remove']) {
            const actionId = `browser.extensions.${operation}`;
            expect(await access.resolveMachineAdmission({ actorAccountId: viewer.id, machineId: f.machine.id, actionId }))
                .toEqual({ kind: 'denied', code: 'access_denied', requiredRole: 'manage' });
            for (const actorAccountId of [f.owner.id, manager.id]) {
                expect(await access.resolveMachineAdmission({ actorAccountId, machineId: f.machine.id, actionId }))
                    .toMatchObject({ kind: 'admitted', role: 'manage' });
            }
        }
        for (const operation of ['list', 'openActionPopup', 'openOptions']) {
            expect(await access.resolveMachineAdmission({ actorAccountId: viewer.id, machineId: f.machine.id,
                actionId: `browser.extensions.${operation}` })).toMatchObject({ kind: 'admitted', role: 'use' });
        }
    });

    it('uses npm profile Manage admission once for public plugin publication', async () => {
        const f = await fixture();
        const viewer = await account();
        const manager = await account();
        await grant(f.owner.id, f.machine.id, viewer.id, 'view');
        await grant(f.owner.id, f.machine.id, manager.id, 'admin');
        const profileMutations = Object.keys(NpmRegistryProfileActionOutputSchemasV1)
            .filter(actionId => actionId !== 'plugins.npm_registry_profiles.list');
        for (const actionId of [...profileMutations, 'plugins.dev.publication.inspect', 'plugins.dev.publication.prepare', 'plugins.dev.publish', 'plugins.dev.publication.status']) {
            expect(await access.resolveMachineAdmission({ actorAccountId: viewer.id, machineId: f.machine.id,
                actionId })).toEqual({ kind: 'denied', code: 'access_denied', requiredRole: 'manage' });
            for (const actorAccountId of [f.owner.id, manager.id]) {
                expect(await access.resolveMachineAdmission({ actorAccountId, machineId: f.machine.id,
                    actionId })).toMatchObject({ kind: 'admitted', role: 'manage', custodianAccountId: f.owner.id });
            }
        }
        expect(await access.resolveMachineAdmission({ actorAccountId: viewer.id, machineId: f.machine.id,
            actionId: 'plugins.npm_registry_profiles.list' })).toEqual({ kind: 'denied', code: 'access_denied', requiredRole: 'manage' });
        expect(await access.resolveMachineAdmission({ actorAccountId: manager.id, machineId: f.machine.id,
            actionId: 'plugins.npm_registry_profiles.list' })).toMatchObject({ kind: 'admitted', role: 'manage' });
        expect(await access.resolveMachineAdmission({ actorAccountId: f.owner.id, machineId: f.machine.id,
            actionId: 'plugins.npm_registry_profiles.list' })).toMatchObject({ kind: 'admitted', role: 'manage' });
    });

    it('admits Use guests to their personal desktop only on requester-isolated daemons', async () => {
        const f = await fixture();
        const guest = await account();
        const outsider = await account();
        await grant(f.owner.id, f.machine.id, guest.id, 'view');
        const rpcMethod = 'daemon.computer.personal.actions.execute';
        expect(await access.resolveMachineAdmission({ actorAccountId: guest.id, machineId: f.machine.id, rpcMethod }))
            .toMatchObject({ kind: 'admitted', actorAccountId: guest.id, custodianAccountId: f.owner.id, role: 'use' });
        expect(await access.resolveMachineAdmission({ actorAccountId: outsider.id, machineId: f.machine.id, rpcMethod }))
            .toMatchObject({ kind: 'denied' });
        expect(await access.resolveMachineAdmission({ actorAccountId: f.owner.id, machineId: f.machine.id, rpcMethod }))
            .toMatchObject({ kind: 'admitted', actorAccountId: f.owner.id, role: 'manage' });
        await db.machine.update({ where: { id: f.machine.id }, data: { active: true } });
        const accountStoredContentCompatibility = evaluateAccountStoredContentCompatibility({ status: 'valid',
            declaration: CURRENT_ACCOUNT_STORED_CONTENT_COMPATIBILITY_DECLARATION });
        const emitWithAck = vi.fn(async (_event: string, _payload: unknown) => ({ protocolVersion: 1, result: { status: 'personal-desktop' } }));
        const target = { id: 'personal-computer-daemon', data: { clientType: 'machine-scoped', machineId: f.machine.id,
            verifiedMachineInstallationId: 'install', accountStoredContentCompatibility }, timeout: () => ({ emitWithAck }) };
        const io = createSocketRoomDiscoveryHarness(async room => room === target.id
            || room === `rpc:${f.owner.id}:${f.machine.id}:${rpcMethod}` ? [target] : []);
        const caller = createAuthenticatedFakeSocket({ data: { accountStoredContentCompatibility, authAuthority: 'present_user' } });
        rpcHandler(guest.id, caller as unknown as Socket, { io });
        const reply = vi.fn();
        await getSocketHandler(caller, SOCKET_RPC_EVENTS.CALL)({ method: `${f.machine.id}:${rpcMethod}`,
            params: { sessionId: 'guest-session', actionId: 'computer.targets.list', input: { machineId: f.machine.id } } }, reply);
        expect(reply).toHaveBeenCalledWith(expect.objectContaining({ ok: true }));
        expect(emitWithAck.mock.calls[0]?.[1]).toMatchObject({
            callerAuthority: 'present_user', machineAdmission: { actorAccountId: guest.id, custodianAccountId: f.owner.id, role: 'use' },
        });
        await db.machine.update({ where: { id: f.machine.id }, data: { active: true, operationProtocolCapabilities: {} } });
        expect(await access.resolveMachineAdmission({ actorAccountId: guest.id, machineId: f.machine.id, rpcMethod }))
            .toEqual(capabilitiesUnconfirmed);
    });

    it('mints personal viewer grants only from the installed own-source admission for that guest and Home', async () => {
        const f = await fixture();
        const guest = await account();
        const other = await account();
        await grant(f.owner.id, f.machine.id, guest.id, 'view');
        const installation = tweetnacl.sign.keyPair();
        await db.machine.update({ where: { id: f.machine.id }, data: { active: true, installationPublicKey: new Uint8Array(installation.publicKey) } });
        const homeServerIdentityId = await getOrCreateServerIdentityId();
        if (!homeServerIdentityId) throw new Error('Home identity unavailable');
        const payload = { version: 1 as const, machineId: f.machine.id, installationId: 'install', accountId: f.owner.id,
            liveStreamSourceAdmission: { homeServerIdentityId, actorAccountId: guest.id,
                streamFamily: 'screen', sourceId: 'guest-source', sourceOccurrenceId: 'guest-occurrence' } };
        const sourceAdmission = { payload, proof: signMachineInstallationProof({ payload, privateKey: installation.secretKey }) };
        const signing = tweetnacl.sign.keyPair();
        const body = { machineId: f.machine.id, targetMachineId: f.machine.id, flowKind: 'live_stream', routeKind: 'server_relay',
            ttlMs: 60_000, viewerSocketId: 'guest-tab', sourceAdmission,
            scope: { kind: 'live_stream', streamId: 'personal-stream', streamFamily: 'screen', sourceId: 'guest-source' } };
        const route = createRouteTestBuilder({ method: 'POST', path: '/v1/machines/peer/mediation/route-grants',
            defaultRequest: { body }, registerRoutes: app => registerPeerMediationGrantRoutes(app, { env: {
                [FEATURE_ENV_KEYS.machinesLiveStreamServerRoutedEnabled]: 'true',
                [FEATURE_ENV_KEYS.machinesLiveStreamServerRoutedMaxBitrateBps]: '64000',
                [FEATURE_ENV_KEYS.machinesLiveStreamServerRoutedMaxFramesPerSecond]: '12',
                [FEATURE_ENV_KEYS.machinesLiveStreamServerRoutedMaxFrameBytes]: '32000',
                [FEATURE_ENV_KEYS.machinesLiveStreamServerRoutedMaxDurationMs]: '60000',
                [FEATURE_ENV_KEYS.machinesLiveStreamServerRoutedMaxTotalBytes]: '128000',
                [FEATURE_ENV_KEYS.machinesLiveStreamServerRoutedMaxConcurrentStreamsPerAccount]: '2',
                [FEATURE_ENV_KEYS.machinesLiveStreamServerRoutedMaxConcurrentStreamsPerSocket]: '1',
                [FEATURE_ENV_KEYS.machinesLiveStreamServerRoutedMaxConcurrentStreamsPerMachine]: '1',
                [FEATURE_ENV_KEYS.peerMediationRouteGrantSigningKeyId]: 'personal-stream-key',
                [FEATURE_ENV_KEYS.peerMediationRouteGrantSigningPrivateKey]: Buffer.from(signing.secretKey).toString('base64url'),
            }, verifyViewerSocketOwnership: async ({ accountId, socketId }) => accountId === guest.id && socketId === 'guest-tab' }) });
        const invoke = async (changed: Partial<typeof body> = {}, userId = guest.id) =>
            (await route.invoke({ userId, authAuthority: 'present_user', body: { ...body, ...changed } })).response;
        const { result, readSnapshots, writeTransactions } = await captureSqliteTransactionModes('Machine', () => invoke());
        expect({ readSnapshots, writeTransactions }).toEqual({ readSnapshots: 1, writeTransactions: 0 });
        expect(result).toMatchObject({ ok: true, relayAuthorization: { payload: { v: 2, accountId: f.owner.id,
            viewerAccountId: guest.id, sourceMachineInstallationId: 'install', personalSourceAdmission: payload.liveStreamSourceAdmission } } });
        for (const sourceId of ['owner-source', 'other-person-source']) {
            expect(await invoke({ scope: { ...body.scope, sourceId } })).toMatchObject({ ok: false, reasonCode: 'capture_source_denied' });
        }
        expect(await invoke({}, other.id)).toMatchObject({ ok: false });
        const changedPayload = { ...payload, liveStreamSourceAdmission: { ...payload.liveStreamSourceAdmission, actorAccountId: other.id } };
        expect(await invoke({ sourceAdmission: { payload: changedPayload, proof: sourceAdmission.proof } }))
            .toMatchObject({ ok: false, reasonCode: 'capture_source_denied' });
        const wrongHome = { ...payload, liveStreamSourceAdmission: { ...payload.liveStreamSourceAdmission, homeServerIdentityId: 'another-home' } };
        expect(await invoke({ sourceAdmission: { payload: wrongHome, proof: signMachineInstallationProof({ payload: wrongHome, privateKey: installation.secretKey }) } }))
            .toMatchObject({ ok: false, reasonCode: 'capture_source_denied' });
        await db.machine.update({ where: { id: f.machine.id }, data: { installationId: 'replacement' } });
        expect(await invoke()).toMatchObject({ ok: false, reasonCode: 'capture_source_denied' });
    });

    it('publishes a validated replacement without replaying: one write-boundary read and no terminal rereads', async () => {
        const f = await fixture();
        const replacement = await db.machine.create({ data: { id: crypto.randomUUID(), accountId: f.owner.id,
            metadata: f.machine.metadata, daemonState: f.machine.daemonState, dataEncryptionKey: f.machine.dataEncryptionKey,
            installationId: f.machine.installationId } });
        expect(await validateMachineReplacement({ accountId: f.owner.id, oldMachine: f.machine, replacementMachine: replacement,
            replacementMachineId: replacement.id, source: 'automatic' })).toEqual({ ok: true });
        const reads: string[] = [];
        await inTx(async tx => {
            const observed = observePrismaReads(tx, ['machine']);
            await applyMachineReplacement({ tx: observed.tx, accountId: f.owner.id, oldMachineId: f.machine.id,
                replacementMachineId: replacement.id, source: 'automatic', reason: 'machine_rotation', actorUserId: null });
            reads.push(...observed.reads);
        });
        expect((await db.machine.findUniqueOrThrow({ where: { id: f.machine.id } })).replacedByMachineId).toBe(replacement.id);
        expect(reads).toEqual(['machine.findMany']);
    });

    it('refuses old-client protected requests before dispatch to a daemon without requester isolation enforcement', async () => {
        const f = await fixture();
        const requester = await account();
        await db.machine.update({ where: { id: f.machine.id }, data: { active: true, operationProtocolCapabilities: {} } });
        // Observed producers: cli-v0.2.17 / cli-v0.2.17-preview.1 at
        // a2c45c86804b24e60ac0b76146a3ef36dfcaa15b; moving ../0.2 at
        // 285ee7c5acb3bea1489896a254e4445f2483a213. Those daemons have no
        // requesterExecutionIsolation leaf. Their callers supply no new authority.
        const vectors = [
            { method: 'bash', params: { command: 'printf synthetic-private-probe', cwd: '/tmp' } },
            { method: 'readFile', params: { path: '/tmp/synthetic-private-file' } },
            { method: 'daemon.filesystem.readFile', params: { rootPath: '/tmp', path: 'synthetic-private-file' } },
            { method: 'daemon.terminal.ensure', params: { terminalKey: 'old-client', cwd: '/tmp', initialCommand: 'true' } },
            { method: 'daemon.mcpServers.test', params: { t: 'draft', machineId: f.machine.id, directory: '/tmp',
                server: { id: 'probe', name: 'probe', transport: 'stdio', stdio: { command: 'true', args: [] }, env: {},
                    createdAt: 1, updatedAt: 1 } } },
        ];
        const accountStoredContentCompatibility = evaluateAccountStoredContentCompatibility({ status: 'valid',
            declaration: CURRENT_ACCOUNT_STORED_CONTENT_COMPATIBILITY_DECLARATION });
        const emitWithAck = vi.fn(async () => ({ status: 'old-daemon-effect' }));
        const target = { id: 'predecessor-daemon', data: { clientType: 'machine-scoped', machineId: f.machine.id,
            verifiedMachineInstallationId: 'install', accountStoredContentCompatibility }, timeout: () => ({ emitWithAck }) };
        const io = createSocketRoomDiscoveryHarness(async room => room === target.id || vectors.some(vector =>
            room === `rpc:${f.owner.id}:${f.machine.id}:${vector.method}`) ? [target] : []);
        const call = async (actorAccountId: string, vector: typeof vectors[number],
            authAuthority: 'present_user' | 'account_automation' = 'present_user') => {
            // Socket authentication, not the RPC body, supplies this authority.
            const socket = createAuthenticatedFakeSocket({ data: { accountStoredContentCompatibility, authAuthority } });
            rpcHandler(actorAccountId, socket as unknown as Socket, { io });
            const reply = vi.fn();
            await getSocketHandler(socket, SOCKET_RPC_EVENTS.CALL)({ method: `${f.machine.id}:${vector.method}`, params: vector.params }, reply);
            return reply;
        };
        for (const level of ['view', 'admin'] as const) {
            await grant(f.owner.id, f.machine.id, requester.id, level);
            for (const vector of vectors) {
                expect(await call(requester.id, vector), vector.method).toHaveBeenCalledWith(expect.objectContaining({
                    ok: false, errorCode: RPC_ERROR_CODES.FORBIDDEN,
                }));
                expect(emitWithAck, vector.method).not.toHaveBeenCalled();
            }
            for (const actionId of ['session.spawn_new', 'session.open']) {
                expect(await access.resolveMachineAdmission({ actorAccountId: requester.id, machineId: f.machine.id, actionId }))
                    .toEqual(capabilitiesUnconfirmed);
                expect(await access.resolveMachineAdmission({ actorAccountId: requester.id, machineId: f.machine.id,
                    actionId, callerAuthority: 'account_automation' }))
                    .toEqual(capabilitiesUnconfirmed);
            }
        }
        expect(await call(f.owner.id, vectors[0]!, 'account_automation')).toHaveBeenCalledWith({
            ok: true, result: { status: 'old-daemon-effect' },
        });
        expect(emitWithAck).toHaveBeenCalledTimes(1);
        const sessionActionOrigin = SessionActionRpcOriginV1Schema.parse({ v: 1,
            caller: { kind: 'session', sessionId: crypto.randomUUID(), starterDepth: 0, turnDepth: 0 },
            sourceTurnId: 'verified-source-turn', callerPermissionMode: null, requestId: crypto.randomUUID() });
        // An old receiver cannot enforce genuine Session source custody.
        // Ordinary owner automation remains available; the Agent raw deputy does not.
        expect(await access.resolveMachineAdmission({ actorAccountId: f.owner.id, machineId: f.machine.id,
            rpcMethod: RPC_METHODS.BASH, callerAuthority: 'present_user', sessionActionOrigin }))
            .toEqual(capabilitiesUnconfirmed);
        for (const actionId of ['session.spawn_new', 'session.open']) {
            expect(await access.resolveMachineAdmission({ actorAccountId: f.owner.id, machineId: f.machine.id,
                actionId, callerAuthority: 'account_automation', sessionActionOrigin })).toMatchObject({ kind: 'admitted' });
            expect(await access.resolveMachineAdmission({ actorAccountId: f.owner.id, machineId: f.machine.id,
                actionId, operationRpcMethod: RPC_METHODS.BASH, callerAuthority: 'account_automation', sessionActionOrigin }))
                .toEqual(capabilitiesUnconfirmed);
            expect(await access.resolveMachineAdmission({ actorAccountId: f.owner.id, machineId: f.machine.id,
                actionId, rpcMethod: RPC_METHODS.BASH, callerAuthority: 'account_automation', sessionActionOrigin }))
                .toEqual(capabilitiesUnconfirmed);
        }
        expect(await call(f.owner.id, vectors[0]!)).toHaveBeenCalledWith({ ok: true, result: { status: 'old-daemon-effect' } });
        expect(emitWithAck).toHaveBeenCalledTimes(2);
        expect(await access.resolveMachineAdmission({ actorAccountId: requester.id, machineId: f.machine.id,
            rpcMethod: RPC_METHODS.CAPABILITIES_DESCRIBE })).toMatchObject({ kind: 'admitted' });
        // The supported predecessor also retains an owned pre-installation
        // user-scoped carrier. Missing member support does not block its owner.
        await db.machine.update({ where: { id: f.machine.id }, data: { installationId: null } });
        target.data.clientType = 'user-scoped';
        expect(await call(f.owner.id, vectors[0]!, 'account_automation')).toHaveBeenCalledWith({
            ok: true, result: { status: 'old-daemon-effect' },
        });
        expect(emitWithAck).toHaveBeenCalledTimes(3);
        expect(await call(f.owner.id, vectors[0]!)).toHaveBeenCalledWith({ ok: true, result: { status: 'old-daemon-effect' } });
        expect(emitWithAck).toHaveBeenCalledTimes(4);
    });

    it('refuses protected predecessor Session RPC on a foreign physical Machine before dispatch', async () => {
        const f = await fixture();
        const requester = await account();
        await grant(f.owner.id, f.machine.id, requester.id);
        await db.machine.update({ where: { id: f.machine.id }, data: { active: true, operationProtocolCapabilities: {} } });
        const accountStoredContentCompatibility = evaluateAccountStoredContentCompatibility({ status: 'missing' });
        const createSessionTarget = async (accountId: string) => {
            const session = await db.session.create({ data: { id: crypto.randomUUID(), accountId, tag: crypto.randomUUID(),
                metadata: '{}', encryptionMode: 'plain', active: true } });
            await db.accessKey.create({ data: { accountId, machineId: f.machine.id, sessionId: session.id,
                data: MACHINE_PLAIN_DATA_KEY_MARKER } });
            const emitWithAck = vi.fn(async () => ({ status: 'predecessor-session-effect' }));
            const target = { id: `session-${session.id}`, data: { clientType: 'session-scoped', userId: accountId,
                sessionId: session.id, sessionScopedBinding: { sessionId: session.id, machineId: f.machine.id, proof: 'machine-access-key' },
                accountStoredContentCompatibility }, timeout: () => ({ emitWithAck }) };
            const io = createSocketRoomDiscoveryHarness(async room => room === target.id ||
                room.startsWith(`rpc:${accountId}:${session.id}:`) ? [target] : []);
            const call = async (rpcMethod: string, options: Readonly<{ transferRouting?: boolean; sessionOrigin?: boolean;
                authority?: 'present_user' | 'account_automation' }> = {}) => {
                const socket = createAuthenticatedFakeSocket({ data: { accountStoredContentCompatibility, clientType: 'user-scoped',
                    authAuthority: options.authority ?? 'present_user',
                    ...(options.sessionOrigin ? { clientType: 'session-scoped', sessionId: session.id, userId: accountId,
                        sessionScopedBinding: target.data.sessionScopedBinding } : {}) } });
                rpcHandler(accountId, socket as unknown as Socket, { io });
                const reply = vi.fn();
                await getSocketHandler(socket, SOCKET_RPC_EVENTS.CALL)({ method: `${session.id}:${rpcMethod}`,
                    params: {}, ...(options.transferRouting ? { transferRouting: { method: rpcMethod,
                        t: 'session_attachment_download_v1', sessionId: session.id } } : {}) }, reply);
                return reply;
            };
            return { call, emitWithAck };
        };
        // These handlers are installed by the actual predecessor's
        // rpc/handlers/registerSessionHandlers.ts, independently of fresh spawn.
        const foreign = await createSessionTarget(requester.id);
        for (const method of [RPC_METHODS.BASH, 'ripgrep', RPC_METHODS.DIFFTASTIC]) {
            expect(await foreign.call(method), method).toHaveBeenCalledWith(expect.objectContaining({
                ok: false, errorCode: RPC_ERROR_CODES.FORBIDDEN,
            }));
            expect(foreign.emitWithAck).not.toHaveBeenCalled();
        }
        expect(await foreign.call(RPC_METHODS.DAEMON_TRANSFER_DOWNLOAD_INIT, { transferRouting: true })).toHaveBeenCalledWith({
            ok: true, result: { status: 'predecessor-session-effect' },
        });
        foreign.emitWithAck.mockClear();
        expect(await foreign.call(RPC_METHODS.CAPABILITIES_DESCRIBE)).toHaveBeenCalledWith({
            ok: true, result: { status: 'predecessor-session-effect' },
        });
        // The daemon may upgrade while this older Session process survives.
        // Its new Machine advertisement is not evidence about this receiver.
        await db.machine.update({ where: { id: f.machine.id }, data: {
            operationProtocolCapabilities: { requesterExecutionIsolation: { protocolVersions: [1] } },
        } });
        expect(await foreign.call(RPC_METHODS.BASH)).toHaveBeenCalledWith(expect.objectContaining({
            ok: false, errorCode: RPC_ERROR_CODES.FORBIDDEN,
        }));
        expect(foreign.emitWithAck).toHaveBeenCalledTimes(1);
        const owned = await createSessionTarget(f.owner.id);
        expect(await owned.call(RPC_METHODS.BASH, { sessionOrigin: true })).toHaveBeenCalledWith(expect.objectContaining({
            ok: false, errorCode: RPC_ERROR_CODES.FORBIDDEN,
        }));
        expect(owned.emitWithAck).not.toHaveBeenCalled();
        for (const authority of ['present_user', 'account_automation'] as const) {
            expect(await owned.call(RPC_METHODS.BASH, { authority })).toHaveBeenCalledWith({
                ok: true, result: { status: 'predecessor-session-effect' },
            });
        }
        expect(owned.emitWithAck).toHaveBeenCalledTimes(2);
    });

    it('withdraws only protected member operations and reads their enforcement capability in the existing admission query', async () => {
        const f = await fixture();
        const requester = await account();
        await db.machine.update({ where: { id: f.machine.id }, data: { active: true, operationProtocolCapabilities: {} } });
        await grant(f.owner.id, f.machine.id, requester.id, 'admin');
        const actor = { actorAccountId: requester.id, machineId: f.machine.id };
        const methods = [
            RPC_METHODS.BASH,
            RPC_METHODS.DAEMON_TERMINAL_ENSURE, RPC_METHODS.DAEMON_TERMINAL_LIST,
            RPC_METHODS.DAEMON_TERMINAL_STREAM_READ_BYTES,
            RPC_METHODS.DAEMON_TERMINAL_STREAM_ACK, RPC_METHODS.DAEMON_TERMINAL_STREAM_INPUT,
            RPC_METHODS.DAEMON_TERMINAL_INPUT, RPC_METHODS.DAEMON_TERMINAL_RESIZE,
            RPC_METHODS.DAEMON_TERMINAL_RESTART, RPC_METHODS.DAEMON_TERMINAL_CLOSE,
            RPC_METHODS.READ_FILE, RPC_METHODS.WRITE_FILE, RPC_METHODS.STAT_FILE,
            RPC_METHODS.LIST_DIRECTORY, RPC_METHODS.GET_DIRECTORY_TREE, RPC_METHODS.CREATE_DIRECTORY,
            RPC_METHODS.RENAME_PATH, RPC_METHODS.DELETE_PATH, RPC_METHODS.COPY_PATH,
            RPC_METHODS.DAEMON_FILESYSTEM_LIST_ROOTS, RPC_METHODS.DAEMON_FILESYSTEM_READ_FILE,
            RPC_METHODS.DAEMON_FILESYSTEM_WRITE_FILE, RPC_METHODS.DAEMON_FILESYSTEM_LIST_DIRECTORY,
            RPC_METHODS.DAEMON_FILESYSTEM_GET_DIRECTORY_TREE, RPC_METHODS.DAEMON_FILESYSTEM_CREATE_DIRECTORY,
            RPC_METHODS.DAEMON_FILESYSTEM_RENAME, RPC_METHODS.DAEMON_FILESYSTEM_DELETE,
            RPC_METHODS.DAEMON_FILESYSTEM_COPY, RPC_METHODS.DAEMON_FILESYSTEM_UPLOAD,
            RPC_METHODS.DAEMON_FILESYSTEM_DOWNLOAD, RPC_METHODS.DAEMON_FILESYSTEM_TRANSFER_CANCEL,
            RPC_METHODS.DAEMON_TRANSFER_UPLOAD_INIT, RPC_METHODS.DAEMON_TRANSFER_UPLOAD_CHUNK,
            RPC_METHODS.DAEMON_TRANSFER_UPLOAD_FINALIZE, RPC_METHODS.DAEMON_TRANSFER_UPLOAD_ABORT,
            RPC_METHODS.DAEMON_TRANSFER_DOWNLOAD_INIT, RPC_METHODS.DAEMON_TRANSFER_DOWNLOAD_CHUNK,
            RPC_METHODS.DAEMON_TRANSFER_DOWNLOAD_FINALIZE, RPC_METHODS.DAEMON_TRANSFER_DOWNLOAD_ABORT,
            RPC_METHODS.DAEMON_WORKSPACE_FILES_LIST, RPC_METHODS.DAEMON_WORKSPACE_FILES_SEARCH,
            RPC_METHODS.DAEMON_WORKSPACE_FILES_REPLACE_PREVIEW, RPC_METHODS.DAEMON_WORKSPACE_FILES_REPLACE_APPLY,
            RPC_METHODS.DAEMON_LSP_SYNC, RPC_METHODS.DAEMON_LSP_QUERY, RPC_METHODS.DAEMON_LSP_WATCH,
            RPC_METHODS.DAEMON_LSP_RESTART, RPC_METHODS.DAEMON_LSP_RENAME_APPLY,
            RPC_METHODS.DAEMON_LSP_FILE_RENAME_APPLY, RPC_METHODS.DAEMON_LSP_CODE_ACTION_APPLY,
            RPC_METHODS.DAEMON_LSP_FORMAT_APPLY, RPC_METHODS.DAEMON_LSP_IMPORTS_ORGANIZE_APPLY,
            RPC_METHODS.SCM_FILE_READ, RPC_METHODS.DIFFTASTIC, RPC_METHODS.DAEMON_MCP_SERVERS_TEST,
            RPC_METHODS.DAEMON_PROJECTS_PREPARE, RPC_METHODS.DAEMON_PROJECTS_SCRIPT_RUN,
            RPC_METHODS.DAEMON_PROJECTS_COMPUTE_EXEC,
        ];
        for (const rpcMethod of methods) {
            expect(await access.resolveMachineAdmission({ ...actor, rpcMethod }), rpcMethod)
                .toEqual(capabilitiesUnconfirmed);
        }
        await db.machine.update({ where: { id: f.machine.id }, data: {
            operationProtocolCapabilities: { requesterExecutionIsolation: { protocolVersions: [1] } },
            operationProtocolCapabilitiesRevision: 1,
        } });
        for (const rpcMethod of methods) {
            expect(await access.resolveMachineAdmission({ ...actor, rpcMethod }), rpcMethod).toMatchObject({ kind: 'admitted' });
        }
        const admitted = await inTx(async tx => {
            const observed = observePrismaReads(tx, ['machine']);
            const value = await access.resolveMachineAdmissionInTx(observed.tx, { ...actor, rpcMethod: RPC_METHODS.BASH });
            return { value, reads: observed.reads };
        });
        expect(admitted).toMatchObject({ value: { kind: 'admitted' }, reads: ['machine.findMany'] });
        await db.machine.update({ where: { id: f.machine.id }, data: {
            operationProtocolCapabilities: { requesterExecutionIsolation: { protocolVersions: [2] }, sessionSpawn: { protocolVersions: [1] } },
        } });
        expect(await access.resolveMachineAdmission({ ...actor, rpcMethod: RPC_METHODS.BASH }))
            .toEqual(capabilitiesUnconfirmed);
        expect(await access.resolveMachineAdmission({ ...actor, rpcMethod: RPC_METHODS.CAPABILITIES_DESCRIBE }))
            .toMatchObject({ kind: 'admitted' });
    });

    // Admission of a signed own-work Fork never opens its operands; the parent's Session
    // authority is what keeps another person's Session out of reach.
    it('keeps the owner\'s Session out of a Use guest\'s admitted signed Fork', async () => {
        const f = await fixture();
        const guest = await account();
        await grant(f.owner.id, f.machine.id, guest.id, 'view');
        expect(await access.resolveMachineAdmission({ machineId: f.machine.id, actorAccountId: guest.id, actionId: 'session.fork' }))
            .toMatchObject({ kind: 'admitted', role: 'use' });
        const ownerSession = await db.session.create({ data: { accountId: f.owner.id, tag: crypto.randomUUID(), metadata: '{}', encryptionMode: 'plain', active: false } });
        const guestSession = await db.session.create({ data: { accountId: guest.id, tag: crypto.randomUUID(), metadata: '{}', encryptionMode: 'plain', active: false } });
        const authentication = { env: process.env, authority: 'present_user' as const, authenticationEvidence: undefined };
        expect(await resolveSessionAccessForOperation(db, { accountId: guest.id, sessionId: ownerSession.id, authentication }))
            .not.toMatchObject({ status: 'allowed' });
        expect(await resolveSessionAccessForOperation(db, { accountId: guest.id, sessionId: guestSession.id, authentication }))
            .toMatchObject({ status: 'allowed' });
    });

    it.each([
        ['mcp.servers.test', null],
        ['session.fork', RPC_METHODS.SESSION_FORK],
    ] as const)('admits a Use guest\'s signed own-work %s; private raw routes keep their policy', async (actionId, custodianRawMethod) => {
        const f = await fixture();
        const requester = await account();
        const outsider = await account();
        await grant(f.owner.id, f.machine.id, requester.id, 'view');
        const input = { machineId: f.machine.id, actionId };
        expect(await access.resolveMachineAdmission({ ...input, actorAccountId: requester.id }))
            .toMatchObject({ kind: 'admitted', actorAccountId: requester.id, custodianAccountId: f.owner.id, role: 'use' });
        expect(await access.resolveMachineAdmission({ ...input, actorAccountId: outsider.id }))
            .toMatchObject({ kind: 'denied', code: 'access_denied' });
        if (custodianRawMethod) expect(await access.resolveMachineAdmission({ machineId: f.machine.id, actorAccountId: requester.id,
            rpcMethod: custodianRawMethod })).toMatchObject({ kind: 'denied', code: 'custodian_only' });
        // Found reads native configuration as the daemon user; it stays the custodian's.
        expect(await access.resolveMachineAdmission({ machineId: f.machine.id, actorAccountId: requester.id, actionId: 'mcp.found.list' }))
            .toMatchObject({ kind: 'denied', code: 'custodian_only' });
    });

    it.each(['github.star.status', 'github.star'] as const)('reserves signed %s for the Machine custodian', async (actionId) => {
        const { SignedRootActionIdSchema, getActionSpec } = await import('@happier-dev/protocol/actions/actionSpecs');
        expect(SignedRootActionIdSchema.safeParse(actionId).success).toBe(true);
        expect(getActionSpec(actionId).originalExecution?.machineAdmission).toEqual('custodian_only');
        const f = await fixture();
        const guest = await account();
        await grant(f.owner.id, f.machine.id, guest.id, 'view');
        const input = { machineId: f.machine.id, actionId };
        expect(await access.resolveMachineAdmission({ ...input, actorAccountId: guest.id }))
            .toEqual({ kind: 'denied', code: 'custodian_only' });
        expect(await access.resolveMachineAdmission({ ...input, actorAccountId: f.owner.id }))
            .toMatchObject({ kind: 'admitted', custodianAccountId: f.owner.id });
    });

    it.each([
        ['execution.run.stream.read', 'EXECUTION_RUN_STREAM_READ', 'custodian_only'],
        ['execution.run.stream.cancel', 'EXECUTION_RUN_STREAM_CANCEL', 'custodian_only'],
        ['execution.run.cancel_turn', 'EXECUTION_RUN_CANCEL_TURN_V1', 'custodian_only'],
        ['execution.run.stop', 'EXECUTION_RUN_STOP', 'use'],
        ['execution.run.get', 'EXECUTION_RUN_GET', 'use'],
        ['execution.run.wait', 'EXECUTION_RUN_WAIT', 'use'],
    ] as const)('admits signed own-Run %s at Use and keeps the raw RPC policy', async (actionId, method, rawRole) => {
        const f = await fixture();
        const requester = await account();
        const input = { machineId: f.machine.id, actorAccountId: requester.id, actionId };
        const admitted = { kind: 'admitted', role: 'use', actorAccountId: requester.id, custodianAccountId: f.owner.id };
        expect(await access.resolveMachineAdmission({ ...input, actorAccountId: f.owner.id }))
            .toMatchObject({ kind: 'admitted', role: 'manage', actorAccountId: f.owner.id });
        expect(await access.resolveMachineAdmission(input)).toEqual({ kind: 'denied', code: 'access_denied' });
        await grant(f.owner.id, f.machine.id, requester.id);
        expect(await access.resolveMachineAdmission({ ...input, actionId: 'machines.command.run' }))
            .toEqual({ kind: 'denied', code: 'access_denied', requiredRole: 'manage' });
        expect(await access.resolveMachineAdmission({ machineId: f.machine.id, actorAccountId: requester.id, rpcMethod: SESSION_RPC_METHODS[method] }))
            .toMatchObject(rawRole === 'use' ? admitted : { kind: 'denied', code: 'custodian_only' });
        expect(await access.resolveMachineAdmission(input)).toMatchObject(admitted);
        await inTx(tx => access.removeMachineAccessGrantInTx(tx, { actorAccountId: f.owner.id, machineId: f.machine.id,
            principal: { kind: 'account', accountId: requester.id } }));
        expect(await access.resolveMachineAdmission(input)).toEqual({ kind: 'denied', code: 'access_denied' });
    });

    it('keeps reviewed composite role separate from actual Session child operation support', async () => {
        const f = await fixture();
        const requester = await account();
        await grant(f.owner.id, f.machine.id, requester.id);
        await db.machine.update({ where: { id: f.machine.id }, data: { active: true, operationProtocolCapabilities: {} } });
        const operation = { machineId: f.machine.id, requiredRole: 'use' as const };
        for (const operationRpcMethod of [RPC_METHODS.SPAWN_HAPPY_SESSION, RPC_METHODS.SPAWN_HAPPY_SESSION_PROVIDER_SAFE,
            RPC_METHODS.SESSION_SPAWN_NEW, RPC_METHODS.DAEMON_SESSION_CREATION_DIRECTORY_PREFLIGHT,
            RPC_METHODS.DAEMON_SESSION_CREATION_PREPARE]) {
            expect(await access.resolveMachineAdmission({ ...operation, actorAccountId: requester.id, operationRpcMethod }), operationRpcMethod)
                .toEqual(capabilitiesUnconfirmed);
            expect(await access.resolveMachineAdmission({ ...operation, actorAccountId: f.owner.id, operationRpcMethod }))
                .toMatchObject({ kind: 'admitted' });
        }
        await db.machine.update({ where: { id: f.machine.id }, data: {
            operationProtocolCapabilities: { requesterExecutionIsolation: { protocolVersions: [1] } },
        } });
        expect(await access.resolveMachineAdmission({ ...operation, actorAccountId: requester.id,
            operationRpcMethod: RPC_METHODS.SESSION_SPAWN_NEW })).toMatchObject({ kind: 'admitted' });
    });

    it('admits reachability inspect (native firewall CHECK) only for the custodian and Manage grantees', async () => {
        const f = await fixture();
        const user = await account();
        const manager = await account();
        await grant(f.owner.id, f.machine.id, user.id, 'view');
        await grant(f.owner.id, f.machine.id, manager.id, 'admin');
        for (const request of [{ rpcMethod: RPC_METHODS.MACHINES_REACHABILITY_INSPECT }, { actionId: 'machines.reachability.inspect' }]) {
            expect(await access.resolveMachineAdmission({ actorAccountId: user.id, machineId: f.machine.id, ...request }))
                .toEqual({ kind: 'denied', code: 'access_denied', requiredRole: 'manage' });
            expect(await access.resolveMachineAdmission({ actorAccountId: manager.id, machineId: f.machine.id, ...request }))
                .toMatchObject({ kind: 'admitted', role: 'manage', custodianAccountId: f.owner.id });
            expect(await access.resolveMachineAdmission({ actorAccountId: f.owner.id, machineId: f.machine.id, ...request }))
                .toMatchObject({ kind: 'admitted', role: 'manage' });
        }
    });

    it('keeps owned and foreign admission decisions in one mixed batch, including refusals', async () => {
        const owned = await fixture();
        const shared = await fixture();
        const hidden = await fixture();
        await grant(shared.owner.id, shared.machine.id, owned.owner.id);
        const revoked = await db.machine.create({ data: { ...owned.machine, id: crypto.randomUUID(), revokedAt: new Date() } });
        const missingId = crypto.randomUUID();
        const read = () => inTx(tx => access.resolveMachineAdmissionsInTx(tx, { actorAccountId: owned.owner.id,
            machineIds: [owned.machine.id, shared.machine.id, hidden.machine.id, revoked.id, missingId] }));
        const admitted = await read();
        expect(admitted.get(owned.machine.id)).toMatchObject({ kind: 'admitted', role: 'manage', custodianAccountId: owned.owner.id });
        expect(admitted.get(shared.machine.id)).toMatchObject({ kind: 'admitted', role: 'use', custodianAccountId: shared.owner.id });
        expect(admitted.get(hidden.machine.id)).toEqual({ kind: 'denied', code: 'access_denied' });
        expect(admitted.get(revoked.id)).toEqual({ kind: 'denied', code: 'machine_unavailable',
            diagnostic: { reason: 'machine_revoked', requiredFact: 'machine_registration', remedy: 'register_machine' } });
        expect(admitted.get(missingId)).toEqual({ kind: 'denied', code: 'access_denied' });
        await inTx(tx => access.removeMachineAccessGrantInTx(tx, { actorAccountId: shared.owner.id,
            machineId: shared.machine.id, principal: { kind: 'account', accountId: owned.owner.id } }));
        await db.account.update({ where: { id: owned.owner.id }, data: { status: 'suspended' } });
        const refused = await read();
        expect(refused.get(owned.machine.id)).toEqual({ kind: 'denied', code: 'access_denied' });
        expect(refused.get(shared.machine.id)).toEqual({ kind: 'denied', code: 'access_denied' });
    });

    it.each(['plain', 'e2ee'] as const)('admits a signed Session message carrier for Can use without opening custodian RPC (%s)', async mode => {
        const f = await fixture(mode);
        const requester = await account(mode);
        const unrelated = await account(mode);
        await grant(f.owner.id, f.machine.id, requester.id);
        const admit = (actorAccountId: string) => inTx(tx => resolveExternalActionExecutionMachineAdmissionInTx(tx, {
            actorAccountId, machineId: f.machine.id, actionId: SESSION_MESSAGE_SEND_ACTION_ID_V1,
            authentication: { authenticationAuthority: 'present_user' },
        }));
        expect(await admit(f.owner.id)).toMatchObject({ kind: 'admitted', role: 'manage', actorAccountId: f.owner.id });
        expect(await admit(unrelated.id)).toEqual({ kind: 'denied', code: 'access_denied' });
        if (mode === 'e2ee') {
            expect(await admit(requester.id)).toEqual({ kind: 'denied', code: 'recipient_key_pending' });
            const census = await inTx(tx => access.readMachineRecipientCensusInTx(tx, { actorAccountId: f.owner.id, machineId: f.machine.id }));
            if ('kind' in census) throw new Error(census.code);
            // Retained predecessor ciphertext keeps this RPC authorization case
            // independent of the current PQ writer and its custody restrictions.
            await db.machineKeyEnvelope.create({ data: {
                machineId: f.machine.id, recipientAccountId: requester.id,
                machineOwnerEnvelopeFingerprint: census.machineOwnerEnvelopeFingerprint!,
                encryptedDataKey: new Uint8Array(sealEncryptedDataKeyEnvelopeV1({ purpose: 'machine', suite: 'legacy',
                    dataKey: f.key, recipientPublicKey: requester.keys.publicKey, randomBytes: tweetnacl.randomBytes })),
                recipientContentPublicKeyFingerprint: computeContentPublicKeyFingerprint(requester.keys.publicKey),
            } });
        }
        expect(await admit(requester.id)).toMatchObject({ kind: 'admitted', role: 'use', actorAccountId: requester.id,
            custodianAccountId: f.owner.id, machineId: f.machine.id });
        expect(await access.resolveMachineAdmission({ actorAccountId: requester.id, machineId: f.machine.id,
            rpcMethod: RPC_METHODS.DAEMON_PROVIDERS_CONNECTIONS_DESCRIBE }))
            .toEqual({ kind: 'denied', code: 'custodian_only' });
        expect(await access.resolveMachineAdmission({ actorAccountId: requester.id, machineId: f.machine.id, actionId: 'plugins.install' }))
            .toEqual({ kind: 'denied', code: 'unsupported_operation' });
        await inTx(tx => access.removeMachineAccessGrantInTx(tx, { actorAccountId: f.owner.id, machineId: f.machine.id,
            principal: { kind: 'account', accountId: requester.id } }));
        expect(await admit(requester.id)).toEqual({ kind: 'denied', code: 'access_denied' });
    });

    it('admits Workflow Start through external Action ingress with Can use while retaining custodian-only neighbors', async () => {
        const f = await fixture();
        const requester = await account();
        await grant(f.owner.id, f.machine.id, requester.id);
        const admit = (actorAccountId: string, actionId = 'workflow.run.start') => inTx(tx =>
            resolveExternalActionExecutionMachineAdmissionInTx(tx, {
                actorAccountId, machineId: f.machine.id, actionId,
                authentication: { authenticationAuthority: 'present_user' },
            }));
        expect(await admit(f.owner.id)).toMatchObject({ kind: 'admitted', role: 'manage' });
        expect(await admit(requester.id)).toMatchObject({ kind: 'admitted', role: 'use',
            actorAccountId: requester.id, custodianAccountId: f.owner.id, machineId: f.machine.id });
        expect(await access.resolveMachineAdmission({ actorAccountId: requester.id, machineId: f.machine.id,
            rpcMethod: RPC_METHODS.DAEMON_PROVIDERS_CONNECTIONS_DESCRIBE }))
            .toEqual({ kind: 'denied', code: 'custodian_only' });
        await db.machine.update({ where: { id: f.machine.id }, data: { active: true, operationProtocolCapabilities: {} } });
        expect(await admit(requester.id)).toEqual(capabilitiesUnconfirmed);
        expect(await admit(f.owner.id)).toMatchObject({ kind: 'admitted', role: 'manage' });
        await inTx(tx => access.removeMachineAccessGrantInTx(tx, { actorAccountId: f.owner.id,
            machineId: f.machine.id, principal: { kind: 'account', accountId: requester.id } }));
        expect(await admit(requester.id)).toEqual({ kind: 'denied', code: 'access_denied' });
    });

    it('admits Machine execution and control only for Manage while retaining Project and Session Use execution', async () => {
        const f = await fixture();
        const requester = await account();
        const actor = { actorAccountId: requester.id, machineId: f.machine.id };
        const machineMethods = [RPC_METHODS.BASH, RPC_METHODS.MACHINES_SERVICE_EXEC, RPC_METHODS.MACHINES_SERVICE_CONTROL,
            RPC_METHODS.DAEMON_LOCAL_SERVICES_ACTIONS_TERMINATE_DETECTED,
            RPC_METHODS.MACHINES_REBOOT, RPC_METHODS.MACHINE_ADMIN_ACCESS_SET, RPC_METHODS.MACHINES_REACHABILITY_CONFIGURE,
            RPC_METHODS.MACHINES_GUARD_ACTIVITY_UNDO, RPC_METHODS.MACHINES_GUARD_SESSION_CEILING_SET,
            RPC_METHODS.MACHINES_RESOURCES_POLICY_SET, 'machines.setup.plan', 'machines.setup.apply', 'machines.setup.remove'];
        await grant(f.owner.id, f.machine.id, requester.id);
        for (const rpcMethod of machineMethods) {
            expect(await access.resolveMachineAdmission({ ...actor, rpcMethod }), rpcMethod)
                .toEqual({ kind: 'denied', code: 'access_denied', requiredRole: 'manage' });
        }
        for (const actionId of ['projects.script.run', 'projects.compute.exec', 'session.spawn_new', 'session.open']) {
            expect(await access.resolveMachineAdmission({ ...actor, actionId }), actionId).toMatchObject({
                kind: 'admitted', actorAccountId: requester.id, custodianAccountId: f.owner.id, role: 'use',
            });
        }
        await grant(f.owner.id, f.machine.id, requester.id, 'admin');
        for (const rpcMethod of machineMethods) {
            expect(await access.resolveMachineAdmission({ ...actor, rpcMethod }), rpcMethod).toMatchObject({
                kind: 'admitted', actorAccountId: requester.id, custodianAccountId: f.owner.id, role: 'manage',
            });
            expect(await access.resolveMachineAdmission({ actorAccountId: f.owner.id, machineId: f.machine.id, rpcMethod }), rpcMethod)
                .toMatchObject({ kind: 'admitted', actorAccountId: f.owner.id, role: 'manage' });
        }
        expect(await access.resolveMachineAdmission({ ...actor, rpcMethod: RPC_METHODS.DAEMON_PROVIDERS_CONNECTIONS_DESCRIBE }))
            .toEqual({ kind: 'denied', code: 'custodian_only' });
        await inTx(tx => access.removeMachineAccessGrantInTx(tx, { actorAccountId: f.owner.id, machineId: f.machine.id,
            principal: { kind: 'account', accountId: requester.id } }));
        expect(await access.resolveMachineAdmission({ ...actor, rpcMethod: RPC_METHODS.BASH }))
            .toEqual({ kind: 'denied', code: 'access_denied' });
    });

    it('admits requester Agent jobs at Use while keeping Machine capabilities and commands Manage-only', async () => {
        const f = await fixture();
        const requester = await account();
        const actor = { actorAccountId: requester.id, machineId: f.machine.id };
        await grant(f.owner.id, f.machine.id, requester.id);
        for (const actionId of ['machines.agents.uninstall', 'machines.capabilities.install', 'machines.command.run']) {
            expect(await access.resolveMachineAdmission({ ...actor, actionId }), actionId)
                .toEqual({ kind: 'denied', code: 'access_denied', requiredRole: 'manage' });
        }
        for (const rpcMethod of [RPC_METHODS.DAEMON_AGENTS_INSTALL_START, RPC_METHODS.DAEMON_AGENTS_INSTALL_CANCEL,
            RPC_METHODS.DAEMON_AGENTS_INSTALL_READ, RPC_METHODS.DAEMON_AGENTS_INSTALL_LIST]) {
            expect(await access.resolveMachineAdmission({ ...actor, rpcMethod }), rpcMethod)
                .toMatchObject({ kind: 'admitted', role: 'use', actorAccountId: requester.id, custodianAccountId: f.owner.id });
        }
        for (const actionId of ['machines.agents.install', 'machines.agents.install.status', 'machines.agents.install.cancel']) {
            expect(await access.resolveMachineAdmission({ ...actor, actionId }), actionId)
                .toMatchObject({ kind: 'admitted', role: 'use', actorAccountId: requester.id });
        }
        expect(await access.resolveMachineAdmission({ ...actor, rpcMethod: RPC_METHODS.CAPABILITIES_INVOKE }))
            .toMatchObject({ kind: 'admitted', role: 'use', actorAccountId: requester.id });
        await grant(f.owner.id, f.machine.id, requester.id, 'admin');
        for (const actionId of ['machines.agents.install', 'machines.agents.uninstall', 'machines.capabilities.install', 'machines.command.run']) {
            expect(await access.resolveMachineAdmission({ ...actor, actionId }), actionId)
                .toMatchObject({ kind: 'admitted', role: 'manage', actorAccountId: requester.id, custodianAccountId: f.owner.id });
        }
    });

    it('preserves passive service Use and verified composite admission beside Manage-only raw mutations', async () => {
        const f = await fixture();
        const requester = await account();
        const actor = { actorAccountId: requester.id, machineId: f.machine.id };
        await grant(f.owner.id, f.machine.id, requester.id);
        for (const rpcMethod of [RPC_METHODS.MACHINES_SERVICE_LIST, RPC_METHODS.MACHINES_SERVICE_DISCOVERY,
            RPC_METHODS.MACHINES_SERVICE_DETAIL]) {
            expect(await access.resolveMachineAdmission({ ...actor, rpcMethod }), rpcMethod)
                .toMatchObject({ kind: 'admitted', role: 'use', actorAccountId: requester.id });
        }
        for (const rpcMethod of [RPC_METHODS.MACHINES_SERVICE_WATCH, RPC_METHODS.MACHINES_SERVICE_UNWATCH,
            RPC_METHODS.DAEMON_DEPLOYMENT_CHILD]) {
            expect(await access.resolveMachineAdmission({ ...actor, rpcMethod }), rpcMethod)
                .toEqual({ kind: 'denied', code: 'access_denied', requiredRole: 'manage' });
        }
        // The socket owner supplies this form only after the original composite
        // root and exact child have been verified. Raw RPCs take the branch above.
        expect(await access.resolveMachineAdmission({ ...actor, requiredRole: 'use',
            operationRpcMethod: RPC_METHODS.DAEMON_DEPLOYMENT_CHILD })).toMatchObject({ kind: 'admitted', role: 'use' });
        await grant(f.owner.id, f.machine.id, requester.id, 'admin');
        for (const rpcMethod of [RPC_METHODS.MACHINES_SERVICE_WATCH, RPC_METHODS.MACHINES_SERVICE_UNWATCH,
            RPC_METHODS.DAEMON_DEPLOYMENT_CHILD]) {
            expect(await access.resolveMachineAdmission({ ...actor, rpcMethod }), rpcMethod)
                .toMatchObject({ kind: 'admitted', role: 'manage', actorAccountId: requester.id });
        }
    });

    it('admits the requester-owned spawn Action for Can use while refusing raw private spawn RPCs', async () => {
        const f = await fixture();
        const requester = await account();
        const outsider = await account();
        await grant(f.owner.id, f.machine.id, requester.id);
        const actor = { actorAccountId: requester.id, machineId: f.machine.id };
        for (const actionId of ['session.spawn_new', 'session.open', 'template.instantiate']) {
            expect(await access.resolveMachineAdmission({ ...actor, actionId })).toMatchObject({
                kind: 'admitted', actorAccountId: requester.id, custodianAccountId: f.owner.id, role: 'use',
            });
        }
        for (const rpcMethod of [RPC_METHODS.SPAWN_HAPPY_SESSION, RPC_METHODS.SPAWN_HAPPY_SESSION_PROVIDER_SAFE, RPC_METHODS.SESSION_SPAWN_NEW]) {
            expect(await access.resolveMachineAdmission({ ...actor, rpcMethod }))
                .toEqual({ kind: 'denied', code: 'custodian_only' });
            for (const actionId of ['session.spawn_new', 'template.instantiate']) {
                expect(await access.resolveMachineAdmission({ ...actor, actionId, rpcMethod }))
                    .toEqual({ kind: 'denied', code: 'custodian_only' });
            }
        }
        for (const actionId of ['session.spawn_new', 'template.instantiate']) {
            expect(await access.resolveMachineAdmission({ actorAccountId: outsider.id, machineId: f.machine.id, actionId }))
                .toEqual({ kind: 'denied', code: 'access_denied' });
        }
        expect(await access.resolveMachineAdmission({ ...actor, actionId: 'template.instantiate', requiredRole: 'manage' }))
            .toEqual({ kind: 'denied', code: 'access_denied', requiredRole: 'manage' });
        expect(await access.resolveMachineAdmission({ ...actor, actionId: 'plugins.npm_registry_profiles.list' }))
            .toEqual({ kind: 'denied', code: 'access_denied', requiredRole: 'manage' });
        await inTx(tx => access.removeMachineAccessGrantInTx(tx, { actorAccountId: f.owner.id, machineId: f.machine.id,
            principal: { kind: 'account', accountId: requester.id } }));
        for (const actionId of ['session.spawn_new', 'template.instantiate']) {
            expect(await access.resolveMachineAdmission({ ...actor, actionId }))
                .toEqual({ kind: 'denied', code: 'access_denied' });
        }
    });

    it('admits Provider reads through their actual RPC policy without lending private mutation authority', async () => {
        const f = await fixture();
        const requester = await account();
        await grant(f.owner.id, f.machine.id, requester.id);
        const actor = { actorAccountId: requester.id, machineId: f.machine.id };
        for (const actionId of ['providers.models.projection', 'providers.models.refresh', 'providers.connections.describe']) {
            expect(await access.resolveMachineAdmission({ ...actor, actionId }), actionId).toMatchObject({
                kind: 'admitted', actorAccountId: requester.id, custodianAccountId: f.owner.id, role: 'use',
            });
        }
        // Starting a local server and binding a key act on what the Machine's owner holds.
        for (const actionId of ['providers.connections.start_local', 'providers.connections.secrets.bind']) {
            expect(await access.resolveMachineAdmission({ ...actor, actionId }), actionId)
                .toEqual({ kind: 'denied', code: 'custodian_only' });
        }
        for (const rpcMethod of [RPC_METHODS.DAEMON_PROVIDERS_CONNECTIONS_DESCRIBE, RPC_METHODS.DAEMON_PROVIDERS_CONNECTION_MUTATE]) {
            expect(await access.resolveMachineAdmission({ ...actor, rpcMethod }), rpcMethod)
                .toEqual({ kind: 'denied', code: 'custodian_only' });
        }
        await inTx(tx => access.removeMachineAccessGrantInTx(tx, { actorAccountId: f.owner.id, machineId: f.machine.id,
            principal: { kind: 'account', accountId: requester.id } }));
        expect(await access.resolveMachineAdmission({ ...actor, actionId: 'providers.models.projection' }))
            .toEqual({ kind: 'denied', code: 'access_denied' });
    });

    it('excludes revoked owned Machines from discovery while retaining explicit historical candidates', async () => {
        const f = await fixture();
        const offline = await db.machine.create({ data: { ...f.machine, id: crypto.randomUUID() } });
        await db.machine.update({ where: { id: f.machine.id }, data: { revokedAt: new Date(), active: false } });
        expect(await inTx(tx => access.listMachineCandidatesInTx(tx, f.owner.id))).toEqual([offline.id]);
        expect(await inTx(tx => access.listMachineCandidatesInTx(tx, f.owner.id, { includeRevokedOwned: true })))
            .toEqual([f.machine.id, offline.id].sort());
    });

    it.each([
        ['providers.legacy.prepare', RPC_METHODS.DAEMON_PROVIDERS_PROFILE_MIGRATION_PREPARE_SOURCE],
        ['providers.models.unload', RPC_METHODS.DAEMON_PROVIDERS_MODEL_LOAD],
    ])('keeps private Provider %s with its custodian for both Use and Manage grants', async (actionId, rpcMethod) => {
        const f = await fixture();
        const requester = await account();
        for (const level of ['admin', 'view'] as const) {
            await grant(f.owner.id, f.machine.id, requester.id, level);
            const actor = { actorAccountId: requester.id, machineId: f.machine.id };
            expect(await access.resolveMachineAdmission({ ...actor, actionId }))
                .toEqual({ kind: 'denied', code: 'custodian_only' });
            expect(await access.resolveMachineAdmission({ ...actor, rpcMethod }))
                .toEqual({ kind: 'denied', code: 'custodian_only' });
        }
        const owner = { actorAccountId: f.owner.id, machineId: f.machine.id };
        expect(await access.resolveMachineAdmission({ ...owner, actionId }))
            .toMatchObject({ kind: 'admitted', role: 'manage' });
        expect(await access.resolveMachineAdmission({ ...owner, rpcMethod }))
            .toMatchObject({ kind: 'admitted', role: 'manage' });
    });

    it.each(['providers.models.load', 'providers.models.cancel_load'] as const)(
        'admits signed %s for the Full grantee and keeps raw Load private',
        async actionId => {
            const f = await fixture();
            const requester = await account();
            await makeShareEligibleForTest(f.owner.id, requester.id);
            expect(await inTx(tx => access.setMachineAccessGrantInTx(tx, {
                actorAccountId: f.owner.id, machineId: f.machine.id,
                principal: { kind: 'account', accountId: requester.id }, level: 'view', accessClass: 'full',
            }))).toMatchObject({ kind: 'saved' });
            const actor = { actorAccountId: requester.id, machineId: f.machine.id };
            expect(await access.resolveMachineAdmission({ ...actor, actionId })).toMatchObject({
                kind: 'admitted', role: 'use', actorAccountId: requester.id, custodianAccountId: f.owner.id,
            });
            expect(await access.resolveMachineAdmission({ ...actor, rpcMethod: RPC_METHODS.DAEMON_PROVIDERS_MODEL_LOAD }))
                .toEqual({ kind: 'denied', code: 'custodian_only' });
            const outsider = await account();
            expect(await access.resolveMachineAdmission({ ...actor, actorAccountId: outsider.id, actionId }))
                .toEqual({ kind: 'denied', code: 'access_denied' });
        },
    );

    it.each([
        ['providers.models.list', RPC_METHODS.DAEMON_PROVIDERS_MODELS],
        ['providers.probe', RPC_METHODS.DAEMON_PROVIDERS_PROBE],
        ['providers.binding.status', RPC_METHODS.DAEMON_PROVIDERS_BINDING_STATUS],
    ])('admits %s with Use and keeps its raw Provider RPC private', async (actionId, rpcMethod) => {
        const f = await fixture();
        const requester = await account();
        await grant(f.owner.id, f.machine.id, requester.id, 'view');
        const actor = { actorAccountId: requester.id, machineId: f.machine.id };
        expect(await access.resolveMachineAdmission({ ...actor, actionId })).toMatchObject({ kind: 'admitted', role: 'use' });
        expect(await access.resolveMachineAdmission({ ...actor, rpcMethod })).toEqual({ kind: 'denied', code: 'custodian_only' });
    });

    it.each([
        RPC_METHODS.DAEMON_PROVIDERS_TEAM_CREDENTIAL_REQUEST_POLICY_SUPPORT,
        RPC_METHODS.DAEMON_PROVIDERS_TEAM_CREDENTIAL_RESOURCE_TEST_CANDIDATE,
        RPC_METHODS.DAEMON_PROVIDERS_TEAM_CREDENTIAL_BROKER_ELIGIBILITY,
        RPC_METHODS.DAEMON_CONNECTED_SERVICE_QUOTA_RECOVERY_CREDIT_CONSUME,
    ])('refuses raw private Provider and connected-service operations to Use and Manage grantees: %s', async rpcMethod => {
        const f = await fixture();
        const requester = await account();
        await db.machine.update({ where: { id: f.machine.id }, data: { active: true } });
        const accountStoredContentCompatibility = evaluateAccountStoredContentCompatibility({ status: 'valid',
            declaration: CURRENT_ACCOUNT_STORED_CONTENT_COMPATIBILITY_DECLARATION });
        const emitWithAck = vi.fn(async () => ({ status: 'source-result' }));
        const target = { id: 'source-daemon',
            data: { clientType: 'machine-scoped', machineId: f.machine.id, verifiedMachineInstallationId: 'install', accountStoredContentCompatibility },
            timeout: () => ({ emitWithAck }) };
        const io = createSocketRoomDiscoveryHarness(async room => room === `rpc:${f.owner.id}:${f.machine.id}:${rpcMethod}` || room === target.id ? [target] : []);
        const call = async (actorAccountId: string) => {
            const socket = createAuthenticatedFakeSocket({ data: { accountStoredContentCompatibility } });
            rpcHandler(actorAccountId, socket as unknown as Socket, { io });
            const reply = vi.fn();
            await getSocketHandler(socket, SOCKET_RPC_EVENTS.CALL)({ method: `${f.machine.id}:${rpcMethod}`, params: {} }, reply);
            return reply;
        };
        for (const level of ['view', 'admin'] as const) {
            await grant(f.owner.id, f.machine.id, requester.id, level);
            expect(await call(requester.id)).toHaveBeenCalledWith(expect.objectContaining({ ok: false, errorCode: RPC_ERROR_CODES.FORBIDDEN }));
            expect(emitWithAck).not.toHaveBeenCalled();
            expect(await access.resolveMachineAdmission({ actorAccountId: requester.id, machineId: f.machine.id, rpcMethod }))
                .toEqual({ kind: 'denied', code: 'custodian_only' });
        }
        expect(await access.resolveMachineAdmission({ actorAccountId: f.owner.id, machineId: f.machine.id, rpcMethod }))
            .toMatchObject({ kind: 'admitted', role: 'manage', custodianAccountId: f.owner.id });
        expect(await call(f.owner.id)).toHaveBeenCalledWith({ ok: true, result: { status: 'source-result' } });
    });

    it('delivers requester-scoped run inventory at Use and refuses a withdrawn grant', async () => {
        const f = await fixture();
        const requester = await account();
        await grant(f.owner.id, f.machine.id, requester.id);
        await db.machine.update({ where: { id: f.machine.id }, data: { active: true } });
        const accountStoredContentCompatibility = evaluateAccountStoredContentCompatibility({ status: 'valid',
            declaration: CURRENT_ACCOUNT_STORED_CONTENT_COMPATIBILITY_DECLARATION });
        const inventory = { runs: [] };
        const emitWithAck = vi.fn(async () => inventory);
        const rpcMethod = RPC_METHODS.DAEMON_EXECUTION_RUNS_LIST;
        const target = { id: 'run-inventory-daemon',
            data: { clientType: 'machine-scoped', machineId: f.machine.id, verifiedMachineInstallationId: 'install', accountStoredContentCompatibility },
            timeout: () => ({ emitWithAck }) };
        const io = createSocketRoomDiscoveryHarness(async room => room === `rpc:${f.owner.id}:${f.machine.id}:${rpcMethod}` || room === target.id ? [target] : []);
        const call = async (actorAccountId: string) => {
            const socket = createAuthenticatedFakeSocket({ data: { accountStoredContentCompatibility } });
            rpcHandler(actorAccountId, socket as unknown as Socket, { io });
            const reply = vi.fn();
            await getSocketHandler(socket, SOCKET_RPC_EVENTS.CALL)({ method: `${f.machine.id}:${rpcMethod}`, params: {} }, reply);
            return reply;
        };
        expect(await call(f.owner.id)).toHaveBeenCalledWith({ ok: true, result: inventory });
        expect(await call(requester.id)).toHaveBeenCalledWith({ ok: true, result: inventory });
        await grant(f.owner.id, f.machine.id, requester.id, 'admin');
        expect(await call(requester.id)).toHaveBeenCalledWith({ ok: true, result: inventory });
        await inTx(tx => access.removeMachineAccessGrantInTx(tx, { actorAccountId: f.owner.id, machineId: f.machine.id,
            principal: { kind: 'account', accountId: requester.id } }));
        const managedReads = emitWithAck.mock.calls.length;
        expect(await call(requester.id)).toHaveBeenCalledWith(expect.objectContaining({ ok: false, errorCode: RPC_ERROR_CODES.FORBIDDEN }));
        expect(emitWithAck).toHaveBeenCalledTimes(managedReads);
    });

    it('refuses native cookie reads to Use before daemon delivery and admits Manage', async () => {
        const f = await fixture();
        const requester = await account();
        await grant(f.owner.id, f.machine.id, requester.id);
        await db.machine.update({ where: { id: f.machine.id }, data: { active: true } });
        const accountStoredContentCompatibility = evaluateAccountStoredContentCompatibility({ status: 'valid',
            declaration: CURRENT_ACCOUNT_STORED_CONTENT_COMPATIBILITY_DECLARATION });
        const emitWithAck = vi.fn(async () => ({ status: 'source-result' }));
        const rpcMethod = RPC_METHODS.DAEMON_BROWSER_PROFILE_COOKIE_SOURCE_READ;
        const target = { id: 'cookie-source-daemon',
            data: { clientType: 'machine-scoped', machineId: f.machine.id, verifiedMachineInstallationId: 'install', accountStoredContentCompatibility },
            timeout: () => ({ emitWithAck }) };
        const io = createSocketRoomDiscoveryHarness(async room => room === `rpc:${f.owner.id}:${f.machine.id}:${rpcMethod}` || room === target.id ? [target] : []);
        const call = async () => {
            const socket = createAuthenticatedFakeSocket({ data: { accountStoredContentCompatibility } });
            rpcHandler(requester.id, socket as unknown as Socket, { io });
            const reply = vi.fn();
            await getSocketHandler(socket, SOCKET_RPC_EVENTS.CALL)({ method: `${f.machine.id}:${rpcMethod}`, params: {} }, reply);
            return reply;
        };
        expect(await call()).toHaveBeenCalledWith(expect.objectContaining({ ok: false, errorCode: RPC_ERROR_CODES.FORBIDDEN }));
        expect(emitWithAck).not.toHaveBeenCalled();
        await grant(f.owner.id, f.machine.id, requester.id, 'admin');
        expect(await call()).toHaveBeenCalledWith({ ok: true, result: { status: 'source-result' } });
        expect(emitWithAck).toHaveBeenCalledOnce();
    });

    it('admits requester-scoped operation reads and cancellation for current Machine Use and Manage', async () => {
        const f = await fixture();
        const requester = await account();
        const outsider = await account();
        const actor = { actorAccountId: requester.id, machineId: f.machine.id };
        for (const level of ['view', 'admin'] as const) {
            await grant(f.owner.id, f.machine.id, requester.id, level);
            for (const methods of [ACTION_OPERATION_RPC_METHODS_V1, ACTION_OPERATION_RPC_METHODS_V2]) {
                for (const rpcMethod of [methods.list, methods.get]) {
                    const admission = await access.resolveMachineAdmission({ ...actor, rpcMethod });
                    expect(admission, `${rpcMethod}: ${JSON.stringify(admission)}`).toMatchObject({
                        kind: 'admitted', actorAccountId: requester.id, custodianAccountId: f.owner.id,
                        machineId: f.machine.id, installationId: 'install', role: level === 'view' ? 'use' : 'manage',
                    });
                    expect(await access.resolveMachineAdmission({ actorAccountId: outsider.id, machineId: f.machine.id, rpcMethod }))
                        .toEqual({ kind: 'denied', code: 'access_denied' });
                }
            }
            expect(await access.resolveMachineAdmission({ ...actor, rpcMethod: ACTION_OPERATION_RPC_METHODS_V1.cancel }))
                .toMatchObject({ kind: 'admitted', actorAccountId: requester.id, custodianAccountId: f.owner.id });
        }
        await inTx(tx => access.removeMachineAccessGrantInTx(tx, { actorAccountId: f.owner.id, machineId: f.machine.id,
            principal: { kind: 'account', accountId: requester.id } }));
        expect(await access.resolveMachineAdmission({ ...actor, rpcMethod: ACTION_OPERATION_RPC_METHODS_V2.get }))
            .toEqual({ kind: 'denied', code: 'access_denied' });
        expect(await access.resolveMachineAdmission({ ...actor, rpcMethod: ACTION_OPERATION_RPC_METHODS_V1.cancel }))
            .toEqual({ kind: 'denied', code: 'access_denied' });
    });

    it('projects safe current requester labels only to the custodian and current Manage holders', async () => {
        const f = await fixture();
        const requester = await account();
        const manager = await account();
        const member = await account();
        const outsider = await account();
        await db.account.update({ where: { id: requester.id }, data: { name: 'Bob Requester', firstName: 'Bob', lastName: 'Requester', username: 'bob', settings: 'private-settings' } });
        await db.account.update({ where: { id: manager.id }, data: { username: 'current-manager' } });
        await db.account.update({ where: { id: member.id }, data: { name: 'Team Requester', firstName: 'Team', lastName: 'Requester' } });
        await db.account.update({ where: { id: outsider.id }, data: { name: 'Never Admitted', firstName: 'Never', lastName: 'Admitted' } });
        await db.session.create({ data: { accountId: requester.id, tag: crypto.randomUUID(), metadata: 'private-requester-session' } });
        await grant(f.owner.id, f.machine.id, requester.id);
        await grant(f.owner.id, f.machine.id, manager.id, 'admin');
        const team = await db.team.create({ data: { name: 'Current requester Team' } });
        await db.teamMembership.create({ data: { teamId: team.id, accountId: f.owner.id, role: 'member' } });
        await inTx(tx => access.setMachineAccessGrantInTx(tx, { actorAccountId: f.owner.id, machineId: f.machine.id,
            principal: { kind: 'team', teamId: team.id }, level: 'view' }));
        const membership = await db.teamMembership.create({ data: { teamId: team.id, accountId: member.id, role: 'member' } });
        const list = (actorAccountId: string) => inTx(tx => access.listMachineAccessGrantsInTx(tx, { actorAccountId, machineId: f.machine.id }));
        const ownerList = await list(f.owner.id);
        expect(ownerList).toMatchObject({ canManage: true, currentRequesterDisplayIdentities: expect.arrayContaining([
            { accountId: requester.id, displayName: 'Bob Requester' },
            { accountId: manager.id, displayName: 'current-manager' },
            { accountId: member.id, displayName: 'Team Requester' },
        ]) });
        if ('kind' in ownerList) throw new Error(ownerList.code);
        expect(ownerList.currentRequesterDisplayIdentities?.map(identity => identity.accountId).sort())
            .toEqual([f.owner.id, requester.id, manager.id, member.id].sort());
        for (const identity of ownerList.currentRequesterDisplayIdentities ?? []) {
            expect(Object.keys(identity).sort()).toEqual(['accountId', 'displayName']);
        }
        expect(await list(manager.id)).toMatchObject({ currentRequesterDisplayIdentities: ownerList.currentRequesterDisplayIdentities });
        expect(await list(requester.id)).not.toHaveProperty('currentRequesterDisplayIdentities');
        await db.teamMembership.delete({ where: { id: membership.id } });
        await db.account.update({ where: { id: requester.id }, data: { status: 'suspended' } });
        const current = await list(f.owner.id);
        if ('kind' in current) throw new Error(current.code);
        expect(current.currentRequesterDisplayIdentities?.map(identity => identity.accountId).sort()).toEqual([f.owner.id, manager.id].sort());
        expect(await list(outsider.id)).toEqual({ kind: 'refused', code: 'access_denied' });
    });

    it('uses persisted custodian mode and refuses contradictory or malformed material before disclosure or admission', async () => {
        const f = await fixture();
        await db.account.update({ where: { id: f.owner.id }, data: { ...createSignedAccountContentBinding(f.owner.keys.publicKey), encryptionMode: 'e2ee' } });
        const actor = { actorAccountId: f.owner.id, machineId: f.machine.id };
        expect(await inTx(tx => access.readAccessibleMachineAccessInTx(tx, actor))).toMatchObject({ resourceMode: 'e2ee', accessState: 'refused' });
        expect(await inTx(tx => access.readMachineDataKeyForCallerInTx(tx, actor))).toBeNull();
        expect(await access.resolveMachineAdmission(actor)).toEqual({ kind: 'denied', code: 'encryption_material_unavailable' });
        await db.machine.update({ where: { id: f.machine.id }, data: { metadata: 'opaque', daemonState: null, dataEncryptionKey: new Uint8Array([0, 1, 2]) } });
        expect(await access.resolveMachineAdmission(actor)).toEqual({ kind: 'denied', code: 'encryption_material_unavailable' });
        expect(await inTx(tx => access.readMachineDataKeyForCallerInTx(tx, actor))).toBeNull();
        const recipient = await account('e2ee');
        expect(await grant(f.owner.id, f.machine.id, recipient.id)).toEqual({ kind: 'refused', code: 'access_denied' });
        expect(await db.machineGrant.count({ where: { principalKind: 'account', machineId: f.machine.id } })).toBe(0);
    });

    it.each(['plain', 'e2ee'] as const)('Plain Machine admits %s recipients keylessly and Manage can administer offline', async mode => {
        const f = await fixture(); const recipient = await account(mode);
        expect(await grant(f.owner.id, f.machine.id, recipient.id)).toMatchObject({ kind: 'saved', readiness: 'ready' });
        expect(await inTx(tx => access.resolveEffectiveMachineRoleInTx(tx, { actorAccountId: recipient.id, machineId: f.machine.id }))).toBe('use');
        expect(await db.machineKeyEnvelope.count({ where: { machineId: f.machine.id } })).toBe(0);
        expect(await access.resolveMachineAdmission({ actorAccountId: recipient.id, machineId: f.machine.id, requiredRole: 'manage' })).toEqual({ kind: 'denied', code: 'access_denied', requiredRole: 'manage' });
        await grant(f.owner.id, f.machine.id, recipient.id, 'admin');
        expect(await access.resolveMachineAdmission({ actorAccountId: recipient.id, machineId: f.machine.id, requiredRole: 'manage' })).toMatchObject({ kind: 'admitted', actorAccountId: recipient.id, custodianAccountId: f.owner.id, installationId: 'install', role: 'manage', encryptionMode: 'plain' });
        expect(await grant(recipient.id, f.machine.id, f.owner.id, 'admin')).toEqual({ kind: 'refused', code: 'custodian_protected' });
        expect(await access.resolveMachineAdmission({ actorAccountId: recipient.id, machineId: f.machine.id, actionId: 'unknown.qualified.action' })).toEqual({ kind: 'denied', code: 'unsupported_operation' });
        expect(await access.resolveMachineAdmission({ actorAccountId: f.owner.id, machineId: f.machine.id, actionId: 'unknown.qualified.action' })).toMatchObject({ kind: 'admitted' });
    });

    it('reports unsafe retained Plain content as unpublished until actual custodian publication, without fabricating keys', async () => {
        const f = await fixture(); const recipient = await account();
        await db.machine.update({ where: { id: f.machine.id }, data: { daemonState: encodePlainMachineStoredContent({ status: 'running', workspaceSync: { relationships: [{ relationshipId: 'private', alphaPath: '/private' }] } }) } });
        expect(await grant(f.owner.id, f.machine.id, recipient.id)).toMatchObject({ kind: 'saved', readiness: 'refused' });
        expect(await inTx(tx => access.listMachineAccessGrantsInTx(tx, { actorAccountId: f.owner.id, machineId: f.machine.id })))
            .toMatchObject({ grants: [{ audience: [{ accountId: recipient.id, readiness: 'refused',
                reason: 'content_unpublished', canPrepareKeys: false }] }] });
        expect(await access.resolveMachineAdmission({ actorAccountId: recipient.id, machineId: f.machine.id })).toEqual({ kind: 'denied', code: 'content_unpublished' });
        expect(await inTx(tx => access.readAccessibleMachineAccessInTx(tx, { actorAccountId: recipient.id, machineId: f.machine.id })))
            .toMatchObject({ accessState: 'refused', reason: 'content_unpublished' });
        expect(await inTx(tx => access.readMachineRecipientCensusInTx(tx, { actorAccountId: f.owner.id, machineId: f.machine.id }))).toEqual({ kind: 'refused', code: 'content_unpublished' });
        await db.machine.update({ where: { id: f.machine.id }, data: { daemonState: encodePlainMachineStoredContent({ status: 'running' }), daemonStateVersion: { increment: 1 } } });
        expect(await access.resolveMachineAdmission({ actorAccountId: recipient.id, machineId: f.machine.id })).toMatchObject({ kind: 'admitted', encryptionMode: 'plain' });
        expect(await db.machineKeyEnvelope.count({ where: { machineId: f.machine.id } })).toBe(0);
    });

    it('current Team/group union follows late join, departure/rejoin and independent direct overlap without Session horizons', async () => {
        const f = await fixture(); const recipient = await account();
        const team = await db.team.create({ data: { name: 'Team' } });
        await db.teamMembership.create({ data: { teamId: team.id, accountId: f.owner.id, role: 'member' } });
        const group = await db.teamGroup.create({ data: { teamId: team.id, name: storedPlainPrivateLabel('Group') } });
        await inTx(tx => access.setMachineAccessGrantInTx(tx, { actorAccountId: f.owner.id, machineId: f.machine.id, principal: { kind: 'team', teamId: team.id }, level: 'view' }));
        expect(await inTx(tx => access.resolveEffectiveMachineRoleInTx(tx, { actorAccountId: recipient.id, machineId: f.machine.id }))).toBeNull();
        const member = await db.teamMembership.create({ data: { teamId: team.id, accountId: recipient.id, role: 'member', sessionAccessStartsAt: new Date('2099-01-01') } });
        expect(await inTx(tx => access.resolveEffectiveMachineRoleInTx(tx, { actorAccountId: recipient.id, machineId: f.machine.id }))).toBe('use');
        await db.teamGroupMembership.create({ data: { teamId: team.id, teamGroupId: group.id, teamMembershipId: member.id, nativeContribution: true } });
        await inTx(tx => access.setMachineAccessGrantInTx(tx, { actorAccountId: f.owner.id, machineId: f.machine.id, principal: { kind: 'group', teamId: team.id, groupId: group.id }, level: 'admin' }));
        expect(await inTx(tx => access.resolveEffectiveMachineRoleInTx(tx, { actorAccountId: recipient.id, machineId: f.machine.id }))).toBe('manage');
        await grant(f.owner.id, f.machine.id, recipient.id);
        await grant(f.owner.id, f.machine.id, recipient.id);
        expect(await db.machineGrant.count({ where: { principalKind: 'account', machineId: f.machine.id, accountId: recipient.id } })).toBe(1);
        await db.teamMembership.delete({ where: { id: member.id } });
        expect(await inTx(tx => access.resolveEffectiveMachineRoleInTx(tx, { actorAccountId: recipient.id, machineId: f.machine.id }))).toBe('use');
        await db.teamMembership.create({ data: { teamId: team.id, accountId: recipient.id, role: 'member' } });
        expect(await inTx(tx => access.removeMachineAccessGrantInTx(tx, { actorAccountId: recipient.id, machineId: f.machine.id, principal: { kind: 'account', accountId: recipient.id }, leave: true }))).toEqual({ kind: 'inherited_access_remains', role: 'use' });
        expect(await inTx(tx => access.removeMachineAccessGrantInTx(tx, { actorAccountId: recipient.id, machineId: f.machine.id, principal: { kind: 'account', accountId: recipient.id }, leave: true }))).toEqual({ kind: 'inherited_access_remains', role: 'use' });
        await db.team.update({ where: { id: team.id }, data: { archivedAt: new Date() } });
        expect(await inTx(tx => access.resolveEffectiveMachineRoleInTx(tx, { actorAccountId: recipient.id, machineId: f.machine.id }))).toBeNull();
    });

    describe('scoped Team candidates with enrolled managed guests', () => {
        async function teamFixture() {
            const f = await fixture(); const member = await account();
            const homeId = await getOrCreateServerIdentityId();
            const team = await db.team.create({ data: { name: 'Team' } });
            await db.teamMembership.create({ data: { teamId: team.id, accountId: f.owner.id, role: 'member' } });
            const membership = await db.teamMembership.create({ data: { teamId: team.id, accountId: member.id, role: 'member' } });
            const group = await db.teamGroup.create({ data: { teamId: team.id, name: storedPlainPrivateLabel('Group') } });
            await db.teamGroupMembership.create({ data: { teamId: team.id, teamGroupId: group.id, teamMembershipId: membership.id, nativeContribution: true } });
            const machine = async () => (await fixture()).machine;
            // A second controller the same owner can share; the cast bridges Prisma's JSON read and write types for a copied row.
            const ownedMachine = async () => {
                const { id: _id, createdAt: _createdAt, updatedAt: _updatedAt, ...row } = await db.machine.findUniqueOrThrow({ where: { id: f.machine.id } });
                return db.machine.create({ data: { ...row, id: crypto.randomUUID(), installationId: crypto.randomUUID() } as never });
            };
            // Each guest is an enrolled managed Machine behind the given controller.
            const guestOf = async (controller: { id: string; installationId: string | null }) => {
                const guest = await machine();
                await db.managedMachine.create({ data: { homeId, custodianAccountId: f.owner.id,
                    controllerMachineId: controller.id, controllerInstallationId: controller.installationId ?? 'install',
                    admittedActionRequestId: crypto.randomUUID(), admittedInput: { acquisitionMode: 'resource-bound' },
                    launch: { provider: { pluginId: 'acme.compute', localId: 'vm' }, schemaVersion: 1, name: 'guest', choices: {} },
                    resource: { contributionRef: { pluginId: 'acme.compute', localId: 'vm' }, schemaVersion: 1, value: {} },
                    allocation: 'bound', retention: { kind: 'until-delete' }, wakeOnAcceptedMessage: false, enrolledMachineId: guest.id } });
                return guest;
            };
            const principal = { team: { kind: 'team' as const, teamId: team.id }, group: { kind: 'group' as const, teamId: team.id, groupId: group.id } };
            const share = (machineId: string, arm: 'team' | 'group') => inTx(tx => access.setMachineAccessGrantInTx(tx,
                { actorAccountId: f.owner.id, machineId, principal: principal[arm], level: 'view' }));
            const revoke = (machineId: string, arm: 'team' | 'group') => inTx(tx => access.removeMachineAccessGrantInTx(tx,
                { actorAccountId: f.owner.id, machineId, principal: principal[arm] }));
            const scoped = () => inTx(tx => access.listScopedTeamMachineCandidatesInTx(tx, member.id, team.id));
            return { f, member, team, machine, ownedMachine, guestOf, share, revoke, scoped };
        }
        const scope = (team: boolean, group: boolean) => resourceTeamShareScopeV1({ team, group });

        it('reads each enrolled-guest edge level once when a controller is shared through both the Team and its group', async () => {
            const t = await teamFixture();
            const guest = await t.guestOf(t.f.machine);
            await t.share(t.f.machine.id, 'team');
            await t.share(t.f.machine.id, 'group');
            const reads = await inTx(async tx => {
                const observed = observePrismaReads(tx, ['managedMachine']);
                const result = await access.listScopedTeamMachineCandidatesInTx(observed.tx, t.member.id, t.team.id);
                return { result, count: observed.reads.filter(read => read === 'managedMachine.findMany').length };
            });
            expect(reads.result).toEqual(new Map([t.f.machine.id, guest.id].sort((a, b) => a.localeCompare(b)).map(id => [id, scope(true, true)] as const)));
            // One read finds the guest, one confirms the guest has no guests of its own.
            expect(reads.count).toBe(2);
        });

        it('lists a Guest\'s own computer they shared with the Team, and no other to that Guest', async () => {
            const t = await teamFixture();
            await t.share(t.f.machine.id, 'team');
            await db.teamMembership.updateMany({ where: { teamId: t.team.id }, data: { role: 'guest' } });
            const scopedFor = (id: string) => inTx(tx => access.listScopedTeamMachineCandidatesInTx(tx, id, t.team.id));
            expect(await scopedFor(t.f.owner.id)).toEqual(new Map([[t.f.machine.id, scope(true, false)]]));
            expect(await inTx(tx => access.countScopedTeamMachinesInTx(tx, { actorAccountId: t.f.owner.id, sharedWithTeamId: t.team.id })))
                .toEqual({ ok: true, count: 1 });
            // Another Guest gets nothing from the Team's grants, and leaving the Team ends the owner's listing too.
            expect(await scopedFor(t.member.id)).toEqual(new Map());
            await db.teamMembership.deleteMany({ where: { teamId: t.team.id, accountId: t.f.owner.id } });
            expect(await scopedFor(t.f.owner.id)).toEqual(new Map());
        });

        it('keeps each arm\'s controllers and guests when the other arm is revoked, and handles single and empty arms', async () => {
            const t = await teamFixture();
            const guest = await t.guestOf(t.f.machine);
            const teamOnly = await t.ownedMachine(); const teamOnlyGuest = await t.guestOf(teamOnly);
            await t.share(t.f.machine.id, 'team');
            await t.share(t.f.machine.id, 'group');
            await t.share(teamOnly.id, 'team');
            const expected = (entries: Array<[string, ReturnType<typeof scope>]>) => new Map(entries.sort(([a], [b]) => a.localeCompare(b)));
            expect(await t.scoped()).toEqual(expected([[t.f.machine.id, scope(true, true)], [guest.id, scope(true, true)],
                [teamOnly.id, scope(true, false)], [teamOnlyGuest.id, scope(true, false)]]));
            await t.revoke(t.f.machine.id, 'team');
            expect(await t.scoped()).toEqual(expected([[t.f.machine.id, scope(false, true)], [guest.id, scope(false, true)],
                [teamOnly.id, scope(true, false)], [teamOnlyGuest.id, scope(true, false)]]));
            await t.share(t.f.machine.id, 'team');
            await t.revoke(t.f.machine.id, 'group');
            // The group arm is now empty.
            expect(await t.scoped()).toEqual(expected([[t.f.machine.id, scope(true, false)], [guest.id, scope(true, false)],
                [teamOnly.id, scope(true, false)], [teamOnlyGuest.id, scope(true, false)]]));
        });
    });

    it('projects a Group grant label only through the recipient-safe private-label field', async () => {
        const f = await fixture();
        const team = await db.team.create({ data: { name: 'Team' } });
        const membership = await db.teamMembership.create({ data: { teamId: team.id, accountId: f.owner.id, role: 'member' } });
        const group = await db.teamGroup.create({ data: {
            teamId: team.id,
            name: storedPlainPrivateLabel('Operator rotation'),
        } });
        await db.teamGroupMembership.create({ data: {
            teamId: team.id, teamGroupId: group.id, teamMembershipId: membership.id, nativeContribution: true,
        } });
        await inTx(tx => access.setMachineAccessGrantInTx(tx, {
            actorAccountId: f.owner.id, machineId: f.machine.id,
            principal: { kind: 'group', teamId: team.id, groupId: group.id }, level: 'view',
        }));

        const listed = await inTx(tx => access.listMachineAccessGrantsInTx(tx, {
            actorAccountId: f.owner.id, machineId: f.machine.id,
        }));
        if ('kind' in listed) throw new Error(listed.code);
        expect(listed.grants).toMatchObject([{
            principal: { kind: 'group', teamId: team.id, groupId: group.id },
            display: { name: null, groupName: { kind: 'available', label: {
                content: { t: 'plain', v: 'Operator rotation' }, recipientEnvelope: null,
            } } },
        }]);
    });

    it('seals and reads a Machine key for a rotated Account through the exact current binding', async () => {
        const f = await fixture('e2ee');

        try {
            const recipient = await createRotatedE2eeAccount({ seed: 53 });
            expect(await grant(f.owner.id, f.machine.id, recipient.accountId, 'admin')).toMatchObject({ kind: 'saved' });
            const team = await db.team.create({ data: { name: 'Machine owners' } });
            await db.teamMembership.createMany({ data: [f.owner.id, recipient.accountId].map(accountId =>
                ({ teamId: team.id, accountId, role: 'member' })) });
            expect(await inTx(tx => access.setMachineAccessGrantInTx(tx, {
                actorAccountId: f.owner.id, machineId: f.machine.id, principal: { kind: 'team', teamId: team.id }, level: 'admin',
            }))).toMatchObject({ kind: 'saved' });
            const readCensus = (actorAccountId: string) => inTx(tx => access.readMachineRecipientCensusInTx(tx, {
                actorAccountId, machineId: f.machine.id,
            }));
            const census = await readCensus(f.owner.id);
            if ('kind' in census) throw new Error(census.code);
            expect(census).toMatchObject({ installationId: 'install', recipients: [
                { recipientAccountId: recipient.accountId, teamIds: [team.id] },
            ] });
            const [offered]: readonly ResourceRecipientCensusRowV1[] = census.recipients;
            const verified = offered && await resolveVerifiedResourceRecipientV1({ ...offered,
                accountId: recipient.accountId, homeId: await getOrCreateServerIdentityId() });
            expect(verified?.bindingFingerprint).toBe(offered?.contentPublicKeyFingerprint);
            if (!verified) throw new Error('Expected the signed current recipient');
            const tuple = await sealAccountRecipientDataKey({ purpose: 'machine', dataKey: f.key,
                recipient: { kind: 'other', recipient: verified }, randomBytes: tweetnacl.randomBytes });
            const request = { actorAccountId: f.owner.id, machineId: f.machine.id,
                expectedMachineOwnerEnvelopeFingerprint: census.machineOwnerEnvelopeFingerprint!,
                expectedCallerDataEncryptionKey: census.callerDataEncryptionKey!,
                expectedMetadataVersion: census.content.metadataVersion, expectedDaemonStateVersion: census.content.daemonStateVersion };
            await expect(inTx(tx => access.commitMachineRecipientKeyEnvelopesInTx(tx, {
                ...request, recipientKeyEnvelopes: [{ ...tuple,
                    recipientContentPublicKeyFingerprint: computeContentPublicKeyFingerprint(recipient.retiredContent.publicKey) }],
            }))).resolves.toMatchObject({ kind: 'refused', code: 'recipient_binding_changed' });
            await expect(inTx(tx => access.commitMachineRecipientKeyEnvelopesInTx(tx, {
                ...request, recipientKeyEnvelopes: [tuple],
            }))).resolves.toEqual({ appliedRecipientAccountIds: [recipient.accountId], skippedRecipientAccountIds: [] });
            const current = await readCensus(recipient.accountId);
            expect(current).toMatchObject({ callerDataEncryptionKey: tuple.encryptedDataKey });
            expect(openEncryptedDataKeyEnvelopeV1({
                envelope: decodeBase64(tuple.encryptedDataKey), purpose: 'machine',
                recipient: recipient.currentRecipient, kem: await loadXWingDraft11(),
            })).toEqual(f.key);

            expect(await readCensus(recipient.accountId)).toMatchObject({ callerDataEncryptionKey: tuple.encryptedDataKey });
        } finally {

        }
    });

    it('reports ready in listMachineAccessGrantsInTx for a Team Full/Use grant once a PQ recipient key envelope is committed', async () => {
        const f = await fixture('e2ee');
        const recipient = await createRotatedE2eeAccount({ seed: 59 });
        const team = await db.team.create({ data: { name: 'PQ Team' } });
        await db.teamMembership.create({ data: { teamId: team.id, accountId: f.owner.id, role: 'member' } });
        await db.teamMembership.create({ data: { teamId: team.id, accountId: recipient.accountId, role: 'member' } });
        const principal = { kind: 'team' as const, teamId: team.id };

        expect(await inTx(tx => access.setMachineAccessGrantInTx(tx, {
            actorAccountId: f.owner.id, machineId: f.machine.id, principal, level: 'view', accessClass: 'full',
        }))).toMatchObject({ kind: 'saved', readiness: 'key_pending', canPrepareKeys: true });

        const census = await inTx(tx => access.readMachineRecipientCensusInTx(tx, {
            actorAccountId: f.owner.id, machineId: f.machine.id,
        }));
        if ('kind' in census) throw new Error(census.code);
        const [offered]: readonly ResourceRecipientCensusRowV1[] = census.recipients;
        const verified = offered && await resolveVerifiedResourceRecipientV1({
            ...offered, accountId: recipient.accountId, homeId: await getOrCreateServerIdentityId(),
        });
        if (!verified) throw new Error('Expected signed current PQ recipient');
        const tuple = await sealAccountRecipientDataKey({
            purpose: 'machine', dataKey: f.key, recipient: { kind: 'other', recipient: verified }, randomBytes: tweetnacl.randomBytes,
        });
        await expect(inTx(tx => access.commitMachineRecipientKeyEnvelopesInTx(tx, {
            actorAccountId: f.owner.id, machineId: f.machine.id,
            expectedMachineOwnerEnvelopeFingerprint: census.machineOwnerEnvelopeFingerprint!,
            expectedCallerDataEncryptionKey: census.callerDataEncryptionKey!,
            expectedMetadataVersion: census.content.metadataVersion,
            expectedDaemonStateVersion: census.content.daemonStateVersion,
            recipientKeyEnvelopes: [tuple],
        }))).resolves.toEqual({ appliedRecipientAccountIds: [recipient.accountId], skippedRecipientAccountIds: [] });

        const ownerView = await inTx(tx => access.listMachineAccessGrantsInTx(tx, {
            actorAccountId: f.owner.id, machineId: f.machine.id, includeAccessClass: true, includeGrantAccessClass: true,
        }));
        expect(ownerView).toMatchObject({
            canManage: true,
            grants: [{
                principal, level: 'view', accessClass: 'full', readiness: 'ready',
                audience: [{ accountId: recipient.accountId, readiness: 'ready', reason: null, canPrepareKeys: false }],
            }],
        });

        const recipientView = await inTx(tx => access.listMachineAccessGrantsInTx(tx, {
            actorAccountId: recipient.accountId, machineId: f.machine.id, includeAccessClass: true, includeGrantAccessClass: true,
        }));
        expect(recipientView).toMatchObject({
            access: { role: 'use', resourceMode: 'e2ee', accessState: 'ready', effectiveAccessClass: 'full' },
        });
    });

    it('E2EE refuses Plain, derives pending until current tuple and rejects stale holder, owner and recipient bindings atomically', async () => {
        const f = await fixture('e2ee'); const plain = await account(); const recipient = await account('e2ee');
        await createRotatedE2eeAccount({ existingAccountId: recipient.id });
        // A native job supplies access authority, never recipient encryption material.
        const admittedOpening = async () => (await access.readAccessibleMachineOpeningsInTx(db, {
            actorAccountId: recipient.id, machineIds: [f.machine.id], admission: {
                actorAccountId: recipient.id, machineId: f.machine.id, custodianAccountId: f.owner.id,
                installationId: f.machine.installationId!, role: 'use', encryptionMode: 'e2ee',
            },
        })).get(f.machine.id);
        expect(await grant(f.owner.id, f.machine.id, plain.id)).toEqual({ kind: 'refused', code: 'recipient_encryption_incompatible' });
        expect(await db.machineGrant.count({ where: { principalKind: 'account', machineId: f.machine.id, accountId: plain.id } })).toBe(0);
        expect(await grant(f.owner.id, f.machine.id, recipient.id, 'admin')).toMatchObject({ kind: 'saved', readiness: 'key_pending' });
        expect(await access.resolveMachineAdmission({ actorAccountId: recipient.id, machineId: f.machine.id })).toEqual({ kind: 'denied', code: 'recipient_key_pending' });
        expect(await admittedOpening()).toMatchObject({ access: { accessState: 'key_pending' }, callerDataEncryptionKey: null });
        const third = await account('e2ee');
        await createRotatedE2eeAccount({ existingAccountId: third.id });
        // Somebody with Manage shares the computer like its owner does; their own client then asks the computer to record it.
        expect(await grant(recipient.id, f.machine.id, third.id, 'admin')).toMatchObject({ kind: 'saved', readiness: 'key_pending' });
        expect(await inTx(tx => access.listMachineAccessGrantsInTx(tx, { actorAccountId: recipient.id, machineId: f.machine.id })))
            .toMatchObject({ canManage: true, grants: expect.arrayContaining([expect.objectContaining({ principal: { kind: 'account', accountId: third.id }, level: 'admin' })]) });
        expect(await inTx(tx => access.readMachineRecipientCensusInTx(tx, { actorAccountId: recipient.id, machineId: f.machine.id }))).toEqual({ kind: 'refused', code: 'access_denied' });
        expect(await inTx(tx => access.removeMachineAccessGrantInTx(tx, { actorAccountId: recipient.id, machineId: f.machine.id, principal: { kind: 'account', accountId: third.id } }))).toEqual({ kind: 'removed', effectiveAccess: 'none' });
        expect(await grant(f.owner.id, f.machine.id, f.owner.id, 'admin')).toEqual({ kind: 'refused', code: 'custodian_protected' });
        const census = await inTx(tx => access.readMachineRecipientCensusInTx(tx, { actorAccountId: f.owner.id, machineId: f.machine.id }));
        if ('kind' in census) throw new Error(census.code);
        const input = { actorAccountId: f.owner.id, machineId: f.machine.id, expectedMachineOwnerEnvelopeFingerprint: census.machineOwnerEnvelopeFingerprint!,
            expectedCallerDataEncryptionKey: census.callerDataEncryptionKey!, expectedMetadataVersion: census.content.metadataVersion, expectedDaemonStateVersion: census.content.daemonStateVersion,
            recipientKeyEnvelopes: [await sealCurrentRecipientEnvelope(recipient.id, f.key)] };
        expect(await inTx(tx => access.commitMachineRecipientKeyEnvelopesInTx(tx, input))).toMatchObject({ appliedRecipientAccountIds: [recipient.id] });
        expect(await access.resolveMachineAdmission({ actorAccountId: recipient.id, machineId: f.machine.id })).toMatchObject({ kind: 'admitted', role: 'manage' });
        const opening = await admittedOpening();
        expect(opening?.access).toMatchObject({ role: 'use', accessState: 'ready' });
        expect(encodeBase64(opening!.callerDataEncryptionKey!)).toBe(input.recipientKeyEnvelopes[0].encryptedDataKey);
        const foreignCensus = await inTx(tx => access.readMachineRecipientCensusInTx(tx, { actorAccountId: recipient.id, machineId: f.machine.id }));
        expect(foreignCensus).not.toHaveProperty('dataEncryptionKey');
        expect(foreignCensus).not.toHaveProperty('machineOwnerDataEncryptionKey');
        if ('kind' in foreignCensus) throw new Error(foreignCensus.code);
        expect(foreignCensus.callerDataEncryptionKey).toBe(input.recipientKeyEnvelopes[0].encryptedDataKey);
        expect(await grant(recipient.id, f.machine.id, third.id, 'admin')).toMatchObject({ kind: 'saved', readiness: 'key_pending' });
        expect(await grant(recipient.id, f.machine.id, f.owner.id, 'view')).toEqual({ kind: 'refused', code: 'custodian_protected' });
        const managerCommit = { ...input, actorAccountId: recipient.id, expectedCallerDataEncryptionKey: foreignCensus.callerDataEncryptionKey!,
            recipientKeyEnvelopes: [await sealCurrentRecipientEnvelope(third.id, f.key)] };
        await grant(f.owner.id, f.machine.id, recipient.id, 'view');
        expect(await grant(recipient.id, f.machine.id, third.id, 'view')).toEqual({ kind: 'refused', code: 'access_denied' });
        expect(await inTx(tx => access.listMachineAccessGrantsInTx(tx, { actorAccountId: recipient.id, machineId: f.machine.id }))).toMatchObject({ canManage: false });
        expect(await inTx(tx => access.commitMachineRecipientKeyEnvelopesInTx(tx, managerCommit))).toEqual({ kind: 'refused', code: 'access_denied' });
        expect(await db.machineKeyEnvelope.count({ where: { machineId: f.machine.id, recipientAccountId: third.id } })).toBe(0);
        await grant(f.owner.id, f.machine.id, recipient.id, 'admin');
        expect(await inTx(tx => access.commitMachineRecipientKeyEnvelopesInTx(tx, managerCommit))).toMatchObject({ appliedRecipientAccountIds: [third.id] });
        expect(await access.resolveMachineAdmission({ actorAccountId: third.id, machineId: f.machine.id, requiredRole: 'manage' })).toMatchObject({ kind: 'admitted', role: 'manage', custodianAccountId: f.owner.id });
        expect(await inTx(tx => access.commitMachineRecipientKeyEnvelopesInTx(tx, { ...input, expectedDaemonStateVersion: 99 }))).toEqual({ kind: 'refused', code: 'machine_key_changed' });
        await db.account.update({ where: { id: recipient.id }, data: { xWingContentPublicKey: new Uint8Array(tweetnacl.randomBytes(1216)) } });
        expect(await inTx(tx => access.commitMachineRecipientKeyEnvelopesInTx(tx, input))).toEqual({ kind: 'refused', code: 'recipient_binding_changed' });
        expect(await access.resolveMachineAdmission({ actorAccountId: recipient.id, machineId: f.machine.id })).toEqual({ kind: 'denied', code: 'recipient_key_pending' });
        expect(await admittedOpening()).toMatchObject({ access: { accessState: 'key_pending' }, callerDataEncryptionKey: null });
        await db.machine.update({ where: { id: f.machine.id }, data: { dataEncryptionKey: new Uint8Array(sealEncryptedDataKeyEnvelopeV1({ purpose: 'machine', suite: 'legacy', dataKey: tweetnacl.randomBytes(32), recipientPublicKey: f.owner.keys.publicKey, randomBytes: tweetnacl.randomBytes })) } });
        expect(await inTx(tx => access.commitMachineRecipientKeyEnvelopesInTx(tx, input))).toEqual({ kind: 'refused', code: 'machine_key_changed' });
    });

    it('derives data-key-envelope census access once per request for owner and foreign manager', async () => {
        const f = await fixture('e2ee'); const manager = await account('e2ee');
        await grant(f.owner.id, f.machine.id, manager.id, 'admin');
        await db.machineKeyEnvelope.create({ data: { machineId: f.machine.id, recipientAccountId: manager.id,
            encryptedDataKey: new Uint8Array(sealEncryptedDataKeyEnvelopeV1({ purpose: 'machine', suite: 'legacy', dataKey: f.key, recipientPublicKey: manager.keys.publicKey, randomBytes: tweetnacl.randomBytes })),
            machineOwnerEnvelopeFingerprint: computeMachineOwnerEnvelopeFingerprintV1(f.machine.dataEncryptionKey!),
            recipientContentPublicKeyFingerprint: computeContentPublicKeyFingerprint(manager.keys.publicKey) } });
        const census = (actorAccountId: string) => inTx(async tx => {
            const observed = observePrismaReads(tx, ['machine', 'account', 'machineKeyEnvelope']);
            const value = await access.readMachineRecipientCensusInTx(observed.tx, { actorAccountId, machineId: f.machine.id });
            if ('kind' in value) throw new Error(value.code);
            return { value, reads: observed.reads };
        });
        const owned = await census(f.owner.id);
        expect(owned.value.callerDataEncryptionKey).not.toBeNull();
        expect(owned.reads.filter(read => read.startsWith('machine.'))).toHaveLength(1);
        const foreign = await census(manager.id);
        expect(foreign.value.callerDataEncryptionKey).not.toBeNull();
        expect(foreign.reads.filter(read => read.startsWith('machine.'))).toHaveLength(1);
        expect(foreign.reads.filter(read => read.startsWith('machineKeyEnvelope.'))).toHaveLength(1);
    });

    it('set-acquires recipient material while preserving exception paging and all-before-write refusal', async () => {
        const f = await fixture('e2ee');
        const recipients = (await Promise.all(Array.from({ length: 13 }, () => account('e2ee')))).sort((a, b) => a.id.localeCompare(b.id));
        for (const recipient of recipients) await createRotatedE2eeAccount({ existingAccountId: recipient.id });
        await db.machineGrant.createMany({ data: recipients.map(recipient => ({ principalKind: 'account', machineId: f.machine.id,
            accountId: recipient.id, accessLevel: 'view', createdByAccountId: f.owner.id })) });
        const actor = { actorAccountId: f.owner.id, machineId: f.machine.id };
        const read = (cursor?: string, state: 'all' | 'action_required' = 'action_required') => inTx(async tx => {
            const observed = observePrismaReads(tx, ['account', 'machineKeyEnvelope']);
            // Observe the real relational acquisition as well as any duplicate
            // model reads: paging exceptions must not rescan per page chunk.
            let audienceQueries = 0;
            const traced = new Proxy(observed.tx, { get(target, property, receiver) {
                const value = Reflect.get(target, property, receiver);
                if (property !== '$queryRawUnsafe') return typeof value === 'function' ? value.bind(target) : value;
                return (...args: unknown[]) => {
                    audienceQueries++;
                    return Reflect.apply(value, target, args);
                };
            } });
            const value = await access.readMachineRecipientCensusInTx(traced, { ...actor, query: { limit: 2, state, ...(cursor ? { cursor } : {}) } });
            if ('kind' in value) throw new Error(value.code);
            return { value, reads: observed.reads, audienceQueries };
        });
        const first = await read();
        expect(first.value.recipients.map(row => row.recipientAccountId)).toEqual(recipients.slice(0, 2).map(row => row.id));
        const pages = [first];
        while (pages[pages.length - 1].value.nextCursor) pages.push(await read(pages[pages.length - 1].value.nextCursor!));
        expect(pages.flatMap(page => page.value.recipients).map(row => row.recipientAccountId))
            .toEqual(recipients.map(row => row.id));
        const entries = await Promise.all(recipients.map(recipient =>
            sealCurrentRecipientEnvelope(recipient.id, f.key)));
        const input = { ...actor, expectedMachineOwnerEnvelopeFingerprint: first.value.machineOwnerEnvelopeFingerprint!,
            expectedCallerDataEncryptionKey: first.value.callerDataEncryptionKey!, expectedMetadataVersion: first.value.content.metadataVersion,
            expectedDaemonStateVersion: first.value.content.daemonStateVersion, recipientKeyEnvelopes: entries };
        const sample = async (recipientKeyEnvelopes: typeof entries) => {
            const actions: string[] = [];
            const stop = observeSqliteRequests({ before: ({ model, action, args }) => {
                if (model === 'MachineKeyEnvelope'
                    || (action === 'executeRaw' && JSON.stringify(args).includes('MachineKeyEnvelope'))) actions.push(action);
            } });
            try {
                const committed = await inTx(async tx => {
                    const observed = observePrismaReads(tx, ['account']);
                    const value = await access.commitMachineRecipientKeyEnvelopesInTx(observed.tx, { ...input, recipientKeyEnvelopes });
                    return { value, reads: observed.reads };
                });
                expect(committed.value).toEqual({
                    appliedRecipientAccountIds: recipientKeyEnvelopes.map(row => row.recipientAccountId), skippedRecipientAccountIds: [],
                });
                return { actions, reads: committed.reads };
            } finally { stop(); }
        };
        const firstCommit = await sample(entries.slice(0, 10));
        const retained = await db.machineKeyEnvelope.findMany({ where: { machineId: f.machine.id } });
        const mixedCommit = await sample(entries);
        const replay = await sample(entries.slice(0, 10));
        const current = await db.machineKeyEnvelope.findMany({ where: { machineId: f.machine.id } });
        expect(current).toHaveLength(recipients.length);
        for (const existing of retained) {
            expect(current.find(row => row.recipientAccountId === existing.recipientAccountId)?.createdAt).toEqual(existing.createdAt);
        }
        console.info('machine-share-envelope-requests', { first: firstCommit.actions, mixed: mixedCommit.actions, replay: replay.actions });
        const committed = mixedCommit;
        const healthy = await read();
        expect(healthy.value).toMatchObject({ recipients: [], nextCursor: null });
        const all = await read(undefined, 'all');
        expect(all.value.recipients.map(row => row.encryptedDataKey)).toEqual(entries.slice(0, 2).map(row => row.encryptedDataKey));
        const sparse = [3, 7, 8, 11].map(index => recipients[index].id);
        await db.machineKeyEnvelope.deleteMany({ where: { machineId: f.machine.id, recipientAccountId: { in: sparse } } });
        const sparseFirst = await read();
        const sparseLast = await read(sparseFirst.value.nextCursor!);
        expect([...sparseFirst.value.recipients, ...sparseLast.value.recipients].map(row => row.recipientAccountId)).toEqual(sparse);
        expect(sparseLast.value.nextCursor).toBeNull();
        await inTx(tx => access.commitMachineRecipientKeyEnvelopesInTx(tx, input));
        const healthyTailExceptions = [0, 1, 11, 12].map(index => recipients[index].id);
        await db.machineKeyEnvelope.deleteMany({ where: { machineId: f.machine.id, recipientAccountId: { in: healthyTailExceptions } } });
        const healthyTail = await read();
        const healthyTailLast = await read(healthyTail.value.nextCursor!);
        expect([...healthyTail.value.recipients, ...healthyTailLast.value.recipients].map(row => row.recipientAccountId)).toEqual(healthyTailExceptions);
        expect(healthyTailLast.value.nextCursor).toBeNull();
        // A later stale binding must prevent even earlier valid entries from being written.
        await db.machineKeyEnvelope.deleteMany({ where: { machineId: f.machine.id } });
        await db.account.update({ where: { id: recipients[4].id }, data: { xWingContentPublicKey: new Uint8Array(tweetnacl.randomBytes(1216)) } });
        expect(await inTx(tx => access.commitMachineRecipientKeyEnvelopesInTx(tx, input)))
            .toEqual({ kind: 'refused', code: 'recipient_binding_changed' });
        expect(await db.machineKeyEnvelope.count({ where: { machineId: f.machine.id } })).toBe(0);
        await db.machineGrant.delete({ where: { principalKind: 'account', machineId_accountId: { machineId: f.machine.id, accountId: recipients[4].id } } });
        expect(await inTx(tx => access.commitMachineRecipientKeyEnvelopesInTx(tx, input)))
            .toEqual({ kind: 'refused', code: 'access_denied' });
        expect(await db.machineKeyEnvelope.count({ where: { machineId: f.machine.id } })).toBe(0);
        for (const page of [...pages, healthy, all, sparseFirst, sparseLast, healthyTail, healthyTailLast]) {
            expect(page.audienceQueries).toBe(1);
            // Batched account.findMany reads for PQ recipient bindings (census page + stored envelopes),
            // bounded to at most 2 per page (never N+1) with zero machineKeyEnvelope model reads.
            expect(page.reads.every(read => read === 'account.findMany')).toBe(true);
            expect(page.reads.length).toBeLessThanOrEqual(2);
        }
        expect(firstCommit.actions).toEqual(['findMany', 'createMany']);
        expect(mixedCommit.actions).toEqual(['findMany', 'createMany', 'executeRaw']);
        expect(replay.actions).toEqual(['findMany', 'executeRaw']);
        // One batched account.findMany for recipient readiness + one for PQ recipient binding verification (never N+1).
        expect(committed.reads).toEqual(['account.findMany', 'account.findMany']);
    });

    it('preserves mixed Team member compatibility and key recoverability while allowing grant level edits', async () => {
        const f = await fixture('e2ee');
        const eligible = await account('e2ee');
        await createRotatedE2eeAccount({ existingAccountId: eligible.id });
        const incompatible = await account('plain');
        const unbound = await db.account.create({ data: { encryptionMode: 'e2ee', name: 'Unbound' } });
        const outsider = await account('e2ee');
        await db.account.update({ where: { id: eligible.id }, data: { name: 'Eligible' } });
        await db.account.update({ where: { id: incompatible.id }, data: { name: 'Plain member' } });
        const team = await db.team.create({ data: { name: 'Mixed Team' } });
        await db.teamMembership.create({ data: { teamId: team.id, accountId: f.owner.id, role: 'member' } });
        const principal = { kind: 'team' as const, teamId: team.id };
        for (const accountId of [eligible.id, incompatible.id, unbound.id]) {
            await db.teamMembership.create({ data: { teamId: team.id, accountId, role: 'member' } });
        }
        const actor = { actorAccountId: f.owner.id, machineId: f.machine.id };
        expect(await inTx(tx => access.setMachineAccessGrantInTx(tx, { ...actor, principal, level: 'view' })))
            .toMatchObject({ kind: 'saved', readiness: 'refused', canPrepareKeys: true });
        const list = () => inTx(tx => access.listMachineAccessGrantsInTx(tx, actor));
        const actorAccountIds = [f.owner.id, eligible.id, incompatible.id, unbound.id, outsider.id, eligible.id];
        const readAudience = () => inTx(tx => access.resolveMachineAccessForActorsInTx(tx, {
            machineId: f.machine.id, actorAccountIds,
        }));
        const pendingAudience = await readAudience();
        expect([...pendingAudience.keys()]).toEqual([...new Set(actorAccountIds)]);
        expect(pendingAudience.get(f.owner.id)).toMatchObject({ role: 'manage', accessState: 'ready', owned: true });
        expect(pendingAudience.get(eligible.id)).toMatchObject({ role: 'use', accessState: 'key_pending', reason: 'recipient_key_pending', canPrepareKeys: true });
        expect(pendingAudience.get(incompatible.id)).toMatchObject({ accessState: 'refused', reason: 'recipient_encryption_incompatible', canPrepareKeys: false });
        expect(pendingAudience.get(unbound.id)).toMatchObject({ accessState: 'key_pending', reason: 'encryption_material_unavailable', canPrepareKeys: false });
        expect(pendingAudience.get(outsider.id)).toBeNull();
        expect(await list()).toMatchObject({ canManage: true, grants: [{ readiness: 'refused', audience: expect.arrayContaining([
            { accountId: eligible.id, displayName: 'Eligible', readiness: 'key_pending', reason: 'recipient_key_pending', canPrepareKeys: true },
            { accountId: incompatible.id, displayName: 'Plain member', readiness: 'refused', reason: 'recipient_encryption_incompatible', canPrepareKeys: false },
            { accountId: unbound.id, displayName: 'Unbound', readiness: 'key_pending', reason: 'encryption_material_unavailable', canPrepareKeys: false },
        ]) }] });
        const census = await inTx(tx => access.readMachineRecipientCensusInTx(tx, actor));
        if ('kind' in census) throw new Error(census.code);
        const eligibleEnvelope = await sealCurrentRecipientEnvelope(eligible.id, f.key);
        expect(await inTx(tx => access.commitMachineRecipientKeyEnvelopesInTx(tx, { ...actor,
            expectedMachineOwnerEnvelopeFingerprint: census.machineOwnerEnvelopeFingerprint!,
            expectedCallerDataEncryptionKey: census.callerDataEncryptionKey!,
            expectedMetadataVersion: census.content.metadataVersion, expectedDaemonStateVersion: census.content.daemonStateVersion,
            recipientKeyEnvelopes: [eligibleEnvelope],
        }))).toMatchObject({ appliedRecipientAccountIds: [eligible.id] });
        expect(await inTx(tx => access.setMachineAccessGrantInTx(tx, { ...actor, principal, level: 'admin' })))
            .toMatchObject({ kind: 'saved', grant: { level: 'admin' }, canPrepareKeys: false });
        expect(await list()).toMatchObject({ grants: [{ level: 'admin', audience: expect.arrayContaining([
            { accountId: eligible.id, displayName: 'Eligible', readiness: 'ready', reason: null, canPrepareKeys: false },
            { accountId: incompatible.id, displayName: 'Plain member', readiness: 'refused', reason: 'recipient_encryption_incompatible', canPrepareKeys: false },
        ]) }] });
        expect(await access.resolveMachineAdmission({ actorAccountId: eligible.id, machineId: f.machine.id, requiredRole: 'manage' }))
            .toMatchObject({ kind: 'admitted', role: 'manage' });
        expect(await access.resolveMachineAdmission({ actorAccountId: incompatible.id, machineId: f.machine.id }))
            .toEqual({ kind: 'denied', code: 'recipient_encryption_incompatible' });
        const own = await inTx(tx => access.listMachineAccessGrantsInTx(tx, { actorAccountId: unbound.id, machineId: f.machine.id }));
        // Managing the computer includes sharing it.
        expect(own).toMatchObject({ canManage: true, access: { role: 'manage' } });
        const readyAudience = await readAudience();
        expect(readyAudience.get(eligible.id)).toMatchObject({ role: 'manage', accessState: 'ready', reason: null, canPrepareKeys: false });
        expect(readyAudience.get(incompatible.id)).toMatchObject({ accessState: 'refused', reason: 'recipient_encryption_incompatible' });
        expect(readyAudience.get(unbound.id)).toMatchObject({ accessState: 'key_pending', reason: 'encryption_material_unavailable' });
        await db.machine.update({ where: { id: f.machine.id }, data: { revokedAt: new Date() } });
        const revokedAudience = await readAudience();
        expect(revokedAudience.get(f.owner.id)).toMatchObject({ accessState: 'ready', owned: true });
        for (const accountId of [eligible.id, incompatible.id, unbound.id, outsider.id]) expect(revokedAudience.get(accountId)).toBeNull();
        await inTx(async tx => {
            const observed = observePrismaReads(tx, ['machine']);
            expect(await access.resolveMachineAccessForActorsInTx(observed.tx, { machineId: f.machine.id, actorAccountIds: [] })).toEqual(new Map());
            expect(observed.reads).toEqual([]);
            expect(await access.resolveMachineAccessForActorsInTx(tx, { machineId: crypto.randomUUID(), actorAccountIds }))
                .toEqual(new Map([...new Set(actorAccountIds)].map(accountId => [accountId, null])));
        });
    });
});
