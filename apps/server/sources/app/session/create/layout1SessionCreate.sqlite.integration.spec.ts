import { buildBackendTargetKeyV2 } from "@happier-dev/protocol/backends/targets/backendTargetRefV2";
import { registerSessionTurnMutationRoute } from "@/app/api/routes/session/registerSessionTurnMutationRoute";
import { createAccountWorkflowTriggerActions } from "@happier-dev/protocol/actions/executor/workflowTriggerAccountHost";
import { getWorkflowStarterExamplesV1 } from "@happier-dev/protocol/workflows/builtins/examples";
import { LaunchProfileV2Schema, SESSION_PRESET_BODY_VERSION } from "@happier-dev/protocol/profiles/v2/schema";
import { resolveRoleDefinitionV1 } from "@happier-dev/protocol/prompts/roles/resolveRoleSelectionV1";
import { RoleInstructionsOverrideV1Schema } from "@happier-dev/protocol/prompts/roles/rolesV1";
import { projectSessionSpawnStartV1 } from "@happier-dev/protocol/sessions/creation/projectSessionSpawnStartV1";
import { SessionInitialTriggerV1Schema } from "@happier-dev/protocol/workflows/triggers/workflowTriggerActionsV1";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import tweetnacl from "tweetnacl";
import { encodeBase64 } from "privacy-kit";
import { randomUUID, randomBytes } from "node:crypto";
import {
    sealEncryptedDataKeyEnvelopeV1,
    signAccountContentKeyBindingV1,
    openEncryptedDataKeyEnvelopeV1,
    runSessionDataKeyPreparationPass,
    SESSION_DATA_KEY_ENVELOPE_PAGE_MAX_ENTRIES_V1,
    type SessionDataKeyEnvelopeItemV1,
    type PatchSessionDataKeyEnvelopesV1,
    type SessionInitialAccessMaterializedV1,
    type SessionInitialTriggerAdmissionV1,
    AutomationTriggerIdSchema,
} from "@happier-dev/protocol";

import { sealSessionDataKeyEnvelopeItemV1 } from "@happier-dev/protocol/sessions/encryption/prepareSessionDataKeyEnvelopeItemV1";
import { db, getActivePrismaRuntime } from "@/storage/db";
import { decodeSessionStoredContent } from "@/storage/sessionMachineStoredContent";
import { inTx } from "@/storage/inTx";
import { getOrCreateServerIdentityId } from "@/app/serverIdentity/serverIdentity";
import { admitAccountPqEnrollmentInTx } from "@/app/encryption/accountContentKeyAdmission";
import { machineContentRootUpgradeInTx } from "@/app/machines/machineContentRootUpgrade";
import { createSessionMachineAccessKeyInTx } from "@/app/accessKeys/sessionMachineAccessKeyMutations";
import { enqueuePendingTemplateOnboarding } from "@/app/session/pending/pendingMessageService";
import { accessPendingRequesterBootstrap } from "@/app/session/pending/pendingRequesterBootstrap";
import {
    createAccountPqEnrollmentSigningInput,
    createAccountPqPossessionSigningInput,
} from "@happier-dev/protocol/crypto/accountPqEnrollment";
import { deriveAccountMlDsa65PublicKey, signAccountMlDsa65 } from "@happier-dev/protocol/crypto/accountMlDsa65";
import { admitAccountWritePolicy } from "@happier-dev/protocol/crypto/accountScopedCipher";
import { deriveAccountContentRootV2, deriveAccountSigningSeedV2, deriveAccountXWingSeedV1 } from "@happier-dev/protocol/crypto/keyDerivation";
import { sealSessionOwnerMetadataEnvelopeV1 } from "@happier-dev/protocol/sessions/metadata/sessionMetadataEnvelopesV1";
import { SESSION_LAUNCH_HEADER_V1 } from "@happier-dev/protocol/sessions/creation/sessionCreationCorrespondenceV1";
import { registerSessionCreateOrLoadRoute } from "@/app/api/routes/session/registerSessionCreateOrLoadRoute";
import { withAuthenticatedTestApp } from "@/app/api/testkit/sqliteFastify";
import { createXWingDraft11Recipient } from "@happier-dev/protocol/crypto/xWingDraft11";
import {
    computeAccountPqBindingDigestV1, computeAccountRecoveryHistoryDigestV1, createAccountRecoveryRotationPossessionSigningInputV1,
} from "@happier-dev/protocol/auth/accountRecoveryRotation";
import { sealAccountRecoveryHistoryV1 } from "@happier-dev/protocol/auth/recoveryHistoryV1";
import {
    computeMachineContentRootRequestIdV1,
    createMachineContentRootDirectAcknowledgementInputV1,
    signMachineContentRootRequestV1,
} from "@happier-dev/protocol/machines/identity/contentRootUpgradeV1";
import { createLightSqliteHarness, type LightSqliteHarness } from "@/testkit/lightSqliteHarness";
import { materializeWorkflowAcceptedSnapshotFixture } from "@/testkit/workflowAcceptedSnapshot";
import { createEnrolledE2eeFixtureAccount, createSignedAccountContentBinding } from "@/testkit/accountEncryption";
import { eventRouter } from "@/app/events/eventRouter";
import { publishSessionArchiveTransition } from "@/app/session/archive/publishSessionArchiveTransition";
import { createQualifiedConnectedAccountGroupDigest, createQualifiedConnectedAccountServiceDigest } from "@/app/api/routes/connect/qualifiedConnectedAccounts/identity";

import { createFreshBoundLayout1SessionInTx as createFreshBoundLayout1SessionWithAuthenticationInTx } from "./createFreshBoundLayout1Session";
import { createLegacyLayout0SessionInTx } from "./createLegacyLayout0Session";
import {
    createOrRejoinLayout1SessionByTag,
    createOrRejoinLayout1SessionByTagInTx as createOrRejoinLayout1SessionByTagWithAuthenticationInTx,
    rejoinLayout1SessionByTagInTx,
} from "./createOrRejoinLayout1SessionByTag";
import {
    prepareLayout1SessionCreate,
    type FreshBoundLayout1SessionCreateRejection,
    type PreparedLayout1SessionCreate,
} from "./prepareLayout1SessionCreate";
import type { Layout1SessionCreateOutcome } from "./layout1SessionRowWrite";
import { admitWorkflowRun } from "@/app/workflows/workflowRunService";
import { fetchAutomationAccountCurrentnessWitnessTx } from "@/app/automations/automationAccountCurrentness";
import { createDiscussion } from "@/app/discussions/mutations";
import { inviteDiscussionParticipant } from "@/app/discussions/accessService";
import { buildDiscussionMutationRequestBodyV1 } from "@happier-dev/protocol/discussions/api";
import { resolveEffectiveSessionAccess } from "@/app/session/access/sessionAccess";
import { readRetainedCommittedSessionInputMachineTarget } from "@/app/session/messages/sessionInputAdmission";
import { readSessionDataKeyEnvelopePage, applySessionDataKeyEnvelopes } from "@/app/session/encryption/sessionDataKeyEnvelopeService";
import {
    sealWorkflowAcceptedSnapshotStoredEnvelopeV1,
    serializeWorkflowStoredContentEnvelopeV1,
} from "@happier-dev/protocol/workflows";

const PLAIN_OWNER_METADATA = { t: "plain", v: { v: 1 } } as const;
const ENCRYPTED_OWNER_METADATA = {
    t: "encrypted",
    c: "oRoBAgMEBQYHCAkKCwwNDg8QERITFBUWFxh8aC0+8+YDECLScN6uQTItPyWVR7XbQA==",
} as const;
const TEST_AUTHENTICATION = {
    env: process.env,
    authority: "present_user",
    authenticationEvidence: [],
} as const;

async function createOrRejoinLayout1SessionByTagInTx(
    tx: Parameters<typeof createOrRejoinLayout1SessionByTagWithAuthenticationInTx>[0],
    prepared: Parameters<typeof createOrRejoinLayout1SessionByTagWithAuthenticationInTx>[1],
) {
    return createOrRejoinLayout1SessionByTagWithAuthenticationInTx(tx, prepared, TEST_AUTHENTICATION);
}

async function createFreshBoundLayout1SessionInTx(
    tx: Parameters<typeof createFreshBoundLayout1SessionWithAuthenticationInTx>[0],
    params: Omit<Parameters<typeof createFreshBoundLayout1SessionWithAuthenticationInTx>[1], "authentication">,
) {
    return createFreshBoundLayout1SessionWithAuthenticationInTx(tx, {
        ...params,
        authentication: TEST_AUTHENTICATION,
    });
}


describe("Layout-1 Session constructor (SQLite integration)", () => {
    let harness: LightSqliteHarness;

    beforeAll(async () => {
        harness = await createLightSqliteHarness({
            tempDirPrefix: "happier-layout1-session-create-",
            initAuth: false,
        });
    }, 120_000);

    afterAll(async () => {
        if (harness) await harness.close();
    });

    beforeEach(() => {
        vi.resetModules();
        harness.resetEnv({
            HAPPIER_FEATURE_ENCRYPTION__STORAGE_POLICY: "optional",
            HAPPIER_FEATURE_AUTH_LOGIN__KEY_CHALLENGE_ENABLED: "1",
        });
    });

    afterEach(async () => {
        vi.restoreAllMocks();
        harness.resetEnv();
        await harness.resetDbTables([
            () => db.accountChange.deleteMany(),
            () => db.automationRunAssignment.deleteMany(),
            () => db.automationRun.deleteMany(),
            () => db.automation.deleteMany(),
            () => db.accessKey.deleteMany(),
            () => db.session.deleteMany(),
            () => db.machine.deleteMany(),
            () => db.account.deleteMany(),
            () => db.homeSettings.deleteMany(),
        ]);
    });

    async function createPlainAccount(publicKey: string) {
        return db.account.create({
            data: { publicKey, encryptionMode: "plain" },
            select: { id: true },
        });
    }

    it("stores a pre-ID SELF Session envelope only for a current own Machine and preserves it when rejoined", async () => {
        const recoverySecret = new Uint8Array(32).fill(17);
        const incumbent = tweetnacl.sign.keyPair.fromSeed(recoverySecret);
        const legacyContentPublicKey = tweetnacl.box.keyPair().publicKey;
        const owner = await db.account.create({ data: {
            publicKey: Buffer.from(incumbent.publicKey).toString("hex"),
            encryptionMode: "e2ee",
            contentPublicKey: Buffer.from(legacyContentPublicKey),
            contentPublicKeySig: Buffer.from(signAccountContentKeyBindingV1({
                accountSigningSecretKey: incumbent.secretKey, contentPublicKey: legacyContentPublicKey,
            })),
        } });
        const homeId = await getOrCreateServerIdentityId();
        const enrollmentInput = await inTx(tx => admitAccountPqEnrollmentInTx(tx, owner.id, { operation: "prepare_pq_enrollment" }));
        if (enrollmentInput.status !== "ready") throw new Error("Expected Account enrollment preparation");
        const root = deriveAccountContentRootV2(recoverySecret);
        const signingSeed = deriveAccountSigningSeedV2(recoverySecret);
        const accountRecipient = await createXWingDraft11Recipient(deriveAccountXWingSeedV1(root));
        const encode = (value: Uint8Array) => Buffer.from(value).toString("base64url");
        const binding = { v: 1 as const, homeId, accountId: owner.id, ed25519Pk: enrollmentInput.ed25519Pk,
            predecessorInstallations: enrollmentInput.predecessorInstallations,
            mlDsa65Pk: encode(await deriveAccountMlDsa65PublicKey(signingSeed)), xWingDraft11Pk: encode(accountRecipient.publicKey) };
        const enrolled = await inTx(async tx => admitAccountPqEnrollmentInTx(tx, owner.id, {
            operation: "enroll_pq", mlDsa65Pk: binding.mlDsa65Pk, xWingDraft11Pk: binding.xWingDraft11Pk,
            incumbentSignature: encode(tweetnacl.sign.detached(createAccountPqEnrollmentSigningInput(binding), incumbent.secretKey)),
            possessionSignature: encode(await signAccountMlDsa65(createAccountPqPossessionSigningInput(binding), signingSeed, randomBytes)),
        }));
        expect(enrolled.status).toBe("enrolled");
        const installation = tweetnacl.sign.keyPair();
        const installationRecipient = await createXWingDraft11Recipient(tweetnacl.randomBytes(32));
        const signIn = await db.accountSignIn.create({ data: { accountId: owner.id, kind: "account" } });
        const installationId = randomUUID();
        const machine = await db.machine.create({ data: {
            id: randomUUID(), accountId: owner.id, metadata: "{}", installationId, signInId: signIn.id,
            installationPublicKey: Buffer.from(installation.publicKey),
            installationXWingPublicKey: Buffer.from(installationRecipient.publicKey),
            operationProtocolCapabilities: { sessionInputAdmission: { protocolVersions: [1, 2] } },
            operationProtocolCapabilitiesRevision: 1,
        } });
        const dataKey = new Uint8Array(32).fill(42);
        const seal = (key: Uint8Array) => sealEncryptedDataKeyEnvelopeV1({
            suite: "self", purpose: "session", dataKey: key, contentRoot: root, randomBytes: tweetnacl.randomBytes,
        });
        const { accountScopedWriteV2At } = await db.account.findUniqueOrThrow({ where: { id: owner.id },
            select: { accountScopedWriteV2At: true } });
        expect(accountScopedWriteV2At).not.toBeNull();
        const writePolicy = admitAccountWritePolicy({ mode: "e2ee", accountScopedWriteV2At: accountScopedWriteV2At?.getTime() ?? null });
        const sealOwnerMetadata = (contentRoot: Uint8Array) => sealSessionOwnerMetadataEnvelopeV1({
            material: { type: "contentRoot", contentRoot }, ownerMetadata: { v: 1 }, randomBytes, writePolicy,
        });
        const request = { accountId: owner.id, accountEncryptionMode: "e2ee" as const, tag: "pre-id-self",
            launch: { machineId: machine.id, installationId }, ownerMetadata: sealOwnerMetadata(root) };
        const birth = (key: Uint8Array) => createOrRejoinLayout1SessionByTag(prepared({
            ...request, dataEncryptionKey: encodeBase64(seal(key)),
        }), TEST_AUTHENTICATION);
        await expect(birth(dataKey)).resolves.toMatchObject({ kind: "rejected", rejection: { reason: "session-content-root-upgrade-pending" } });
        expect(await db.session.count({ where: { accountId: owner.id } })).toBe(0);

        const upgradeRequest = {
            v: 1 as const, homeId, accountId: owner.id, machineId: machine.id, installationId,
            installationEd25519Pk: encode(installation.publicKey), signInId: signIn.id, xwingPk: encode(installationRecipient.publicKey),
        };
        const acknowledgement = {
            v: 1 as const, requestId: computeMachineContentRootRequestIdV1(upgradeRequest),
            accountXWingPk: binding.xWingDraft11Pk, source: "local-recovery" as const,
        };
        const acknowledgementInput = createMachineContentRootDirectAcknowledgementInputV1(acknowledgement);
        const acknowledged = await inTx(async tx => machineContentRootUpgradeInTx(tx, {
            userId: owner.id, authTokenKind: "account", authAuthority: "present_user", authTokenEpoch: owner.tokenEpoch,
            authSignInId: signIn.id, method: "POST", headers: {},
        }, machine.id, {
            op: "acknowledge",
            request: { op: "request", request: upgradeRequest,
                installationSignature: signMachineContentRootRequestV1(upgradeRequest, installation.secretKey) },
            ack: acknowledgement,
            installationSignature: encode(tweetnacl.sign.detached(acknowledgementInput, installation.secretKey)),
            accountSignature: encode(await signAccountMlDsa65(acknowledgementInput, signingSeed, randomBytes)),
        }));
        expect(acknowledged).toEqual({ status: 200, phase: "ready" });
        // The selected Machine itself is ready, but that cannot authorize a
        // request reviewed against another installation on the same row.
        await expect(createOrRejoinLayout1SessionByTag(prepared({
            ...request, tag: "wrong-reviewed-installation", launch: { ...request.launch, installationId: randomUUID() },
            dataEncryptionKey: encodeBase64(seal(dataKey)),
        }), TEST_AUTHENTICATION)).resolves.toMatchObject({ kind: "rejected", rejection: { reason: "session-content-root-upgrade-pending" } });
        const otherRecipient = await createXWingDraft11Recipient(tweetnacl.randomBytes(32));
        await db.machine.update({ where: { id: machine.id }, data: { installationXWingPublicKey: Buffer.from(otherRecipient.publicKey) } });
        await expect(createOrRejoinLayout1SessionByTag(prepared({
            ...request, tag: "stale-installation-recipient", dataEncryptionKey: encodeBase64(seal(dataKey)),
        }), TEST_AUTHENTICATION)).resolves.toMatchObject({ kind: "rejected", rejection: { reason: "session-content-root-upgrade-pending" } });
        await db.machine.update({ where: { id: machine.id }, data: { installationXWingPublicKey: Buffer.from(installationRecipient.publicKey) } });
        expect(await db.session.count({ where: { accountId: owner.id } })).toBe(0);
        const team = await db.team.create({ data: { name: "Protected birth Team fixture" } });
        await db.teamMembership.create({ data: { accountId: owner.id, teamId: team.id, role: "owner" } });
        const initialTeamAccess = { grants: [{
            subject: { kind: "team" as const, teamId: team.id }, accessLevel: "view" as const, canApprovePermissions: false,
        }] };
        await withAuthenticatedTestApp(registerSessionCreateOrLoadRoute, async app => {
            const sharedBirth = await app.inject({
                method: "POST",
                url: "/v1/sessions",
                headers: {
                    "x-test-user-id": owner.id,
                    "x-happier-account-stored-content-protocol": "4",
                    [SESSION_LAUNCH_HEADER_V1]: JSON.stringify(request.launch),
                },
                payload: {
                    tag: "protected-team",
                    metadataLayoutVersion: 1,
                    encryptionMode: "e2ee",
                    sharedMetadata: { ciphertext: "opaque-shared-ciphertext" },
                    ownerMetadata: request.ownerMetadata,
                    initialAccess: initialTeamAccess,
                    dataEncryptionKey: encodeBase64(seal(dataKey)),
                },
            });
            expect(sharedBirth.statusCode, sharedBirth.body).toBe(200);
            expect(sharedBirth.json()).toMatchObject({ created: true });
            const sharedId: string = sharedBirth.json().session.id;
            expect(await db.sessionGrant.findFirst({ where: { sessionId: sharedId, teamId: team.id } })).toMatchObject({
                accessLevel: "view", canApprovePermissions: false,
            });
            const sharedOwnerEnvelope = await db.sessionDataKeyEnvelope.findUniqueOrThrow({ where: {
                sessionId_recipientAccountId: { sessionId: sharedId, recipientAccountId: owner.id },
            } });
            expect(openEncryptedDataKeyEnvelopeV1({ envelope: sharedOwnerEnvelope.encryptedDataKey, contentRoot: root, purpose: "session" }))
                .toEqual(dataKey);
        });
        const born = await birth(dataKey);
        expect(born.kind).toBe("created");
        if (born.kind !== "created") throw new Error("Expected a fresh Session");
        const sessionId = born.session.id;
        await expect(inTx(tx => createSessionMachineAccessKeyInTx(tx, {
            accountId: owner.id, sessionId, machineId: machine.id, data: randomUUID(),
        }))).resolves.toMatchObject({ ok: true });
        const localId = `plugin-input-v1:${encode(tweetnacl.randomBytes(32))}`;
        const predecessorBootstrap = { kind: 'installation_sealed_v1' as const, ciphertext: 'YWJj', installationId };
        await expect(enqueuePendingTemplateOnboarding({ accountId: owner.id, authentication: TEST_AUTHENTICATION, driveReach: null,
            request: { v: 1, sessionId, localId, targetMachineId: machine.id, content: { t: 'encrypted', c: 'fixture' },
                requestedAction: { v: 1, kind: 'send_now' }, requesterBootstrap: predecessorBootstrap },
        })).resolves.toMatchObject({ status: 'rejected', code: 'session_input_target_unavailable' });
        expect(await db.sessionPendingMessage.count({ where: { sessionId } })).toBe(0);
        const bootstrap = { v: 1 as const, kind: 'own_content_root_v1' as const, installationId };
        await expect(enqueuePendingTemplateOnboarding({ accountId: owner.id, authentication: TEST_AUTHENTICATION, driveReach: null,
            request: { v: 1, sessionId, localId, targetMachineId: machine.id, content: { t: 'encrypted', c: 'fixture' },
                requestedAction: { v: 1, kind: 'send_now' }, requesterBootstrap: bootstrap },
        })).resolves.toEqual({ status: 'accepted', localId });
        const list = (installedId: string) => accessPendingRequesterBootstrap({
            custodianAccountId: owner.id, machineId: machine.id, installationId: installedId,
            request: { v: 1, operation: 'list', sessionId },
        });
        await expect(list(installationId)).resolves.toEqual({ v: 1, ok: true, bootstraps: [{
            target: { homeId, accountId: owner.id, sessionId, machineId: machine.id, installationId },
            requestId: localId, requesterBootstrap: bootstrap,
        }] });
        const replacementInstallationId = randomUUID();
        await db.machine.update({ where: { id: machine.id }, data: { installationId: replacementInstallationId } });
        await expect(list(installationId)).resolves.toEqual({ v: 1, ok: false });
        await expect(list(replacementInstallationId)).resolves.toEqual({ v: 1, ok: true, bootstraps: [] });
        await expect(createOrRejoinLayout1SessionByTag(prepared({
            ...request, tag: "stale-installation", dataEncryptionKey: encodeBase64(seal(dataKey)),
        }), TEST_AUTHENTICATION)).resolves.toMatchObject({ kind: "rejected", rejection: { reason: "session-content-root-upgrade-pending" } });
        expect(await db.session.count({ where: { accountId: owner.id } })).toBe(2);
        await expect(birth(new Uint8Array(32).fill(99))).resolves.toMatchObject({ kind: "rejoined", session: { id: born.session.id } });
        const stored = await db.sessionDataKeyEnvelope.findUniqueOrThrow({ where: {
            sessionId_recipientAccountId: { sessionId: born.session.id, recipientAccountId: owner.id },
        } });
        expect(openEncryptedDataKeyEnvelopeV1({ envelope: stored.encryptedDataKey, contentRoot: root, purpose: "session" }))
            .toEqual(dataKey);

        if (enrolled.status !== "enrolled") throw new Error("Expected the outgoing Account binding");
        const rotatedSecret = new Uint8Array(32).fill(29);
        const rotatedRoot = deriveAccountContentRootV2(rotatedSecret);
        const rotatedSigningSeed = deriveAccountSigningSeedV2(rotatedSecret);
        const rotatedSigningKey = await deriveAccountMlDsa65PublicKey(rotatedSigningSeed);
        const rotatedRecipient = await createXWingDraft11Recipient(deriveAccountXWingSeedV1(rotatedRoot));
        const history = sealAccountRecoveryHistoryV1({
            scope: { homeId, accountId: owner.id, locator: incumbent.publicKey }, recoverySecret: rotatedSecret,
            legacyContentKey: tweetnacl.randomBytes(32), legacySecretboxKey: recoverySecret,
            predecessorContentRoots: [root], randomBytes: tweetnacl.randomBytes,
        });
        const rotatedBinding = {
            v: 2 as const, homeId, accountId: owner.id, ed25519Pk: binding.ed25519Pk,
            mlDsa65Pk: encode(rotatedSigningKey), xWingDraft11Pk: encode(rotatedRecipient.publicKey),
            previousBindingDigest: computeAccountPqBindingDigestV1(enrolled.enrollment),
            historyDigest: computeAccountRecoveryHistoryDigestV1(history),
            expectedPasswordRevision: null, passwordEnvelopeDigest: null,
        };
        await db.account.update({ where: { id: owner.id }, data: {
            pqSigningPublicKey: Buffer.from(rotatedSigningKey), xWingContentPublicKey: Buffer.from(rotatedRecipient.publicKey),
            pqRecoveryHistoryCapsule: Buffer.from(history), pqRecoveryRotationProofV1: {
                binding: rotatedBinding, possessionSignature: encode(await signAccountMlDsa65(
                    createAccountRecoveryRotationPossessionSigningInputV1(rotatedBinding), rotatedSigningSeed, randomBytes,
                )),
            },
        } });
        await db.machine.update({ where: { id: machine.id }, data: { installationId } });
        const rotatedBirth = () => createOrRejoinLayout1SessionByTag(prepared({
            ...request, tag: "rotated-account", ownerMetadata: sealOwnerMetadata(rotatedRoot), dataEncryptionKey: encodeBase64(sealEncryptedDataKeyEnvelopeV1({
                suite: "self", purpose: "session", dataKey, contentRoot: rotatedRoot, randomBytes: tweetnacl.randomBytes,
            })),
        }), TEST_AUTHENTICATION);
        await expect(rotatedBirth()).resolves.toMatchObject({ kind: "rejected",
            rejection: { reason: "session-content-root-upgrade-pending" } });
        // A successful rotation clears the outgoing readiness before the replacement ACK.
        await db.machine.update({ where: { id: machine.id }, data: { contentRootUpgradeV1: getActivePrismaRuntime().DbNull } });
        const rotatedAck = { ...acknowledgement, accountXWingPk: rotatedBinding.xWingDraft11Pk };
        const rotatedAckInput = createMachineContentRootDirectAcknowledgementInputV1(rotatedAck);
        await expect(inTx(async tx => machineContentRootUpgradeInTx(tx, {
            userId: owner.id, authTokenKind: "account", authAuthority: "present_user", authTokenEpoch: owner.tokenEpoch,
            authSignInId: signIn.id, method: "POST", headers: {},
        }, machine.id, {
            op: "acknowledge", request: { op: "request", request: upgradeRequest,
                installationSignature: signMachineContentRootRequestV1(upgradeRequest, installation.secretKey) },
            ack: rotatedAck, installationSignature: encode(tweetnacl.sign.detached(rotatedAckInput, installation.secretKey)),
            accountSignature: encode(await signAccountMlDsa65(rotatedAckInput, rotatedSigningSeed, randomBytes)),
        }))).resolves.toEqual({ status: 200, phase: "ready" });
        await expect(rotatedBirth()).resolves.toMatchObject({ kind: "created" });
    });

    function prepared(params: Readonly<{
        accountId: string;
        tag: string;
        preparedFinalSessionId?: string;
        agentState?: string | null;
        accountEncryptionMode?: "plain" | "e2ee";
        ownerMetadata?: import("@happier-dev/protocol/sessions/metadata/sessionMetadataSchemasV1").SessionOwnerMetadataEnvelopeV1;
        dataEncryptionKey?: string | null;
        teamCredentialBindings?: import("@happier-dev/protocol/teams").SessionTeamCredentialBindingIntentListV1;
        launch?: { machineId: string; installationId?: string };
        initialAccess?: SessionInitialAccessMaterializedV1;
        initialTriggers?: SessionInitialTriggerAdmissionV1[];
        originKind?: "none" | "session" | "execution_run" | "run_step" | "discussion";
        discussionParticipant?: { discussionId: string; participantSlotId: string };
        discussionParticipantLaunch?: import("@happier-dev/protocol/discussions/modelParticipantLaunch").DiscussionModelParticipantLaunchV1;
        originSessionId?: string;
        originRunId?: string;
        workDepth?: number;
        manager?: PreparedLayout1SessionCreate["manager"];
    }>): PreparedLayout1SessionCreate {
        const accountEncryptionMode = params.accountEncryptionMode ?? "plain";
        const result = prepareLayout1SessionCreate({
            accountId: params.accountId,
            tag: params.tag,
            ...(params.preparedFinalSessionId === undefined ? {} : { preparedFinalSessionId: params.preparedFinalSessionId }),
            metadata: accountEncryptionMode === "plain"
                ? JSON.stringify({ v: 1 })
                : "opaque-shared-ciphertext",
            ownerMetadata: params.ownerMetadata ?? (accountEncryptionMode === "plain"
                ? PLAIN_OWNER_METADATA
                : ENCRYPTED_OWNER_METADATA),
            agentState: params.agentState ?? null,
            dataEncryptionKey: params.dataEncryptionKey ?? null,
            ...(params.launch ? { launch: params.launch } : {}),
            requestedEncryptionMode: undefined,
            requestedStorageState: undefined,
            organizationPlacement: undefined,
            teamCredentialBindings: params.teamCredentialBindings,
            initialAccess: params.initialAccess,
            initialTriggers: params.initialTriggers,
            originKind: params.originKind,
            originSessionId: params.originSessionId,
            originRunId: params.originRunId,
            discussionParticipant: params.discussionParticipant,
            discussionParticipantLaunch: params.discussionParticipantLaunch,
            workDepth: params.workDepth,
            ...(params.manager ? { manager: params.manager } : {}),
            accountEncryptionMode,
            storagePolicy: "optional",
            defaultAccountMode: "e2ee",
        });
        if (!result.ok) {
            throw new Error(`unexpected preparation rejection: ${result.rejection.reason}`);
        }
        return result.prepared;
    }

    it('creates and rejoins one ordinary Discussion-owned Session after response loss and rejects a forged slot or launch', async () => {
        const owner = await createPlainAccount(`discussion-owner-${randomUUID()}`);
        const outsider = await createPlainAccount(`discussion-outsider-${randomUUID()}`);
        const machine = await db.machine.create({ data: { id: randomUUID(), accountId: owner.id, metadata: '{}' } });
        const discussion = await createDiscussion({ actorAccountId: owner.id, authentication: TEST_AUTHENTICATION,
            request: buildDiscussionMutationRequestBodyV1({ kind: 'create', creationLocalId: randomUUID(),
                titleContent: { t: 'plain', v: { v: 1, title: 'Model participant' } }, firstMessage: {
                    localId: randomUUID(), content: { t: 'plain', v: { v: 1, parts: [{ t: 'text', text: 'No model prompt yet' }] } }, mentionedAccountIds: [],
                    authoredContent: { v: 1, parts: [{ t: 'text', text: 'No model prompt yet' }] },
                } }) });
        if (!discussion.ok) throw new Error(discussion.error);
        const discussionParticipant = { discussionId: discussion.value.discussion.id, participantSlotId: randomUUID() };
        const launch = { executionTarget: { serverId: 'home', machineId: machine.id }, directory: { kind: 'path' as const, path: '/repo' },
            agentTarget: { kind: 'agent' as const, identity: { pluginId: 'happier.agent.codex', localId: 'codex' } } };
        expect(await inviteDiscussionParticipant({ actorAccountId: owner.id, authentication: TEST_AUTHENTICATION,
            discussionId: discussionParticipant.discussionId,
            request: { participant: { kind: 'model', participantSlotId: discussionParticipant.participantSlotId, launch } } })).toMatchObject({ ok: true });
        const request = { accountId: owner.id, tag: `discussion-slot-${discussionParticipant.participantSlotId}`,
            originKind: 'discussion' as const, discussionParticipant, discussionParticipantLaunch: launch, workDepth: 37 };
        expect(() => prepared({ ...request, initialTriggers: [initialTrigger(machine.id, randomUUID())] })).toThrow();
        const first = await inTx(tx => createOrRejoinLayout1SessionByTagInTx(tx, prepared(request)));
        expect(first.kind).toBe('created');
        if (first.kind !== 'created') throw new Error(first.kind);
        expect(first.session).toMatchObject({ originKind: 'discussion', originDiscussionId: discussionParticipant.discussionId,
            originDiscussionParticipantSlotId: discussionParticipant.participantSlotId, originSessionId: null, originRunId: null, workDepth: 37 });
        const retry = await inTx(tx => createOrRejoinLayout1SessionByTagInTx(tx, prepared(request)));
        expect(retry).toMatchObject({ kind: 'rejoined', session: { id: first.session.id } });
        expect(await db.session.count({ where: { accountId: owner.id } })).toBe(1);
        expect(await db.discussionParticipant.findUnique({ where: { discussionId_participantSlotId: discussionParticipant } }))
            .toMatchObject({ sessionId: first.session.id });
        for (const forged of [
            { ...request, accountId: outsider.id, tag: 'forged-owner' },
            { ...request, tag: 'second-creation-for-the-same-slot' },
            { ...request, tag: 'wrong-machine', discussionParticipantLaunch: { ...launch, executionTarget: { ...launch.executionTarget, machineId: 'other' } } },
            { ...request, tag: 'unknown-slot', discussionParticipant: { ...discussionParticipant, participantSlotId: 'unknown' } },
        ]) await expect(inTx(tx => createOrRejoinLayout1SessionByTagInTx(tx, prepared(forged))))
            .rejects.toMatchObject({ name: 'SessionCreationOriginError' });
        await expect(inTx(tx => createOrRejoinLayout1SessionByTagInTx(tx,
            prepared({ accountId: owner.id, tag: request.tag, originKind: 'none' }))))
            .rejects.toMatchObject({ name: 'SessionCreationOriginError' });
        expect(await db.session.count({ where: { accountId: { in: [owner.id, outsider.id] } } })).toBe(1);
        await db.discussion.delete({ where: { id: discussionParticipant.discussionId } });
        expect(await db.session.findUnique({ where: { id: first.session.id } })).not.toBeNull();
    });

    function initialTrigger(machineId: string, automationId: string): SessionInitialTriggerAdmissionV1 {
        return {
            automationId, name: "Prepare workspace", enabled: true,
            assignments: [{ machineId, enabled: true, priority: 0 }],
            executionRecipe: { v: 2, templateVersion: 1, triggerEvidence: null,
                workflow: { t: "plain", v: { workspace: { directory: "/repo" },
                    executionTarget: { kind: "session" }, inlineDefinition: {
                        version: 1, inputs: [],
                        defaults: { agentTarget: { kind: "agent", identity: { pluginId: "happier.agent.test", localId: "test" } } },
                        blocks: [{ kind: "step", id: "prepare", document: { text: "Prepare", references: [], attachments: [] },
                            input: [], result: { kind: "text" } }],
                    } } } },
            triggers: [{ triggerId: AutomationTriggerIdSchema.parse(`${automationId}-start`),
                trigger: { kind: "sessionLifecycle", enabled: true, events: ["sessionStarted"], policy: { kind: "everyMatch" } } }],
        };
    }

    it("attaches a shared Role and Preset Automation once at birth and runs it after a turn", async () => {
        const owner = await createPlainAccount("pk-role-preset-start");
        const machine = await db.machine.create({ data: { id: randomUUID(), accountId: owner.id, metadata: "{}" } });
        const preparedFinalSessionId = randomUUID();
        const placement = { serverId: await getOrCreateServerIdentityId(), machineId: machine.id };
        const target = { kind: "agent", identity: { pluginId: "happier.agent.codex", localId: "codex" } } as const;
        const routing = { target, key: buildBackendTargetKeyV2(target) };
        const definition = getWorkflowStarterExamplesV1().find(example => example.key === "memory-upkeep-in-session")!.definition;
        const automation = SessionInitialTriggerV1Schema.parse({
            target: { kind: "inline", definition },
            executionTarget: { kind: "session" },
            trigger: { kind: "sessionLifecycle", enabled: true, events: ["parentTurnCompleted"], policy: { kind: "everyMatch" } },
        });
        const override = RoleInstructionsOverrideV1Schema.parse({ roleId: "assistant", automations: [automation] });
        const resolvedRole = resolveRoleDefinitionV1({ roleId: "assistant", settingsOverrides: { assistant: override } });
        if (!resolvedRole.ok) throw new Error(resolvedRole.refusal.code);
        const preset = LaunchProfileV2Schema.parse({ v: SESSION_PRESET_BODY_VERSION, id: "review", name: "Review",
            automations: [automation], createdAt: 1, updatedAt: 1 });
        const input: Parameters<typeof projectSessionSpawnStartV1>[0] = { agentTarget: target, executionTarget: placement,
            directory: { kind: "managed" }, profileId: preset.id };
        const projected = projectSessionSpawnStartV1(input, { documents: { role: resolvedRole.selection, preset },
            managed: {}, routingFor: () => routing });
        if (!projected.ok) throw new Error(projected.refusal.code);
        const rejectEarlyWrite = async (): Promise<never> => { throw new Error("Initial Automations must be committed with Session birth"); };
        const workflows = createAccountWorkflowTriggerActions({
            resolveEncryption: async () => ({ kind: "available", witness: { mode: "plain", version: 1, contentKeyFingerprint: null } }),
            randomBytes: length => new Uint8Array(length).fill(3), newId: randomUUID,
            resolveWorkflow: rejectEarlyWrite,
            automations: { list: rejectEarlyWrite, listDetails: rejectEarlyWrite, get: rejectEarlyWrite, create: rejectEarlyWrite,
                reconcile: rejectEarlyWrite, delete: rejectEarlyWrite },
        });
        const initialTriggers = await workflows.prepareSessionInitialTriggers({
            preparedFinalSessionId, project: { machineId: machine.id, directory: "/repo" },
            initialTriggers: projected.input.initialTriggers ?? [],
            caller: { surface: "cli", authority: "present_user", actionCaller: { kind: "host" },
                serverId: placement.serverId, serverIdentityId: placement.serverId },
        });
        await withAuthenticatedTestApp(app => {
            registerSessionCreateOrLoadRoute(app);
            registerSessionTurnMutationRoute(app);
        }, async app => {
            const response = await app.inject({
                method: "POST",
                url: "/v1/sessions",
                headers: { "x-test-user-id": owner.id, "x-happier-account-stored-content-protocol": "4" },
                payload: { tag: "preset-role-trigger", metadataLayoutVersion: 1, encryptionMode: "plain",
                    sharedMetadata: { ciphertext: JSON.stringify({ v: 1 }) }, ownerMetadata: PLAIN_OWNER_METADATA, initialTriggers,
                    preparedFinalSessionId, dataEncryptionKey: null },
            });
            expect(response.statusCode, response.body).toBe(200);
            expect(response.json()).toMatchObject({ created: true, session: { id: preparedFinalSessionId } });
            const rows = await db.automation.findMany({ where: { accountId: owner.id, scopeSessionId: preparedFinalSessionId } });
            expect(rows).toHaveLength(1);
            const automationId = rows[0]!.id;
            const runs = () => db.automationRun.findMany({ where: { automationId } });
            expect(await runs()).toEqual([]);

            const turnId = randomUUID();
            const observedAt = Date.now();
            const writeTurn = async (action: "begin" | "complete") => {
                const result = await app.inject({ method: "POST", url: `/v1/sessions/${preparedFinalSessionId}/turns/mutations`,
                    headers: { "x-test-user-id": owner.id },
                    payload: { v: 1, sessionId: preparedFinalSessionId, turnId, mutationId: randomUUID(), action,
                        observedAt: observedAt + (action === "complete" ? 1 : 0) } });
                expect(result.statusCode, result.body).toBe(200);
                expect(result.json()).toMatchObject({ success: true, applied: true });
            };
            await writeTurn("begin");
            expect(await runs()).toEqual([]);
            await writeTurn("complete");
            expect(await runs()).toEqual([expect.objectContaining({ state: "queued", causeSourceTurnId: turnId,
                causeSessionLifecycleEvent: "parentTurnCompleted", causeSourceSessionId: preparedFinalSessionId })]);
        });
    });

    it("admits initial Session-start triggers and their occurrence atomically, without refiring on rejoin", async () => {
        const owner = await createPlainAccount("pk-initial-triggers");
        const machine = await db.machine.create({ data: { id: randomUUID(), accountId: owner.id, metadata: "{}" } });
        const admission = initialTrigger(machine.id, "prepare-on-birth");
        admission.triggers.push({ triggerId: AutomationTriggerIdSchema.parse("prepare-on-schedule"),
            trigger: { kind: "schedule", enabled: true,
                schedule: { kind: "interval", everyMs: 60_000, scheduleExpr: null, timezone: null } } });
        const preparedFinalSessionId = randomUUID();
        const request = prepared({ accountId: owner.id, tag: "initial-triggers", preparedFinalSessionId,
            initialTriggers: [admission] });
        const created = await inTx((tx) => createOrRejoinLayout1SessionByTagInTx(tx, request));
        if (created.kind !== "created") throw new Error("Session was not created");
        expect(created.session.id).toBe(preparedFinalSessionId);
        expect(await db.automation.findUnique({ where: { id: "prepare-on-birth" } }))
            .toMatchObject({ scopeSessionId: created.session.id, accountId: owner.id });
        expect(await db.automationRun.findMany({ where: { automationId: "prepare-on-birth" } }))
            .toEqual([expect.objectContaining({ causeSourceSessionId: created.session.id,
                causeSessionLifecycleEvent: "sessionStarted", causeTriggerKind: "sessionLifecycle", state: "queued" })]);
        expect(await db.automationTrigger.findUniqueOrThrow({ where: { id: "prepare-on-schedule" } }))
            .toMatchObject({ kind: "schedule", nextRunAt: expect.any(Date) });
        const rejoinRequest = {
            ...request, preparedFinalSessionId: randomUUID(),
            initialTriggers: [initialTrigger(machine.id, "should-not-attach-on-rejoin")],
        };
        const rejoined = await inTx((tx) => createOrRejoinLayout1SessionByTagInTx(tx, rejoinRequest));
        expect(rejoined.kind).toBe("rejoined");
        if (rejoined.kind !== "rejoined") throw new Error("Session was not rejoined");
        expect(rejoined.session.id).toBe(preparedFinalSessionId);
        expect(await db.automation.count({ where: { accountId: owner.id } })).toBe(1);
        expect(await db.automationRun.count({ where: { accountId: owner.id } })).toBe(1);
    });

    it("commits an admitted Home placement at ordinary birth and retains it on a same-Home retry", async () => {
        const owner = await createPlainAccount(`pk-home-cloud-birth-${randomUUID()}`);
        const homeId = randomUUID();
        const birth = { ...prepared({ accountId: owner.id, tag: "home-cloud-birth" }), hostedCloudHomeId: homeId };

        const created = await createOrRejoinLayout1SessionByTag(birth, TEST_AUTHENTICATION);
        if (created.kind !== "created") throw new Error("Session was not created");
        const placement = { kind: "home", homeId, accountId: owner.id, sessionId: created.session.id };
        const readRetainedPlacement = async () => readRetainedCommittedSessionInputMachineTarget(
            await db.session.findUniqueOrThrow({ where: { id: created.session.id } }),
        );
        expect(await readRetainedPlacement()).toEqual(placement);

        const retry = await createOrRejoinLayout1SessionByTag(birth, TEST_AUTHENTICATION);
        expect(retry).toMatchObject({ kind: "rejoined", session: { id: created.session.id } });
        const differentHome = await createOrRejoinLayout1SessionByTag(
            { ...birth, hostedCloudHomeId: randomUUID() }, TEST_AUTHENTICATION,
        );
        expect(differentHome).toMatchObject({ kind: "rejected" });
        expect(await readRetainedPlacement()).toEqual(placement);
        expect(await db.session.count({ where: { accountId: owner.id } })).toBe(1);
    });

    it("refuses Home birth if the Account becomes E2EE before the row can be written", async () => {
        const owner = await createPlainAccount(`pk-home-cloud-birth-mode-${randomUUID()}`);
        const birth = {
            ...prepared({ accountId: owner.id, tag: "home-cloud-birth" }),
            hostedCloudHomeId: randomUUID(),
        };
        await db.account.update({ where: { id: owner.id }, data: { encryptionMode: "e2ee" } });

        const result = await createOrRejoinLayout1SessionByTag(birth, TEST_AUTHENTICATION);
        expect(result).toEqual({ kind: "rejected", rejection: { reason: "encryption_material_unavailable" } });
        expect(await db.session.count({ where: { accountId: owner.id } })).toBe(0);
    });

    it("refuses a prepared final identity held by another tag or Account without rejoining or rewriting it", async () => {
        const owner = await createPlainAccount(`prepared-identity-owner-${randomUUID()}`);
        const other = await createPlainAccount(`prepared-identity-other-${randomUUID()}`);
        const created = await createOrRejoinLayout1SessionByTag(prepared({ accountId: owner.id,
            tag: "identity-holder" }), TEST_AUTHENTICATION);
        if (created.kind !== "created") throw new Error("Session was not created");
        for (const accountId of [owner.id, other.id]) {
            const result = await createOrRejoinLayout1SessionByTag(prepared({ accountId,
                tag: "different-tag", preparedFinalSessionId: created.session.id }), TEST_AUTHENTICATION);
            expect(result).toEqual({ kind: "rejected", rejection: { reason: "invalid-params" } });
        }
        expect(await db.session.count({ where: { accountId: { in: [owner.id, other.id] } } })).toBe(1);
        expect(await db.session.findUniqueOrThrow({ where: { id: created.session.id } }))
            .toMatchObject({ accountId: owner.id, tag: "identity-holder" });
    });

    it.each(["unavailable assignment", "duplicate trigger identity"] as const)(
        "rolls back a reserved Session and every initial trigger if a later trigger is refused: %s", async (refusal) => {
        const owner = await createPlainAccount("pk-initial-triggers-rollback");
        const machine = await db.machine.create({ data: { id: randomUUID(), accountId: owner.id, metadata: "{}" } });
        const later = initialTrigger(refusal === "unavailable assignment" ? "missing-machine" : machine.id, "later-invalid");
        if (refusal === "duplicate trigger identity") later.triggers.push(later.triggers[0]);
        await expect(inTx((tx) => createFreshBoundLayout1SessionInTx(tx, {
            sessionId: "initial-triggers-rollback", prepared: prepared({ accountId: owner.id, tag: "initial-triggers-rollback",
                initialTriggers: [initialTrigger(machine.id, "first-valid"), later],
            }),
        }))).rejects.toMatchObject({ name: "SessionInitialTriggerAdmissionError" });
        expect(await db.session.count({ where: { accountId: owner.id } })).toBe(0);
        expect(await db.automation.count({ where: { accountId: owner.id } })).toBe(0);
        expect(await db.automationRun.count({ where: { accountId: owner.id } })).toBe(0);
    });

    it("refuses an initial PR trigger without a Channel binding and rolls back the Session", async () => {
        const owner = await createPlainAccount("pk-initial-pr-trigger");
        const machine = await db.machine.create({ data: { id: randomUUID(), accountId: owner.id, metadata: "{}" } });
        const admission = initialTrigger(machine.id, "initial-pr-trigger");
        admission.triggers = [{ triggerId: AutomationTriggerIdSchema.parse("initial-pr-comment"),
            trigger: { kind: "prComment", enabled: true, pullRequest: { repository: "owner/repo", number: 42 } } }];
        await expect(inTx((tx) => createOrRejoinLayout1SessionByTagInTx(tx,
            prepared({ accountId: owner.id, tag: "initial-pr-trigger", initialTriggers: [admission] }))))
            .rejects.toMatchObject({ name: "SessionInitialTriggerAdmissionError", code: "target_unavailable" });
        expect(await db.session.count({ where: { accountId: owner.id } })).toBe(0);
        expect(await db.automation.count({ where: { accountId: owner.id } })).toBe(0);
    });

    it("refuses initial triggers when the canonical Automation dependency is disabled", async () => {
        harness.resetEnv({ HAPPIER_FEATURE_AUTOMATIONS__ENABLED: "0" });
        const owner = await createPlainAccount("pk-initial-trigger-gate");
        const machine = await db.machine.create({ data: { id: randomUUID(), accountId: owner.id, metadata: "{}" } });
        await expect(inTx((tx) => createOrRejoinLayout1SessionByTagInTx(tx,
            prepared({ accountId: owner.id, tag: "initial-trigger-gate",
                initialTriggers: [initialTrigger(machine.id, "gated-trigger")] }))))
            .rejects.toMatchObject({ name: "SessionInitialTriggerAdmissionError", code: "feature_disabled" });
        expect(await db.session.count({ where: { accountId: owner.id } })).toBe(0);
        expect(await db.automation.count({ where: { accountId: owner.id } })).toBe(0);
    });

    it("atomically attaches ordinary and reserved-identity children without reattaching a rejoin", async () => {
        const owner = await createPlainAccount("pk-reports-to-create");
        const lead = await inTx((tx) => createOrRejoinLayout1SessionByTagInTx(tx,
            prepared({ accountId: owner.id, tag: "reports-to-lead" })));
        if (lead.kind !== "created") throw new Error("Lead fixture was not created");
        const ordinary = await inTx((tx) => createOrRejoinLayout1SessionByTagInTx(tx,
            prepared({ accountId: owner.id, tag: "reports-to-child", manager: { sessionId: lead.session.id } })));
        if (ordinary.kind !== "created") throw new Error("Child was not created");
        const edge = await db.sessionFollowEdge.findUniqueOrThrow({ where: { managerSourceSessionId: ordinary.session.id } });
        expect(edge).toMatchObject({ relation: 'manager', destinationSessionId: lead.session.id });
        const quiet = await inTx((tx) => createOrRejoinLayout1SessionByTagInTx(tx,
            prepared({ accountId: owner.id, tag: "reports-to-quiet", manager: { sessionId: lead.session.id, policy: { preset: "quiet" } } })));
        if (quiet.kind !== "created") throw new Error("Quiet child was not created");
        const quietEdge = await db.sessionFollowEdge.findUniqueOrThrow({ where: { managerSourceSessionId: quiet.session.id } });
        // A request that names no level keeps the Account's level for leads.
        expect([edge, quietEdge].map(link => JSON.parse(link.policyJson))).toEqual([{ preset: "important" }, { preset: "quiet" }]);
        // The constructor's publication/result must describe the committed row.
        expect((await db.session.findUniqueOrThrow({ where: { id: ordinary.session.id } })).updatedAt)
            .toEqual(ordinary.session.updatedAt);
        const reserved = await inTx((tx) => createFreshBoundLayout1SessionInTx(tx, {
            sessionId: "reports-to-reserved-child",
            prepared: prepared({ accountId: owner.id, tag: "reports-to-reserved", manager: { sessionId: lead.session.id } }),
        }));
        expect(reserved.kind).toBe("created");
        if (reserved.kind === "created") {
            expect((await db.session.findUniqueOrThrow({ where: { id: reserved.session.id } })).updatedAt)
                .toEqual(reserved.session.updatedAt);
        }
        expect(await db.sessionFollowEdge.findUnique({ where: { managerSourceSessionId: "reports-to-reserved-child" } }))
            .toMatchObject({ relation: 'manager', destinationSessionId: lead.session.id });
        const rejoined = await inTx((tx) => createOrRejoinLayout1SessionByTagInTx(tx,
            prepared({ accountId: owner.id, tag: "reports-to-child", manager: { sessionId: "absent-lead" } })));
        expect(rejoined.kind).toBe("rejoined");
        expect(await db.sessionFollowEdge.findUniqueOrThrow({ where: { managerSourceSessionId: ordinary.session.id } })).toEqual(edge);
        expect(await db.homeSettings.count()).toBe(0);
    });

    it("rolls back Session creation when the requested manager is unreadable", async () => {
        const owner = await createPlainAccount("pk-reports-to-create-denied");
        await expect(inTx((tx) => createOrRejoinLayout1SessionByTagInTx(tx,
            prepared({ accountId: owner.id, tag: "reports-to-denied", manager: { sessionId: "absent-lead" } }))))
            .rejects.toMatchObject({ name: "SessionCreationManagerError" });
        expect(await db.session.count({ where: { accountId: owner.id } })).toBe(0);
        expect(await db.sessionFollowEdge.count({ where: { relation: 'manager' } })).toBe(0);
    });

    it("starts without the lead when people read the lead who cannot read the new Session", async () => {
        const owner = await createPlainAccount("pk-shared-lead-owner");
        const guest = await createPlainAccount("pk-shared-lead-guest");
        const lead = await inTx((tx) => createOrRejoinLayout1SessionByTagInTx(tx,
            prepared({ accountId: owner.id, tag: "shared-lead" })));
        if (lead.kind !== "created") throw new Error("Lead fixture was not created");
        await db.sessionGrant.create({ data: { principalKind: "account", sessionId: lead.session.id,
            createdByAccountId: owner.id, accountId: guest.id, accessLevel: "edit" } });
        for (const starter of [owner, guest]) {
            const tag = `under-shared-lead-${starter.id}`;
            const child = await inTx((tx) => createOrRejoinLayout1SessionByTagInTx(tx, prepared({
                accountId: starter.id, tag, originKind: "session", originSessionId: lead.session.id,
                workDepth: 1, manager: { sessionId: lead.session.id },
            })));
            if (child.kind !== "created") throw new Error(`Child was not created: ${child.kind}`);
            expect(child.session).toMatchObject({ accountId: starter.id, originSessionId: lead.session.id, workDepth: 1 });
            expect(await db.sessionGrant.count({ where: { sessionId: child.session.id } })).toBe(0);
            const rejoined = await inTx((tx) => createOrRejoinLayout1SessionByTagInTx(tx, prepared({
                accountId: starter.id, tag, manager: { sessionId: lead.session.id },
            })));
            expect(rejoined).toMatchObject({ kind: "rejoined", session: { id: child.session.id } });
        }
        expect(await db.sessionFollowEdge.count({ where: { relation: "manager" } })).toBe(0);
    });

    it("refuses a lead the creator may read but not write to", async () => {
        const owner = await createPlainAccount("pk-view-lead-owner");
        const viewer = await createPlainAccount("pk-view-lead-viewer");
        const lead = await inTx((tx) => createOrRejoinLayout1SessionByTagInTx(tx,
            prepared({ accountId: owner.id, tag: "view-lead" })));
        if (lead.kind !== "created") throw new Error("Lead fixture was not created");
        await db.sessionGrant.create({ data: { principalKind: "account", sessionId: lead.session.id,
            createdByAccountId: owner.id, accountId: viewer.id, accessLevel: "view" } });
        await expect(inTx((tx) => createOrRejoinLayout1SessionByTagInTx(tx,
            prepared({ accountId: viewer.id, tag: "under-view-lead", manager: { sessionId: lead.session.id } }))))
            .rejects.toMatchObject({ name: "SessionCreationManagerError", result: { error: "manager_forbidden", reason: "input" } });
        expect(await db.session.count({ where: { accountId: viewer.id } })).toBe(0);
    });

    it("persists host-stamped origin and depth and keeps the first values on rejoin", async () => {
        const owner = await createPlainAccount("pk-origin-rejoin");
        const origin = await inTx((tx) => createOrRejoinLayout1SessionByTagInTx(tx,
            prepared({ accountId: owner.id, tag: "origin-parent" })));
        if (origin.kind !== "created") throw new Error("Origin fixture was not created");
        const created = await inTx((tx) => createOrRejoinLayout1SessionByTagInTx(tx,
            prepared({ accountId: owner.id, tag: "origin-child", originKind: "execution_run",
                originSessionId: origin.session.id, workDepth: 37 })));
        if (created.kind !== "created") throw new Error("Child was not created");
        const firstFacts = { originKind: "execution_run", originSessionId: origin.session.id,
            originRunId: null, workDepth: 37 };
        expect(created.session).toMatchObject(firstFacts);
        const rejoined = await inTx((tx) => createOrRejoinLayout1SessionByTagInTx(tx,
            prepared({ accountId: owner.id, tag: "origin-child", originKind: "none", workDepth: 0 })));
        expect(rejoined.kind).toBe("rejoined");
        if (rejoined.kind === "rejoined") expect(rejoined.session).toMatchObject(firstFacts);
        expect(await db.session.findUniqueOrThrow({ where: { id: created.session.id } })).toMatchObject(firstFacts);
    });

    it("refuses an unreadable origin without inserting a child", async () => {
        const owner = await createPlainAccount("pk-origin-owner");
        const other = await createPlainAccount("pk-origin-other");
        const origin = await inTx((tx) => createOrRejoinLayout1SessionByTagInTx(tx,
            prepared({ accountId: other.id, tag: "private-origin" })));
        if (origin.kind !== "created") throw new Error("Origin fixture was not created");
        await expect(inTx((tx) => createOrRejoinLayout1SessionByTagInTx(tx,
            prepared({ accountId: owner.id, tag: "forbidden-child", originKind: "session",
                originSessionId: origin.session.id, workDepth: 5 })))).rejects.toMatchObject({ name: "SessionCreationOriginError" });
        await expect(db.session.count({ where: { accountId: owner.id } })).resolves.toBe(0);
    });

    it("refuses non-workflow Runs even when the creator owns the Automation row", async () => {
        const owner = await createPlainAccount("pk-workflow-origin-owner");
        const now = new Date();
        const automation = await db.automation.create({ data: { accountId: owner.id, name: "Ordinary automation", templateCiphertext: "{}" } });
        const ordinary = await db.automationRun.create({ data: {
            accountId: owner.id, linkedAccountId: owner.id, automationId: automation.id, state: "succeeded",
            causeKind: "manual", causeOccurredAt: now, scheduledAt: now, dueAt: now,
        } });
        for (const runId of [ordinary.id, "missing-workflow-run"]) {
            await expect(inTx((tx) => createOrRejoinLayout1SessionByTagInTx(tx,
                prepared({ accountId: owner.id, tag: `refused-${runId}`, originKind: "run_step",
                    originRunId: runId, workDepth: 31 })))).rejects.toMatchObject({ name: "SessionCreationOriginError" });
        }
        expect(await db.session.count({ where: { accountId: owner.id } })).toBe(0);
    });

    it("accepts an admitted Workflow origin only for its owning Account", async () => {
        const owner = await createPlainAccount("pk-admitted-workflow-owner");
        const other = await createPlainAccount("pk-admitted-workflow-other");
        const machine = await db.machine.create({ data: { id: randomUUID(), accountId: owner.id, metadata: "{}" } });
        const runId = randomUUID();
        const accountCurrentness = await inTx((tx) => fetchAutomationAccountCurrentnessWitnessTx(tx, owner.id));
        if (!accountCurrentness) throw new Error("Plain Account currentness unavailable");
        const acceptedEnvelope = serializeWorkflowStoredContentEnvelopeV1(sealWorkflowAcceptedSnapshotStoredEnvelopeV1({
            mode: "plain",
            binding: { v: 1, purpose: "accepted_snapshot", accountId: owner.id, runId },
            acceptedSnapshot: await materializeWorkflowAcceptedSnapshotFixture({
                definition: { version: 1, inputs: [],
                    defaults: { agentTarget: { kind: "agent", identity: { pluginId: "happier.agent.test", localId: "test" } } },
                    blocks: [{ kind: "step", id: "step", document: { text: "Work", references: [], attachments: [] }, input: [], result: { kind: "text" } }] },
                context: { source: { kind: "inline" }, inputs: {},
                machineId: machine.id, executionTarget: { kind: "session" },
                workspaceTarget: { project: { machineId: machine.id, directory: "/repo", checkoutRootPath: "/repo" } },
                origin: { kind: "direct" },
                authorization: { principal: { kind: "host" } } },
            }),
        }));
        await admitWorkflowRun({ accountId: owner.id, runId, machineId: machine.id,
            origin: { kind: "direct" }, acceptedEnvelope, accountCurrentness });
        await db.automationRun.update({
            where: { id: runId },
            data: { state: "running", claimedByMachineId: machine.id, attempt: 1, workflowCustodyState: "pending" },
        });
        const child = await inTx((tx) => createOrRejoinLayout1SessionByTagInTx(tx,
            prepared({ accountId: owner.id, tag: "workflow-child", originKind: "run_step", originRunId: runId, workDepth: 31 })));
        if (child.kind !== "created") throw new Error("Workflow child was not created");
        expect(child.session).toMatchObject({ originKind: "run_step", originRunId: runId, workDepth: 31 });
        expect(await db.automationRun.findUniqueOrThrow({ where: { id: runId }, select: { producedSessionId: true } }))
            .toMatchObject({ producedSessionId: child.session.id });
        await expect(inTx((tx) => createOrRejoinLayout1SessionByTagInTx(tx,
            prepared({ accountId: other.id, tag: "foreign-workflow-child", originKind: "run_step", originRunId: runId, workDepth: 31 }))))
            .rejects.toMatchObject({ name: "SessionCreationOriginError" });
        expect(await db.session.count({ where: { accountId: other.id } })).toBe(0);
    });

    it("creates one canonical Layout-1 row and rejoins the same tag without rewriting its content", async () => {
        const owner = await createPlainAccount("pk-constructor-rejoin");

        const created = await inTx(async (tx) => createOrRejoinLayout1SessionByTagInTx(
            tx,
            prepared({ accountId: owner.id, tag: "shared-tag" }),
        ));
        expect(created.kind).toBe("created");
        if (created.kind !== "created") return;
        expect(created.session).toMatchObject({
            accountId: owner.id,
            tag: "shared-tag",
            encryptionMode: "plain",
            metadataLayoutVersion: 1,
        });
        await expect(db.sessionDataKeyEnvelope.count({ where: { sessionId: created.session.id } })).resolves.toBe(0);
        expect(created.session.lastActiveAt.getTime())
            .toBe(created.session.createdAt.getTime());
        const creationChange = await db.accountChange.findUnique({
            where: { accountId_kind_entityId: { accountId: owner.id, kind: "session", entityId: created.session.id } },
        });
        expect(creationChange).toMatchObject({ sessionId: created.session.id, hint: { transcriptSeq: 0 } });

        const rejoined = await inTx(async (tx) => createOrRejoinLayout1SessionByTagInTx(
            tx,
            prepared({
                accountId: owner.id,
                tag: "shared-tag",
                agentState: JSON.stringify({ rewritten: true }),
            }),
        ));
        expect(rejoined.kind).toBe("rejoined");
        if (rejoined.kind !== "rejoined") return;
        expect(rejoined.session.id).toBe(created.session.id);
        expect(rejoined.session.agentState).toBeNull();
        if (!rejoined.session.meaningfulActivityAt || !created.session.meaningfulActivityAt) {
            throw new Error("Created and rejoined Sessions must have meaningful activity timestamps");
        }
        expect(rejoined.session.meaningfulActivityAt.getTime())
            .toBeGreaterThanOrEqual(created.session.meaningfulActivityAt.getTime());
        await expect(db.session.count({ where: { accountId: owner.id } })).resolves.toBe(1);
        const rejoinChange = await db.accountChange.findUniqueOrThrow({
            where: { accountId_kind_entityId: { accountId: owner.id, kind: "session", entityId: created.session.id } },
        });
        expect(rejoinChange.cursor).toBeGreaterThan(creationChange!.cursor);
    });

    it.each(["plain", "e2ee"] as const)("creates %s Team-view Sessions that teammates can open without permission approval and keeps non-Team Sessions private", async (mode) => {
        const ownerContent = tweetnacl.box.keyPair();
        const makeAccount = (content: typeof ownerContent) => {
            const binding = createSignedAccountContentBinding(content.publicKey);
            return db.account.create({ data: { publicKey: binding.publicKey, encryptionMode: mode,
                ...(mode === "e2ee" ? { contentPublicKey: Buffer.from(binding.contentPublicKey), contentPublicKeySig: Buffer.from(binding.contentPublicKeySig) } : {}) } });
        };
        const owner = await makeAccount(ownerContent);
        const enrolled = mode === "e2ee" ? await createEnrolledE2eeFixtureAccount() : null;
        const recipient = enrolled ?? await makeAccount(tweetnacl.box.keyPair());
        const team = await db.team.create({ data: { name: "Initial access rejoin" } });
        await db.teamMembership.createMany({ data: [
            { teamId: team.id, accountId: owner.id, role: "owner" },
            { teamId: team.id, accountId: recipient.id, role: "member" },
        ] });
        const dataKey = tweetnacl.randomBytes(32);
        const encryptionFields = { accountEncryptionMode: mode, dataEncryptionKey: mode === "e2ee"
            ? encodeBase64(new Uint8Array(sealEncryptedDataKeyEnvelopeV1({ purpose: 'session', suite: 'legacy', dataKey, recipientPublicKey: ownerContent.publicKey, randomBytes: tweetnacl.randomBytes })))
            : null };
        const created = await inTx((tx) => createOrRejoinLayout1SessionByTagInTx(tx, prepared({
            ...encryptionFields,
            accountId: owner.id,
            tag: "access-rejoin",
            initialAccess: { grants: [{
                subject: { kind: "team", teamId: team.id },
                accessLevel: "view",
                canApprovePermissions: false,
            }] },
        })));
        expect(created.kind).toBe("created");
        if (created.kind !== "created") return;
        expect(created.session.primaryTeamId).toBeNull();
        const access = await inTx(tx => resolveEffectiveSessionAccess(tx, { accountId: recipient.id, sessionId: created.session.id, authentication: TEST_AUTHENTICATION }));
        expect(access).toMatchObject({ level: "view", capabilities: { readTranscript: true, approveRuntimePermissions: false } });
        if (mode === "e2ee") {
            const homeId = await getOrCreateServerIdentityId();
            const result = await runSessionDataKeyPreparationPass<SessionDataKeyEnvelopeItemV1, PatchSessionDataKeyEnvelopesV1['entries'][number]>({
                fetchPage: async cursor => {
                    const result = await readSessionDataKeyEnvelopePage({ actorAccountId: owner.id, sessionId: created.session.id, authentication: TEST_AUTHENTICATION,
                        query: { state: "action_required", limit: SESSION_DATA_KEY_ENVELOPE_PAGE_MAX_ENTRIES_V1, ...(cursor ? { cursor } : {}) } });
                    if (!result.ok || result.page.status !== "required") throw new Error("Expected E2EE audience");
                    return result.page;
                },
                itemKey: item => item.recipientAccountId,
                prepareEntries: async items => {
                    const entries: Array<PatchSessionDataKeyEnvelopesV1['entries'][number]> = [];
                    const failedItemKeys: string[] = [];
                    for (const item of items) {
                        const result = await sealSessionDataKeyEnvelopeItemV1({ item, actor: null, sessionDataKey: dataKey, homeId, randomBytes: tweetnacl.randomBytes });
                        if (result.kind === "prepared") entries.push(result.entry);
                        else failedItemKeys.push(item.recipientAccountId);
                    }
                    return { entries, failedItemKeys };
                },
                commitEntries: async entries => {
                    const result = await applySessionDataKeyEnvelopes({ actorAccountId: owner.id, sessionId: created.session.id, authentication: TEST_AUTHENTICATION, entries });
                    if (!result.ok) throw new Error(result.error);
                    return result.appliedCount;
                },
                isScopeCurrent: () => true,
            });
            expect(result).toMatchObject({ status: "complete", preparedCount: 1 });
            const envelope = await db.sessionDataKeyEnvelope.findUniqueOrThrow({ where: { sessionId_recipientAccountId: { sessionId: created.session.id, recipientAccountId: recipient.id } } });
            expect(await enrolled?.openDataKey(new Uint8Array(envelope.encryptedDataKey), "session")).toEqual(dataKey);
        }
        const privateSession = await inTx(tx => createOrRejoinLayout1SessionByTagInTx(tx, prepared({ ...encryptionFields, accountId: owner.id, tag: "private-non-team" })));
        if (privateSession.kind !== "created") throw new Error("Private Session fixture failed");
        expect(await inTx(tx => resolveEffectiveSessionAccess(tx, { accountId: recipient.id, sessionId: privateSession.session.id, authentication: TEST_AUTHENTICATION }))).toBeNull();
        const stored = await db.sessionGrant.findUniqueOrThrow({
            where: { principalKind: 'team', sessionId_teamId: { sessionId: created.session.id, teamId: team.id } },
        });

        const rejoined = await inTx((tx) => createOrRejoinLayout1SessionByTagInTx(tx, prepared({
            ...encryptionFields,
            accountId: owner.id,
            tag: "access-rejoin",
            initialAccess: { grants: [{
                subject: { kind: "team", teamId: team.id },
                accessLevel: "admin",
                canApprovePermissions: true,
            }] },
        })));

        expect(rejoined.kind).toBe("rejoined");
        await expect(db.sessionGrant.findMany({ where: { principalKind: 'team', sessionId: created.session.id } }))
            .resolves.toEqual([stored]);
    });

    it("rolls back the fresh Session when the credential-resource feature is disabled", async () => {
        harness.resetEnv({
            HAPPIER_FEATURE_ENCRYPTION__STORAGE_POLICY: "optional",
            HAPPIER_FEATURE_AUTH_LOGIN__KEY_CHALLENGE_ENABLED: "1",
            HAPPIER_FEATURE_TEAMS_CREDENTIAL_RESOURCES__ENABLED: "0",
        });
        const owner = await createPlainAccount("pk-constructor-binding");
        const team = await db.team.create({ data: { name: "Binding team" } });
        const resourceId = "session-binding-resource";
        await db.teamCredentialResource.create({
            data: {
                id: resourceId,
                teamId: team.id,
                custodianAccountId: owner.id,
                displayName: "Shared provider",
                disclosureCeiling: "brokered_only",
                sessionUsePolicy: "personal_allowed",
                sourceBindingJson: JSON.stringify({ v: 1, kind: "connected_pool" }),
            },
        });

        await expect(inTx(async (tx) => createOrRejoinLayout1SessionByTagInTx(
            tx,
            prepared({
                accountId: owner.id,
                tag: "binding-session",
                teamCredentialBindings: [{
                    v: 1,
                    slot: { kind: "provider_model" },
                    resourceId,
                    expectedResourceRevision: 0,
                    deliveryMode: "brokered",
                }],
            }),
        ))).rejects.toMatchObject({ reason: "feature_disabled" });
        await expect(db.session.count({ where: { accountId: owner.id } })).resolves.toBe(0);

    });

    it("rejects a mismatched Team route and commits an exact current Team credential binding with the fresh Session row", async () => {
        harness.resetEnv({
            HAPPIER_FEATURE_ENCRYPTION__STORAGE_POLICY: "optional",
            HAPPIER_FEATURE_TEAMS_CREDENTIAL_RESOURCES__ENABLED: "1",
        });
        const owner = await createPlainAccount("pk-constructor-binding-valid");
        const team = await db.team.create({ data: { name: "Binding team valid" } });
        await db.teamMembership.create({ data: { teamId: team.id, accountId: owner.id, role: "owner" } });
        const service = { pluginId: "example.session-binding", localId: "source" };
        const groupId = "source-pool";
        const pool = await db.connectedServiceAuthGroup.create({ data: {
            accountId: owner.id, groupId, servicePluginId: service.pluginId, serviceLocalId: service.localId,
            qualifiedServiceDigest: createQualifiedConnectedAccountServiceDigest(service),
            qualifiedGroupDigest: createQualifiedConnectedAccountGroupDigest({ service, groupId }), policyJson: "{}",
        } });
        const resourceId = "session-binding-resource-valid";
        await db.teamCredentialResource.create({ data: {
            id: resourceId, teamId: team.id, custodianAccountId: owner.id,
            displayName: "Shared provider", disclosureCeiling: "direct_allowed",
            sessionUsePolicy: "personal_allowed", allMembersDeliveryMode: "direct",
            sourceBindingJson: JSON.stringify({
                v: 1, kind: "connected_pool", target: { kind: "group", service, groupId }, poolIncarnation: pool.id,
            }),
        } });
        await expect(inTx(async (tx) => createOrRejoinLayout1SessionByTagInTx(tx, prepared({
            accountId: owner.id, tag: "binding-session-wrong-team",
            teamCredentialBindings: [{
                v: 1, slot: { kind: "provider_model" }, resourceId, expectedResourceRevision: 0,
                deliveryMode: "direct", teamId: crypto.randomUUID(),
            }],
        })))).rejects.toMatchObject({ reason: "invalid_input" });
        await expect(db.session.count({ where: { accountId: owner.id } })).resolves.toBe(0);
        await expect(db.sessionTeamCredentialBinding.count()).resolves.toBe(0);

        const created = await inTx(async (tx) => createOrRejoinLayout1SessionByTagInTx(tx, prepared({
            accountId: owner.id, tag: "binding-session-valid",
            teamCredentialBindings: [{
                v: 1, slot: { kind: "provider_model" }, resourceId, expectedResourceRevision: 0,
                deliveryMode: "direct", teamId: team.id,
            }],
        })));
        expect(created.kind).toBe("created");
        if (created.kind !== "created") return;
        await expect(db.sessionTeamCredentialBinding.findUnique({
            where: {
                sessionId_slotKind_slotKey: {
                    sessionId: created.session.id,
                    slotKind: "provider_model:direct",
                    slotKey: Buffer.from(JSON.stringify(["provider_model"])),
                },
            },
        })).resolves.toMatchObject({ resourceId });
    });

    it("rolls back a Team credential binding when this credential does not satisfy the Team authentication policy", async () => {
        harness.resetEnv({
            HAPPIER_FEATURE_ENCRYPTION__STORAGE_POLICY: "optional",
            HAPPIER_FEATURE_TEAMS_CREDENTIAL_RESOURCES__ENABLED: "1",
            HAPPIER_FEATURE_AUTH_LOGIN__KEY_CHALLENGE_ENABLED: "1",
        });
        const signing = tweetnacl.sign.keyPair();
        const content = tweetnacl.box.keyPair();
        const owner = await db.account.create({
            data: {
                publicKey: Buffer.from(signing.publicKey).toString("hex"),
                encryptionMode: "e2ee",
                contentPublicKey: new Uint8Array(content.publicKey),
                contentPublicKeySig: signAccountContentKeyBindingV1({
                    contentPublicKey: content.publicKey,
                    accountSigningSecretKey: signing.secretKey,
                }),
            },
            select: { id: true },
        });
        const team = await db.team.create({
            data: {
                name: "Restricted binding team",
                authenticationPolicy: {
                    v: 1,
                    mode: "restricted",
                    accepted: [{ kind: "home_method", methodId: "key_challenge" }],
                },
            },
        });
        await db.teamMembership.create({ data: { teamId: team.id, accountId: owner.id, role: "owner" } });
        const service = { pluginId: "example.session-binding", localId: "restricted-source" };
        const groupId = "restricted-source-pool";
        const pool = await db.connectedServiceAuthGroup.create({ data: {
            accountId: owner.id, groupId, servicePluginId: service.pluginId, serviceLocalId: service.localId,
            qualifiedServiceDigest: createQualifiedConnectedAccountServiceDigest(service),
            qualifiedGroupDigest: createQualifiedConnectedAccountGroupDigest({ service, groupId }), policyJson: "{}",
        } });
        const resourceId = "session-binding-resource-restricted";
        await db.teamCredentialResource.create({ data: {
            id: resourceId, teamId: team.id, custodianAccountId: owner.id,
            displayName: "Restricted provider", disclosureCeiling: "direct_allowed",
            sessionUsePolicy: "personal_allowed", allMembersDeliveryMode: "direct",
            sourceBindingJson: JSON.stringify({
                v: 1, kind: "connected_pool", target: { kind: "group", service, groupId }, poolIncarnation: pool.id,
            }),
        } });

        const preparedRestrictedBinding = (tag: string) => prepared({
            accountId: owner.id,
            tag,
            accountEncryptionMode: "e2ee",
            dataEncryptionKey: Buffer.from(sealEncryptedDataKeyEnvelopeV1({
                purpose: 'session',
                suite: 'legacy',
                dataKey: tweetnacl.randomBytes(32),
                recipientPublicKey: content.publicKey,
                randomBytes: (length) => tweetnacl.randomBytes(length),
            })).toString("base64"),
            teamCredentialBindings: [{
                v: 1,
                slot: { kind: "provider_model" },
                resourceId,
                expectedResourceRevision: 0,
                deliveryMode: "direct",
            }],
        });

        await expect(inTx(async (tx) => createOrRejoinLayout1SessionByTagInTx(
            tx,
            preparedRestrictedBinding("binding-session-restricted"),
        ))).rejects.toMatchObject({ reason: "authentication_required" });
        await expect(db.session.count({ where: { accountId: owner.id } })).resolves.toBe(0);

        const qualified = await inTx(async (tx) => createOrRejoinLayout1SessionByTagWithAuthenticationInTx(
            tx,
            preparedRestrictedBinding("binding-session-qualified"),
            {
                env: process.env,
                authority: "present_user",
                authenticationEvidence: [{ kind: "home_method", methodId: "key_challenge" }],
            },
        ));
        expect(qualified.kind).toBe("created");

        await db.team.update({
            where: { id: team.id },
            data: { authenticationPolicy: { v: 999 } },
        });
        await expect(inTx(async (tx) => createOrRejoinLayout1SessionByTagInTx(
            tx,
            preparedRestrictedBinding("binding-session-unavailable"),
        ))).rejects.toMatchObject({ reason: "authentication_unavailable" });
        await expect(db.session.count({ where: { accountId: owner.id } })).resolves.toBe(1);
    });

    it.each(["existing", "raced_winner"] as const)(
        "restores an archived %s tag rejoin with current activity and retained Follow state",
        async (entry) => {
            const owner = await createPlainAccount(`pk-constructor-archived-${entry}`);
            const input = prepared({ accountId: owner.id, tag: `archived-${entry}` });
            const created = await inTx((tx) => createOrRejoinLayout1SessionByTagInTx(tx, input));
            expect(created.kind).toBe("created");
            if (created.kind !== "created") return;

            const oldActivityAt = new Date(1_000);
            await db.session.update({
                where: { id: created.session.id },
                data: {
                    active: false,
                    archivedAt: new Date(2_000),
                    meaningfulActivityAt: oldActivityAt,
                    pendingCount: 3,
                    pendingVersion: 4,
                },
            });
            await db.accountSessionFollow.create({
                data: {
                    accountId: owner.id,
                    sessionId: created.session.id,
                    following: true,
                    followPolicy: JSON.stringify({ preset: 'important', voice: true }),
                    includeInVoice: true,
                    voiceDeliveredFrontier: JSON.stringify({ v: 1, transcriptSeq: 0, readyEventSeq: 0, agentStateVersion: 0, turn: null }),
                },
            });
            const creationChange = await db.accountChange.findUniqueOrThrow({
                where: {
                    accountId_kind_entityId: {
                        accountId: owner.id,
                        kind: "session",
                        entityId: created.session.id,
                    },
                },
            });
            const emitUpdate = vi.spyOn(eventRouter, "emitUpdate");
            const badgeTokenRead = vi.spyOn(db.accountPushToken, "findMany");
            emitUpdate.mockClear();

            const rejoined = await inTx((tx) => entry === "existing"
                ? createOrRejoinLayout1SessionByTagInTx(tx, input)
                : rejoinLayout1SessionByTagInTx(tx, input));
            expect(rejoined?.kind).toBe("rejoined");
            if (!rejoined || rejoined.kind !== "rejoined") return;

            expect(rejoined.session).toMatchObject({
                id: created.session.id,
                archivedAt: null,
                active: false,
                pendingCount: 3,
                pendingVersion: 4,
            });
            if (!rejoined.session.meaningfulActivityAt) {
                throw new Error("Restored Session must have a meaningful activity timestamp");
            }
            expect(rejoined.session.meaningfulActivityAt.getTime()).toBeGreaterThan(oldActivityAt.getTime());
            await expect(db.accountSessionFollow.findUniqueOrThrow({
                where: { accountId_sessionId: { accountId: owner.id, sessionId: created.session.id } },
                select: { following: true, includeInVoice: true, voiceDeliveredFrontier: true },
            })).resolves.toEqual({
                following: true,
                includeInVoice: true,
                voiceDeliveredFrontier: null,
            });
            const rejoinChange = await db.accountChange.findUniqueOrThrow({
                where: {
                    accountId_kind_entityId: {
                        accountId: owner.id,
                        kind: "session",
                        entityId: created.session.id,
                    },
                },
            });
            expect(rejoinChange.cursor).toBeGreaterThan(creationChange.cursor);
            expect(rejoined.publication?.badgeAttentionChanged).toBe(true);
            await publishSessionArchiveTransition(rejoined.publication!);
            expect(emitUpdate).toHaveBeenCalledWith(expect.objectContaining({
                recipientFilter: {
                    type: "all-interested-in-session",
                    sessionId: created.session.id,
                },
            }));
            expect(emitUpdate).toHaveBeenCalledWith(expect.objectContaining({
                recipientFilter: { type: "user-machine-scoped-only" },
            }));
            await vi.waitFor(() => {
                expect(badgeTokenRead).toHaveBeenCalledWith({
                    where: { accountId: { in: expect.arrayContaining([owner.id]) } },
                    select: { accountId: true, token: true },
                });
            });
        },
    );

    it("refreshes meaningful activity for an inactive unarchived tag rejoin", async () => {
        const owner = await createPlainAccount(`pk-constructor-inactive-${randomUUID()}`);
        const input = prepared({ accountId: owner.id, tag: `inactive-${randomUUID()}` });
        const created = await inTx((tx) => createOrRejoinLayout1SessionByTagInTx(tx, input));
        if (created.kind !== "created") throw new Error("Expected a fresh Session");
        const oldActivityAt = new Date(1_000);
        await db.session.update({ where: { id: created.session.id }, data: {
            active: false, archivedAt: null, meaningfulActivityAt: oldActivityAt,
        } });
        const rejoined = await inTx((tx) => createOrRejoinLayout1SessionByTagInTx(tx, input));
        if (rejoined.kind !== "rejoined") throw new Error("Expected the inactive Session to rejoin");
        expect(rejoined.session).toMatchObject({ id: created.session.id, active: false, archivedAt: null });
        expect(rejoined.session.meaningfulActivityAt?.getTime()).toBeGreaterThan(oldActivityAt.getTime());
        expect(rejoined.publication?.projection).toMatchObject({ sessionStart: true,
            meaningfulActivityAt: rejoined.session.meaningfulActivityAt?.getTime() });
    });

    it("keeps an active unarchived tag rejoin unchanged", async () => {
        const owner = await createPlainAccount("pk-constructor-active-rejoin");
        const input = prepared({ accountId: owner.id, tag: "active-rejoin" });
        const created = await inTx((tx) => createOrRejoinLayout1SessionByTagInTx(tx, input));
        expect(created.kind).toBe("created");
        if (created.kind !== "created") return;
        const before = await db.session.update({
            where: { id: created.session.id },
            data: { active: true },
        });

        const rejoined = await inTx((tx) => createOrRejoinLayout1SessionByTagInTx(tx, input));
        expect(rejoined.kind).toBe("rejoined");
        if (rejoined.kind !== "rejoined") return;
        expect(rejoined.session).toEqual(decodeSessionStoredContent(before));
        expect(rejoined.publication).toBeNull();
        await expect(db.session.findUniqueOrThrow({ where: { id: before.id } })).resolves.toEqual(before);
    });

    it.each(["ordinary", "fresh_bound"] as const)("%s creation rolls back when its durable change cannot be written", async (entry) => {
        const owner = await createPlainAccount(`pk-constructor-publication-${entry}`);
        await db.$executeRawUnsafe(`CREATE TRIGGER reject_session_creation_change BEFORE INSERT ON AccountChange
            WHEN NEW.kind = 'session' BEGIN SELECT RAISE(ABORT, 'test_change_write_rejected'); END`);
        try {
            const input = prepared({ accountId: owner.id, tag: "publication-failure" });
            await expect(inTx(async (tx) => {
                if (entry === "ordinary") return await createOrRejoinLayout1SessionByTagInTx(tx, input);
                return await createFreshBoundLayout1SessionInTx(tx, { prepared: input, sessionId: "reserved-publication-failure" });
            })).rejects.toThrow();
            await expect(db.session.count({ where: { accountId: owner.id } })).resolves.toBe(0);
            await expect(db.accountChange.count({ where: { accountId: owner.id } })).resolves.toBe(0);
            await expect(db.account.findUnique({ where: { id: owner.id }, select: { seq: true } })).resolves.toEqual({ seq: 0 });
        } finally {
            await db.$executeRawUnsafe("DROP TRIGGER reject_session_creation_change");
        }
    });

    it.each(["ordinary", "fresh_bound"] as const)(
        "%s E2EE creation rolls back its canonical owner tuple when publication fails",
        async (entry) => {
            const signing = tweetnacl.sign.keyPair();
            const content = tweetnacl.box.keyPair();
            const owner = await db.account.create({
                data: {
                    publicKey: Buffer.from(signing.publicKey).toString("hex"),
                    encryptionMode: "e2ee",
                    contentPublicKey: new Uint8Array(content.publicKey),
                    contentPublicKeySig: signAccountContentKeyBindingV1({
                        contentPublicKey: content.publicKey,
                        accountSigningSecretKey: signing.secretKey,
                    }),
                },
                select: { id: true },
            });
            await db.$executeRawUnsafe(`CREATE TRIGGER reject_e2ee_session_creation_change BEFORE INSERT ON AccountChange
                WHEN NEW.kind = 'session' BEGIN SELECT RAISE(ABORT, 'test_change_write_rejected'); END`);
            try {
                const input = prepared({
                    accountId: owner.id,
                    tag: `e2ee-publication-failure-${entry}`,
                    accountEncryptionMode: "e2ee",
                    dataEncryptionKey: encodeBase64(new Uint8Array(sealEncryptedDataKeyEnvelopeV1({
                        purpose: 'session',
                        suite: 'legacy',
                        dataKey: tweetnacl.randomBytes(32),
                        recipientPublicKey: content.publicKey,
                        randomBytes: tweetnacl.randomBytes,
                    }))),
                });
                await expect(inTx(async (tx) => {
                    if (entry === "ordinary") return await createOrRejoinLayout1SessionByTagInTx(tx, input);
                    return await createFreshBoundLayout1SessionInTx(tx, {
                        prepared: input,
                        sessionId: "reserved-e2ee-publication-failure",
                    });
                })).rejects.toMatchObject({ code: "P2003", meta: { modelName: "AccountChange" } });
                await expect(db.session.count({ where: { accountId: owner.id } })).resolves.toBe(0);
                await expect(db.sessionDataKeyEnvelope.count({
                    where: { recipientAccountId: owner.id },
                })).resolves.toBe(0);
                await expect(db.accountChange.count({ where: { accountId: owner.id } })).resolves.toBe(0);
                await expect(db.account.findUnique({
                    where: { id: owner.id },
                    select: { seq: true },
                })).resolves.toEqual({ seq: 0 });
            } finally {
                await db.$executeRawUnsafe("DROP TRIGGER reject_e2ee_session_creation_change");
            }
        },
    );

    it("refuses to rejoin a stored owner envelope that no longer matches the current Account mode", async () => {
        const owner = await createPlainAccount("pk-constructor-currentness");
        const created = await inTx(async (tx) => createOrRejoinLayout1SessionByTagInTx(
            tx,
            prepared({ accountId: owner.id, tag: "currentness-tag" }),
        ));
        expect(created.kind).toBe("created");

        const signing = tweetnacl.sign.keyPair();
        const content = tweetnacl.box.keyPair();
        const contentPublicKeySig = signAccountContentKeyBindingV1({
            accountSigningSecretKey: signing.secretKey,
            contentPublicKey: content.publicKey,
        });
        await db.account.update({
            where: { id: owner.id },
            data: {
                publicKey: Buffer.from(signing.publicKey).toString("hex"),
                encryptionMode: "e2ee",
                contentPublicKey: new Uint8Array(content.publicKey),
                contentPublicKeySig: new Uint8Array(contentPublicKeySig),
            },
        });

        const rejoinAttempt = await inTx(async (tx) => createOrRejoinLayout1SessionByTagInTx(
            tx,
            prepared({
                accountId: owner.id,
                tag: "currentness-tag",
                accountEncryptionMode: "e2ee",
            }),
        ));
        expect(rejoinAttempt).toEqual({
            kind: "rejected",
            rejection: { reason: "privacy-upgrade-required" },
        });
        await expect(db.session.count({ where: { accountId: owner.id } })).resolves.toBe(1);
    });

    it("creates a fresh bound Session at its reserved identity", async () => {
        const owner = await createPlainAccount("pk-constructor-fresh");

        const outcome = await inTx(async (tx) => createFreshBoundLayout1SessionInTx(tx, {
            prepared: prepared({ accountId: owner.id, tag: "reserved-tag" }),
            sessionId: "reserved-session-id",
        }));

        expect(outcome.kind).toBe("created");
        if (outcome.kind !== "created") return;
        expect(outcome.session.id).toBe("reserved-session-id");
        expect(outcome.session.metadataLayoutVersion).toBe(1);
        await expect(db.session.findUniqueOrThrow({
            where: { id: "reserved-session-id" },
            select: { accountId: true, tag: true },
        })).resolves.toEqual({ accountId: owner.id, tag: "reserved-tag" });
    });

    it.each(["ordinary", "fresh_bound", "rejoin"] as const)(
        "%s creation rejects an Account suspended after request preparation",
        async (entry) => {
            const owner = await createPlainAccount(`pk-constructor-suspended-${entry}`);
            const input = prepared({ accountId: owner.id, tag: "suspended-tag" });
            if (entry === "rejoin") {
                await inTx((tx) => createOrRejoinLayout1SessionByTagInTx(tx, input));
            }
            await db.account.update({
                where: { id: owner.id },
                data: { status: "suspended" },
            });

            const outcome = await inTx(async (tx) => {
                if (entry === "ordinary") return createOrRejoinLayout1SessionByTagInTx(tx, input);
                if (entry === "rejoin") {
                    const rejoined = await rejoinLayout1SessionByTagInTx(tx, input);
                    if (!rejoined) throw new Error("expected the existing Session to remain visible");
                    return rejoined;
                }
                return createFreshBoundLayout1SessionInTx(tx, {
                    prepared: input,
                    sessionId: "suspended-reserved-session",
                });
            });

            expect(outcome).toEqual({
                kind: "rejected",
                rejection: { reason: "account-disabled" },
            });
            await expect(db.session.count({ where: { accountId: owner.id } }))
                .resolves.toBe(entry === "rejoin" ? 1 : 0);
        },
    );

    it("legacy creation rejects a creator disabled before the transaction", async () => {
        const signing = tweetnacl.sign.keyPair();
        const content = tweetnacl.box.keyPair();
        const owner = await db.account.create({
            data: {
                publicKey: Buffer.from(signing.publicKey).toString("hex"),
                encryptionMode: "e2ee",
                contentPublicKey: new Uint8Array(content.publicKey),
                contentPublicKeySig: signAccountContentKeyBindingV1({
                    contentPublicKey: content.publicKey,
                    accountSigningSecretKey: signing.secretKey,
                }),
            },
            select: { id: true },
        });
        await db.account.update({ where: { id: owner.id }, data: { status: "disabled" } });

        await expect(inTx((tx) => createLegacyLayout0SessionInTx(tx, {
            accountId: owner.id,
            tag: "legacy-disabled",
            metadata: "opaque-legacy-metadata",
            agentState: null,
            encryptionMode: "e2ee",
            requestedStorageState: undefined,
            dataEncryptionKey: new Uint8Array(32),
        }))).rejects.toMatchObject({ code: "account-disabled" });
        await expect(db.session.count({ where: { accountId: owner.id } })).resolves.toBe(0);
    });

    it("never attaches a fresh bound Session to an unrelated existing tag", async () => {
        const owner = await createPlainAccount("pk-constructor-fresh-tag");
        const existing = await inTx(async (tx) => createOrRejoinLayout1SessionByTagInTx(
            tx,
            prepared({ accountId: owner.id, tag: "occupied-tag" }),
        ));
        expect(existing.kind).toBe("created");

        const outcome = await inTx(async (tx) => createFreshBoundLayout1SessionInTx(tx, {
            prepared: prepared({ accountId: owner.id, tag: "occupied-tag" }),
            sessionId: "fresh-session-id",
        }));

        expect(outcome).toEqual({
            kind: "rejected",
            rejection: { reason: "session-tag-taken" },
        });
        await expect(db.session.findUnique({
            where: { id: "fresh-session-id" },
        })).resolves.toBeNull();
    });

    it("refuses a reserved Session identity that is already used", async () => {
        const owner = await createPlainAccount("pk-constructor-fresh-id");
        await inTx(async (tx) => createFreshBoundLayout1SessionInTx(tx, {
            prepared: prepared({ accountId: owner.id, tag: "first-tag" }),
            sessionId: "taken-session-id",
        }));

        const outcome = await inTx(async (tx) => createFreshBoundLayout1SessionInTx(tx, {
            prepared: prepared({ accountId: owner.id, tag: "second-tag" }),
            sessionId: "taken-session-id",
        }));

        expect(outcome).toEqual({
            kind: "rejected",
            rejection: { reason: "session-id-taken" },
        });
        await expect(db.session.count({ where: { accountId: owner.id } })).resolves.toBe(1);
    });
});
