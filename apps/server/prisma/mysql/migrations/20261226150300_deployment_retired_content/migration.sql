-- A removed deployment row can survive deletion of its private content.
ALTER TABLE `DeploymentTargetLink`
    DROP FOREIGN KEY `DeploymentTargetLink_contentArtifactId_fkey`;
ALTER TABLE `DeploymentTargetLink`
    MODIFY COLUMN `contentArtifactId` VARCHAR(191) COLLATE utf8mb4_unicode_ci NULL,
    ADD CONSTRAINT `DeploymentTargetLink_contentArtifactId_fkey` FOREIGN KEY (`contentArtifactId`) REFERENCES `Artifact` (`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE `DeploymentDomain`
    DROP FOREIGN KEY `DeploymentDomain_contentArtifactId_fkey`;
ALTER TABLE `DeploymentDomain`
    MODIFY COLUMN `contentArtifactId` VARCHAR(191) COLLATE utf8mb4_unicode_ci NULL,
    ADD CONSTRAINT `DeploymentDomain_contentArtifactId_fkey` FOREIGN KEY (`contentArtifactId`) REFERENCES `Artifact` (`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE `DeploymentEnvironment`
    DROP FOREIGN KEY `DeploymentEnvironment_contentArtifactId_fkey`;
ALTER TABLE `DeploymentEnvironment`
    MODIFY COLUMN `contentArtifactId` VARCHAR(191) COLLATE utf8mb4_unicode_ci NULL,
    ADD CONSTRAINT `DeploymentEnvironment_contentArtifactId_fkey` FOREIGN KEY (`contentArtifactId`) REFERENCES `Artifact` (`id`) ON DELETE RESTRICT ON UPDATE CASCADE;
