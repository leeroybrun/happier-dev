import { randomUUID } from "node:crypto";
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { encodeArtifactKindV1, WORKFLOW_DEFINITION_ARTIFACT_KIND_V1 } from "@happier-dev/protocol/artifacts/artifactKindV1";
import {
    buildProjectAccountRowPhysicalKeyV1,
    type ProjectAccountRowKeyV1,
} from "@happier-dev/protocol/projects/projectAccountRowsV1";
import { SESSION_METADATA_LAYOUT_VERSION_V1 } from "@happier-dev/protocol/sessions/metadata/sessionMetadataSchemasV1";

import { db } from "@/storage/db";
import { inTx } from "@/storage/inTx";
import { createLightSqliteHarness, type LightSqliteHarness } from "@/testkit/lightSqliteHarness";
import { captureSqlTelemetry } from "@/utils/sqlTelemetry";

import { applySessionAccessTransitionEffectsInTx } from "@/app/session/access/sessionAccessTransitionEffects";
import type { EffectiveSessionAccess } from "@/app/session/access/sessionAccess";
import { sessionDraftPhysicalKey } from "@/app/account/sessionDrafts/sessionDraftPhysicalKey";
import { mutateArtifactSharedFolderGrantInTx } from "@/app/artifacts/artifactSharedFolderService";
import { disableDeploymentEnvironmentAutomationsInTx } from "@/app/automations/automationDeploymentEnvironment";
import { migrateSessionAccountEncryptionInTx } from "@/app/session/sessionWriteService";
import { markSessionOrganizationDisplayMigrationChanged } from "@/app/session/organization/changes";
import { reorderSessionPinsInTx } from "@/app/session/organization/organizationOrdering";
import { migrateProjectAccountRowsForAccountModeInTx } from "@/app/projects/projectAccountRowsEncryptionMigration";
import { readHomeSettingsInTx, setHomeSettings } from "@/app/home/settings/homeSettings";
import { listHomeAdministrationEventsInTx } from "@/app/home/audit/homeAdministrationEvents";
import { anonymizeAccountDailyCostsInTx, seedOperatorCostRateV1 } from "@/app/economics/operatorCosts";
import { listTeamCredentialUsageLimitsInTx } from "@/app/teams/credentials/resourceLimits";
import { resolveCurrentAuthenticationEvidenceInTx } from "@/app/auth/authenticationEvidence";
import { cleanupRejectedArtifactBlobUploads } from "@/app/artifacts/artifactBlobService";

function countTableVerb(
    summary: NonNullable<Awaited<ReturnType<typeof captureSqlTelemetry>>["summary"]>,
    verb: string,
    table: string,
): number {
    return (summary.sqlFingerprints ?? [])
        .filter((fp) => fp.verb === verb && fp.table === table)
        .reduce((total, fp) => total + fp.count, 0);
}

function countSqlBindParameters(sql: string): number {
    const withoutStrings = sql.replace(/'(?:''|[^'])*'/g, "''");
    let count = 0;
    for (let i = 0; i < withoutStrings.length; i += 1) {
        if (withoutStrings.charCodeAt(i) === 63) count += 1;
    }
    return count;
}

function createViewAccess(): EffectiveSessionAccess {
    return {
        level: "view",
        isOwner: false,
        canManageShares: false,
        canWrite: false,
        canAdmin: false,
        canRead: true,
        canPublish: false,
        capabilities: {
            readTranscript: true,
            writeTranscript: false,
            sendMessages: false,
            approvePermissions: false,
            manageSession: false,
            manageShares: false,
        },
        sources: [{ kind: "direct", level: "view" }],
    } as unknown as EffectiveSessionAccess;
}

describe("W69-SERVER-P9 Scale-to-500k SQL N+1, Set-Wise CASE Updates, P2029 Cliffs & Hot-Path Pass #9", () => {
    let harness: LightSqliteHarness | undefined;
    let maxObservedBinds = 0;
    let maxObservedSql = "";
    const observedStatements: string[] = [];
    const homeId = `srv_${"d".repeat(32)}`;

    function resetBindTracker() {
        maxObservedBinds = 0;
        maxObservedSql = "";
        observedStatements.length = 0;
    }

    function expectPortableBindCeiling(label: string) {
        expect(
            maxObservedBinds,
            `${label} exceeded SQLite 999 bind-parameter ceiling (${maxObservedBinds} binds): ${maxObservedSql.slice(0, 200)}`,
        ).toBeLessThanOrEqual(999);
    }

    beforeAll(async () => {
        vi.stubEnv("HAPPIER_SQL_TELEMETRY", "1");
        vi.stubEnv("HAPPIER_SQL_TELEMETRY_FINGERPRINTS", "1");
        vi.stubEnv("HAPPIER_SERVER_IDENTITY_ID", homeId);
        vi.stubEnv("HAPPIER_FEATURE_TEAMS__ENABLED", "1");
        vi.stubEnv("HAPPIER_FEATURE_TEAMS_CREDENTIAL_RESOURCES__ENABLED", "1");
        harness = await createLightSqliteHarness({
            tempDirPrefix: "happier-w69-srv-p9-",
            initAuth: true,
            initEncrypt: true,
            initFiles: false,
            onSqliteStatementAttempt: (sql) => {
                observedStatements.push(sql);
                const binds = countSqlBindParameters(sql);
                if (binds > maxObservedBinds) {
                    maxObservedBinds = binds;
                    maxObservedSql = sql;
                }
            },
            env: {
                HAPPIER_SQL_TELEMETRY: "1",
                HAPPIER_SQL_TELEMETRY_FINGERPRINTS: "1",
                HAPPIER_FEATURE_TEAMS__ENABLED: "1",
                HAPPIER_FEATURE_TEAMS_CREDENTIAL_RESOURCES__ENABLED: "1",
                HAPPIER_SERVER_IDENTITY_ID: homeId,
            },
        });
    }, 180_000);

    afterEach(() => {
        vi.unstubAllGlobals();
        vi.restoreAllMocks();
    });

    afterAll(async () => {
        if (harness) await harness.close();
    });

    it("1. Session access revocation leaves private draft storage untouched across 15 revoked Accounts", async () => {
        const owner = await db.account.create({
            data: { publicKey: null, encryptionMode: "plain" },
            select: { id: true },
        });
        const session = await db.session.create({
            data: { accountId: owner.id, tag: `w69-rev-${randomUUID()}`, encryptionMode: "plain", metadata: "{}" },
            select: { id: true },
        });
        const viewers = await Promise.all(
            Array.from({ length: 15 }, () =>
                db.account.create({ data: { publicKey: null, encryptionMode: "plain" }, select: { id: true } }),
            ),
        );
        const key = sessionDraftPhysicalKey({ kind: "session", sessionId: session.id })!;
        await db.userKVStore.createMany({
            data: viewers.map((viewer) => ({
                accountId: viewer.id,
                key,
                version: 1,
                value: Buffer.from(JSON.stringify({
                    t: "plain",
                    v: { v: 2, address: { kind: "session", sessionId: session.id }, text: "draft", updatedAt: Date.now() },
                })),
            })),
        });

        const viewAccess = createViewAccess();
        const before = new Map<string, EffectiveSessionAccess | null>(viewers.map((v) => [v.id, viewAccess]));
        const after = new Map<string, EffectiveSessionAccess | null>(viewers.map((v) => [v.id, null]));

        const captured = await captureSqlTelemetry(() =>
            inTx((tx) => applySessionAccessTransitionEffectsInTx(tx, {
                sessionId: session.id,
                before,
                after,
            })),
        );
        expect(captured.result.revokedAccountIds.length).toBe(15);
        const remaining = await db.userKVStore.count({
            where: { key, accountId: { in: viewers.map((v) => v.id) }, value: { not: null } },
        });
        expect(remaining).toBe(15);

        const summary = captured.summary!;
        expect(countTableVerb(summary, "SELECT", "UserKVStore")).toBe(0);
        expect(countTableVerb(summary, "UPDATE", "UserKVStore")).toBe(0);
    });

    it("2. Shared artifact folder grant batches AccountChange publication and Automation action-index lookup across 15 artifacts", async () => {
        const owner = await db.account.create({
            data: { publicKey: null, encryptionMode: "plain" },
            select: { id: true },
        });
        const viewer = await db.account.create({
            data: { publicKey: null, encryptionMode: "plain" },
            select: { id: true },
        });
        const sharedTeam = await db.team.create({
            data: { name: `w69-folder-team-${randomUUID()}` },
            select: { id: true },
        });
        await db.teamMembership.createMany({
            data: [
                { teamId: sharedTeam.id, accountId: owner.id, role: "owner", status: "active" },
                { teamId: sharedTeam.id, accountId: viewer.id, role: "member", status: "active" },
            ],
        });
        const folder = await db.artifactSharedFolder.create({
            data: { accountId: owner.id, name: "W69 Shared Folder" },
            select: { id: true },
        });
        const artifactIds = Array.from({ length: 15 }, () => randomUUID());
        await db.artifact.createMany({
            data: artifactIds.map((id) => ({
                id,
                accountId: owner.id,
                sharedFolderId: folder.id,
                kind: encodeArtifactKindV1({ kind: "other", kindHint: WORKFLOW_DEFINITION_ARTIFACT_KIND_V1 }),
                header: new Uint8Array([1]),
                headerVersion: 1,
                body: new Uint8Array([2]),
                bodyVersion: 1,
                dataEncryptionKey: new Uint8Array(),
            })),
        });

        const captured = await captureSqlTelemetry(() =>
            inTx((tx) => mutateArtifactSharedFolderGrantInTx(tx, {
                actorAccountId: owner.id,
                folderId: folder.id,
                principal: { kind: "account", accountId: viewer.id },
                accessLevel: "view",
            })),
        );
        expect(captured.result.ok).toBe(true);
        const viewerChanges = await db.accountChange.count({
            where: { accountId: viewer.id, kind: "artifact", entityId: { in: artifactIds } },
        });
        expect(viewerChanges).toBe(15);

        const summary = captured.summary!;
        const accountUpdates = countTableVerb(summary, "UPDATE", "Account");
        const automationSelects = countTableVerb(summary, "SELECT", "Automation");
        expect(accountUpdates, `Account UPDATEs should be 1 batched update (got ${accountUpdates})`).toBeLessThanOrEqual(1);
        expect(automationSelects, `Automation SELECTs should be 1 batched lookup (got ${automationSelects})`).toBeLessThanOrEqual(1);
    });

    it("3. Deployment environment automation disable batches AccountChange publication across 15 enabled automations", async () => {
        const owner = await db.account.create({
            data: { publicKey: null, encryptionMode: "plain" },
            select: { id: true },
        });
        const source = await db.projectSource.create({
            data: {
                id: randomUUID(),
                createdByAccountId: owner.id,
                owner: { kind: "account", accountId: owner.id },
                name: "W69 Source",
                audience: [],
                attachments: [],
            },
            select: { id: true },
        });
        const envArtifact = await db.artifact.create({
            data: {
                id: randomUUID(),
                accountId: owner.id,
                header: new Uint8Array([1]),
                headerVersion: 1,
                body: new Uint8Array([2]),
                bodyVersion: 1,
                dataEncryptionKey: new Uint8Array(),
            },
            select: { id: true },
        });
        const environment = await db.deploymentEnvironment.create({
            data: {
                id: randomUUID(),
                projectSourceId: source.id,
                createdByAccountId: owner.id,
                protection: "standard",
                purpose: "production",
                deployerMode: "owner",
                contentArtifactId: envArtifact.id,
                contentHeaderVersion: 1,
                contentBodyVersion: 1,
            },
            select: { id: true },
        });
        const automationIds = Array.from({ length: 15 }, () => randomUUID());
        await db.automation.createMany({
            data: automationIds.map((id, index) => ({
                id,
                accountId: owner.id,
                name: `W69 Auto ${index}`,
                enabled: true,
                deploymentEnvironmentId: environment.id,
                targetType: "new_session",
                templateCiphertext: JSON.stringify({ t: "plain", v: { v: 1, kind: "prompt", prompt: "hi" } }),
                templateVersion: 1,
            })),
        });

        const captured = await captureSqlTelemetry(() =>
            inTx((tx) => disableDeploymentEnvironmentAutomationsInTx(tx, environment.id)),
        );
        const disabledCount = await db.automation.count({
            where: { id: { in: automationIds }, enabled: false },
        });
        expect(disabledCount).toBe(15);
        const changeCount = await db.accountChange.count({
            where: { accountId: owner.id, kind: "automation", entityId: { in: automationIds } },
        });
        expect(changeCount).toBe(15);

        const summary = captured.summary!;
        const accountUpdates = countTableVerb(summary, "UPDATE", "Account");
        const changeInserts = countTableVerb(summary, "INSERT", "AccountChange");
        expect(accountUpdates, `Account UPDATEs should be 1 batched update (got ${accountUpdates})`).toBeLessThanOrEqual(1);
        expect(changeInserts, `AccountChange INSERTs should be 1 batched insert (got ${changeInserts})`).toBeLessThanOrEqual(1);
    });

    it("4. Session encryption migration & organization display migration batch AccountChange publication", async () => {
        const account = await db.account.create({
            data: { publicKey: null, encryptionMode: "plain" },
            select: { id: true },
        });
        const sessionIds = Array.from({ length: 15 }, () => randomUUID());
        const encryptedSource = {
            t: "encrypted" as const,
            c: "oRoBAgMEBQYHCAkKCwwNDg8QERITFBUWFxh8aC0+8+YDECLScN6uQTItPyWVR7XbQA==",
        };
        const plainTarget = { t: "plain" as const, v: { v: 1 } };
        await db.session.createMany({
            data: sessionIds.map((id, i) => ({
                id,
                accountId: account.id,
                tag: `w69-mig-${i}-${randomUUID()}`,
                encryptionMode: "e2ee",
                metadata: "{}",
                metadataLayoutVersion: SESSION_METADATA_LAYOUT_VERSION_V1,
                metadataVersion: 1,
                ownerMetadata: JSON.stringify(encryptedSource),
                agentStateVersion: 0,
            })),
        });

        const directive = {
            action: "migrate" as const,
            items: sessionIds.map((sessionId) => ({
                sessionId,
                expectedMetadataLayoutVersion: SESSION_METADATA_LAYOUT_VERSION_V1,
                expectedMetadataVersion: 1,
                expectedAgentStateVersion: 0,
                expectedOwnerMetadata: encryptedSource,
                ownerMetadata: plainTarget,
            })),
        };
        const migCapture = await captureSqlTelemetry(() =>
            inTx((tx) => migrateSessionAccountEncryptionInTx({
                tx,
                accountId: account.id,
                fromMode: "e2ee",
                toMode: "plain",
                directive,
            })),
        );
        expect(migCapture.result.status).toBe("applied");
        const migAccountUpdates = countTableVerb(migCapture.summary!, "UPDATE", "Account");
        const migChangeInserts = countTableVerb(migCapture.summary!, "INSERT", "AccountChange");
        expect(migAccountUpdates, `Session migration Account UPDATEs should be 1 (got ${migAccountUpdates})`).toBeLessThanOrEqual(1);
        expect(migChangeInserts, `Session migration AccountChange INSERTs should be 1 (got ${migChangeInserts})`).toBeLessThanOrEqual(1);

        const orgCapture = await captureSqlTelemetry(() =>
            inTx((tx) => markSessionOrganizationDisplayMigrationChanged(tx, {
                accountId: account.id,
                folderIds: ["f1"],
                tagIds: ["t1"],
                scopeKeys: ["s1"],
                sessionIds: [sessionIds[0]!],
            })),
        );
        const orgAccountUpdates = countTableVerb(orgCapture.summary!, "UPDATE", "Account");
        expect(orgAccountUpdates, `Org display migration Account UPDATEs should be 1 (got ${orgAccountUpdates})`).toBeLessThanOrEqual(1);
    });

    it("5. Project account rows encryption migration batches AccountChange publication across 15 rows", async () => {
        const account = await db.account.create({
            data: { publicKey: null, encryptionMode: "plain" },
            select: { id: true },
        });
        const keys: ProjectAccountRowKeyV1[] = Array.from({ length: 15 }, (_, i) => ({
            kind: "workspace-ref" as const,
            serverId: "home-w69",
            id: `ref-${i}`,
        }));
        const buildPlainContent = (key: ProjectAccountRowKeyV1, i: number) => ({
            t: "plain" as const,
            v: {
                key,
                value: {
                    id: `ref-${i}`,
                    serverId: "home-w69",
                    machineId: `m-${i}`,
                    rootPath: `/repo/${i}`,
                    label: `repo-${i}`,
                    createdAtMs: 1,
                },
            },
        });
        await db.userKVStore.createMany({
            data: keys.map((key, i) => ({
                accountId: account.id,
                key: buildProjectAccountRowPhysicalKeyV1(key),
                version: 1,
                value: Buffer.from(JSON.stringify(buildPlainContent(key, i))),
            })),
        });

        const captured = await captureSqlTelemetry(() =>
            inTx((tx) => migrateProjectAccountRowsForAccountModeInTx(tx, {
                accountId: account.id,
                toMode: "plain",
                directive: {
                    items: keys.map((key, i) => ({
                        key,
                        expectedRevision: 1,
                        content: buildPlainContent(key, i),
                    })),
                } as never,
            })),
        );
        expect(captured.result.status).toBe("applied");
        const changeCount = await db.accountChange.count({
            where: {
                accountId: account.id,
                kind: "account",
                entityId: { in: keys.map(buildProjectAccountRowPhysicalKeyV1) },
            },
        });
        expect(changeCount).toBe(15);

        const summary = captured.summary!;
        const accountUpdates = countTableVerb(summary, "UPDATE", "Account");
        const changeInserts = countTableVerb(summary, "INSERT", "AccountChange");
        expect(accountUpdates, `Account UPDATEs should be 1 batched update (got ${accountUpdates})`).toBeLessThanOrEqual(1);
        expect(changeInserts, `AccountChange INSERTs should be 1 batched insert (got ${changeInserts})`).toBeLessThanOrEqual(1);
    });

    it("6. Home settings write batches audit event inserts, removes post-write self-read, and avoids per-call TextEncoder/TextDecoder", async () => {
        await db.homeAdministrationEvent.deleteMany({});
        await db.homeSettings.deleteMany({});
        const owner = await db.account.create({
            data: { publicKey: `w69-owner-${randomUUID()}`, homeRole: "owner", status: "active" },
            select: { id: true },
        });

        const OrigDecoder = globalThis.TextDecoder;
        let decoderAllocs = 0;
        vi.stubGlobal("TextDecoder", class TrackedDecoder extends OrigDecoder {
            constructor(...args: ConstructorParameters<typeof TextDecoder>) {
                super(...args);
                decoderAllocs += 1;
            }
        });

        const captured = await captureSqlTelemetry(() =>
            setHomeSettings({
                actorAccountId: owner.id,
                write: {
                    expectedRevision: 0,
                    values: {
                        HAPPIER_HOME_DISPLAY_NAME: "W69 Perf Home",
                        HAPPIER_AUTH_EMAIL_SMTP_HOST: "smtp.example.invalid",
                        HAPPIER_AUTH_EMAIL_SMTP_PORT: 587,
                        HAPPIER_AUTH_EMAIL_FROM_ADDRESS: "noreply@example.invalid",
                        HAPPIER_AUTH_EMAIL_FROM_NAME: "Happier W69",
                        HAPPIER_AUTH_EMAIL_SMTP_USERNAME: "mailer",
                        HAPPIER_AUTH_EMAIL_SMTP_SECURE: false,
                    },
                    secrets: {
                        HAPPIER_AUTH_EMAIL_SMTP_PASSWORD: { replace: "secret-password-w69" },
                    },
                },
            }),
        );
        expect(captured.result.status).toBe("applied");
        const auditCount = await db.homeAdministrationEvent.count({
            where: { actorAccountId: owner.id, action: "home.settings.set" },
        });
        expect(auditCount).toBe(8);

        // Read sealed settings 5 times to verify hoisted UTF8_DECODER allocates 0 TextDecoder instances
        for (let i = 0; i < 5; i += 1) {
            const rec = await inTx((tx) => readHomeSettingsInTx(tx));
            expect(rec.revision).toBe(1);
        }

        const summary = captured.summary!;
        const auditInserts = countTableVerb(summary, "INSERT", "HomeAdministrationEvent");
        const settingsSelects = countTableVerb(summary, "SELECT", "HomeSettings");
        expect(auditInserts, `HomeAdministrationEvent INSERTs should be 1 batched createMany (got ${auditInserts})`).toBeLessThanOrEqual(1);
        expect(settingsSelects, `HomeSettings SELECTs should drop from 3 to <= 2 with no post-write self-read (got ${settingsSelects})`).toBeLessThanOrEqual(2);
        expect(decoderAllocs, `Per-call TextDecoder allocations should be 0 (got ${decoderAllocs})`).toBe(0);
    });

    it("7. Set-wise portable CASE updates collapse SessionPin reorder (15 -> 1) and AccountDailyCostRollup anonymization (16 -> 2)", async () => {
        const account = await db.account.create({
            data: { publicKey: `w69-case-${randomUUID()}`, encryptionMode: "plain" },
            select: { id: true },
        });
        const sessionIds = Array.from({ length: 15 }, () => randomUUID());
        await db.session.createMany({
            data: sessionIds.map((id, i) => ({
                id,
                accountId: account.id,
                tag: `w69-pin-${i}-${randomUUID()}`,
                encryptionMode: "plain",
                metadata: "{}",
            })),
        });
        await db.sessionPin.createMany({
            data: sessionIds.map((sessionId, i) => ({
                accountId: account.id,
                sessionId,
                listPinned: true,
                railPinned: false,
                sortKey: `a${String(i).padStart(3, "0")}`,
            })),
        });

        const pinCapture = await captureSqlTelemetry(() =>
            inTx((tx) => reorderSessionPinsInTx(tx, {
                accountId: account.id,
                authentication: { kind: "account" } as never,
                request: {
                    scopeKind: "pinned",
                    scopeKey: "pinned",
                    entries: sessionIds.map((sessionId, i) => ({
                        itemKind: "session" as const,
                        itemKey: sessionId,
                        sortKey: `z${String(14 - i).padStart(3, "0")}`,
                    })),
                },
            })),
        );
        expect("orderEntries" in pinCapture.result).toBe(true);
        const updatedPins = await db.sessionPin.findMany({
            where: { accountId: account.id, sessionId: { in: sessionIds } },
            select: { sessionId: true, sortKey: true },
        });
        const pinMap = new Map(updatedPins.map((p) => [p.sessionId, p.sortKey]));
        for (let i = 0; i < sessionIds.length; i += 1) {
            expect(pinMap.get(sessionIds[i]!)).toBe(`z${String(14 - i).padStart(3, "0")}`);
        }
        const pinUpdates = countTableVerb(pinCapture.summary!, "UPDATE", "SessionPin");
        expect(pinUpdates, `SessionPin UPDATEs should be 1 CASE batch (got ${pinUpdates})`).toBeLessThanOrEqual(1);

        // 7b: AccountDailyCostRollup anonymization across 15 days
        await seedOperatorCostRateV1({
            HAPPIER_PLANS__CONFIG: "cloud",
            HAPPIER_COST_RATES__CONFIG: JSON.stringify({
                v: 1,
                voice: {
                    inputPerMillionTokens: 2,
                    cachedInputPerMillionTokens: 0.5,
                    outputPerMillionTokens: 8,
                    sttPerMinute: 0.2,
                    ttsPerMillionCharacters: 10,
                },
                storageUsdPerGiBMonth: 1,
            }),
        });
        const days = Array.from({ length: 15 }, (_, i) => `2026-03-${String(i + 1).padStart(2, "0")}`);
        await db.accountDailyCostRollup.createMany({
            data: days.map((dayKey) => ({
                accountId: account.id,
                dayKey,
                voiceCents: 10,
                totalCents: 10,
                measuredMask: 0,
            })),
        });
        await db.voiceConversation.createMany({
            data: days.map((dayKey) => ({
                accountId: account.id,
                providerId: "fixture",
                providerConversationId: randomUUID(),
                durationSeconds: 60,
                createdAt: new Date(`${dayKey}T12:00:00.000Z`),
                providerUsage: {
                    inputTokens: 1_000_000,
                    cachedInputTokens: 0,
                    outputTokens: 0,
                    sttAudioBytes: 0,
                    ttsCharacters: 0,
                    llmUsageIncomplete: false,
                },
            })),
        });

        const costCapture = await captureSqlTelemetry(() =>
            inTx((tx) => anonymizeAccountDailyCostsInTx(tx, account.id)),
        );
        const rollupUpdates = countTableVerb(costCapture.summary!, "UPDATE", "AccountDailyCostRollup");
        expect(rollupUpdates, `AccountDailyCostRollup UPDATEs should be <= 2 (1 CASE + 1 anonymize, got ${rollupUpdates})`).toBeLessThanOrEqual(2);
    });

    it("8. SQLite P2029 >999-bind cliffs are eliminated across resourceLimits, authenticationEvidence, and homeAdministrationEvents", async () => {
        // 8a: listTeamCredentialUsageLimitsInTx with 1,050 team groups
        const owner = await db.account.create({
            data: { publicKey: `w69-p2029-o-${randomUUID()}`, encryptionMode: "plain" },
            select: { id: true },
        });
        const member = await db.account.create({
            data: { publicKey: `w69-p2029-m-${randomUUID()}`, encryptionMode: "plain" },
            select: { id: true },
        });
        const team = await db.team.create({
            data: { name: `w69-team-${randomUUID()}` },
            select: { id: true },
        });
        await db.teamMembership.create({
            data: { teamId: team.id, accountId: owner.id, role: "owner", status: "active" },
            select: { id: true },
        });
        const memberMembership = await db.teamMembership.create({
            data: { teamId: team.id, accountId: member.id, role: "member", status: "active" },
            select: { id: true },
        });
        const groupIds = Array.from({ length: 1050 }, () => randomUUID());
        for (let i = 0; i < groupIds.length; i += 200) {
            const slice = groupIds.slice(i, i + 200);
            await db.teamGroup.createMany({
                data: slice.map((id, idx) => ({ id, teamId: team.id, name: `g-${i + idx}` })),
            });
            await db.teamGroupMembership.createMany({
                data: slice.map((teamGroupId) => ({
                    teamId: team.id,
                    teamGroupId,
                    teamMembershipId: memberMembership.id,
                })),
            });
        }
        const resource = await db.teamCredentialResource.create({
            data: {
                id: randomUUID(),
                teamId: team.id,
                custodianAccountId: owner.id,
                displayName: "W69 Cred",
                sourceBindingJson: JSON.stringify({ kind: "provider_connection", connectionId: "conn-1" }),
                disclosureCeiling: "brokered_only",
                sessionUsePolicy: "personal_allowed",
                allMembersDeliveryMode: "brokered",
                enabled: true,
            },
            select: { id: true },
        });
        await db.teamCredentialUsageLimit.create({
            data: {
                resourceId: resource.id,
                subjectKind: "team_group",
                subjectId: groupIds[1049]!,
                period: "day",
                metric: "inference_requests",
                maximum: "100",
                enabled: true,
            },
        });

        resetBindTracker();
        const limitsRes = await inTx((tx) => listTeamCredentialUsageLimitsInTx(tx, {
            actorAccountId: member.id,
            resourceId: resource.id,
            limit: 50,
            authentication: {
                env: process.env,
                authenticationAuthority: "present_user",
                authenticationEvidence: [],
            },
        }));
        expect(limitsRes.ok).toBe(true);
        if (limitsRes.ok) {
            expect(limitsRes.limits.length).toBe(1);
            expect(limitsRes.limits[0]!.subjectId).toBe(groupIds[1049]);
        }
        expectPortableBindCeiling("listTeamCredentialUsageLimitsInTx (1050 groups)");

        // 8b: resolveCurrentAuthenticationEvidenceInTx with 1,050 provider identity IDs
        const evidence = Array.from({ length: 1050 }, (_, i) => ({
            kind: "provider" as const,
            providerId: "github",
            identityId: `id-${i}`,
            runtimeFingerprint: "fp-w69",
        }));
        resetBindTracker();
        const resolved = await inTx((tx) => resolveCurrentAuthenticationEvidenceInTx(tx, {
            env: process.env,
            accountId: member.id,
            evidence,
        }));
        expect(Array.isArray(resolved)).toBe(true);
        expectPortableBindCeiling("resolveCurrentAuthenticationEvidenceInTx (1050 identities)");

        // 8c: listHomeAdministrationEventsInTx with >999 distinct accountIds on one page
        await db.homeAdministrationEvent.deleteMany({});
        const eventRows = Array.from({ length: 525 }, (_, i) => ({
            actorKind: "account",
            actorAccountId: `actor-${i}`,
            action: "home.settings.set",
            targetKind: "account",
            targetId: `target-${i}`,
            summary: { secret: false, key: "HAPPIER_HOME_DISPLAY_NAME", from: null, to: `name-${i}` },
        }));
        for (let i = 0; i < eventRows.length; i += 100) {
            await db.homeAdministrationEvent.createMany({ data: eventRows.slice(i, i + 100) });
        }
        resetBindTracker();
        const listed = await inTx((tx) => listHomeAdministrationEventsInTx(tx, { limit: 525 }));
        expect(listed.status).toBe("ok");
        expectPortableBindCeiling("listHomeAdministrationEventsInTx (1050 distinct accountIds)");
    });

    it("9. Over-fetch narrowing: cleanupRejectedArtifactBlobUploads selects only { id, path, reuseKey }", async () => {
        const account = await db.account.create({
            data: { publicKey: `w69-blob-${randomUUID()}`, encryptionMode: "plain" },
            select: { id: true },
        });
        resetBindTracker();
        await cleanupRejectedArtifactBlobUploads(account.id);
        const uploadedFileSelect = observedStatements.find(
            (sql) => sql.includes("SELECT") && sql.includes("UploadedFile"),
        );
        expect(uploadedFileSelect).toBeDefined();
        expect(uploadedFileSelect!).not.toContain("thumbhash");
        expect(uploadedFileSelect!).not.toContain("width");
        expect(uploadedFileSelect!).not.toContain("height");
    });
});
