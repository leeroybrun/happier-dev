-- A removed deployment row can survive deletion of its private content.
PRAGMA defer_foreign_keys=ON;
PRAGMA foreign_keys=OFF;

CREATE TABLE "new_DeploymentTargetLink" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "environmentId" TEXT NOT NULL,
    "revision" INTEGER NOT NULL DEFAULT 1,
    "role" TEXT NOT NULL,
    "sourceKind" TEXT NOT NULL,
    "hostTargetId" TEXT,
    "pluginId" TEXT,
    "contributionLocalId" TEXT,
    "targetKind" TEXT NOT NULL,
    "state" TEXT NOT NULL,
    "machineId" TEXT,
    "installationId" TEXT,
    "activeDeploymentId" TEXT,
    "predecessorTargetLinkId" TEXT,
    "detachedAt" DATETIME,
    "contentArtifactId" TEXT,
    "contentHeaderVersion" INTEGER NOT NULL,
    "contentBodyVersion" INTEGER NOT NULL,
    "createdByAccountId" TEXT NOT NULL,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL,
    "deletedAt" DATETIME,
    CONSTRAINT "DeploymentTargetLink_values_check" CHECK (
        "revision" >= 1 AND "contentHeaderVersion" >= 1 AND "contentBodyVersion" >= 1
        AND "state" IN ('none', 'configured', 'provisioned', 'deployed', 'detached')
        AND (
            ("sourceKind" = 'host' AND "role" = 'runtime' AND "targetKind" = 'ownServer'
                AND "hostTargetId" IS NOT NULL
                AND "pluginId" IS NULL AND "contributionLocalId" IS NULL)
            OR ("sourceKind" = 'plugin' AND "role" IN ('runtime', 'data')
                AND "hostTargetId" IS NULL AND LENGTH(TRIM("targetKind")) > 0
                AND "pluginId" IS NOT NULL AND LENGTH(TRIM("pluginId")) > 0
                AND "contributionLocalId" IS NOT NULL AND LENGTH(TRIM("contributionLocalId")) > 0)
        )
    ),
    CONSTRAINT "DeploymentTargetLink_environmentId_fkey" FOREIGN KEY ("environmentId") REFERENCES "DeploymentEnvironment"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "DeploymentTargetLink_activeDeploymentId_fkey" FOREIGN KEY ("activeDeploymentId") REFERENCES "Deployment"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "DeploymentTargetLink_contentArtifactId_fkey" FOREIGN KEY ("contentArtifactId") REFERENCES "Artifact"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "DeploymentTargetLink_createdByAccountId_fkey" FOREIGN KEY ("createdByAccountId") REFERENCES "Account"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "DeploymentTargetLink_predecessorTargetLinkId_fkey" FOREIGN KEY ("predecessorTargetLinkId") REFERENCES "DeploymentTargetLink"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "DeploymentTargetLink_machineId_fkey" FOREIGN KEY ("machineId") REFERENCES "Machine"("id") ON DELETE RESTRICT ON UPDATE CASCADE
);
INSERT INTO "new_DeploymentTargetLink" ("id", "environmentId", "revision", "role", "sourceKind", "hostTargetId", "pluginId", "contributionLocalId", "targetKind", "state", "machineId", "installationId", "activeDeploymentId", "predecessorTargetLinkId", "detachedAt", "contentArtifactId", "contentHeaderVersion", "contentBodyVersion", "createdByAccountId", "createdAt", "updatedAt", "deletedAt") SELECT "id", "environmentId", "revision", "role", "sourceKind", "hostTargetId", "pluginId", "contributionLocalId", "targetKind", "state", "machineId", "installationId", "activeDeploymentId", "predecessorTargetLinkId", "detachedAt", "contentArtifactId", "contentHeaderVersion", "contentBodyVersion", "createdByAccountId", "createdAt", "updatedAt", "deletedAt" FROM "DeploymentTargetLink";
DROP TABLE "DeploymentTargetLink";
ALTER TABLE "new_DeploymentTargetLink" RENAME TO "DeploymentTargetLink";
CREATE INDEX "DeploymentTargetLink_environmentId_role_deletedAt_id_idx" ON "DeploymentTargetLink"("environmentId", "role", "deletedAt", "id");
CREATE INDEX "DeploymentTargetLink_machineId_deletedAt_id_idx" ON "DeploymentTargetLink"("machineId", "deletedAt", "id");
CREATE INDEX "DeploymentTargetLink_pluginId_contributionLocalId_idx" ON "DeploymentTargetLink"("pluginId", "contributionLocalId");
CREATE INDEX "DeploymentTargetLink_contentArtifactId_idx" ON "DeploymentTargetLink"("contentArtifactId");

CREATE TABLE "new_DeploymentDomain" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "environmentId" TEXT NOT NULL,
    "targetLinkId" TEXT NOT NULL,
    "revision" INTEGER NOT NULL DEFAULT 1,
    "state" TEXT NOT NULL,
    "capturedPlacements" JSONB,
    "contentArtifactId" TEXT,
    "contentHeaderVersion" INTEGER NOT NULL,
    "contentBodyVersion" INTEGER NOT NULL,
    "createdByAccountId" TEXT NOT NULL,
    "observedAt" DATETIME,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL,
    "deletedAt" DATETIME,
    CONSTRAINT "DeploymentDomain_values_check" CHECK ("revision" >= 1 AND "contentHeaderVersion" >= 1 AND "contentBodyVersion" >= 1 AND "state" IN ('pending', 'applying', 'active', 'warning', 'failed', 'removing')),
    CONSTRAINT "DeploymentDomain_environmentId_fkey" FOREIGN KEY ("environmentId") REFERENCES "DeploymentEnvironment" ("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "DeploymentDomain_targetLinkId_fkey" FOREIGN KEY ("targetLinkId") REFERENCES "DeploymentTargetLink" ("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "DeploymentDomain_contentArtifactId_fkey" FOREIGN KEY ("contentArtifactId") REFERENCES "Artifact" ("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "DeploymentDomain_createdByAccountId_fkey" FOREIGN KEY ("createdByAccountId") REFERENCES "Account" ("id") ON DELETE RESTRICT ON UPDATE CASCADE
);
INSERT INTO "new_DeploymentDomain" ("id", "environmentId", "targetLinkId", "revision", "state", "capturedPlacements", "contentArtifactId", "contentHeaderVersion", "contentBodyVersion", "createdByAccountId", "observedAt", "createdAt", "updatedAt", "deletedAt") SELECT "id", "environmentId", "targetLinkId", "revision", "state", "capturedPlacements", "contentArtifactId", "contentHeaderVersion", "contentBodyVersion", "createdByAccountId", "observedAt", "createdAt", "updatedAt", "deletedAt" FROM "DeploymentDomain";
DROP TABLE "DeploymentDomain";
ALTER TABLE "new_DeploymentDomain" RENAME TO "DeploymentDomain";
CREATE INDEX "DeploymentDomain_environmentId_deletedAt_id_idx" ON "DeploymentDomain"("environmentId", "deletedAt", "id");
CREATE INDEX "DeploymentDomain_environmentId_state_id_idx" ON "DeploymentDomain"("environmentId", "state", "id");
CREATE INDEX "DeploymentDomain_contentArtifactId_idx" ON "DeploymentDomain"("contentArtifactId" ASC);

CREATE TABLE "new_DeploymentEnvironment" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "projectSourceId" TEXT NOT NULL,
    "createdByAccountId" TEXT NOT NULL,
    "revision" INTEGER NOT NULL DEFAULT 1,
    "protection" TEXT NOT NULL,
    "purpose" TEXT NOT NULL,
    "previewTemplateEnvironmentId" TEXT,
    "previewRepositoryId" TEXT,
    "previewPullRequestId" TEXT,
    "previewTargetLinkId" TEXT,
    "previewCompanionOfEnvironmentId" TEXT,
    "deployerMode" TEXT NOT NULL,
    "dataEditorMode" TEXT NOT NULL DEFAULT 'off',
    "dataAgentAccess" TEXT NOT NULL DEFAULT 'read',
    "controllerMachineId" TEXT,
    "buildMachineId" TEXT,
    "edgeMachineId" TEXT,
    "telemetryMachineId" TEXT,
    "telemetryTokenHash" TEXT,
    "telemetryPendingTokenHash" TEXT,
    "telemetryPendingTargetLinkId" TEXT,
    "telemetryPendingTargetLinkRevision" INTEGER,
    "telemetryMetricsEnabled" BOOLEAN NOT NULL DEFAULT false,
    "telemetryAppLlmCostEnabled" BOOLEAN NOT NULL DEFAULT false,
    "telemetryExceptionsEnabled" BOOLEAN NOT NULL DEFAULT false,
    "telemetryEventsEnabled" BOOLEAN NOT NULL DEFAULT false,
    "analyticsPublicKeyHash" TEXT,
    "runtimeTargetLinkId" TEXT,
    "pendingDeployContent" JSONB,
    "referencedSavedSecretRevisions" JSONB,
    "contentArtifactId" TEXT,
    "contentHeaderVersion" INTEGER NOT NULL,
    "contentBodyVersion" INTEGER NOT NULL,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL,
    "deletedAt" DATETIME,
    FOREIGN KEY ("contentArtifactId") REFERENCES "Artifact" ("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    FOREIGN KEY ("runtimeTargetLinkId") REFERENCES "DeploymentTargetLink" ("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    FOREIGN KEY ("telemetryMachineId") REFERENCES "Machine" ("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    FOREIGN KEY ("edgeMachineId") REFERENCES "Machine" ("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    FOREIGN KEY ("buildMachineId") REFERENCES "Machine" ("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    FOREIGN KEY ("controllerMachineId") REFERENCES "Machine" ("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    FOREIGN KEY ("previewCompanionOfEnvironmentId") REFERENCES "DeploymentEnvironment" ("id") ON DELETE RESTRICT ON UPDATE RESTRICT,
    FOREIGN KEY ("previewTargetLinkId") REFERENCES "DeploymentTargetLink" ("id") ON DELETE RESTRICT ON UPDATE RESTRICT,
    FOREIGN KEY ("previewRepositoryId") REFERENCES "ProjectSource" ("id") ON DELETE RESTRICT ON UPDATE RESTRICT,
    FOREIGN KEY ("previewTemplateEnvironmentId") REFERENCES "DeploymentEnvironment" ("id") ON DELETE RESTRICT ON UPDATE RESTRICT,
    FOREIGN KEY ("createdByAccountId") REFERENCES "Account" ("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    FOREIGN KEY ("projectSourceId") REFERENCES "ProjectSource" ("id") ON DELETE RESTRICT ON UPDATE CASCADE
);
INSERT INTO "new_DeploymentEnvironment" ("buildMachineId", "contentArtifactId", "contentBodyVersion", "contentHeaderVersion", "controllerMachineId", "createdAt", "createdByAccountId", "dataAgentAccess", "dataEditorMode", "deletedAt", "deployerMode", "edgeMachineId", "id", "pendingDeployContent", "previewCompanionOfEnvironmentId", "previewPullRequestId", "previewRepositoryId", "previewTargetLinkId", "previewTemplateEnvironmentId", "projectSourceId", "protection", "purpose", "referencedSavedSecretRevisions", "revision", "runtimeTargetLinkId", "telemetryAppLlmCostEnabled", "telemetryExceptionsEnabled", "telemetryMachineId", "telemetryMetricsEnabled", "telemetryPendingTargetLinkId", "telemetryPendingTargetLinkRevision", "telemetryPendingTokenHash", "telemetryTokenHash", "updatedAt") SELECT "buildMachineId", "contentArtifactId", "contentBodyVersion", "contentHeaderVersion", "controllerMachineId", "createdAt", "createdByAccountId", "dataAgentAccess", "dataEditorMode", "deletedAt", "deployerMode", "edgeMachineId", "id", "pendingDeployContent", "previewCompanionOfEnvironmentId", "previewPullRequestId", "previewRepositoryId", "previewTargetLinkId", "previewTemplateEnvironmentId", "projectSourceId", "protection", "purpose", "referencedSavedSecretRevisions", "revision", "runtimeTargetLinkId", "telemetryAppLlmCostEnabled", "telemetryExceptionsEnabled", "telemetryMachineId", "telemetryMetricsEnabled", "telemetryPendingTargetLinkId", "telemetryPendingTargetLinkRevision", "telemetryPendingTokenHash", "telemetryTokenHash", "updatedAt" FROM "DeploymentEnvironment";
DROP TABLE "DeploymentEnvironment";
ALTER TABLE "new_DeploymentEnvironment" RENAME TO "DeploymentEnvironment";
CREATE INDEX "DeploymentEnvironment_contentArtifactId_idx" ON "DeploymentEnvironment"("contentArtifactId" ASC);
CREATE INDEX "DeploymentEnvironment_preview_scope_idx" ON "DeploymentEnvironment"("previewPullRequestId" ASC, "purpose" ASC, "deletedAt" ASC, "id" ASC);
CREATE INDEX "DeploymentEnvironment_telemetryMachineId_deletedAt_id_idx" ON "DeploymentEnvironment"("telemetryMachineId" ASC, "deletedAt" ASC, "id" ASC);
CREATE INDEX "DeploymentEnvironment_edgeMachineId_deletedAt_id_idx" ON "DeploymentEnvironment"("edgeMachineId" ASC, "deletedAt" ASC, "id" ASC);
CREATE INDEX "DeploymentEnvironment_buildMachineId_deletedAt_id_idx" ON "DeploymentEnvironment"("buildMachineId" ASC, "deletedAt" ASC, "id" ASC);
CREATE INDEX "DeploymentEnvironment_controllerMachineId_deletedAt_id_idx" ON "DeploymentEnvironment"("controllerMachineId" ASC, "deletedAt" ASC, "id" ASC);
CREATE INDEX "DeploymentEnvironment_projectSourceId_deletedAt_id_idx" ON "DeploymentEnvironment"("projectSourceId" ASC, "deletedAt" ASC, "id" ASC);
CREATE UNIQUE INDEX "DeploymentEnvironment_runtimeTargetLinkId_key" ON "DeploymentEnvironment"("runtimeTargetLinkId" ASC);
CREATE UNIQUE INDEX "DeploymentEnvironment_previewCompanionOfEnvironmentId_key" ON "DeploymentEnvironment"("previewCompanionOfEnvironmentId" ASC);

PRAGMA foreign_keys=ON;
PRAGMA defer_foreign_keys=OFF;
