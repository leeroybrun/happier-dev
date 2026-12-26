-- A removed deployment row can survive deletion of its private content.
ALTER TABLE "DeploymentTargetLink" ALTER COLUMN "contentArtifactId" DROP NOT NULL;

ALTER TABLE "DeploymentDomain" ALTER COLUMN "contentArtifactId" DROP NOT NULL;

ALTER TABLE "DeploymentEnvironment" ALTER COLUMN "contentArtifactId" DROP NOT NULL;
