import { materializeNextPendingQueueV2Message } from '../../../../../cli/src/api/session/pendingQueueV2Transport';
import { createCliActionDeps } from '../../../../../cli/src/session/actions/createCliActionDeps';
import { machinesRoutes } from "@/app/api/routes/machines/machinesRoutes";
import { CURRENT_MACHINE_OPERATION_PROTOCOL_CAPABILITIES_V1 } from '../../../../../cli/src/api/apiMachine';
import { MACHINE_UPDATE_OPERATION_PROTOCOL_CAPABILITIES_EVENT_V1 } from '@happier-dev/protocol/machines/operationProtocolCapabilitiesV1';
import { registerMachineOperationCapabilitiesHandler } from '@/app/api/socket/machineOperationCapabilities';
import { afterAll, beforeAll, beforeEach, describe, expect, it, onTestFinished, vi } from "vitest";
import { randomUUID } from "node:crypto";
import { createServer } from "node:http";
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Server as SocketIOServer } from "socket.io";
import axios from "axios";
import tweetnacl from 'tweetnacl';
import type { Prisma } from "@prisma/client";
import {
    createActionExecutor,
    deriveWorkflowSessionInputLocalIdV2,
    buildTrustedHostSessionInputAdmissionV1,
    SESSION_MESSAGE_PROVENANCE_META_KEY,
    settleSessionInputRequestV1,
    settleSessionInputRequestV2,
    settleSessionMessageProvenanceV1,
    settleSessionMessageProvenanceV2,
    withSessionInputAuthorityV1,
    withSessionInputAuthority,
    type SessionInputAdmissionReceiptV1,
    SessionInputAdmissionReceiptV1Schema,
    type SessionMessageDeliveryResolutionV1,
    type SessionMessageAcceptedDeliveryContentV1,
    type SessionMessageProvenanceV1,
    ManagedWakeTargetV1Schema,
    ManagedResourceV1Schema, createManagedPolicyProofV1, encodeManagedPolicyProofV1, MANAGED_POLICY_PROOF_HEADER,
} from "@happier-dev/protocol";

import { db, getActivePrismaRuntime } from "@/storage/db";
import { captureSqlTelemetry } from "@/utils/sqlTelemetry";
import { reserveNextPendingQueuePosition } from "./reserveNextPendingQueuePosition";
import { createSessionInputReplyProgressInTx } from "@/app/session/messages/sessionMessageReply";
import { changeDeliveryMute } from '@/app/session/follow/sessionDeliveryMuteService';
import { deriveSessionMessageReplyReturnLocalIdV1 } from '@happier-dev/protocol/sessions/messages/sessionMessageReplyV1';
import { auth } from "@/app/auth/auth";
import type { SessionAccessAuthentication } from "@/app/session/access/sessionAccessAuthentication";
import { createPresentUserSessionAccessAuthentication } from "@/app/session/access/sessionAccessAuthentication.testkit";
import { readSessionAccessAuthenticationFromRequest } from "@/app/session/access/sessionAccessAuthentication";
import { readStoredSessionInputAdmissionReceipt } from '@/app/session/messages/sessionInputAdmission';
import { API_TOKEN_FULL_GRANT_V1 } from '@happier-dev/protocol/auth/apiTokenGrant';
import { ACCEPTED_PENDING_SETTLEMENT_EVENT_V1 } from '@happier-dev/protocol/sessions/pending/acceptedPendingSettlementV1';
import { SESSION_RUNTIME_ACTIVITY_SNAPSHOT_EVENT } from '@happier-dev/protocol/sessions/runtime/activity/transport';
import {
    blockPendingDelivery,
    deletePendingMessage as deletePendingMessageWithAuthentication,
    dismissPendingDelivery as dismissPendingDeliveryWithAuthentication,
    discardPendingMessage as discardPendingMessageWithAuthentication,
    enqueuePendingMessageByAuthenticatedMachine,
    enqueuePendingMessage as enqueuePendingMessageWithAction,
    listQueuedExecutionRunPendingTargetsForSessions,
    listPendingMessages as listPendingMessagesWithAuthentication,
    markPendingDeliveryHandled as markPendingDeliveryHandledWithAuthentication,
    materializeNextPendingMessage as materializeNextPendingMessageWithAuthority,
    reorderPendingMessages as reorderPendingMessagesWithAuthentication,
    resolveAcceptedPendingDelivery as resolveAcceptedPendingDeliveryWithAuthority,
    sendPendingDeliveryAsNew as sendPendingDeliveryAsNewWithAuthentication,
    settlePendingInputAdmission,
    restorePendingMessage as restorePendingMessageWithAuthentication,
    updatePendingMessage as updatePendingMessageWithAuthentication,
    updatePendingRequestedAction as updatePendingRequestedActionWithAuthentication,
} from "./pendingMessageService";
import { serializePendingMaterializedMessage } from "./serializePendingMaterializedMessage";
import { createLightSqliteHarness, type LightSqliteHarness } from "@/testkit/lightSqliteHarness";
import { createAuthenticatedFakeSocket, createFakeSocket, createSocketRoomDiscoveryHarness, getSocketHandler } from "@/app/api/testkit/socketHarness";
import { sessionUpdateHandler } from "@/app/api/socket/sessionUpdateHandler";
import { eventRouter } from "@/app/events/eventRouter";
import { activityCache } from "@/app/presence/sessionCache";
import { createSessionPublisherPresence } from "@/app/presence/sessionPublisherPresence";
import { drainHomeCloudPendingInputs } from "@/app/session/cloud/drainHomeCloudPendingInputs";
import { freshHomeCloudPendingClaim } from "./materializeNextPendingMessage";
import { homeCloudPendingRequester } from './homeCloudPendingRequester';
import { reconcileSessionPendingQueueStateInTx } from "./reconcileSessionPendingQueueState";
import { inTx } from "@/storage/inTx";
import { withAuthenticatedTestApp } from "@/app/api/testkit/sqliteFastify";
import { sessionPendingRoutes } from "@/app/api/routes/session/pendingRoutes";
import { changesRoutes } from "@/app/api/routes/changes/changesRoutes";
import { readManagedWakeTargets, assertManagedWakeOriginCurrentInTx } from '@/app/machines/managed/managedWake';
import { prepareManagedPolicy, reportManagedIntent } from '@/app/machines/managed/managedMutations';
import { LUME_PLUGIN } from '../../../../../../packages/plugins/machine-lume/src/manifest';
import { registerSessionListingRoutes } from "@/app/api/routes/session/registerSessionListingRoutes";
import { registerSessionMessageRoutes } from "@/app/api/routes/session/registerSessionMessageRoutes";
import { registerAccountEncryptionRoutes } from '@/app/api/routes/account/registerAccountEncryptionRoutes';
import { registerAccountProfileRoute } from '@/app/api/routes/account/registerAccountProfileRoute';
import { registerManagedMachineRoutes } from '@/app/machines/managed/managedRoutes';
import { getOrCreateServerIdentityId } from '@/app/serverIdentity/serverIdentity';
import { mapPendingActivationAuthorization, mapPendingActivationFailureDetails } from './pendingActivationAuthorization';
import { createSessionTurnLifecycle } from '../../../../../cli/src/agent/runtime/session/turn/lifecycle';
import { createHostRuntimeActivityProjection } from '../../../../../cli/src/agent/runtime/session/activity/createHostRuntimeActivityProjection';
import { AgentSessionRuntimeEventV1Schema } from '@happier-dev/protocol';
import { applySessionTurnMutation, createSessionMessage } from '@/app/session/sessionWriteService';
import { createSignedAccountContentBinding } from '@/testkit/accountEncryption';
import { AutonomousExchangeRootV1Schema } from '@happier-dev/protocol/sessions/messages/autonomousExchangeV1';
import { listSessionFollowSources, setOtherSessionFollowSource, observeRunFollowOccurrenceRoutes, setSessionFollowSource } from '@/app/session/follow/sessionFollowEdgeService';
import { readCurrentExecutionRunFollowSource } from '@/app/session/follow/executionRunFollowSource';
import { deriveSessionFollowInputLocalIdV1 } from '@happier-dev/protocol/sessions/follow/sessionFollowInputV1';
import { setSessionManager } from '@/app/session/follow/sessionManagerService';
import { readAutonomousExchangeControl, controlAutonomousExchange } from './autonomousExchangeControl';
import { encodePlainMachineStoredContent, MACHINE_PLAIN_DATA_KEY_MARKER } from '@happier-dev/protocol/machines/machineStoredContent';
import { decodeBase64 } from 'privacy-kit';
import { createCliChannelsJourney } from '../../../../../cli/src/session/services/channelsJourney.composed.testkit';
import { ApiSessionClient } from '../../../../../cli/src/api/session/sessionClient';
import { createPlainSessionFixture } from '../../../../../cli/src/testkit/backends/sessionFixtures';
import { createTestMetadata } from '../../../../../cli/src/testkit/backends/sessionMetadata';
import { createApiSessionSocketStub } from '../../../../../cli/src/testkit/backends/apiSessionSocketHarness';
import { createSocketTransportAdapter } from '@happier-dev/sync-client';
import { FeaturesResponseSchema } from '@happier-dev/protocol';
import { ConversationObservationV1Schema } from '@happier-dev/channels-protocol/v1';
import { readSessionInputAuthority } from '@happier-dev/protocol/sessions/messages/sessionInputAdmission';
import { UpdateSchema, UserMessageSchema } from '../../../../../cli/src/api/types';
import { handleSessionNewMessageUpdate } from '../../../../../cli/src/api/session/sessionNewMessageUpdate';
import { isPermissionModeGrantedV1 } from '@happier-dev/protocol/auth/apiTokenGrant';
import { SESSION_PERMISSION_MODES } from '@happier-dev/protocol/sessions/metadata/sessionPermissionModes';
import { buildProtectedSessionInputTextRecordV1 } from '@happier-dev/protocol/sessions/messages/sessionInputAdmission';
import { encodeBase64, encrypt } from '../../../../../cli/src/api/encryption';
import { MessageQueue2 } from '../../../../../cli/src/agent/runtime/modeMessageQueue';
import { registerPermissionModeMessageQueueBinding } from '../../../../../cli/src/agent/runtime/permissions/bindModeQueue';
import { combinePermissionModeQueuedPrompts, type PermissionModeQueuedPrompt, type PermissionModeQueuedPromptMode } from '../../../../../cli/src/agent/runtime/permissions/queuedPrompt';
import { createSessionProviderInputOutcomeBinding } from '@happier-dev/agent-session-host/providerInputOutcome';
import { sendSessionMessage, waitForSessionInputResult } from '../../../../../cli/src/session/services/sendSessionMessage';
import { createManagedSessionDirectories } from '../../../../../cli/src/session/creation/managedSessionDirectories';
import { buildSessionStopHoldV1 } from '@happier-dev/protocol/sessions/metadata/sessionExplicitStopV1';
import { SPAWN_SESSION_ERROR_CODES } from '@happier-dev/protocol/spawnSession';
import { createWorkflowSessionStepExecutor } from '../../../../../cli/src/daemon/workflows/sessionStepExecutor';
import { installAxiosFastifyAdapter } from '../../../../../cli/src/testkit/http/axiosAdapter';
import { runWithServerHttpBaseUrl } from '../../../../../cli/src/api/client/serverHttpBaseUrl';
import * as cliSessionSockets from '../../../../../cli/src/api/session/sockets';
import { sealEncryptedDataKeyEnvelopeV1 } from '@happier-dev/protocol/crypto/encryptedDataKeyEnvelopeV1';
import { admitAccountWritePolicy, sealAccountScopedBlobCiphertext } from '@happier-dev/protocol/crypto/accountScopedCipher';

type EnqueuePendingMessageParams = Parameters<typeof enqueuePendingMessageWithAction>[0];
const authentication = createPresentUserSessionAccessAuthentication();
const enqueuePendingMessage = (
    params: Omit<EnqueuePendingMessageParams, "authentication" | "requestedAction"> & Partial<Pick<EnqueuePendingMessageParams, "requestedAction">>,
) => enqueuePendingMessageWithAction({
    ...params,
    authentication,
    requestedAction: params.requestedAction ?? { v: 1, kind: "enqueue" },
} as EnqueuePendingMessageParams);

type WithoutAuthentication<T> = T extends unknown ? Omit<T, "authentication"> : never;

const withPresentUserAuthentication = <TParams extends object>(
    params: TParams,
): TParams & Readonly<{ authentication: SessionAccessAuthentication }> => ({ ...params, authentication });

const deletePendingMessage = (params: WithoutAuthentication<Parameters<typeof deletePendingMessageWithAuthentication>[0]>) =>
    deletePendingMessageWithAuthentication(withPresentUserAuthentication(params));
const dismissPendingDelivery = (params: WithoutAuthentication<Parameters<typeof dismissPendingDeliveryWithAuthentication>[0]>) =>
    dismissPendingDeliveryWithAuthentication(withPresentUserAuthentication(params));
const discardPendingMessage = (params: WithoutAuthentication<Parameters<typeof discardPendingMessageWithAuthentication>[0]>) =>
    discardPendingMessageWithAuthentication(withPresentUserAuthentication(params));
const listPendingMessages = (params: WithoutAuthentication<Parameters<typeof listPendingMessagesWithAuthentication>[0]>) =>
    listPendingMessagesWithAuthentication(withPresentUserAuthentication(params));
const markPendingDeliveryHandled = (params: WithoutAuthentication<Parameters<typeof markPendingDeliveryHandledWithAuthentication>[0]>) =>
    markPendingDeliveryHandledWithAuthentication(withPresentUserAuthentication(params));
const reorderPendingMessages = (params: WithoutAuthentication<Parameters<typeof reorderPendingMessagesWithAuthentication>[0]>) =>
    reorderPendingMessagesWithAuthentication(withPresentUserAuthentication(params));
const sendPendingDeliveryAsNew = (params: WithoutAuthentication<Parameters<typeof sendPendingDeliveryAsNewWithAuthentication>[0]>) =>
    sendPendingDeliveryAsNewWithAuthentication(withPresentUserAuthentication(params));
const restorePendingMessage = (params: WithoutAuthentication<Parameters<typeof restorePendingMessageWithAuthentication>[0]>) =>
    restorePendingMessageWithAuthentication(withPresentUserAuthentication(params));
const updatePendingMessage = (params: WithoutAuthentication<Parameters<typeof updatePendingMessageWithAuthentication>[0]>) =>
    updatePendingMessageWithAuthentication(withPresentUserAuthentication(params));
const updatePendingRequestedAction = (params: WithoutAuthentication<Parameters<typeof updatePendingRequestedActionWithAuthentication>[0]>) =>
    updatePendingRequestedActionWithAuthentication(withPresentUserAuthentication(params));

describe("pendingMessageService (shared sessions)", () => {
    it.each([1, 5])("publishes HTTP Send with a bounded SQL budget (%i recipients)", async count => {
        harness.resetEnv({ HAPPIER_SQL_TELEMETRY: "1",
            HAPPIER_FEATURE_ENCRYPTION__STORAGE_POLICY: "optional" });
        const owner = await db.account.create({ data: { publicKey: randomUUID(), encryptionMode: "plain" } });
        const session = await db.session.create({ data: {
            accountId: owner.id, tag: randomUUID(), metadata: "{}", encryptionMode: "plain", active: false,
            currentStorageState: "hosted",
        } });
        const recipients = [owner.id];
        for (let index = 1; index < count; index++) {
            const recipient = await db.account.create({ data: { publicKey: randomUUID(), encryptionMode: "plain" } });
            recipients.push(recipient.id);
            await shareSession({ sessionId: session.id, ownerId: owner.id, participantId: recipient.id, accessLevel: "view" });
        }
        const token = await auth.createToken(owner.id, undefined, {
            signIn: { none: "readiness" }, kind: "account", authority: "present_user",
        });
        const url = `/v2/sessions/${session.id}/pending`;
        const headers = { authorization: `Bearer ${token}` };
        await withAuthenticatedTestApp(sessionPendingRoutes, async app => {
            expect((await app.inject({ url, headers })).statusCode).toBe(200);
            const { result: response, summary } = await captureSqlTelemetry(() => app.inject({ method: "POST", url, headers, payload: {
                localId: "first-send", requestedAction: { v: 1, kind: "send_now" },
                content: { t: "plain", v: { role: "user", content: { type: "text", text: "pending input" } } },
            } }));
            expect(response.statusCode).toBe(200);
            expect(response.json()).toMatchObject({ didWrite: true });
            const rows = await db.accountChange.findMany({ where: { kind: "session", entityId: session.id }, orderBy: { accountId: "asc" } });
            expect(rows.map(row => row.accountId)).toEqual(recipients.sort());
            expect(rows.find(row => row.accountId === owner.id)?.hint).toMatchObject({ pendingActivationRequestId: "first-send" });
            for (const row of rows.filter(row => row.accountId !== owner.id)) {
                expect(row.hint).not.toHaveProperty("pendingActivationRequestId");
            }
            expect(summary?.sqlCount).toBeLessThanOrEqual(count === 1 ? 31 : 33);
        }, { authentication: "real" });
    });

    it("replays an identical HTTP Send without publication reads, events, or feed changes", async () => {
        harness.resetEnv({ HAPPIER_SQL_TELEMETRY: "1", HAPPIER_FEATURE_ENCRYPTION__STORAGE_POLICY: "optional" });
        const owner = await db.account.create({ data: { publicKey: randomUUID(), encryptionMode: "plain" } });
        const session = await db.session.create({ data: {
            accountId: owner.id, tag: randomUUID(), metadata: "{}", encryptionMode: "plain", active: false,
        } });
        const token = await auth.createToken(owner.id, undefined, {
            signIn: { none: "readiness" }, kind: "account", authority: "present_user",
        });
        const url = `/v2/sessions/${session.id}/pending`;
        const headers = { authorization: `Bearer ${token}` };
        const localId = "replayed-send";
        await withAuthenticatedTestApp(sessionPendingRoutes, async app => {
            expect((await app.inject({ url, headers })).statusCode).toBe(200);
            const send = () => app.inject({ method: "POST", url, headers, payload: {
                localId, requestedAction: { v: 1, kind: "send_now" },
                content: { t: "plain", v: { role: "user", content: { type: "text", text: "pending input" } } },
            } });
            const events = vi.spyOn(eventRouter, "emitUpdate");
            try {
                const first = await send();
                expect(first.statusCode, first.body).toBe(200);
                expect(first.json()).toMatchObject({ didWrite: true });
                expect(events).toHaveBeenCalled();
                const feedBefore = await db.accountChange.findMany({ where: { accountId: owner.id }, orderBy: { cursor: "asc" } });
                events.mockClear();
                const queueBefore = await db.session.findUniqueOrThrow({ where: { id: session.id },
                    select: { pendingQueueSeq: true } });

                const { result: replay, summary } = await captureSqlTelemetry(send);
                expect(replay.statusCode, replay.body).toBe(200);
                const { pendingActivationAuthorization, ...accepted } = first.json();
                expect(pendingActivationAuthorization).toMatchObject({ requestId: localId, status: "waiting" });
                expect(replay.json()).toEqual({ ...accepted, didWrite: false });
                expect(events).not.toHaveBeenCalled();
                expect(await db.accountChange.findMany({ where: { accountId: owner.id }, orderBy: { cursor: "asc" } })).toEqual(feedBefore);
                expect(await db.session.findUniqueOrThrow({ where: { id: session.id },
                    select: { pendingQueueSeq: true } })).toEqual(queueBefore);
                expect(summary?.sqlCount).toBe(12);
            } finally { events.mockRestore(); }
        }, { authentication: "real" });
    });
    it.each([true, false])('retains refused resume cause through the Pending route (reply observer %s)', async (observeReply) => {
        const errorDetail = { kind: 'connected_service_resume_unreachable', uxDiagnostic: { code: 'provider_session_state_unavailable_for_resume', failurePhase: 'continuity', source: 'spawn_resume', retryable: false, suggestedActions: ['start_fresh_under_selected_account', 'resume_current_account', 'open_connected_accounts'] } } as const;
        const owner = await createAccount('resume-refused');
        const session = await createSession(owner.id);
        const localId = 'resume-refused-input';
        expect(await enqueuePendingMessage({ actorUserId: owner.id, sessionId: session.id, localId,
            ciphertext: 'retained-input', ...(observeReply ? { reply: { mode: 'wait' as const } } : {}) })).toMatchObject({ ok: true });
        await withAuthenticatedTestApp(sessionPendingRoutes, async app => {
            // The cause is plaintext beside the input: Session content (prose, stderr, cwd, diagnostics) is refused.
            for (const contentBearing of [
                { ...errorDetail, uxDiagnostic: { ...errorDetail.uxDiagnostic, diagnostics: { reason: 'gemini_resume_unreachable' } } },
                { kind: 'launch_error', code: 'spawn_failed', message: 'Runner exited in /home/alice/private-repo' },
                { kind: 'launch_error', code: 'spawn_failed', childExit: { code: 1, signal: null, stderrHead: 'Error: /home/alice/.env' } },
                { kind: 'spawn_failure', reason: 'other', cwd: '/home/alice/private-repo' },
            ]) {
                const refused = await app.inject({ method: 'POST',
                    url: `/v2/sessions/${session.id}/pending/${localId}/discard`,
                    headers: { 'x-test-user-id': owner.id }, payload: { reason: 'resume_failed', errorDetail: contentBearing } });
                expect(refused.statusCode).toBe(400);
            }
            expect(await db.sessionPendingMessage.findUniqueOrThrow({ where: { sessionId_localId: { sessionId: session.id, localId } } }))
                .toMatchObject({ status: 'queued', deliveryFailure: null });
            const response = await app.inject({ method: 'POST',
                url: `/v2/sessions/${session.id}/pending/${localId}/discard`,
                headers: { 'x-test-user-id': owner.id }, payload: { reason: 'resume_failed', errorDetail } });
            expect(response.statusCode).toBe(200);
            expect(response.json()).toMatchObject({ ok: true, pendingCount: 0, pendingBlockedCount: 0 });
            const row = await db.sessionPendingMessage.findUniqueOrThrow({ where: { sessionId_localId: { sessionId: session.id, localId } } });
            expect(row).toMatchObject({ status: 'discarded', discardedReason: 'resume_failed',
                deliveryFailure: { code: 'resume_failed', errorDetail } });
            if (observeReply) expect(row.replyProgress).toMatchObject({ outcome: { kind: 'failed' } });
            else expect(row.replyProgress).toBeNull();
            const listed = await app.inject({ method: 'GET', url: `/v2/sessions/${session.id}/pending?includeDiscarded=true`, headers: { 'x-test-user-id': owner.id } });
            expect(listed.json()).toMatchObject({ pending: [ { failure: { code: 'resume_failed', errorDetail } } ] });
            expect(await restorePendingMessage({ actorUserId: owner.id, sessionId: session.id, localId }))
                .toMatchObject({ ok: true, pendingCount: 1 });
            expect(await db.sessionPendingMessage.findUniqueOrThrow({ where: { sessionId_localId: { sessionId: session.id, localId } } }))
                .toMatchObject({ status: 'queued', deliveryFailure: null });
            const refreshed = await app.inject({ method: 'GET', url: `/v2/sessions/${session.id}/pending?includeDiscarded=true`, headers: { 'x-test-user-id': owner.id } });
            expect(refreshed.json().pending[0]).not.toHaveProperty('failure');
        });
        const publisherAuthority = await createCurrentPendingPublisher({ accountId: owner.id, sessionId: session.id });
        const input = { actorUserId: owner.id, sessionId: session.id, publisherAuthority };
        expect(await materializeNextPendingMessage(input)).toMatchObject({ ok: true, didMaterialize: true });
        // The sealed message still names the wait, so the computer settles it with that.
        expect(await settlePendingInputAdmission({ ...input, localId, decision: { kind: 'admit', finalContent: { t: 'encrypted', c: 'admitted' },
            ...(observeReply ? { validation: { reply: { mode: 'wait' as const } } } : {}) } })).toMatchObject({ ok: true, result: { status: 'accepted' } });
        expect(await resolveAcceptedPendingDelivery({ ...input, localId })).toMatchObject({ ok: true, didResolve: true });
        // The sender was already told that it failed; the later delivery doesn't rewrite that.
        if (observeReply) expect((await db.sessionMessage.findUniqueOrThrow({ where: { sessionId_localId: { sessionId: session.id, localId } } })).replyProgress)
            .toMatchObject({ outcome: { kind: 'failed' } });
    });

    it('takes a refused Resume input into a new Session even while its failed reply is retained', async () => {
        const owner = await createAccount('resume-refused-with-reply');
        const session = await createSession(owner.id);
        const localId = 'resume-refused-with-reply';
        expect(await enqueuePendingMessage({ actorUserId: owner.id, sessionId: session.id, localId,
            ciphertext: 'retained-input', reply: { mode: 'wait' } })).toMatchObject({ ok: true });
        await createCommittedTranscriptMessage({ sessionId: session.id, localId, seq: 1,
            ciphertext: 'retained-input', messageRole: 'user' });
        await withAuthenticatedTestApp(sessionPendingRoutes, async app => {
            const url = `/v2/sessions/${session.id}/pending/${localId}`;
            const headers = { 'x-test-user-id': owner.id };
            const failure = await app.inject({ method: 'POST', url: `${url}/discard`, headers, payload: {
                reason: 'resume_failed', errorDetail: { kind: 'launch_error', code: 'codex_continuation_unreachable' },
            } });
            expect(failure.statusCode).toBe(200);
            const withdraw = () => app.inject({ method: 'POST', url: `${url}/withdraw`, headers,
                payload: { reason: 'moved_to_new_session' } });
            const moved = await withdraw();
            expect(moved.statusCode).toBe(200);
            expect(moved.json()).toMatchObject({ ok: true, outcome: 'removed' });
            const pending = await app.inject({ method: 'GET', url: `/v2/sessions/${session.id}/pending?includeDiscarded=true`, headers });
            expect(pending.json().pending).toEqual([]);
            expect((await withdraw()).json()).toMatchObject({ ok: true, outcome: 'removed' });
        });
        expect(await db.sessionMessage.findUniqueOrThrow({ where: { sessionId_localId: { sessionId: session.id, localId } } }))
            .toMatchObject({ deliveryResolution: { notDelivered: { reason: 'moved_to_new_session' } },
                replyProgress: { outcome: { kind: 'failed' } } });
    });

    it('does not settle a refused resume over an input already claimed by a runner', async () => {
        const owner = await createAccount('resume-refused-claimed');
        const session = await createSession(owner.id);
        const localId = 'claimed-input';
        await enqueuePendingMessage({ actorUserId: owner.id, sessionId: session.id, localId, ciphertext: 'input' });
        expect(await materializeNextPendingMessage({ actorUserId: owner.id, sessionId: session.id }))
            .toMatchObject({ ok: true, didMaterialize: true });
        expect(await discardPendingMessage({ actorUserId: owner.id, sessionId: session.id, localId, reason: 'resume_failed' }))
            .toMatchObject({ ok: false, error: 'delivery-settlement-conflict' });
        expect(await db.session.findUniqueOrThrow({ where: { id: session.id } })).toMatchObject({ pendingCount: 1 });
    });

    it('does not present the original Pending refusal after a retry is blocked by a newer activation failure', async () => {
        const { owner, session, controller, guest, managed } = await createManagedPendingFixture();
        const localId = `retry-cause-${randomUUID()}`;
        const input = { actorUserId: owner.id, sessionId: session.id, localId };
        const requestedAction = { v: 1, kind: 'send_now' } as const;
        const runtimeIssue = { v: 1, scope: 'primary_session', status: 'failed', source: 'agent_session_error',
            code: 'kilo_launch_permission_intent_unverified', occurredAt: 2 } as const;
        await expect(enqueuePendingMessageByAuthenticatedMachine({ accountId: owner.id, sourceMachineId: controller.id,
            targetMachineId: guest.id, sessionId: session.id, localId,
            content: { t: 'encrypted', c: 'original-protected-input' }, requestedAction })).resolves.toMatchObject({ status: 'accepted' });
        await expect(blockPendingDelivery({ ...input, reason: 'runtime_config_blocked', runtimeIssueV1: runtimeIssue }))
            .resolves.toMatchObject({ ok: true, didUpdate: true });
        const readPending = async () => {
            const result = await listPendingMessages({ actorUserId: owner.id, sessionId: session.id });
            if (!result.ok) throw new Error(result.error);
            return result.pending.find(row => row.localId === localId);
        };
        expect((await readPending())?.deliveryStatus).toEqual({ status: 'blocked', reason: 'runtime_config_blocked', runtimeIssueV1: runtimeIssue });
        await expect(updatePendingRequestedAction({ ...input, requestedAction, resumeWhenAvailable: true }))
            .resolves.toMatchObject({ ok: true, didUpdate: true });
        const waiting = await db.session.findUniqueOrThrow({ where: { id: session.id } });
        const activation = mapPendingActivationAuthorization(waiting);
        expect(activation).toMatchObject({ status: 'waiting', requestId: localId });
        if (!activation) throw new Error('Pending retry did not arm activation');
        await db.managedMachine.update({ where: { id: managed.id }, data: {
            observation: { observedAt: Date.now(), availability: 'present', power: 'running' },
        } });
        const failure = { reason: 'spawn-rejected', spawnErrorCode: 'SPAWN_VALIDATION_FAILED', runtimeReason: 'no_eligible_member' };
        await withAuthenticatedTestApp(sessionPendingRoutes, async app => {
            const url = `/v2/sessions/${session.id}/pending/activation/fail?failureDetails=${encodeURIComponent(JSON.stringify(failure))}`;
            const result = await app.inject({ method: 'POST', url, headers: { 'x-test-user-id': owner.id },
                payload: { requestId: localId, requestedAt: activation.requestedAt, failureCode: 'runtime_start_failed' } });
            expect(result.json()).toEqual({ ok: true, didFail: true });
        });
        const failed = await db.session.findUniqueOrThrow({ where: { id: session.id } });
        expect(mapPendingActivationFailureDetails(failed)).toEqual(failure);
        expect(await readPending()).toMatchObject({ content: { t: 'encrypted', c: 'original-protected-input' } });
        expect((await readPending())?.deliveryStatus).toEqual({ status: 'blocked', reason: 'runtime_config_blocked' });
    });

    it.each(['spawn-rejected', 'identity-unavailable'] as const)('retains activation through publisher presence and settles a definite runtime refusal through the exact failure route (%s)', async reason => {
        const { owner, session, homeId, controller, guest, managed } = await createManagedPendingFixture();
        const localId = `diagnostic-${randomUUID()}`;
        await expect(enqueuePendingMessageByAuthenticatedMachine({ accountId: owner.id, sourceMachineId: controller.id,
            targetMachineId: guest.id, sessionId: session.id, localId,
            content: { t: 'encrypted', c: 'original-protected-input' }, requestedAction: { v: 1, kind: 'send_now' } }))
            .resolves.toMatchObject({ status: 'accepted' });
        const waiting = await db.session.findUniqueOrThrow({ where: { id: session.id } });
        const authorization = mapPendingActivationAuthorization(waiting)!;
        await db.managedMachine.update({ where: { id: managed.id }, data: {
            observation: { observedAt: Date.now(), availability: 'present', power: 'running' },
        } });
        const presence = createSessionPublisherPresence();
        const socket = {};
        const binding = { accountId: owner.id, machineId: guest.id, sessionId: session.id };
        expect(await presence.registerPublisher({ socket, binding,
            completeActivitySnapshot: { state: 'unknown', activeCount: 0 } })).toMatchObject({ status: 'registered' });
        expect(await presence.touchPublisher({ socket })).toMatchObject({ status: 'touched' });
        const active = await db.session.findUniqueOrThrow({ where: { id: session.id } });
        expect(active.lastActiveAt.getTime()).toBeGreaterThan(authorization.requestedAt);
        expect(mapPendingActivationAuthorization(active)).toEqual(authorization);
        expect(await readManagedWakeTargets({ actorAccountId: owner.id, request: { homeId,
            controller: { machineId: controller.id, installationId: controller.installationId! } } }))
            .toEqual({ targets: [] });
        const details = { reason, ...(reason === 'spawn-rejected'
            ? { spawnErrorCode: 'SPAWN_VALIDATION_FAILED', runtimeReason: 'no_eligible_member' } : {}) };
        const body = { requestId: localId, requestedAt: authorization.requestedAt, failureCode: 'runtime_start_failed' };
        await withAuthenticatedTestApp(sessionPendingRoutes, async app => {
            const url = `/v2/sessions/${session.id}/pending/activation/fail?failureDetails=${encodeURIComponent(JSON.stringify(details))}`;
            const result = await app.inject({ method: 'POST', url, headers: { 'x-test-user-id': owner.id }, payload: body });
            expect(result.json()).toEqual({ ok: true, didFail: true });
            const failed = await db.session.findUniqueOrThrow({ where: { id: session.id } });
            expect(mapPendingActivationAuthorization(failed)).toMatchObject({ ...body, status: 'failed' });
            expect(mapPendingActivationFailureDetails(failed)).toEqual(details);
            expect(failed.pendingCount).toBe(1);
            expect(await listPendingMessages({ actorUserId: owner.id, sessionId: session.id }))
                .toMatchObject({ ok: true, pending: [{ localId, content: { t: 'encrypted', c: 'original-protected-input' },
                    deliveryState: 'blocked', deliveryBlockedReason: reason === 'spawn-rejected'
                        ? 'runtime_config_blocked' : 'session_input_target_unavailable' }] });
            if (reason === 'identity-unavailable') {
                expect(await blockPendingDelivery({ actorUserId: owner.id, sessionId: session.id, localId,
                    reason: 'session_input_target_unavailable' }))
                    .toMatchObject({ ok: true, didUpdate: false, pendingCount: 1, pendingBlockedCount: 1 });
            }
            expect((await app.inject({ method: 'POST', url, headers: { 'x-test-user-id': owner.id }, payload: body })).json())
                .toEqual({ ok: true, didFail: false });
        });
        await withAuthenticatedTestApp(registerSessionListingRoutes, async app => {
            const response = await app.inject({ method: 'GET', url: '/v2/sessions', headers: { 'x-test-user-id': owner.id } });
            expect(response.statusCode).toBe(200);
            expect(response.json().sessions.find((row: { id: string }) => row.id === session.id))
                .toMatchObject({ pendingActivationAuthorization: { status: 'failed', failureCode: 'runtime_start_failed' },
                    pendingActivationFailureDetails: details });
        });
    });

    it('clears retained activation only when the exact pending input is claimed by its current publisher', async () => {
        const { owner, session, controller, guest } = await createManagedPendingFixture();
        const localId = `activation-consumed-${randomUUID()}`;
        expect(await enqueuePendingMessageByAuthenticatedMachine({ accountId: owner.id, sourceMachineId: controller.id,
            targetMachineId: guest.id, sessionId: session.id, localId, content: { t: 'encrypted', c: 'protected-input' },
            requestedAction: { v: 1, kind: 'send_now' } })).toMatchObject({ status: 'accepted' });
        const presence = createSessionPublisherPresence();
        const binding = { accountId: owner.id, machineId: guest.id, sessionId: session.id };
        const registered = await presence.registerPublisher({ socket: {}, binding,
            completeActivitySnapshot: { state: 'idle', activeCount: 0 } });
        if (registered.status !== 'registered') throw new Error('Expected current publisher');
        expect(mapPendingActivationAuthorization(await db.session.findUniqueOrThrow({ where: { id: session.id } })))
            .toMatchObject({ status: 'waiting', requestId: localId });
        expect(await materializeNextPendingMessage({ actorUserId: owner.id, sessionId: session.id,
            publisherAuthority: { ...binding, committedFence: registered.committedFence } }))
            .toMatchObject({ ok: true, didMaterialize: true, message: { localId } });
        expect(await db.session.findUniqueOrThrow({ where: { id: session.id } }))
            .toMatchObject({ pendingActivationRequestId: null, pendingActivationStatus: null });
    });
    let harness: LightSqliteHarness;
    const providerAuthorityBySessionId = new Map<
        string,
        Promise<Awaited<ReturnType<typeof createCurrentPendingPublisher>>>
    >();

    beforeAll(async () => {
        harness = await createLightSqliteHarness({
            tempDirPrefix: "happier-pending-shared-",
            initAuth: true,
            env: { HAPPIER_SQL_TELEMETRY: "1" },
        });
        await getOrCreateServerIdentityId();
    }, 120_000);

    afterAll(async () => {
        await harness.close();
    });

    beforeEach(() => {
        harness.resetEnv();
        providerAuthorityBySessionId.clear();
    });

    const createAccount = async (kind: string) => {
        return db.account.create({
            data: { publicKey: `pk-${kind}-${randomUUID()}` },
            select: { id: true },
        });
    };

    const createSession = async <TSelect extends Prisma.SessionSelect>(
        ownerId: string,
        select: TSelect = { id: true } as TSelect,
    ): Promise<Prisma.SessionGetPayload<{ select: TSelect }>> => {
        return db.session.create({
            data: {
                tag: `tag-${randomUUID()}`,
                accountId: ownerId,
                metadata: "meta",
                metadataVersion: 0,
                agentState: null,
                agentStateVersion: 0,
            },
            select,
        });
    };

    it('retains the missing-directory wake cause on the accepted Send receipt and restorable Home row', async () => {
        harness.resetEnv({ HAPPIER_FEATURE_ENCRYPTION__STORAGE_POLICY: 'optional' });
        const owner = await db.account.create({ data: { ...createSignedAccountContentBinding(), encryptionMode: 'plain' } });
        const session = await createSession(owner.id);
        const machine = await db.machine.create({ data: { id: randomUUID(), accountId: owner.id,
            installationId: 'resume-refused-installation', metadata: encodePlainMachineStoredContent({}),
            dataEncryptionKey: decodeBase64(MACHINE_PLAIN_DATA_KEY_MARKER),
            operationProtocolCapabilities: { sessionInputAdmission: { protocolVersions: [1] } },
            operationProtocolCapabilitiesRevision: 1 } });
        await db.accessKey.create({ data: { accountId: owner.id, machineId: machine.id, sessionId: session.id, data: 'fixture-access' } });
        const root = await mkdtemp(join(tmpdir(), 'pending-missing-directory-'));
        try {
            const directories = createManagedSessionDirectories({ activeServerDir: root });
            const creationTag = 'stopped-session';
            const allocation = await directories.materializeForFreshSpawn({ sessionCreationTag: creationTag });
            await directories.bind({ allocationId: allocation.allocationId, sessionId: session.id });
            const stop = buildSessionStopHoldV1({ rawSession: session, stopIntent: 'explicit_stop',
                executionAuthority: 'present_user', requestId: 'explicit-stop', requestedAtMs: 1 });
            if (stop.kind !== 'hold') throw new Error('Expected person Stop to hold the Session');
            await db.session.update({ where: { id: session.id }, data: { encryptionMode: 'plain',
                runtimeMachineTarget: { homeId: await getOrCreateServerIdentityId(), accountId: owner.id, sessionId: session.id,
                    machineId: machine.id, installationId: machine.installationId },
                metadata: JSON.stringify({ machineId: machine.id, path: allocation.directory, claudeSessionId: 'native-session',
                    runtimeDescriptorV1: { v: 1, agentId: 'claude', agent: {} }, sessionDirectoryV1: { v: 1, kind: 'managed' },
                    sessionExplicitStopV1: stop.stop }) } });

            await withAuthenticatedTestApp(app => {
                registerSessionListingRoutes(app);
                registerAccountEncryptionRoutes(app);
                sessionPendingRoutes(app);
            }, async app => {
                const origin = 'https://missing-session-directory.test';
                const uninstall = installAxiosFastifyAdapter({ app, origin });
                const headers = { 'x-test-user-id': owner.id };
                const interceptor = axios.interceptors.request.use(config => {
                    config.headers.set(headers);
                    return config;
                });
                try {
                    const send = (localId: string) => runWithServerHttpBaseUrl(origin, () => sendSessionMessage({
                        credentials: { token: 'fixture-token', encryption: null },
                        idOrPrefix: session.id, localId, message: 'Continue', wait: false, timeoutMs: 1000,
                        explicitMessageSend: true, executionAuthority: 'present_user',
                        serverFeaturesSnapshot: FeaturesResponseSchema.parse({ features: {}, capabilities: {
                            encryption: { storagePolicy: 'optional', allowAccountOptOut: true, defaultAccountMode: 'plain' },
                            session: { pendingInput: { protocolVersion: 5 } },
                        } }),
                        // Machine RPC crosses a process boundary. Use the real directory owner before the launch stub.
                        machineResumeTransport: async (_method, request) => {
                            expect(request).toMatchObject({ sessionId: session.id, directory: allocation.directory });
                            const row = await db.sessionPendingMessage.findUniqueOrThrow({
                                where: { sessionId_localId: { sessionId: session.id, localId } },
                            });
                            expect(row.status).toBe('queued');
                            const prepared = await directories.prepareForSpawn({
                                directory: allocation.directory, existingSessionId: session.id, sessionCreationTag: creationTag,
                            });
                            return prepared.ok ? { type: 'success', sessionId: session.id } : {
                                type: 'error', errorCode: prepared.errorCode, errorMessage: 'The private Session directory is missing.',
                            };
                        },
                    }));

                    const control = await send('working-directory-control');
                    if (!control.ok) {
                        const admissionCode = control.admissionResult?.status === 'rejected' ? control.admissionResult.code : undefined;
                        throw new Error(`The working-directory control failed (${control.code}, ${admissionCode ?? 'no admission refusal'})`);
                    }
                    expect(control.admissionResult).toMatchObject({ status: 'accepted', localId: 'working-directory-control' });
                    expect(await deletePendingMessage({ actorUserId: owner.id, sessionId: session.id, localId: 'working-directory-control' }))
                        .toMatchObject({ ok: true, pendingCount: 0 });
                    await rm(allocation.directory, { recursive: true });
                    const localId = 'accepted-then-wake-refused';
                    const result = await send(localId);
                    const rowKey = { sessionId: session.id, localId };
                    const row = await db.sessionPendingMessage.findUniqueOrThrow({ where: { sessionId_localId: rowKey } });
                    expect(row).toMatchObject({ status: 'discarded', discardedReason: 'resume_failed' });
                    expect(await db.session.findUniqueOrThrow({ where: { id: session.id } })).toMatchObject({ pendingCount: 0 });
                    const errorDetail = { kind: 'launch_error', code: SPAWN_SESSION_ERROR_CODES.SESSION_DIRECTORY_MISSING };
                    expect.soft(result).toMatchObject({ ok: false, settlementResult: {
                        status: 'failed', code: 'resume_failed', localId, admissionResult: { status: 'accepted', localId }, errorDetail,
                    } });
                    expect.soft(row.deliveryFailure).toMatchObject({ code: 'resume_failed', errorDetail });

                    const restore = await app.inject({ method: 'POST', headers,
                        url: `/v2/sessions/${session.id}/pending/${localId}/restore` });
                    expect(restore.statusCode).toBe(200);
                    expect(await db.sessionPendingMessage.findUniqueOrThrow({ where: { sessionId_localId: rowKey } }))
                        .toMatchObject({ status: 'queued', deliveryFailure: null });
                } finally {
                    axios.interceptors.request.eject(interceptor);
                    uninstall();
                }
            });
        } finally {
            await rm(root, { recursive: true, force: true });
        }
    });

    const createManagedPendingFixture = async () => {
        const owner = await createAccount("managed-input-owner");
        const session = await createSession(owner.id);
        const homeId = await getOrCreateServerIdentityId();
        const controllerKeys = tweetnacl.sign.keyPair();
        const controller = await db.machine.create({ data: { id: randomUUID(), accountId: owner.id,
            metadata: "{}", installationId: "input-controller-installation", installationPublicKey: Buffer.from(controllerKeys.publicKey) } });
        const guest = await db.machine.create({ data: { id: randomUUID(), accountId: owner.id, metadata: "{}", installationId: 'input-target-installation',
            operationProtocolCapabilities: { sessionInputAdmission: { protocolVersions: [1] } },
            operationProtocolCapabilitiesRevision: 1 } });
        await db.accessKey.create({ data: { accountId: owner.id, machineId: guest.id, sessionId: session.id, data: "encrypted" } });
        const managed = await db.managedMachine.create({ data: {
            homeId, custodianAccountId: owner.id, controllerMachineId: controller.id,
            controllerInstallationId: controller.installationId!, enrolledMachineId: guest.id,
            admittedActionRequestId: randomUUID(), admittedInput: {}, allocation: "bound", desired: "stop",
            launch: { provider: { pluginId: "fixture.compute", localId: "compute" }, schemaVersion: 1, name: "Guest", choices: {} },
            resource: { contributionRef: { pluginId: "fixture.compute", localId: "compute" }, schemaVersion: 1, value: { id: "retained-native" } },
            retention: { kind: "until-delete" }, wakeOnAcceptedMessage: true,
            observation: { observedAt: 1, availability: "present", power: "stopped", storage: "retained" },
        } });
        return { owner, session, homeId, controllerKeys, controller, guest, managed };
    };

    const markPendingProviderDeliveryClaimed = async (params: {
        sessionId: string;
        localId: string;
    }) => {
        await db.sessionPendingMessage.update({
            where: { sessionId_localId: { sessionId: params.sessionId, localId: params.localId } },
            data: { deliveryState: "delivering", deliveryBlockedReason: null, providerAction: "send" },
        });
    };

    const createCommittedTranscriptMessage = async (params: {
        sessionId: string;
        localId: string;
        seq: number;
        messageRole: "user" | "agent" | null;
        ciphertext: string;
        deliveryResolution?: SessionMessageDeliveryResolutionV1;
    }) => {
        await db.session.updateMany({ where: { id: params.sessionId }, data: { seq: params.seq } });
        await db.sessionMessage.create({
            data: {
                sessionId: params.sessionId,
                seq: params.seq,
                localId: params.localId,
                messageRole: params.messageRole,
                content: { t: "encrypted", c: params.ciphertext },
                deliveryResolution: params.deliveryResolution,
            },
        });
    };

    const shareSession = async (params: {
        sessionId: string;
        ownerId: string;
        participantId: string;
        accessLevel: "edit" | "view";
    }) => {
        return db.sessionGrant.create({
            data: { principalKind: 'account',
                sessionId: params.sessionId,
                createdByAccountId: params.ownerId,
                accountId: params.participantId,
                accessLevel: params.accessLevel,
                canApprovePermissions: false,
            },
            select: { id: true },
        });
    };

    const createCurrentPendingPublisher = async (params: { accountId: string; sessionId: string; socket?: object }) => {
        const runtimeActivity = await db.session.findUniqueOrThrow({
            where: { id: params.sessionId },
            select: {
                runtimeActivityState: true,
                runtimeActivityActiveCount: true,
                runtimeActivityObservedAt: true,
            },
        });
        const machineId = `machine-${randomUUID()}`;
        await db.machine.create({ data: { id: machineId, accountId: params.accountId, metadata: "{}" } });
        await db.accessKey.create({
            data: { accountId: params.accountId, machineId, sessionId: params.sessionId, data: "encrypted" },
        });
        const binding = { accountId: params.accountId, machineId, sessionId: params.sessionId };
        const presence = createSessionPublisherPresence();
        const socket = params.socket ?? {};
        const registered = await presence.registerPublisher({
            socket,
            binding,
            completeActivitySnapshot: runtimeActivity.runtimeActivityObservedAt !== null
                && runtimeActivity.runtimeActivityState === "active"
                && runtimeActivity.runtimeActivityActiveCount > 0
                ? { state: "active", activeCount: runtimeActivity.runtimeActivityActiveCount }
                : runtimeActivity.runtimeActivityObservedAt !== null
                    && runtimeActivity.runtimeActivityState === "idle"
                    && runtimeActivity.runtimeActivityActiveCount === 0
                    ? { state: "idle", activeCount: 0 }
                    : { state: "unknown", activeCount: 0 },
        });
        if (registered.status !== "registered") throw new Error(`publisher registration failed: ${registered.status}`);
        return {
            ...binding,
            committedFence: registered.committedFence,
            runtimeActivityRevision: registered.activity.projection.runtimeActivityRevision,
            presence,
            socket,
        };
    };

    type MaterializeNextPendingMessageParams = Parameters<typeof materializeNextPendingMessageWithAuthority>[0];
    const materializeNextPendingMessage = async (
        params: Omit<MaterializeNextPendingMessageParams, "deliveryState" | "deliveryTiming" | "foregroundState" | "publisherAuthority">
            & Partial<Pick<MaterializeNextPendingMessageParams, "deliveryState" | "deliveryTiming" | "foregroundState" | "publisherAuthority">>,
    ): ReturnType<typeof materializeNextPendingMessageWithAuthority> => {
        if (params.publisherAuthority) {
            return materializeNextPendingMessageWithAuthority({
                ...params,
                deliveryState: "provider",
                deliveryTiming: params.deliveryTiming ?? "after_foreground_ready",
                foregroundState: params.foregroundState ?? "ready",
                publisherAuthority: params.publisherAuthority,
            });
        }
        let publisherAuthority = providerAuthorityBySessionId.get(params.sessionId);
        if (!publisherAuthority) {
            publisherAuthority = createCurrentPendingPublisher({
                accountId: params.actorUserId,
                sessionId: params.sessionId,
            });
            providerAuthorityBySessionId.set(params.sessionId, publisherAuthority);
        }
        const currentPublisher = await publisherAuthority;
        return materializeNextPendingMessageWithAuthority({
            ...params,
            deliveryState: "provider",
            deliveryTiming: params.deliveryTiming ?? "after_foreground_ready",
            foregroundState: params.foregroundState ?? "ready",
            expectedRuntimeActivityRevision: params.expectedRuntimeActivityRevision
                ?? currentPublisher.runtimeActivityRevision,
            publisherAuthority: currentPublisher,
        });
    };

    type ResolveAcceptedPendingDeliveryParams = Parameters<typeof resolveAcceptedPendingDeliveryWithAuthority>[0];
    const resolveAcceptedPendingDelivery = async (
        params: Omit<ResolveAcceptedPendingDeliveryParams, "publisherAuthority"> & Partial<Pick<ResolveAcceptedPendingDeliveryParams, "publisherAuthority">>,
    ): ReturnType<typeof resolveAcceptedPendingDeliveryWithAuthority> => {
        if (params.publisherAuthority) return resolveAcceptedPendingDeliveryWithAuthority(params as ResolveAcceptedPendingDeliveryParams);
        let publisherAuthority = providerAuthorityBySessionId.get(params.sessionId);
        if (!publisherAuthority) {
            publisherAuthority = createCurrentPendingPublisher({
                accountId: params.actorUserId,
                sessionId: params.sessionId,
            });
            providerAuthorityBySessionId.set(params.sessionId, publisherAuthority);
        }
        return resolveAcceptedPendingDeliveryWithAuthority({
            ...params,
            publisherAuthority: await publisherAuthority,
        });
    };

    it("publishes a Home drain's blocked conflict without dispatching the conflicting input", async () => {
        harness.resetEnv({ HAPPIER_FEATURE_ENCRYPTION__STORAGE_POLICY: "optional" });
        const owner = await db.account.create({ data: { publicKey: randomUUID(), encryptionMode: "plain" } });
        const session = await createSession(owner.id);
        const homeId = await getOrCreateServerIdentityId();
        const publisher = { kind: "home", homeId, accountId: owner.id, sessionId: session.id, publisherGeneration: 4n } as const;
        const activeAt = new Date(4_000);
        await db.session.update({ where: { id: session.id }, data: {
            encryptionMode: "plain", active: true, runtimeMachineTarget: {
                kind: publisher.kind, homeId, accountId: owner.id, sessionId: session.id,
            },
            lastActiveAt: activeAt, publisherGeneration: publisher.publisherGeneration, publisherGenerationLastActiveAt: activeAt,
        } });
        const localId = "conflicting-home-input";
        const pending = { t: "plain" as const, v: {
            role: "user", content: { type: "text", text: "pending input" },
        } };
        const existing = { t: "plain" as const, v: {
            role: "user", content: { type: "text", text: "committed transcript" },
        } };
        await expect(enqueuePendingMessage({ actorUserId: owner.id, sessionId: session.id, localId, content: pending }))
            .resolves.toMatchObject({ ok: true, didWrite: true });
        await db.sessionMessage.create({ data: { sessionId: session.id, localId, seq: 1, messageRole: "user", content: existing } });

        const events = vi.spyOn(eventRouter, "emitUpdate");
        const dispatchTurn = vi.fn(async () => { throw new Error("Conflicting input reached the provider"); });
        const reportPublicationFailure = vi.fn();
        try {
            await expect(drainHomeCloudPendingInputs({
                publisher, signal: new AbortController().signal, readPermissionCeiling: () => "default",
                dispatchTurn, reportPublicationFailure,
            })).resolves.toBeUndefined();
            expect(dispatchTurn).not.toHaveBeenCalled();
            expect(reportPublicationFailure).not.toHaveBeenCalled();
            const pushes = events.mock.calls.map(([event]) => event).filter(event => event.payload.body.t === "pending-changed");
            expect(pushes).toEqual([expect.objectContaining({ userId: owner.id, payload: expect.objectContaining({
                body: expect.objectContaining({ t: "pending-changed", sessionId: session.id, pendingCount: 1, pendingBlockedCount: 1 }),
            }) })]);
            await expect(db.sessionMessage.findUniqueOrThrow({ where: { sessionId_localId: { sessionId: session.id, localId } } }))
                .resolves.toMatchObject({ content: existing });
        } finally {
            events.mockRestore();
        }
    });

    it("keeps a Home Cloud editor's Pending input across Stop and gives it to the reopened publisher", async () => {
        harness.resetEnv({ HAPPIER_FEATURE_ENCRYPTION__STORAGE_POLICY: "optional" });
        const owner = await db.account.create({ data: { publicKey: randomUUID(), encryptionMode: "plain" } });
        const editor = await db.account.create({ data: { publicKey: randomUUID(), encryptionMode: "plain" } });
        const unrelated = await db.account.create({ data: { publicKey: randomUUID(), encryptionMode: "plain" } });
        const session = await createSession(owner.id);
        const homeId = await getOrCreateServerIdentityId();
        const placement = { kind: "home", homeId, accountId: owner.id, sessionId: session.id } as const;
        await db.session.update({ where: { id: session.id }, data: {
            encryptionMode: "plain", active: false, runtimeMachineTarget: placement,
            publisherGeneration: 3n,
        } });
        await shareSession({ sessionId: session.id, ownerId: owner.id, participantId: editor.id, accessLevel: "edit" });

        const content = { t: "plain" as const, v: {
            role: "user", content: { type: "text", text: "editor's follow-up during Stop" },
        } };
        const localId = "editor-follow-up";
        const pending = { sessionId: session.id, localId, content };
        await expect(enqueuePendingMessage({ ...pending, actorUserId: unrelated.id, localId: "unrelated" }))
            .resolves.toMatchObject({ ok: false });
        await expect(db.sessionPendingMessage.count({ where: { sessionId: session.id } })).resolves.toBe(0);
        const agentSession = await createSession(editor.id);
        const sessionActionOrigin = {
            v: 1, caller: { kind: 'session', sessionId: agentSession.id, starterDepth: 0, turnDepth: 0 },
            sourceTurnId: 'earlier-agent-turn', callerPermissionMode: 'default', requestId: randomUUID(),
        } as const;
        await expect(enqueuePendingMessageWithAction({
            ...pending, actorUserId: editor.id, sessionActionOrigin,
            requestedAction: { v: 1, kind: 'enqueue' },
            authentication: { ...authentication, authority: 'account_automation' },
        })).resolves.toMatchObject({ ok: true, didWrite: true });

        const claim = (publisherGeneration: bigint) => materializeNextPendingMessageWithAuthority({
            actorUserId: owner.id, sessionId: session.id, deliveryState: "provider",
            deliveryTiming: "after_foreground_ready", foregroundState: "ready",
            publisherAuthority: { ...placement, publisherGeneration },
        });
        await expect(claim(3n)).resolves.toMatchObject({ ok: false, error: "forbidden" });
        await expect(db.sessionPendingMessage.findUniqueOrThrow({
            where: { sessionId_localId: { sessionId: session.id, localId } },
        })).resolves.toMatchObject({ deliveryState: null, inputAdmissionReceipt: { actorAccountId: editor.id } });

        const reopenedAt = new Date(4_000);
        await db.session.update({ where: { id: session.id }, data: {
            active: true, lastActiveAt: reopenedAt, publisherGeneration: 4n,
            publisherGenerationLastActiveAt: reopenedAt,
        } });
        await expect(claim(3n)).resolves.toMatchObject({ ok: false, error: "forbidden" });
        const claimed = await claim(4n);
        expect(claimed).toMatchObject({
            ok: true, didMaterialize: true, message: { localId, content, inputAdmissionReceipt: {
                actorAccountId: editor.id, sessionRelationship: "sharedEditor",
            } },
        });
        expect(claimed[homeCloudPendingRequester]).toMatchObject({
            accountId: editor.id, sessionActionOrigin, authentication: { authority: 'account_automation' },
        });
        expect(JSON.stringify(claimed)).not.toContain(sessionActionOrigin.requestId);
        expect(claimed[freshHomeCloudPendingClaim]).toBe(true);
        const rejoined = await claim(4n);
        expect(rejoined).toMatchObject({ ok: true, didMaterialize: true, message: { localId, content } });
        expect(rejoined[homeCloudPendingRequester]).toEqual(claimed[homeCloudPendingRequester]);
        expect(rejoined[freshHomeCloudPendingClaim]).toBeUndefined();
        const settle = (publisherGeneration: bigint) => {
            const publisherAuthority = { ...placement, publisherGeneration };
            return settlePendingInputAdmission({
                actorUserId: owner.id, sessionId: session.id, localId,
                publisherAuthority,
                decision: { kind: "admit", finalContent: content },
            });
        };
        await expect(settle(3n)).resolves.toMatchObject({ ok: false, error: "forbidden" });
        await expect(db.sessionMessage.count({ where: { sessionId: session.id, localId } })).resolves.toBe(0);
        await expect(settle(4n)).resolves.toMatchObject({
            ok: true, result: { status: "accepted", localId },
            message: { content, inputAdmissionReceipt: { actorAccountId: editor.id } },
        });
        await expect(settle(4n)).resolves.toMatchObject({ ok: true, result: { status: "alreadyAccepted", localId } });
        await expect(db.sessionMessage.count({ where: { sessionId: session.id, localId } })).resolves.toBe(1);
        await expect(db.machine.count({ where: { accountId: { in: [owner.id, editor.id] } } })).resolves.toBe(0);
    });

    it("limits Pending permission modes for editors without permission-approval delegation", async () => {
        const owner = await createAccount("permission-ceiling-owner");
        const delegated = await createAccount("permission-ceiling-delegated");
        const editor = await createAccount("permission-ceiling-editor");
        const session = await createSession(owner.id);
        const delegatedGrant = await shareSession({
            sessionId: session.id, ownerId: owner.id, participantId: delegated.id, accessLevel: "edit",
        });
        await db.sessionGrant.update({ where: { id: delegatedGrant.id }, data: { canApprovePermissions: true } });
        await shareSession({ sessionId: session.id, ownerId: owner.id, participantId: editor.id, accessLevel: "edit" });

        const enqueue = (actorUserId: string, localId: string, callerInputConstraints?: SessionAccessAuthentication["callerInputConstraints"]) =>
            enqueuePendingMessageWithAction({
                actorUserId, sessionId: session.id, localId, ciphertext: "opaque-user-input", messageRole: "user",
                authentication: { ...authentication, callerInputConstraints }, requestedAction: { v: 1, kind: "enqueue" },
            });
        const readReceipt = async (localId: string) => {
            const row = await db.sessionPendingMessage.findUniqueOrThrow({
                where: { sessionId_localId: { sessionId: session.id, localId } },
            });
            return SessionInputAdmissionReceiptV1Schema.parse(row.inputAdmissionReceipt);
        };

        await expect(enqueue(owner.id, "owner")).resolves.toMatchObject({ ok: true });
        const ownerReceipt = await readReceipt("owner");
        expect(ownerReceipt).toMatchObject({ sessionRelationship: "owner" });
        expect(ownerReceipt).not.toHaveProperty("callerInputConstraints");
        await expect(enqueue(delegated.id, "delegated")).resolves.toMatchObject({ ok: true });
        const delegatedReceipt = await readReceipt("delegated");
        expect(delegatedReceipt).toMatchObject({ sessionRelationship: "sharedEditor" });
        expect(delegatedReceipt).not.toHaveProperty("callerInputConstraints");

        await expect(enqueue(editor.id, "editor")).resolves.toMatchObject({ ok: true });
        expect((await readReceipt("editor")).callerInputConstraints).toEqual({
            models: null,
            permissionModes: SESSION_PERMISSION_MODES.filter(mode =>
                !isPermissionModeGrantedV1({ models: null, permissionModes: ["yolo"] }, mode)),
        });

        const models = [{ agentTargetKey: "agent:happier.agent.codex/codex", modelId: "fixture-model", providerConnectionId: null }] as const;
        await expect(enqueue(editor.id, "token", { models: [...models], permissionModes: ["yolo", "read-only"] }))
            .resolves.toMatchObject({ ok: true });
        expect((await readReceipt("token")).callerInputConstraints).toEqual({ models, permissionModes: ["read-only"] });
        await expect(enqueue(editor.id, "disjoint-token", { models: null, permissionModes: ["yolo"] }))
            .resolves.toMatchObject({ ok: false, error: "forbidden", admissionRejectionCode: "permission_mode_not_granted" });
        await expect(db.sessionPendingMessage.findUnique({ where: {
            sessionId_localId: { sessionId: session.id, localId: "disjoint-token" },
        } })).resolves.toBeNull();
    });

    it.each(['permission_mode_not_granted', 'session_model_transition_apply_failed', 'team_credential_binding_not_current', 'session_team_credential_binding_rejected', 'provider_unavailable_before_acceptance', 'attachment_unavailable'] as const)(
        'settles an encrypted shared editor input refused before dispatch (%s) and delivers the following input', async refusal => {
        const ownerKey = tweetnacl.box.keyPair();
        const editorKey = tweetnacl.box.keyPair();
        const owner = await db.account.create({ data: createSignedAccountContentBinding(ownerKey.publicKey), select: { id: true } });
        const editor = await db.account.create({ data: createSignedAccountContentBinding(editorKey.publicKey), select: { id: true } });
        const session = await createSession(owner.id);
        await shareSession({ sessionId: session.id, ownerId: owner.id, participantId: editor.id, accessLevel: 'edit' });
        const serverSocket = createAuthenticatedFakeSocket({ id: randomUUID(),
            nsp: { server: createSocketRoomDiscoveryHarness(async () => []) } });
        const publisher = await createCurrentPendingPublisher({ accountId: owner.id, sessionId: session.id, socket: serverSocket });
        sessionUpdateHandler(owner.id, serverSocket as unknown as Parameters<typeof sessionUpdateHandler>[1], {
            connectionType: 'session-scoped', socket: serverSocket, userId: owner.id, sessionId: session.id,
        } as unknown as Parameters<typeof sessionUpdateHandler>[2], { presence: publisher.presence, binding: publisher });
        const socket = createApiSessionSocketStub({ connected: true, emitWithAck: async (event, input) => {
            let response: unknown;
            await getSocketHandler(serverSocket, event)(input, (value: unknown) => { response = value; });
            return response;
        } });
        const senderHeaders = { 'x-test-user-id': editor.id };
        const encryptionKey = new Uint8Array(32).fill(3);
        await db.session.update({ where: { id: session.id }, data: { metadataLayoutVersion: 1,
            ownerMetadata: JSON.stringify({ t: 'encrypted', c: sealAccountScopedBlobCiphertext({ writePolicy: admitAccountWritePolicy({ mode: 'e2ee', accountScopedWriteV2At: null }), kind: 'session_owner_metadata',
                material: { type: 'dataKey', machineKey: ownerKey.secretKey }, payload: { v: 1 }, randomBytes: tweetnacl.randomBytes }) }),
            metadata: encodeBase64(encrypt(encryptionKey, 'dataKey', { v: 1 })) } });
        await db.sessionDataKeyEnvelope.create({ data: { sessionId: session.id, recipientAccountId: editor.id,
            encryptedDataKey: sealEncryptedDataKeyEnvelopeV1({ purpose: 'session', suite: 'legacy', dataKey: encryptionKey,
                recipientPublicKey: editorKey.publicKey, randomBytes: tweetnacl.randomBytes }) } });
        const basePath = `/v2/sessions/${session.id}/pending`;
        const refused = 'editor-refused';
        const allowed = 'editor-allowed';
        await withAuthenticatedTestApp(app => {
            sessionPendingRoutes(app);
            registerSessionListingRoutes(app);
            registerSessionMessageRoutes(app);
            registerAccountEncryptionRoutes(app);
            registerAccountProfileRoute(app);
        }, async app => {
            // The second one carries the mode of a yolo Session along, as the App does.
            for (const [localId, permissionMode] of [[refused, 'default'], [allowed, 'yolo']] as const) {
                const original = buildTrustedHostSessionInputAdmissionV1('cli');
                const replyIntent = { mode: 'wait' } as const;
                const record = buildProtectedSessionInputTextRecordV1({ text: localId, meta: { permissionMode },
                    admission: { ...original, request: { ...original.request, replyIntent } } });
                const response = await app.inject({ method: 'POST', url: basePath, headers: senderHeaders,
                    payload: { localId, ciphertext: encodeBase64(encrypt(encryptionKey, 'dataKey', record)),
                        messageRole: 'user', requestedAction: { v: 1, kind: 'enqueue' }, reply: replyIntent } });
                expect(response.statusCode, response.body).toBe(200);
            }
            if (refusal === 'permission_mode_not_granted') {
                // As if sent with the editor's own token, limited to Read only.
                const where = { sessionId_localId: { sessionId: session.id, localId: refused } };
                const row = await db.sessionPendingMessage.findUniqueOrThrow({ where, select: { inputAdmissionReceipt: true } });
                await db.sessionPendingMessage.update({ where, data: { inputAdmissionReceipt: SessionInputAdmissionReceiptV1Schema.parse({
                    ...SessionInputAdmissionReceiptV1Schema.parse(row.inputAdmissionReceipt),
                    callerInputConstraints: { models: null, permissionModes: ['read-only'] } }) } });
            }
            vi.stubGlobal('fetch', async () => Response.json(FeaturesResponseSchema.parse({ features: {}, capabilities: {
                encryption: { storagePolicy: 'optional', allowAccountOptOut: true, defaultAccountMode: 'e2ee' },
                session: { pendingInput: { protocolVersion: 5 }, runtimeActivity: { protocolVersion: 2 }, publisherAuthority: { protocolVersion: 1 } },
            } })));
            const token = `header.${Buffer.from(JSON.stringify({ sub: owner.id })).toString('base64url')}.signature`;
            const client = new ApiSessionClient(token, { ...createPlainSessionFixture({ id: session.id,
                pendingCount: 2, pendingVersion: 2, metadata: createTestMetadata({ machineId: publisher.machineId, permissionMode: 'yolo', permissionModeUpdatedAt: 1 }) }),
                encryptionMode: 'e2ee', encryptionKey, encryptionVariant: 'dataKey',
            }, { localMachineId: publisher.machineId, durableMutationDeliveryInitiallyActive: false,
                metadataAuthority: { kind: 'owner', credentials: { token, encryption: null } },
                transport: { serverId: 'permission-home', serverUrl: 'https://permission-home.example.test',
                    createAccountUpdatesSocket: () => createApiSessionSocketStub({ connected: true }),
                    createSessionSocketTransport: () => ({ socket, transport: createSocketTransportAdapter(socket) }),
                },
            });
            const queue = new MessageQueue2<PermissionModeQueuedPromptMode, PermissionModeQueuedPrompt>(
                mode => JSON.stringify(mode), { batcher: combinePermissionModeQueuedPrompts });
            const outcomes = createSessionProviderInputOutcomeBinding({ getTarget: () => client,
                releaseRejectedBeforeProviderPromptIdentity: (_target, identity) =>
                    queueBinding.releaseRejectedBeforeProviderPromptIdentity(client, { text: '', ...identity }),
            });
            const queueBinding = registerPermissionModeMessageQueueBinding({ session: client, queue,
                getCurrentPermissionMode: () => 'yolo', setCurrentPermissionMode: () => {},
                inFlightSteer: { isTurnInFlight: () => false, supportsInFlightSteer: () => false,
                    registerProviderAcceptedEffect: () => {}, steerText: async () => {},
                    rejectPromptBeforeProvider: info => outcomes.observeProviderInputOutcome({ type: 'rejected_before_write', ...info }) },
            });
            const httpPost = vi.spyOn(axios, 'post').mockImplementation(async (url, body) => {
                const response = await app.inject({ method: 'POST', url: new URL(String(url)).pathname,
                    headers: { 'x-test-user-id': owner.id }, payload: body });
                expect(response.statusCode).toBe(200);
                return { status: response.statusCode, data: response.json() };
            });
            const senderReads: Array<{ path: string; status: number }> = [];
            const httpGet = vi.spyOn(axios, 'get').mockImplementation(async (url, config) => {
                const path = new URL(String(url));
                for (const [key, value] of Object.entries(config?.params ?? {})) path.searchParams.set(key, String(value));
                const headers = Object.fromEntries(Object.entries(axios.AxiosHeaders.from(config?.headers ?? {}).toJSON(true))
                    .filter(([name]) => name.toLowerCase() !== 'authorization').map(([name, value]) => [name, String(value)]));
                const response = await app.inject({ method: 'GET', url: path.pathname + path.search,
                    headers: { ...headers, ...senderHeaders } });
                senderReads.push({ path: path.pathname, status: response.statusCode });
                return { status: response.statusCode, data: response.json() };
            });
            const observationSocket = vi.spyOn(cliSessionSockets, 'createSessionScopedSocketConnection').mockImplementation(() => {
                const socket = createApiSessionSocketStub({ connected: true });
                return { socket, transport: createSocketTransportAdapter(socket) } as ReturnType<typeof cliSessionSockets.createSessionScopedSocketConnection>;
            });
            try {
                await new Promise<void>(resolve => client.once('session-sync-server-contract', resolve));
                if (refusal === 'provider_unavailable_before_acceptance') {
                    // A retained original can already have its committed transcript identity when
                    // this host receives it. The socket frame is the real committed-seq boundary.
                    const claim = await materializeNextPendingMessage({ actorUserId: owner.id,
                        sessionId: session.id, publisherAuthority: publisher });
                    if (!claim.ok || !claim.didMaterialize || !claim.message.inputAdmissionReceipt) {
                        throw new Error('Expected the retained original claim');
                    }
                    const admission = buildTrustedHostSessionInputAdmissionV1('cli');
                    const request = { ...admission.request, replyIntent: { mode: 'wait' as const } };
                    const record = buildProtectedSessionInputTextRecordV1({ text: refused,
                        meta: { permissionMode: 'default' }, admission: { ...admission, request } });
                    const finalContent = { t: 'encrypted' as const, c: encodeBase64(encrypt(encryptionKey, 'dataKey', {
                        ...record, meta: {
                            ...withSessionInputAuthorityV1(record.meta, settleSessionInputRequestV1({ request,
                                currentSessionPermissionCeiling: 'default', inputAdmissionReceipt: claim.message.inputAdmissionReceipt })),
                            [SESSION_MESSAGE_PROVENANCE_META_KEY]: settleSessionMessageProvenanceV1({ request,
                                requestedProvenance: admission.provenance, inputAdmissionReceipt: claim.message.inputAdmissionReceipt }),
                        },
                    })) };
                    expect(await settlePendingInputAdmission({ actorUserId: owner.id, sessionId: session.id,
                        localId: refused, publisherAuthority: publisher, decision: { kind: 'admit', finalContent, validation: { reply: { mode: 'wait' } } } }))
                        .toMatchObject({ ok: true, result: { status: 'accepted' } });
                    const committed = await db.sessionMessage.findUniqueOrThrow({
                        where: { sessionId_localId: { sessionId: session.id, localId: refused } }, select: { seq: true },
                    });
                    socket.trigger('update', { body: { t: 'message-updated', sid: session.id, delivery: 'full',
                        message: { localId: refused, seq: committed.seq, messageRole: 'user', content: finalContent } } });
                    expect(client.getCommittedUserMessageSeq(refused)).toBe(committed.seq);
                }
                await expect(client.materializeNextPendingMessageSafely()).resolves.toMatchObject({ localId: refused });
                if (refusal === 'provider_unavailable_before_acceptance') {
                    const rejected = (await queue.waitForMessagesAndGetAsString()).message;
                    expect(rejected.localId).toBe(refused);
                    outcomes.observeProviderInputOutcome({ type: 'input-rejected-before-provider',
                        localInputId: refused, userMessageSeq: rejected.userMessageSeq ?? null, reason: refusal,
                        retryable: true, retireLocalCustodyAfterDurableBlock: true,
                        diagnostic: { code: 'daemon_turn_admission_unavailable', severity: 'error' },
                    });
                    await vi.waitFor(() => expect(client.hasPendingProviderInput(refused)).toBe(false));
                    const resumed = await app.inject({ method: 'PATCH', url: `${basePath}/${refused}/action`,
                        headers: senderHeaders, payload: { requestedAction: { v: 1, kind: 'send_now' } } });
                    expect(resumed.statusCode).toBe(200);
                    expect(resumed.json()).toMatchObject({ pendingCount: 2, pendingBlockedCount: 0 });
                    await expect(client.materializeNextPendingMessageSafely()).resolves.toMatchObject({ localId: refused });
                    // The unblock event must redeliver the retained input to the real queue.
                    expect(queue.size()).toBe(1);
                    expect((await queue.waitForMessagesAndGetAsString()).message.localId).toBe(refused);
                    return;
                }
                if (refusal === 'attachment_unavailable') {
                    const rejected = (await queue.waitForMessagesAndGetAsString()).message;
                    expect(rejected.localId).toBe(refused);
                    client.markPendingProviderInputDispatched([refused]);
                    outcomes.observeProviderInputOutcome({ type: 'input-rejected', localInputId: refused,
                        userMessageSeq: rejected.userMessageSeq ?? null, retryable: false,
                        diagnostic: { code: 'browser_media_unavailable', severity: 'error' },
                    });
                } else if (refusal === 'session_model_transition_apply_failed' || refusal === 'team_credential_binding_not_current' || refusal === 'session_team_credential_binding_rejected') {
                    expect((await queue.waitForMessagesAndGetAsString()).message.localId).toBe(refused);
                    if (refusal === 'team_credential_binding_not_current') client.markPendingProviderInputDispatched([refused]);
                    await client.observeProviderInputSettlement({
                        kind: 'rejected_before_effect', localId: refused, userMessageSeq: null,
                        reason: refusal, retryable: false,
                        diagnostic: { code: refusal, severity: 'error' },
                    });
                }
                expect(queue.size()).toBe(0);
                await vi.waitFor(async () => {
                    const response = await app.inject({ method: 'GET', url: `${basePath}?includeDiscarded=true`, headers: senderHeaders });
                    expect(response.statusCode).toBe(200);
                    const pending = response.json().pending as Array<{ localId: string; deliveryStatus: unknown }>;
                    expect(pending.find(row => row.localId === refused)?.deliveryStatus)
                        .toEqual({ status: 'discarded', reason: refusal });
                });
                const editorToken = `header.${Buffer.from(JSON.stringify({ sub: editor.id })).toString('base64url')}.signature`;
                const sender = { credentials: { token: editorToken, encryption: {
                    type: 'dataKey', machineKey: editorKey.secretKey, publicKey: editorKey.publicKey,
                } } as const, idOrPrefix: session.id };
                const result = await runWithServerHttpBaseUrl('https://permission-home.example.test', () =>
                    waitForSessionInputResult({ ...sender, localId: refused, observeReply: true, timeoutMs: 1000 }));
                if (refusal === 'attachment_unavailable') {
                    expect(result, JSON.stringify(senderReads)).toMatchObject({ ok: true, result: { kind: 'fulfilled', outcome: {
                        kind: 'failed', runtimeIssueV1: { code: 'browser_media_unavailable', failureCause: { retryable: false } },
                    } } });
                    const delivery = await runWithServerHttpBaseUrl('https://permission-home.example.test', () =>
                        waitForSessionInputResult({ ...sender, localId: refused, observeReply: false, timeoutMs: 1000 }));
                    expect(delivery).toEqual({ ok: false, code: refusal });
                } else {
                    expect(result, JSON.stringify(senderReads)).toEqual({ ok: false, code: refusal });
                }
                await expect(client.materializeNextPendingMessageSafely()).resolves.toMatchObject({ localId: allowed });
                expect(queue.size()).toBe(1);
                expect(await queue.waitForMessagesAndGetAsString()).toMatchObject({ message: { text: allowed, localId: allowed }, mode: {
                    permissionMode: 'safe-yolo', causalPermissionAuthority: { admittedPermissionCeiling: 'safe-yolo' } } });
                expect(queue.size()).toBe(0);
            } finally {
                observationSocket.mockRestore();
                httpGet.mockRestore();
                httpPost.mockRestore();
                await client.close();
                vi.unstubAllGlobals();
            }
        });
    });

    it('retires the exact edited encrypted Pending row when its admission assertion is refused', async () => {
        const owner = await createAccount('edited-pending-refusal');
        const session = await createSession(owner.id);
        const context = { actorUserId: owner.id, sessionId: session.id };
        const localId = 'edited-input';
        const publisherAuthority = await createCurrentPendingPublisher({ accountId: owner.id, sessionId: session.id });
        await expect(enqueuePendingMessage({ ...context, localId,
            content: { t: 'encrypted', c: 'original-opaque-input' } })).resolves.toMatchObject({ ok: true });
        await expect(updatePendingMessage({ ...context, localId, ciphertext: 'edited-opaque-input', messageRole: 'user' }))
            .resolves.toMatchObject({ ok: true, localId });
        await expect(enqueuePendingMessage({ ...context, localId: 'following-input',
            content: { t: 'encrypted', c: 'following-opaque-input' } })).resolves.toMatchObject({ ok: true });
        await expect(materializeNextPendingMessage({ ...context, publisherAuthority })).resolves.toMatchObject({
            ok: true, didMaterialize: true, message: { localId, content: { t: 'encrypted', c: 'edited-opaque-input' } },
        });
        const settle = () => settlePendingInputAdmission({ ...context, localId, publisherAuthority,
            decision: { kind: 'reject', code: 'session_input_untrusted_assertion' } });
        const refused = { ok: true, result: { status: 'rejected', code: 'session_input_untrusted_assertion' }, pendingCount: 1 };
        await expect(settle()).resolves.toMatchObject(refused);
        await expect(settle()).resolves.toMatchObject(refused);
        const where = { sessionId_localId: { sessionId: session.id, localId } };
        await expect(db.sessionMessage.findUnique({ where })).resolves.toBeNull();
        await expect(db.sessionPendingMessage.findUnique({ where })).resolves.toMatchObject({
            status: 'discarded', discardedReason: 'session_input_untrusted_assertion',
            content: { t: 'encrypted', c: 'edited-opaque-input' }, requestEqualityEvidenceV1: null,
        });
        await expect(materializeNextPendingMessage({ ...context, publisherAuthority })).resolves.toMatchObject({
            ok: true, didMaterialize: true, message: { localId: 'following-input' },
        });
    });

    it("limits direct transcript permission modes for opaque input from a shared editor", async () => {
        const owner = await createAccount("direct-permission-owner");
        const editor = await createAccount("direct-permission-editor");
        const session = await createSession(owner.id);
        await shareSession({ sessionId: session.id, ownerId: owner.id, participantId: editor.id, accessLevel: "edit" });

        const result = await createSessionMessage({
            inputAdmission: "authenticatedAccount", authentication, actorUserId: editor.id, sessionId: session.id,
            localId: "direct-editor", content: { t: "encrypted", c: "opaque-user-input" },
        });
        expect(result).toMatchObject({ ok: true, didWrite: true, message: { inputAdmissionReceipt: {
            actorAccountId: editor.id, sessionRelationship: "sharedEditor", callerInputConstraints: { models: null },
        } } });
        if (!result.ok) throw new Error("Expected direct input to be stored");
        const receipt = SessionInputAdmissionReceiptV1Schema.parse(result.message.inputAdmissionReceipt);
        expect(isPermissionModeGrantedV1(receipt.callerInputConstraints!, "yolo")).toBe(false);
    });

    it("keeps an editor's input as their message, whatever role its client named", async () => {
        const owner = await createAccount("input-role-owner");
        const editor = await createAccount("input-role-editor");
        const session = await createSession(owner.id);
        await shareSession({ sessionId: session.id, ownerId: owner.id, participantId: editor.id, accessLevel: "edit" });
        const direct = async (actorUserId: string, localId: string, messageRole?: "agent" | "event") => await createSessionMessage({
            inputAdmission: "authenticatedAccount", authentication, actorUserId, sessionId: session.id, localId,
            content: { t: "encrypted", c: localId }, ...(messageRole ? { messageRole } : {}) });
        const pending = async (actorUserId: string, localId: string, messageRole?: "agent" | "event") => await enqueuePendingMessage({
            actorUserId, sessionId: session.id, localId, ciphertext: localId, ...(messageRole ? { messageRole } : {}) });
        expect(await direct(editor.id, "direct-unnamed")).toMatchObject({ ok: true, message: { messageRole: "user" } });
        expect(await direct(editor.id, "direct-agent", "agent")).toMatchObject({ ok: true, message: { messageRole: "user" } });
        // A note the App leaves beside the conversation is nobody's input.
        expect(await direct(editor.id, "direct-note", "event")).toMatchObject({ ok: true, message: { messageRole: "event" } });
        // A retry finds the message it already sent.
        expect(await direct(editor.id, "direct-agent", "agent")).toMatchObject({ ok: true, didWrite: false });
        expect(await pending(editor.id, "pending-unnamed")).toMatchObject({ ok: true, pending: { messageRole: "user" } });
        expect(await pending(editor.id, "pending-agent", "agent")).toMatchObject({ ok: true, pending: { messageRole: "user" } });
        expect(await pending(editor.id, "pending-event", "event")).toMatchObject({ ok: true, pending: { messageRole: "user" } });
        expect(await pending(owner.id, "edited", "agent")).toMatchObject({ ok: true });
        expect(await updatePendingMessage({ actorUserId: editor.id, sessionId: session.id, localId: "edited", ciphertext: "their-words",
            messageRole: "agent", authentication })).toMatchObject({ ok: true });
        expect(await db.sessionPendingMessage.findUniqueOrThrow({ where: { sessionId_localId: { sessionId: session.id, localId: "edited" } } }))
            .toMatchObject({ messageRole: "user", inputAdmissionReceipt: { actorAccountId: editor.id } });
        // The owner's own computer also writes what the Agent said.
        expect(await direct(owner.id, "owner-agent", "agent")).toMatchObject({ ok: true, message: { messageRole: "agent" } });
        expect(await pending(owner.id, "owner-pending-agent", "agent")).toMatchObject({ ok: true, pending: { messageRole: "agent" } });
    });

    it("projects Pending authors from immutable receipts after access loss and Account deletion", async () => {
        const owner = await createAccount("actor-owner");
        const editor = await createAccount("actor-editor");
        const session = await createSession(owner.id);
        const share = await shareSession({ sessionId: session.id, ownerId: owner.id, participantId: editor.id, accessLevel: "edit" });
        await db.account.update({ where: { id: editor.id }, data: { name: "Alice" } });
        expect(await enqueuePendingMessage({ actorUserId: editor.id, sessionId: session.id, localId: "actor-input", ciphertext: "cipher", messageRole: "user" })).toMatchObject({
            ok: true, pending: { accountActor: { accountId: editor.id, profile: { name: "Alice", firstName: "Alice" } } },
        });
        await db.sessionGrant.delete({ where: { principalKind: 'account', id: share.id } });
        expect(await listPendingMessages({ actorUserId: owner.id, sessionId: session.id })).toMatchObject({
            ok: true, pending: [{ accountActor: { accountId: editor.id, profile: { name: "Alice", firstName: "Alice" } } }],
        });
        expect(await listPendingMessages({ actorUserId: editor.id, sessionId: session.id })).toMatchObject({ ok: false });
        await db.account.delete({ where: { id: editor.id } });
        expect(await listPendingMessages({ actorUserId: owner.id, sessionId: session.id })).toMatchObject({
            ok: true, pending: [{ authorAccountId: null, accountActor: { accountId: editor.id, profile: null } }],
        });
        await withAuthenticatedTestApp(sessionPendingRoutes, async (app) => {
            const response = await app.inject({ method: "GET", url: `/v2/sessions/${session.id}/pending`, headers: { "x-test-user-id": owner.id } });
            expect(response.statusCode).toBe(200);
            expect(response.json().pending[0]).toMatchObject({ accountActor: { accountId: editor.id, profile: null } });
            expect(response.json().pending[0]).not.toHaveProperty("inputAdmissionReceipt");
        });
    });

    it("keeps main readers isolated from mixed main and execution-run pending rows", async () => {
        const owner = await createAccount("target-isolation-owner");
        const session = await createSession(owner.id);
        for (const [localId, target] of [["run-a-first", "run-a"], ["main", null], ["run-b", "run-b"]] as const) {
            await enqueuePendingMessage({
                actorUserId: owner.id,
                sessionId: session.id,
                localId,
                ciphertext: `cipher-${localId}`,
                messageRole: "user",
            });
            await db.$executeRaw`UPDATE "SessionPendingMessage" SET "targetExecutionRunId" = ${target} WHERE "sessionId" = ${session.id} AND "localId" = ${localId}`;
        }

        const listed = await listPendingMessages({ actorUserId: owner.id, sessionId: session.id });
        expect.soft(listed).toMatchObject({ ok: true, pending: [{ localId: "main" }] });
        const materialized = await materializeNextPendingMessage({ actorUserId: owner.id, sessionId: session.id });
        expect(materialized).toMatchObject({ ok: true, didMaterialize: true, message: { localId: "main" } });
        expect(materialized).toMatchObject({ pendingCount: 1, pendingBlockedCount: 0 });
    });

    it("lists every distinct current queued Execution Run target only for the owning Account and requested Sessions", async () => {
        const owner = await createAccount("pending-target-replay-owner");
        const otherOwner = await createAccount("pending-target-replay-other-owner");
        const session = await createSession(owner.id);
        const otherSession = await createSession(otherOwner.id);
        for (const [localId, targetExecutionRunId] of [
            ["run-b-first", "run-b"],
            ["main", null],
            ["run-a", "run-a"],
            ["run-b-second", "run-b"],
            ["discarded-run", "run-discarded"],
        ] as const) {
            await enqueuePendingMessage({ actorUserId: owner.id, sessionId: session.id, localId, ciphertext: localId });
            await db.sessionPendingMessage.update({
                where: { sessionId_localId: { sessionId: session.id, localId } },
                data: { targetExecutionRunId },
            });
        }
        await db.sessionPendingMessage.update({
            where: { sessionId_localId: { sessionId: session.id, localId: "discarded-run" } },
            data: { status: "discarded" },
        });
        await enqueuePendingMessage({ actorUserId: otherOwner.id, sessionId: otherSession.id, localId: "other-run", ciphertext: "other" });
        await db.sessionPendingMessage.update({
            where: { sessionId_localId: { sessionId: otherSession.id, localId: "other-run" } },
            data: { targetExecutionRunId: "run-other-account" },
        });

        await expect(listQueuedExecutionRunPendingTargetsForSessions({
            accountId: owner.id,
            sessionIds: [session.id, otherSession.id],
        })).resolves.toEqual([
            { sessionId: session.id, runId: "run-b" },
            { sessionId: session.id, runId: "run-a" },
        ]);

        await db.accountChange.update({
            where: {
                accountId_kind_entityId: {
                    accountId: owner.id,
                    kind: "session",
                    entityId: session.id,
                },
            },
            data: { hint: { lastMessageSeq: 42 } },
        });

        await withAuthenticatedTestApp(changesRoutes, async (app) => {
            const response = await app.inject({
                method: "GET",
                url: "/v2/changes?after=0",
                headers: { "x-test-user-id": owner.id },
            });
            expect(response.statusCode).toBe(200);
            const sessionChange = response.json().changes.find((change: { kind: string; entityId: string }) =>
                change.kind === "session" && change.entityId === session.id,
            );
            expect(sessionChange).toMatchObject({
                hint: {
                    lastMessageSeq: 42,
                    pendingExecutionRunIds: ["run-b", "run-a"],
                },
            });
            expect(response.json().changes).not.toContainEqual(expect.objectContaining({ entityId: otherSession.id }));
        });

        await withAuthenticatedTestApp(registerSessionListingRoutes, async (app) => {
            const response = await app.inject({
                method: "GET",
                url: `/v2/sessions/${session.id}?accessProjectionVersion=1`,
                headers: { "x-test-user-id": owner.id },
            });
            expect(response.statusCode).toBe(200);
            expect(response.json()).toMatchObject({
                session: { pendingExecutionRunIds: ["run-b", "run-a"] },
            });
        });
    });

    it("blocks a main claim rejoin against an existing run-sidechain user anchor", async () => {
        const owner = await createAccount("main-sidechain-rejoin-owner");
        const session = await createSession(owner.id);
        const localId = "main-sidechain-rejoin";
        await enqueuePendingMessage({ actorUserId: owner.id, sessionId: session.id, localId, ciphertext: "same-cipher", messageRole: "user" });
        const claim = { actorUserId: owner.id, sessionId: session.id };
        await expect(materializeNextPendingMessage(claim)).resolves.toMatchObject({
            ok: true,
            didMaterialize: true,
            message: { localId },
        });
        await createCommittedTranscriptMessage({ sessionId: session.id, localId, seq: 1, ciphertext: "same-cipher", messageRole: "user" });
        await db.sessionMessage.update({
            where: { sessionId_localId: { sessionId: session.id, localId } },
            data: { sidechainId: "run-sidechain" },
        });

        await expect(materializeNextPendingMessage(claim)).resolves.toMatchObject({
            ok: true,
            didMaterialize: false,
            pendingStateChanged: true,
            localId,
            pendingCount: 1,
            pendingBlockedCount: 1,
        });
        await expect(db.sessionPendingMessage.findUniqueOrThrow({
            where: { sessionId_localId: { sessionId: session.id, localId } },
        })).resolves.toMatchObject({ deliveryState: "blocked", deliveryBlockedReason: "unknown" });
        expect(await db.sessionMessage.findUniqueOrThrow({ where: { sessionId_localId: { sessionId: session.id, localId } } })).toMatchObject({ sidechainId: "run-sidechain" });
    });

    it("keeps main mutation and settlement requests out of run rows while publisher loss covers every target", async () => {
        const owner = await createAccount("target-mutations-owner");
        const session = await createSession(owner.id);
        const publisherAuthority = await createCurrentPendingPublisher({ accountId: owner.id, sessionId: session.id });
        for (const [localId, target] of [["main-a", null], ["run-a", "run-a"], ["main-b", null], ["run-b", "run-b"]] as const) {
            await enqueuePendingMessage({ actorUserId: owner.id, sessionId: session.id, localId, ciphertext: `cipher-${localId}`, messageRole: "user" });
            await db.$executeRaw`UPDATE "SessionPendingMessage" SET "targetExecutionRunId" = ${target} WHERE "sessionId" = ${session.id} AND "localId" = ${localId}`;
        }
        expect.soft(await reorderPendingMessages({ actorUserId: owner.id, sessionId: session.id, orderedLocalIds: ["main-b", "main-a"] })).toMatchObject({ ok: true });
        const mainOrder = await db.sessionPendingMessage.findMany({ where: { sessionId: session.id }, orderBy: { position: "asc" }, select: { localId: true, position: true } });
        expect.soft(mainOrder).toEqual([{ localId: "main-b", position: 1 }, { localId: "run-a", position: 2 }, { localId: "main-a", position: 3 }, { localId: "run-b", position: 4 }]);
        const targetRequest = { actorUserId: owner.id, sessionId: session.id, localId: "run-a" };
        const original = await db.sessionPendingMessage.findUniqueOrThrow({ where: { sessionId_localId: { sessionId: session.id, localId: "run-a" } } });
        await updatePendingMessage({ ...targetRequest, ciphertext: "wrong-main-edit" });
        await updatePendingRequestedAction({ ...targetRequest, requestedAction: { v: 1, kind: "send_now" } });
        await discardPendingMessage(targetRequest);
        await restorePendingMessage(targetRequest);
        await deletePendingMessage(targetRequest);
        expect.soft(await db.sessionPendingMessage.findUnique({ where: { sessionId_localId: { sessionId: session.id, localId: "run-a" } } })).toEqual(original);

        await markPendingProviderDeliveryClaimed({ sessionId: session.id, localId: "run-b" });
        expect.soft(await resolveAcceptedPendingDelivery({ ...targetRequest, localId: "run-b", publisherAuthority })).toMatchObject({ ok: false });
        expect.soft(await db.sessionMessage.count({ where: { sessionId: session.id } })).toBe(0);
        await createCurrentPendingPublisher({ accountId: owner.id, sessionId: session.id });
        expect.soft(await db.sessionPendingMessage.findUnique({ where: { sessionId_localId: { sessionId: session.id, localId: "run-b" } } })).toMatchObject({ deliveryState: "blocked", deliveryBlockedReason: "delivery_outcome_uncertain" });
        expect(await inTx((tx) => reconcileSessionPendingQueueStateInTx(tx, session.id))).toMatchObject({ pendingCount: 2, pendingBlockedCount: 0 });
    });

    it("refuses accepted main settlement against an existing sidechain anchor", async () => {
        const owner = await createAccount("main-settlement-sidechain");
        const session = await createSession(owner.id);
        const localId = "main-settlement-sidechain";
        await enqueuePendingMessage({ actorUserId: owner.id, sessionId: session.id, localId, ciphertext: "same-cipher", messageRole: "user" });
        await markPendingProviderDeliveryClaimed({ sessionId: session.id, localId });
        await createCommittedTranscriptMessage({ sessionId: session.id, localId, seq: 1, ciphertext: "same-cipher", messageRole: "user" });
        await db.sessionMessage.update({ where: { sessionId_localId: { sessionId: session.id, localId } }, data: { sidechainId: "run-sidechain" } });
        expect(await resolveAcceptedPendingDelivery({ actorUserId: owner.id, sessionId: session.id, localId })).toMatchObject({ ok: false, error: "transcript-conflict" });
        expect(await db.sessionPendingMessage.count({ where: { sessionId: session.id, localId } })).toBe(1);
    });

    it("admits exact run input from a collaborator through the custodian Machine without main activation", async () => {
        const owner = await createAccount("target-admission-owner");
        const collaborator = await createAccount("target-admission-collaborator");
        const session = await createSession(owner.id);
        await shareSession({ sessionId: session.id, ownerId: owner.id, participantId: collaborator.id, accessLevel: "edit" });
        const machineId = `target-machine-${randomUUID()}`;
        await db.machine.create({ data: {
            id: machineId, accountId: owner.id, metadata: "{}",
            installationId: `install-${machineId}`,
            operationProtocolCapabilities: { sessionInputAdmission: { protocolVersions: [1, 2] } },
            operationProtocolCapabilitiesRevision: 1,
        } });
        await db.accessKey.create({ data: { accountId: owner.id, machineId, sessionId: session.id, data: "encrypted" } });
        const request = {
            actorUserId: collaborator.id, sessionId: session.id, localId: "target-admission",
            ciphertext: "cipher-run-a", messageRole: "user", requestedAction: { v: 1, kind: "send_now" } as const,
            targetExecutionRunId: "run-a", targetMachineId: machineId,
        };
        expect.soft(await enqueuePendingMessage(request)).toMatchObject({
            ok: true, didWrite: true, pendingCount: 0, pendingBlockedCount: 0,
            pending: { recipient: { kind: "execution_run", runId: "run-a" }, authorAccountId: collaborator.id },
        });
        expect.soft(await listPendingMessages(request)).toMatchObject({
            ok: true,
            pending: [{ localId: request.localId, recipient: { kind: "execution_run", runId: "run-a" } }],
        });
        expect.soft(await listPendingMessages({ actorUserId: collaborator.id, sessionId: session.id })).toMatchObject({
            ok: true, pending: [],
        });
        expect.soft(await db.session.findUniqueOrThrow({ where: { id: session.id } })).toMatchObject({ pendingCount: 0, pendingActivationRequestId: null });
        expect.soft(await enqueuePendingMessage(request)).toMatchObject({ ok: true, didWrite: false });
        expect.soft(await enqueuePendingMessage({ ...request, targetExecutionRunId: "run-b" })).toMatchObject({ ok: false, admissionRejectionCode: "session_input_idempotency_conflict" });
        expect.soft(await enqueuePendingMessage({ ...request, targetExecutionRunId: undefined })).toMatchObject({ ok: false, admissionRejectionCode: "session_input_idempotency_conflict" });
        await db.machine.update({ where: { accountId_id: { accountId: owner.id, id: machineId } }, data: { operationProtocolCapabilities: { sessionInputAdmission: { protocolVersions: [1] } } } });
        expect.soft(await enqueuePendingMessage({ ...request, localId: "unsupported-target" })).toMatchObject({ ok: false, admissionRejectionCode: "session_input_target_update_required" });
        expect(await db.sessionPendingMessage.count({ where: { sessionId: session.id } })).toBe(1);
    });

    it("keeps exact target mutations and materialization isolated while settling into the target sidechain", async () => {
        await getOrCreateServerIdentityId();
        const owner = await createAccount("target-drain-owner");
        const session = await createSession(owner.id);
        // The runner is alive and has reported what it does.
        await db.session.update({ where: { id: session.id }, data: { runtimeActivityState: 'idle', runtimeActivityObservedAt: BigInt(Date.now()),
            runtimeActivityRevision: BigInt(1) } });
        const publisherAuthority = await createCurrentPendingPublisher({ accountId: owner.id, sessionId: session.id });
        await db.machine.update({ where: { id: publisherAuthority.machineId }, data: {
            installationId: `install-${publisherAuthority.machineId}`,
            operationProtocolCapabilities: { sessionInputAdmission: { protocolVersions: [1, 2] } }, operationProtocolCapabilitiesRevision: 1,
        } });
        for (const [localId, target] of [["main", null], ["run-a-first", "run-a"], ["run-b", "run-b"], ["run-a-next", "run-a"]] as const) {
            expect(await enqueuePendingMessage({ actorUserId: owner.id, sessionId: session.id, localId, ciphertext: `cipher-${localId}`, messageRole: "user", targetExecutionRunId: target, targetMachineId: publisherAuthority.machineId })).toMatchObject({ ok: true });
        }
        const runA = { actorUserId: owner.id, sessionId: session.id, targetExecutionRunId: "run-a" };
        expect.soft(await reorderPendingMessages({ ...runA, orderedLocalIds: ["run-a-next", "run-a-first"] })).toMatchObject({ ok: true });
        expect.soft(await reorderPendingMessages({ ...runA, orderedLocalIds: ["run-b", "run-a-next"] })).toMatchObject({ ok: false });
        expect.soft(await updatePendingMessage({ ...runA, localId: "run-a-next", ciphertext: "updated-a" })).toMatchObject({ ok: true });
        expect.soft(await updatePendingRequestedAction({ ...runA, localId: "run-a-next", requestedAction: { v: 1, kind: "send_now" } })).toMatchObject({ ok: true });
        expect.soft(await db.session.findUniqueOrThrow({ where: { id: session.id } })).toMatchObject({ pendingActivationRequestId: null });
        const targetMaterialization = { ...runA, publisherAuthority, expectedSidechainId: "sidechain-a" };
        const claimed = await materializeNextPendingMessage(targetMaterialization);
        expect.soft(claimed).toMatchObject({ ok: true, didMaterialize: true, message: { localId: "run-a-next", content: { t: "encrypted", c: "updated-a" } } });
        expect.soft(await materializeNextPendingMessage({ actorUserId: owner.id, sessionId: session.id, publisherAuthority })).toMatchObject({ ok: true, didMaterialize: true, message: { localId: "main" } });
        expect.soft(await materializeNextPendingMessage({ ...targetMaterialization, targetExecutionRunId: "run-b", expectedSidechainId: "sidechain-b" })).toMatchObject({ ok: true, didMaterialize: true, message: { localId: "run-b" } });
        // Ciphertext and its tag are opaque network-boundary fixtures; only the authenticated publisher supplies this evidence.
        expect.soft(await settlePendingInputAdmission({ ...targetMaterialization, localId: "run-a-next", decision: {
            kind: "admit", finalContent: { t: "encrypted", c: "admitted-a" }, requestEqualityEvidenceV1: { kind: "e2eeTag", tag: "A".repeat(43) },
        } })).toMatchObject({ ok: true, result: { status: "accepted" } });
        // A Run that opens again gets the admitted message again. It can only tag what it reads now, not the request before it.
        expect.soft(await materializeNextPendingMessage(targetMaterialization)).toMatchObject({ ok: true, didMaterialize: true, message: { localId: "run-a-next", content: { t: "encrypted", c: "admitted-a" } } });
        const again = (c: string) => settlePendingInputAdmission({ ...targetMaterialization, localId: "run-a-next", decision: {
            kind: "admit", finalContent: { t: "encrypted", c }, requestEqualityEvidenceV1: { kind: "e2eeTag", tag: "B".repeat(43) },
        } });
        expect.soft(await again("another-message")).toEqual({ ok: false, error: "conflict" });
        expect.soft(await again("admitted-a")).toMatchObject({ ok: true, result: { status: "alreadyAccepted" } });
        expect.soft(await db.sessionPendingMessage.findUnique({ where: { sessionId_localId: { sessionId: session.id, localId: "run-a-next" } } }))
            .toMatchObject({ content: { t: "encrypted", c: "admitted-a" }, requestEqualityEvidenceV1: { kind: "e2eeTag", tag: "A".repeat(43) } });
        expect.soft(await resolveAcceptedPendingDelivery({ ...targetMaterialization, localId: "run-a-next" })).toMatchObject({ ok: true, didResolve: true });
        expect.soft(await db.sessionMessage.findUnique({ where: { sessionId_localId: { sessionId: session.id, localId: "run-a-next" } } })).toMatchObject({ sidechainId: "sidechain-a" });
        expect(await listPendingMessages(runA)).toMatchObject({
            ok: true,
            pending: [{ localId: "run-a-first", recipient: { kind: "execution_run", runId: "run-a" } }],
            targetPendingState: { pendingCount: 1, pendingBlockedCount: 0, pendingVersion: expect.any(Number) },
        });
    });

    it("blocks a fresh target claim whose localId is already anchored to another sidechain without touching other queues", async () => {
        const owner = await createAccount("target-sidechain-collision-owner");
        const session = await createSession(owner.id);
        const publisherAuthority = await createCurrentPendingPublisher({ accountId: owner.id, sessionId: session.id });
        await db.machine.update({ where: { id: publisherAuthority.machineId }, data: {
            installationId: `install-${publisherAuthority.machineId}`,
            operationProtocolCapabilities: { sessionInputAdmission: { protocolVersions: [1, 2] } }, operationProtocolCapabilitiesRevision: 1,
        } });
        for (const [localId, targetExecutionRunId] of [["main", null], ["run-a-collision", "run-a"], ["run-b", "run-b"]] as const) {
            expect(await enqueuePendingMessage({
                actorUserId: owner.id,
                sessionId: session.id,
                localId,
                ciphertext: `cipher-${localId}`,
                messageRole: "user",
                targetExecutionRunId,
                targetMachineId: publisherAuthority.machineId,
            })).toMatchObject({ ok: true });
        }
        await createCommittedTranscriptMessage({
            sessionId: session.id,
            localId: "run-a-collision",
            seq: 1,
            ciphertext: "cipher-run-a-collision",
            messageRole: "user",
        });
        await db.sessionMessage.update({
            where: { sessionId_localId: { sessionId: session.id, localId: "run-a-collision" } },
            data: { sidechainId: "sidechain-b" },
        });
        const sessionBefore = await db.session.findUniqueOrThrow({
            where: { id: session.id },
            select: { pendingVersion: true, pendingCount: true, pendingBlockedCount: true },
        });
        const unrelatedBefore = await db.sessionPendingMessage.findMany({
            where: { sessionId: session.id, localId: { in: ["main", "run-b"] } },
            orderBy: { localId: "asc" },
        });

        const result = await materializeNextPendingMessage({
            actorUserId: owner.id,
            sessionId: session.id,
            targetExecutionRunId: "run-a",
            expectedSidechainId: "sidechain-a",
            publisherAuthority,
        });

        expect(result).toMatchObject({
            ok: true,
            didMaterialize: false,
            localId: "run-a-collision",
            pendingStateChanged: true,
            pendingCount: 1,
            pendingBlockedCount: 1,
            pendingVersion: sessionBefore.pendingVersion + 1,
            sessionPendingStateForPublication: {
                pendingCount: sessionBefore.pendingCount,
                pendingBlockedCount: sessionBefore.pendingBlockedCount,
                pendingVersion: sessionBefore.pendingVersion + 1,
            },
            recipientCursorsPending: [expect.objectContaining({ accountId: owner.id, cursor: expect.any(Number) })],
        });
        await expect(db.sessionPendingMessage.findUniqueOrThrow({
            where: { sessionId_localId: { sessionId: session.id, localId: "run-a-collision" } },
            select: { status: true, deliveryState: true, deliveryBlockedReason: true, providerAction: true },
        })).resolves.toEqual({
            status: "queued",
            deliveryState: "blocked",
            deliveryBlockedReason: "session_input_target_unavailable",
            providerAction: null,
        });
        await expect(db.session.findUniqueOrThrow({
            where: { id: session.id },
            select: { pendingVersion: true, pendingCount: true, pendingBlockedCount: true },
        })).resolves.toEqual({
            pendingVersion: sessionBefore.pendingVersion + 1,
            pendingCount: sessionBefore.pendingCount,
            pendingBlockedCount: sessionBefore.pendingBlockedCount,
        });
        await expect(db.sessionMessage.findMany({
            where: { sessionId: session.id },
            select: { localId: true, sidechainId: true, content: true },
        })).resolves.toEqual([{
            localId: "run-a-collision",
            sidechainId: "sidechain-b",
            content: { t: "encrypted", c: "cipher-run-a-collision" },
        }]);
        await expect(db.sessionPendingMessage.findMany({
            where: { sessionId: session.id, localId: { in: ["main", "run-b"] } },
            orderBy: { localId: "asc" },
        })).resolves.toEqual(unrelatedBefore);
    });

    it("blocks a delivering target rejoin whose frozen localId is anchored to another sidechain", async () => {
        const owner = await createAccount("target-sidechain-rejoin-owner");
        const session = await createSession(owner.id);
        const publisherAuthority = await createCurrentPendingPublisher({ accountId: owner.id, sessionId: session.id });
        await db.machine.update({ where: { id: publisherAuthority.machineId }, data: {
            installationId: `install-${publisherAuthority.machineId}`,
            operationProtocolCapabilities: { sessionInputAdmission: { protocolVersions: [1, 2] } }, operationProtocolCapabilitiesRevision: 1,
        } });
        const localId = "run-a-rejoin-collision";
        expect(await enqueuePendingMessage({
            actorUserId: owner.id,
            sessionId: session.id,
            localId,
            ciphertext: "cipher-run-a-rejoin",
            messageRole: "user",
            requestedAction: { v: 1, kind: "send_now" },
            targetExecutionRunId: "run-a",
            targetMachineId: publisherAuthority.machineId,
        })).toMatchObject({ ok: true });
        const targetClaim = {
            actorUserId: owner.id,
            sessionId: session.id,
            targetExecutionRunId: "run-a",
            expectedSidechainId: "sidechain-a",
            publisherAuthority,
        } as const;
        const claimed = await materializeNextPendingMessage({
            ...targetClaim,
            foregroundState: "active_unsteerable",
        });
        expect(claimed).toMatchObject({
            ok: true,
            didMaterialize: true,
            message: { localId, providerAction: "interrupt_and_send" },
        });
        if (!claimed.ok || !claimed.didMaterialize) throw new Error("expected target provider claim");
        await createCommittedTranscriptMessage({
            sessionId: session.id,
            localId,
            seq: 1,
            ciphertext: "cipher-run-a-rejoin",
            messageRole: "user",
        });
        await db.sessionMessage.update({
            where: { sessionId_localId: { sessionId: session.id, localId } },
            data: { sidechainId: "sidechain-b" },
        });

        const result = await materializeNextPendingMessage(targetClaim);

        expect(result).toMatchObject({
            ok: true,
            didMaterialize: false,
            localId,
            pendingStateChanged: true,
            pendingCount: 1,
            pendingBlockedCount: 1,
            pendingVersion: claimed.pendingVersion + 1,
            recipientCursorsPending: [expect.objectContaining({ accountId: owner.id, cursor: expect.any(Number) })],
        });
        await expect(db.sessionPendingMessage.findUniqueOrThrow({
            where: { sessionId_localId: { sessionId: session.id, localId } },
            select: { status: true, deliveryState: true, deliveryBlockedReason: true, providerAction: true },
        })).resolves.toEqual({
            status: "queued",
            deliveryState: "blocked",
            deliveryBlockedReason: "session_input_target_unavailable",
            providerAction: "interrupt_and_send",
        });
        await expect(db.session.findUniqueOrThrow({
            where: { id: session.id },
            select: { pendingVersion: true },
        })).resolves.toEqual({ pendingVersion: claimed.pendingVersion + 1 });
        await expect(db.sessionMessage.findUniqueOrThrow({
            where: { sessionId_localId: { sessionId: session.id, localId } },
            select: { sidechainId: true, content: true },
        })).resolves.toEqual({
            sidechainId: "sidechain-b",
            content: { t: "encrypted", c: "cipher-run-a-rejoin" },
        });
    });

    it.each(["fresh", "rejoined"] as const)("blocks a %s target claim with divergent same-sidechain transcript content", async (claim) => {
        const owner = await createAccount("target-content-conflict-owner");
        const session = await createSession(owner.id);
        const publisherAuthority = await createCurrentPendingPublisher({ accountId: owner.id, sessionId: session.id });
        await db.machine.update({ where: { id: publisherAuthority.machineId }, data: {
            installationId: `install-${publisherAuthority.machineId}`,
            operationProtocolCapabilities: { sessionInputAdmission: { protocolVersions: [1, 2] } }, operationProtocolCapabilitiesRevision: 1,
        } });
        const localId = "run-a-content-conflict";
        expect(await enqueuePendingMessage({
            actorUserId: owner.id,
            sessionId: session.id,
            localId,
            ciphertext: "cipher-pending-authoritative",
            messageRole: "user",
            targetExecutionRunId: "run-a",
            targetMachineId: publisherAuthority.machineId,
        })).toMatchObject({ ok: true });
        const targetClaim = {
            actorUserId: owner.id,
            sessionId: session.id,
            targetExecutionRunId: "run-a",
            expectedSidechainId: "sidechain-a",
            publisherAuthority,
        } as const;
        if (claim === "rejoined") {
            await expect(materializeNextPendingMessage(targetClaim)).resolves.toMatchObject({
                ok: true,
                didMaterialize: true,
                message: { localId, providerAction: "send" },
            });
        }
        await createCommittedTranscriptMessage({
            sessionId: session.id,
            localId,
            seq: 1,
            ciphertext: "cipher-stale-transcript",
            messageRole: "user",
        });
        await db.sessionMessage.update({
            where: { sessionId_localId: { sessionId: session.id, localId } },
            data: { sidechainId: "sidechain-a" },
        });
        const before = await db.session.findUniqueOrThrow({ where: { id: session.id }, select: { pendingVersion: true } });

        const pendingVersion = before.pendingVersion + 1;
        await expect(materializeNextPendingMessage(targetClaim)).resolves.toMatchObject({
            ok: true,
            didMaterialize: false,
            pendingStateChanged: true,
            localId,
            pendingCount: 1,
            pendingBlockedCount: 1,
            pendingVersion,
            sessionPendingStateForPublication: { pendingCount: 0, pendingBlockedCount: 0, pendingVersion },
        });
        const repeatedClaim = await materializeNextPendingMessage(targetClaim);
        expect(repeatedClaim).toMatchObject({
            ok: true, didMaterialize: false, pendingCount: 1, pendingBlockedCount: 1, pendingVersion,
        });
        expect(repeatedClaim).not.toHaveProperty("pendingStateChanged", true);
        await expect(db.sessionMessage.findUniqueOrThrow({
            where: { sessionId_localId: { sessionId: session.id, localId } },
            select: { sidechainId: true, content: true },
        })).resolves.toEqual({ sidechainId: "sidechain-a", content: { t: "encrypted", c: "cipher-stale-transcript" } });
        await expect(db.sessionPendingMessage.findUniqueOrThrow({
            where: { sessionId_localId: { sessionId: session.id, localId } },
            select: { status: true, deliveryState: true, deliveryBlockedReason: true, providerAction: true, content: true },
        })).resolves.toEqual({
            status: "queued",
            deliveryState: "blocked",
            deliveryBlockedReason: "unknown",
            providerAction: claim === "rejoined" ? "send" : null,
            content: { t: "encrypted", c: "cipher-pending-authoritative" },
        });
    });

    it("preserves exact targets through discard restore send-as-new and deletion without changing main counts", async () => {
        const owner = await createAccount("target-mutation-owner");
        const session = await createSession(owner.id);
        for (const [localId, target] of [["main", null], ["run-a", "run-a"], ["run-b", "run-b"]] as const) {
            await enqueuePendingMessage({ actorUserId: owner.id, sessionId: session.id, localId, ciphertext: localId });
            await db.sessionPendingMessage.update({ where: { sessionId_localId: { sessionId: session.id, localId } }, data: { targetExecutionRunId: target } });
        }
        await inTx((tx) => reconcileSessionPendingQueueStateInTx(tx, session.id));
        const runA = { actorUserId: owner.id, sessionId: session.id, localId: "run-a", targetExecutionRunId: "run-a" };
        expect.soft(await discardPendingMessage({ ...runA, targetExecutionRunId: "run-b" })).toMatchObject({ ok: false });
        expect.soft(await discardPendingMessage(runA)).toMatchObject({ ok: true, pendingCount: 1 });
        expect.soft(await restorePendingMessage(runA)).toMatchObject({ ok: true, pendingCount: 1 });
        await db.sessionPendingMessage.update({ where: { sessionId_localId: { sessionId: session.id, localId: "run-a" } }, data: { deliveryState: "blocked", deliveryBlockedReason: "delivery_outcome_uncertain" } });
        const replacement = await sendPendingDeliveryAsNew(runA);
        expect.soft(replacement).toMatchObject({ ok: true, didWrite: true, pendingCount: 1, pendingBlockedCount: 0 });
        if (replacement.ok) {
            expect.soft(await db.sessionPendingMessage.findUnique({ where: { sessionId_localId: { sessionId: session.id, localId: replacement.newLocalId } } })).toMatchObject({ targetExecutionRunId: "run-a", status: "queued" });
            expect.soft(await deletePendingMessage({ ...runA, localId: replacement.newLocalId })).toMatchObject({ ok: true, pendingCount: 1 });
            expect.soft(await db.sessionPendingMessage.findUnique({ where: { sessionId_localId: { sessionId: session.id, localId: replacement.newLocalId } } })).toBeNull();
        }
        expect(await db.sessionPendingMessage.findMany({ where: { sessionId: session.id, localId: { in: ["main", "run-b"] } }, orderBy: { position: "asc" }, select: { localId: true, status: true, deliveryState: true } })).toEqual([
            { localId: "main", status: "queued", deliveryState: null },
            { localId: "run-b", status: "queued", deliveryState: null },
        ]);
    });

    it.each(["before admission", "after access admission"] as const)(
        "leaves no Pending input when the target Session is deleted %s",
        async (when) => {
            const owner = await createAccount("deleted-pending-target");
            const session = await createSession(owner.id);
            const input = { actorUserId: owner.id, sessionId: session.id, ciphertext: "input" };
            expect(await enqueuePendingMessage({ ...input, localId: "control" }))
                .toMatchObject({ ok: true, didWrite: true });

            const deleteSession = () => db.session.delete({ where: { id: session.id } });
            const transaction = db.$transaction;
            let deleted = false;
            if (when === "before admission") {
                await deleteSession();
                deleted = true;
            } else {
                // Account access has been admitted before this storage transaction starts.
                db.$transaction = (async (...args: Parameters<typeof db.$transaction>) => {
                    if (!deleted) {
                        await deleteSession();
                        deleted = true;
                    }
                    return transaction.apply(db, args);
                }) as typeof db.$transaction;
            }
            try {
                expect(await enqueuePendingMessage({ ...input, localId: "deleted-target" }))
                    .toMatchObject({ ok: false, error: "session-not-found" });
            } finally {
                db.$transaction = transaction;
            }
            expect(deleted).toBe(true);
            expect(await db.sessionPendingMessage.count({ where: { sessionId: session.id } })).toBe(0);
        },
    );

    it('finishes one Account Pending admission across grant withdrawal and checks the next request', async () => {
        const owner = await createAccount('admitted-request-owner');
        const collaborator = await createAccount('admitted-request-editor');
        const foreign = await createAccount('admitted-request-foreign');
        const session = await createSession(owner.id);
        const request = { actorUserId: collaborator.id, sessionId: session.id, ciphertext: 'admitted-cipher' };
        expect(await enqueuePendingMessage({ ...request, localId: 'before-grant' }))
            .toMatchObject({ ok: false, error: 'session-not-found' });
        const share = await shareSession({ sessionId: session.id, ownerId: owner.id,
            participantId: collaborator.id, accessLevel: 'edit' });
        const originalTransaction = db.$transaction;
        let withdrawn = false;
        // Withdraw at the actual storage acquisition after Account admission.
        db.$transaction = (async (...args: Parameters<typeof db.$transaction>) => {
            if (!withdrawn) {
                withdrawn = true;
                await db.sessionGrant.delete({ where: { principalKind: 'account', id: share.id } });
            }
            return originalTransaction.apply(db, args);
        }) as typeof db.$transaction;
        try {
            expect(await enqueuePendingMessage({ ...request, localId: 'already-admitted' }))
                .toMatchObject({ ok: true, didWrite: true });
        } finally {
            db.$transaction = originalTransaction;
        }
        expect(await db.sessionPendingMessage.findMany({ where: { sessionId: session.id } }))
            .toMatchObject([{ localId: 'already-admitted', inputAdmissionReceipt: {
                issuer: 'authenticatedAccount', actorAccountId: collaborator.id,
            } }]);
        for (const actorUserId of [collaborator.id, foreign.id]) {
            expect(await enqueuePendingMessage({ ...request, actorUserId, localId: `next-${actorUserId}` }))
                .toMatchObject({ ok: false, error: 'session-not-found' });
        }
        expect(await enqueuePendingMessage({ ...request, actorUserId: owner.id, localId: 'owner-next' }))
            .toMatchObject({ ok: true, didWrite: true });
        expect(await db.sessionPendingMessage.count({ where: { sessionId: session.id } })).toBe(2);
    });

    it.each(["edit", "action", "reorder", "discard", "restore", "delete", "handled", "dismiss", "sendAsNew"] as const)(
        "finishes an admitted collaborator %s mutation after withdrawal and refuses the next request",
        async (operation) => {
            const owner = await createAccount("revocation-owner");
            const collaborator = await createAccount("revocation-editor");
            const session = await createSession(owner.id);
            const share = await shareSession({ sessionId: session.id, ownerId: owner.id, participantId: collaborator.id, accessLevel: "edit" });
            const request = { actorUserId: collaborator.id, sessionId: session.id, localId: "existing" };
            await enqueuePendingMessage({ ...request, ciphertext: "cipher-existing", messageRole: "user" });
            if (operation === "restore") {
                expect(await discardPendingMessage({ ...request, actorUserId: owner.id })).toMatchObject({ ok: true });
            } else if (operation === "handled" || operation === "dismiss" || operation === "sendAsNew") {
                await db.sessionPendingMessage.update({
                    where: { sessionId_localId: { sessionId: session.id, localId: request.localId } },
                    data: { deliveryState: "blocked", deliveryBlockedReason: "delivery_outcome_uncertain" },
                });
                await inTx((tx) => reconcileSessionPendingQueueStateInTx(tx, session.id));
            }
            const operations = {
                edit: () => updatePendingMessage({ ...request, ciphertext: "changed" }),
                action: () => updatePendingRequestedAction({ ...request, requestedAction: { v: 1, kind: "send_now" } }),
                reorder: () => reorderPendingMessages({ ...request, orderedLocalIds: [request.localId] }),
                discard: () => discardPendingMessage(request),
                restore: () => restorePendingMessage(request),
                delete: () => deletePendingMessage(request),
                handled: () => markPendingDeliveryHandled(request),
                dismiss: () => dismissPendingDelivery(request),
                sendAsNew: () => sendPendingDeliveryAsNew(request),
            };
            const originalTransaction = db.$transaction;
            let withdrawn = false;
            // Interpose only at real database acquisition; the callback still runs in a real transaction.
            db.$transaction = (async (...args: Parameters<typeof db.$transaction>) => {
                if (!withdrawn) {
                    withdrawn = true;
                    await db.sessionGrant.delete({ where: { principalKind: 'account', id: share.id } });
                }
                return originalTransaction.apply(db, args);
            }) as typeof db.$transaction;
            try {
                expect(await operations[operation]()).toMatchObject({ ok: true });
                expect(withdrawn).toBe(true);
            } finally {
                db.$transaction = originalTransaction;
            }
            const admittedState = await db.sessionPendingMessage.findMany({ where: { sessionId: session.id } });
            expect(await operations[operation]()).toMatchObject({ ok: false, error: "session-not-found" });
            expect(await db.sessionPendingMessage.findMany({ where: { sessionId: session.id } })).toEqual(admittedState);
        },
    );

    it("never settles, repairs, or activates a run row through a main operation", async () => {
        const owner = await createAccount("main-operation-isolation");
        const session = await createSession(owner.id);
        const publisherAuthority = await createCurrentPendingPublisher({ accountId: owner.id, sessionId: session.id });
        const request = { actorUserId: owner.id, sessionId: session.id, localId: "run-only" };
        await enqueuePendingMessage({ ...request, ciphertext: "cipher-run-only", messageRole: "user" });
        await db.sessionPendingMessage.update({
            where: { sessionId_localId: { sessionId: session.id, localId: request.localId } },
            data: { targetExecutionRunId: "run-a", deliveryState: "delivering" },
        });
        const original = await db.sessionPendingMessage.findUniqueOrThrow({ where: { sessionId_localId: { sessionId: session.id, localId: request.localId } } });
        expect.soft(await resolveAcceptedPendingDelivery({ ...request, publisherAuthority })).toMatchObject({ ok: false });
        await blockPendingDelivery({ ...request, reason: "delivery_outcome_uncertain" });
        await markPendingDeliveryHandled(request);
        await dismissPendingDelivery(request);
        await sendPendingDeliveryAsNew(request);
        expect.soft(await db.sessionPendingMessage.findMany({ where: { sessionId: session.id } })).toEqual([original]);
        expect(await db.sessionMessage.count({ where: { sessionId: session.id } })).toBe(0);
    });

    it("publishes a Keep queued transition and stays quiet on exact replays", async () => {
        const owner = await createAccount("keep-queued-owner");
        const collaborator = await createAccount("keep-queued-collaborator");
        const outsider = await createAccount("keep-queued-outsider");
        const session = await createSession(owner.id);
        await shareSession({ sessionId: session.id, ownerId: owner.id, participantId: collaborator.id, accessLevel: "edit" });
        const localId = "keep-queued";
        const otherLocalId = "other-queued";
        const requestedAction = { v: 1, kind: "enqueue" } as const;
        const createToken = (accountId: string) => auth.createToken(accountId, undefined, {
            signIn: { none: "readiness" }, kind: "account", authority: "present_user",
        });
        const [ownerToken, outsiderToken] = await Promise.all([createToken(owner.id), createToken(outsider.id)]);
        const readFeed = () => db.accountChange.findMany({
            where: { kind: "session", entityId: session.id }, orderBy: { accountId: "asc" },
        });
        const readState = () => db.session.findUniqueOrThrow({
            where: { id: session.id },
            select: { pendingCount: true, pendingBlockedCount: true, pendingVersion: true,
                pendingActivationRequestId: true, pendingActivationRequestedAt: true, pendingActivationStatus: true },
        });
        const readInput = () => db.sessionPendingMessage.findUniqueOrThrow({
            where: { sessionId_localId: { sessionId: session.id, localId } },
        });

        await withAuthenticatedTestApp(sessionPendingRoutes, async app => {
            const base = `/v2/sessions/${session.id}/pending`;
            const send = (inputId: string, resumeWhenAvailable?: true) => app.inject({
                method: "POST", url: base, headers: { authorization: `Bearer ${ownerToken}` },
                payload: { localId: inputId, ciphertext: `cipher-${inputId}`, messageRole: "user", requestedAction,
                    ...(resumeWhenAvailable ? { resumeWhenAvailable } : {}) },
            });
            const setResume = (resumeWhenAvailable: boolean, inputId = localId, token = ownerToken) => app.inject({
                method: "PATCH", url: `${base}/${inputId}/action`, headers: { authorization: `Bearer ${token}` },
                payload: { requestedAction, resumeWhenAvailable },
            });
            const initial = await send(localId, true);
            expect(initial.statusCode, initial.body).toBe(200);
            expect(initial.json()).toMatchObject({ didWrite: true, requestedAction });
            const originalInput = await readInput();
            const armed = await readState();
            expect(armed).toMatchObject({ pendingCount: 1, pendingBlockedCount: 0,
                pendingActivationRequestId: localId, pendingActivationStatus: "waiting" });
            const armedFeed = await readFeed();
            expect(armedFeed.map(row => row.accountId)).toEqual([owner.id, collaborator.id].sort());
            expect(armedFeed.find(row => row.accountId === owner.id)?.hint).toMatchObject({ pendingActivationRequestId: localId });
            expect(armedFeed.find(row => row.accountId === collaborator.id)?.hint).not.toHaveProperty("pendingActivationRequestId");

            const events = vi.spyOn(eventRouter, "emitUpdate");
            const ephemeral = vi.spyOn(eventRouter, "emitEphemeral");
            const expectPublication = (
                previous: Awaited<ReturnType<typeof readFeed>>,
                next: Awaited<ReturnType<typeof readFeed>>,
                pendingVersion: number,
            ) => {
                expect.soft(next.map(({ accountId, cursor }) => ({ accountId, cursor }))).toEqual(
                    previous.map(({ accountId, cursor }) => ({ accountId, cursor: cursor + 1 })),
                );
                const pushes = events.mock.calls.map(([event]) => event).filter(event => event.payload.body.t === "pending-changed");
                expect.soft(pushes.sort((a, b) => a.userId.localeCompare(b.userId))).toEqual(next.map(({ accountId, cursor }) =>
                    expect.objectContaining({ userId: accountId, recipientFilter: { type: "all-interested-in-session", sessionId: session.id },
                        payload: expect.objectContaining({ seq: cursor, body: expect.objectContaining({
                            t: "pending-changed", sessionId: session.id, pendingCount: 1, pendingBlockedCount: 0, pendingVersion,
                            pendingActivationAuthorization: null,
                        }) }) }),
                ));
                expect.soft(ephemeral).not.toHaveBeenCalled();
            };
            try {
                const cleared = await setResume(false);
                expect(cleared.statusCode, cleared.body).toBe(200);
                const clearVersion = armed.pendingVersion + 1;
                const clearResponse = { ok: true, didUpdate: true, requestedAction,
                    pendingCount: 1, pendingBlockedCount: 0, pendingVersion: clearVersion };
                expect(cleared.json()).toEqual(clearResponse);
                const clearedState = await readState();
                expect(clearedState).toMatchObject({ pendingVersion: clearVersion,
                    pendingActivationRequestId: null, pendingActivationRequestedAt: null, pendingActivationStatus: null });
                const clearedFeed = await readFeed();
                expectPublication(armedFeed, clearedFeed, clearVersion);
                events.mockClear();

                const replay = await setResume(false);
                expect(replay.statusCode, replay.body).toBe(200);
                expect.soft(replay.json()).toEqual({ ...clearResponse, didUpdate: false });
                expect.soft(await readState()).toEqual(clearedState);
                expect.soft(await readFeed()).toEqual(clearedFeed);
                expect.soft(events.mock.calls.map(([event]) => event.payload.body.t)).toEqual([]);
                expect.soft(ephemeral).not.toHaveBeenCalled();
                events.mockClear();

                const serviceReplay = await updatePendingRequestedAction({
                    actorUserId: owner.id, sessionId: session.id, localId, requestedAction, resumeWhenAvailable: false,
                });
                expect.soft(serviceReplay).toMatchObject({ ok: true, didUpdate: false,
                    pendingVersion: clearVersion, recipientCursors: [] });
                expect.soft(serviceReplay).not.toHaveProperty("activationTarget");
                expect.soft(serviceReplay).not.toHaveProperty("resetStartWakeTarget");
                events.mockClear();

                // A stale counter still needs a feed advance and push on an otherwise unchanged action.
                await db.session.update({ where: { id: session.id }, data: { pendingBlockedCount: 1 } });
                const beforeRepair = await readState();
                const beforeRepairFeed = await readFeed();
                const repaired = await setResume(false);
                expect(repaired.statusCode, repaired.body).toBe(200);
                const repairVersion = beforeRepair.pendingVersion + 1;
                expect.soft(repaired.json()).toEqual({ ...clearResponse, didUpdate: false, pendingVersion: repairVersion });
                expectPublication(beforeRepairFeed, await readFeed(), repairVersion);

                const rearmed = await setResume(true);
                expect(rearmed.statusCode, rearmed.body).toBe(200);
                expect(rearmed.json()).toMatchObject({ didUpdate: true, requestedAction });
                // The App says "stays queued until you resume" on `didUpdate: false`; a repeated press is still armed.
                const pressedAgain = await setResume(true);
                expect(pressedAgain.json(), pressedAgain.body).toMatchObject({ didUpdate: true, requestedAction });
                expect(await readState()).toMatchObject({ pendingActivationRequestId: localId, pendingActivationStatus: "waiting" });
                const other = await send(otherLocalId);
                expect(other.statusCode, other.body).toBe(200);
                const beforeOther = await readState();
                expect(beforeOther.pendingActivationRequestId).toBe(localId);
                const beforeOtherFeed = await readFeed();
                events.mockClear();
                ephemeral.mockClear();

                const unchanged = await setResume(false, otherLocalId);
                expect(unchanged.statusCode, unchanged.body).toBe(200);
                expect.soft(unchanged.json()).toMatchObject({ didUpdate: false, pendingVersion: beforeOther.pendingVersion });
                const denied = await setResume(false, localId, outsiderToken);
                expect(denied.statusCode, denied.body).toBe(404);
                expect(denied.json()).toEqual({ error: "session-not-found" });
                expect.soft(await readState()).toEqual(beforeOther);
                expect.soft(await readFeed()).toEqual(beforeOtherFeed);
                expect.soft(events.mock.calls.map(([event]) => event.payload.body.t)).toEqual([]);
                expect.soft(ephemeral).not.toHaveBeenCalled();
                expect(await readInput()).toEqual(originalInput);
            } finally {
                ephemeral.mockRestore();
                events.mockRestore();
            }
        }, { authentication: "real" });
    });

    it("admits machine input only for the exact capable target and persists its placement without source identity", async () => {
        const owner = await createAccount("machine-admission-owner");
        const session = await createSession(owner.id);
        const sourceMachineId = `machine-source-${randomUUID()}`;
        const retryMachineId = `machine-retry-${randomUUID()}`;
        const targetMachineId = `machine-target-${randomUUID()}`;
        await db.machine.createMany({
            data: [sourceMachineId, retryMachineId].map((id) => ({
                id,
                accountId: owner.id,
                metadata: "{}",
            })),
        });
        await db.machine.create({
            data: {
                id: targetMachineId,
                accountId: owner.id,
                metadata: "{}",
                installationId: `install-${targetMachineId}`,
                operationProtocolCapabilities: {
                    sessionInputAdmission: { protocolVersions: [1] },
                },
                operationProtocolCapabilitiesRevision: 1,
            },
        });
        await db.accessKey.create({
            data: {
                accountId: owner.id,
                machineId: targetMachineId,
                sessionId: session.id,
                data: "encrypted",
            },
        });
        const localId = `plugin-input-v1:${randomUUID()}`;
        const request = {
            accountId: owner.id,
            sourceMachineId,
            targetMachineId,
            sessionId: session.id,
            localId,
            content: { t: "encrypted" as const, c: "randomized-ciphertext" },
            requestedAction: { v: 1 as const, kind: "enqueue" as const },
            requestEqualityEvidenceV1: { kind: "e2eeTag" as const, tag: "A".repeat(43) },
        };

        await expect(enqueuePendingMessageByAuthenticatedMachine(request)).resolves.toEqual({
            status: "accepted",
            localId,
        });
        await expect(db.sessionPendingMessage.findUniqueOrThrow({
            where: { sessionId_localId: { sessionId: session.id, localId } },
            select: { authorAccountId: true, inputAdmissionReceipt: true },
        })).resolves.toEqual({
            authorAccountId: null,
            inputAdmissionReceipt: { v: 1, issuer: "authenticatedMachine", admittedTarget: {
                homeId: await getOrCreateServerIdentityId(), accountId: owner.id,
                sessionId: session.id, machineId: targetMachineId, installationId: `install-${targetMachineId}`,
            } },
        });

        await expect(enqueuePendingMessageByAuthenticatedMachine({
            ...request,
            sourceMachineId: retryMachineId,
        })).resolves.toEqual({ status: "alreadyAccepted", localId });
    });

    it("rejects a known incapable exact target before writing Pending custody", async () => {
        const owner = await createAccount("machine-admission-old-target");
        const session = await createSession(owner.id);
        const sourceMachineId = `machine-source-${randomUUID()}`;
        const targetMachineId = `machine-target-${randomUUID()}`;
        await db.machine.createMany({
            data: [sourceMachineId, targetMachineId].map((id) => ({
                id,
                accountId: owner.id,
                metadata: "{}",
                installationId: `install-${id}`,
            })),
        });
        await db.accessKey.create({
            data: {
                accountId: owner.id,
                machineId: targetMachineId,
                sessionId: session.id,
                data: "encrypted",
            },
        });
        const localId = `plugin-input-v1:${randomUUID()}`;

        await expect(enqueuePendingMessageByAuthenticatedMachine({
            accountId: owner.id,
            sourceMachineId,
            targetMachineId,
            sessionId: session.id,
            localId,
            content: { t: "encrypted", c: "randomized-ciphertext" },
            requestedAction: { v: 1, kind: "enqueue" },
            requestEqualityEvidenceV1: { kind: "e2eeTag", tag: "B".repeat(43) },
        })).resolves.toEqual({
            status: "rejected",
            code: "session_input_target_update_required",
        });
        await expect(db.sessionPendingMessage.count({
            where: { sessionId: session.id, localId },
        })).resolves.toBe(0);
    });

    it("requires admission V3 for explicit Run recovery and retains its exact persisted intent", async () => {
        const owner = await createAccount("recovery-capability-owner");
        const session = await createSession(owner.id);
        const publisherAuthority = await createCurrentPendingPublisher({ accountId: owner.id, sessionId: session.id });
        const targetMachineId = publisherAuthority.machineId;
        await db.machine.update({ where: { id: targetMachineId }, data: {
            installationId: `install-${targetMachineId}`,
            operationProtocolCapabilities: { sessionInputAdmission: { protocolVersions: [1, 2] } },
            operationProtocolCapabilitiesRevision: 1,
        } });
        const requestedAction = { v: 2 as const, kind: 'recover_execution_run' as const };
        const input = { actorUserId: owner.id, sessionId: session.id, targetMachineId,
            localId: 'fresh-recovery', targetExecutionRunId: 'failed-run',
            content: { t: 'encrypted' as const, c: 'recovery-input' }, requestedAction };
        await expect(enqueuePendingMessage(input)).resolves.toMatchObject({ ok: false,
            admissionRejectionCode: 'session_input_target_update_required' });
        await expect(db.sessionPendingMessage.count({ where: { sessionId: session.id } })).resolves.toBe(0);
        await db.machine.update({ where: { id: targetMachineId }, data: {
            operationProtocolCapabilities: { sessionInputAdmission: { protocolVersions: [1, 2, 3] } },
            operationProtocolCapabilitiesRevision: 2,
        } });
        await expect(enqueuePendingMessage({ ...input, targetExecutionRunId: null })).resolves.toMatchObject({ ok: false, error: 'invalid-params' });
        await expect(db.sessionPendingMessage.count({ where: { sessionId: session.id } })).resolves.toBe(0);
        await expect(enqueuePendingMessage(input)).resolves.toMatchObject({ ok: true, didWrite: true });
        const stored = await db.sessionPendingMessage.findUniqueOrThrow({ where: {
            sessionId_localId: { sessionId: session.id, localId: input.localId },
        } });
        expect(stored).toMatchObject({ requestedAction, targetExecutionRunId: 'failed-run' });
        await expect(materializeNextPendingMessage({ actorUserId: owner.id, sessionId: session.id,
            publisherAuthority, targetExecutionRunId: 'failed-run', expectedSidechainId: 'recovery-sidechain',
        })).resolves.toMatchObject({ ok: true, didMaterialize: true,
            message: { localId: input.localId, requestedAction, providerAction: 'send', content: input.content } });
    });

    // A limited API token's refused message stays visible with its cause; the Run goes on taking everybody else's.
    it.each([
        { code: 'permission_mode_not_granted', next: 'next' },
        { code: 'model_not_granted', next: 'next' },
        { code: 'provider_refused_input', next: null },
    ])('hands a Run its next message after one refused with $code: $next', async ({ code, next }) => {
        const owner = await createAccount("refused-run-input-owner");
        const session = await createSession(owner.id);
        const publisherAuthority = await createCurrentPendingPublisher({ accountId: owner.id, sessionId: session.id });
        const run = { actorUserId: owner.id, sessionId: session.id, targetExecutionRunId: 'run-a', publisherAuthority };
        const claim = async () => await materializeNextPendingMessage({ ...run, expectedSidechainId: 'sidechain-a' });
        for (const localId of ['refused', 'next']) {
            await enqueuePendingMessage({ actorUserId: owner.id, sessionId: session.id, localId, ciphertext: localId });
            await db.sessionPendingMessage.update({ where: { sessionId_localId: { sessionId: session.id, localId } },
                data: { targetExecutionRunId: 'run-a' } });
        }
        expect(await claim()).toMatchObject({ ok: true, didMaterialize: true, message: { localId: 'refused' } });
        expect(await blockPendingDelivery({ ...run, localId: 'refused', reason: 'provider_rejected_before_acceptance',
            runtimeIssueV1: { v: 1, scope: 'primary_session', status: 'failed', source: 'provider_runtime', code, occurredAt: 1 } }))
            .toMatchObject({ ok: true, didUpdate: true });
        const claimed = await claim();
        expect(claimed).toMatchObject({ ok: true, didMaterialize: next !== null });
        if (next !== null) {
            expect(claimed).toMatchObject({ message: { localId: next } });
            expect(await resolveAcceptedPendingDelivery({ ...run, expectedSidechainId: 'sidechain-a', localId: next }))
                .toMatchObject({ ok: true, didResolve: true });
        }
        expect(await db.sessionPendingMessage.findUnique({ where: { sessionId_localId: { sessionId: session.id, localId: 'refused' } } }))
            .toMatchObject({ deliveryState: 'blocked', deliveryFailure: { code } });
    });

    it("distinguishes unavailable exact targets from unsupported capabilities before enqueue", async () => {
        const owner = await createAccount("target-capability-preflight-owner");
        const session = await createSession(owner.id);
        const targetMachineId = `target-capability-${randomUUID()}`;
        await db.machine.create({ data: {
            id: targetMachineId,
            accountId: owner.id,
            metadata: "{}",
            installationId: `install-${targetMachineId}`,
            operationProtocolCapabilities: { sessionInputAdmission: { protocolVersions: [1, 2] } },
            operationProtocolCapabilitiesRevision: 1,
        } });
        await db.accessKey.create({
            data: { accountId: owner.id, machineId: targetMachineId, sessionId: session.id, data: "encrypted" },
        });
        const enqueue = async (localId: string) => await enqueuePendingMessage({
            actorUserId: owner.id,
            sessionId: session.id,
            targetExecutionRunId: "run-a",
            targetMachineId,
            localId,
            content: { t: "encrypted" as const, c: "ciphertext" },
            requestedAction: { v: 1 as const, kind: "enqueue" as const },
        });
        const expectRejection = async (localId: string, code: "session_input_target_unavailable" | "session_input_target_update_required") => {
            await expect(enqueue(localId)).resolves.toMatchObject({
                ok: false,
                admissionRejectionCode: code,
            });
            await expect(db.sessionPendingMessage.count({ where: { sessionId: session.id } })).resolves.toBe(0);
        };

        await db.machine.update({ where: { id: targetMachineId }, data: { replacedByMachineId: "replacement-machine" } });
        await expectRejection("replaced-target", "session_input_target_unavailable");
        await db.machine.update({ where: { id: targetMachineId }, data: { replacedByMachineId: null, revokedAt: new Date() } });
        await expectRejection("revoked-target", "session_input_target_unavailable");
        await db.machine.update({
            where: { id: targetMachineId },
            data: { revokedAt: null, operationProtocolCapabilities: "malformed", operationProtocolCapabilitiesRevision: 2 },
        });
        await expectRejection("malformed-target", "session_input_target_update_required");
        await db.machine.update({
            where: { id: targetMachineId },
            data: {
                operationProtocolCapabilities: { sessionInputAdmission: { protocolVersions: [1] } },
                operationProtocolCapabilitiesRevision: 3,
            },
        });
        await expectRejection("withdrawn-target", "session_input_target_update_required");
        await db.accessKey.delete({
            where: { accountId_machineId_sessionId: { accountId: owner.id, machineId: targetMachineId, sessionId: session.id } },
        });
        await expectRejection("missing-access-target", "session_input_target_unavailable");
    });

    it("returns target-unavailable without mutation when the strict target Machine is unavailable", async () => {
        const owner = await createAccount("target-route-rejection-owner");
        const session = await createSession(owner.id);
        const localId = `target-route-rejection-${randomUUID()}`;

        await withAuthenticatedTestApp(sessionPendingRoutes, async (app) => {
            const response = await app.inject({
                method: "POST",
                url: `/v2/sessions/${session.id}/execution-runs/run-a/pending`,
                headers: { "x-test-user-id": owner.id },
                payload: {
                    v: 1,
                    targetMachineId: `missing-machine-${randomUUID()}`,
                    localId,
                    content: { t: "encrypted", c: "ciphertext" },
                    requestedAction: { v: 1, kind: "enqueue" },
                },
            });
            expect(response.statusCode).toBe(404);
            expect(response.json()).toEqual({
                error: "session-not-found",
                code: "session_input_target_unavailable",
                failureCause: { errorClass: "UnknownThrownValue", errorCode: null, httpStatus: null,
                    phase: "session.input.committed_machine_binding" },
            });
        });

        await expect(db.sessionPendingMessage.count({
            where: { sessionId: session.id, localId },
        })).resolves.toBe(0);
    });

    it("reports a missing owner Machine binding before retaining main Session input", async () => {
        const owner = await createAccount("owner-machine-binding-refusal");
        const session = await createSession(owner.id);
        const publisher = await createCurrentPendingPublisher({ accountId: owner.id, sessionId: session.id });
        const installationId = `install-${publisher.machineId}`;
        await db.machine.update({ where: { id: publisher.machineId }, data: { installationId } });
        await db.session.update({ where: { id: session.id }, data: { runtimeMachineTarget: {
            homeId: await getOrCreateServerIdentityId(), accountId: owner.id, sessionId: session.id,
            machineId: publisher.machineId, installationId,
        } } });
        await db.accessKey.delete({ where: { accountId_machineId_sessionId: {
            accountId: owner.id, sessionId: session.id, machineId: publisher.machineId,
        } } });

        await withAuthenticatedTestApp(sessionPendingRoutes, async (app) => {
            const response = await app.inject({
                method: "POST",
                url: `/v2/sessions/${session.id}/pending`,
                headers: { "x-test-user-id": owner.id },
                payload: { localId: "owner-input", ciphertext: "ciphertext",
                    targetMachineId: publisher.machineId, requestedAction: { v: 1, kind: "enqueue" } },
            });
            expect(response.statusCode).toBe(403);
            expect(response.json()).toEqual({ error: "forbidden", code: "session_input_machine_binding_unavailable" });
        });
        await expect(db.sessionPendingMessage.count({ where: { sessionId: session.id } })).resolves.toBe(0);
    });

    it("blocks only the exact target from authoritative current-publisher evidence before claim", async () => {
        const owner = await createAccount("target-block-owner");
        const session = await createSession(owner.id);
        const publisherAuthority = await createCurrentPendingPublisher({ accountId: owner.id, sessionId: session.id });
        await db.machine.update({ where: { id: publisherAuthority.machineId }, data: {
            operationProtocolCapabilities: { sessionInputAdmission: { protocolVersions: [1, 2] } }, operationProtocolCapabilitiesRevision: 1,
        } });
        for (const [localId, target] of [["main", null], ["run-a", "run-a"], ["run-b", "run-b"]] as const) {
            await enqueuePendingMessage({ actorUserId: owner.id, sessionId: session.id, localId, ciphertext: localId });
            await db.sessionPendingMessage.update({ where: { sessionId_localId: { sessionId: session.id, localId } }, data: { targetExecutionRunId: target } });
        }
        const request = { actorUserId: owner.id, sessionId: session.id, localId: "run-a", targetExecutionRunId: "run-a", reason: "session_input_target_unavailable" as const };
        expect.soft(await blockPendingDelivery(request)).toMatchObject({ ok: false });
        expect.soft(await blockPendingDelivery({ ...request, publisherAuthority, targetExecutionRunId: "run-b" })).toMatchObject({ ok: false });
        expect.soft(await blockPendingDelivery({ ...request, publisherAuthority })).toMatchObject({ ok: true, didUpdate: true, pendingBlockedCount: 0, targetPendingState: { pendingCount: 1, pendingBlockedCount: 1 } });
        expect.soft(await db.sessionPendingMessage.findUnique({ where: { sessionId_localId: { sessionId: session.id, localId: "run-a" } } })).toMatchObject({ deliveryState: "blocked", deliveryBlockedReason: "session_input_target_unavailable", providerAction: null });
        expect.soft(await db.sessionPendingMessage.count({ where: { sessionId: session.id, deliveryState: null } })).toBe(2);
        expect(await db.sessionMessage.count({ where: { sessionId: session.id } })).toBe(0);
    });

    it.each(["kept Run", "ordinary Session"] as const)("settles the Agent's accepted input after the %s reconnects", async (destination) => {
        const owner = await createAccount("reconnected-publisher-owner");
        const session = await createSession(owner.id);
        const publisher = await createCurrentPendingPublisher({ accountId: owner.id, sessionId: session.id });
        await db.machine.update({ where: { id: publisher.machineId }, data: {
            installationId: `install-${publisher.machineId}`,
            operationProtocolCapabilities: { sessionInputAdmission: { protocolVersions: [1, 2, 3] } },
            operationProtocolCapabilitiesRevision: 1,
        } });
        const target = destination === "kept Run"
            ? { targetExecutionRunId: "kept-run", expectedSidechainId: "kept-sidechain" }
            : {};
        const input = { actorUserId: owner.id, sessionId: session.id, localId: "accepted-offline" };
        expect(await enqueuePendingMessage({ ...input, targetMachineId: publisher.machineId,
            targetExecutionRunId: target.targetExecutionRunId, ciphertext: "first-input" }))
            .toMatchObject({ ok: true, didWrite: true });
        expect(await materializeNextPendingMessage({ ...input, ...target, publisherAuthority: publisher }))
            .toMatchObject({ ok: true, didMaterialize: true, message: { localId: input.localId, providerAction: "send" } });

        const binding = { accountId: owner.id, sessionId: session.id, machineId: publisher.machineId };
        const reconnected = await createSessionPublisherPresence().registerPublisher({
            socket: {}, binding, completeActivitySnapshot: { state: "idle", activeCount: 0 },
        });
        if (reconnected.status !== "registered") throw new Error(`publisher reconnect failed: ${reconnected.status}`);
        const publisherAuthority = { ...binding, committedFence: reconnected.committedFence };
        expect(await db.sessionPendingMessage.findUniqueOrThrow({ where: { sessionId_localId: {
            sessionId: session.id, localId: input.localId,
        } } })).toMatchObject({ status: "queued", deliveryState: "blocked", deliveryBlockedReason: "delivery_outcome_uncertain", providerAction: "send" });
        expect(await db.sessionMessage.count({ where: { sessionId: session.id, localId: input.localId } })).toBe(0);

        const accepted = { ...input, ...target, publisherAuthority };
        await expect(resolveAcceptedPendingDelivery(accepted)).resolves.toMatchObject({ ok: true, didResolve: true });
        await expect(resolveAcceptedPendingDelivery(accepted)).resolves.toMatchObject({ ok: true, didResolve: false });
        expect(await db.sessionMessage.count({ where: { sessionId: session.id, localId: input.localId,
            sidechainId: target.expectedSidechainId ?? null } })).toBe(1);
    });

    it("settles target input authority without publishing its user anchor before runtime acceptance", async () => {
        harness.resetEnv({ HAPPIER_FEATURE_ENCRYPTION__STORAGE_POLICY: "optional" });
        const owner = await createAccount("target-authority-owner");
        const session = await createSession(owner.id);
        const source = await createSession(owner.id);
        const sourceInputId = `source-${randomUUID()}`;
        const sourceTurnId = `source-turn-${randomUUID()}`;
        await db.sessionMessage.create({ data: {
            sessionId: source.id, localId: sourceInputId, seq: 1, messageRole: 'user',
            content: { t: 'encrypted', c: 'original-human-input' },
            inputAdmissionReceipt: { v: 1, issuer: 'authenticatedAccount', actorAccountId: owner.id,
                sessionRelationship: 'owner' },
            acceptedTurnKind: 'newTurn', acceptedTurnId: sourceTurnId,
        } });
        await db.sessionTurn.create({ data: { sessionId: source.id, turnId: sourceTurnId,
            status: 'in_progress', startedAt: 1n, updatedAt: 1n } });
        await db.session.update({ where: { id: session.id }, data: { encryptionMode: "plain" } });
        const publisherAuthority = await createCurrentPendingPublisher({ accountId: owner.id, sessionId: session.id });
        await db.machine.update({ where: { id: publisherAuthority.machineId }, data: {
            installationId: `install-${publisherAuthority.machineId}`,
            operationProtocolCapabilities: { sessionInputAdmission: { protocolVersions: [1, 2] } }, operationProtocolCapabilitiesRevision: 1,
        } });
        const localId = "target-authority";
        const recipientMeta = { happier: { kind: "participant_message.v1", payload: { recipient: { kind: "execution_run", runId: "run-a" } } } };
        const content = { t: "plain", v: { role: "user", content: { type: "text", text: "continue" }, meta: {
            ...recipientMeta, sentFrom: "cli",
            happierInputRequestV1: { v: 1, producer: "cli", caller: { kind: "host" }, permission: {} },
        } } } as const;
        expect(await enqueuePendingMessageByAuthenticatedMachine({
            accountId: owner.id, sourceMachineId: publisherAuthority.machineId, targetMachineId: publisherAuthority.machineId,
            sessionId: session.id, targetExecutionRunId: "run-a", localId, content, requestedAction: { v: 1, kind: "enqueue" },
        })).toMatchObject({ status: "accepted" });
        await db.sessionPendingMessage.update({ where: { sessionId_localId: { sessionId: session.id, localId } }, data: { deliveryState: "delivering" } });
        const finalContent = { t: "plain", v: { role: "user", content: { type: "text", text: "continue" }, meta: {
            ...recipientMeta, sentFrom: "cli",
            [SESSION_MESSAGE_PROVENANCE_META_KEY]: { v: 1, kind: "host", producer: "cli" },
            happierInputAuthorityV1: { v: 1, producer: "cli", caller: { kind: "host" }, permission: { admittedPermissionCeiling: "default" } },
        } } } as const;
        const settlement = { actorUserId: owner.id, sessionId: session.id, localId, publisherAuthority,
            decision: { kind: "admit", finalContent, validation: { autonomousCheckIn: { afterTurns: 5 } } } } as const;
        expect.soft(await settlePendingInputAdmission(settlement)).toMatchObject({ ok: true, result: { status: "accepted", localId } });
        expect.soft(await db.sessionMessage.count({ where: { sessionId: session.id } })).toBe(0);
        expect.soft(await db.sessionPendingMessage.findUnique({ where: { sessionId_localId: { sessionId: session.id, localId } } })).toMatchObject({
            targetExecutionRunId: "run-a", deliveryState: "delivering", content: finalContent,
            requestEqualityEvidenceV1: { kind: "plainDigest" },
        });
        expect.soft(await settlePendingInputAdmission(settlement)).toMatchObject({ ok: true, result: { status: "alreadyAccepted", localId } });
        expect(await enqueuePendingMessage({ actorUserId: owner.id, sessionId: session.id, localId: "main-waits", content: {
            t: "plain", v: { role: "user", content: { type: "text", text: "main input" } },
        } })).toMatchObject({ ok: true });
        expect.soft(await resolveAcceptedPendingDelivery({ ...settlement, targetExecutionRunId: "run-a", expectedSidechainId: "sidechain-a" })).toMatchObject({ ok: true, didResolve: true, pendingCount: 1, targetPendingState: { pendingCount: 0, pendingBlockedCount: 0 } });
        expect(await db.sessionMessage.findUnique({ where: { sessionId_localId: { sessionId: session.id, localId } } })).toMatchObject({
            sidechainId: "sidechain-a",
        });
        expect.soft(await resolveAcceptedPendingDelivery({ ...settlement, targetExecutionRunId: "run-a", expectedSidechainId: "sidechain-a" })).toMatchObject({ ok: true, didResolve: false });
        expect.soft(await resolveAcceptedPendingDelivery({ ...settlement, targetExecutionRunId: "run-b", expectedSidechainId: "sidechain-a" })).toMatchObject({ ok: false });
        expect.soft(await resolveAcceptedPendingDelivery({ ...settlement, targetExecutionRunId: "run-a", expectedSidechainId: "sidechain-b" })).toMatchObject({ ok: false });
        const replay = {
            accountId: owner.id, sourceMachineId: publisherAuthority.machineId, targetMachineId: publisherAuthority.machineId,
            sessionId: session.id, localId, requestedAction: { v: 1, kind: "enqueue" },
        } as const;
        expect.soft(await enqueuePendingMessageByAuthenticatedMachine({ ...replay, targetExecutionRunId: "run-a", content })).toMatchObject({ status: "alreadyAccepted" });
        expect.soft(await enqueuePendingMessageByAuthenticatedMachine({ ...replay, targetExecutionRunId: "run-b", content: {
            ...content, v: { ...content.v, meta: { ...content.v.meta, happier: { kind: "participant_message.v1", payload: { recipient: { kind: "execution_run", runId: "run-b" } } } } },
        } })).toMatchObject({ status: "rejected", code: "session_input_idempotency_conflict" });
        const { happier: _recipient, ...mainMeta } = content.v.meta;
        expect(await enqueuePendingMessageByAuthenticatedMachine({ ...replay, content: { ...content, v: { ...content.v, meta: mainMeta } } })).toMatchObject({ status: "rejected", code: "session_input_idempotency_conflict" });

        // Exact Runs are bounded by their own lifecycle, not the parent
        // Session's check-in allowance, and need no Session start witness.
        const rootedRunLocalId = `rooted-run-${randomUUID()}`;
        expect(await enqueuePendingMessageByAuthenticatedMachine({
            accountId: owner.id, sourceMachineId: publisherAuthority.machineId,
            targetMachineId: publisherAuthority.machineId, sessionId: session.id,
            targetExecutionRunId: 'run-a', localId: rootedRunLocalId, content,
            requestedAction: { v: 1, kind: 'enqueue' },
        })).toMatchObject({ status: 'accepted' });
        await db.sessionPendingMessage.update({ where: { sessionId_localId: {
            sessionId: session.id, localId: rootedRunLocalId } }, data: { deliveryState: 'delivering' } });
        expect(await settlePendingInputAdmission({ actorUserId: owner.id,
            sessionId: session.id, localId: rootedRunLocalId, publisherAuthority,
            decision: { kind: 'admit', finalContent,
                validation: { autonomousCheckIn: { afterTurns: 5 }, sourceSession: {
                    sourceSessionId: source.id, sourceTurnId, sourceInputId, via: 'action',
                } } },
        })).toMatchObject({ ok: true, result: { status: 'accepted' } });
        expect(await db.sessionPendingMessage.findUniqueOrThrow({ where: { sessionId_localId: {
            sessionId: session.id, localId: rootedRunLocalId } } })).toMatchObject({
            status: 'queued', deliveryState: 'delivering', deliveryBlockedReason: null,
            autonomousExchangeRootSessionId: null,
            autonomousExchangeRootLocalId: null,
        });
        expect(await db.sessionMessage.findUnique({ where: { sessionId_localId: {
            sessionId: session.id, localId: rootedRunLocalId } } })).toBeNull();
        expect(await resolveAcceptedPendingDelivery({ actorUserId: owner.id,
            sessionId: session.id, localId: rootedRunLocalId, publisherAuthority,
            targetExecutionRunId: 'run-a', expectedSidechainId: 'sidechain-a',
            acceptedTurn: { kind: 'newTurn', turnId: 'run-native-turn' },
        })).toMatchObject({ ok: true, didResolve: true });
        expect(await db.sessionMessage.findUniqueOrThrow({ where: { sessionId_localId: {
            sessionId: session.id, localId: rootedRunLocalId } } })).toMatchObject({
            targetExecutionRunId: 'run-a', autonomousExchangeState: null,
            autonomousExchangeRootSessionId: null, autonomousExchangeRootLocalId: null, acceptedTurnCounted: false,
        });
        expect((await db.sessionMessage.findUniqueOrThrow({ where: { sessionId_localId: {
            sessionId: source.id, localId: sourceInputId } } })).autonomousExchangeState).toBeNull();
    });

    it("settles and rejoins plain Workflow V2 target input through the shared pending owner", async () => {
        harness.resetEnv({ HAPPIER_FEATURE_ENCRYPTION__STORAGE_POLICY: "optional" });
        const owner = await createAccount("workflow-v2-authority-owner");
        const session = await createSession(owner.id);
        await db.session.update({ where: { id: session.id }, data: { encryptionMode: "plain" } });
        const publisherAuthority = await createCurrentPendingPublisher({ accountId: owner.id, sessionId: session.id });
        await db.machine.update({ where: { id: publisherAuthority.machineId }, data: {
            installationId: `install-${publisherAuthority.machineId}`,
            operationProtocolCapabilities: { sessionInputAdmission: { protocolVersions: [1, 2] } }, operationProtocolCapabilitiesRevision: 1,
        } });
        const localId = `workflow-v2-authority-${randomUUID()}`;
        const targetExecutionRunId = "execution-run-a";
        const workflow = { purpose: "invocation", runId: "workflow-run-a", invocationRecordId: "invocation-a" } as const;
        const request = { v: 2, producer: "workflow", caller: { kind: "host" }, workflow, permission: {} } as const;
        const requestedProvenance = { v: 2, kind: "workflow_invocation", runId: workflow.runId, invocationRecordId: workflow.invocationRecordId } as const;
        const recipientMeta = { happier: { kind: "participant_message.v1", payload: { recipient: { kind: "execution_run", runId: targetExecutionRunId } } } };
        const requestContent = { t: "plain", v: { role: "user", content: { type: "text", text: "continue workflow" }, meta: {
            ...recipientMeta,
            [SESSION_MESSAGE_PROVENANCE_META_KEY]: requestedProvenance,
            happierInputRequestV1: request,
        } } } as const;
        expect(await enqueuePendingMessageByAuthenticatedMachine({
            accountId: owner.id,
            sourceMachineId: publisherAuthority.machineId,
            targetMachineId: publisherAuthority.machineId,
            sessionId: session.id,
            targetExecutionRunId,
            localId,
            content: requestContent,
            requestedAction: { v: 1, kind: "enqueue" },
        })).toMatchObject({ status: "accepted" });
        await db.sessionPendingMessage.update({
            where: { sessionId_localId: { sessionId: session.id, localId } },
            data: { deliveryState: "delivering" },
        });
        const inputAdmissionReceipt = { v: 1, issuer: "authenticatedMachine" } as const;
        const authority = settleSessionInputRequestV2({
            request,
            currentSessionPermissionCeiling: "default",
            inputAdmissionReceipt,
        });
        const provenance = settleSessionMessageProvenanceV2({
            request,
            requestedProvenance,
            inputAdmissionReceipt,
        });
        const finalContent = { ...requestContent, v: { ...requestContent.v, meta: {
            ...withSessionInputAuthority(requestContent.v.meta, authority),
            [SESSION_MESSAGE_PROVENANCE_META_KEY]: provenance,
        } } } as const;
        const settlement = {
            actorUserId: owner.id,
            sessionId: session.id,
            localId,
            publisherAuthority,
            decision: { kind: "admit", finalContent },
        } as const;

        expect.soft(await settlePendingInputAdmission(settlement)).toMatchObject({
            ok: true,
            result: { status: "accepted", localId },
        });
        expect.soft(await settlePendingInputAdmission(settlement)).toMatchObject({
            ok: true,
            result: { status: "alreadyAccepted", localId },
        });
        expect.soft(await resolveAcceptedPendingDelivery({
            actorUserId: owner.id,
            sessionId: session.id,
            targetExecutionRunId,
            expectedSidechainId: "workflow-sidechain-a",
            localId,
            publisherAuthority,
        })).toMatchObject({ ok: true, didResolve: true });
        expect(await db.sessionMessage.findUnique({
            where: { sessionId_localId: { sessionId: session.id, localId } },
        })).toMatchObject({ content: finalContent, requestEqualityEvidenceV1: { kind: "plainDigest" } });
    });

    it("refuses to resolve an unsettled plain Workflow V2 protected request", async () => {
        harness.resetEnv({ HAPPIER_FEATURE_ENCRYPTION__STORAGE_POLICY: "optional" });
        const owner = await createAccount("workflow-v2-unsettled-owner");
        const session = await createSession(owner.id);
        await db.session.update({ where: { id: session.id }, data: { encryptionMode: "plain" } });
        const publisherAuthority = await createCurrentPendingPublisher({ accountId: owner.id, sessionId: session.id });
        await db.machine.update({ where: { id: publisherAuthority.machineId }, data: {
            installationId: `install-${publisherAuthority.machineId}`,
            operationProtocolCapabilities: { sessionInputAdmission: { protocolVersions: [1, 2] } }, operationProtocolCapabilitiesRevision: 1,
        } });
        const localId = `workflow-v2-unsettled-${randomUUID()}`;
        const targetExecutionRunId = "execution-run-unsettled";
        const content = { t: "plain", v: { role: "user", content: { type: "text", text: "do not resolve yet" }, meta: {
            happier: { kind: "participant_message.v1", payload: { recipient: { kind: "execution_run", runId: targetExecutionRunId } } },
            [SESSION_MESSAGE_PROVENANCE_META_KEY]: { v: 2, kind: "workflow_invocation", runId: "workflow-run-unsettled", invocationRecordId: "invocation-unsettled" },
            happierInputRequestV1: {
                v: 2,
                producer: "workflow",
                caller: { kind: "host" },
                workflow: { purpose: "invocation", runId: "workflow-run-unsettled", invocationRecordId: "invocation-unsettled" },
                permission: {},
            },
        } } } as const;
        expect(await enqueuePendingMessageByAuthenticatedMachine({
            accountId: owner.id,
            sourceMachineId: publisherAuthority.machineId,
            targetMachineId: publisherAuthority.machineId,
            sessionId: session.id,
            targetExecutionRunId,
            localId,
            content,
            requestedAction: { v: 1, kind: "enqueue" },
        })).toMatchObject({ status: "accepted" });
        await db.sessionPendingMessage.update({
            where: { sessionId_localId: { sessionId: session.id, localId } },
            data: { deliveryState: "delivering" },
        });

        await expect(resolveAcceptedPendingDelivery({
            actorUserId: owner.id,
            sessionId: session.id,
            targetExecutionRunId,
            expectedSidechainId: "workflow-sidechain-unsettled",
            localId,
            publisherAuthority,
        })).resolves.toMatchObject({ ok: false, error: "transcript-conflict" });
        await expect(db.sessionMessage.count({ where: { sessionId: session.id, localId } })).resolves.toBe(0);
    });

    it("accepts plain Account target input without a protected request while retaining its exact author", async () => {
        harness.resetEnv({ HAPPIER_FEATURE_ENCRYPTION__STORAGE_POLICY: "optional" });
        const owner = await createAccount("target-plain-owner");
        const collaborator = await createAccount("target-plain-author");
        const session = await createSession(owner.id);
        await db.session.update({ where: { id: session.id }, data: { encryptionMode: "plain" } });
        await shareSession({ sessionId: session.id, ownerId: owner.id, participantId: collaborator.id, accessLevel: "edit" });
        const publisherAuthority = await createCurrentPendingPublisher({ accountId: owner.id, sessionId: session.id });
        await db.machine.update({ where: { id: publisherAuthority.machineId }, data: {
            installationId: `install-${publisherAuthority.machineId}`,
            operationProtocolCapabilities: { sessionInputAdmission: { protocolVersions: [1, 2] } }, operationProtocolCapabilitiesRevision: 1,
        } });
        const localId = "target-plain-no-request";
        const content = { t: "plain", v: { role: "user", content: { type: "text", text: "continue" }, meta: {
            happier: { kind: "participant_message.v1", payload: { recipient: { kind: "execution_run", runId: "run-a" } } },
        } } } as const;
        expect(await enqueuePendingMessage({ actorUserId: collaborator.id, sessionId: session.id, localId, targetExecutionRunId: "run-a", targetMachineId: publisherAuthority.machineId, content })).toMatchObject({ ok: true });
        const target = { actorUserId: owner.id, sessionId: session.id, targetExecutionRunId: "run-a", expectedSidechainId: "sidechain-a", publisherAuthority };
        expect(await materializeNextPendingMessage(target)).toMatchObject({ ok: true, didMaterialize: true, authorAccountId: collaborator.id });
        expect(await resolveAcceptedPendingDelivery({ ...target, localId })).toMatchObject({ ok: true, didResolve: true, message: { sidechainId: "sidechain-a" } });
        expect(await db.sessionMessage.findUnique({ where: { sessionId_localId: { sessionId: session.id, localId } } })).toMatchObject({
            sidechainId: "sidechain-a", authorAccountId: collaborator.id,
            inputAdmissionReceipt: { issuer: "authenticatedAccount", actorAccountId: collaborator.id },
            requestEqualityEvidenceV1: { kind: "plainDigest" }, content,
        });
    });

    it("binds Account E2EE terminal replay to its exact execution-run target", async () => {
        const owner = await createAccount("target-e2ee-terminal-owner");
        const collaborator = await createAccount("target-e2ee-terminal-collaborator");
        const session = await createSession(owner.id);
        await shareSession({
            sessionId: session.id,
            ownerId: owner.id,
            participantId: collaborator.id,
            accessLevel: "edit",
        });
        const publisherAuthority = await createCurrentPendingPublisher({ accountId: owner.id, sessionId: session.id });
        await db.machine.update({
            where: { id: publisherAuthority.machineId },
            data: {
                installationId: `install-${publisherAuthority.machineId}`,
                operationProtocolCapabilities: { sessionInputAdmission: { protocolVersions: [1, 2] } },
                operationProtocolCapabilitiesRevision: 1,
            },
        });
        const localId = `target-e2ee-terminal-${randomUUID()}`;
        const content = { t: "encrypted", c: "opaque-targeted-input" } as const;

        await expect(enqueuePendingMessage({
            actorUserId: owner.id,
            sessionId: session.id,
            localId,
            targetExecutionRunId: "run-a",
            targetMachineId: publisherAuthority.machineId,
            content,
        })).resolves.toMatchObject({ ok: true, didWrite: true });
        const immediateRetry = await enqueuePendingMessage({
            actorUserId: owner.id,
            sessionId: session.id,
            localId,
            targetExecutionRunId: "run-a",
            targetMachineId: publisherAuthority.machineId,
            content,
        });
        expect(immediateRetry, JSON.stringify(immediateRetry)).toMatchObject({ ok: true, didWrite: false });
        await expect(materializeNextPendingMessage({
            actorUserId: owner.id,
            sessionId: session.id,
            targetExecutionRunId: "run-a",
            expectedSidechainId: "sidechain-a",
            publisherAuthority,
        })).resolves.toMatchObject({ ok: true, didMaterialize: true });
        await expect(settlePendingInputAdmission({
            actorUserId: owner.id,
            sessionId: session.id,
            localId,
            publisherAuthority,
            decision: {
                kind: "admit",
                finalContent: content,
                requestEqualityEvidenceV1: { kind: "e2eeTag", tag: "A".repeat(43) },
            },
        })).resolves.toMatchObject({ ok: true, result: { status: "accepted", localId } });
        await expect(db.sessionPendingMessage.findUniqueOrThrow({
            where: { sessionId_localId: { sessionId: session.id, localId } },
            select: {
                authorAccountId: true,
                inputAdmissionReceipt: true,
                requestEqualityEvidenceV1: true,
                content: true,
            },
        })).resolves.toMatchObject({
            // Opaque E2EE content has no server-visible role, so authorship is
            // carried by the immutable authenticated-Account receipt.
            authorAccountId: null,
            inputAdmissionReceipt: { issuer: "authenticatedAccount", actorAccountId: owner.id },
            requestEqualityEvidenceV1: { kind: "e2eeTag" },
            content,
        });
        await expect(enqueuePendingMessage({
            actorUserId: owner.id,
            sessionId: session.id,
            localId,
            targetExecutionRunId: "run-a",
            targetMachineId: publisherAuthority.machineId,
            content,
        })).resolves.toMatchObject({ ok: true, didWrite: false });
        await expect(enqueuePendingMessage({
            actorUserId: owner.id,
            sessionId: session.id,
            localId,
            targetExecutionRunId: "run-a",
            targetMachineId: publisherAuthority.machineId,
            content: { t: "encrypted", c: "changed-targeted-input" },
        })).resolves.toMatchObject({
            ok: false,
            admissionRejectionCode: "session_input_idempotency_conflict",
        });
        await expect(enqueuePendingMessage({
            actorUserId: owner.id,
            sessionId: session.id,
            localId,
            targetExecutionRunId: "run-a",
            targetMachineId: publisherAuthority.machineId,
            content,
            requestedAction: { v: 1, kind: "send_now" },
        })).resolves.toMatchObject({
            ok: false,
            admissionRejectionCode: "session_input_idempotency_conflict",
        });
        await expect(enqueuePendingMessage({
            actorUserId: collaborator.id,
            sessionId: session.id,
            localId,
            targetExecutionRunId: "run-a",
            targetMachineId: publisherAuthority.machineId,
            content,
        })).resolves.toMatchObject({
            ok: false,
            admissionRejectionCode: "session_input_idempotency_conflict",
        });
        await expect(resolveAcceptedPendingDelivery({
            actorUserId: owner.id,
            sessionId: session.id,
            targetExecutionRunId: "run-a",
            expectedSidechainId: "sidechain-a",
            localId,
            publisherAuthority,
        })).resolves.toMatchObject({ ok: true, didResolve: true });
        await expect(db.sessionPendingMessage.count({ where: { sessionId: session.id, localId } })).resolves.toBe(0);
        await expect(db.sessionMessage.findUniqueOrThrow({
            where: { sessionId_localId: { sessionId: session.id, localId } },
            select: { targetExecutionRunId: true },
        })).resolves.toEqual({ targetExecutionRunId: "run-a" });

        await expect(enqueuePendingMessage({
            actorUserId: owner.id,
            sessionId: session.id,
            localId,
            targetExecutionRunId: "run-a",
            targetMachineId: publisherAuthority.machineId,
            content,
        })).resolves.toMatchObject({ ok: true, terminal: true, didWrite: false });
        await expect(enqueuePendingMessage({
            actorUserId: owner.id,
            sessionId: session.id,
            localId,
            targetExecutionRunId: "run-a",
            targetMachineId: publisherAuthority.machineId,
            content: { t: "encrypted", c: "changed-after-terminal" },
        })).resolves.toMatchObject({
            ok: false,
            admissionRejectionCode: "session_input_idempotency_conflict",
        });

        await expect(enqueuePendingMessage({
            actorUserId: owner.id,
            sessionId: session.id,
            localId,
            targetExecutionRunId: "run-b",
            targetMachineId: publisherAuthority.machineId,
            content,
        })).resolves.toEqual({
            ok: false,
            error: "invalid-params",
            admissionRejectionCode: "session_input_idempotency_conflict",
        });

        await expect(enqueuePendingMessage({
            actorUserId: owner.id,
            sessionId: session.id,
            localId,
            content,
        })).resolves.toEqual({
            ok: false,
            error: "invalid-params",
            admissionRejectionCode: "session_input_idempotency_conflict",
        });

        const mainLocalId = `main-e2ee-terminal-${randomUUID()}`;
        await createCommittedTranscriptMessage({
            sessionId: session.id,
            localId: mainLocalId,
            seq: 2,
            messageRole: "user",
            ciphertext: content.c,
        });
        await expect(enqueuePendingMessage({
            actorUserId: owner.id,
            sessionId: session.id,
            localId: mainLocalId,
            targetExecutionRunId: "run-a",
            targetMachineId: publisherAuthority.machineId,
            content,
        })).resolves.toEqual({
            ok: false,
            error: "invalid-params",
            admissionRejectionCode: "session_input_idempotency_conflict",
        });
    });

    it("preserves Machine input provenance when a target delivery is sent as new", async () => {
        const owner = await createAccount("target-resent-machine-owner");
        const session = await createSession(owner.id);
        const publisherAuthority = await createCurrentPendingPublisher({ accountId: owner.id, sessionId: session.id });
        await db.machine.update({ where: { id: publisherAuthority.machineId }, data: {
            installationId: `install-${publisherAuthority.machineId}`,
            operationProtocolCapabilities: { sessionInputAdmission: { protocolVersions: [1, 2] } }, operationProtocolCapabilitiesRevision: 1,
        } });
        const localId = "target-resent-machine";
        expect(await enqueuePendingMessageByAuthenticatedMachine({
            accountId: owner.id, sourceMachineId: publisherAuthority.machineId, targetMachineId: publisherAuthority.machineId,
            sessionId: session.id, targetExecutionRunId: "run-a", localId, content: { t: "encrypted", c: "cipher" }, requestedAction: { v: 1, kind: "enqueue" },
            requestEqualityEvidenceV1: { kind: "e2eeTag", tag: "A".repeat(43) },
        })).toMatchObject({ status: "accepted" });
        await db.sessionPendingMessage.update({ where: { sessionId_localId: { sessionId: session.id, localId } }, data: { deliveryState: "blocked", deliveryBlockedReason: "delivery_outcome_uncertain" } });
        const resent = await sendPendingDeliveryAsNew({ actorUserId: owner.id, sessionId: session.id, localId, targetExecutionRunId: "run-a" });
        expect(resent).toMatchObject({ ok: true, didWrite: true });
        if (!resent.ok) throw new Error("Target send-as-new failed");
        expect(await db.sessionPendingMessage.findUnique({ where: { sessionId_localId: { sessionId: session.id, localId: resent.newLocalId } } })).toMatchObject({
            authorAccountId: null, inputAdmissionReceipt: { issuer: "authenticatedMachine" }, targetExecutionRunId: "run-a",
        });
    });

    it.each([false, true])("cancels a materialized encrypted original without an equality tag (retained transcript: %s)", async retainedTranscript => {
        const owner = await createAccount("obsolete-encrypted-original");
        const session = await createSession(owner.id);
        const publisher = await createCurrentPendingPublisher({ accountId: owner.id, sessionId: session.id });
        await db.machine.update({ where: { id: publisher.machineId }, data: {
            installationId: `install-${publisher.machineId}`,
            operationProtocolCapabilities: { sessionInputAdmission: { protocolVersions: [1, 2] } }, operationProtocolCapabilitiesRevision: 1,
        } });
        const localId = 'follow-original:obsolete-question';
        const content = { t: 'encrypted' as const, c: 'sealed-original' };
        expect(await enqueuePendingMessage({ actorUserId: owner.id, targetMachineId: publisher.machineId,
            sessionId: session.id, localId, content, requestedAction: { v: 1, kind: 'enqueue' },
        })).toMatchObject({ ok: true });
        // The live failure rejoins an older original already present in the
        // transcript. New protected inputs instead defer that write until admission.
        if (retainedTranscript) await createCommittedTranscriptMessage({ sessionId: session.id,
            localId, seq: 1, messageRole: 'user', ciphertext: content.c });
        expect(await materializeNextPendingMessage({ actorUserId: owner.id, sessionId: session.id, publisherAuthority: publisher }))
            .toMatchObject({ ok: true, didMaterialize: true, message: { localId } });
        const cancellation = { actorUserId: owner.id, sessionId: session.id, localId, publisherAuthority: publisher,
            decision: { kind: 'reject' as const, code: 'session_input_cancelled' as const } };
        expect(await settlePendingInputAdmission(cancellation)).toMatchObject({ ok: true,
            result: { status: 'rejected', code: 'session_input_cancelled' }, pendingCount: 0, pendingBlockedCount: 0 });
        expect(await settlePendingInputAdmission(cancellation)).toMatchObject({ ok: true,
            result: { status: 'rejected', code: 'session_input_cancelled' }, pendingCount: 0 });
        expect(await db.sessionPendingMessage.findUniqueOrThrow({ where: { sessionId_localId: { sessionId: session.id, localId } } }))
            .toMatchObject({ status: 'discarded', discardedReason: 'session_input_cancelled', content, requestEqualityEvidenceV1: null });
        const transcript = await db.sessionMessage.findUnique({ where: { sessionId_localId: { sessionId: session.id, localId } } });
        if (retainedTranscript) expect(transcript).toMatchObject({ content, deliveryResolution: null, turnStartWitnessId: null });
        else expect(transcript).toBeNull();
        expect(await enqueuePendingMessage({ actorUserId: owner.id, targetMachineId: publisher.machineId,
            sessionId: session.id, localId: 'next-input', content, requestedAction: { v: 1, kind: 'enqueue' },
        })).toMatchObject({ ok: true });
        expect(await materializeNextPendingMessage({ actorUserId: owner.id, sessionId: session.id, publisherAuthority: publisher }))
            .toMatchObject({ ok: true, didMaterialize: true, message: { localId: 'next-input' } });
    });

    it('removes a claimed question notice whose question was answered before the lead read it', async () => {
        harness.resetEnv({ HAPPIER_FEATURE_ENCRYPTION__STORAGE_POLICY: 'optional', HAPPIER_FEATURE_SESSIONS_FOLLOWING__ENABLED: 'true' });
        const owner = await createAccount('answered-question-notice');
        const member = await createSession(owner.id);
        const lead = await createSession(owner.id);
        const publisher = await createCurrentPendingPublisher({ accountId: owner.id, sessionId: lead.id });
        await db.machine.update({ where: { id: publisher.machineId }, data: {
            installationId: `install-${publisher.machineId}`,
            operationProtocolCapabilities: { sessionInputAdmission: { protocolVersions: [1, 2] } }, operationProtocolCapabilitiesRevision: 1,
        } });
        expect(await setSessionManager({ accountId: owner.id, sessionId: member.id, managerSessionId: lead.id,
            expectedManagerSessionId: null, authentication })).toMatchObject({ ok: true });
        const edge = await db.sessionFollowEdge.findUniqueOrThrow({ where: { managerSourceSessionId: member.id } });
        const turnId = randomUUID();
        await db.sessionTurn.create({ data: { sessionId: member.id, turnId, initiator: 'host',
            status: 'waiting', startedAt: 1n, updatedAt: 2n } });
        await db.session.update({ where: { id: member.id }, data: { agentStateVersion: 1, latestTurnId: turnId, latestTurnStatus: 'waiting' } });
        const delivery = { v: 1 as const, delivery: 'wake' as const,
            original: { sourceSessionId: member.id, sourceRequests: { agentStateVersion: 1,
                requests: [{ requestId: 'question', createdAt: 1, turnId }] } },
            requestEvents: [{ requestId: 'question', event: { kind: 'needs_you' as const, type: 'decision' as const } }] };
        const localId = deriveSessionFollowInputLocalIdV1({ destinationSessionId: lead.id, original: delivery.original });
        const content = { t: 'encrypted' as const, c: 'question-notice' };
        expect(await enqueuePendingMessage({ actorUserId: owner.id, targetMachineId: publisher.machineId,
            sessionId: lead.id, localId, content, followDeliveryV1: delivery,
            followRelations: [{ relation: 'manager', attachedAt: edge.attachedAt.getTime() }] })).toMatchObject({ ok: true });
        expect(await materializeNextPendingMessage({ actorUserId: owner.id, sessionId: lead.id, publisherAuthority: publisher }))
            .toMatchObject({ ok: true, didMaterialize: true, message: { localId } });
        // The person answers while the lead's Agent still prepares the notice.
        await db.sessionTurn.update({ where: { sessionId_turnId: { sessionId: member.id, turnId } }, data: { status: 'in_progress' } });
        await db.session.update({ where: { id: member.id }, data: { agentStateVersion: 2, latestTurnStatus: 'in_progress' } });

        expect(await settlePendingInputAdmission({ actorUserId: owner.id, sessionId: lead.id, localId, publisherAuthority: publisher,
            decision: { kind: 'reject', code: 'session_input_cancelled' } })).toMatchObject({ ok: true,
            result: { status: 'rejected', code: 'session_input_cancelled' }, pendingCount: 0, pendingBlockedCount: 0 });
        expect(await db.sessionPendingMessage.findUniqueOrThrow({ where: { sessionId_localId: { sessionId: lead.id, localId } } }))
            .toMatchObject({ status: 'discarded', discardedReason: 'session_input_cancelled' });
        expect(await db.sessionMessage.count({ where: { sessionId: lead.id, localId } })).toBe(0);
        expect(await db.session.findUniqueOrThrow({ where: { id: lead.id } })).toMatchObject({ pendingCount: 0, pendingBlockedCount: 0 });
    });

    it.each(['detached', 'reattached', 'overlapping follower', 'provider accepted'] as const)("rejoins an admitted retained Follow original after attachment changes (%s)", async state => {
        harness.resetEnv({ HAPPIER_FEATURE_ENCRYPTION__STORAGE_POLICY: 'optional', HAPPIER_FEATURE_SESSIONS_FOLLOWING__ENABLED: 'true' });
        const owner = await createAccount('retained-follow-attachment');
        const source = await createSession(owner.id);
        const receiver = await createSession(owner.id);
        await db.session.update({ where: { id: source.id }, data: { agentStateVersion: 1 } });
        const socket = createAuthenticatedFakeSocket({ id: randomUUID(), nsp: { server: createSocketRoomDiscoveryHarness(async () => []) } });
        const publisher = await createCurrentPendingPublisher({ accountId: owner.id, sessionId: receiver.id, socket });
        sessionUpdateHandler(owner.id, socket as never, { connectionType: 'session-scoped', socket,
            userId: owner.id, sessionId: receiver.id } as never, { presence: publisher.presence,
            binding: { accountId: owner.id, sessionId: receiver.id, machineId: publisher.machineId } });
        await db.machine.update({ where: { id: publisher.machineId }, data: {
            installationId: `install-${publisher.machineId}`,
            operationProtocolCapabilities: { sessionInputAdmission: { protocolVersions: [1, 2] } }, operationProtocolCapabilitiesRevision: 1,
        } });
        expect(await setSessionManager({ accountId: owner.id, sessionId: source.id, managerSessionId: receiver.id,
            expectedManagerSessionId: null, authentication })).toMatchObject({ ok: true });
        const edge = await db.sessionFollowEdge.findUniqueOrThrow({ where: { managerSourceSessionId: source.id } });
        if (state === 'overlapping follower') expect(await setSessionFollowSource({ accountId: owner.id,
            sourceSessionId: source.id, destinationSessionId: receiver.id, policy: { preset: 'important' }, authentication }))
            .toMatchObject({ ok: true });
        const delivery = { v: 1 as const, delivery: 'wake' as const,
            original: { sourceSessionId: source.id, sourceRequests: { agentStateVersion: 1,
                requests: [{ requestId: 'old-question', createdAt: 1 }] } },
            requestEvents: [{ requestId: 'old-question', event: { kind: 'needs_you' as const, type: 'decision' as const } }] };
        const localId = deriveSessionFollowInputLocalIdV1({ destinationSessionId: receiver.id, original: delivery.original });
        const content = { t: 'encrypted' as const, c: 'retained-follow-original' };
        expect(await enqueuePendingMessage({ actorUserId: owner.id, targetMachineId: publisher.machineId,
            sessionId: receiver.id, localId, content, followDeliveryV1: delivery,
            followRelations: [{ relation: 'manager', attachedAt: edge.attachedAt.getTime() },
                ...(state === 'overlapping follower' ? [{ relation: 'follower' as const }] : [])] })).toMatchObject({ ok: true });
        expect(await materializeNextPendingMessage({ actorUserId: owner.id, sessionId: receiver.id, publisherAuthority: publisher }))
            .toMatchObject({ ok: true, didMaterialize: true, message: { localId } });
        const pending = await db.sessionPendingMessage.findUniqueOrThrow({ where: { sessionId_localId: { sessionId: receiver.id, localId } } });
        // Retained QA input already has a transcript row, but no native acceptance or equality tag.
        await db.sessionMessage.create({ data: { sessionId: receiver.id, localId, seq: 1, messageRole: 'user', content,
            inputAdmissionReceipt: pending.inputAdmissionReceipt! } });
        await db.session.update({ where: { id: receiver.id }, data: { seq: 1 } });
        if (state === 'provider accepted') {
            expect(await applySessionTurnMutation({ actorUserId: owner.id, authentication, mutation: {
                v: 1, sessionId: receiver.id, mutationId: randomUUID(), action: 'begin',
                turnId: 'accepted-follow-turn', observedAt: Date.now(),
            } })).toMatchObject({ ok: true });
            expect(await resolveAcceptedPendingDelivery({ actorUserId: owner.id,
                sessionId: receiver.id, localId, publisherAuthority: publisher,
                acceptedTurn: { kind: 'newTurn', turnId: 'accepted-follow-turn' } })).toMatchObject({ ok: true, didResolve: true });
        }
        await db.session.update({ where: { id: source.id }, data: { agentStateVersion: 2 } });
        expect(await setSessionManager({ accountId: owner.id, sessionId: source.id, managerSessionId: null,
            expectedManagerSessionId: receiver.id, authentication })).toMatchObject({ ok: true });
        if (state === 'reattached') {
            expect(await setSessionManager({ accountId: owner.id, sessionId: source.id, managerSessionId: receiver.id,
                expectedManagerSessionId: null, authentication })).toMatchObject({ ok: true });
        }
        const settlement = { actorUserId: owner.id, sessionId: receiver.id, localId, publisherAuthority: publisher,
            decision: { kind: 'admit' as const, finalContent: content } };
        // Production registration, strict request/response schemas, publisher
        // admission and Pending/Follow owners all run against disposable SQLite.
        let result: unknown;
        await getSocketHandler(socket, 'session-pending-admission-settlement-v1')({ v: 1,
            sessionId: receiver.id, localId, decision: settlement.decision }, (response: unknown) => { result = response; });
        // A delivered wake finishes, and a relation that still stands carries its original.
        // A wake the Agent never started ends with the relation it came through (fb5e68ccf13).
        const settled = state === 'detached' || state === 'reattached'
            ? { status: 'rejected', code: 'session_input_cancelled' }
            : { status: 'alreadyAccepted', localId };
        expect(result).toMatchObject({ v: 1, result: settled });
        expect(await settlePendingInputAdmission(settlement)).toMatchObject({ ok: true, result: settled });
        expect(await db.sessionMessage.findUniqueOrThrow({ where: { sessionId_localId: { sessionId: receiver.id, localId } } }))
            .toMatchObject({ content, inputAdmissionReceipt: pending.inputAdmissionReceipt });
        if (state === 'detached') {
            // Withdrawal applies at the next admission (45c081072bc), through
            // Pending's real Follow relation owner rather than settlement rechecks.
            const freshDelivery = { ...delivery, original: { sourceSessionId: source.id,
                sourceRequests: { agentStateVersion: 2, requests: [{ requestId: 'new-question', createdAt: 2 }] } },
                requestEvents: [{ requestId: 'new-question', event: { kind: 'needs_you' as const, type: 'decision' as const } }] };
            const freshLocalId = deriveSessionFollowInputLocalIdV1({ destinationSessionId: receiver.id,
                original: freshDelivery.original });
            expect(await enqueuePendingMessage({ actorUserId: owner.id, targetMachineId: publisher.machineId,
                sessionId: receiver.id, localId: freshLocalId, content, followDeliveryV1: freshDelivery,
                followRelations: [{ relation: 'manager', attachedAt: edge.attachedAt.getTime() }] }))
                .toEqual({ ok: false, error: 'forbidden' });
            expect(await db.sessionPendingMessage.count({ where: { sessionId: receiver.id, localId: freshLocalId } })).toBe(0);
            expect(await db.sessionMessage.count({ where: { sessionId: receiver.id, localId: freshLocalId } })).toBe(0);
        }
    });

    it("rejects an edit that changes the authored recipient of an exact target row", async () => {
        harness.resetEnv({ HAPPIER_FEATURE_ENCRYPTION__STORAGE_POLICY: "optional" });
        const owner = await createAccount("target-edit-recipient-owner");
        const session = await createSession(owner.id);
        await db.session.update({ where: { id: session.id }, data: { encryptionMode: "plain" } });
        const publisherAuthority = await createCurrentPendingPublisher({ accountId: owner.id, sessionId: session.id });
        await db.machine.update({ where: { id: publisherAuthority.machineId }, data: {
            installationId: `install-${publisherAuthority.machineId}`,
            operationProtocolCapabilities: { sessionInputAdmission: { protocolVersions: [1, 2] } }, operationProtocolCapabilitiesRevision: 1,
        } });
        const contentForRun = (runId: string) => ({ t: "plain", v: {
            role: "user", content: { type: "text", text: "continue" },
            meta: { happier: { kind: "participant_message.v1", payload: { recipient: { kind: "execution_run", runId } } } },
        } } as const);
        const mutation = { actorUserId: owner.id, sessionId: session.id, targetExecutionRunId: "run-a", localId: "target-edit-recipient" };
        expect(await enqueuePendingMessage({ ...mutation, targetMachineId: publisherAuthority.machineId, content: contentForRun("run-a") })).toMatchObject({ ok: true });
        expect.soft(await updatePendingMessage({ ...mutation, content: contentForRun("run-b") })).toMatchObject({ ok: false });
        expect(await db.sessionPendingMessage.findUnique({ where: { sessionId_localId: { sessionId: session.id, localId: mutation.localId } } })).toMatchObject({ content: contentForRun("run-a"), targetExecutionRunId: "run-a" });
    });

    it.each(["action", "content"] as const)("rebuilds target equality after an admitted machine draft %s is edited", async (operation) => {
        const owner = await createAccount("target-edit-equality-owner");
        const session = await createSession(owner.id);
        const publisherAuthority = await createCurrentPendingPublisher({ accountId: owner.id, sessionId: session.id });
        await db.machine.update({ where: { id: publisherAuthority.machineId }, data: {
            installationId: `install-${publisherAuthority.machineId}`,
            operationProtocolCapabilities: { sessionInputAdmission: { protocolVersions: [1, 2] } }, operationProtocolCapabilitiesRevision: 1,
        } });
        const localId = "target-edit-equality";
        expect.soft(await enqueuePendingMessageByAuthenticatedMachine({
            accountId: owner.id, sourceMachineId: publisherAuthority.machineId, targetMachineId: publisherAuthority.machineId,
            sessionId: session.id, targetExecutionRunId: "run-a", localId, content: { t: "encrypted", c: "original" },
            requestedAction: { v: 1, kind: "enqueue" }, requestEqualityEvidenceV1: { kind: "e2eeTag", tag: "A".repeat(43) },
        })).toMatchObject({ status: "accepted" });
        const mutation = { actorUserId: owner.id, sessionId: session.id, targetExecutionRunId: "run-a", localId };
        const edited = operation === "action"
            ? await updatePendingRequestedAction({ ...mutation, requestedAction: { v: 1, kind: "send_now" } })
            : await updatePendingMessage({ ...mutation, ciphertext: "edited" });
        expect.soft(edited).toMatchObject({ ok: true });
        expect.soft(await db.sessionPendingMessage.findUnique({ where: { sessionId_localId: { sessionId: session.id, localId } } })).toMatchObject({ requestEqualityEvidenceV1: null, targetExecutionRunId: "run-a" });
        await db.sessionPendingMessage.update({ where: { sessionId_localId: { sessionId: session.id, localId } }, data: { deliveryState: "delivering", providerAction: "send" } });
        expect(await settlePendingInputAdmission({ ...mutation, publisherAuthority, decision: {
            kind: "admit", finalContent: { t: "encrypted", c: "admitted-edited" }, requestEqualityEvidenceV1: { kind: "e2eeTag", tag: "B".repeat(43) },
        } })).toMatchObject({ ok: true, result: { status: "accepted" } });
    });

    it.each(["plain", "plain with historical missing retry evidence", "plain without admission provenance", "plain without equality provenance", "encrypted"] as const)("retains %s main input custody after a lost admission ACK until provider settlement", async (scenario) => {
        const mode = scenario === "encrypted" ? "encrypted" : "plain";
        harness.resetEnv({ HAPPIER_FEATURE_ENCRYPTION__STORAGE_POLICY: "optional" });
        const owner = await createAccount("main-admission-ack-owner");
        const session = await createSession(owner.id);
        await db.session.update({ where: { id: session.id }, data: { encryptionMode: mode === "plain" ? "plain" : "e2ee" } });
        const publisherAuthority = await createCurrentPendingPublisher({ accountId: owner.id, sessionId: session.id });
        await db.machine.update({ where: { id: publisherAuthority.machineId }, data: {
            operationProtocolCapabilities: { sessionInputAdmission: { protocolVersions: [1] } },
            operationProtocolCapabilitiesRevision: 1,
        } });
        const admission = buildTrustedHostSessionInputAdmissionV1("ui");
        const requestMeta = { sentFrom: "ui", happierInputRequestV1: admission.request,
            [SESSION_MESSAGE_PROVENANCE_META_KEY]: admission.provenance };
        const localId = `main-admission-ack-${randomUUID()}`;
        const content = mode === "plain"
            ? { t: "plain" as const, v: { role: "user", content: { type: "text", text: "retained input" }, meta: requestMeta } }
            : { t: "encrypted" as const, c: "protected-request" };
        await expect(enqueuePendingMessage({ actorUserId: owner.id, sessionId: session.id, localId, content }))
            .resolves.toMatchObject({ ok: true });
        const claim = await materializeNextPendingMessage({ actorUserId: owner.id, sessionId: session.id, publisherAuthority });
        expect(claim).toMatchObject({ ok: true, didMaterialize: true, message: { localId } });
        if (!claim.ok || !claim.didMaterialize || !claim.message.inputAdmissionReceipt) throw new Error("Missing admitted claim");
        const finalContent = mode === "plain"
            ? { t: "plain" as const, v: { role: "user", content: { type: "text", text: "retained input" }, meta: {
                ...withSessionInputAuthorityV1(requestMeta, settleSessionInputRequestV1({ request: admission.request,
                    currentSessionPermissionCeiling: "default", inputAdmissionReceipt: claim.message.inputAdmissionReceipt })),
                [SESSION_MESSAGE_PROVENANCE_META_KEY]: settleSessionMessageProvenanceV1({ request: admission.request,
                    requestedProvenance: admission.provenance, inputAdmissionReceipt: claim.message.inputAdmissionReceipt }),
            } } }
            : { t: "encrypted" as const, c: "settled-authority" };
        const settlement = { actorUserId: owner.id, sessionId: session.id, localId, publisherAuthority,
            decision: { kind: "admit" as const, finalContent } };
        if (mode === "plain") {
            // Neither an unadmitted request nor a retained authority envelope
            // without its transcript commitment is an unchanged legacy input.
            expect(await settlePendingInputAdmission({ ...settlement, decision: { kind: "admit", finalContent: content } }))
                .toEqual({ ok: false, error: "conflict" });
            await db.sessionPendingMessage.update({ where: { sessionId_localId: { sessionId: session.id, localId } },
                data: { content: finalContent } });
            expect(await settlePendingInputAdmission(settlement)).toEqual({ ok: false, error: "conflict" });
            expect(await db.sessionMessage.count({ where: { sessionId: session.id, localId } })).toBe(0);
            await db.sessionPendingMessage.update({ where: { sessionId_localId: { sessionId: session.id, localId } },
                data: { content } });
        }
        // The socket boundary loses the reply only after the real database owner commits.
        const socket = createFakeSocket({ timeout: () => ({ emitWithAck: async () => {
            expect(await settlePendingInputAdmission(settlement)).toMatchObject({ ok: true, result: { status: "accepted" } });
            throw Object.assign(new Error("Socket admission ACK was lost after commit"), { code: "socket_ack_timeout" });
        } }) });
        await expect(socket.timeout().emitWithAck("session-pending-admission-settlement-v1", settlement))
            .rejects.toMatchObject({ code: "socket_ack_timeout" });
        expect(await db.sessionPendingMessage.findUnique({ where: { sessionId_localId: { sessionId: session.id, localId } } }))
            .toMatchObject({ status: "queued", deliveryState: "delivering" });
        expect(await db.session.findUnique({ where: { id: session.id }, select: { pendingCount: true } })).toEqual({ pendingCount: 1 });
        expect(await materializeNextPendingMessage({ actorUserId: owner.id, sessionId: session.id, publisherAuthority }))
            .toMatchObject({ ok: true, didMaterialize: true, message: { localId, content: finalContent } });
        expect(await settlePendingInputAdmission(settlement)).toMatchObject({ ok: true, result: { status: "alreadyAccepted", localId } });
        if (mode === "plain") {
            // The settled authority envelope must not replace original request identity.
            expect(await enqueuePendingMessage({ actorUserId: owner.id, sessionId: session.id, localId, content }))
                .toMatchObject({ ok: true });
        }
        const delivery = { actorUserId: owner.id, sessionId: session.id, localId, publisherAuthority };
        const messageKey = { sessionId_localId: { sessionId: session.id, localId } };
        expect(await blockPendingDelivery({ ...delivery, reason: "provider_unavailable_before_acceptance" }))
            .toMatchObject({ ok: true });
        expect(await db.sessionPendingMessage.findUnique({ where: messageKey })).toMatchObject({ deliveryState: "blocked" });
        if (mode === "encrypted") {
            expect(await resolveAcceptedPendingDelivery(delivery)).toMatchObject({ ok: true, didResolve: true, pendingCount: 0 });
            expect(await db.sessionMessage.count({ where: { sessionId: session.id, localId } })).toBe(1);
            return;
        }

        const original = await db.sessionMessage.findUniqueOrThrow({ where: messageKey });
        expect(original.requestEqualityEvidenceV1).not.toBeNull();
        await withAuthenticatedTestApp(sessionPendingRoutes, async app => {
            const response = await app.inject({
                method: "PATCH",
                url: `/v2/sessions/${session.id}/pending/${localId}/action`,
                headers: { "x-test-user-id": owner.id },
                payload: { requestedAction: { v: 1, kind: "send_now" } },
            });
            expect(response.statusCode, response.body).toBe(200);
            expect(response.json()).toMatchObject({ pendingCount: 1, pendingBlockedCount: 0 });
        });
        if (scenario !== "plain") {
            // Older Home action replacement cleared Pending's digest without changing the admitted transcript.
            await db.sessionPendingMessage.update({ where: messageKey,
                data: { requestEqualityEvidenceV1: getActivePrismaRuntime().DbNull } });
        }
        expect(await materializeNextPendingMessage(delivery)).toMatchObject({
            ok: true, didMaterialize: true, didWriteMessage: false,
            message: { localId, id: original.id, seq: original.seq, content: finalContent },
        });
        expect(await settlePendingInputAdmission(settlement)).toMatchObject({ ok: true, result: { status: "alreadyAccepted", localId } });
        if (scenario === "plain without admission provenance") {
            await db.sessionMessage.update({ where: messageKey, data: { inputAdmissionReceipt: getActivePrismaRuntime().DbNull } });
        }
        if (scenario === "plain without equality provenance") {
            await db.sessionMessage.update({ where: messageKey, data: { requestEqualityEvidenceV1: getActivePrismaRuntime().DbNull } });
        }
        const retry = await db.sessionPendingMessage.findUniqueOrThrow({ where: messageKey });
        const turnId = randomUUID();
        const observedAt = Date.now();
        const acceptedDelivery = {
            t: "plain", v: { v: 1, acceptedAtMs: observedAt, delivery: { kind: "newTurn", turnId } },
        } as const satisfies SessionMessageAcceptedDeliveryContentV1;
        expect(await applySessionTurnMutation({ actorUserId: owner.id, authentication, mutation: {
            v: 1, sessionId: session.id, mutationId: randomUUID(), action: "begin", turnId, observedAt,
        } })).toMatchObject({ ok: true });
        const accepted = await resolveAcceptedPendingDelivery({ ...delivery, acceptedDelivery });
        if (scenario === "plain without admission provenance" || scenario === "plain without equality provenance") {
            expect(accepted).toMatchObject({ ok: false, error: "transcript-conflict" });
            expect(await db.sessionPendingMessage.findUniqueOrThrow({ where: messageKey })).toMatchObject({
                deliveryState: "blocked", deliveryBlockedReason: "unknown",
            });
            expect(await db.sessionMessage.findUniqueOrThrow({ where: messageKey })).toMatchObject({
                id: original.id, deliveryResolution: null,
                requestEqualityEvidenceV1: scenario === "plain without equality provenance" ? null : original.requestEqualityEvidenceV1,
            });
            return;
        }
        expect(accepted).toMatchObject({
            ok: true, didResolve: true, didWrite: false, pendingCount: 0,
            message: { localId, id: original.id, seq: original.seq,
                deliveryResolution: { v: 1, kind: "provider_accepted", content: acceptedDelivery } },
        });
        expect(retry.requestEqualityEvidenceV1).toEqual(scenario === "plain" ? original.requestEqualityEvidenceV1 : null);
        expect(await db.sessionPendingMessage.findUnique({ where: messageKey })).toBeNull();
        expect(await db.sessionMessage.findMany({ where: { sessionId: session.id, localId },
            select: { id: true, seq: true, requestEqualityEvidenceV1: true } })).toEqual([{
            id: original.id, seq: original.seq, requestEqualityEvidenceV1: original.requestEqualityEvidenceV1,
        }]);
        const replay = { actorUserId: owner.id, sessionId: session.id, localId, content };
        expect(await enqueuePendingMessage(replay)).toMatchObject({ ok: true, didWrite: false });
        expect(await enqueuePendingMessage({ ...replay, requestedAction: { v: 1, kind: "send_now" } })).toMatchObject({
            ok: false, admissionRejectionCode: "session_input_idempotency_conflict",
        });
    });

    it("delivers a plaintext Send as new with the exact settled predecessor authority", async () => {
        harness.resetEnv({ HAPPIER_FEATURE_ENCRYPTION__STORAGE_POLICY: "optional" });
        const owner = await createAccount("plaintext-resend-owner");
        const session = await createSession(owner.id);
        await db.session.update({ where: { id: session.id }, data: { encryptionMode: "plain" } });
        const publisherAuthority = await createCurrentPendingPublisher({ accountId: owner.id, sessionId: session.id });
        const sender = { actorUserId: owner.id, sessionId: session.id };
        const host = buildTrustedHostSessionInputAdmissionV1("cli");
        const meta = { happierInputRequestV1: host.request, [SESSION_MESSAGE_PROVENANCE_META_KEY]: host.provenance };
        const payload = { role: "user", content: { type: "text", text: "resend this input" } };
        const localId = randomUUID();
        expect(await enqueuePendingMessage({ ...sender, localId, content: { t: "plain", v: { ...payload, meta } } }))
            .toMatchObject({ ok: true });
        const claim = await materializeNextPendingMessage({ ...sender, publisherAuthority });
        if (!claim.ok || !claim.didMaterialize || !claim.message.inputAdmissionReceipt) throw new Error("Missing original claim");
        const inputAdmissionReceipt = claim.message.inputAdmissionReceipt;
        const finalContent = { t: "plain" as const, v: { ...payload, meta: {
            ...withSessionInputAuthorityV1(meta, settleSessionInputRequestV1({ request: host.request,
                currentSessionPermissionCeiling: "default", inputAdmissionReceipt })),
            [SESSION_MESSAGE_PROVENANCE_META_KEY]: settleSessionMessageProvenanceV1({ request: host.request,
                requestedProvenance: host.provenance, inputAdmissionReceipt }),
        } } };
        const settle = (inputId: string, content = finalContent) => settlePendingInputAdmission({
            ...sender, localId: inputId, publisherAuthority, decision: { kind: "admit", finalContent: content },
        });
        expect(await settle(localId)).toMatchObject({ ok: true, result: { status: "accepted", localId } });
        expect(await blockPendingDelivery({ ...sender, localId, publisherAuthority, reason: "delivery_outcome_uncertain" }))
            .toMatchObject({ ok: true });
        const resend = await sendPendingDeliveryAsNew({ ...sender, localId });
        if (!resend.ok) throw new Error(`Send as new refused: ${resend.error}`);
        expect(await materializeNextPendingMessage({ ...sender, publisherAuthority }))
            .toMatchObject({ ok: true, didMaterialize: true, message: { localId: resend.newLocalId, inputAdmissionReceipt } });
        expect(await settle(resend.newLocalId, { ...finalContent, v: { ...finalContent.v, content: { type: "text", text: "changed" } } }))
            .toEqual({ ok: false, error: "conflict" });
        expect(await settle(resend.newLocalId)).toMatchObject({ ok: true, result: { status: "accepted", localId: resend.newLocalId },
            message: { localId: resend.newLocalId, content: finalContent } });
    });

    it('clears the exact parent Run Follow original after its claimed wake is withdrawn', async () => {
        harness.resetEnv({ HAPPIER_FEATURE_ENCRYPTION__STORAGE_POLICY: 'optional', HAPPIER_FEATURE_SESSIONS_FOLLOWING__ENABLED: 'true' });
        const owner = await createAccount('run-withdrawal-owner');
        await db.account.update({ where: { id: owner.id }, data: { encryptionMode: 'plain' } });
        const parent = await createSession(owner.id);
        const publisher = await createCurrentPendingPublisher({ accountId: owner.id, sessionId: parent.id });
        const installationId = `install-${publisher.machineId}`;
        await db.machine.update({ where: { id: publisher.machineId }, data: { installationId,
            metadata: encodePlainMachineStoredContent({}), dataEncryptionKey: decodeBase64(MACHINE_PLAIN_DATA_KEY_MARKER),
            operationProtocolCapabilities: { sessionInputAdmission: { protocolVersions: [1] } }, operationProtocolCapabilitiesRevision: 1 } });
        await db.session.update({ where: { id: parent.id }, data: { encryptionMode: 'plain', runtimeMachineTarget: {
            homeId: await getOrCreateServerIdentityId(), accountId: owner.id, sessionId: parent.id,
            machineId: publisher.machineId, installationId } } });

        const accountId = owner.id;
        const source = { kind: 'execution_run' as const, sessionId: parent.id, runId: randomUUID() };
        const terminalEventId = randomUUID();
        let finished = false;
        // The signed Home resolves the current machine. Only the machine transport is replaced.
        const app = { forwardRpcForUser: async () => ({ ok: true as const, result: {
            sessionId: parent.id, runId: source.runId, status: finished ? 'succeeded' : 'running',
            terminalEventId: finished ? terminalEventId : null,
        } }) };
        const frontier = async () => {
            const result = await readCurrentExecutionRunFollowSource({ app, accountId, ...source, authentication });
            if (!result.ok) throw new Error(`Fixture could not read Run frontier: ${result.code}`);
            return result.value;
        };
        expect(await setOtherSessionFollowSource({ accountId, destinationSessionId: parent.id,
            source, policy: { preset: 'everything' }, authentication, executionRunFrontier: await frontier() })).toMatchObject({ ok: true });
        finished = true;

        const original = { source, terminalEventId };
        const readRoutes = async () => observeRunFollowOccurrenceRoutes({ accountId, request: { v: 1, original },
            authentication, executionRunFrontier: await frontier() });
        const listed = () => listSessionFollowSources({ app, accountId, destinationSessionId: parent.id, source, authentication });
        const routes = await readRoutes();
        if (!routes?.ok || !routes.routes[0]) throw new Error('Expected the current parent Run Follow route');
        const route = routes.routes[0];
        expect(await listed()).toMatchObject({ ok: true, value: { sources: [{ source, hasPendingUpdates: true }] } });

        const localId = deriveSessionFollowInputLocalIdV1({ destinationSessionId: parent.id, original });
        const delivery = { v: 1 as const, original, event: { kind: 'finished' as const }, delivery: 'wake' as const };
        const admission = buildTrustedHostSessionInputAdmissionV1('agent');
        const content = { t: 'plain' as const, v: { role: 'user', content: { type: 'text', text: 'Run result available' }, meta: {
            sentFrom: 'cli', happierInputRequestV1: { ...admission.request, followDeliveryV1: delivery },
            [SESSION_MESSAGE_PROVENANCE_META_KEY]: admission.provenance,
        } } };
        expect(await enqueuePendingMessage({ actorUserId: accountId, sessionId: parent.id, localId, content,
            targetMachineId: publisher.machineId, followSourceApp: app,
            requestedAction: { v: 1, kind: 'enqueue' }, followDeliveryV1: delivery,
            followRelations: [{ relation: 'follower', source, attachedAt: route.attachedAt,
                expectedTerminalEventId: 'expectedTerminalEventId' in route ? route.expectedTerminalEventId : null }] })).toMatchObject({ ok: true });
        expect(await materializeNextPendingMessage({ actorUserId: accountId, sessionId: parent.id, publisherAuthority: publisher }))
            .toMatchObject({ ok: true, didMaterialize: true, message: { localId } });

        const withdrawal = { actorUserId: accountId, sessionId: parent.id, localId, publisherAuthority: publisher,
            decision: { kind: 'reject' as const, code: 'session_input_cancelled' as const } };
        expect(await settlePendingInputAdmission(withdrawal))
            .toMatchObject({ ok: true, result: { status: 'rejected', code: 'session_input_cancelled' }, pendingCount: 0 });
        expect(await settlePendingInputAdmission(withdrawal)).toMatchObject({ ok: true, pendingCount: 0 });
        expect(await db.sessionMessage.count({ where: { sessionId: parent.id, localId } })).toBe(0);
        expect(await listed()).toMatchObject({ ok: true, value: { sources: [{ source, hasPendingUpdates: false }] } });
        expect(await readRoutes()).toMatchObject({ ok: true, routes: [] });
    });

    it.each([true, false])('accounts Run wakes on the receiver person root, not the latest agent lineage (person root: %s)', async hasPerson => {
        harness.resetEnv({ HAPPIER_FEATURE_ENCRYPTION__STORAGE_POLICY: 'optional', HAPPIER_FEATURE_SESSIONS_FOLLOWING__ENABLED: 'true' });
        const owner = await createAccount('run-wake-owner');
        await db.account.update({ where: { id: owner.id }, data: { encryptionMode: 'plain' } });
        const receiver = await createSession(owner.id);
        await db.session.update({ where: { id: receiver.id }, data: { encryptionMode: 'plain' } });
        const publisher = await createCurrentPendingPublisher({ accountId: owner.id, sessionId: receiver.id });
        await db.machine.update({ where: { id: publisher.machineId }, data: { installationId: `install-${publisher.machineId}`,
            metadata: encodePlainMachineStoredContent({}), dataEncryptionKey: decodeBase64(MACHINE_PLAIN_DATA_KEY_MARKER),
            operationProtocolCapabilities: { sessionInputAdmission: { protocolVersions: [1] } }, operationProtocolCapabilitiesRevision: 1 } });
        await db.session.update({ where: { id: receiver.id }, data: { runtimeMachineTarget: {
            homeId: await getOrCreateServerIdentityId(), accountId: owner.id, sessionId: receiver.id,
            machineId: publisher.machineId, installationId: `install-${publisher.machineId}` } } });
        const personId = 'receiver-person-original';
        if (hasPerson) {
            await db.sessionMessage.create({ data: { sessionId: receiver.id, localId: personId, seq: 1,
                messageRole: 'user', content: { t: 'plain', v: { role: 'user', content: { type: 'text', text: 'Please investigate' } } },
                authorAccountId: owner.id, inputAdmissionReceipt: { v: 1, issuer: 'authenticatedAccount', actorAccountId: owner.id, sessionRelationship: 'owner' } } });
        }
        const foreignRootSession = await createSession(owner.id);
        await db.sessionMessage.create({ data: { sessionId: receiver.id, localId: 'later-agent-input', seq: 2, messageRole: 'user',
            content: { t: 'plain', v: { role: 'user', content: { type: 'text', text: 'Agent continuation' } } },
            inputAdmissionReceipt: { v: 1, issuer: 'authenticatedMachine' },
            autonomousExchangeRootSessionId: foreignRootSession.id, autonomousExchangeRootLocalId: 'other-exchange', autonomousExchangeCause: 'agent_session' } });
        await db.session.update({ where: { id: receiver.id }, data: { seq: 2 } });
        const writePerson = async (localId: string) => {
            const seq = (await db.session.findUniqueOrThrow({ where: { id: receiver.id } })).seq + 1;
            await db.sessionMessage.create({ data: { sessionId: receiver.id, seq, localId, messageRole: 'user', authorAccountId: owner.id,
                content: { t: 'plain', v: { role: 'user', content: { type: 'text', text: 'Continue with a new exchange' } } },
                inputAdmissionReceipt: { v: 1, issuer: 'authenticatedAccount', actorAccountId: owner.id, sessionRelationship: 'owner' } } });
            await db.session.update({ where: { id: receiver.id }, data: { seq } });
        };
        const wake = async (step: number, held = false,
            beforeStart?: (settlement: Parameters<typeof settlePendingInputAdmission>[0]) => Promise<{
                rootLocalId: string; start?: false; afterStart?: () => Promise<void> }>,
            deliveryKind: 'wake' | 'next_turn' = 'wake') => {
            // Each wake comes from a distinct stored Run's real terminal frontier.
            const run = await db.automationRun.create({ data: { accountId: owner.id, linkedAccountId: owner.id, originKind: 'direct', automationId: null,
                causeKind: null, causeOccurredAt: null, workflowAcceptedSnapshotEnvelope: '{}', state: 'running', workflowCustodyState: 'pending',
                revision: 1, scheduledAt: new Date(), dueAt: new Date() } });
            const source = { kind: 'workflow_run' as const, runId: run.id };
            expect(await setOtherSessionFollowSource({ accountId: owner.id, destinationSessionId: receiver.id,
                source, policy: { preset: deliveryKind === 'wake' ? 'everything' : 'quiet' }, authentication })).toMatchObject({ ok: true });
            await db.automationRun.update({ where: { id: run.id }, data: { state: 'succeeded', revision: 2 } });
            const original = { source, revision: 2 };
            const routeResult = await observeRunFollowOccurrenceRoutes({ accountId: owner.id, request: { v: 1, original }, authentication });
            if (!routeResult?.ok || !routeResult.routes.length) throw new Error('Missing current Run Follow route');
            const route = routeResult.routes[0]!;
            const localId = deriveSessionFollowInputLocalIdV1({ destinationSessionId: receiver.id, original });
            const delivery = { v: 1 as const, original, event: { kind: 'finished' as const }, delivery: deliveryKind };
            const admission = buildTrustedHostSessionInputAdmissionV1('agent');
            const request = { ...admission.request, followDeliveryV1: delivery };
            const requestMeta = { sentFrom: 'cli', happierInputRequestV1: request,
                [SESSION_MESSAGE_PROVENANCE_META_KEY]: admission.provenance };
            const content = { t: 'plain' as const, v: { role: 'user', content: { type: 'text', text: 'Run result available' }, meta: requestMeta } };
            const enqueue = (inputLocalId: string) => enqueuePendingMessage({ actorUserId: owner.id,
                targetMachineId: publisher.machineId, sessionId: receiver.id, localId: inputLocalId, content, requestedAction: { v: 1, kind: 'enqueue' },
                followDeliveryV1: delivery,
                followRelations: [{ relation: 'follower', source, attachedAt: route.attachedAt,
                    expectedRevision: 'expectedRevision' in route ? route.expectedRevision : 0 }] });
            if (step === 2) {
                expect(await enqueue('custom-run-input-id')).toMatchObject({ ok: false, error: 'invalid-params' });
                expect(await db.sessionPendingMessage.count({ where: { sessionId: receiver.id } })).toBe(0);
            }
            const admitted = await enqueue(localId);
            expect(admitted, JSON.stringify(admitted)).toMatchObject({ ok: true });
            if (held) {
                expect(await materializeNextPendingMessage({ actorUserId: owner.id, sessionId: receiver.id,
                    publisherAuthority: publisher })).toMatchObject({ ok: true, didMaterialize: true,
                    message: { localId, providerAction: 'send' } });
            } else {
                await markPendingProviderDeliveryClaimed({ sessionId: receiver.id, localId });
            }
            const pending = await db.sessionPendingMessage.findUniqueOrThrow({ where: { sessionId_localId: { sessionId: receiver.id, localId } } });
            const receipt = SessionInputAdmissionReceiptV1Schema.parse(pending.inputAdmissionReceipt);
            const finalContent = { ...content, v: { ...content.v, meta: {
                ...withSessionInputAuthorityV1(requestMeta, settleSessionInputRequestV1({ request,
                    currentSessionPermissionCeiling: 'default', inputAdmissionReceipt: receipt })),
                [SESSION_MESSAGE_PROVENANCE_META_KEY]: settleSessionMessageProvenanceV1({ request,
                    requestedProvenance: admission.provenance, inputAdmissionReceipt: receipt }),
            } } };
            const settlement = { actorUserId: owner.id, sessionId: receiver.id, localId, publisherAuthority: publisher,
                decision: { kind: 'admit' as const, finalContent, validation: { autonomousCheckIn: { afterTurns: 2 } } } };
            if (step === 12) {
                // A check-in choice that can't be read holds nothing back.
                expect(await settlePendingInputAdmission({ ...settlement,
                    decision: { ...settlement.decision, validation: undefined } })).toMatchObject({ ok: true,
                    result: { status: 'accepted' } });
                return localId;
            }
            expect(await settlePendingInputAdmission(settlement)).toMatchObject({ ok: true,
                result: held ? { status: 'held', code: 'autonomous_check_in' } : { status: 'accepted' } });
            if (held) return localId;
            if (deliveryKind === 'next_turn') {
                expect(await db.sessionPendingMessage.findUniqueOrThrow({ where: { sessionId_localId: { sessionId: receiver.id, localId } } }))
                    .toMatchObject({ autonomousExchangeRootSessionId: null, autonomousExchangeRootLocalId: null, autonomousExchangeCause: null });
                return localId;
            }
            expect(await settlePendingInputAdmission({ ...settlement,
                decision: { ...settlement.decision, validation: undefined } })).toMatchObject({ ok: true,
                result: { status: 'alreadyAccepted', localId } });
            const rejoined = await beforeStart?.(settlement);
            if (rejoined?.start === false) return localId;
            expect(await db.sessionPendingMessage.findUniqueOrThrow({ where: { sessionId_localId: { sessionId: receiver.id, localId } } }))
                .toMatchObject({ autonomousExchangeRootSessionId: receiver.id,
                    autonomousExchangeRootLocalId: rejoined?.rootLocalId ?? (hasPerson || step >= 5 ? step >= 5 ? 'new-person-root' : personId : localId),
                    autonomousExchangeCause: 'agent_session' });
            const turnId = `native-run-wake-${step}`;
            const lifecycle = createSessionTurnLifecycle({ agentId: 'custom-acp',
                readTurnFacts: () => ({ initiator: 'agent_session', workDepth: 1 }), readStartingInput: () => ({ inputId: localId, turnId }),
                onAcceptedTurnLifecycle: async () => {}, session: { sessionId: receiver.id, enqueueSessionTurnMutation: async mutation => {
                    expect(await applySessionTurnMutation({ actorUserId: owner.id, authentication, mutation })).toMatchObject({ ok: true });
                } } });
            lifecycle.observeRuntimeEvent(AgentSessionRuntimeEventV1Schema.parse({ kind: 'turn-start', sequence: 1,
                sessionId: receiver.id, turnId, startedBy: 'host', emittedAtMs: Date.now() }));
            await lifecycle.drainAcceptedLifecycle();
            await rejoined?.afterStart?.();
            const accepted = { actorUserId: owner.id, sessionId: receiver.id, localId, publisherAuthority: publisher,
                acceptedDelivery: { t: 'plain' as const, v: { v: 1 as const, acceptedAtMs: Date.now(), delivery: { kind: 'newTurn' as const, turnId } } },
                acceptedTurn: { kind: 'newTurn' as const, turnId } };
            const resolved = await resolveAcceptedPendingDelivery(accepted);
            expect(resolved, JSON.stringify(resolved)).toMatchObject({ ok: true, didResolve: true });
            expect(await resolveAcceptedPendingDelivery(accepted)).toMatchObject({ ok: true, didResolve: false });
            lifecycle.observeRuntimeEvent(AgentSessionRuntimeEventV1Schema.parse({ kind: 'turn-complete', sequence: 2,
                sessionId: receiver.id, turnId, emittedAtMs: Date.now() }));
            await lifecycle.drainAcceptedLifecycle();
            return localId;
        };
        const firstId = await wake(2);
        const rootId = hasPerson ? personId : firstId;
        const root = () => db.sessionMessage.findUniqueOrThrow({ where: { sessionId_localId: { sessionId: receiver.id, localId: rootId } } });
        expect((await root()).autonomousExchangeState).toMatchObject({ observedStarts: 1 });
        if (hasPerson) {
            await wake(3);
            expect((await root()).autonomousExchangeState).toMatchObject({ observedStarts: 2 });
            const heldId = await wake(4, true);
            expect(await listPendingMessages({ actorUserId: owner.id, sessionId: receiver.id })).toMatchObject({ ok: true,
                pending: [expect.objectContaining({ localId: heldId, autonomousExchangeRoot: { sessionId: receiver.id, localId: personId } })] });
            const checkIn = await readAutonomousExchangeControl({ actorUserId: owner.id, sessionId: receiver.id, originInputLocalId: personId });
            expect(checkIn).toMatchObject({ ok: true, state: { observedStarts: 2 } });
            if (!checkIn.ok) throw new Error('Receiver person has no check-in control');
            const otherPerson = await createAccount('other-check-in-viewer');
            expect(await readAutonomousExchangeControl({ actorUserId: otherPerson.id, sessionId: receiver.id, originInputLocalId: personId }))
                .toMatchObject({ ok: false, error: 'forbidden' });
            expect(await db.sessionPendingMessage.findUniqueOrThrow({ where: { sessionId_localId: { sessionId: receiver.id, localId: heldId } } }))
                .toMatchObject({ status: 'queued', deliveryState: 'blocked', deliveryBlockedReason: 'autonomous_check_in', providerAction: 'send' });
            await withAuthenticatedTestApp(sessionPendingRoutes, async app => {
                const stopped = await app.inject({ method: 'POST',
                    url: `/v2/sessions/${receiver.id}/exchanges/${personId}`, headers: { 'x-test-user-id': owner.id },
                    payload: { control: 'stop', observedRevision: checkIn.observedRevision } });
                expect(stopped.statusCode).toBe(200);
                expect(stopped.json()).toMatchObject({ state: { stopped: true } });
            });
            expect(await db.sessionPendingMessage.findUniqueOrThrow({ where: { sessionId_localId: { sessionId: receiver.id, localId: heldId } } }))
                .toMatchObject({ status: 'discarded', discardedReason: 'autonomous_exchange_stopped', providerAction: 'send' });
            expect(await materializeNextPendingMessage({ actorUserId: owner.id, sessionId: receiver.id,
                publisherAuthority: publisher })).toMatchObject({ ok: true, didMaterialize: false });
        }
        await writePerson('new-person-root');
        await wake(5);
        expect((await db.sessionMessage.findUniqueOrThrow({ where: { sessionId_localId: { sessionId: receiver.id, localId: 'new-person-root' } } }))
            .autonomousExchangeState).toMatchObject({ observedStarts: 1 });
        expect((await root()).autonomousExchangeState).toMatchObject({ observedStarts: hasPerson ? 2 : 1 });
        await wake(6, false, async settlement => {
            await writePerson('materialized-person-root');
            expect(await settlePendingInputAdmission(settlement)).toMatchObject({ ok: true });
            return { rootLocalId: 'materialized-person-root' };
        });
        expect((await db.sessionMessage.findUniqueOrThrow({ where: { sessionId_localId: { sessionId: receiver.id, localId: 'materialized-person-root' } } }))
            .autonomousExchangeState).toMatchObject({ observedStarts: 1 });
        expect((await db.sessionMessage.findUniqueOrThrow({ where: { sessionId_localId: { sessionId: receiver.id, localId: 'new-person-root' } } }))
            .autonomousExchangeState).toMatchObject({ observedStarts: 1 });
        await wake(7, false, async settlement => {
            const checkIn = await readAutonomousExchangeControl({ actorUserId: owner.id, sessionId: receiver.id, originInputLocalId: 'materialized-person-root' });
            if (!checkIn.ok) throw new Error('Missing receiver control');
            expect(await controlAutonomousExchange({ actorUserId: owner.id, sessionId: receiver.id, originInputLocalId: 'materialized-person-root',
                request: { control: 'stop', observedRevision: checkIn.observedRevision } })).toMatchObject({ ok: true });
            expect(await settlePendingInputAdmission({ ...settlement,
                decision: { ...settlement.decision, validation: undefined } })).toMatchObject({ ok: true,
                result: { status: 'rejected', code: 'session_input_cancelled' } });
            return { rootLocalId: 'materialized-person-root', start: false };
        });
        expect((await db.sessionMessage.findUniqueOrThrow({ where: { sessionId_localId: { sessionId: receiver.id, localId: 'materialized-person-root' } } }))
            .autonomousExchangeState).toMatchObject({ observedStarts: 1, stopped: true });
        await writePerson('committed-person-root');
        await wake(8, false, async settlement => {
            // Retained materialized-only custody is the existing committed-input
            // recovery boundary, without fabricating native acceptance evidence.
            await db.sessionPendingMessage.delete({ where: { sessionId_localId: { sessionId: receiver.id, localId: settlement.localId } } });
            await db.session.update({ where: { id: receiver.id }, data: { pendingCount: { decrement: 1 }, pendingVersion: { increment: 1 } } });
            await writePerson('committed-rejoin-person-root');
            expect(await settlePendingInputAdmission(settlement)).toMatchObject({ ok: true, result: { status: 'alreadyAccepted' } });
            expect(await settlePendingInputAdmission({ ...settlement,
                decision: { ...settlement.decision, validation: undefined } })).toMatchObject({ ok: true, result: { status: 'alreadyAccepted' } });
            expect(await db.sessionMessage.findUniqueOrThrow({ where: { sessionId_localId: { sessionId: receiver.id, localId: settlement.localId } } }))
                .toMatchObject({ autonomousExchangeRootSessionId: receiver.id, autonomousExchangeRootLocalId: 'committed-rejoin-person-root' });
            const control = await readAutonomousExchangeControl({ actorUserId: owner.id, sessionId: receiver.id, originInputLocalId: 'committed-rejoin-person-root' });
            if (!control.ok) throw new Error('Missing committed receiver control');
            expect(await controlAutonomousExchange({ actorUserId: owner.id, sessionId: receiver.id, originInputLocalId: 'committed-rejoin-person-root',
                request: { control: 'stop', observedRevision: control.observedRevision } })).toMatchObject({ ok: true });
            expect(await settlePendingInputAdmission({ ...settlement,
                decision: { ...settlement.decision, validation: undefined } })).toMatchObject({ ok: true,
                result: { status: 'rejected', code: 'session_input_cancelled' } });
            return { rootLocalId: 'committed-rejoin-person-root', start: false };
        });
        expect((await db.sessionMessage.findUniqueOrThrow({ where: { sessionId_localId: { sessionId: receiver.id, localId: 'materialized-person-root' } } }))
            .autonomousExchangeState).toMatchObject({ observedStarts: 1, stopped: true });
        expect((await db.sessionMessage.findUniqueOrThrow({ where: { sessionId_localId: { sessionId: receiver.id, localId: 'committed-rejoin-person-root' } } }))
            .autonomousExchangeState).toMatchObject({ observedStarts: 0, stopped: true });
        await writePerson('started-person-root');
        await wake(10, false, async settlement => ({ rootLocalId: 'started-person-root', afterStart: async () => {
            await writePerson('post-start-person-root');
            expect(await settlePendingInputAdmission(settlement)).toMatchObject({ ok: true, result: { status: 'alreadyAccepted' } });
        } }));
        expect((await db.sessionMessage.findUniqueOrThrow({ where: { sessionId_localId: { sessionId: receiver.id, localId: 'started-person-root' } } }))
            .autonomousExchangeState).toMatchObject({ observedStarts: 1 });
        expect((await db.sessionMessage.findUniqueOrThrow({ where: { sessionId_localId: { sessionId: receiver.id, localId: 'post-start-person-root' } } }))
            .autonomousExchangeState).toBeNull();
        await wake(11, false, undefined, 'next_turn');
        expect((await db.sessionMessage.findUniqueOrThrow({ where: { sessionId_localId: { sessionId: receiver.id, localId: 'started-person-root' } } }))
            .autonomousExchangeState).toMatchObject({ observedStarts: 1 });
        await wake(12);
    });

    it('keeps C2 counted starts unchanged through actual Channels PR send, receiver reconciliation and native begin', async () => {
        harness.resetEnv({ HAPPIER_FEATURE_ENCRYPTION__STORAGE_POLICY: 'optional' });
        const owner = await db.account.create({ data: { ...createSignedAccountContentBinding(), encryptionMode: 'plain' }, select: { id: true } });
        const session = await createSession(owner.id);
        await db.session.update({ where: { id: session.id }, data: { encryptionMode: 'plain', seq: 1 } });
        const rootLocalId = `person-${randomUUID()}`;
        const rootTurnId = `person-turn-${randomUUID()}`;
        await db.sessionTurn.create({ data: { sessionId: session.id, turnId: rootTurnId, status: 'completed', startedAt: 1n, updatedAt: 2n } });
        await db.sessionMessage.create({ data: { sessionId: session.id, localId: rootLocalId, seq: 1, messageRole: 'user',
            content: { t: 'plain', v: { role: 'user', content: { type: 'text', text: 'Original person request' } } },
            inputAdmissionReceipt: { v: 1, issuer: 'authenticatedAccount', actorAccountId: owner.id, sessionRelationship: 'owner' },
            autonomousExchangeState: { v: 1, observedStarts: 2, pauseAtStarts: 5, stopped: false, afterTurns: 5 },
            acceptedTurnId: rootTurnId, acceptedTurnKind: 'newTurn', turnStartWitnessId: rootTurnId,
        } });
        const readRoot = () => db.sessionMessage.findUniqueOrThrow({ where: { sessionId_localId: {
            sessionId: session.id, localId: rootLocalId } } });
        const serverSocket = createAuthenticatedFakeSocket({ id: randomUUID(), nsp: { server: createSocketRoomDiscoveryHarness(async () => []) } });
        const publisher = await createCurrentPendingPublisher({ accountId: owner.id, sessionId: session.id, socket: serverSocket });
        await db.machine.update({ where: { id: publisher.machineId }, data: { installationId: `install-${publisher.machineId}`,
            metadata: encodePlainMachineStoredContent({}), dataEncryptionKey: decodeBase64(MACHINE_PLAIN_DATA_KEY_MARKER),
            operationProtocolCapabilities: { sessionInputAdmission: { protocolVersions: [1] } }, operationProtocolCapabilitiesRevision: 1 } });
        const binding = { accountId: owner.id, sessionId: session.id, machineId: publisher.machineId };
        sessionUpdateHandler(owner.id, serverSocket as unknown as Parameters<typeof sessionUpdateHandler>[1], {
            connectionType: 'session-scoped', socket: serverSocket, userId: owner.id, sessionId: session.id,
        } as unknown as Parameters<typeof sessionUpdateHandler>[2], { presence: publisher.presence, binding });
        const fixture = await createCliChannelsJourney({ sessionId: session.id, machineId: publisher.machineId,
            settingsRecordStore: {
                supports: model => model.scope === 'account',
                async read() {
                    const account = await db.account.findUniqueOrThrow({ where: { id: owner.id }, select: { settings: true } });
                    if (account.settings !== null) throw new Error('Expected absent Account settings');
                    return null;
                },
                async update() { throw new Error('This counter regression must not edit Account settings'); },
            },
            // Authenticated Machine transport is the process boundary. Pending,
            // receiver settlement, native Turn admission and C2 storage stay real.
            machineAdmissionTransport: async request => {
                if (request.v !== 1) throw new Error('Expected main Session input');
                return await enqueuePendingMessageByAuthenticatedMachine({ accountId: owner.id,
                    sourceMachineId: publisher.machineId, targetMachineId: publisher.machineId,
                    sessionId: request.sessionId, localId: request.localId, content: request.content,
                    requestedAction: request.requestedAction });
            } });
        let runtime: ApiSessionClient | undefined;
        try {
            const storedSession = fixture.sessions.get(session.id);
            if (!storedSession?.ownerMetadata) throw new Error('Expected the creator-produced plain Session metadata');
            await db.session.update({ where: { id: session.id }, data: { metadata: storedSession.metadata,
                metadataLayoutVersion: storedSession.metadataLayoutVersion, ownerMetadata: JSON.stringify(storedSession.ownerMetadata) } });
            expect(await publisher.presence.checkCurrentPublisher({ socket: serverSocket })).toBe(true);
            const row = await fixture.state.get('binding-1');
            if (!row) throw new Error('Expected current Channels binding');
            const payload = row.value.payload as Record<string, unknown>;
            const target = payload.target as Record<string, unknown>;
            const endpoint = { kind: 'githubPullRequest', audience: 'shared', id: 'github:repo:77:issue:5', parentId: '77',
                pullRequest: { repository: 'acme/widgets', number: 5 } };
            await fixture.state.put({ ...row.value, payload: { ...payload, endpoint,
                target: { ...target, pullRequestLink: endpoint.pullRequest,
                    pullRequestWatch: { policy: { mode: 'address', stopWhenMerged: true, archiveAfterMerge: false } } },
            } }, { expectedRevision: row.revision });
            await fixture.poll();
            const now = Date.now();
            const observed = ConversationObservationV1Schema.parse({ v: 1, occurrenceId: 'external-pr-c2', occurredAt: now,
                transport: { kind: 'poll' }, endpoint, scopedTriggerKind: 'prComment',
                actor: { principalId: 'sender-1', label: 'Repository writer', kind: 'human', isIntegrationSelf: false, repositoryWriteAccess: true },
                pullRequestUpdate: { head: { sha: 'native-pr-head', ref: 'feature/c2-regression' },
                    event: { kind: 'comment', id: 'external-pr-c2-comment', revision: '1', occurredAt: now,
                        author: { principalId: 'sender-1', kind: 'person' }, body: 'Please inspect this PR change' } },
                message: { id: 'external-pr-c2-comment', text: 'Please inspect this PR change', revision: '1', providerTimestamp: now,
                    addressingEvidence: 'none', contentProvenance: 'original' } });
            fixture.pending.push(observed);
            await fixture.poll();
            expect(fixture.admissions, JSON.stringify({ diagnostics: fixture.diagnostics,
                obligations: [...fixture.state.rows.values()].filter(value => value.value['record-kind'] === 'ingress-obligation')
                    .map(value => value.value.payload) })).toHaveLength(1);
            const localId = fixture.admissions[0]!.localId;
            expect((await readRoot()).autonomousExchangeState).toMatchObject({ observedStarts: 2 });

            expect(await publisher.presence.checkCurrentPublisher({ socket: serverSocket })).toBe(true);
            const receiverPackets: Array<{ event: string; request: unknown; response: unknown }> = [];
            const socket = createApiSessionSocketStub({ connected: true, emitWithAck: async (event, input) => {
                let response: unknown;
                try { await getSocketHandler(serverSocket, event)(input, (value: unknown) => { response = value; }); }
                catch (error) { receiverPackets.push({ event, request: input, response: String(error) }); throw error; }
                receiverPackets.push({ event, request: input, response });
                return response;
            } });
            const userSocket = createApiSessionSocketStub({ connected: true });
            vi.stubGlobal('fetch', async () => Response.json(FeaturesResponseSchema.parse({ features: {}, capabilities: {
                encryption: { storagePolicy: 'optional', allowAccountOptOut: true, defaultAccountMode: 'plain' },
                session: { pendingInput: { protocolVersion: 5 }, runtimeActivity: { protocolVersion: 2 }, publisherAuthority: { protocolVersion: 1 } },
            } })));
            runtime = new ApiSessionClient('journey-token', createPlainSessionFixture({ id: session.id,
                pendingCount: 1, pendingVersion: 1, metadata: createTestMetadata({ machineId: publisher.machineId, permissionMode: 'read-only' }),
            }), { localMachineId: publisher.machineId, durableMutationDeliveryInitiallyActive: false,
                metadataAuthority: { kind: 'owner', credentials: { token: 'journey-token', encryption: null } },
                transport: { serverId: 'server-1', serverUrl: 'https://channels-home.example.test',
                    createAccountUpdatesSocket: () => userSocket,
                    createSessionSocketTransport: () => ({ socket, transport: createSocketTransportAdapter(socket) }),
                } });
            runtime.onUserMessage(() => true);
            await new Promise<void>(resolve => runtime!.once('session-sync-server-contract', resolve));
            // The runner publishes acceptances through its ordered outbox once it owns the Session.
            await runtime.activateDurableMutationDelivery();
            const phases: string[] = [];
            const materialized = await runtime.materializeNextPendingMessageSafely({ onDiagnosticPhase: phase => { phases.push(phase); } });
            expect(materialized, JSON.stringify({ phases, receiverPackets })).toMatchObject({ type: 'materialized', localId });
            const settled = await db.sessionPendingMessage.findUniqueOrThrow({ where: { sessionId_localId: { sessionId: session.id, localId } } });
            expect(settled).toMatchObject({ autonomousExchangeRootSessionId: null, autonomousExchangeRootLocalId: null, autonomousExchangeCause: null });
            if (settled.content === null || typeof settled.content !== 'object' || Array.isArray(settled.content)
                || settled.content.t !== 'plain') throw new Error('Expected the plain Account receiver to retain plain content');
            const acceptedInput = UserMessageSchema.parse(settled.content.v);
            const authority = readSessionInputAuthority(acceptedInput.meta, 'stored');
            expect(authority).toMatchObject({ producer: 'pluginSession', caller: { kind: 'plugin', pluginId: 'happier.channels' },
                sourceAuthority: { mediatorPluginId: 'happier.channels', sourceRef: 'channels:binding:binding-1' } });
            expect(authority).not.toHaveProperty('sourceSession');
            const turnId = `pr-turn-${randomUUID()}`;
            const native = createSessionTurnLifecycle({ agentId: 'custom-acp',
                readStartingInput: () => ({ inputId: localId, turnId }),
                onAcceptedTurnLifecycle: async () => {}, session: { sessionId: session.id,
                    enqueueSessionTurnMutation: async mutation => {
                        expect(await applySessionTurnMutation({ actorUserId: owner.id, authentication, mutation }))
                            .toMatchObject({ ok: true, didApply: true });
                    } } });
            native.observeRuntimeEvent(AgentSessionRuntimeEventV1Schema.parse({ kind: 'turn-start', sequence: 1,
                sessionId: session.id, turnId, startedBy: 'host', emittedAtMs: Date.now() }));
            await native.drainAcceptedLifecycle();
            await runtime.observeProviderInputSettlement({ kind: 'accepted', localId, userMessageSeq: null,
                providerDeliveryKind: 'newTurn', providerTurnId: turnId, acceptedAtMs: Date.now() });
            expect(await db.sessionMessage.findUniqueOrThrow({ where: { sessionId_localId: { sessionId: session.id, localId } } }))
                .toMatchObject({ acceptedTurnId: turnId, turnStartWitnessId: turnId, acceptedTurnCounted: false,
                    autonomousExchangeRootSessionId: null, autonomousExchangeRootLocalId: null, autonomousExchangeCause: null });
            expect((await readRoot()).autonomousExchangeState).toMatchObject({ observedStarts: 2, afterTurns: 5 });
            fixture.pending.push(observed);
            await fixture.poll();
            expect(fixture.admissions).toHaveLength(1);
            expect((await readRoot()).autonomousExchangeState).toMatchObject({ observedStarts: 2 });
        } finally { await runtime?.close(); await fixture.dispose(); }
    });

    // A choice the receiver's computer can't read never holds a message; the exchange then counts to the setting's default.
    it.each([['everything', 'read'], ['important', 'read'], ['everything', 'unreadable']] as const)(
        'checks in after five native starts in a mutual %s Follow exchange (receiver choice %s)', async (preset, choice) => {
        harness.resetEnv({ HAPPIER_FEATURE_ENCRYPTION__STORAGE_POLICY: 'optional', HAPPIER_FEATURE_SESSIONS_FOLLOWING__ENABLED: 'true' });
        const owner = await createAccount('follow-exchange');
        const a = await createSession(owner.id);
        const b = await createSession(owner.id);
        const actor = { actorUserId: owner.id, authentication };
        const defaultCheckIn = { afterTurns: 5 };
        const register = async (session: typeof a) => {
            await db.session.update({ where: { id: session.id }, data: { metadata: '{}' } });
            const publisherAuthority = await createCurrentPendingPublisher({ accountId: owner.id, sessionId: session.id });
            await db.machine.update({ where: { id: publisherAuthority.machineId }, data: {
                installationId: `install-${publisherAuthority.machineId}`,
                operationProtocolCapabilities: { sessionInputAdmission: { protocolVersions: [1] } },
                operationProtocolCapabilitiesRevision: 1,
            } });
            return { sessionId: session.id, publisherAuthority };
        };
        const first = await register(a);
        const second = await register(b);
        const follow = async (source: typeof first, receiver: typeof first) => {
            expect(await setSessionFollowSource({ accountId: owner.id, authentication,
                sourceSessionId: source.sessionId, destinationSessionId: receiver.sessionId, policy: { preset } }))
                .toMatchObject({ ok: true });
        };
        await follow(first, second);
        const complete = async (receiver: typeof first, turnId: string) => {
            await db.sessionTurn.update({ where: { sessionId_turnId: { sessionId: receiver.sessionId, turnId } },
                data: { status: 'completed', terminalAt: BigInt(Date.now()) } });
            await db.session.update({ where: { id: receiver.sessionId }, data: { latestTurnStatus: 'completed' } });
        };
        const accept = async (receiver: typeof first, localId: string, kind: 'newTurn' | 'followUp', finish = true, representedLocalId?: string) => {
            const turnId = randomUUID();
            const observedAt = Date.now();
            expect(await applySessionTurnMutation({ ...actor, mutation: { v: 1, action: 'begin', turnId,
                sessionId: receiver.sessionId, mutationId: randomUUID(), observedAt, startingInputId: localId } }))
                .toMatchObject({ ok: true, didApply: true });
            if (finish) {
                if (representedLocalId) {
                    // The host ACKs represented context first, with the primary
                    // input's delivery identity but without its start witness.
                    expect(await resolveAcceptedPendingDelivery({ ...actor, ...receiver, localId: representedLocalId,
                        acceptedTurn: { kind, turnId } })).toMatchObject({ ok: true, didResolve: true });
                }
                expect(await resolveAcceptedPendingDelivery({ ...actor, ...receiver, localId,
                    acceptedTurn: { kind, turnId } })).toMatchObject({ ok: true, didResolve: true });
                if (preset === 'everything') await complete(receiver, turnId);
            }
            return turnId;
        };
        const settle = async (receiver: typeof first, localId: string, representedLocalId?: string) => {
            expect(await materializeNextPendingMessage({ ...actor, ...receiver, deliveryState: 'provider',
                ...(representedLocalId ? { retainedContext: { localIds: [representedLocalId] } } : {}),
                deliveryTiming: 'after_foreground_ready', foregroundState: 'ready' }))
                .toMatchObject({ ok: true, didMaterialize: true, message: { localId } });
            return settlePendingInputAdmission({ ...actor, ...receiver, localId,
                decision: { kind: 'admit', finalContent: { t: 'encrypted', c: 'admitted-input' },
                    // Actual Follow requests send a protected Follow receipt, without direct-send sourceSession validation.
                    ...(choice === 'read' ? { validation: { autonomousCheckIn: defaultCheckIn } } : {}) } });
        };
        const person = async (receiver: typeof first, finish = true) => {
            const localId = randomUUID();
            expect(await enqueuePendingMessage({ actorUserId: owner.id, ...receiver, localId,
                content: { t: 'encrypted', c: 'person-input' }, targetMachineId: receiver.publisherAuthority.machineId }))
                .toMatchObject({ ok: true });
            expect(await settle(receiver, localId)).toMatchObject({ ok: true, result: { status: 'accepted' } });
            return { localId, turnId: await accept(receiver, localId, 'newTurn', finish) };
        };
        const delivery = async (source: typeof first, receiver: typeof first, turnId: string,
            sourceMessage?: { localId: string; seq: number }, whileBusy?: () => Promise<void>, representedLocalId?: string) => {
            const sourceSessionId = source.sessionId;
            const requestId = randomUUID();
            const agentStateVersion = preset === 'important' ? (await db.session.update({ where: { id: sourceSessionId },
                data: { agentStateVersion: { increment: 1 } }, select: { agentStateVersion: true } })).agentStateVersion : 0;
            const followDeliveryV1 = sourceMessage
                ? { v: 1 as const, delivery: 'wake' as const, original: { sourceSessionId, sourceMessage },
                    event: { kind: 'person_wrote' as const } }
                : preset === 'everything'
                ? { v: 1 as const, delivery: 'wake' as const, original: { sourceSessionId, sourceTurn: { id: turnId, status: 'completed' as const } },
                    event: { kind: 'finished' as const } }
                : { v: 1 as const, delivery: 'wake' as const, original: { sourceSessionId, sourceRequests: {
                    agentStateVersion, requests: [{ requestId, createdAt: 1, turnId }] } },
                    requestEvents: [{ requestId, event: { kind: 'needs_you' as const, type: 'decision' as const } }] };
            const localId = deriveSessionFollowInputLocalIdV1({ destinationSessionId: receiver.sessionId, original: followDeliveryV1.original });
            expect(await enqueuePendingMessage({ actorUserId: owner.id, ...receiver, localId,
                targetMachineId: receiver.publisherAuthority.machineId, content: { t: 'encrypted', c: 'follow-input' },
                requestedAction: { v: 1, kind: 'enqueue' }, followDeliveryV1, followRelations: [{ relation: 'follower' }] })).toMatchObject({ ok: true });
            if (whileBusy) {
                expect(await materializeNextPendingMessage({ ...actor, ...receiver, deliveryState: 'provider',
                    deliveryTiming: 'after_foreground_ready', foregroundState: 'active_unsteerable' }))
                    .toMatchObject({ ok: true, didMaterialize: false, deferredReason: 'waiting_for_foreground_turn' });
                expect(await listPendingMessages({ actorUserId: owner.id, sessionId: receiver.sessionId })).toMatchObject({
                    pending: expect.arrayContaining([expect.objectContaining({ localId, deliveryStatus: { status: 'queued' } })]),
                });
                await whileBusy();
            }
            if (representedLocalId) {
                expect(await settle(receiver, representedLocalId)).toMatchObject({ ok: true, result: { status: 'accepted' } });
            }
            return { localId, result: await settle(receiver, localId, representedLocalId) };
        };
        const enqueueRepresentedFollow = async (source: typeof first, receiver: typeof first) => {
            const { seq } = await db.session.update({ where: { id: source.sessionId },
                data: { seq: { increment: 1 } }, select: { seq: true } });
            const sourceMessage = { localId: randomUUID(), seq };
            await db.sessionMessage.create({ data: { sessionId: source.sessionId, ...sourceMessage,
                messageRole: 'agent', content: { t: 'encrypted', c: 'ordinary-transcript-message' } } });
            const original = { sourceSessionId: source.sessionId, sourceMessage };
            const localId = deriveSessionFollowInputLocalIdV1({ destinationSessionId: receiver.sessionId, original });
            expect(await enqueuePendingMessage({ actorUserId: owner.id, ...receiver, localId,
                targetMachineId: receiver.publisherAuthority.machineId, content: { t: 'encrypted', c: 'follow-context' },
                requestedAction: { v: 1, kind: 'enqueue' }, followRelations: [{ relation: 'follower' }],
                followDeliveryV1: { v: 1, delivery: 'next_turn', original, event: { kind: 'message' } } })).toMatchObject({ ok: true });
            return localId;
        };
        const count = (root: typeof first, originInputLocalId: string) =>
            readAutonomousExchangeControl({ actorUserId: owner.id, sessionId: root.sessionId, originInputLocalId });

        // A one-way route admits independent person-started updates even after five deliveries.
        for (let i = 0; i < 6; i++) {
            const start = await person(first);
            const sent = await delivery(first, second, start.turnId);
            expect(sent.result).toMatchObject({ ok: true, result: { status: 'accepted' } });
            await accept(second, sent.localId, 'newTurn');
        }
        // A finished Run, or a Workflow step that continues this Session (a role's "When a turn ends" prompt),
        // starts the source's next turn without an accepted input. That turn stays in the exchange of the
        // source's latest input, so its update is delivered and counted there.
        for (const initiator of ['host', 'workflow']) {
            const latest = await person(first);
            const turnId = randomUUID();
            await db.sessionTurn.create({ data: { sessionId: first.sessionId, turnId, initiator,
                status: 'completed', startedAt: 1n, updatedAt: 2n, terminalAt: 2n } });
            const update = await delivery(first, second, turnId);
            expect(update.result, initiator).toMatchObject({ ok: true, result: { status: 'accepted' } });
            await accept(second, update.localId, 'newTurn');
            expect(await count(first, latest.localId)).toMatchObject({ ok: true, state: { observedStarts: 1 } });
        }
        // A Session whose Agent could not start accepted no input. The notice about that refused
        // start belongs to the receiver's exchange instead of blocking its queue.
        const unstarted = await register(await createSession(owner.id));
        await follow(unstarted, second);
        const refusedTurnId = randomUUID();
        await db.sessionTurn.create({ data: { sessionId: unstarted.sessionId, turnId: refusedTurnId, initiator: 'host',
            status: 'completed', startedAt: 1n, updatedAt: 2n, terminalAt: 2n } });
        const refusedStart = await delivery(unstarted, second, refusedTurnId);
        expect(refusedStart.result).toMatchObject({ ok: true, result: { status: 'accepted' } });
        await accept(second, refusedStart.localId, 'newTurn');
        // A colleague steers a worker of this owner. Their message is no input of the owner's Account, so the
        // update joins the receiver's own exchange, like an update from a colleague's Session.
        const worker = await register(await createSession(owner.id));
        await follow(worker, second);
        const colleague = await createAccount('follow-exchange-colleague');
        await shareSession({ sessionId: worker.sessionId, ownerId: owner.id, participantId: colleague.id, accessLevel: 'edit' });
        const colleagueLocalId = randomUUID();
        expect(await enqueuePendingMessage({ actorUserId: colleague.id, sessionId: worker.sessionId, localId: colleagueLocalId,
            content: { t: 'encrypted', c: 'colleague-input' }, targetMachineId: worker.publisherAuthority.machineId }))
            .toMatchObject({ ok: true });
        expect(await settle(worker, colleagueLocalId)).toMatchObject({ ok: true, result: { status: 'accepted' } });
        const steeredTurnId = await accept(worker, colleagueLocalId, 'newTurn');
        const steered = await delivery(worker, second, steeredTurnId);
        expect(steered.result).toMatchObject({ ok: true, result: { status: 'accepted' } });
        // The turn it starts is treated as the colleague's, never as the owner's own request in the receiver's full mode.
        const readReceipt = async (localId: string, sessionId = second.sessionId) => (await db.sessionMessage.findUniqueOrThrow({
            where: { sessionId_localId: { sessionId, localId } } })).inputAdmissionReceipt;
        expect(await readReceipt(steered.localId)).toMatchObject({ followSetByAnotherPerson: true });
        expect(await readReceipt(refusedStart.localId)).not.toHaveProperty('followSetByAnotherPerson');
        const reportTurnId = await accept(second, steered.localId, 'newTurn');
        // The receiver's own report about that turn, one Session further, is still the colleague's work.
        const lead = await register(await createSession(owner.id));
        await follow(second, lead);
        const secondReport = await delivery(second, lead, reportTurnId);
        expect(secondReport.result).toMatchObject({ ok: true, result: { status: 'accepted' } });
        expect(await readReceipt(secondReport.localId, lead.sessionId)).toMatchObject({ followSetByAnotherPerson: true });
        await accept(lead, secondReport.localId, 'newTurn');
        // Work a colleague asked for may message the Sessions its own Session leads; that message arrives too.
        // The owner writes first, so the check-in of the turns above doesn't hold it.
        await person(second);
        const directLocalId = `colleague-direct-${randomUUID()}`;
        expect(await enqueuePendingMessageByAuthenticatedMachine({ accountId: owner.id, sessionId: second.sessionId, localId: directLocalId,
            sourceMachineId: worker.publisherAuthority.machineId, targetMachineId: second.publisherAuthority.machineId,
            content: { t: 'encrypted', c: 'agent-request' }, requestedAction: { v: 1, kind: 'enqueue' },
            requestEqualityEvidenceV1: { kind: 'e2eeTag', tag: 'C'.repeat(43) } })).toMatchObject({ status: 'accepted' });
        await markPendingProviderDeliveryClaimed({ sessionId: second.sessionId, localId: directLocalId });
        expect(await settlePendingInputAdmission({ ...actor, ...second, localId: directLocalId, decision: { kind: 'admit',
            finalContent: { t: 'encrypted', c: 'agent-final' }, validation: { autonomousCheckIn: { afterTurns: 5 },
                sourceSession: { sourceSessionId: worker.sessionId, sourceTurnId: steeredTurnId, via: 'action' } } } }))
            .toMatchObject({ ok: true, result: { status: 'accepted' } });
        const directTurnId = await accept(second, directLocalId, 'newTurn');
        const directReport = await delivery(second, lead, directTurnId);
        expect(directReport.result).toMatchObject({ ok: true, result: { status: 'accepted' } });
        expect(await readReceipt(directReport.localId, lead.sessionId)).toMatchObject({ followSetByAnotherPerson: true });
        // The owner writing into the same turn doesn't make what the colleague asked the owner's request.
        await db.sessionMessage.create({ data: { sessionId: worker.sessionId, seq: 1_000, localId: 'owner-steers', messageRole: 'user',
            content: { t: 'encrypted', c: 'owner-input' }, acceptedTurnId: steeredTurnId, acceptedTurnKind: 'followUp',
            inputAdmissionReceipt: { v: 1, issuer: 'authenticatedAccount', actorAccountId: owner.id, sessionRelationship: 'owner' } } });
        const third = await register(await createSession(owner.id));
        await follow(worker, third);
        const mixed = await delivery(worker, third, steeredTurnId);
        expect(mixed.result).toMatchObject({ ok: true, result: { status: 'accepted' } });
        expect(await readReceipt(mixed.localId, third.sessionId)).toMatchObject({ followSetByAnotherPerson: true });
        await follow(second, first);
        const prior = await person(first);
        const priorFollow = await delivery(first, second, prior.turnId);
        expect(priorFollow.result).toMatchObject({ ok: true, result: { status: 'accepted' } });
        await accept(second, priorFollow.localId, 'newTurn');

        const intervention = await person(second, preset !== 'everything');
        const initiatingMessage = await db.sessionMessage.findUniqueOrThrow({
            where: { sessionId_localId: { sessionId: second.sessionId, localId: intervention.localId } },
            select: { seq: true },
        });
        let source = second;
        let receiver = first;
        let turnId = intervention.turnId;
        const observed: unknown[] = [];
        for (let i = 0; i < 5; i++) {
            if (i === 1 && preset === 'everything') {
                // The live receiver had an earlier terminal Turn without the
                // first wake's acceptance, followed by the witnessed Turn.
                const earlierTurnId = randomUUID();
                await db.sessionTurn.create({ data: { sessionId: source.sessionId, turnId: earlierTurnId,
                    status: 'completed', startedAt: 1n, updatedAt: 2n, terminalAt: 2n } });
                const earlier = await delivery(source, receiver, earlierTurnId);
                expect(earlier.result).toMatchObject({ ok: true, result: {
                    status: 'held', code: 'session_input_target_unavailable',
                    failureCause: { phase: 'session.input.follow_source_turn_root' },
                } });
            }
            const representedLocalId = preset === 'everything' && i > 0
                ? await enqueueRepresentedFollow(source, receiver) : undefined;
            const sent = await delivery(source, receiver, turnId,
                i === 0 && preset === 'everything' ? { localId: intervention.localId, seq: initiatingMessage.seq } : undefined,
                i === 1 && preset === 'everything' ? () => complete(second, intervention.turnId) : undefined, representedLocalId);
            expect(sent.result, `Follow hop ${i + 1}`).toMatchObject({ ok: true, result: { status: 'accepted' } });
            turnId = await accept(receiver, sent.localId, i === 1 ? 'followUp' : 'newTurn', true, representedLocalId);
            if (i === 0 && preset === 'everything') {
                // Source acceptance can settle after its message-backed wake.
                expect(await resolveAcceptedPendingDelivery({ ...actor, ...second, localId: intervention.localId,
                    acceptedTurn: { kind: 'newTurn', turnId: intervention.turnId } })).toMatchObject({ ok: true, didResolve: true });
            }
            const progress = await count(second, intervention.localId);
            observed.push(progress.ok ? progress.state.observedStarts : progress.error);
            [source, receiver] = [receiver, source];
        }
        const paused = await delivery(source, receiver, turnId);
        expect({ observed, pause: paused.result }).toMatchObject({ observed: [1, 2, 3, 4, 5],
            pause: { ok: true, result: { status: 'held', code: 'autonomous_check_in' } } });
        expect(await listPendingMessages({ actorUserId: owner.id, sessionId: receiver.sessionId })).toMatchObject({
            pending: expect.arrayContaining([expect.objectContaining({ localId: paused.localId, autonomousExchangeRoot: {
                sessionId: second.sessionId, localId: intervention.localId } })]),
        });

        expect(await db.sessionMessage.count({ where: { sessionId: receiver.sessionId, localId: paused.localId } })).toBe(0);
        expect(await count(first, prior.localId)).toMatchObject({ ok: true, state: { observedStarts: 1 } });
    });

    it.each(['authenticatedAccount', 'authenticatedMachine'] as const)("binds an admitted agent input to the original protected input across native starts, fanout and controls (%s)", async issuer => {
        harness.resetEnv({ HAPPIER_FEATURE_ENCRYPTION__STORAGE_POLICY: "optional" });
        const owner = await db.account.create({ data: createSignedAccountContentBinding(), select: { id: true } });
        const source = await createSession(owner.id);
        const target = await createSession(owner.id);
        const sourceLocalId = `human-${randomUUID()}`;
        const targetLocalId = `agent-${randomUUID()}`;
        const sourceTurnId = `turn-${randomUUID()}`;
        const beginNativeTurn = async (turnId: string, inputId: string, sessionId = target.id) => {
            const mutations: Parameters<typeof applySessionTurnMutation>[0]['mutation'][] = [];
            const results: Awaited<ReturnType<typeof applySessionTurnMutation>>[] = [];
            const lifecycle = createSessionTurnLifecycle({ agentId: 'custom-acp',
                readTurnFacts: () => ({ initiator: 'agent_session', workDepth: 1 }),
                readStartingInput: () => ({ inputId, turnId }),
                // OS marker publication is the boundary; lifecycle serialization,
                // Turn admission and the original-input count join stay real.
                onAcceptedTurnLifecycle: async () => {},
                session: { sessionId, enqueueSessionTurnMutation: async mutation => {
                    mutations.push(mutation);
                    results.push(await applySessionTurnMutation({ actorUserId: owner.id, authentication, mutation }));
                } },
            });
            lifecycle.observeRuntimeEvent(AgentSessionRuntimeEventV1Schema.parse({ kind: 'turn-start', sequence: 1,
                sessionId, turnId, startedBy: 'host', emittedAtMs: Date.now() }));
            await lifecycle.drainAcceptedLifecycle();
            expect(results).toMatchObject([{ ok: true, didApply: true }]);
            expect(mutations).toMatchObject([{ action: 'begin', startingInputId: inputId }]);
            return mutations[0]!;
        };
        const sourcePublisher = await createCurrentPendingPublisher({ accountId: owner.id, sessionId: source.id });
        await db.machine.update({ where: { id: sourcePublisher.machineId }, data: {
            installationId: `install-${sourcePublisher.machineId}`,
            operationProtocolCapabilities: { sessionInputAdmission: { protocolVersions: [1] } },
            operationProtocolCapabilitiesRevision: 1,
        } });
        const sourceReceipt = SessionInputAdmissionReceiptV1Schema.parse(issuer === 'authenticatedAccount'
            ? { v: 1, issuer, actorAccountId: owner.id, sessionRelationship: 'owner' }
            : { v: 1, issuer, admittedTarget: { homeId: await getOrCreateServerIdentityId(), accountId: owner.id,
                sessionId: source.id, machineId: sourcePublisher.machineId, installationId: `install-${sourcePublisher.machineId}` } });
        await db.session.update({ where: { id: source.id }, data: { seq: 1 } });
        await db.sessionMessage.create({ data: {
            sessionId: source.id, localId: sourceLocalId, seq: 1, messageRole: "user",
            content: { t: "encrypted", c: "original-human-input" },
            inputAdmissionReceipt: sourceReceipt,
            autonomousExchangeState: null,
            acceptedTurnId: sourceTurnId,
            acceptedTurnKind: 'newTurn',
            turnStartWitnessId: sourceTurnId,
        } });
        await db.sessionTurn.create({ data: {
            sessionId: source.id, turnId: sourceTurnId, status: "in_progress", startedAt: 1n, updatedAt: 1n,
        } });
        const publisher = await createCurrentPendingPublisher({ accountId: owner.id, sessionId: target.id });
        await db.machine.update({ where: { id: publisher.machineId }, data: {
            installationId: `install-${publisher.machineId}`,
            operationProtocolCapabilities: { sessionInputAdmission: { protocolVersions: [1] } },
            operationProtocolCapabilitiesRevision: 1,
        } });
        expect(await enqueuePendingMessageByAuthenticatedMachine({
            accountId: owner.id, sourceMachineId: publisher.machineId, targetMachineId: publisher.machineId,
            sessionId: target.id, localId: targetLocalId,
            content: { t: "encrypted", c: "protected-agent-request" },
            requestedAction: { v: 1, kind: "enqueue" },
        })).toMatchObject({ status: "accepted" });
        await markPendingProviderDeliveryClaimed({ sessionId: target.id, localId: targetLocalId });
        expect(await settlePendingInputAdmission({
            actorUserId: owner.id, sessionId: target.id, localId: targetLocalId,
            publisherAuthority: publisher,
            decision: { kind: "admit", finalContent: { t: "encrypted", c: "protected-agent-final" },
                validation: { autonomousCheckIn: { afterTurns: 5 },
                    sourceSession: { sourceSessionId: source.id, sourceTurnId,
                    sourceInputId: sourceLocalId, via: "action" } } },
        })).toMatchObject({ ok: true, result: { status: "accepted" } });
        expect(await db.sessionMessage.findUniqueOrThrow({ where: { sessionId_localId: {
            sessionId: source.id, localId: sourceLocalId } } })).toMatchObject({
            autonomousExchangeState: { v: 1, observedStarts: 0, afterTurns: 5 },
        });
        expect(await db.sessionPendingMessage.findUniqueOrThrow({
            where: { sessionId_localId: { sessionId: target.id, localId: targetLocalId } },
        })).toMatchObject({
            autonomousExchangeRootSessionId: source.id,
            autonomousExchangeRootLocalId: sourceLocalId,
        });
        const acceptedTurnId = `accepted-${randomUUID()}`;
        const nativeBegin = await beginNativeTurn(acceptedTurnId, targetLocalId);
        expect(await resolveAcceptedPendingDelivery({
            actorUserId: owner.id, sessionId: target.id, localId: targetLocalId,
            publisherAuthority: publisher,
            acceptedDelivery: { t: 'encrypted', c: 'provider-accepted' },
            acceptedTurn: { kind: 'newTurn', turnId: acceptedTurnId },
        })).toMatchObject({ ok: true, didResolve: true });
        expect(await db.sessionMessage.findUniqueOrThrow({
            where: { sessionId_localId: { sessionId: source.id, localId: sourceLocalId } },
        })).toMatchObject({ autonomousExchangeState: { v: 1, observedStarts: 1 } });
        expect(await applySessionTurnMutation({ actorUserId: owner.id, authentication, mutation: nativeBegin }))
            .toMatchObject({ ok: true, didApply: false });
        expect(await resolveAcceptedPendingDelivery({ actorUserId: owner.id, sessionId: target.id,
            localId: targetLocalId, publisherAuthority: publisher,
            acceptedDelivery: { t: 'encrypted', c: 'provider-accepted' },
            acceptedTurn: { kind: 'newTurn', turnId: acceptedTurnId },
        })).toMatchObject({ ok: true, didResolve: false });

        // The reply owner already knows the exact original request and return
        // destination. Carry its rooted cause, but never count the answer itself.
        await db.sessionMessage.update({ where: { sessionId_localId: {
            sessionId: target.id, localId: targetLocalId } },
            data: { replyProgress: { v: 1, mode: 'return', sourceSession: {
                sourceSessionId: source.id, sourceTurnId, sourceInputId: sourceLocalId, via: 'action',
            }, acceptedTurnId, outcome: { kind: 'pass' }, disposition: 'return_pending' } },
        });
        const returnLocalId = deriveSessionMessageReplyReturnLocalIdV1({
            sessionId: target.id, localId: targetLocalId, acceptedTurnId,
        });
        // The answer to a question from a turn that a colleague wrote into is part of that colleague's work.
        const colleagueSteered = issuer === 'authenticatedMachine';
        if (colleagueSteered) {
            const colleague = await db.account.create({ data: createSignedAccountContentBinding(), select: { id: true } });
            await db.sessionMessage.create({ data: { sessionId: source.id, localId: 'colleague-steers', seq: 1_000, messageRole: 'user',
                content: { t: 'encrypted', c: 'colleague-input' }, acceptedTurnId: sourceTurnId, acceptedTurnKind: 'steer',
                inputAdmissionReceipt: { v: 1, issuer: 'authenticatedAccount', actorAccountId: colleague.id, sessionRelationship: 'sharedEditor' } } });
        }
        expect(await enqueuePendingMessageByAuthenticatedMachine({
            accountId: owner.id, sourceMachineId: sourcePublisher.machineId,
            targetMachineId: sourcePublisher.machineId, sessionId: source.id, localId: returnLocalId,
            content: { t: 'encrypted', c: 'returned-answer-request' },
            requestedAction: { v: 1, kind: 'enqueue' },
        })).toMatchObject({ status: 'accepted' });
        await markPendingProviderDeliveryClaimed({ sessionId: source.id, localId: returnLocalId });
        expect(await settlePendingInputAdmission({ actorUserId: owner.id, sessionId: source.id,
            localId: returnLocalId, publisherAuthority: sourcePublisher,
            decision: { kind: 'admit', finalContent: { t: 'encrypted', c: 'returned-answer-final' },
                validation: { returnedAnswer: { requestSessionId: target.id,
                    requestLocalId: targetLocalId, outcome: 'pass', delivery: 'wake',
                    senderSessionId: target.id } } },
        })).toMatchObject({ ok: true, result: { status: 'accepted' } });
        expect(await db.sessionMessage.findUniqueOrThrow({ where: { sessionId_localId: {
            sessionId: source.id, localId: returnLocalId } } })).toMatchObject({
            autonomousExchangeRootSessionId: source.id,
            autonomousExchangeRootLocalId: sourceLocalId,
            autonomousExchangeCause: 'returned_answer',
        });
        const answered = await db.sessionMessage.findUniqueOrThrow({ where: { sessionId_localId: { sessionId: source.id, localId: returnLocalId } } });
        expect(SessionInputAdmissionReceiptV1Schema.parse(answered.inputAdmissionReceipt).followSetByAnotherPerson).toBe(colleagueSteered || undefined);
        const returnedTurnId = `returned-turn-${randomUUID()}`;
        await beginNativeTurn(returnedTurnId, returnLocalId, source.id);
        expect(await resolveAcceptedPendingDelivery({ actorUserId: owner.id, sessionId: source.id,
            localId: returnLocalId, publisherAuthority: sourcePublisher,
            acceptedDelivery: { t: 'encrypted', c: 'accepted-returned-answer' },
            acceptedTurn: { kind: 'newTurn', turnId: returnedTurnId },
        })).toMatchObject({ ok: true, didResolve: true });
        expect(await db.sessionMessage.findUniqueOrThrow({ where: { sessionId_localId: {
            sessionId: source.id, localId: sourceLocalId } } })).toMatchObject({
            autonomousExchangeState: { observedStarts: 1 },
        });

        const settleFollowUp = async (turnId: string, startsTurn: boolean, kind: 'followUp' | 'steer' = 'followUp') => {
            const localId = `follow-up-${randomUUID()}`;
            expect(await enqueuePendingMessageByAuthenticatedMachine({
                accountId: owner.id, sourceMachineId: publisher.machineId,
                targetMachineId: publisher.machineId, sessionId: target.id, localId,
                content: { t: 'encrypted', c: 'agent-follow-up' },
                requestedAction: { v: 1, kind: 'enqueue' },
            })).toMatchObject({ status: 'accepted' });
            await markPendingProviderDeliveryClaimed({ sessionId: target.id, localId });
            expect(await settlePendingInputAdmission({ actorUserId: owner.id, sessionId: target.id,
                localId, publisherAuthority: publisher,
                decision: { kind: 'admit', finalContent: { t: 'encrypted', c: 'agent-follow-up-final' },
                    validation: { autonomousCheckIn: { afterTurns: 5 }, sourceSession: {
                        sourceSessionId: source.id, sourceTurnId, sourceInputId: sourceLocalId, via: 'action',
                    } } },
            })).toMatchObject({ ok: true, result: { status: 'accepted' } });
            const acceptFollowUp = () => resolveAcceptedPendingDelivery({ actorUserId: owner.id, sessionId: target.id,
                localId, publisherAuthority: publisher,
                acceptedDelivery: { t: 'encrypted', c: 'accepted-follow-up' },
                acceptedTurn: { kind, turnId },
            });
            if (startsTurn) {
                // Provider acceptance can arrive first; custody and the original
                // input's start count remain unchanged until this exact begin.
                expect(await acceptFollowUp()).toEqual({ ok: false, error: 'turn-publication-pending' });
                expect((await db.sessionMessage.findUniqueOrThrow({ where: { sessionId_localId: {
                    sessionId: source.id, localId: sourceLocalId } } })).autonomousExchangeState)
                    .toMatchObject({ observedStarts: 1 });
                await beginNativeTurn(turnId, localId);
            }
            expect(await acceptFollowUp()).toMatchObject({ ok: true, didResolve: true });
        };
        const preexistingHumanTurnId = `human-turn-${randomUUID()}`;
        await db.sessionTurn.create({ data: { sessionId: target.id, turnId: preexistingHumanTurnId,
            status: 'in_progress', startedAt: 3n, updatedAt: 3n } });
        await settleFollowUp(preexistingHumanTurnId, false);
        await settleFollowUp(preexistingHumanTurnId, false, 'steer');
        expect(await db.sessionMessage.findUniqueOrThrow({ where: { sessionId_localId: {
            sessionId: source.id, localId: sourceLocalId } } })).toMatchObject({
            autonomousExchangeState: { observedStarts: 1 },
        });
        const startedFollowUpTurnId = `started-follow-up-${randomUUID()}`;
        await settleFollowUp(startedFollowUpTurnId, true);
        expect(await db.sessionMessage.findUniqueOrThrow({ where: { sessionId_localId: {
            sessionId: source.id, localId: sourceLocalId } } })).toMatchObject({
            autonomousExchangeState: { observedStarts: 2 },
        });

        // A protected source Turn can carry the original accepted input even
        // when the RPC origin lacks a precise active input id. The original
        // accepted binding, not an invented root id, must remain the owner.
        const inferredLocalId = `inferred-${randomUUID()}`;
        expect(await enqueuePendingMessageByAuthenticatedMachine({
            accountId: owner.id, sourceMachineId: publisher.machineId,
            targetMachineId: publisher.machineId, sessionId: target.id, localId: inferredLocalId,
            content: { t: 'encrypted', c: 'agent-turn-only' },
            requestedAction: { v: 1, kind: 'enqueue' },
        })).toMatchObject({ status: 'accepted' });
        await markPendingProviderDeliveryClaimed({ sessionId: target.id, localId: inferredLocalId });
        expect(await settlePendingInputAdmission({ actorUserId: owner.id, sessionId: target.id,
            localId: inferredLocalId, publisherAuthority: publisher,
            decision: { kind: 'admit', finalContent: { t: 'encrypted', c: 'agent-turn-only-final' },
                validation: { autonomousCheckIn: { afterTurns: 5 }, sourceSession: {
                    sourceSessionId: source.id, sourceTurnId, via: 'action',
                } } },
        })).toMatchObject({ ok: true, result: { status: 'accepted' } });
        expect(await db.sessionMessage.findUniqueOrThrow({ where: { sessionId_localId: {
            sessionId: target.id, localId: inferredLocalId } } })).toMatchObject({
            autonomousExchangeRootSessionId: source.id,
            autonomousExchangeRootLocalId: sourceLocalId,
            autonomousExchangeCause: 'agent_session',
        });

        // Three receivers share one original root. Their independent actual starts
        // may reconcile concurrently without losing or duplicating either fact.
        const fanout = [{ sessionId: target.id, localId: inferredLocalId,
            publisherAuthority: publisher, turnId: `fanout-turn-${randomUUID()}` }];
        for (let branchIndex = 0; branchIndex < 2; branchIndex += 1) {
            const branch = await createSession(owner.id);
            const branchPublisher = await createCurrentPendingPublisher({ accountId: owner.id, sessionId: branch.id });
            await db.machine.update({ where: { id: branchPublisher.machineId }, data: {
                installationId: `install-${branchPublisher.machineId}`,
                operationProtocolCapabilities: { sessionInputAdmission: { protocolVersions: [1] } },
                operationProtocolCapabilitiesRevision: 1,
            } });
            const branchLocalId = `branch-${randomUUID()}`;
            expect(await enqueuePendingMessageByAuthenticatedMachine({ accountId: owner.id,
                sourceMachineId: branchPublisher.machineId, targetMachineId: branchPublisher.machineId,
                sessionId: branch.id, localId: branchLocalId,
                content: { t: 'encrypted', c: 'branch-request' }, requestedAction: { v: 1, kind: 'enqueue' },
            })).toMatchObject({ status: 'accepted' });
            await markPendingProviderDeliveryClaimed({ sessionId: branch.id, localId: branchLocalId });
            expect(await settlePendingInputAdmission({ actorUserId: owner.id, sessionId: branch.id,
                localId: branchLocalId, publisherAuthority: branchPublisher,
                decision: { kind: 'admit', finalContent: { t: 'encrypted', c: 'branch-final' },
                    validation: { autonomousCheckIn: { afterTurns: 5 }, sourceSession: {
                        sourceSessionId: source.id, sourceTurnId, sourceInputId: sourceLocalId, via: 'action',
                    } } },
            })).toMatchObject({ ok: true, result: { status: 'accepted' } });
            fanout.push({ sessionId: branch.id, localId: branchLocalId,
                publisherAuthority: branchPublisher, turnId: `fanout-turn-${randomUUID()}` });
        }
        const acceptFanoutInput = (input: typeof fanout[number]) => resolveAcceptedPendingDelivery({
            actorUserId: owner.id, sessionId: input.sessionId, localId: input.localId,
            publisherAuthority: input.publisherAuthority,
            acceptedDelivery: { t: 'encrypted', c: 'accepted-fanout' },
            acceptedTurn: { kind: 'newTurn', turnId: input.turnId },
        });
        for (const result of await Promise.all(fanout.map(acceptFanoutInput))) {
            expect(result).toEqual({ ok: false, error: 'turn-publication-pending' });
        }
        const fanoutBegins = await Promise.all(fanout.map(input =>
            beginNativeTurn(input.turnId, input.localId, input.sessionId)));
        for (const result of await Promise.all(fanout.map(acceptFanoutInput))) {
            expect(result).toMatchObject({ ok: true, didResolve: true });
        }
        expect((await db.sessionMessage.findUniqueOrThrow({ where: { sessionId_localId: {
            sessionId: source.id, localId: sourceLocalId } } })).autonomousExchangeState)
            .toMatchObject({ observedStarts: 5 });
        await Promise.all(fanoutBegins.map(mutation => applySessionTurnMutation({
            actorUserId: owner.id, authentication, mutation,
        })));
        for (const result of await Promise.all(fanout.map(acceptFanoutInput))) {
            expect(result).toMatchObject({ ok: true, didResolve: false });
        }
        expect((await db.sessionMessage.findUniqueOrThrow({ where: { sessionId_localId: {
            sessionId: source.id, localId: sourceLocalId } } })).autonomousExchangeState)
            .toMatchObject({ observedStarts: 5 });

        const unrelatedHumanId = `unrelated-${randomUUID()}`;
        await db.session.update({ where: { id: source.id }, data: { seq: 3 } });
        await db.sessionMessage.create({ data: {
            sessionId: source.id, localId: unrelatedHumanId, seq: 3, messageRole: 'user',
            content: { t: 'encrypted', c: 'different-human-input' },
            inputAdmissionReceipt: { v: 1, issuer: 'authenticatedAccount', actorAccountId: owner.id,
                sessionRelationship: 'owner' },
            acceptedTurnId: `other-turn-${randomUUID()}`, acceptedTurnKind: 'newTurn',
        } });
        const mismatchedLocalId = `mismatched-${randomUUID()}`;
        expect(await enqueuePendingMessageByAuthenticatedMachine({
            accountId: owner.id, sourceMachineId: publisher.machineId,
            targetMachineId: publisher.machineId, sessionId: target.id, localId: mismatchedLocalId,
            content: { t: 'encrypted', c: 'wrong-turn-source' },
            // The real protected sender supplies opaque equality evidence so a
            // rejected encrypted original can retain its exact replay identity.
            requestEqualityEvidenceV1: { kind: 'e2eeTag', tag: 'A'.repeat(43) },
            requestedAction: { v: 1, kind: 'enqueue' },
        })).toMatchObject({ status: 'accepted' });
        await markPendingProviderDeliveryClaimed({ sessionId: target.id, localId: mismatchedLocalId });
        expect(await settlePendingInputAdmission({ actorUserId: owner.id, sessionId: target.id,
            localId: mismatchedLocalId, publisherAuthority: publisher,
            decision: { kind: 'admit', finalContent: { t: 'encrypted', c: 'wrong-turn-source-final' },
                validation: { autonomousCheckIn: { afterTurns: 5 }, sourceSession: {
                    sourceSessionId: source.id, sourceTurnId, sourceInputId: unrelatedHumanId, via: 'action',
                } } },
        })).toMatchObject({ ok: true, result: { status: 'rejected' } });

        const heldLocalId = `held-${randomUUID()}`;
        expect(await enqueuePendingMessageByAuthenticatedMachine({
            accountId: owner.id, sourceMachineId: publisher.machineId,
            targetMachineId: publisher.machineId, sessionId: target.id, localId: heldLocalId,
            content: { t: 'encrypted', c: 'next-protected-agent-request' },
            requestedAction: { v: 1, kind: 'enqueue' },
        })).toMatchObject({ status: 'accepted' });
        expect(await materializeNextPendingMessage({ actorUserId: owner.id, sessionId: target.id,
            publisherAuthority: publisher })).toMatchObject({ ok: true, didMaterialize: true,
            message: { localId: heldLocalId, providerAction: 'send' } });
        const heldInputAdmission = { actorUserId: owner.id, sessionId: target.id,
            localId: heldLocalId, publisherAuthority: publisher,
            decision: { kind: 'admit', finalContent: { t: 'encrypted', c: 'next-protected-agent-final' },
                validation: { autonomousCheckIn: { afterTurns: 5 }, sourceSession: {
                    sourceSessionId: source.id, sourceTurnId, sourceInputId: sourceLocalId, via: 'action',
                } } },
        } satisfies Parameters<typeof settlePendingInputAdmission>[0];
        expect(await settlePendingInputAdmission(heldInputAdmission))
            .toMatchObject({ ok: true, result: { status: 'held', code: 'autonomous_check_in' } });
        expect(await db.sessionMessage.findUnique({ where: { sessionId_localId: {
            sessionId: target.id, localId: heldLocalId } } })).toBeNull();
        expect(await db.sessionPendingMessage.findUniqueOrThrow({ where: { sessionId_localId: {
            sessionId: target.id, localId: heldLocalId } } })).toMatchObject({
            status: 'queued', deliveryState: 'blocked', deliveryBlockedReason: 'autonomous_check_in',
            autonomousExchangeRootSessionId: source.id,
            autonomousExchangeRootLocalId: sourceLocalId,
        });
        const rootBeforeControl = await db.sessionMessage.findUniqueOrThrow({
            where: { sessionId_localId: { sessionId: source.id, localId: sourceLocalId } },
        });
        const stranger = await createAccount(`exchange-control-stranger-${randomUUID()}`);
        await withAuthenticatedTestApp(sessionPendingRoutes, async app => {
            const listed = await app.inject({ method: 'GET', url: `/v2/sessions/${target.id}/pending`,
                headers: { 'x-test-user-id': owner.id } });
            expect(listed.statusCode).toBe(200);
            expect(listed.json().pending).toContainEqual(expect.objectContaining({ localId: heldLocalId,
                autonomousExchangeRoot: { sessionId: source.id, localId: sourceLocalId } }));
            const path = `/v2/sessions/${source.id}/exchanges/${sourceLocalId}`;
            expect((await app.inject({ method: 'GET', url: path,
                headers: { 'x-test-user-id': owner.id } })).json()).toMatchObject({
                state: { observedStarts: 5 },
                observedRevision: `session-message-row-revision:v1:${rootBeforeControl.rowRevision}`,
            });
            expect((await app.inject({ method: 'POST', url: path,
                headers: { 'x-test-user-id': stranger.id },
                payload: { control: 'continue', observedRevision: `session-message-row-revision:v1:${rootBeforeControl.rowRevision}` },
            })).statusCode).toBe(403);
            const controls = await Promise.all([0, 1].map(() => app.inject({ method: 'POST', url: path,
                headers: { 'x-test-user-id': owner.id },
                payload: { control: 'continue', observedRevision: `session-message-row-revision:v1:${rootBeforeControl.rowRevision}` },
            })));
            expect(controls.map(result => result.statusCode).sort()).toEqual([200, 409]);
            const control = controls.find(result => result.statusCode === 200)!;
            expect(control.statusCode).toBe(200);
            expect(control.json()).toMatchObject({ state: { observedStarts: 5, pauseAtStarts: 10, stopped: false } });
            expect(await db.sessionPendingMessage.findUniqueOrThrow({ where: { sessionId_localId: {
                sessionId: target.id, localId: heldLocalId } } })).toMatchObject({
                status: 'queued', deliveryState: null, deliveryBlockedReason: null,
            });
            expect(await materializeNextPendingMessage({ actorUserId: owner.id, sessionId: target.id,
                publisherAuthority: publisher })).toMatchObject({ ok: true, didMaterialize: true,
                message: { localId: heldLocalId, providerAction: 'send' } });
            const replay = await app.inject({ method: 'POST', url: path,
                headers: { 'x-test-user-id': owner.id },
                payload: { control: 'continue', observedRevision: `session-message-row-revision:v1:${rootBeforeControl.rowRevision}` },
            });
            expect(replay.statusCode).toBe(409);
            expect((await db.sessionMessage.findUniqueOrThrow({ where: { sessionId_localId: {
                sessionId: source.id, localId: sourceLocalId } } })).autonomousExchangeState)
                .toMatchObject({ observedStarts: 5, pauseAtStarts: 10 });
            // Start accounting is exercised above. Advance this control fixture
            // to the next observed frontier to distinguish +10 from Continue N.
            await db.sessionMessage.update({ where: { sessionId_localId: {
                sessionId: source.id, localId: sourceLocalId } }, data: {
                    autonomousExchangeState: { v: 1, observedStarts: 10, pauseAtStarts: 10,
                        stopped: false, afterTurns: 5 }, rowRevision: { increment: 1n },
                } });
            // This original has not reached a provider effect. At the next
            // frontier it rejoins the same hold before the following control.
            expect(await settlePendingInputAdmission(heldInputAdmission))
                .toMatchObject({ ok: true, result: { status: 'held', code: 'autonomous_check_in' } });
            const nextFrontier = (await app.inject({ method: 'GET', url: path,
                headers: { 'x-test-user-id': owner.id } })).json();
            const tenMore = await app.inject({ method: 'POST', url: path,
                headers: { 'x-test-user-id': owner.id },
                payload: { control: 'continue_more_10', observedRevision: nextFrontier.observedRevision },
            });
            expect(tenMore.statusCode).toBe(200);
            expect(tenMore.json()).toMatchObject({ state: { observedStarts: 10, pauseAtStarts: 20 } });
            expect((await app.inject({ method: 'POST', url: path,
                headers: { 'x-test-user-id': owner.id },
                payload: { control: 'continue_more_10', observedRevision: nextFrontier.observedRevision },
            })).statusCode).toBe(409);
            const stopped = await app.inject({ method: 'POST', url: path,
                headers: { 'x-test-user-id': owner.id },
                payload: { control: 'stop', observedRevision: tenMore.json().observedRevision },
            });
            expect(stopped.statusCode).toBe(200);
            expect(stopped.json()).toMatchObject({ state: { stopped: true, observedStarts: 10, pauseAtStarts: 20 } });
            const staleContinueAfterStop = await app.inject({ method: 'POST', url: path,
                headers: { 'x-test-user-id': owner.id },
                payload: { control: 'continue', observedRevision: `session-message-row-revision:v1:${rootBeforeControl.rowRevision}` },
            });
            expect(staleContinueAfterStop.statusCode).toBe(409);
            expect((await db.sessionMessage.findUniqueOrThrow({ where: { sessionId_localId: {
                sessionId: source.id, localId: sourceLocalId } } })).autonomousExchangeState)
                .toMatchObject({ stopped: true, observedStarts: 10 });
            expect(await db.sessionPendingMessage.findUniqueOrThrow({ where: { sessionId_localId: {
                sessionId: target.id, localId: heldLocalId } } })).toMatchObject({
                status: 'discarded', discardedReason: 'autonomous_exchange_stopped',
            });
            expect(await materializeNextPendingMessage({ actorUserId: owner.id, sessionId: target.id,
                publisherAuthority: publisher })).toMatchObject({ ok: true, didMaterialize: false });
            expect(await db.sessionMessage.findUnique({ where: { sessionId_localId: {
                sessionId: target.id, localId: targetLocalId } } })).not.toBeNull();
        });
        const stoppedLocalId = `stopped-${randomUUID()}`;
        expect(await enqueuePendingMessageByAuthenticatedMachine({ accountId: owner.id,
            sourceMachineId: publisher.machineId, targetMachineId: publisher.machineId,
            sessionId: target.id, localId: stoppedLocalId,
            content: { t: 'encrypted', c: 'future-rooted-request' },
            requestEqualityEvidenceV1: { kind: 'e2eeTag', tag: 'B'.repeat(43) },
            requestedAction: { v: 1, kind: 'enqueue' },
        })).toMatchObject({ status: 'accepted' });
        await markPendingProviderDeliveryClaimed({ sessionId: target.id, localId: stoppedLocalId });
        expect(await settlePendingInputAdmission({ actorUserId: owner.id, sessionId: target.id,
            localId: stoppedLocalId, publisherAuthority: publisher,
            decision: { kind: 'admit', finalContent: { t: 'encrypted', c: 'future-rooted-final' },
                validation: { autonomousCheckIn: { afterTurns: 5 }, sourceSession: {
                    sourceSessionId: source.id, sourceTurnId, sourceInputId: sourceLocalId, via: 'action',
                } } },
        })).toMatchObject({ ok: true, result: { status: 'rejected', code: 'session_input_cancelled' } });
    });

    it.each([true, false])('bounds cross-Account agent ping-pong by each receiver person without mutating the foreign root (existing root: %s)', async existingReceiverRoot => {
        harness.resetEnv({ HAPPIER_FEATURE_ENCRYPTION__STORAGE_POLICY: 'optional' });
        const sourceOwner = await createAccount('exchange-foreign-source');
        const targetOwner = await createAccount('exchange-foreign-target');
        const source = await createSession(sourceOwner.id);
        const target = await createSession(targetOwner.id);
        const seed = async (accountId: string, sessionId: string, afterTurns: number, existingRoot = true) => {
            const localId = `human-${randomUUID()}`;
            const turnId = `turn-${randomUUID()}`;
            if (existingRoot) await db.sessionMessage.create({ data: { sessionId, localId, seq: 1, messageRole: 'user',
                content: { t: 'encrypted', c: 'local-human-root' }, acceptedTurnId: turnId,
                inputAdmissionReceipt: { v: 1, issuer: 'authenticatedAccount', actorAccountId: accountId, sessionRelationship: 'owner' },
                autonomousExchangeState: { v: 1, observedStarts: 0, pauseAtStarts: null, stopped: false, afterTurns } } });
            await db.sessionTurn.create({ data: { sessionId, turnId, status: 'in_progress', startedAt: 1n, updatedAt: 1n } });
            await db.session.update({ where: { id: sessionId }, data: { seq: existingRoot ? 1 : 0, latestTurnId: turnId } });
            const publisher = await createCurrentPendingPublisher({ accountId, sessionId });
            await db.machine.update({ where: { id: publisher.machineId }, data: {
                installationId: `install-${publisher.machineId}`, operationProtocolCapabilities: { sessionInputAdmission: { protocolVersions: [1] } },
                operationProtocolCapabilitiesRevision: 1 } });
            return { accountId, sessionId, localId, turnId, rootLocalId: existingRoot ? localId : '', afterTurns, publisher };
        };
        const a = await seed(sourceOwner.id, source.id, 5);
        const b = await seed(targetOwner.id, target.id, 2, existingReceiverRoot);
        if (!existingReceiverRoot) {
            // A private native Run can publish to a foreign receiver without
            // creating a SessionTurn for its run-qualified native turn.
            a.localId = `run-input-${randomUUID()}`;
            a.turnId = `run-turn-${randomUUID()}`;
            await db.sessionMessage.create({ data: { sessionId: a.sessionId, localId: a.localId,
                seq: 2, targetExecutionRunId: 'private-source-run', messageRole: 'user',
                content: { t: 'encrypted', c: 'private-run-input' }, acceptedTurnId: a.turnId,
                inputAdmissionReceipt: { v: 1, issuer: 'authenticatedMachine' } } });
            await db.session.update({ where: { id: a.sessionId }, data: { seq: 2 } });
        }
        const readRoot = (side: typeof a) => db.sessionMessage.findUniqueOrThrow({ where: { sessionId_localId: {
            sessionId: side.sessionId, localId: side.rootLocalId } } });
        const ping = async (sender: typeof a, receiver: typeof a, held = false) => {
            const foreignBefore = await readRoot(sender);
            const localId = `foreign-${randomUUID()}`;
            if (!receiver.rootLocalId) receiver.rootLocalId = localId;
            expect(await enqueuePendingMessageByAuthenticatedMachine({
                accountId: receiver.accountId, sourceMachineId: receiver.publisher.machineId,
                targetMachineId: receiver.publisher.machineId, sessionId: receiver.sessionId, localId,
                content: { t: 'encrypted', c: 'foreign-agent-request' }, requestedAction: { v: 1, kind: 'enqueue' },
            })).toMatchObject({ status: 'accepted' });
            await markPendingProviderDeliveryClaimed({ sessionId: receiver.sessionId, localId });
            expect(await settlePendingInputAdmission({ actorUserId: receiver.accountId, sessionId: receiver.sessionId,
                localId, publisherAuthority: receiver.publisher,
                decision: { kind: 'admit', finalContent: { t: 'encrypted', c: 'foreign-agent-final' },
                    validation: { autonomousCheckIn: { afterTurns: receiver.afterTurns }, sourceSession: {
                        sourceSessionId: sender.sessionId, sourceTurnId: sender.turnId, sourceInputId: sender.localId, via: 'action' } } },
            })).toMatchObject({ ok: true, result: held ? { status: 'held', code: 'autonomous_check_in' } : { status: 'accepted' } });
            expect(await readRoot(sender)).toEqual(foreignBefore);
            expect(await db.sessionPendingMessage.findUniqueOrThrow({ where: { sessionId_localId: {
                sessionId: receiver.sessionId, localId } } })).toMatchObject({
                autonomousExchangeRootSessionId: receiver.sessionId, autonomousExchangeRootLocalId: receiver.rootLocalId,
            });
            if (!held) {
                const turnId = `native-${randomUUID()}`;
                const lifecycle = createSessionTurnLifecycle({ agentId: 'custom-acp',
                    readTurnFacts: () => ({ initiator: 'agent_session', workDepth: 1 }),
                    readStartingInput: () => ({ inputId: localId, turnId }), onAcceptedTurnLifecycle: async () => {},
                    session: { sessionId: receiver.sessionId, enqueueSessionTurnMutation: async mutation => {
                        expect(await applySessionTurnMutation({ actorUserId: receiver.accountId, authentication, mutation }))
                            .toMatchObject({ ok: true, didApply: true });
                    } } });
                lifecycle.observeRuntimeEvent(AgentSessionRuntimeEventV1Schema.parse({ kind: 'turn-start', sequence: 1,
                    sessionId: receiver.sessionId, turnId, startedBy: 'host', emittedAtMs: Date.now() }));
                await lifecycle.drainAcceptedLifecycle();
                expect(await resolveAcceptedPendingDelivery({ actorUserId: receiver.accountId, sessionId: receiver.sessionId,
                    localId, publisherAuthority: receiver.publisher, acceptedDelivery: { t: 'encrypted', c: 'provider-accepted' },
                    acceptedTurn: { kind: 'newTurn', turnId } })).toMatchObject({ ok: true, didResolve: true });
                receiver.turnId = turnId;
                receiver.localId = localId;
                expect(await readRoot(sender)).toEqual(foreignBefore);
            }
            return localId;
        };
        await ping(a, b);
        await ping(b, a);
        await ping(a, b);
        await ping(b, a);
        expect((await readRoot(a)).autonomousExchangeState).toMatchObject({ observedStarts: 2, afterTurns: 5 });
        expect((await readRoot(b)).autonomousExchangeState).toMatchObject({ observedStarts: 2, afterTurns: 2 });
        const localId = await ping(a, b, true);
        expect(await db.sessionMessage.findUnique({ where: { sessionId_localId: {
            sessionId: target.id, localId } } })).toBeNull();
        const foreignBeforeControl = await readRoot(a);
        await withAuthenticatedTestApp(sessionPendingRoutes, async app => {
            const pendingUrl = `/v2/sessions/${b.sessionId}/pending`;
            const ownPending = await app.inject({ method: 'GET', url: pendingUrl,
                headers: { 'x-test-user-id': b.accountId } });
            expect(ownPending.statusCode).toBe(200);
            expect(ownPending.json()).toMatchObject({ pending: [expect.objectContaining({ localId,
                autonomousExchangeRoot: { sessionId: b.sessionId, localId: b.rootLocalId } })] });
            const projectedRoot = AutonomousExchangeRootV1Schema.parse(ownPending.json().pending[0].autonomousExchangeRoot);
            const runtimePending = await listPendingMessagesWithAuthentication({ actorUserId: b.accountId,
                sessionId: b.sessionId, authentication: { ...authentication, contentDisclosureSessionId: b.sessionId } });
            expect(runtimePending).toMatchObject({ ok: true });
            if (!runtimePending.ok) throw new Error('expected restricted Pending listing');
            expect(runtimePending.pending[0]).not.toHaveProperty('autonomousExchangeRoot');
            await shareSession({ sessionId: b.sessionId, ownerId: b.accountId, participantId: a.accountId, accessLevel: 'view' });
            const sharedPending = await app.inject({ method: 'GET', url: pendingUrl,
                headers: { 'x-test-user-id': a.accountId } });
            expect(sharedPending.statusCode).toBe(200);
            expect(sharedPending.json().pending).toHaveLength(1);
            expect(sharedPending.json().pending[0]).not.toHaveProperty('autonomousExchangeRoot');
            const url = `/v2/sessions/${projectedRoot.sessionId}/exchanges/${projectedRoot.localId}`;
            const checkIn = await app.inject({ method: 'GET', url, headers: { 'x-test-user-id': b.accountId } });
            expect(checkIn.statusCode).toBe(200);
            expect(checkIn.json()).toMatchObject({ state: { observedStarts: 2, afterTurns: 2 } });
            expect((await app.inject({ method: 'POST', url, headers: { 'x-test-user-id': a.accountId },
                payload: { control: 'continue', observedRevision: checkIn.json().observedRevision } })).statusCode).toBe(403);
            expect((await app.inject({ method: 'POST', url, headers: { 'x-test-user-id': b.accountId },
                payload: { control: 'continue', observedRevision: checkIn.json().observedRevision } })).json())
                .toMatchObject({ state: { observedStarts: 2, pauseAtStarts: 4 } });
            const continued = await app.inject({ method: 'GET', url: pendingUrl,
                headers: { 'x-test-user-id': b.accountId } });
            expect(continued.json().pending[0]).not.toHaveProperty('autonomousExchangeRoot');
        });
        expect(await readRoot(a)).toEqual(foreignBeforeControl);
        expect(await db.sessionPendingMessage.findUniqueOrThrow({ where: { sessionId_localId: {
            sessionId: target.id, localId } } })).toMatchObject({ deliveryState: null, deliveryBlockedReason: null });
    });

    it('finishes admitted protected Pending input after its source is muted', async () => {
        harness.resetEnv({ HAPPIER_FEATURE_ENCRYPTION__STORAGE_POLICY: 'optional' });
        const owner = await createAccount('muted-agent-input-owner');
        const source = await createSession(owner.id);
        const target = await createSession(owner.id);
        const sourceTurnId = `turn-${randomUUID()}`;
        await db.sessionTurn.create({ data: {
            sessionId: source.id, turnId: sourceTurnId, status: 'in_progress', startedAt: 1n, updatedAt: 1n,
        } });
        await db.sessionMessage.create({ data: {
            sessionId: source.id, localId: `source-${randomUUID()}`, seq: 1, messageRole: 'user',
            content: { t: 'encrypted', c: 'original-human-input' },
            inputAdmissionReceipt: { v: 1, issuer: 'authenticatedAccount', actorAccountId: owner.id,
                sessionRelationship: 'owner' },
            acceptedTurnKind: 'newTurn', acceptedTurnId: sourceTurnId,
        } });
        const publisher = await createCurrentPendingPublisher({ accountId: owner.id, sessionId: target.id });
        await db.machine.update({ where: { id: publisher.machineId }, data: {
            installationId: `install-${publisher.machineId}`,
            operationProtocolCapabilities: { sessionInputAdmission: { protocolVersions: [1] } },
            operationProtocolCapabilitiesRevision: 1,
        } });
        const localId = `muted-${randomUUID()}`;
        // Opaque equality evidence is supplied by the real encrypted send
        // boundary and retained when a rejected request is retired.
        const enqueue = (inputId: string) => enqueuePendingMessageByAuthenticatedMachine({
            accountId: owner.id, sourceMachineId: publisher.machineId, targetMachineId: publisher.machineId,
            sessionId: target.id, localId: inputId, content: { t: 'encrypted', c: 'protected-agent-request' },
            requestedAction: { v: 1, kind: 'enqueue' },
            requestEqualityEvidenceV1: { kind: 'e2eeTag', tag: 'C'.repeat(43) },
        });
        expect(await enqueue(localId)).toMatchObject({ status: 'accepted' });
        await markPendingProviderDeliveryClaimed({ sessionId: target.id, localId });
        expect(await changeDeliveryMute({ accountId: owner.id, receiver: { kind: 'session', sessionId: target.id },
            scope: { kind: 'sender_session', sessionId: source.id }, operation: 'set',
            authentication: createPresentUserSessionAccessAuthentication({ env: {} }),
        })).toMatchObject({ ok: true });
        expect(await settlePendingInputAdmission({ actorUserId: owner.id, sessionId: target.id, localId,
            publisherAuthority: publisher,
            decision: { kind: 'admit', finalContent: { t: 'encrypted', c: 'protected-agent-final' },
                validation: { autonomousCheckIn: { afterTurns: 5 }, sourceSession: { sourceSessionId: source.id, sourceTurnId, via: 'action' } } },
        })).toMatchObject({ ok: true, result: { status: 'accepted', localId } });
        expect(await db.sessionMessage.count({ where: { sessionId: target.id, localId } })).toBe(1);
        expect(await changeDeliveryMute({ accountId: owner.id, receiver: { kind: 'session', sessionId: target.id },
            scope: { kind: 'sender_session', sessionId: source.id }, operation: 'remove',
            authentication: createPresentUserSessionAccessAuthentication({ env: {} }),
        })).toMatchObject({ ok: true });
        expect(await enqueue(localId)).toMatchObject({ status: 'alreadyAccepted', localId });
        const freshId = `fresh-${randomUUID()}`;
        expect(await enqueue(freshId)).toMatchObject({ status: 'accepted' });
        await markPendingProviderDeliveryClaimed({ sessionId: target.id, localId: freshId });
        expect(await settlePendingInputAdmission({ actorUserId: owner.id, sessionId: target.id, localId: freshId,
            publisherAuthority: publisher,
            decision: { kind: 'admit', finalContent: { t: 'encrypted', c: 'protected-agent-final' },
                validation: { autonomousCheckIn: { afterTurns: 5 }, sourceSession: { sourceSessionId: source.id, sourceTurnId, via: 'action' } } },
        })).toMatchObject({ ok: true, result: { status: 'accepted', localId: freshId } });
        expect(await db.sessionMessage.count({ where: { sessionId: target.id, localId: freshId } })).toBe(1);
    });

    it("settles protected machine input exactly once before transcript visibility", async () => {
        harness.resetEnv({ HAPPIER_FEATURE_ENCRYPTION__STORAGE_POLICY: "optional" });
        const owner = await createAccount("machine-settlement-owner");
        const session = await createSession(owner.id);
        await db.session.update({
            where: { id: session.id },
            data: { encryptionMode: "plain" },
        });
        const publisher = await createCurrentPendingPublisher({
            accountId: owner.id,
            sessionId: session.id,
        });
        await db.machine.update({
            where: { id: publisher.machineId },
            data: {
                installationId: `install-${publisher.machineId}`,
                operationProtocolCapabilities: {
                    sessionInputAdmission: { protocolVersions: [1] },
                },
                operationProtocolCapabilitiesRevision: 1,
            },
        });
        const sourceMachineId = `machine-source-${randomUUID()}`;
        await db.machine.create({
            data: { id: sourceMachineId, accountId: owner.id, metadata: "{}" },
        });
        const requestMeta = {
            sentFrom: "cli",
            happierInputRequestV1: {
                v: 1,
                producer: "pluginSession",
                caller: {
                    kind: "plugin",
                    pluginId: "example.channels",
                    contributionLocalId: "inbound",
                },
                permission: { requestedPermissionCeiling: "safe-yolo" },
            },
        } as const;
        const finalMeta = {
            sentFrom: "cli",
            [SESSION_MESSAGE_PROVENANCE_META_KEY]: {
                v: 1,
                kind: "host",
                producer: "pluginSession",
            },
            happierInputAuthorityV1: {
                v: 1,
                producer: "pluginSession",
                caller: {
                    kind: "plugin",
                    pluginId: "example.channels",
                    contributionLocalId: "inbound",
                },
                permission: {
                    requestedPermissionCeiling: "safe-yolo",
                    admittedPermissionCeiling: "read-only",
                },
            },
        } as const;
        const authority = {
            accountId: publisher.accountId,
            machineId: publisher.machineId,
            sessionId: publisher.sessionId,
            committedFence: publisher.committedFence,
        };

        const acceptedLocalId = `plugin-input-v1:${randomUUID()}`;
        await expect(enqueuePendingMessageByAuthenticatedMachine({
            accountId: owner.id,
            sourceMachineId,
            targetMachineId: publisher.machineId,
            sessionId: session.id,
            localId: acceptedLocalId,
            content: {
                t: "plain",
                v: { role: "user", content: { type: "text", text: "admit" }, meta: requestMeta },
            },
            requestedAction: { v: 1, kind: "enqueue" },
        })).resolves.toEqual({ status: "accepted", localId: acceptedLocalId });
        await markPendingProviderDeliveryClaimed({ sessionId: session.id, localId: acceptedLocalId });

        await expect(settlePendingInputAdmission({
            actorUserId: owner.id,
            sessionId: session.id,
            localId: acceptedLocalId,
            publisherAuthority: authority,
            decision: {
                kind: "admit",
                finalContent: {
                    t: "plain",
                    v: { role: "user", content: { type: "text", text: "admit" }, meta: finalMeta },
                },
            },
        })).resolves.toMatchObject({
            ok: true,
            result: { status: "accepted", localId: acceptedLocalId },
            message: {
                localId: acceptedLocalId,
                content: {
                    t: "plain",
                    v: { meta: finalMeta },
                },
            },
        });
        await expect(db.sessionMessage.findUniqueOrThrow({
            where: { sessionId_localId: { sessionId: session.id, localId: acceptedLocalId } },
            select: { inputAdmissionReceipt: true, requestEqualityEvidenceV1: true },
        })).resolves.toEqual({
            inputAdmissionReceipt: { v: 1, issuer: "authenticatedMachine", admittedTarget: {
                homeId: await getOrCreateServerIdentityId(), accountId: owner.id,
                sessionId: session.id, machineId: publisher.machineId, installationId: `install-${publisher.machineId}`,
            } },
            requestEqualityEvidenceV1: {
                kind: "plainDigest",
                digest: expect.stringMatching(/^[A-Za-z0-9_-]{43}$/u),
            },
        });

        // Provider acceptance retires the first claim before the later FIFO input.
        expect(await resolveAcceptedPendingDelivery({ actorUserId: owner.id, sessionId: session.id,
            localId: acceptedLocalId, publisherAuthority: authority })).toMatchObject({ ok: true, didResolve: true });

        const rejectedLocalId = `plugin-input-v1:${randomUUID()}`;
        await expect(enqueuePendingMessageByAuthenticatedMachine({
            accountId: owner.id,
            sourceMachineId,
            targetMachineId: publisher.machineId,
            sessionId: session.id,
            localId: rejectedLocalId,
            content: {
                t: "plain",
                v: { role: "user", content: { type: "text", text: "reject" }, meta: requestMeta },
            },
            requestedAction: { v: 1, kind: "enqueue" },
        })).resolves.toEqual({ status: "accepted", localId: rejectedLocalId });
        await markPendingProviderDeliveryClaimed({ sessionId: session.id, localId: rejectedLocalId });
        const rejection = {
            actorUserId: owner.id,
            sessionId: session.id,
            localId: rejectedLocalId,
            publisherAuthority: authority,
            decision: { kind: "reject" as const, code: "session_input_invalid" as const },
        };
        await expect(settlePendingInputAdmission(rejection)).resolves.toMatchObject({
            ok: true,
            result: { status: "rejected", code: "session_input_invalid" },
        });
        await expect(settlePendingInputAdmission(rejection)).resolves.toMatchObject({
            ok: true,
            result: { status: "rejected", code: "session_input_invalid" },
        });
        await expect(db.sessionPendingMessage.findUniqueOrThrow({
            where: { sessionId_localId: { sessionId: session.id, localId: rejectedLocalId } },
            select: { status: true, discardedReason: true, discardedAt: true, requestEqualityEvidenceV1: true },
        })).resolves.toEqual({
            status: "discarded",
            discardedReason: "session_input_invalid",
            discardedAt: expect.any(Date),
            requestEqualityEvidenceV1: {
                kind: "plainDigest",
                digest: expect.stringMatching(/^[A-Za-z0-9_-]{43}$/u),
            },
        });

        const automation = await db.automation.create({
            data: {
                accountId: owner.id,
                name: "cancelled Session input settlement",
                enabled: true,
                targetType: "existing_session",
                templateCiphertext: "opaque-template",
                templateVersion: 1,
            },
            select: { id: true },
        });
        const cancelledRun = await db.automationRun.create({
            data: {
                automationId: automation.id,
                accountId: owner.id, linkedAccountId: owner.id,
                state: "cancelled",
                triggerId: null,
                causeKind: "manual",
                causeOccurredAt: new Date(),
                scheduledAt: new Date(),
                dueAt: new Date(),
                finishedAt: new Date(),
            },
            select: { id: true },
        });
        const cancelledLocalId = `automation:run:${cancelledRun.id}`;
        const automationRequestMeta = {
            sentFrom: "cli",
            happierInputRequestV1: {
                v: 1,
                producer: "automation",
                caller: { kind: "host" },
                automation: { automationId: automation.id, runId: cancelledRun.id },
                permission: {},
            },
        } as const;
        const automationFinalMeta = {
            sentFrom: "cli",
            [SESSION_MESSAGE_PROVENANCE_META_KEY]: {
                v: 1,
                kind: "host",
                producer: "automation",
            },
            happierInputAuthorityV1: {
                v: 1,
                producer: "automation",
                caller: { kind: "host" },
                automation: { automationId: automation.id, runId: cancelledRun.id },
                permission: { admittedPermissionCeiling: "default" },
            },
        } as const;
        await expect(enqueuePendingMessageByAuthenticatedMachine({
            accountId: owner.id,
            sourceMachineId,
            targetMachineId: publisher.machineId,
            sessionId: session.id,
            localId: cancelledLocalId,
            content: {
                t: "plain",
                v: { role: "user", content: { type: "text", text: "cancelled" }, meta: automationRequestMeta },
            },
            requestedAction: { v: 1, kind: "enqueue" },
        })).resolves.toEqual({ status: "accepted", localId: cancelledLocalId });
        await markPendingProviderDeliveryClaimed({ sessionId: session.id, localId: cancelledLocalId });

        await expect(settlePendingInputAdmission({
            actorUserId: owner.id,
            sessionId: session.id,
            localId: cancelledLocalId,
            publisherAuthority: authority,
            decision: {
                kind: "admit",
                finalContent: {
                    t: "plain",
                    v: { role: "user", content: { type: "text", text: "cancelled" }, meta: automationFinalMeta },
                },
                validation: {
                    automation: { automationId: automation.id, runId: cancelledRun.id },
                },
            },
        })).resolves.toMatchObject({
            ok: true,
            result: { status: "rejected", code: "session_input_cancelled" },
        });
        await expect(db.sessionMessage.findUnique({
            where: { sessionId_localId: { sessionId: session.id, localId: cancelledLocalId } },
        })).resolves.toBeNull();
        await expect(db.sessionPendingMessage.findUniqueOrThrow({
            where: { sessionId_localId: { sessionId: session.id, localId: cancelledLocalId } },
            select: { status: true, discardedReason: true },
        })).resolves.toEqual({
            status: "discarded",
            discardedReason: "session_input_cancelled",
        });

        // Cancellation is the only durable terminal input rejection: a Run
        // that settled outcome_uncertain may already have started its target
        // effect, so the exact Run-scoped input still settles normally instead
        // of being rejected with every cancellation-adjacent state.
        const uncertainRun = await db.automationRun.create({
            data: {
                automationId: automation.id,
                accountId: owner.id, linkedAccountId: owner.id,
                state: "outcome_uncertain",
                triggerId: null,
                causeKind: "manual",
                causeOccurredAt: new Date(),
                scheduledAt: new Date(),
                dueAt: new Date(),
                finishedAt: new Date(),
            },
            select: { id: true },
        });
        const uncertainLocalId = `automation:run:${uncertainRun.id}`;
        const uncertainRequestMeta = {
            sentFrom: "cli",
            happierInputRequestV1: {
                v: 1,
                producer: "automation",
                caller: { kind: "host" },
                automation: { automationId: automation.id, runId: uncertainRun.id },
                permission: {},
            },
        } as const;
        const uncertainFinalMeta = {
            sentFrom: "cli",
            [SESSION_MESSAGE_PROVENANCE_META_KEY]: {
                v: 1,
                kind: "host",
                producer: "automation",
            },
            happierInputAuthorityV1: {
                v: 1,
                producer: "automation",
                caller: { kind: "host" },
                automation: { automationId: automation.id, runId: uncertainRun.id },
                permission: { admittedPermissionCeiling: "default" },
            },
        } as const;
        await expect(enqueuePendingMessageByAuthenticatedMachine({
            accountId: owner.id,
            sourceMachineId,
            targetMachineId: publisher.machineId,
            sessionId: session.id,
            localId: uncertainLocalId,
            content: {
                t: "plain",
                v: { role: "user", content: { type: "text", text: "uncertain" }, meta: uncertainRequestMeta },
            },
            requestedAction: { v: 1, kind: "enqueue" },
        })).resolves.toEqual({ status: "accepted", localId: uncertainLocalId });
        await markPendingProviderDeliveryClaimed({ sessionId: session.id, localId: uncertainLocalId });

        await expect(settlePendingInputAdmission({
            actorUserId: owner.id,
            sessionId: session.id,
            localId: uncertainLocalId,
            publisherAuthority: authority,
            decision: {
                kind: "admit",
                finalContent: {
                    t: "plain",
                    v: { role: "user", content: { type: "text", text: "uncertain" }, meta: uncertainFinalMeta },
                },
                validation: {
                    automation: { automationId: automation.id, runId: uncertainRun.id },
                },
            },
        })).resolves.toMatchObject({
            ok: true,
            result: { status: "accepted", localId: uncertainLocalId },
        });
        await expect(db.sessionMessage.findUnique({
            where: { sessionId_localId: { sessionId: session.id, localId: uncertainLocalId } },
        })).resolves.toEqual(expect.objectContaining({ localId: uncertainLocalId }));
        await expect(db.sessionPendingMessage.findUnique({
            where: { sessionId_localId: { sessionId: session.id, localId: uncertainLocalId } },
        })).resolves.toMatchObject({ status: "queued", deliveryState: "delivering", content: {
            t: "plain", v: { role: "user", content: { type: "text", text: "uncertain" }, meta: uncertainFinalMeta },
        } });
        const providerSettlement = { actorUserId: owner.id, sessionId: session.id,
            localId: uncertainLocalId, publisherAuthority: authority };
        expect(await resolveAcceptedPendingDelivery(providerSettlement)).toMatchObject({ ok: true, didResolve: true });
        await expect(db.sessionPendingMessage.findUnique({
            where: { sessionId_localId: { sessionId: session.id, localId: uncertainLocalId } },
        })).resolves.toBeNull();
        expect(await resolveAcceptedPendingDelivery(providerSettlement)).toMatchObject({ ok: true, didResolve: false });
        expect(await db.sessionMessage.count({ where: { sessionId: session.id, localId: uncertainLocalId } })).toBe(1);
    });

    it('leaves Account Pending encrypted custody for the publisher to pull', async () => {
        const owner = await createAccount('pending-pull-owner');
        const session = await createSession(owner.id);
        const runner = createAuthenticatedFakeSocket({ id: randomUUID(), data: { userId: owner.id, authTokenKind: 'account' } });
        const publisher = await createCurrentPendingPublisher({ accountId: owner.id, sessionId: session.id, socket: runner });
        const connection = { connectionType: 'session-scoped' as const, socket: runner, userId: owner.id,
            sessionId: session.id, machineId: publisher.machineId } as unknown as Parameters<typeof sessionUpdateHandler>[2];
        sessionUpdateHandler(owner.id, runner as unknown as Parameters<typeof sessionUpdateHandler>[1], connection,
            { presence: publisher.presence, binding: publisher });
        eventRouter.addConnection(owner.id, connection);
        try {
            const { pendingVersion } = await db.session.findUniqueOrThrow({ where: { id: session.id }, select: { pendingVersion: true } });
            await runner.handlers.get('pending-input-ready')?.({
                v: 1, id: 1, pendingVersion, foregroundState: 'ready', deliveryTiming: 'after_foreground_ready',
            });
            const localId = 'fresh-pending-input';
            const requestBody = { localId, content: { t: 'encrypted', c: 'opaque-content' }, messageRole: 'user',
                requestedAction: { v: 1, kind: 'enqueue' } };
            await withAuthenticatedTestApp(sessionPendingRoutes, async app => {
                const response = await app.inject({ method: 'POST', url: `/v2/sessions/${session.id}/pending`,
                    headers: { 'x-test-user-id': owner.id }, payload: requestBody });
                expect(response.statusCode, response.body).toBe(200);
                await vi.waitFor(() => expect(runner.emit).toHaveBeenCalledWith('update', expect.objectContaining({
                    body: expect.objectContaining({ t: 'pending-changed', pendingVersion: pendingVersion + 1 }),
                })));
                await expect(db.sessionPendingMessage.findUniqueOrThrow({
                    where: { sessionId_localId: { sessionId: session.id, localId } },
                })).resolves.toMatchObject({ status: 'queued', deliveryState: null });
                expect(response.json()).not.toHaveProperty('pendingActivationAuthorization');
                const pull = vi.fn();
                await getSocketHandler(runner, 'pending-materialize-next')({
                    sid: session.id, deliveryState: 'provider', deliveryTiming: 'after_foreground_ready', foregroundState: 'ready',
                }, pull);
                expect(pull).toHaveBeenCalledWith(expect.objectContaining({ didMaterialize: true,
                    message: expect.objectContaining({ localId, providerAction: 'send' }),
                }));
            });
        } finally {
            eventRouter.removeConnection(owner.id, connection);
        }
    });

    it.each([
        {
            label: "owner",
            authorKind: "ui-owner",
            sessionRelationship: "owner",
            expectedActorKind: "owner",
        },
        {
            label: "shared collaborator",
            authorKind: "ui-collaborator",
            sessionRelationship: "sharedEditor",
            expectedActorKind: "sharedCollaborator",
        },
    ] as const)("accepts exact CLI settlement of $label UI provenance and rejects forged provenance", async ({
        authorKind,
        sessionRelationship,
        expectedActorKind,
    }) => {
        harness.resetEnv({ HAPPIER_FEATURE_ENCRYPTION__STORAGE_POLICY: "optional" });
        const owner = await createAccount(`${authorKind}-session-owner`);
        const author = sessionRelationship === "owner" ? owner : await createAccount(authorKind);
        const session = await createSession(owner.id);
        await db.session.update({
            where: { id: session.id },
            data: { encryptionMode: "plain" },
        });
        if (sessionRelationship !== "owner") {
            await shareSession({
                sessionId: session.id,
                ownerId: owner.id,
                participantId: author.id,
                accessLevel: "edit",
            });
        }
        const publisher = await createCurrentPendingPublisher({
            accountId: owner.id,
            sessionId: session.id,
        });
        await db.machine.update({
            where: { id: publisher.machineId },
            data: {
                operationProtocolCapabilities: {
                    sessionInputAdmission: { protocolVersions: [1] },
                },
                operationProtocolCapabilitiesRevision: 1,
            },
        });
        const publisherAuthority = {
            accountId: publisher.accountId,
            machineId: publisher.machineId,
            sessionId: publisher.sessionId,
            committedFence: publisher.committedFence,
        };
        const admission = buildTrustedHostSessionInputAdmissionV1("ui");
        const receipt: Extract<SessionInputAdmissionReceiptV1, { issuer: "authenticatedAccount" }> = {
            v: 1,
            issuer: "authenticatedAccount",
            actorAccountId: author.id,
            sessionRelationship,
        };
        const expectedProvenance = settleSessionMessageProvenanceV1({
            request: admission.request,
            requestedProvenance: admission.provenance,
            inputAdmissionReceipt: receipt,
        });

        const settle = async (provenance: SessionMessageProvenanceV1, observeAccountInput = false) => {
            const localId = `ui-provenance-settlement-${randomUUID()}`;
            const requestMeta = {
                sentFrom: "ui",
                [SESSION_MESSAGE_PROVENANCE_META_KEY]: admission.provenance,
                happierInputRequestV1: admission.request,
            };
            await expect(enqueuePendingMessage({
                actorUserId: author.id,
                sessionId: session.id,
                localId,
                content: {
                    t: "plain",
                    v: { role: "user", content: { type: "text", text: "settle provenance" }, meta: requestMeta },
                },
            })).resolves.toMatchObject({ ok: true, didWrite: true });
            const pending = await db.sessionPendingMessage.findUniqueOrThrow({
                where: { sessionId_localId: { sessionId: session.id, localId } },
            });
            const admittedReceipt = SessionInputAdmissionReceiptV1Schema.parse(pending.inputAdmissionReceipt);
            expect(admittedReceipt).toMatchObject(receipt);
            const authority = settleSessionInputRequestV1({
                request: admission.request,
                currentSessionPermissionCeiling: "default",
                inputAdmissionReceipt: admittedReceipt,
            });
            await markPendingProviderDeliveryClaimed({ sessionId: session.id, localId });
            const settled = await settlePendingInputAdmission({
                actorUserId: owner.id,
                sessionId: session.id,
                localId,
                publisherAuthority,
                decision: {
                    kind: "admit",
                    finalContent: {
                        t: "plain",
                        v: {
                            role: "user",
                            content: { type: "text", text: "settle provenance" },
                            meta: {
                                ...withSessionInputAuthorityV1(requestMeta, authority),
                                [SESSION_MESSAGE_PROVENANCE_META_KEY]: provenance,
                            },
                        },
                    },
                },
            });
            if (observeAccountInput) {
                const serverId = await getOrCreateServerIdentityId();
                expect(() => settleSessionInputRequestV1({
                    request: { ...admission.request, actionRequestAttributionV1: {
                        requestRef: localId, requester: { serverId, accountId: owner.id },
                        persona: { serverId, sessionId: session.id }, origin: null,
                    } },
                    currentSessionPermissionCeiling: "default",
                    inputAdmissionReceipt: admittedReceipt,
                })).toThrow(TypeError);
                const stored = await db.sessionMessage.findUniqueOrThrow({
                    where: { sessionId_localId: { sessionId: session.id, localId } },
                });
                const inputs: ReturnType<typeof UserMessageSchema.parse>[] = [];
                handleSessionNewMessageUpdate({
                    mode: 'plain', ctx: null, serverId, sessionId: session.id,
                    update: UpdateSchema.parse({ id: stored.id, seq: stored.seq, createdAt: Number(stored.createdAt),
                        body: { t: 'new-message', delivery: 'full', sid: session.id, message: {
                            id: stored.id, seq: stored.seq, localId, messageRole: 'user',
                            content: stored.content, inputAdmissionReceipt: stored.inputAdmissionReceipt,
                            createdAt: Number(stored.createdAt), updatedAt: Number(stored.updatedAt),
                        } } }),
                    receivedMessageIds: new Set(), lastObservedMessageSeq: 0, lastObservedUserMessageSeq: 0,
                    emit: (event, message) => { if (event === 'user-message') inputs.push(UserMessageSchema.parse(message)); },
                    debug: () => {}, debugLargeJson: () => {},
                });
                expect(publisherAuthority.accountId).toBe(owner.id);
                expect(inputs).toMatchObject([{ actionRequestAttributionV1: {
                    requestRef: localId, requester: { serverId, accountId: author.id },
                    persona: { serverId, sessionId: session.id },
                } }]);
            }
            return settled;
        };

        await expect(settle(expectedProvenance, sessionRelationship === "sharedEditor")).resolves.toMatchObject({
            ok: true,
            result: { status: "accepted" },
            message: {
                content: {
                    t: "plain",
                    v: {
                        meta: {
                            [SESSION_MESSAGE_PROVENANCE_META_KEY]: {
                                v: 1,
                                kind: "happierApp",
                                actor: { kind: expectedActorKind },
                            },
                        },
                    },
                },
            },
        });

        const forgedProvenance: SessionMessageProvenanceV1 = {
            v: 1,
            kind: "happierApp",
            actor: { kind: expectedActorKind === "owner" ? "sharedCollaborator" : "owner" },
        };
        await expect(settle(forgedProvenance)).resolves.toEqual({ ok: false, error: "conflict" });
        await expect(settle({ v: 1, kind: "cli" })).resolves.toEqual({ ok: false, error: "conflict" });
    });

    it("rejects a whitespace-only localId at every Pending service boundary without mutation", async () => {
        const owner = await createAccount("pending-local-id-owner");
        const session = await createSession(owner.id, { id: true, pendingCount: true, pendingBlockedCount: true, pendingVersion: true });
        const localId = " \t ";

        const results = await Promise.all([
            enqueuePendingMessage({ actorUserId: owner.id, sessionId: session.id, localId, ciphertext: "cipher" }),
            updatePendingRequestedAction({
                actorUserId: owner.id,
                sessionId: session.id,
                localId,
                requestedAction: { v: 1, kind: "send_now" },
            }),
            updatePendingMessage({ actorUserId: owner.id, sessionId: session.id, localId, ciphertext: "cipher" }),
            deletePendingMessage({ actorUserId: owner.id, sessionId: session.id, localId }),
            resolveAcceptedPendingDelivery({ actorUserId: owner.id, sessionId: session.id, localId }),
            blockPendingDelivery({ actorUserId: owner.id, sessionId: session.id, localId, reason: "unsupported_action" }),
            sendPendingDeliveryAsNew({ actorUserId: owner.id, sessionId: session.id, localId }),
            markPendingDeliveryHandled({ actorUserId: owner.id, sessionId: session.id, localId }),
            discardPendingMessage({ actorUserId: owner.id, sessionId: session.id, localId }),
            restorePendingMessage({ actorUserId: owner.id, sessionId: session.id, localId }),
            reorderPendingMessages({ actorUserId: owner.id, sessionId: session.id, orderedLocalIds: [localId] }),
        ]);

        expect(results).toEqual(results.map(() => ({ ok: false, error: "invalid-params" })));
        await expect(db.sessionPendingMessage.count({ where: { sessionId: session.id } })).resolves.toBe(0);
        await expect(db.session.findUniqueOrThrow({
            where: { id: session.id },
            select: { pendingCount: true, pendingBlockedCount: true, pendingVersion: true },
        })).resolves.toEqual({
            pendingCount: session.pendingCount,
            pendingBlockedCount: session.pendingBlockedCount,
            pendingVersion: session.pendingVersion,
        });
    });

    it("updates only mutable queued action intent and releases steering-unavailable through send-now", async () => {
        const owner = await createAccount("pending-action-owner");
        const session = await createSession(owner.id);
        const localId = `pending-action-${randomUUID()}`;
        await enqueuePendingMessage({
            actorUserId: owner.id,
            sessionId: session.id,
            localId,
            ciphertext: "cipher-pending-action",
        });

        const changed = await updatePendingRequestedAction({
            actorUserId: owner.id,
            sessionId: session.id,
            localId,
            requestedAction: { v: 1, kind: "steer_now" },
        });
        expect(changed).toMatchObject({ ok: true, didUpdate: true, requestedAction: { v: 1, kind: "steer_now" } });
        if (!changed.ok) throw new Error("expected action update");

        const idempotent = await updatePendingRequestedAction({
            actorUserId: owner.id,
            sessionId: session.id,
            localId,
            requestedAction: { v: 1, kind: "steer_now" },
        });
        expect(idempotent).toMatchObject({ ok: true, didUpdate: false, pendingVersion: changed.pendingVersion });

        await db.session.update({
            where: { id: session.id },
            data: { pendingBlockedCount: 1 },
        });
        const reconciledIdempotent = await updatePendingRequestedAction({
            actorUserId: owner.id,
            sessionId: session.id,
            localId,
            requestedAction: { v: 1, kind: "steer_now" },
        });
        expect(reconciledIdempotent).toMatchObject({
            ok: true,
            didUpdate: false,
            pendingCount: 1,
            pendingBlockedCount: 0,
        });
        await expect(db.session.findUniqueOrThrow({
            where: { id: session.id },
            select: { pendingCount: true, pendingBlockedCount: true },
        })).resolves.toEqual({ pendingCount: 1, pendingBlockedCount: 0 });

        await db.sessionPendingMessage.update({
            where: { sessionId_localId: { sessionId: session.id, localId } },
            data: { deliveryState: "blocked", deliveryBlockedReason: "steering_unavailable" },
        });
        await expect(updatePendingRequestedAction({
            actorUserId: owner.id,
            sessionId: session.id,
            localId,
            requestedAction: { v: 1, kind: "send_now" },
        })).resolves.toMatchObject({ ok: true, requestedAction: { v: 1, kind: "send_now" } });
        await expect(db.sessionPendingMessage.findUniqueOrThrow({
            where: { sessionId_localId: { sessionId: session.id, localId } },
            select: { requestedAction: true, deliveryState: true, deliveryBlockedReason: true },
        })).resolves.toEqual({
            requestedAction: { v: 1, kind: "send_now" },
            deliveryState: null,
            deliveryBlockedReason: null,
        });

        await db.sessionPendingMessage.update({
            where: { sessionId_localId: { sessionId: session.id, localId } },
            data: { deliveryState: "delivering" },
        });
        await expect(updatePendingRequestedAction({
            actorUserId: owner.id,
            sessionId: session.id,
            localId,
            requestedAction: { v: 1, kind: "enqueue" },
        })).resolves.toEqual({ ok: false, error: "action-conflict" });
    });

    it.each([
        "provider_rejected_before_acceptance",
        "provider_unavailable_before_acceptance",
    ] as const)("retries the same pending row after a reversible pre-acceptance block (%s)", async (blockedReason) => {
        const owner = await createAccount("pending-action-provider-rejected");
        const session = await createSession(owner.id);
        const localId = `pending-action-provider-rejected-${randomUUID()}`;
        await enqueuePendingMessage({
            actorUserId: owner.id,
            sessionId: session.id,
            localId,
            ciphertext: "cipher-pending-action-provider-rejected",
            requestedAction: { v: 1, kind: "send_now" },
        });
        await blockPendingDelivery({
            actorUserId: owner.id,
            sessionId: session.id,
            localId,
            reason: blockedReason,
        });
        await db.sessionPendingMessage.update({
            where: { sessionId_localId: { sessionId: session.id, localId } },
            data: { providerAction: "interrupt_and_send" },
        });

        await expect(updatePendingRequestedAction({
            actorUserId: owner.id,
            sessionId: session.id,
            localId,
            requestedAction: { v: 1, kind: "send_now" },
        })).resolves.toMatchObject({
            ok: true,
            didUpdate: true,
            pendingBlockedCount: 0,
        });
        await expect(db.sessionPendingMessage.findUniqueOrThrow({
            where: { sessionId_localId: { sessionId: session.id, localId } },
            select: { requestedAction: true, providerAction: true, deliveryState: true, deliveryBlockedReason: true },
        })).resolves.toEqual({
            requestedAction: { v: 1, kind: "send_now" },
            providerAction: null,
            deliveryState: null,
            deliveryBlockedReason: null,
        });
    });

    it.each([
        { name: "a person sends a refused message again", refused: true, person: true, marked: true },
        { name: "something else sends a refused message again", refused: true, person: false, marked: false },
        { name: "a person sends a waiting message now", refused: false, person: true, marked: false },
    ])("tells the computer whether $name", async ({ refused, person, marked }) => {
        const owner = await createAccount("pending-sent-again");
        const session = await createSession(owner.id);
        const localId = `pending-sent-again-${randomUUID()}`;
        const input = { actorUserId: owner.id, sessionId: session.id, localId };
        await enqueuePendingMessage({ ...input, ciphertext: "unchanged" });
        if (refused) await blockPendingDelivery({ ...input, reason: "provider_rejected_before_acceptance" });
        const press = (kind: "send_now" | "steer_now", byPerson: boolean) => updatePendingRequestedActionWithAuthentication({ ...input,
            requestedAction: { v: 1, kind }, authentication: { ...authentication, ...(byPerson ? { verifiedPresentAccountCredential: true } : {}) } });
        expect(await press("steer_now", person)).toMatchObject({ ok: true, requestedAction: { v: 1, kind: "steer_now" } });
        // A second press before the computer takes it changes nothing about that.
        expect(await press("send_now", person)).toMatchObject({ ok: true, requestedAction: { v: 1, kind: "send_now" } });
        expect(await listPendingMessages(input)).toMatchObject({ pending: [{ requestedAction: { v: 1, kind: "send_now" } }] });
        const claimed = await materializeNextPendingMessage({ actorUserId: owner.id, sessionId: session.id });
        if (!claimed.ok || !claimed.didMaterialize) throw new Error("Expected the message to be claimed");
        expect(claimed.message).toMatchObject({ localId, content: { t: "encrypted", c: "unchanged" }, requestedAction: { v: 1, kind: "send_now" } });
        expect(serializePendingMaterializedMessage(claimed.message).sentAgainAfterRefusal).toBe(marked ? true : undefined);
        // Once the Agent takes it, it stands in the conversation like any other message.
        expect(await resolveAcceptedPendingDelivery(input)).toMatchObject({ ok: true, didResolve: true });
        expect(await db.sessionMessage.count({ where: { sessionId: session.id, localId } })).toBe(1);
    });

    it.each([
        { name: "a start its settings didn't allow", reason: "resume_failed", code: "agent_tool_list_unsupported", marked: true },
        { name: "a mode its writer may not use", reason: "permission_mode_not_granted", marked: true },
        { name: "a start that failed for another reason", reason: "resume_failed", code: "agent_signed_out", marked: false },
        { name: "its writer's own choice", reason: undefined, marked: false },
        { name: "a refusal, queued again by something else", reason: "permission_mode_not_granted", by: "agent", marked: false },
        { name: "a refusal, queued again with a limited token", reason: "permission_mode_not_granted", by: "limited token", marked: false },
    ])("tells the computer whether a re-queued message was refused: not sent because of $name", async ({ reason, code, by, marked }) => {
        const owner = await createAccount("pending-requeued");
        const session = await createSession(owner.id);
        const localId = `pending-requeued-${randomUUID()}`;
        const input = { actorUserId: owner.id, sessionId: session.id, localId };
        const requestedAction = { v: 1, kind: "enqueue" } as const;
        await enqueuePendingMessage({ ...input, ciphertext: "unchanged", requestedAction });
        const person = { ...authentication, verifiedPresentAccountCredential: true as const };
        const putAwayAndQueueAgain = async (asker: typeof authentication, why: typeof reason) => {
            expect(await discardPendingMessageWithAuthentication({ ...input, authentication, reason: why,
                ...(code ? { errorDetail: { kind: "launch_error", code } } : {}) })).toMatchObject({ ok: true });
            expect(await restorePendingMessageWithAuthentication({ ...input, authentication: asker })).toMatchObject({ ok: true, pendingCount: 1 });
        };
        // An earlier press of a person doesn't count for somebody else's.
        if (by) await putAwayAndQueueAgain(person, reason);
        await putAwayAndQueueAgain(by === "agent" ? authentication : by === "limited token"
            ? { ...person, callerInputConstraints: { models: null, permissionModes: ["read-only"] } } : person, reason);
        const claimed = await materializeNextPendingMessage({ actorUserId: owner.id, sessionId: session.id });
        if (!claimed.ok || !claimed.didMaterialize) throw new Error("Expected the message to be claimed");
        expect(claimed.message).toMatchObject({ localId, content: { t: "encrypted", c: "unchanged" }, requestedAction });
        expect(serializePendingMaterializedMessage(claimed.message).sentAgainAfterRefusal).toBe(marked ? true : undefined);
    });

    it("repairs an orphaned provider claim when the user explicitly retries the row", async () => {
        const owner = await createAccount("pending-action-orphaned-claim");
        const session = await createSession(owner.id);
        const localId = `pending-action-orphaned-claim-${randomUUID()}`;
        await enqueuePendingMessage({
            actorUserId: owner.id,
            sessionId: session.id,
            localId,
            ciphertext: "cipher-pending-action-orphaned-claim",
            requestedAction: { v: 1, kind: "send_now" },
        });
        await db.sessionPendingMessage.update({
            where: { sessionId_localId: { sessionId: session.id, localId } },
            data: { providerAction: "interrupt_and_send" },
        });

        await expect(updatePendingRequestedAction({
            actorUserId: owner.id,
            sessionId: session.id,
            localId,
            requestedAction: { v: 1, kind: "send_now" },
        })).resolves.toMatchObject({ ok: true, didUpdate: true });
        await expect(db.sessionPendingMessage.findUniqueOrThrow({
            where: { sessionId_localId: { sessionId: session.id, localId } },
            select: { requestedAction: true, providerAction: true, deliveryState: true },
        })).resolves.toEqual({
            requestedAction: { v: 1, kind: "send_now" },
            providerAction: null,
            deliveryState: null,
        });
    });

    it("reopens a runtime-disposed-before-delivery row through an explicit action retry", async () => {
        const owner = await createAccount("pending-action-runtime-disposed");
        const session = await createSession(owner.id);
        const localId = `pending-action-runtime-disposed-${randomUUID()}`;
        await enqueuePendingMessage({
            actorUserId: owner.id,
            sessionId: session.id,
            localId,
            ciphertext: "cipher-pending-action-runtime-disposed",
            requestedAction: { v: 1, kind: "send_now" },
        });
        await blockPendingDelivery({
            actorUserId: owner.id,
            sessionId: session.id,
            localId,
            reason: "runtime_disposed_before_delivery",
        });

        await expect(updatePendingRequestedAction({
            actorUserId: owner.id,
            sessionId: session.id,
            localId,
            requestedAction: { v: 1, kind: "send_now" },
        })).resolves.toMatchObject({
            ok: true,
            didUpdate: true,
            pendingBlockedCount: 0,
        });
        await expect(db.sessionPendingMessage.findUniqueOrThrow({
            where: { sessionId_localId: { sessionId: session.id, localId } },
            select: { requestedAction: true, deliveryState: true, deliveryBlockedReason: true },
        })).resolves.toEqual({
            requestedAction: { v: 1, kind: "send_now" },
            deliveryState: null,
            deliveryBlockedReason: null,
        });
    });

    it.each([
        { lost: 'A', secondSteer: false, requestedAction: 'steer_if_active' },
        { lost: 'A', secondSteer: true, requestedAction: 'send_now' },
        { lost: 'A', secondSteer: true, requestedAction: 'steer_if_active' },
        { lost: 'B', secondSteer: true, requestedAction: 'steer_if_active' },
    ] as const)('rejoins a lost claim for $requestedAction $lost (second input: $secondSteer)', async ({ lost, secondSteer, requestedAction }) => {
        const providerAction = requestedAction === 'send_now' ? 'interrupt_and_send' : 'steer';
        harness.resetEnv({ HAPPIER_FEATURE_ENCRYPTION__STORAGE_POLICY: 'optional' });
        const owner = await db.account.create({ data: { ...createSignedAccountContentBinding(), encryptionMode: 'plain' } });
        const session = await createSession(owner.id);
        const homeId = await getOrCreateServerIdentityId();
        const token = await auth.createToken(owner.id, undefined, { signIn: { none: 'readiness' }, kind: 'account', authority: 'present_user' });
        const socket = createAuthenticatedFakeSocket({ id: randomUUID(), data: { userId: owner.id, authTokenKind: 'account' } });
        const machineId = randomUUID();
        const installationId = randomUUID();
        await db.machine.create({ data: { id: machineId, accountId: owner.id, installationId,
            metadata: encodePlainMachineStoredContent({}), dataEncryptionKey: decodeBase64(MACHINE_PLAIN_DATA_KEY_MARKER) } });
        const machineSocket = createAuthenticatedFakeSocket({ id: randomUUID(), data: {
            userId: owner.id, clientType: 'machine-scoped', machineId, verifiedMachineInstallationId: installationId,
            accountStoredContentCompatibility: { supportsCurrentProtocol: true },
        } });
        registerMachineOperationCapabilitiesHandler(owner.id,
            machineSocket as unknown as Parameters<typeof registerMachineOperationCapabilitiesHandler>[1], {});
        const publishCapabilities = getSocketHandler(machineSocket, MACHINE_UPDATE_OPERATION_PROTOCOL_CAPABILITIES_EVENT_V1);
        const revision = await new Promise<unknown>(resolve => {
            void publishCapabilities({ machineId, capabilities: CURRENT_MACHINE_OPERATION_PROTOCOL_CAPABILITIES_V1 }, resolve);
        });
        expect(revision).toMatchObject({ v: 1, result: 'success', revision: 1 });
        await db.accessKey.create({ data: { accountId: owner.id, machineId, sessionId: session.id, data: 'fixture-access' } });
        await db.session.update({ where: { id: session.id }, data: { encryptionMode: 'plain',
            metadata: JSON.stringify(createTestMetadata({ machineId, permissionMode: 'default' })) } });
        const binding = { accountId: owner.id, sessionId: session.id, machineId };
        const presence = createSessionPublisherPresence();
        const publisher = await presence.registerPublisher({ socket, binding,
            completeActivitySnapshot: { state: 'active', activeCount: 1 } });
        if (publisher.status !== 'registered') throw new Error(JSON.stringify(publisher));
        const connection = { connectionType: 'session-scoped' as const, socket, userId: owner.id,
            sessionId: session.id, machineId } as unknown as Parameters<typeof sessionUpdateHandler>[2];
        sessionUpdateHandler(owner.id, socket as unknown as Parameters<typeof sessionUpdateHandler>[1], connection,
            { presence, binding });
        const features = FeaturesResponseSchema.parse({ features: {}, capabilities: {
            encryption: { storagePolicy: 'optional', allowAccountOptOut: true, defaultAccountMode: 'plain' },
            session: { pendingInput: { protocolVersion: 5 }, runtimeActivity: { protocolVersion: 2 }, publisherAuthority: { protocolVersion: 1 } },
        } });
        const httpRequests: string[] = [];
        await withAuthenticatedTestApp(app => {
            app.addHook('onSend', async (request, reply, payload) => {
                const route = request.routeOptions.url ?? request.url;
                const body = request.method === 'POST' && route.endsWith('/pending') && reply.statusCode === 400
                    && typeof payload === 'string' ? JSON.parse(payload) : null;
                httpRequests.push(`${request.method} ${route} ${reply.statusCode}${body ? ` ${JSON.stringify({
                    code: body.code, error: body.error, message: body.message,
                })}` : ''}`);
            });
            machinesRoutes(app);
            registerSessionListingRoutes(app);
            registerSessionMessageRoutes(app);
            registerAccountEncryptionRoutes(app);
            sessionPendingRoutes(app);
        }, async app => {
            const origin = 'https://steer-claim-reply.test';
            const restore = installAxiosFastifyAdapter({ app, origin });
            vi.stubGlobal('fetch', async () => Response.json(features));
            try {
                await runWithServerHttpBaseUrl(origin, async () => {
                    const credentials = { token, encryption: null };
                    const executor = createActionExecutor(createCliActionDeps({ credentials, token: credentials.token,
                        sessionId: session.id, serverId: homeId, serverHttpBaseUrl: origin }));
                    const send = async (label: string) => {
                        const localId = `lost-steer-${label}-${randomUUID()}`;
                        const result = await executor.execute('session.message.send', { sessionId: session.id,
                            localId, message: `Steer ${label}`, reply: 'none', requestedAction: { v: 1, kind: requestedAction } },
                        { surface: 'cli', authority: 'present_user', defaultSessionId: session.id, actionCaller: { kind: 'host' } });
                        if (!result.ok || !result.result || typeof result.result !== 'object' || !('status' in result.result) || result.result.status !== 'accepted') {
                            throw new Error(JSON.stringify({ result, httpRequests }));
                        }
                        expect(result).toMatchObject({ ok: true, result: { status: 'accepted', localId } });
                        return localId;
                    };
                    const a = await send('A');
                    const b = secondSteer ? await send('B') : undefined;
                    const lostLocalId = lost === 'A' ? a : b;
                    if (!lostLocalId) throw new Error('Expected the lost steer to be queued');
                    let repliesUntilLoss = lost === 'A' ? 1 : 2;
                    const runner = createApiSessionSocketStub({ connected: true, emitWithAck: async (event, input) => {
                        let response: unknown;
                        await getSocketHandler(socket, event)(input, (value: unknown) => { response = value; });
                        if (--repliesUntilLoss === 0) {
                            expect(response).toMatchObject({ ok: true, didMaterialize: true, message: { localId: lostLocalId } });
                            throw Object.assign(new Error('Claim committed but the reply was lost'), { code: 'socket_ack_timeout' });
                        }
                        return response;
                    } });
                    const claim = (custodyLocalIds: readonly string[] = [], acceptedCustodyLocalIds?: readonly string[]) => {
                        const custody = { custodyLocalIds, acceptedCustodyLocalIds };
                        return materializeNextPendingQueueV2Message({
                        token: credentials.token, sessionId: session.id, socket: runner, deliveryStateOptIn: true,
                        deliveryTiming: 'after_foreground_ready', foregroundState: 'active_steerable',
                        expectedRuntimeActivityRevision: publisher.activity.projection.runtimeActivityRevision, ...custody,
                        });
                    };
                    if (lost === 'A') await expect(claim()).rejects.toThrow('Claim committed but the reply was lost');
                    const first = await claim();
                    expect(first).toMatchObject({ didMaterialize: true, message: { localId: a, providerAction } });
                    if (!first.message) throw new Error('Missing returned steer custody');
                    // The successful claim is the runner's only source of held custody.
                    const held = [first.message.localId];
                    if (lost === 'B') await expect(claim(held)).rejects.toThrow('Claim committed but the reply was lost');
                    await expect(db.sessionPendingMessage.findUniqueOrThrow({
                        where: { sessionId_localId: { sessionId: session.id, localId: lostLocalId } },
                    })).resolves.toMatchObject({ deliveryState: 'delivering', providerAction });
                    if (requestedAction === 'send_now') {
                        await expect(claim(held)).resolves.toMatchObject({ didMaterialize: true, message: { localId: a } });
                        await expect(claim(held, [a])).resolves.toMatchObject({
                            didMaterialize: true, message: { localId: b, providerAction: 'interrupt_and_send' },
                            custodyDeliveryStatuses: [{ localId: a, deliveryStatus: { status: 'delivering', detail: 'awaiting_acceptance' } }],
                        });
                        await expect(db.sessionMessage.count({ where: { sessionId: session.id, localId: a } })).resolves.toBe(0);
                        return;
                    }
                    const next = await claim(held);
                    if (b) expect(next).toMatchObject({ didMaterialize: true, message: { localId: b, providerAction } });
                    else expect(next).toMatchObject({ didMaterialize: false });
                });
            } finally {
                vi.unstubAllGlobals();
                restore();
            }
        }, { authentication: 'real' });
    });

    it("claims a second Send Now only after the publisher witnesses acceptance of its first claim", async () => {
        const owner = await createAccount("accepted-send-now-owner");
        const session = await createSession(owner.id);
        const scope = { actorUserId: owner.id, sessionId: session.id };
        const first = `first-${randomUUID()}`;
        const second = `second-${randomUUID()}`;
        const enqueue = (localId: string, kind: "send_now" | "steer_if_active") => enqueuePendingMessage({
            ...scope, localId, ciphertext: "ciphertext", requestedAction: { v: 1, kind },
        });
        await expect(enqueue(first, "send_now")).resolves.toMatchObject({ ok: true });
        const claim = { ...scope, foregroundState: "active_steerable" as const };
        await expect(materializeNextPendingMessage(claim)).resolves.toMatchObject({
            ok: true, didMaterialize: true, message: { localId: first, providerAction: "interrupt_and_send" },
        });
        const witnessedClaim = { ...claim, custodyLocalIds: [first], acceptedCustodyLocalIds: [first] };
        const automatic = `automatic-${randomUUID()}`;
        await expect(enqueue(automatic, "steer_if_active")).resolves.toMatchObject({ ok: true });
        await expect(materializeNextPendingMessage(witnessedClaim)).resolves.toMatchObject({
            ok: true, didMaterialize: false, deferredReason: 'waiting_for_predecessor',
        });
        await expect(enqueue(second, "send_now")).resolves.toMatchObject({ ok: true });
        await expect(materializeNextPendingMessage({ ...claim, custodyLocalIds: [first] })).resolves.toMatchObject({
            ok: true, didMaterialize: true, message: { localId: first },
        });
        await expect(materializeNextPendingMessage(witnessedClaim)).resolves.toMatchObject({
            ok: true, didMaterialize: true, message: { localId: second, providerAction: "interrupt_and_send" },
        });
        await expect(db.sessionMessage.count({ where: { sessionId: session.id, localId: first } })).resolves.toBe(0);

        const queued = `queued-${randomUUID()}`;
        await expect(enqueuePendingMessage({ ...scope, localId: queued, ciphertext: "ciphertext" })).resolves.toMatchObject({ ok: true });
        await expect(materializeNextPendingMessage({
            ...scope, custodyLocalIds: [first, second], acceptedCustodyLocalIds: [first, second],
        })).resolves.toMatchObject({ ok: true, didMaterialize: false, deferredReason: 'waiting_for_predecessor' });
    });

    it("pipelines steer claims behind unresolved steer claims while the foreground turn is steerable", async () => {
        const owner = await createAccount("steer-pipeline-owner");
        const session = await createSession(owner.id);
        const steerLocalIds = ["a", "b", "c"].map((suffix) => `steer-pipeline-${suffix}-${randomUUID()}`);
        for (const localId of steerLocalIds) {
            await enqueuePendingMessage({
                actorUserId: owner.id,
                sessionId: session.id,
                localId,
                ciphertext: `cipher-${localId}`,
                requestedAction: { v: 1, kind: "steer_if_active" },
            });
        }
        const held: string[] = [];
        const claim = (foregroundState: "ready" | "active_steerable") => materializeNextPendingMessage({
            actorUserId: owner.id,
            sessionId: session.id,
            custodyLocalIds: held,
            deliveryState: "provider",
            foregroundState,
        });

        // Each steer reaches the provider's own steer queue without waiting for the previous one
        // to be accepted at the provider's next input boundary.
        for (const localId of steerLocalIds) {
            const claimed = await claim("active_steerable");
            expect(claimed).toMatchObject({ ok: true, didMaterialize: true, message: { localId, providerAction: "steer" } });
            if (!claimed.ok || !claimed.didMaterialize) throw new Error('Pending claim did not return custody');
            held.push(claimed.message.localId);
        }
        await expect(claim("active_steerable")).resolves.toMatchObject({ ok: true, didMaterialize: false });
        // Once steering is no longer possible, the unresolved claim is rejoined before any new work.
        await expect(claim("ready")).resolves.toMatchObject({
            ok: true,
            didMaterialize: true,
            message: { localId: steerLocalIds[0], providerAction: "steer" },
        });
    });

    it.each(["ordinary Session", "kept Run"] as const)("delivers a refused conditional steer in the %s before later steers", async destination => {
        const owner = await createAccount("conditional-steer-fallback-owner");
        const session = await createSession(owner.id);
        const localId = `conditional-steer-fallback-${randomUUID()}`;
        const scope = { actorUserId: owner.id, sessionId: session.id };
        const publisher = await createCurrentPendingPublisher({ accountId: owner.id, sessionId: session.id });
        const target = destination === "kept Run"
            ? { targetExecutionRunId: "kept-run", expectedSidechainId: "kept-sidechain" }
            : {};
        if (target.targetExecutionRunId) {
            await db.machine.update({ where: { id: publisher.machineId }, data: {
                installationId: 'steerkeep-installation',
                operationProtocolCapabilities: { sessionInputAdmission: { protocolVersions: [1, 2] } },
                operationProtocolCapabilitiesRevision: 1,
            } });
        }
        const activity = createHostRuntimeActivityProjection({
            sessionId: session.id,
            agentRuntimeApplicability: "not_applicable",
            enqueueRegisteredSessionStateFieldMutation: async mutation => {
                if (mutation.op.kind !== "set") throw new Error("expected an Activity snapshot");
                const result = await publisher.presence.publishSnapshot({
                    socket: publisher.socket, binding: publisher, completeSnapshot: mutation.op.value,
                });
                expect(["applied", "unchanged"]).toContain(result.status);
            },
        });
        onTestFinished(() => activity.dispose());
        await activity.bindExecutionRuns().observeSnapshot({ state: "active", activeCount: 1 });
        const enqueue = (id: string, kind: "enqueue" | "steer_if_active" | "steer_now") => enqueuePendingMessage({
            ...scope, targetExecutionRunId: target.targetExecutionRunId, targetMachineId: publisher.machineId,
            localId: id, ciphertext: `cipher-${id}`, requestedAction: { v: 1, kind },
        });
        const claimNext = (foregroundState: "active_steerable" | "ready") => materializeNextPendingMessage({
            ...scope, ...target, publisherAuthority: publisher, deliveryState: "provider",
            deliveryTiming: "after_runtime_idle", foregroundState,
        });
        await expect(enqueue("queue-on-purpose", "enqueue")).resolves.toMatchObject({ ok: true });
        await expect(enqueue(localId, "steer_if_active")).resolves.toMatchObject({ ok: true });
        const claim = await claimNext("active_steerable");
        expect(claim).toMatchObject({
            ok: true,
            didMaterialize: true,
            message: {
                localId,
                requestedAction: { v: 1, kind: "steer_if_active" },
                providerAction: "steer",
            },
        });

        const returnSteer = () => blockPendingDelivery({
            ...scope, ...target, publisherAuthority: publisher, localId, reason: "conditional_steer_unavailable",
        });
        await expect(returnSteer()).resolves.toMatchObject({ ok: true, didUpdate: true, pendingBlockedCount: 0 });
        await expect(returnSteer()).resolves.toMatchObject({ ok: true, didUpdate: false, pendingBlockedCount: 0 });
        const accept = (id: string) => resolveAcceptedPendingDelivery({
            ...scope, ...target, publisherAuthority: publisher, localId: id,
        });

        const laterId = "later-steer";
        await expect(enqueue(laterId, "steer_if_active")).resolves.toMatchObject({ ok: true });
        await expect.soft(claimNext("active_steerable")).resolves.toMatchObject({
            ok: true, didMaterialize: false, deferredReason: "waiting_for_foreground_turn",
        });
        await expect(enqueue("explicit-steer", "steer_now")).resolves.toMatchObject({ ok: true });
        await expect(claimNext("active_steerable")).resolves.toMatchObject({
            ok: true, didMaterialize: true, message: { localId: "explicit-steer", providerAction: "steer" },
        });
        await expect(accept("explicit-steer")).resolves.toMatchObject({ ok: true, didResolve: true });
        await expect(claimNext("ready")).resolves.toMatchObject({
            ok: true, didMaterialize: true, message: {
                localId, providerAction: "send", requestedAction: { v: 1, kind: "steer_if_active" },
            },
        });
        await expect(accept(localId)).resolves.toMatchObject({ ok: true, didResolve: true });
        await expect(claimNext("active_steerable")).resolves.toMatchObject({
            ok: true, didMaterialize: true, message: { localId: laterId, providerAction: "steer" },
        });
        await expect(accept(laterId)).resolves.toMatchObject({ ok: true, didResolve: true });
        await expect(claimNext("active_steerable")).resolves.toMatchObject({
            ok: true, didMaterialize: false, deferredReason: "waiting_for_foreground_turn",
        });
        await expect(claimNext("ready")).resolves.toMatchObject(target.targetExecutionRunId
            ? { ok: true, didMaterialize: true, message: { localId: "queue-on-purpose", providerAction: "send" } }
            : { ok: true, didMaterialize: false, deferredReason: "waiting_for_runtime_activity" });
    });

    it("keeps an explicit steer strict when steering is unavailable before provider effect", async () => {
        const owner = await createAccount("explicit-steer-unavailable-owner");
        const session = await createSession(owner.id);
        const localId = `explicit-steer-unavailable-${randomUUID()}`;

        await enqueuePendingMessage({
            actorUserId: owner.id,
            sessionId: session.id,
            localId,
            ciphertext: "cipher-explicit-steer-unavailable",
            requestedAction: { v: 1, kind: "steer_now" },
        });
        await materializeNextPendingMessage({
            actorUserId: owner.id,
            sessionId: session.id,
            deliveryState: "provider",
            foregroundState: "active_steerable",
        });

        await expect(blockPendingDelivery({
            actorUserId: owner.id,
            sessionId: session.id,
            localId,
            reason: "conditional_steer_unavailable",
        })).resolves.toEqual({
            ok: false,
            error: "delivery-settlement-conflict",
        });
        await expect(blockPendingDelivery({
            actorUserId: owner.id,
            sessionId: session.id,
            localId,
            reason: "steering_unavailable",
        })).resolves.toMatchObject({
            ok: true,
            didUpdate: true,
            pendingBlockedCount: 1,
        });
    });

    it("rejects a physical SQL-null requested action after the persistence contraction", async () => {
        const owner = await createAccount("pending-action-physical-null");
        const session = await createSession(owner.id);
        const localId = `pending-action-physical-null-${randomUUID()}`;
        await enqueuePendingMessage({
            actorUserId: owner.id,
            sessionId: session.id,
            localId,
            ciphertext: "cipher-pending-action-physical-null",
        });
        await expect(db.$executeRawUnsafe(
            'UPDATE "SessionPendingMessage" SET "requestedAction" = NULL WHERE "sessionId" = ? AND "localId" = ?',
            session.id,
            localId,
        )).rejects.toThrow();
        await expect(db.sessionPendingMessage.findUniqueOrThrow({
            where: { sessionId_localId: { sessionId: session.id, localId } },
            select: { requestedAction: true },
        })).resolves.toEqual({ requestedAction: { v: 1, kind: "enqueue" } });
    });

    it("enqueues one pending message after a rolled-back transaction conflict", async () => {
        const owner = await createAccount("pending-enqueue-conflict");
        const session = await createSession(owner.id);
        const localId = `pending-enqueue-conflict-${randomUUID()}`;
        harness.resetEnv({ HAPPIER_DB_TX_MAX_RETRIES: "1", HAPPIER_DB_TX_RETRY_BASE_DELAY_MS: "0" });
        const originalTransaction = db.$transaction;
        let attempts = 0;
        // Inject a conflict at the real Prisma transaction boundary after the
        // enqueue writes: the database rolls them back before inTx retries.
        db.$transaction = new Proxy(originalTransaction, {
            apply(target, thisArg, args) {
                const operation: unknown = args[0];
                if (typeof operation !== "function") return Reflect.apply(target, thisArg, args);
                return Reflect.apply(target, thisArg, [async (tx: object) => {
                    const result: unknown = await Reflect.apply(operation, undefined, [tx]);
                    if (++attempts === 1) {
                        throw Object.assign(new Error("Transaction failed due to a write conflict or a deadlock."), { code: "P2034" });
                    }
                    return result;
                }, ...args.slice(1)]);
            },
        });
        try {
            await expect(enqueuePendingMessage({ actorUserId: owner.id, sessionId: session.id, localId,
                ciphertext: "cipher-pending-enqueue-conflict" })).resolves.toMatchObject({ ok: true, didWrite: true });
            expect(attempts).toBe(2);
        } finally {
            db.$transaction = originalTransaction;
            harness.restoreEnv();
        }
        expect(await db.sessionPendingMessage.count({ where: { sessionId: session.id, localId } })).toBe(1);
        expect(await db.session.findUniqueOrThrow({ where: { id: session.id }, select: {
            pendingQueueSeq: true, pendingCount: true, pendingVersion: true,
        } })).toEqual({ pendingQueueSeq: 1, pendingCount: 1, pendingVersion: 1 });
        await expect(enqueuePendingMessage({ actorUserId: owner.id, sessionId: session.id, localId,
            ciphertext: "cipher-pending-enqueue-conflict" })).resolves.toMatchObject({ ok: true, didWrite: false });
    });

    it("keeps the originally observed action revision stale when a transaction callback is retried", async () => {
        const owner = await createAccount("pending-action-retry-race");
        const session = await createSession(owner.id);
        const localId = `pending-action-retry-race-${randomUUID()}`;
        await enqueuePendingMessage({
            actorUserId: owner.id,
            sessionId: session.id,
            localId,
            ciphertext: "cipher-pending-action-retry-race",
        });

        const pendingMessageDelegate = db.sessionPendingMessage;
        const originalUpdateMany = pendingMessageDelegate.updateMany;
        const realUpdateMany = originalUpdateMany.bind(pendingMessageDelegate);
        const realTransaction = db.$transaction.bind(db);
        let injectedWinner = false;
        db.$transaction = (async (callback: unknown) => {
            if (typeof callback !== "function") throw new Error("expected interactive transaction callback");
            return await callback(db);
        }) as typeof db.$transaction;
        pendingMessageDelegate.updateMany = (async (
            args: Parameters<typeof realUpdateMany>[0],
        ) => {
            if (!injectedWinner) {
                injectedWinner = true;
                const observed = await db.sessionPendingMessage.findUniqueOrThrow({
                    where: { sessionId_localId: { sessionId: session.id, localId } },
                    select: { updatedAt: true },
                });
                await db.sessionPendingMessage.update({
                    where: { sessionId_localId: { sessionId: session.id, localId } },
                    data: {
                        requestedAction: { v: 1, kind: "steer_now" },
                        updatedAt: new Date(observed.updatedAt.getTime() + 1),
                    },
                });
                throw Object.assign(new Error("retry after concurrent winner"), { code: "P2034" });
            }
            return await realUpdateMany(args);
        // Prisma's delegate advertises PrismaPromise, while this retry fixture intentionally
        // interposes an ordinary async rejection at the genuine database boundary.
        }) as any;

        try {
            await expect(updatePendingRequestedAction({
                actorUserId: owner.id,
                sessionId: session.id,
                localId,
                requestedAction: { v: 1, kind: "steer_now" },
            })).resolves.toEqual({ ok: false, error: "action-conflict" });
        } finally {
            pendingMessageDelegate.updateMany = originalUpdateMany;
            db.$transaction = realTransaction;
        }

        await expect(db.sessionPendingMessage.findUniqueOrThrow({
            where: { sessionId_localId: { sessionId: session.id, localId } },
            select: { requestedAction: true },
        })).resolves.toEqual({ requestedAction: { v: 1, kind: "steer_now" } });
    });

    it.each(["enqueue", "send_now"] as const)(
        "releases a proven pre-effect steering block regardless of stale %s origin intent",
        async (originKind) => {
            const owner = await createAccount(`pending-action-origin-${originKind}`);
            const session = await createSession(owner.id);
            const localId = `pending-action-origin-${originKind}-${randomUUID()}`;
            await enqueuePendingMessage({
                actorUserId: owner.id,
                sessionId: session.id,
                localId,
                ciphertext: `cipher-pending-action-origin-${originKind}`,
                requestedAction: { v: 1, kind: originKind },
            });
            await db.sessionPendingMessage.update({
                where: { sessionId_localId: { sessionId: session.id, localId } },
                data: { deliveryState: "blocked", deliveryBlockedReason: "steering_unavailable" },
            });

            await expect(updatePendingRequestedAction({
                actorUserId: owner.id,
                sessionId: session.id,
                localId,
                requestedAction: { v: 1, kind: "send_now" },
            })).resolves.toMatchObject({ ok: true, didUpdate: true });
            await expect(db.sessionPendingMessage.findUniqueOrThrow({
                where: { sessionId_localId: { sessionId: session.id, localId } },
                select: { requestedAction: true, deliveryState: true, deliveryBlockedReason: true },
            })).resolves.toEqual({
                requestedAction: { v: 1, kind: "send_now" },
                deliveryState: null,
                deliveryBlockedReason: null,
            });
        },
    );

    it("keeps concurrent claim and action mutation ordered by the database compare-and-set", async () => {
        for (let iteration = 0; iteration < 8; iteration += 1) {
            const owner = await createAccount(`pending-action-claim-race-${iteration}`);
            const session = await createSession(owner.id);
            const localId = `pending-action-claim-race-${iteration}-${randomUUID()}`;
            await enqueuePendingMessage({
                actorUserId: owner.id,
                sessionId: session.id,
                localId,
                ciphertext: `cipher-pending-action-claim-race-${iteration}`,
                requestedAction: { v: 1, kind: "steer_if_active" },
            });

            const [claimed, changed] = await Promise.all([
                materializeNextPendingMessage({
                    actorUserId: owner.id,
                    sessionId: session.id,
                    deliveryState: "provider",
                    foregroundState: "active_steerable",
                } as Parameters<typeof materializeNextPendingMessage>[0] & { deliveryState: "provider" }),
                updatePendingRequestedAction({
                    actorUserId: owner.id,
                    sessionId: session.id,
                    localId,
                    requestedAction: { v: 1, kind: "send_now" },
                }),
            ]);

            expect(claimed).toMatchObject({ ok: true, didMaterialize: true, message: { localId } });
            if (!claimed.ok || !claimed.didMaterialize) throw new Error("expected provider claim");
            if (changed.ok) {
                expect(changed.didUpdate).toBe(true);
                expect(claimed.message).toMatchObject({
                    requestedAction: { v: 1, kind: "send_now" },
                    providerAction: "interrupt_and_send",
                });
            } else {
                expect(changed).toEqual({ ok: false, error: "action-conflict" });
                expect(claimed.message).toMatchObject({
                    requestedAction: { v: 1, kind: "steer_if_active" },
                    providerAction: "steer",
                });
            }
        }
    });

    it.each([
        ["delivering", { deliveryState: "delivering", deliveryBlockedReason: null }],
        ["external handoff", { deliveryState: "external_handoff", deliveryBlockedReason: null }],
        ["ambiguous terminal delivery", { deliveryState: "blocked", deliveryBlockedReason: "ambiguous_terminal_delivery" }],
        ["uncertain delivery", { deliveryState: "blocked", deliveryBlockedReason: "delivery_outcome_uncertain" }],
        ["unknown delivery", { deliveryState: "blocked", deliveryBlockedReason: "unknown" }],
    ] as const)("keeps a provider-effect-possible %s row unchanged when an ordinary edit is attempted", async (_label, delivery) => {
        const owner = await createAccount(`pending-edit-fence-${_label}`);
        const session = await createSession(owner.id);
        const localId = `pending-edit-fence-${randomUUID()}`;
        const originalContent = { t: "encrypted" as const, c: `cipher-original-${localId}` };
        await enqueuePendingMessage({
            actorUserId: owner.id,
            sessionId: session.id,
            localId,
            content: originalContent,
        });
        await db.sessionPendingMessage.update({
            where: { sessionId_localId: { sessionId: session.id, localId } },
            data: delivery,
        });
        const before = await db.sessionPendingMessage.findUniqueOrThrow({
            where: { sessionId_localId: { sessionId: session.id, localId } },
            select: { content: true, status: true, deliveryState: true, deliveryBlockedReason: true },
        });

        await expect(updatePendingMessage({
            actorUserId: owner.id,
            sessionId: session.id,
            localId,
            ciphertext: `cipher-mutated-${localId}`,
        })).resolves.toEqual({ ok: false, error: "delivery-settlement-conflict" });

        await expect(db.sessionPendingMessage.findUniqueOrThrow({
            where: { sessionId_localId: { sessionId: session.id, localId } },
            select: { content: true, status: true, deliveryState: true, deliveryBlockedReason: true },
        })).resolves.toEqual(before);
    });

    it("atomically fences external handoff rows from the ordinary materializer and retains them", async () => {
        const owner = await createAccount("external-handoff-owner");
        const session = await createSession(owner.id);
        const localId = `external-handoff-${randomUUID()}`;

        await expect(enqueuePendingMessage({
            actorUserId: owner.id,
            sessionId: session.id,
            localId,
            ciphertext: "cipher-external-handoff",
            deliveryMode: "external_handoff",
        })).resolves.toMatchObject({
            ok: true,
            didWrite: true,
            pending: { localId, deliveryStatus: { status: "external_handoff" } },
        });
        await expect(materializeNextPendingMessage({ actorUserId: owner.id, sessionId: session.id }))
            .resolves.toMatchObject({ ok: true });
        await expect(db.sessionMessage.count({ where: { sessionId: session.id, localId } })).resolves.toBe(0);
        await expect(db.sessionPendingMessage.findUniqueOrThrow({
            where: { sessionId_localId: { sessionId: session.id, localId } },
            select: { status: true, deliveryState: true },
        })).resolves.toEqual({ status: "queued", deliveryState: "external_handoff" });
        await expect(deletePendingMessage({ actorUserId: owner.id, sessionId: session.id, localId }))
            .resolves.toEqual({ ok: false, error: "delivery-settlement-conflict" });
        await expect(db.sessionPendingMessage.count({ where: { sessionId: session.id, localId } })).resolves.toBe(1);
        await expect(updatePendingMessage({
            actorUserId: owner.id,
            sessionId: session.id,
            localId,
            ciphertext: "mutated-external-handoff",
        })).resolves.toEqual({ ok: false, error: "delivery-settlement-conflict" });
        await expect(markPendingDeliveryHandled({ actorUserId: owner.id, sessionId: session.id, localId }))
            .resolves.toMatchObject({ ok: true, didResolve: true, pendingCount: 0 });
        await expect(db.sessionPendingMessage.count({ where: { sessionId: session.id, localId } })).resolves.toBe(0);
        await expect(db.sessionMessage.count({ where: { sessionId: session.id, localId } })).resolves.toBe(1);
    });

    it("atomically suppresses an automatic continuation when queued user input already exists", async () => {
        const owner = await createAccount("conditional-continuation-owner");
        const session = await createSession(owner.id);
        const explicitLocalId = `explicit-input-${randomUUID()}`;
        const continuationLocalId = `connected-service-continuation:${randomUUID()}`;

        await expect(enqueuePendingMessage({
            actorUserId: owner.id,
            sessionId: session.id,
            localId: explicitLocalId,
            ciphertext: "cipher-explicit-input",
            messageRole: "user",
            requestedAction: { v: 1, kind: "send_now" },
        })).resolves.toMatchObject({ ok: true, didWrite: true });

        const enqueueConditionalContinuation = enqueuePendingMessageWithAction as unknown as (
            params: EnqueuePendingMessageParams & Readonly<{
                admissionMode: "continuation_if_no_queued_user_input";
            }>,
        ) => ReturnType<typeof enqueuePendingMessageWithAction>;
        await expect(enqueueConditionalContinuation(withPresentUserAuthentication({
            actorUserId: owner.id,
            sessionId: session.id,
            localId: continuationLocalId,
            ciphertext: "cipher-continuation",
            messageRole: "user",
            requestedAction: { v: 1, kind: "send_now" },
            admissionMode: "continuation_if_no_queued_user_input",
        }))).resolves.toMatchObject({
            ok: true,
            didWrite: false,
            suppressed: true,
        });

        await expect(db.sessionPendingMessage.findMany({
            where: { sessionId: session.id, status: "queued" },
            orderBy: { position: "asc" },
            select: { localId: true, requestedAction: true },
        })).resolves.toEqual([
            { localId: explicitLocalId, requestedAction: { v: 1, kind: "send_now" } },
        ]);
    });

    it("stores a continuation behind a blocked message, which starts nothing by itself", async () => {
        const owner = await createAccount("blocked-continuation-owner");
        const session = await createSession(owner.id);
        const blockedLocalId = `blocked-input-${randomUUID()}`;
        const continuationLocalId = `connected-service-continuation:${randomUUID()}`;
        await expect(enqueuePendingMessage({
            actorUserId: owner.id,
            sessionId: session.id,
            localId: blockedLocalId,
            ciphertext: "cipher-blocked-input",
            messageRole: "user",
            requestedAction: { v: 1, kind: "enqueue" },
        })).resolves.toMatchObject({ ok: true, didWrite: true });
        await expect(blockPendingDelivery({ actorUserId: owner.id, sessionId: session.id, localId: blockedLocalId,
            reason: "session_input_target_unavailable" })).resolves.toMatchObject({ ok: true });

        await expect(enqueuePendingMessageWithAction(withPresentUserAuthentication({
            actorUserId: owner.id,
            sessionId: session.id,
            localId: continuationLocalId,
            ciphertext: "cipher-continuation",
            messageRole: "user",
            requestedAction: { v: 1, kind: "send_now" },
            admissionMode: "continuation_if_no_queued_user_input",
        }))).resolves.toMatchObject({ ok: true, didWrite: true, pending: { localId: continuationLocalId } });
        await expect(db.sessionPendingMessage.findMany({
            where: { sessionId: session.id, status: "queued" },
            orderBy: { position: "asc" },
            select: { localId: true, deliveryState: true },
        })).resolves.toEqual([
            { localId: blockedLocalId, deliveryState: "blocked" },
            { localId: continuationLocalId, deliveryState: null },
        ]);
    });

    it("rejoins an already-committed continuation even after newer explicit input arrives", async () => {
        const owner = await createAccount("committed-continuation-rejoin-owner");
        const session = await createSession(owner.id);
        const continuationLocalId = `connected-service-continuation:${randomUUID()}`;
        const explicitLocalId = `explicit-input-${randomUUID()}`;
        const enqueueConditionalContinuation = enqueuePendingMessageWithAction as unknown as (
            params: EnqueuePendingMessageParams & Readonly<{
                admissionMode: "continuation_if_no_queued_user_input";
            }>,
        ) => ReturnType<typeof enqueuePendingMessageWithAction>;
        const continuation = {
            actorUserId: owner.id,
            sessionId: session.id,
            localId: continuationLocalId,
            ciphertext: "cipher-continuation",
            messageRole: "user" as const,
            requestedAction: { v: 1 as const, kind: "send_now" as const },
            admissionMode: "continuation_if_no_queued_user_input" as const,
        };

        await expect(enqueueConditionalContinuation(withPresentUserAuthentication(continuation))).resolves.toMatchObject({
            ok: true,
            didWrite: true,
        });
        await expect(enqueuePendingMessage({
            actorUserId: owner.id,
            sessionId: session.id,
            localId: explicitLocalId,
            ciphertext: "cipher-explicit-input",
            messageRole: "user",
            requestedAction: { v: 1, kind: "send_now" },
        })).resolves.toMatchObject({ ok: true, didWrite: true });
        await expect(enqueueConditionalContinuation(withPresentUserAuthentication(continuation))).resolves.toMatchObject({
            ok: true,
            didWrite: false,
            pending: { localId: continuationLocalId },
        });

        await expect(db.sessionPendingMessage.findMany({
            where: { sessionId: session.id, status: "queued" },
            orderBy: { position: "asc" },
            select: { localId: true },
        })).resolves.toEqual([
            { localId: continuationLocalId },
            { localId: explicitLocalId },
        ]);
    });

    it("reorders the changed Pending rows with one write to their positions", async () => {
        const owner = await createAccount("pending-batch-reorder");
        const session = await createSession(owner.id);
        const input = { actorUserId: owner.id, sessionId: session.id };
        const localIds = ["first", "second", "third", "fourth"];
        for (const localId of localIds) {
            expect(await enqueuePendingMessage({ ...input, localId, ciphertext: "queued" })).toMatchObject({ ok: true });
        }
        const original = db.$transaction;
        let positionWrites = 0;
        db.$transaction = ((...args: Parameters<typeof db.$transaction>) => {
            const [callback, options] = args;
            if (typeof callback !== "function") return original.apply(db, args);
            return original.call(db, tx => callback(new Proxy(tx, {
                get(target, key) {
                    if (key === "$executeRaw") {
                        return (query: { text?: string }, ...values: unknown[]) => {
                            if (query.text?.includes("SessionPendingMessage")) positionWrites++;
                            return Reflect.apply(target.$executeRaw, target, [query, ...values]);
                        };
                    }
                    if (key === "sessionPendingMessage") {
                        return new Proxy(target.sessionPendingMessage, {
                            get(delegate, method) {
                                if (method === "update" || method === "updateMany") {
                                    return (...parameters: unknown[]) => {
                                        positionWrites++;
                                        return Reflect.apply(Reflect.get(delegate, method), delegate, parameters);
                                    };
                                }
                                return Reflect.get(delegate, method);
                            },
                        });
                    }
                    return Reflect.get(target, key);
                },
            })), options);
        }) as typeof db.$transaction;
        const order = [...localIds].reverse();
        try {
            expect(await reorderPendingMessages({ ...input, orderedLocalIds: order })).toMatchObject({ ok: true, didWrite: true });
            expect(positionWrites).toBe(1);
            expect(await reorderPendingMessages({ ...input, orderedLocalIds: order })).toMatchObject({ ok: true, didWrite: false });
            expect(positionWrites).toBe(1);
            const rows = await db.sessionPendingMessage.findMany({
                where: { sessionId: session.id }, select: { localId: true }, orderBy: { position: "asc" },
            });
            expect(rows.map(row => row.localId)).toEqual(order);
        } finally { db.$transaction = original; }
    });

    it("rejects reordering across an active external-handoff reservation", async () => {
        const owner = await createAccount("external-handoff-reorder-owner");
        const session = await createSession(owner.id);
        const reservedLocalId = `external-handoff-reorder-${randomUUID()}`;
        const queuedLocalId = `queued-after-external-handoff-${randomUUID()}`;

        await expect(enqueuePendingMessage({
            actorUserId: owner.id,
            sessionId: session.id,
            localId: reservedLocalId,
            ciphertext: "cipher-external-handoff-reorder",
            deliveryMode: "external_handoff",
        })).resolves.toMatchObject({
            ok: true,
            pending: { deliveryStatus: { status: "external_handoff" } },
        });
        await expect(enqueuePendingMessage({
            actorUserId: owner.id,
            sessionId: session.id,
            localId: queuedLocalId,
            ciphertext: "cipher-queued-after-external-handoff",
        })).resolves.toMatchObject({ ok: true });

        await expect(reorderPendingMessages({
            actorUserId: owner.id,
            sessionId: session.id,
            orderedLocalIds: [queuedLocalId, reservedLocalId],
        })).resolves.toEqual({ ok: false, error: "invalid-params" });

        await expect(db.sessionPendingMessage.findMany({
            where: { sessionId: session.id, status: "queued" },
            orderBy: [{ position: "asc" }, { localId: "asc" }],
            select: { localId: true, deliveryState: true },
        })).resolves.toEqual([
            { localId: reservedLocalId, deliveryState: "external_handoff" },
            { localId: queuedLocalId, deliveryState: null },
        ]);
    });

    it("allows explicit discard and restore to release an external-handoff reservation", async () => {
        const owner = await createAccount("external-handoff-discard-restore-owner");
        const session = await createSession(owner.id);
        const localId = `external-handoff-discard-restore-${randomUUID()}`;

        await expect(enqueuePendingMessage({
            actorUserId: owner.id,
            sessionId: session.id,
            localId,
            ciphertext: "cipher-external-handoff-discard-restore",
            deliveryMode: "external_handoff",
        })).resolves.toMatchObject({
            ok: true,
            pending: { deliveryStatus: { status: "external_handoff" } },
        });

        await expect(discardPendingMessage({
            actorUserId: owner.id,
            sessionId: session.id,
            localId,
            reason: "user_discarded",
        })).resolves.toMatchObject({ ok: true, pendingCount: 0 });
        await expect(db.sessionPendingMessage.findUniqueOrThrow({
            where: { sessionId_localId: { sessionId: session.id, localId } },
            select: { status: true, deliveryState: true, discardedReason: true },
        })).resolves.toEqual({
            status: "discarded",
            deliveryState: null,
            discardedReason: "user_discarded",
        });

        await expect(restorePendingMessage({
            actorUserId: owner.id,
            sessionId: session.id,
            localId,
        })).resolves.toMatchObject({ ok: true, pendingCount: 1 });
        await expect(db.sessionPendingMessage.findUniqueOrThrow({
            where: { sessionId_localId: { sessionId: session.id, localId } },
            select: { status: true, deliveryState: true, discardedReason: true },
        })).resolves.toEqual({
            status: "queued",
            deliveryState: null,
            discardedReason: null,
        });
    });

    it("rejoins the original encrypted Account POST after host settlement and delivery", async () => {
        const owner = await createAccount("delivered-account-retry-owner");
        const session = await createSession(owner.id);
        const publisherAuthority = await createCurrentPendingPublisher({ accountId: owner.id, sessionId: session.id });
        const localId = "delivered-account-retry";
        const pendingInput = { actorUserId: owner.id, sessionId: session.id, localId, publisherAuthority };
        const payload = { localId, ciphertext: "original-encrypted-request", messageRole: "user",
            requestedAction: { v: 1, kind: "enqueue" } };

        await withAuthenticatedTestApp(sessionPendingRoutes, async app => {
            const post = (body = payload) => app.inject({
                method: "POST", url: `/v2/sessions/${session.id}/pending`,
                headers: { "x-test-user-id": owner.id, "x-test-auth-token-kind": "terminal",
                    "x-test-auth-machine-id": publisherAuthority.machineId },
                payload: body,
            });
            const admitted = await post();
            expect(admitted.statusCode).toBe(200);
            expect(admitted.json()).toMatchObject({ didWrite: true });
            expect(await materializeNextPendingMessage(pendingInput)).toMatchObject({ ok: true, didMaterialize: true });
            // Home sees opaque ciphertext. The publisher replaces the protected
            // request with a newly encrypted authority envelope before delivery.
            expect(await settlePendingInputAdmission({ ...pendingInput, decision: {
                kind: "admit", finalContent: { t: "encrypted", c: "settled-encrypted-authority" },
            } })).toMatchObject({ ok: true, result: { status: "accepted" } });
            const frozenReplay = await post();
            expect(frozenReplay.statusCode).toBe(200);
            expect(frozenReplay.json()).toMatchObject({ didWrite: false, pending: { localId } });
            expect(await resolveAcceptedPendingDelivery({
                ...pendingInput, acceptedDelivery: { t: "encrypted", c: "provider-accepted" },
            })).toMatchObject({ ok: true, didResolve: true });
            const where = { sessionId: session.id, localId };
            const delivered = await db.sessionMessage.findUniqueOrThrow({ where: { sessionId_localId: where } });
            expect(await db.sessionPendingMessage.count({ where })).toBe(0);

            const replay = await post();
            expect.soft(replay.statusCode).toBe(200);
            expect.soft(replay.json()).toMatchObject({
                terminal: true, didWrite: false, message: {
                    id: delivered.id, localId, seq: delivered.seq, deliveryResolution: { kind: "provider_accepted" },
                },
            });
            const conflict = await post({ ...payload, ciphertext: "settled-encrypted-authority" });
            expect(conflict.statusCode).toBe(400);
            expect.soft(conflict.json()).toMatchObject({ code: "session_input_idempotency_conflict" });
            expect(await db.sessionMessage.count({ where: { sessionId: session.id } })).toBe(1);
            expect(await db.sessionPendingMessage.count({ where })).toBe(0);
        });
    });

    it("treats a compatible terminal transcript localId as idempotent and rejects conflicting replay", async () => {
        const owner = await createAccount("terminal-enqueue-owner");
        const session = await createSession(owner.id);
        const localId = `terminal-enqueue-${randomUUID()}`;
        await createCommittedTranscriptMessage({
            sessionId: session.id,
            localId,
            seq: 1,
            messageRole: "user",
            ciphertext: "cipher-terminal",
            deliveryResolution: { v: 1, kind: "manual_handled" },
        });

        const compatibleReplays = await Promise.all([
            enqueuePendingMessage({ actorUserId: owner.id, sessionId: session.id, localId, ciphertext: "cipher-terminal", messageRole: "user" }),
            enqueuePendingMessage({ actorUserId: owner.id, sessionId: session.id, localId, ciphertext: "cipher-terminal", messageRole: "user" }),
        ]);
        expect(compatibleReplays).toEqual([
            expect.objectContaining({
                ok: true,
                didWrite: false,
                terminal: true,
                message: expect.objectContaining({ deliveryResolution: { v: 1, kind: "manual_handled" } }),
            }),
            expect.objectContaining({
                ok: true,
                didWrite: false,
                terminal: true,
                message: expect.objectContaining({ deliveryResolution: { v: 1, kind: "manual_handled" } }),
            }),
        ]);
        await expect(db.sessionPendingMessage.count({ where: { sessionId: session.id, localId } })).resolves.toBe(0);
        await expect(enqueuePendingMessage({ actorUserId: owner.id, sessionId: session.id, localId, ciphertext: "cipher-conflict", messageRole: "user" }))
            .resolves.toEqual({ ok: false, error: "invalid-params" });
        await expect(enqueuePendingMessage({ actorUserId: owner.id, sessionId: session.id, localId, ciphertext: "cipher-terminal", messageRole: "agent" }))
            .resolves.toEqual({ ok: false, error: "invalid-params" });
    });

    it("stores the client PATCH structured-input envelope when a pending attachment edit removes one selection", async () => {
        harness.resetEnv({ HAPPIER_FEATURE_ENCRYPTION__STORAGE_POLICY: "optional" });
        const owner = await createAccount("pending-structured-edit-owner");
        const session = await createSession(owner.id);
        const localId = `pending-structured-edit-${randomUUID()}`;
        const removedAttachment = {
            v: 1,
            instanceId: "issue-42",
            attachment: { pluginId: "acme.issues", localId: "issue" },
            key: "42",
            value: { issueId: 42 },
            presentation: { label: "Issue #42", typeLabel: "Issue" },
        };
        const retainedAttachment = {
            v: 1,
            instanceId: "issue-43",
            attachment: { pluginId: "acme.issues", localId: "issue" },
            key: "43",
            value: { issueId: 43 },
            presentation: { label: "Issue #43", typeLabel: "Issue" },
        };
        const originalContent = {
            t: "plain",
            v: {
                role: "user",
                content: { type: "text", text: "old text" },
                meta: {
                    otherMetadata: "preserved",
                    happierStructuredInputV1: {
                        v: 1,
                        composerAttachments: [removedAttachment, retainedAttachment],
                    },
                },
            },
        } satisfies PrismaJson.SessionPendingMessageContent;
        const editedContent = {
            t: "plain",
            v: {
                role: "user",
                content: { type: "text", text: "edited text" },
                meta: {
                    otherMetadata: "preserved",
                    happierStructuredInputV1: {
                        v: 1,
                        composerAttachments: [retainedAttachment],
                    },
                },
            },
        } satisfies PrismaJson.SessionPendingMessageContent;

        await db.session.update({ where: { id: session.id }, data: { encryptionMode: "plain" } });
        await expect(enqueuePendingMessage({
            actorUserId: owner.id,
            sessionId: session.id,
            localId,
            content: originalContent,
            messageRole: "user",
        })).resolves.toMatchObject({ ok: true });

        await expect(updatePendingMessage({
            actorUserId: owner.id,
            sessionId: session.id,
            localId,
            content: editedContent,
            messageRole: "user",
        })).resolves.toMatchObject({ ok: true });

        await expect(db.sessionPendingMessage.findUniqueOrThrow({
            where: { sessionId_localId: { sessionId: session.id, localId } },
            select: { content: true, messageRole: true },
        })).resolves.toEqual({
            content: editedContent,
            messageRole: "user",
        });
    });

    it("atomically rotates a queued pending localId while preserving its row and queue position", async () => {
        harness.resetEnv({ HAPPIER_FEATURE_ENCRYPTION__STORAGE_POLICY: "optional" });
        const owner = await createAccount("pending-local-id-rotation-owner");
        const session = await createSession(owner.id);
        const localId = `pending-local-id-rotation-${randomUUID()}`;
        const replacementLocalId = `pending-local-id-replacement-${randomUUID()}`;
        const replacementMutationFingerprint = "A".repeat(43);
        const originalContent = {
            t: "plain",
            v: {
                role: "user",
                content: { type: "text", text: "old text" },
            },
        } satisfies PrismaJson.SessionPendingMessageContent;
        const editedContent = {
            t: "plain",
            v: {
                role: "user",
                content: { type: "text", text: "prepared text" },
            },
        } satisfies PrismaJson.SessionPendingMessageContent;

        await db.session.update({ where: { id: session.id }, data: { encryptionMode: "plain" } });
        await expect(enqueuePendingMessage({
            actorUserId: owner.id,
            sessionId: session.id,
            localId,
            content: originalContent,
            messageRole: "user",
        })).resolves.toMatchObject({ ok: true });
        const before = await db.sessionPendingMessage.findUniqueOrThrow({
            where: { sessionId_localId: { sessionId: session.id, localId } },
            select: { id: true, position: true },
        });

        const result = await updatePendingMessage({
            actorUserId: owner.id,
            sessionId: session.id,
            localId,
            replacementLocalId,
            replacementMutationFingerprint,
            content: editedContent,
            messageRole: "user",
        } as Parameters<typeof updatePendingMessage>[0] & {
            replacementLocalId: string;
            replacementMutationFingerprint: string;
        });

        expect(result).toMatchObject({ ok: true, localId: replacementLocalId });
        await expect(db.sessionPendingMessage.findUnique({
            where: { sessionId_localId: { sessionId: session.id, localId } },
            select: { id: true },
        })).resolves.toBeNull();
        await expect(db.sessionPendingMessage.findUniqueOrThrow({
            where: { sessionId_localId: { sessionId: session.id, localId: replacementLocalId } },
            select: {
                id: true,
                position: true,
                content: true,
                messageRole: true,
                predecessorLocalId: true,
                replacementMutationFingerprint: true,
            },
        })).resolves.toEqual({
            id: before.id,
            position: before.position,
            content: editedContent,
            messageRole: "user",
            predecessorLocalId: localId,
            replacementMutationFingerprint,
        });
    });

    it("rejoins only the exact response-lost same-row localId rotation", async () => {
        harness.resetEnv({ HAPPIER_FEATURE_ENCRYPTION__STORAGE_POLICY: "optional" });
        const owner = await createAccount("pending-local-id-rejoin-owner");
        const session = await createSession(owner.id);
        const predecessorLocalId = `pending-local-id-predecessor-${randomUUID()}`;
        const successorLocalId = `pending-local-id-successor-${randomUUID()}`;
        const fingerprint = "A".repeat(43);
        const differentFingerprint = "B".repeat(43);
        const content = {
            t: "plain",
            v: {
                role: "user",
                content: { type: "text", text: "prepared text" },
            },
        } satisfies PrismaJson.SessionPendingMessageContent;

        await db.session.update({ where: { id: session.id }, data: { encryptionMode: "plain" } });
        await expect(enqueuePendingMessage({
            actorUserId: owner.id,
            sessionId: session.id,
            localId: predecessorLocalId,
            content,
            messageRole: "user",
        })).resolves.toMatchObject({ ok: true });

        const rotate = {
            actorUserId: owner.id,
            sessionId: session.id,
            localId: predecessorLocalId,
            replacementLocalId: successorLocalId,
            replacementMutationFingerprint: fingerprint,
            content,
            messageRole: "user",
        } as Parameters<typeof updatePendingMessage>[0] & {
            replacementLocalId: string;
            replacementMutationFingerprint: string;
        };
        await expect(updatePendingMessage(rotate)).resolves.toMatchObject({ ok: true, localId: successorLocalId });

        await expect(updatePendingMessage(rotate)).resolves.toMatchObject({ ok: true, localId: successorLocalId });
        await expect(updatePendingMessage({
            ...rotate,
            replacementMutationFingerprint: differentFingerprint,
        })).resolves.toEqual({ ok: false, error: "pending-mutation-conflict" });
        await expect(db.sessionPendingMessage.findMany({
            where: { sessionId: session.id },
            select: { localId: true, content: true },
        })).resolves.toEqual([{ localId: successorLocalId, content }]);
    });

    it("does not let an old response-loss proof rejoin after the successor has changed", async () => {
        harness.resetEnv({ HAPPIER_FEATURE_ENCRYPTION__STORAGE_POLICY: "optional" });
        const owner = await createAccount("pending-local-id-stale-rejoin-owner");
        const session = await createSession(owner.id);
        const predecessorLocalId = `pending-local-id-stale-predecessor-${randomUUID()}`;
        const successorLocalId = `pending-local-id-stale-successor-${randomUUID()}`;
        const fingerprint = "A".repeat(43);
        const preparedContent = {
            t: "plain",
            v: {
                role: "user",
                content: { type: "text", text: "prepared text" },
            },
        } satisfies PrismaJson.SessionPendingMessageContent;
        const laterContent = {
            t: "plain",
            v: {
                role: "user",
                content: { type: "text", text: "later edit" },
            },
        } satisfies PrismaJson.SessionPendingMessageContent;

        await db.session.update({ where: { id: session.id }, data: { encryptionMode: "plain" } });
        await expect(enqueuePendingMessage({
            actorUserId: owner.id,
            sessionId: session.id,
            localId: predecessorLocalId,
            content: preparedContent,
            messageRole: "user",
        })).resolves.toMatchObject({ ok: true });

        const rotate = {
            actorUserId: owner.id,
            sessionId: session.id,
            localId: predecessorLocalId,
            replacementLocalId: successorLocalId,
            replacementMutationFingerprint: fingerprint,
            content: preparedContent,
            messageRole: "user",
        } as Parameters<typeof updatePendingMessage>[0] & {
            replacementLocalId: string;
            replacementMutationFingerprint: string;
        };
        await expect(updatePendingMessage(rotate)).resolves.toMatchObject({ ok: true, localId: successorLocalId });

        await expect(updatePendingMessage({
            actorUserId: owner.id,
            sessionId: session.id,
            localId: successorLocalId,
            content: laterContent,
            messageRole: "user",
        })).resolves.toMatchObject({ ok: true, localId: successorLocalId });

        await expect(updatePendingMessage(rotate)).resolves.toEqual({ ok: false, error: "pending-mutation-conflict" });
        await expect(db.sessionPendingMessage.findUniqueOrThrow({
            where: { sessionId_localId: { sessionId: session.id, localId: successorLocalId } },
            select: {
                content: true,
                predecessorLocalId: true,
                replacementMutationFingerprint: true,
            },
        })).resolves.toEqual({
            content: laterContent,
            predecessorLocalId: null,
            replacementMutationFingerprint: null,
        });
    });

    it("allows shared edit participants to edit/reorder/discard/restore pending (queue is session-global)", async () => {
        const owner = await createAccount("owner");
        const collaborator = await createAccount("collab");
        const session = await createSession(owner.id);

        await shareSession({
            sessionId: session.id,
            ownerId: owner.id,
            participantId: collaborator.id,
            accessLevel: "edit",
        });

        const localIdA = `a-${randomUUID()}`;
        const localIdB = `b-${randomUUID()}`;
        const localIdC = `c-${randomUUID()}`;

        const enqueueA = await enqueuePendingMessage({
            actorUserId: owner.id,
            sessionId: session.id,
            localId: localIdA,
            ciphertext: "cipher-a-1",
        });
        expect(enqueueA.ok).toBe(true);

        const enqueueB = await enqueuePendingMessage({
            actorUserId: owner.id,
            sessionId: session.id,
            localId: localIdB,
            ciphertext: "cipher-b-1",
        });
        expect(enqueueB.ok).toBe(true);

        const enqueueC = await enqueuePendingMessage({
            actorUserId: owner.id,
            sessionId: session.id,
            localId: localIdC,
            ciphertext: "cipher-c-1",
        });
        expect(enqueueC.ok).toBe(true);

        const editA = await updatePendingMessage({
            actorUserId: collaborator.id,
            sessionId: session.id,
            localId: localIdA,
            ciphertext: "cipher-a-2",
        });
        expect(editA.ok).toBe(true);

        const reorder1 = await reorderPendingMessages({
            actorUserId: collaborator.id,
            sessionId: session.id,
            orderedLocalIds: [localIdB, localIdC, localIdA],
        });
        expect(reorder1.ok).toBe(true);

        const discardC = await discardPendingMessage({
            actorUserId: collaborator.id,
            sessionId: session.id,
            localId: localIdC,
            reason: "test",
        });
        expect(discardC.ok).toBe(true);

        const restoreC = await restorePendingMessage({
            actorUserId: collaborator.id,
            sessionId: session.id,
            localId: localIdC,
        });
        expect(restoreC.ok).toBe(true);

        const reorder2 = await reorderPendingMessages({
            actorUserId: collaborator.id,
            sessionId: session.id,
            orderedLocalIds: [localIdB, localIdC, localIdA],
        });
        expect(reorder2.ok).toBe(true);

        const listQueued = await listPendingMessages({
            actorUserId: collaborator.id,
            sessionId: session.id,
            includeDiscarded: false,
        });
        expect(listQueued.ok).toBe(true);
        if (!listQueued.ok) throw new Error("unexpected list failure");
        expect(listQueued.pending.map((p) => p.localId)).toEqual([localIdB, localIdC, localIdA]);

    });

    it.each([1, 10])("reserves one position with %i queued rows in a single SQLite statement", async depth => {
        const owner = await createAccount("queue-position-cost");
        const session = await createSession(owner.id);
        await db.session.update({ where: { id: session.id }, data: { pendingQueueSeq: 3, updatedAt: new Date(0) } });
        await db.sessionPendingMessage.createMany({ data: [
            ...Array.from({ length: depth }, (_, index) => ({
                sessionId: session.id, localId: `queued-${index}`, status: "queued" as const, position: 11 + index,
                targetExecutionRunId: index === depth - 1 ? "run-a" : null,
                content: { t: "encrypted" as const, c: "fixture" }, requestedAction: { v: 1 as const, kind: "enqueue" as const },
            })),
            { sessionId: session.id, localId: "discarded", status: "discarded", position: 50,
                content: { t: "encrypted", c: "fixture" }, requestedAction: { v: 1, kind: "enqueue" } },
        ] });
        const [repair, advance] = await inTx(async tx => [
            await captureSqlTelemetry(() => reserveNextPendingQueuePosition(tx, session.id)),
            await captureSqlTelemetry(() => reserveNextPendingQueuePosition(tx, session.id)),
        ]);
        expect([repair.result, advance.result]).toEqual([11 + depth, 12 + depth]);
        const updated = await db.session.findUniqueOrThrow({ where: { id: session.id } });
        expect(updated.pendingQueueSeq).toBe(advance.result);
        expect(updated.updatedAt.getTime()).toBeGreaterThan(0);
        await expect(inTx(tx => reserveNextPendingQueuePosition(tx, randomUUID()))).rejects.toMatchObject({ code: "P2025" });
        expect([repair.summary?.sqlCount, advance.summary?.sqlCount]).toEqual([1, 1]);
    });

    it("keeps newly queued messages after pre-existing queued rows when the queue counter lags behind", async () => {
        const owner = await createAccount("owner");
        const session = await createSession(owner.id);

        const localIdA = `seed-a-${randomUUID()}`;
        const localIdB = `seed-b-${randomUUID()}`;
        const localIdC = `new-c-${randomUUID()}`;

        await db.sessionPendingMessage.create({
            data: {
                sessionId: session.id,
                localId: localIdA,
                content: { t: "encrypted", c: "cipher-seed-a" },
                requestedAction: { v: 1, kind: "enqueue" },
                status: "queued",
                position: 5,
                authorAccountId: owner.id,
            },
        });
        await db.sessionPendingMessage.create({
            data: {
                sessionId: session.id,
                localId: localIdB,
                content: { t: "encrypted", c: "cipher-seed-b" },
                requestedAction: { v: 1, kind: "enqueue" },
                status: "queued",
                position: 6,
                authorAccountId: owner.id,
            },
        });
        await db.session.updateMany({
            where: { id: session.id },
            data: { pendingQueueSeq: 0 },
        });

        const enqueue = await enqueuePendingMessage({
            actorUserId: owner.id,
            sessionId: session.id,
            localId: localIdC,
            ciphertext: "cipher-new-c",
        });
        expect(enqueue.ok).toBe(true);
        if (!enqueue.ok || enqueue.terminal === true || enqueue.suppressed === true) throw new Error("expected enqueue to succeed");
        expect(enqueue.pending.position).toBe(7);

        const listQueued = await listPendingMessages({
            actorUserId: owner.id,
            sessionId: session.id,
            includeDiscarded: false,
        });
        expect(listQueued.ok).toBe(true);
        if (!listQueued.ok) throw new Error("unexpected list failure");
        expect(listQueued.pending.map((p) => p.localId)).toEqual([localIdA, localIdB, localIdC]);
        expect(listQueued.pending.map((p) => p.position)).toEqual([5, 6, 7]);
    });

    it("forbids non-owner participants from materializing pending", async () => {
        const owner = await createAccount("owner");
        const collaborator = await createAccount("collab");
        const session = await createSession(owner.id);

        await shareSession({
            sessionId: session.id,
            ownerId: owner.id,
            participantId: collaborator.id,
            accessLevel: "edit",
        });

        const localId = `a-${randomUUID()}`;
        const enqueue = await enqueuePendingMessage({
            actorUserId: owner.id,
            sessionId: session.id,
            localId,
            ciphertext: "cipher-a-1",
        });
        expect(enqueue.ok).toBe(true);

        const publisher = await createCurrentPendingPublisher({
            accountId: owner.id,
            sessionId: session.id,
        });
        const materialize = await materializeNextPendingMessage({
            actorUserId: collaborator.id,
            sessionId: session.id,
            expectedRuntimeActivityRevision: publisher.runtimeActivityRevision,
            publisherAuthority: publisher,
        });
        expect(materialize.ok).toBe(false);
        if (materialize.ok) throw new Error("expected forbidden");
        expect(materialize.error).toBe("forbidden");
    });

    it("claims provider-delivery prompt rows without writing transcript until accepted", async () => {
        const owner = await createAccount("owner");
        const session = await createSession(owner.id);
        const localId = `provider-delivery-${randomUUID()}`;

        await expect(enqueuePendingMessage({
            actorUserId: owner.id,
            sessionId: session.id,
            localId,
            ciphertext: "cipher-provider-delivery",
            messageRole: "user",
        })).resolves.toMatchObject({ ok: true });

        const materialize = await materializeNextPendingMessage({
            actorUserId: owner.id,
            sessionId: session.id,
            deliveryState: "provider",
        } as Parameters<typeof materializeNextPendingMessage>[0] & { deliveryState: "provider" });
        expect(materialize.ok).toBe(true);
        if (!materialize.ok || !materialize.didMaterialize) throw new Error("expected provider materialization");
        expect(materialize).toMatchObject({
            didWriteMessage: false,
            message: {
                id: null,
                seq: null,
                localId,
                messageRole: "user",
                content: { t: "encrypted", c: "cipher-provider-delivery" },
            },
            pendingCount: 1,
            pendingBlockedCount: 0,
            deliveryState: { mode: "provider", unresolved: true },
        });
        expect(materialize.recipientCursorsMessage).toEqual([]);
        expect(materialize.recipientCursorsPending).toEqual([
            { accountId: owner.id, cursor: expect.any(Number) },
        ]);
        await expect(db.sessionMessage.count({ where: { sessionId: session.id, localId } })).resolves.toBe(0);

        await expect(db.sessionPendingMessage.findUniqueOrThrow({
            where: { sessionId_localId: { sessionId: session.id, localId } },
            select: { status: true, deliveryState: true, deliveryBlockedReason: true },
        })).resolves.toEqual({ status: "queued", deliveryState: "delivering", deliveryBlockedReason: null });
        await expect(db.session.findUniqueOrThrow({
            where: { id: session.id },
            select: { pendingCount: true },
        })).resolves.toEqual({ pendingCount: 1 });

        const accepted = await resolveAcceptedPendingDelivery({
            actorUserId: owner.id,
            sessionId: session.id,
            localId,
        });
        expect(accepted).toMatchObject({
            ok: true,
            didResolve: true,
            didWrite: true,
            pendingCount: 0,
            pendingBlockedCount: 0,
            message: {
                id: expect.any(String),
                seq: expect.any(Number),
                localId,
            },
        });
        if (!accepted.ok) throw new Error("expected accepted provider delivery");
        expect(accepted.recipientCursorsPending).toEqual([
            { accountId: owner.id, cursor: expect.any(Number) },
        ]);
        expect(accepted.recipientCursorsMessage).toEqual([
            { accountId: owner.id, cursor: expect.any(Number) },
        ]);
        await expect(db.sessionPendingMessage.count({ where: { sessionId: session.id, localId } })).resolves.toBe(0);
        await expect(db.sessionMessage.count({ where: { sessionId: session.id, localId } })).resolves.toBe(1);
    });

    it("rejects raw materialization without publisher authority before transcript or Pending mutation", async () => {
        const owner = await createAccount("raw-materializer-no-authority");
        const session = await createSession(owner.id);
        const localId = `raw-materializer-no-authority-${randomUUID()}`;
        await expect(enqueuePendingMessage({
            actorUserId: owner.id,
            sessionId: session.id,
            localId,
            ciphertext: "cipher-raw-materializer-no-authority",
        })).resolves.toMatchObject({ ok: true });
        const pendingBefore = await db.sessionPendingMessage.findUniqueOrThrow({
            where: { sessionId_localId: { sessionId: session.id, localId } },
            select: { status: true, deliveryState: true, providerAction: true, updatedAt: true },
        });
        const sessionBefore = await db.session.findUniqueOrThrow({
            where: { id: session.id },
            select: { pendingCount: true, pendingBlockedCount: true, pendingVersion: true },
        });

        await expect(materializeNextPendingMessageWithAuthority({
            actorUserId: owner.id,
            sessionId: session.id,
            deliveryState: "provider",
        } as unknown as MaterializeNextPendingMessageParams)).resolves.toEqual({ ok: false, error: "forbidden" });

        await expect(db.sessionPendingMessage.findUniqueOrThrow({
            where: { sessionId_localId: { sessionId: session.id, localId } },
            select: { status: true, deliveryState: true, providerAction: true, updatedAt: true },
        })).resolves.toEqual(pendingBefore);
        await expect(db.session.findUniqueOrThrow({
            where: { id: session.id },
            select: { pendingCount: true, pendingBlockedCount: true, pendingVersion: true },
        })).resolves.toEqual(sessionBefore);
        await expect(db.sessionMessage.count({ where: { sessionId: session.id, localId } })).resolves.toBe(0);
    });

    it.each([
        {
            mode: "e2ee" as const,
            content: { t: "encrypted" as const, c: "opaque-pending-ciphertext" },
        },
        {
            mode: "plain" as const,
            content: {
                t: "plain" as const,
                v: { role: "user", content: { type: "text", text: "plain pending payload" } },
            },
        },
    ])("preserves the $mode envelope through provider custody and exact settlement", async ({ mode, content }) => {
        harness.resetEnv({ HAPPIER_FEATURE_ENCRYPTION__STORAGE_POLICY: "optional" });
        const owner = await createAccount(`provider-envelope-${mode}`);
        const session = await createSession(owner.id);
        if (mode === "plain") {
            await db.session.update({ where: { id: session.id }, data: { encryptionMode: "plain" } });
        }
        const localId = `provider-envelope-${mode}-${randomUUID()}`;

        await expect(enqueuePendingMessage({
            actorUserId: owner.id,
            sessionId: session.id,
            localId,
            content,
            messageRole: "user",
        })).resolves.toMatchObject({ ok: true, pending: { localId, content } });

        const materialized = await materializeNextPendingMessage({
            actorUserId: owner.id,
            sessionId: session.id,
            deliveryState: "provider",
        } as Parameters<typeof materializeNextPendingMessage>[0] & { deliveryState: "provider" });
        expect(materialized).toMatchObject({
            ok: true,
            didMaterialize: true,
            didWriteMessage: false,
            message: { localId, content },
        });

        const plainAcceptance = { t: "plain", v: {
            v: 1, acceptedAtMs: 987, delivery: { kind: "followUp", turnId: "turn-envelope" },
        } } as const satisfies SessionMessageAcceptedDeliveryContentV1;
        const encryptedAcceptance = { t: "encrypted", c: "sealed-envelope-acceptance" } as const;
        const acceptedDelivery = mode === "plain" ? plainAcceptance : encryptedAcceptance;
        await expect(resolveAcceptedPendingDelivery({
            actorUserId: owner.id, sessionId: session.id, localId,
            acceptedDelivery: mode === "plain" ? encryptedAcceptance : plainAcceptance,
        })).resolves.toMatchObject({ ok: false, error: "invalid-params" });
        await expect(db.sessionPendingMessage.count({ where: { sessionId: session.id, localId } })).resolves.toBe(1);
        await expect(db.sessionMessage.count({ where: { sessionId: session.id, localId } })).resolves.toBe(0);
        if (mode === "plain") await db.sessionTurn.create({ data: {
            sessionId: session.id, turnId: "turn-envelope", status: "in_progress", startedAt: 1n, updatedAt: 1n,
        } });
        await expect(resolveAcceptedPendingDelivery({
            actorUserId: owner.id,
            sessionId: session.id,
            localId,
            acceptedDelivery,
        })).resolves.toMatchObject({ ok: true, didResolve: true, message: { localId, content,
            deliveryResolution: { v: 1, kind: "provider_accepted", content: acceptedDelivery },
        } });
        await expect(db.sessionMessage.findUniqueOrThrow({
            where: { sessionId_localId: { sessionId: session.id, localId } },
            select: { content: true, deliveryResolution: true },
        })).resolves.toEqual({ content,
            deliveryResolution: { v: 1, kind: "provider_accepted", content: acceptedDelivery },
        });
        await withAuthenticatedTestApp(sessionPendingRoutes, async app => {
            const response = await app.inject({ method: 'PATCH',
                url: `/v2/sessions/${session.id}/pending/${localId}/action`,
                headers: { 'x-test-user-id': owner.id },
                payload: { requestedAction: { v: 1, kind: 'send_now' } },
            });
            expect(response.statusCode, response.body).toBe(409);
            expect(response.json()).toEqual({ error: 'already-sent' });
            const missing = await app.inject({ method: 'PATCH',
                url: `/v2/sessions/${session.id}/pending/missing-input/action`,
                headers: { 'x-test-user-id': owner.id },
                payload: { requestedAction: { v: 1, kind: 'send_now' } },
            });
            expect(missing.statusCode, missing.body).toBe(404);
            expect(missing.json()).toEqual({ error: 'not-found' });
            const otherRecipient = await app.inject({ method: 'PATCH',
                url: `/v2/sessions/${session.id}/execution-runs/another-run/pending/${localId}/action`,
                headers: { 'x-test-user-id': owner.id },
                payload: { requestedAction: { v: 1, kind: 'send_now' } },
            });
            expect(otherRecipient.statusCode, otherRecipient.body).toBe(404);
            expect(otherRecipient.json()).toEqual({ error: 'not-found' });
            const outsider = await createAccount(`stale-action-outsider-${mode}`);
            const forbidden = await app.inject({ method: 'PATCH',
                url: `/v2/sessions/${session.id}/pending/${localId}/action`,
                headers: { 'x-test-user-id': outsider.id },
                payload: { requestedAction: { v: 1, kind: 'send_now' } },
            });
            expect(forbidden.statusCode, forbidden.body).toBe(404);
            expect(forbidden.json()).toEqual({ error: 'session-not-found' });
        });
        expect(await db.sessionPendingMessage.count({ where: { sessionId: session.id } })).toBe(0);
        expect(await db.sessionMessage.count({ where: { sessionId: session.id, localId } })).toBe(1);
    });

    it("holds after-runtime-idle input until the hosted Run activity settles", async () => {
        const owner = await createAccount("owner");
        const session = await createSession(owner.id);
        const publisher = await createCurrentPendingPublisher({ accountId: owner.id, sessionId: session.id });
        const activity = createHostRuntimeActivityProjection({
            sessionId: session.id,
            agentRuntimeApplicability: "not_applicable",
            enqueueRegisteredSessionStateFieldMutation: async mutation => {
                if (mutation.op.kind !== "set") throw new Error("expected an Activity snapshot");
                const result = await publisher.presence.publishSnapshot({
                    socket: publisher.socket,
                    binding: publisher,
                    completeSnapshot: mutation.op.value,
                });
                expect(["applied", "unchanged"]).toContain(result.status);
            },
        });
        try {
            const runActivity = activity.bindExecutionRuns();
            await runActivity.observeSnapshot({ state: "active", activeCount: 1 });
            const localId = `runtime-idle-defer-${randomUUID()}`;
            await expect(enqueuePendingMessage({
                actorUserId: owner.id,
                sessionId: session.id,
                localId,
                ciphertext: "cipher-runtime-idle-defer",
                messageRole: "user",
            })).resolves.toMatchObject({ ok: true });
            const claim = {
                actorUserId: owner.id, sessionId: session.id, publisherAuthority: publisher,
                deliveryTiming: "after_runtime_idle",
            } as const;
            await expect(materializeNextPendingMessage(claim)).resolves.toMatchObject({
                ok: true, didMaterialize: false, pendingCount: 1, deferredReason: "waiting_for_runtime_activity",
            });
            await expect(db.sessionPendingMessage.findUniqueOrThrow({
                where: { sessionId_localId: { sessionId: session.id, localId } },
                select: { deliveryState: true },
            })).resolves.toEqual({ deliveryState: null });

            await runActivity.observeSnapshot({ state: "idle", activeCount: 0 });
            await expect(materializeNextPendingMessage(claim)).resolves.toMatchObject({
                ok: true, didMaterialize: true, message: { localId, providerAction: "send" },
            });
        } finally {
            activity.dispose();
        }
    });

    it.each([
        ["steer_now", "ready", "send"],
        ["steer_now", "active_steerable", "steer"],
        ["steer_now", "active_unsteerable", "steer"],
        ["steer_if_active", "ready", "send"],
        ["send_now", "ready", "send"],
    ] as const)("claims a later %s row with %s foreground while leaving its ordinary FIFO neighbor queued", async (kind, foregroundState, providerAction) => {
        const owner = await createAccount("owner");
        const session = await createSession(owner.id);
        const earlierLocalId = `exact-earlier-${randomUUID()}`;
        const exactLocalId = `exact-target-${randomUUID()}`;
        const nowMs = Date.now();

        await enqueuePendingMessage({
            actorUserId: owner.id,
            sessionId: session.id,
            localId: earlierLocalId,
            ciphertext: "cipher-exact-earlier",
            messageRole: "user",
        });
        await enqueuePendingMessage({
            actorUserId: owner.id,
            sessionId: session.id,
            localId: exactLocalId,
            ciphertext: "cipher-exact-target",
            messageRole: "user",
            requestedAction: { v: 1, kind },
        });
        await db.session.updateMany({
            where: { id: session.id },
            data: {
                runtimeActivityState: "active",
                runtimeActivityActiveCount: 1,
                runtimeActivityObservedAt: BigInt(nowMs),
                runtimeActivityRevision: BigInt(1),
            },
        });

        const materialize = await materializeNextPendingMessage({
            actorUserId: owner.id,
            sessionId: session.id,
            deliveryTiming: "after_runtime_idle",
            foregroundState,
        });

        expect(materialize).toMatchObject({
            ok: true,
            didMaterialize: true,
            didWriteMessage: false,
            message: {
                localId: exactLocalId,
                requestedAction: { v: 1, kind },
                providerAction,
            },
        });
        await expect(db.sessionPendingMessage.findMany({
            where: { sessionId: session.id, status: "queued" },
            select: { localId: true, deliveryState: true },
            orderBy: [{ position: "asc" }, { localId: "asc" }],
        })).resolves.toEqual([
            { localId: earlierLocalId, deliveryState: null },
            { localId: exactLocalId, deliveryState: "delivering" },
        ]);
    });

    it("defers canonical active runtime activity independently of owner presence or clocks", async () => {
        const owner = await createAccount("owner");
        const session = await createSession(owner.id);
        const localId = `runtime-idle-fresh-presence-${randomUUID()}`;
        const nowMs = Date.now();

        await expect(enqueuePendingMessage({
            actorUserId: owner.id,
            sessionId: session.id,
            localId,
            ciphertext: "cipher-runtime-idle-fresh-presence",
            messageRole: "user",
        })).resolves.toMatchObject({ ok: true });
        await db.session.updateMany({
            where: { id: session.id },
            data: {
                active: true,
                lastActiveAt: new Date(nowMs - 1_000),
                runtimeActivityState: "active",
                runtimeActivityActiveCount: 1,
                runtimeActivityObservedAt: BigInt(nowMs - 120_000),
                runtimeActivityRevision: BigInt(3),
            },
        });

        const materialize = await materializeNextPendingMessage({
            actorUserId: owner.id,
            sessionId: session.id,
            deliveryTiming: "after_runtime_idle",
        } as Parameters<typeof materializeNextPendingMessage>[0] & { deliveryTiming: "after_runtime_idle" });

        if (!materialize.ok) throw new Error(`unexpected materialization failure: ${JSON.stringify(materialize)}`);
        expect(materialize).toMatchObject({
            didMaterialize: false,
            pendingCount: 1,
            pendingBlockedCount: 0,
            deferredReason: "waiting_for_runtime_activity",
        });
        await expect(db.sessionMessage.count({ where: { sessionId: session.id, localId } })).resolves.toBe(0);
        await expect(db.sessionPendingMessage.count({ where: { sessionId: session.id, localId } })).resolves.toBe(1);
    });

    it.each(["in_progress", "completed", "plain-only"] as const)("retains accepted Pending until its exact primary turn is published (%s)", async status => {
        const owner = await createAccount("publication-owner");
        const session = await createSession(owner.id);
        if (status === "plain-only") {
            harness.resetEnv({ HAPPIER_FEATURE_ENCRYPTION__STORAGE_POLICY: "optional" });
            await db.account.update({ where: { id: owner.id }, data: { encryptionMode: "plain" } });
            await db.session.update({ where: { id: session.id }, data: { encryptionMode: "plain" } });
        }
        const localId = `publication-input-${randomUUID()}`;
        const turnId = `publication-turn-${randomUUID()}`;
        expect(await enqueuePendingMessage({ actorUserId: owner.id, sessionId: session.id, localId,
            ...(status === "completed" ? { reply: { mode: "wait" as const } } : {}),
            ...(status === "plain-only"
                ? { content: { t: "plain" as const, v: { role: "user", content: { type: "text", text: "publication-prompt" } } } }
                : { ciphertext: "publication-prompt" }), messageRole: "user" })).toMatchObject({ ok: true });
        expect(await materializeNextPendingMessage({ actorUserId: owner.id, sessionId: session.id,
            deliveryState: "provider" })).toMatchObject({ ok: true, didMaterialize: true });
        const request = { actorUserId: owner.id, sessionId: session.id, localId,
            ...(status === "plain-only"
                ? { acceptedDelivery: { t: "plain" as const, v: { v: 1 as const, acceptedAtMs: 1,
                    delivery: { kind: "newTurn" as const, turnId } } } }
                : { acceptedTurn: { kind: "newTurn" as const, turnId } }) };
        const before = await db.sessionPendingMessage.findUniqueOrThrow({
            where: { sessionId_localId: { sessionId: session.id, localId } },
        });
        const sessionBefore = await db.session.findUniqueOrThrow({ where: { id: session.id } });
        const waiting = await resolveAcceptedPendingDelivery(request);
        expect(waiting).toEqual({ ok: false, error: "turn-publication-pending" });
        expect(await db.sessionPendingMessage.findUniqueOrThrow({
            where: { sessionId_localId: { sessionId: session.id, localId } },
        })).toEqual(before);
        expect(await db.sessionMessage.count({ where: { sessionId: session.id } })).toBe(0);
        expect(await db.session.findUniqueOrThrow({ where: { id: session.id } })).toEqual(sessionBefore);
        expect((await applySessionTurnMutation({ actorUserId: owner.id, authentication, mutation: {
            v: 1, sessionId: session.id, mutationId: randomUUID(), action: "begin", turnId, observedAt: 10,
            ...(status === "completed" ? { startingInputId: localId } : {}),
        } })).ok).toBe(true);
        if (status === "completed") {
            // Terminal publication is existing persistent-boundary setup; this
            // test exercises accepted settlement, not completion notifications.
            await db.sessionTurn.update({ where: { sessionId_turnId: { sessionId: session.id, turnId } },
                data: { status: "completed", updatedAt: 11n, terminalAt: 11n } });
            await db.session.update({ where: { id: session.id },
                data: { latestTurnStatus: "completed", latestTurnStatusObservedAt: 11n } });
        }
        expect(await resolveAcceptedPendingDelivery(request)).toMatchObject({ ok: true, didResolve: true,
            pendingCount: 0, message: { localId } });
        expect(await db.sessionPendingMessage.count({ where: { sessionId: session.id, localId } })).toBe(0);
        expect(await db.sessionMessage.count({ where: { sessionId: session.id, localId } })).toBe(1);
        if (status === "completed") {
            expect(await db.sessionMessage.findUniqueOrThrow({ where: { sessionId_localId: { sessionId: session.id, localId } } }))
                .toMatchObject({ replyProgress: { acceptedTurnId: turnId, outcome: { kind: "terminal_no_result" } } });
        }
        expect(await db.session.findUniqueOrThrow({ where: { id: session.id } })).toMatchObject({
            latestTurnId: turnId, latestTurnStatus: status === "completed" ? "completed" : "in_progress", pendingCount: 0,
        });
    });

    it("accepts a provider-materialized delivery by committing the pending row once", async () => {
        const owner = await createAccount("owner");
        const session = await createSession(owner.id);
        const localId = `provider-delivery-queued-accepted-${randomUUID()}`;

        await expect(enqueuePendingMessage({
            actorUserId: owner.id,
            sessionId: session.id,
            localId,
            ciphertext: "cipher-provider-delivery-queued-accepted",
            messageRole: "user",
        })).resolves.toMatchObject({ ok: true });

        const materialize = await materializeNextPendingMessage({
            actorUserId: owner.id,
            sessionId: session.id,
            deliveryState: "provider",
        });
        expect(materialize.ok).toBe(true);
        if (!materialize.ok || !materialize.didMaterialize) throw new Error("expected provider materialization");
        expect(materialize).toMatchObject({
            didWriteMessage: false,
            pendingCount: 1,
            pendingBlockedCount: 0,
            deliveryState: { mode: "provider", unresolved: true },
            message: {
                id: null,
                seq: null,
                localId,
                messageRole: "user",
                content: { t: "encrypted", c: "cipher-provider-delivery-queued-accepted" },
            },
        });

        await expect(resolveAcceptedPendingDelivery({ actorUserId: owner.id, sessionId: session.id, localId,
            acceptedDelivery: { t: "plain", v: { v: 1, acceptedAtMs: 1234, delivery: { kind: "steer", turnId: "turn-1" } } },
        })).resolves.toMatchObject({ ok: false, error: "invalid-params" });
        await expect(db.sessionPendingMessage.count({ where: { sessionId: session.id, localId } })).resolves.toBe(1);
        await expect(db.sessionMessage.count({ where: { sessionId: session.id, localId } })).resolves.toBe(0);

        const accepted = await resolveAcceptedPendingDelivery({
            actorUserId: owner.id,
            sessionId: session.id,
            localId,
            acceptedDelivery: { t: "encrypted", c: "sealed-accepted-steer-facts" },
        });

        expect(accepted).toMatchObject({
            ok: true,
            didResolve: true,
            didWrite: true,
            pendingCount: 0,
            pendingBlockedCount: 0,
            message: {
                id: expect.any(String),
                seq: expect.any(Number),
                localId,
                messageRole: "user",
                content: { t: "encrypted", c: "cipher-provider-delivery-queued-accepted" },
                deliveryResolution: { v: 1, kind: "provider_accepted", content: { t: "encrypted", c: "sealed-accepted-steer-facts" } },
            },
        });
        await expect(db.sessionPendingMessage.count({ where: { sessionId: session.id, localId } })).resolves.toBe(0);
        await expect(db.sessionMessage.count({ where: { sessionId: session.id, localId } })).resolves.toBe(1);
        await expect(markPendingDeliveryHandled({ actorUserId: owner.id, sessionId: session.id, localId }))
            .resolves.toMatchObject({ ok: true, didResolve: false, pendingCount: 0 });
        await expect(db.sessionMessage.findUniqueOrThrow({
            where: { sessionId_localId: { sessionId: session.id, localId } },
            select: { deliveryResolution: true },
        })).resolves.toEqual({ deliveryResolution: { v: 1, kind: "provider_accepted", content: { t: "encrypted", c: "sealed-accepted-steer-facts" } } });
        await expect(resolveAcceptedPendingDelivery({ actorUserId: owner.id, sessionId: session.id, localId,
            acceptedDelivery: { t: "encrypted", c: "different-retry-facts" },
        })).resolves.toMatchObject({ didResolve: false, message: {
            deliveryResolution: { content: { t: "encrypted", c: "sealed-accepted-steer-facts" } },
        } });
    });

    it("blocks accepted provider delivery that collides with divergent transcript content", async () => {
        const owner = await createAccount("owner");
        const session = await createSession(owner.id);
        const localId = `provider-delivery-conflict-${randomUUID()}`;

        await expect(enqueuePendingMessage({
            actorUserId: owner.id,
            sessionId: session.id,
            localId,
            ciphertext: "cipher-pending-authoritative",
        })).resolves.toMatchObject({ ok: true });

        await markPendingProviderDeliveryClaimed({ sessionId: session.id, localId });
        await createCommittedTranscriptMessage({
            sessionId: session.id,
            localId,
            seq: 1,
            messageRole: "user",
            ciphertext: "cipher-stale-transcript",
        });

        const accepted = await resolveAcceptedPendingDelivery({ actorUserId: owner.id, sessionId: session.id, localId });
        expect(accepted.ok).toBe(false);
        if (accepted.ok || accepted.error !== "transcript-conflict") {
            throw new Error("expected accept conflict");
        }
        expect(accepted.error).toBe("transcript-conflict");
        expect(accepted.pendingStateChanged).toBe(true);
        expect(accepted.pendingCount).toBe(1);
        expect(accepted.pendingBlockedCount).toBe(1);
        expect(accepted.pendingVersion).toBeGreaterThan(0);
        expect(accepted.recipientCursors).toEqual([
            expect.objectContaining({ accountId: owner.id, cursor: expect.any(Number) }),
        ]);
        expect(accepted).toHaveProperty("badgeAttentionChanged", false);

        const messageKey = { sessionId_localId: { sessionId: session.id, localId } };
        const firstBlocked = await db.sessionPendingMessage.findUniqueOrThrow({ where: messageKey });
        expect(await resolveAcceptedPendingDelivery({ actorUserId: owner.id, sessionId: session.id, localId }))
            .toEqual({ ok: false, error: "transcript-conflict" });
        expect(await db.sessionPendingMessage.findUniqueOrThrow({ where: messageKey })).toEqual(firstBlocked);
        expect(await db.session.findUniqueOrThrow({ where: { id: session.id }, select: { pendingVersion: true } }))
            .toEqual({ pendingVersion: accepted.pendingVersion });

        await expect(db.sessionMessage.findUniqueOrThrow({
            where: { sessionId_localId: { sessionId: session.id, localId } },
            select: { content: true, messageRole: true },
        })).resolves.toEqual({ content: { t: "encrypted", c: "cipher-stale-transcript" }, messageRole: "user" });
        await expect(db.sessionPendingMessage.findUniqueOrThrow({
            where: { sessionId_localId: { sessionId: session.id, localId } },
            select: { status: true, deliveryState: true, deliveryBlockedReason: true, content: true },
        })).resolves.toEqual({
            status: "queued",
            deliveryState: "blocked",
            deliveryBlockedReason: "unknown",
            content: { t: "encrypted", c: "cipher-pending-authoritative" },
        });
    });

    it("accepts a blocked provider delivery and never accepts an unclaimed queued row", async () => {
        const owner = await createAccount("owner");
        const session = await createSession(owner.id);
        const blockedLocalId = `provider-delivery-accept-blocked-${randomUUID()}`;
        const queuedLocalId = `provider-delivery-accept-queued-${randomUUID()}`;

        await expect(enqueuePendingMessage({
            actorUserId: owner.id,
            sessionId: session.id,
            localId: blockedLocalId,
            ciphertext: "cipher-provider-delivery-accept-blocked",
        })).resolves.toMatchObject({ ok: true });
        await expect(enqueuePendingMessage({
            actorUserId: owner.id,
            sessionId: session.id,
            localId: queuedLocalId,
            ciphertext: "cipher-provider-delivery-accept-queued",
        })).resolves.toMatchObject({ ok: true });

        const materialized = await materializeNextPendingMessage({
            actorUserId: owner.id,
            sessionId: session.id,
            deliveryState: "provider",
        } as Parameters<typeof materializeNextPendingMessage>[0] & { deliveryState: "provider" });
        expect(materialized.ok).toBe(true);
        if (!materialized.ok || !materialized.didMaterialize) throw new Error("expected provider claim");
        expect(materialized.message.localId).toBe(blockedLocalId);

        await expect(blockPendingDelivery({
            actorUserId: owner.id,
            sessionId: session.id,
            localId: blockedLocalId,
            reason: "delivery_outcome_uncertain",
        })).resolves.toMatchObject({ ok: true, didUpdate: true });

        const blockedAccepted = await resolveAcceptedPendingDelivery({
            actorUserId: owner.id,
            sessionId: session.id,
            localId: blockedLocalId,
        });
        expect(blockedAccepted.ok).toBe(true);
        if (!blockedAccepted.ok) throw new Error("expected blocked provider delivery acceptance");
        expect(blockedAccepted.didResolve).toBe(true);
        expect(blockedAccepted.didWrite).toBe(true);
        expect(blockedAccepted.pendingCount).toBe(1);
        expect(blockedAccepted.pendingBlockedCount).toBe(0);

        const queuedAccepted = await resolveAcceptedPendingDelivery({
            actorUserId: owner.id,
            sessionId: session.id,
            localId: queuedLocalId,
        });
        expect(queuedAccepted.ok).toBe(true);
        if (!queuedAccepted.ok) throw new Error("expected queued provider delivery acceptance no-op");
        expect(queuedAccepted.didResolve).toBe(false);
        expect(queuedAccepted.pendingCount).toBe(1);

        await expect(db.sessionPendingMessage.findUniqueOrThrow({
            where: { sessionId_localId: { sessionId: session.id, localId: queuedLocalId } },
            select: { status: true, deliveryState: true },
        })).resolves.toEqual({ status: "queued", deliveryState: null });
        await expect(db.sessionMessage.findMany({
            where: { sessionId: session.id },
            orderBy: { seq: "asc" },
            select: { localId: true, content: true },
        })).resolves.toEqual([
            { localId: blockedLocalId, content: { t: "encrypted", c: "cipher-provider-delivery-accept-blocked" } },
        ]);
    });

    it("blocks a main queue claim with divergent transcript content", async () => {
        const owner = await createAccount("owner");
        const session = await createSession(owner.id);
        const localId = `provider-materialize-conflict-${randomUUID()}`;

        await expect(enqueuePendingMessage({
            actorUserId: owner.id,
            sessionId: session.id,
            localId,
            ciphertext: "cipher-provider-pending-authoritative",
        })).resolves.toMatchObject({ ok: true });

        await createCommittedTranscriptMessage({
            sessionId: session.id,
            localId,
            seq: 1,
            messageRole: "user",
            ciphertext: "cipher-provider-stale-transcript",
        });

        const before = await db.session.findUniqueOrThrow({ where: { id: session.id }, select: { pendingVersion: true } });
        await expect(materializeNextPendingMessage({
            actorUserId: owner.id,
            sessionId: session.id,
            deliveryState: "provider",
        })).resolves.toMatchObject({
            ok: true,
            didMaterialize: false,
            pendingStateChanged: true,
            localId,
            pendingCount: 1,
            pendingBlockedCount: 1,
            pendingVersion: before.pendingVersion + 1,
        });

        await expect(db.sessionMessage.findUniqueOrThrow({
            where: { sessionId_localId: { sessionId: session.id, localId } },
            select: { content: true, messageRole: true },
        })).resolves.toEqual({ content: { t: "encrypted", c: "cipher-provider-stale-transcript" }, messageRole: "user" });
        await expect(db.sessionPendingMessage.findUniqueOrThrow({
            where: { sessionId_localId: { sessionId: session.id, localId } },
            select: { status: true, deliveryState: true, deliveryBlockedReason: true, content: true },
        })).resolves.toEqual({
            status: "queued",
            deliveryState: "blocked",
            deliveryBlockedReason: "unknown",
            content: { t: "encrypted", c: "cipher-provider-pending-authoritative" },
        });
    });

    it("returns the exact compatible transcript anchor across provider claim replay and the successor claim", async () => {
        const owner = await createAccount("provider-materialize-current-anchor");
        const session = await createSession(owner.id);
        const firstLocalId = `provider-materialize-current-anchor-first-${randomUUID()}`;
        const successorLocalId = `provider-materialize-current-anchor-successor-${randomUUID()}`;

        await expect(enqueuePendingMessage({
            actorUserId: owner.id,
            sessionId: session.id,
            localId: firstLocalId,
            ciphertext: "cipher-current-anchor-first",
            messageRole: "user",
        })).resolves.toMatchObject({ ok: true });
        await expect(enqueuePendingMessage({
            actorUserId: owner.id,
            sessionId: session.id,
            localId: successorLocalId,
            ciphertext: "cipher-current-anchor-successor",
            messageRole: "user",
        })).resolves.toMatchObject({ ok: true });

        await createCommittedTranscriptMessage({
            sessionId: session.id,
            localId: firstLocalId,
            seq: 7,
            messageRole: "user",
            ciphertext: "cipher-current-anchor-first",
        });
        await createCommittedTranscriptMessage({
            sessionId: session.id,
            localId: successorLocalId,
            seq: 9,
            messageRole: "user",
            ciphertext: "cipher-current-anchor-successor",
        });
        const committed = await db.sessionMessage.findMany({
            where: { sessionId: session.id, localId: { in: [firstLocalId, successorLocalId] } },
            select: { id: true, localId: true, seq: true },
            orderBy: { seq: "asc" },
        });
        expect(committed).toHaveLength(2);

        const first = await materializeNextPendingMessage({
            actorUserId: owner.id,
            sessionId: session.id,
            deliveryState: "provider",
        });
        expect(first).toMatchObject({
            ok: true,
            didMaterialize: true,
            didWriteMessage: false,
            message: {
                id: committed[0]!.id,
                seq: 7,
                localId: firstLocalId,
            },
        });

        await expect(materializeNextPendingMessage({
            actorUserId: owner.id,
            sessionId: session.id,
            deliveryState: "provider",
        })).resolves.toMatchObject({
            ok: true,
            didMaterialize: true,
            didWriteMessage: false,
            message: {
                id: committed[0]!.id,
                seq: 7,
                localId: firstLocalId,
            },
        });

        await expect(resolveAcceptedPendingDelivery({
            actorUserId: owner.id,
            sessionId: session.id,
            localId: firstLocalId,
        })).resolves.toMatchObject({ ok: true, didResolve: true });

        await expect(materializeNextPendingMessage({
            actorUserId: owner.id,
            sessionId: session.id,
            deliveryState: "provider",
        })).resolves.toMatchObject({
            ok: true,
            didMaterialize: true,
            didWriteMessage: false,
            message: {
                id: committed[1]!.id,
                seq: 9,
                localId: successorLocalId,
            },
        });
    });

    it("joins accepted provider delivery with a compatible transcript row without rewriting content", async () => {
        const owner = await createAccount("owner");
        const session = await createSession(owner.id);
        const localId = `provider-delivery-compatible-${randomUUID()}`;

        await expect(enqueuePendingMessage({
            actorUserId: owner.id,
            sessionId: session.id,
            localId,
            ciphertext: "cipher-compatible",
            messageRole: "user",
        })).resolves.toMatchObject({ ok: true });

        await markPendingProviderDeliveryClaimed({ sessionId: session.id, localId });
        await createCommittedTranscriptMessage({
            sessionId: session.id,
            localId,
            seq: 1,
            messageRole: null,
            ciphertext: "cipher-compatible",
        });

        const accepted = await resolveAcceptedPendingDelivery({ actorUserId: owner.id, sessionId: session.id, localId });
        expect(accepted.ok).toBe(true);
        if (!accepted.ok || !accepted.didResolve || !accepted.message) throw new Error("expected accepted join");
        expect(accepted.message.content).toEqual({ t: "encrypted", c: "cipher-compatible" });
        expect(accepted.message.messageRole).toBe("user");

        await expect(db.sessionMessage.findUniqueOrThrow({
            where: { sessionId_localId: { sessionId: session.id, localId } },
            select: { content: true, messageRole: true },
        })).resolves.toEqual({ content: { t: "encrypted", c: "cipher-compatible" }, messageRole: "user" });
        await expect(db.sessionPendingMessage.count({ where: { sessionId: session.id, localId } })).resolves.toBe(0);
    });

    it("handles duplicate accepted delivery resolution races idempotently", async () => {
        const owner = await createAccount("owner");
        const session = await createSession(owner.id);
        const localId = `provider-delivery-accepted-race-${randomUUID()}`;

        await expect(enqueuePendingMessage({
            actorUserId: owner.id,
            sessionId: session.id,
            localId,
            ciphertext: "cipher-provider-delivery-accepted-race",
        })).resolves.toMatchObject({ ok: true });

        const materialize = await materializeNextPendingMessage({
            actorUserId: owner.id,
            sessionId: session.id,
            deliveryState: "provider",
        });
        expect(materialize.ok).toBe(true);
        if (!materialize.ok || !materialize.didMaterialize) throw new Error("expected provider materialization");
        expect(materialize).toMatchObject({
            didWriteMessage: false,
            pendingCount: 1,
            pendingBlockedCount: 0,
            deliveryState: { mode: "provider", unresolved: true },
        });

        const results = await Promise.all([
            resolveAcceptedPendingDelivery({ actorUserId: owner.id, sessionId: session.id, localId }),
            resolveAcceptedPendingDelivery({ actorUserId: owner.id, sessionId: session.id, localId }),
        ]);

        expect(results.every((result) => result.ok)).toBe(true);
        expect(results.filter((result) => result.ok && result.didResolve).length).toBe(1);
        expect(results.filter((result) => result.ok && !result.didResolve).length).toBe(1);
        await expect(db.sessionMessage.count({ where: { sessionId: session.id, localId } })).resolves.toBe(1);
        await expect(db.sessionPendingMessage.count({ where: { sessionId: session.id, localId } })).resolves.toBe(0);
        await expect(db.session.findUniqueOrThrow({
            where: { id: session.id },
            select: { pendingCount: true, pendingBlockedCount: true },
        })).resolves.toEqual({ pendingCount: 0, pendingBlockedCount: 0 });
    });

    it("settles an accepted exact send-now row while leaving its earlier queued neighbor untouched", async () => {
        const owner = await createAccount("provider-delivery-exact-send-now");
        const session = await createSession(owner.id);
        const earlierLocalId = `provider-delivery-exact-earlier-${randomUUID()}`;
        const selectedLocalId = `provider-delivery-exact-selected-${randomUUID()}`;

        await expect(enqueuePendingMessage({
            actorUserId: owner.id,
            sessionId: session.id,
            localId: earlierLocalId,
            ciphertext: "cipher-provider-delivery-exact-earlier",
        })).resolves.toMatchObject({ ok: true });
        await expect(enqueuePendingMessage({
            actorUserId: owner.id,
            sessionId: session.id,
            localId: selectedLocalId,
            ciphertext: "cipher-provider-delivery-exact-selected",
            requestedAction: { v: 1, kind: "send_now" },
        })).resolves.toMatchObject({ ok: true });

        await expect(materializeNextPendingMessage({
            actorUserId: owner.id,
            sessionId: session.id,
            foregroundState: "active_unsteerable",
        })).resolves.toMatchObject({
            ok: true,
            didMaterialize: true,
            message: {
                localId: selectedLocalId,
                requestedAction: { v: 1, kind: "send_now" },
                providerAction: "interrupt_and_send",
            },
        });

        await expect(resolveAcceptedPendingDelivery({
            actorUserId: owner.id,
            sessionId: session.id,
            localId: selectedLocalId,
        })).resolves.toMatchObject({ ok: true, didResolve: true });

        await expect(db.sessionPendingMessage.findMany({
            where: { sessionId: session.id },
            orderBy: { position: "asc" },
            select: { localId: true, status: true, deliveryState: true },
        })).resolves.toEqual([{
            localId: earlierLocalId,
            status: "queued",
            deliveryState: null,
        }]);
        await expect(db.sessionMessage.findMany({
            where: { sessionId: session.id },
            select: { localId: true },
        })).resolves.toEqual([{ localId: selectedLocalId }]);
        await expect(db.session.findUniqueOrThrow({
            where: { id: session.id },
            select: { pendingCount: true, pendingBlockedCount: true },
        })).resolves.toEqual({ pendingCount: 1, pendingBlockedCount: 0 });
    });

    it("rejects accepted provider delivery when neither a pending row nor a committed legacy message exists", async () => {
        const owner = await createAccount("owner");
        const session = await createSession(owner.id);
        const localId = `provider-delivery-missing-${randomUUID()}`;

        const accepted = await resolveAcceptedPendingDelivery({ actorUserId: owner.id, sessionId: session.id, localId });
        expect(accepted.ok).toBe(false);
        if (accepted.ok) throw new Error("expected accepted resolution rejection");
        expect(accepted.error).toBe("not-found");
    });

    it("treats accepted provider delivery as idempotent when the pending row is gone but a committed legacy message exists", async () => {
        const owner = await createAccount("owner");
        const session = await createSession(owner.id);
        const localId = `provider-delivery-legacy-${randomUUID()}`;

        const committed = await db.sessionMessage.create({
            data: {
                sessionId: session.id,
                localId,
                seq: 1,
                messageRole: "user",
                content: { t: "encrypted", c: "cipher-provider-delivery-legacy" },
            },
        });

        const accepted = await resolveAcceptedPendingDelivery({ actorUserId: owner.id, sessionId: session.id, localId });
        expect(accepted.ok).toBe(true);
        if (!accepted.ok) throw new Error("expected accepted resolution to be idempotent");
        expect(accepted.didResolve).toBe(false);
        expect(accepted.pendingCount).toBe(0);
        expect(accepted.message).toMatchObject({
            id: committed.id,
            seq: 1,
            localId,
            messageRole: "user",
            content: { t: "encrypted", c: "cipher-provider-delivery-legacy" },
        });
    });

    it("blocks accepted provider delivery that collides with an incompatible transcript role", async () => {
        const owner = await createAccount("owner");
        const session = await createSession(owner.id);
        const localId = `provider-delivery-role-conflict-${randomUUID()}`;

        await expect(enqueuePendingMessage({
            actorUserId: owner.id,
            sessionId: session.id,
            localId,
            ciphertext: "cipher-role-conflict",
            messageRole: "user",
        })).resolves.toMatchObject({ ok: true });

        await markPendingProviderDeliveryClaimed({ sessionId: session.id, localId });
        await createCommittedTranscriptMessage({
            sessionId: session.id,
            localId,
            seq: 1,
            messageRole: "agent",
            ciphertext: "cipher-role-conflict",
        });

        const accepted = await resolveAcceptedPendingDelivery({ actorUserId: owner.id, sessionId: session.id, localId });
        expect(accepted.ok).toBe(false);
        if (accepted.ok) throw new Error("expected role conflict");
        expect(accepted.error).toBe("transcript-conflict");

        await expect(db.sessionMessage.findUniqueOrThrow({
            where: { sessionId_localId: { sessionId: session.id, localId } },
            select: { content: true, messageRole: true },
        })).resolves.toEqual({ content: { t: "encrypted", c: "cipher-role-conflict" }, messageRole: "agent" });
        await expect(db.sessionPendingMessage.findUniqueOrThrow({
            where: { sessionId_localId: { sessionId: session.id, localId } },
            select: { status: true, deliveryState: true, deliveryBlockedReason: true },
        })).resolves.toEqual({
            status: "queued",
            deliveryState: "blocked",
            deliveryBlockedReason: "unknown",
        });
    });

    it("keeps a later ordinary enqueue row behind an unresolved FIFO claim", async () => {
        const owner = await createAccount("owner");
        const session = await createSession(owner.id);
        const firstLocalId = `provider-delivery-first-${randomUUID()}`;
        const secondLocalId = `provider-delivery-second-${randomUUID()}`;

        await expect(enqueuePendingMessage({
            actorUserId: owner.id,
            sessionId: session.id,
            localId: firstLocalId,
            ciphertext: "cipher-provider-delivery-first",
        })).resolves.toMatchObject({ ok: true });
        await expect(enqueuePendingMessage({
            actorUserId: owner.id,
            sessionId: session.id,
            localId: secondLocalId,
            ciphertext: "cipher-provider-delivery-second",
        })).resolves.toMatchObject({ ok: true });

        const firstMaterialize = await materializeNextPendingMessage({
            actorUserId: owner.id,
            sessionId: session.id,
            deliveryState: "provider",
        } as Parameters<typeof materializeNextPendingMessage>[0] & { deliveryState: "provider" });
        expect(firstMaterialize).toMatchObject({
            ok: true,
            didMaterialize: true,
            didWriteMessage: false,
            message: {
                id: null,
                seq: null,
                localId: firstLocalId,
                requestedAction: { v: 1, kind: "enqueue" },
            },
        });

        const secondMaterialize = await materializeNextPendingMessage({
            actorUserId: owner.id,
            sessionId: session.id,
            deliveryState: "provider",
        } as Parameters<typeof materializeNextPendingMessage>[0] & { deliveryState: "provider" });
        expect(secondMaterialize).toMatchObject({
            ok: true,
            didMaterialize: true,
            didWriteMessage: false,
            message: {
                id: null,
                seq: null,
                localId: firstLocalId,
                requestedAction: { v: 1, kind: "enqueue" },
            },
        });

        const secondAcceptedFirst = await resolveAcceptedPendingDelivery({
            actorUserId: owner.id,
            sessionId: session.id,
            localId: secondLocalId,
        });
        expect(secondAcceptedFirst).toMatchObject({ ok: true, didResolve: false });
        await expect(db.sessionMessage.count({ where: { sessionId: session.id, localId: secondLocalId } })).resolves.toBe(0);

        const firstAccepted = await resolveAcceptedPendingDelivery({
            actorUserId: owner.id,
            sessionId: session.id,
            localId: firstLocalId,
        });
        expect(firstAccepted).toMatchObject({ ok: true, didResolve: true });

        await expect(materializeNextPendingMessage({
            actorUserId: owner.id,
            sessionId: session.id,
            deliveryState: "provider",
        } as Parameters<typeof materializeNextPendingMessage>[0] & { deliveryState: "provider" })).resolves.toMatchObject({
            ok: true,
            didMaterialize: true,
            didWriteMessage: false,
            message: { id: null, seq: null, localId: secondLocalId },
        });

        const secondAccepted = await resolveAcceptedPendingDelivery({
            actorUserId: owner.id,
            sessionId: session.id,
            localId: secondLocalId,
        });
        expect(secondAccepted).toMatchObject({ ok: true, didResolve: true });

        const committed = await db.sessionMessage.findMany({
            where: { sessionId: session.id, localId: { in: [firstLocalId, secondLocalId] } },
            select: { localId: true, seq: true },
            orderBy: { seq: "asc" },
        });
        expect(committed.map((message) => message.localId)).toEqual([firstLocalId, secondLocalId]);
    });

    it("keeps claimed provider-delivery rows immutable to normal pending edits", async () => {
        const owner = await createAccount("owner");
        const session = await createSession(owner.id);
        const localId = `provider-delivery-immutable-${randomUUID()}`;

        await expect(enqueuePendingMessage({
            actorUserId: owner.id,
            sessionId: session.id,
            localId,
            ciphertext: "cipher-provider-delivery-original",
        })).resolves.toMatchObject({ ok: true });

        const materialize = await materializeNextPendingMessage({
            actorUserId: owner.id,
            sessionId: session.id,
            deliveryState: "provider",
        } as Parameters<typeof materializeNextPendingMessage>[0] & { deliveryState: "provider" });
        expect(materialize.ok).toBe(true);
        if (!materialize.ok || !materialize.didMaterialize) throw new Error("expected provider delivery claim");
        expect(materialize.didWriteMessage).toBe(false);

        await expect(updatePendingMessage({
            actorUserId: owner.id,
            sessionId: session.id,
            localId,
            ciphertext: "cipher-provider-delivery-edited",
        })).resolves.toMatchObject({ ok: false, error: "not-found" });

        await expect(db.sessionPendingMessage.findUniqueOrThrow({
            where: { sessionId_localId: { sessionId: session.id, localId } },
            select: { status: true, deliveryState: true, deliveryBlockedReason: true, content: true },
        })).resolves.toEqual({
            status: "queued",
            deliveryState: "delivering",
            deliveryBlockedReason: null,
            content: { t: "encrypted", c: "cipher-provider-delivery-original" },
        });
        await expect(db.sessionMessage.count({ where: { sessionId: session.id, localId } })).resolves.toBe(0);
    });

    it("blocks and marks handled claimed provider delivery with a durable transcript row", async () => {
        const owner = await createAccount("owner");
        const session = await createSession(owner.id);
        const localId = `provider-delivery-blocked-${randomUUID()}`;

        await expect(enqueuePendingMessage({
            actorUserId: owner.id,
            sessionId: session.id,
            localId,
            ciphertext: "cipher-provider-delivery-blocked",
        })).resolves.toMatchObject({ ok: true });

        const firstMaterialize = await materializeNextPendingMessage({
            actorUserId: owner.id,
            sessionId: session.id,
            deliveryState: "provider",
        } as Parameters<typeof materializeNextPendingMessage>[0] & { deliveryState: "provider" });
        expect(firstMaterialize.ok).toBe(true);
        if (!firstMaterialize.ok || !firstMaterialize.didMaterialize) throw new Error("expected first materialization");
        expect(firstMaterialize.didWriteMessage).toBe(false);
        await expect(db.sessionMessage.count({ where: { sessionId: session.id, localId } })).resolves.toBe(0);

        const blocked = await blockPendingDelivery({
            actorUserId: owner.id,
            sessionId: session.id,
            localId,
            reason: "terminal_composer_draft",
        });
        expect(blocked).toMatchObject({ ok: true, didUpdate: true, pendingCount: 1, pendingBlockedCount: 1 });
        await expect(db.sessionPendingMessage.findUniqueOrThrow({
            where: { sessionId_localId: { sessionId: session.id, localId } },
            select: { deliveryState: true, deliveryBlockedReason: true },
        })).resolves.toEqual({ deliveryState: "blocked", deliveryBlockedReason: "terminal_composer_draft" });

        const blockedMaterialize = await materializeNextPendingMessage({
            actorUserId: owner.id,
            sessionId: session.id,
            deliveryState: "provider",
        } as Parameters<typeof materializeNextPendingMessage>[0] & { deliveryState: "provider" });
        expect(blockedMaterialize).toMatchObject({ ok: true, didMaterialize: false, pendingCount: 1, pendingBlockedCount: 1 });

        const reblocked = await blockPendingDelivery({
            actorUserId: owner.id,
            sessionId: session.id,
            localId,
            reason: "ambiguous_terminal_delivery",
        });
        expect(reblocked).toMatchObject({ ok: true, didUpdate: true, pendingCount: 1, pendingBlockedCount: 1 });

        const uncertain = await blockPendingDelivery({
            actorUserId: owner.id,
            sessionId: session.id,
            localId,
            reason: "delivery_outcome_uncertain",
        });
        expect(uncertain).toMatchObject({ ok: true, didUpdate: true, pendingCount: 1, pendingBlockedCount: 1 });
        const handled = await markPendingDeliveryHandled({ actorUserId: owner.id, sessionId: session.id, localId });
        expect(handled).toMatchObject({
            ok: true,
            didResolve: true,
            didWrite: true,
            pendingCount: 0,
            pendingBlockedCount: 0,
            message: {
                id: expect.any(String),
                seq: expect.any(Number),
                localId,
                deliveryResolution: { v: 1, kind: "manual_handled" },
            },
        });
        expect(await updatePendingRequestedAction({ actorUserId: owner.id, sessionId: session.id, localId,
            requestedAction: { v: 1, kind: 'send_now' } })).toEqual({ ok: false, error: 'not-found' });
        await expect(db.sessionPendingMessage.count({ where: { sessionId: session.id, localId } })).resolves.toBe(0);
        await expect(db.sessionMessage.count({ where: { sessionId: session.id, localId } })).resolves.toBe(1);
        await expect(db.$queryRaw<Array<{ kind: string | null }>>`
            SELECT json_extract("deliveryResolution", '$.kind') AS "kind"
            FROM "SessionMessage"
            WHERE "sessionId" = ${session.id} AND "localId" = ${localId}
        `).resolves.toEqual([{ kind: "manual_handled" }]);

        await expect(markPendingDeliveryHandled({ actorUserId: owner.id, sessionId: session.id, localId }))
            .resolves.toMatchObject({ ok: true, didResolve: false, pendingCount: 0 });
        await expect(resolveAcceptedPendingDelivery({ actorUserId: owner.id, sessionId: session.id, localId }))
            .resolves.toMatchObject({
                ok: true,
                didResolve: false,
                message: { localId, deliveryResolution: { v: 1, kind: "manual_handled" } },
            });
        await expect(db.sessionMessage.findUniqueOrThrow({
            where: { sessionId_localId: { sessionId: session.id, localId } },
            select: { deliveryResolution: true },
        })).resolves.toEqual({ deliveryResolution: { v: 1, kind: "manual_handled" } });
    });

    it("atomically archives an uncertain delivery and enqueues the same content under a new identity", async () => {
        const owner = await createAccount("owner");
        const session = await createSession(owner.id);
        const localId = `uncertain-original-${randomUUID()}`;

        await enqueuePendingMessage({
            actorUserId: owner.id,
            sessionId: session.id,
            localId,
            ciphertext: "cipher-uncertain-send-as-new",
        });
        await blockPendingDelivery({
            actorUserId: owner.id,
            sessionId: session.id,
            localId,
            reason: "delivery_outcome_uncertain",
        });

        const firstSendAsNew = await sendPendingDeliveryAsNew({
            actorUserId: owner.id,
            sessionId: session.id,
            localId,
        });
        expect(firstSendAsNew).toMatchObject({
            ok: true,
            didWrite: true,
            pendingCount: 1,
            pendingBlockedCount: 0,
            newLocalId: expect.any(String),
        });
        if (!firstSendAsNew.ok) throw new Error("send-as-new unexpectedly failed");
        const newLocalId = firstSendAsNew.newLocalId;

        await expect(db.sessionPendingMessage.findMany({
            where: { sessionId: session.id, localId: { in: [localId, newLocalId] } },
            orderBy: { localId: "asc" },
            select: { localId: true, status: true, deliveryState: true, discardedReason: true, content: true, requestedAction: true },
        })).resolves.toEqual(expect.arrayContaining([
            expect.objectContaining({ localId, status: "discarded", discardedReason: "resent_as_new" }),
            expect.objectContaining({
                localId: newLocalId,
                status: "queued",
                deliveryState: null,
                discardedReason: null,
                content: { t: "encrypted", c: "cipher-uncertain-send-as-new" },
                requestedAction: { v: 1, kind: "enqueue" },
            }),
        ]));
        await expect(listPendingMessages({
            actorUserId: owner.id,
            sessionId: session.id,
            includeDiscarded: true,
        })).resolves.toMatchObject({
            ok: true,
            pending: [expect.objectContaining({ localId: newLocalId, status: "queued" })],
        });
        await expect(restorePendingMessage({ actorUserId: owner.id, sessionId: session.id, localId }))
            .resolves.toEqual({ ok: false, error: "delivery-settlement-conflict" });

        await expect(sendPendingDeliveryAsNew({ actorUserId: owner.id, sessionId: session.id, localId }))
            .resolves.toMatchObject({ ok: true, didWrite: false, pendingCount: 1, pendingBlockedCount: 0, newLocalId });
        await db.sessionPendingMessage.update({
            where: { sessionId_localId: { sessionId: session.id, localId: newLocalId } },
            data: { content: { t: "encrypted", c: "different-ciphertext" } },
        });
        await expect(sendPendingDeliveryAsNew({ actorUserId: owner.id, sessionId: session.id, localId }))
            .resolves.toEqual({ ok: false, error: "identity-conflict" });

        const accepted = await resolveAcceptedPendingDelivery({ actorUserId: owner.id, sessionId: session.id, localId });
        expect(accepted).toMatchObject({ ok: true, didResolve: true, message: { localId } });
        await expect(db.sessionPendingMessage.count({ where: { sessionId: session.id, localId: newLocalId } })).resolves.toBe(1);
    });

    it("settles late exact evidence for a dismissed uncertain delivery without restoring its executable state", async () => {
        const owner = await createAccount("owner");
        const session = await createSession(owner.id);
        const localId = `uncertain-dismissed-${randomUUID()}`;

        await enqueuePendingMessage({
            actorUserId: owner.id,
            sessionId: session.id,
            localId,
            ciphertext: "cipher-uncertain-dismissed",
        });
        await blockPendingDelivery({
            actorUserId: owner.id,
            sessionId: session.id,
            localId,
            reason: "delivery_outcome_uncertain",
        });
        await expect(dismissPendingDelivery({
            actorUserId: owner.id,
            sessionId: session.id,
            localId,
        })).resolves.toMatchObject({ ok: true, didDismiss: true, pendingCount: 0, pendingBlockedCount: 0 });

        await expect(restorePendingMessage({ actorUserId: owner.id, sessionId: session.id, localId }))
            .resolves.toEqual({ ok: false, error: "delivery-settlement-conflict" });
        await expect(deletePendingMessage({ actorUserId: owner.id, sessionId: session.id, localId }))
            .resolves.toEqual({ ok: false, error: "delivery-settlement-conflict" });
        await expect(db.sessionPendingMessage.findUniqueOrThrow({
            where: { sessionId_localId: { sessionId: session.id, localId } },
            select: { status: true, deliveryState: true, discardedReason: true },
        })).resolves.toEqual({
            status: "discarded",
            deliveryState: null,
            discardedReason: "dismissed_uncertain",
        });

        await expect(resolveAcceptedPendingDelivery({ actorUserId: owner.id, sessionId: session.id, localId }))
            .resolves.toMatchObject({ ok: true, didResolve: true, message: { localId } });
        await expect(db.sessionPendingMessage.count({ where: { sessionId: session.id, localId } })).resolves.toBe(0);
        await expect(db.sessionMessage.count({ where: { sessionId: session.id, localId } })).resolves.toBe(1);
    });

    it("rejects manufacturing an uncertainty tombstone from an ordinary queued row", async () => {
        const owner = await createAccount("owner");
        const session = await createSession(owner.id);
        const localId = `queued-not-uncertain-${randomUUID()}`;

        await expect(enqueuePendingMessage({
            actorUserId: owner.id,
            sessionId: session.id,
            localId,
            ciphertext: "cipher-queued-not-uncertain",
        })).resolves.toMatchObject({ ok: true });

        await expect(dismissPendingDelivery({
            actorUserId: owner.id,
            sessionId: session.id,
            localId,
        })).resolves.toEqual({ ok: false, error: "delivery-settlement-conflict" });
        await expect(discardPendingMessage({
            actorUserId: owner.id,
            sessionId: session.id,
            localId,
            reason: "dismissed_uncertain",
        })).resolves.toEqual({ ok: false, error: "delivery-settlement-conflict" });
        await expect(discardPendingMessage({
            actorUserId: owner.id,
            sessionId: session.id,
            localId,
            reason: "resent_as_new",
        })).resolves.toEqual({ ok: false, error: "delivery-settlement-conflict" });
        await expect(db.sessionPendingMessage.findUniqueOrThrow({
            where: { sessionId_localId: { sessionId: session.id, localId } },
            select: { status: true, deliveryState: true, discardedReason: true },
        })).resolves.toEqual({ status: "queued", deliveryState: null, discardedReason: null });
    });

    it("marks a blocked provider delivery as handled by committing the pending row", async () => {
        const owner = await createAccount("owner");
        const session = await createSession(owner.id);
        const localId = `provider-delivery-manual-${randomUUID()}`;

        await expect(enqueuePendingMessage({
            actorUserId: owner.id,
            sessionId: session.id,
            localId,
            ciphertext: "cipher-provider-delivery-manual",
        })).resolves.toMatchObject({ ok: true });

        const blocked = await blockPendingDelivery({
            actorUserId: owner.id,
            sessionId: session.id,
            localId,
            reason: "manual_user_handled",
        });
        expect(blocked).toMatchObject({ ok: true, didUpdate: true, pendingCount: 1, pendingBlockedCount: 1 });
        await expect(db.sessionMessage.count({ where: { sessionId: session.id, localId } })).resolves.toBe(0);

        const handled = await markPendingDeliveryHandled({ actorUserId: owner.id, sessionId: session.id, localId });
        expect(handled).toMatchObject({
            ok: true,
            didResolve: true,
            didWrite: true,
            pendingCount: 0,
            pendingBlockedCount: 0,
            message: {
                id: expect.any(String),
                seq: expect.any(Number),
                localId,
                content: { t: "encrypted", c: "cipher-provider-delivery-manual" },
            },
        });
        await expect(db.sessionPendingMessage.count({ where: { sessionId: session.id, localId } })).resolves.toBe(0);
        await expect(db.sessionMessage.count({ where: { sessionId: session.id, localId } })).resolves.toBe(1);
    });

    it("marks a delivering provider delivery as handled after row-first materialization", async () => {
        const owner = await createAccount("owner");
        const session = await createSession(owner.id);
        const localId = `provider-delivery-delivering-handled-${randomUUID()}`;

        await expect(enqueuePendingMessage({
            actorUserId: owner.id,
            sessionId: session.id,
            localId,
            ciphertext: "cipher-provider-delivery-delivering-handled",
        })).resolves.toMatchObject({ ok: true });

        const materialize = await materializeNextPendingMessage({
            actorUserId: owner.id,
            sessionId: session.id,
            deliveryState: "provider",
        } as Parameters<typeof materializeNextPendingMessage>[0] & { deliveryState: "provider" });
        expect(materialize.ok).toBe(true);
        if (!materialize.ok || !materialize.didMaterialize) throw new Error("expected materialization");
        expect(materialize.didWriteMessage).toBe(false);

        const handled = await markPendingDeliveryHandled({ actorUserId: owner.id, sessionId: session.id, localId });
        expect(handled).toMatchObject({
            ok: true,
            didResolve: true,
            didWrite: true,
            pendingCount: 0,
            pendingBlockedCount: 0,
            message: {
                id: expect.any(String),
                seq: expect.any(Number),
                localId,
            },
        });

        await expect(db.session.findUniqueOrThrow({
            where: { id: session.id },
            select: { pendingCount: true, pendingBlockedCount: true },
        })).resolves.toEqual({ pendingCount: 0, pendingBlockedCount: 0 });

        await expect(db.sessionPendingMessage.count({ where: { sessionId: session.id, localId } })).resolves.toBe(0);
        await expect(db.sessionMessage.count({ where: { sessionId: session.id, localId } })).resolves.toBe(1);
    });

    it("does not advance ready projection when a shared editor marks provider delivery handled", async () => {
        harness.resetEnv({ HAPPIER_FEATURE_ENCRYPTION__STORAGE_POLICY: "optional" });
        const owner = await createAccount("owner");
        const collaborator = await createAccount("collab");
        const session = await createSession(owner.id);

        await shareSession({
            sessionId: session.id,
            ownerId: owner.id,
            participantId: collaborator.id,
            accessLevel: "edit",
        });
        await db.session.updateMany({
            where: { id: session.id },
            data: { encryptionMode: "plain" },
        });

        const localId = `provider-delivery-editor-ready-handled-${randomUUID()}`;
        const readyContent = {
            t: "plain",
            v: {
                role: "agent",
                content: {
                    type: "event",
                    id: "ready-event-editor-handled",
                    data: { type: "ready" },
                },
            },
        } satisfies PrismaJson.SessionPendingMessageContent;

        await expect(enqueuePendingMessage({
            actorUserId: owner.id,
            sessionId: session.id,
            localId,
            content: readyContent,
            messageRole: "event",
        })).resolves.toMatchObject({ ok: true });

        const materialize = await materializeNextPendingMessage({
            actorUserId: owner.id,
            sessionId: session.id,
            deliveryState: "provider",
        });
        expect(materialize.ok).toBe(true);
        if (!materialize.ok || !materialize.didMaterialize) throw new Error("expected provider materialization");
        expect(materialize.didWriteMessage).toBe(false);

        const handled = await markPendingDeliveryHandled({ actorUserId: collaborator.id, sessionId: session.id, localId });
        expect(handled.ok).toBe(true);
        if (!handled.ok || !handled.didResolve || !handled.message) throw new Error("expected handled resolution");
        expect(handled).not.toHaveProperty("readyProjection");

        await expect(db.session.findUniqueOrThrow({
            where: { id: session.id },
            select: { latestReadyEventSeq: true, latestReadyEventAt: true },
        })).resolves.toEqual({ latestReadyEventSeq: null, latestReadyEventAt: null });
    });

    it("handles duplicate handled delivery resolution races idempotently", async () => {
        const owner = await createAccount("owner");
        const session = await createSession(owner.id);
        const localId = `provider-delivery-handled-race-${randomUUID()}`;

        await expect(enqueuePendingMessage({
            actorUserId: owner.id,
            sessionId: session.id,
            localId,
            ciphertext: "cipher-provider-delivery-handled-race",
        })).resolves.toMatchObject({ ok: true });

        await markPendingProviderDeliveryClaimed({ sessionId: session.id, localId });

        const results = await Promise.all([
            markPendingDeliveryHandled({ actorUserId: owner.id, sessionId: session.id, localId }),
            markPendingDeliveryHandled({ actorUserId: owner.id, sessionId: session.id, localId }),
        ]);

        expect(results.every((result) => result.ok)).toBe(true);
        expect(results.filter((result) => result.ok && result.didResolve).length).toBe(1);
        expect(results.filter((result) => result.ok && !result.didResolve).length).toBe(1);
        await expect(db.sessionMessage.count({ where: { sessionId: session.id, localId } })).resolves.toBe(1);
        await expect(db.sessionPendingMessage.count({ where: { sessionId: session.id, localId } })).resolves.toBe(0);
        await expect(db.session.findUniqueOrThrow({
            where: { id: session.id },
            select: { pendingCount: true, pendingBlockedCount: true },
        })).resolves.toEqual({ pendingCount: 0, pendingBlockedCount: 0 });
    });

    it("does not refresh an in-flight delivering row during queue reorder", async () => {
        const owner = await createAccount("owner");
        const session = await createSession(owner.id);
        const publisherAuthority = await createCurrentPendingPublisher({ accountId: owner.id, sessionId: session.id });
        const localId = `provider-delivery-reorder-stale-${randomUUID()}`;

        await expect(enqueuePendingMessage({
            actorUserId: owner.id,
            sessionId: session.id,
            localId,
            ciphertext: "cipher-provider-delivery-reorder-stale",
        })).resolves.toMatchObject({ ok: true });

        const claim = await materializeNextPendingMessage({
            actorUserId: owner.id,
            sessionId: session.id,
            deliveryState: "provider",
            publisherAuthority,
        } as Parameters<typeof materializeNextPendingMessage>[0] & { deliveryState: "provider" });
        expect(claim.ok).toBe(true);
        if (!claim.ok || !claim.didMaterialize) throw new Error("expected provider claim");
        expect(claim.didWriteMessage).toBe(false);

        const staleUpdatedAt = new Date(Date.now() - 10 * 60_000);
        await db.sessionPendingMessage.update({
            where: { sessionId_localId: { sessionId: session.id, localId } },
            data: { updatedAt: staleUpdatedAt },
        });

        const reorder = await reorderPendingMessages({
            actorUserId: owner.id,
            sessionId: session.id,
            orderedLocalIds: [localId],
        });
        expect(reorder.ok).toBe(true);

        await expect(db.sessionPendingMessage.findUniqueOrThrow({
            where: { sessionId_localId: { sessionId: session.id, localId } },
            select: { deliveryState: true, deliveryBlockedReason: true, updatedAt: true },
        })).resolves.toEqual({
            deliveryState: "delivering",
            deliveryBlockedReason: null,
            updatedAt: staleUpdatedAt,
        });
    });




    it("does not recover a provider-delivery claim merely because time advances", async () => {
        const owner = await createAccount("owner");
        const session = await createSession(owner.id);
        const publisherAuthority = await createCurrentPendingPublisher({ accountId: owner.id, sessionId: session.id });
        const localId = `provider-delivery-fresh-stale-sweep-${randomUUID()}`;

        await expect(enqueuePendingMessage({
            actorUserId: owner.id,
            sessionId: session.id,
            localId,
            ciphertext: "cipher-provider-delivery-fresh-stale-sweep",
        })).resolves.toMatchObject({ ok: true });

        const firstMaterialize = await materializeNextPendingMessage({
            actorUserId: owner.id,
            sessionId: session.id,
            deliveryState: "provider",
            publisherAuthority,
        } as Parameters<typeof materializeNextPendingMessage>[0] & { deliveryState: "provider" });
        expect(firstMaterialize.ok).toBe(true);
        if (!firstMaterialize.ok || !firstMaterialize.didMaterialize) throw new Error("expected first materialization");
        expect(firstMaterialize.didWriteMessage).toBe(false);

        await db.sessionPendingMessage.update({
            where: { sessionId_localId: { sessionId: session.id, localId } },
            data: { updatedAt: new Date(Date.now() - 10 * 60_000) },
        });

        await expect(db.sessionPendingMessage.findUniqueOrThrow({
            where: { sessionId_localId: { sessionId: session.id, localId } },
            select: { deliveryState: true, deliveryBlockedReason: true },
        })).resolves.toEqual({ deliveryState: "delivering", deliveryBlockedReason: null });
    });


    it("returns one frozen claim lineage under concurrent same-publisher materialization", async () => {
        const owner = await createAccount("owner");
        const session = await createSession(owner.id);
        const publisherAuthority = await createCurrentPendingPublisher({ accountId: owner.id, sessionId: session.id });
        const localId = `provider-race-${randomUUID()}`;

        await expect(enqueuePendingMessage({
            actorUserId: owner.id,
            sessionId: session.id,
            localId,
            ciphertext: "cipher-provider-race",
        })).resolves.toMatchObject({ ok: true });

        const results = await Promise.all([
            materializeNextPendingMessage({
                actorUserId: owner.id,
                sessionId: session.id,
                deliveryState: "provider",
                publisherAuthority,
            } as Parameters<typeof materializeNextPendingMessage>[0] & { deliveryState: "provider" }),
            materializeNextPendingMessage({
                actorUserId: owner.id,
                sessionId: session.id,
                deliveryState: "provider",
                publisherAuthority,
            } as Parameters<typeof materializeNextPendingMessage>[0] & { deliveryState: "provider" }),
        ]);

        expect(results.every((result) => result.ok)).toBe(true);
        expect(results.every((result) => result.ok && result.didMaterialize)).toBe(true);
        expect(new Set(results.map((result) => result.ok ? result.pendingVersion : -1)).size).toBe(1);
        expect(results.map((result) => result.ok && result.didMaterialize ? result.message.localId : null))
            .toEqual([localId, localId]);
        const materialized = results.find((result) => result.ok && result.didMaterialize);
        if (!materialized?.ok || !materialized.didMaterialize) throw new Error("expected provider delivery claim");
        expect(materialized.didWriteMessage).toBe(false);
        expect(materialized.message).toEqual(expect.objectContaining({
            id: null,
            seq: null,
            localId,
            content: { t: "encrypted", c: "cipher-provider-race" },
        }));
        await expect(db.sessionMessage.count({ where: { sessionId: session.id, localId } })).resolves.toBe(0);
        await expect(db.sessionPendingMessage.findUniqueOrThrow({
            where: { sessionId_localId: { sessionId: session.id, localId } },
            select: { status: true, deliveryState: true, deliveryBlockedReason: true },
        })).resolves.toEqual({
            status: "queued",
            deliveryState: "delivering",
            deliveryBlockedReason: null,
        });
        await expect(db.session.findUniqueOrThrow({
            where: { id: session.id },
            select: { pendingCount: true, pendingBlockedCount: true },
        })).resolves.toEqual({ pendingCount: 1, pendingBlockedCount: 0 });
    });

    it("rejoins the same heartbeat-advanced publisher's frozen claim before timing, foreground, or Activity evaluation", async () => {
        const owner = await createAccount("provider-rejoin");
        const session = await createSession(owner.id);
        const publisherAuthority = await createCurrentPendingPublisher({ accountId: owner.id, sessionId: session.id });
        const localId = `provider-rejoin-${randomUUID()}`;
        await enqueuePendingMessage({
            actorUserId: owner.id,
            sessionId: session.id,
            localId,
            ciphertext: "cipher-provider-rejoin",
            requestedAction: { v: 1, kind: "send_now" },
        });

        const first = await materializeNextPendingMessage({
            actorUserId: owner.id,
            sessionId: session.id,
            deliveryState: "provider",
            publisherAuthority,
            foregroundState: "active_unsteerable",
            deliveryTiming: "after_foreground_ready",
        });
        expect(first).toMatchObject({
            ok: true,
            didMaterialize: true,
            message: { localId, requestedAction: { kind: "send_now" }, providerAction: "interrupt_and_send" },
        });
        if (!first.ok || !first.didMaterialize) throw new Error("expected fresh provider claim");
        const claimed = await db.sessionPendingMessage.findUniqueOrThrow({
            where: { sessionId_localId: { sessionId: session.id, localId } },
            select: { providerAction: true, updatedAt: true },
        });
        const touched = await publisherAuthority.presence.touchPublisher({ socket: publisherAuthority.socket });
        if (touched.status !== "touched") throw new Error("expected publisher heartbeat advance");
        const rejoinPublisherAuthority = {
            accountId: publisherAuthority.accountId,
            machineId: publisherAuthority.machineId,
            sessionId: publisherAuthority.sessionId,
            committedFence: touched.committedFence,
        };
        const frozenSessionUpdatedAt = new Date("2020-01-02T03:04:05.000Z");
        await db.session.update({
            where: { id: session.id },
            data: { updatedAt: frozenSessionUpdatedAt },
        });
        const sessionBeforeRejoin = await db.session.findUniqueOrThrow({
            where: { id: session.id },
            select: { updatedAt: true, pendingVersion: true, active: true, lastActiveAt: true },
        });

        const rejoined = await materializeNextPendingMessage({
            actorUserId: owner.id,
            sessionId: session.id,
            deliveryState: "provider",
            publisherAuthority: rejoinPublisherAuthority,
            foregroundState: "ready",
            deliveryTiming: "after_runtime_idle",
        });

        expect(rejoined).toMatchObject({
            ok: true,
            didMaterialize: true,
            didWriteMessage: false,
            pendingVersion: first.pendingVersion,
            message: { localId, requestedAction: { kind: "send_now" }, providerAction: "interrupt_and_send" },
        });
        await expect(db.sessionPendingMessage.findUniqueOrThrow({
            where: { sessionId_localId: { sessionId: session.id, localId } },
            select: { providerAction: true, updatedAt: true },
        })).resolves.toEqual(claimed);
        await expect(db.session.findUniqueOrThrow({
            where: { id: session.id },
            select: { updatedAt: true, pendingVersion: true, active: true, lastActiveAt: true },
        })).resolves.toEqual(sessionBeforeRejoin);
    });

    it.each([undefined, 42])("delivers ordinary after-runtime-idle work once with runner revision %s", async expectedRuntimeActivityRevision => {
        const owner = await createAccount("provider-idle-current-revision");
        const session = await createSession(owner.id);
        const publisherAuthority = await createCurrentPendingPublisher({ accountId: owner.id, sessionId: session.id });
        const localId = `provider-idle-current-revision-${randomUUID()}`;
        await enqueuePendingMessage({
            actorUserId: owner.id,
            sessionId: session.id,
            localId,
            ciphertext: "cipher-provider-idle-current-revision",
        });
        await db.session.update({
            where: { id: session.id },
            data: {
                runtimeActivityState: "idle",
                runtimeActivityActiveCount: 0,
                runtimeActivityObservedAt: BigInt(Date.now()),
                runtimeActivityRevision: BigInt(42),
            },
        });

        const claim = {
            actorUserId: owner.id,
            sessionId: session.id,
            deliveryState: "provider",
            publisherAuthority,
            foregroundState: "ready",
            deliveryTiming: "after_runtime_idle",
            ...(expectedRuntimeActivityRevision === undefined ? {} : { expectedRuntimeActivityRevision }),
        } as const;
        await expect(materializeNextPendingMessage({ ...claim, expectedRuntimeActivityRevision: 41 }))
            .resolves.toEqual({ ok: false, error: "forbidden" });
        await expect(materializeNextPendingMessage(claim)).resolves.toMatchObject({
            ok: true,
            didMaterialize: true,
            didWriteMessage: false,
            message: {
                localId,
                requestedAction: { kind: "enqueue" },
                providerAction: "send",
            },
            deliveryState: { mode: "provider", unresolved: true },
        });
        await expect(db.sessionPendingMessage.findUniqueOrThrow({
            where: { sessionId_localId: { sessionId: session.id, localId } },
            select: { deliveryState: true, deliveryBlockedReason: true, providerAction: true },
        })).resolves.toEqual({
            deliveryState: "delivering",
            deliveryBlockedReason: null,
            providerAction: "send",
        });
        await expect(resolveAcceptedPendingDelivery({
            actorUserId: owner.id,
            sessionId: session.id,
            localId,
            publisherAuthority,
        })).resolves.toMatchObject({ ok: true, didResolve: true, didWrite: true, pendingCount: 0 });
        await expect(materializeNextPendingMessage(claim)).resolves.toMatchObject({ ok: true, didMaterialize: false });
        await expect(db.sessionMessage.count({ where: { sessionId: session.id, localId } })).resolves.toBe(1);
    });

    it("leaves after-runtime-idle input queued after the runner disconnects", async () => {
        const owner = await createAccount("pending-idle-disconnected");
        const session = await createSession(owner.id);
        const runner = createAuthenticatedFakeSocket({ id: randomUUID(), data: { userId: owner.id, authTokenKind: "account" } });
        const publisher = await createCurrentPendingPublisher({ accountId: owner.id, sessionId: session.id, socket: runner });
        sessionUpdateHandler(owner.id, runner as unknown as Parameters<typeof sessionUpdateHandler>[1], {
            connectionType: "session-scoped", socket: runner, userId: owner.id, sessionId: session.id,
        } as unknown as Parameters<typeof sessionUpdateHandler>[2], { presence: publisher.presence, binding: publisher });
        await expect(publisher.presence.publishSnapshot({
            socket: runner, binding: publisher, completeSnapshot: { state: "idle", activeCount: 0 },
        })).resolves.toMatchObject({ status: "applied" });

        await publisher.presence.forgetDisconnectedPublisher({ socket: runner });
        const localId = "pending-idle-disconnected";
        await expect(enqueuePendingMessage({
            actorUserId: owner.id, sessionId: session.id, localId, ciphertext: "cipher-pending-idle-disconnected",
        })).resolves.toMatchObject({ ok: true });
        const reply = vi.fn();
        await getSocketHandler(runner, "pending-materialize-next")({
            sid: session.id, deliveryState: "provider", deliveryTiming: "after_runtime_idle", foregroundState: "ready",
        }, reply);
        expect(reply).toHaveBeenCalledWith({ ok: false, error: "forbidden" });
        await expect(db.sessionPendingMessage.findUniqueOrThrow({
            where: { sessionId_localId: { sessionId: session.id, localId } },
            select: { status: true, deliveryState: true },
        })).resolves.toEqual({ status: "queued", deliveryState: null });
        await expect(db.sessionMessage.count({ where: { sessionId: session.id, localId } })).resolves.toBe(0);
    });

    it("lets urgent current-publisher delivery bypass after-runtime-idle Activity evaluation and revision fencing", async () => {
        const owner = await createAccount("provider-urgent-zero-activity");
        const session = await createSession(owner.id);
        const publisherAuthority = await createCurrentPendingPublisher({ accountId: owner.id, sessionId: session.id });
        const localId = `provider-urgent-zero-activity-${randomUUID()}`;
        await enqueuePendingMessage({
            actorUserId: owner.id,
            sessionId: session.id,
            localId,
            ciphertext: "cipher-provider-urgent-zero-activity",
            requestedAction: { v: 1, kind: "send_now" },
        });
        await db.session.update({
            where: { id: session.id },
            data: {
                runtimeActivityState: "active",
                runtimeActivityActiveCount: 1,
                runtimeActivityObservedAt: BigInt(Date.now()),
                runtimeActivityRevision: BigInt(41),
            },
        });
        const activityBefore = await db.session.findUniqueOrThrow({
            where: { id: session.id },
            select: {
                runtimeActivityState: true,
                runtimeActivityActiveCount: true,
                runtimeActivityObservedAt: true,
                runtimeActivityRevision: true,
            },
        });

        await expect(materializeNextPendingMessage({
            actorUserId: owner.id,
            sessionId: session.id,
            deliveryState: "provider",
            publisherAuthority,
            foregroundState: "active_unsteerable",
            deliveryTiming: "after_runtime_idle",
        })).resolves.toMatchObject({
            ok: true,
            didMaterialize: true,
            didWriteMessage: false,
            message: {
                localId,
                requestedAction: { kind: "send_now" },
                providerAction: "interrupt_and_send",
            },
        });
        await expect(db.session.findUniqueOrThrow({
            where: { id: session.id },
            select: {
                runtimeActivityState: true,
                runtimeActivityActiveCount: true,
                runtimeActivityObservedAt: true,
                runtimeActivityRevision: true,
            },
        })).resolves.toEqual(activityBefore);
    });

    it("gives a replaced publisher zero fresh-claim or rejoin authority without mutating Queue state", async () => {
        const owner = await createAccount("provider-replaced");
        const session = await createSession(owner.id);
        const predecessorAuthority = await createCurrentPendingPublisher({ accountId: owner.id, sessionId: session.id });
        const successorAuthority = await createCurrentPendingPublisher({ accountId: owner.id, sessionId: session.id });
        const localId = `provider-replaced-${randomUUID()}`;
        await enqueuePendingMessage({ actorUserId: owner.id, sessionId: session.id, localId, ciphertext: "cipher-replaced" });

        const beforeStaleClaim = await db.sessionPendingMessage.findUniqueOrThrow({
            where: { sessionId_localId: { sessionId: session.id, localId } },
            select: { deliveryState: true, providerAction: true, requestedAction: true, updatedAt: true },
        });
        const versionBeforeStaleClaim = await db.session.findUniqueOrThrow({
            where: { id: session.id },
            select: { pendingVersion: true },
        });
        await expect(materializeNextPendingMessage({
            actorUserId: owner.id,
            sessionId: session.id,
            deliveryState: "provider",
            publisherAuthority: predecessorAuthority,
        })).resolves.toEqual({ ok: false, error: "forbidden" });
        await expect(db.sessionPendingMessage.findUniqueOrThrow({
            where: { sessionId_localId: { sessionId: session.id, localId } },
            select: { deliveryState: true, providerAction: true, requestedAction: true, updatedAt: true },
        })).resolves.toEqual(beforeStaleClaim);
        await expect(db.session.findUniqueOrThrow({ where: { id: session.id }, select: { pendingVersion: true } }))
            .resolves.toEqual(versionBeforeStaleClaim);

        const claimed = await materializeNextPendingMessage({
            actorUserId: owner.id,
            sessionId: session.id,
            deliveryState: "provider",
            publisherAuthority: successorAuthority,
        });
        expect(claimed).toMatchObject({ ok: true, didMaterialize: true, message: { localId } });
        const claimedRow = await db.sessionPendingMessage.findUniqueOrThrow({
            where: { sessionId_localId: { sessionId: session.id, localId } },
            select: { deliveryState: true, providerAction: true, requestedAction: true, updatedAt: true },
        });
        const claimedVersion = await db.session.findUniqueOrThrow({ where: { id: session.id }, select: { pendingVersion: true } });
        await expect(materializeNextPendingMessage({
            actorUserId: owner.id,
            sessionId: session.id,
            deliveryState: "provider",
            publisherAuthority: predecessorAuthority,
        })).resolves.toEqual({ ok: false, error: "forbidden" });
        await expect(db.sessionPendingMessage.findUniqueOrThrow({
            where: { sessionId_localId: { sessionId: session.id, localId } },
            select: { deliveryState: true, providerAction: true, requestedAction: true, updatedAt: true },
        })).resolves.toEqual(claimedRow);
        await expect(db.session.findUniqueOrThrow({ where: { id: session.id }, select: { pendingVersion: true } }))
            .resolves.toEqual(claimedVersion);
    });

    it("gives a replaced publisher zero accepted-settlement authority without creating transcript state", async () => {
        const owner = await createAccount("provider-replaced-settlement");
        const session = await createSession(owner.id);
        const predecessorAuthority = await createCurrentPendingPublisher({ accountId: owner.id, sessionId: session.id });
        const localId = `provider-replaced-settlement-${randomUUID()}`;
        await enqueuePendingMessage({
            actorUserId: owner.id,
            sessionId: session.id,
            localId,
            ciphertext: "cipher-replaced-settlement",
        });

        await expect(materializeNextPendingMessage({
            actorUserId: owner.id,
            sessionId: session.id,
            deliveryState: "provider",
            publisherAuthority: predecessorAuthority,
        })).resolves.toMatchObject({ ok: true, didMaterialize: true, message: { localId } });

        await createCurrentPendingPublisher({ accountId: owner.id, sessionId: session.id });
        const before = await db.session.findUniqueOrThrow({
            where: { id: session.id },
            select: { pendingCount: true, pendingBlockedCount: true, pendingVersion: true },
        });
        const pendingBefore = await db.sessionPendingMessage.findUniqueOrThrow({
            where: { sessionId_localId: { sessionId: session.id, localId } },
            select: { status: true, deliveryState: true, providerAction: true, requestedAction: true, updatedAt: true },
        });

        const staleSettlementRequest = {
            actorUserId: owner.id,
            sessionId: session.id,
            localId,
            publisherAuthority: predecessorAuthority,
        };
        await expect(resolveAcceptedPendingDelivery(staleSettlementRequest)).resolves.toEqual({
            ok: false,
            error: "forbidden",
        });

        await expect(db.sessionPendingMessage.findUniqueOrThrow({
            where: { sessionId_localId: { sessionId: session.id, localId } },
            select: { status: true, deliveryState: true, providerAction: true, requestedAction: true, updatedAt: true },
        })).resolves.toEqual(pendingBefore);
        await expect(db.sessionMessage.count({ where: { sessionId: session.id, localId } })).resolves.toBe(0);
        await expect(db.session.findUniqueOrThrow({
            where: { id: session.id },
            select: { pendingCount: true, pendingBlockedCount: true, pendingVersion: true },
        })).resolves.toEqual(before);
    });

    it("rolls back the exact row, counts, and version when publisher authority changes after the row claim", async () => {
        const owner = await createAccount("provider-mid-transaction-replacement");
        const session = await createSession(owner.id);
        const publisherAuthority = await createCurrentPendingPublisher({ accountId: owner.id, sessionId: session.id });
        const localId = `provider-mid-transaction-replacement-${randomUUID()}`;
        await enqueuePendingMessage({
            actorUserId: owner.id,
            sessionId: session.id,
            localId,
            ciphertext: "cipher-mid-transaction-replacement",
        });
        const rowBefore = await db.sessionPendingMessage.findUniqueOrThrow({
            where: { sessionId_localId: { sessionId: session.id, localId } },
            select: {
                status: true,
                deliveryState: true,
                deliveryBlockedReason: true,
                providerAction: true,
                updatedAt: true,
            },
        });
        const sessionBefore = await db.session.findUniqueOrThrow({
            where: { id: session.id },
            select: {
                pendingCount: true,
                pendingBlockedCount: true,
                pendingVersion: true,
                lastActiveAt: true,
            },
        });

        await db.$executeRawUnsafe(`
            CREATE TRIGGER replace_pending_publisher_after_claim
            AFTER UPDATE OF deliveryState ON SessionPendingMessage
            WHEN NEW.deliveryState = 'delivering'
            BEGIN
                UPDATE Session
                SET lastActiveAt = lastActiveAt + 1
                WHERE id = NEW.sessionId;
            END
        `);
        try {
            await expect(materializeNextPendingMessage({
                actorUserId: owner.id,
                sessionId: session.id,
                deliveryState: "provider",
                publisherAuthority,
            })).resolves.toEqual({ ok: false, error: "forbidden" });
        } finally {
            await db.$executeRawUnsafe("DROP TRIGGER IF EXISTS replace_pending_publisher_after_claim");
        }

        await expect(db.sessionPendingMessage.findUniqueOrThrow({
            where: { sessionId_localId: { sessionId: session.id, localId } },
            select: {
                status: true,
                deliveryState: true,
                deliveryBlockedReason: true,
                providerAction: true,
                updatedAt: true,
            },
        })).resolves.toEqual(rowBefore);
        await expect(db.session.findUniqueOrThrow({
            where: { id: session.id },
            select: {
                pendingCount: true,
                pendingBlockedCount: true,
                pendingVersion: true,
                lastActiveAt: true,
            },
        })).resolves.toEqual(sessionBefore);
    });

    it("clamps pendingCount at 0 when discarding a queued message from stale-low session state", async () => {
        const owner = await createAccount("owner");
        const session = await createSession(owner.id, { id: true });

        const localId = `a-${randomUUID()}`;
        const enqueue = await enqueuePendingMessage({
            actorUserId: owner.id,
            sessionId: session.id,
            localId,
            ciphertext: "cipher-a-1",
        });
        expect(enqueue.ok).toBe(true);

        // Simulate a race or data inconsistency where the queued row exists but the denormalized counter is already 0.
        await db.session.updateMany({ where: { id: session.id }, data: { pendingCount: 0 } });
        const before = await db.session.findUniqueOrThrow({
            where: { id: session.id },
            select: { pendingCount: true, pendingVersion: true },
        });

        const discard = await discardPendingMessage({ actorUserId: owner.id, sessionId: session.id, localId, reason: "test" });
        expect(discard.ok).toBe(true);
        if (!discard.ok) throw new Error("expected discard to succeed");
        expect(discard.pendingCount).toBe(0);
        expect(discard.pendingVersion).toBe(before.pendingVersion + 1);

        const after = await db.session.findUniqueOrThrow({
            where: { id: session.id },
            select: { pendingCount: true, pendingVersion: true },
        });
        expect(after.pendingCount).toBe(0);
        expect(after.pendingVersion).toBe(before.pendingVersion + 1);
    });

    it("discards a delivering provider-owned pending row", async () => {
        const owner = await createAccount("owner");
        const session = await createSession(owner.id);
        const localId = `provider-discard-delivering-${randomUUID()}`;

        await expect(enqueuePendingMessage({
            actorUserId: owner.id,
            sessionId: session.id,
            localId,
            ciphertext: "cipher-provider-discard-delivering",
        })).resolves.toMatchObject({ ok: true });

        const materialized = await materializeNextPendingMessage({
            actorUserId: owner.id,
            sessionId: session.id,
            deliveryState: "provider",
        } as Parameters<typeof materializeNextPendingMessage>[0] & { deliveryState: "provider" });
        expect(materialized.ok).toBe(true);
        if (!materialized.ok || !materialized.didMaterialize) throw new Error("expected materialized provider claim");
        expect(materialized.didWriteMessage).toBe(false);
        const beforeDiscard = await db.session.findUniqueOrThrow({
            where: { id: session.id },
            select: { pendingCount: true, pendingBlockedCount: true, pendingVersion: true },
        });
        await expect(db.sessionPendingMessage.findUnique({
            where: { sessionId_localId: { sessionId: session.id, localId } },
            select: { status: true, deliveryState: true },
        })).resolves.toEqual({ status: "queued", deliveryState: "delivering" });

        const discard = await discardPendingMessage({ actorUserId: owner.id, sessionId: session.id, localId, reason: "test" });
        expect(discard.ok).toBe(true);
        if (!discard.ok) throw new Error("expected discard to succeed");
        expect(discard.pendingCount).toBe(beforeDiscard.pendingCount - 1);
        expect(discard.pendingBlockedCount).toBe(beforeDiscard.pendingBlockedCount);
        expect(discard.pendingVersion).toBe(beforeDiscard.pendingVersion + 1);

        await expect(db.sessionPendingMessage.findUnique({
            where: { sessionId_localId: { sessionId: session.id, localId } },
            select: { status: true, deliveryState: true, discardedReason: true },
        })).resolves.toEqual({
            status: "discarded",
            deliveryState: null,
            discardedReason: "test",
        });
        await expect(db.sessionMessage.count({ where: { sessionId: session.id, localId } })).resolves.toBe(0);
    });

    it("rejects generic deletion of a delivering row so exact acceptance remains the retirement owner", async () => {
        const owner = await createAccount("owner");
        const session = await createSession(owner.id);
        const localId = `provider-delete-delivering-${randomUUID()}`;

        await expect(enqueuePendingMessage({
            actorUserId: owner.id,
            sessionId: session.id,
            localId,
            ciphertext: "cipher-provider-delete-delivering",
        })).resolves.toMatchObject({ ok: true });

        const materialized = await materializeNextPendingMessage({
            actorUserId: owner.id,
            sessionId: session.id,
            deliveryState: "provider",
        } as Parameters<typeof materializeNextPendingMessage>[0] & { deliveryState: "provider" });
        expect(materialized.ok).toBe(true);
        if (!materialized.ok || !materialized.didMaterialize) throw new Error("expected materialized provider claim");
        expect(materialized.didWriteMessage).toBe(false);

        const beforeDelete = await db.session.findUniqueOrThrow({
            where: { id: session.id },
            select: { pendingCount: true, pendingBlockedCount: true, pendingVersion: true },
        });

        const deleted = await deletePendingMessage({ actorUserId: owner.id, sessionId: session.id, localId });
        expect(deleted).toEqual({ ok: false, error: "delivery-settlement-conflict" });

        await expect(db.sessionPendingMessage.findUniqueOrThrow({
            where: { sessionId_localId: { sessionId: session.id, localId } },
            select: { status: true, deliveryState: true },
        })).resolves.toEqual({ status: "queued", deliveryState: "delivering" });
        await expect(db.sessionMessage.count({ where: { sessionId: session.id, localId } })).resolves.toBe(0);
        await expect(db.session.findUniqueOrThrow({
            where: { id: session.id },
            select: { pendingCount: true, pendingBlockedCount: true, pendingVersion: true },
        })).resolves.toEqual(beforeDelete);

        const accepted = await resolveAcceptedPendingDelivery({ actorUserId: owner.id, sessionId: session.id, localId });
        expect(accepted).toMatchObject({ ok: true, didResolve: true, pendingCount: 0, pendingBlockedCount: 0 });
        await expect(db.sessionPendingMessage.count({ where: { sessionId: session.id, localId } })).resolves.toBe(0);
        await expect(db.sessionMessage.count({ where: { sessionId: session.id, localId } })).resolves.toBe(1);

        const afterAccepted = await db.session.findUniqueOrThrow({
            where: { id: session.id },
            select: { pendingCount: true, pendingBlockedCount: true, pendingVersion: true },
        });
        expect(afterAccepted).toEqual({
            pendingCount: 0,
            pendingBlockedCount: 0,
            pendingVersion: beforeDelete.pendingVersion + 1,
        });
        await expect(deletePendingMessage({ actorUserId: owner.id, sessionId: session.id, localId })).resolves.toMatchObject({
            ok: true,
            ...afterAccepted,
        });
        await expect(db.session.findUniqueOrThrow({
            where: { id: session.id },
            select: { pendingCount: true, pendingBlockedCount: true, pendingVersion: true },
        })).resolves.toEqual(afterAccepted);
    });

    it("serializes concurrent delivering-row deletion and exact acceptance without corrupting counts or version", async () => {
        const owner = await createAccount("owner");
        const session = await createSession(owner.id);
        const localId = `provider-delete-accept-race-${randomUUID()}`;

        await expect(enqueuePendingMessage({
            actorUserId: owner.id,
            sessionId: session.id,
            localId,
            ciphertext: "cipher-provider-delete-accept-race",
        })).resolves.toMatchObject({ ok: true });
        await expect(materializeNextPendingMessage({
            actorUserId: owner.id,
            sessionId: session.id,
            deliveryState: "provider",
        } as Parameters<typeof materializeNextPendingMessage>[0] & { deliveryState: "provider" })).resolves.toMatchObject({
            ok: true,
            didMaterialize: true,
            didWriteMessage: false,
        });

        const before = await db.session.findUniqueOrThrow({
            where: { id: session.id },
            select: { pendingCount: true, pendingBlockedCount: true, pendingVersion: true },
        });
        const [deleted, accepted] = await Promise.all([
            deletePendingMessage({ actorUserId: owner.id, sessionId: session.id, localId }),
            resolveAcceptedPendingDelivery({ actorUserId: owner.id, sessionId: session.id, localId }),
        ]);

        expect(accepted).toMatchObject({ ok: true, pendingCount: 0, pendingBlockedCount: 0 });
        expect(deleted.ok === true || (deleted.ok === false && deleted.error === "delivery-settlement-conflict")).toBe(true);
        await expect(db.sessionPendingMessage.count({ where: { sessionId: session.id, localId } })).resolves.toBe(0);
        await expect(db.sessionMessage.count({ where: { sessionId: session.id, localId } })).resolves.toBe(1);
        await expect(db.session.findUniqueOrThrow({
            where: { id: session.id },
            select: { pendingCount: true, pendingBlockedCount: true, pendingVersion: true },
        })).resolves.toEqual({
            pendingCount: 0,
            pendingBlockedCount: 0,
            pendingVersion: before.pendingVersion + 1,
        });
    });

    it("forbids view-only participants from mutating pending (but allows listing)", async () => {
        const owner = await createAccount("owner");
        const viewer = await createAccount("viewer");
        const session = await createSession(owner.id);

        await shareSession({
            sessionId: session.id,
            ownerId: owner.id,
            participantId: viewer.id,
            accessLevel: "view",
        });

        const localId = `a-${randomUUID()}`;
        const enqueueOwner = await enqueuePendingMessage({
            actorUserId: owner.id,
            sessionId: session.id,
            localId,
            ciphertext: "cipher-a-1",
        });
        expect(enqueueOwner.ok).toBe(true);

        const list = await listPendingMessages({ actorUserId: viewer.id, sessionId: session.id, includeDiscarded: true });
        expect(list.ok).toBe(true);
        if (!list.ok) throw new Error("expected viewer listing");
        expect(list.pending.map(row => row.localId)).toEqual([localId]);
        const pendingBefore = await db.sessionPendingMessage.findMany({ where: { sessionId: session.id } });
        const outsider = await createAccount("outsider");
        const editor = await createAccount("former-editor");
        const grant = { sessionId: session.id, ownerId: owner.id, participantId: editor.id };
        const editorGrant = await shareSession({ ...grant, accessLevel: "edit" });
        const transcriptInput = { localId: "owner-transcript", ciphertext: "owner-input" };
        const ownerMessage = await createSessionMessage({ inputAdmission: "authenticatedAccount", authentication,
            actorUserId: owner.id, sessionId: session.id, ...transcriptInput });
        expect(ownerMessage).toMatchObject({ ok: true, didWrite: true });
        const transcriptBefore = await db.sessionMessage.findMany({ where: { sessionId: session.id } });
        const counters = { pendingCount: true, pendingBlockedCount: true, pendingVersion: true, pendingActivationRequestId: true, seq: true } as const;
        const stateBefore = await db.session.findUniqueOrThrow({ where: { id: session.id }, select: counters });
        await withAuthenticatedTestApp(app => {
            sessionPendingRoutes(app);
            registerSessionMessageRoutes(app);
        }, async app => {
            const send = (accountId: string, target = session.id) => app.inject({
                method: "POST",
                url: `/v2/sessions/${target}/pending`,
                headers: { "x-test-user-id": accountId },
                payload: { localId: `refused-${randomUUID()}`, ciphertext: "cipher-refused" },
            });
            const missing = await send(outsider.id, randomUUID());
            expect(missing.statusCode).toBe(404);
            expect(missing.json()).toEqual({ error: "session-not-found" });
            const denied = await send(outsider.id);
            expect(denied.statusCode).toBe(missing.statusCode);
            expect(denied.json()).toEqual(missing.json());

            await db.sessionGrant.update({ where: { id: editorGrant.id }, data: { accessLevel: "view" } });
            for (const accountId of [viewer.id, editor.id]) {
                const response = await send(accountId);
                expect(response.statusCode).toBe(403);
                expect(response.json()).toEqual({ error: "forbidden", code: "session_access_forbidden" });
            }
            const edit = await app.inject({
                method: "PATCH", url: `/v2/sessions/${session.id}/pending/${localId}`,
                headers: { "x-test-user-id": viewer.id }, payload: { ciphertext: "cipher-a-2" },
            });
            expect(edit.statusCode).toBe(403);
            expect(edit.json()).toEqual({ error: "forbidden", code: "session_access_forbidden" });

            for (const input of [transcriptInput, { ...transcriptInput, localId: "viewer-transcript" }]) {
                const write = (accountId: string, target = session.id) => app.inject({
                    method: "POST", url: `/v2/sessions/${target}/messages`,
                    headers: { "x-test-user-id": accountId }, payload: input,
                });
                const response = await write(viewer.id);
                expect(response.statusCode).toBe(403);
                expect(response.json()).toEqual({ error: "forbidden", code: "session_access_forbidden" });
                const missingTranscript = await write(outsider.id, randomUUID());
                const deniedTranscript = await write(outsider.id);
                expect(missingTranscript.statusCode).toBe(404);
                expect(deniedTranscript.statusCode).toBe(missingTranscript.statusCode);
                expect(deniedTranscript.json()).toEqual(missingTranscript.json());
            }
            await db.sessionGrant.delete({ where: { id: editorGrant.id } });
            const withdrawn = await send(editor.id);
            expect(withdrawn.statusCode).toBe(missing.statusCode);
            expect(withdrawn.json()).toEqual(missing.json());
        });

        const reorder = await reorderPendingMessages({ actorUserId: viewer.id, sessionId: session.id, orderedLocalIds: [localId] });
        expect(reorder).toEqual({ ok: false, error: "session-not-found" });

        const discard = await discardPendingMessage({ actorUserId: viewer.id, sessionId: session.id, localId, reason: "test" });
        expect(discard).toEqual({ ok: false, error: "session-not-found" });

        const restore = await restorePendingMessage({ actorUserId: viewer.id, sessionId: session.id, localId });
        expect(restore).toEqual({ ok: false, error: "session-not-found" });

        const del = await deletePendingMessage({ actorUserId: viewer.id, sessionId: session.id, localId });
        expect(del).toEqual({ ok: false, error: "session-not-found" });
        expect(await db.sessionPendingMessage.findMany({ where: { sessionId: session.id } })).toEqual(pendingBefore);
        expect(await db.sessionMessage.findMany({ where: { sessionId: session.id } })).toEqual(transcriptBefore);
        expect(await db.session.findUniqueOrThrow({ where: { id: session.id }, select: counters })).toEqual(stateBefore);
        expect(await listPendingMessages({ actorUserId: owner.id, sessionId: session.id, includeDiscarded: true }))
            .toMatchObject({ ok: true, pending: [{ localId, status: "queued", content: { t: "encrypted", c: "cipher-a-1" } }] });
        expect(await db.sessionPendingMessage.count({ where: { sessionId: session.id } })).toBe(1);
    });

    it('reports explicit steering held on managed compute after activation is cancelled and can rearm the same input', async () => {
        const { owner, session, controller, guest } = await createManagedPendingFixture();
        const localId = `managed-steer-${randomUUID()}`;
        const requestedAction = { v: 1, kind: 'steer_now' } as const;
        await expect(enqueuePendingMessageByAuthenticatedMachine({ accountId: owner.id, sourceMachineId: controller.id,
            targetMachineId: guest.id, sessionId: session.id, localId,
            content: { t: 'encrypted', c: 'private-input' }, requestedAction }))
            .resolves.toMatchObject({ status: 'accepted' });
        expect(await db.session.findUniqueOrThrow({ where: { id: session.id } }))
            .toMatchObject({ pendingActivationRequestId: localId, pendingActivationStatus: 'waiting' });
        await updatePendingRequestedAction({ actorUserId: owner.id, sessionId: session.id, localId,
            requestedAction, resumeWhenAvailable: false });
        expect(await listPendingMessages({ actorUserId: owner.id, sessionId: session.id }))
            .toMatchObject({ ok: true, pending: [{ localId, requestedAction, activationHoldReason: 'resume_not_requested' }] });
        await updatePendingRequestedAction({ actorUserId: owner.id, sessionId: session.id, localId, requestedAction });
        expect(await db.session.findUniqueOrThrow({ where: { id: session.id } }))
            .toMatchObject({ pendingActivationRequestId: localId, pendingActivationStatus: 'waiting' });
    });

    it.each([
        { intent: 'stop', power: 'stopped', wakeOnAcceptedMessage: true },
        { intent: 'suspend', power: 'suspended', wakeOnAcceptedMessage: true },
        { intent: 'stop', power: 'stopped', wakeOnAcceptedMessage: false },
    ] as const)('wakes a cloud computer for the message sent while it was powering off ($intent, wake rule $wakeOnAcceptedMessage)', async ({ intent, power, wakeOnAcceptedMessage }) => {
        const { owner, session, homeId, controller, guest, managed } = await createManagedPendingFixture();
        const now = new Date();
        const managedController = { machineId: controller.id, installationId: controller.installationId! };
        const powerOff = { homeId, managedId: managed.id, controller: managedController, expectedIntentRevision: 0,
            requestId: `power-off-${randomUUID()}` };
        await db.machine.update({ where: { id: guest.id }, data: { active: true, lastActiveAt: now } });
        await db.session.update({ where: { id: session.id }, data: { active: true, lastActiveAt: now } });
        await db.managedMachine.update({ where: { id: managed.id }, data: { wakeOnAcceptedMessage, desired: 'start',
            observation: { observedAt: 1, availability: 'present', power: 'running', storage: 'retained' } } });
        const readTargets = async () => (await readManagedWakeTargets({ actorAccountId: owner.id,
            request: { homeId, controller: managedController } })).targets;
        await withAuthenticatedTestApp(sessionPendingRoutes, async app => {
            // The App sees a running Session, so it sends an ordinary message without asking for a start.
            const send = async (localId: string) => {
                const result = await app.inject({ method: 'POST', url: `/v2/sessions/${session.id}/pending`,
                    headers: { 'x-test-user-id': owner.id }, payload: { localId, targetMachineId: guest.id,
                        messageRole: 'user', requestedAction: { v: 1, kind: 'enqueue' }, ciphertext: 'original-input' } });
                expect(result.statusCode, result.body).toBe(200);
            };
            await send('before-power-off');
            await db.managedMachine.update({ where: { id: managed.id }, data: { desired: intent,
                admittedInput: { submittedEffect: { ...powerOff, intent } } } });
            expect(await readTargets()).toEqual([]);
            await send('while-powering-off');
            await reportManagedIntent({ ...powerOff, result: { kind: 'confirmed' },
                observation: { observedAt: Date.now(), availability: 'present', power, storage: 'retained' } });
        });
        expect(await readTargets()).toMatchObject(wakeOnAcceptedMessage
            ? [{ managedId: managed.id, origin: { kind: 'session-input', pendingRequestId: 'while-powering-off' } }] : []);
        expect(await listPendingMessages({ actorUserId: owner.id, sessionId: session.id })).toMatchObject({ ok: true, pending: [
            { localId: 'before-power-off', status: 'queued' },
            { localId: 'while-powering-off', status: 'queued',
                ...(wakeOnAcceptedMessage ? {} : { activationHoldReason: 'resume_not_requested' }) },
        ] });
    });

    it.each([
        { runner: 'connected', armed: false },
        { runner: 'disconnected', armed: true },
        { runner: 'disconnected, message from a participant', armed: false },
        { runner: 'disconnected, sender starts Sessions themselves', armed: false },
    ] as const)('asks for a start with a message while the Session still counts as running (runner $runner)', async ({ runner, armed }) => {
        const owner = await createAccount('dead-runner-owner');
        const session = await createSession(owner.id);
        await db.session.update({ where: { id: session.id }, data: { runtimeActivityState: 'idle', runtimeActivityObservedAt: BigInt(Date.now()),
            runtimeActivityRevision: BigInt(1) } });
        const { machineId, presence, socket } = await createCurrentPendingPublisher({ accountId: owner.id, sessionId: session.id });
        await db.machine.update({ where: { id: machineId }, data: { installationId: `install-${machineId}`,
            operationProtocolCapabilities: { sessionInputAdmission: { protocolVersions: [1] } }, operationProtocolCapabilitiesRevision: 1 } });
        const sender = runner === 'disconnected, message from a participant' ? await createAccount('dead-runner-participant') : owner;
        if (sender !== owner) await shareSession({ sessionId: session.id, ownerId: owner.id, participantId: sender.id, accessLevel: 'edit' });
        if (runner !== 'connected') await presence.forgetDisconnectedPublisher({ socket });
        await withAuthenticatedTestApp(sessionPendingRoutes, async app => {
            // The sender sees a running Session, so it asks for no start.
            const result = await app.inject({ method: 'POST', url: `/v2/sessions/${session.id}/pending`,
                headers: { 'x-test-user-id': sender.id }, payload: { localId: 'after-the-crash', targetMachineId: machineId,
                    messageRole: 'user', requestedAction: { v: 1, kind: 'enqueue' }, ciphertext: 'original-input',
                    ...(runner === 'disconnected, sender starts Sessions themselves' ? { resumeWhenAvailable: false } : {}) } });
            expect(result.statusCode, result.body).toBe(200);
        });
        expect(await listPendingMessages({ actorUserId: owner.id, sessionId: session.id })).toMatchObject({ ok: true,
            pending: [{ localId: 'after-the-crash', status: 'queued' }] });
        expect(await db.session.findUniqueOrThrow({ where: { id: session.id } })).toMatchObject({ active: true,
            pendingActivationRequestId: armed ? 'after-the-crash' : null, pendingActivationStatus: armed ? 'waiting' : null });
    });

    it.each(["after_foreground_ready", "after_runtime_idle"] as const)(
        "drains two messages in order when the living runner reconnects (%s)", async deliveryTiming => {
        const owner = await createAccount("pending-reconnect-owner");
        const session = await createSession(owner.id);
        const makeSocket = () => createAuthenticatedFakeSocket({ id: randomUUID(), data: { userId: owner.id, authTokenKind: "account" } });
        const oldSocket = makeSocket();
        const { machineId, presence } = await createCurrentPendingPublisher({ accountId: owner.id, sessionId: session.id, socket: oldSocket });
        await db.machine.update({ where: { id: machineId }, data: { installationId: `install-${machineId}`,
            operationProtocolCapabilities: { sessionInputAdmission: { protocolVersions: [1] } }, operationProtocolCapabilitiesRevision: 1 } });
        const binding = { accountId: owner.id, machineId, sessionId: session.id };
        const request = { sessionId: session.id, mutationId: "living-runner-idle", snapshot: { state: "idle", activeCount: 0 } };
        const emit = async (socket: ReturnType<typeof makeSocket>, event: string, payload: unknown) => {
            const reply = vi.fn();
            await getSocketHandler(socket, event)(payload, reply);
            expect(reply).toHaveBeenCalledTimes(1);
            return reply.mock.calls[0]?.[0];
        };
        const connect = async (socket: ReturnType<typeof makeSocket>) => {
            sessionUpdateHandler(owner.id, socket as unknown as Parameters<typeof sessionUpdateHandler>[1], {
                connectionType: "session-scoped", socket, userId: owner.id, sessionId: session.id, machineId,
            } as unknown as Parameters<typeof sessionUpdateHandler>[2], { presence, binding });
            const ack = await emit(socket, SESSION_RUNTIME_ACTIVITY_SNAPSHOT_EVENT, request);
            expect(ack).toMatchObject({ sessionId: session.id, mutationId: request.mutationId });
            expect(["applied", "unchanged"]).toContain(ack.status);
        };
        await connect(oldSocket);
        await presence.forgetDisconnectedPublisher({ socket: oldSocket });
        await withAuthenticatedTestApp(sessionPendingRoutes, async app => {
            for (const localId of ["first-offline", "second-offline"]) {
                const sent = await app.inject({ method: "POST", url: `/v2/sessions/${session.id}/pending`,
                    headers: { "x-test-user-id": owner.id }, payload: { localId, targetMachineId: machineId, messageRole: "user",
                        requestedAction: { v: 1, kind: "enqueue" }, ciphertext: localId } });
                expect(sent.statusCode, sent.body).toBe(200);
            }
        });
        const readStart = () => db.session.findUniqueOrThrow({ where: { id: session.id },
            select: { active: true, pendingActivationRequestId: true, pendingActivationStatus: true } });
        expect(await readStart()).toEqual({ active: true, pendingActivationRequestId: "second-offline", pendingActivationStatus: "waiting" });

        const take = (socket: ReturnType<typeof makeSocket>) => emit(socket, "pending-materialize-next", {
            sid: session.id, deliveryState: "provider", deliveryTiming, foregroundState: "ready",
        });
        const runner = makeSocket();
        await connect(runner);
        expect(await take(oldSocket)).toEqual({ ok: false, error: "forbidden" });
        for (const localId of ["first-offline", "second-offline"]) {
            expect(await take(runner)).toMatchObject({ ok: true, didMaterialize: true, message: { localId } });
            expect(await emit(runner, ACCEPTED_PENDING_SETTLEMENT_EVENT_V1, {
                v: 1, sessionId: session.id, localId,
            })).toMatchObject({ ok: true, didResolve: true, message: { localId } });
        }
        expect(await take(runner)).toMatchObject({ ok: true, didMaterialize: false });
        expect(await readStart()).toEqual({ active: true, pendingActivationRequestId: null, pendingActivationStatus: null });
        expect(await db.sessionMessage.findMany({ where: { sessionId: session.id }, select: { localId: true }, orderBy: { seq: "asc" } }))
            .toEqual([{ localId: "first-offline" }, { localId: "second-offline" }]);
    });

    it('shows a Session as stopped after Home, daemon and runner went down together, and starts its waiting message on one press', async () => {
        const owner = await createAccount('reboot-owner');
        const session = await createSession(owner.id);
        await db.session.update({ where: { id: session.id }, data: { runtimeActivityState: 'idle', runtimeActivityObservedAt: BigInt(Date.now()),
            runtimeActivityRevision: BigInt(1) } });
        const { machineId } = await createCurrentPendingPublisher({ accountId: owner.id, sessionId: session.id });
        await db.machine.update({ where: { id: machineId }, data: { installationId: `install-${machineId}`,
            operationProtocolCapabilities: { sessionInputAdmission: { protocolVersions: [1] } }, operationProtocolCapabilitiesRevision: 1 } });
        const read = async () => await db.session.findUniqueOrThrow({ where: { id: session.id } });
        await withAuthenticatedTestApp(sessionPendingRoutes, async app => {
            const send = async (localId: string) => {
                const result = await app.inject({ method: 'POST', url: `/v2/sessions/${session.id}/pending`,
                    headers: { 'x-test-user-id': owner.id }, payload: { localId, targetMachineId: machineId,
                        messageRole: 'user', requestedAction: { v: 1, kind: 'enqueue' }, ciphertext: 'original-input' } });
                expect(result.statusCode, result.body).toBe(200);
            };
            await send('before-the-reboot');
            // Nobody saw the runner's connection end: Home still counts the Session as running.
            await send('before-the-daemon-is-back');
            expect(await read()).toMatchObject({ active: true, runtimeActivityState: 'idle', pendingActivationStatus: null });

            // The daemon connects to the restarted Home and settles the runner it finds dead.
            const restartedHome = createSessionPublisherPresence();
            const captured = await restartedHome.captureMachineSessionTerminal({ binding: { accountId: owner.id, machineId, sessionId: session.id } });
            if (captured.status !== 'captured') throw new Error(`capture ${captured.status}`);
            expect(await restartedHome.finalizeMachineSessionTerminal({ target: captured.target })).toMatchObject({ status: 'closed' });
            expect(await read()).toMatchObject({ active: false, pendingActivationStatus: null });
            expect(await listPendingMessages({ actorUserId: owner.id, sessionId: session.id })).toMatchObject({ ok: true, pending: [
                { localId: 'before-the-reboot', status: 'queued' }, { localId: 'before-the-daemon-is-back', status: 'queued' }] });

            const pressed = await app.inject({ method: 'PATCH', url: `/v2/sessions/${session.id}/pending/before-the-reboot/action`,
                headers: { 'x-test-user-id': owner.id }, payload: { requestedAction: { v: 1, kind: 'enqueue' }, resumeWhenAvailable: true } });
            expect(pressed.statusCode, pressed.body).toBe(200);
        });
        expect(await read()).toMatchObject({ active: false, pendingActivationRequestId: 'before-the-reboot', pendingActivationStatus: 'waiting' });
    });

    it.each([
        { session: 'stopped', chooser: 'owner', starts: true },
        { session: 'running', chooser: 'owner', starts: false },
        { session: 'stopped', chooser: 'participant', starts: false },
    ] as const)('starts a $session Session for a message the $chooser sends as new after a crash: $starts', async ({ session: state, chooser, starts }) => {
        const owner = await createAccount('crash-owner');
        const session = await createSession(owner.id);
        const { machineId, presence } = await createCurrentPendingPublisher({ accountId: owner.id, sessionId: session.id });
        await db.machine.update({ where: { id: machineId }, data: { installationId: `install-${machineId}`,
            operationProtocolCapabilities: { sessionInputAdmission: { protocolVersions: [1] } }, operationProtocolCapabilitiesRevision: 1 } });
        const person = chooser === 'owner' ? owner : await createAccount('crash-participant');
        if (person !== owner) await shareSession({ sessionId: session.id, ownerId: owner.id, participantId: person.id, accessLevel: 'edit' });
        await withAuthenticatedTestApp(sessionPendingRoutes, async app => {
            const headers = { 'x-test-user-id': owner.id };
            const sent = await app.inject({ method: 'POST', url: `/v2/sessions/${session.id}/pending`, headers, payload: { localId: 'cut-off',
                targetMachineId: machineId, messageRole: 'user', requestedAction: { v: 1, kind: 'enqueue' }, ciphertext: 'original-input' } });
            expect(sent.statusCode, sent.body).toBe(200);
            await db.sessionPendingMessage.updateMany({ where: { sessionId: session.id }, data: { deliveryState: 'delivering', providerAction: 'send' } });
            const captured = await presence.captureMachineSessionTerminal({ binding: { accountId: owner.id, machineId, sessionId: session.id } });
            if (captured.status !== 'captured') throw new Error(`capture ${captured.status}`);
            await presence.finalizeMachineSessionTerminal({ target: captured.target });
            if (state === 'running') await db.session.update({ where: { id: session.id }, data: { active: true } });

            const chosen = await app.inject({ method: 'POST', url: `/v2/sessions/${session.id}/pending/cut-off/delivery/send-as-new`,
                headers: { 'x-test-user-id': person.id }, payload: {} });
            expect(chosen.statusCode, chosen.body).toBe(200);
            expect(await db.session.findUniqueOrThrow({ where: { id: session.id } })).toMatchObject({ pendingBlockedCount: 0, pendingCount: 1,
                pendingActivationRequestId: starts ? chosen.json().newLocalId : null, pendingActivationStatus: starts ? 'waiting' : null });
        });
    });

    it('acknowledges only the exact managed activation owned by Home on Pending enqueue and replay', async () => {
        const { owner, session, controller, guest } = await createManagedPendingFixture();
        const localId = 'accepted-managed-input';
        const requestedAction = { v: 1, kind: 'send_now' } as const;
        await withAuthenticatedTestApp(sessionPendingRoutes, async app => {
            const send = async (inputId: string, machineId = guest.id, action: { v: 1; kind: 'send_now' | 'enqueue' } = requestedAction,
                sessionId = session.id) => {
                const result = await app.inject({ method: 'POST', url: `/v2/sessions/${sessionId}/pending`,
                    headers: { 'x-test-user-id': owner.id }, payload: { localId: inputId, targetMachineId: machineId,
                        messageRole: 'user', requestedAction: action, ciphertext: 'original-input' } });
                expect(result.statusCode, result.body).toBe(200);
                return result.json();
            };
            const events = vi.spyOn(eventRouter, 'emitUpdate');
            let accepted;
            let managedUpdates;
            try {
                accepted = await send(localId);
                managedUpdates = events.mock.calls.map(([event]) => event).filter(event =>
                    event.recipientFilter?.type === 'machine-only' && event.recipientFilter.machineId === controller.id);
            } finally { events.mockRestore(); }
            expect(accepted).toMatchObject({ didWrite: true, managedActivationLocalId: localId });
            const first = await db.session.findUniqueOrThrow({ where: { id: session.id } });
            expect(first).toMatchObject({ pendingActivationRequestId: localId, pendingActivationStatus: 'waiting' });
            const expectedAuthorization = mapPendingActivationAuthorization(first);
            expect(expectedAuthorization).toMatchObject({ requestId: localId, status: 'waiting', managedWakeTargetV1: {
                enrolledMachineId: guest.id,
            } });
            expect(accepted.pendingActivationAuthorization).toEqual(expectedAuthorization);
            const managedCursor = await db.accountChange.findUniqueOrThrow({ where: { accountId_kind_entityId: {
                accountId: owner.id, kind: 'account', entityId: accepted.pendingActivationAuthorization.managedWakeTargetV1.managedId,
            } }, select: { cursor: true } });
            expect(managedUpdates).toEqual([expect.objectContaining({
                userId: owner.id,
                recipientFilter: { type: 'machine-only', machineId: controller.id },
                payload: expect.objectContaining({ seq: managedCursor.cursor, body: expect.objectContaining({
                    t: 'pending-changed', sessionId: session.id,
                    managedWakeTargetV1: accepted.pendingActivationAuthorization.managedWakeTargetV1,
                }) }),
            })]);
            expect(await send(localId)).toMatchObject({ didWrite: false, managedActivationLocalId: localId,
                pendingActivationAuthorization: expectedAuthorization });
            const replayed = await db.session.findUniqueOrThrow({ where: { id: session.id } });
            expect(replayed.pendingActivationRequestedAt).toEqual(first.pendingActivationRequestedAt);
            const unrelated = await send('another-input', guest.id, { v: 1, kind: 'enqueue' });
            expect(unrelated).not.toHaveProperty('managedActivationLocalId');
            expect(unrelated).not.toHaveProperty('pendingActivationAuthorization');

            const presence = createSessionPublisherPresence();
            const binding = { accountId: owner.id, machineId: guest.id, sessionId: session.id };
            const registered = await presence.registerPublisher({ socket: {}, binding,
                completeActivitySnapshot: { state: 'idle', activeCount: 0 } });
            if (registered.status !== 'registered') throw new Error('Expected current publisher');
            expect(await materializeNextPendingMessage({ actorUserId: owner.id, sessionId: session.id,
                publisherAuthority: { ...binding, committedFence: registered.committedFence } }))
                .toMatchObject({ ok: true, didMaterialize: true, message: { localId } });
            const providerOwned = await send(localId);
            expect(providerOwned).not.toHaveProperty('managedActivationLocalId');
            expect(await resolveAcceptedPendingDelivery({ actorUserId: owner.id, sessionId: session.id, localId,
                publisherAuthority: { ...binding, committedFence: registered.committedFence } }))
                .toMatchObject({ ok: true, didResolve: true });
            const terminal = await send(localId);
            expect(terminal).toMatchObject({ didWrite: false, terminal: true });
            expect(terminal).not.toHaveProperty('managedActivationLocalId');

            await db.machine.update({ where: { id: controller.id }, data: {
                operationProtocolCapabilities: { sessionInputAdmission: { protocolVersions: [1] } },
                operationProtocolCapabilitiesRevision: 1,
            } });
            const localSession = await createSession(owner.id);
            await db.accessKey.create({ data: { accountId: owner.id, machineId: controller.id, sessionId: localSession.id, data: 'encrypted' } });
            expect(await send('local-input', controller.id, requestedAction, localSession.id)).not.toHaveProperty('managedActivationLocalId');
        });
    });

    it('acknowledges a replay covered by a newer managed activation for the same admitted target', async () => {
        const { owner, session, controller, guest } = await createManagedPendingFixture();
        await db.machine.update({ where: { id: controller.id }, data: {
            operationProtocolCapabilities: { sessionInputAdmission: { protocolVersions: [1] } },
            operationProtocolCapabilitiesRevision: 1,
        } });
        await db.accessKey.create({ data: { accountId: owner.id, machineId: controller.id, sessionId: session.id, data: 'encrypted' } });
        await withAuthenticatedTestApp(sessionPendingRoutes, async app => {
            const send = async (localId: string, targetMachineId = guest.id) => {
                const response = await app.inject({ method: 'POST', url: `/v2/sessions/${session.id}/pending`,
                    headers: { 'x-test-user-id': owner.id }, payload: { localId, targetMachineId, messageRole: 'user',
                        requestedAction: { v: 1, kind: 'send_now' }, ciphertext: 'original-input' } });
                expect(response.statusCode, response.body).toBe(200);
                return response.json();
            };
            await send('local-input', controller.id);
            expect(await send('first-managed-input')).toMatchObject({ didWrite: true, managedActivationLocalId: 'first-managed-input' });
            expect(await send('second-managed-input')).toMatchObject({ didWrite: true, managedActivationLocalId: 'second-managed-input' });
            const activation = { pendingActivationRequestId: true, pendingActivationRequestedAt: true, pendingActivationManagedTarget: true } as const;
            const beforeReplay = await db.session.findUniqueOrThrow({ where: { id: session.id }, select: activation });
            expect(beforeReplay.pendingActivationRequestId).toBe('second-managed-input');

            expect(await send('first-managed-input')).toMatchObject({ didWrite: false, managedActivationLocalId: 'first-managed-input' });
            expect(await send('local-input', controller.id)).not.toHaveProperty('managedActivationLocalId');
            expect(await db.session.findUniqueOrThrow({ where: { id: session.id }, select: activation })).toEqual(beforeReplay);
        });
    });

    it("retains only the protected accepted target for managed wake and clears it on confirmed withdrawal", async () => {
        const { owner, session, homeId, controller, guest, managed } = await createManagedPendingFixture();
        const localId = `protected-wake-${randomUUID()}`;
        await expect(enqueuePendingMessageByAuthenticatedMachine({ accountId: owner.id, sourceMachineId: controller.id,
            targetMachineId: guest.id, sessionId: session.id, localId,
            content: { t: "encrypted", c: "private-input" }, requestedAction: { v: 1, kind: "send_now" } }))
            .resolves.toMatchObject({ status: "accepted" });
        const authorization = await db.session.findUniqueOrThrow({ where: { id: session.id } });
        expect(authorization).toMatchObject({ pendingActivationRequestId: localId,
            pendingActivationManagedTarget: { managedId: managed.id, enrolledMachineId: guest.id,
                controller: { machineId: controller.id, installationId: controller.installationId },
                origin: { kind: "session-input", pendingRequestId: localId, session: { homeId, sessionId: session.id } } } });
        expect(JSON.stringify(authorization.pendingActivationManagedTarget)).not.toContain("private-input");
        expect(await db.managedMachine.findUniqueOrThrow({ where: { id: managed.id } })).toMatchObject({ desired: "stop" });
        const request = { homeId, controller: { machineId: controller.id, installationId: controller.installationId! } };
        expect(await readManagedWakeTargets({ actorAccountId: owner.id, request }))
            .toMatchObject({ targets: [{ managedId: managed.id, origin: { kind: 'session-input', pendingRequestId: localId } }] });
        await withAuthenticatedTestApp(registerSessionListingRoutes, async app => {
            const response = await app.inject({ method: 'GET', url: '/v2/sessions', headers: { 'x-test-user-id': owner.id } });
            expect(response.statusCode).toBe(200);
            expect(response.json().sessions.find((row: { id: string }) => row.id === session.id))
                .toMatchObject({ pendingActivationAuthorization: { managedWakeTargetV1: { managedId: managed.id } } });
        });
        // Stored-reader normalization tolerates newer non-authority fields; strict ingress still rejects them.
        await db.session.update({ where: { id: session.id }, data: { pendingActivationManagedTarget: {
            ...(authorization.pendingActivationManagedTarget as Prisma.InputJsonObject), futureDisplay: 'ignored',
        } } });
        expect((await readManagedWakeTargets({ actorAccountId: owner.id, request })).targets).toHaveLength(1);
        const target = ManagedWakeTargetV1Schema.parse(authorization.pendingActivationManagedTarget);
        // The accepted placement cannot follow a replacement installation, even when its grants still exist.
        await db.machine.update({ where: { id: guest.id }, data: { installationId: 'replacement-target-installation' } });
        expect(await readManagedWakeTargets({ actorAccountId: owner.id, request })).toEqual({ targets: [] });
        await expect(inTx(tx => assertManagedWakeOriginCurrentInTx(tx, { row: managed, target })))
            .rejects.toMatchObject({ code: 'admission_unavailable' });
        await db.machine.update({ where: { id: guest.id }, data: { installationId: guest.installationId } });
        const admitted = await db.managedMachine.update({ where: { id: managed.id }, data: { intentRevision: { increment: 1 }, desired: 'start' } });
        await expect(inTx(tx => assertManagedWakeOriginCurrentInTx(tx, { row: admitted, target }))).resolves.toBeUndefined();
        // Reconnect requalifies the same accepted origin under the latest policy; it never creates another input.
        expect((await readManagedWakeTargets({ actorAccountId: owner.id, request })).targets).toMatchObject([
            { expectedIntentRevision: admitted.intentRevision, origin: target.origin },
        ]);
        await expect(deletePendingMessage({ actorUserId: owner.id, sessionId: session.id, localId, withdraw: true }))
            .resolves.toMatchObject({ ok: true, outcome: "removed" });
        expect(await db.session.findUniqueOrThrow({ where: { id: session.id } }))
            .toMatchObject({ pendingActivationRequestId: null, pendingActivationManagedTarget: null });
        expect(await readManagedWakeTargets({ actorAccountId: owner.id, request })).toEqual({ targets: [] });
        await expect(inTx(tx => assertManagedWakeOriginCurrentInTx(tx, { row: admitted, target })))
            .rejects.toMatchObject({ code: 'admission_unavailable' });
        expect(await db.managedMachine.findUniqueOrThrow({ where: { id: managed.id } })).toMatchObject({ desired: 'start' });
    });

    it.each([
        { author: 'owner', causedByCustodian: true, acceptedWork: true },
        { author: 'guest', causedByCustodian: false, acceptedWork: true },
        { author: 'unknown', causedByCustodian: false, acceptedWork: true },
        { author: 'embed visitor', causedByCustodian: true, acceptedWork: false },
        { author: 'embed key itself', causedByCustodian: true, acceptedWork: true },
        { author: 'automation key', causedByCustodian: true, acceptedWork: true },
    ] as const)('tells the controller who wrote the waiting message and whether it starts the computer by itself ($author)', async ({ author, ...expected }) => {
        const { owner, session, homeId, controller, guest, managed } = await createManagedPendingFixture();
        const provisioner = LUME_PLUGIN.manifest.contributes.machineProvisioners[0]!;
        const launch = { provider: { pluginId: 'fixture.compute', localId: 'compute' }, schemaVersion: 1, name: 'Guest', choices: {} };
        await db.managedMachine.update({ where: { id: managed.id }, data: { reviewedFacts: { launch, provisioner,
            optionStatus: 'current', prerequisites: [], billing: provisioner.billing, retentionCapabilities: provisioner.retention,
            retention: { kind: 'until-delete' }, wakeOnAcceptedMessage: true } } });
        const localId = `wake-author-${randomUUID()}`;
        if (author === 'unknown') {
            // A computer passed the message on, without anybody's proof of who wrote it.
            await expect(enqueuePendingMessageByAuthenticatedMachine({ accountId: owner.id, sourceMachineId: controller.id,
                targetMachineId: guest.id, sessionId: session.id, localId, content: { t: 'encrypted', c: 'private-input' },
                requestedAction: { v: 1, kind: 'send_now' } })).resolves.toMatchObject({ status: 'accepted' });
        } else if (author !== 'owner' && author !== 'guest') {
            const authentication = readSessionAccessAuthenticationFromRequest({ authAuthority: 'account_automation', authTokenKind: 'api_token',
                apiTokenPrincipal: { grant: API_TOKEN_FULL_GRANT_V1, parentTokenId: author === 'embed visitor' ? 'embed-key' : null,
                    embedConfig: author !== 'automation key' ? { v: 1, ui: { attachments: true }, newChat: null, organization: { folderId: null, tagIds: [] }, style: null } : null } });
            await expect(enqueuePendingMessageWithAction({ actorUserId: owner.id, sessionId: session.id, localId, targetMachineId: guest.id, messageRole: 'user',
                content: { t: 'encrypted', c: 'private-input' }, requestedAction: { v: 1, kind: 'send_now' }, authentication })).resolves.toMatchObject({ ok: true });
        } else {
            const sender = author === 'owner' ? owner : await createAccount('managed-input-guest');
            if (author === 'guest') await shareSession({ sessionId: session.id, ownerId: owner.id, participantId: sender.id, accessLevel: 'edit' });
            await withAuthenticatedTestApp(sessionPendingRoutes, async app => {
                const response = await app.inject({ method: 'POST', url: `/v2/sessions/${session.id}/pending`,
                    headers: { 'x-test-user-id': sender.id }, payload: { localId, targetMachineId: guest.id, messageRole: 'user',
                        requestedAction: { v: 1, kind: 'send_now' }, ciphertext: 'private-input' } });
                expect(response.statusCode, response.body).toBe(200);
            });
        }
        const { pendingActivationManagedTarget } = await db.session.findUniqueOrThrow({ where: { id: session.id } });
        const target = ManagedWakeTargetV1Schema.parse(pendingActivationManagedTarget);
        const prepared = await prepareManagedPolicy({ custodianAccountId: owner.id, input: { homeId, managedId: managed.id,
            expectedIntentRevision: managed.intentRevision, requestId: `policy-${localId}`,
            controller: { machineId: controller.id, installationId: controller.installationId! },
            purpose: { kind: 'accepted-input-start', target } } });
        expect(prepared).toMatchObject({ machine: { desired: 'start' }, replayed: false });
        expect({ causedByCustodian: 'causedByCustodian' in prepared, acceptedWork: 'acceptedWork' in prepared }).toEqual(expected);
        if (author === 'guest') {
            // Starting the computer doesn't widen what the Agent may do for this sender.
            const { inputAdmissionReceipt } = await db.sessionPendingMessage.findUniqueOrThrow({ where: { sessionId_localId: { sessionId: session.id, localId } } });
            const limits = readStoredSessionInputAdmissionReceipt(inputAdmissionReceipt)?.callerInputConstraints;
            expect(limits?.permissionModes).toContain('default');
            expect(limits?.permissionModes).not.toContain('yolo');
        }
        await db.managedMachine.update({ where: { id: managed.id }, data: { wakeOnAcceptedMessage: false } });
        await expect(prepareManagedPolicy({ custodianAccountId: owner.id, input: { homeId, managedId: managed.id,
            expectedIntentRevision: managed.intentRevision, requestId: `opted-out-${localId}`,
            controller: { machineId: controller.id, installationId: controller.installationId! },
            purpose: { kind: 'accepted-input-start', target } } })).rejects.toMatchObject({ code: 'intent_changed' });
    });

    it("reports a definite managed activation failure only from its exact authenticated current controller", async () => {
        const { owner, session, homeId, controllerKeys, controller, guest, managed } = await createManagedPendingFixture();
        // A definite runtime refusal is reported by the original authenticated controller, never by possession of a target reference.
        const failureId = `failure-${randomUUID()}`;
        await enqueuePendingMessageByAuthenticatedMachine({ accountId: owner.id, sourceMachineId: controller.id,
            targetMachineId: guest.id, sessionId: session.id, localId: failureId,
            content: { t: 'encrypted', c: 'still-owned-original' }, requestedAction: { v: 1, kind: 'send_now' } });
        const failureTarget = ManagedWakeTargetV1Schema.parse((await db.session.findUniqueOrThrow({ where: { id: session.id } })).pendingActivationManagedTarget);
        const failurePath = '/v1/machines/managed/controller/activation-failed';
        const failureBody = { target: failureTarget, failureCode: 'runtime_start_failed' };
        const proof = encodeManagedPolicyProofV1(createManagedPolicyProofV1({
            correlation: { homeId, managedId: managed.id, controller: failureTarget.controller,
                expectedIntentRevision: failureTarget.expectedIntentRevision, requestId: `report-${failureId}` },
            purpose: { kind: 'accepted-input-start', target: failureTarget }, resource: ManagedResourceV1Schema.parse(managed.resource),
            custodianAccountId: owner.id, path: failurePath, body: failureBody, privateKey: controllerKeys.secretKey,
        }));
        await withAuthenticatedTestApp(registerManagedMachineRoutes, async app => {
            const send = (signed = true, actor = owner.id) => app.inject({ method: 'POST', url: failurePath,
                headers: { 'x-test-user-id': actor, ...(signed ? { [MANAGED_POLICY_PROOF_HEADER]: proof } : {}) }, payload: failureBody });
            expect((await send()).json()).toEqual({ ok: true, didFail: false });
            await db.managedMachine.update({ where: { id: managed.id }, data: {
                observation: { observedAt: Date.now(), availability: 'present', power: 'running' },
            } });
            expect((await send()).json()).toEqual({ ok: true, didFail: true });
            expect(await db.session.findUniqueOrThrow({ where: { id: session.id } })).toMatchObject({ pendingActivationStatus: 'failed' });
            // Same-action retry preserves custody and arms a new timestamp, making the old signed failure stale.
            await updatePendingRequestedAction({ actorUserId: owner.id, sessionId: session.id, localId: failureId,
                requestedAction: { v: 1, kind: 'send_now' }, resumeWhenAvailable: true });
            expect((await send(false)).statusCode).toBe(403);
            expect((await send(true, 'wrong-controller-custodian')).statusCode).toBe(403);
            expect((await send()).json()).toEqual({ ok: true, didFail: false });
            // A retired controller may still finish what it was given; its old report changes nothing here.
            await db.machine.update({ where: { id: controller.id }, data: { installationId: 'retired-controller-installation' } });
            expect((await send()).json()).toEqual({ ok: true, didFail: false });
            await db.machine.update({ where: { id: controller.id }, data: { installationId: failureTarget.controller.installationId, revokedAt: new Date() } });
            expect((await send()).json()).toEqual({ ok: true, didFail: false });
            expect(await db.session.findUniqueOrThrow({ where: { id: session.id } })).toMatchObject({ pendingActivationStatus: 'waiting' });
        });
    });

    it.each([false, true])('returns the exact Team publication refusal for a committed input (typed: %s)', async typed => {
        const owner = await createAccount('withdrawn-input-owner');
        const session = await createSession(owner.id);
        const localId = `withdrawn-input-${randomUUID()}`;
        const input = { actorUserId: owner.id, sessionId: session.id, localId };
        expect(await enqueuePendingMessage({ ...input, messageRole: 'user', ciphertext: 'retained-input' }))
            .toMatchObject({ ok: true });
        expect(await materializeNextPendingMessage({ actorUserId: owner.id, sessionId: session.id }))
            .toMatchObject({ ok: true, didMaterialize: true, message: { localId } });
        // The native send already published its user row; Home has no Turn begin witness.
        expect(await createSessionMessage({ ...input, inputAdmission: 'authenticatedAccount', authentication,
            messageRole: 'user', ciphertext: 'retained-input' })).toMatchObject({ ok: true, didWrite: true });
        const runtimeIssueV1 = { v: 1 as const, scope: 'primary_session' as const, status: 'failed' as const,
            source: 'team_credential' as const, code: 'session_team_credential_binding_rejected', occurredAt: Date.now(),
            failureCause: { phase: 'turn_start' as const, failureReason: 'permission_denied' as const,
                providerErrorCode: 'access_removed', retryable: false } };
        if (typed) {
            const progress = await inTx(tx => createSessionInputReplyProgressInTx(tx, {
                accountId: owner.id, requestSessionId: session.id, reply: { mode: 'wait' },
            }));
            if (!progress) throw new Error('Canonical reply admission failed');
            await db.sessionPendingMessage.update({ where: { sessionId_localId: { sessionId: session.id, localId } },
                data: { replyProgress: progress, replyDisposition: progress.disposition } });
        }
        await withAuthenticatedTestApp(app => {
            registerSessionMessageRoutes(app);
            sessionPendingRoutes(app);
        }, async app => {
            const read = () => app.inject({
                method: 'GET', url: `/v2/sessions/${session.id}/messages/by-local-id/${localId}`,
                headers: { 'x-test-user-id': owner.id },
            });
            const initial = await read();
            expect(initial.statusCode, initial.body).toBe(200);
            expect(initial.json().message).not.toHaveProperty('inputDeliveryIssue');
            const block = await app.inject({
                method: 'POST', url: `/v2/sessions/${session.id}/pending/${localId}/delivery/block`,
                headers: { 'x-test-user-id': owner.id },
                payload: { reason: 'team_access_removed', ...(typed ? { runtimeIssueV1 } : {}) },
            });
            expect(block.statusCode, block.body).toBe(200);
            expect(block.json()).toMatchObject({ ok: true });
            const refused = await read();
            expect(refused.statusCode, refused.body).toBe(200);
            expect(refused.json()).toMatchObject({ message: { inputDeliveryIssue: typed ? runtimeIssueV1 : {
                code: 'team_access_removed', failureCause: { phase: 'turn_start', providerErrorCode: 'team_access_removed' },
            } } });
            if (!typed) return;

            const outsider = await createAccount('unrelated-account');
            const pendingPath = `/v2/sessions/${session.id}/pending`;
            const recover = (actorId = owner.id) => app.inject({
                method: 'POST', url: `${pendingPath}/${localId}/delivery/send-as-new`,
                headers: { 'x-test-user-id': actorId }, payload: {},
            });
            expect((await recover(outsider.id)).statusCode).toBe(404);
            const originalKey = { sessionId_localId: { sessionId: session.id, localId } };
            const original = await db.sessionPendingMessage.findUniqueOrThrow({ where: originalKey });
            expect(original.replyProgress).toMatchObject({ mode: 'wait', outcome: { kind: 'failed' } });

            const listed = await app.inject({ method: 'GET', url: pendingPath, headers: { 'x-test-user-id': owner.id } });
            expect.soft(listed.json().pending).toContainEqual(expect.objectContaining({
                localId, recovery: { canSendAsNew: true },
            }));
            const resent = await recover();
            expect(resent.statusCode, resent.body).toBe(200);
            const { newLocalId } = resent.json<{ newLocalId: string }>();
            expect(newLocalId).not.toBe(localId);
            expect((await recover()).json()).toMatchObject({ ok: true, newLocalId });
            expect(await db.sessionPendingMessage.findUniqueOrThrow({ where: originalKey })).toMatchObject({
                status: 'discarded', discardedReason: 'resent_as_new', replyProgress: original.replyProgress,
            });
            expect(await db.sessionPendingMessage.findUniqueOrThrow({
                where: { sessionId_localId: { sessionId: session.id, localId: newLocalId } },
            })).toMatchObject({
                status: 'queued', deliveryState: null, replyProgress: null, content: original.content,
                authorAccountId: original.authorAccountId,
            });
        });
    });

    it.each([{ committed: false, typed: true }, { committed: true, typed: true }, { committed: false, typed: false }])('carries the publication cause through the Workflow reply (%j)', async ({ committed, typed }) => {
        harness.resetEnv({ HAPPIER_FEATURE_ENCRYPTION__STORAGE_POLICY: 'optional' });
        const owner = await db.account.create({
            data: { ...createSignedAccountContentBinding(), encryptionMode: 'plain' }, select: { id: true },
        });
        const session = await createSession(owner.id);
        await db.session.update({ where: { id: session.id }, data: { encryptionMode: 'plain', metadata: '{}' } });
        const workflow = { purpose: 'invocation' as const, runId: randomUUID(), invocationRecordId: randomUUID() };
        const localId = deriveWorkflowSessionInputLocalIdV2(workflow);
        const progress = await inTx(tx => createSessionInputReplyProgressInTx(tx, {
            accountId: owner.id, requestSessionId: session.id, reply: { mode: 'wait', workflow },
        }));
        if (!progress) throw new Error('Canonical reply admission failed');
        const content = { t: 'plain' as const, v: { role: 'user', content: { type: 'text', text: 'Workflow input' } } };
        expect(await enqueuePendingMessage({ actorUserId: owner.id, sessionId: session.id, localId, content }))
            .toMatchObject({ ok: true });
        expect(await materializeNextPendingMessage({ actorUserId: owner.id, sessionId: session.id }))
            .toMatchObject({ ok: true, didMaterialize: true });
        await db.sessionPendingMessage.update({ where: { sessionId_localId: { sessionId: session.id, localId } },
            data: { replyProgress: progress, replyDisposition: progress.disposition } });
        if (committed) expect(await createSessionMessage({ actorUserId: owner.id, sessionId: session.id, localId,
            inputAdmission: 'authenticatedAccount', authentication, messageRole: 'user', content }))
            .toMatchObject({ ok: true, didWrite: true });
        const reason = typed ? 'team_access_removed' : 'provider_rejected_before_acceptance';
        const refusal = { runtimeIssueV1: { v: 1 as const, scope: 'primary_session' as const, status: 'failed' as const,
            code: 'session_team_credential_binding_rejected', source: 'team_credential' as const, occurredAt: Date.now(),
            sanitizedPreview: 'PRIVATE_DIAGNOSTIC_MUST_NOT_TRAVEL',
            failureCause: { code: 'session_team_credential_binding_rejected', phase: 'turn_start' as const,
                failureReason: 'permission_denied' as const, providerErrorCode: 'access_removed',
                providerErrorMessage: 'PRIVATE_DIAGNOSTIC_MUST_NOT_TRAVEL' } } };
        await withAuthenticatedTestApp(sessionPendingRoutes, async app => {
            const response = await app.inject({ method: 'POST',
                url: `/v2/sessions/${session.id}/pending/${localId}/delivery/block`,
                headers: { 'x-test-user-id': owner.id }, payload: { reason, ...(typed ? refusal : {}) } });
            expect(response.statusCode, response.body).toBe(200);
            expect(response.json()).toMatchObject({ ok: true });
        });
        expect(await db.sessionPendingMessage.findUniqueOrThrow({ where: { sessionId_localId: { sessionId: session.id, localId } } }))
            .toMatchObject({ deliveryState: 'blocked', deliveryBlockedReason: reason,
                replyProgress: { outcome: typed ? { kind: 'failed', runtimeIssueV1: { code: 'session_team_credential_binding_rejected' } } : { kind: 'failed' } } });
        expect(JSON.stringify(await db.sessionPendingMessage.findUniqueOrThrow({ where: { sessionId_localId: { sessionId: session.id, localId } } }))).not.toContain('PRIVATE_DIAGNOSTIC_MUST_NOT_TRAVEL');
        const freshId = localId + '-after-regrant';
        await enqueuePendingMessage({ actorUserId: owner.id, sessionId: session.id, localId: freshId,
            content, requestedAction: { v: 1, kind: 'enqueue' } });
        // A final Team refusal keeps its own row and lets fresh input through after the person has access again.
        expect(await materializeNextPendingMessage({ actorUserId: owner.id, sessionId: session.id }))
            .toMatchObject(typed ? { ok: true, didMaterialize: true, message: { localId: freshId } }
                : { ok: true, didMaterialize: false, deferredReason: 'waiting_for_predecessor' });
        expect(await db.sessionPendingMessage.findUniqueOrThrow({ where: { sessionId_localId: { sessionId: session.id, localId } } }))
            .toMatchObject({ deliveryState: 'blocked', deliveryBlockedReason: reason });

        await withAuthenticatedTestApp(app => {
            registerSessionMessageRoutes(app);
            registerSessionListingRoutes(app);
            registerAccountEncryptionRoutes(app);
            sessionPendingRoutes(app);
        }, async app => {
            const origin = 'https://workflow-pending.test';
            const restore = installAxiosFastifyAdapter({ app, origin });
            const request = axios.interceptors.request.use(config => {
                config.headers.set('x-test-user-id', owner.id);
                return config;
            });
            const socket = vi.spyOn(cliSessionSockets, 'createSessionScopedSocketConnection').mockImplementation(() => {
                const connection = createApiSessionSocketStub({ connected: true });
                return { socket: connection, transport: createSocketTransportAdapter(connection) } as ReturnType<typeof cliSessionSockets.createSessionScopedSocketConnection>;
            });
            vi.stubGlobal('fetch', async () => Response.json(FeaturesResponseSchema.parse({ features: {}, capabilities: {
                encryption: { storagePolicy: 'optional', allowAccountOptOut: true, defaultAccountMode: 'plain' },
                session: { pendingInput: { protocolVersion: 5 } },
            } })));
            const document = { text: 'Workflow input', references: [], attachments: [] };
            const execute = createWorkflowSessionStepExecutor({
                credentials: { token: 'workflow-pending-fixture', encryption: null },
                prepareConversation: async () => { throw new Error('The original input already has a Session'); },
                materializeConversation: async () => { throw new Error('The original input was already admitted'); },
            });
            try {
                const result = await runWithServerHttpBaseUrl(origin, () => execute({
                    runId: workflow.runId,
                    invocation: { kind: 'happier.workflow-progress.v1', invocationPath: { blockId: 'shared-model', scope: [] },
                        blockKind: 'step', attempt: '0', logicalInvocationRecordId: workflow.invocationRecordId,
                        execution: { kind: 'session', sessionId: session.id, localInputId: localId } },
                    step: { kind: 'step', id: 'shared-model', document, input: [], result: { kind: 'text' }, timeoutMs: 1000 },
                    input: { ...document, values: [] },
                    execution: {},
                    executionTarget: { kind: 'session' },
                    workspace: { machineId: 'fixture-machine', directory: '/repo', checkoutRootPath: '/repo' },
                    authorization: { principal: { kind: 'host' }, admittedPermissionCeiling: 'default' },
                    onInputAccepted: async () => {},
                    beforeInputAdmission: async () => {},
                }));
                expect(result).toMatchObject({
                    kind: 'failed',
                    ...(typed ? { runtimeIssueV1: { code: 'session_team_credential_binding_rejected',
                        failureCause: { phase: 'turn_start', providerErrorCode: 'access_removed' } } } : { code: 'session_input_failed' }),
                });
                if (!typed) expect(result).not.toHaveProperty('runtimeIssueV1');
            } finally {
                vi.unstubAllGlobals();
                socket.mockRestore();
                axios.interceptors.request.eject(request);
                restore();
            }
        });
    });

    it("withdraw reports actual removal and never mistakes an absent or accepted request for a restored draft", async () => {
        // Terminal lifecycle writes require the real Account encryption currentness boundary.
        const owner = await db.account.create({ data: createSignedAccountContentBinding(), select: { id: true } });
        const session = await createSession(owner.id);
        const localId = `withdraw-${randomUUID()}`;
        const request = { actorUserId: owner.id, sessionId: session.id, localId, withdraw: true };
        await enqueuePendingMessage({ ...request, ciphertext: "withdraw-original", requestedAction: { v: 1, kind: "send_now" } });
        await expect(deletePendingMessage(request)).resolves.toMatchObject({ ok: true, outcome: "removed", pendingCount: 0 });
        await expect(db.session.findUniqueOrThrow({ where: { id: session.id } })).resolves.toMatchObject({ pendingActivationRequestId: null });
        await expect(deletePendingMessage(request)).resolves.toMatchObject({ ok: true, outcome: "delivery_unknown" });

        const acceptedId = `accepted-${randomUUID()}`;
        await enqueuePendingMessage({ ...request, localId: acceptedId, ciphertext: "accepted-original" });
        await materializeNextPendingMessage({ actorUserId: owner.id, sessionId: session.id });
        await expect(deletePendingMessage({ ...request, localId: acceptedId })).resolves.toMatchObject({ ok: true, outcome: "delivery_unknown" });
        await resolveAcceptedPendingDelivery({ actorUserId: owner.id, sessionId: session.id, localId: acceptedId });
        const turnMutationResults: Awaited<ReturnType<typeof applySessionTurnMutation>>[] = [];
        const turn = createSessionTurnLifecycle({ agentId: 'custom-acp',
            // Daemon marker publication is an OS boundary; host serialization remains real.
            onAcceptedTurnLifecycle: async () => {}, session: {
            sessionId: session.id, enqueueSessionTurnMutation: async mutation => {
                turnMutationResults.push(await applySessionTurnMutation({ actorUserId: owner.id, authentication, mutation }));
            },
        } });
        turn.observeRuntimeEvent(AgentSessionRuntimeEventV1Schema.parse({ kind: 'turn-start', sequence: 1,
            sessionId: session.id, turnId: 'accepted-failed-turn', startedBy: 'host', emittedAtMs: 100 }));
        turn.observeRuntimeEvent(AgentSessionRuntimeEventV1Schema.parse({ kind: 'turn-failed', sequence: 2,
            sessionId: session.id, turnId: 'accepted-failed-turn', emittedAtMs: 200,
            diagnostic: { code: 'acp_turn_failed', severity: 'error', message: 'Cannot connect to API', details: { requestErrorCode: -32603 } } }));
        await turn.drainAcceptedLifecycle();
        expect(turnMutationResults.filter(result => !result.ok)).toEqual([]);
        expect(turnMutationResults).toMatchObject([{ ok: true, didApply: true }, { ok: true, didApply: true }]);
        const failedSession = await db.session.findUniqueOrThrow({ where: { id: session.id } });
        expect(failedSession).toMatchObject({
            latestTurnStatus: 'failed', pendingCount: 0, pendingBlockedCount: 0,
        });
        expect(JSON.parse(failedSession.lastRuntimeIssue!)).toMatchObject({
            code: 'acp_turn_failed', sanitizedPreview: 'ACP -32603: Cannot connect to API',
        });
        await expect(deletePendingMessage({ ...request, localId: acceptedId })).resolves.toMatchObject({ ok: true, outcome: "already_delivered" });
        await expect(db.sessionMessage.count({ where: { sessionId: session.id, localId: acceptedId } })).resolves.toBe(1);
        const rejectedId = `rejected-${randomUUID()}`;
        await enqueuePendingMessage({ ...request, localId: rejectedId, ciphertext: 'rejected-original' });
        await materializeNextPendingMessage({ actorUserId: owner.id, sessionId: session.id });
        // Host admission persists the user row before the provider can accept it.
        await createCommittedTranscriptMessage({ sessionId: session.id, localId: rejectedId,
            seq: 2, messageRole: 'user', ciphertext: 'rejected-original' });
        await blockPendingDelivery({ actorUserId: owner.id, sessionId: session.id, localId: rejectedId,
            reason: 'provider_rejected_before_acceptance' });
        await expect(deletePendingMessage({ ...request, localId: rejectedId })).resolves.toMatchObject({
            ok: true, outcome: 'removed', pendingCount: 0, pendingBlockedCount: 0,
        });
        // The transcript keeps it, and says that no Agent took it.
        expect(await db.sessionMessage.findMany({ where: { sessionId: session.id, localId: rejectedId } }))
            .toMatchObject([{ deliveryResolution: { notDelivered: { reason: 'provider_rejected_before_acceptance' } } }]);
        await expect(deletePendingMessage({ ...request, localId: rejectedId })).resolves.toMatchObject({ ok: true, outcome: 'removed' });
        expect(await db.sessionMessage.findFirstOrThrow({ where: { sessionId: session.id, localId: acceptedId } }))
            .not.toMatchObject({ deliveryResolution: { notDelivered: {} } });
        // Under "Not sent" the row is discarded while the transcript keeps the message. As with Re-queue, the row decides.
        const discardAdmitted = async (localId: string, seq: number, reason: 'refused' | 'dismissed') => {
            await enqueuePendingMessage({ ...request, localId, ciphertext: localId });
            await materializeNextPendingMessage({ actorUserId: owner.id, sessionId: session.id });
            await createCommittedTranscriptMessage({ sessionId: session.id, localId, seq, messageRole: 'user', ciphertext: localId });
            if (reason === 'refused') {
                await discardPendingMessage({ actorUserId: owner.id, sessionId: session.id, localId, reason: 'cloud_permission_policy_unsupported' });
                return;
            }
            await blockPendingDelivery({ actorUserId: owner.id, sessionId: session.id, localId, reason: 'delivery_outcome_uncertain' });
            await dismissPendingDelivery({ actorUserId: owner.id, sessionId: session.id, localId });
        };
        const notSentId = `not-sent-${randomUUID()}`;
        await discardAdmitted(notSentId, 3, 'refused');
        await expect(deletePendingMessage({ ...request, localId: notSentId })).resolves.toMatchObject({
            ok: true, outcome: 'removed', pendingCount: 0, pendingBlockedCount: 0,
        });
        expect(await db.sessionPendingMessage.count({ where: { sessionId: session.id, localId: notSentId } })).toBe(0);
        expect(await db.sessionMessage.findFirst({ where: { sessionId: session.id, localId: notSentId } }))
            .toMatchObject({ deliveryResolution: { notDelivered: { reason: 'cloud_permission_policy_unsupported' } } });
        const dismissedId = `dismissed-${randomUUID()}`;
        await discardAdmitted(dismissedId, 4, 'dismissed');
        expect(await db.sessionPendingMessage.findFirst({ where: { sessionId: session.id, localId: dismissedId } }))
            .toMatchObject({ status: 'discarded', discardedReason: 'dismissed_uncertain' });
        await expect(deletePendingMessage({ ...request, localId: dismissedId })).resolves.toMatchObject({ ok: true, outcome: 'already_delivered' });
        await withAuthenticatedTestApp(sessionPendingRoutes, async app => {
            const removedId = `route-withdraw-${randomUUID()}`;
            await enqueuePendingMessage({ actorUserId: owner.id, sessionId: session.id, localId: removedId, ciphertext: 'route-original' });
            const withdrawn = await app.inject({ method: 'POST', url: `/v2/sessions/${session.id}/pending/${removedId}/withdraw`,
                headers: { 'x-test-user-id': owner.id }, payload: {} });
            expect(withdrawn.statusCode).toBe(200);
            expect(withdrawn.json()).toMatchObject({ ok: true, outcome: 'removed' });
            const legacy = await app.inject({ method: 'DELETE', url: `/v2/sessions/${session.id}/pending/${removedId}`,
                headers: { 'x-test-user-id': owner.id } });
            expect(legacy.statusCode).toBe(200);
            expect(legacy.json()).not.toHaveProperty('outcome');
            // A message its sender took along into a new Session isn't a failed one here, whatever it had waited for.
            const movedId = `moved-${randomUUID()}`;
            await enqueuePendingMessage({ ...request, localId: movedId, ciphertext: 'moved-original' });
            await materializeNextPendingMessage({ actorUserId: owner.id, sessionId: session.id });
            await createCommittedTranscriptMessage({ sessionId: session.id, localId: movedId, seq: 5, messageRole: 'user', ciphertext: 'moved-original' });
            await blockPendingDelivery({ actorUserId: owner.id, sessionId: session.id, localId: movedId, reason: 'provider_rejected_before_acceptance' });
            const moved = await app.inject({ method: 'POST', url: `/v2/sessions/${session.id}/pending/${movedId}/withdraw`,
                headers: { 'x-test-user-id': owner.id }, payload: { reason: 'moved_to_new_session' } });
            expect(moved.json()).toMatchObject({ ok: true, outcome: 'removed' });
            expect((await db.sessionMessage.findFirstOrThrow({ where: { sessionId: session.id, localId: movedId } })).deliveryResolution)
                .toEqual({ notDelivered: { reason: 'moved_to_new_session' } });
        });
    });

    it("treats deletePendingMessage as a no-op when the localId does not exist", async () => {
        const owner = await createAccount("owner");
        const session = await createSession(owner.id, { id: true, pendingVersion: true, pendingCount: true });

        const localId = `missing-${randomUUID()}`;
        const res = await deletePendingMessage({ actorUserId: owner.id, sessionId: session.id, localId });
        expect(res.ok).toBe(true);
        if (!res.ok) throw new Error("expected ok");
        expect(res.pendingVersion).toBe(session.pendingVersion);
        expect(res.pendingCount).toBe(session.pendingCount);
        expect(res.recipientCursors).toEqual([]);

        const after = await db.session.findUnique({
            where: { id: session.id },
            select: { pendingVersion: true, pendingCount: true },
        });
        expect(after?.pendingVersion).toBe(session.pendingVersion);
        expect(after?.pendingCount).toBe(session.pendingCount);
    });

    it("treats discardPendingMessage as a no-op when message is already discarded", async () => {
        const owner = await createAccount("owner");
        const session = await createSession(owner.id);

        const localId = `a-${randomUUID()}`;
        const enqueue = await enqueuePendingMessage({
            actorUserId: owner.id,
            sessionId: session.id,
            localId,
            ciphertext: "cipher-a-1",
        });
        expect(enqueue.ok).toBe(true);
        if (!enqueue.ok) throw new Error("expected enqueue to succeed");

        const firstDiscard = await discardPendingMessage({ actorUserId: owner.id, sessionId: session.id, localId, reason: "test" });
        expect(firstDiscard.ok).toBe(true);
        if (!firstDiscard.ok) throw new Error("expected first discard to succeed");

        const beforeSecondDiscard = await db.session.findUniqueOrThrow({
            where: { id: session.id },
            select: { pendingVersion: true, pendingCount: true },
        });

        const secondDiscard = await discardPendingMessage({ actorUserId: owner.id, sessionId: session.id, localId, reason: "test-2" });
        expect(secondDiscard.ok).toBe(true);
        if (!secondDiscard.ok) throw new Error("expected second discard to succeed");
        expect(secondDiscard.pendingVersion).toBe(beforeSecondDiscard.pendingVersion);
        expect(secondDiscard.pendingCount).toBe(beforeSecondDiscard.pendingCount);
        expect(secondDiscard.recipientCursors).toEqual([]);

        const afterSecondDiscard = await db.session.findUniqueOrThrow({
            where: { id: session.id },
            select: { pendingVersion: true, pendingCount: true },
        });
        expect(afterSecondDiscard.pendingVersion).toBe(beforeSecondDiscard.pendingVersion);
        expect(afterSecondDiscard.pendingCount).toBe(beforeSecondDiscard.pendingCount);
    });

    it("admits exact target machine events through authenticated durable custody", async () => {
        const { machineUpdateHandler } = await import("@/app/api/socket/machineUpdateHandler");
        const protocol = await import("@happier-dev/protocol");
        const owner = await createAccount("target-machine-transport");
        const session = await createSession(owner.id);
        const publisher = await createCurrentPendingPublisher({ accountId: owner.id, sessionId: session.id });
        await db.machine.update({ where: { id: publisher.machineId }, data: {
            installationId: `install-${publisher.machineId}`,
            operationProtocolCapabilities: { sessionInputAdmission: { protocolVersions: [1, 2] } }, operationProtocolCapabilitiesRevision: 1,
        } });
        const io = new SocketIOServer(createServer());
        try {
            const socket = createAuthenticatedFakeSocket({ nsp: io.of('/'), data: { clientType: "machine-scoped", machineId: publisher.machineId } });
            machineUpdateHandler(owner.id, socket as unknown as Parameters<typeof machineUpdateHandler>[1], {
                operationSocketBatchLimits: { ok: true, limits: { maxItems: 200, maxSerializedBytes: 524_288 } },
            });
            let response: unknown;
            const request = { v: 2, sessionId: session.id, targetMachineId: publisher.machineId, recipient: { kind: "execution_run", runId: "run-a" }, localId: "target-machine", content: { t: "encrypted", c: "cipher-target" }, requestedAction: { v: 1, kind: "enqueue" } };
            await getSocketHandler(socket, protocol.SESSION_PENDING_EXECUTION_RUN_ENQUEUE_BY_MACHINE_EVENT_V2)({ ...request, recipient: { ...request.recipient, label: "untrusted" } }, (value: unknown) => { response = value; });
            expect(response).toMatchObject({ v: 2, result: { status: "rejected", code: "session_input_invalid" } });
            await getSocketHandler(socket, protocol.SESSION_PENDING_EXECUTION_RUN_ENQUEUE_BY_MACHINE_EVENT_V2)(request, (value: unknown) => { response = value; });
            expect(response).toMatchObject({ v: 2, result: { status: "accepted", localId: request.localId } });
            expect(await db.sessionPendingMessage.findUnique({ where: { sessionId_localId: { sessionId: session.id, localId: request.localId } } })).toMatchObject({ targetExecutionRunId: "run-a" });
            expect(await listPendingMessages({ actorUserId: owner.id, sessionId: session.id })).toMatchObject({ ok: true, pending: [] });
        } finally {
            await io.close();
        }
    });

    const runPendingSenderCases = ["owner", "owner-foreign-carrier", "automation", "api-token", "session-runtime", "other-person", "share-link",
        "unsigned-machine", "automation-edit", "signed-owner", "signed-owner-foreign-carrier", "signed-other-person", "signed-agent",
        "signed-automation", "signed-old"] as const;
    const mainPendingSenderCases = ["owner-foreign-carrier", "signed-owner-foreign-carrier", "other-person", "signed-other-person",
        "automation", "signed-automation", "unsigned-machine", "signed-old", "approval-result", "approval-result-edit",
        "cli-continuation", "cli-manager", "cli-follow", "legacy-continuation", "legacy-follow", "cli-terminal"] as const;
    it.each([
        ...runPendingSenderCases.map(sender => ["Run", sender] as const),
        ...mainPendingSenderCases.map(sender => ["Session", sender] as const),
    ])(
        "materializes the verified %s sender through Home for %s",
        async (destination, sender) => {
            harness.resetEnv({ HAPPIER_FEATURE_ENCRYPTION__STORAGE_POLICY: "optional", HAPPIER_FEATURE_SESSIONS_FOLLOWING__ENABLED: "true" });
            const protocol = await import("@happier-dev/protocol");
            const { createMaterializedEphemeralRunnerFixture } = await import("@/app/ephemeralRunner/materializedRunner.testkit");
            const { preparePlainAccountApiTokenLabel } = await import("@/testkit/privateLabelFixture");
            const homeId = await getOrCreateServerIdentityId();
            const fixture = await createMaterializedEphemeralRunnerFixture({ sessionActive: true });
            const { accountId, sessionId } = fixture;
            const cliSend = sender.startsWith("cli-");
            const follow = sender === "cli-follow" || sender === "legacy-follow";
            const continuation = sender === "cli-continuation" || sender === "legacy-continuation";
            const approvalResult = sender === "approval-result" || sender === "approval-result-edit";
            const ownerOnForeignCarrier = sender === "owner-foreign-carrier" || sender === "signed-owner-foreign-carrier";
            const terminal = sender === "cli-terminal";
            const foreignCarrier = ownerOnForeignCarrier || (cliSend && !terminal);
            const installedAccountId = foreignCarrier
                ? (await db.account.create({ data: { publicKey: `pending-custodian-${randomUUID()}`, encryptionMode: "plain" } })).id : accountId;
            const standardMachine = foreignCarrier || terminal || sender === "signed-agent" || sender === "signed-other-person";
            const machineId = standardMachine ? randomUUID() : fixture.machineId;
            const installationId = standardMachine ? randomUUID() : fixture.installationId;
            if (standardMachine) {
                await db.machine.create({ data: {
                    id: machineId, accountId: installedAccountId,
                    metadata: encodePlainMachineStoredContent({ host: "fixture", platform: "linux", happyCliVersion: "test",
                        homeDir: "/home/test", happyHomeDir: "/home/test/.happier" }),
                    dataEncryptionKey: decodeBase64(MACHINE_PLAIN_DATA_KEY_MARKER), installationId,
                    active: true, lastActiveAt: new Date(),
                } });
                await db.accessKey.create({ data: { accountId, sessionId, machineId, data: "hosted access" } });
            }
            if (foreignCarrier) {
                const { setEligibleMachineAccessGrantInTx } = await import("@/testkit/machineAccessGrant.testkit");
                await expect(inTx(tx => setEligibleMachineAccessGrantInTx(tx, {
                    actorAccountId: installedAccountId, machineId, principal: { kind: "account", accountId }, level: "admin",
                }))).resolves.toMatchObject({ kind: "saved" });
            }
            let sessionMetadata;
            if (cliSend) {
                const metadata = createTestMetadata({ machineId });
                const owner = protocol.createSessionOwnerMetadataV1({ metadata });
                if (!owner.ok) throw new Error("Owner metadata fixture refused");
                sessionMetadata = {
                    metadata: JSON.stringify(protocol.projectSessionSharedMetadataV1({ metadata })),
                    ownerMetadata: protocol.encodeSessionOwnerMetadataEnvelopeV1(
                        protocol.createPlainSessionOwnerMetadataEnvelopeV1(owner.ownerMetadata),
                    ),
                };
            }
            await db.session.update({ where: { id: sessionId }, data: { currentStorageState: "hosted",
                runtimeMachineTarget: { homeId, accountId, sessionId, machineId, installationId },
                ...sessionMetadata } });
            await db.machine.update({ where: { id: machineId }, data: {
                operationProtocolCapabilities: { sessionInputAdmission: { protocolVersions: [1, 2] },
                    externalActionExecutionAuthorization: { protocolVersions: [1] } },
                operationProtocolCapabilitiesRevision: 1,
            } });
            const binding = { accountId, machineId, sessionId };
            const socket = createFakeSocket({ data: { authAuthority: "present_user", clientType: "session-scoped", userId: accountId } });
            const presence = createSessionPublisherPresence();
            const publisher = await presence.registerPublisher({
                socket, binding, completeActivitySnapshot: { state: "idle", activeCount: 0 },
            });
            expect(publisher, JSON.stringify(publisher, (_key, value) => typeof value === "bigint" ? String(value) : value))
                .toMatchObject({ status: "registered" });
            sessionUpdateHandler(accountId, socket as unknown as Parameters<typeof sessionUpdateHandler>[1], {
                connectionType: "session-scoped", socket, userId: accountId, sessionId, machineId,
            } as unknown as Parameters<typeof sessionUpdateHandler>[2], { presence, binding });
            let followInput: Pick<Parameters<typeof sendSessionMessage>[0], "inputAdmission" | "followRelations"> | undefined;
            let followDeliveryV1: SessionInputAdmissionReceiptV1["followDeliveryV1"];
            let localId = approvalResult ? `approval-result:${randomUUID()}` : randomUUID();
            if (follow) {
                const source = await createSession(accountId);
                await db.session.update({ where: { id: source.id }, data: { agentStateVersion: 1 } });
                expect(await setSessionManager({ accountId, sessionId: source.id, managerSessionId: sessionId,
                    expectedManagerSessionId: null, authentication })).toMatchObject({ ok: true });
                const edge = await db.sessionFollowEdge.findUniqueOrThrow({ where: { managerSourceSessionId: source.id } });
                followDeliveryV1 = { v: 1, delivery: "wake", original: { sourceSessionId: source.id,
                    sourceRequests: { agentStateVersion: 1, requests: [{ requestId: "question", createdAt: 1 }] } },
                    requestEvents: [{ requestId: "question", event: { kind: "needs_you", type: "decision" } }] };
                const host = buildTrustedHostSessionInputAdmissionV1("agent");
                followInput = { inputAdmission: { ...host, request: { ...host.request, followDeliveryV1 } },
                    followRelations: [{ relation: "manager", attachedAt: edge.attachedAt.getTime() }] };
                localId = deriveSessionFollowInputLocalIdV1({ destinationSessionId: sessionId, original: followDeliveryV1.original });
            }
            const recipient = destination === "Run" ? { kind: "execution_run" as const, runId: "run-sender" } : undefined;
            const content = { t: "plain" as const, v: {
                role: "user", content: { type: "text", text: "Run input" },
                ...(recipient ? { meta: { happier: { kind: "participant_message.v1", payload: { recipient } } } } : {}),
            } };
            const body = { ...(recipient ? { v: 1 } : {}), localId, targetMachineId: machineId, messageRole: "user", content };
            let expectedAccountId = accountId;
            const signedRestricted = sender === "signed-automation" || sender === "signed-other-person";
            const restricted = sender === "session-runtime" || sender === "share-link" || signedRestricted;
            const { AUTHORITY_CEILING_HEADER_V1, resolveInvocationAuthority } = await import("@happier-dev/protocol/actions/invocationAuthority");
            const automationCeiling = { [AUTHORITY_CEILING_HEADER_V1]: "account_automation" };
            let token = fixture.accountToken;
            if (sender === "other-person" || sender === "signed-other-person") {
                const collaborator = await createAccount("run-sender-editor");
                await db.account.update({ where: { id: collaborator.id }, data: { encryptionMode: "plain" } });
                await shareSession({ sessionId, ownerId: accountId, participantId: collaborator.id, accessLevel: "edit" });
                token = await auth.createToken(collaborator.id, undefined,
                    { signIn: { none: "readiness" }, kind: "account", authority: "present_user" });
                expectedAccountId = collaborator.id;
                if (sender === "signed-other-person") {
                    const { setEligibleMachineAccessGrantInTx } = await import("@/testkit/machineAccessGrant.testkit");
                    await expect(inTx(tx => setEligibleMachineAccessGrantInTx(tx, {
                        actorAccountId: installedAccountId, machineId,
                        principal: { kind: "account", accountId: collaborator.id }, level: "admin",
                    }))).resolves.toMatchObject({ kind: "saved" });
                }
            }

            const viaMachine = sender === "unsigned-machine" || sender.startsWith("signed-");
            if (viaMachine) {
                const { machineUpdateHandler } = await import("@/app/api/socket/machineUpdateHandler");
                const { VERIFIED_MACHINE_INSTALLATION_ID_SOCKET_DATA_KEY } = await import("@/app/api/socket/machineSocketInstallationProof");
                const keys = tweetnacl.sign.keyPair();
                const machine = await db.machine.update({ where: { id: machineId },
                    data: { installationPublicKey: new Uint8Array(keys.publicKey) } });
                const io = new SocketIOServer(createServer());
                try {
                    const machineSocket = createAuthenticatedFakeSocket({ nsp: io.of("/"), data: {
                        clientType: "machine-scoped", machineId,
                        [VERIFIED_MACHINE_INSTALLATION_ID_SOCKET_DATA_KEY]: machine.installationId,
                    } });
                    machineUpdateHandler(installedAccountId, machineSocket as unknown as Parameters<typeof machineUpdateHandler>[1], {
                        operationSocketBatchLimits: { ok: true, limits: { maxItems: 200, maxSerializedBytes: 524_288 } },
                        resolveCurrentSessionMachine: async () => machineId,
                    });
                    const event = recipient ? protocol.SESSION_PENDING_EXECUTION_RUN_ENQUEUE_BY_MACHINE_EVENT_V2
                        : protocol.SESSION_PENDING_ENQUEUE_BY_MACHINE_EVENT_V1;
                    const enqueue = { sessionId, targetMachineId: machineId, localId, content,
                        requestedAction: { v: 1, kind: "enqueue" },
                    };
                    const request = recipient
                        ? protocol.SessionPendingExecutionRunEnqueueByMachineRequestV2Schema.parse({ ...enqueue, v: 2, recipient })
                        : protocol.SessionPendingEnqueueByMachineRequestV1Schema.parse({ ...enqueue, v: 1 });
                    let externalAction;
                    if (sender !== "unsigned-machine") {
                        if (!machine.installationId) throw new Error("Missing test installation");
                        const target = { kind: "session" as const, sessionId };
                        const requestId = randomUUID();
                        const { SESSION_MESSAGE_SEND_ACTION_ID_V1: actionId } = await import("@happier-dev/protocol/actions/actionIds");
                        const envelope = { v: 1 as const, requestId,
                            target: sender === "signed-agent" ? { kind: "machine" as const, machineId } : target,
                            input: { sessionId, ...(recipient ? { recipient } : {}), message: "Run input" } };
                        let authorization: ReturnType<typeof protocol.ExternalActionExecutionAuthorizationV1Schema.parse> | undefined;
                        if (sender === "signed-old") {
                            const account = await db.account.findUniqueOrThrow({ where: { id: accountId } });
                            authorization = await auth.mintExternalActionExecutionAuthorization({ accountId,
                                authentication: { kind: "account", tokenEpoch: account.tokenEpoch },
                                serverIdentityId: await getOrCreateServerIdentityId(), machineId, actionId, requestId, target,
                                requestEnvelopeDigest: protocol.computeExternalActionRequestEnvelopeDigestV1(envelope),
                            });
                        } else {
                            const { registerExternalActionRoutes } = await import("@/app/api/routes/actions/registerExternalActionRoutes");
                            const { createExternalActionDaemonDispatcher } = await import("@/app/api/socket/externalActionDispatcher");
                            const appSend = sender === "signed-owner-foreign-carrier" || sender === "signed-automation";
                            let agentOrigin;
                            if (sender === "signed-agent") {
                                const { SessionActionRpcOriginV1Schema } = await import("@happier-dev/protocol/socketRpc");
                                const { signMachineInstallationProof } = await import("@happier-dev/protocol/machines/identity/installationIdentity");
                                const sessionActionOrigin = SessionActionRpcOriginV1Schema.parse({ v: 1,
                                    caller: { kind: "session", sessionId, starterDepth: 0, turnDepth: 1 },
                                    sourceTurnId: "sender-agent-turn", callerPermissionMode: "read-only", requestId,
                                    causalPermissionAuthority: { kind: "admittedSessionInputV1", admittedPermissionCeiling: "read-only" },
                                });
                                const sessionActionSource = { machineId, installationId: machine.installationId };
                                agentOrigin = { sessionActionOrigin, sessionActionSource,
                                    installationProof: signMachineInstallationProof({ privateKey: keys.secretKey, payload: {
                                        version: 1, accountId, ...sessionActionSource,
                                        externalActionOrigin: { homeId: await getOrCreateServerIdentityId(), actionId, requestId,
                                            requestEnvelopeDigest: protocol.computeExternalActionRequestEnvelopeDigestV1(envelope), origin: sessionActionOrigin },
                                    } }),
                                };
                            }
                            await withAuthenticatedTestApp(app => {
                                app.decorate("resolveCurrentSessionMachine", async () => machineId);
                                registerExternalActionRoutes(app, { dispatch: createExternalActionDaemonDispatcher({
                                    io, resolveSessionMachine: async () => machineId,
                                    forwardRpc: async ({ callParams, targetUserId }) => {
                                        expect(targetUserId).toBe(installedAccountId);
                                        const packet = protocol.ExternalActionDaemonDispatchRequestSchema.parse(callParams);
                                        authorization = packet.executionAuthorization;
                                        const response = protocol.prepareExternalActionResponseEnvelopeV1({ v: 1,
                                            actionId, requestId, execution: { ok: true, result: { status: "accepted" } } });
                                        return { ok: true, result: protocol.createExternalActionDaemonDispatchResponseV1(response) };
                                    },
                                }) });
                            }, async app => {
                                const issued = await app.inject({ method: "POST",
                                    url: appSend ? `/v1/actions/${actionId}` : protocol.bindExternalActionExecutionAuthorizationHttpPathV1(actionId),
                                    headers: { authorization: `Bearer ${token}`,
                                        ...(sender === "signed-automation" ? automationCeiling : {}) },
                                    payload: appSend ? envelope : { v: 1, machineId, envelope, ...agentOrigin },
                                });
                                if (sender === "signed-automation") {
                                    // An app sign-in lowered to automation runs no Agent on a Machine, so no Machine limit applies (blocker 45).
                                    expect(issued.statusCode, issued.body).toBe(200);
                                    expect(authorization).toBeDefined();
                                    return;
                                }
                                if (sender === "signed-other-person") {
                                    expect(issued.statusCode, issued.body).toBe(409);
                                    expect(issued.json()).toMatchObject({ code: "target_unavailable" });
                                    return;
                                }
                                expect(issued.statusCode, issued.body).toBe(200);
                                if (!appSend) authorization = protocol.ExternalActionExecutionAuthorizationV1Schema.parse(issued.json());
                            }, { authentication: "real" });
                        }
                        if (!signedRestricted) {
                            if (!authorization) throw new Error("Expected Home-issued authorization");
                            expect(authorization.binding).toMatchObject({ accountId: expectedAccountId, custodianAccountId: installedAccountId });
                            externalAction = { v: 1, authorization, target, effectActionId: actionId, installationId: machine.installationId,
                                machineSignature: protocol.signExternalActionMachineRpcRequestV1({
                                    authorizationToken: authorization.token, target, effectActionId: actionId,
                                    installationId: machine.installationId, requestId, event, method: event,
                                    params: request, privateKey: keys.secretKey,
                                }) };
                        }
                    }
                    if (!signedRestricted) {
                        let accepted: unknown;
                        await getSocketHandler(machineSocket, event)({ ...request, ...(externalAction ? { externalAction } : {}) },
                            (value: unknown) => { accepted = value; });
                        expect(accepted, JSON.stringify(accepted)).toMatchObject({ v: request.v, result: { status: "accepted", localId } });
                    }
                } finally {
                    await io.close();
                }
            } else {
                let automationToken: string | undefined;
                if (sender === "automation" || sender === "automation-edit") {
                    automationToken = await auth.createToken(accountId, undefined, { signIn: "new", kind: "terminal", authority: "account_automation" });
                    const verified = await auth.verifyToken(automationToken);
                    if (!verified?.signIn?.id) throw new Error("Expected a bound automation sign-in");
                    await db.machine.update({ where: { id: machineId }, data: { signInId: verified.signIn.id, driveReach: { kind: "own_machine" } } });
                    if (sender === "automation") token = automationToken;
                }
                if (sender === "api-token") {
                    const pat = await auth.createApiToken({
                        accountId, tokenId: randomUUID(), label: await preparePlainAccountApiTokenLabel(accountId, "Run sender"),
                        grant: { ...protocol.API_TOKEN_FULL_GRANT_V1, actions: { families: [], ids: ["session.message.send"] },
                            targets: { sessions: [sessionId], machines: [] } },
                    });
                    token = pat.token;
                } else if (sender === "session-runtime") {
                    token = fixture.token;
                }
                const url = recipient ? `/v2/sessions/${sessionId}/execution-runs/${recipient.runId}/pending` : `/v2/sessions/${sessionId}/pending`;
                let linkHeaders: Record<string, string> | undefined;
                if (sender === "share-link") {
                    const { createHash } = await import("node:crypto");
                    const { createPublicShareMessagesAccessToken, PUBLIC_SHARE_MESSAGES_ACCESS_TOKEN_HEADER } =
                        await import("@/app/api/routes/share/publicShareMessageAccessGrant");
                    const link = randomUUID();
                    const tokenHash = createHash("sha256").update(link).digest();
                    const publication = await db.publicSessionShare.create({ data: {
                        sessionId, createdByUserId: accountId, tokenHash, isConsentRequired: false,
                    } });
                    linkHeaders = { [PUBLIC_SHARE_MESSAGES_ACCESS_TOKEN_HEADER]: createPublicShareMessagesAccessToken({
                        publicShareId: publication.id, sessionId, tokenHashHex: tokenHash.toString("hex"),
                    }) };
                }
                const headers = { ...(linkHeaders ?? { authorization: `Bearer ${token}` }), "x-happier-account-stored-content-protocol": "4",
                    ...(sender === "automation" ? automationCeiling : {}) };
                await withAuthenticatedTestApp(app => {
                    if (cliSend) {
                        registerSessionListingRoutes(app);
                        registerAccountEncryptionRoutes(app);
                    }
                    sessionPendingRoutes(app);
                }, async app => {
                    if (cliSend) {
                        const origin = "https://verified-pending-sender.test";
                        const restore = installAxiosFastifyAdapter({ app, origin });
                        try {
                            const cliToken = await auth.createToken(accountId, undefined, terminal
                                ? { signIn: "new", kind: "terminal", authority: "account_automation" }
                                : { signIn: "new", kind: "account", authority: "present_user" });
                            if (terminal) {
                                const signInId = (await auth.verifyToken(cliToken))?.signIn?.id;
                                if (!signInId) throw new Error("Expected a paired terminal sign-in");
                                await db.machine.update({ where: { id: machineId }, data: { signInId, driveReach: { kind: "own_machine" } } });
                            }
                            const credentials = { token: cliToken, encryption: null };
                            const result = await runWithServerHttpBaseUrl(origin, () => sendSessionMessage({
                                credentials, idOrPrefix: sessionId, localId, message: "Input text", wait: false, timeoutMs: 1000,
                                resumeInactiveSession: false,
                                serverFeaturesSnapshot: FeaturesResponseSchema.parse({ features: {}, capabilities: {
                                    encryption: { storagePolicy: "optional", allowAccountOptOut: true, defaultAccountMode: "plain" },
                                    session: { pendingInput: { protocolVersion: 5 } },
                                } }),
                                ...(terminal ? { explicitMessageSend: true,
                                    executionAuthority: resolveInvocationAuthority({ credential: "terminal", surface: "cli" }),
                                    inputAdmission: buildTrustedHostSessionInputAdmissionV1("cli"),
                                } : sender === "cli-manager" ? { inputAdmission: buildTrustedHostSessionInputAdmissionV1("agent") }
                                    : continuation ? { pendingAdmissionMode: "continuation_if_no_queued_user_input", requestedAction: { v: 1, kind: "send_now" } }
                                        : { ...followInput, informationDelivery: "session_follow", executionAuthority: "account_automation" }),
                            }));
                            expect(result, JSON.stringify(result)).toMatchObject({ ok: true, localId });
                        } finally {
                            restore();
                        }
                        return;
                    }
                    const response = await app.inject({ method: "POST", url, headers, payload: {
                        ...body,
                        ...(continuation ? { deliveryMode: "continuation_if_no_queued_user_input" } : {}),
                        ...(followDeliveryV1 ? { followDeliveryV1, followRelations: followInput?.followRelations } : {}),
                    } });
                    if (sender === "share-link") {
                        expect(response.statusCode, response.body).toBe(401);
                        return;
                    }
                    if (restricted) {
                        // This exact route doesn't grant a hosted Session runtime Run submission.
                        expect(response.statusCode, response.body).toBe(403);
                        expect(response.json()).toMatchObject({ error: "present_user_required" });
                        return;
                    }
                    expect(response.statusCode, response.body).toBe(200);
                    expect(response.json()).toMatchObject({ didWrite: true, pending: { localId } });
                    expect(response.json().pending).not.toHaveProperty("inputAdmissionReceipt.verifiedPresentUser");
                    if (sender === "automation-edit" || sender === "approval-result-edit") {
                        const original = await db.sessionPendingMessage.findUniqueOrThrow({
                            where: { sessionId_localId: { sessionId, localId } },
                            select: { inputAdmissionReceipt: true },
                        });
                        if (sender === "automation-edit") expect(original.inputAdmissionReceipt).toMatchObject({ verifiedPresentUser: true });
                        const edited = await app.inject({ method: "PATCH", url: `${url}/${localId}`,
                            headers: sender === "automation-edit" ? { ...headers, ...automationCeiling, authorization: `Bearer ${automationToken}` } : headers,
                            payload: { messageRole: "user", content: { ...content, v: { ...content.v, content: { type: "text", text: "Edited" } } } },
                        });
                        expect(edited.statusCode, edited.body).toBe(200);
                    }
                }, { authentication: "real" });
            }

            const runner = createApiSessionSocketStub({ connected: true, emitWithAck: async (event, input) => {
                let response: unknown;
                await getSocketHandler(socket, event)(input, (value: unknown) => { response = value; });
                return response;
            } });
            const { materializeNextPendingExecutionRunMessage } =
                await import("../../../../../cli/src/api/session/pendingQueueV2Transport");
            const claim = { socket: runner, sessionId, foregroundState: "ready" as const, deliveryTiming: "after_runtime_idle" as const };
            const response = recipient
                ? await materializeNextPendingExecutionRunMessage({ ...claim, recipient, sidechainId: "sidechain-sender" })
                : await materializeNextPendingQueueV2Message({ ...claim, deliveryStateOptIn: true, token: fixture.accountToken });
            if (restricted) {
                expect(response).toMatchObject({ didMaterialize: false, message: null });
                return;
            }
            expect(response, JSON.stringify(response)).toMatchObject({ didMaterialize: true, message: { localId } });
            const receipt = response.message?.inputAdmissionReceipt;
            if (viaMachine) {
                expect(receipt).toMatchObject({ issuer: "authenticatedMachine" });
            } else {
                expect(receipt).toMatchObject({ issuer: "authenticatedAccount", actorAccountId: expectedAccountId,
                    sessionRelationship: sender === "other-person" ? "sharedEditor" : "owner" });
            }
            // The person's own command-line login is that person (1065ee252c0).
            if (sender === "owner" || sender === "signed-owner" || sender === "cli-terminal" || ownerOnForeignCarrier
                || sender === "other-person") {
                expect(receipt).toMatchObject({ verifiedPresentUser: true, actorAccountId: expectedAccountId,
                    sessionRelationship: sender === "other-person" ? "sharedEditor" : "owner" });
            } else {
                expect(receipt).not.toHaveProperty("verifiedPresentUser");
            }
        },
    );

    it("serves exact target HTTP custody and strict publisher socket claim without main fallback", async () => {
        await getOrCreateServerIdentityId();
        const { createRouteTestBuilder } = await import("@/app/api/testkit/routeTestBuilder");
        const { sessionPendingRoutes } = await import("@/app/api/routes/session/pendingRoutes");
        const protocol = await import("@happier-dev/protocol");
        const owner = await createAccount("target-transport-owner");
        const collaborator = await createAccount("target-transport-collaborator");
        const session = await createSession(owner.id);
        await db.session.update({
            where: { id: session.id },
            data: { currentStorageState: "hosted" },
        });
        await shareSession({ sessionId: session.id, ownerId: owner.id, participantId: collaborator.id, accessLevel: "edit" });
        const publisher = await createCurrentPendingPublisher({ accountId: owner.id, sessionId: session.id });
        await db.machine.update({ where: { id: publisher.machineId }, data: {
            installationId: `install-${publisher.machineId}`,
            operationProtocolCapabilities: { sessionInputAdmission: { protocolVersions: [1, 2] } }, operationProtocolCapabilitiesRevision: 1,
        } });
        const route = (method: "POST" | "GET" | "PATCH" | "DELETE", suffix = "") => createRouteTestBuilder({
            method, path: `/v2/sessions/:sessionId/execution-runs/:runId/pending${suffix}`,
            defaultRequest: { authAuthority: "present_user" },
            // The HTTP boundary fixture supplies Fastify registration and request/reply adapters.
            registerRoutes: (app) => sessionPendingRoutes(app as unknown as Parameters<typeof sessionPendingRoutes>[0]),
        });
        const params = { sessionId: session.id, runId: "run-a" };
        const body = { v: 1, localId: "target-http", targetMachineId: publisher.machineId, messageRole: "user", content: { t: "encrypted", c: "cipher-target-http" } };
        const invalid = await route("POST").invoke({ userId: collaborator.id, params, body: { ...body, requestEqualityEvidenceV1: { kind: "e2eeTag", tag: "AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA" } } });
        expect(invalid.reply.statusCode).toBe(400);
        expect(await db.sessionPendingMessage.count({ where: { sessionId: session.id } })).toBe(0);
        expect((await route("POST").invoke({ userId: collaborator.id, params, body })).response).toMatchObject({ didWrite: true, pending: { recipient: { kind: "execution_run", runId: "run-a" }, authorAccountId: collaborator.id } });
        expect((await route("GET").invoke({ userId: collaborator.id, params })).response).toMatchObject({
            pendingCount: 1,
            pendingBlockedCount: 0,
            pendingVersion: 1,
            pending: [{ localId: "target-http", recipient: { kind: "execution_run", runId: "run-a" } }],
        });
        expect(await listPendingMessages({ actorUserId: owner.id, sessionId: session.id })).toMatchObject({ ok: true, pending: [] });
        expect((await route("PATCH", "/:localId").invoke({ userId: collaborator.id, params: { ...params, localId: body.localId }, body: { ciphertext: "edited-target-http", messageRole: "user" } })).response).toMatchObject({ ok: true, recipient: { kind: "execution_run", runId: "run-a" } });
        await route("DELETE", "/:localId").invoke({ userId: collaborator.id, params: { ...params, runId: "run-b", localId: body.localId } });
        expect(await db.sessionPendingMessage.findUniqueOrThrow({ where: { sessionId_localId: { sessionId: session.id, localId: body.localId } } })).toMatchObject({ targetExecutionRunId: "run-a", content: { t: "encrypted", c: "edited-target-http" } });

        const socket = createFakeSocket({
            data: { authAuthority: "present_user", clientType: "session-scoped", userId: owner.id },
        });
        const binding = { accountId: owner.id, machineId: publisher.machineId, sessionId: session.id };
        await publisher.presence.registerPublisher({ socket, binding, completeActivitySnapshot: { state: "active", activeCount: 1 } });
        sessionUpdateHandler(owner.id, socket as unknown as Parameters<typeof sessionUpdateHandler>[1], {
            connectionType: "session-scoped", socket, userId: owner.id, sessionId: session.id,
        } as unknown as Parameters<typeof sessionUpdateHandler>[2], { presence: publisher.presence, binding });
        const { eventRouter } = await import("@/app/events/eventRouter");
        const subscriberSocket = createFakeSocket({
            data: { authAuthority: "present_user", clientType: "user-scoped", userId: collaborator.id },
        });
        const subscriber = { connectionType: "user-scoped", socket: subscriberSocket, userId: collaborator.id } as unknown as Parameters<typeof eventRouter.addConnection>[1];
        eventRouter.addConnection(collaborator.id, subscriber);
        onTestFinished(() => eventRouter.removeConnection(collaborator.id, subscriber));
        /** The queues the App was told changed since the last look: a Run's row is only read again when Home names that Run. */
        const readChangedQueues = () => vi.mocked(subscriberSocket.emit).mock.calls.splice(0)
            .flatMap(([, update]) => update?.body?.t === "pending-changed" ? [update.body.recipient ?? "main"] : []);
        const claim = { v: 2, sessionId: session.id, recipient: { kind: "execution_run", runId: "run-a" }, sidechainId: "sidechain-a", foregroundState: "ready", deliveryTiming: "after_runtime_idle" };
        let response: unknown;
        await getSocketHandler(socket, protocol.SESSION_PENDING_EXECUTION_RUN_MATERIALIZE_NEXT_EVENT_V2)({ ...claim, authorAccountId: owner.id }, (value: unknown) => { response = value; });
        expect(response).toMatchObject({ v: 2, ok: false, error: "invalid-params" });
        await getSocketHandler(socket, protocol.SESSION_PENDING_EXECUTION_RUN_MATERIALIZE_NEXT_EVENT_V2)(claim, (value: unknown) => { response = value; });
        expect(response).toMatchObject({ v: 2, ok: true, didMaterialize: true, recipient: claim.recipient, sidechainId: "sidechain-a", authorAccountId: collaborator.id, pendingCount: 1, message: { localId: "target-http" } });
        expect(readChangedQueues()).toEqual([claim.recipient]);
        expect(protocol.SessionPendingExecutionRunMaterializeNextResponseV2Schema.safeParse(response).success).toBe(true);
        expect(await db.session.findUniqueOrThrow({ where: { id: session.id } })).toMatchObject({ pendingCount: 0 });
        await getSocketHandler(socket, protocol.SESSION_PENDING_EXECUTION_RUN_MATERIALIZE_NEXT_EVENT_V2)(claim, (value: unknown) => { response = value; });
        expect(response).toMatchObject({ ok: true, didMaterialize: true, message: { localId: "target-http" } });
        expect(await db.sessionMessage.count({ where: { sessionId: session.id } })).toBe(0);
        readChangedQueues();
        await getSocketHandler(socket, protocol.SESSION_PENDING_ADMISSION_SETTLEMENT_EVENT_V1)({ v: 1, sessionId: session.id, localId: "target-http",
            decision: { kind: "admit", finalContent: { t: "encrypted", c: "admitted-target-http" }, requestEqualityEvidenceV1: { kind: "e2eeTag", tag: "A".repeat(43) } } },
        (value: unknown) => { response = value; });
        expect(response).toEqual({ v: 1, result: { status: "accepted", localId: "target-http" } });
        expect(readChangedQueues()).toEqual([claim.recipient]);
        const acceptedDelivery = { t: "encrypted", c: "sealed-target-acceptance" } as const;
        await getSocketHandler(socket, protocol.SESSION_PENDING_EXECUTION_RUN_ACCEPTED_EVENT_V2)({ v: 2, sessionId: session.id, localId: "target-http", recipient: claim.recipient, sidechainId: "sidechain-a", acceptedDelivery }, (value: unknown) => { response = value; });
        expect.soft(subscriberSocket.emit).toHaveBeenCalledWith("update", expect.objectContaining({ body: expect.objectContaining({ t: "new-message", message: expect.objectContaining({ sidechainId: "sidechain-a", localId: "target-http" }) }) }));
        expect(readChangedQueues()).toEqual([claim.recipient]);
        expect(response).toMatchObject({ v: 2, recipient: claim.recipient, sidechainId: "sidechain-a", result: { ok: true, didResolve: true } });
        expect(await db.sessionMessage.findUnique({ where: { sessionId_localId: { sessionId: session.id, localId: "target-http" } } })).toMatchObject({ sidechainId: "sidechain-a", authorAccountId: collaborator.id,
            deliveryResolution: { v: 1, kind: "provider_accepted", content: acceptedDelivery },
        });
        await route("POST").invoke({ userId: collaborator.id, params, body: { ...body, localId: "target-unavailable" } });
        expect(readChangedQueues()).toEqual([claim.recipient]);
        await getSocketHandler(socket, protocol.SESSION_PENDING_EXECUTION_RUN_BLOCK_EVENT_V2)({ v: 2, sessionId: session.id, recipient: claim.recipient, localId: "target-unavailable", reason: "session_input_target_unavailable" }, (value: unknown) => { response = value; });
        expect(response).toMatchObject({ v: 2, recipient: claim.recipient, localId: "target-unavailable", result: { ok: true, didUpdate: true, pendingCount: 1, pendingBlockedCount: 1 } });
        expect(readChangedQueues()).toEqual([claim.recipient]);
        expect(await db.sessionPendingMessage.findUnique({ where: { sessionId_localId: { sessionId: session.id, localId: "target-unavailable" } } })).toMatchObject({ targetExecutionRunId: "run-a", deliveryState: "blocked", providerAction: null });
        expect(await db.session.findUniqueOrThrow({ where: { id: session.id } })).toMatchObject({ pendingCount: 0, pendingBlockedCount: 0 });

        // Explicit Run recovery installs a ready target consumer. Its next ordinary
        // input must progress without retrying the original pre-effect refusal.
        expect((await route("POST").invoke({ userId: collaborator.id, params, body: { ...body, localId: "target-after-resume" } })).response)
            .toMatchObject({ didWrite: true, pending: { localId: "target-after-resume" } });
        expect(await db.sessionPendingMessage.findUnique({ where: { sessionId_localId: { sessionId: session.id, localId: "target-after-resume" } } }))
            .toMatchObject({ status: "queued", deliveryState: null, providerAction: null });
        await getSocketHandler(socket, protocol.SESSION_PENDING_EXECUTION_RUN_MATERIALIZE_NEXT_EVENT_V2)(claim, (value: unknown) => { response = value; });
        expect(response).toMatchObject({ ok: true, didMaterialize: true, message: { localId: "target-after-resume" } });
        await getSocketHandler(socket, protocol.SESSION_PENDING_EXECUTION_RUN_ACCEPTED_EVENT_V2)({ v: 2, sessionId: session.id,
            localId: "target-after-resume", recipient: claim.recipient, sidechainId: "sidechain-a", acceptedDelivery },
        (value: unknown) => { response = value; });
        expect(response).toMatchObject({ result: { ok: true, didResolve: true } });
        expect(await db.sessionMessage.findUnique({ where: { sessionId_localId: { sessionId: session.id, localId: "target-after-resume" } } }))
            .toMatchObject({ sidechainId: "sidechain-a", targetExecutionRunId: "run-a" });
        expect(await db.sessionPendingMessage.findUnique({ where: { sessionId_localId: { sessionId: session.id, localId: "target-unavailable" } } }))
            .toMatchObject({ status: "queued", deliveryState: "blocked", deliveryBlockedReason: "session_input_target_unavailable", providerAction: null });
        expect(await db.sessionMessage.count({ where: { sessionId: session.id, localId: "target-unavailable" } })).toBe(0);

        // A classification arriving after a claim is not proof of zero effects.
        // Its preserved provider action must continue to fence later FIFO input.
        for (const reason of ["session_input_target_unavailable", "provider_rejected_before_acceptance", "delivery_outcome_uncertain"] as const) {
            const blockedParams = { ...params, runId: `run-${reason}` };
            const blockedClaim = { ...claim, recipient: { kind: "execution_run", runId: blockedParams.runId } };
            const localId = `claimed-${reason}`;
            await route("POST").invoke({ userId: collaborator.id, params: blockedParams, body: { ...body, localId } });
            await getSocketHandler(socket, protocol.SESSION_PENDING_EXECUTION_RUN_MATERIALIZE_NEXT_EVENT_V2)(blockedClaim, (value: unknown) => { response = value; });
            expect(response).toMatchObject({ didMaterialize: true, message: { localId } });
            await getSocketHandler(socket, protocol.SESSION_PENDING_EXECUTION_RUN_BLOCK_EVENT_V2)({ v: 2, sessionId: session.id,
                recipient: blockedClaim.recipient, localId, reason }, (value: unknown) => { response = value; });
            expect(response).toMatchObject({ result: { ok: true, didUpdate: true } });
            await route("POST").invoke({ userId: collaborator.id, params: blockedParams, body: { ...body, localId: `after-${localId}` } });
            await getSocketHandler(socket, protocol.SESSION_PENDING_EXECUTION_RUN_MATERIALIZE_NEXT_EVENT_V2)(blockedClaim, (value: unknown) => { response = value; });
            expect(response).toMatchObject({ ok: true, didMaterialize: false, deferredReason: "waiting_for_predecessor" });
            expect(await db.sessionPendingMessage.findUnique({ where: { sessionId_localId: { sessionId: session.id, localId } } }))
                .toMatchObject({ deliveryState: "blocked", deliveryBlockedReason: reason, providerAction: "send" });
        }
    });

    it("treats non-participants as session-not-found", async () => {
        const owner = await createAccount("owner");
        const stranger = await createAccount("stranger");
        const session = await createSession(owner.id);

        const list = await listPendingMessages({ actorUserId: stranger.id, sessionId: session.id, includeDiscarded: true });
        expect(list.ok).toBe(false);
        if (list.ok) throw new Error("expected session-not-found");
        expect(list.error).toBe("session-not-found");
    });

    it("preserves restricted-Team authentication continuation across Pending list, state, and enqueue", async () => {
        const owner = await createAccount("pending-auth-owner");
        const collaborator = await createAccount("pending-auth-collaborator");
        const team = await db.team.create({ data: { name: `Pending auth ${randomUUID()}` } });
        await db.teamMembership.create({ data: { teamId: team.id, accountId: collaborator.id, role: "member" } });
        const session = await createSession(owner.id);
        await db.team.update({
            where: { id: team.id },
            data: {
                authenticationPolicy: {
                    v: 1,
                    mode: "restricted",
                    accepted: [{ kind: "home_method", methodId: "key_challenge" }],
                },
            },
        });
        await db.sessionGrant.create({
            data: { principalKind: 'team',
                sessionId: session.id,
                teamId: team.id,
                accessLevel: "edit",
                canApprovePermissions: false,
                effectiveAt: new Date(),
            },
        });

        const previousKeyChallengeFeature = process.env.HAPPIER_FEATURE_AUTH_LOGIN__KEY_CHALLENGE_ENABLED;
        const requiredAuthentication = createPresentUserSessionAccessAuthentication({
            env: { HAPPIER_FEATURE_AUTH_LOGIN__KEY_CHALLENGE_ENABLED: "1" },
            authenticationEvidence: [],
        });
        expect(await listPendingMessagesWithAuthentication({
            actorUserId: collaborator.id,
            sessionId: session.id,
            authentication: requiredAuthentication,
        })).toEqual({ ok: false, error: "session_access_authentication_required" });
        expect(await enqueuePendingMessageWithAction({
            actorUserId: collaborator.id,
            sessionId: session.id,
            localId: "pending-auth-required",
            ciphertext: "cipher",
            requestedAction: { v: 1, kind: "enqueue" },
            authentication: requiredAuthentication,
        })).toEqual({ ok: false, error: "session_access_authentication_required" });

        const unavailableAuthentication = createPresentUserSessionAccessAuthentication({
            env: { HAPPIER_FEATURE_AUTH_LOGIN__KEY_CHALLENGE_ENABLED: "0" },
            authenticationEvidence: [],
        });
        const state = await (await import("./pendingMessageService")).readSessionPendingState({
            actorUserId: collaborator.id,
            sessionId: session.id,
            authentication: unavailableAuthentication,
        });
        expect(state).toEqual({ ok: false, error: "session_access_authentication_unavailable" });
        expect(await db.sessionPendingMessage.count({ where: { sessionId: session.id } })).toBe(0);

        const { createRouteTestBuilder } = await import("@/app/api/testkit/routeTestBuilder");
        const route = (method: "GET" | "POST") => createRouteTestBuilder({
            method,
            path: "/v2/sessions/:sessionId/pending",
            defaultRequest: { authAuthority: "present_user" },
            registerRoutes: (app) => sessionPendingRoutes(app as unknown as Parameters<typeof sessionPendingRoutes>[0]),
        });
        const deleteRoute = createRouteTestBuilder({
            method: "DELETE",
            path: "/v2/sessions/:sessionId/pending/:localId",
            defaultRequest: { authAuthority: "present_user" },
            registerRoutes: (app) => sessionPendingRoutes(app as unknown as Parameters<typeof sessionPendingRoutes>[0]),
        });
        try {
            process.env.HAPPIER_FEATURE_AUTH_LOGIN__KEY_CHALLENGE_ENABLED = "1";
            const requiredList = await route("GET").invoke({ userId: collaborator.id, params: { sessionId: session.id } });
            expect(requiredList.reply.statusCode).toBe(403);
            expect(requiredList.response).toEqual({ error: "session_access_authentication_required" });
            const requiredEnqueue = await route("POST").invoke({
                userId: collaborator.id,
                params: { sessionId: session.id },
                body: { localId: "pending-auth-route", ciphertext: "cipher" },
            });
            expect(requiredEnqueue.reply.statusCode).toBe(403);
            expect(requiredEnqueue.response).toEqual({ error: "session_access_authentication_required" });
            const requiredDelete = await deleteRoute.invoke({
                userId: collaborator.id,
                params: { sessionId: session.id, localId: "missing-but-auth-gated" },
            });
            expect(requiredDelete.reply.statusCode).toBe(403);
            expect(requiredDelete.response).toEqual({ error: "session_access_authentication_required" });

            process.env.HAPPIER_FEATURE_AUTH_LOGIN__KEY_CHALLENGE_ENABLED = "0";
            const unavailableList = await route("GET").invoke({ userId: collaborator.id, params: { sessionId: session.id } });
            expect(unavailableList.reply.statusCode).toBe(503);
            expect(unavailableList.response).toEqual({ error: "session_access_authentication_unavailable" });
        } finally {
            if (previousKeyChallengeFeature === undefined) {
                delete process.env.HAPPIER_FEATURE_AUTH_LOGIN__KEY_CHALLENGE_ENABLED;
            } else {
                process.env.HAPPIER_FEATURE_AUTH_LOGIN__KEY_CHALLENGE_ENABLED = previousKeyChallengeFeature;
            }
        }
    });
});
