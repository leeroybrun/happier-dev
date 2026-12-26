import { z } from '../zodRuntimePolicy.js';
import { lazyZodSchema } from '../lazyZodSchema.js';
import { hasDeploymentContentUnlessRemovedV1, RetainedDeploymentArtifactContentReferenceV1Schema } from './deploymentArtifactContentReferenceV1.js';
import { DeploymentIdentifierV1Schema, DeploymentRevisionV1Schema, DeploymentTimestampV1Schema } from './deploymentIdentifiersV1.js';

export const DeploymentTargetLinkMachineV1Schema = lazyZodSchema(() => z.strictObject({
  machineId: DeploymentIdentifierV1Schema, installationId: DeploymentIdentifierV1Schema,
}));
export const deploymentHostTargetSourceV1Schema = lazyZodSchema(() => z.strictObject({
  kind: z.literal('host'), id: DeploymentIdentifierV1Schema,
}));
export const deploymentPluginTargetSourceV1Schema = lazyZodSchema(() => z.strictObject({
  kind: z.literal('plugin'), contribution: z.strictObject({
    pluginId: DeploymentIdentifierV1Schema, localId: DeploymentIdentifierV1Schema,
  }),
}));
export const DeploymentTargetSourceV1Schema = lazyZodSchema(() => z.discriminatedUnion('kind', [
  deploymentHostTargetSourceV1Schema,
  deploymentPluginTargetSourceV1Schema,
]));
export const DeploymentTargetLinkMemberV1Schema = lazyZodSchema(() => z.extend(DeploymentTargetLinkMachineV1Schema, {
  state: z.enum(['joining', 'active']),
}));
export const DeploymentTargetLinkMetadataV1Schema = lazyZodSchema(() => z.strictObject({
  v: z.literal(1), id: DeploymentIdentifierV1Schema, environmentId: DeploymentIdentifierV1Schema,
  revision: DeploymentRevisionV1Schema, role: z.enum(['runtime', 'data']), source: DeploymentTargetSourceV1Schema,
  targetKind: DeploymentIdentifierV1Schema, state: z.enum(['none', 'configured', 'provisioned', 'deployed', 'detached']),
  machines: z.array(DeploymentIdentifierV1Schema),
  members: z.array(DeploymentTargetLinkMemberV1Schema),
  machineId: z.optional(DeploymentIdentifierV1Schema), installationId: z.optional(DeploymentIdentifierV1Schema),
  activeDeploymentId: z.optional(DeploymentIdentifierV1Schema), predecessorTargetLinkId: z.optional(DeploymentIdentifierV1Schema),
  createdByAccountId: DeploymentIdentifierV1Schema,
  createdAtMs: DeploymentTimestampV1Schema, updatedAtMs: DeploymentTimestampV1Schema,
  deletedAtMs: z.optional(DeploymentTimestampV1Schema), detachedAtMs: z.optional(DeploymentTimestampV1Schema),
}).check(z.refine(link => new Set(link.machines).size === link.machines.length
  && link.machines.length === link.members.length
  && link.members.every((member, index) => member.machineId === link.machines[index]),
  { message: 'Runtime membership must project one ordered unique relation.' }),
  z.refine(link => link.source.kind === 'host'
    ? link.role === 'runtime' && link.targetKind === 'ownServer' && (link.deletedAtMs !== undefined || link.machines.length > 0)
      && link.machineId === undefined && link.installationId === undefined
    : link.machines.length === 0 && link.members.length === 0
      && (link.machineId === undefined) === (link.installationId === undefined),
  { message: 'Own-server membership and plugin scalar placement are distinct target arms.' })));
export const DeploymentTargetLinkHeaderV1Schema = lazyZodSchema(() => z.extend(DeploymentTargetLinkMetadataV1Schema,
  RetainedDeploymentArtifactContentReferenceV1Schema.shape).check(z.refine(hasDeploymentContentUnlessRemovedV1,
    { message: 'A live Target requires content.' })));
export type DeploymentTargetLinkHeaderV1 = z.infer<typeof DeploymentTargetLinkHeaderV1Schema>;
