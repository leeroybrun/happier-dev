import { z } from '../zodRuntimePolicy.js';
import { lazyZodSchema } from '../lazyZodSchema.js';
import { DeploymentIdentifierV1Schema } from './deploymentIdentifiersV1.js';

export const deploymentTeardownVolumeKey = (machineId: string | undefined, name: string) => JSON.stringify([machineId, name]);

/** Deliberate data deletion is confirmed once at the Action input boundary. */
export const DeploymentTeardownVolumesV1Schema = lazyZodSchema(() => z.array(z.discriminatedUnion('disposition', [
    z.strictObject({ machineId: DeploymentIdentifierV1Schema, name: DeploymentIdentifierV1Schema, disposition: z.literal('keep') }),
    z.strictObject({ machineId: DeploymentIdentifierV1Schema, name: DeploymentIdentifierV1Schema, disposition: z.literal('delete'), confirmation: z.string() })
        .check(z.refine(value => value.confirmation === value.name, { message: 'Type the exact volume name to delete it.' })),
])).check(z.refine(values => new Set(values.map(value => deploymentTeardownVolumeKey(value.machineId, value.name))).size === values.length,
    { message: 'Choose each volume once.' })));
export type DeploymentTeardownVolumesV1 = z.infer<typeof DeploymentTeardownVolumesV1Schema>;
/** Native preview provision retains only its observed database volume identities. */
export const DeploymentPreviewCleanupV1Schema = lazyZodSchema(() => z.strictObject({
    machines: z.array(DeploymentIdentifierV1Schema).check(z.minLength(1),
        z.refine(values => new Set(values).size === values.length)),
    volumes: DeploymentTeardownVolumesV1Schema.check(z.refine(values => values.every(value => value.disposition === 'delete'))),
}).check(z.refine(value => value.volumes.every(volume => value.machines.includes(volume.machineId)))));
export type DeploymentPreviewCleanupV1 = z.infer<typeof DeploymentPreviewCleanupV1Schema>;
export const DeploymentTeardownPreviewV1Schema = lazyZodSchema(() => z.strictObject({
    ok: z.literal(true), kind: z.literal('preview'),
    /** Services from the native activation inventory, when it owns the removal scope. */
    services: z.optional(z.array(DeploymentIdentifierV1Schema)),
    /** `anonymous`: image VOLUME data Docker created without a name; kept unless the person selects it. */
    volumes: z.array(z.strictObject({ name: DeploymentIdentifierV1Schema, machineId: DeploymentIdentifierV1Schema,
        anonymous: z.optional(z.literal(true)) })),
}));
export type DeploymentTeardownPreviewV1 = z.infer<typeof DeploymentTeardownPreviewV1Schema>;
