import { ArtifactOwnerV1Schema } from '../artifacts/artifactOwnerV1.js';
import { DEPLOYMENT_ENVIRONMENT_ARTIFACT_KIND_V1 } from '../artifacts/deploymentArtifactKindsV1.js';
import { AutomationEventAdmitDefinitionSelectorV1Schema } from '../automations/automationEventAdmissionSelectorV1.js';
import { XWING_DRAFT11_PUBLIC_KEY_BYTES } from '../crypto/encryptedDataKeyEnvelopeFormatV1.js';
import { lazyZodSchema } from '../lazyZodSchema.js';
import { canonicalMachineInstallationKeySchema, MachineInstallationIdentifierSchema } from '../machines/identity/installationKeySchemas.js';
import { DeploymentRetainPreviousDeploymentsV1Schema } from '../projects/deploymentCreationDefaultsV1.js';
import { WorkflowRunIdV1Schema } from '../workflows/workflowIdsV1.js';
import { z } from '../zodRuntimePolicy.js';
import { readDeploymentArtifactContentV1, readDeploymentArtifactHeaderV1, type RetainedDeploymentArtifactContentReferenceV1,
    type DeploymentArtifactDocumentV1, type DeploymentArtifactHeaderV1, type DeploymentArtifactReadResultV1 } from './deploymentArtifactContentReferenceV1.js';
import { EnvironmentSecretAnchorV1Schema } from './environmentSecretAnchorV1.js';
import { DeploymentEnvironmentHeaderV1Schema, hasCompleteDeploymentPreviewRelationV1 } from './deploymentHeadersV1.js';
import { deploymentStoredContentV1Schema } from './deploymentStoredContentV1.js';
import { DeploymentEnvironmentBackupV1Schema } from './deploymentBackupActionsV1.js';
import { DeploymentEnvironmentTemplateProvenanceV1Schema } from './deploymentEnvironmentTemplateProvenanceV1.js';
import { DeploymentPreviewProvenanceV1Schema } from './deploymentPreviewProvenanceV1.js';
import { DeploymentPreviewTemplateV1Schema } from './deploymentPreviewTemplateV1.js';
import { DeploymentEventsPublicKeyV1Schema, DeploymentSavedHealthWatcherPinV1Schema, DeploymentTelemetryCapabilitiesV1Schema,
    DeploymentTelemetryCollectorPinV1Schema, DeploymentTelemetryFunnelV1Schema } from './deploymentTelemetryV1.js';
import { DeploymentEnvironmentIntendedPlatformV1Schema, DeploymentFolderDefinitionV1Schema, DeploymentIngressV1Schema, DeploymentPendingDeployV1Schema,
    DeploymentRepositoryDefinitionV1Schema, DeploymentStoredDefinitionV1Schema, DeploymentTextV1Schema as text,
    EnvironmentSecretBindingStoredReadV1Schema, EnvironmentSecretBindingV1Schema, environmentSecretBindingIdentityV1,
    OwnServerEnvironmentConfigurationV1Schema, type EnvironmentSecretBindingV1 } from './storedAppInputV1.js';

export const DeploymentEnvironmentDefinitionV1Schema = lazyZodSchema(() => z.discriminatedUnion('kind', [
    DeploymentRepositoryDefinitionV1Schema,
    DeploymentStoredDefinitionV1Schema,
    DeploymentFolderDefinitionV1Schema,
]));
export type DeploymentEnvironmentDefinitionV1 = z.infer<typeof DeploymentEnvironmentDefinitionV1Schema>;

export const DEPLOYMENT_SECRET_RECIPIENTS_ACCOUNT_SCOPED_BLOB_KIND_V1 = 'deployment_secret_recipients' as const;
/** Other people's computers that one person sent this Environment's secrets to, with the exact key that was used. */
export const DeploymentConfirmedSecretRecipientsV1Schema = lazyZodSchema(() => z.strictObject({
    homeId: text, environmentId: text,
    recipients: z.array(z.strictObject({ machineId: text, installationId: MachineInstallationIdentifierSchema,
        installationXWingPublicKey: canonicalMachineInstallationKeySchema(XWING_DRAFT11_PUBLIC_KEY_BYTES) })),
}));
export type DeploymentConfirmedSecretRecipientsV1 = z.infer<typeof DeploymentConfirmedSecretRecipientsV1Schema>;

const environmentContentShape = () => ({
    name: text, retainPreviousDeployments: DeploymentRetainPreviousDeploymentsV1Schema,
    definition: DeploymentEnvironmentDefinitionV1Schema, bindings: z.array(EnvironmentSecretBindingV1Schema),
    /** Presentation of a saved draft, until a runtime Link records the actual target. */
    intendedPlatform: DeploymentEnvironmentIntendedPlatformV1Schema,
    ownServer: z.optional(OwnServerEnvironmentConfigurationV1Schema),
    ingress: z.optional(DeploymentIngressV1Schema),
    /** Vendor-acknowledged creation of the Environment's shared tunnel. */
    cloudflareTunnels: z.optional(z.array(z.strictObject({ accountId: text, tunnelId: text }))),
    backup: z.optional(DeploymentEnvironmentBackupV1Schema),
    telemetry: z.optional(DeploymentTelemetryCapabilitiesV1Schema),
    telemetryFunnel: z.optional(DeploymentTelemetryFunnelV1Schema),
    eventsPublicKey: z.optional(DeploymentEventsPublicKeyV1Schema),
    /** The selected collector's installation key, pinned by the telemetry writer so readers need not trust Home for it. */
    telemetryCollector: z.optional(DeploymentTelemetryCollectorPinV1Schema),
    /**
     * Lets a Workflow send to the same computers. Only the bindings writer adds to it, when a person saves. Everyone
     * who holds this content's key can write here, so each list is sealed with its own Account's secret.
     */
    confirmedSecretRecipients: z.optional(z.array(z.strictObject({ accountId: text, c: text }))),
    /** Encrypted content only. Every later save keeps it; a template, a repository file and a copy never carry it. */
    secretAnchor: z.optional(EnvironmentSecretAnchorV1Schema),
    savedHealthWatcherPins: z.optional(z.array(DeploymentSavedHealthWatcherPinV1Schema)),
    template: z.optional(DeploymentEnvironmentTemplateProvenanceV1Schema),
    previewTemplate: z.optional(DeploymentPreviewTemplateV1Schema),
    previewProvenance: z.optional(DeploymentPreviewProvenanceV1Schema),
    /** The fork Create's admitted Event source, retained with its exact head for approval replay. */
    previewSourceEnrollment: z.optional(AutomationEventAdmitDefinitionSelectorV1Schema),
    /** Whose template an automatic Create was admitted for, retained for its later reads and approval replay. */
    previewTemplateOwner: z.optional(ArtifactOwnerV1Schema),
    /** Existing Workflow custody locates the authenticated branch-create captures on PR close. */
    previewCreationRunId: z.optional(WorkflowRunIdV1Schema),
});
const uniqueBindings = z.refine<{ bindings: readonly EnvironmentSecretBindingV1[] }>((content) =>
    new Set(content.bindings.map(environmentSecretBindingIdentityV1)).size === content.bindings.length,
    { message: 'Binding purpose identities must be unique.' });
const uniqueGrantRefs = z.refine<{ bindings: readonly EnvironmentSecretBindingV1[] }>((content) => {
    const refs = content.bindings.flatMap(binding => binding.purpose === 'variable' && binding.grantRef ? [binding.grantRef] : []);
    return new Set(refs).size === refs.length;
}, { message: 'Variable Machine-grant references must be unique.' });
export const DeploymentEnvironmentContentV1Schema = lazyZodSchema(() => z.strictObject(environmentContentShape()).check(uniqueBindings, uniqueGrantRefs));
/** The stored read boundary preserves legacy bindings; a new content write still requires opaque references. */
export const DeploymentEnvironmentContentStoredReadV1Schema = lazyZodSchema(() => z.strictObject({ ...environmentContentShape(),
    bindings: z.array(EnvironmentSecretBindingStoredReadV1Schema) }).check(uniqueBindings, uniqueGrantRefs));
export type DeploymentEnvironmentContentV1 = z.infer<typeof DeploymentEnvironmentContentStoredReadV1Schema>;

export function readDeploymentEnvironmentArtifactHeaderV1(reference: RetainedDeploymentArtifactContentReferenceV1,
    artifact: DeploymentArtifactHeaderV1 | null) {
    return readDeploymentArtifactHeaderV1(reference, artifact, DEPLOYMENT_ENVIRONMENT_ARTIFACT_KIND_V1);
}

export function readDeploymentEnvironmentArtifactV1(reference: RetainedDeploymentArtifactContentReferenceV1,
    artifact: DeploymentArtifactDocumentV1 | null): DeploymentArtifactReadResultV1<DeploymentEnvironmentContentV1> {
    return readDeploymentArtifactContentV1(reference, artifact, DEPLOYMENT_ENVIRONMENT_ARTIFACT_KIND_V1, DeploymentEnvironmentContentStoredReadV1Schema);
}

export const DeploymentEnvironmentStoredContentV1Schema = lazyZodSchema(() => deploymentStoredContentV1Schema(DeploymentEnvironmentContentStoredReadV1Schema));
export type DeploymentEnvironmentStoredContentV1 = z.infer<typeof DeploymentEnvironmentStoredContentV1Schema>;

export const DeploymentEnvironmentV1Schema = lazyZodSchema(() => {
    const { contentArtifactId: _contentArtifactId, contentHeaderVersion: _contentHeaderVersion,
        contentBodyVersion: _contentBodyVersion, ...deploymentEnvironmentMetadataShape } = DeploymentEnvironmentHeaderV1Schema.shape;
    return z.strictObject({
        ...deploymentEnvironmentMetadataShape,
        content: DeploymentEnvironmentStoredContentV1Schema,
        pendingDeploy: z.optional(DeploymentPendingDeployV1Schema),
    }).check(z.refine(hasCompleteDeploymentPreviewRelationV1,
        { message: 'Preview relationships are complete and absent on standard Environments.' }));
});
export type DeploymentEnvironmentV1 = z.infer<typeof DeploymentEnvironmentV1Schema>;
