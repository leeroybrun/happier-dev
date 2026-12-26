import Fastify from "fastify";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { randomBytes, randomUUID } from "node:crypto";
import { serializerCompiler, validatorCompiler, ZodTypeProvider } from "fastify-type-provider-zod";
import * as privacyKit from "privacy-kit";
import tweetnacl from "tweetnacl";
import { sealTerminalProvisioningV3TokenOnlyPayload } from "@happier-dev/protocol";

import { db } from "@/storage/db";
import { auth } from "@/app/auth/auth";
import { storeOpaquePresetLaunch } from "@/app/machines/managed/managedMachineProjection";
import { authRoutes } from "./authRoutes";
import { enableAuthentication } from "../../utils/enableAuthentication";
import { createAppCloseTracker } from "../../testkit/appLifecycle";
import { createLightSqliteHarness, type LightSqliteHarness } from "@/testkit/lightSqliteHarness";

const { trackApp, closeTrackedApps } = createAppCloseTracker();

function createTestApp() {
    const app = Fastify({ logger: false });
    app.setValidatorCompiler(validatorCompiler);
    app.setSerializerCompiler(serializerCompiler);
    const typed = app.withTypeProvider<ZodTypeProvider>() as any;
    enableAuthentication(typed);
    return trackApp(typed);
}

function createTerminalKeypair() {
    const kp = tweetnacl.box.keyPair();
    return {
        publicKeyRaw: new Uint8Array(kp.publicKey),
        publicKeyBase64: privacyKit.encodeBase64(new Uint8Array(kp.publicKey)),
    };
}

function createTokenOnlyResponse(recipientPublicKey: Uint8Array): string {
    return privacyKit.encodeBase64(new Uint8Array(sealTerminalProvisioningV3TokenOnlyPayload({
        terminalEphemeralPublicKey: recipientPublicKey,
        pairingSecret: new Uint8Array(randomBytes(32)),
        createdAtMs: Date.now() - 1_000,
        expiresAtMs: Date.now() + 60_000,
        randomBytes: (length) => new Uint8Array(randomBytes(length)),
    })));
}

describe("authRoutes (terminal auth request for a computer somebody else manages) (integration)", () => {
    let harness: LightSqliteHarness;
    const serverIdentityId = "srv_authTerminalIdentity";

    beforeAll(async () => {
        harness = await createLightSqliteHarness({
            tempDirPrefix: "happier-auth-terminal-managed-",
            initAuth: true,
            initEncrypt: true,
            env: { HAPPIER_SERVER_IDENTITY_ID: serverIdentityId },
        });
    }, 0);
    afterEach(async () => {
        await closeTrackedApps();
        await db.terminalAuthRequest.deleteMany();
        await db.managedMachine.deleteMany();
        await db.machine.deleteMany();
        await db.$transaction([db.artifact.deleteMany(), db.account.deleteMany()]);
    });
    afterAll(async () => {
        await harness.close();
    });

    // The member's own daemon answers for an acquire it admitted; the computer belongs to somebody else's Team.
    it.each([
        { own: "restricted", managing: "full", named: true, status: 403 },
        { own: "full", managing: "restricted", named: true, status: 200 },
        // The person answers it: nothing names an admitted acquire.
        { own: "restricted", managing: "full", named: false, status: 200 },
        { own: "full", managing: "full", named: "foreign", status: 403 },
        // A local VM they order on somebody else's computer, without a preset.
        { own: "restricted", managing: "full", named: true, localVm: true, status: 403 },
        { own: "full", managing: "full", named: true, localVm: true, status: 200 },
        // An encrypted member's key never goes there with nobody present, whatever they chose for new computers.
        { own: "full", managing: "full", named: true, encrypted: true, status: 403 },
        { own: "full", managing: "full", named: true, localVm: true, encrypted: true, status: 403 },
    ])("leaves the sign-in of a computer somebody else manages to a member who chose Restricted (own $own, managing $managing, named $named, local VM $localVm, encrypted $encrypted)", async ({ own, managing, named, localVm, encrypted, status }) => {
        const app = createTestApp();
        authRoutes(app);
        await app.ready();
        const member = await db.account.create({ data: { encryptionMode: encrypted ? "e2ee" : "plain", cloudMachineDefaultAccess: own } });
        const managingPerson = await db.account.create({ data: { encryptionMode: "plain", cloudMachineDefaultAccess: managing } });
        const token = await auth.createToken(member.id, undefined, { signIn: "new", kind: "terminal", authority: "account_automation" });
        const signInId = (await auth.verifyToken(token))?.signIn?.id;
        if (!signInId) throw new Error("Expected the signed sign-in");
        await db.machine.create({ data: { id: randomUUID(), accountId: member.id, signInId, accessClass: "full", metadata: "test" } });
        const { fixture } = await import("../../../../../../cli/src/plugins/runtime/invocation/actions/managedCustody.testkit");
        const provisioner = localVm ? fixture().manifest.contributes?.machineProvisioners?.[0] : undefined;
        const computer = await db.managedMachine.create({ data: { homeId: serverIdentityId, custodianAccountId: managingPerson.id,
            admittedActionRequestId: randomUUID(),
            admittedInput: named === "foreign" ? {} : { enrollmentAccountId: member.id,
                ...(provisioner ? { acquireProvisioner: { provisioner: { ...provisioner, billing: { location: "local", stoppedBilling: "not-billed" } }, accountAcquire: false } } : {}) },
            ...(localVm ? { launch: {} } : { presetId: randomUUID(),
                launch: storeOpaquePresetLaunch({ contentEncryptionMode: "plain", content: { t: "plain", v: {} }, recipients: [] }) }),
            retention: {}, wakeOnAcceptedMessage: false, allocation: "bound" } });
        const terminal = createTerminalKeypair();
        expect((await app.inject({ method: "POST", url: "/v1/auth/request",
            payload: { publicKey: terminal.publicKeyBase64, supportsV2: true } })).statusCode).toBe(200);

        const answered = await app.inject({ method: "POST", url: "/v1/auth/response", headers: { authorization: `Bearer ${token}` },
            payload: { publicKey: terminal.publicKeyBase64, responseKind: "tokenOnly",
                response: createTokenOnlyResponse(terminal.publicKeyRaw),
                ...(named ? { admittedManagedMachine: { homeId: computer.homeId, managedId: computer.id } } : {}) } });

        expect(answered.statusCode, answered.body).toBe(status);
        if (status === 403) expect(answered.json()).toEqual({ error: "present_user_required" });
        const request = await db.terminalAuthRequest.findUniqueOrThrow({ where: { publicKey: privacyKit.encodeHex(terminal.publicKeyRaw) } });
        expect(request.responseAccountId).toBe(status === 200 ? member.id : null);
    });
});
