import { serializeFollowPolicyV1 } from '@happier-dev/protocol/sessions/follow/sessionFollowPolicyV1';
import { sourceKeyForSessionFollowSourceV1 } from '@/app/session/follow/sessionFollowSourceIdentity';
import { deriveAccountRemoteAlertPolicyV1 } from '@happier-dev/protocol/account/settings/accountRemoteAlertPolicy';
import { randomUUID } from "node:crypto";
import { projectTriageEntryAutomationSubjectV1 } from "@happier-dev/protocol/automations/automationSubjectV1";
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import tweetnacl from "tweetnacl";
import * as privacyKit from "privacy-kit";
import Fastify from "fastify";
import type { Socket } from 'socket.io';
import type { ClientConnection, UpdatePayload } from '@/app/events/eventRouter';
import { serializerCompiler, validatorCompiler, type ZodTypeProvider } from "fastify-type-provider-zod";
import { buildAutomationRunSummaryChangeEntityIdV1 } from "@happier-dev/protocol/changes";
import { UpdateContainerSchema } from "@happier-dev/protocol/updates";
import {
    EXTERNAL_ACTION_RESPONSE_MAX_SERIALIZED_BYTES,
    encodePlainMachineStoredContent,
    MACHINE_PLAIN_DATA_KEY_MARKER,
    ManagedWakeTargetV1Schema,
    AutomationRunCauseSchema,
    AutomationTriggerIdSchema,
    measureExternalActionResultResponseEnvelopeUtf8BytesV1,
    prepareExternalActionResponseEnvelopeV1,
    PLUGIN_INSTALLATION_MANIFEST_PUBLISHER_HEADER_V1,
    signAccountContentKeyBindingV1,
    openAutomationTemplateStoredV1,
    convertLegacyAutomationRecipeToInlineWorkflowV1,
    serializeAutomationStoredWorkflowDefinitionRecipeV2,
    type WorkflowDefinitionV1,
    type ValidatedAutomationAccountEncryptionV1,
    type WorkerUpdateV1,
} from "@happier-dev/protocol";
import {
    sealWorkflowAcceptedSnapshotStoredEnvelopeV1,
    sealWorkflowCheckpointStoredEnvelopeV1,
    sealWorkflowFinalResultStoredEnvelopeV1,
    sealWorkflowProgressStoredEnvelopeV1,
    sealWorkflowRunAcceptedEnvelopesV1,
    openWorkflowProgressSnapshotV1,
    parseWorkflowStoredContentEnvelopeV1,
    prepareWorkflowDestinationPublicationV1,
    serializeWorkflowStoredContentEnvelopeV1,
    type WorkflowReviewV1,
    WORKFLOW_ATTENTION_INVOCATION_LIFECYCLES_V1,
} from "@happier-dev/protocol/workflows";
import {
    EXTERNAL_ACTION_EFFECT_ACTION_HEADER,
    EXTERNAL_ACTION_EXECUTION_AUTHORIZATION_HEADER,
    EXTERNAL_ACTION_MACHINE_SIGNATURE_HEADER,
    EXTERNAL_ACTION_RESOLVED_TARGET_HEADER,
    computeExternalActionRequestEnvelopeDigestV1,
    encodeExternalActionResolvedTargetV1,
    signExternalActionMachineRequestV1,
} from "@happier-dev/protocol/actions";

import { db } from "@/storage/db";
import { inTx, type Tx } from "@/storage/inTx";
import { markAccountChanged } from "@/app/changes/markAccountChanged";
import { readSessionUsageAccountingChangedV1 } from '@happier-dev/protocol/changes';
import { eventRouter } from "@/app/events/eventRouter";
import { createFakeSocket } from "@/app/api/testkit/socketHarness";
import { qualifyCurrentAccountStoredContentSocket } from '@/app/api/testkit/accountStoredContentCompatibility';
import { createSessionPublisherPresence } from "@/app/presence/sessionPublisherPresence";
import { recordMachineDisconnect } from "@/app/presence/timeout";
import { readManagedWakeTargets } from "@/app/machines/managed/managedWake";
import { createLightSqliteHarness, type LightSqliteHarness } from "@/testkit/lightSqliteHarness";
import { observeSqliteRequests } from "@/testkit/observeSqliteRequests";
import { materializeWorkflowAcceptedSnapshotFixture } from "@/testkit/workflowAcceptedSnapshot";
import { automationAccountCurrentnessSelect, deriveAutomationAccountCurrentnessWitness } from "@/app/automations/automationAccountCurrentness";
import { cancelAutomationRun } from "@/app/automations/automationRunService";
import { claimAutomationRun, heartbeatAutomationRun, toAutomationV3WorkerClaimResponse } from "@/app/automations/automationClaimService";
import { automationRunWithAutomationSelect } from "@/app/automations/automationPersistenceSelect";
import { encodeAutomationRunCause, projectAutomationOriginRun } from "@/app/automations/automationRunCauseCodec";
import { admitAutomationRunTx } from "@/app/automations/automationRunAdmissionService";
import { createAutomationSessionLifecycleFixtureFields } from "@/testkit/automationSessionLifecycleFixture";
import { AUTOMATION_RUN_TERMINAL_STATES } from "@/app/automations/automationTypes";
import { ensureOtherComputerSignInInTx } from '@/app/auth/accountSignIns';
import { createAutomation, deleteAutomation, updateAutomation } from "@/app/automations/automationCrudService";
import { createAutomationWorkflowRecipeFixture } from "@/testkit/automationWorkflowRecipe";
import { WorkflowRunSummaryV1Schema } from '@happier-dev/protocol/workflows/workflowProgressV1';
import { WorkflowRunCancelResultV1Schema, WorkflowRunListResultV1Schema, WorkflowRunWaitResultV1Schema, WorkflowRunSummariesResultV1Schema } from '@happier-dev/protocol/workflows/actionsV1';
import { createWorkflowAccountRunActionOwner } from '@happier-dev/protocol/actions/executor/workflowRunActions';
import { createMaterializedEphemeralRunnerFixture } from "@/app/ephemeralRunner/materializedRunner.testkit";
import { createSignedPluginInstallationPublisherHeader, createTrustedMachineInstallation as createTrustedMachineInstallationOwner } from "@/testkit/pluginInstallationPublisherTestkit";
import { getOrCreateServerIdentityId } from "@/app/serverIdentity/serverIdentity";
import * as workflowRunService from "./workflowRunService";
import { AUTOMATION_TEMPLATE_V02_PLAIN, AUTOMATION_TEMPLATE_V02_EXISTING_ENCRYPTED } from "@happier-dev/protocol/testing/accountScopedCipherFixtures";
import { projectNativeJsonValueForTransport } from "@happier-dev/protocol/json/strictJsonValue";
import { sameAutomationAccountContentIdentityV1 } from "@happier-dev/protocol/automations/automationAccountCurrentnessV1";
import { deriveWorkflowSessionInputLocalIdV2 } from "@happier-dev/protocol/sessions/messages/sessionInputAdmission";
import { workflowDiscussionRoundPersistenceContracts } from './workflowDiscussionRound.testkit';
import { setMachineAccessGrantInTx, removeMachineAccessGrantInTx } from '@/app/machines/machineAccess';
import { makeShareEligibleForTest } from '@/testkit/shareEligibility.testkit';
import { enrollE2eeFixtureAccount } from "@/testkit/accountEncryption";
import { sealEnrolledRecipientKey } from "@/app/deployments/deploymentAccountRecipient.testkit";
import { sealAutomationRunFailureDetailStoredEnvelopeV1 } from "@happier-dev/protocol/automations/automationRunFailureDetailStoredContent";
import { preparePlainAccountApiTokenLabel } from "@/testkit/privateLabelFixture";

import {
    admitWorkflowInvocations as admitWorkflowInvocationsOwner,
    admitWorkflowRun as admitWorkflowRunOwner,
    appendBoundedPage,
    cancelWorkflowRun,
    commitWorkflowInvocationFact as commitWorkflowInvocationFactOwner,
    deleteWorkflowRun,
    deriveWorkflowRunAvailability,
    getWorkflowRun,
    getCurrentWorkflowRunInvocation,
    getWorkflowRunInvocation,
    initializeWorkflowRunExecution as initializeWorkflowRunExecutionOwner,
    listWorkflowRunInvocations,
    listWorkflowRunsForRecovery,
    listWorkflowRuns,
    pauseWorkflowRun,
    resumeWorkflowRunBoundary,
    recoverWorkflowInvocations as recoverWorkflowInvocationsOwner,
    resolveAutomationWorkflowAcceptedSnapshot as resolveAutomationWorkflowAcceptedSnapshotOwner,
    transitionWorkflowRun as transitionWorkflowRunOwner,
    waitWorkflowRun,
} from "./workflowRunService";

const definition = {
    version: 1 as const,
    inputs: [],
    defaults: { agentTarget: { kind: "agent" as const, identity: { pluginId: "happier.agent.test", localId: "test" } } },
    blocks: [{ kind: "step" as const, id: "step", document: { text: "Work", references: [], attachments: [] }, input: [], result: { kind: "text" as const } }],
};
const e2eeWorkflowContent = {
    mode: "e2ee" as const,
    runDataKey: new Uint8Array(32).fill(7),
    randomBytes: (length: number) => new Uint8Array(length).fill(3),
};
async function acceptedEnvelope(params: { accountId: string; runId: string; machineId: string; originSessionId?: string; automationId?: string; mode?: "plain" | "e2ee"; deliver?: boolean; permission?: "default" | "read-only"; definition?: WorkflowDefinitionV1 }) {
    return serializeWorkflowStoredContentEnvelopeV1(sealWorkflowAcceptedSnapshotStoredEnvelopeV1({
        ...(params.mode === "e2ee" ? e2eeWorkflowContent : { mode: "plain" as const }),
        binding: { v: 1, purpose: "accepted_snapshot", accountId: params.accountId, runId: params.runId },
        acceptedSnapshot: await acceptedSnapshotFixture(params),
    }));
}
async function acceptedSnapshotFixture(params: { machineId: string; originSessionId?: string; automationId?: string; deliver?: boolean; permission?: "default" | "read-only"; definition?: WorkflowDefinitionV1 }) {
    const origin = { kind: "direct" as const, ...(params.originSessionId ? { originSessionId: params.originSessionId } : {}) };
    return await materializeWorkflowAcceptedSnapshotFixture({
        definition: params.definition ?? (params.permission ? { ...definition, defaults: { ...definition.defaults, permissionMode: params.permission } } : definition),
        context: {
            source: params.automationId ? { kind: "automation", automationId: params.automationId } : { kind: "inline" },
            inputs: {}, machineId: params.machineId, executionTarget: { kind: "session" },
            workspaceTarget: { project: { machineId: params.machineId, directory: "/repo", checkoutRootPath: "/repo" } },
            ...(!params.automationId || params.originSessionId ? { origin } : {}),
            ...(params.deliver && params.originSessionId ? {
                resultDelivery: { kind: "originating_session", originSessionId: params.originSessionId },
            } : {}),
            authorization: { principal: { kind: "host" } },
        },
    });
}
async function encryptedAcceptedEnvelope(params: { accountId: string; runId: string; machineId: string }) {
    return serializeWorkflowStoredContentEnvelopeV1(sealWorkflowAcceptedSnapshotStoredEnvelopeV1({
        ...e2eeWorkflowContent,
        binding: { v: 1, purpose: "accepted_snapshot", accountId: params.accountId, runId: params.runId },
        acceptedSnapshot: await materializeWorkflowAcceptedSnapshotFixture({
            definition,
            context: { source: { kind: "inline" },
            inputs: {},
            machineId: params.machineId,
            executionTarget: { kind: "session" },
            workspaceTarget: { project: { machineId: params.machineId, directory: "/repo", checkoutRootPath: "/repo" } },
            origin: { kind: "direct" },
            authorization: { principal: { kind: "host" } } },
        }),
    }));
}
function encryptedCheckpointEnvelope(accountId: string, runId: string, rootRecordId: string) {
    return serializeWorkflowStoredContentEnvelopeV1(sealWorkflowCheckpointStoredEnvelopeV1({
        ...e2eeWorkflowContent,
        binding: { v: 1, purpose: "checkpoint", accountId, runId },
        checkpoint: { kind: "happier.workflow-checkpoint.v1", rootRecordId, nextSequence: "1", frontier: { nextBlockOrdinal: 1, paused: false } },
    }));
}
function encryptedProgressEnvelope(params: { accountId: string; runId: string; id: string }) {
    return serializeWorkflowStoredContentEnvelopeV1(sealWorkflowProgressStoredEnvelopeV1({
        ...e2eeWorkflowContent,
        binding: { v: 1, purpose: "invocation_progress", accountId: params.accountId, runId: params.runId, recordId: params.id, sequence: "0", parentRecordId: null, memberOrdinal: "0", attempt: "0" },
        progress: {
            kind: "happier.workflow-progress.v1",
            invocationPath: { blockId: "$root", scope: [] },
            blockKind: "root",
            attempt: "0",
            logicalInvocationRecordId: params.id,
        },
    }));
}
function checkpointEnvelope(accountId: string, runId: string, rootRecordId: string, nextSequence: bigint, nextBlockOrdinal = Number(nextSequence)) {
    return serializeWorkflowStoredContentEnvelopeV1(sealWorkflowCheckpointStoredEnvelopeV1({
        mode: "plain",
        binding: { v: 1, purpose: "checkpoint", accountId, runId },
        checkpoint: { kind: "happier.workflow-checkpoint.v1", rootRecordId, nextSequence: nextSequence.toString(), frontier: { nextBlockOrdinal, paused: false } },
    }));
}
function progressEnvelope(params: { accountId: string; runId: string; id: string; sequence: bigint; parentRecordId: string | null; memberOrdinal: bigint; attempt?: bigint; previousAttemptRecordId?: string; logicalInvocationRecordId?: string; reason?: string; result?: string; review?: WorkflowReviewV1; blockKind?: "root" | "step" | "parallel" | "group" | "action"; blockId?: string; container?: { kind: "parallel"; nextBranchOrdinal: string }; stepProgress?: { completed: number; total: number } }) {
    const attempt = params.attempt ?? 0n;
    const isStructuralRoot = params.parentRecordId === null && attempt === 0n;
    return serializeWorkflowStoredContentEnvelopeV1(sealWorkflowProgressStoredEnvelopeV1({
        mode: "plain",
        binding: { v: 1, purpose: "invocation_progress", accountId: params.accountId, runId: params.runId, recordId: params.id, sequence: params.sequence.toString(), parentRecordId: params.parentRecordId, memberOrdinal: params.memberOrdinal.toString(), attempt: attempt.toString() },
        progress: {
            kind: "happier.workflow-progress.v1",
            invocationPath: { blockId: params.blockId ?? (isStructuralRoot ? "$root" : "step"), scope: [] },
            blockKind: params.blockKind ?? (isStructuralRoot ? "root" : "step"),
            attempt: attempt.toString(),
            ...(params.container ? { container: params.container } : {}),
            ...(params.stepProgress ? { stepProgress: params.stepProgress } : {}),
            ...(params.reason ? { reason: { code: params.reason } } : {}),
            ...(params.result === undefined ? {} : { result: params.result }),
            ...(params.review === undefined ? {} : { review: params.review }),
            ...(params.previousAttemptRecordId ? { previousAttemptRecordId: params.previousAttemptRecordId } : {}),
            logicalInvocationRecordId: params.logicalInvocationRecordId ?? params.id,
        },
    }));
}
function finalResultEnvelope(accountId: string, runId: string, value = "done") {
    return serializeWorkflowStoredContentEnvelopeV1(sealWorkflowFinalResultStoredEnvelopeV1({
        mode: "plain",
        binding: { v: 1, purpose: "final_result", accountId, runId },
        finalResult: {
            kind: "happier.workflow-final-result.v1",
            result: { kind: "text", value },
            producerInvocation: { recordId: "workflow-final-producer" },
        },
    }));
}

function workflowDefinitionEnvelope() {
    return JSON.stringify({ t: "plain", v: { definition, source: { definitionId: "workflow-definition", revision: "1" } } });
}

async function createReviewStorageApp(accountId: string, authority: "present_user" | "account_automation" = "present_user") {
    const [{ auth }, { enableAuthentication }, { registerWorkflowRunStorageRoutes }] = await Promise.all([
        import("@/app/auth/auth"), import("@/app/api/utils/enableAuthentication"),
        import("@/app/api/routes/automations/registerWorkflowRunStorageRoutes"),
    ]);
    const token = await auth.createToken(accountId, undefined, { signIn: { none: "readiness" }, kind: authority === "present_user" ? "account" : "terminal", authority });
    // A terminal is person-class; an agent-originated call carries the per-invocation automation ceiling.
    await expect(auth.verifyToken(token)).resolves.toMatchObject({ authority: "present_user" });
    const app = Fastify().withTypeProvider<ZodTypeProvider>();
    app.setValidatorCompiler(validatorCompiler);
    app.setSerializerCompiler(serializerCompiler);
    enableAuthentication(app);
    registerWorkflowRunStorageRoutes(app);
    return { app, headers: { authorization: `Bearer ${token}`,
        ...(authority === "account_automation" ? { "x-happier-authority-ceiling": "account_automation" } : {}) } };
}

function observeWorkflowMachineWake(accountId: string, machineId?: string) {
    const updates: UpdatePayload[] = [];
    // Only the Socket.IO transport is substituted; routing and publication remain real.
    const socket = { data: {}, emit(event: string, payload: UpdatePayload) {
        if (event === 'update' && payload.body.t === 'automation-run-updated') updates.push(payload);
    } } as unknown as Socket;
    const connection: ClientConnection = machineId
        ? { connectionType: 'machine-scoped', userId: accountId, machineId, socket }
        : { connectionType: 'user-scoped', userId: accountId, socket };
    eventRouter.addConnection(accountId, connection);
    return { updates, close: () => eventRouter.removeConnection(accountId, connection) };
}

// Only the external push service is replaced.
const sendPush = vi.hoisted(() => vi.fn(async (messages: unknown[]) => messages.map(() => ({ status: 'ok' }))));
vi.mock('expo-server-sdk', () => ({ Expo: class {
    static isExpoPushToken() { return true; }
    chunkPushNotifications(messages: unknown[]) { return [messages]; }
    async sendPushNotificationsAsync(messages: unknown[]) { return await sendPush(messages); }
    async getPushNotificationReceiptsAsync() { return {}; }
} }));

describe("workflowRunService (integration)", () => {
    let harness: LightSqliteHarness;
    let captureSqliteStatement: ((sql: string) => void) | undefined;
    beforeAll(async () => {
        harness = await createLightSqliteHarness({ tempDirPrefix: "happier-workflow-runs-", initAuth: true,
            onSqliteStatementAttempt: sql => captureSqliteStatement?.(sql),
            // Shared-DB QA installs the real query extension, which must preserve
            // provider-native SQL objects through its argument cloning.
            env: { HAPPIER_STACK_SHARED_DB_SOURCE_STACK: "workflow-storage-integration" } });
        await getOrCreateServerIdentityId();
    }, 120_000);
    afterAll(async () => { await harness.close(); });
    afterEach(async () => {
        harness.resetEnv();
        // A cleanup failure must invalidate the proof, not leak rows into the next race.
        const cleanup = [
            () => db.managedMachine.deleteMany(),
            () => db.accountPushToken.deleteMany(),
            () => db.accountChange.deleteMany(),
            () => db.workflowRunInvocation.deleteMany(),
            () => db.automationRunAssignment.deleteMany(),
            () => db.automationRun.deleteMany(),
            () => db.accountApiToken.deleteMany(),
            () => db.accessKey.deleteMany(),
            () => db.ephemeralRunnerActivation.deleteMany(),
            () => db.sessionMessage.deleteMany(),
            () => db.session.deleteMany(),
            () => db.machine.deleteMany(),
            () => db.account.deleteMany(),
        ];
        for (const removeRows of cleanup) await removeRows();
    });

    it("honors an already-aborted wait before reading run state", async () => {
        const reason = new Error("caller stopped waiting");
        const controller = new AbortController();
        controller.abort(reason);

        await expect(waitWorkflowRun({
            accountId: randomUUID(),
            runId: randomUUID(),
            signal: controller.signal,
        })).rejects.toBe(reason);
    });

    it.each(["plain", "e2ee"] as const)("observes preaccepted Automation custody without private content or keys (%s)", async (mode) => {
        const seeded = await seed();
        const stranger = await seed();
        if (mode === "e2ee") {
            const signing = tweetnacl.sign.keyPair();
            const contentPublicKey = new Uint8Array(tweetnacl.box.keyPair().publicKey);
            await db.account.update({ where: { id: seeded.accountId }, data: {
                publicKey: Buffer.from(signing.publicKey).toString("hex"), encryptionMode: "e2ee", contentPublicKey,
                contentPublicKeySig: signAccountContentKeyBindingV1({ accountSigningSecretKey: signing.secretKey, contentPublicKey }),
            } });
        }
        const automation = await db.automation.create({ data: { accountId: seeded.accountId,
            name: "Pending trigger admission", targetType: null, templateCiphertext: "{}" } });
        const runId = randomUUID();
        await db.automationRun.create({ data: { id: runId, accountId: seeded.accountId, automationId: automation.id,
            originKind: "automation", causeKind: "manual", causeOccurredAt: new Date(), state: "claimed",
            scheduledAt: new Date(), dueAt: new Date(), claimedByMachineId: seeded.machineId,
            workflowCustodyState: "pending", assignments: { create: { machineId: seeded.machineId, priority: 0 } } } });
        const { app, headers } = await createReviewStorageApp(seeded.accountId);
        try {
            const read = await app.inject({ method: "POST", url: "/v3/automations/runs/workflow-storage",
                headers, payload: { operation: "get", runId } });
            expect(read.statusCode, read.body).toBe(422);
            expect(read.json()).toEqual({ error: "custody_pending" });
            const missing = await app.inject({ method: "POST", url: "/v3/automations/runs/workflow-storage",
                headers, payload: { operation: "get", runId: randomUUID() } });
            expect(missing.statusCode).toBe(404);
            expect(missing.json()).toEqual({ error: "run_not_found" });
            await expect(getWorkflowRun({ accountId: stranger.accountId, runId }))
                .rejects.toMatchObject({ code: "run_not_found" });
            const waiting = await app.inject({ method: "POST", url: "/v3/automations/runs/workflow-storage",
                headers, payload: { operation: "wait", runId, timeoutSeconds: 0 } });
            expect(waiting.statusCode, waiting.body).toBe(200);
            expect(WorkflowRunWaitResultV1Schema.parse(waiting.json()).observation).toBe("timeout");
            expect(waiting.json()).toMatchObject({ observation: "timeout", run: { id: runId, state: "claimed",
                availability: { inspectExecution: false, disabledReasons: expect.arrayContaining([
                    { operation: "inspect_execution", code: "execution_not_admitted" },
                ]) } } });
            expect(waiting.json()).not.toHaveProperty("resultEnvelope");
            expect(waiting.json()).not.toHaveProperty("keyCensus");
            await expect(waitWorkflowRun({ accountId: stranger.accountId, runId, timeoutSeconds: 0 }))
                .rejects.toMatchObject({ code: "run_not_found" });
            await db.automationRun.update({ where: { id: runId }, data: { state: "failed", workflowCustodyState: "settled" } });
            const attention = await app.inject({ method: "POST", url: "/v3/automations/runs/workflow-storage",
                headers, payload: { operation: "wait", runId } });
            expect(attention.statusCode, attention.body).toBe(200);
            expect(WorkflowRunWaitResultV1Schema.parse(attention.json()).observation).toBe("needs_attention");
            expect(attention.json()).toMatchObject({ observation: "needs_attention", matchedCondition: "attention",
                run: { id: runId, state: "failed", attentionRequired: true } });
            expect(attention.json()).not.toHaveProperty("resultEnvelope");
            expect(attention.json()).not.toHaveProperty("keyCensus");
            const terminal = await app.inject({ method: "POST", url: "/v3/automations/runs/workflow-storage",
                headers, payload: { operation: "wait", runId, conditions: ["terminal"] } });
            expect(terminal.statusCode, terminal.body).toBe(200);
            expect(WorkflowRunWaitResultV1Schema.parse(terminal.json()).observation).toBe("terminal");
            expect(terminal.json()).toMatchObject({ observation: "terminal", matchedCondition: "terminal",
                run: { id: runId, state: "failed", workflowCustodyState: "settled" } });
            expect(terminal.json()).not.toHaveProperty("resultEnvelope");
            await expect(getWorkflowRun({ accountId: seeded.accountId, runId }))
                .rejects.toMatchObject({ code: "content_unavailable" });
            expect(await db.workflowRunDataKeyEnvelope.count({ where: { runId } })).toBe(0);
        } finally {
            await app.close();
        }
    });

    async function createTrustedMachineInstallation(params: Parameters<typeof createTrustedMachineInstallationOwner>[0]) {
        await createTrustedMachineInstallationOwner(params);
        await db.machine.update({ where: { id: params.machineId }, data: {
            metadata: encodePlainMachineStoredContent({ host: 'workflow-test', platform: 'linux', happyCliVersion: 'test',
                homeDir: '/home/test', happyHomeDir: '/home/test/.happier' }),
            dataEncryptionKey: new Uint8Array(privacyKit.decodeBase64(MACHINE_PLAIN_DATA_KEY_MARKER)),
        } });
    }

    async function readMachineInstallationId(machineId: string): Promise<string> {
        const machine = await db.machine.findUniqueOrThrow({ where: { id: machineId }, select: { installationId: true } });
        if (!machine.installationId) throw new Error('Expected installed Workflow Machine');
        return machine.installationId;
    }

    it('reports an installed Automation recipient refusal on signed get and never reclaims the Run', async () => {
        const seeded = await seed();
        const keyPair = tweetnacl.sign.keyPair();
        const contentPublicKey = new Uint8Array(tweetnacl.box.keyPair().publicKey);
        await db.account.update({ where: { id: seeded.accountId }, data: {
            publicKey: Buffer.from(keyPair.publicKey).toString('hex'), encryptionMode: 'e2ee', contentPublicKey,
            contentPublicKeySig: signAccountContentKeyBindingV1({ accountSigningSecretKey: keyPair.secretKey, contentPublicKey }),
        } });
        const installationId = await readMachineInstallationId(seeded.machineId);
        await db.machine.update({ where: { id: seeded.machineId }, data: {
            installationPublicKey: new Uint8Array(keyPair.publicKey), active: true,
        } });
        const automation = await db.automation.create({ data: { accountId: seeded.accountId,
            name: 'Installed Automation', targetType: null, templateCiphertext: '{}' } });
        const runId = randomUUID();
        await db.automationRun.create({ data: { id: runId, accountId: seeded.accountId, automationId: automation.id,
            originKind: 'automation', causeKind: 'manual', causeOccurredAt: new Date(), state: 'claimed', attempt: 2,
            scheduledAt: new Date(), dueAt: new Date(), claimedByMachineId: seeded.machineId,
            leaseExpiresAt: new Date(Date.now() + 30_000), workflowCustodyState: 'pending',
            assignments: { create: { machineId: seeded.machineId, admittedMachineInstallationId: installationId, priority: 0 } } } });
        const { app, headers } = await createReviewStorageApp(seeded.accountId, 'account_automation');
        const { registerAutomationV3Routes } = await import('@/app/api/routes/automations/registerAutomationV3Routes');
        registerAutomationV3Routes(app);
        const post = (path: string, body: Record<string, unknown>) => app.inject({ method: 'POST', url: path, payload: body,
            headers: { ...headers, [PLUGIN_INSTALLATION_MANIFEST_PUBLISHER_HEADER_V1]: createSignedPluginInstallationPublisherHeader({
                keyPair, machineId: seeded.machineId, installationId, path, body, nonce: randomUUID(),
            }) } });
        try {
            const get = () => post('/v3/automations/runs/workflow-storage', { operation: 'get', runId, publisherMachineId: seeded.machineId });
            expect((await get()).json()).toEqual({ error: 'custody_pending' });
            const failure = { machineId: seeded.machineId, attempt: 2, accountCurrentness: await accountCurrentness(seeded.accountId),
                errorCode: 'recipient_key_unavailable', errorDetailEnvelope: null };
            const failPath = `/v3/automations/runs/${runId}/fail`;
            expect((await post(failPath, { ...failure, attempt: 1 })).statusCode).toBe(404);
            const settled = await post(failPath, failure);
            expect(settled.statusCode, settled.body).toBe(200);
            expect(settled.json().run).toMatchObject({ id: runId, state: 'failed', errorCode: 'recipient_key_unavailable' });
            const read = await get();
            expect(read.statusCode, read.body).toBe(422);
            expect(read.json()).toEqual({ error: 'recipient_key_unavailable', nextStep: 'restore_account_recipient_then_start_new_run' });
            expect(await db.automationRun.findUniqueOrThrow({ where: { id: runId } })).toMatchObject({
                state: 'failed', workflowCustodyState: 'settled', workflowAcceptedSnapshotEnvelope: null, producedSessionId: null,
            });
            const claim = await post('/v3/automations/runs/claim', { machineId: seeded.machineId, leaseDurationMs: 30_000, scope: 'workflow' });
            expect(claim.statusCode, claim.body).toBe(200);
            expect(claim.json().run).toBeNull();
        } finally { await app.close(); }
    });

    async function seed() {
        const account = await db.account.create({ data: { publicKey: randomUUID(), encryptionMode: "plain" }, select: { id: true } });
        const machine = await db.machine.create({ data: { id: randomUUID(), accountId: account.id,
            installationId: randomUUID(), metadata: encodePlainMachineStoredContent({ host: "workflow-test", platform: "linux",
                happyCliVersion: "0.3.0", homeDir: "/home/test", happyHomeDir: "/home/test/.happier" }),
            dataEncryptionKey: new Uint8Array(privacyKit.decodeBase64(MACHINE_PLAIN_DATA_KEY_MARKER)) }, select: { id: true } });
        const session = await db.session.create({ data: { id: randomUUID(), tag: randomUUID(), accountId: account.id, metadata: "{}", encryptionMode: "plain" }, select: { id: true } });
        return { accountId: account.id, machineId: machine.id, sessionId: session.id };
    }

    it('resolves only the admitted guest Workflow origin for its live assigned installation', async () => {
        const custodian = await seed();
        const guest = await seed();
        const installationId = await readMachineInstallationId(custodian.machineId);
        const guestInstallationId = await readMachineInstallationId(guest.machineId);
        for (const machineId of [custodian.machineId, guest.machineId]) {
            await db.machine.update({ where: { id: machineId }, data: {
                installationPublicKey: new Uint8Array(tweetnacl.sign.keyPair().publicKey),
            } });
        }
        await makeShareEligibleForTest(custodian.accountId, guest.accountId);
        await inTx(tx => setMachineAccessGrantInTx(tx, {
            actorAccountId: custodian.accountId,
            machineId: custodian.machineId,
            principal: { kind: 'account', accountId: guest.accountId },
            level: 'view',
        }));
        const runId = randomUUID();
        const originSessionId = guest.sessionId;
        const admitted = await admitWorkflowRun({
            accountId: guest.accountId, machineId: custodian.machineId, runId,
            origin: { kind: 'direct', originSessionId },
            acceptedEnvelope: await acceptedEnvelope({ accountId: guest.accountId,
                machineId: custodian.machineId, runId, originSessionId }),
        });
        const claim = { accountId: guest.accountId, installationId, workflowRunId: runId };
        const refused = { ok: false, code: 'run_not_found' };
        const resolve = workflowRunService.resolveAssignedWorkflowRunCredentialContext;
        const reads: string[] = [];
        const stopObserving = observeSqliteRequests({ before: request => { reads.push(request.action); } });
        try {
            expect(await resolve(claim)).toEqual({ ok: true, originSessionId, visibleTeamId: null });
            expect(reads).toHaveLength(1);
        } finally { stopObserving(); }
        expect(await resolve({ ...claim, installationId: guestInstallationId })).toEqual(refused);
        expect(await resolve({ ...claim, accountId: custodian.accountId })).toEqual(refused);

        await cancelWorkflowRun({ accountId: guest.accountId, runId, expectedRevision: admitted.run.revision });
        expect(await resolve(claim)).toEqual(refused);
    });

    it('makes one Run of a repeated foreign Workflow Start and refuses it for another Run or after access ends', async () => {
        const owner = await seed();
        const guest = await seed();
        const installationId = await readMachineInstallationId(owner.machineId);
        await db.machine.update({ where: { id: owner.machineId }, data: {
            installationPublicKey: new Uint8Array(tweetnacl.sign.keyPair().publicKey),
        } });
        await makeShareEligibleForTest(owner.accountId, guest.accountId);
        await inTx(tx => setMachineAccessGrantInTx(tx, {
            actorAccountId: owner.accountId, machineId: owner.machineId,
            principal: { kind: 'account', accountId: guest.accountId }, level: 'view',
        }));
        const prepare = async () => {
            const runId = randomUUID();
            const request = { accountId: guest.accountId, machineId: owner.machineId, runId,
                origin: { kind: 'direct' as const },
                acceptedEnvelope: await acceptedEnvelope({ accountId: guest.accountId, machineId: owner.machineId, runId }),
            };
            const requesterConfirmation = { installationId, accountId: guest.accountId, machineId: owner.machineId,
                workflowRequesterConfirmation: { runId, inputDigest: 'a'.repeat(43), requesterDisclosure: {
                    custodianAccountId: owner.accountId, effectiveAccessClass: 'full' as const,
                } } };
            return { request, confirmed: { ...request, requesterConfirmation } };
        };
        const first = await prepare();
        await expect(admitWorkflowRun(first.confirmed)).resolves.toMatchObject({ kind: 'created' });
        await expect(admitWorkflowRun(first.confirmed)).resolves.toMatchObject({ kind: 'existing', run: { id: first.request.runId } });
        expect(await db.automationRun.count({ where: { accountId: guest.accountId } })).toBe(1);

        const other = await prepare();
        await expect(admitWorkflowRun({ ...other.request, requesterConfirmation: first.confirmed.requesterConfirmation }))
            .rejects.toMatchObject({ code: 'invalid_input' });
        await db.machineGrant.deleteMany({ where: { machineId: owner.machineId } });
        await expect(admitWorkflowRun(other.confirmed)).rejects.toMatchObject({ code: 'target_unavailable' });
        expect(await db.automationRun.findUnique({ where: { id: other.request.runId } })).toBeNull();
    });

    const legacyMachineShapes = ['plain_uninstalled', 'encrypted_uninstalled', 'encrypted_installed'] as const;
    async function retainLegacyMachineShape(machineId: string, shape: typeof legacyMachineShapes[number]) {
        // Predecessor eb8cd957's api/machine/machineStoredContent.ts writes the
        // base64 nonce + secretbox form. Registration identity is optional, and
        // encrypted-on-plain records transition only when their daemon registers.
        const nonce = new Uint8Array(tweetnacl.secretbox.nonceLength).fill(7);
        const encrypted = tweetnacl.secretbox(new TextEncoder().encode(JSON.stringify({ host: 'retained-machine' })),
            nonce, new Uint8Array(tweetnacl.secretbox.keyLength).fill(9));
        const content = new Uint8Array(nonce.length + encrypted.length);
        content.set(nonce);
        content.set(encrypted, nonce.length);
        await db.machine.update({ where: { id: machineId }, data: {
            ...(shape !== 'encrypted_installed' ? { installationId: null, installationPublicKey: null } : {}),
            ...(shape !== 'plain_uninstalled' ? { metadata: privacyKit.encodeBase64(content), dataEncryptionKey: null } : {}),
        } });
    }

    it.each(legacyMachineShapes)('preserves legacy owned Machine direct admission (%s)', async shape => {
        const seeded = await seed();
        await retainLegacyMachineShape(seeded.machineId, shape);
        const runId = randomUUID();
        await expect(admitWorkflowRun({ ...seeded, runId, origin: { kind: 'direct' },
            acceptedEnvelope: await acceptedEnvelope({ ...seeded, runId }) })).resolves.toMatchObject({
            kind: 'created', run: { id: runId, ownerAccountId: seeded.accountId },
        });
        expect(await db.automationRunAssignment.findUniqueOrThrow({
            where: { runId_machineId: { runId, machineId: seeded.machineId } },
        })).toMatchObject({ admittedMachineInstallationId: shape === 'encrypted_installed'
            ? await readMachineInstallationId(seeded.machineId) : null });
    });

    it.each(legacyMachineShapes)('preserves legacy owned Machine assignment writes (%s)', async shape => {
        const seeded = await seed();
        await retainLegacyMachineShape(seeded.machineId, shape);
        await expect(createAutomation({ accountId: seeded.accountId, recipeFeaturePolicy: { workflowsEnabled: true }, input: {
            automationId: randomUUID(), name: 'Retained owned Machine', enabled: true, triggers: [],
            assignments: [{ machineId: seeded.machineId }],
            executionRecipe: createAutomationWorkflowRecipeFixture({ templateVersion: 1, directory: '/repo', prompt: 'Work' }),
        } })).resolves.toMatchObject({ assignments: [{ machineId: seeded.machineId }] });
    });

    it.each(legacyMachineShapes)('preserves legacy owned Machine occurrence admission (%s)', async shape => {
        const seeded = await seed();
        const automation = await createAutomation({ accountId: seeded.accountId, recipeFeaturePolicy: { workflowsEnabled: true }, input: {
            automationId: randomUUID(), name: 'Retained owned Machine', enabled: true, triggers: [],
            assignments: [{ machineId: seeded.machineId }],
            executionRecipe: createAutomationWorkflowRecipeFixture({ templateVersion: 1, directory: '/repo', prompt: 'Work' }),
        } });
        await retainLegacyMachineShape(seeded.machineId, shape);
        await expect(inTx(tx => admitAutomationRunTx({ tx, accountId: seeded.accountId, automationId: automation.id,
            now: new Date(), cause: { kind: 'manual', invokedAt: Date.now() },
        }))).resolves.toMatchObject({ kind: 'admitted', run: { accountId: seeded.accountId } });
    });

    it.each(legacyMachineShapes)('rejects legacy shared Machine admission without installed/current content facts (%s)', async shape => {
        const custodian = await seed();
        const guest = await seed();
        await makeShareEligibleForTest(custodian.accountId, guest.accountId);
        await inTx(tx => setMachineAccessGrantInTx(tx, { actorAccountId: custodian.accountId, machineId: custodian.machineId,
            principal: { kind: 'account', accountId: guest.accountId }, level: 'view' }));
        await retainLegacyMachineShape(custodian.machineId, shape);
        const runId = randomUUID();
        await expect(admitWorkflowRun({ accountId: guest.accountId, machineId: custodian.machineId, runId,
            origin: { kind: 'direct' }, acceptedEnvelope: await acceptedEnvelope({
                accountId: guest.accountId, machineId: custodian.machineId, runId,
            }) })).rejects.toMatchObject({ code: 'target_unavailable' });
        expect(await db.automationRun.findUnique({ where: { id: runId } })).toBeNull();
    });

    it('preserves legacy owned Machine replacement only for a non-replayable lifecycle occurrence', async () => {
        const seeded = await seed();
        const replacement = await seed();
        const automation = await createAutomation({ accountId: seeded.accountId, recipeFeaturePolicy: { workflowsEnabled: true }, input: {
            automationId: randomUUID(), name: 'Reversibly replaced owned Machine', enabled: true, triggers: [],
            assignments: [{ machineId: seeded.machineId }],
            executionRecipe: createAutomationWorkflowRecipeFixture({ templateVersion: 1, directory: '/repo', prompt: 'Work' }),
        } });
        const trigger = await db.automationTrigger.create({ data: { automationId: automation.id,
            kind: 'sessionLifecycle', enabled: true, revision: 1,
            ...await createAutomationSessionLifecycleFixtureFields({ automationId: automation.id, kind: 'sessionLifecycle', sourceSessionId: seeded.sessionId,
                events: ['parentTurnCompleted'], policy: { kind: 'everyMatch' } }) } });
        await retainLegacyMachineShape(seeded.machineId, 'encrypted_uninstalled');
        await db.machine.update({ where: { id: seeded.machineId }, data: { replacedByMachineId: replacement.machineId } });
        const cause = AutomationRunCauseSchema.parse({ kind: 'trigger', triggerKind: 'sessionLifecycle',
            triggerId: trigger.id, triggerRevision: 1, occurrenceKey: 'A'.repeat(43), occurredAt: Date.now(),
            evidence: { event: 'parentTurnCompleted', sourceSessionId: seeded.sessionId, sourceTurnId: 'retained-turn',
                policy: { kind: 'everyMatch' } } });
        const admit = (lifecycle: boolean) => inTx(tx => admitAutomationRunTx({ tx, accountId: seeded.accountId,
            automationId: automation.id, now: new Date(), cause: lifecycle ? cause : { kind: 'manual', invokedAt: Date.now() },
            }));
        expect(await admit(false)).toMatchObject({ kind: 'ineligible', reason: 'noEnabledAssignment' });
        expect(await admit(true)).toMatchObject({ kind: 'admitted' });
    });

    it('settles missing requester custody compatibility by leaving ordinary successful admission projections unchanged', async () => {
        const seeded = await seed();
        const runId = randomUUID();
        const admitted = await admitWorkflowRun({ ...seeded, runId, origin: { kind: 'direct' },
            acceptedEnvelope: await acceptedEnvelope({ ...seeded, runId }) });
        expect(admitted.run).not.toHaveProperty('errorCode');
        expect((await getWorkflowRun({ accountId: seeded.accountId, runId })).run).not.toHaveProperty('errorCode');
    });

    it.each(['queued', 'scheduled', 'claimed', 'running', 'paused', 'running_child', 'running_restricted'] as const)("settles missing requester custody only through the admitted installation without returning Run content (%s)", async state => {
        const seeded = await seed();
        const guest = await seed();
        const otherHost = await seed();
        await db.machine.update({ where: { id: otherHost.machineId }, data: { accountId: seeded.accountId } });
        const keyPair = tweetnacl.sign.keyPair();
        const installationId = randomUUID();
        const otherKeyPair = tweetnacl.sign.keyPair();
        const otherInstallationId = randomUUID();
        for (const [host, id, keys] of [[seeded, installationId, keyPair], [otherHost, otherInstallationId, otherKeyPair]] as const) {
            await db.machine.update({ where: { id: host.machineId }, data: { installationId: id,
                installationPublicKey: new Uint8Array(keys.publicKey) } });
        }
        await makeShareEligibleForTest(seeded.accountId, guest.accountId);
        await inTx(tx => setMachineAccessGrantInTx(tx, { actorAccountId: seeded.accountId, machineId: seeded.machineId,
            principal: { kind: 'account', accountId: guest.accountId }, level: 'view', accessClass: 'full' }));
        const runId = await (async () => {
            if (state === 'scheduled') {
                const triggerId = AutomationTriggerIdSchema.parse(randomUUID());
                // Saving a schedule for another person's computer makes the sign-in it runs with there.
                await inTx(tx => ensureOtherComputerSignInInTx(tx, guest.accountId, seeded.machineId));
                const automation = await createAutomation({ accountId: guest.accountId, recipeFeaturePolicy: { workflowsEnabled: true },
                    input: { automationId: randomUUID(), name: 'Scheduled guest Workflow', enabled: true,
                        executionRecipe: createAutomationWorkflowRecipeFixture({ templateVersion: 1, directory: '/repo', prompt: 'Work' }),
                        assignments: [{ machineId: seeded.machineId, enabled: true, priority: 0 }], triggers: [{ triggerId, trigger: { kind: 'schedule', enabled: true,
                            schedule: { kind: 'interval', everyMs: 60_000, scheduleExpr: null, timezone: null } } }] } });
                const now = new Date();
                const cause = AutomationRunCauseSchema.parse({ kind: 'trigger', triggerId, triggerRevision: automation.triggers[0]!.revision,
                    triggerKind: 'schedule', occurrenceKey: 'A'.repeat(43), occurredAt: now.getTime(), evidence: { scheduledFor: now.getTime() } });
                const occurrence = await inTx(tx => admitAutomationRunTx({ tx, accountId: guest.accountId, automationId: automation.id,
                    now, cause, }));
                expect(occurrence).toMatchObject({ kind: 'admitted' });
                if (occurrence.kind !== 'admitted') throw new Error('Expected schedule occurrence admission');
                await expect(getWorkflowRun({ accountId: guest.accountId, runId: occurrence.run.id }))
                    .rejects.toMatchObject({ code: 'custody_pending' });
                return occurrence.run.id;
            }
            const id = randomUUID();
            await admitWorkflowRun({ accountId: guest.accountId, machineId: seeded.machineId, runId: id,
                origin: { kind: 'direct' }, acceptedEnvelope: await acceptedEnvelope({ accountId: guest.accountId, machineId: seeded.machineId, runId: id }) });
            return id;
        })();
        const queued = state === 'queued' || state === 'scheduled';
        if (state !== 'queued' && state !== 'scheduled') {
            const claim = await claimAutomationRun({ accountId: guest.accountId, machineId: seeded.machineId,
                scope: 'workflow', leaseDurationMs: 30_000, recipeFeaturePolicy: { workflowsEnabled: true },
                claimRequest: { machineInstallationId: installationId, nonce: randomUUID(),
                    expiresAt: new Date(Date.now() + 60_000) } });
            expect(claim.run?.id).toBe(runId);
            if (state === 'running_restricted') {
                const rootId = randomUUID();
                await initializeWorkflowRunExecution({ accountId: guest.accountId, machineId: seeded.machineId, runId,
                    parentAttempt: claim.run!.attempt, expectedRevision: claim.run!.revision,
                    checkpointEnvelope: checkpointEnvelope(guest.accountId, runId, rootId, 1n),
                    rootInvocation: { id: rootId, contentEnvelope: progressEnvelope({ accountId: guest.accountId,
                        runId, id: rootId, sequence: 0n, parentRecordId: null, memberOrdinal: 0n }) } });
                await inTx(tx => setMachineAccessGrantInTx(tx, { actorAccountId: seeded.accountId, machineId: seeded.machineId,
                    principal: { kind: 'account', accountId: guest.accountId }, level: 'view', accessClass: 'restricted' }));
            } else {
                await db.automationRun.update({ where: { id: runId }, data: { state: state === 'running_child' ? 'running' : state } });
            }
            if (state === 'running_child') await db.workflowRunInvocation.create({ data: {
                id: randomUUID(), runId, sequence: 0n, memberOrdinal: 0n, attempt: 0n,
                lifecycle: 'running', contentEnvelope: 'private child progress',
            } });
        }
        const path = `/v3/automations/runs/${runId}/requester-custody-unavailable`;
        const { app, headers } = await createReviewStorageApp(seeded.accountId);
        try {
            const wrongBody = { machineId: otherHost.machineId };
            const wrong = await app.inject({ method: "POST", url: path, payload: wrongBody, headers: { ...headers,
                [PLUGIN_INSTALLATION_MANIFEST_PUBLISHER_HEADER_V1]: createSignedPluginInstallationPublisherHeader({
                    keyPair: otherKeyPair, machineId: otherHost.machineId, installationId: otherInstallationId, path, body: wrongBody }) } });
            expect(wrong.statusCode).toBe(401);
            const body = { machineId: seeded.machineId };
            await db.automationRunAssignment.update({ where: { runId_machineId: { runId, machineId: seeded.machineId } },
                data: { admittedMachineInstallationId: null } });
            const historical = await app.inject({ method: 'POST', url: path, payload: body, headers: { ...headers,
                [PLUGIN_INSTALLATION_MANIFEST_PUBLISHER_HEADER_V1]: createSignedPluginInstallationPublisherHeader({
                    keyPair, machineId: seeded.machineId, installationId, path, body }) } });
            expect(historical.statusCode).toBe(401);
            await db.automationRunAssignment.update({ where: { runId_machineId: { runId, machineId: seeded.machineId } },
                data: { admittedMachineInstallationId: installationId } });
            if (!queued) {
                await db.automationRunAssignment.create({ data: { runId, machineId: otherHost.machineId,
                    admittedMachineInstallationId: otherInstallationId } });
                const selectedExecutorRun = await db.automationRun.findUniqueOrThrow({ where: { id: runId },
                    select: { state: true, revision: true, claimedByMachineId: true, errorCode: true,
                        workflowCustodyState: true } });
                const sibling = await app.inject({ method: 'POST', url: path, payload: wrongBody, headers: { ...headers,
                    [PLUGIN_INSTALLATION_MANIFEST_PUBLISHER_HEADER_V1]: createSignedPluginInstallationPublisherHeader({
                        keyPair: otherKeyPair, machineId: otherHost.machineId, installationId: otherInstallationId,
                        path, body: wrongBody }) } });
                expect(sibling.statusCode).toBe(200);
                expect(sibling.json()).toEqual({ recorded: true });
                expect(await db.automationRun.findUniqueOrThrow({ where: { id: runId },
                    select: { state: true, revision: true, claimedByMachineId: true, errorCode: true,
                        workflowCustodyState: true } })).toEqual(selectedExecutorRun);
            }
            const beforeRefusal = await db.automationRun.findUniqueOrThrow({ where: { id: runId },
                select: { attempt: true, revision: true } });
            const response = await app.inject({ method: "POST", url: path, payload: body, headers: { ...headers,
                [PLUGIN_INSTALLATION_MANIFEST_PUBLISHER_HEADER_V1]: createSignedPluginInstallationPublisherHeader({
                    keyPair, machineId: seeded.machineId, installationId, path, body }) } });
            expect(response.statusCode, response.body).toBe(200);
            expect(response.json()).toEqual({ recorded: true });
            expect(await db.automationRun.findUniqueOrThrow({ where: { id: runId },
                select: { attempt: true, revision: true, claimedByMachineId: true } })).toEqual({
                attempt: beforeRefusal.attempt + (queued ? 1 : 0),
                revision: beforeRefusal.revision + (queued ? 2 : 1),
                claimedByMachineId: seeded.machineId,
            });
            const errorCode = state === 'running_restricted' ? 'requester_machine_access_reduced' : 'requester_custody_unavailable';
            expect(await db.automationRun.findUniqueOrThrow({ where: { id: runId }, select: { state: true, errorCode: true, workflowCustodyState: true } }))
                .toEqual({ state: "failed", errorCode,
                    workflowCustodyState: state === 'running_child' || state === 'running_restricted' ? 'pending' : 'settled' });
            if (state === 'scheduled') {
                const guestReader = await createReviewStorageApp(guest.accountId);
                try {
                    const exact = await guestReader.app.inject({ method: 'POST', url: '/v3/automations/runs/workflow-storage',
                        headers: guestReader.headers, payload: { operation: 'get', runId } });
                    expect(exact.statusCode).toBe(422);
                    expect(exact.json()).toEqual({ error: 'requester_custody_unavailable' });
                } finally { await guestReader.app.close(); }
            } else {
                expect(await getWorkflowRun({ accountId: guest.accountId, runId }))
                    .toMatchObject({ run: { errorCode } });
            }
            await expect(getWorkflowRun({ accountId: seeded.accountId, runId })).rejects.toMatchObject({ code: 'run_not_found' });
            const terminal = await db.automationRun.findUniqueOrThrow({ where: { id: runId }, select: { revision: true } });
            const repeated = await app.inject({ method: 'POST', url: path, payload: body, headers: { ...headers,
                [PLUGIN_INSTALLATION_MANIFEST_PUBLISHER_HEADER_V1]: createSignedPluginInstallationPublisherHeader({
                    keyPair, machineId: seeded.machineId, installationId, path, body }) } });
            expect(repeated.json()).toEqual({ recorded: true });
            expect(await db.automationRun.findUniqueOrThrow({ where: { id: runId }, select: { revision: true } })).toEqual(terminal);
            if (state === 'queued') {
                await db.automationRun.update({ where: { id: runId }, data: { state: 'succeeded', errorCode: null,
                    workflowCustodyState: 'pending' } });
                const successful = await db.automationRun.findUniqueOrThrow({ where: { id: runId } });
                const afterSuccess = await app.inject({ method: 'POST', url: path, payload: body, headers: { ...headers,
                    [PLUGIN_INSTALLATION_MANIFEST_PUBLISHER_HEADER_V1]: createSignedPluginInstallationPublisherHeader({
                        keyPair, machineId: seeded.machineId, installationId, path, body }) } });
                expect(afterSuccess.json()).toEqual({ recorded: true });
                expect(await db.automationRun.findUniqueOrThrow({ where: { id: runId } })).toEqual(successful);
            }
        } finally { await app.close(); }
    });

    it('admits shared Machine assignments only for the Workflow recipe family', async () => {
        const custodian = await seed();
        const guest = await seed();
        await makeShareEligibleForTest(custodian.accountId, guest.accountId);
        await inTx(tx => setMachineAccessGrantInTx(tx, { actorAccountId: custodian.accountId,
            machineId: custodian.machineId, principal: { kind: 'account', accountId: guest.accountId }, level: 'view' }));
        await expect(createAutomation({ accountId: guest.accountId, recipeFeaturePolicy: { workflowsEnabled: true }, input: {
            automationId: randomUUID(), name: 'Shared Workflow', enabled: true, triggers: [],
            executionRecipe: createAutomationWorkflowRecipeFixture({ templateVersion: 1, directory: '/repo', prompt: 'Work' }),
            assignments: [{ machineId: custodian.machineId }],
        } })).resolves.toMatchObject({ assignments: [{ machineId: custodian.machineId }] });
        const retained = await db.automation.create({ data: { accountId: guest.accountId,
            name: 'Retained Session recipe', enabled: false, targetType: 'new_session',
            templateCiphertext: AUTOMATION_TEMPLATE_V02_PLAIN, templateVersion: 1 } });
        await expect(updateAutomation({ accountId: guest.accountId, automationId: retained.id,
            input: { assignments: [{ machineId: custodian.machineId }] } }))
            .rejects.toMatchObject({ name: 'AutomationValidationError' });
        expect(await db.automationAssignment.count({ where: { automationId: retained.id } })).toBe(0);
    });

    it('keeps the admitted guest Machine role across signed claim, replay and reclaim', async () => {
        harness.resetEnv({ HAPPIER_FEATURE_WORKFLOWS__ENABLED: '1', HAPPIER_FEATURE_AUTOMATIONS__ENABLED: '1' });
        const custodian = await seed();
        const guest = await seed();
        const installationId = randomUUID();
        const keyPair = tweetnacl.sign.keyPair();
        await db.machine.update({ where: { id: custodian.machineId }, data: { installationId,
            installationPublicKey: new Uint8Array(keyPair.publicKey) } });
        await makeShareEligibleForTest(custodian.accountId, guest.accountId);
        const grant = { actorAccountId: custodian.accountId, machineId: custodian.machineId,
            principal: { kind: 'account', accountId: guest.accountId } } as const;
        await inTx(tx => setMachineAccessGrantInTx(tx, { ...grant, level: 'admin' }));
        const triggerId = AutomationTriggerIdSchema.parse(randomUUID());
        await inTx(tx => ensureOtherComputerSignInInTx(tx, guest.accountId, custodian.machineId));
        const scheduled = await createAutomation({ accountId: guest.accountId, recipeFeaturePolicy: { workflowsEnabled: true },
            input: { automationId: randomUUID(), name: 'Guest Workflow', enabled: true,
                executionRecipe: createAutomationWorkflowRecipeFixture({ templateVersion: 1, directory: '/repo', prompt: 'Work' }),
                assignments: [{ machineId: custodian.machineId }], triggers: [{ triggerId, trigger: { kind: 'schedule', enabled: true,
                    schedule: { kind: 'interval', everyMs: 60_000, scheduleExpr: null, timezone: null } } }] } });
        const admitOccurrence = (at: number, seed: number) => inTx(tx => admitAutomationRunTx({ tx,
            accountId: guest.accountId, automationId: scheduled.id, now: new Date(at),
            cause: AutomationRunCauseSchema.parse({ kind: 'trigger', triggerId, triggerRevision: scheduled.triggers[0]!.revision,
                triggerKind: 'schedule', occurrenceKey: Buffer.alloc(32, seed).toString('base64url'),
                occurredAt: at, evidence: { scheduledFor: at } }),
            }));
        const occurrence = await admitOccurrence(Date.now() - 1000, 1);
        if (occurrence.kind !== 'admitted') throw new Error(JSON.stringify(occurrence));
        await inTx(tx => setMachineAccessGrantInTx(tx, { ...grant, level: 'view' }));
        const runId = randomUUID();
        await admitWorkflowRunOwner({ accountId: guest.accountId, machineId: custodian.machineId, runId,
            accountCurrentness: await accountCurrentness(guest.accountId), origin: { kind: 'direct' },
            acceptedEnvelope: await acceptedEnvelope({ accountId: guest.accountId, machineId: custodian.machineId, runId }) });
        const requester = await createReviewStorageApp(guest.accountId);
        const host = await createReviewStorageApp(custodian.accountId);
        const { registerAutomationV3Routes } = await import('@/app/api/routes/automations/registerAutomationV3Routes');
        registerAutomationV3Routes(requester.app);
        registerAutomationV3Routes(host.app);
        const path = '/v3/automations/runs/claim';
        const body = { machineId: custodian.machineId, scope: 'workflow', leaseDurationMs: 30_000 };
        const signed = (keys: typeof keyPair) => createSignedPluginInstallationPublisherHeader({
            keyPair: keys, machineId: custodian.machineId, installationId, path, body, nonce: randomUUID() });
        try {
            const wrong = await requester.app.inject({ method: 'POST', url: path, payload: body,
                headers: { ...requester.headers, [PLUGIN_INSTALLATION_MANIFEST_PUBLISHER_HEADER_V1]: signed(tweetnacl.sign.keyPair()) } });
            expect(wrong.statusCode).toBe(401);
            const hostOnly = await host.app.inject({ method: 'POST', url: path, payload: body,
                headers: { ...host.headers, [PLUGIN_INSTALLATION_MANIFEST_PUBLISHER_HEADER_V1]: signed(keyPair) } });
            expect(hostOnly.statusCode, hostOnly.body).toBe(200);
            expect(hostOnly.json().run).toBeNull();
            const claim = async (signature = signed(keyPair)) => {
                const response = await requester.app.inject({ method: 'POST', url: path, payload: body,
                    headers: { ...requester.headers, [PLUGIN_INSTALLATION_MANIFEST_PUBLISHER_HEADER_V1]: signature } });
                expect(response.statusCode, response.body).toBe(200);
                return response.json().run;
            };
            const firstSignature = signed(keyPair);
            const first = await claim(firstSignature);
            expect(first).toMatchObject({ id: occurrence.run.id });
            await inTx(tx => removeMachineAccessGrantInTx(tx, grant));
            expect(await admitOccurrence(Date.now(), 2)).toEqual({ kind: 'ineligible', reason: 'noEnabledAssignment' });
            expect(await db.automationRun.count({ where: { automationId: scheduled.id } })).toBe(1);
            const replay = await claim(firstSignature);
            const direct = await claim();
            expect(direct).toMatchObject({ id: runId });
            await db.automationRun.update({ where: { id: occurrence.run.id }, data: { leaseExpiresAt: new Date(0) } });
            const reclaimed = await claim();
            expect(reclaimed).toMatchObject({ id: occurrence.run.id, attempt: first.attempt + 1 });
            expect([first, replay, reclaimed, direct]).toMatchObject([
                { machineAdmission: { role: 'manage', installationId } },
                { machineAdmission: { role: 'manage', installationId } },
                { machineAdmission: { role: 'manage', installationId } },
                { machineAdmission: { role: 'use', installationId } },
            ]);
        } finally { await requester.app.close(); await host.app.close(); }
    });

    it.each(["starter", "custodian"] as const)("keeps shared Machine Run execution guest-owned after grant revocation and accepts Stop from the %s", async (stopActor) => {
        const guest = await seed();
        const custodian = await seed();
        const otherHost = await seed();
        const installationId = randomUUID();
        const keyPair = tweetnacl.sign.keyPair();
        const otherInstallationId = randomUUID();
        const otherKeyPair = tweetnacl.sign.keyPair();
        for (const [host, id, keys] of [[custodian, installationId, keyPair], [otherHost, otherInstallationId, otherKeyPair]] as const) {
            await db.machine.update({ where: { id: host.machineId }, data: { installationId: id,
                installationPublicKey: new Uint8Array(keys.publicKey) } });
            await makeShareEligibleForTest(host.accountId, guest.accountId);
            await inTx(tx => setMachineAccessGrantInTx(tx, { actorAccountId: host.accountId, machineId: host.machineId,
                principal: { kind: "account", accountId: guest.accountId }, level: "view" }));
        }
        const runId = randomUUID();
        const input = { accountId: guest.accountId, machineId: custodian.machineId, runId,
            accountCurrentness: await accountCurrentness(guest.accountId), origin: { kind: "direct" as const },
            acceptedEnvelope: await acceptedEnvelope({ accountId: guest.accountId, machineId: custodian.machineId, runId }) };
        const privateRunId = randomUUID();
        await admitWorkflowRun({ ...custodian, runId: privateRunId, origin: { kind: 'direct' },
            acceptedEnvelope: await acceptedEnvelope({ ...custodian, runId: privateRunId }) });
        const probeApp = await createReviewStorageApp(guest.accountId);
        try {
            const results = [];
            for (const probedRunId of [runId, privateRunId]) {
                const body = { operation: 'get', runId: probedRunId, publisherMachineId: custodian.machineId };
                const path = '/v3/automations/runs/workflow-storage';
                const response = await probeApp.app.inject({ method: 'POST', url: path, payload: body,
                    headers: { ...probeApp.headers, [PLUGIN_INSTALLATION_MANIFEST_PUBLISHER_HEADER_V1]:
                        createSignedPluginInstallationPublisherHeader({ keyPair, machineId: custodian.machineId,
                            installationId, path, body }) } });
                results.push({ status: response.statusCode, body: response.json() });
            }
            expect(results).toEqual([{ status: 404, body: { error: 'run_not_found' } },
                { status: 404, body: { error: 'run_not_found' } }]);
        } finally { await probeApp.app.close(); }
        const target = observeWorkflowMachineWake(custodian.accountId, custodian.machineId);
        const custodianUi = observeWorkflowMachineWake(custodian.accountId);
        const peer = observeWorkflowMachineWake(otherHost.accountId, otherHost.machineId);
        try {
            await expect(admitWorkflowRunOwner(input)).resolves.toMatchObject({ run: { ownerAccountId: guest.accountId } });
            expect(target.updates.map(update => update.body)).toEqual([expect.objectContaining({
                t: 'automation-run-updated', runId, targetMachineId: custodian.machineId,
                requesterScope: { kind: 'workflow_trigger', id: runId },
            })]);
            expect(custodianUi.updates).toEqual([]);
            expect(peer.updates).toEqual([]);
            expect(target.updates[0].body).not.toHaveProperty('acceptedEnvelope');
        } finally { target.close(); custodianUi.close(); peer.close(); }
        const recipe = createAutomationWorkflowRecipeFixture({ templateVersion: 1, directory: '/repo', prompt: 'Work' });
        const automation = await createAutomation({ accountId: guest.accountId, recipeFeaturePolicy: { workflowsEnabled: true },
            input: { automationId: randomUUID(), name: "Shared scheduled Workflow", enabled: true, executionRecipe: recipe,
                assignments: [{ machineId: custodian.machineId, enabled: true, priority: 0 }], triggers: [] } });
        const occurrence = await inTx(tx => admitAutomationRunTx({ tx, accountId: guest.accountId, automationId: automation.id,
            now: new Date(), cause: { kind: "manual", invokedAt: Date.now() }, }));
        expect(occurrence.kind).toBe("admitted");
        await inTx(tx => removeMachineAccessGrantInTx(tx, { actorAccountId: custodian.accountId, machineId: custodian.machineId,
            principal: { kind: "account", accountId: guest.accountId } }));
        const nextRunId = randomUUID();
        await expect(admitWorkflowRunOwner({ ...input, runId: nextRunId,
            acceptedEnvelope: await acceptedEnvelope({ accountId: guest.accountId, machineId: custodian.machineId, runId: nextRunId }) }))
            .rejects.toMatchObject({ code: "target_unavailable" });
        expect(await db.automationRun.count({ where: { id: nextRunId } })).toBe(0);
        const nextOccurrence = await inTx(tx => admitAutomationRunTx({ tx, accountId: guest.accountId, automationId: automation.id,
            now: new Date(), cause: { kind: "manual", invokedAt: Date.now() + 1 }, }));
        expect(nextOccurrence).toEqual({ kind: "ineligible", reason: "target_unavailable" });
        const claimed = await claimAutomationRun({ accountId: guest.accountId, machineId: custodian.machineId,
            leaseDurationMs: 30_000, scope: "workflow", recipeFeaturePolicy: { workflowsEnabled: true },
            claimRequest: { machineInstallationId: installationId, nonce: randomUUID(), expiresAt: new Date(Date.now() + 60_000) } });
        expect(claimed.run?.id).toBe(runId);
        await expect(getWorkflowRun({ accountId: custodian.accountId, runId })).rejects.toMatchObject({ code: "run_not_found" });
        const custodianReader = await createReviewStorageApp(custodian.accountId);
        try {
            const path = '/v3/automations/runs/workflow-storage';
            const body = { operation: 'get', runId, publisherMachineId: custodian.machineId };
            const response = await custodianReader.app.inject({ method: 'POST', url: path, payload: body,
                headers: { ...custodianReader.headers, [PLUGIN_INSTALLATION_MANIFEST_PUBLISHER_HEADER_V1]:
                    createSignedPluginInstallationPublisherHeader({ keyPair, machineId: custodian.machineId,
                        installationId, path, body }) } });
            expect(response.statusCode, response.body).toBe(404);
            expect(response.json()).toEqual({ error: 'run_not_found' });
        } finally { await custodianReader.app.close(); }
        const { app, headers } = await createReviewStorageApp(guest.accountId);
        const path = "/v3/automations/runs/workflow-storage";
        const rootId = randomUUID();
        const request = { operation: "initialize", publisherMachineId: custodian.machineId, runId,
            parentAttempt: claimed.run!.attempt, expectedRevision: claimed.run!.revision,
            accountCurrentness: await accountCurrentness(guest.accountId),
            checkpointEnvelope: checkpointEnvelope(guest.accountId, runId, rootId, 1n),
            rootInvocation: { id: rootId, contentEnvelope: progressEnvelope({ accountId: guest.accountId, runId,
                id: rootId, sequence: 0n, parentRecordId: null, memberOrdinal: 0n }) } };
        try {
            const wrongHostBody = { ...request, publisherMachineId: otherHost.machineId };
            const wrongHost = await app.inject({ method: "POST", url: path, payload: wrongHostBody, headers: { ...headers,
                [PLUGIN_INSTALLATION_MANIFEST_PUBLISHER_HEADER_V1]: createSignedPluginInstallationPublisherHeader({
                    keyPair: otherKeyPair, machineId: otherHost.machineId, installationId: otherInstallationId, path, body: wrongHostBody }) } });
            expect(wrongHost.statusCode).toBe(401);
            const response = await app.inject({ method: "POST", url: path, payload: request, headers: { ...headers,
                [PLUGIN_INSTALLATION_MANIFEST_PUBLISHER_HEADER_V1]: createSignedPluginInstallationPublisherHeader({
                    keyPair, machineId: custodian.machineId, installationId, path, body: request }) } });
            expect(response.statusCode, response.body).toBe(200);
            const executor = observeWorkflowMachineWake(custodian.accountId, custodian.machineId);
            const ownerUi = observeWorkflowMachineWake(custodian.accountId);
            try {
                const current = await getWorkflowRun({ accountId: guest.accountId, runId });
                const stopBody = { operation: "cancel", runId, expectedRevision: current.run.revision };
                if (stopActor === "starter") {
                    const stopped = await app.inject({ method: "POST", url: path, payload: stopBody, headers });
                    expect(stopped.statusCode).toBe(200);
                    expect(stopped.json()).toMatchObject({ intent: "cancel_requested", run: { id: runId } });
                    expect(stopped.json().run).not.toHaveProperty("errorCode");
                } else {
                    // Machine-control rows disclose no revision. Stop accepts a minimum revision.
                    const machineStop = { ...stopBody, expectedRevision: 0, machineId: custodian.machineId };
                    const otherGuest = await seed();
                    const teamMember = await seed();
                    const team = await db.team.create({ data: { name: "Machine-only access" } });
                    await db.teamMembership.createMany({ data: [custodian.accountId, teamMember.accountId]
                        .map(accountId => ({ teamId: team.id, accountId, role: "member" })) });
                    await makeShareEligibleForTest(custodian.accountId, otherGuest.accountId);
                    await inTx(async tx => {
                        for (const principal of [{ kind: "account", accountId: otherGuest.accountId }, { kind: "team", teamId: team.id }] as const) {
                            expect(await setMachineAccessGrantInTx(tx, { actorAccountId: custodian.accountId, machineId: custodian.machineId,
                                principal, level: "admin" })).toMatchObject({ kind: "saved" });
                        }
                    });
                    const occurrenceId = randomUUID();
                    await db.automationRun.create({ data: {
                        id: occurrenceId, accountId: guest.accountId, automationId: automation.id,
                        causeKind: "manual", causeOccurredAt: new Date(), scheduledAt: new Date(), dueAt: new Date(), state: "queued",
                    } });
                    const readers = await Promise.all([otherGuest, teamMember, otherHost, custodian]
                        .map(actor => createReviewStorageApp(actor.accountId)));
                    const [guestReader, teamReader, foreignReader, ownerReader] = readers;
                    const request = (reader: typeof ownerReader, payload: object) =>
                        reader.app.inject({ method: "POST", url: path, payload, headers: reader.headers });
                    try {
                        const listBody = { operation: "list", request: { machineId: custodian.machineId }, pageByteLimit: 64_000 };
                        let ordinaryMachineReads = 0;
                        const stopObserving = observeSqliteRequests({ before(query) {
                            if (query.model === "Machine" || query.model === "AutomationRunAssignment") ordinaryMachineReads++;
                        } });
                        const ordinaryList = await request(ownerReader, listBody).finally(stopObserving);
                        expect(ordinaryList.statusCode).toBe(200);
                        expect(ordinaryList.json().runs.map((run: { id: string }) => run.id)).toEqual([privateRunId]);
                        expect(ordinaryMachineReads).toBe(0);
                        const ownerList = await request(ownerReader, { ...listBody, request: { ...listBody.request, projection: "machine_control" } });
                        const deniedList = await request(guestReader, { ...listBody, request: { ...listBody.request, projection: "machine_control" } });

                        const actionOwner = createWorkflowAccountRunActionOwner({
                            resolveAccountId: async () => custodian.accountId,
                            storage: { execute: async operation => {
                                const response = await request(ownerReader, operation);
                                expect(response.statusCode).toBe(200);
                                return response.json();
                            } },
                            definitions: { get: async () => { throw new Error("unexpected_workflow_definition_read"); } },
                            resolveEncryption: async () => { throw new Error("unexpected_guest_content_key_read"); },
                            normalizeAbsolutePath: directory => directory,
                            randomBytes: () => { throw new Error("unexpected_key_generation"); },
                        });
                        const stopped = await actionOwner.execute({ actionId: "workflow.run.cancel",
                            input: { runId, expectedRevision: 0, machineId: custodian.machineId },
                            context: { surface: "agent", externalActionTarget: { kind: "machine", machineId: custodian.machineId } },
                        });
                        expect(WorkflowRunCancelResultV1Schema.parse(stopped)).toEqual({ intent: "cancel_requested" });
                        for (const [reader, machineId] of [[guestReader, custodian.machineId], [teamReader, custodian.machineId],
                            [foreignReader, otherHost.machineId]] as const) {
                            const denied = await request(reader, { ...machineStop, machineId });
                            expect(denied.statusCode).toBe(404);
                            expect(denied.json()).toEqual({ error: "run_not_found" });
                        }
                        const noMachine = await request(ownerReader, { ...machineStop, runId: occurrenceId, expectedRevision: 0 });
                        expect(noMachine.statusCode).toBe(404);
                        expect(noMachine.json()).toEqual({ error: "run_not_found" });
                        expect(ownerList.statusCode).toBe(200);
                        expect(WorkflowRunListResultV1Schema.parse(ownerList.json())).toMatchObject({ projection: "machine_control", runs: [], machineRuns: [{
                            id: runId, ownerAccountId: guest.accountId, createdAt: current.run.createdAt, state: current.run.state,
                        }] });
                        expect(ownerList.json().machineRuns[0]).toEqual({
                            id: runId, ownerAccountId: guest.accountId, createdAt: current.run.createdAt, state: current.run.state,
                        });
                        expect(deniedList.json()).toMatchObject({ projection: "machine_control", runs: [], machineRuns: [] });
                    } finally {
                        await Promise.all(readers.map(reader => reader.app.close()));
                    }
                }
                expect(executor.updates.map(update => update.body)).toEqual([expect.objectContaining({
                    runId, workflowControl: 'cancel_requested', requesterScope: { kind: 'workflow_trigger', id: runId },
                })]);
                expect(ownerUi.updates).toEqual([]);
                const [{ invalidateActiveAutomationRun }, { createWorkflowRunRecoveryReader }] = await Promise.all([
                    import("../../../../cli/src/daemon/automation/automationRunInvalidation"),
                    import("../../../../cli/src/daemon/workflows/recovery"),
                ]);
                const machineId = custodian.machineId;
                const controller = new AbortController();
                expect(invalidateActiveAutomationRun({ machineId, update: UpdateContainerSchema.parse(executor.updates[0]),
                    active: { runId, attempt: claimed.run!.attempt, controller },
                })).toBe("authoritative-cancellation");
                expect(controller.signal.aborted).toBe(true);
                const witness = await accountCurrentness(guest.accountId);
                if (witness.mode !== "plain") throw new Error("Fixture must be plain");
                const recover = createWorkflowRunRecoveryReader({
                    accountId: guest.accountId, machineId, resolveAccountEncryption: async () => ({ kind: "available", witness }),
                    reconcileInvocation: async () => { throw new Error("No child execution was admitted"); },
                    storage: { execute: async operation => {
                        const body = { ...operation, publisherMachineId: machineId };
                        const response = await app.inject({ method: "POST", url: path, payload: body, headers: {
                            ...headers, [PLUGIN_INSTALLATION_MANIFEST_PUBLISHER_HEADER_V1]: createSignedPluginInstallationPublisherHeader({
                                keyPair, machineId, installationId, path, body }) } });
                        expect(response.statusCode).toBe(200);
                        return response.json();
                    } },
                });
                await recover("control", undefined, runId);
                const observed = await app.inject({ method: "POST", url: path, payload: { operation: "get", runId }, headers });
                expect(observed.statusCode).toBe(200);
                expect(observed.json().run).toMatchObject({ state: "cancelled", workflowCustodyState: "settled" });
                if (stopActor === "custodian") {
                    expect(observed.json().run.errorCode).toBe("stopped_by_machine_owner");
                } else {
                    expect(observed.json().run).not.toHaveProperty("errorCode");
                }
            } finally { executor.close(); ownerUi.close(); }
        } finally { await app.close(); }
    });

    workflowDiscussionRoundPersistenceContracts();

    // Direct-origin CHECKs require null trigger evidence; retaining a parent needs an approved storage amendment.
    it.todo("retains authenticated parent Run ancestry for direct child Workflow admission");

    it('starts an ordinary owner Run on its own Machine after the signed missing-Run preflight', async () => {
        const seeded = await seed();
        const installationId = await readMachineInstallationId(seeded.machineId);
        const keyPair = tweetnacl.sign.keyPair();
        await db.machine.update({ where: { id: seeded.machineId }, data: {
            installationPublicKey: new Uint8Array(keyPair.publicKey),
        } });
        const runId = randomUUID();
        const path = '/v3/automations/runs/workflow-storage';
        const { app, headers } = await createReviewStorageApp(seeded.accountId);
        const send = (body: Record<string, unknown>) => app.inject({ method: 'POST', url: path, payload: body,
            headers: { ...headers, [PLUGIN_INSTALLATION_MANIFEST_PUBLISHER_HEADER_V1]:
                createSignedPluginInstallationPublisherHeader({ keyPair, machineId: seeded.machineId,
                    installationId, path, body }) } });
        try {
            const missing = await send({ operation: 'get', runId, publisherMachineId: seeded.machineId });
            expect(missing.statusCode, missing.body).toBe(404);
            expect(missing.json()).toEqual({ error: 'run_not_found' });
            const admitted = await send({ operation: 'admit', runId, machineId: seeded.machineId,
                publisherMachineId: seeded.machineId, origin: { kind: 'direct' },
                accountCurrentness: await accountCurrentness(seeded.accountId),
                acceptedEnvelope: await acceptedEnvelope({ ...seeded, runId }) });
            expect(admitted.statusCode, admitted.body).toBe(200);
            expect(admitted.json()).toMatchObject({ run: { id: runId, ownerAccountId: seeded.accountId, state: 'queued' } });
            const existing = await send({ operation: 'get', runId, publisherMachineId: seeded.machineId });
            expect(existing.statusCode, existing.body).toBe(200);
            expect(existing.json()).toMatchObject({ run: { id: runId, ownerAccountId: seeded.accountId } });
        } finally { await app.close(); }
    });

    it('refuses a generic worker claim after the admitted Workflow installation rotates', async () => {
        const seeded = await seed();
        const runId = randomUUID();
        await admitWorkflowRun({ ...seeded, runId, origin: { kind: 'direct' },
            acceptedEnvelope: await acceptedEnvelope({ ...seeded, runId }) });
        const rotatedInstallationId = randomUUID();
        await db.machine.update({ where: { id: seeded.machineId }, data: { installationId: rotatedInstallationId } });
        const result = await claimAutomationRun({ ...seeded, leaseDurationMs: 30_000,
            recipeFeaturePolicy: { workflowsEnabled: true },
            claimRequest: { machineInstallationId: rotatedInstallationId, nonce: randomUUID(),
                expiresAt: new Date(Date.now() + 60_000) } });
        expect(result.run).toBeNull();
        expect(await db.automationRun.findUniqueOrThrow({ where: { id: runId }, select: { state: true } }))
            .toEqual({ state: 'queued' });
    });

    it("pulls current origin delivery above a monotonic owner ack without keeping terminal custody", async () => {
        expect("pullWorkflowRunOriginDelivery" in workflowRunService).toBe(true);
        const seeded = await seed();
        const stranger = await seed();
        const runId = randomUUID();
        await admitWorkflowRun({ ...seeded, runId, origin: { kind: "direct", originSessionId: seeded.sessionId },
            acceptedEnvelope: await acceptedEnvelope({ ...seeded, runId, originSessionId: seeded.sessionId }),
            resultDelivery: { kind: "originating_session" } });
        const request = { accountId: seeded.accountId, originSessionId: seeded.sessionId, pageByteLimit: EXTERNAL_ACTION_RESPONSE_MAX_SERIALIZED_BYTES };
        await db.automationRun.update({ where: { id: runId }, data: { state: "running", revision: 4 } });
        expect((await workflowRunService.pullWorkflowRunOriginDelivery(request)).runs).toMatchObject([
            { run: { id: runId, state: "running", revision: 4, attentionRequired: false } },
        ]);
        await db.automationRun.update({ where: { id: runId }, data: {
            state: "succeeded", workflowCustodyState: "settled", revision: 5,
            resultEnvelope: finalResultEnvelope(seeded.accountId, runId),
        } });
        const page = await workflowRunService.pullWorkflowRunOriginDelivery(request);
        expect(page.runs).toHaveLength(1);
        expect(page.runs[0]).toMatchObject({ run: { id: runId, revision: 5, originDeliveryAckRevision: 0, workflowCustodyState: "settled" } });
        await expect(workflowRunService.ackWorkflowRunOriginDelivery({ accountId: stranger.accountId, runId, revision: 5 })).rejects.toMatchObject({ code: "run_not_found" });
        await expect(workflowRunService.ackWorkflowRunOriginDelivery({ accountId: seeded.accountId, runId, revision: 6 })).rejects.toMatchObject({ code: "invalid_input" });
        await workflowRunService.ackWorkflowRunOriginDelivery({ accountId: seeded.accountId, runId, revision: 5 });
        await workflowRunService.ackWorkflowRunOriginDelivery({ accountId: seeded.accountId, runId, revision: 3 });
        await workflowRunService.ackWorkflowRunOriginDelivery({ accountId: seeded.accountId, runId, revision: 5 });
        expect((await db.automationRun.findUniqueOrThrow({ where: { id: runId } })).originDeliveryAckRevision).toBe(5);
        expect((await workflowRunService.pullWorkflowRunOriginDelivery(request)).runs).toEqual([]);
        await expect(deleteWorkflowRun({ accountId: seeded.accountId, runId, expectedRevision: 5 })).resolves.toMatchObject({ deleted: true });
    });

    it("validates and projects an origin delivery page after its coherent snapshot closes", async () => {
        const seeded = await seed();
        const runId = randomUUID();
        await admitWorkflowRun({ ...seeded, runId, origin: { kind: "direct", originSessionId: seeded.sessionId },
            acceptedEnvelope: await acceptedEnvelope({ ...seeded, runId, originSessionId: seeded.sessionId }),
            resultDelivery: { kind: "originating_session" } });
        await db.automationRun.update({ where: { id: runId }, data: { state: "running", revision: 1 } });
        const originalTransaction = db.$transaction;
        let legacyWritePoolTransactions = 0;
        db.$transaction = new Proxy(originalTransaction, {
            apply(target, thisArg, args) {
                legacyWritePoolTransactions += 1;
                return Reflect.apply(target, thisArg, args);
            },
        });
        try {
            await expect(workflowRunService.pullWorkflowRunOriginDelivery({
                accountId: seeded.accountId,
                originSessionId: seeded.sessionId,
                pageByteLimit: EXTERNAL_ACTION_RESPONSE_MAX_SERIALIZED_BYTES,
            })).resolves.toMatchObject({ runs: [{ run: { id: runId, state: "running", revision: 1 } }] });
            expect(legacyWritePoolTransactions).toBe(0);
        } finally {
            db.$transaction = originalTransaction;
        }
    });

    it("pulls delivery-off admitting origin rows under closed control with scoped Run pagination", async () => {
        expect("pullWorkflowRunOriginDelivery" in workflowRunService).toBe(true);
        const seeded = await seed();
        const runIds = [randomUUID(), randomUUID()];
        for (const runId of runIds) {
            await admitWorkflowRun({ ...seeded, runId, origin: { kind: "direct", originSessionId: seeded.sessionId },
                acceptedEnvelope: await acceptedEnvelope({ ...seeded, runId, originSessionId: seeded.sessionId }) });
            const id = randomUUID();
            await db.workflowRunInvocation.create({ data: { id, runId, sequence: 1n, parentRecordId: null, memberOrdinal: 0n,
                lifecycle: "admitting", contentEnvelope: progressEnvelope({ ...seeded, runId, id, sequence: 1n, parentRecordId: null, memberOrdinal: 0n }) } });
            await db.automationRun.update({ where: { id: runId }, data: { state: "pause_requested" } });
        }
        const request = { accountId: seeded.accountId, originSessionId: seeded.sessionId, limit: 1, pageByteLimit: EXTERNAL_ACTION_RESPONSE_MAX_SERIALIZED_BYTES };
        const first = await workflowRunService.pullWorkflowRunOriginDelivery(request);
        expect(first.runs).toHaveLength(1);
        expect(first.runs[0]).toMatchObject({ run: { state: "pause_requested", originDeliveryAckRevision: null }, invocations: [], hasOriginInputCandidates: true });
        const candidates = await listWorkflowRunInvocations({ accountId: seeded.accountId, runId: first.runs[0]!.run.id,
            lifecycles: ["admitting", "cancel_requested"], progressEnvelopes: true, pageByteLimit: request.pageByteLimit });
        expect(candidates.invocations).toMatchObject([{ lifecycle: "admitting" }]);
        expect(first.nextCursor).toBeTypeOf("string");
        const second = await workflowRunService.pullWorkflowRunOriginDelivery({ ...request, cursor: first.nextCursor! });
        expect(new Set([...first.runs, ...second.runs].map((item) => item.run.id))).toEqual(new Set(runIds));
        expect(second.nextCursor).toBeNull();
        await expect(workflowRunService.pullWorkflowRunOriginDelivery({ ...request, originSessionId: randomUUID(), cursor: first.nextCursor! })).rejects.toMatchObject({ code: "invalid_input" });
        await expect(workflowRunService.pullWorkflowRunOriginDelivery({ ...request, originSessionId: randomUUID() })).rejects.toMatchObject({ code: "run_not_found" });
    });

    it("stops querying origin Runs when the response fills and resumes at the next undisclosed Run", async () => {
        const seeded = await seed();
        const originSessionId = seeded.sessionId;
        const snapshot = await acceptedSnapshotFixture({ ...seeded, originSessionId, deliver: true });
        const ids = Array.from({ length: 130 }, () => randomUUID());
        const now = Date.now();
        await db.automationRun.createMany({ data: ids.map((id, index) => {
            const at = new Date(now - index);
            return {
                id, accountId: seeded.accountId, originSessionId, originKind: "direct", causeKind: null, state: "queued",
                workflowCustodyState: "pending", originDeliveryAckRevision: 0, revision: 1,
                scheduledAt: at, dueAt: at, createdAt: at,
                workflowAcceptedSnapshotEnvelope: serializeWorkflowStoredContentEnvelopeV1(sealWorkflowAcceptedSnapshotStoredEnvelopeV1({
                    mode: "plain", binding: { v: 1, purpose: "accepted_snapshot", accountId: seeded.accountId, runId: id },
                    acceptedSnapshot: snapshot,
                })),
            };
        }) });
        await db.automationRunAssignment.createMany({ data: ids.map(runId => ({ runId, machineId: seeded.machineId, priority: 0 })) });
        const request = { accountId: seeded.accountId, originSessionId, pageByteLimit: EXTERNAL_ACTION_RESPONSE_MAX_SERIALIZED_BYTES };
        const sample = await workflowRunService.pullWorkflowRunOriginDelivery({ ...request, limit: 1 });
        const pageByteLimit = measureExternalActionResultResponseEnvelopeUtf8BytesV1(sample);
        const findMany: string[] = [];
        const stopObserving = observeSqliteRequests({
            before: ({ model, action }) => {
                if (model === "AutomationRun" && action === "findMany") findMany.push(action);
            },
        });
        const first = await workflowRunService.pullWorkflowRunOriginDelivery({ ...request, pageByteLimit })
            .finally(stopObserving);
        expect(first.runs.map(({ run }) => run.id)).toEqual(ids.slice(0, 1));
        expect(first.nextCursor).toBeTypeOf("string");
        expect(findMany).toHaveLength(1);
        const next = await workflowRunService.pullWorkflowRunOriginDelivery({ ...request, cursor: first.nextCursor! });
        expect(next.runs.map(({ run }) => run.id)).toEqual(ids.slice(1));
        expect(next.nextCursor).toBeNull();
    });

    it.each([false, true])("delivers the first attention hold from revision zero and re-entry after ack (origin offline: %s)", async (offline) => {
        const seeded = await seedPendingAdmission();
        // Exercise the zero ack boundary independently of unrelated allocation revisions.
        await db.automationRun.update({ where: { id: seeded.runId }, data: {
            revision: 0, originSessionId: seeded.sessionId, originDeliveryAckRevision: 0,
            workflowAcceptedSnapshotEnvelope: await acceptedEnvelope({ ...seeded, originSessionId: seeded.sessionId, deliver: true }),
        } });
        const request = { accountId: seeded.accountId, originSessionId: seeded.sessionId,
            pageByteLimit: EXTERNAL_ACTION_RESPONSE_MAX_SERIALIZED_BYTES };
        expect((await workflowRunService.pullWorkflowRunOriginDelivery(request)).runs).toEqual([]);
        await commitWorkflowInvocationFact({ ...seeded.fact, lifecycle: "running" });
        expect((await getWorkflowRun(seeded)).run.revision).toBe(0);
        const { app, headers } = await createReviewStorageApp(seeded.accountId);
        const signal = new AbortController().signal;
        const { createSessionFollowWakeSignal, publishSessionFollowWakeInvalidation } = await import(
            "../../../../cli/src/agent/runtime/session/follow/sessionFollowWakeSignal"
        );
        const followWake = createSessionFollowWakeSignal(() => seeded.sessionId);
        const originOptions = {
            accountId: seeded.accountId, originSessionId: seeded.sessionId, machineId: seeded.machineId,
            deliveryWake: followWake.workflowOrigin,
            resolveEncryption: async (): Promise<ValidatedAutomationAccountEncryptionV1> => {
                const witness = await accountCurrentness(seeded.accountId);
                if (witness.mode !== "plain" || witness.contentKeyFingerprint !== null) throw new Error("expected plain fixture Account");
                return { kind: "available", witness: { ...witness, mode: "plain", contentKeyFingerprint: null } };
            },
            readDispatchFact: async () => "not_dispatched", onDispatchedInput: () => undefined,
            // Only the HTTP transport is substituted; authenticated routes, row storage,
            // shared attention, Run-key resolution, codecs and the origin port are real.
            storage: { execute: async (operation: Readonly<Record<string, unknown>>) => {
                const response = await app.inject({ method: "POST", url: "/v3/automations/runs/workflow-storage", headers, payload: operation });
                expect(response.statusCode, response.body).toBe(200);
                return response.json();
            } }, onError: (error: unknown) => { throw error; },
        };
        type PreparedUpdate = Readonly<{
            localId: string;
            update: WorkerUpdateV1;
            recheckAdmission: (signal: AbortSignal) => Promise<boolean>;
            acknowledgeAccepted: () => void;
        }>;
        // Load real CLI source through Vitest's nearest-project alias resolver,
        // not the Server compiler's rootDir/aliases. This test-only projection
        // describes the exercised host boundary; no internal logic is mocked.
        const { createWorkflowOriginContextInputPort } = await vi.importActual<{
            createWorkflowOriginContextInputPort: (options: typeof originOptions) => {
                prepareWorkerUpdates: (input: Readonly<{ signal: AbortSignal; maxUtf8Bytes: number }>) => Promise<readonly PreparedUpdate[]>;
                take: (signal: AbortSignal) => Promise<(PreparedUpdate & { kind: "worker_update" }) | { kind: "workflow_step" } | null>;
            };
        }>("../../../../cli/src/agent/runtime/session/contextOnly/workflowOriginInput");
        const connectOrigin = () => createWorkflowOriginContextInputPort(originOptions);
        try {
            const onlineOrigin = offline ? null : connectOrigin();
            if (onlineOrigin) expect(await onlineOrigin.prepareWorkerUpdates!({ signal, maxUtf8Bytes: 65536 })).toEqual([]);
            await commitWorkflowInvocationFact({ ...seeded.fact, expectedLifecycle: "running", lifecycle: "waiting_for_review" });
            expect((await workflowRunService.pullWorkflowRunOriginDelivery(request)).runs).toMatchObject([
                { run: { id: seeded.runId, revision: 1, originDeliveryAckRevision: 0, attentionRequired: true } },
            ]);
            // Deliver the Session invalidation at the transport boundary. An offline
            // origin connects after the hold is durable and reads it on first pull.
            publishSessionFollowWakeInvalidation(seeded.sessionId);
            let origin = onlineOrigin ?? connectOrigin();
            const first = await origin.prepareWorkerUpdates!({ signal, maxUtf8Bytes: 65536 });
            expect(first).toHaveLength(1);
            expect(first[0]!.update).toMatchObject({ transcriptPointer: { kind: "workflow_run", runId: seeded.runId }, wake: "needs_you" });
            // Follow's default Important policy wakes for a pending decision;
            // preparing it does not acknowledge provider acceptance.
            expect(await origin.take(signal)).toMatchObject({ kind: "worker_update", localId: first[0]!.localId,
                update: first[0]!.update });
            expect(await first[0]!.recheckAdmission(signal)).toBe(true);
            expect((await getWorkflowRun(seeded)).run.originDeliveryAckRevision).toBe(0);
            first[0]!.acknowledgeAccepted();
            expect(await origin.prepareWorkerUpdates!({ signal, maxUtf8Bytes: 65536 })).toEqual([]);
            expect((await getWorkflowRun(seeded)).run.originDeliveryAckRevision).toBe(1);
            if (offline) origin = connectOrigin();
            expect(await origin.prepareWorkerUpdates!({ signal, maxUtf8Bytes: 65536 })).toEqual([]);

            // Publishing another fact inside the same hold is not a second event.
            await commitWorkflowInvocationFact({ ...seeded.fact, expectedLifecycle: "waiting_for_review", lifecycle: "waiting_for_review",
                contentEnvelope: progressEnvelope({ ...seeded, id: seeded.invocationId, sequence: 1n,
                    parentRecordId: seeded.rootId, memberOrdinal: 0n, result: "updated held result" }) });
            expect((await getWorkflowRun(seeded)).run.revision).toBe(1);
            await commitWorkflowInvocationFact({ ...seeded.fact, expectedLifecycle: "waiting_for_review", lifecycle: "running" });
            expect((await getWorkflowRun(seeded)).run.revision).toBe(2);
            expect(await origin.prepareWorkerUpdates!({ signal, maxUtf8Bytes: 65536 })).toEqual([]);
            await commitWorkflowInvocationFact({ ...seeded.fact, expectedLifecycle: "running", lifecycle: "waiting_for_approval" });
            publishSessionFollowWakeInvalidation(seeded.sessionId);
            const second = await origin.prepareWorkerUpdates!({ signal, maxUtf8Bytes: 65536 });
            expect(second).toHaveLength(1);
            expect(await second[0]!.recheckAdmission(signal)).toBe(true);
            expect((await getWorkflowRun(seeded)).run.revision).toBe(3);
            second[0]!.acknowledgeAccepted();
            expect(await origin.prepareWorkerUpdates!({ signal, maxUtf8Bytes: 65536 })).toEqual([]);
            if (offline) origin = connectOrigin();
            expect(await origin.prepareWorkerUpdates!({ signal, maxUtf8Bytes: 65536 })).toEqual([]);
            await expect(workflowRunService.ackWorkflowRunOriginDelivery({ accountId: seeded.accountId, runId: seeded.runId, revision: 1 }))
                .resolves.toEqual({ acknowledgedRevision: 3 });
            await commitWorkflowInvocationFact({ ...seeded.fact, expectedLifecycle: "waiting_for_approval", lifecycle: "completed" });
            expect(await second[0]!.recheckAdmission(signal)).toBe(false);
            const terminalResult = serializeWorkflowStoredContentEnvelopeV1(sealWorkflowFinalResultStoredEnvelopeV1({
                mode: "plain", binding: { v: 1, purpose: "final_result", accountId: seeded.accountId, runId: seeded.runId },
                finalResult: { kind: "happier.workflow-final-result.v1", result: { kind: "text", value: "done" },
                    producerInvocation: { recordId: seeded.invocationId } },
            }));
            await transitionWorkflowRun({ ...seeded, parentAttempt: 1, expectedRevision: 4, state: "succeeded", custodyState: "settled",
                checkpointEnvelope: checkpointEnvelope(seeded.accountId, seeded.runId, seeded.rootId, 2n), resultEnvelope: terminalResult,
                invocationTransitions: [{ id: seeded.rootId, expectedLifecycle: "pending", lifecycle: "completed" }] });
            publishSessionFollowWakeInvalidation(seeded.sessionId);
            if (offline) origin = connectOrigin();
            // Finished is quiet under Important: retain its result for context
            // without starting another origin turn.
            expect(await origin.take(signal)).toBeNull();
            const terminalUpdates = await origin.prepareWorkerUpdates({ signal, maxUtf8Bytes: 65536 });
            expect(terminalUpdates).toHaveLength(1);
            const terminal = terminalUpdates[0]!;
            expect(terminal.update).toMatchObject({ wake: "finished", result: "done" });
            expect(await terminal.recheckAdmission(signal)).toBe(true);
            terminal.acknowledgeAccepted();
            expect(await origin.take(signal)).toBeNull();
            expect((await getWorkflowRun(seeded)).run).toMatchObject({ revision: 5, originDeliveryAckRevision: 5, workflowCustodyState: "settled" });
        } finally {
            followWake.dispose();
            await app.close();
        }
    });

    it.each(["no_origin", "delivery_off", "delivery_on"] as const)("advances attention revision only when aggregate membership changes (%s)", async (delivery) => {
        const seeded = await seedPendingAdmission();
        await db.automationRun.update({ where: { id: seeded.runId }, data: {
            ...(delivery === "no_origin" ? {} : { originSessionId: seeded.sessionId }),
            originDeliveryAckRevision: delivery === "delivery_on" ? 0 : null,
        } });
        const siblingId = randomUUID();
        const siblingEnvelope = progressEnvelope({ ...seeded, id: siblingId, sequence: 2n, parentRecordId: seeded.rootId, memberOrdinal: 1n });
        await admitWorkflowInvocationsWithClaim({ ...seeded, expectedRevision: 2,
            checkpointEnvelope: checkpointEnvelope(seeded.accountId, seeded.runId, seeded.rootId, 3n),
            invocations: [{ id: siblingId, sequence: 2n, parentRecordId: seeded.rootId, memberOrdinal: 1n, contentEnvelope: siblingEnvelope }] });
        await expect(commitWorkflowInvocationFact({ ...seeded.fact, lifecycle: "waiting_for_review" }))
            .resolves.toMatchObject({ parentRevision: 4 });
        expect((await getWorkflowRun(seeded)).run.revision).toBe(4);
        await expect(commitWorkflowInvocationFact({ ...seeded.fact, invocationId: siblingId, contentEnvelope: siblingEnvelope, lifecycle: "waiting_for_approval" }))
            .resolves.toMatchObject({ parentRevision: 4 });
        expect((await getWorkflowRun(seeded)).run.revision).toBe(4);
        await commitWorkflowInvocationFact({ ...seeded.fact, expectedLifecycle: "waiting_for_review", lifecycle: "completed" });
        expect((await getWorkflowRun(seeded)).run.revision).toBe(4);
        await expect(commitWorkflowInvocationFact({ ...seeded.fact, invocationId: siblingId, contentEnvelope: siblingEnvelope,
            expectedLifecycle: "waiting_for_approval", lifecycle: "completed" }))
            .resolves.toMatchObject({ parentRevision: 5 });
        expect((await getWorkflowRun(seeded)).run.revision).toBe(5);
    });

    it.each([true, false])("retains Automation scope in strict Run lists after scope editing and definition deletion (session scoped: %s)", async (scoped) => {
        const seeded = await seed();
        const automation = await createAutomation({ accountId: seeded.accountId, input: { automationId: randomUUID(), name: "Retained trigger", enabled: true,
            scopeSessionId: scoped ? seeded.sessionId : null,
            executionRecipe: createAutomationWorkflowRecipeFixture({ templateVersion: 1, directory: "/repo", prompt: "Work" }),
            assignments: [{ machineId: seeded.machineId, enabled: true, priority: 0 }], triggers: [] } });
        const trigger = await db.automationTrigger.create({ data: { automationId: automation.id,
            kind: "sessionLifecycle", enabled: true, revision: 1,
            ...await createAutomationSessionLifecycleFixtureFields({ automationId: automation.id, kind: "sessionLifecycle", sourceSessionId: seeded.sessionId,
                events: ["parentTurnCompleted"], policy: { kind: "everyMatch" } }) } });
        const cause = AutomationRunCauseSchema.parse({ kind: "trigger", triggerKind: "sessionLifecycle",
            triggerId: trigger.id, triggerRevision: 1, occurrenceKey: "A".repeat(43), occurredAt: Date.now(),
            evidence: { event: "parentTurnCompleted", sourceSessionId: seeded.sessionId, sourceTurnId: "retained-turn", policy: { kind: "everyMatch" } } });
        const admit = (manual: boolean) => inTx(tx => admitAutomationRunTx({ tx, accountId: seeded.accountId,
            automationId: automation.id, now: new Date(), cause: manual ? { kind: "manual", invokedAt: Date.now() } : cause,
            }));
        const triggered = await admit(false);
        const manual = await admit(true);
        if (triggered.kind !== "admitted" || manual.kind !== "admitted") throw new Error("Expected real Automation admission");
        await updateAutomation({ accountId: seeded.accountId, automationId: automation.id,
            input: { scopeSessionId: scoped ? null : seeded.sessionId } });
        // Rejoining the accepted occurrence must not refresh its provenance from the edited definition.
        expect(await admit(false)).toMatchObject({ kind: "rejoined", run: { id: triggered.run.id } });
        await deleteAutomation({ accountId: seeded.accountId, automationId: automation.id });
        const { app, headers } = await createReviewStorageApp(seeded.accountId);
        try {
            const response = await app.inject({ method: "POST", url: "/v3/automations/runs/workflow-storage", headers,
                payload: { operation: "list", request: {}, pageByteLimit: EXTERNAL_ACTION_RESPONSE_MAX_SERIALIZED_BYTES } });
            expect(response.statusCode, response.body).toBe(200);
            const runs = response.json<{ runs: unknown[] }>().runs.map(run => WorkflowRunSummaryV1Schema.parse(run));
            for (const admitted of [triggered, manual]) {
                expect(runs.find(run => run.id === admitted.run.id)).toMatchObject({
                    automationScopeSessionId: scoped ? seeded.sessionId : null,
                    origin: { kind: "automation", cause: { kind: admitted === manual ? "manual" : "trigger" } },
                });
            }
        } finally { await app.close(); }
    });

    it("leaves uncaptured historical Automation scope unavailable rather than inferring it from the definition or origin", async () => {
        const seeded = await seed();
        const automation = await db.automation.create({ data: { accountId: seeded.accountId, name: "Historical trigger",
            scopeSessionId: seeded.sessionId, templateCiphertext: JSON.stringify({ t: "plain", v: {} }) } });
        const runId = randomUUID();
        await admitWorkflowRun({ ...seeded, runId, origin: { kind: "direct", originSessionId: seeded.sessionId },
            acceptedEnvelope: await acceptedEnvelope({ ...seeded, runId, originSessionId: seeded.sessionId }) });
        await db.automationRun.update({ where: { id: runId }, data: { originKind: "automation", automationId: automation.id,
            ...encodeAutomationRunCause(AutomationRunCauseSchema.parse({ kind: "trigger", triggerKind: "sessionLifecycle",
                triggerId: "retired-trigger", triggerRevision: 1, occurrenceKey: "A".repeat(43), occurredAt: Date.now(),
                evidence: { event: "parentTurnCompleted", sourceSessionId: seeded.sessionId, sourceTurnId: "retained-turn", policy: { kind: "everyMatch" } },
            })) } });
        const { app, headers } = await createReviewStorageApp(seeded.accountId);
        try {
            const response = await app.inject({ method: "POST", url: "/v3/automations/runs/workflow-storage", headers,
                payload: { operation: "list", request: { originSessionId: seeded.sessionId }, pageByteLimit: EXTERNAL_ACTION_RESPONSE_MAX_SERIALIZED_BYTES } });
            expect(response.statusCode, response.body).toBe(200);
            const run = response.json<{ runs: unknown[] }>().runs.map(value => WorkflowRunSummaryV1Schema.parse(value)).find(value => value.id === runId);
            expect(run).toBeDefined();
            expect(run).not.toHaveProperty("automationScopeSessionId");
        } finally { await app.close(); }
    });

    it.each([true, false])("binds accepted lifecycle snapshots to the admitted source independently of habit lifetime (session scoped: %s)", async (scoped) => {
        const seeded = await seed();
        const source = await db.session.create({ data: { id: randomUUID(), tag: randomUUID(), accountId: seeded.accountId,
            metadata: "{}", encryptionMode: "plain" }, select: { id: true } });
        await db.sessionTurn.create({ data: { sessionId: source.id, turnId: "observed-turn", status: "completed",
            startedAt: BigInt(Date.now()), updatedAt: BigInt(Date.now()), workDepth: 0 } });
        const automation = await createAutomation({ accountId: seeded.accountId, input: { automationId: randomUUID(), name: "Observed lifecycle", enabled: true,
            scopeSessionId: scoped ? seeded.sessionId : null,
            executionRecipe: createAutomationWorkflowRecipeFixture({ templateVersion: 1, directory: "/repo", prompt: "Work" }),
            assignments: [{ machineId: seeded.machineId, enabled: true, priority: 0 }], triggers: [] } });
        const trigger = await db.automationTrigger.create({ data: { automationId: automation.id,
            kind: "sessionLifecycle", enabled: true, revision: 1,
            ...await createAutomationSessionLifecycleFixtureFields({ automationId: automation.id, kind: "sessionLifecycle", sourceSessionId: source.id,
                events: ["parentTurnCompleted"], policy: { kind: "everyMatch" } }) } });
        const cause = AutomationRunCauseSchema.parse({ kind: "trigger", triggerKind: "sessionLifecycle",
            triggerId: trigger.id, triggerRevision: 1, occurrenceKey: "A".repeat(43), occurredAt: Date.now(),
            evidence: { event: "parentTurnCompleted", sourceSessionId: source.id, sourceTurnId: "observed-turn", policy: { kind: "everyMatch" } } });
        const admitted = await inTx(tx => admitAutomationRunTx({ tx, accountId: seeded.accountId,
            automationId: automation.id, now: new Date(), cause, }));
        if (admitted.kind !== "admitted") throw new Error("Expected real lifecycle admission");
        const runId = admitted.run.id;
        const claimed = await claimAutomationRun({ accountId: seeded.accountId, machineId: seeded.machineId,
            leaseDurationMs: 30_000, recipeFeaturePolicy: { workflowsEnabled: true } });
        if (!claimed.run || claimed.run.id !== runId) throw new Error("Expected the admitted lifecycle claim");
        const request = { accountId: seeded.accountId, runId, automationId: automation.id, machineId: seeded.machineId,
            expectedAttempt: claimed.run.attempt, expectedRevision: claimed.run.revision, accountCurrentness: await accountCurrentness(seeded.accountId),
            definitionEnvelope: claimed.run.executionInputEnvelope,
            acceptedEnvelope: await acceptedEnvelope({ ...seeded, runId, automationId: automation.id, originSessionId: source.id, deliver: true }),
            originSessionId: source.id, resultDelivery: { kind: "originating_session" as const } };
        // A valid Session owned by this Account is still not the admitted occurrence source.
        for (const originSessionId of [seeded.sessionId, undefined]) {
            await expect(resolveAutomationWorkflowAcceptedSnapshotOwner({ ...request, originSessionId }))
                .rejects.toMatchObject({ code: "currentness_conflict" });
        }
        const created = await resolveAutomationWorkflowAcceptedSnapshotOwner(request);
        expect(created).toMatchObject({
            disposition: "created", run: { automationScopeSessionId: scoped ? seeded.sessionId : null,
                originDeliveryAckRevision: 0, origin: { kind: "automation", originSessionId: source.id, cause } },
        });
        // The worker opens the Run from this committed key projection instead of reading it back.
        expect(created).toMatchObject({ keyCensus: { runId, ownerAccountId: seeded.accountId } });
        // Same projection as a read-back; only the Account change counter, which
        // is not content identity, advances with this resolution's publication.
        const readBack = (await getWorkflowRun({ accountId: seeded.accountId, runId })).keyCensus;
        expect((created as { keyCensus?: unknown }).keyCensus).toEqual({ ...readBack,
            ownerAccountCurrentness: { ...readBack.ownerAccountCurrentness, version: expect.any(Number) } });
        await db.automation.update({ where: { id: automation.id }, data: { scopeSessionId: source.id } });
        await expect(resolveAutomationWorkflowAcceptedSnapshotOwner(request)).resolves.toMatchObject({
            disposition: "existing", run: { origin: { originSessionId: source.id } },
        });
    });

    it.each([true, false])("freezes the scoped Automation origin and explicit delivery request at accepted-snapshot resolution (delivery: %s)", async (deliver) => {
        const seeded = await seed();
        const automation = await createAutomation({ accountId: seeded.accountId, input: { automationId: randomUUID(), name: "Scoped workflow", enabled: true,
            scopeSessionId: seeded.sessionId,
            executionRecipe: createAutomationWorkflowRecipeFixture({ templateVersion: 1, directory: "/repo", prompt: "Work" }),
            assignments: [{ machineId: seeded.machineId, enabled: true, priority: 0 }], triggers: [] } });
        const admitted = await inTx(tx => admitAutomationRunTx({ tx, accountId: seeded.accountId,
            automationId: automation.id, now: new Date(), cause: { kind: "manual", invokedAt: Date.now() },
            }));
        if (admitted.kind !== "admitted") throw new Error("Expected real Automation admission");
        const runId = admitted.run.id;
        const claimed = await claimAutomationRun({ accountId: seeded.accountId, machineId: seeded.machineId,
            leaseDurationMs: 30_000, recipeFeaturePolicy: { workflowsEnabled: true } });
        if (!claimed.run || claimed.run.id !== runId) throw new Error("Expected the admitted Automation claim");
        const definitionEnvelope = claimed.run.executionInputEnvelope;
        const request = { accountId: seeded.accountId, runId, automationId: automation.id, machineId: seeded.machineId,
            expectedAttempt: claimed.run.attempt, expectedRevision: claimed.run.revision, accountCurrentness: await accountCurrentness(seeded.accountId),
            definitionEnvelope, acceptedEnvelope: await acceptedEnvelope({ ...seeded, runId, automationId: automation.id,
                originSessionId: seeded.sessionId, deliver }),
            originSessionId: seeded.sessionId, ...(deliver ? { resultDelivery: { kind: "originating_session" as const } } : {}) };
        await expect(resolveAutomationWorkflowAcceptedSnapshotOwner({ ...request, originSessionId: randomUUID() }))
            .rejects.toMatchObject({ code: "currentness_conflict" });
        await expect(resolveAutomationWorkflowAcceptedSnapshotOwner({ ...request, originSessionId: undefined }))
            .rejects.toMatchObject({ code: "currentness_conflict" });
        const { app, headers } = await createReviewStorageApp(seeded.accountId);
        const keyPair = tweetnacl.sign.keyPair();
        const installationId = await readMachineInstallationId(seeded.machineId);
        await db.machine.update({ where: { id: seeded.machineId }, data: { installationId,
            installationPublicKey: new Uint8Array(keyPair.publicKey) } });
        const path = "/v3/automations/runs/workflow-storage";
        const { accountId: _accountId, machineId, ...resolveInput } = request;
        const body = { operation: "accepted-snapshot.resolve", publisherMachineId: machineId, ...resolveInput };
        try {
            const response = await app.inject({ method: "POST", url: path, payload: body, headers: { ...headers,
                [PLUGIN_INSTALLATION_MANIFEST_PUBLISHER_HEADER_V1]: createSignedPluginInstallationPublisherHeader({
                    keyPair, machineId, installationId, path, body,
                }),
            } });
            expect(response.statusCode, response.body).toBe(200);
            expect(response.json()).toMatchObject({ run: { originDeliveryAckRevision: deliver ? 0 : null,
                origin: { kind: "automation", automationId: automation.id, originSessionId: seeded.sessionId,
                    cause: { kind: "manual" } } } });
        } finally {
            await app.close();
        }
        expect(await db.automationRun.findUniqueOrThrow({ where: { id: runId }, select: { originSessionId: true } })).toEqual({ originSessionId: seeded.sessionId });
        const stored = await db.automationRun.findUniqueOrThrow({ where: { id: runId }, select: automationRunWithAutomationSelect });
        expect(projectAutomationOriginRun(stored)).toMatchObject({ originKind: "automation", originSessionId: seeded.sessionId });
        expect(toAutomationV3WorkerClaimResponse({ run: stored, accountCurrentness: request.accountCurrentness })).toMatchObject({
            run: { automationId: automation.id, recipeKind: "workflow-v2", cause: { kind: "manual" } },
            automation: { id: automation.id },
        });
        if (deliver) await workflowRunService.ackWorkflowRunOriginDelivery({ accountId: seeded.accountId, runId, revision: 1 });
        // Lost-response rejoin uses frozen facts, not a subsequently edited Automation scope.
        await db.automation.update({ where: { id: automation.id }, data: { scopeSessionId: null } });
        await expect(resolveAutomationWorkflowAcceptedSnapshotOwner(request)).resolves.toMatchObject({
            disposition: "existing", run: { originDeliveryAckRevision: deliver ? 1 : null },
        });
        await expect(resolveAutomationWorkflowAcceptedSnapshotOwner({ ...request, originSessionId: randomUUID() })).rejects.toMatchObject({ code: "currentness_conflict" });
        await expect(resolveAutomationWorkflowAcceptedSnapshotOwner({ ...request,
            resultDelivery: deliver ? undefined : { kind: "originating_session" } })).rejects.toMatchObject({ code: "currentness_conflict" });
    });

    async function seedPendingAdmission(withOrigin = false, nextBlockOrdinal?: number, hasCleanup = false) {
        const seeded = await seed();
        const runId = randomUUID();
        const rootId = randomUUID();
        const invocationId = randomUUID();
        const origin = { kind: "direct" as const, ...(withOrigin ? { originSessionId: seeded.sessionId } : {}) };
        await admitWorkflowRun({ ...seeded, runId, origin, acceptedEnvelope: await acceptedEnvelope({ ...seeded, runId,
            ...(hasCleanup ? { definition: { ...definition, blocks: [{ kind: "group", id: "cleanup-group", body: definition.blocks,
                always: [{ kind: "wait", id: "cleanup", document: { text: "Release temporary work", references: [], attachments: [] } }],
            }] } } : {}),
            ...(withOrigin ? { originSessionId: seeded.sessionId, deliver: true } : {}) }),
            ...(hasCleanup ? { hasCleanup: true } : {}),
            ...(withOrigin ? { resultDelivery: { kind: "originating_session" as const } } : {}) });
        await initializeWorkflowRunExecution({ accountId: seeded.accountId, runId, expectedRevision: 0,
            checkpointEnvelope: checkpointEnvelope(seeded.accountId, runId, rootId, 1n),
            rootInvocation: { id: rootId, contentEnvelope: progressEnvelope({ ...seeded, runId, id: rootId, sequence: 0n, parentRecordId: null, memberOrdinal: 0n }) } });
        const contentEnvelope = progressEnvelope({ ...seeded, runId, id: invocationId, sequence: 1n, parentRecordId: rootId, memberOrdinal: 0n });
        await admitWorkflowInvocationsWithClaim({ accountId: seeded.accountId, runId, expectedRevision: 1,
            checkpointEnvelope: checkpointEnvelope(seeded.accountId, runId, rootId, 2n, nextBlockOrdinal),
            invocations: [{ id: invocationId, sequence: 1n, parentRecordId: rootId, memberOrdinal: 0n, contentEnvelope }] });
        await db.automationRun.update({ where: { id: runId }, data: { state: "running" } });
        const fact = { accountId: seeded.accountId, runId, machineId: seeded.machineId, parentAttempt: 1,
            invocationId, invocationAttempt: 0n, expectedLifecycle: "pending" as const, lifecycle: "admitting" as const, contentEnvelope };
        return { ...seeded, runId, rootId, invocationId, fact };
    }

    it("commits and rejoins invocation input admission without parent Run writes", async () => {
        const seeded = await seedPendingAdmission();
        const before = await db.automationRun.findUniqueOrThrow({ where: { id: seeded.runId },
            select: { revision: true, updatedAt: true } });
        let parentWrites = 0;
        const stopObserving = observeSqliteRequests({ before(request) {
            if (request.model === "AutomationRun" && (request.action === "update" || request.action === "updateMany")) parentWrites += 1;
        } });
        try {
            const changed = await commitWorkflowInvocationFact(seeded.fact);
            expect(changed).toMatchObject({ lifecycle: "admitting", contentRevision: "1" });
            await expect(commitWorkflowInvocationFact({ ...seeded.fact, expectedLifecycle: "admitting" }))
                .resolves.toMatchObject({ lifecycle: "admitting", contentRevision: "1" });
            const visible = await getWorkflowRunInvocation({ accountId: seeded.accountId, runId: seeded.runId,
                invocationId: seeded.invocationId });
            expect(visible).toMatchObject({ invocation: { index: { lifecycle: "admitting", contentRevision: "1" },
                contentEnvelope: seeded.fact.contentEnvelope } });
            console.info("WORKFLOW_ROW_FACT_PARENT_UPDATES", parentWrites);
            expect(parentWrites).toBe(0);
            await expect(db.automationRun.findUniqueOrThrow({ where: { id: seeded.runId },
                select: { revision: true, updatedAt: true } })).resolves.toEqual(before);
        } finally { stopObserving(); }
    });

    it("publishes sealed destination rows with the exact root CAS and serves one materialized snapshot", async () => {
        const seeded = await seedPendingAdmission();
        const { accountId, runId, rootId, machineId } = seeded;
        const mode = "plain" as const;
        const binding = { v: 1 as const, purpose: "invocation_progress" as const, accountId, runId,
            recordId: rootId, sequence: "0", parentRecordId: null, memberOrdinal: "0", attempt: "0" };
        const first = { sourceKey: "$root", blockId: "first", sessionIds: [] };
        const second = { sourceKey: "$root", blockId: "second", sessionIds: [] };
        const third = { sourceKey: "$root", blockId: "third", sessionIds: [] };
        const initial = { kind: "happier.workflow-progress.v1" as const, invocationPath: { blockId: "$root" as const, scope: [] },
            blockKind: "root" as const, logicalInvocationRecordId: rootId, attempt: "0",
            stepProgress: { completed: 0, total: 3, destinations: [first, second, third] } };
        const write = async (request: ReturnType<typeof prepareWorkflowDestinationPublicationV1>, expectedContentRevision: bigint) =>
            await commitWorkflowInvocationFact({ accountId, runId, machineId, parentAttempt: 1,
                invocationId: rootId, invocationAttempt: 0n, expectedLifecycle: "pending", lifecycle: "pending",
                expectedContentRevision, destinationWrites: request.destinationWrites,
                contentEnvelope: serializeWorkflowStoredContentEnvelopeV1(sealWorkflowProgressStoredEnvelopeV1({
                    mode, binding, progress: request.progress,
                })),
            });
        const open = (raw: { contentEnvelope: string; destinationEnvelopes?: string[] } | null | undefined) =>
            openWorkflowProgressSnapshotV1({ mode, binding, envelope: parseWorkflowStoredContentEnvelopeV1(raw?.contentEnvelope),
                destinationEnvelopes: raw?.destinationEnvelopes });
        const prepared = prepareWorkflowDestinationPublicationV1({ mode, accountId, runId, progress: initial });
        let destinationWrites = 0;
        const stopObserving = observeSqliteRequests({ before(request) {
            if (request.model === "WorkflowRunDestination" && /^(upsert|delete|create|update)/.test(request.action)) destinationWrites++;
        } });
        try {
            await expect(write(prepared, 0n)).resolves.toMatchObject({ contentRevision: "1" });
            expect(destinationWrites).toBeLessThanOrEqual(2);
        } finally { stopObserving(); }
        const prior = open((await getWorkflowRun({ accountId, runId })).rootProgress);
        if (prior.kind !== "available") throw new Error(prior.kind);
        const observation = { recordId: seeded.invocationId, sequence: "1", attempt: "0", contentRevision: "1",
            lifecycle: "admitting" as const, blockKind: "step" as const };
        const updated = prepareWorkflowDestinationPublicationV1({ mode, accountId, runId, previous: prior.content,
            progress: { ...initial, stepProgress: { ...initial.stepProgress, destinations: [{ ...first, observation }, second, third] } } });
        expect(updated.destinationWrites).toHaveLength(1);
        await expect(write(updated, 0n)).rejects.toMatchObject({ code: "currentness_conflict" });
        expect(open((await getWorkflowRun({ accountId, runId })).rootProgress)).toEqual(prior);
        const duplicate = { ...updated, destinationWrites: [...updated.destinationWrites, ...updated.destinationWrites] };
        await expect(write(duplicate, 1n)).rejects.toMatchObject({ code: "invalid_input" });
        await expect(write(updated, 1n)).resolves.toMatchObject({ contentRevision: "2" });
        const exact = await getWorkflowRunInvocation({ accountId, runId, invocationId: rootId });
        const expected = open(exact.invocation);
        expect(expected).toMatchObject({ kind: "available", content: { stepProgress: { destinations: [{ ...first, observation }, second, third] } } });
        const list = await listWorkflowRuns({ accountId, runId, pageByteLimit: EXTERNAL_ACTION_RESPONSE_MAX_SERIALIZED_BYTES });
        expect(open(list.rootProgressByRunId[runId])).toEqual(expected);
        const control = await workflowRunService.getWorkflowRunControl({ accountId, runId, projection: "control" });
        expect(control.rootProgress).not.toHaveProperty("destinationEnvelopes");
    });

    it("serves UI workflow storage reads through authenticated HTTP and real SQLite", async () => {
        const seeded = await seedPendingAdmission();
        const { app, headers } = await createReviewStorageApp(seeded.accountId);
        const pageByteLimit = EXTERNAL_ACTION_RESPONSE_MAX_SERIALIZED_BYTES;
        const read = async (payload: Readonly<Record<string, unknown>>) => {
            const response = await app.inject({ method: "POST", url: "/v3/automations/runs/workflow-storage", headers, payload });
            expect(response.statusCode, response.body).toBe(200);
            return response.json();
        };
        try {
            const window = await read({ operation: "list", request: { limit: 20 }, pageByteLimit });
            expect(window.runs).toEqual([expect.objectContaining({ id: seeded.runId })]);
            expect(window.rootProgressByRunId[seeded.runId].index.id).toBe(seeded.rootId);
            const sourceArtifactId = randomUUID();
            await db.artifact.create({ data: { id: sourceArtifactId, accountId: seeded.accountId,
                header: new Uint8Array(), body: new Uint8Array(), dataEncryptionKey: new Uint8Array() } });
            await db.automationRun.update({ where: { id: seeded.runId }, data: { sourceArtifactId } });
            const missingSourceArtifactId = "00000000-0000-4000-8000-000000000000";
            for (const sourceArtifactIds of [[], [missingSourceArtifactId], [sourceArtifactId], [sourceArtifactId, missingSourceArtifactId]]) {
                const summaries = await read({ operation: "summaries", request: { sourceArtifactIds, recent: 8 }, pageByteLimit: 24_000_000 });
                expect(summaries).toEqual({ summaries: sourceArtifactIds.map(id => id === sourceArtifactId ? {
                    sourceArtifactId: id, lastRun: expect.objectContaining({ runId: seeded.runId, state: "running" }),
                    recent: [{ runId: seeded.runId, state: "running", workflowCustodyState: 'pending', attentionRequired: false,
                        failureUnseen: false, invocationAttentionRequired: false }], needsYouCount: 0, needsYouRunId: null,
                } : { sourceArtifactId: id, lastRun: null, recent: [], needsYouCount: 0, needsYouRunId: null }),
                    remainingSourceArtifactIds: [] });
            }
            const sourceIds = [sourceArtifactId, missingSourceArtifactId];
            const sourcePage = await read({ operation: "summaries", request: { sourceArtifactIds: sourceIds, recent: 8 }, pageByteLimit });
            const sourcePrefix = { summaries: sourcePage.summaries.slice(0, 1), remainingSourceArtifactIds: sourceIds.slice(1) };
            const boundedSource = await read({ operation: "summaries", request: { sourceArtifactIds: sourceIds, recent: 8 },
                pageByteLimit: measureExternalActionResultResponseEnvelopeUtf8BytesV1(sourcePrefix) });
            expect(JSON.stringify(boundedSource)).toBe(JSON.stringify(sourcePrefix));
            const sourceRest = await read({ operation: "summaries", request: { sourceArtifactIds: boundedSource.remainingSourceArtifactIds, recent: 8 }, pageByteLimit });
            expect([...boundedSource.summaries, ...sourceRest.summaries]).toEqual(sourcePage.summaries);
            const snapshot = await read({ operation: "get", runId: seeded.runId });
            expect(snapshot.acceptedEnvelope).toBeTypeOf("string");
            expect(snapshot.keyCensus.ownerAccountId).toBe(seeded.accountId);
            const progress = await read({ operation: "invocations.list", runId: seeded.runId, progressEnvelopes: true, pageByteLimit });
            expect(progress.invocations).toEqual(expect.arrayContaining([expect.objectContaining({ id: seeded.invocationId })]));
            expect(progress.progressEnvelopesByInvocationId[seeded.invocationId]).toBe(seeded.fact.contentEnvelope);
            const exact = await read({ operation: "invocations.get", runId: seeded.runId, invocationId: seeded.invocationId });
            expect(exact.invocation.index).toMatchObject({ id: seeded.invocationId, runId: seeded.runId, contentRevision: "0" });
            expect(exact.invocation.contentEnvelope).toBe(seeded.fact.contentEnvelope);
        } finally {
            await db.artifact.deleteMany({ where: { accountId: seeded.accountId } });
            await app.close();
        }
    });

    it("serves byte-paged latest Automation statuses without opening private Workflow content", async () => {
        const seeded = await seedPendingAdmission();
        const automations = await Promise.all(["First", "Second", "Empty"].map(name => db.automation.create({
            data: { ...(name === "First" ? { id: `opaque-e\u0301-${randomUUID()}` } : {}),
                accountId: seeded.accountId, name, targetType: null, templateCiphertext: "{}" }, select: { id: true },
        })));
        const [first, second, empty] = automations;
        const createdAt = new Date("2026-10-21T00:00:00.000Z");
        const artifact = await db.artifact.create({ data: { id: randomUUID(), accountId: seeded.accountId,
            header: new Uint8Array(), body: new Uint8Array(), dataEncryptionKey: new Uint8Array() } });
        await db.automationRun.update({ where: { id: seeded.runId }, data: {
            originKind: "automation", automationId: first.id, causeKind: "manual", causeOccurredAt: createdAt, createdAt, startedAt: createdAt,
        } });
        const latestId = "ffffffff-ffff-4fff-bfff-ffffffffffff";
        const succeededId = randomUUID();
        await db.automationRun.createMany({ data: [
            { id: latestId, automationId: first.id, state: "failed", workflowCustodyState: "pending" },
            { id: succeededId, automationId: second.id, state: "succeeded", workflowCustodyState: "settled" },
        ].map(row => ({ ...row, accountId: seeded.accountId, originKind: "automation", causeKind: "manual",
            causeOccurredAt: createdAt, scheduledAt: createdAt, dueAt: createdAt, createdAt, startedAt: createdAt,
            sourceArtifactId: artifact.id,
            // Public status does not depend on opening even malformed/unavailable private content.
            workflowAcceptedSnapshotEnvelope: "unopened private content", workflowCheckpointEnvelope: "private checkpoint" })) });
        await db.automationRunAssignment.createMany({ data: [latestId, succeededId].map(runId => ({ runId, machineId: seeded.machineId, priority: 0 })) });
        const { app, headers } = await createReviewStorageApp(seeded.accountId);
        try {
            const requested = [second.id, first.id, empty.id, "foreign-or-absent"];
            const read = async (automationIds: string[], pageByteLimit = EXTERNAL_ACTION_RESPONSE_MAX_SERIALIZED_BYTES) => {
                const response = await app.inject({ method: "POST", url: "/v3/automations/runs/workflow-storage", headers,
                    payload: { operation: "summaries", request: { automationIds }, pageByteLimit } });
                expect(response.statusCode, response.body).toBe(200);
                const result = WorkflowRunSummariesResultV1Schema.parse(response.json());
                if (!("automationSummaries" in result)) throw new Error("Expected Automation status summaries");
                return result;
            };
            const result = await read(requested);
            expect(result).toEqual({ automationSummaries: [
                { automationId: second.id, lastRun: { id: succeededId, state: "succeeded", workflowCustodyState: "settled", attentionRequired: false, failureUnseen: false, invocationAttentionRequired: false, createdAt: createdAt.toISOString(), startedAt: createdAt.toISOString() } },
                { automationId: first.id, lastRun: { id: latestId, state: "failed", workflowCustodyState: "pending", attentionRequired: true, failureUnseen: true, invocationAttentionRequired: false, createdAt: createdAt.toISOString(), startedAt: createdAt.toISOString() } },
                { automationId: empty.id, lastRun: null }, { automationId: "foreign-or-absent", lastRun: null },
            ], remainingAutomationIds: [] });
            const fullResponse = await app.inject({ method: "POST", url: "/v3/automations/runs/workflow-storage", headers,
                payload: { operation: "list", request: {}, pageByteLimit: EXTERNAL_ACTION_RESPONSE_MAX_SERIALIZED_BYTES } });
            expect(fullResponse.statusCode, fullResponse.body).toBe(200);
            const full: Awaited<ReturnType<typeof listWorkflowRuns>> = fullResponse.json();
            for (const summary of result.automationSummaries) if (summary.lastRun) {
                // The latest-start projection adds its intrinsic start time;
                // the ordinary list's existing public summary is unchanged.
                const { startedAt: _startedAt, ...publicSummary } = summary.lastRun;
                expect(full.runs.find(run => run.id === summary.lastRun?.id)).toMatchObject(publicSummary);
            }
            console.info("PERF-S4-workflow-summary", JSON.stringify({ fullBytes: Buffer.byteLength(fullResponse.body),
                statusBytes: Buffer.byteLength(JSON.stringify(result)), fullRuns: full.runs.length, statusRows: result.automationSummaries.length }));
            const byteLimit = measureExternalActionResultResponseEnvelopeUtf8BytesV1({
                automationSummaries: result.automationSummaries.slice(0, 1), remainingAutomationIds: requested.slice(1),
            });
            const page = await read(requested, byteLimit);
            expect(page).toEqual({ automationSummaries: result.automationSummaries.slice(0, 1), remainingAutomationIds: requested.slice(1) });
            const rest = await read(page.remainingAutomationIds);
            expect([...page.automationSummaries, ...rest.automationSummaries]).toEqual(result.automationSummaries);
            for (const invalidRequest of [
                { automationIds: requested, recent: 1 },
                { automationIds: requested, sourceArtifactIds: [] },
            ]) {
                const malformed = await app.inject({ method: "POST", url: "/v3/automations/runs/workflow-storage", headers,
                    payload: { operation: "summaries", request: invalidRequest, pageByteLimit: byteLimit } });
                expect(malformed.statusCode).toBe(400);
            }
            const combinedFull = await app.inject({ method: "POST", url: "/v3/automations/runs/workflow-storage", headers,
                payload: { operation: "summaries", request: { sourceArtifactIds: [artifact.id], recent: 8, automationIds: requested },
                    pageByteLimit: EXTERNAL_ACTION_RESPONSE_MAX_SERIALIZED_BYTES } });
            expect(combinedFull.statusCode, combinedFull.body).toBe(200);
            const parsedCombined = WorkflowRunSummariesResultV1Schema.parse(combinedFull.json());
            if (!("summaries" in parsedCombined) || !("automationSummaries" in parsedCombined)) {
                throw new Error("Expected combined Workflow and Automation summaries");
            }
            expect(parsedCombined.remainingSourceArtifactIds).toEqual([]);
            expect(parsedCombined.remainingAutomationIds).toEqual([]);
            expect(parsedCombined.automationSummaries).toEqual(result.automationSummaries);
            expect(parsedCombined.summaries).toMatchObject([{
                sourceArtifactId: artifact.id,
                needsYouCount: 1,
                needsYouRunId: latestId,
                recent: expect.arrayContaining([expect.objectContaining({ runId: latestId }), expect.objectContaining({ runId: succeededId })]),
            }]);
            const combinedHalfLimit = measureExternalActionResultResponseEnvelopeUtf8BytesV1({
                summaries: parsedCombined.summaries,
                remainingSourceArtifactIds: [],
                automationSummaries: parsedCombined.automationSummaries.slice(0, 1),
                remainingAutomationIds: requested.slice(1),
            });
            const combinedPage = await app.inject({ method: "POST", url: "/v3/automations/runs/workflow-storage", headers,
                payload: { operation: "summaries", request: { sourceArtifactIds: [artifact.id], recent: 8, automationIds: requested },
                    pageByteLimit: combinedHalfLimit } });
            expect(combinedPage.statusCode, combinedPage.body).toBe(200);
            expect(combinedPage.json()).toEqual({
                summaries: parsedCombined.summaries,
                remainingSourceArtifactIds: [],
                automationSummaries: parsedCombined.automationSummaries.slice(0, 1),
                remainingAutomationIds: requested.slice(1),
            });
            const emptySourceCombined = await app.inject({ method: "POST", url: "/v3/automations/runs/workflow-storage", headers,
                payload: { operation: "summaries", request: { sourceArtifactIds: [], recent: 1, automationIds: requested.slice(0, 1) },
                    pageByteLimit: EXTERNAL_ACTION_RESPONSE_MAX_SERIALIZED_BYTES } });
            expect(emptySourceCombined.statusCode, emptySourceCombined.body).toBe(200);
            expect(emptySourceCombined.json()).toEqual({
                summaries: [],
                remainingSourceArtifactIds: [],
                automationSummaries: parsedCombined.automationSummaries.slice(0, 1),
                remainingAutomationIds: [],
            });
        } finally { await db.artifact.delete({ where: { id: artifact.id } }); await app.close(); }
    });

    it("reports a real SQLite storage failure as typed unavailability and recovers after storage returns", async () => {
        const seeded = await seedPendingAdmission();
        const { app, headers } = await createReviewStorageApp(seeded.accountId);
        // Fault only the disposable harness database. Renaming the table keeps all
        // fixture data and reproduces a missing storage relation at the real route.
        await db.$executeRawUnsafe('ALTER TABLE "WorkflowRunInvocation" RENAME TO "WorkflowRunInvocation_storage_fault"');
        try {
            const pageByteLimit = EXTERNAL_ACTION_RESPONSE_MAX_SERIALIZED_BYTES;
            for (const payload of [
                { operation: "list", request: {}, pageByteLimit },
                { operation: "invocations.list", runId: seeded.runId, progressEnvelopes: true, pageByteLimit },
                { operation: "invocations.get", runId: seeded.runId, invocationId: seeded.invocationId },
                { operation: "get", runId: seeded.runId },
            ]) {
                const response = await app.inject({ method: "POST", url: "/v3/automations/runs/workflow-storage", headers, payload });
                expect(response.statusCode, response.body).toBe(503);
                expect(response.json()).toEqual({ error: "storage_unavailable" });
            }
        } finally {
            await db.$executeRawUnsafe('ALTER TABLE "WorkflowRunInvocation_storage_fault" RENAME TO "WorkflowRunInvocation"');
            await app.close();
        }
        expect((await getWorkflowRun(seeded)).run.id).toBe(seeded.runId);
    });

    it("rejects stale same-lifecycle content without changing the parent revision", async () => {
        const seeded = await seedPendingAdmission();
        const original = await getWorkflowRunInvocation({ ...seeded, invocationId: seeded.invocationId });
        expect(original.invocation.index).toMatchObject({ contentRevision: "0" });
        const first = progressEnvelope({ ...seeded, id: seeded.invocationId, sequence: 1n,
            parentRecordId: seeded.rootId, memberOrdinal: 0n, reason: "prepared-current-fact" });
        await commitWorkflowInvocationFactOwner({ ...seeded.fact,
            accountCurrentness: await accountCurrentness(seeded.accountId),
            expectedContentRevision: 0n, lifecycle: "pending", contentEnvelope: first });
        await expect(commitWorkflowInvocationFactOwner({ ...seeded.fact,
            accountCurrentness: await accountCurrentness(seeded.accountId),
            expectedContentRevision: 0n, lifecycle: "pending" }))
            .rejects.toMatchObject({ code: "currentness_conflict" });
        const current = await getWorkflowRunInvocation({ ...seeded, invocationId: seeded.invocationId });
        expect(current.invocation).toMatchObject({ index: { contentRevision: "1" }, contentEnvelope: first });
        expect(current.invocation.parentRevision).toBe(original.invocation.parentRevision);
    });

    it("publishes a draft through ordinary authenticated Account storage without releasing the invocation", async () => {
        const seeded = await seedPendingAdmission();
        await commitWorkflowInvocationFact(seeded.fact);
        const entityId = `workflow-run:${seeded.runId}`;
        const changeWhere = { accountId: seeded.accountId, kind: "account", entityId };
        await inTx(tx => markAccountChanged(tx, changeWhere));
        const predecessor = await db.accountChange.findFirstOrThrow({ where: changeWhere });
        const { app, headers } = await createReviewStorageApp(seeded.accountId);
        try {
            const contentEnvelope = progressEnvelope({ ...seeded, id: seeded.invocationId, sequence: 1n,
                parentRecordId: seeded.rootId, memberOrdinal: 0n, result: "private draft" });
            const response = await app.inject({ method: "POST", url: "/v3/automations/runs/workflow-storage",
                headers, payload: {
                    operation: "invocations.publish_draft", runId: seeded.runId,
                    invocationId: seeded.invocationId, invocationAttempt: "0", expectedContentRevision: "1",
                    accountCurrentness: await accountCurrentness(seeded.accountId), contentEnvelope,
                } });
            expect(response.statusCode).toBe(200);
            expect(response.json()).toMatchObject({ invocation: { index: { lifecycle: "admitting", contentRevision: "2" }, contentEnvelope }, parentRevision: 2 });
            expect((await db.automationRun.findUniqueOrThrow({ where: { id: seeded.runId } })).revision).toBe(2);
            expect(await db.accountChange.findFirstOrThrow({ where: changeWhere })).toMatchObject({
                hint: { workflowRun: { summary: null, attentionChanged: false, previousCursor: predecessor.cursor } },
            });
            // A legacy point writer can replace a precise row on portable databases.
            await inTx(tx => markAccountChanged(tx, changeWhere));
            expect((await db.accountChange.findFirstOrThrow({ where: changeWhere })).hint).toBeNull();
        } finally {
            await app.close();
        }
    });

    it("publishes progress-only WorkflowRunChangeHint for non-attention running invocation admission while keeping attentionChanged for capacity waits", async () => {
        const seeded = await seedPendingAdmission();
        const entityId = `workflow-run:${seeded.runId}`;
        const changeWhere = { accountId: seeded.accountId, kind: "account", entityId };
        const beforeRunning = await db.accountChange.findFirstOrThrow({ where: changeWhere });
        const runningId = randomUUID();
        const runningEnvelope = progressEnvelope({ ...seeded, id: runningId, sequence: 2n, parentRecordId: seeded.rootId, memberOrdinal: 1n });
        await admitWorkflowInvocationsWithClaim({
            accountId: seeded.accountId,
            runId: seeded.runId,
            expectedRevision: 2,
            checkpointEnvelope: checkpointEnvelope(seeded.accountId, seeded.runId, seeded.rootId, 3n),
            invocations: [{ id: runningId, sequence: 2n, parentRecordId: seeded.rootId, memberOrdinal: 1n, lifecycle: "running", contentEnvelope: runningEnvelope }],
        });
        expect(await db.accountChange.findFirstOrThrow({ where: changeWhere })).toMatchObject({
            hint: { workflowRun: { summary: null, attentionChanged: false, previousCursor: beforeRunning.cursor } },
        });
        const beforeCapacity = await db.accountChange.findFirstOrThrow({ where: changeWhere });
        const capacityId = randomUUID();
        const capacityEnvelope = progressEnvelope({ ...seeded, id: capacityId, sequence: 3n, parentRecordId: seeded.rootId, memberOrdinal: 2n });
        await admitWorkflowInvocationsWithClaim({
            accountId: seeded.accountId,
            runId: seeded.runId,
            expectedRevision: 3,
            checkpointEnvelope: checkpointEnvelope(seeded.accountId, seeded.runId, seeded.rootId, 4n),
            invocations: [{ id: capacityId, sequence: 3n, parentRecordId: seeded.rootId, memberOrdinal: 2n, lifecycle: "waiting_for_capacity", contentEnvelope: capacityEnvelope }],
        });
        expect(await db.accountChange.findFirstOrThrow({ where: changeWhere })).toMatchObject({
            hint: { workflowRun: { summary: { sourceArtifactId: null, automationId: null }, attentionChanged: true, previousCursor: beforeCapacity.cursor } },
        });
    });

    // 10-29 present-user floors simplify: Action admission owns agent approval.
    it.each(["present_user", "account_automation", "signed_agent"] as const)("completes review over authenticated HTTP as %s while retaining access and CAS", async (caller) => {
        const seeded = await seedPendingAdmission();
        await commitWorkflowInvocationFact({ ...seeded.fact, lifecycle: "waiting_for_review" });
        const row = await db.workflowRunInvocation.findUniqueOrThrow({ where: { id: seeded.invocationId } });
        const parent = await db.automationRun.findUniqueOrThrow({ where: { id: seeded.runId } });
        const { app, headers } = await createReviewStorageApp(seeded.accountId, caller === "present_user" ? caller : "account_automation");
        const path = "/v3/automations/runs/workflow-storage";
        const payload = { operation: "invocations.complete_review", mode: "use_result", runId: seeded.runId,
            invocationId: seeded.invocationId, invocationAttempt: "0", expectedContentRevision: "1",
            accountCurrentness: await accountCurrentness(seeded.accountId), contentEnvelope: seeded.fact.contentEnvelope };
        const { auth } = await import("@/app/auth/auth");
        const keyPair = tweetnacl.sign.keyPair();
        const installationId = await readMachineInstallationId(seeded.machineId);
        const actionId = "workflow.run.invocations.complete_review";
        const target = { kind: "machine" as const, machineId: seeded.machineId };
        const envelope = { v: 1 as const, requestId: randomUUID(), target,
            input: { runId: seeded.runId, invocationId: seeded.invocationId, expectedContentRevision: "1", mode: "use_result" } };
        const signedHeaders = caller === "signed_agent" ? await (async () => {
            await db.machine.update({ where: { id: seeded.machineId }, data: { installationPublicKey: new Uint8Array(keyPair.publicKey) } });
            const pat = await auth.createApiToken({ accountId: seeded.accountId, tokenId: randomUUID(), label: await preparePlainAccountApiTokenLabel(seeded.accountId, "Review completion") });
            const principal = await auth.verifyPat(pat.token);
            if (!principal.ok) throw new Error("Expected current review PAT");
            const authorization = await auth.mintExternalActionExecutionAuthorization({
                accountId: principal.accountId, principalId: principal.principalId, credentialId: principal.credentialId, grant: principal.grant,
                serverIdentityId: await getOrCreateServerIdentityId(), machineId: seeded.machineId, actionId,
                requestId: envelope.requestId, requestEnvelopeDigest: computeExternalActionRequestEnvelopeDigestV1(envelope), target,
            });
            return (body: typeof payload) => ({
                [EXTERNAL_ACTION_EXECUTION_AUTHORIZATION_HEADER]: authorization.token,
                [EXTERNAL_ACTION_EFFECT_ACTION_HEADER]: actionId,
                [EXTERNAL_ACTION_RESOLVED_TARGET_HEADER]: encodeExternalActionResolvedTargetV1(target),
                [EXTERNAL_ACTION_MACHINE_SIGNATURE_HEADER]: signExternalActionMachineRequestV1({ authorizationToken: authorization.token,
                    effectActionId: actionId, target, installationId, requestId: envelope.requestId, method: "POST", path,
                    body: { ...body, publisherMachineId: seeded.machineId }, privateKey: keyPair.secretKey }),
                "x-happier-authority-ceiling": "account_automation",
            });
        })() : undefined;
        const submit = (body: typeof payload) => app.inject({ method: "POST", url: path,
            headers: signedHeaders?.(body) ?? headers,
            payload: signedHeaders ? { ...body, publisherMachineId: seeded.machineId } : body });
        try {
            expect((await app.inject({ method: "POST", url: path, payload })).statusCode).toBe(401);
            const stranger = await seed();
            const strangerToken = await auth.createToken(stranger.accountId, undefined, { signIn: { none: "readiness" }, kind: "account", authority: "present_user" });
            const denied = await app.inject({ method: "POST", url: path, payload,
                headers: { authorization: `Bearer ${strangerToken}` } });
            expect(denied.statusCode, denied.body).toBe(404);
            const stale = await submit({ ...payload, expectedContentRevision: "0" });
            expect.soft(stale.statusCode, stale.body).toBe(409);
            expect.soft(stale.json()).toEqual({ error: "currentness_conflict" });
            if (signedHeaders) {
                const tampered = await app.inject({ method: "POST", url: path,
                    headers: signedHeaders(payload), payload: { ...payload, publisherMachineId: seeded.machineId, mode: "generate" } });
                expect(tampered.statusCode, tampered.body).toBe(401);
            }
            const invalidEnvelope = await submit({ ...payload, contentEnvelope: "invalid-envelope" });
            expect(invalidEnvelope.statusCode, invalidEnvelope.body).toBe(422);
            expect(await db.workflowRunInvocation.findUniqueOrThrow({ where: { id: seeded.invocationId } })).toEqual(row);
            expect(await db.automationRun.findUniqueOrThrow({ where: { id: seeded.runId } })).toEqual(parent);
            const response = await submit(payload);
            expect(response.statusCode, response.body).toBe(200);
            expect(response.json()).toMatchObject({ disposition: "completed", invocation: { index: { lifecycle: "completed", contentRevision: "2" } } });
            expect(await db.workflowRunInvocation.findUniqueOrThrow({ where: { id: seeded.invocationId } }))
                .toMatchObject({ lifecycle: "completed", contentRevision: 2n });
            expect(await db.automationRun.findUniqueOrThrow({ where: { id: seeded.runId } }))
                .toMatchObject({ revision: parent.revision + 1 });
        } finally {
            await app.close();
        }
    });

    it.each(["command_failed", undefined])("retains an optional failed Workflow code through authenticated storage (%s)", async (errorCode) => {
        const seeded = await seedPendingAdmission();
        const installationId = await readMachineInstallationId(seeded.machineId);
        const keyPair = tweetnacl.sign.keyPair();
        await db.machine.update({ where: { id: seeded.machineId }, data: { installationPublicKey: new Uint8Array(keyPair.publicKey) } });
        const parent = await db.automationRun.findUniqueOrThrow({ where: { id: seeded.runId } });
        const path = "/v3/automations/runs/workflow-storage";
        const body = { operation: "transition", publisherMachineId: seeded.machineId, runId: seeded.runId,
            parentAttempt: 1, expectedRevision: parent.revision, accountCurrentness: await accountCurrentness(seeded.accountId),
            state: "failed", checkpointEnvelope: parent.workflowCheckpointEnvelope!,
            ...(errorCode === undefined ? {} : { errorCode }) };
        const { app, headers } = await createReviewStorageApp(seeded.accountId);
        try {
            const response = await app.inject({ method: "POST", url: path, payload: body, headers: { ...headers,
                [PLUGIN_INSTALLATION_MANIFEST_PUBLISHER_HEADER_V1]: createSignedPluginInstallationPublisherHeader({
                    keyPair, machineId: seeded.machineId, installationId, path, body }) } });
            expect(response.statusCode, response.body).toBe(200);
            const run = WorkflowRunSummaryV1Schema.parse(response.json());
            expect(run).toMatchObject({ id: seeded.runId, state: "failed" });
            expect(run.errorCode).toBe(errorCode);
            expect(await db.automationRun.findUniqueOrThrow({ where: { id: seeded.runId }, select: { errorCode: true } }))
                .toEqual({ errorCode: errorCode ?? null });
            const reopened = await getWorkflowRun({ accountId: seeded.accountId, runId: seeded.runId });
            expect(reopened.run.errorCode).toBe(errorCode);
        } finally { await app.close(); }
    });

    it("projects committed transition attention for Follow without a second Run read", async () => {
        const seeded = await seedPendingAdmission(true);
        for (const held of [false, true]) {
            if (held) await commitWorkflowInvocationFact({ ...seeded.fact, lifecycle: "waiting_for_review" });
            const parent = await db.automationRun.findUniqueOrThrow({ where: { id: seeded.runId } });
            const run = WorkflowRunSummaryV1Schema.parse(await transitionWorkflowRun({ ...seeded,
                parentAttempt: 1, expectedRevision: parent.revision, state: "running",
                checkpointEnvelope: parent.workflowCheckpointEnvelope! }));
            expect(run).toMatchObject({ id: seeded.runId, state: "running", attentionRequired: held,
                invocationAttentionRequired: held, revision: parent.revision + 1 });
        }
    });

    it.each(["waiting_for_review", "failed"] as const)("replaces only the exact current %s token and replays a lost acknowledgement", async (lifecycle) => {
        const seeded = await seedPendingAdmission();
        await commitWorkflowInvocationFact({ ...seeded.fact, lifecycle });
        const { revision } = await db.automationRun.findUniqueOrThrow({ where: { id: seeded.runId }, select: { revision: true } });
        const id = randomUUID();
        const contentEnvelope = progressEnvelope({ ...seeded, id, sequence: 2n,
            parentRecordId: seeded.rootId, memberOrdinal: 0n, attempt: 1n,
            previousAttemptRecordId: seeded.invocationId, logicalInvocationRecordId: seeded.invocationId });
        const request = { ...seeded, parentAttempt: 1, expectedRevision: revision,
            accountCurrentness: await accountCurrentness(seeded.accountId),
            checkpointEnvelope: checkpointEnvelope(seeded.accountId, seeded.runId, seeded.rootId, 3n),
            invocations: [{ id, sequence: 2n, parentRecordId: seeded.rootId, memberOrdinal: 0n,
                contentEnvelope, replaces: { id: seeded.invocationId, attempt: 0n, contentRevision: 1n } }] };
        await expect(admitWorkflowInvocationsOwner({ ...request,
            invocations: [{ ...request.invocations[0], replaces: { ...request.invocations[0].replaces, contentRevision: 0n } }] }))
            .rejects.toMatchObject({ code: "currentness_conflict" });
        expect(await db.workflowRunInvocation.count({ where: { runId: seeded.runId } })).toBe(2);
        await expect(admitWorkflowInvocationsOwner(request)).resolves.toMatchObject({
            parentRevision: revision + 1, disposition: "created", invocations: [{ id, attempt: "1", contentRevision: "0" }],
        });
        expect(await db.workflowRunInvocation.findUniqueOrThrow({ where: { id: seeded.invocationId } }))
            .toMatchObject({ lifecycle: "superseded", contentRevision: 2n });
        await expect(getCurrentWorkflowRunInvocation({ ...seeded, parentRecordId: seeded.rootId, memberOrdinal: 0n }))
            .resolves.toMatchObject({ invocation: { index: { id, attempt: "1", contentRevision: "0" }, contentEnvelope } });
        await expect(admitWorkflowInvocationsOwner(request)).resolves.toMatchObject({ disposition: "existing" });
        expect(await db.workflowRunInvocation.count({ where: { runId: seeded.runId } })).toBe(3);
        // Even the superseded row's exact updated token cannot authorize review:
        // membership belongs to the mutation transaction, not a caller preflight.
        const retired = { ...seeded, invocationId: seeded.invocationId, invocationAttempt: 0n,
            expectedContentRevision: 2n, accountCurrentness: await accountCurrentness(seeded.accountId),
            contentEnvelope: seeded.fact.contentEnvelope };
        const { publishWorkflowInvocationDraft, completeWorkflowInvocationReview } = await import("./workflowRunService");
        await expect(publishWorkflowInvocationDraft(retired)).rejects.toMatchObject({ code: "currentness_conflict" });
        for (const mode of ["use_result", "generate"] as const) {
            await expect(completeWorkflowInvocationReview({ ...retired, mode }))
                .rejects.toMatchObject({ code: "currentness_conflict" });
        }
    });

    it.each(["pause", "cancel"] as const)("fences replacement of a failed attempt when %s wins", async (control) => {
        const seeded = await seedPendingAdmission();
        await commitWorkflowInvocationFact({ ...seeded.fact, lifecycle: "failed" });
        const { revision } = await db.automationRun.findUniqueOrThrow({ where: { id: seeded.runId }, select: { revision: true } });
        const id = randomUUID();
        const request = { ...seeded, parentAttempt: 1, expectedRevision: revision,
            accountCurrentness: await accountCurrentness(seeded.accountId),
            checkpointEnvelope: checkpointEnvelope(seeded.accountId, seeded.runId, seeded.rootId, 3n),
            invocations: [{ id, sequence: 2n, parentRecordId: seeded.rootId, memberOrdinal: 0n,
                contentEnvelope: progressEnvelope({ ...seeded, id, sequence: 2n,
                    parentRecordId: seeded.rootId, memberOrdinal: 0n, attempt: 1n,
                    previousAttemptRecordId: seeded.invocationId, logicalInvocationRecordId: seeded.invocationId }),
                replaces: { id: seeded.invocationId, attempt: 0n, contentRevision: 1n } }] };
        await (control === "pause" ? pauseWorkflowRun : cancelWorkflowRun)({ ...seeded, expectedRevision: revision });
        const controlled = await db.automationRun.findUniqueOrThrow({ where: { id: seeded.runId } });
        await expect(admitWorkflowInvocationsOwner({ ...request, expectedRevision: controlled.revision }))
            .rejects.toMatchObject({ code: "currentness_conflict" });
        expect(await db.workflowRunInvocation.count({ where: { runId: seeded.runId } })).toBe(2);
        expect(await db.workflowRunInvocation.findUniqueOrThrow({ where: { id: seeded.invocationId } }))
            .toMatchObject({ lifecycle: "failed", contentRevision: 1n });
    });

    it.each(["ack_lost", "cancel_first"] as const)("runs a safe Action with durable immediate retry (%s)", async scenario => {
        const [{ createWorkflowCoordinator }, { DurableWorkflowCoordinatorStore },
            { createActionExecutor }, { createUnavailableActionTransportDeps },
            { actionSpecToActionDefinitionV1, freezeWorkflowActionContractV1 }, { getActionSpec }] = await Promise.all([
            import("../../../../cli/src/daemon/workflows/coordinator"),
            import("../../../../cli/src/daemon/workflows/production"),
            import("@happier-dev/protocol/actions/actionExecutor"),
            import("../../../../cli/src/testkit/actionTransportDeps"),
            import("@happier-dev/protocol/actions/actionCatalog"),
            import("@happier-dev/protocol/actions/actionSpecs"),
        ]);
        const seeded = { ...await seed(), machineId: randomUUID() };
        const keyPair = tweetnacl.sign.keyPair();
        const installationId = randomUUID();
        await createTrustedMachineInstallation({ ...seeded, installationId, keyPair });
        const runId = randomUUID();
        const rootId = randomUUID();
        const workspace = { machineId: seeded.machineId, directory: "/repo", checkoutRootPath: "/repo" };
        const action = { kind: "action" as const, id: "list", actionId: "machines.list", input: {} };
        const snapshot = await materializeWorkflowAcceptedSnapshotFixture({
            definition: { version: 1, inputs: [], defaults: {}, blocks: [
                { ...action, retry: { maxAttempts: 2 } }, { ...action, id: "next" },
            ] },
            context: { source: { kind: "inline" }, inputs: {}, machineId: seeded.machineId,
                executionTarget: { kind: "session" }, workspaceTarget: { project: workspace },
                authorization: { principal: { kind: "host" } }, origin: { kind: "direct" } },
            effects: { readActionContract: async () => freezeWorkflowActionContractV1(actionSpecToActionDefinitionV1(getActionSpec(action.actionId))) },
        });
        const envelope = serializeWorkflowStoredContentEnvelopeV1(sealWorkflowAcceptedSnapshotStoredEnvelopeV1({
            mode: "plain", binding: { v: 1, purpose: "accepted_snapshot", accountId: seeded.accountId, runId },
            acceptedSnapshot: snapshot,
        }));
        await admitWorkflowRun({ ...seeded, runId, origin: { kind: "direct" }, acceptedEnvelope: envelope });
        const initialized = await initializeWorkflowRunExecution({ accountId: seeded.accountId, runId, expectedRevision: 0,
            checkpointEnvelope: checkpointEnvelope(seeded.accountId, runId, rootId, 1n, 0),
            rootInvocation: { id: rootId, contentEnvelope: progressEnvelope({ ...seeded, runId, id: rootId, sequence: 0n,
                parentRecordId: null, memberOrdinal: 0n }) } });
        const { app, headers } = await createReviewStorageApp(seeded.accountId);
        const path = "/v3/automations/runs/workflow-storage";
        const witness = await accountCurrentness(seeded.accountId);
        if (witness.mode !== "plain") throw new Error("Fixture must be plain");
        let replacementWrites = 0;
        const storage = { execute: async (operation: import("../../../../cli/src/daemon/workflows/workflowRunStorageClient").WorkflowRunStorageOperation) => {
            const replacement = operation.operation === "invocations.admit" && Array.isArray(operation.invocations)
                && operation.invocations.some((item: unknown) => typeof item === "object" && item !== null && "replaces" in item);
            if (replacement && ++replacementWrites === 1 && scenario === "cancel_first") {
                if (typeof operation.expectedRevision !== "number") throw new Error("Missing replacement revision");
                await cancelWorkflowRun({ ...seeded, runId, expectedRevision: operation.expectedRevision });
            }
            const body = { ...operation, publisherMachineId: seeded.machineId };
            const response = await app.inject({ method: "POST", url: path, payload: body, headers: { ...headers,
                [PLUGIN_INSTALLATION_MANIFEST_PUBLISHER_HEADER_V1]: createSignedPluginInstallationPublisherHeader({
                    keyPair, machineId: seeded.machineId, installationId, path, body }) } });
            if (response.statusCode !== 200) throw Object.assign(new Error(response.body), {
                response: { status: response.statusCode, data: response.json() },
            });
            if (replacement && replacementWrites === 1 && scenario === "ack_lost") {
                throw Object.assign(new Error("Replacement response dropped"), { code: "ECONNRESET" });
            }
            return response.json();
        } };
        try {
            const store = await DurableWorkflowCoordinatorStore.load({ ...seeded, runId, parentAttempt: 1, rootRecordId: rootId,
                revision: initialized.run.revision, storage, encryption: { witness, runCrypto: { mode: "plain" } },
                checkpoint: { kind: "happier.workflow-checkpoint.v1", rootRecordId: rootId, nextSequence: "1",
                    frontier: { nextBlockOrdinal: 0, paused: false } } });
            const machineRequests: number[] = [];
            const executor = createActionExecutor({ ...createUnavailableActionTransportDeps(), machinesList: async () => {
                machineRequests.push(1);
                if (machineRequests.length === 1) throw Object.assign(new Error("Home busy"), { response: { status: 503 } });
                return { items: [] };
            } });
            const coordinator = createWorkflowCoordinator({ store, rootInvocationRecordId: rootId,
                resolveWorkspace: async () => ({ ok: true, workspace }),
                executeStep: async () => { throw new Error("Unexpected Agent dispatch"); },
                action: { executor, buildContext: async () => ({ surface: "agent", authority: "account_automation" }),
                    observeRun: async () => { throw new Error("Unexpected native Run"); } } });
            const result = await coordinator.run({ ...snapshot, runId });
            expect(result, JSON.stringify(result)).toMatchObject({
                state: scenario === "ack_lost" ? "succeeded" : "cancelled",
            });
            expect(machineRequests).toHaveLength(scenario === "ack_lost" ? 3 : 1);
            expect(await db.workflowRunInvocation.findMany({ where: { runId, parentRecordId: rootId },
                orderBy: { sequence: "asc" }, select: { sequence: true, lifecycle: true, attempt: true } })).toEqual(
                scenario === "ack_lost" ? [
                    { sequence: 1n, lifecycle: "superseded", attempt: 0n },
                    { sequence: 2n, lifecycle: "completed", attempt: 1n },
                    { sequence: 3n, lifecycle: "completed", attempt: 0n },
                ] : [{ sequence: 1n, lifecycle: "failed", attempt: 0n }],
            );
        } finally { await app.close(); }
    });

    it("refuses review parking while another current leaf has unresolved custody", async () => {
        for (const lifecycle of ["admitting", "waiting_for_approval", "cancel_requested"] as const) {
            const seeded = await seedPendingAdmission();
            const id = randomUUID();
            const contentEnvelope = progressEnvelope({ ...seeded, id, sequence: 2n,
                parentRecordId: seeded.rootId, memberOrdinal: 1n });
            await admitWorkflowInvocationsWithClaim({ ...seeded, expectedRevision: 2,
                checkpointEnvelope: checkpointEnvelope(seeded.accountId, seeded.runId, seeded.rootId, 3n),
                invocations: [{ id, sequence: 2n, parentRecordId: seeded.rootId, memberOrdinal: 1n, contentEnvelope }] });
            await commitWorkflowInvocationFact({ ...seeded.fact, lifecycle: "waiting_for_review" });
            await commitWorkflowInvocationFact({ ...seeded.fact, invocationId: id, lifecycle, contentEnvelope });
            const parent = await db.automationRun.findUniqueOrThrow({ where: { id: seeded.runId } });
            await expect(transitionWorkflowRun({ ...seeded, parentAttempt: 1, expectedRevision: parent.revision,
                state: "waiting_for_review", checkpointEnvelope: parent.workflowCheckpointEnvelope! }))
                .rejects.toMatchObject({ code: "currentness_conflict" });
            expect(await db.automationRun.findUniqueOrThrow({ where: { id: seeded.runId } })).toEqual(parent);
        }
    });

    it.each(["use_result", "generate", "withdraw"] as const)("serializes %s with parking in both orders without losing the wake", async (mode) => {
        for (const parkFirst of [false, true]) {
            const seeded = await seedPendingAdmission();
            await commitWorkflowInvocationFact({ ...seeded.fact, lifecycle: "waiting_for_review" });
            // Structural ancestors remain running while a reached leaf is held.
            await db.workflowRunInvocation.update({ where: { id: seeded.rootId }, data: { lifecycle: "running" } });
            const parent = await db.automationRun.findUniqueOrThrow({ where: { id: seeded.runId } });
            const held = await getWorkflowRunInvocation({ ...seeded, invocationId: seeded.invocationId });
            const park = () => transitionWorkflowRun({ ...seeded, parentAttempt: 1,
                expectedRevision: parent.revision, state: "waiting_for_review",
                checkpointEnvelope: checkpointEnvelope(seeded.accountId, seeded.runId, seeded.rootId, 2n) });
            const { app, headers } = await createReviewStorageApp(seeded.accountId);
            const accountUpdates: UpdatePayload[] = [];
            const socket = createFakeSocket();
            qualifyCurrentAccountStoredContentSocket(socket);
            socket.emit.mockImplementation((event, payload: UpdatePayload) => {
                if (event === 'update' && payload.body.t === 'account-change') accountUpdates.push(payload);
            });
            const connection: ClientConnection = { connectionType: 'user-scoped', userId: seeded.accountId, socket: socket as unknown as Socket };
            eventRouter.addConnection(seeded.accountId, connection);
            try {
                if (parkFirst) await park();
                accountUpdates.length = 0;
                const decision = await app.inject({ method: "POST", url: "/v3/automations/runs/workflow-storage",
                    headers, payload: {
                        operation: "invocations.complete_review", mode, runId: seeded.runId,
                        invocationId: seeded.invocationId, invocationAttempt: "0",
                        expectedContentRevision: held.invocation.index.contentRevision,
                        accountCurrentness: await accountCurrentness(seeded.accountId),
                        contentEnvelope: progressEnvelope({ ...seeded, id: seeded.invocationId, sequence: 1n,
                            parentRecordId: seeded.rootId, memberOrdinal: 0n, ...(mode === "withdraw" ? {} : { result: "accepted draft" }),
                            review: { decision: { kind: mode, requestedFromContentRevision: held.invocation.index.contentRevision } } }),
                    } });
                expect(decision.statusCode).toBe(200);
                expect(accountUpdates).toHaveLength(1);
                expect(accountUpdates[0].body).toMatchObject({ t: 'account-change', changeKinds: ['account'], entityIds: [`workflow-run:${seeded.runId}`] });
                if (!parkFirst) await expect(park()).rejects.toMatchObject({ code: "currentness_conflict" });
                const current = await db.automationRun.findUniqueOrThrow({ where: { id: seeded.runId } });
                expect(current).toMatchObject({ state: parkFirst ? "queued" : "running",
                    revision: parent.revision + (parkFirst ? 2 : 1), workflowCustodyState: "pending" });
                expect(current.dueAt).toEqual(parent.dueAt);
                if (parkFirst) expect(current).toMatchObject({ claimedByMachineId: null, claimedAt: null, leaseExpiresAt: null });
                const row = await getWorkflowRunInvocation({ ...seeded, invocationId: seeded.invocationId });
                expect(row.invocation.index).toMatchObject({ lifecycle: mode === "generate" ? "waiting_for_review" : "completed",
                    contentRevision: "2" });
                expect(await db.workflowRunInvocation.count({ where: { runId: seeded.runId } })).toBe(2);
            } finally {
                eventRouter.removeConnection(seeded.accountId, connection);
                await app.close();
            }
        }
    });

    it.each([false, true])("publishes one Machine wake per parked frontier, including replay and sibling review (repark=%s)", async (repark) => {
        const seeded = await seedPendingAdmission();
        const siblingId = randomUUID();
        const siblingEnvelope = progressEnvelope({ ...seeded, id: siblingId, sequence: 2n,
            parentRecordId: seeded.rootId, memberOrdinal: 1n });
        const checkpoint = checkpointEnvelope(seeded.accountId, seeded.runId, seeded.rootId, 3n);
        await admitWorkflowInvocationsWithClaim({ ...seeded, expectedRevision: 2, checkpointEnvelope: checkpoint,
            invocations: [{ id: siblingId, sequence: 2n, parentRecordId: seeded.rootId,
                memberOrdinal: 1n, contentEnvelope: siblingEnvelope }] });
        await commitWorkflowInvocationFact({ ...seeded.fact, lifecycle: "waiting_for_review" });
        await commitWorkflowInvocationFact({ ...seeded.fact, invocationId: siblingId,
            lifecycle: "waiting_for_review", contentEnvelope: siblingEnvelope });
        await db.workflowRunInvocation.update({ where: { id: seeded.rootId }, data: { lifecycle: "running" } });

        const { app, headers } = await createReviewStorageApp(seeded.accountId);
        const machine = observeWorkflowMachineWake(seeded.accountId, seeded.machineId);
        const queueWakes = () => machine.updates.filter(({ body }) => body.t === "automation-run-updated"
            && body.runId === seeded.runId && body.state === "queued");
        const claim = () => claimAutomationRun({ ...seeded, scope: "workflow", leaseDurationMs: 30_000,
            recipeFeaturePolicy: { workflowsEnabled: true } });
        const park = async () => {
            const parent = await db.automationRun.findUniqueOrThrow({ where: { id: seeded.runId } });
            return transitionWorkflowRun({ ...seeded, parentAttempt: parent.attempt, expectedRevision: parent.revision,
                state: "waiting_for_review", checkpointEnvelope: checkpoint });
        };
        try {
            await park();
            expect((await claim()).run).toBeNull();
            expect(machine.updates).toHaveLength(0);
            for (const [ordinal, invocationId] of [seeded.invocationId, siblingId].entries()) {
                if (ordinal === 1 && repark) {
                    expect((await claim()).run).toMatchObject({ id: seeded.runId });
                    await park();
                    expect((await claim()).run).toBeNull();
                    expect(queueWakes()).toHaveLength(1);
                }
                const memberOrdinal = BigInt(ordinal);
                const held = await getWorkflowRunInvocation({ ...seeded, invocationId });
                const mode = ordinal === 0 ? "use_result" : "withdraw";
                const payload = {
                    operation: "invocations.complete_review", mode, runId: seeded.runId,
                    invocationId, invocationAttempt: "0", expectedContentRevision: held.invocation.index.contentRevision,
                    accountCurrentness: await accountCurrentness(seeded.accountId),
                    contentEnvelope: progressEnvelope({ ...seeded, id: invocationId, sequence: memberOrdinal + 1n,
                        parentRecordId: seeded.rootId, memberOrdinal, ...(mode === "use_result" ? { result: "accepted" } : {}),
                        review: { decision: { kind: mode, requestedFromContentRevision: held.invocation.index.contentRevision } } }),
                };
                const release = () => app.inject({ method: "POST", url: "/v3/automations/runs/workflow-storage", headers, payload });
                const response = await release();
                expect(response.statusCode, response.body).toBe(200);
                expect(queueWakes()).toHaveLength(repark ? ordinal + 1 : 1);
                expect((await release()).statusCode).toBe(409);
                expect(queueWakes()).toHaveLength(repark ? ordinal + 1 : 1);
            }
            expect((await claim()).run).toMatchObject({ id: seeded.runId });
            expect(queueWakes()).toHaveLength(repark ? 2 : 1);
        } finally {
            machine.close();
            await app.close();
        }
    });

    it.each(["pause", "cancel"] as const)("serializes Generate with %s without allocating work or dropping custody", async (control) => {
        for (const decisionFirst of [false, true]) {
            const seeded = await seedPendingAdmission();
            await commitWorkflowInvocationFact({ ...seeded.fact, lifecycle: "waiting_for_review" });
            await transitionWorkflowRun({ ...seeded, parentAttempt: 1, expectedRevision: 3,
                state: "waiting_for_review", checkpointEnvelope: checkpointEnvelope(seeded.accountId, seeded.runId, seeded.rootId, 2n) });
            const { app, headers } = await createReviewStorageApp(seeded.accountId);
            const contentEnvelope = progressEnvelope({ ...seeded, id: seeded.invocationId, sequence: 1n,
                parentRecordId: seeded.rootId, memberOrdinal: 0n,
                review: { decision: { kind: "generate", requestedFromContentRevision: "1" } } });
            try {
                const decide = async () => app.inject({ method: "POST", url: "/v3/automations/runs/workflow-storage", headers,
                    payload: { operation: "invocations.complete_review", mode: "generate", runId: seeded.runId,
                        invocationId: seeded.invocationId, invocationAttempt: "0", expectedContentRevision: "1",
                        accountCurrentness: await accountCurrentness(seeded.accountId), contentEnvelope } });
                if (decisionFirst) expect((await decide()).statusCode).toBe(200);
                const parent = await db.automationRun.findUniqueOrThrow({ where: { id: seeded.runId } });
                await (control === "pause" ? pauseWorkflowRun : cancelWorkflowRun)({ ...seeded, expectedRevision: parent.revision });
                if (!decisionFirst) expect((await decide()).statusCode).toBe(control === "cancel" ? 409 : 200);
                const current = await db.automationRun.findUniqueOrThrow({ where: { id: seeded.runId } });
                const row = await getWorkflowRunInvocation({ ...seeded, invocationId: seeded.invocationId });
                expect(await db.workflowRunInvocation.count({ where: { runId: seeded.runId } })).toBe(2);
                if (control === "pause") {
                    expect(current).toMatchObject({ state: "paused", workflowCustodyState: "pending",
                        claimedByMachineId: null, claimedAt: null, leaseExpiresAt: null });
                    expect(row.invocation).toMatchObject({ index: { lifecycle: "waiting_for_review", contentRevision: "2" }, contentEnvelope });
                } else {
                    expect(current).toMatchObject({ state: decisionFirst ? "queued" : "cancelled",
                        workflowCustodyState: decisionFirst ? "pending" : "settled" });
                    expect(row.invocation.index.lifecycle).toBe("cancelled");
                    expect(row.invocation.index.contentRevision).toBe(decisionFirst ? "3" : "2");
                    if (decisionFirst) expect(row.invocation.contentEnvelope).toBe(contentEnvelope);
                }
            } finally {
                await app.close();
            }
        }
    });

    it.each(["pause_generate", "generate_pause", "pause_cancel"] as const)("preserves exact custody through live %s and refuses premature Resume", async (order) => {
        const seeded = await seedPendingAdmission();
        await commitWorkflowInvocationFact({ ...seeded.fact, lifecycle: "waiting_for_review" });
        await db.workflowRunInvocation.update({ where: { id: seeded.rootId }, data: { lifecycle: "running" } });
        const { app, headers } = await createReviewStorageApp(seeded.accountId);
        const generate = async () => app.inject({ method: "POST", url: "/v3/automations/runs/workflow-storage", headers,
            payload: { operation: "invocations.complete_review", mode: "generate", runId: seeded.runId,
                invocationId: seeded.invocationId, invocationAttempt: "0", expectedContentRevision: "1",
                accountCurrentness: await accountCurrentness(seeded.accountId), contentEnvelope: progressEnvelope({ ...seeded, id: seeded.invocationId,
                    sequence: 1n, parentRecordId: seeded.rootId, memberOrdinal: 0n,
                    review: { decision: { kind: "generate", requestedFromContentRevision: "1" } } }) } });
        try {
            if (order === "generate_pause") expect((await generate()).statusCode).toBe(200);
            let parent = await db.automationRun.findUniqueOrThrow({ where: { id: seeded.runId } });
            await pauseWorkflowRun({ ...seeded, expectedRevision: parent.revision });
            parent = await db.automationRun.findUniqueOrThrow({ where: { id: seeded.runId } });
            await expect(resumeWorkflowRunBoundary({ ...seeded, expectedRevision: parent.revision }))
                .rejects.toMatchObject({ code: "ineligible_state" });
            expect(await db.automationRun.findUniqueOrThrow({ where: { id: seeded.runId } })).toEqual(parent);
            if (order === "pause_generate") expect((await generate()).statusCode).toBe(200);
            if (order === "pause_cancel") {
                await cancelWorkflowRun({ ...seeded, expectedRevision: parent.revision });
                expect(await db.automationRun.findUniqueOrThrow({ where: { id: seeded.runId } }))
                    .toMatchObject({ state: "pause_requested", workflowCustodyState: "pending", claimedByMachineId: seeded.machineId });
                expect(await db.workflowRunInvocation.findUniqueOrThrow({ where: { id: seeded.invocationId } }))
                    .toMatchObject({ lifecycle: "cancelled", contentRevision: 2n });
                expect(await db.workflowRunInvocation.findUniqueOrThrow({ where: { id: seeded.rootId } }))
                    .toMatchObject({ lifecycle: "cancel_requested" });
            } else {
                parent = await db.automationRun.findUniqueOrThrow({ where: { id: seeded.runId } });
                expect(parent).toMatchObject({ state: "pause_requested", workflowCustodyState: "pending", claimedByMachineId: seeded.machineId });
                expect(await db.workflowRunInvocation.findUniqueOrThrow({ where: { id: seeded.invocationId } }))
                    .toMatchObject({ lifecycle: "waiting_for_review", contentRevision: 2n });
                const id = randomUUID();
                await expect(admitWorkflowInvocationsOwner({ ...seeded, parentAttempt: 1, expectedRevision: parent.revision,
                    accountCurrentness: await accountCurrentness(seeded.accountId),
                    checkpointEnvelope: checkpointEnvelope(seeded.accountId, seeded.runId, seeded.rootId, 3n),
                    invocations: [{ id, sequence: 2n, parentRecordId: seeded.rootId, memberOrdinal: 0n,
                        replaces: { id: seeded.invocationId, attempt: 0n, contentRevision: 2n },
                        contentEnvelope: progressEnvelope({ ...seeded, id, sequence: 2n, parentRecordId: seeded.rootId,
                            memberOrdinal: 0n, attempt: 1n, previousAttemptRecordId: seeded.invocationId }) }] }))
                    .rejects.toMatchObject({ code: "currentness_conflict" });
            }
            expect(await db.workflowRunInvocation.count({ where: { runId: seeded.runId } })).toBe(2);
            parent = await db.automationRun.findUniqueOrThrow({ where: { id: seeded.runId } });
            await transitionWorkflowRun({ ...seeded, parentAttempt: 1, expectedRevision: parent.revision,
                state: order === "pause_cancel" ? "cancelled" : "paused",
                ...(order === "pause_cancel" ? { custodyState: "settled" as const,
                    invocationTransitions: [{ id: seeded.rootId, expectedLifecycle: "cancel_requested" as const, lifecycle: "cancelled" as const }] } : {}),
                checkpointEnvelope: checkpointEnvelope(seeded.accountId, seeded.runId, seeded.rootId, 2n) });
            parent = await db.automationRun.findUniqueOrThrow({ where: { id: seeded.runId } });
            if (order === "pause_cancel") expect(parent).toMatchObject({ state: "cancelled", workflowCustodyState: "settled" });
            else {
                expect(parent.state).toBe("paused");
                await resumeWorkflowRunBoundary({ ...seeded, expectedRevision: parent.revision });
                expect(await db.automationRun.findUniqueOrThrow({ where: { id: seeded.runId } }))
                    .toMatchObject({ state: "queued", claimedByMachineId: null, claimedAt: null, leaseExpiresAt: null, dueAt: parent.dueAt });
            }
        } finally {
            await app.close();
        }
    });

    it.each(["live", "clear"] as const)("settles terminal custody when clear in the transition itself (%s sibling)", async sibling => {
        const seeded = await seedPendingAdmission();
        await commitWorkflowInvocationFact(seeded.fact);
        await commitWorkflowInvocationFact({ ...seeded.fact, expectedLifecycle: "admitting", lifecycle: "running" });
        if (sibling === "clear") await commitWorkflowInvocationFact({ ...seeded.fact, expectedLifecycle: "running", lifecycle: "completed" });
        const before = (await getWorkflowRun(seeded)).run;
        const settle = {
            ...seeded, parentAttempt: 1, expectedRevision: before.revision, state: "failed" as const,
            checkpointEnvelope: checkpointEnvelope(seeded.accountId, seeded.runId, seeded.rootId, 2n),
            invocationTransitions: [{ id: seeded.rootId, expectedLifecycle: "pending" as const, lifecycle: "failed" as const }],
        };
        await expect(transitionWorkflowRun({ ...settle, custodyState: "settled", settleCustodyWhenClear: true }))
            .rejects.toMatchObject({ code: "invalid_input" });
        // A live accepted sibling keeps custody for terminal recovery; the Run still ends.
        await expect(transitionWorkflowRun({ ...settle, settleCustodyWhenClear: true })).resolves.toMatchObject({
            state: "failed", workflowCustodyState: sibling === "live" ? "pending" : "settled",
        });
        expect(await db.workflowRunInvocation.findUniqueOrThrow({ where: { id: seeded.rootId }, select: { lifecycle: true } }))
            .toEqual({ lifecycle: "failed" });
    });

    it("opens a starting worker's root running in the initialization itself", async () => {
        const seeded = await seed();
        const runId = randomUUID();
        const rootId = randomUUID();
        await admitWorkflowRun({ ...seeded, runId, origin: { kind: "direct" as const }, acceptedEnvelope: await acceptedEnvelope({ ...seeded, runId }) });
        const initialized = await initializeWorkflowRunExecution({ accountId: seeded.accountId, runId, expectedRevision: 0,
            checkpointEnvelope: checkpointEnvelope(seeded.accountId, runId, rootId, 1n), rootLifecycle: "running",
            rootInvocation: { id: rootId, contentEnvelope: progressEnvelope({ ...seeded, runId, id: rootId, sequence: 0n, parentRecordId: null, memberOrdinal: 0n }) } });
        expect(initialized).toMatchObject({ initialization: "created", run: { state: "running" }, rootInvocation: { index: { id: rootId, lifecycle: "running" } } });
        expect(await db.workflowRunInvocation.findUniqueOrThrow({ where: { id: rootId }, select: { lifecycle: true } })).toEqual({ lifecycle: "running" });
    });

    it("hints the origin owner only when a row enters admitting, attention changes, or the Run ends", async () => {
        const seeded = await seedPendingAdmission();
        await db.automationRun.update({ where: { id: seeded.runId }, data: {
            originSessionId: seeded.sessionId, originDeliveryAckRevision: 0,
        } });
        const change = () => db.accountChange.findFirst({ where: { kind: "session", entityId: seeded.sessionId }, orderBy: { cursor: "desc" } });
        expect(await change()).toBeNull();
        await commitWorkflowInvocationFact(seeded.fact);
        const admitted = await change();
        expect(admitted).toMatchObject({ accountId: seeded.accountId, hint: { kind: "workflow-run-delivery", runId: seeded.runId, revision: 2 } });
        await commitWorkflowInvocationFact({ ...seeded.fact, expectedLifecycle: "admitting", lifecycle: "running" });
        expect((await change())?.cursor).toBe(admitted?.cursor);
        await commitWorkflowInvocationFact({ ...seeded.fact, expectedLifecycle: "running", lifecycle: "waiting_for_approval" });
        const attention = await change();
        expect(attention!.cursor).toBeGreaterThan(admitted!.cursor);
        expect(attention).toMatchObject({ hint: { kind: "workflow-run-delivery", runId: seeded.runId, revision: 3 } });
        await commitWorkflowInvocationFact({ ...seeded.fact, expectedLifecycle: "waiting_for_approval", lifecycle: "completed" });
        const resolved = await change();
        expect(resolved!.cursor).toBeGreaterThan(attention!.cursor);
        expect(resolved).toMatchObject({ hint: { kind: "workflow-run-delivery", runId: seeded.runId, revision: 4 } });
        expect([admitted!, attention!, resolved!].filter(change => readSessionUsageAccountingChangedV1(change, 0))).toHaveLength(0);
        // A real transcript-count change must survive a later delivery-only hint
        // when the client has not consumed that accounting input yet.
        await inTx(async tx => {
            await tx.session.update({ where: { id: seeded.sessionId }, data: { seq: { increment: 1 } } });
            await markAccountChanged(tx, { accountId: seeded.accountId, kind: "session", entityId: seeded.sessionId,
                hint: { lastMessageSeq: 1 } });
        });
        const transcript = await change();
        expect(readSessionUsageAccountingChangedV1(transcript!, resolved!.cursor)).toBe(true);
        await transitionWorkflowRun({ ...seeded, parentAttempt: 1, expectedRevision: 4, state: "succeeded",
            checkpointEnvelope: checkpointEnvelope(seeded.accountId, seeded.runId, seeded.rootId, 2n), custodyState: "settled",
            invocationTransitions: [{ id: seeded.rootId, expectedLifecycle: "pending", lifecycle: "completed" }] });
        const terminal = await change();
        expect(terminal!.cursor).toBeGreaterThan(resolved!.cursor);
        expect(terminal).toMatchObject({ accountId: seeded.accountId, hint: { kind: "workflow-run-delivery", runId: seeded.runId, revision: 5 } });
        expect(readSessionUsageAccountingChangedV1(terminal!, resolved!.cursor)).toBe(true);
        expect(readSessionUsageAccountingChangedV1(terminal!, transcript!.cursor)).toBe(false);
        expect(await db.accountChange.count({ where: { kind: "session", entityId: seeded.sessionId, accountId: { not: seeded.accountId } } })).toBe(0);
    });

    it.each(["succeeded", "interrupted"] as const)("wakes the committed cold Session placement for origin input or %s outcome without unrelated pending input", async state => {
        process.env.HAPPIER_FEATURE_ENCRYPTION__STORAGE_POLICY = "optional";
        const seeded = await seedPendingAdmission(true);
        const homeId = await getOrCreateServerIdentityId();
        const controller = await db.machine.create({ data: { id: randomUUID(), accountId: seeded.accountId,
            metadata: "{}", installationId: "origin-controller-installation" } });
        await db.machine.update({ where: { id: seeded.machineId }, data: {
            installationId: "origin-target-installation", metadata: encodePlainMachineStoredContent({}),
            dataEncryptionKey: privacyKit.decodeBase64(MACHINE_PLAIN_DATA_KEY_MARKER),
            operationProtocolCapabilities: { sessionInputAdmission: { protocolVersions: [1] } },
            operationProtocolCapabilitiesRevision: 1 } });
        await db.accessKey.create({ data: { accountId: seeded.accountId, sessionId: seeded.sessionId,
            machineId: seeded.machineId, data: "encrypted" } });
        const managed = await db.managedMachine.create({ data: { homeId, custodianAccountId: seeded.accountId,
            controllerMachineId: controller.id, controllerInstallationId: controller.installationId!,
            enrolledMachineId: seeded.machineId, admittedActionRequestId: randomUUID(), admittedInput: {},
            allocation: "bound", desired: "stop", retention: { kind: "until-delete" }, wakeOnAcceptedMessage: true,
            launch: { provider: { pluginId: "fixture.compute", localId: "compute" }, schemaVersion: 1, name: "Origin", choices: {} },
            resource: { contributionRef: { pluginId: "fixture.compute", localId: "compute" }, schemaVersion: 1, value: { id: "origin-native" } },
            observation: { observedAt: 1, availability: "present", power: "stopped", storage: "retained" } } });
        const publisher = createSessionPublisherPresence();
        const socket = createFakeSocket();
        await expect(publisher.registerPublisher({ socket,
            binding: { accountId: seeded.accountId, sessionId: seeded.sessionId, machineId: seeded.machineId },
            completeActivitySnapshot: { state: "idle", activeCount: 0 },
        })).resolves.toMatchObject({ status: "registered" });
        await expect(publisher.closePublisher({ socket })).resolves.toMatchObject({ status: "closed" });
        expect(await db.sessionPendingMessage.count({ where: { sessionId: seeded.sessionId } })).toBe(0);
        const publication = vi.spyOn(eventRouter, "emitUpdate");
        const contextTargets = () => publication.mock.calls.flatMap(([value]) => {
            const body = value.payload.body;
            const target = ManagedWakeTargetV1Schema.safeParse('managedWakeTargetV1' in body ? body.managedWakeTargetV1 : undefined);
            return target.success && target.data.origin.kind === 'context-delivery' ? [target.data] : [];
        });
        const request = { homeId, controller: { machineId: controller.id, installationId: controller.installationId! } };
        const measureReconnect = async () => {
            let sessionPointReads = 0;
            const original = db.$transaction;
            // Observe real database I/O without substituting placement or admission.
            const observe = (tx: Tx): Tx => new Proxy(tx, { get(owner, key, receiver) {
                const value: unknown = Reflect.get(owner, key, receiver);
                if (key !== 'session' || !value || typeof value !== 'object') {
                    return typeof value === 'function' ? value.bind(owner) : value;
                }
                return new Proxy(value, { get(model, method, modelReceiver) {
                    const call: unknown = Reflect.get(model, method, modelReceiver);
                    if (typeof call !== 'function') return call;
                    if (method !== 'findUnique') return call.bind(model);
                    return (...args: unknown[]) => { sessionPointReads += 1; return Reflect.apply(call, model, args); };
                } });
            } });
            db.$transaction = new Proxy(original, { apply(target, receiver, args) {
                const callback: unknown = args[0];
                return typeof callback === 'function'
                    ? Reflect.apply(target, receiver, [(tx: Tx) => callback(observe(tx)), ...args.slice(1)])
                    : Reflect.apply(target, receiver, args);
            } });
            try { return { value: await readManagedWakeTargets({ actorAccountId: seeded.accountId, request }), sessionPointReads }; }
            finally { db.$transaction = original; }
        };
        try {
            await commitWorkflowInvocationFact(seeded.fact);
            expect(contextTargets()).toMatchObject([{ managedId: managed.id, enrolledMachineId: seeded.machineId,
                origin: { kind: "context-delivery", session: { homeId, sessionId: seeded.sessionId },
                    delivery: { runId: seeded.runId, revision: 2 } } }]);
            const admitted = await measureReconnect();
            expect(admitted.value.targets)
                .toContainEqual(expect.objectContaining({ origin: expect.objectContaining({ kind: 'context-delivery' }) }));
            // managedWake.ts reads only actual origin work; its canonical committed
            // placement owner currently needs at most two Session point reads.
            expect(admitted.sessionPointReads).toBeLessThanOrEqual(2);
            await db.machine.update({ where: { id: seeded.machineId }, data: { installationId: "replaced-origin-target" } });
            expect((await readManagedWakeTargets({ actorAccountId: seeded.accountId, request })).targets
                .some(target => target.origin.kind === 'context-delivery')).toBe(false);
            await db.machine.update({ where: { id: seeded.machineId }, data: { installationId: "origin-target-installation" } });
            expect((await readManagedWakeTargets({ actorAccountId: seeded.accountId, request })).targets)
                .toContainEqual(expect.objectContaining({ origin: expect.objectContaining({ kind: 'context-delivery' }) }));
            publication.mockClear();
            await commitWorkflowInvocationFact({ ...seeded.fact, expectedLifecycle: "admitting", lifecycle: "running" });
            await commitWorkflowInvocationFact({ ...seeded.fact, expectedLifecycle: "running", lifecycle: "waiting_for_approval" });
            expect(contextTargets()).toEqual([]);
            expect((await readManagedWakeTargets({ actorAccountId: seeded.accountId, request })).targets
                .some(target => target.origin.kind === 'context-delivery')).toBe(false);
            await commitWorkflowInvocationFact({ ...seeded.fact, expectedLifecycle: "waiting_for_approval", lifecycle: "completed" });
            await transitionWorkflowRun({ ...seeded, parentAttempt: 1, expectedRevision: 4, state,
                checkpointEnvelope: checkpointEnvelope(seeded.accountId, seeded.runId, seeded.rootId, 2n),
                ...(state === "succeeded" ? { custodyState: "settled" as const,
                    invocationTransitions: [{ id: seeded.rootId, expectedLifecycle: "pending" as const, lifecycle: "completed" as const }] }
                    : { errorCode: "connected_service_run_materialization_blocked" }) });
            expect(await db.accountChange.findFirst({ where: { kind: "session", entityId: seeded.sessionId } }))
                .toMatchObject({ hint: { kind: "workflow-run-delivery", runId: seeded.runId, revision: 5 } });
            expect(contextTargets()).toMatchObject([{ origin: { kind: "context-delivery", delivery: { runId: seeded.runId, revision: 5 } } }]);
            expect((await readManagedWakeTargets({ actorAccountId: seeded.accountId, request })).targets)
                .toContainEqual(expect.objectContaining({ origin: expect.objectContaining({
                    kind: "context-delivery", delivery: { runId: seeded.runId, revision: 5 },
                }) }));
            await workflowRunService.ackWorkflowRunOriginDelivery({ accountId: seeded.accountId, runId: seeded.runId, revision: 5 });
            expect((await readManagedWakeTargets({ actorAccountId: seeded.accountId, request })).targets
                .some(target => target.origin.kind === 'context-delivery')).toBe(false);
            const settled = await measureReconnect();
            expect(settled.value.targets).toEqual([]);
            expect(settled.sessionPointReads).toBe(0);
            console.info('managed-context-reconnect-counts', JSON.stringify({ relevantOrigins: 1,
                admittedSessionPointReads: admitted.sessionPointReads, acknowledgedSessionPointReads: settled.sessionPointReads }));
        } finally { publication.mockRestore(); }
    });

    it.each(["pause", "cancel"] as const)("records an authoritative origin withdrawal after %s without a worker claim", async (control) => {
        expect("recordWorkflowRunOriginInputWithdrawn" in workflowRunService).toBe(true);
        const seeded = await seedPendingAdmission();
        await db.automationRun.update({ where: { id: seeded.runId }, data: { originSessionId: seeded.sessionId } });
        await commitWorkflowInvocationFact(seeded.fact);
        await (control === "pause" ? pauseWorkflowRun : cancelWorkflowRun)({ accountId: seeded.accountId, runId: seeded.runId, expectedRevision: 2 });
        await db.automationRun.update({ where: { id: seeded.runId }, data: { claimedByMachineId: null } });
        const currentEnvelope = progressEnvelope({ ...seeded, runId: seeded.runId, id: seeded.invocationId,
            sequence: 1n, parentRecordId: seeded.rootId, memberOrdinal: 0n, reason: "canonical-newer-fact" });
        await db.workflowRunInvocation.update({ where: { id: seeded.invocationId }, data: { contentEnvelope: currentEnvelope } });
        const request = { accountId: seeded.accountId, originSessionId: seeded.sessionId, runId: seeded.runId,
            invocationRecordId: seeded.invocationId, expectedRevision: 3, accountCurrentness: await accountCurrentness(seeded.accountId) };
        await db.workflowRunInvocation.update({ where: { id: seeded.invocationId }, data: { contentEnvelope: encryptedProgressEnvelope({ ...seeded, runId: seeded.runId, id: seeded.invocationId }) } });
        await expect(workflowRunService.recordWorkflowRunOriginInputWithdrawn(request)).rejects.toMatchObject({ code: "content_unavailable" });
        await db.workflowRunInvocation.update({ where: { id: seeded.invocationId }, data: { contentEnvelope: currentEnvelope } });
        await expect(workflowRunService.recordWorkflowRunOriginInputWithdrawn({ ...request, originSessionId: randomUUID() })).rejects.toMatchObject({ code: "run_not_found" });
        await expect(workflowRunService.recordWorkflowRunOriginInputWithdrawn({ ...request, expectedRevision: 2 })).rejects.toMatchObject({ code: "currentness_conflict" });
        await expect(workflowRunService.recordWorkflowRunOriginInputWithdrawn(request)).resolves.toMatchObject({ index: { id: seeded.invocationId, lifecycle: control === "pause" ? "pending" : "cancelled" } });
        expect(await db.workflowRunInvocation.findUniqueOrThrow({ where: { id: seeded.invocationId }, select: { contentEnvelope: true } }))
            .toEqual({ contentEnvelope: currentEnvelope });
        await expect(workflowRunService.recordWorkflowRunOriginInputWithdrawn(request)).resolves.toMatchObject({ index: { id: seeded.invocationId, lifecycle: control === "pause" ? "pending" : "cancelled" } });
        expect((await getWorkflowRun({ accountId: seeded.accountId, runId: seeded.runId })).run.revision).toBe(3);
    });

    it.each(["pause", "cancel"] as const)("fences pending admission against %s without a parent-revision argument", async (control) => {
        for (const admissionFirst of [false, true]) {
            const seeded = await seedPendingAdmission();
            if (admissionFirst) await commitWorkflowInvocationFact(seeded.fact);
            await (control === "pause" ? pauseWorkflowRun : cancelWorkflowRun)({ accountId: seeded.accountId, runId: seeded.runId, expectedRevision: 2 });
            await expect(commitWorkflowInvocationFact(seeded.fact)).rejects.toMatchObject({ code: "currentness_conflict" });
            const row = await db.workflowRunInvocation.findUniqueOrThrow({ where: { id: seeded.invocationId } });
            expect(row.lifecycle).toBe(control === "cancel" ? "cancel_requested" : admissionFirst ? "admitting" : "pending");
        }
    });

    it.each([
        { name: "the only task still waits", steps: ["waiting"], custody: "settled" },
        { name: "the Agent already has the task", steps: ["taken"], custody: "pending" },
        { name: "another step may still run", steps: ["waiting", "taken"], custody: "pending" },
    ] as const)("lets Stop finish with a computer that is gone only where nothing can run ($name)", async ({ steps, custody }) => {
        const seeded = await seedPendingAdmission();
        const { accountId, runId, rootId, sessionId } = seeded;
        await commitWorkflowInvocationFact({ ...seeded.fact, lifecycle: "running" });
        const second = { id: randomUUID(), runId, parentRecordId: rootId, sequence: 2n, memberOrdinal: 1n };
        if (steps.length > 1) await db.workflowRunInvocation.create({ data: { ...second, lifecycle: "running",
            contentEnvelope: progressEnvelope({ ...seeded, ...second }) } });
        const taskOf = (invocationRecordId: string) => deriveWorkflowSessionInputLocalIdV2({ purpose: "invocation", runId, invocationRecordId });
        const content = { t: "plain" as const, v: { role: "user", content: { type: "text", text: "Step task" } } };
        for (const [position, step] of steps.entries()) {
            const localId = taskOf(position === 0 ? seeded.invocationId : second.id);
            if (step === "waiting") await db.sessionPendingMessage.create({ data: { sessionId, authorAccountId: accountId, localId, content, requestedAction: {}, position } });
            else await db.sessionMessage.create({ data: { sessionId, localId, seq: position + 1, content, messageRole: "user" } });
        }
        await db.automationRun.update({ where: { id: runId }, data: { leaseExpiresAt: new Date(Date.now() - 1) } });
        const { run } = await cancelWorkflowRun({ accountId, runId, expectedRevision: 2 });
        expect(run).toMatchObject({ state: "cancelled", workflowCustodyState: custody });
        expect(await db.sessionPendingMessage.count({ where: { sessionId } })).toBe(0);
        const removal = deleteWorkflowRun({ accountId, runId, expectedRevision: run.revision });
        if (custody === "settled") await expect(removal).resolves.toEqual({ deleted: true, runId });
        else await expect(removal).rejects.toMatchObject({ code: "custody_pending" });
    });

    it("rejects a different child slot after Cancel with stale and fresh parent revisions", async () => {
        const seeded = await seedPendingAdmission();
        const cancelled = await cancelWorkflowRun({ accountId: seeded.accountId, runId: seeded.runId, expectedRevision: 2 });
        expect(cancelled.run.state).toBe("running");
        const id = randomUUID();
        const request = { accountId: seeded.accountId, runId: seeded.runId,
            checkpointEnvelope: checkpointEnvelope(seeded.accountId, seeded.runId, seeded.rootId, 3n),
            invocations: [{ id, sequence: 2n, parentRecordId: seeded.rootId, memberOrdinal: 1n,
                contentEnvelope: progressEnvelope({ ...seeded, id, sequence: 2n, parentRecordId: seeded.rootId, memberOrdinal: 1n }) }] };
        for (const expectedRevision of [2, cancelled.run.revision]) {
            await expect(admitWorkflowInvocationsWithClaim({ ...request, expectedRevision })).rejects.toMatchObject({ code: "currentness_conflict" });
        }
        expect(await db.workflowRunInvocation.count({ where: { id } })).toBe(0);
    });

    it("admits cleanup after real Pause then Cancel while refusing ordinary paused input", async () => {
        const seeded = await seedPendingAdmission(false, undefined, true);
        await db.machine.update({ where: { id: seeded.machineId }, data: { active: true, lastActiveAt: new Date() } });
        await db.automationRun.update({ where: { id: seeded.runId }, data: { leaseExpiresAt: new Date(Date.now() + 30_000) } });
        const paused = await pauseWorkflowRun({ accountId: seeded.accountId, runId: seeded.runId, expectedRevision: 2 });
        expect(paused.run.state).toBe("pause_requested");
        const id = randomUUID();
        const contentEnvelope = progressEnvelope({ ...seeded, id, sequence: 2n, parentRecordId: seeded.rootId, memberOrdinal: 1n });
        const admission = { accountId: seeded.accountId, runId: seeded.runId,
            checkpointEnvelope: checkpointEnvelope(seeded.accountId, seeded.runId, seeded.rootId, 3n),
            invocations: [{ id, sequence: 2n, parentRecordId: seeded.rootId, memberOrdinal: 1n, contentEnvelope }],
        };
        await expect(admitWorkflowInvocationsWithClaim({ ...admission, expectedRevision: paused.run.revision }))
            .rejects.toMatchObject({ code: "currentness_conflict" });
        const stopped = await cancelWorkflowRun({ accountId: seeded.accountId, runId: seeded.runId, expectedRevision: paused.run.revision });
        expect(stopped).toMatchObject({ intent: "cancel_requested", run: { state: "pause_requested" } });
        expect(await db.workflowRunInvocation.findUniqueOrThrow({ where: { id: seeded.rootId }, select: { lifecycle: true } }))
            .toEqual({ lifecycle: "cancel_requested" });
        await expect(admitWorkflowInvocationsWithClaim({ ...admission, expectedRevision: stopped.run.revision }))
            .resolves.toMatchObject({ disposition: "created" });
        await expect(commitWorkflowInvocationFact({ ...seeded.fact, invocationId: id, contentEnvelope }))
            .resolves.toMatchObject({ id, lifecycle: "admitting" });
    });

    it("keeps who stopped an interrupted Run while its computer cleans up", async () => {
        const seeded = await seedPendingAdmission(false, undefined, true);
        await db.machine.update({ where: { id: seeded.machineId }, data: { active: true, lastActiveAt: new Date() } });
        await db.automationRun.update({ where: { id: seeded.runId }, data: { state: "interrupted" } });
        await inTx(tx => workflowRunService.cancelWorkflowRunTx(tx, { accountId: seeded.accountId, runId: seeded.runId, expectedRevision: 2,
            accountEncryptionMode: "plain", cause: "stopped_by_machine_owner" }));
        expect(await db.automationRun.findUniqueOrThrow({ where: { id: seeded.runId } })).toMatchObject({ state: "queued", errorCode: "stopped_by_machine_owner" });
        const installationId = await readMachineInstallationId(seeded.machineId);
        await db.machine.update({ where: { id: seeded.machineId }, data: {
            installationId, installationPublicKey: new Uint8Array(tweetnacl.sign.keyPair().publicKey) } });
        const claimed = await claimAutomationRun({ ...seeded, leaseDurationMs: 60_000, recipeFeaturePolicy: { workflowsEnabled: true },
            claimRequest: { machineInstallationId: installationId, nonce: randomUUID(), expiresAt: new Date(Date.now() + 60_000) } });
        expect(claimed.run?.id).toBe(seeded.runId);
        expect(await db.automationRun.findUniqueOrThrow({ where: { id: seeded.runId } })).toMatchObject({ state: "claimed", errorCode: "stopped_by_machine_owner" });
    });

    it.each(["cancelled", "outcome_uncertain"] as const)("admits fresh cleanup input after real Cancel and refuses a terminal %s root", async (terminalRoot) => {
        const seeded = await seedPendingAdmission(false, undefined, true);
        await db.machine.update({ where: { id: seeded.machineId }, data: { active: true, lastActiveAt: new Date() } });
        await db.automationRun.update({ where: { id: seeded.runId }, data: { leaseExpiresAt: new Date(Date.now() + 30_000) } });
        const stopped = await cancelWorkflowRun({ accountId: seeded.accountId, runId: seeded.runId, expectedRevision: 2 });
        expect(stopped).toMatchObject({ intent: "cancel_requested", run: { state: "running" } });
        expect(await db.workflowRunInvocation.findUniqueOrThrow({ where: { id: seeded.rootId }, select: { lifecycle: true } }))
            .toEqual({ lifecycle: "cancel_requested" });
        const id = randomUUID();
        const contentEnvelope = progressEnvelope({ ...seeded, id, sequence: 2n, parentRecordId: seeded.rootId, memberOrdinal: 1n });
        await expect(admitWorkflowInvocationsWithClaim({ accountId: seeded.accountId, runId: seeded.runId,
            expectedRevision: stopped.run.revision,
            checkpointEnvelope: checkpointEnvelope(seeded.accountId, seeded.runId, seeded.rootId, 3n),
            invocations: [{ id, sequence: 2n, parentRecordId: seeded.rootId, memberOrdinal: 1n, contentEnvelope }],
        })).resolves.toMatchObject({ disposition: "created" });
        const fact = { ...seeded.fact, invocationId: id, contentEnvelope };
        await expect(commitWorkflowInvocationFact(fact)).resolves.toMatchObject({ id, lifecycle: "admitting" });
        await commitWorkflowInvocationFact({ ...seeded.fact, invocationId: seeded.rootId,
            expectedLifecycle: "cancel_requested", lifecycle: terminalRoot,
            contentEnvelope: progressEnvelope({ ...seeded, id: seeded.rootId, sequence: 0n, parentRecordId: null, memberOrdinal: 0n }),
        });
        await expect(commitWorkflowInvocationFact({ ...fact, expectedLifecycle: "admitting" }))
            .rejects.toMatchObject({ code: "currentness_conflict" });
        const nextId = randomUUID();
        await expect(admitWorkflowInvocationsWithClaim({ accountId: seeded.accountId, runId: seeded.runId,
            expectedRevision: stopped.run.revision + 1,
            checkpointEnvelope: checkpointEnvelope(seeded.accountId, seeded.runId, seeded.rootId, 4n),
            invocations: [{ id: nextId, sequence: 3n, parentRecordId: seeded.rootId, memberOrdinal: 2n,
                contentEnvelope: progressEnvelope({ ...seeded, id: nextId, sequence: 3n, parentRecordId: seeded.rootId, memberOrdinal: 2n }) }],
        })).rejects.toMatchObject({ code: "currentness_conflict" });
    });

    it("keeps sibling allocation and valid sibling facts independent of admission facts", async () => {
        const seeded = await seedPendingAdmission();
        const id = randomUUID();
        const contentEnvelope = progressEnvelope({ ...seeded, id, sequence: 2n, parentRecordId: seeded.rootId, memberOrdinal: 1n });
        await admitWorkflowInvocationsWithClaim({ accountId: seeded.accountId, runId: seeded.runId, expectedRevision: 2,
            checkpointEnvelope: checkpointEnvelope(seeded.accountId, seeded.runId, seeded.rootId, 3n),
            invocations: [{ id, sequence: 2n, parentRecordId: seeded.rootId, memberOrdinal: 1n, contentEnvelope }] });
        await commitWorkflowInvocationFact(seeded.fact);
        await commitWorkflowInvocationFact({ ...seeded.fact, invocationId: id, contentEnvelope });
        await commitWorkflowInvocationFact({ ...seeded.fact, expectedLifecycle: "admitting", lifecycle: "completed" });
        await commitWorkflowInvocationFact({ ...seeded.fact, invocationId: id, contentEnvelope, expectedLifecycle: "admitting", lifecycle: "completed" });
        expect((await getWorkflowRun({ accountId: seeded.accountId, runId: seeded.runId })).run.revision).toBe(3);
    });

    it("revalidates an exact admitting fact before a subsequent input release", async () => {
        const seeded = await seedPendingAdmission();
        await commitWorkflowInvocationFact(seeded.fact);
        const repeated = { ...seeded.fact, expectedLifecycle: "admitting" as const };
        await expect(commitWorkflowInvocationFact(repeated)).resolves.toMatchObject({ lifecycle: "admitting" });
        await pauseWorkflowRun({ accountId: seeded.accountId, runId: seeded.runId, expectedRevision: 2 });
        await expect(commitWorkflowInvocationFact(repeated)).rejects.toMatchObject({ code: "currentness_conflict" });
        expect((await getWorkflowRun({ accountId: seeded.accountId, runId: seeded.runId })).run.revision).toBe(3);
    });

    it("pauses queued work directly and resumes by requeueing without its old claim", async () => {
        const seeded = await seed();
        const runId = randomUUID();
        await admitWorkflowRun({ ...seeded, runId, origin: { kind: "direct" }, acceptedEnvelope: await acceptedEnvelope({ ...seeded, runId }) });
        const dueAt = (await db.automationRun.findUniqueOrThrow({ where: { id: runId } })).dueAt;
        await expect(pauseWorkflowRun({ accountId: seeded.accountId, runId, expectedRevision: 0 })).resolves.toMatchObject({ run: { state: "paused", revision: 1 } });
        await db.automationRun.update({ where: { id: runId }, data: { claimedByMachineId: seeded.machineId, claimedAt: new Date(), leaseExpiresAt: new Date(Date.now() + 60_000) } });
        await expect(resumeWorkflowRunBoundary({ accountId: seeded.accountId, runId, expectedRevision: 1 })).resolves.toMatchObject({ run: { state: "queued", revision: 2 } });
        expect(await db.automationRun.findUniqueOrThrow({ where: { id: runId }, select: { dueAt: true, claimedByMachineId: true, claimedAt: true, leaseExpiresAt: true } }))
            .toEqual({ dueAt, claimedByMachineId: null, claimedAt: null, leaseExpiresAt: null });
    });

    it.each([
        ["interrupted", "interrupted", "A workflow was interrupted", "Open it to choose how to continue."],
        ["failed", "failed", "Workflow failed", "Open it to see what went wrong."],
        ["succeeded", "completed", "Workflow completed", "Open it to see the result."],
        ["outcome_uncertain", "outcome_uncertain", "A workflow needs attention", "Its outcome could not be confirmed."],
        ["paused", "paused", "Workflow paused", "A workflow paused."],
        ["review", "review_required", "A workflow needs you", "Open it to see what's waiting for you."],
        ["declined", null, "", ""],
        ["cancelled", null, "", ""],
    ] as const)("tells the person once about a Run on a computer that may not read their phones (%s)", async (step, updateKind, title, body) => {
        for (const accessClass of ["restricted", "full"] as const) {
            const seeded = await seedPendingAdmission();
            await db.machine.update({ where: { id: seeded.machineId }, data: { accessClass } });
            const token = `ExponentPushToken[${randomUUID()}]`;
            await db.accountPushToken.create({ data: { accountId: seeded.accountId, token } });
            const parent = await db.automationRun.findUniqueOrThrow({ where: { id: seeded.runId } });
            sendPush.mockClear();
            if (step === "review") {
                await commitWorkflowInvocationFact({ ...seeded.fact, lifecycle: "waiting_for_review" });
                await commitWorkflowInvocationFact({ ...seeded.fact, expectedLifecycle: "waiting_for_review", lifecycle: "waiting_for_review" });
            } else {
                const state = step === "declined" ? "failed" : step;
                const transition = { ...seeded, parentAttempt: 1, state, checkpointEnvelope: parent.workflowCheckpointEnvelope!,
                    ...(step === "declined" ? { errorCode: "approval_rejected" } : {}) };
                await transitionWorkflowRun({ ...transition, expectedRevision: parent.revision });
                if (state === "interrupted") await transitionWorkflowRun({ ...transition, expectedRevision: parent.revision + 1 });
            }
            // A computer with the person's own sign-in reports it itself.
            const told = () => sendPush.mock.calls.flatMap(([messages]) => messages as { title?: string }[]).filter(({ title }) => title);
            if (accessClass === "restricted" && updateKind) await vi.waitFor(() => expect(told()).not.toEqual([]));
            else await new Promise(resolve => setTimeout(resolve, 50));
            expect(told()).toEqual(accessClass === "full" || !updateKind ? [] : [expect.objectContaining({ to: token, title, body,
                data: { topic: "workflow_run_update", runId: seeded.runId, updateKind, accountId: seeded.accountId } })]);
        }
    });

    it("keeps quiet about a Run on a Restricted computer when the person turned that alert off", async () => {
        const seeded = await seedPendingAdmission();
        await db.machine.update({ where: { id: seeded.machineId }, data: { accessClass: "restricted" } });
        await db.accountPushToken.create({ data: { accountId: seeded.accountId, token: `ExponentPushToken[${randomUUID()}]` } });
        const policy = deriveAccountRemoteAlertPolicyV1({ sessionRemoteAlertsEnabled: true,
            attentionDeliveryPolicyV1: { events: { user_action_request: { enabled: false } } } });
        await db.account.update({ where: { id: seeded.accountId }, data: { remoteAlertPolicy: { settingsVersion: 0, policy } } });
        sendPush.mockClear();
        await commitWorkflowInvocationFact({ ...seeded.fact, lifecycle: "waiting_for_review" });
        const parent = await db.automationRun.findUniqueOrThrow({ where: { id: seeded.runId } });
        await transitionWorkflowRun({ ...seeded, parentAttempt: 1, state: "failed", checkpointEnvelope: parent.workflowCheckpointEnvelope!,
            expectedRevision: parent.revision });
        const told = () => sendPush.mock.calls.flatMap(([messages]) => messages as { title?: string }[]).flatMap(({ title }) => title ?? []);
        await vi.waitFor(() => expect(told()).not.toEqual([]));
        expect(told()).toEqual(["Workflow failed"]);
    });

    it.each([["succeeded", null, []], ["succeeded", "first_needs_you", []], ["succeeded", "run_settled", ["Workflow completed"]],
        ["failed", null, ["Workflow failed"]]] as const)(
        "follows the person's choice for a Run they follow on a Restricted computer (%s, once: %s)", async (state, once, expected) => {
        const seeded = await seedPendingAdmission();
        await db.machine.update({ where: { id: seeded.machineId }, data: { accessClass: "restricted" } });
        await db.accountPushToken.create({ data: { accountId: seeded.accountId, token: `ExponentPushToken[${randomUUID()}]` } });
        await db.accountSessionFollow.create({ data: { accountId: seeded.accountId, sourceWorkflowRunId: seeded.runId,
            sourceKey: sourceKeyForSessionFollowSourceV1({ kind: "workflow_run", runId: seeded.runId }),
            followPolicy: serializeFollowPolicyV1({ preset: "custom", events: { finished: { delivery: "off" }, failed_or_stopped: { delivery: "interrupt" } } }),
            ...(once ? { notifyOnce: JSON.stringify({ v: 1, intents: [{ state: "armed", once: { kind: once }, baseline: { original: null } }] }) } : {}) } });
        sendPush.mockClear();
        const parent = await db.automationRun.findUniqueOrThrow({ where: { id: seeded.runId } });
        await transitionWorkflowRun({ ...seeded, parentAttempt: 1, state, checkpointEnvelope: parent.workflowCheckpointEnvelope!,
            expectedRevision: parent.revision });
        const told = () => sendPush.mock.calls.flatMap(([messages]) => messages as { title?: string }[]).flatMap(({ title }) => title ?? []);
        if (expected.length > 0) await vi.waitFor(() => expect(told()).not.toEqual([]));
        else await new Promise(resolve => setTimeout(resolve, 200));
        expect(told()).toEqual(expected);
    });

    it("offers boundary Resume for a paused Run that never needed a checkpoint", () => {
        expect(deriveWorkflowRunAvailability({ state: "paused", workflowCustodyState: "pending",
            hasExecution: false })).toMatchObject({ resumeBoundary: true });
    });

    it("offers explicit frontier Continue after native completion without requeueing its observation", async () => {
        const seeded = await seed();
        const runId = randomUUID();
        const rootId = randomUUID();
        const stableId = randomUUID();
        const nativeId = randomUUID();
        const authored: WorkflowDefinitionV1 = { ...definition, blocks: [{ kind: 'parallel', id: 'stable', failurePolicy: 'collect_outcomes',
            branches: [{ id: 'settled', blocks: [{ ...definition.blocks[0]!, id: 'settled-leaf' }] }] },
            ...['native', 'following'].map(id => ({ ...definition.blocks[0]!, id }))] };
        await admitWorkflowRun({ ...seeded, runId, origin: { kind: "direct" },
            acceptedEnvelope: await acceptedEnvelope({ ...seeded, runId, definition: authored }) });
        const nativeProgress = { kind: "happier.workflow-progress.v1" as const, blockKind: "step" as const,
            invocationPath: { blockId: "native", scope: [] }, attempt: "0", logicalInvocationRecordId: nativeId,
            execution: { kind: "session" as const, sessionId: seeded.sessionId, localInputId: "exact-native-input" },
            reason: { code: "workflow_step_timeout" }, observationDeadline: { kind: "at" as const, expiresAt: "2026-01-01T00:00:00.000Z" } };
        const nativeEnvelope = (completed: boolean) => serializeWorkflowStoredContentEnvelopeV1(sealWorkflowProgressStoredEnvelopeV1({
            mode: "plain", binding: { v: 1, purpose: "invocation_progress", accountId: seeded.accountId, runId,
                recordId: nativeId, sequence: "2", parentRecordId: rootId, memberOrdinal: "1", attempt: "0" },
            progress: { ...nativeProgress, ...(completed ? { result: "native result" } : {}) } }));
        await db.workflowRunInvocation.createMany({ data: [
            { id: rootId, runId, sequence: 0n, parentRecordId: null, memberOrdinal: 0n, lifecycle: "running",
                contentEnvelope: progressEnvelope({ ...seeded, runId, id: rootId, sequence: 0n, parentRecordId: null, memberOrdinal: 0n }) },
            { id: stableId, runId, sequence: 1n, parentRecordId: rootId, memberOrdinal: 0n, lifecycle: "completed",
                contentEnvelope: progressEnvelope({ ...seeded, runId, id: stableId, sequence: 1n, parentRecordId: rootId, memberOrdinal: 0n, blockKind: "parallel", blockId: "stable", container: { kind: "parallel", nextBranchOrdinal: "1" }, result: "stable result" }) },
            { id: nativeId, runId, sequence: 2n, parentRecordId: rootId, memberOrdinal: 1n, lifecycle: "needs_attention", contentEnvelope: nativeEnvelope(false) },
            { id: randomUUID(), runId, sequence: 3n, parentRecordId: stableId, memberOrdinal: 0n, lifecycle: "cancelled", contentEnvelope: "settled-parallel-loser" },
        ] });
        await db.automationRun.update({ where: { id: runId }, data: { state: "running", revision: 6, attempt: 1,
            claimedByMachineId: seeded.machineId } });
        await transitionWorkflowRun({ ...seeded, runId, parentAttempt: 1, expectedRevision: 6, state: "interrupted",
            errorCode: "workflow_step_timeout", checkpointEnvelope: checkpointEnvelope(seeded.accountId, runId, rootId, 4n) });
        expect((await getWorkflowRun({ ...seeded, runId })).run).toMatchObject({
            state: "interrupted", errorCode: "workflow_step_timeout", availability: { resumeBoundary: false },
        });
        const stable = await db.workflowRunInvocation.findUniqueOrThrow({ where: { id: stableId } });
        const observation = await commitWorkflowInvocationFactOwner({ ...seeded, runId, invocationId: nativeId, invocationAttempt: 0n,
            expectedRevision: 7, expectedContentRevision: 0n, expectedLifecycle: "needs_attention", lifecycle: "completed",
            resolution: "observed_terminal_execution", contentEnvelope: nativeEnvelope(true), accountCurrentness: await accountCurrentness(seeded.accountId) });
        const completed = await db.workflowRunInvocation.findUniqueOrThrow({ where: { id: nativeId } });
        expect((await getWorkflowRun({ ...seeded, runId })).run).toMatchObject({ state: "interrupted", revision: observation.parentRevision,
            availability: { resumeBoundary: true } });
        const listed = await listWorkflowRuns({ accountId: seeded.accountId, pageByteLimit: 64_000 });
        expect(listed.runs.find(run => run.id === runId)).toMatchObject({
            state: "interrupted", errorCode: "workflow_step_timeout", availability: { resumeBoundary: true },
        });
        await expect(resumeWorkflowRunBoundary({ ...seeded, runId, expectedRevision: observation.parentRevision - 1 })).rejects.toMatchObject({ code: "currentness_conflict" });
        await expect(resumeWorkflowRunBoundary({ ...seeded, runId, expectedRevision: observation.parentRevision })).resolves.toMatchObject({ run: { state: "queued", revision: observation.parentRevision + 1 } });
        await expect(resumeWorkflowRunBoundary({ ...seeded, runId, expectedRevision: observation.parentRevision })).rejects.toMatchObject({ code: "currentness_conflict" });
        expect(await db.automationRun.findUniqueOrThrow({ where: { id: runId } })).toMatchObject({
            workflowResumeRequestedRevision: observation.parentRevision + 1, errorCode: null,
        });
        expect(await db.workflowRunInvocation.findUniqueOrThrow({ where: { id: nativeId } })).toEqual(completed);
        expect(await db.workflowRunInvocation.findUniqueOrThrow({ where: { id: stableId } })).toEqual(stable);
        expect(await db.workflowRunInvocation.count({ where: { runId } })).toBe(4);
    });

    it("inherits settled native slots across recovered parents and refuses a newer unsettled slot", async () => {
        const seeded = await seed();
        const runId = randomUUID();
        await admitWorkflowRun({ ...seeded, runId, origin: { kind: "direct" }, acceptedEnvelope: await acceptedEnvelope({ ...seeded, runId }) });
        const [root0, frame0, leaf0, root1, frame1, leaf1, root2, frame2] = Array.from({ length: 8 }, () => randomUUID()) as [string, string, string, string, string, string, string, string];
        const indexed = [
            { id: root0, parentRecordId: null, memberOrdinal: 0n, attempt: 0n, lifecycle: "superseded" },
            { id: frame0, parentRecordId: root0, memberOrdinal: 0n, attempt: 0n, lifecycle: "superseded" },
            { id: leaf0, parentRecordId: frame0, memberOrdinal: 0n, attempt: 0n, lifecycle: "completed" },
            { id: root1, parentRecordId: null, memberOrdinal: 0n, attempt: 1n, lifecycle: "superseded" },
            { id: frame1, parentRecordId: root1, memberOrdinal: 0n, attempt: 1n, lifecycle: "superseded" },
            { id: leaf1, parentRecordId: frame1, memberOrdinal: 1n, attempt: 0n, lifecycle: "completed" },
            { id: root2, parentRecordId: null, memberOrdinal: 0n, attempt: 2n, lifecycle: "running" },
            { id: frame2, parentRecordId: root2, memberOrdinal: 0n, attempt: 2n, lifecycle: "running" },
        ];
        await db.workflowRunInvocation.createMany({ data: indexed.map((row, sequence) => ({ ...row, runId, sequence: BigInt(sequence), contentEnvelope: "private-progress-is-not-needed" })) });
        await db.automationRun.update({ where: { id: runId }, data: { state: "interrupted", revision: 7 } });
        expect((await getWorkflowRun({ ...seeded, runId })).run.availability.resumeBoundary).toBe(true);
        const otherRunId = randomUUID();
        const otherRootId = randomUUID();
        await admitWorkflowRun({ ...seeded, runId: otherRunId, origin: { kind: "direct" }, acceptedEnvelope: await acceptedEnvelope({ ...seeded, runId: otherRunId }) });
        await db.workflowRunInvocation.createMany({ data: [
            { id: otherRootId, runId: otherRunId, sequence: 0n, parentRecordId: null, memberOrdinal: 0n, lifecycle: "running", contentEnvelope: "opaque-root" },
            { id: randomUUID(), runId: otherRunId, sequence: 1n, parentRecordId: otherRootId, memberOrdinal: 0n, lifecycle: "completed", contentEnvelope: "opaque-leaf" },
        ] });
        await db.automationRun.update({ where: { id: otherRunId }, data: { state: "interrupted" } });
        const metadataReads: unknown[] = [];
        const stopObserving = observeSqliteRequests({ before(request) {
            if (request.model !== "WorkflowRunInvocation" || request.action !== "findMany") return;
            const args = request.args;
            if (args && typeof args === "object" && "select" in args && args.select && typeof args.select === "object"
                && "lifecycle" in args.select && !("contentEnvelope" in args.select)) metadataReads.push(args);
        } });
        try {
            const listed = await listWorkflowRuns({ accountId: seeded.accountId, pageByteLimit: 64_000 });
            expect(listed.runs.filter(run => run.id === runId || run.id === otherRunId).map(run => run.availability.resumeBoundary)).toEqual([true, true]);
            expect(metadataReads).toHaveLength(1);
            expect(metadataReads[0]).toMatchObject({ where: { runId: { in: expect.arrayContaining([runId, otherRunId]) } } });
        } finally { stopObserving(); }
        await db.workflowRunInvocation.update({ where: { id: leaf1 }, data: { lifecycle: "superseded" } });
        await db.workflowRunInvocation.create({ data: { id: randomUUID(), runId, sequence: 8n,
            parentRecordId: frame1, memberOrdinal: 1n, attempt: 1n, lifecycle: "pending", contentEnvelope: "newer-current-slot" } });
        expect((await getWorkflowRun({ ...seeded, runId })).run.availability.resumeBoundary).toBe(false);
        await expect(resumeWorkflowRunBoundary({ ...seeded, runId, expectedRevision: 7 })).rejects.toMatchObject({ code: "ineligible_state" });
        expect(await db.automationRun.findUniqueOrThrow({ where: { id: runId } })).toMatchObject({ state: "interrupted", revision: 7, workflowResumeRequestedRevision: null });
    });

    it.each(['pending', 'running', 'failed', 'cancelled', 'needs_attention', 'outcome_uncertain', 'waiting_for_approval'] as const)(
        "refuses frontier Continue while the current native slot is %s despite historical completion", async lifecycle => {
        const seeded = await seed();
        const runId = randomUUID();
        const rootId = randomUUID();
        await admitWorkflowRun({ ...seeded, runId, origin: { kind: "direct" }, acceptedEnvelope: await acceptedEnvelope({ ...seeded, runId }) });
        await db.workflowRunInvocation.createMany({ data: [
            { id: rootId, runId, sequence: 0n, parentRecordId: null, memberOrdinal: 0n, lifecycle: "running", contentEnvelope: "opaque-root" },
            { id: randomUUID(), runId, sequence: 1n, parentRecordId: rootId, memberOrdinal: 0n, attempt: 0n, lifecycle: "superseded", contentEnvelope: "opaque-history" },
            { id: randomUUID(), runId, sequence: 2n, parentRecordId: rootId, memberOrdinal: 0n, attempt: 1n, lifecycle, contentEnvelope: "opaque-current" },
            { id: randomUUID(), runId, sequence: 3n, parentRecordId: rootId, memberOrdinal: 1n, attempt: 0n, lifecycle: "completed", contentEnvelope: "unrelated-completed-slot" },
        ] });
        await db.automationRun.update({ where: { id: runId }, data: { state: "interrupted", revision: 7 } });
        expect((await getWorkflowRun({ ...seeded, runId })).run.availability.resumeBoundary).toBe(false);
        await expect(resumeWorkflowRunBoundary({ ...seeded, runId, expectedRevision: 7 })).rejects.toMatchObject({ code: "ineligible_state" });
        expect(await db.automationRun.findUniqueOrThrow({ where: { id: runId } })).toMatchObject({ state: "interrupted", revision: 7, workflowResumeRequestedRevision: null });
    });

    it.each([
        { origin: "direct", mode: "plain" },
        { origin: "direct", mode: "e2ee" },
        { origin: "automation", mode: "plain" },
    ] as const)("records keyless Resume under CAS and consumes it once in the worker claim ($origin, $mode)", async ({ origin, mode }) => {
        const seeded = await seed();
        const runId = randomUUID();
        if (mode === "e2ee") {
            const recoverySecret = tweetnacl.randomBytes(32);
            const signing = tweetnacl.sign.keyPair.fromSeed(recoverySecret);
            const contentPublicKey = new Uint8Array(tweetnacl.box.keyPair().publicKey);
            await db.account.update({ where: { id: seeded.accountId }, data: {
                publicKey: Buffer.from(signing.publicKey).toString("hex"), encryptionMode: "e2ee", contentPublicKey,
                contentPublicKeySig: signAccountContentKeyBindingV1({ accountSigningSecretKey: signing.secretKey, contentPublicKey }),
            } });
            await enrollE2eeFixtureAccount(seeded.accountId, recoverySecret);
            await db.machine.update({ where: { id: seeded.machineId }, data: {
                metadata: 'encrypted-machine-metadata', dataEncryptionKey: null,
            } });
        }
        const directSnapshot = mode === "plain"
            ? await acceptedEnvelope({ ...seeded, runId })
            : await encryptedAcceptedEnvelope({ ...seeded, runId });
        await admitWorkflowRun({ ...seeded, runId, origin: { kind: "direct" },
            acceptedEnvelope: directSnapshot,
            ...(mode === "e2ee" ? { recipientKeyEnvelopes: [await encryptedRunOwnerEnvelope(seeded.accountId)] } : {}),
        });
        const stored = await db.automationRun.findUniqueOrThrow({ where: { id: runId },
            select: { workflowAcceptedSnapshotEnvelope: true, executionInputEnvelope: true } });
        expect(stored.workflowAcceptedSnapshotEnvelope).toBe(directSnapshot);
        const duplicateSnapshotBytes = Buffer.byteLength(stored.executionInputEnvelope ?? "");
        expect(duplicateSnapshotBytes, `direct admission (one row, ${Buffer.byteLength(directSnapshot)} accepted snapshot bytes)`).toBe(0);
        if (origin === "automation") {
            const automation = await db.automation.create({ data: { accountId: seeded.accountId,
                name: "Resumed workflow", targetType: null, templateCiphertext: workflowDefinitionEnvelope() } });
            await db.automationRun.update({ where: { id: runId }, data: {
                originKind: "automation", automationId: automation.id, causeKind: "manual", causeOccurredAt: new Date(),
                executionInputEnvelope: workflowDefinitionEnvelope(),
                workflowAcceptedSnapshotEnvelope: await acceptedEnvelope({ ...seeded, runId, automationId: automation.id }),
            } });
        }
        await pauseWorkflowRun({ ...seeded, runId, expectedRevision: 0 });
        await expect(resumeWorkflowRunBoundary({ ...seeded, runId, expectedRevision: 0 }))
            .rejects.toMatchObject({ code: "currentness_conflict" });
        expect(await db.automationRun.findUniqueOrThrow({ where: { id: runId } }))
            .toMatchObject({ state: "paused", revision: 1, workflowResumeRequestedRevision: null });
        await resumeWorkflowRunBoundary({ ...seeded, runId, expectedRevision: 1 });
        expect(await db.automationRun.findUniqueOrThrow({ where: { id: runId } }))
            .toMatchObject({ state: "queued", revision: 2, workflowResumeRequestedRevision: 2 });
        const unassigned = await db.machine.create({ data: { id: randomUUID(), accountId: seeded.accountId, metadata: "{}" } });
        expect((await claimAutomationRun({ ...seeded, machineId: unassigned.id, leaseDurationMs: 60_000,
            recipeFeaturePolicy: { workflowsEnabled: true } })).run).toBeNull();
        expect(await db.automationRun.findUniqueOrThrow({ where: { id: runId } }))
            .toMatchObject({ state: "queued", revision: 2, workflowResumeRequestedRevision: 2 });
        const installationId = await readMachineInstallationId(seeded.machineId);
        await db.machine.update({ where: { id: seeded.machineId }, data: {
            installationId, installationPublicKey: new Uint8Array(tweetnacl.sign.keyPair().publicKey),
        } });
        const claimRequest = { machineInstallationId: installationId, nonce: randomUUID(), expiresAt: new Date(Date.now() + 60_000) };
        const claimed = await claimAutomationRun({ ...seeded, leaseDurationMs: 60_000,
            recipeFeaturePolicy: { workflowsEnabled: true }, claimRequest });
        const noClaimContext = claimed.run === null ? JSON.stringify({
            currentness: await accountCurrentness(seeded.accountId),
            now: new Date(),
            run: await db.automationRun.findUniqueOrThrow({ where: { id: runId }, select: {
                state: true, revision: true, dueAt: true, workflowCustodyState: true,
                workflowResumeRequestedRevision: true, assignments: { select: { machineId: true } },
            } }),
            machine: await db.machine.findUniqueOrThrow({ where: { id: seeded.machineId }, select: {
                installationId: true, revokedAt: true, replacedByMachineId: true,
            } }),
        }) : undefined;
        expect(toAutomationV3WorkerClaimResponse(claimed).run, noClaimContext)
            .toMatchObject({ id: runId, workflowResumeRequestedRevision: 2 });
        expect(await db.automationRun.findUniqueOrThrow({ where: { id: runId } }))
            .toMatchObject({ state: "claimed", workflowResumeRequestedRevision: null });
        const replayed = await claimAutomationRun({ ...seeded, leaseDurationMs: 60_000,
            recipeFeaturePolicy: { workflowsEnabled: true }, claimRequest });
        const { accountCurrentness: claimedWitness, ...claimedResponse } = toAutomationV3WorkerClaimResponse(claimed);
        const { accountCurrentness: replayedWitness, ...replayedResponse } = toAutomationV3WorkerClaimResponse(replayed);
        expect(projectNativeJsonValueForTransport(replayedResponse)).toEqual(projectNativeJsonValueForTransport(claimedResponse));
        if (!claimedWitness || !replayedWitness) throw new Error("Claim replay must retain Account content identity");
        expect(sameAutomationAccountContentIdentityV1(claimedWitness, replayedWitness)).toBe(true);
        await db.automationRun.update({ where: { id: runId }, data: { leaseExpiresAt: new Date(0) } });
        const reclaimed = await claimAutomationRun({ ...seeded, leaseDurationMs: 60_000,
            recipeFeaturePolicy: { workflowsEnabled: true } });
        expect(toAutomationV3WorkerClaimResponse(reclaimed).run).toMatchObject({ id: runId });
        expect(toAutomationV3WorkerClaimResponse(reclaimed).run).not.toHaveProperty("workflowResumeRequestedRevision");
    });

    it.each(["pause", "cancel"] as const)("supersedes an unclaimed Resume with %s", async (control) => {
        const seeded = await seed();
        const runId = randomUUID();
        await admitWorkflowRun({ ...seeded, runId, origin: { kind: "direct" }, acceptedEnvelope: await acceptedEnvelope({ ...seeded, runId }) });
        await pauseWorkflowRun({ ...seeded, runId, expectedRevision: 0 });
        await resumeWorkflowRunBoundary({ ...seeded, runId, expectedRevision: 1 });
        await (control === "pause" ? pauseWorkflowRun : cancelWorkflowRun)({ ...seeded, runId, expectedRevision: 2 });
        expect(await db.automationRun.findUniqueOrThrow({ where: { id: runId } }))
            .toMatchObject({ state: control === "pause" ? "paused" : "cancelled", workflowResumeRequestedRevision: null });
    });

    it.each(["direct", "automation"] as const)("reclaims expired pause_requested %s custody and renews only the exact claim before Resume", async (origin) => {
        const seeded = await seedPendingAdmission();
        if (origin === "automation") {
            const automation = await db.automation.create({ data: { accountId: seeded.accountId,
                name: "Paused workflow", targetType: null, templateCiphertext: workflowDefinitionEnvelope() }, select: { id: true } });
            await db.automationRun.update({ where: { id: seeded.runId }, data: {
                originKind: "automation", automationId: automation.id,
                causeKind: "manual", causeOccurredAt: new Date(),
                executionInputEnvelope: workflowDefinitionEnvelope(),
                workflowAcceptedSnapshotEnvelope: await acceptedEnvelope({ ...seeded, automationId: automation.id }),
            } });
        }
        await commitWorkflowInvocationFact(seeded.fact);
        await pauseWorkflowRun({ accountId: seeded.accountId, runId: seeded.runId, expectedRevision: 2 });
        await db.automationRun.update({ where: { id: seeded.runId }, data: { leaseExpiresAt: null } });
        const claim = () => claimAutomationRun({ accountId: seeded.accountId, machineId: seeded.machineId,
            leaseDurationMs: 30_000, recipeFeaturePolicy: { workflowsEnabled: true } });
        expect((await claim()).run).toBeNull();
        await db.automationRun.update({ where: { id: seeded.runId }, data: { leaseExpiresAt: new Date(Date.now() + 60_000) } });
        expect((await claim()).run).toBeNull();
        await db.automationRun.update({ where: { id: seeded.runId }, data: { leaseExpiresAt: new Date(Date.now() - 1_000) } });
        const reclaimed = await claim();
        expect(reclaimed.run).toMatchObject({ id: seeded.runId, state: "pause_requested", attempt: 2, revision: 4 });
        expect(toAutomationV3WorkerClaimResponse(reclaimed, seeded.accountId)).toMatchObject({
            run: { id: seeded.runId, recipeKind: "workflow-v2", attempt: 2, revision: 4 },
        });
        const heartbeat = { accountId: seeded.accountId, runId: seeded.runId, machineId: seeded.machineId,
            attempt: 2, leaseDurationMs: 30_000 };
        await expect(heartbeatAutomationRun({ ...heartbeat, attempt: 1 })).resolves.toMatchObject({ ok: false });
        await expect(heartbeatAutomationRun({ ...heartbeat, machineId: randomUUID() })).resolves.toMatchObject({ ok: false });
        await expect(heartbeatAutomationRun(heartbeat)).resolves.toMatchObject({ ok: true });
        await expect(commitWorkflowInvocationFact({ ...seeded.fact, parentAttempt: 2, expectedLifecycle: "admitting" }))
            .rejects.toMatchObject({ code: "currentness_conflict" });
        await expect(commitWorkflowInvocationFact({ ...seeded.fact, parentAttempt: 1,
            expectedLifecycle: "admitting", lifecycle: "completed" })).rejects.toMatchObject({ code: "currentness_conflict" });
        await expect(commitWorkflowInvocationFact({ ...seeded.fact, parentAttempt: 2,
            expectedLifecycle: "admitting", lifecycle: "completed" })).resolves.toMatchObject({ lifecycle: "completed" });
        expect((await getWorkflowRun({ accountId: seeded.accountId, runId: seeded.runId })).run.revision).toBe(4);
        await transitionWorkflowRun({ accountId: seeded.accountId, runId: seeded.runId, machineId: seeded.machineId,
            parentAttempt: 2, expectedRevision: 4, state: "paused",
            checkpointEnvelope: checkpointEnvelope(seeded.accountId, seeded.runId, seeded.rootId, 2n) });
        await expect(resumeWorkflowRunBoundary({ accountId: seeded.accountId, runId: seeded.runId, expectedRevision: 5 }))
            .resolves.toMatchObject({ run: { state: "queued", revision: 6 } });
        await expect(heartbeatAutomationRun(heartbeat)).resolves.toMatchObject({ ok: false });
    });

    it.each(["running", "pause_requested", "cancel_requested"] as const)("writes the exact terminal leaf and its frontier together only while admission is open (%s)", async (control) => {
        const seeded = await seedPendingAdmission(control === "running", 0);
        await commitWorkflowInvocationFact(seeded.fact);
        const before = await getWorkflowRun({ accountId: seeded.accountId, runId: seeded.runId });
        const nextCheckpoint = checkpointEnvelope(seeded.accountId, seeded.runId, seeded.rootId, 2n, 1);
        const contentEnvelope = progressEnvelope({ ...seeded, id: seeded.invocationId, parentRecordId: seeded.rootId,
            sequence: 1n, memberOrdinal: 0n, result: "completed on the current worker" });
        if (control === "pause_requested") await pauseWorkflowRun({ ...seeded, expectedRevision: before.run.revision });
        const terminalFact = { ...seeded.fact, expectedLifecycle: "admitting", lifecycle: "completed",
            contentEnvelope,
            frontier: { expectedParentRevision: before.run.revision, checkpointEnvelope: nextCheckpoint } } as const;
        if (control === "running") {
            const keyPair = tweetnacl.sign.keyPair();
            const installationId = await readMachineInstallationId(seeded.machineId);
            await db.machine.update({ where: { id: seeded.machineId }, data: { installationPublicKey: new Uint8Array(keyPair.publicKey) } });
            const { app, headers } = await createReviewStorageApp(seeded.accountId);
            const path = "/v3/automations/runs/workflow-storage";
            const body = { operation: "invocations.fact", publisherMachineId: seeded.machineId, runId: seeded.runId,
                parentAttempt: terminalFact.parentAttempt, accountCurrentness: await accountCurrentness(seeded.accountId),
                invocationId: seeded.invocationId, invocationAttempt: "0", expectedContentRevision: "1",
                expectedLifecycle: terminalFact.expectedLifecycle, lifecycle: terminalFact.lifecycle, contentEnvelope, frontier: terminalFact.frontier };
            try {
                const committed = await app.inject({ method: "POST", url: path, headers: { ...headers,
                    [PLUGIN_INSTALLATION_MANIFEST_PUBLISHER_HEADER_V1]: createSignedPluginInstallationPublisherHeader({
                        keyPair, machineId: seeded.machineId, installationId, path, body }),
                }, payload: body });
                expect(committed.statusCode, committed.body).toBe(200);
                expect(committed.json()).toMatchObject({ lifecycle: "completed", parentRevision: before.run.revision + 1,
                    frontierCommitted: { originSessionId: seeded.sessionId, attentionRequired: false } });
            } finally { await app.close(); }
        } else if (control === "cancel_requested") {
            await expect(cancelWorkflowRun({ ...seeded, expectedRevision: before.run.revision }))
                .resolves.toMatchObject({ intent: "cancel_requested" });
            await expect(commitWorkflowInvocationFact(terminalFact)).rejects.toMatchObject({ code: "currentness_conflict" });
        } else {
            const committed = await commitWorkflowInvocationFact(terminalFact);
            expect(committed.lifecycle).toBe("completed");
            expect(committed.frontierCommitted).toBeUndefined();
        }
        await expect(getWorkflowRun({ accountId: seeded.accountId, runId: seeded.runId })).resolves.toMatchObject({
            run: { state: control === "cancel_requested" ? "running" : control },
            checkpointEnvelope: control === "running" ? nextCheckpoint : before.checkpointEnvelope,
        });
        if (control !== "cancel_requested") await expect(getWorkflowRunInvocation({ ...seeded })).resolves.toMatchObject({
            invocation: { index: { lifecycle: "completed" }, contentEnvelope },
        });
    });

    it.each(["running", "pause_requested", "cancel_requested"] as const)("fences signed structural running admission with the existing input predicate (%s)", async (control) => {
        const seeded = await seedPendingAdmission();
        const { accountId, runId, rootId, machineId } = seeded;
        const keyPair = tweetnacl.sign.keyPair();
        const installationId = await readMachineInstallationId(machineId);
        await db.machine.update({ where: { id: machineId }, data: { installationPublicKey: new Uint8Array(keyPair.publicKey) } });
        const { app, headers } = await createReviewStorageApp(accountId);
        const path = "/v3/automations/runs/workflow-storage";
        const invocationId = randomUUID();
        const sequence = 2n;
        const memberOrdinal = 1n;
        const contentEnvelope = progressEnvelope({ accountId, runId, id: invocationId, sequence, parentRecordId: rootId,
            memberOrdinal, blockKind: "parallel", container: { kind: "parallel", nextBranchOrdinal: "0" } });
        const checkpoint = checkpointEnvelope(accountId, runId, rootId, 3n);
        try {
            if (control === "pause_requested") await pauseWorkflowRun({ accountId, runId, expectedRevision: 2 });
            if (control === "cancel_requested") await cancelWorkflowRun({ accountId, runId, expectedRevision: 2 });
            const before = await getWorkflowRun({ accountId, runId });
            const body = { operation: "invocations.admit", publisherMachineId: machineId, runId, parentAttempt: 1,
                expectedRevision: before.run.revision, accountCurrentness: await accountCurrentness(accountId), checkpointEnvelope: checkpoint,
                invocations: [{ id: invocationId, sequence: sequence.toString(), parentRecordId: rootId,
                    memberOrdinal: memberOrdinal.toString(), lifecycle: "running", contentEnvelope }] };
            const admit = () => app.inject({ method: "POST", url: path, headers: { ...headers,
                [PLUGIN_INSTALLATION_MANIFEST_PUBLISHER_HEADER_V1]: createSignedPluginInstallationPublisherHeader({
                    keyPair, machineId, installationId, path, body }),
            }, payload: body });
            const response = await admit();
            if (control === "running") {
                expect(response.statusCode, response.body).toBe(200);
                expect(response.json()).toMatchObject({ disposition: "created", parentRevision: before.run.revision + 1,
                    invocations: [{ id: invocationId, lifecycle: "running", contentRevision: "0" }] });
                const replay = await admit();
                expect(replay.statusCode, replay.body).toBe(200);
                expect(replay.json()).toMatchObject({ disposition: "existing", parentRevision: before.run.revision + 1 });
                await expect(getWorkflowRunInvocation({ accountId, runId, invocationId })).resolves.toMatchObject({
                    invocation: { index: { lifecycle: "running" }, contentEnvelope },
                });
                await expect(getWorkflowRun({ accountId, runId })).resolves.toMatchObject({ checkpointEnvelope: checkpoint });
            } else {
                expect(response.statusCode, response.body).toBe(409);
                await expect(getWorkflowRunInvocation({ accountId, runId, invocationId })).rejects.toMatchObject({ code: "run_not_found" });
                await expect(getWorkflowRun({ accountId, runId })).resolves.toMatchObject({ checkpointEnvelope: before.checkpointEnvelope });
            }
        } finally { await app.close(); }
    });

    it("pages exact invocation IDs with bound progress and excludes unrelated history", async () => {
        const seeded = await seedPendingAdmission();
        const { accountId, runId, rootId, invocationId } = seeded;
        const { app, headers } = await createReviewStorageApp(accountId);
        const path = "/v3/automations/runs/workflow-storage";
        const body = { operation: "invocations.list", runId, invocationIds: [invocationId, rootId], progressEnvelopes: true, limit: 1,
            pageByteLimit: EXTERNAL_ACTION_RESPONSE_MAX_SERIALIZED_BYTES };
        const list = (payload: typeof body & { cursor?: string }) => app.inject({ method: "POST", url: path, headers, payload });
        try {
            const first = await list(body);
            expect(first.statusCode, first.body).toBe(200);
            const { nextCursor, ...page } = first.json();
            expect(typeof nextCursor).toBe("string");
            expect(page.invocations.map((row: { id: string }) => row.id)).toEqual([rootId]);
            expect(Object.keys(page.progressEnvelopesByInvocationId)).toEqual([rootId]);
            const changed = await list({ ...body, invocationIds: [rootId], cursor: nextCursor });
            expect(changed.statusCode, changed.body).toBe(422);
            expect(changed.json()).toMatchObject({ error: "invalid_input" });
            const rest = await list({ ...body, invocationIds: [rootId, invocationId], cursor: nextCursor });
            expect(rest.statusCode, rest.body).toBe(200);
            expect(rest.json()).toMatchObject({ invocations: [{ id: invocationId, lifecycle: "pending" }],
                progressEnvelopesByInvocationId: { [invocationId]: seeded.fact.contentEnvelope } });
            const selected = await list({ ...body, invocationIds: [invocationId] });
            expect(selected.statusCode, selected.body).toBe(200);
            expect(selected.json().invocations.map((row: { id: string }) => row.id)).toEqual([invocationId]);
        } finally { await app.close(); }
    });

    it("withdraws the original origin input after the paused lease is reclaimed", async () => {
        const seeded = await seedPendingAdmission(true);
        const envelope = serializeWorkflowStoredContentEnvelopeV1(sealWorkflowProgressStoredEnvelopeV1({
            mode: "plain",
            binding: { v: 1, purpose: "invocation_progress", accountId: seeded.accountId, runId: seeded.runId,
                recordId: seeded.invocationId, sequence: "1", parentRecordId: seeded.rootId, memberOrdinal: "0", attempt: "0" },
            progress: { kind: "happier.workflow-progress.v1", invocationPath: { blockId: "step", scope: [] },
                blockKind: "step", attempt: "0", logicalInvocationRecordId: seeded.invocationId,
                execution: { kind: "session", sessionId: seeded.sessionId, localInputId: "original-origin-input" } },
        }));
        await commitWorkflowInvocationFact({ ...seeded.fact, contentEnvelope: envelope });
        await pauseWorkflowRun({ ...seeded, expectedRevision: 2 });
        await db.automationRun.update({ where: { id: seeded.runId }, data: { leaseExpiresAt: new Date(0) } });
        const reclaimed = await claimAutomationRun({ accountId: seeded.accountId, machineId: seeded.machineId,
            leaseDurationMs: 30_000, recipeFeaturePolicy: { workflowsEnabled: true } });
        expect(reclaimed.run).toMatchObject({ id: seeded.runId, state: "pause_requested", attempt: 2, revision: 4 });

        const currentness = await accountCurrentness(seeded.accountId);
        const withdraw = () => workflowRunService.recordWorkflowRunOriginInputWithdrawn({
            accountId: seeded.accountId, originSessionId: seeded.sessionId, runId: seeded.runId,
            invocationRecordId: seeded.invocationId, expectedRevision: 4,
            accountCurrentness: currentness,
        });
        const result = await withdraw();
        expect(result.index).toMatchObject({ id: seeded.invocationId, attempt: "0", lifecycle: "pending" });
        await expect(withdraw()).resolves.toEqual(result);
        await expect(getWorkflowRunInvocation({ ...seeded, invocationId: seeded.invocationId })).resolves
            .toMatchObject({ invocation: { index: result.index, contentEnvelope: envelope } });
    });

    it("renews the exact pause_requested claim without advancing parent revision", async () => {
        const seeded = await seedPendingAdmission();
        await pauseWorkflowRun({ accountId: seeded.accountId, runId: seeded.runId, expectedRevision: 2 });
        await db.automationRun.update({ where: { id: seeded.runId }, data: { leaseExpiresAt: new Date(Date.now() + 60_000) } });
        const heartbeat = { accountId: seeded.accountId, runId: seeded.runId, machineId: seeded.machineId,
            attempt: 1, leaseDurationMs: 30_000 };
        await expect(heartbeatAutomationRun({ ...heartbeat, attempt: 0 })).resolves.toMatchObject({ ok: false });
        await expect(heartbeatAutomationRun({ ...heartbeat, machineId: randomUUID() })).resolves.toMatchObject({ ok: false });
        await expect(heartbeatAutomationRun(heartbeat)).resolves.toMatchObject({ ok: true });
        expect((await getWorkflowRun({ accountId: seeded.accountId, runId: seeded.runId })).run.revision).toBe(3);
    });

    it("does not require attention for unacknowledged origin delivery on settled work", async () => {
        const seeded = await seed();
        const settledRunId = randomUUID();
        const interruptedRunId = randomUUID();
        for (const runId of [settledRunId, interruptedRunId]) {
            await admitWorkflowRun({
                ...seeded,
                runId,
                origin: { kind: "direct" },
                acceptedEnvelope: await acceptedEnvelope({ ...seeded, runId }),
            });
        }
        await db.automationRun.update({
            where: { id: settledRunId },
            data: { state: "succeeded", workflowCustodyState: "settled", originDeliveryAckRevision: 0 },
        });
        await db.automationRun.update({
            where: { id: interruptedRunId },
            data: { state: "interrupted" },
        });

        const attention = await listWorkflowRuns({ accountId: seeded.accountId, attention: "required", pageByteLimit: EXTERNAL_ACTION_RESPONSE_MAX_SERIALIZED_BYTES });
        expect(attention.runs).toEqual([]);
        const all = await listWorkflowRuns({ accountId: seeded.accountId, pageByteLimit: EXTERNAL_ACTION_RESPONSE_MAX_SERIALIZED_BYTES });
        expect(all.runs.map((run) => run.id)).toContain(settledRunId);
        const settledObservation = await waitWorkflowRun({
            accountId: seeded.accountId,
            runId: settledRunId,
            timeoutSeconds: 0,
        });
        expect(settledObservation).toMatchObject({ observation: "terminal", run: { id: settledRunId } });
    });

    it.each(["account", "terminal"] as const)("reads, cancels, pulls and acks retained runs with ordinary %s credentials without a publisher", async (authTokenKind) => {
        const [{ auth }, { enableAuthentication }, { registerWorkflowRunStorageRoutes }] = await Promise.all([
            import("@/app/auth/auth"),
            import("@/app/api/utils/enableAuthentication"),
            import("@/app/api/routes/automations/registerWorkflowRunStorageRoutes"),
        ]);
        await auth.init();
        const seeded = await seed();
        const runId = randomUUID();
        await admitWorkflowRun({ ...seeded, runId, origin: { kind: "direct", originSessionId: seeded.sessionId },
            acceptedEnvelope: await acceptedEnvelope({ ...seeded, runId, originSessionId: seeded.sessionId }), resultDelivery: { kind: "originating_session" } });
        const token = await auth.createToken(seeded.accountId, undefined, { signIn: { none: "readiness" }, kind: authTokenKind, authority: authTokenKind === "account" ? "present_user" : "account_automation" });
        const app = Fastify().withTypeProvider<ZodTypeProvider>();
        app.setValidatorCompiler(validatorCompiler);
        app.setSerializerCompiler(serializerCompiler);
        enableAuthentication(app);
        registerWorkflowRunStorageRoutes(app);
        try {
            const read = await app.inject({ method: "POST", url: "/v3/automations/runs/workflow-storage", headers: { authorization: `Bearer ${token}` }, payload: { operation: "get", runId } });
            expect(read.statusCode).toBe(200);
            expect(read.json()).toMatchObject({ run: { id: runId }, acceptedEnvelope: await acceptedEnvelope({ ...seeded, runId, originSessionId: seeded.sessionId }) });
            const cancel = await app.inject({ method: "POST", url: "/v3/automations/runs/workflow-storage", headers: { authorization: `Bearer ${token}` }, payload: { operation: "cancel", runId, expectedRevision: 0 } });
            expect(cancel.statusCode).toBe(200);
            expect(await db.automationRun.findUnique({ where: { id: runId }, select: { state: true } })).toEqual({ state: "cancelled" });
            const pullInput = { operation: "delivery.pull", originSessionId: seeded.sessionId, pageByteLimit: EXTERNAL_ACTION_RESPONSE_MAX_SERIALIZED_BYTES };
            const pull = await app.inject({ method: "POST", url: "/v3/automations/runs/workflow-storage", headers: { authorization: `Bearer ${token}` }, payload: pullInput });
            expect(pull.statusCode).toBe(200);
            expect(pull.json()).toMatchObject({ runs: [{ run: { id: runId, originDeliveryAckRevision: 0 } }] });
            const ack = await app.inject({ method: "POST", url: "/v3/automations/runs/workflow-storage", headers: { authorization: `Bearer ${token}` }, payload: { operation: "delivery.ack", runId, revision: 1 } });
            expect(ack.statusCode).toBe(200);
            const afterAck = await app.inject({ method: "POST", url: "/v3/automations/runs/workflow-storage", headers: { authorization: `Bearer ${token}` }, payload: pullInput });
            expect(afterAck.json()).toMatchObject({ runs: [] });
        } finally {
            await app.close();
        }
    });

    it.each(["mode", "binding", "malformed"])("projects an unavailable list sidecar for a wrong accepted envelope %s without losing the row or cursor", async (mismatch) => {
        const seeded = await seed();
        const runId = randomUUID();
        const otherId = randomUUID();
        for (const id of [runId, otherId]) await admitWorkflowRun({ ...seeded, runId: id, origin: { kind: "direct" }, acceptedEnvelope: await acceptedEnvelope({ ...seeded, runId: id }) });
        const invalid = mismatch === "mode"
            ? await encryptedAcceptedEnvelope({ ...seeded, runId })
            : mismatch === "binding"
                ? await acceptedEnvelope({ ...seeded, runId: randomUUID() })
                : "not-a-stored-envelope".repeat(4096);
        await db.automationRun.update({ where: { id: runId }, data: { workflowAcceptedSnapshotEnvelope: invalid, createdAt: new Date("2030-01-01") } });
        await expect(getWorkflowRun({ accountId: seeded.accountId, runId })).rejects.toMatchObject({ code: mismatch === "mode" ? "content_unavailable" : "invalid_input" });
        const page = await listWorkflowRuns({ accountId: seeded.accountId, limit: 1, pageByteLimit: EXTERNAL_ACTION_RESPONSE_MAX_SERIALIZED_BYTES });
        expect(page.runs.map((run) => run.id)).toEqual([runId]);
        expect(page.acceptedEnvelopesByRunId).toEqual({ [runId]: null });
        expect(page.nextCursor).toBeTypeOf("string");
        const next = await listWorkflowRuns({ accountId: seeded.accountId, cursor: page.nextCursor, pageByteLimit: EXTERNAL_ACTION_RESPONSE_MAX_SERIALIZED_BYTES });
        expect(next.runs.map((run) => run.id)).toEqual([otherId]);
        expect(next.acceptedEnvelopesByRunId[otherId]).toBe(await acceptedEnvelope({ ...seeded, runId: otherId }));
        expect(await db.automationRun.findUnique({ where: { id: runId }, select: { workflowAcceptedSnapshotEnvelope: true } })).toEqual({ workflowAcceptedSnapshotEnvelope: invalid });
    });

    it("qualifies storage credentials through real signed provenance and denies worker authority to an ordinary Account", async () => {
        const [{ auth }, { enableAuthentication }, { registerWorkflowRunStorageRoutes }] = await Promise.all([
            import("@/app/auth/auth"), import("@/app/api/utils/enableAuthentication"), import("@/app/api/routes/automations/registerWorkflowRunStorageRoutes"),
        ]);
        const seeded = await seed();
        const runId = randomUUID();
        await admitWorkflowRun({ ...seeded, runId, origin: { kind: "direct" }, acceptedEnvelope: await acceptedEnvelope({ ...seeded, runId }) });
        const accountToken = await auth.createToken(seeded.accountId, undefined, { signIn: { none: "readiness" }, kind: "account", authority: "present_user" });
        const directoryToken = await auth.createToken(seeded.accountId, undefined, { signIn: { none: "readiness" }, kind: "account_directory", authority: "present_user" });
        const pat = await auth.createApiToken({ accountId: seeded.accountId, tokenId: randomUUID(), label: await preparePlainAccountApiTokenLabel(seeded.accountId, "Workflow qualification") });
        const runner = await createMaterializedEphemeralRunnerFixture();
        await expect(auth.verifyToken(runner.token)).resolves.toMatchObject({ authTokenKind: "ephemeral_session_runner" });
        const generator = await privacyKit.createPersistentTokenGenerator({ service: "handy", seed: String(process.env.HANDY_MASTER_SECRET) });
        const malformed = await generator.new({ user: seeded.accountId, extras: { tokenEpoch: 0, provenance: { v: 2, kind: "account", authority: "present_user" } } });
        const unknown = await generator.new({ user: seeded.accountId, extras: { tokenEpoch: 0, provenance: { v: 1, kind: "unknown", authority: "present_user" } } });
        const app = Fastify().withTypeProvider<ZodTypeProvider>();
        app.setValidatorCompiler(validatorCompiler);
        app.setSerializerCompiler(serializerCompiler);
        enableAuthentication(app);
        registerWorkflowRunStorageRoutes(app);
        try {
            for (const [token, status] of [[directoryToken, 403], [pat.token, 403], [runner.token, 403], [malformed, 401], [unknown, 401]] as const) {
                const response = await app.inject({ method: "POST", url: "/v3/automations/runs/workflow-storage", headers: { authorization: `Bearer ${token}` }, payload: { operation: "cancel", runId, expectedRevision: 0 } });
                expect(response.statusCode).toBe(status);
            }
            const worker = await app.inject({ method: "POST", url: "/v3/automations/runs/workflow-storage", headers: { authorization: `Bearer ${accountToken}` }, payload: { operation: "recovery.list", publisherMachineId: seeded.machineId, pageByteLimit: 4096 } });
            expect(worker.statusCode).toBe(401);
            expect(await db.automationRun.findUnique({ where: { id: runId }, select: { state: true, revision: true } })).toEqual({ state: "queued", revision: 0 });
        } finally {
            await app.close();
        }
    });

    it("authorizes external Action reads once through their exact signed request without a second publisher proof", async () => {
        const [{ auth }, { enableAuthentication }, { registerWorkflowRunStorageRoutes }] = await Promise.all([
            import("@/app/auth/auth"), import("@/app/api/utils/enableAuthentication"), import("@/app/api/routes/automations/registerWorkflowRunStorageRoutes"),
        ]);
        const seeded = await seed();
        const runId = randomUUID();
        await admitWorkflowRun({ ...seeded, runId, origin: { kind: "direct" }, acceptedEnvelope: await acceptedEnvelope({ ...seeded, runId }) });
        const keyPair = tweetnacl.sign.keyPair();
        const installationId = await readMachineInstallationId(seeded.machineId);
        await db.machine.update({ where: { id: seeded.machineId }, data: {
            installationId, installationPublicKey: new Uint8Array(keyPair.publicKey),
            metadata: encodePlainMachineStoredContent({}),
            dataEncryptionKey: privacyKit.decodeBase64(MACHINE_PLAIN_DATA_KEY_MARKER),
        } });
        const pat = await auth.createApiToken({ accountId: seeded.accountId, tokenId: randomUUID(), label: await preparePlainAccountApiTokenLabel(seeded.accountId, "External Workflow read") });
        const principal = await auth.verifyPat(pat.token);
        if (!principal.ok) throw new Error("Expected current PAT fixture");
        const actionId = "workflow.run.get";
        const target = { kind: "machine" as const, machineId: seeded.machineId };
        const envelope = { v: 1 as const, requestId: randomUUID(), target, input: { runId } };
        const authorization = await auth.mintExternalActionExecutionAuthorization({
            accountId: principal.accountId, principalId: principal.principalId, credentialId: principal.credentialId, grant: principal.grant,
            serverIdentityId: await getOrCreateServerIdentityId(), machineId: seeded.machineId, actionId,
            requestId: envelope.requestId, requestEnvelopeDigest: computeExternalActionRequestEnvelopeDigestV1(envelope), target,
        });
        const path = "/v3/automations/runs/workflow-storage";
        const app = Fastify().withTypeProvider<ZodTypeProvider>();
        app.setValidatorCompiler(validatorCompiler);
        app.setSerializerCompiler(serializerCompiler);
        enableAuthentication(app);
        registerWorkflowRunStorageRoutes(app);
        const request = async (publisherMachineId: string | undefined, tamper = false, requestedRunId = runId) => {
            const body = { operation: "get", runId: requestedRunId, ...(publisherMachineId ? { publisherMachineId } : {}) };
            const signature = signExternalActionMachineRequestV1({ authorizationToken: authorization.token, effectActionId: actionId, target, installationId, requestId: envelope.requestId, method: "POST", path, body, privateKey: keyPair.secretKey });
            return await app.inject({ method: "POST", url: path, payload: body, headers: {
                [EXTERNAL_ACTION_EXECUTION_AUTHORIZATION_HEADER]: authorization.token,
                [EXTERNAL_ACTION_EFFECT_ACTION_HEADER]: actionId,
                [EXTERNAL_ACTION_RESOLVED_TARGET_HEADER]: encodeExternalActionResolvedTargetV1(target),
                [EXTERNAL_ACTION_MACHINE_SIGNATURE_HEADER]: tamper ? "invalid-signature" : signature,
            } });
        };
        try {
            expect((await request(undefined)).statusCode).toBe(401);
            const read = await request(seeded.machineId);
            expect(read.statusCode, read.body).toBe(200);
            expect(read.json()).toMatchObject({ run: { id: runId } });
            expect((await request(seeded.machineId, true)).statusCode).toBe(401);
            expect((await request(randomUUID())).statusCode).toBe(401);
            const foreign = await seed();
            const foreignRunId = randomUUID();
            await admitWorkflowRun({ ...foreign, runId: foreignRunId, origin: { kind: "direct" }, acceptedEnvelope: await acceptedEnvelope({ ...foreign, runId: foreignRunId }) });
            const denied = await request(seeded.machineId, false, foreignRunId);
            expect(denied.statusCode).toBe(404);
            expect(denied.json()).toEqual({ error: "run_not_found" });
        } finally {
            await app.close();
        }
    });

    it("rereads structural wait state without loading the accepted detail envelope", async () => {
        const seeded = await seed();
        const runId = randomUUID();
        await admitWorkflowRun({
            accountId: seeded.accountId,
            runId,
            origin: { kind: "direct" },
            machineId: seeded.machineId,
            acceptedEnvelope: await acceptedEnvelope({ ...seeded, runId }),
        });
        await db.automationRun.update({
            where: { id: runId },
            data: { workflowAcceptedSnapshotEnvelope: "not-a-stored-envelope" },
        });

        await expect(waitWorkflowRun({
            accountId: seeded.accountId,
            runId,
            afterRevision: 99,
            timeoutSeconds: 0,
        })).resolves.toMatchObject({ observation: "changed", run: { id: runId, revision: 0 } });
    });

    it("returns the exact nonterminal observation immediately without parking a server poll", async () => {
        const seeded = await seed();
        const runId = randomUUID();
        await admitWorkflowRun({
            accountId: seeded.accountId,
            runId,
            origin: { kind: "direct" },
            machineId: seeded.machineId,
            acceptedEnvelope: await acceptedEnvelope({ ...seeded, runId }),
        });
        // Hosts observe the Account feed and own their optional waiting deadline.
        await expect(waitWorkflowRun({
            accountId: seeded.accountId,
            runId,
        })).resolves.toMatchObject({ observation: "waiting", run: { id: runId, revision: 0 } });
        await expect(waitWorkflowRun({ accountId: seeded.accountId, runId, timeoutSeconds: 0 }))
            .resolves.toMatchObject({ observation: "timeout", run: { id: runId, revision: 0 } });
    });

    it("returns paused ahead of the observation deadline through the exact snapshot path", async () => {
        const seeded = await seed();
        const runId = randomUUID();
        await admitWorkflowRun({
            accountId: seeded.accountId,
            runId,
            origin: { kind: "direct" },
            machineId: seeded.machineId,
            acceptedEnvelope: await acceptedEnvelope({ ...seeded, runId }),
        });
        await pauseWorkflowRun({ accountId: seeded.accountId, runId, expectedRevision: 0 });
        // The daemon settles the requested boundary to `paused`; the control
        // request itself remains `pause_requested` until that settlement.
        await db.automationRun.update({ where: { id: runId }, data: { state: "paused" } });
        await expect(waitWorkflowRun({
            accountId: seeded.accountId,
            runId,
            timeoutSeconds: 0,
        })).resolves.toMatchObject({ observation: "paused", matchedCondition: "paused", run: { id: runId, revision: 1 } });
        await expect(waitWorkflowRun({ accountId: seeded.accountId, runId, conditions: ["terminal"] }))
            .resolves.toMatchObject({ observation: "waiting", run: { state: "paused", attentionRequired: false } });
        await expect(waitWorkflowRun({ accountId: seeded.accountId, runId, conditions: ["attention"], timeoutSeconds: 0 }))
            .resolves.toMatchObject({ observation: "timeout", run: { state: "paused" } });
    });

    it("returns terminal ahead of the observation deadline through the exact snapshot path", async () => {
        const seeded = await seed();
        const runId = randomUUID();
        await admitWorkflowRun({
            accountId: seeded.accountId,
            runId,
            origin: { kind: "direct" },
            machineId: seeded.machineId,
            acceptedEnvelope: await acceptedEnvelope({ ...seeded, runId }),
        });
        await cancelWorkflowRun({ accountId: seeded.accountId, runId, expectedRevision: 0 });
        await expect(waitWorkflowRun({
            accountId: seeded.accountId,
            runId,
            timeoutSeconds: 0,
        })).resolves.toMatchObject({ observation: "terminal", matchedCondition: "terminal", run: { id: runId, state: "cancelled" } });
        await expect(waitWorkflowRun({ accountId: seeded.accountId, runId, conditions: ["attention"], timeoutSeconds: 0 }))
            .resolves.toMatchObject({ observation: "not_matched_terminal", run: { state: "cancelled", attentionRequired: false } });
    });

    async function accountCurrentness(accountId: string) {
        const account = await db.account.findUniqueOrThrow({ where: { id: accountId }, select: automationAccountCurrentnessSelect });
        const witness = deriveAutomationAccountCurrentnessWitness(account);
        if (!witness) throw new Error("Expected a current workflow test Account");
        return witness;
    }

    async function encryptedRunOwnerEnvelope(accountId: string) {
        return await sealEnrolledRecipientKey(accountId, e2eeWorkflowContent.runDataKey, "workflow-run");
    }

    async function admitWorkflowRun(params: Omit<Parameters<typeof admitWorkflowRunOwner>[0], "accountCurrentness">) {
        return await admitWorkflowRunOwner({ ...params, accountCurrentness: await accountCurrentness(params.accountId) });
    }

    async function commitWorkflowInvocationFact(params: Omit<Extract<Parameters<typeof commitWorkflowInvocationFactOwner>[0], { parentAttempt: number }>, "accountCurrentness" | "expectedContentRevision"> & { expectedContentRevision?: bigint }) {
        const current = params.expectedContentRevision === undefined
            ? await db.workflowRunInvocation.findUnique({ where: { id: params.invocationId }, select: { contentRevision: true } }) : null;
        return await commitWorkflowInvocationFactOwner({ ...params,
            expectedContentRevision: params.expectedContentRevision ?? current?.contentRevision ?? 0n,
            accountCurrentness: await accountCurrentness(params.accountId) });
    }

    async function transitionWorkflowRun(params: Omit<Parameters<typeof transitionWorkflowRunOwner>[0], "accountCurrentness" | "invocationTransitions"> & {
        invocationTransitions?: readonly Omit<NonNullable<Parameters<typeof transitionWorkflowRunOwner>[0]["invocationTransitions"]>[number], "expectedContentRevision">[];
    }) {
        const invocationTransitions = params.invocationTransitions === undefined ? undefined : await Promise.all(params.invocationTransitions.map(async (item) => {
            const row = await db.workflowRunInvocation.findUnique({ where: { id: item.id }, select: { contentRevision: true } });
            return { ...item, expectedContentRevision: row?.contentRevision ?? 0n };
        }));
        return await transitionWorkflowRunOwner({ ...params, invocationTransitions, accountCurrentness: await accountCurrentness(params.accountId) });
    }

    async function resolveAutomationWorkflowAcceptedSnapshot(params: Omit<Parameters<typeof resolveAutomationWorkflowAcceptedSnapshotOwner>[0], "accountCurrentness">) {
        return await resolveAutomationWorkflowAcceptedSnapshotOwner({ ...params, accountCurrentness: await accountCurrentness(params.accountId) });
    }

    async function claimRun(runId: string, machineId: string, parentAttempt = 1): Promise<void> {
        await db.automationRun.update({
            where: { id: runId },
            data: { state: "claimed", claimedByMachineId: machineId, attempt: parentAttempt },
        });
    }

    async function seedTerminalWorkflowRunWithReplyCustody(
        replyHandoffState: "ready" | "handingOff" | "accepted" | "suppressed" | "blocked",
    ) {
        const seeded = await seed();
        const automation = await db.automation.create({
            data: {
                accountId: seeded.accountId,
                name: "Workflow reply custody",
                targetType: null,
                templateCiphertext: "{}",
            },
            select: { id: true },
        });
        const runId = randomUUID();
        const admittedAt = new Date();
        // Automation-backed parents are created only by canonical Automation
        // occurrence admission. This fixture materializes that persisted shape
        // directly; it must not revive the removed Workflow storage admission arm.
        await db.automationRun.create({
            data: {
                id: runId,
                accountId: seeded.accountId,
                automationId: automation.id,
                originKind: "automation",
                state: "queued",
                causeKind: "manual",
                causeOccurredAt: admittedAt,
                scheduledAt: admittedAt,
                dueAt: admittedAt,
                executionInputEnvelope: JSON.stringify({ t: "plain", v: {} }),
                workflowCustodyState: "pending",
                assignments: { create: { machineId: seeded.machineId, priority: 0 } },
            },
        });
        await db.automationRun.update({
            where: { id: runId },
            data: {
                state: "succeeded",
                causeKind: "conversation",
                occurrenceKey: `conversation-${runId}`,
                triggerEvidenceEnvelope: JSON.stringify({ t: "plain", v: {} }),
                workflowCustodyState: "settled",
                finishedAt: new Date(),
                resultEnvelope: JSON.stringify({ t: "plain", v: {} }),
                replyContextEnvelope: JSON.stringify({ t: "plain", v: {} }),
                replyHandoffActionPluginId: "happier.channels",
                replyHandoffActionLocalId: "automation/result-deliver-v1",
                replyHandoffTargetMachineId: seeded.machineId,
                replyHandoffTargetMachineInstallationId: "installation-workflow-delete",
                replyHandoffTargetMaterializationId: "materialization-workflow-delete",
                replyHandoffId: `handoff-${runId}`,
                replyHandoffState,
            },
        });
        return { ...seeded, runId };
    }

    async function initializeWorkflowRunExecution(params: Omit<Parameters<typeof initializeWorkflowRunExecutionOwner>[0], "accountCurrentness"> | Readonly<{
        accountId: string;
        runId: string;
        expectedRevision: number;
        checkpointEnvelope: string;
        rootInvocation: Readonly<{ id: string; contentEnvelope: string }>;
        rootLifecycle?: "running";
    }>) {
        if ("machineId" in params) return await initializeWorkflowRunExecutionOwner({ ...params, accountCurrentness: await accountCurrentness(params.accountId) });
        const assignment = await db.automationRunAssignment.findFirstOrThrow({
            where: { runId: params.runId },
            orderBy: { priority: "asc" },
            select: { machineId: true },
        });
        await claimRun(params.runId, assignment.machineId);
        return await initializeWorkflowRunExecutionOwner({ ...params, machineId: assignment.machineId, parentAttempt: 1, accountCurrentness: await accountCurrentness(params.accountId) });
    }

    async function admitWorkflowInvocationsWithClaim(params: Omit<Parameters<typeof admitWorkflowInvocationsOwner>[0], "machineId" | "parentAttempt" | "accountCurrentness">) {
        const assignment = await db.automationRunAssignment.findFirstOrThrow({
            where: { runId: params.runId },
            orderBy: { priority: "asc" },
            select: { machineId: true },
        });
        return await admitWorkflowInvocationsOwner({ ...params, machineId: assignment.machineId, parentAttempt: 1, accountCurrentness: await accountCurrentness(params.accountId) });
    }

    async function retryWorkflowInvocation(params: Readonly<{
        accountId: string;
        runId: string;
        expectedRevision: number;
        invocationId: string;
        newInvocationId: string;
        newSequence: bigint;
        contentEnvelope: string;
    }>) {
        const root = await db.workflowRunInvocation.findFirstOrThrow({ where: { runId: params.runId, parentRecordId: null }, select: { id: true } });
        const { newSequence, ...request } = params;
        const assignment = await db.automationRunAssignment.findFirstOrThrow({ where: { runId: params.runId }, orderBy: { priority: "asc" }, select: { machineId: true } });
        const result = await recoverWorkflowInvocationsOwner({
            accountId: request.accountId,
            machineId: assignment.machineId,
            runId: request.runId,
            expectedRevision: request.expectedRevision,
            checkpointEnvelope: checkpointEnvelope(params.accountId, params.runId, root.id, newSequence + 1n),
            accountCurrentness: await accountCurrentness(params.accountId),
            recoveries: [{
                invocationId: request.invocationId,
                newInvocationId: request.newInvocationId,
                contentEnvelope: request.contentEnvelope,
            }],
        });
        return { ...result, invocation: result.invocations[0] };
    }

    async function recoverWorkflowInvocations(params: Omit<Parameters<typeof recoverWorkflowInvocationsOwner>[0], "checkpointEnvelope" | "recoveries" | "accountCurrentness"> & Readonly<{
        recoveries: readonly (Parameters<typeof recoverWorkflowInvocationsOwner>[0]["recoveries"][number] & Readonly<{ newSequence: bigint }>)[];
    }>) {
        const root = await db.workflowRunInvocation.findFirstOrThrow({ where: { runId: params.runId, parentRecordId: null }, select: { id: true } });
        const nextSequence = params.recoveries.reduce((maximum, recovery) => recovery.newSequence > maximum ? recovery.newSequence : maximum, -1n) + 1n;
        const recoveries = params.recoveries.map(({ newSequence: _callerSequence, ...recovery }) => recovery);
        return await recoverWorkflowInvocationsOwner({ ...params, recoveries, checkpointEnvelope: checkpointEnvelope(params.accountId, params.runId, root.id, nextSequence), accountCurrentness: await accountCurrentness(params.accountId) });
    }

    it("pauses a Run its computer took but hasn't begun, and Continue begins it exactly once", async () => {
        const seeded = await seed();
        const runId = randomUUID();
        await admitWorkflowRun({ ...seeded, runId, origin: { kind: "direct" }, acceptedEnvelope: await acceptedEnvelope({ ...seeded, runId }) });
        const claim = async () => (await claimAutomationRun({ accountId: seeded.accountId, machineId: seeded.machineId, leaseDurationMs: 60_000,
            recipeFeaturePolicy: { workflowsEnabled: true } })).run!;
        const begin = ({ attempt, revision }: Readonly<{ attempt: number; revision: number }>) => {
            const rootId = randomUUID();
            return initializeWorkflowRunExecution({ accountId: seeded.accountId, runId, machineId: seeded.machineId, parentAttempt: attempt,
                expectedRevision: revision, checkpointEnvelope: checkpointEnvelope(seeded.accountId, runId, rootId, 1n), rootInvocation: { id: rootId,
                    contentEnvelope: progressEnvelope({ ...seeded, runId, id: rootId, sequence: 0n, parentRecordId: null, memberOrdinal: 0n }) } });
        };
        const taken = await claim();
        const paused = await pauseWorkflowRun({ accountId: seeded.accountId, runId, expectedRevision: taken.revision });
        expect(paused.run).toMatchObject({ state: "paused" });
        await expect(begin(taken)).rejects.toMatchObject({ code: "currentness_conflict" });
        expect(await claim()).toBeNull();
        const continued = await resumeWorkflowRunBoundary({ accountId: seeded.accountId, runId, expectedRevision: paused.run.revision });
        await expect(begin(taken)).rejects.toMatchObject({ code: "currentness_conflict" });
        const again = await claim();
        expect(again).toMatchObject({ id: runId, attempt: 2, revision: continued.run.revision + 1 });
        await expect(begin(again)).resolves.toMatchObject({ initialization: "created", run: { state: "running" } });
        expect(await db.workflowRunInvocation.count({ where: { runId } })).toBe(1);
        // Once it has begun, its computer brings it to the next boundary.
        await expect(pauseWorkflowRun({ accountId: seeded.accountId, runId, expectedRevision: again.revision + 1 }))
            .resolves.toMatchObject({ run: { state: "pause_requested" } });
    });

    it("admits a direct Run, initializes exactly one root, and commits a row fact without advancing parent revision", async () => {
        const seeded = await seed();
        const runId = randomUUID();
        const accepted = await acceptedEnvelope({ ...seeded, runId, originSessionId: seeded.sessionId, deliver: true });
        const initialCurrentness = await accountCurrentness(seeded.accountId);
        const admitted = await admitWorkflowRunOwner({ accountId: seeded.accountId, runId, origin: { kind: "direct", originSessionId: seeded.sessionId }, machineId: seeded.machineId, accountCurrentness: initialCurrentness, acceptedEnvelope: accepted, resultDelivery: { kind: "originating_session" } });
        expect(admitted.run).toMatchObject({ state: "queued", revision: 0, workflowCustodyState: "pending", originDeliveryAckRevision: 0 });
        await expect(db.automationRun.findUniqueOrThrow({ where: { id: runId },
            select: { workflowAcceptedSnapshotEnvelope: true, executionInputEnvelope: true } }))
            .resolves.toEqual({ workflowAcceptedSnapshotEnvelope: accepted, executionInputEnvelope: null });
        await expect(admitWorkflowRun({ accountId: seeded.accountId, runId, origin: { kind: "direct", originSessionId: seeded.sessionId }, machineId: seeded.machineId, acceptedEnvelope: accepted, resultDelivery: { kind: "originating_session" } })).resolves.toMatchObject({ kind: "existing", run: { id: runId } });
        await expect(admitWorkflowRun({ accountId: seeded.accountId, runId, origin: { kind: "direct", originSessionId: seeded.sessionId }, machineId: seeded.machineId, acceptedEnvelope: await acceptedEnvelope({ ...seeded, runId, originSessionId: seeded.sessionId, deliver: true, permission: "read-only" }), resultDelivery: { kind: "originating_session" } })).rejects.toMatchObject({ code: "currentness_conflict" });
        await claimRun(runId, seeded.machineId);
        const rootId = `workflow-root-é-${randomUUID()}`;
        const checkpoint = checkpointEnvelope(seeded.accountId, runId, rootId, 1n);
        const rootContentEnvelope = progressEnvelope({ ...seeded, runId, id: rootId, sequence: 0n, parentRecordId: null, memberOrdinal: 0n });
        const initialize = { accountId: seeded.accountId, runId, machineId: seeded.machineId, parentAttempt: 1, expectedRevision: 0, checkpointEnvelope: checkpoint, rootInvocation: { id: rootId, contentEnvelope: rootContentEnvelope } } as const;
        // The executor opens the root row it initialized instead of reading it back.
        const initializedRoot = { index: { id: rootId, runId, sequence: "0", parentRecordId: null, memberOrdinal: "0", attempt: "0", lifecycle: "pending" }, contentEnvelope: rootContentEnvelope };
        await expect(initializeWorkflowRunExecutionOwner({ ...initialize, accountCurrentness: initialCurrentness })).resolves.toMatchObject({ initialization: "created", rootInvocation: initializedRoot });
        await expect(initializeWorkflowRunExecution({ ...initialize, machineId: randomUUID() })).rejects.toMatchObject({ code: "currentness_conflict" });
        await expect(initializeWorkflowRunExecution(initialize)).resolves.toMatchObject({ initialization: "existing", run: { revision: 1 }, rootInvocation: initializedRoot });
        await commitWorkflowInvocationFact({ accountId: seeded.accountId, runId, machineId: seeded.machineId, parentAttempt: 1, invocationId: rootId, invocationAttempt: 0n, expectedLifecycle: "pending", lifecycle: "completed", contentEnvelope: progressEnvelope({ ...seeded, runId, id: rootId, sequence: 0n, parentRecordId: null, memberOrdinal: 0n }) });
        const completedEnvelope = progressEnvelope({ ...seeded, runId, id: rootId, sequence: 0n, parentRecordId: null, memberOrdinal: 0n });
        await expect(commitWorkflowInvocationFact({ accountId: seeded.accountId, runId, machineId: seeded.machineId, parentAttempt: 1, invocationId: rootId, invocationAttempt: 0n, expectedLifecycle: "completed", lifecycle: "completed", contentEnvelope: completedEnvelope }))
            .resolves.toMatchObject({ id: rootId, lifecycle: "completed", attempt: "0" });
        const conflictingEnvelope = progressEnvelope({ ...seeded, runId, id: rootId, sequence: 0n, parentRecordId: null, memberOrdinal: 0n, reason: "different-terminal-fact" });
        await expect(commitWorkflowInvocationFact({ accountId: seeded.accountId, runId, machineId: seeded.machineId, parentAttempt: 1, invocationId: rootId, invocationAttempt: 0n, expectedLifecycle: "completed", lifecycle: "completed", contentEnvelope: conflictingEnvelope }))
            .rejects.toMatchObject({ code: "currentness_conflict" });
        await expect(commitWorkflowInvocationFact({ accountId: seeded.accountId, runId, machineId: seeded.machineId, parentAttempt: 1, invocationId: rootId, invocationAttempt: 0n, expectedLifecycle: "completed", lifecycle: "failed", contentEnvelope: completedEnvelope }))
            .rejects.toMatchObject({ code: "currentness_conflict" });
        await expect(commitWorkflowInvocationFact({ accountId: seeded.accountId, runId, machineId: seeded.machineId, parentAttempt: 1, invocationId: rootId, invocationAttempt: 0n, expectedLifecycle: "failed", lifecycle: "completed", contentEnvelope: completedEnvelope }))
            .rejects.toMatchObject({ code: "currentness_conflict" });
        await expect(db.workflowRunInvocation.findUniqueOrThrow({ where: { id: rootId }, select: { lifecycle: true, contentEnvelope: true } }))
            .resolves.toEqual({ lifecycle: "completed", contentEnvelope: completedEnvelope });
        expect((await getWorkflowRun({ accountId: seeded.accountId, runId })).run.revision).toBe(1);
        const rows = await listWorkflowRunInvocations({ accountId: seeded.accountId, runId, pageByteLimit: 4096 });
        expect(rows.invocations).toEqual([expect.objectContaining({ id: rootId, sequence: "0", memberOrdinal: "0", attempt: "0", lifecycle: "completed" })]);
    });

    it.each([false, true])("keeps preparation facts private while publishing completed steps (running=%s)", async (running) => {
        const seeded = await seed();
        const runId = randomUUID(), rootId = randomUUID(), leafId = randomUUID();
        await admitWorkflowRun({ ...seeded, runId, origin: { kind: "direct" },
            acceptedEnvelope: await acceptedEnvelope({ ...seeded, runId }) });
        await initializeWorkflowRunExecution({ accountId: seeded.accountId, runId, expectedRevision: 0,
            checkpointEnvelope: checkpointEnvelope(seeded.accountId, runId, rootId, 1n),
            rootInvocation: { id: rootId, contentEnvelope: progressEnvelope({ ...seeded, runId, id: rootId,
                sequence: 0n, parentRecordId: null, memberOrdinal: 0n }) } });
        const cursor = async () => (await db.account.findUniqueOrThrow({ where: { id: seeded.accountId }, select: { seq: true } })).seq;
        const before = await cursor();
        const leaf = { ...seeded, runId, id: leafId, sequence: 1n, parentRecordId: rootId, memberOrdinal: 0n };
        await admitWorkflowInvocationsWithClaim({ ...seeded, runId, expectedRevision: 1,
            checkpointEnvelope: checkpointEnvelope(seeded.accountId, runId, rootId, 2n),
            invocations: [{ id: leafId, sequence: 1n, parentRecordId: rootId, memberOrdinal: 0n,
                contentEnvelope: progressEnvelope(leaf) }] });
        expect(await cursor()).toBe(before);
        const fact = { ...seeded, runId, machineId: seeded.machineId, parentAttempt: 1,
            invocationId: leafId, invocationAttempt: 0n };
        await commitWorkflowInvocationFact({ ...fact, expectedLifecycle: "pending", lifecycle: "pending",
            contentEnvelope: progressEnvelope({ ...leaf, reason: "workspace_prepared" }) });
        await commitWorkflowInvocationFact({ ...fact, expectedLifecycle: "pending", lifecycle: "admitting",
            contentEnvelope: progressEnvelope({ ...leaf, reason: "workspace_prepared" }) });
        expect(await cursor()).toBe(before);
        // Session execution publishes running; a direct leaf can finish at admission.
        if (running) {
            await commitWorkflowInvocationFact({ ...fact, expectedLifecycle: "admitting", lifecycle: "running",
                contentEnvelope: progressEnvelope(leaf) });
            expect(await cursor()).toBe(before + 1);
        }
        await commitWorkflowInvocationFact({ ...fact, expectedLifecycle: running ? "running" : "admitting", lifecycle: "completed",
            contentEnvelope: progressEnvelope({ ...leaf, result: "done" }) });
        expect(await cursor()).toBe(before + (running ? 2 : 1));
        expect(await db.workflowRunInvocation.findMany({ where: { runId, parentRecordId: rootId },
            select: { id: true, lifecycle: true } })).toEqual([{ id: leafId, lifecycle: "completed" }]);
    });

    it("allows unrelated Account version changes but rejects same-mode content-key rotation before storing private workflow bytes", async () => {
        const recoverySecret = tweetnacl.randomBytes(32);
        const signing = tweetnacl.sign.keyPair.fromSeed(recoverySecret);
        const firstContentKey = new Uint8Array(tweetnacl.box.keyPair().publicKey);
        const account = await db.account.create({
            data: {
                publicKey: Buffer.from(signing.publicKey).toString("hex"),
                encryptionMode: "e2ee",
                contentPublicKey: firstContentKey,
                contentPublicKeySig: signAccountContentKeyBindingV1({ accountSigningSecretKey: signing.secretKey, contentPublicKey: firstContentKey }),
            },
            select: { id: true },
        });
        await enrollE2eeFixtureAccount(account.id, recoverySecret);
        const machine = await db.machine.create({ data: { id: randomUUID(), accountId: account.id,
            installationId: randomUUID(), metadata: 'encrypted-machine-metadata' }, select: { id: true } });
        const seeded = { accountId: account.id, machineId: machine.id };
        const runId = randomUUID();
        const stale = await accountCurrentness(seeded.accountId);
        await db.account.update({ where: { id: seeded.accountId }, data: { seq: { increment: 1 } } });

        await expect(admitWorkflowRunOwner({
            accountId: seeded.accountId,
            runId,
            origin: { kind: "direct" },
            machineId: seeded.machineId,
            accountCurrentness: stale,
            recipientKeyEnvelopes: [await encryptedRunOwnerEnvelope(seeded.accountId)],
            acceptedEnvelope: await encryptedAcceptedEnvelope({ ...seeded, runId }),
        })).resolves.toMatchObject({ kind: "created" });
        await claimRun(runId, seeded.machineId);
        const rootId = randomUUID();
        const initialization = {
            accountId: seeded.accountId,
            runId,
            machineId: seeded.machineId,
            parentAttempt: 1,
            expectedRevision: 0,
            accountCurrentness: stale,
            checkpointEnvelope: encryptedCheckpointEnvelope(seeded.accountId, runId, rootId),
            rootInvocation: { id: rootId, contentEnvelope: encryptedProgressEnvelope({ ...seeded, runId, id: rootId }) },
        } as const;
        await expect(initializeWorkflowRunExecutionOwner(initialization))
            .resolves.toMatchObject({ initialization: "created" });

        const rotatedContentKey = new Uint8Array(tweetnacl.box.keyPair().publicKey);
        await db.account.update({
            where: { id: seeded.accountId },
            data: {
                contentPublicKey: rotatedContentKey,
                contentPublicKeySig: signAccountContentKeyBindingV1({ accountSigningSecretKey: signing.secretKey, contentPublicKey: rotatedContentKey }),
            },
        });
        const rejectedRunId = randomUUID();
        await expect(initializeWorkflowRunExecutionOwner(initialization))
            .rejects.toMatchObject({ code: "currentness_conflict" });
        await expect(admitWorkflowRunOwner({
            accountId: seeded.accountId,
            runId: rejectedRunId,
            origin: { kind: "direct" },
            machineId: seeded.machineId,
            accountCurrentness: stale,
            recipientKeyEnvelopes: [await encryptedRunOwnerEnvelope(seeded.accountId)],
            acceptedEnvelope: await encryptedAcceptedEnvelope({ ...seeded, runId: rejectedRunId }),
        })).rejects.toMatchObject({ code: "currentness_conflict" });
        await expect(db.automationRun.findUnique({ where: { id: rejectedRunId } })).resolves.toBeNull();
    });

    it("returns a failed Run’s private refusal before its start only to its requester", async () => {
        const seeded = await seedPendingAdmission();
        const stranger = await seed();
        const automation = await db.automation.create({ data: { accountId: seeded.accountId,
            name: "Refused workflow", targetType: null, templateCiphertext: workflowDefinitionEnvelope() } });
        const envelope = JSON.stringify(sealAutomationRunFailureDetailStoredEnvelopeV1({ mode: "plain",
            correspondence: { automationId: automation.id, runId: seeded.runId }, detail: "Private detail",
            failureCause: { phase: "workflow.trigger_admission", errorClass: "Error", errorCode: "target_unavailable",
                httpStatus: null, diagnostic: { reason: "session_unavailable" } } }));
        await db.automationRun.update({ where: { id: seeded.runId }, data: { originKind: "automation", automationId: automation.id,
            causeKind: "manual", causeOccurredAt: new Date(), executionInputEnvelope: workflowDefinitionEnvelope(),
            workflowAcceptedSnapshotEnvelope: null, state: "failed", errorCode: "target_unavailable", errorMessage: envelope } });
        const reads = (accountId: string) => [
            () => getWorkflowRun({ accountId, runId: seeded.runId }),
            () => getWorkflowRunInvocation({ accountId, runId: seeded.runId, invocationId: seeded.invocationId }),
            () => listWorkflowRunInvocations({ accountId, runId: seeded.runId, progressEnvelopes: true, pageByteLimit: 4096 }),
        ];
        for (const read of reads(seeded.accountId)) await expect(read()).rejects.toMatchObject({ code: "target_unavailable",
            preExecutionFailure: { automationId: automation.id, envelope } });
        for (const read of reads(stranger.accountId)) await expect(read()).rejects.toMatchObject({ code: "run_not_found" });
    });

    it.each([false, true])("admits caller-bound invocation ids once and rejects conflicting or foreign parents (origin Session: %s)", async (withOrigin) => {
        const seeded = await seed();
        const runId = randomUUID();
        const originSession = withOrigin ? { originSessionId: seeded.sessionId } : {};
        await admitWorkflowRun({ accountId: seeded.accountId, runId, origin: { kind: "direct", ...originSession },
            machineId: seeded.machineId, acceptedEnvelope: await acceptedEnvelope({ ...seeded, runId, ...originSession }) });
        const rootId = randomUUID();
        await initializeWorkflowRunExecution({ accountId: seeded.accountId, runId, expectedRevision: 0, checkpointEnvelope: checkpointEnvelope(seeded.accountId, runId, rootId, 1n), rootInvocation: { id: rootId, contentEnvelope: progressEnvelope({ ...seeded, runId, id: rootId, sequence: 0n, parentRecordId: null, memberOrdinal: 0n }) } });
        const childId = `workflow-child-é-${randomUUID()}`;
        const request = {
            accountId: seeded.accountId,
            runId,
            expectedRevision: 1,
            checkpointEnvelope: checkpointEnvelope(seeded.accountId, runId, rootId, 2n),
            invocations: [{ id: childId, sequence: 1n, parentRecordId: rootId, memberOrdinal: 0n, lifecycle: "admitting",
                contentEnvelope: progressEnvelope({ ...seeded, runId, id: childId, sequence: 1n, parentRecordId: rootId, memberOrdinal: 0n }) }],
        } as const;
        let invocationSelects = 0;
        captureSqliteStatement = sql => {
            if (/^\s*SELECT\b/i.test(sql) && /\bWorkflowRunInvocation\b/.test(sql)) invocationSelects++;
        };
        try {
            await expect(admitWorkflowInvocationsWithClaim(request)).resolves.toMatchObject({ disposition: "created", parentRevision: 2,
                invocations: [{ id: childId, sequence: "1", lifecycle: "admitting" }] });
        } finally {
            captureSqliteStatement = undefined;
        }
        const readSessionHint = () => db.accountChange.findFirst({ where: { accountId: seeded.accountId, kind: "session", entityId: seeded.sessionId } });
        const sessionHint = await readSessionHint();
        if (withOrigin) {
            expect(sessionHint).toMatchObject({ hint: { kind: "workflow-run-delivery", runId, revision: 2 } });
        } else {
            expect(sessionHint).toBeNull();
        }
        await expect(admitWorkflowInvocationsWithClaim(request)).resolves.toMatchObject({ disposition: "existing", parentRevision: 2,
            invocations: [{ id: childId, sequence: "1", lifecycle: "admitting" }] });
        await expect(readSessionHint()).resolves.toEqual(sessionHint);
        await expect(admitWorkflowInvocationsWithClaim({
            ...request,
            invocations: [{
                ...request.invocations[0],
                memberOrdinal: 1n,
                contentEnvelope: progressEnvelope({ ...seeded, runId, id: childId, sequence: 1n, parentRecordId: rootId, memberOrdinal: 1n }),
            }],
        })).rejects.toMatchObject({ code: "currentness_conflict" });

        const otherRunId = randomUUID();
        await admitWorkflowRun({ accountId: seeded.accountId, runId: otherRunId, origin: { kind: "direct" }, machineId: seeded.machineId, acceptedEnvelope: await acceptedEnvelope({ ...seeded, runId: otherRunId }) });
        const otherRootId = randomUUID();
        await initializeWorkflowRunExecution({ accountId: seeded.accountId, runId: otherRunId, expectedRevision: 0, checkpointEnvelope: checkpointEnvelope(seeded.accountId, otherRunId, otherRootId, 1n), rootInvocation: { id: otherRootId, contentEnvelope: progressEnvelope({ ...seeded, runId: otherRunId, id: otherRootId, sequence: 0n, parentRecordId: null, memberOrdinal: 0n }) } });
        const foreignChildId = randomUUID();
        await expect(admitWorkflowInvocationsWithClaim({ ...request, expectedRevision: 2, checkpointEnvelope: checkpointEnvelope(seeded.accountId, runId, rootId, 2n), invocations: [{ id: foreignChildId, sequence: 2n, parentRecordId: otherRootId, memberOrdinal: 1n, contentEnvelope: progressEnvelope({ ...seeded, runId, id: foreignChildId, sequence: 2n, parentRecordId: otherRootId, memberOrdinal: 1n }) }] })).rejects.toMatchObject({ code: "invalid_input" });
        // A no-origin allocation needs the existing-ID lookup and the batched
        // parent/slot/sequence check. It has no attention or delivery work.
        console.info("WORKFLOW_ADMIT_INVOCATION_SELECTS", { withOrigin, invocationSelects });
        if (!withOrigin) expect(invocationSelects).toBeLessThanOrEqual(2);
    });

    it.each(["queued", "reclaimed", "started", "summary", "retained_cipher"] as const)("claims the frozen predecessor %s frontier without replaying effects or starving following Workflow work", async (frontier) => {
        const seeded = await seed();
        const automation = await db.automation.create({ data: { accountId: seeded.accountId, name: "Old", targetType: null, templateCiphertext: "{}" } });
        const runId = randomUUID();
        const frozen = JSON.stringify({ kind: "happier_automation_run_execution_input_v1", targetType: frontier === "retained_cipher" ? "existing_session" : "new_session", templateVersion: 1,
            templateCiphertext: frontier === "retained_cipher" ? AUTOMATION_TEMPLATE_V02_EXISTING_ENCRYPTED : AUTOMATION_TEMPLATE_V02_PLAIN, origin: { kind: "manual", invokedAt: 1 } });
        await db.automationRun.create({ data: { id: runId, accountId: seeded.accountId, automationId: automation.id, originKind: "automation",
            state: frontier === "queued" || frontier === "retained_cipher" ? "queued" : "claimed", causeKind: "manual", causeOccurredAt: new Date(1), scheduledAt: new Date(1), dueAt: new Date(1),
            claimedByMachineId: seeded.machineId, leaseExpiresAt: new Date(1), attempt: 2, executionInputEnvelope: frozen,
            ...(frontier === "started" ? { startedAt: new Date(1) } : {}), assignments: { create: { machineId: seeded.machineId, priority: 0 } } } });
        if (frontier === "summary") await db.automationRun.update({ where: { id: runId }, data: { summaryCiphertext: "committed result" } });
        const followingRunId = randomUUID();
        await admitWorkflowRun({ accountId: seeded.accountId, runId: followingRunId, origin: { kind: "direct" }, machineId: seeded.machineId,
            acceptedEnvelope: await acceptedEnvelope({ ...seeded, runId: followingRunId }) });
        const result = await claimAutomationRun({ accountId: seeded.accountId, machineId: seeded.machineId, leaseDurationMs: 30_000,
            scope: "workflow", recipeFeaturePolicy: { workflowsEnabled: true } });
        expect(result.run).toMatchObject({ id: frontier === "queued" || frontier === "reclaimed" ? runId : followingRunId });
        expect(await db.automationRun.findUniqueOrThrow({ where: { id: runId } })).toMatchObject({ executionInputEnvelope: frozen, workflowAcceptedSnapshotEnvelope: null,
            ...(frontier === "started" ? { state: "claimed", startedAt: new Date(1) } : {}), ...(frontier === "retained_cipher" ? { state: "queued", attempt: 2 } : {}) });
    });

    it.each(["queued", "reclaimed", "converted", "run_started", "retained_cipher"] as const)("first-freezes only a safe null-input predecessor at claim (%s)", async (frontier) => {
        const seeded = await seed();
        const opened = openAutomationTemplateStoredV1({ templateCiphertext: AUTOMATION_TEMPLATE_V02_PLAIN, accountMode: "plain" });
        if (!opened.ok) throw new Error("Pinned predecessor template must open");
        const converted = convertLegacyAutomationRecipeToInlineWorkflowV1({ legacyTemplate: { template: opened.template, targetType: "new_session" }, machineId: seeded.machineId });
        if (converted.kind !== "available") throw new Error("Pinned predecessor template must convert");
        const workflowBody = { t: "plain", v: { workspace: { directory: "/repo" }, executionTarget: { kind: "session" }, inlineDefinition: converted.definition } };
        const workflowRecipe = serializeAutomationStoredWorkflowDefinitionRecipeV2({
            v: 2, templateVersion: 1, workflow: workflowBody, triggerEvidence: null,
        });
        if (workflowRecipe.kind !== "available") throw new Error("Current Workflow fixture must serialize");
        const automation = await db.automation.create({ data: { accountId: seeded.accountId, name: "Unfrozen predecessor", enabled: true,
            templateVersion: 1,
            targetType: frontier === "converted" ? null : frontier === "retained_cipher" ? "existing_session" : "new_session",
            templateCiphertext: frontier === "converted" ? workflowRecipe.serialized : frontier === "retained_cipher" ? AUTOMATION_TEMPLATE_V02_EXISTING_ENCRYPTED : AUTOMATION_TEMPLATE_V02_PLAIN } });
        const runId = randomUUID();
        await db.automationRun.create({ data: { id: runId, accountId: seeded.accountId, automationId: automation.id, originKind: "automation",
            state: frontier === "reclaimed" ? "claimed" : "queued", causeKind: "manual", causeOccurredAt: new Date(1), scheduledAt: new Date(1), dueAt: new Date(1),
            claimedByMachineId: frontier === "reclaimed" ? seeded.machineId : null, leaseExpiresAt: new Date(1), attempt: 3,
            assignments: { create: { machineId: seeded.machineId, priority: 0 } } } });
        if (frontier === "run_started") await db.automationRunEvent.create({ data: { runId, type: "run_started" } });
        const followingRunId = randomUUID();
        await admitWorkflowRun({ accountId: seeded.accountId, runId: followingRunId, origin: { kind: "direct" }, machineId: seeded.machineId,
            acceptedEnvelope: await acceptedEnvelope({ ...seeded, runId: followingRunId }) });
        const request = { accountId: seeded.accountId, machineId: seeded.machineId, leaseDurationMs: 30_000, scope: "workflow" as const,
            recipeFeaturePolicy: { workflowsEnabled: true } };
        const claimed = await claimAutomationRun(request);
        const held = frontier === "run_started" || frontier === "retained_cipher";
        expect(claimed.run?.id).toBe(held ? followingRunId : runId);
        const row = await db.automationRun.findUniqueOrThrow({ where: { id: runId } });
        if (held) {
            expect(row).toMatchObject({ state: "queued", attempt: 3, executionInputEnvelope: null, workflowCustodyState: null });
        } else {
            expect(row).toMatchObject({ state: "claimed", attempt: 4, claimedByMachineId: seeded.machineId });
            if (frontier === "converted") expect(JSON.parse(row.executionInputEnvelope!)).toEqual(workflowBody);
            else expect(JSON.parse(row.executionInputEnvelope!)).toMatchObject({ templateCiphertext: AUTOMATION_TEMPLATE_V02_PLAIN, origin: { kind: "manual", invokedAt: 1 } });
            const frozen = row.executionInputEnvelope;
            await db.automation.update({ where: { id: automation.id }, data: { templateCiphertext: "{}" } });
            await db.automationRun.update({ where: { id: runId }, data: { leaseExpiresAt: new Date(1) } });
            expect((await claimAutomationRun(request)).run?.id).toBe(runId);
            expect((await db.automationRun.findUniqueOrThrow({ where: { id: runId } })).executionInputEnvelope).toBe(frozen);
        }
    });

    it("promotes exact frozen predecessor input into Workflow custody without refreezing mutable content", async () => {
        const seeded = await seed();
        const opened = openAutomationTemplateStoredV1({ templateCiphertext: AUTOMATION_TEMPLATE_V02_PLAIN, accountMode: "plain" });
        if (!opened.ok) throw new Error("Pinned predecessor template must open");
        const converted = convertLegacyAutomationRecipeToInlineWorkflowV1({ legacyTemplate: { template: opened.template, targetType: "new_session" }, machineId: seeded.machineId });
        if (converted.kind !== "available") throw new Error("Pinned predecessor template must convert faithfully");
        const automation = await db.automation.create({ data: { accountId: seeded.accountId, name: "Changed after admission", targetType: null, templateCiphertext: "{}", scopeSessionId: seeded.sessionId } });
        const frozen = JSON.stringify({ kind: "happier_automation_run_execution_input_v1", targetType: "new_session", templateVersion: 1,
            templateCiphertext: AUTOMATION_TEMPLATE_V02_PLAIN, origin: { kind: "manual", invokedAt: 1 } });
        const runId = randomUUID();
        await db.automationRun.create({ data: { id: runId, accountId: seeded.accountId, automationId: automation.id, originKind: "automation", state: "claimed",
            causeKind: "manual", causeOccurredAt: new Date(1), scheduledAt: new Date(1), dueAt: new Date(1), claimedByMachineId: seeded.machineId,
            attempt: 2, revision: 4, executionInputEnvelope: frozen, assignments: { create: { machineId: seeded.machineId, priority: 0 } } } });
        const accepted = await acceptedEnvelope({ ...seeded, runId, automationId: automation.id, definition: converted.definition });
        const request = { ...seeded, runId, automationId: automation.id, expectedAttempt: 2, expectedRevision: 4, definitionEnvelope: frozen, acceptedEnvelope: accepted };
        await expect(resolveAutomationWorkflowAcceptedSnapshot(request)).resolves.toMatchObject({ disposition: "created", run: { revision: 5 } });
        await expect(resolveAutomationWorkflowAcceptedSnapshot(request)).resolves.toMatchObject({ disposition: "existing" });
        expect(await db.automationRun.findUniqueOrThrow({ where: { id: runId } })).toMatchObject({ executionInputEnvelope: frozen,
            workflowCustodyState: "pending", workflowAcceptedSnapshotEnvelope: accepted, originSessionId: null });
    });

    it.each(["started", "produced", "dispatch", "retained_cipher"] as const)("refuses frozen predecessor promotion with %s evidence", async (evidence) => {
        const seeded = await seed();
        const automation = await db.automation.create({ data: { accountId: seeded.accountId, name: "Old", targetType: null, templateCiphertext: "{}" } });
        const runId = randomUUID();
        const frozen = JSON.stringify({ kind: "happier_automation_run_execution_input_v1", targetType: evidence === "retained_cipher" ? "existing_session" : "new_session", templateVersion: 1,
            templateCiphertext: evidence === "retained_cipher" ? AUTOMATION_TEMPLATE_V02_EXISTING_ENCRYPTED : AUTOMATION_TEMPLATE_V02_PLAIN, origin: { kind: "manual", invokedAt: 1 } });
        await db.automationRun.create({ data: { id: runId, accountId: seeded.accountId, automationId: automation.id, originKind: "automation", state: "claimed",
            causeKind: "manual", causeOccurredAt: new Date(1), scheduledAt: new Date(1), dueAt: new Date(1), claimedByMachineId: seeded.machineId, attempt: 2,
            executionInputEnvelope: frozen, ...(evidence === "started" ? { startedAt: new Date(1) } : {}),
            ...(evidence === "produced" ? { producedSessionId: seeded.sessionId } : {}), ...(evidence === "dispatch" ? { executionDispatchState: "dispatchPermitted" } : {}),
            assignments: { create: { machineId: seeded.machineId, priority: 0 } } } });
        await expect(resolveAutomationWorkflowAcceptedSnapshot({ ...seeded, runId, automationId: automation.id, expectedAttempt: 2, expectedRevision: 0,
            definitionEnvelope: frozen, acceptedEnvelope: await acceptedEnvelope({ ...seeded, runId }) })).rejects.toBeInstanceOf(workflowRunService.WorkflowRunServiceError);
        expect(await db.automationRun.findUniqueOrThrow({ where: { id: runId } })).toMatchObject({ executionInputEnvelope: frozen, workflowAcceptedSnapshotEnvelope: null, workflowCustodyState: null });
    });

    it("atomically resolves an Automation definition body to one accepted snapshot", async () => {
        const seeded = await seed();
        const automation = await db.automation.create({ data: {
            accountId: seeded.accountId,
            name: "Workflow automation",
            targetType: null,
            templateCiphertext: "{}",
        }, select: { id: true } });
        const runId = randomUUID();
        const definitionEnvelope = workflowDefinitionEnvelope();
        await db.automationRun.create({ data: {
            id: runId,
            accountId: seeded.accountId,
            originKind: "automation",
            automationId: automation.id,
            state: "claimed",
            causeKind: "manual",
            causeOccurredAt: new Date(),
            scheduledAt: new Date(),
            dueAt: new Date(),
            claimedByMachineId: seeded.machineId,
            attempt: 3,
            revision: 4,
            executionInputEnvelope: definitionEnvelope,
            workflowCustodyState: "pending",
            assignments: { create: { machineId: seeded.machineId, priority: 0 } },
        } });
        const accepted = await acceptedEnvelope({ ...seeded, runId });
        const request = {
            accountId: seeded.accountId,
            runId,
            automationId: automation.id,
            machineId: seeded.machineId,
            expectedAttempt: 3,
            expectedRevision: 4,
            definitionEnvelope,
            acceptedEnvelope: accepted,
        } as const;
        await expect(resolveAutomationWorkflowAcceptedSnapshot({ ...request, originSessionId: seeded.sessionId }))
            .rejects.toMatchObject({ code: "currentness_conflict" });
        await expect(resolveAutomationWorkflowAcceptedSnapshot({ ...request, resultDelivery: { kind: "originating_session" } }))
            .rejects.toMatchObject({ code: "invalid_input" });
        const stranger = await seed();
        await db.automation.update({ where: { id: automation.id }, data: { scopeSessionId: stranger.sessionId } });
        await expect(resolveAutomationWorkflowAcceptedSnapshot({ ...request, originSessionId: stranger.sessionId }))
            .rejects.toMatchObject({ code: "invalid_input" });
        await db.automation.update({ where: { id: automation.id }, data: { scopeSessionId: null } });
        await expect(resolveAutomationWorkflowAcceptedSnapshot(request)).resolves.toMatchObject({ disposition: "created", acceptedEnvelope: accepted, run: { revision: 5 } });
        await expect(resolveAutomationWorkflowAcceptedSnapshot(request)).resolves.toMatchObject({ disposition: "existing", acceptedEnvelope: accepted, run: { revision: 5 } });
        await expect(resolveAutomationWorkflowAcceptedSnapshot({
            ...request,
            acceptedEnvelope: await acceptedEnvelope({ ...seeded, runId, permission: "read-only" }),
        })).rejects.toMatchObject({ code: "currentness_conflict" });
        await expect(resolveAutomationWorkflowAcceptedSnapshot({ ...request, machineId: randomUUID() })).rejects.toMatchObject({ code: "currentness_conflict" });
    });

    it("settles Automation-origin workflow success with the incumbent Automation terminal semantics", async () => {
        const seeded = await seed();
        const automation = await db.automation.create({ data: {
            accountId: seeded.accountId,
            name: "Workflow automation",
            targetType: null,
            templateCiphertext: "{}",
        }, select: { id: true } });
        const runId = randomUUID();
        const rootId = randomUUID();
        await db.automationRun.create({ data: {
            id: runId,
            accountId: seeded.accountId,
            originKind: "automation",
            automationId: automation.id,
            state: "claimed",
            causeKind: "manual",
            causeOccurredAt: new Date(),
            scheduledAt: new Date(),
            dueAt: new Date(),
            claimedByMachineId: seeded.machineId,
            leaseExpiresAt: new Date(Date.now() + 30_000),
            attempt: 1,
            executionInputEnvelope: workflowDefinitionEnvelope(),
            workflowAcceptedSnapshotEnvelope: await acceptedEnvelope({ ...seeded, runId }),
            workflowCustodyState: "pending",
            assignments: { create: { machineId: seeded.machineId, priority: 0 } },
        } });
        await initializeWorkflowRunExecutionOwner({
            accountId: seeded.accountId,
            accountCurrentness: await accountCurrentness(seeded.accountId),
            runId,
            machineId: seeded.machineId,
            parentAttempt: 1,
            expectedRevision: 0,
            checkpointEnvelope: checkpointEnvelope(seeded.accountId, runId, rootId, 1n),
            rootInvocation: {
                id: rootId,
                contentEnvelope: progressEnvelope({ ...seeded, runId, id: rootId, sequence: 0n, parentRecordId: null, memberOrdinal: 0n }),
            },
        });
        await commitWorkflowInvocationFact({
            accountId: seeded.accountId,
            runId,
            machineId: seeded.machineId,
            parentAttempt: 1,
            invocationId: rootId,
            invocationAttempt: 0n,
            expectedLifecycle: "pending",
            lifecycle: "completed",
            contentEnvelope: progressEnvelope({ ...seeded, runId, id: rootId, sequence: 0n, parentRecordId: null, memberOrdinal: 0n }),
        });

        const revisionBeforeHeartbeat = (await getWorkflowRun({ accountId: seeded.accountId, runId })).run.revision;
        await expect(heartbeatAutomationRun({
            accountId: seeded.accountId,
            runId,
            machineId: seeded.machineId,
            attempt: 1,
            leaseDurationMs: 30_000,
        })).resolves.toMatchObject({ ok: true });

        await expect(pauseWorkflowRun({
            accountId: seeded.accountId,
            runId,
            expectedRevision: revisionBeforeHeartbeat,
        })).resolves.toMatchObject({
            intent: "pause_requested",
            run: { state: "pause_requested", revision: 2 },
        });

        await transitionWorkflowRun({
            accountId: seeded.accountId,
            runId,
            machineId: seeded.machineId,
            parentAttempt: 1,
            expectedRevision: 2,
            state: "succeeded",
            checkpointEnvelope: checkpointEnvelope(seeded.accountId, runId, rootId, 1n),
            resultEnvelope: finalResultEnvelope(seeded.accountId, runId),
            custodyState: "settled",
        });

        await expect(db.automation.findUniqueOrThrow({ where: { id: automation.id }, select: { lastRunAt: true } }))
            .resolves.toEqual({ lastRunAt: null });
        await expect(db.automationRunEvent.findMany({ where: { runId }, select: { type: true } }))
            .resolves.toEqual([expect.objectContaining({ type: "run_succeeded" })]);
        const summaryEntityId = buildAutomationRunSummaryChangeEntityIdV1(automation.id, runId);
        await expect(db.accountChange.findFirst({
            where: { accountId: seeded.accountId, kind: "automation", entityId: summaryEntityId },
            select: { entityId: true },
        })).resolves.toEqual({ entityId: summaryEntityId });
    });

    it.each([
        ["failed", "run_failed"],
        ["cancelled", "run_cancelled"],
        ["outcome_uncertain", "run_outcome_uncertain"],
    ] as const)("settles Automation-origin workflow %s with the incumbent Automation terminal semantics", async (state, eventType) => {
        const seeded = await seed();
        const automation = await db.automation.create({ data: {
            accountId: seeded.accountId,
            name: `Workflow automation ${state}`,
            targetType: null,
            templateCiphertext: "{}",
        }, select: { id: true } });
        const runId = randomUUID();
        const rootId = randomUUID();
        await db.automationRun.create({ data: {
            id: runId,
            accountId: seeded.accountId,
            originKind: "automation",
            automationId: automation.id,
            state: "claimed",
            causeKind: "manual",
            causeOccurredAt: new Date(),
            scheduledAt: new Date(),
            dueAt: new Date(),
            claimedByMachineId: seeded.machineId,
            attempt: 1,
            executionInputEnvelope: workflowDefinitionEnvelope(),
            workflowAcceptedSnapshotEnvelope: await acceptedEnvelope({ ...seeded, runId }),
            workflowCustodyState: "pending",
            assignments: { create: { machineId: seeded.machineId, priority: 0 } },
        } });
        await initializeWorkflowRunExecutionOwner({
            accountId: seeded.accountId,
            accountCurrentness: await accountCurrentness(seeded.accountId),
            runId,
            machineId: seeded.machineId,
            parentAttempt: 1,
            expectedRevision: 0,
            checkpointEnvelope: checkpointEnvelope(seeded.accountId, runId, rootId, 1n),
            rootInvocation: {
                id: rootId,
                contentEnvelope: progressEnvelope({ ...seeded, runId, id: rootId, sequence: 0n, parentRecordId: null, memberOrdinal: 0n }),
            },
        });

        await expect(transitionWorkflowRun({
            accountId: seeded.accountId,
            runId,
            machineId: seeded.machineId,
            parentAttempt: 1,
            expectedRevision: 1,
            state,
            checkpointEnvelope: checkpointEnvelope(seeded.accountId, runId, rootId, 1n),
            custodyState: "settled",
            invocationTransitions: [{ id: rootId, expectedLifecycle: "pending", lifecycle: state }],
        })).resolves.toMatchObject({ state, workflowCustodyState: "settled" });
        await expect(db.automationRunEvent.findMany({ where: { runId }, select: { type: true } }))
            .resolves.toEqual([{ type: eventType }]);
        await expect(db.automation.findUniqueOrThrow({ where: { id: automation.id }, select: { lastRunAt: true } }))
            .resolves.toEqual({ lastRunAt: null });
        const summaryEntityId = buildAutomationRunSummaryChangeEntityIdV1(automation.id, runId);
        await expect(db.accountChange.findFirst({
            where: { accountId: seeded.accountId, kind: "automation", entityId: summaryEntityId },
            select: { entityId: true },
        })).resolves.toEqual({ entityId: summaryEntityId });
    });

    it.each([
        "succeeded",
        "failed",
        "cancelled",
        "outcome_uncertain",
    ] as const)("keeps a terminal %s workflow Run and its invocation facts immutable", async (terminalState) => {
        const seeded = await seed();
        const runId = randomUUID();
        await admitWorkflowRun({
            accountId: seeded.accountId,
            runId,
            origin: { kind: "direct" },
            machineId: seeded.machineId,
            acceptedEnvelope: await acceptedEnvelope({ ...seeded, runId }),
        });
        const rootId = randomUUID();
        await initializeWorkflowRunExecution({
            accountId: seeded.accountId,
            runId,
            expectedRevision: 0,
            checkpointEnvelope: checkpointEnvelope(seeded.accountId, runId, rootId, 1n),
            rootInvocation: {
                id: rootId,
                contentEnvelope: progressEnvelope({ ...seeded, runId, id: rootId, sequence: 0n, parentRecordId: null, memberOrdinal: 0n }),
            },
        });
        await transitionWorkflowRun({
            accountId: seeded.accountId,
            runId,
            machineId: seeded.machineId,
            parentAttempt: 1,
            expectedRevision: 1,
            state: terminalState,
            checkpointEnvelope: checkpointEnvelope(seeded.accountId, runId, rootId, 1n),
            resultEnvelope: finalResultEnvelope(seeded.accountId, runId, "terminal-result"),
            custodyState: "pending",
        });
        const parentSelect = {
            state: true,
            revision: true,
            workflowCheckpointEnvelope: true,
            resultEnvelope: true,
            finishedAt: true,
            updatedAt: true,
        } as const;
        const invocationSelect = {
            id: true,
            runId: true,
            sequence: true,
            parentRecordId: true,
            memberOrdinal: true,
            attempt: true,
            lifecycle: true,
            contentEnvelope: true,
            createdAt: true,
            updatedAt: true,
        } as const;
        const parentBefore = await db.automationRun.findUniqueOrThrow({ where: { id: runId }, select: parentSelect });
        const invocationBefore = await db.workflowRunInvocation.findUniqueOrThrow({ where: { id: rootId }, select: invocationSelect });
        const rejoinedBefore = await getWorkflowRun({ accountId: seeded.accountId, runId });

        await expect(transitionWorkflowRun({
            accountId: seeded.accountId,
            runId,
            machineId: seeded.machineId,
            parentAttempt: 1,
            expectedRevision: parentBefore.revision,
            state: "running",
            checkpointEnvelope: checkpointEnvelope(seeded.accountId, runId, rootId, 2n),
            resultEnvelope: finalResultEnvelope(seeded.accountId, runId, "mutated-result"),
            custodyState: "pending",
            invocationTransitions: [{ id: rootId, expectedLifecycle: "pending", lifecycle: "running" }],
        })).rejects.toMatchObject({ code: "currentness_conflict" });

        await expect(db.automationRun.findUniqueOrThrow({ where: { id: runId }, select: parentSelect }))
            .resolves.toEqual(parentBefore);
        await expect(db.workflowRunInvocation.findUniqueOrThrow({ where: { id: rootId }, select: invocationSelect }))
            .resolves.toEqual(invocationBefore);
        await expect(getWorkflowRun({ accountId: seeded.accountId, runId }))
            .resolves.toEqual(rejoinedBefore);
    });

    it.each(["succeeded", "failed", "declined"] as const)("settles exact recovery-shaped %s custody without replaying Automation terminal effects", async (ending) => {
        const state = ending === "declined" ? "failed" : ending;
        const seeded = await seed();
        const automation = await db.automation.create({ data: {
            accountId: seeded.accountId,
            name: "Recovered workflow settlement",
            targetType: null,
            templateCiphertext: "{}",
        }, select: { id: true } });
        const runId = randomUUID();
        const rootId = randomUUID();
        const checkpoint = checkpointEnvelope(seeded.accountId, runId, rootId, 1n);
        await db.automationRun.create({ data: {
            id: runId,
            accountId: seeded.accountId,
            originKind: "automation",
            automationId: automation.id,
            state: "claimed",
            causeKind: "manual",
            causeOccurredAt: new Date(),
            scheduledAt: new Date(),
            dueAt: new Date(),
            claimedByMachineId: seeded.machineId,
            attempt: 1,
            executionInputEnvelope: workflowDefinitionEnvelope(),
            workflowAcceptedSnapshotEnvelope: await acceptedEnvelope({ ...seeded, runId }),
            workflowCustodyState: "pending",
            assignments: { create: { machineId: seeded.machineId, priority: 0 } },
        } });
        await initializeWorkflowRunExecutionOwner({
            accountId: seeded.accountId,
            accountCurrentness: await accountCurrentness(seeded.accountId),
            runId,
            machineId: seeded.machineId,
            parentAttempt: 1,
            expectedRevision: 0,
            checkpointEnvelope: checkpoint,
            rootInvocation: {
                id: rootId,
                contentEnvelope: progressEnvelope({ ...seeded, runId, id: rootId, sequence: 0n, parentRecordId: null, memberOrdinal: 0n }),
            },
        });
        await transitionWorkflowRun({
            accountId: seeded.accountId,
            runId,
            machineId: seeded.machineId,
            parentAttempt: 1,
            expectedRevision: 1,
            state,
            ...(ending === "declined" ? { errorCode: "approval_rejected" } : {}),
            checkpointEnvelope: checkpoint,
            custodyState: "pending",
            invocationTransitions: [{ id: rootId, expectedLifecycle: "pending", lifecycle: "completed" }],
        });
        const terminalBeforeSettlement = await db.automationRun.findUniqueOrThrow({
            where: { id: runId },
            select: { revision: true, finishedAt: true },
        });
        expect(terminalBeforeSettlement.revision).toBe(2);
        expect(terminalBeforeSettlement.finishedAt).toBeInstanceOf(Date);
        // The person who declined knows how the Run ended.
        if (ending === "declined") expect((await getWorkflowRun({ accountId: seeded.accountId, runId })).run)
            .toMatchObject({ failureUnseen: false, attentionRequired: false });
        if (ending === "failed") {
            const { app, headers } = await createReviewStorageApp(seeded.accountId);
            try {
                const opened = await getWorkflowRun({ accountId: seeded.accountId, runId });
                expect(opened.run).toMatchObject({ failureUnseen: true, attentionSeenFailureAt: null });
                const seen = await app.inject({ method: "POST", url: "/v3/automations/runs/workflow-storage", headers,
                    payload: { operation: "read_state.set", runId, revision: 2,
                        failedAt: terminalBeforeSettlement.finishedAt!.toISOString() } });
                expect(seen.statusCode, seen.body).toBe(200);
                expect(seen.json()).toEqual({ runId, attentionSeenFailureAt: terminalBeforeSettlement.finishedAt!.toISOString() });
                const repeat = await app.inject({ method: "POST", url: "/v3/automations/runs/workflow-storage", headers,
                    payload: { operation: "read_state.set", runId, revision: 2,
                        failedAt: terminalBeforeSettlement.finishedAt!.toISOString() } });
                expect(repeat.statusCode, repeat.body).toBe(200);
                expect((await getWorkflowRun({ accountId: seeded.accountId, runId })).run)
                    .toMatchObject({ revision: 2, failureUnseen: false, attentionRequired: false });
            } finally { await app.close(); }
        }
        const invocationBeforeSettlement = await db.workflowRunInvocation.findUniqueOrThrow({
            where: { id: rootId },
            select: { lifecycle: true, contentEnvelope: true, updatedAt: true },
        });

        await expect(transitionWorkflowRun({
            accountId: seeded.accountId,
            runId,
            machineId: seeded.machineId,
            parentAttempt: 1,
            expectedRevision: 2,
            state,
            checkpointEnvelope: checkpointEnvelope(seeded.accountId, runId, rootId, 2n),
            custodyState: "settled",
            invocationTransitions: [{ id: rootId, expectedLifecycle: "completed", lifecycle: "completed" }],
        })).rejects.toMatchObject({ code: "currentness_conflict" });
        await expect(transitionWorkflowRun({
            accountId: seeded.accountId,
            runId,
            machineId: seeded.machineId,
            parentAttempt: 1,
            expectedRevision: 2,
            state,
            checkpointEnvelope: checkpoint,
            custodyState: "settled",
            invocationTransitions: [{ id: rootId, expectedLifecycle: "completed", lifecycle: "needs_attention" }],
        })).rejects.toMatchObject({ code: "currentness_conflict" });

        await expect(transitionWorkflowRun({
            accountId: seeded.accountId,
            runId,
            machineId: seeded.machineId,
            parentAttempt: 1,
            expectedRevision: 2,
            state,
            checkpointEnvelope: checkpoint,
            custodyState: "settled",
            invocationTransitions: [{ id: rootId, expectedLifecycle: "completed", lifecycle: "completed" }],
        })).resolves.toMatchObject({
            state,
            workflowCustodyState: "settled",
            revision: 3,
        });
        if (state === "failed") expect((await getWorkflowRun({ accountId: seeded.accountId, runId })).run)
            .toMatchObject({ state: "failed", revision: 3, failureUnseen: false, attentionRequired: false });
        await expect(db.automationRun.findUniqueOrThrow({
            where: { id: runId },
            select: { workflowCheckpointEnvelope: true, resultEnvelope: true, finishedAt: true },
        })).resolves.toEqual({ workflowCheckpointEnvelope: checkpoint, resultEnvelope: null,
            finishedAt: terminalBeforeSettlement.finishedAt });
        await expect(db.workflowRunInvocation.findUniqueOrThrow({
            where: { id: rootId },
            select: { lifecycle: true, contentEnvelope: true, updatedAt: true },
        })).resolves.toEqual(invocationBeforeSettlement);
        await expect(db.automationRunEvent.findMany({ where: { runId }, select: { type: true } }))
            .resolves.toEqual([{ type: state === "failed" ? "run_failed" : "run_succeeded" }]);
    });

    it.each(["ready", "handingOff"] as const)(
        "retains a terminal workflow Run while reply custody is %s",
        async (replyHandoffState) => {
            const seeded = await seedTerminalWorkflowRunWithReplyCustody(replyHandoffState);

            await expect(deleteWorkflowRun({
                accountId: seeded.accountId,
                runId: seeded.runId,
                expectedRevision: 0,
            })).rejects.toMatchObject({ code: "custody_pending" });
            await expect(db.automationRun.findUnique({ where: { id: seeded.runId }, select: { id: true } }))
                .resolves.toEqual({ id: seeded.runId });
        },
    );

    it.each(["accepted", "suppressed", "blocked"] as const)(
        "deletes a terminal workflow Run after reply custody is %s",
        async (replyHandoffState) => {
            const seeded = await seedTerminalWorkflowRunWithReplyCustody(replyHandoffState);

            await expect(deleteWorkflowRun({
                accountId: seeded.accountId,
                runId: seeded.runId,
                expectedRevision: 0,
            })).resolves.toEqual({ deleted: true, runId: seeded.runId });
            await expect(db.automationRun.findUnique({ where: { id: seeded.runId }, select: { id: true } }))
                .resolves.toBeNull();
        },
    );

    it("reports a stale revision on an otherwise deletable Run as a currentness conflict, not an ineligible state", async () => {
        const seeded = await seedTerminalWorkflowRunWithReplyCustody("accepted");

        await expect(deleteWorkflowRun({
            accountId: seeded.accountId,
            runId: seeded.runId,
            expectedRevision: 7,
        })).rejects.toMatchObject({ code: "currentness_conflict" });
        await expect(db.automationRun.findUnique({ where: { id: seeded.runId }, select: { id: true } }))
            .resolves.toEqual({ id: seeded.runId });
    });

    it.each(["running", "paused", "interrupted"] as const)(
        "rejects settled custody while the workflow parent remains %s",
        async (state) => {
            const seeded = await seed();
            const runId = randomUUID();
            await admitWorkflowRun({
                accountId: seeded.accountId,
                runId,
                origin: { kind: "direct" },
                machineId: seeded.machineId,
                acceptedEnvelope: await acceptedEnvelope({ ...seeded, runId }),
            });
            await db.automationRun.update({
                where: { id: runId },
                data: { state, claimedByMachineId: seeded.machineId, attempt: 1 },
            });

            await expect(transitionWorkflowRun({
                accountId: seeded.accountId,
                runId,
                machineId: seeded.machineId,
                parentAttempt: 1,
                expectedRevision: 0,
                state,
                checkpointEnvelope: checkpointEnvelope(seeded.accountId, runId, randomUUID(), 1n),
                custodyState: "settled",
            })).rejects.toMatchObject({ code: "currentness_conflict" });
            await expect(db.automationRun.findUniqueOrThrow({
                where: { id: runId },
                select: { state: true, workflowCustodyState: true, revision: true },
            })).resolves.toEqual({ state, workflowCustodyState: "pending", revision: 0 });
        },
    );

    it("allows a terminal workflow transition to settle eligible custody", async () => {
        const seeded = await seed();
        const runId = randomUUID();
        await admitWorkflowRun({
            accountId: seeded.accountId,
            runId,
            origin: { kind: "direct" },
            machineId: seeded.machineId,
            acceptedEnvelope: await acceptedEnvelope({ ...seeded, runId }),
        });
        await db.automationRun.update({
            where: { id: runId },
            data: { state: "running", claimedByMachineId: seeded.machineId, attempt: 1 },
        });

        await expect(transitionWorkflowRun({
            accountId: seeded.accountId,
            runId,
            machineId: seeded.machineId,
            parentAttempt: 1,
            expectedRevision: 0,
            state: "succeeded",
            checkpointEnvelope: checkpointEnvelope(seeded.accountId, runId, randomUUID(), 1n),
            custodyState: "settled",
        })).resolves.toMatchObject({
            state: "succeeded",
            workflowCustodyState: "settled",
            revision: 1,
            // The terminal transition's own instant, so a reader can state when the Run finished.
            finishedAt: expect.stringMatching(/^\d{4}-\d{2}-\d{2}T/),
        });
    });

    it("finds off-page invocation attention and settles terminal invocation custody independently of origin delivery", async () => {
        const seeded = await seed();
        const runId = randomUUID();
        await admitWorkflowRun({ accountId: seeded.accountId, runId, origin: { kind: "direct", originSessionId: seeded.sessionId }, machineId: seeded.machineId, acceptedEnvelope: await acceptedEnvelope({ ...seeded, runId, originSessionId: seeded.sessionId, deliver: true }), resultDelivery: { kind: "originating_session" } });
        await expect(getWorkflowRun({ accountId: seeded.accountId, runId })).resolves.toMatchObject({
            run: {
                availability: {
                    inspectExecution: false,
                    disabledReasons: expect.arrayContaining([
                        expect.objectContaining({ operation: "inspect_execution", code: "execution_not_admitted" }),
                    ]),
                },
            },
        });
        const rootId = randomUUID();
        await initializeWorkflowRunExecution({ accountId: seeded.accountId, runId, expectedRevision: 0, checkpointEnvelope: checkpointEnvelope(seeded.accountId, runId, rootId, 1n), rootInvocation: { id: rootId, contentEnvelope: progressEnvelope({ ...seeded, runId, id: rootId, sequence: 0n, parentRecordId: null, memberOrdinal: 0n }) } });
        await expect(getWorkflowRun({ accountId: seeded.accountId, runId })).resolves.toMatchObject({
            run: { availability: { inspectExecution: true } },
        });
        const approvalId = randomUUID();
        await db.workflowRunInvocation.create({ data: { id: approvalId, runId, sequence: 1n, parentRecordId: rootId, memberOrdinal: 0n, attempt: 0n, lifecycle: "waiting_for_approval", contentEnvelope: progressEnvelope({ ...seeded, runId, id: approvalId, sequence: 1n, parentRecordId: rootId, memberOrdinal: 0n }) } });
        const attention = await listWorkflowRuns({ accountId: seeded.accountId, attention: "required", limit: 1, pageByteLimit: EXTERNAL_ACTION_RESPONSE_MAX_SERIALIZED_BYTES });
        expect(attention.runs.map((run) => run.id)).toContain(runId);
        await db.workflowRunInvocation.update({ where: { id: approvalId }, data: { lifecycle: "waiting_for_review" } });
        await expect(waitWorkflowRun({ accountId: seeded.accountId, runId, conditions: ["attention"] }))
            .resolves.toMatchObject({ observation: "needs_attention", matchedCondition: "attention", run: { attentionRequired: true } });
        await expect(waitWorkflowRun({ accountId: seeded.accountId, runId, conditions: ["terminal"], timeoutSeconds: 0 }))
            .resolves.toMatchObject({ observation: "timeout", run: { attentionRequired: true } });
        await expect(waitWorkflowRun({ accountId: seeded.accountId, runId, timeoutSeconds: 0 }))
            .resolves.toMatchObject({ observation: "needs_attention", run: { id: runId } });
        await db.workflowRunInvocation.update({ where: { id: approvalId }, data: { lifecycle: "cancel_requested" } });
        await expect(waitWorkflowRun({ accountId: seeded.accountId, runId, timeoutSeconds: 0 }))
            .resolves.toMatchObject({ observation: "timeout", run: { id: runId, attentionRequired: false } });
        // Direct workflow states are broader than the incumbent Automation
        // state machine and must not be parsed by Automation success effects.
        await db.automationRun.update({ where: { id: runId }, data: { state: "interrupted" } });
        await transitionWorkflowRun({
            accountId: seeded.accountId,
            runId,
            machineId: seeded.machineId,
            parentAttempt: 1,
            expectedRevision: 1,
            state: "succeeded",
            checkpointEnvelope: checkpointEnvelope(seeded.accountId, runId, rootId, 2n),
            resultEnvelope: finalResultEnvelope(seeded.accountId, runId),
            custodyState: "pending",
            invocationTransitions: [{ id: rootId, expectedLifecycle: "pending", lifecycle: "completed" }],
        });
        await expect(transitionWorkflowRun({ accountId: seeded.accountId, runId, machineId: seeded.machineId, parentAttempt: 1, expectedRevision: 2,
            state: "succeeded", checkpointEnvelope: checkpointEnvelope(seeded.accountId, runId, rootId, 2n), custodyState: "settled" }))
            .rejects.toMatchObject({ code: "currentness_conflict" });
        await db.workflowRunInvocation.update({ where: { id: approvalId }, data: { lifecycle: "completed" } });
        const settled = await transitionWorkflowRun({ accountId: seeded.accountId, runId, machineId: seeded.machineId, parentAttempt: 1, expectedRevision: 2,
            state: "succeeded", checkpointEnvelope: checkpointEnvelope(seeded.accountId, runId, rootId, 2n), custodyState: "settled" });
        expect(settled).toMatchObject({ state: "succeeded", workflowCustodyState: "settled", originDeliveryAckRevision: 0 });
    });

    it("selects one exact Run through the lean list page without reading history", async () => {
        const seeded = await seed();
        const runId = randomUUID();
        const otherRunId = randomUUID();
        for (const id of [runId, otherRunId]) {
            await admitWorkflowRun({
                accountId: seeded.accountId,
                runId: id,
                origin: { kind: "direct" },
                machineId: seeded.machineId,
                acceptedEnvelope: await acceptedEnvelope({ ...seeded, runId: id }),
            });
        }

        const page = await listWorkflowRuns({ accountId: seeded.accountId, runId, pageByteLimit: EXTERNAL_ACTION_RESPONSE_MAX_SERIALIZED_BYTES });

        // The exact selection returns the lean row and exact opaque sidecars:
        // no child invocation pages, no usage scan, no cursor to follow.
        expect(page.runs.map((run) => run.id)).toEqual([runId]);
        expect(Object.keys(page.acceptedEnvelopesByRunId)).toEqual([runId]);
        expect(page.nextCursor).toBeUndefined();
        await expect(listWorkflowRuns({
            accountId: seeded.accountId,
            runId: randomUUID(),
            pageByteLimit: 4096,
        })).resolves.toMatchObject({ runs: [] });

        const batch = await listWorkflowRuns({ accountId: seeded.accountId, runIds: [runId],
            invocationProvenance: [{ runId, invocationRecordIds: ['missing-step'] }],
            pageByteLimit: EXTERNAL_ACTION_RESPONSE_MAX_SERIALIZED_BYTES });
        expect(batch.runs.map(run => run.id)).toEqual([runId]);
        expect(batch.invocationProgressByRunId).toEqual({ [runId]: [] });
        const rootId = randomUUID();
        const ids = [randomUUID(), randomUUID()];
        await initializeWorkflowRunExecution({ accountId: seeded.accountId, runId, expectedRevision: 0,
            checkpointEnvelope: checkpointEnvelope(seeded.accountId, runId, rootId, 1n),
            rootInvocation: { id: rootId, contentEnvelope: progressEnvelope({ ...seeded, runId, id: rootId,
                sequence: 0n, parentRecordId: null, memberOrdinal: 0n }) } });
        const envelopes = ids.map((id, ordinal) => progressEnvelope({ ...seeded, runId, id,
            sequence: BigInt(ordinal + 1), parentRecordId: rootId, memberOrdinal: BigInt(ordinal) }));
        await admitWorkflowInvocationsWithClaim({ accountId: seeded.accountId, runId, expectedRevision: 1,
            checkpointEnvelope: checkpointEnvelope(seeded.accountId, runId, rootId, 3n),
            invocations: ids.map((id, ordinal) => ({ id, sequence: BigInt(ordinal + 1), parentRecordId: rootId,
                memberOrdinal: BigInt(ordinal), contentEnvelope: envelopes[ordinal]! })) });
        const selected = await listWorkflowRuns({ accountId: seeded.accountId, runIds: [runId, otherRunId],
            invocationProvenance: [
                { runId: otherRunId, invocationRecordIds: [ids[0]!] },
                { runId, invocationRecordIds: [...Array.from({ length: 1_050 }, (_, i) => `missing-invocation-${i}`), ids[1]!] },
                { runId, invocationRecordIds: [ids[1]!] },
            ],
            pageByteLimit: EXTERNAL_ACTION_RESPONSE_MAX_SERIALIZED_BYTES });
        expect(selected.runs).toHaveLength(2);
        expect(selected.invocationProgressByRunId?.[runId]).toEqual([{ index: expect.objectContaining({ id: ids[1], runId }), contentEnvelope: envelopes[1] }]);
        expect(selected.invocationProgressByRunId?.[otherRunId]).toEqual([]);
    });

    it("returns only parked invocation progress in the authorized Session Run page", async () => {
        const seeded = await seed();
        const outsider = await seed();
        const runId = randomUUID();
        const rootId = randomUUID();
        await admitWorkflowRun({ ...seeded, runId, origin: { kind: "direct", originSessionId: seeded.sessionId },
            acceptedEnvelope: await acceptedEnvelope({ ...seeded, runId, originSessionId: seeded.sessionId }) });
        await initializeWorkflowRunExecution({ accountId: seeded.accountId, runId, expectedRevision: 0,
            checkpointEnvelope: checkpointEnvelope(seeded.accountId, runId, rootId, 1n),
            rootInvocation: { id: rootId, contentEnvelope: progressEnvelope({ ...seeded, runId, id: rootId,
                sequence: 0n, parentRecordId: null, memberOrdinal: 0n }) } });
        const lifecycles = ["waiting_for_review", "completed", "waiting_for_review"] as const;
        const ids = await Promise.all(lifecycles.map(async (lifecycle, ordinal) => {
            const id = randomUUID();
            const sequence = BigInt(ordinal + 1);
            await db.workflowRunInvocation.create({ data: { id, runId, sequence, parentRecordId: rootId, memberOrdinal: sequence,
                attempt: 0n, lifecycle, contentEnvelope: progressEnvelope({ ...seeded, runId, id,
                    sequence, parentRecordId: rootId, memberOrdinal: sequence }) } });
            return id;
        }));
        const request = { accountId: seeded.accountId, originSessionId: seeded.sessionId,
            pageByteLimit: EXTERNAL_ACTION_RESPONSE_MAX_SERIALIZED_BYTES };
        const page = await listWorkflowRuns({ ...request, includeActiveWaits: true });
        expect(page.invocationProgressByRunId?.[runId]?.map(row => row.index.id).sort()).toEqual([ids[0], ids[2]].sort());
        await expect(listWorkflowRuns(request)).resolves.not.toHaveProperty("invocationProgressByRunId");
        const outside = await listWorkflowRuns({ ...request, accountId: outsider.accountId, includeActiveWaits: true });
        expect(outside.runs).toEqual([]);
        expect(outside.invocationProgressByRunId).toEqual({});
    });

    it("lists a qualified subject only inside the caller’s accessible Runs and batches their waits", async () => {
        const owner = await seed();
        const outsider = await seed();
        const serverId = await getOrCreateServerIdentityId(process.env);
        const entry = {
            source: { pluginId: "happier.scm.forge.github", localId: "github-forge" },
            kindId: "pull-request", collisionScope: "github:4210", entryId: "12",
        };
        const subjectIndex = projectTriageEntryAutomationSubjectV1(serverId, entry);
        const siblingSubject = projectTriageEntryAutomationSubjectV1(serverId, { ...entry, collisionScope: "github:7331" });
        async function start(account: typeof owner, index: typeof subjectIndex) {
            const runId = randomUUID();
            const sealed = sealWorkflowRunAcceptedEnvelopesV1({ mode: "plain", accountId: account.accountId, runId,
                acceptedSnapshot: await acceptedSnapshotFixture(account) });
            await admitWorkflowRun({ ...account, runId, origin: { kind: "direct" }, subjectIndex: index, ...sealed });
            return runId;
        }
        const linkedRunIds = [await start(owner, subjectIndex), await start(owner, subjectIndex)];
        for (const runId of linkedRunIds) {
            const rootId = randomUUID();
            const waitId = randomUUID();
            await initializeWorkflowRunExecution({ accountId: owner.accountId, runId, expectedRevision: 0,
                checkpointEnvelope: checkpointEnvelope(owner.accountId, runId, rootId, 1n),
                rootInvocation: { id: rootId, contentEnvelope: progressEnvelope({ ...owner, runId, id: rootId,
                    sequence: 0n, parentRecordId: null, memberOrdinal: 0n }) } });
            await db.workflowRunInvocation.create({ data: { id: waitId, runId, sequence: 1n, parentRecordId: rootId,
                memberOrdinal: 1n, attempt: 0n, lifecycle: "waiting_for_review", contentEnvelope: progressEnvelope({
                    ...owner, runId, id: waitId, sequence: 1n, parentRecordId: rootId, memberOrdinal: 1n }) } });
        }
        await start(owner, siblingSubject);
        const request = { subjectIndex, includeActiveWaits: true as const, pageByteLimit: EXTERNAL_ACTION_RESPONSE_MAX_SERIALIZED_BYTES };
        let waitReads = 0;
        let runReads = 0;
        const stopObserving = observeSqliteRequests({ before(query) {
            if (query.model === "AutomationRun" && query.action === "findMany") runReads++;
            if (query.model === "WorkflowRunInvocation" && query.action === "findMany"
                && JSON.stringify(query.args, (_, value) => typeof value === "bigint" ? String(value) : value)
                    ?.includes('"lifecycle":"waiting_for_review"')) waitReads++;
        } });
        const page = await listWorkflowRuns({ ...request, accountId: owner.accountId }).finally(stopObserving);
        expect(page.runs.map(run => run.id).sort()).toEqual(linkedRunIds.sort());
        expect(Object.values(page.invocationProgressByRunId ?? {}).flat().map(row => row.index.runId).sort()).toEqual(linkedRunIds);
        expect(waitReads).toBe(1);
        expect(runReads).toBe(1);

        await expect(listWorkflowRuns({ ...request, accountId: outsider.accountId }))
            .resolves.toMatchObject({ runs: [], invocationProgressByRunId: {} });
        const independentRunId = await start(outsider, subjectIndex);
        const independentPage = await listWorkflowRuns({ ...request, accountId: outsider.accountId });
        expect(independentPage.runs.map(run => run.id)).toEqual([independentRunId]);
        expect(independentPage.invocationProgressByRunId).toEqual({ [independentRunId]: [] });
    });

    it("lists a summarized Run by its sealed display summary and a pre-summary Run by its accepted snapshot", async () => {
        const seeded = await seed();
        const summarized = [randomUUID(), randomUUID(), randomUUID()];
        const presummary = randomUUID();
        const displayByRunId: Record<string, string> = {};
        for (const runId of summarized) {
            const sealed = sealWorkflowRunAcceptedEnvelopesV1({ mode: "plain", accountId: seeded.accountId, runId,
                acceptedSnapshot: await acceptedSnapshotFixture(seeded) });
            displayByRunId[runId] = sealed.displayEnvelope;
            await admitWorkflowRun({ accountId: seeded.accountId, runId, origin: { kind: "direct" }, machineId: seeded.machineId, ...sealed });
        }
        await admitWorkflowRun({ accountId: seeded.accountId, runId: presummary, origin: { kind: "direct" }, machineId: seeded.machineId,
            acceptedEnvelope: await acceptedEnvelope({ ...seeded, runId: presummary }) });

        const page = await listWorkflowRuns({ accountId: seeded.accountId, pageByteLimit: EXTERNAL_ACTION_RESPONSE_MAX_SERIALIZED_BYTES });
        expect(page.runs).toHaveLength(4);
        // One opaque row source per member: the summary, or the snapshot for a Run admitted before summaries.
        expect(Object.keys(page.acceptedEnvelopesByRunId)).toEqual([presummary]);
        expect(page.displayEnvelopesByRunId).toEqual(displayByRunId);

        // A page that names authored steps still carries every frozen program.
        const named = await listWorkflowRuns({ accountId: seeded.accountId, runIds: [...summarized, presummary],
            invocationProvenance: [{ runId: summarized[0]!, invocationRecordIds: ["missing-step"] }],
            pageByteLimit: EXTERNAL_ACTION_RESPONSE_MAX_SERIALIZED_BYTES });
        expect(Object.keys(named.acceptedEnvelopesByRunId).sort()).toEqual([...summarized, presummary].sort());
        expect(named.displayEnvelopesByRunId).toBeUndefined();
    });

    it("lists an attention page by its display summaries and held progress, without the frozen program", async () => {
        const seeded = await seed();
        const runId = randomUUID();
        const sealed = sealWorkflowRunAcceptedEnvelopesV1({ mode: "plain", accountId: seeded.accountId, runId,
            acceptedSnapshot: await acceptedSnapshotFixture(seeded) });
        await admitWorkflowRun({ accountId: seeded.accountId, runId, origin: { kind: "direct" }, machineId: seeded.machineId, ...sealed });
        const rootId = randomUUID();
        await initializeWorkflowRunExecution({ accountId: seeded.accountId, runId, expectedRevision: 0, checkpointEnvelope: checkpointEnvelope(seeded.accountId, runId, rootId, 1n),
            rootInvocation: { id: rootId, contentEnvelope: progressEnvelope({ ...seeded, runId, id: rootId, sequence: 0n, parentRecordId: null, memberOrdinal: 0n }) } });
        const heldId = randomUUID();
        await db.workflowRunInvocation.create({ data: { id: heldId, runId, sequence: 1n, parentRecordId: rootId, memberOrdinal: 0n, attempt: 0n, lifecycle: "waiting_for_review",
            contentEnvelope: progressEnvelope({ ...seeded, runId, id: heldId, sequence: 1n, parentRecordId: rootId, memberOrdinal: 0n }) } });
        const attention = await listWorkflowRuns({ accountId: seeded.accountId, attention: "required", pageByteLimit: EXTERNAL_ACTION_RESPONSE_MAX_SERIALIZED_BYTES });
        // The Inbox names the held step from the summary's step names: the page ships no frozen program.
        expect({ runs: attention.runs.map(run => run.id), programs: Object.keys(attention.acceptedEnvelopesByRunId),
            summaries: Object.keys(attention.displayEnvelopesByRunId ?? {}), held: Object.keys(attention.heldProgressByRunId ?? {}) })
            .toEqual({ runs: [runId], programs: [], summaries: [runId], held: [runId] });
    });

    it("shortens Run and invocation pages for the complete external Action response envelope", async () => {
        const seeded = await seed();
        const runIds = [randomUUID(), randomUUID(), randomUUID()];
        for (const runId of runIds) {
            await admitWorkflowRun({
                accountId: seeded.accountId,
                runId,
                origin: { kind: "direct" },
                machineId: seeded.machineId,
                acceptedEnvelope: await acceptedEnvelope({ ...seeded, runId }),
            });
        }

        const firstRunPage = await listWorkflowRuns({
            accountId: seeded.accountId,
            limit: 1,
            pageByteLimit: EXTERNAL_ACTION_RESPONSE_MAX_SERIALIZED_BYTES,
        });
        expect(firstRunPage).toMatchObject({ runs: [expect.any(Object)], nextCursor: expect.any(String) });
        const runPageByteLimit = measureExternalActionResultResponseEnvelopeUtf8BytesV1(firstRunPage);
        const boundedRunPage = await listWorkflowRuns({
            accountId: seeded.accountId,
            pageByteLimit: runPageByteLimit,
        });
        expect(boundedRunPage.runs).toHaveLength(1);
        expect(boundedRunPage.nextCursor).toEqual(expect.any(String));

        const runId = runIds[0]!;
        const rootId = randomUUID();
        await initializeWorkflowRunExecution({
            accountId: seeded.accountId,
            runId,
            expectedRevision: 0,
            checkpointEnvelope: checkpointEnvelope(seeded.accountId, runId, rootId, 1n),
            rootInvocation: {
                id: rootId,
                contentEnvelope: progressEnvelope({
                    ...seeded,
                    runId,
                    id: rootId,
                    sequence: 0n,
                    parentRecordId: null,
                    memberOrdinal: 0n,
                }),
            },
        });
        for (let sequence = 1n; sequence <= 3n; sequence += 1n) {
            const id = randomUUID();
            await db.workflowRunInvocation.create({
                data: {
                    id,
                    runId,
                    sequence,
                    parentRecordId: rootId,
                    memberOrdinal: sequence - 1n,
                    attempt: 0n,
                    lifecycle: "pending",
                    contentEnvelope: progressEnvelope({
                        ...seeded,
                        runId,
                        id,
                        sequence,
                        parentRecordId: rootId,
                        memberOrdinal: sequence - 1n,
                    }),
                },
            });
        }
        const firstInvocationPage = await listWorkflowRunInvocations({
            accountId: seeded.accountId,
            runId,
            limit: 1,
            pageByteLimit: EXTERNAL_ACTION_RESPONSE_MAX_SERIALIZED_BYTES,
        });
        expect(firstInvocationPage).toMatchObject({ invocations: [expect.any(Object)], nextCursor: expect.any(String) });
        const invocationPageByteLimit = measureExternalActionResultResponseEnvelopeUtf8BytesV1(firstInvocationPage);
        const boundedInvocationPage = await listWorkflowRunInvocations({
            accountId: seeded.accountId,
            runId,
            pageByteLimit: invocationPageByteLimit,
        });
        expect(boundedInvocationPage.invocations).toHaveLength(1);
        expect(boundedInvocationPage.nextCursor).toEqual(expect.any(String));

        for (const [actionId, result] of [
            ["workflow.run.list", boundedRunPage],
            ["workflow.run.invocations.list", boundedInvocationPage],
        ] as const) {
            const prepared = prepareExternalActionResponseEnvelopeV1({
                v: 1,
                actionId,
                requestId: "paging-regression",
                execution: { ok: true, result },
            });
            expect(prepared.response.execution).toMatchObject({ ok: true });
            expect(prepared.byteLength).toBeLessThanOrEqual(EXTERNAL_ACTION_RESPONSE_MAX_SERIALIZED_BYTES);
        }
    });

    it("returns only changed or new invocation facts before paging through the storage route", async () => {
        const seeded = await seed();
        const runId = randomUUID();
        await admitWorkflowRun({ accountId: seeded.accountId, runId, origin: { kind: "direct" }, machineId: seeded.machineId,
            acceptedEnvelope: await acceptedEnvelope({ ...seeded, runId }) });
        const ids = Array.from({ length: 80 }, () => randomUUID());
        await db.workflowRunInvocation.createMany({ data: ids.map((id, index) => ({
            id, runId, sequence: BigInt(index), parentRecordId: null, memberOrdinal: BigInt(index),
            lifecycle: "completed", contentRevision: 1n,
            contentEnvelope: progressEnvelope({ ...seeded, runId, id, sequence: BigInt(index), parentRecordId: null,
                memberOrdinal: BigInt(index), result: "Complete output ".repeat(300) }),
        })) });
        const knownContentRevisions = Object.fromEntries(ids.slice(0, -1).map(id => [id, "1"]));
        await db.workflowRunInvocation.update({ where: { id: ids[5]! }, data: { contentRevision: 2n } });
        const { app, headers } = await createReviewStorageApp(seeded.accountId);
        const request = { operation: "invocations.list", runId, knownContentRevisions, limit: 1,
            pageByteLimit: EXTERNAL_ACTION_RESPONSE_MAX_SERIALIZED_BYTES };
        const selections: { query: string; values: unknown[] }[] = [];
        const stopObserving = observeSqliteRequests({ before(request) {
            if (request.action !== 'queryRaw') return;
            const raw = request.args;
            if (raw && typeof raw === 'object' && 'query' in raw && typeof raw.query === 'string'
                && raw.query.includes('json_each') && 'parameters' in raw && raw.parameters
                && typeof raw.parameters === 'object' && 'values' in raw.parameters
                && typeof raw.parameters.values === 'string') {
                const values: unknown = JSON.parse(raw.parameters.values);
                if (Array.isArray(values)) selections.push({ query: raw.query, values });
            }
        } });
        try {
            const first = await app.inject({ method: "POST", url: "/v3/automations/runs/workflow-storage", headers, payload: request });
            expect(first.statusCode).toBe(200);
            const page = first.json();
            expect(page.invocations.map((row: { id: string }) => row.id)).toEqual([ids[5]]);
            expect(page.progressEnvelopesByInvocationId).toBeUndefined();
            const second = await app.inject({ method: "POST", url: "/v3/automations/runs/workflow-storage", headers,
                payload: { ...request, cursor: page.nextCursor } });
            expect(second.statusCode).toBe(200);
            expect(second.json().invocations.map((row: { id: string }) => row.id)).toEqual([ids.at(-1)]);
            expect(second.json().nextCursor).toBeUndefined();
            const wrongWindow = await app.inject({ method: "POST", url: "/v3/automations/runs/workflow-storage", headers,
                payload: { ...request, knownContentRevisions: {}, cursor: page.nextCursor } });
            expect(wrongWindow.statusCode).toBe(422);
            const opened = await app.inject({ method: "POST", url: "/v3/automations/runs/workflow-storage", headers,
                payload: { ...request, invocationId: ids[5], knownContentRevisions: undefined, progressEnvelopes: true } });
            expect(opened.statusCode).toBe(200);
            expect(opened.json().progressEnvelopesByInvocationId[ids[5]!]).toContain("Complete output ".repeat(300));
        } finally { stopObserving(); await app.close(); }
        expect(selections).toHaveLength(2);
        for (const selection of selections.slice(0, 1)) {
            const plan = await db.$queryRawUnsafe<Array<{ detail: string }>>(`EXPLAIN QUERY PLAN ${selection.query}`, ...selection.values);
            const details = plan.map(row => row.detail);
            console.info('WORKFLOW_INVOCATION_DELTA_SQLITE_PLAN', { retained: ids.length, details });
            expect(details.some(detail => /CORRELATED/i.test(detail))).toBe(false);
            expect(details.some(detail => /LIST SUBQUERY/i.test(detail))).toBe(true);
            expect(details.some(detail => /SEARCH retained.*\(id=\?\)/i.test(detail))).toBe(true);
        }
    });

    it("pages private progress envelopes beside the same history rows inside the exact response-byte boundary", async () => {
        const seeded = await seed();
        const runId = randomUUID();
        await admitWorkflowRun({ accountId: seeded.accountId, runId, origin: { kind: "direct" }, machineId: seeded.machineId, acceptedEnvelope: await acceptedEnvelope({ ...seeded, runId }) });
        const rootId = randomUUID();
        await initializeWorkflowRunExecution({
            accountId: seeded.accountId,
            runId,
            expectedRevision: 0,
            checkpointEnvelope: checkpointEnvelope(seeded.accountId, runId, rootId, 1n),
            rootInvocation: { id: rootId, contentEnvelope: progressEnvelope({ ...seeded, runId, id: rootId, sequence: 0n, parentRecordId: null, memberOrdinal: 0n }) },
        });
        const envelopes = new Map<string, string>([[rootId, (await db.workflowRunInvocation.findUniqueOrThrow({ where: { id: rootId } })).contentEnvelope]]);
        for (let sequence = 1n; sequence <= 3n; sequence += 1n) {
            const id = randomUUID();
            const contentEnvelope = progressEnvelope({ ...seeded, runId, id, sequence, parentRecordId: rootId, memberOrdinal: sequence - 1n });
            envelopes.set(id, contentEnvelope);
            await db.workflowRunInvocation.create({ data: { id, runId, sequence, parentRecordId: rootId, memberOrdinal: sequence - 1n, attempt: 0n, lifecycle: "completed", contentEnvelope } });
        }

        // The public history page never carries private content.
        const publicPage = await listWorkflowRunInvocations({ accountId: seeded.accountId, runId, pageByteLimit: EXTERNAL_ACTION_RESPONSE_MAX_SERIALIZED_BYTES });
        expect(publicPage).not.toHaveProperty("progressEnvelopesByInvocationId");

        const firstPage = await listWorkflowRunInvocations({ accountId: seeded.accountId, runId, limit: 1, progressEnvelopes: true, pageByteLimit: EXTERNAL_ACTION_RESPONSE_MAX_SERIALIZED_BYTES });
        expect(firstPage.invocations.map((row) => row.id)).toEqual([rootId]);
        if (!("progressEnvelopesByInvocationId" in firstPage)) throw new Error("Expected private history sidecars");
        expect(firstPage.progressEnvelopesByInvocationId).toEqual({ [rootId]: envelopes.get(rootId) });
        // Sizing the limit to the largest one-row sidecar page admits exactly
        // one row per page: the envelope bytes count against the same boundary.
        let pageByteLimit = 0;
        for (let single: Awaited<ReturnType<typeof listWorkflowRunInvocations>> | undefined = firstPage; single;) {
            pageByteLimit = Math.max(pageByteLimit, measureExternalActionResultResponseEnvelopeUtf8BytesV1(single));
            single = single.nextCursor
                ? await listWorkflowRunInvocations({ accountId: seeded.accountId, runId, limit: 1, progressEnvelopes: true, cursor: single.nextCursor, pageByteLimit: EXTERNAL_ACTION_RESPONSE_MAX_SERIALIZED_BYTES })
                : undefined;
        }
        const collected = new Map<string, string>();
        let cursor: string | undefined;
        let pages = 0;
        do {
            const page = await listWorkflowRunInvocations({ accountId: seeded.accountId, runId, progressEnvelopes: true, pageByteLimit, ...(cursor ? { cursor } : {}) });
            pages += 1;
            expect(measureExternalActionResultResponseEnvelopeUtf8BytesV1(page)).toBeLessThanOrEqual(pageByteLimit);
            if (!("progressEnvelopesByInvocationId" in page)) throw new Error("Expected private history sidecars");
            const sidecars = page.progressEnvelopesByInvocationId;
            if (typeof sidecars !== "object" || sidecars === null || Array.isArray(sidecars)) throw new Error("Expected private history sidecar object");
            expect(Object.keys(sidecars)).toEqual(page.invocations.map((row) => row.id));
            for (const [id, envelope] of Object.entries(sidecars)) {
                if (typeof envelope !== "string") throw new Error("Expected private history envelope text");
                collected.set(id, envelope);
            }
            cursor = page.nextCursor;
        } while (cursor);
        expect(pages).toBe(envelopes.size);
        expect(collected).toEqual(envelopes);

        // The sidecar request shape is part of the opaque cursor binding.
        const publicCursor = (await listWorkflowRunInvocations({ accountId: seeded.accountId, runId, limit: 1, pageByteLimit: EXTERNAL_ACTION_RESPONSE_MAX_SERIALIZED_BYTES })).nextCursor!;
        await expect(listWorkflowRunInvocations({ accountId: seeded.accountId, runId, progressEnvelopes: true, cursor: publicCursor, pageByteLimit: EXTERNAL_ACTION_RESPONSE_MAX_SERIALIZED_BYTES }))
            .rejects.toMatchObject({ code: "invalid_input" });

        // Disclosing private bytes applies the same Account-mode outer check as
        // the exact detail read; the index-only public page discloses none.
        const mismatchedId = randomUUID();
        await db.workflowRunInvocation.create({ data: { id: mismatchedId, runId, sequence: 4n, parentRecordId: rootId, memberOrdinal: 3n, attempt: 0n, lifecycle: "completed", contentEnvelope: JSON.stringify({ t: "encrypted", c: "AAAA" }) } });
        await expect(getWorkflowRunInvocation({ accountId: seeded.accountId, runId, invocationId: mismatchedId }))
            .rejects.toMatchObject({ code: "content_unavailable" });
        await expect(listWorkflowRunInvocations({ accountId: seeded.accountId, runId, progressEnvelopes: true, pageByteLimit: EXTERNAL_ACTION_RESPONSE_MAX_SERIALIZED_BYTES }))
            .rejects.toMatchObject({ code: "content_unavailable" });
        await expect(listWorkflowRunInvocations({ accountId: seeded.accountId, runId, pageByteLimit: EXTERNAL_ACTION_RESPONSE_MAX_SERIALIZED_BYTES }))
            .resolves.toMatchObject({ invocations: expect.arrayContaining([expect.objectContaining({ id: mismatchedId })]) });
    });

    it("reads the greatest attempt for one exact direct-member slot independently of preceding siblings", async () => {
        const seeded = await seed();
        const runId = randomUUID();
        await admitWorkflowRun({ accountId: seeded.accountId, runId, origin: { kind: "direct" }, machineId: seeded.machineId, acceptedEnvelope: await acceptedEnvelope({ ...seeded, runId }) });
        const rootId = randomUUID();
        await initializeWorkflowRunExecution({
            accountId: seeded.accountId,
            runId,
            expectedRevision: 0,
            checkpointEnvelope: checkpointEnvelope(seeded.accountId, runId, rootId, 1n),
            rootInvocation: { id: rootId, contentEnvelope: progressEnvelope({ ...seeded, runId, id: rootId, sequence: 0n, parentRecordId: null, memberOrdinal: 0n }) },
        });
        const rows = Array.from({ length: 500 }, (_, ordinal) => {
            const id = randomUUID();
            const sequence = BigInt(ordinal + 1);
            return {
                id,
                runId,
                sequence,
                parentRecordId: rootId,
                memberOrdinal: BigInt(ordinal),
                attempt: 0n,
                lifecycle: "completed",
                contentEnvelope: progressEnvelope({ ...seeded, runId, id, sequence, parentRecordId: rootId, memberOrdinal: BigInt(ordinal) }),
            } as const;
        });
        await db.workflowRunInvocation.createMany({ data: rows });
        const previous = rows[499]!;
        const newestId = randomUUID();
        await db.workflowRunInvocation.create({
            data: {
                ...previous,
                id: newestId,
                sequence: 501n,
                attempt: 1n,
                lifecycle: "running",
                contentEnvelope: progressEnvelope({ ...seeded, runId, id: newestId, sequence: 501n, parentRecordId: rootId, memberOrdinal: 499n, attempt: 1n, previousAttemptRecordId: previous.id, logicalInvocationRecordId: previous.id }),
            },
        });

        await expect(getCurrentWorkflowRunInvocation({ accountId: seeded.accountId, runId, parentRecordId: rootId, memberOrdinal: 499n }))
            .resolves.toMatchObject({ invocation: { index: { id: newestId, memberOrdinal: "499", attempt: "1", lifecycle: "running" } } });
        const replacementRoot = randomUUID();
        await db.workflowRunInvocation.update({ where: { id: rootId }, data: { lifecycle: "superseded" } });
        const contentEnvelope = progressEnvelope({ ...seeded, runId, id: replacementRoot, sequence: 502n, parentRecordId: null,
            memberOrdinal: 0n, attempt: 1n, previousAttemptRecordId: rootId, logicalInvocationRecordId: rootId, blockKind: "root", blockId: "$root" });
        await db.workflowRunInvocation.create({ data: { id: replacementRoot, runId, sequence: 502n, parentRecordId: null,
            memberOrdinal: 0n, attempt: 1n, lifecycle: "pending", contentEnvelope } });
        await expect(listWorkflowRunInvocations({ accountId: seeded.accountId, runId, parentRecordId: null,
            memberOrdinal: "0", progressEnvelopes: true, pageByteLimit: EXTERNAL_ACTION_RESPONSE_MAX_SERIALIZED_BYTES }))
            .resolves.toMatchObject({ invocations: [{ id: replacementRoot }], progressEnvelopesByInvocationId: { [replacementRoot]: contentEnvelope } });
    });

    it("keeps multibyte Run and invocation continuation pages inside the incumbent 24 MB Action boundary", () => {
        const maximumMultibyteId = `${"😀".repeat(45)}identifier`;
        const timestamp = "2026-09-12T00:00:00.000Z";
        const run = {
            id: maximumMultibyteId,
            origin: { kind: "automation" as const, automationId: maximumMultibyteId },
            state: "running" as const,
            revision: 1,
            machineId: maximumMultibyteId,
            workflowCustodyState: "pending" as const,
            originDeliveryAckRevision: null,
            availability: {
                pause: true,
                resumeBoundary: false,
                restoreWorkspace: false,
                cancel: true,
                inspectExecution: true,
                disabledReasons: [],
            },
            createdAt: timestamp,
            updatedAt: timestamp,
        };
        const invocation = {
            id: maximumMultibyteId,
            runId: maximumMultibyteId,
            sequence: "1",
            parentRecordId: maximumMultibyteId,
            memberOrdinal: "1",
            attempt: "0",
            lifecycle: "running" as const,
            createdAt: timestamp,
            updatedAt: timestamp,
        };

        for (const [actionId, row, projectPage] of [
            ["workflow.run.list", run, (rows: readonly unknown[], nextCursor?: string) => ({ runs: rows, ...(nextCursor ? { nextCursor } : {}) })],
            ["workflow.run.invocations.list", invocation, (rows: readonly unknown[], nextCursor?: string) => ({ invocations: rows, ...(nextCursor ? { nextCursor } : {}), parentRevision: 1 })],
        ] as const) {
            const serializedRowBytes = Buffer.byteLength(JSON.stringify(row), "utf8") + 1;
            const candidates = Array.from(
                { length: Math.ceil(EXTERNAL_ACTION_RESPONSE_MAX_SERIALIZED_BYTES / serializedRowBytes) + 2 },
                () => row,
            );
            const bounded = appendBoundedPage({
                existing: [],
                existingBytes: 2,
                candidates,
                byteLimit: EXTERNAL_ACTION_RESPONSE_MAX_SERIALIZED_BYTES,
                serializeMembers: (candidate) => [JSON.stringify(candidate)],
                emptyPage: (nextCursor) => projectPage([], nextCursor),
                nextCursorFor: () => "opaque-continuation",
                hasMoreAfter: () => true,
            });
            expect(bounded.rows.length).toBeGreaterThan(0);
            expect(bounded.rows.length).toBeLessThan(candidates.length);

            const result = projectPage(bounded.rows, "opaque-continuation");
            const prepared = prepareExternalActionResponseEnvelopeV1({
                v: 1,
                actionId,
                requestId: "😀".repeat(32),
                execution: { ok: true, result },
            });
            expect(prepared.response.execution).toMatchObject({ ok: true });
            expect(prepared.byteLength).toBeLessThanOrEqual(EXTERNAL_ACTION_RESPONSE_MAX_SERIALIZED_BYTES);
        }
    });

    it("keeps settled terminal history after the originating Session is deleted", async () => {
        const seeded = await seed();
        const runId = randomUUID();
        await admitWorkflowRun({
            accountId: seeded.accountId,
            runId,
            origin: { kind: "direct", originSessionId: seeded.sessionId },
            machineId: seeded.machineId,
            acceptedEnvelope: await acceptedEnvelope({ ...seeded, runId, originSessionId: seeded.sessionId, deliver: true }),
            resultDelivery: { kind: "originating_session" },
        });
        await claimRun(runId, seeded.machineId);
        const rootId = randomUUID();
        await initializeWorkflowRunExecutionOwner({
            accountId: seeded.accountId,
            accountCurrentness: await accountCurrentness(seeded.accountId),
            runId,
            machineId: seeded.machineId,
            parentAttempt: 1,
            expectedRevision: 0,
            checkpointEnvelope: checkpointEnvelope(seeded.accountId, runId, rootId, 1n),
            rootInvocation: {
                id: rootId,
                contentEnvelope: progressEnvelope({ ...seeded, runId, id: rootId, sequence: 0n, parentRecordId: null, memberOrdinal: 0n }),
            },
        });
        await transitionWorkflowRun({
            accountId: seeded.accountId,
            runId,
            machineId: seeded.machineId,
            parentAttempt: 1,
            expectedRevision: 1,
            state: "succeeded",
            checkpointEnvelope: checkpointEnvelope(seeded.accountId, runId, rootId, 1n),
            resultEnvelope: finalResultEnvelope(seeded.accountId, runId),
            custodyState: "settled",
            invocationTransitions: [{ id: rootId, expectedLifecycle: "pending", lifecycle: "completed" }],
        });
        await db.session.delete({ where: { id: seeded.sessionId } });

        await expect(getWorkflowRun({ accountId: seeded.accountId, runId })).resolves.toMatchObject({
            run: { origin: { kind: "direct" }, originDeliveryAckRevision: 0, workflowCustodyState: "settled" },
        });
        await expect(db.workflowRunInvocation.findUnique({ where: { id: rootId }, select: { lifecycle: true } }))
            .resolves.toEqual({ lifecycle: "completed" });
    });

    it("returns exact-machine terminal custody, cancellation and interrupted uncertainty without generic active Runs", async () => {
        const seeded = await seed();
        const otherMachine = await db.machine.create({
            data: { id: randomUUID(), accountId: seeded.accountId, installationId: randomUUID(),
                metadata: encodePlainMachineStoredContent({ host: 'test', platform: 'linux', happyCliVersion: '0.3.0',
                    homeDir: '/home/test', happyHomeDir: '/home/test/.happier' }),
                dataEncryptionKey: new Uint8Array(privacyKit.decodeBase64(MACHINE_PLAIN_DATA_KEY_MARKER)) },
            select: { id: true },
        });
        const terminalRunId = randomUUID();
        const activeRunId = randomUUID();
        const quietRunId = randomUUID();
        const otherMachineRunId = randomUUID();
        const interruptedRunId = randomUUID();
        const activeUncertainRunId = randomUUID();
        for (const [runId, machineId] of [
            [terminalRunId, seeded.machineId],
            [activeRunId, seeded.machineId],
            [quietRunId, seeded.machineId],
            [otherMachineRunId, otherMachine.id],
            [interruptedRunId, seeded.machineId],
            [activeUncertainRunId, seeded.machineId],
        ] as const) {
            await admitWorkflowRun({
                accountId: seeded.accountId,
                runId,
                origin: { kind: "direct" },
                machineId,
                acceptedEnvelope: await acceptedEnvelope({ ...seeded, runId, machineId }),
            });
        }
        await db.automationRun.update({
            where: { id: terminalRunId },
            data: {
                state: "succeeded",
                attempt: 1,
                finishedAt: new Date(),
                originDeliveryAckRevision: 0,
            },
        });
        const rootId = randomUUID();
        await initializeWorkflowRunExecution({
            accountId: seeded.accountId,
            runId: activeRunId,
            expectedRevision: 0,
            checkpointEnvelope: checkpointEnvelope(seeded.accountId, activeRunId, rootId, 1n),
            rootInvocation: {
                id: rootId,
                contentEnvelope: progressEnvelope({ ...seeded, runId: activeRunId, id: rootId, sequence: 0n, parentRecordId: null, memberOrdinal: 0n }),
            },
        });
        await db.workflowRunInvocation.update({ where: { id: rootId }, data: { lifecycle: "cancel_requested" } });
        await db.automationRun.update({
            where: { id: otherMachineRunId },
            data: { state: "failed", finishedAt: new Date() },
        });
        for (const runId of [interruptedRunId, activeUncertainRunId]) {
            const rootId = randomUUID();
            await initializeWorkflowRunExecution({ accountId: seeded.accountId, runId, expectedRevision: 0,
                checkpointEnvelope: checkpointEnvelope(seeded.accountId, runId, rootId, 1n),
                rootInvocation: { id: rootId, contentEnvelope: progressEnvelope({ ...seeded, runId, id: rootId,
                    sequence: 0n, parentRecordId: null, memberOrdinal: 0n }) } });
            await db.workflowRunInvocation.update({ where: { id: rootId }, data: { lifecycle: "outcome_uncertain" } });
        }
        await db.automationRun.update({ where: { id: interruptedRunId }, data: { state: "interrupted" } });

        const first = await listWorkflowRunsForRecovery({
            accountId: seeded.accountId,
            machineId: seeded.machineId,
            limit: 10,
            pageByteLimit: 4_096,
        });
        expect(first.candidates).toHaveLength(3);
        expect(first.candidates.every((candidate) => candidate.parentAttempt === 1)).toBe(true);
        expect(first.nextCursor).toBeUndefined();
        expect(first.candidates.map((candidate) => candidate.run.id).sort())
            .toEqual([activeRunId, terminalRunId, interruptedRunId].sort());
        for (const candidate of first.candidates) expect(WorkflowRunSummaryV1Schema.parse(candidate.run)).toEqual(candidate.run);
        const exact = await listWorkflowRunsForRecovery({ accountId: seeded.accountId, machineId: seeded.machineId,
            runId: terminalRunId, pageByteLimit: 4_096 });
        expect(exact.candidates.map(candidate => [candidate.run.id, candidate.parentAttempt])).toEqual([[terminalRunId, 1]]);
        expect((await listWorkflowRunsForRecovery({ accountId: seeded.accountId, machineId: seeded.machineId,
            runId: otherMachineRunId, pageByteLimit: 4_096 })).candidates).toEqual([]);

        // A child can finish before its aggregate publication succeeds. Keep
        // that interrupted parent reachable after the child leaves the index.
        await db.workflowRunInvocation.updateMany({ where: { runId: interruptedRunId }, data: { lifecycle: "completed" } });
        const afterCompletion = await listWorkflowRunsForRecovery({ accountId: seeded.accountId,
            machineId: seeded.machineId, pageByteLimit: 4_096 });
        expect(afterCompletion.candidates.map(candidate => candidate.run.id).sort())
            .toEqual([activeRunId, terminalRunId, interruptedRunId].sort());
        expect(await db.automationRun.findUnique({ where: { id: interruptedRunId }, select: { state: true } }))
            .toEqual({ state: "interrupted" });

        // Root cancellation is the durable whole-Run intent. A cancelled child
        // in an otherwise live Run must not enlist that parent in recovery.
        await db.workflowRunInvocation.update({ where: { id: rootId }, data: { lifecycle: "cancelled" } });
        const cancelledChildId = randomUUID();
        const liveRoot = await db.workflowRunInvocation.findFirstOrThrow({
            where: { runId: activeUncertainRunId, parentRecordId: null }, select: { id: true },
        });
        await db.workflowRunInvocation.create({ data: { id: cancelledChildId, runId: activeUncertainRunId,
            sequence: 1n, parentRecordId: liveRoot.id, memberOrdinal: 0n, attempt: 0n, lifecycle: "cancelled",
            contentEnvelope: progressEnvelope({ ...seeded, runId: activeUncertainRunId, id: cancelledChildId,
                sequence: 1n, parentRecordId: liveRoot.id, memberOrdinal: 0n }) } });
        const afterCancellation = await listWorkflowRunsForRecovery({ accountId: seeded.accountId,
            machineId: seeded.machineId, pageByteLimit: 4_096 });
        expect(afterCancellation.candidates.map(candidate => candidate.run.id).sort())
            .toEqual([activeRunId, terminalRunId, interruptedRunId].sort());
        const foreignMachine = await listWorkflowRunsForRecovery({ accountId: seeded.accountId,
            machineId: otherMachine.id, pageByteLimit: 4_096 });
        expect(foreignMachine.candidates.map(candidate => candidate.run.id)).toEqual([otherMachineRunId]);
    });

    it.each(["active", "paused", "review-held", "offline", "disconnect"] as const)(
        "routes signed Cancel with outstanding cleanup (%s)", async scenario => {
        const [{ WORKFLOW_CANCEL_REQUESTED_ABORT_REASON }, { createProductionWorkflowRunCoordinator },
            { createActionExecutor }, { createUnavailableActionTransportDeps },
            { actionSpecToActionDefinitionV1, freezeWorkflowActionContractV1 }, { getActionSpec },
            { recordMachineDisconnect }, { openWorkflowProgressStoredEnvelopeV1 }] = await Promise.all([
            import("../../../../cli/src/daemon/workflows/coordinator"),
            import("../../../../cli/src/daemon/workflows/production"),
            import("@happier-dev/protocol/actions/actionExecutor"),
            import("../../../../cli/src/testkit/actionTransportDeps"),
            import("@happier-dev/protocol/actions/actionCatalog"),
            import("@happier-dev/protocol/actions/actionSpecs"),
            import("@/app/presence/timeout"),
            import("@happier-dev/protocol/workflows/workflowStoredContentV1"),
        ]);
        const seeded = { ...await seed(), machineId: randomUUID() };
        const keyPair = tweetnacl.sign.keyPair();
        const installationId = randomUUID();
        await createTrustedMachineInstallation({ ...seeded, installationId, keyPair });
        const online = scenario !== "offline";
        await db.machine.update({ where: { id: seeded.machineId },
            data: { active: online, lastActiveAt: online ? new Date() : new Date(0) } });

        const runId = randomUUID();
        const rootId = randomUUID();
        const groupId = randomUUID();
        const workspace = { machineId: seeded.machineId, directory: "/repo", checkoutRootPath: "/repo" };
        const action = { kind: "action" as const, id: "body", actionId: "machines.list", input: {} };
        const snapshot = await materializeWorkflowAcceptedSnapshotFixture({
            definition: { version: 1, inputs: [], defaults: {},
                blocks: [{ kind: "group", id: "group", body: [action], always: [{ ...action, id: "cleanup" }] },
                    { ...action, id: "ordinary_after_group" }],
                alwaysAtEnd: [{ ...action, id: "root_cleanup" }] },
            context: { source: { kind: "inline" }, inputs: {}, machineId: seeded.machineId,
                executionTarget: { kind: "session" }, workspaceTarget: { project: workspace },
                authorization: { principal: { kind: "host" } }, origin: { kind: "direct" } },
            effects: { readActionContract: async () => freezeWorkflowActionContractV1(actionSpecToActionDefinitionV1(getActionSpec(action.actionId))) },
        });
        const sealed = sealWorkflowRunAcceptedEnvelopesV1({ mode: "plain", accountId: seeded.accountId, runId,
            acceptedSnapshot: snapshot });
        expect(sealed.hasCleanup).toBe(true);
        await admitWorkflowRun({ ...seeded, runId, origin: { kind: "direct" }, ...sealed });

        const claim = async () => {
            const receipt = toAutomationV3WorkerClaimResponse(await claimAutomationRun({
                ...seeded, scope: "workflow", leaseDurationMs: 60_000, recipeFeaturePolicy: { workflowsEnabled: true },
                claimRequest: { machineInstallationId: installationId, nonce: randomUUID(), expiresAt: new Date(Date.now() + 60_000) },
            }));
            if (receipt.run?.id !== runId || !receipt.accountCurrentness) throw new Error("Missing Workflow claim");
            return { runId, attempt: receipt.run.attempt, expectedRevision: receipt.run.revision,
                acceptedEnvelope: sealed.acceptedEnvelope, accountCurrentness: receipt.accountCurrentness };
        };
        const { app, headers } = await createReviewStorageApp(seeded.accountId);
        const machine = observeWorkflowMachineWake(seeded.accountId, seeded.machineId);
        const path = "/v3/automations/runs/workflow-storage";
        const storage = { execute: async (operation: import("../../../../cli/src/daemon/workflows/workflowRunStorageClient").WorkflowRunStorageOperation) => {
            const body = { ...operation, publisherMachineId: seeded.machineId };
            const response = await app.inject({ method: "POST", url: path, payload: body, headers: { ...headers,
                [PLUGIN_INSTALLATION_MANIFEST_PUBLISHER_HEADER_V1]: createSignedPluginInstallationPublisherHeader({
                    keyPair, machineId: seeded.machineId, installationId, path, body }) } });
            if (response.statusCode !== 200) throw Object.assign(new Error(response.body), {
                response: { status: response.statusCode, data: response.json() },
            });
            return response.json();
        } };
        const cancel = async () => await storage.execute({ operation: "cancel", runId,
            expectedRevision: (await getWorkflowRun({ accountId: seeded.accountId, runId })).run.revision });

        let bodyStarted!: () => void;
        const bodyReached = new Promise<void>(resolve => { bodyStarted = resolve; });
        const stop = new AbortController();
        const worker = new AbortController();
        let calls = 0;
        const executor = createActionExecutor({ ...createUnavailableActionTransportDeps(), machinesList: async () => {
            calls++;
            if (scenario === "active" && calls === 1) {
                bodyStarted();
                await new Promise<void>(resolve => { stop.signal.addEventListener("abort", () => resolve(), { once: true }); });
            }
            if (scenario === "disconnect" && calls === 1) {
                await recordMachineDisconnect(seeded, async () => true, async () => {});
            }
            return { items: [] };
        } });
        const witness = await accountCurrentness(seeded.accountId);
        if (witness.mode !== "plain") throw new Error("Fixture must be plain");
        const coordinate = createProductionWorkflowRunCoordinator({ accountId: seeded.accountId, machineId: seeded.machineId,
            token: "unused", storage, resolveAccountEncryption: async () => ({ kind: "available", witness }),
            isAcceptedAuthorizationCurrent: async () => true,
            resolveControllerContext: async () => ({ surface: "cli", authority: "account_automation" }),
            workspaceScm: { inspectLocation: async () => null, verifyRecordedWorkspace: async () => "available" },
            execution: { credentials: { token: "unused", encryption: null }, serverId: "server-1",
                machineAdmissionTransport: async () => { throw new Error("Unexpected native input"); },
                resolveExistingSessionConversation: async () => null,
                detachedRun: { actionExecutor: executor, buildActionContext: () => ({ surface: "cli", authority: "account_automation" }) },
                action: { executor, buildContext: async () => ({ surface: "cli", authority: "account_automation" }),
                    observeRun: async () => { throw new Error("Unexpected native Run"); } } },
        });
        try {
            if (scenario === "active") {
                const running = coordinate({ ...await claim(), signal: stop.signal, storageSignal: worker.signal });
                await Promise.race([bodyReached, running.then(result => { throw new Error(JSON.stringify(result)); })]);
                try {
                    expect(await cancel()).toMatchObject({ intent: "cancel_requested", run: { state: "running", hasCleanup: true } });
                } finally {
                    stop.abort(WORKFLOW_CANCEL_REQUESTED_ABORT_REASON);
                }
                await expect(running).resolves.toMatchObject({ state: "cancelled" });
            } else {
                // Start from the durable boundary left by an entered Group.
                // A held leaf has no outstanding physical input to stop.
                const reviewed = scenario === "review-held";
                await initializeWorkflowRunExecution({ accountId: seeded.accountId, runId, expectedRevision: 0,
                    checkpointEnvelope: checkpointEnvelope(seeded.accountId, runId, rootId, reviewed ? 3n : 2n),
                    rootInvocation: { id: rootId, contentEnvelope: progressEnvelope({ ...seeded, runId, id: rootId,
                        sequence: 0n, parentRecordId: null, memberOrdinal: 0n }) } });
                await db.workflowRunInvocation.create({ data: { id: groupId, runId, sequence: 1n, parentRecordId: rootId,
                    memberOrdinal: 0n, attempt: 0n, lifecycle: "running",
                    contentEnvelope: progressEnvelope({ ...seeded, runId, id: groupId, sequence: 1n,
                        parentRecordId: rootId, memberOrdinal: 0n, blockKind: "group", blockId: "group" }) } });
                if (reviewed) {
                    const heldId = randomUUID();
                    await db.workflowRunInvocation.create({ data: { id: heldId, runId, sequence: 2n, parentRecordId: groupId,
                        memberOrdinal: 0n, attempt: 0n, lifecycle: "waiting_for_review",
                        contentEnvelope: progressEnvelope({ ...seeded, runId, id: heldId, sequence: 2n,
                            parentRecordId: groupId, memberOrdinal: 0n, blockKind: "action", blockId: "body" }) } });
                }
                await db.automationRun.update({ where: { id: runId },
                    data: { state: reviewed ? "waiting_for_review" : "paused", claimedByMachineId: null, leaseExpiresAt: null } });
                expect(await cancel()).toMatchObject(online
                    ? { intent: "cancel_requested", run: { state: "queued", workflowCustodyState: "pending", hasCleanup: true } }
                    : { intent: "cancelled", run: { state: "cancelled", workflowCustodyState: "settled",
                        errorCode: "workflow_cleanup_machine_offline" } });
                if (online) {
                    expect(machine.updates.map(update => update.body)).toContainEqual(expect.objectContaining({
                        t: "automation-run-updated", runId, state: "queued", workflowControl: "cancel_requested",
                    }));
                    await expect(coordinate({ ...await claim(), storageSignal: worker.signal })).resolves.toMatchObject({
                        state: "cancelled", ...(scenario === "disconnect" ? { reason: "workflow_cleanup_machine_offline" } : {}),
                    });
                }
            }
            expect((await getWorkflowRun({ accountId: seeded.accountId, runId })).run).toMatchObject({ state: "cancelled" });
            expect(calls).toBe(scenario === "active" ? 3 : scenario === "disconnect" ? 1 : online ? 2 : 0);
            if (online && scenario !== "disconnect") {
                const facts = await db.workflowRunInvocation.findMany({ where: { runId, lifecycle: "completed" } });
                const paths = facts.map(fact => {
                    const opened = openWorkflowProgressStoredEnvelopeV1({
                        mode: "plain", envelope: parseWorkflowStoredContentEnvelopeV1(fact.contentEnvelope),
                        binding: { v: 1, purpose: "invocation_progress", accountId: seeded.accountId, runId,
                            recordId: fact.id, sequence: String(fact.sequence), parentRecordId: fact.parentRecordId,
                            memberOrdinal: String(fact.memberOrdinal), attempt: String(fact.attempt) },
                    });
                    if (opened.kind !== "available") throw new Error("Missing settled invocation progress");
                    return opened.content.invocationPath.blockId;
                });
                expect(paths).toEqual(expect.arrayContaining(["cleanup", "root_cleanup"]));
                expect(paths).not.toContain("ordinary_after_group");
            }
        } finally { machine.close(); await app.close(); }
    });

    it("publishes the offline cleanup outcome when the Machine disconnects after Stop", async () => {
        const seeded = await seed();
        await db.machine.update({ where: { id: seeded.machineId }, data: { active: true, lastActiveAt: new Date() } });
        const runId = randomUUID();
        const rootId = randomUUID();
        await admitWorkflowRun({ ...seeded, runId, origin: { kind: "direct" }, hasCleanup: true,
            acceptedEnvelope: await acceptedEnvelope({ ...seeded, runId, definition: { ...definition, blocks: [{
                kind: "group", id: "group", body: definition.blocks,
                always: [{ kind: "wait", id: "cleanup", document: { text: "Release the temporary work", references: [], attachments: [] } }],
            }] } }) });
        await initializeWorkflowRunExecution({ accountId: seeded.accountId, runId, expectedRevision: 0,
            checkpointEnvelope: checkpointEnvelope(seeded.accountId, runId, rootId, 1n),
            rootInvocation: { id: rootId, contentEnvelope: progressEnvelope({ ...seeded, runId, id: rootId,
                sequence: 0n, parentRecordId: null, memberOrdinal: 0n }) } });
        await db.automationRun.update({ where: { id: runId }, data: { state: "paused" } });
        const stopped = await cancelWorkflowRun({ accountId: seeded.accountId, runId, expectedRevision: 1 });
        expect(stopped).toMatchObject({ intent: "cancel_requested", run: { state: "queued" } });

        // The socket adapter supplies the publisher witness. Presence and Run settlement use the real database.
        await recordMachineDisconnect(seeded, async () => true, async () => {});

        await expect(getWorkflowRun({ accountId: seeded.accountId, runId })).resolves.toMatchObject({
            run: { state: "cancelled", errorCode: "workflow_cleanup_machine_offline" },
        });
    });

    it("settles cancelled-root custody through signed indexed recovery after the last child fact survives a failed parent write", async () => {
        const [{ createWorkflowRunRecoveryReader, createWorkflowInvocationRecoveryFactWriter },
            { createWorkflowInvocationRecoveryObserver }] = await Promise.all([
            import("../../../../cli/src/daemon/workflows/recovery"),
            import("../../../../cli/src/daemon/workflows/invocationRecoveryObserver"),
        ]);
        const seeded = { ...await seed(), machineId: randomUUID() };
        const publisherKeys = tweetnacl.sign.keyPair();
        const installationId = randomUUID();
        await createTrustedMachineInstallation({ ...seeded, installationId, keyPair: publisherKeys });
        const runId = randomUUID();
        const rootId = randomUUID();
        const childId = randomUUID();
        const localInputId = deriveWorkflowSessionInputLocalIdV2({ purpose: "invocation", runId, invocationRecordId: childId });
        await admitWorkflowRun({ ...seeded, runId, origin: { kind: "direct" },
            acceptedEnvelope: await acceptedEnvelope({ ...seeded, runId }) });
        await initializeWorkflowRunExecution({ accountId: seeded.accountId, runId, expectedRevision: 0,
            checkpointEnvelope: checkpointEnvelope(seeded.accountId, runId, rootId, 2n),
            rootInvocation: { id: rootId, contentEnvelope: progressEnvelope({ ...seeded, runId, id: rootId,
                sequence: 0n, parentRecordId: null, memberOrdinal: 0n }) } });
        await db.workflowRunInvocation.create({ data: { id: childId, runId, sequence: 1n, parentRecordId: rootId,
            memberOrdinal: 0n, attempt: 0n, lifecycle: "running",
            contentEnvelope: serializeWorkflowStoredContentEnvelopeV1(sealWorkflowProgressStoredEnvelopeV1({ mode: "plain",
                binding: { v: 1, purpose: "invocation_progress", accountId: seeded.accountId, runId, recordId: childId,
                    sequence: "1", parentRecordId: rootId, memberOrdinal: "0", attempt: "0" },
                progress: { kind: "happier.workflow-progress.v1", blockKind: "step", invocationPath: { blockId: "step", scope: [] },
                    attempt: "0", logicalInvocationRecordId: childId,
                    execution: { kind: "session", sessionId: seeded.sessionId, localInputId } },
            })) } });
        // Match retained R77 parents: cancellation closes child facts while the
        // incumbent claim still owns the not-yet-terminal parent row.
        await db.automationRun.update({ where: { id: runId }, data: { state: "claimed", leaseExpiresAt: new Date(Date.now() + 60_000) } });
        await cancelWorkflowRun({ accountId: seeded.accountId, runId, expectedRevision: 1 });
        const { app, headers } = await createReviewStorageApp(seeded.accountId);
        const path = "/v3/automations/runs/workflow-storage";
        let rejectParentSettlement = true;
        const storage = { execute: async (request: import("../../../../cli/src/daemon/workflows/workflowRunStorageClient").WorkflowRunStorageOperation) => {
            // A transport outage after the invocation facts commits must be
            // recoverable on the next ordinary startup/reconnect pass.
            if (rejectParentSettlement && request.operation === "transition") throw new Error("storage_unavailable");
            const body = { ...request, publisherMachineId: seeded.machineId };
            const response = await app.inject({ method: "POST", url: path, payload: body, headers: { ...headers,
                [PLUGIN_INSTALLATION_MANIFEST_PUBLISHER_HEADER_V1]: createSignedPluginInstallationPublisherHeader({
                    keyPair: publisherKeys, machineId: seeded.machineId, installationId, path, body }) } });
            if (response.statusCode !== 200) throw new Error(`Workflow storage ${response.statusCode}: ${response.body}`);
            return response.json();
        } };
        try {
            const witness = await accountCurrentness(seeded.accountId);
            if (witness.mode !== "plain") throw new Error("Fixture must be plain");
            const observer = createWorkflowInvocationRecoveryObserver({ credentials: { token: "unused", encryption: null },
                machineId: seeded.machineId, actionExecutor: { execute: async () => { throw new Error("Recovery must not launch"); } },
                // Only the Session HTTP/socket observation boundary is replaced;
                // the real observer classifies the exact cancelled input.
                observeSession: async request => {
                    expect(request).toMatchObject({ sessionId: seeded.sessionId, localId: localInputId });
                    return { ok: true, sessionId: seeded.sessionId, localId: localInputId, result: { kind: "cancelled", message: "cancelled" } };
                } });
            const recover = createWorkflowRunRecoveryReader({ accountId: seeded.accountId, machineId: seeded.machineId, storage,
                resolveAccountEncryption: async () => ({ kind: "available", witness }), reconcileInvocation: observer });
            await recover("control", undefined, runId);
            const before = await getWorkflowRun({ accountId: seeded.accountId, runId });
            expect(before.run).toMatchObject({ state: "claimed", workflowCustodyState: "pending" });
            expect(await db.workflowRunInvocation.findMany({ where: { runId }, select: { lifecycle: true } }))
                .toEqual([{ lifecycle: "cancelled" }, { lifecycle: "cancelled" }]);
            // Feed the real producer's sealed facts through the exact consumer.
            const writer = createWorkflowInvocationRecoveryFactWriter({ accountId: seeded.accountId, run: before.run,
                parentAttempt: 1, storage, encryption: { witness, runCrypto: { mode: "plain" } } });
            expect((await writer.readInvocation(rootId))?.progress.blockKind).toBe("root");
            expect((await writer.readInvocation(childId))?.progress.reason).toEqual({ code: "session_input_cancelled" });
            await expect(deleteWorkflowRun({ accountId: seeded.accountId, runId, expectedRevision: before.run.revision }))
                .rejects.toMatchObject({ code: "custody_pending" });

            rejectParentSettlement = false;
            await recover("reconnect");
            const settled = await getWorkflowRun({ accountId: seeded.accountId, runId });
            expect(settled.run).toMatchObject({ state: "cancelled", workflowCustodyState: "settled" });
            await recover("startup");
            expect(await db.workflowRunInvocation.count({ where: { runId } })).toBe(2);
            await expect(deleteWorkflowRun({ accountId: seeded.accountId, runId, expectedRevision: settled.run.revision }))
                .resolves.toEqual({ deleted: true, runId });
        } finally { await app.close(); }
    });

    it.each(["aggregate", "startup_failure"] as const)("repairs interrupted %s through signed indexed daemon recovery after a failed write", async scenario => {
        const [{ createWorkflowRunRecoveryReader, createWorkflowInvocationRecoveryFactWriter },
            { createWorkflowInvocationRecoveryObserver }, { createHostActionOperationRuntime },
            { ActionOperationGetV1ResponseSchema }] = await Promise.all([
            import("../../../../cli/src/daemon/workflows/recovery"),
            import("../../../../cli/src/daemon/workflows/invocationRecoveryObserver"),
            import("../../../../cli/src/daemon/actionOperations/createHostActionOperationRuntime"),
            import("@happier-dev/protocol/actions/operations/v1"),
        ]);
        const seeded = { ...await seed(), machineId: randomUUID() };
        const publisherKeys = tweetnacl.sign.keyPair();
        const installationId = randomUUID();
        await createTrustedMachineInstallation({ ...seeded, installationId, keyPair: publisherKeys });
        const runId = randomUUID();
        const rootId = randomUUID();
        const childId = randomUUID();
        const creationKey = `workflow:${runId}:${childId}`;
        const operations = createHostActionOperationRuntime({ machineId: seeded.machineId, generateOperationId: () => "original-startup",
            resolveAccountId: async () => seeded.accountId });
        const startup = await operations.observeExecution({ actionId: "session.spawn_new", actionRequestId: creationKey,
            input: { creationKey, executionTarget: { serverId: "home", machineId: seeded.machineId }, directory: { kind: "path", path: "/repo" },
                agentTarget: { kind: "agent", identity: { pluginId: "happier.agent.codex", localId: "codex" } } },
            execute: async () => { throw Object.assign(new Error("startup transport failed"), { code: "ECONNABORTED" }); } }).catch((error: unknown) => error);
        const observed = ActionOperationGetV1ResponseSchema.parse(await operations.handlers.getV2({ operationId: "original-startup" }));
        if (observed.kind !== "found") throw new Error(`Missing produced startup failure: ${String(startup)}`);
        const operation = observed.operation;
        await admitWorkflowRun({ ...seeded, runId, origin: { kind: "direct" }, acceptedEnvelope: await acceptedEnvelope({ ...seeded, runId }) });
        await initializeWorkflowRunExecution({ accountId: seeded.accountId, runId, expectedRevision: 0,
            checkpointEnvelope: checkpointEnvelope(seeded.accountId, runId, rootId, 2n),
            rootInvocation: { id: rootId, contentEnvelope: progressEnvelope({ ...seeded, runId, id: rootId,
                sequence: 0n, parentRecordId: null, memberOrdinal: 0n, stepProgress: { completed: 0, total: 1 } }) } });
        await db.workflowRunInvocation.create({ data: { id: childId, runId, sequence: 1n, parentRecordId: rootId,
            memberOrdinal: 0n, attempt: 0n, lifecycle: scenario === "aggregate" ? "completed" : "running",
            contentEnvelope: serializeWorkflowStoredContentEnvelopeV1(sealWorkflowProgressStoredEnvelopeV1({ mode: "plain",
                binding: { v: 1, purpose: "invocation_progress", accountId: seeded.accountId, runId, recordId: childId,
                    sequence: "1", parentRecordId: rootId, memberOrdinal: "0", attempt: "0" },
                progress: { kind: "happier.workflow-progress.v1", blockKind: "step", invocationPath: { blockId: "step", scope: [] },
                    attempt: "0", logicalInvocationRecordId: childId, ...(scenario === "aggregate" ? { result: "late result" } : {
                        execution: { kind: "action", actionId: "session.spawn_new", actionRequestId: creationKey, localInputId: creationKey,
                            input: { creationKey }, output: projectNativeJsonValueForTransport({ operation: observed.operation }),
                            awaitedOperations: [{ key: "startup", serverId: "home", machineId: seeded.machineId, operationId: operation.operationId }] },
                    }) },
            })) } });
        await db.automationRun.update({ where: { id: runId }, data: { state: "interrupted", claimedByMachineId: null,
            claimedAt: null, leaseExpiresAt: null } });
        const { app, headers } = await createReviewStorageApp(seeded.accountId);
        const path = "/v3/automations/runs/workflow-storage";
        let rejectWrite = true;
        const storage = { execute: async (request: import("../../../../cli/src/daemon/workflows/workflowRunStorageClient").WorkflowRunStorageOperation) => {
            if (rejectWrite && request.operation === "invocations.fact"
                && request.invocationId === (scenario === "aggregate" ? rootId : childId)) {
                rejectWrite = false;
                throw new Error("storage_unavailable");
            }
            const body = { ...request, publisherMachineId: seeded.machineId };
            const response = await app.inject({ method: "POST", url: path, payload: body, headers: { ...headers,
                [PLUGIN_INSTALLATION_MANIFEST_PUBLISHER_HEADER_V1]: createSignedPluginInstallationPublisherHeader({
                    keyPair: publisherKeys, machineId: seeded.machineId, installationId, path, body }) } });
            if (response.statusCode !== 200) throw new Error(`Workflow storage ${response.statusCode}: ${response.body}`);
            return response.json();
        } };
        try {
            const witness = await accountCurrentness(seeded.accountId);
            if (witness.mode !== "plain") throw new Error("Fixture must be plain");
            const observer = createWorkflowInvocationRecoveryObserver({ credentials: { token: "unused", encryption: null },
                machineId: seeded.machineId, actionExecutor: { execute: async () => { throw new Error("Recovery must not launch"); } },
                nativeActionOperations: { get: async () => ({ kind: "not_found" }),
                    cancel: async () => { throw new Error("Terminal startup"); }, wait: async () => { throw new Error("Terminal startup"); } } });
            const recover = createWorkflowRunRecoveryReader({ accountId: seeded.accountId, machineId: seeded.machineId, storage,
                resolveAccountEncryption: async () => ({ kind: "available", witness }), reconcileInvocation: observer });
            await expect(recover("startup")).rejects.toThrow(scenario === "aggregate" ? "storage_unavailable" : "workflow_outcome_unresolved");
            await recover("reconnect");
            expect(rejectWrite).toBe(false);
            const current = await getWorkflowRun({ accountId: seeded.accountId, runId });
            expect(current.run.state).toBe("interrupted");
            const writer = createWorkflowInvocationRecoveryFactWriter({ accountId: seeded.accountId, run: current.run,
                expectedRevision: current.run.revision, storage, encryption: { witness, runCrypto: { mode: "plain" } } });
            if (scenario === "aggregate") expect((await writer.readInvocation(rootId))?.progress.stepProgress).toMatchObject({ completed: 1, total: 1 });
            else {
                expect((await writer.readInvocation(childId))?.index.lifecycle).toBe("failed");
                expect((await writer.readInvocation(childId))?.progress.reason).toEqual({
                    code: "ECONNABORTED", message: "startup transport failed",
                    failureCause: { errorClass: "Error", errorCode: null, httpStatus: null, phase: "session.spawn_new" },
                });
            }
            expect(await db.workflowRunInvocation.count({ where: { runId } })).toBe(2);
        } finally { await app.close(); }
    });

    it("fails workflow reads closed while the Account encryption state is inconsistent", async () => {
        const seeded = await seed();
        const runId = randomUUID();
        await admitWorkflowRun({
            accountId: seeded.accountId,
            runId,
            origin: { kind: "direct" },
            machineId: seeded.machineId,
            acceptedEnvelope: await acceptedEnvelope({ ...seeded, runId }),
        });
        await db.account.update({
            where: { id: seeded.accountId },
            data: { encryptionMode: "e2ee", contentPublicKey: null, contentPublicKeySig: null },
        });

        await expect(listWorkflowRuns({ accountId: seeded.accountId, pageByteLimit: 4_096 }))
            .rejects.toMatchObject({ code: "content_unavailable" });
        await expect(getWorkflowRun({ accountId: seeded.accountId, runId }))
            .rejects.toMatchObject({ code: "content_unavailable" });
    });

    it("finds lifecycle candidates off page while excluding slots whose newest attempt no longer matches", async () => {
        const seeded = await seed();
        const runId = randomUUID();
        await admitWorkflowRun({ accountId: seeded.accountId, runId, origin: { kind: "direct" }, machineId: seeded.machineId, acceptedEnvelope: await acceptedEnvelope({ ...seeded, runId }) });
        const rootId = randomUUID();
        await initializeWorkflowRunExecution({ accountId: seeded.accountId, runId, expectedRevision: 0, checkpointEnvelope: checkpointEnvelope(seeded.accountId, runId, rootId, 1n), rootInvocation: { id: rootId, contentEnvelope: progressEnvelope({ ...seeded, runId, id: rootId, sequence: 0n, parentRecordId: null, memberOrdinal: 0n }) } });
        const childIds = Array.from({ length: 130 }, () => randomUUID());
        const attentionId = randomUUID();
        const staleAttentionId = randomUUID();
        const completedRetryId = randomUUID();
        await db.workflowRunInvocation.createMany({ data: [
            ...childIds.map((id, index) => ({ id, runId, sequence: BigInt(index + 1), parentRecordId: rootId, memberOrdinal: BigInt(index), attempt: 0n, lifecycle: "completed" as const, contentEnvelope: progressEnvelope({ ...seeded, runId, id, sequence: BigInt(index + 1), parentRecordId: rootId, memberOrdinal: BigInt(index) }) })),
            { id: attentionId, runId, sequence: 131n, parentRecordId: rootId, memberOrdinal: 130n, attempt: 0n, lifecycle: "waiting_for_approval" as const, contentEnvelope: progressEnvelope({ ...seeded, runId, id: attentionId, sequence: 131n, parentRecordId: rootId, memberOrdinal: 130n }) },
            { id: staleAttentionId, runId, sequence: 132n, parentRecordId: rootId, memberOrdinal: 131n, attempt: 0n, lifecycle: "waiting_for_approval" as const, contentEnvelope: progressEnvelope({ ...seeded, runId, id: staleAttentionId, sequence: 132n, parentRecordId: rootId, memberOrdinal: 131n }) },
            { id: completedRetryId, runId, sequence: 133n, parentRecordId: rootId, memberOrdinal: 131n, attempt: 1n, lifecycle: "completed" as const, contentEnvelope: progressEnvelope({ ...seeded, runId, id: completedRetryId, sequence: 133n, parentRecordId: rootId, memberOrdinal: 131n, attempt: 1n, previousAttemptRecordId: staleAttentionId, logicalInvocationRecordId: staleAttentionId }) },
        ] });
        const page = await listWorkflowRunInvocations({ accountId: seeded.accountId, runId, parentRecordId: rootId, lifecycles: ["waiting_for_approval"], limit: 2, pageByteLimit: 4096 });
        expect(page.invocations).toEqual([expect.objectContaining({ memberOrdinal: "130", lifecycle: "waiting_for_approval" })]);
        expect(page.nextCursor).toBeUndefined();

        const cancelled = await cancelWorkflowRun({ accountId: seeded.accountId, runId, expectedRevision: 1 });
        expect(cancelled).toMatchObject({ intent: "cancel_requested", run: { state: "running", revision: 2 } });
        expect(await db.workflowRunInvocation.findUniqueOrThrow({ where: { id: rootId }, select: { lifecycle: true } })).toEqual({ lifecycle: "cancel_requested" });
    });

    it("accepts cancellation after claim progress advances the observed Run revision", async () => {
        const seeded = await seed();
        const runId = randomUUID();
        await admitWorkflowRun({ accountId: seeded.accountId, runId, origin: { kind: "direct" },
            machineId: seeded.machineId, acceptedEnvelope: await acceptedEnvelope({ ...seeded, runId }) });
        const observed = await getWorkflowRun({ accountId: seeded.accountId, runId });
        const claim = await claimAutomationRun({ accountId: seeded.accountId, machineId: seeded.machineId,
            leaseDurationMs: 45_000, recipeFeaturePolicy: { workflowsEnabled: true } });
        expect(claim.run?.id).toBe(runId);
        expect(claim.run?.revision).toBeGreaterThan(observed.run.revision);
        await expect(cancelWorkflowRun({ accountId: seeded.accountId, runId, expectedRevision: claim.run!.revision + 1 }))
            .rejects.toMatchObject({ code: "currentness_conflict" });
        await expect(cancelWorkflowRun({ accountId: seeded.accountId, runId, expectedRevision: observed.run.revision }))
            .resolves.toMatchObject({ intent: "cancelled", run: { state: "cancelled", workflowCustodyState: "settled" } });
        expect((await claimAutomationRun({ accountId: seeded.accountId, machineId: seeded.machineId,
            leaseDurationMs: 45_000, recipeFeaturePolicy: { workflowsEnabled: true } })).run).toBeNull();
    });

    it.each((["plain", "e2ee"] as const).flatMap(mode =>
        (["queued", "started"] as const).map(phase => ({ mode, phase }))))(
        "cancels queued and started Runs through one public cancel operation ($mode/$phase)", async ({ mode, phase }) => {
        const seeded = await seed();
        const stranger = await seed();
        if (mode === "e2ee") {
            const signing = tweetnacl.sign.keyPair();
            const contentPublicKey = new Uint8Array(tweetnacl.box.keyPair().publicKey);
            await db.account.update({ where: { id: seeded.accountId }, data: {
                publicKey: Buffer.from(signing.publicKey).toString("hex"), encryptionMode: "e2ee", contentPublicKey,
                contentPublicKeySig: signAccountContentKeyBindingV1({ accountSigningSecretKey: signing.secretKey, contentPublicKey }),
            } });
        }
        const automation = await db.automation.create({ data: { accountId: seeded.accountId,
            name: "Cancel any Run", targetType: null, templateCiphertext: "{}" } });
        const owner = await createReviewStorageApp(seeded.accountId);
        const foreign = await createReviewStorageApp(stranger.accountId);
        try {
                const runId = randomUUID();
                const rootId = randomUUID();
                await db.automationRun.create({ data: {
                    id: runId, accountId: seeded.accountId, automationId: automation.id, originKind: "automation",
                    causeKind: "manual", causeOccurredAt: new Date(), scheduledAt: new Date(), dueAt: new Date(),
                    state: phase === "queued" ? "queued" : "running",
                    startedAt: phase === "queued" ? null : new Date(),
                    workflowCustodyState: phase === "queued" ? null : "pending",
                    workflowAcceptedSnapshotEnvelope: phase === "started"
                        ? await acceptedEnvelope({ ...seeded, runId, automationId: automation.id, mode }) : null,
                    assignments: { create: { machineId: seeded.machineId, priority: 0 } },
                    ...(phase === "started" ? { workflowInvocations: { create: {
                        id: rootId, sequence: 0n, parentRecordId: null, memberOrdinal: 0n, attempt: 0n,
                        lifecycle: "running", contentEnvelope: mode === "e2ee"
                            ? encryptedProgressEnvelope({ ...seeded, runId, id: rootId })
                            : progressEnvelope({ ...seeded, runId, id: rootId, sequence: 0n, parentRecordId: null, memberOrdinal: 0n }),
                    } } } : {}),
                } });
                const payload = { operation: "cancel", runId, expectedRevision: 0 };
                const denied = await foreign.app.inject({ method: "POST", url: "/v3/automations/runs/workflow-storage",
                    headers: foreign.headers, payload });
                expect(denied.statusCode).toBe(404);
                await expect(db.automationRun.findUniqueOrThrow({ where: { id: runId }, select: { revision: true } }))
                    .resolves.toEqual({ revision: 0 });
                const response = await owner.app.inject({ method: "POST", url: "/v3/automations/runs/workflow-storage",
                    headers: owner.headers, payload });
                expect(response.statusCode).toBe(200);
                const result = response.json();
                expect(result).toMatchObject({ intent: phase === "queued" ? "cancelled" : "cancel_requested",
                    run: { id: runId, state: phase === "queued" ? "cancelled" : "running", revision: 1,
                        workflowCustodyState: phase === "queued" ? null : "pending" } });
                expect(WorkflowRunSummaryV1Schema.safeParse(result.run).success).toBe(true);
                if (phase === "started") {
                    await expect(db.workflowRunInvocation.findUniqueOrThrow({ where: { id: rootId }, select: { lifecycle: true } }))
                        .resolves.toEqual({ lifecycle: "cancel_requested" });
                } else {
                    await expect(db.automationRunEvent.findMany({ where: { runId }, select: { type: true } }))
                        .resolves.toEqual([{ type: "run_cancelled" }]);
                    await expect(cancelAutomationRun({ accountId: seeded.accountId, runId })).resolves.toBeNull();
                }
        } finally { await owner.app.close(); await foreign.app.close(); }
    });

    it("settles cancellation before root admission and prevents a later launch", async () => {
        const seeded = await seed();
        const directRunId = randomUUID();
        await admitWorkflowRun({
            accountId: seeded.accountId,
            runId: directRunId,
            origin: { kind: "direct", originSessionId: seeded.sessionId },
            machineId: seeded.machineId,
            acceptedEnvelope: await acceptedEnvelope({ ...seeded, runId: directRunId, originSessionId: seeded.sessionId, deliver: true }),
            resultDelivery: { kind: "originating_session" },
        });
        await expect(cancelWorkflowRun({ accountId: seeded.accountId, runId: directRunId, expectedRevision: 0 }))
            .resolves.toMatchObject({
                intent: "cancelled",
                run: {
                    state: "cancelled",
                    workflowCustodyState: "settled",
                    originDeliveryAckRevision: 0,
                },
            });

        const automation = await db.automation.create({ data: {
            accountId: seeded.accountId,
            name: "Claimed workflow cancellation",
            targetType: null,
            templateCiphertext: "{}",
        }, select: { id: true } });
        const claimedRunId = randomUUID();
        await db.automationRun.create({ data: {
            id: claimedRunId,
            accountId: seeded.accountId,
            originKind: "automation",
            automationId: automation.id,
            state: "claimed",
            causeKind: "manual",
            causeOccurredAt: new Date(),
            scheduledAt: new Date(),
            dueAt: new Date(),
            claimedByMachineId: seeded.machineId,
            attempt: 1,
            executionInputEnvelope: workflowDefinitionEnvelope(),
            workflowAcceptedSnapshotEnvelope: await acceptedEnvelope({ ...seeded, runId: claimedRunId }),
            workflowCustodyState: "pending",
            assignments: { create: { machineId: seeded.machineId, priority: 0 } },
        } });
        const cancelled = await cancelWorkflowRun({ accountId: seeded.accountId, runId: claimedRunId, expectedRevision: 0 });
        expect(cancelled).toMatchObject({
            intent: "cancelled",
            run: { state: "cancelled", workflowCustodyState: "settled" },
        });
        await expect(db.automationRunEvent.findMany({ where: { runId: claimedRunId }, select: { type: true } }))
            .resolves.toEqual([{ type: "run_cancelled" }]);
        const lateRootId = randomUUID();
        await expect(initializeWorkflowRunExecutionOwner({
            accountId: seeded.accountId,
            accountCurrentness: await accountCurrentness(seeded.accountId),
            runId: claimedRunId,
            machineId: seeded.machineId,
            parentAttempt: 1,
            expectedRevision: cancelled.run.revision,
            checkpointEnvelope: checkpointEnvelope(seeded.accountId, claimedRunId, lateRootId, 1n),
            rootInvocation: {
                id: lateRootId,
                contentEnvelope: progressEnvelope({ ...seeded, runId: claimedRunId, id: lateRootId, sequence: 0n, parentRecordId: null, memberOrdinal: 0n }),
            },
        })).rejects.toMatchObject({ code: "currentness_conflict" });
        await expect(db.workflowRunInvocation.count({ where: { runId: claimedRunId } })).resolves.toBe(0);
    });

    it("does not let cancellation mutate any terminal parent with pending custody", async () => {
        const seeded = await seed();
        for (const terminalState of AUTOMATION_RUN_TERMINAL_STATES) {
            const runId = randomUUID();
            await admitWorkflowRun({
                accountId: seeded.accountId,
                runId,
                origin: { kind: "direct" },
                machineId: seeded.machineId,
                acceptedEnvelope: await acceptedEnvelope({ ...seeded, runId }),
            });
            const rootId = randomUUID();
            await initializeWorkflowRunExecution({
                accountId: seeded.accountId,
                runId,
                expectedRevision: 0,
                checkpointEnvelope: checkpointEnvelope(seeded.accountId, runId, rootId, 1n),
                rootInvocation: {
                    id: rootId,
                    contentEnvelope: progressEnvelope({ ...seeded, runId, id: rootId, sequence: 0n, parentRecordId: null, memberOrdinal: 0n }),
                },
            });
            await db.automationRun.update({
                where: { id: runId },
                data: { state: terminalState, finishedAt: new Date() },
            });
            await db.workflowRunInvocation.update({
                where: { id: rootId },
                data: { lifecycle: "needs_attention" },
            });

            await expect(cancelWorkflowRun({ accountId: seeded.accountId, runId, expectedRevision: 1 }))
                .rejects.toMatchObject({ code: "currentness_conflict" });
            await expect(db.automationRun.findUniqueOrThrow({ where: { id: runId }, select: { state: true, revision: true } }))
                .resolves.toEqual({ state: terminalState, revision: 1 });
            await expect(db.workflowRunInvocation.findUniqueOrThrow({ where: { id: rootId }, select: { lifecycle: true } }))
                .resolves.toEqual({ lifecycle: "needs_attention" });
        }
    });

    it("routes retained Automation cancellation through Workflow invocation custody", async () => {
        const seeded = await seed();
        const automation = await db.automation.create({ data: {
            accountId: seeded.accountId,
            name: "Workflow cancellation custody",
            targetType: null,
            templateCiphertext: "{}",
        }, select: { id: true } });
        for (const state of ["running", "interrupted"] as const) {
            const runId = randomUUID();
            const rootId = randomUUID();
            await db.automationRun.create({ data: {
                id: runId,
                accountId: seeded.accountId,
                originKind: "automation",
                automationId: automation.id,
                state,
                causeKind: "manual",
                causeOccurredAt: new Date(),
                scheduledAt: new Date(),
                dueAt: new Date(),
                claimedByMachineId: seeded.machineId,
                attempt: 1,
                executionInputEnvelope: workflowDefinitionEnvelope(),
                workflowAcceptedSnapshotEnvelope: await acceptedEnvelope({ ...seeded, runId }),
                workflowCheckpointEnvelope: checkpointEnvelope(seeded.accountId, runId, rootId, 1n),
                workflowCustodyState: "pending",
                assignments: { create: { machineId: seeded.machineId, priority: 0 } },
                workflowInvocations: { create: {
                    id: rootId,
                    sequence: 0n,
                    parentRecordId: null,
                    memberOrdinal: 0n,
                    attempt: 0n,
                    lifecycle: "needs_attention",
                    contentEnvelope: progressEnvelope({ ...seeded, runId, id: rootId, sequence: 0n, parentRecordId: null, memberOrdinal: 0n }),
                } },
            } });

            await expect(cancelAutomationRun({
                accountId: seeded.accountId,
                runId,
            })).resolves.toMatchObject({ id: runId, state, revision: 1, workflowCustodyState: "pending" });
            await expect(db.workflowRunInvocation.findUniqueOrThrow({ where: { id: rootId }, select: { lifecycle: true } }))
                .resolves.toEqual({ lifecycle: "cancel_requested" });
        }
    });

    it("settles a paused Automation workflow cancellation through Automation terminal effects", async () => {
        const seeded = await seed();
        const automation = await db.automation.create({ data: {
            accountId: seeded.accountId,
            name: "Paused workflow cancellation",
            targetType: null,
            templateCiphertext: "{}",
        }, select: { id: true } });
        const runId = randomUUID();
        await db.automationRun.create({ data: {
            id: runId,
            accountId: seeded.accountId,
            originKind: "automation",
            automationId: automation.id,
            state: "paused",
            causeKind: "manual",
            causeOccurredAt: new Date(),
            scheduledAt: new Date(),
            dueAt: new Date(),
            claimedByMachineId: seeded.machineId,
            attempt: 1,
            executionInputEnvelope: workflowDefinitionEnvelope(),
            workflowAcceptedSnapshotEnvelope: await acceptedEnvelope({ ...seeded, runId }),
            workflowCheckpointEnvelope: checkpointEnvelope(seeded.accountId, runId, randomUUID(), 1n),
            workflowCustodyState: "pending",
            assignments: { create: { machineId: seeded.machineId, priority: 0 } },
        } });

        await expect(cancelWorkflowRun({ accountId: seeded.accountId, runId, expectedRevision: 0 }))
            .resolves.toMatchObject({
                intent: "cancelled",
                run: { state: "cancelled", workflowCustodyState: "settled" },
            });
        await expect(db.automationRunEvent.findMany({ where: { runId }, select: { type: true } }))
            .resolves.toEqual([{ type: "run_cancelled" }]);
    });

    it("uses the parent revision as the retry CAS", async () => {
        const seeded = await seed();
        const runId = randomUUID();
        await admitWorkflowRun({ accountId: seeded.accountId, runId, origin: { kind: "direct" }, machineId: seeded.machineId, acceptedEnvelope: await acceptedEnvelope({ ...seeded, runId }) });
        const rootId = randomUUID();
        await initializeWorkflowRunExecution({ accountId: seeded.accountId, runId, expectedRevision: 0, checkpointEnvelope: checkpointEnvelope(seeded.accountId, runId, rootId, 1n), rootInvocation: { id: rootId, contentEnvelope: progressEnvelope({ ...seeded, runId, id: rootId, sequence: 0n, parentRecordId: null, memberOrdinal: 0n }) } });
        await db.workflowRunInvocation.update({ where: { id: rootId }, data: { lifecycle: "failed" } });
        await db.automationRun.update({ where: { id: runId }, data: { state: "interrupted" } });
        const retryId = `workflow-retry-é-${randomUUID()}`;
        const retryRequest = { accountId: seeded.accountId, runId, expectedRevision: 1, invocationId: rootId, newInvocationId: retryId, newSequence: 99n, contentEnvelope: progressEnvelope({ ...seeded, runId, id: retryId, sequence: 1n, parentRecordId: null, memberOrdinal: 0n, attempt: 1n, previousAttemptRecordId: rootId, logicalInvocationRecordId: rootId }) } as const;
        await expect(retryWorkflowInvocation(retryRequest)).resolves.toMatchObject({ disposition: "accepted", run: { revision: 2 }, invocation: { sequence: "1", attempt: "1" } });
        await expect(retryWorkflowInvocation(retryRequest)).resolves.toMatchObject({ disposition: "existing", run: { revision: 2 }, invocation: { id: retryId } });
        await expect(retryWorkflowInvocation({ ...retryRequest, newInvocationId: randomUUID(), newSequence: 2n, expectedRevision: 2 }))
            .rejects.toMatchObject({ code: "currentness_conflict" });
        const staleRetryId = randomUUID();
        await expect(retryWorkflowInvocation({ accountId: seeded.accountId, runId, expectedRevision: 1, invocationId: rootId, newInvocationId: staleRetryId, newSequence: 2n, contentEnvelope: progressEnvelope({ ...seeded, runId, id: staleRetryId, sequence: 2n, parentRecordId: null, memberOrdinal: 0n, attempt: 1n, previousAttemptRecordId: rootId, logicalInvocationRecordId: rootId }) })).rejects.toMatchObject({ code: "currentness_conflict" });
    });

    it("does not let acknowledgement replace an invocation whose outcome may still be active", async () => {
        const seeded = await seed();
        const runId = randomUUID();
        await admitWorkflowRun({ accountId: seeded.accountId, runId, origin: { kind: "direct" }, machineId: seeded.machineId, acceptedEnvelope: await acceptedEnvelope({ ...seeded, runId }) });
        const rootId = randomUUID();
        await initializeWorkflowRunExecution({ accountId: seeded.accountId, runId, expectedRevision: 0, checkpointEnvelope: checkpointEnvelope(seeded.accountId, runId, rootId, 1n), rootInvocation: { id: rootId, contentEnvelope: progressEnvelope({ ...seeded, runId, id: rootId, sequence: 0n, parentRecordId: null, memberOrdinal: 0n }) } });
        await db.workflowRunInvocation.update({ where: { id: rootId }, data: { lifecycle: "outcome_uncertain" } });
        await db.automationRun.update({ where: { id: runId }, data: { state: "interrupted" } });
        const retryId = randomUUID();

        await expect(retryWorkflowInvocation({ accountId: seeded.accountId, runId, expectedRevision: 1, invocationId: rootId, newInvocationId: retryId, newSequence: 1n,
            contentEnvelope: progressEnvelope({ ...seeded, runId, id: retryId, sequence: 1n, parentRecordId: null, memberOrdinal: 0n, attempt: 1n, previousAttemptRecordId: rootId, logicalInvocationRecordId: rootId }) }))
            .rejects.toMatchObject({ code: "ineligible_state" });

        await expect(transitionWorkflowRun({
            accountId: seeded.accountId,
            runId,
            machineId: seeded.machineId,
            parentAttempt: 1,
            expectedRevision: 1,
            state: "outcome_uncertain",
            checkpointEnvelope: checkpointEnvelope(seeded.accountId, runId, rootId, 1n),
            custodyState: "settled",
        })).rejects.toMatchObject({ code: "currentness_conflict" });
        await expect(deleteWorkflowRun({ accountId: seeded.accountId, runId, expectedRevision: 1 }))
            .rejects.toMatchObject({ code: "custody_pending" });

        const reconciledEnvelope = progressEnvelope({ ...seeded, runId, id: rootId, sequence: 0n, parentRecordId: null, memberOrdinal: 0n, reason: "observed-stopped" });
        await expect(commitWorkflowInvocationFact({
            accountId: seeded.accountId,
            runId,
            machineId: seeded.machineId,
            parentAttempt: 1,
            invocationId: rootId,
            invocationAttempt: 0n,
            expectedLifecycle: "outcome_uncertain",
            lifecycle: "outcome_uncertain",
            contentEnvelope: reconciledEnvelope,
        })).rejects.toMatchObject({ code: "currentness_conflict" });
        const stoppedResolution: Parameters<typeof commitWorkflowInvocationFact>[0] = {
            accountId: seeded.accountId,
            runId,
            machineId: seeded.machineId,
            parentAttempt: 1,
            invocationId: rootId,
            invocationAttempt: 0n,
            expectedLifecycle: "outcome_uncertain",
            lifecycle: "needs_attention",
            contentEnvelope: reconciledEnvelope,
            resolution: "observed_terminal_execution" as const,
        };
        await expect(commitWorkflowInvocationFact(stoppedResolution)).resolves.toMatchObject({ lifecycle: "needs_attention" });
        await expect(commitWorkflowInvocationFact(stoppedResolution)).resolves.toMatchObject({ lifecycle: "needs_attention" });
        await expect(db.workflowRunInvocation.findUniqueOrThrow({ where: { id: rootId }, select: { lifecycle: true, contentEnvelope: true } }))
            .resolves.toEqual({ lifecycle: "needs_attention", contentEnvelope: reconciledEnvelope });
        await expect(retryWorkflowInvocation({ accountId: seeded.accountId, runId, expectedRevision: 1, invocationId: rootId, newInvocationId: retryId, newSequence: 1n,
            contentEnvelope: progressEnvelope({ ...seeded, runId, id: retryId, sequence: 1n, parentRecordId: null, memberOrdinal: 0n, attempt: 1n, previousAttemptRecordId: rootId, logicalInvocationRecordId: rootId }) }))
            .resolves.toMatchObject({ disposition: "accepted", invocation: { attempt: "1" } });
    });

    it("retries terminal pending custody through the assigned Machine when deletion is refused", async () => {
        const seeded = await seed();
        const other = await seed();
        const runId = randomUUID();
        const rootId = randomUUID();
        await admitWorkflowRun({ accountId: seeded.accountId, runId, origin: { kind: "direct" }, machineId: seeded.machineId,
            acceptedEnvelope: await acceptedEnvelope({ ...seeded, runId }) });
        await initializeWorkflowRunExecution({ accountId: seeded.accountId, runId, expectedRevision: 0,
            checkpointEnvelope: checkpointEnvelope(seeded.accountId, runId, rootId, 1n),
            rootInvocation: { id: rootId, contentEnvelope: progressEnvelope({ ...seeded, runId, id: rootId,
                sequence: 0n, parentRecordId: null, memberOrdinal: 0n }) } });
        await db.workflowRunInvocation.update({ where: { id: rootId }, data: { lifecycle: "outcome_uncertain" } });
        await db.automationRun.update({ where: { id: runId }, data: { state: "outcome_uncertain", finishedAt: new Date() } });
        const before = await getWorkflowRun({ accountId: seeded.accountId, runId });
        const executor = observeWorkflowMachineWake(seeded.accountId, seeded.machineId);
        const otherMachine = observeWorkflowMachineWake(other.accountId, other.machineId);
        const ui = observeWorkflowMachineWake(seeded.accountId);
        try {
            await expect(deleteWorkflowRun({ accountId: other.accountId, runId, expectedRevision: before.run.revision }))
                .rejects.toMatchObject({ code: "run_not_found" });
            expect(executor.updates).toEqual([]);
            await expect(deleteWorkflowRun({ accountId: seeded.accountId, runId, expectedRevision: before.run.revision }))
                .rejects.toMatchObject({ code: "custody_pending" });
            expect(executor.updates.map(update => update.body)).toEqual([expect.objectContaining({
                runId, targetMachineId: seeded.machineId, state: "outcome_uncertain",
            })]);
            expect(otherMachine.updates).toEqual([]);
            expect(ui.updates).toEqual([]);
            expect((await getWorkflowRun({ accountId: seeded.accountId, runId })).run).toMatchObject({
                state: "outcome_uncertain", revision: before.run.revision, workflowCustodyState: "pending",
            });
        } finally { executor.close(); otherMachine.close(); ui.close(); }
    });

    it("keeps interrupted cancellation in stop custody instead of acknowledging terminal cancellation", async () => {
        const seeded = await seed();
        const runId = randomUUID();
        await admitWorkflowRun({ accountId: seeded.accountId, runId, origin: { kind: "direct" }, machineId: seeded.machineId, acceptedEnvelope: await acceptedEnvelope({ ...seeded, runId }) });
        const rootId = randomUUID();
        await initializeWorkflowRunExecution({ accountId: seeded.accountId, runId, expectedRevision: 0, checkpointEnvelope: checkpointEnvelope(seeded.accountId, runId, rootId, 1n), rootInvocation: { id: rootId, contentEnvelope: progressEnvelope({ ...seeded, runId, id: rootId, sequence: 0n, parentRecordId: null, memberOrdinal: 0n }) } });
        await db.workflowRunInvocation.update({ where: { id: rootId }, data: { lifecycle: "needs_attention" } });
        await db.automationRun.update({ where: { id: runId }, data: { state: "interrupted" } });

        await expect(cancelWorkflowRun({ accountId: seeded.accountId, runId, expectedRevision: 1 }))
            .resolves.toMatchObject({ intent: "cancel_requested", run: { state: "interrupted" } });
        await expect(db.workflowRunInvocation.findUniqueOrThrow({ where: { id: rootId }, select: { lifecycle: true } }))
            .resolves.toEqual({ lifecycle: "cancel_requested" });
    });

    it("rejects a late row fact from an attempt superseded by retry", async () => {
        const seeded = await seed();
        const runId = randomUUID();
        await admitWorkflowRun({ accountId: seeded.accountId, runId, origin: { kind: "direct" }, machineId: seeded.machineId, acceptedEnvelope: await acceptedEnvelope({ ...seeded, runId }) });
        const rootId = randomUUID();
        await initializeWorkflowRunExecution({ accountId: seeded.accountId, runId, expectedRevision: 0, checkpointEnvelope: checkpointEnvelope(seeded.accountId, runId, rootId, 1n), rootInvocation: { id: rootId, contentEnvelope: progressEnvelope({ ...seeded, runId, id: rootId, sequence: 0n, parentRecordId: null, memberOrdinal: 0n }) } });
        await db.automationRun.update({ where: { id: runId }, data: { claimedByMachineId: seeded.machineId, attempt: 1 } });
        await db.workflowRunInvocation.update({ where: { id: rootId }, data: { lifecycle: "failed" } });
        await db.automationRun.update({ where: { id: runId }, data: { state: "interrupted" } });
        const retryId = randomUUID();
        await retryWorkflowInvocation({ accountId: seeded.accountId, runId, expectedRevision: 1, invocationId: rootId, newInvocationId: retryId, newSequence: 1n, contentEnvelope: progressEnvelope({ ...seeded, runId, id: retryId, sequence: 1n, parentRecordId: null, memberOrdinal: 0n, attempt: 1n, previousAttemptRecordId: rootId, logicalInvocationRecordId: rootId }) });

        await expect(commitWorkflowInvocationFact({
            accountId: seeded.accountId,
            runId,
            machineId: seeded.machineId,
            parentAttempt: 1,
            invocationId: rootId,
            invocationAttempt: 0n,
            expectedLifecycle: "superseded",
            lifecycle: "completed",
            contentEnvelope: progressEnvelope({ ...seeded, runId, id: rootId, sequence: 0n, parentRecordId: null, memberOrdinal: 0n }),
        })).rejects.toMatchObject({ code: "currentness_conflict" });
        await expect(db.workflowRunInvocation.findUniqueOrThrow({ where: { id: rootId }, select: { lifecycle: true } }))
            .resolves.toEqual({ lifecycle: "superseded" });
        await expect(db.automationRun.findUniqueOrThrow({ where: { id: runId }, select: { revision: true } }))
            .resolves.toEqual({ revision: 2 });
    });

    it("recovers interrupted invocations as the Run owner from another Machine and refuses another Account", async () => {
        const [{ auth }, { enableAuthentication }, { registerWorkflowRunStorageRoutes }] = await Promise.all([
            import("@/app/auth/auth"), import("@/app/api/utils/enableAuthentication"), import("@/app/api/routes/automations/registerWorkflowRunStorageRoutes"),
        ]);
        const seeded = await seed();
        const runId = randomUUID();
        await admitWorkflowRun({ accountId: seeded.accountId, runId, origin: { kind: "direct" }, machineId: seeded.machineId, acceptedEnvelope: await acceptedEnvelope({ ...seeded, runId }) });
        const rootId = randomUUID();
        await initializeWorkflowRunExecution({ accountId: seeded.accountId, runId, expectedRevision: 0, checkpointEnvelope: checkpointEnvelope(seeded.accountId, runId, rootId, 3n), rootInvocation: { id: rootId, contentEnvelope: progressEnvelope({ ...seeded, runId, id: rootId, sequence: 0n, parentRecordId: null, memberOrdinal: 0n }) } });
        const previousIds = [randomUUID(), randomUUID()];
        await db.workflowRunInvocation.createMany({ data: previousIds.map((id, index) => ({
            id, runId, sequence: BigInt(index + 1), parentRecordId: rootId, memberOrdinal: BigInt(index), attempt: 0n,
            lifecycle: "needs_attention" as const,
            contentEnvelope: progressEnvelope({ ...seeded, runId, id, sequence: BigInt(index + 1), parentRecordId: rootId, memberOrdinal: BigInt(index) }),
        })) });
        await db.automationRun.update({ where: { id: runId }, data: { state: "interrupted" } });
        const newIds = [`workflow-recovery-é-${randomUUID()}`, randomUUID()];
        const request = {
            accountId: seeded.accountId,
            machineId: seeded.machineId,
            runId,
            expectedRevision: 1,
            recoveries: newIds.map((newInvocationId, index) => ({
                invocationId: previousIds[index]!,
                newInvocationId,
                newSequence: BigInt(index + 3),
                contentEnvelope: progressEnvelope({ ...seeded, runId, id: newInvocationId, sequence: BigInt(index + 3), parentRecordId: rootId, memberOrdinal: BigInt(index), attempt: 1n, previousAttemptRecordId: previousIds[index]!, logicalInvocationRecordId: previousIds[index]! }),
            })),
        } as const;
        const publisherKeys = tweetnacl.sign.keyPair();
        const installationId = randomUUID();
        const otherMachineId = randomUUID();
        await createTrustedMachineInstallation({ accountId: seeded.accountId, machineId: otherMachineId, installationId, keyPair: publisherKeys });
        const token = await auth.createToken(seeded.accountId, undefined, { signIn: { none: "readiness" }, kind: "account", authority: "present_user" });
        const body = {
            operation: "invocations.recover",
            publisherMachineId: otherMachineId,
            runId,
            expectedRevision: request.expectedRevision,
            accountCurrentness: await accountCurrentness(seeded.accountId),
            checkpointEnvelope: checkpointEnvelope(seeded.accountId, runId, rootId, 5n),
            recoveries: request.recoveries.map(({ newSequence: _sequence, ...recovery }) => recovery),
        };
        const path = "/v3/automations/runs/workflow-storage";
        const app = Fastify().withTypeProvider<ZodTypeProvider>();
        app.setValidatorCompiler(validatorCompiler);
        app.setSerializerCompiler(serializerCompiler);
        enableAuthentication(app);
        registerWorkflowRunStorageRoutes(app);
        const ownerRecovery = () => app.inject({ method: "POST", url: path, headers: {
            authorization: `Bearer ${token}`,
            [PLUGIN_INSTALLATION_MANIFEST_PUBLISHER_HEADER_V1]: createSignedPluginInstallationPublisherHeader({ keyPair: publisherKeys, machineId: otherMachineId, installationId, path, body }),
        }, payload: body });
        try {
            const foreign = await db.account.create({ data: { publicKey: null, encryptionMode: "plain" } });
            const foreignToken = await auth.createToken(foreign.id, undefined, { signIn: { none: "readiness" }, kind: "account", authority: "present_user" });
            const refused = await app.inject({ method: "POST", url: path,
                headers: { authorization: `Bearer ${foreignToken}` }, payload: body });
            expect(refused.statusCode, refused.body).toBe(404);
            expect(await db.workflowRunInvocation.count({ where: { id: { in: newIds } } })).toBe(0);
            const recovered = await ownerRecovery();
            expect(recovered.statusCode, recovered.body).toBe(200);
            expect(recovered.json()).toMatchObject({ disposition: "accepted", run: { revision: 2, state: "queued" },
                invocations: [{ id: newIds[0] }, { id: newIds[1] }] });
            await expect(recoverWorkflowInvocations(request)).resolves.toMatchObject({ disposition: "existing", run: { revision: 2 } });
            const rejoined = await ownerRecovery();
            expect(rejoined.statusCode, rejoined.body).toBe(200);
            expect(rejoined.json()).toMatchObject({ disposition: "existing", run: { revision: 2 } });
        } finally {
            await app.close();
        }
    });

    it("recovers a structural attention closure parent-before-child once while retaining its completed sibling", async () => {
        const seeded = await seed();
        const runId = randomUUID();
        await admitWorkflowRun({ accountId: seeded.accountId, runId, origin: { kind: "direct" }, machineId: seeded.machineId, acceptedEnvelope: await acceptedEnvelope({ ...seeded, runId }) });
        const rootId = randomUUID();
        await initializeWorkflowRunExecution({ accountId: seeded.accountId, runId, expectedRevision: 0, checkpointEnvelope: checkpointEnvelope(seeded.accountId, runId, rootId, 5n), rootInvocation: { id: rootId, contentEnvelope: progressEnvelope({ ...seeded, runId, id: rootId, sequence: 0n, parentRecordId: null, memberOrdinal: 0n }) } });
        const parentId = randomUUID();
        const childIds = [randomUUID(), randomUUID()];
        await db.workflowRunInvocation.create({ data: {
            id: parentId, runId, sequence: 1n, parentRecordId: rootId, memberOrdinal: 0n, attempt: 0n, lifecycle: "needs_attention",
            contentEnvelope: progressEnvelope({ ...seeded, runId, id: parentId, sequence: 1n, parentRecordId: rootId, memberOrdinal: 0n, blockKind: "parallel", blockId: "parallel-1", container: { kind: "parallel", nextBranchOrdinal: "3" } }),
        } });
        await db.workflowRunInvocation.createMany({ data: childIds.map((id, index) => ({
            id, runId, sequence: BigInt(index + 2), parentRecordId: parentId, memberOrdinal: BigInt(index), attempt: 0n,
            lifecycle: index === 0 ? "failed" as const : "cancelled" as const,
            contentEnvelope: progressEnvelope({ ...seeded, runId, id, sequence: BigInt(index + 2), parentRecordId: parentId, memberOrdinal: BigInt(index), reason: index === 0 ? "step_failed" : `container_fail_stop:${parentId}` }),
        })) });
        const completedId = randomUUID();
        const completedEnvelope = progressEnvelope({ ...seeded, runId, id: completedId, sequence: 4n, parentRecordId: parentId, memberOrdinal: 2n, result: "completed C must not replay" });
        await db.workflowRunInvocation.create({ data: {
            id: completedId, runId, sequence: 4n, parentRecordId: parentId, memberOrdinal: 2n, attempt: 0n,
            lifecycle: "completed", contentEnvelope: completedEnvelope,
        } });
        const completedBeforeRecovery = await db.workflowRunInvocation.findUniqueOrThrow({ where: { id: completedId } });
        await db.automationRun.update({ where: { id: runId }, data: { state: "interrupted" } });
        const newParentId = randomUUID();
        const newChildIds = [randomUUID(), randomUUID()];
        const recoveries = [{
            invocationId: parentId, newInvocationId: newParentId, newSequence: 5n,
            contentEnvelope: progressEnvelope({ ...seeded, runId, id: newParentId, sequence: 5n, parentRecordId: rootId, memberOrdinal: 0n, attempt: 1n, previousAttemptRecordId: parentId, logicalInvocationRecordId: parentId, blockKind: "parallel", blockId: "parallel-1", container: { kind: "parallel", nextBranchOrdinal: "0" } }),
        }, ...newChildIds.map((newInvocationId, index) => ({
            invocationId: childIds[index]!, newInvocationId, newSequence: BigInt(index + 6),
            contentEnvelope: progressEnvelope({ ...seeded, runId, id: newInvocationId, sequence: BigInt(index + 6), parentRecordId: newParentId, memberOrdinal: BigInt(index), attempt: 1n, previousAttemptRecordId: childIds[index]!, logicalInvocationRecordId: childIds[index]! }),
        }))];
        await expect(recoverWorkflowInvocations({
            accountId: seeded.accountId, runId, expectedRevision: 1,
            recoveries: [recoveries[1]!, recoveries[0]!, recoveries[2]!],
        })).rejects.toMatchObject({ code: "invalid_input" });
        await expect(db.workflowRunInvocation.findMany({ where: { id: { in: [newParentId, ...newChildIds] } } })).resolves.toHaveLength(0);
        const request = { accountId: seeded.accountId, runId, expectedRevision: 1, recoveries };
        const results = await Promise.all([recoverWorkflowInvocations(request), recoverWorkflowInvocations(request)]);
        expect(results.map((result) => result.disposition).sort()).toEqual(["accepted", "existing"]);
        for (const result of results) {
            expect(result).toMatchObject({ run: { state: "queued", revision: 2 }, invocations: [
                { id: newParentId, parentRecordId: rootId },
                { id: newChildIds[0], parentRecordId: newParentId },
                { id: newChildIds[1], parentRecordId: newParentId },
            ] });
        }
        await expect(recoverWorkflowInvocations(request)).resolves.toMatchObject({ disposition: "existing", run: { revision: 2 } });
        expect(await db.workflowRunInvocation.count({ where: { runId } })).toBe(8);
        expect(await db.workflowRunInvocation.findUniqueOrThrow({ where: { id: completedId } })).toEqual(completedBeforeRecovery);
        await expect(getCurrentWorkflowRunInvocation({ accountId: seeded.accountId, runId, parentRecordId: parentId, memberOrdinal: 2n }))
            .resolves.toMatchObject({ invocation: { index: { id: completedId, lifecycle: "completed", attempt: "0" }, contentEnvelope: completedEnvelope } });
    });

    it("settles and deletes cancelled history with stopped detached custody and unknown historical input effects", async () => {
        const [{ auth }, { enableAuthentication }, { registerWorkflowRunStorageRoutes }, { createWorkflowRunRecoveryReader },
            { createWorkflowInvocationRecoveryObserver }] = await Promise.all([
            import("@/app/auth/auth"), import("@/app/api/utils/enableAuthentication"),
            import("@/app/api/routes/automations/registerWorkflowRunStorageRoutes"),
            import("../../../../cli/src/daemon/workflows/recovery"),
            import("../../../../cli/src/daemon/workflows/invocationRecoveryObserver"),
        ]);
        const seeded = { ...await seed(), machineId: randomUUID() };
        const publisherKeys = tweetnacl.sign.keyPair();
        const installationId = randomUUID();
        await createTrustedMachineInstallation({ ...seeded, installationId, keyPair: publisherKeys });
        const runId = randomUUID();
        const rootId = randomUUID();
        const invocationId = randomUUID();
        const retainedRunId = "historical-detached-run";
        await admitWorkflowRun({ accountId: seeded.accountId, runId, origin: { kind: "direct" }, machineId: seeded.machineId,
            acceptedEnvelope: await acceptedEnvelope({ ...seeded, runId }) });
        await initializeWorkflowRunExecution({ accountId: seeded.accountId, runId, expectedRevision: 0,
            checkpointEnvelope: checkpointEnvelope(seeded.accountId, runId, rootId, 2n),
            rootInvocation: { id: rootId, contentEnvelope: progressEnvelope({ ...seeded, runId, id: rootId, sequence: 0n, parentRecordId: null, memberOrdinal: 0n }) } });
        await db.workflowRunInvocation.update({ where: { id: rootId }, data: { lifecycle: "completed" } });
        await db.workflowRunInvocation.create({ data: { id: invocationId, runId, sequence: 1n, parentRecordId: rootId,
            memberOrdinal: 0n, attempt: 0n, lifecycle: "outcome_uncertain",
            contentEnvelope: serializeWorkflowStoredContentEnvelopeV1(sealWorkflowProgressStoredEnvelopeV1({ mode: "plain",
                binding: { v: 1, purpose: "invocation_progress", accountId: seeded.accountId, runId, recordId: invocationId,
                    sequence: "1", parentRecordId: rootId, memberOrdinal: "0", attempt: "0" },
                progress: { kind: "happier.workflow-progress.v1", blockKind: "step", invocationPath: { blockId: "step", scope: [] },
                    attempt: "0", logicalInvocationRecordId: invocationId,
                    execution: { kind: "detached_run", runId: retainedRunId, localInputId: "unretained-input", runtimeSelection: {} } },
            })) } });
        await db.automationRun.update({ where: { id: runId }, data: { state: "cancelled" } });
        const token = await auth.createToken(seeded.accountId, undefined, { signIn: { none: "readiness" }, kind: "account", authority: "present_user" });
        const path = "/v3/automations/runs/workflow-storage";
        const app = Fastify().withTypeProvider<ZodTypeProvider>();
        app.setValidatorCompiler(validatorCompiler);
        app.setSerializerCompiler(serializerCompiler);
        enableAuthentication(app);
        registerWorkflowRunStorageRoutes(app);
        const storage = { execute: async (operation: import("../../../../cli/src/daemon/workflows/workflowRunStorageClient").WorkflowRunStorageOperation) => {
            const body = { ...operation, publisherMachineId: seeded.machineId };
            const response = await app.inject({ method: "POST", url: path, payload: body, headers: {
                authorization: `Bearer ${token}`,
                [PLUGIN_INSTALLATION_MANIFEST_PUBLISHER_HEADER_V1]: createSignedPluginInstallationPublisherHeader({
                    keyPair: publisherKeys, machineId: seeded.machineId, installationId, path, body }),
            } });
            expect(response.statusCode, response.body).toBe(200);
            if (response.statusCode !== 200) throw new Error(response.body);
            return response.json();
        } };
        const observe = createWorkflowInvocationRecoveryObserver({ credentials: { token, encryption: null }, machineId: seeded.machineId,
            actionExecutor: { execute: async actionId => {
                if (actionId !== "execution.run.get") throw new Error("Stopped recovery cannot create or stop native work");
                return { ok: true, result: { run: { runId: retainedRunId, callId: "call", sidechainId: "side", intent: "agent",
                    backendTarget: { kind: "builtInAgent", agentId: "claude" }, permissionMode: "default", retentionPolicy: "resumable",
                    runClass: "long_lived", ioMode: "request_response", status: "failed", startedAtMs: 1, finishedAtMs: 2,
                    inputTurns: { occurrenceId: "historical-occurrence" },
                    error: { code: "connected_service_run_materialization_blocked", message: "Unattributed historical error" } } } };
            } } });
        try {
            const before = await getWorkflowRun({ accountId: seeded.accountId, runId });
            await expect(deleteWorkflowRun({ accountId: seeded.accountId, runId, expectedRevision: before.run.revision }))
                .rejects.toMatchObject({ code: "custody_pending" });
            const witness = await accountCurrentness(seeded.accountId);
            if (witness.mode !== "plain") throw new Error("Fixture Account must remain plain");
            const recover = createWorkflowRunRecoveryReader({ accountId: seeded.accountId, machineId: seeded.machineId, storage,
                resolveAccountEncryption: async () => ({ kind: "available", witness }), reconcileInvocation: observe });
            await recover("startup");
            const settled = await getWorkflowRun({ accountId: seeded.accountId, runId });
            expect(settled.run).toMatchObject({ state: "cancelled", workflowCustodyState: "settled" });
            const retired = await getWorkflowRunInvocation({ accountId: seeded.accountId, runId, invocationId });
            expect(retired.invocation.index.lifecycle).toBe("cancelled");
            const { openWorkflowProgressStoredEnvelopeV1, parseWorkflowStoredContentEnvelopeV1 } = await import("@happier-dev/protocol/workflows");
            const opened = openWorkflowProgressStoredEnvelopeV1({ mode: "plain", binding: { v: 1, purpose: "invocation_progress",
                accountId: seeded.accountId, runId, recordId: invocationId, sequence: "1", parentRecordId: rootId, memberOrdinal: "0", attempt: "0" },
                envelope: parseWorkflowStoredContentEnvelopeV1(retired.invocation.contentEnvelope) });
            expect(opened).toMatchObject({ kind: "available", content: { uncertainPriorEffects: { activity: "stopped" },
                reason: { code: "execution_run_input_not_observed" } } });
            if (opened.kind !== "available") throw new Error("Retired input must remain readable");
            expect(opened.content.result).toBeUndefined();
            expect(opened.content.reason).not.toHaveProperty("message");
            await deleteWorkflowRun({ accountId: seeded.accountId, runId, expectedRevision: settled.run.revision });
            expect(await db.automationRun.findUnique({ where: { id: runId } })).toBeNull();
        } finally { await app.close(); }
    });

    it.each(["failed", "cancelled"] as const)("settles cancelled parent custody from exact stopped detached owner evidence (%s)", async lifecycle => {
        const { observeWorkflowDetachedExecutionRunInput } = await import("../../../../cli/src/daemon/workflows/stepExecution");
        const seeded = await seed();
        const runId = randomUUID();
        const rootId = randomUUID();
        const invocationId = randomUUID();
        await admitWorkflowRun({ accountId: seeded.accountId, runId, origin: { kind: "direct" }, machineId: seeded.machineId,
            acceptedEnvelope: await acceptedEnvelope({ ...seeded, runId }) });
        await initializeWorkflowRunExecution({ accountId: seeded.accountId, runId, expectedRevision: 0,
            checkpointEnvelope: checkpointEnvelope(seeded.accountId, runId, rootId, 2n),
            rootInvocation: { id: rootId, contentEnvelope: progressEnvelope({ ...seeded, runId, id: rootId, sequence: 0n, parentRecordId: null, memberOrdinal: 0n }) } });
        await db.workflowRunInvocation.update({ where: { id: rootId }, data: { lifecycle: "completed" } });
        await db.workflowRunInvocation.create({ data: { id: invocationId, runId, sequence: 1n, parentRecordId: rootId,
            memberOrdinal: 0n, attempt: 0n, lifecycle: "outcome_uncertain",
            contentEnvelope: progressEnvelope({ ...seeded, runId, id: invocationId, sequence: 1n, parentRecordId: rootId, memberOrdinal: 0n }) } });
        const observation = await observeWorkflowDetachedExecutionRunInput({ runId: "stopped-detached-run", localInputId: "exact-input",
            get: async () => ({ run: { runId: "stopped-detached-run", callId: "call", sidechainId: "side", intent: "agent",
                backendTarget: { kind: "builtInAgent", agentId: "claude" }, permissionMode: "default", retentionPolicy: "resumable",
                runClass: "long_lived", ioMode: "request_response", status: lifecycle, startedAtMs: 1, finishedAtMs: 2,
                inputTurns: { occurrenceId: "owner-occurrence", last: { turnId: "exact-input", inputIds: ["exact-input"], state: lifecycle } },
                ...(lifecycle === "failed"
                    ? { error: { code: "connected_service_run_materialization_blocked", message: "Runner identity is not current" } }
                    : {}) } }) });
        expect(observation).toMatchObject({ kind: lifecycle });
        const fact = { accountId: seeded.accountId, runId, machineId: seeded.machineId, parentAttempt: 1,
            invocationId, invocationAttempt: 0n, expectedLifecycle: "outcome_uncertain" as const, lifecycle,
            resolution: "observed_terminal_execution" as const,
            contentEnvelope: progressEnvelope({ ...seeded, runId, id: invocationId, sequence: 1n, parentRecordId: rootId,
                memberOrdinal: 0n, reason: observation.kind === "failed" ? observation.code : "provider_stopped" }) };
        // Interrupted Runs keep their recovery choice; only terminal parent custody
        // can retire an uncertain invocation directly as failed/cancelled.
        await db.automationRun.update({ where: { id: runId }, data: { state: "interrupted" } });
        await expect(commitWorkflowInvocationFact(fact)).rejects.toMatchObject({ code: "currentness_conflict" });
        await db.automationRun.update({ where: { id: runId }, data: { state: "cancelled" } });
        const cancelled = await db.automationRun.findUniqueOrThrow({ where: { id: runId } });
        await expect(deleteWorkflowRun({ accountId: seeded.accountId, runId, expectedRevision: cancelled.revision }))
            .rejects.toMatchObject({ code: "custody_pending" });
        await expect(commitWorkflowInvocationFact(fact)).resolves.toMatchObject({ lifecycle });
        await expect(commitWorkflowInvocationFact(fact)).resolves.toMatchObject({ lifecycle });
        const current = await db.automationRun.findUniqueOrThrow({ where: { id: runId } });
        const settled = await transitionWorkflowRun({ accountId: seeded.accountId, runId, machineId: seeded.machineId,
            parentAttempt: 1, expectedRevision: current.revision, state: "cancelled", custodyState: "settled",
            checkpointEnvelope: checkpointEnvelope(seeded.accountId, runId, rootId, 2n) });
        expect(settled).toMatchObject({ state: "cancelled", workflowCustodyState: "settled" });
        await deleteWorkflowRun({ accountId: seeded.accountId, runId, expectedRevision: settled.revision });
        expect(await db.automationRun.findUnique({ where: { id: runId } })).toBeNull();
    });

    it.each([
        ["needs_attention", "completed"],
        ["running", "outcome_uncertain"],
        ["needs_attention", "outcome_uncertain"],
        ["outcome_uncertain", "outcome_uncertain"],
        ["outcome_uncertain", "failed"],
        ["outcome_uncertain", "cancelled"],
        ["outcome_uncertain", "needs_attention"],
    ] as const)("commits exact signed reattach observation without claiming or reopening an interrupted Run (%s → %s)", async (expectedLifecycle, lifecycle) => {
        const [{ auth }, { enableAuthentication }, { registerWorkflowRunStorageRoutes }] = await Promise.all([
            import("@/app/auth/auth"), import("@/app/api/utils/enableAuthentication"), import("@/app/api/routes/automations/registerWorkflowRunStorageRoutes"),
        ]);
        const seeded = { ...await seed(), machineId: randomUUID() };
        const publisherKeys = tweetnacl.sign.keyPair();
        const installationId = randomUUID();
        await createTrustedMachineInstallation({ ...seeded, installationId, keyPair: publisherKeys });
        const runId = randomUUID();
        const rootId = randomUUID();
        const invocationId = randomUUID();
        await admitWorkflowRun({ accountId: seeded.accountId, runId, origin: { kind: "direct" }, machineId: seeded.machineId, acceptedEnvelope: await acceptedEnvelope({ ...seeded, runId }) });
        await initializeWorkflowRunExecution({ accountId: seeded.accountId, runId, expectedRevision: 0,
            checkpointEnvelope: checkpointEnvelope(seeded.accountId, runId, rootId, 2n),
            rootInvocation: { id: rootId, contentEnvelope: progressEnvelope({ ...seeded, runId, id: rootId, sequence: 0n, parentRecordId: null, memberOrdinal: 0n }) } });
        await db.workflowRunInvocation.create({ data: {
            id: invocationId, runId, sequence: 1n, parentRecordId: rootId, memberOrdinal: 0n, attempt: 0n, lifecycle: expectedLifecycle,
            contentEnvelope: progressEnvelope({ ...seeded, runId, id: invocationId, sequence: 1n, parentRecordId: rootId, memberOrdinal: 0n }),
        } });
        await db.automationRun.update({ where: { id: runId }, data: { state: "interrupted", claimedByMachineId: null, claimedAt: null, leaseExpiresAt: null } });
        const parentBefore = await db.automationRun.findUniqueOrThrow({ where: { id: runId } });
        const token = await auth.createToken(seeded.accountId, undefined, { signIn: { none: "readiness" }, kind: "account", authority: "present_user" });
        const path = "/v3/automations/runs/workflow-storage";
        const body = {
            operation: "invocations.fact", publisherMachineId: seeded.machineId, runId, expectedRevision: 1,
            accountCurrentness: await accountCurrentness(seeded.accountId), invocationId, invocationAttempt: "0", expectedContentRevision: "0",
            expectedLifecycle, lifecycle, resolution: "observed_terminal_execution",
            contentEnvelope: progressEnvelope({ ...seeded, runId, id: invocationId, sequence: 1n, parentRecordId: rootId, memberOrdinal: 0n,
                ...(lifecycle === "outcome_uncertain" ? { reason: "action_operation_not_found" } : { result: "observed exact settlement" }) }),
        } as const;
        const app = Fastify().withTypeProvider<ZodTypeProvider>();
        app.setValidatorCompiler(validatorCompiler);
        app.setSerializerCompiler(serializerCompiler);
        enableAuthentication(app);
        registerWorkflowRunStorageRoutes(app);
        const observe = (payload: Readonly<Record<string, unknown>>) => app.inject({
            method: "POST", url: path, headers: {
                authorization: `Bearer ${token}`,
                [PLUGIN_INSTALLATION_MANIFEST_PUBLISHER_HEADER_V1]: createSignedPluginInstallationPublisherHeader({ keyPair: publisherKeys, machineId: seeded.machineId, installationId, path, body: payload }),
            }, payload,
        });
        try {
            const observed = await observe(body);
            expect(observed.statusCode, observed.body).toBe(200);
            expect(observed.json()).toMatchObject({ id: invocationId, lifecycle, attempt: "0" });
            const observedParentRevision: number = observed.json().parentRevision;
            const attentionChanged = WORKFLOW_ATTENTION_INVOCATION_LIFECYCLES_V1.some(value => value === expectedLifecycle)
                !== WORKFLOW_ATTENTION_INVOCATION_LIFECYCLES_V1.some(value => value === lifecycle);
            expect(observedParentRevision).toBe(parentBefore.revision + Number(attentionChanged));
            const parentAfterAttention = await db.automationRun.findUniqueOrThrow({ where: { id: runId } });
            expect({ ...parentAfterAttention, revision: parentBefore.revision, updatedAt: parentBefore.updatedAt }).toEqual(parentBefore);
            expect(parentAfterAttention.updatedAt.getTime()).toBeGreaterThanOrEqual(parentBefore.updatedAt.getTime());
            if (expectedLifecycle === "needs_attention" && lifecycle === "completed") {
                const rootBody = { ...body, expectedRevision: observedParentRevision, invocationId: rootId, expectedLifecycle: "pending", lifecycle: "pending", resolution: "root_list_progress",
                    contentEnvelope: progressEnvelope({ ...seeded, runId, id: rootId, sequence: 0n, parentRecordId: null, memberOrdinal: 0n,
                        stepProgress: { completed: 1, total: 1 } }) };
                const rootPublished = await observe(rootBody);
                expect(rootPublished.statusCode, rootPublished.body).toBe(200);
                expect(rootPublished.json()).toMatchObject({ id: rootId, lifecycle: "pending", contentRevision: "1", parentRevision: observedParentRevision });
                expect((await observe({ ...rootBody, expectedContentRevision: "1", lifecycle: "completed" })).statusCode).toBe(422);
                expect((await observe({ ...rootBody, invocationId, expectedLifecycle: lifecycle, lifecycle,
                    expectedContentRevision: "1", contentEnvelope: body.contentEnvelope })).statusCode).toBe(422);
            }
            const freshBody = { ...body, expectedRevision: observedParentRevision, expectedContentRevision: "1" };
            const rejectedAdmission = await observe({ ...freshBody, lifecycle: "admitting" });
            expect(rejectedAdmission.statusCode, rejectedAdmission.body).toBe(422);
            const stale = await observe({ ...body, expectedRevision: observedParentRevision - 1, expectedContentRevision: "1" });
            expect(stale.statusCode, stale.body).toBe(409);
            const ambiguousAuthority = await observe({ ...freshBody, parentAttempt: 1 });
            expect(ambiguousAuthority.statusCode, ambiguousAuthority.body).toBe(400);
            const missingObservationProof = await observe({ ...freshBody, resolution: undefined });
            expect(missingObservationProof.statusCode, missingObservationProof.body).toBe(400);
            const wrongBinding = await observe({ ...freshBody, contentEnvelope: progressEnvelope({ ...seeded, runId, id: rootId, sequence: 0n, parentRecordId: null, memberOrdinal: 0n }) });
            expect(wrongBinding.statusCode, wrongBinding.body).toBe(422);
            expect((await observe({ ...body, expectedRevision: observedParentRevision })).statusCode).toBe(409);
            const rejoined = await observe(freshBody);
            expect(rejoined.statusCode, rejoined.body).toBe(200);
            if (lifecycle === 'outcome_uncertain') {
                const rewritten = await observe({ ...freshBody, expectedLifecycle: 'completed' });
                expect(rewritten.statusCode, rewritten.body).toBe(422);
            }
            expect(await db.workflowRunInvocation.count({ where: { runId } })).toBe(2);
            expect(await db.automationRun.findUniqueOrThrow({ where: { id: runId } })).toEqual(parentAfterAttention);
            await expect(db.workflowRunInvocation.findUniqueOrThrow({ where: { id: invocationId }, select: { lifecycle: true, contentEnvelope: true } }))
                .resolves.toEqual({ lifecycle, contentEnvelope: body.contentEnvelope });
            for (const state of ["queued", "running", "paused", "succeeded"] as const) {
                await db.automationRun.update({ where: { id: runId }, data: { state } });
                const ineligible = await observe(freshBody);
                expect(ineligible.statusCode, ineligible.body).toBe(409);
            }
            await db.automationRun.update({ where: { id: runId }, data: { state: "interrupted", workflowCustodyState: "settled" } });
            const settled = await observe(freshBody);
            expect(settled.statusCode, settled.body).toBe(409);
            await db.automationRun.update({ where: { id: runId }, data: { workflowCustodyState: "pending" } });
            const otherMachine = await db.machine.create({ data: { id: randomUUID(), accountId: seeded.accountId, metadata: "{}" } });
            await db.automationRunAssignment.updateMany({ where: { runId }, data: { machineId: otherMachine.id } });
            const wrongMachine = await observe(freshBody);
            expect(wrongMachine.statusCode, wrongMachine.body).toBe(401);
            await db.automationRunAssignment.updateMany({ where: { runId }, data: { machineId: seeded.machineId } });
            const replacementId = randomUUID();
            await db.workflowRunInvocation.create({ data: {
                id: replacementId, runId, sequence: 2n, parentRecordId: rootId, memberOrdinal: 0n, attempt: 1n, lifecycle: "needs_attention",
                contentEnvelope: progressEnvelope({ ...seeded, runId, id: replacementId, sequence: 2n, parentRecordId: rootId, memberOrdinal: 0n, attempt: 1n, previousAttemptRecordId: invocationId, logicalInvocationRecordId: invocationId }),
            } });
            const staleAttempt = await observe(freshBody);
            expect(staleAttempt.statusCode, staleAttempt.body).toBe(409);
            await expect(db.workflowRunInvocation.findUniqueOrThrow({ where: { id: invocationId }, select: { lifecycle: true, contentEnvelope: true } }))
                .resolves.toEqual({ lifecycle, contentEnvelope: body.contentEnvelope });
        } finally {
            await app.close();
        }
    });

    it("refuses recovery of an older failed attempt even when the parent revision is current", async () => {
        const seeded = await seed();
        const runId = randomUUID();
        const rootId = randomUUID();
        await admitWorkflowRun({ accountId: seeded.accountId, runId, origin: { kind: "direct" }, machineId: seeded.machineId, acceptedEnvelope: await acceptedEnvelope({ ...seeded, runId }) });
        await initializeWorkflowRunExecution({ accountId: seeded.accountId, runId, expectedRevision: 0,
            checkpointEnvelope: checkpointEnvelope(seeded.accountId, runId, rootId, 1n),
            rootInvocation: { id: rootId, contentEnvelope: progressEnvelope({ ...seeded, runId, id: rootId, sequence: 0n, parentRecordId: null, memberOrdinal: 0n }) } });
        await db.workflowRunInvocation.update({ where: { id: rootId }, data: { lifecycle: "failed" } });
        const currentId = randomUUID();
        await db.workflowRunInvocation.create({ data: {
            id: currentId, runId, sequence: 1n, parentRecordId: null, memberOrdinal: 0n, attempt: 1n, lifecycle: "cancelled",
            contentEnvelope: progressEnvelope({ ...seeded, runId, id: currentId, sequence: 1n, parentRecordId: null, memberOrdinal: 0n, attempt: 1n, previousAttemptRecordId: rootId, logicalInvocationRecordId: rootId }),
        } });
        await db.automationRun.update({ where: { id: runId }, data: { state: "interrupted" } });
        const newId = randomUUID();
        await expect(recoverWorkflowInvocations({ accountId: seeded.accountId, runId, expectedRevision: 1, recoveries: [{
            invocationId: rootId, newInvocationId: newId, newSequence: 2n,
            contentEnvelope: progressEnvelope({ ...seeded, runId, id: newId, sequence: 2n, parentRecordId: null, memberOrdinal: 0n, attempt: 1n, previousAttemptRecordId: rootId, logicalInvocationRecordId: rootId }),
        }] })).rejects.toMatchObject({ code: "ineligible_state" });
        expect(await db.workflowRunInvocation.count({ where: { runId } })).toBe(2);
        await expect(db.automationRun.findUniqueOrThrow({ where: { id: runId }, select: { state: true, revision: true } }))
            .resolves.toEqual({ state: "interrupted", revision: 1 });
    });
});
