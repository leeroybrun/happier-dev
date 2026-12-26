import { createActionExecuteFailureError } from '@happier-dev/protocol/actions/actionExecutionResult';
import { withActionFailureCauseDiagnostic } from '@happier-dev/protocol/actions/executor/actionFailureDiagnostic';
import type { DeploymentEnvironmentDetailV1 } from '@happier-dev/deployments/contracts/v1';
import { requireOpenedDeploymentEnvironmentForHost } from '../../readEnvironmentForHost';
import type { DeploymentTeardownResourceV1 } from '@happier-dev/protocol/deployments/deploymentTeardownContentV1';
import { DeploymentPreviewCleanupV1Schema, type DeploymentPreviewCleanupV1 } from '@happier-dev/protocol/deployments/deploymentActionsV1';
import type { NativeComposeActivatedProject, NativeComposeProjectRender } from '@/daemon/local/services/launch/nativeComposeLifecycle';
import { readEarlierRestoreCopiesV1 } from '@happier-dev/deployments';
import { readNativeComposeProjectAnonymousVolumeNames, readNativeComposeProjectVolumeNames, readNativeComposeReplacedVolumes, selectNativeComposePreviewVolumeNames,
    settleNativeComposeVolumeRemoval, throwNativeComposeVolumeObservationUnavailable } from '@/daemon/local/services/launch/nativeComposeVolumes';

export type TeardownNativeRun = Parameters<typeof readNativeComposeProjectVolumeNames>[0]['run'];

export function isOwnServerPreviewDataEnvironment(environment: DeploymentEnvironmentDetailV1['environment']): boolean {
    return environment.purpose === 'preview' || environment.previewCompanionOfEnvironmentId !== undefined;
}

/** Teardown data: a person keeps or deletes each one; unselected data always stays. */
export type OwnServerTeardownVolume = DeploymentTeardownResourceV1 & { anonymous?: true };

/**
 * Compose labels, rather than caller supplied names or prefixes, own named volume membership.
 * Unnamed image data joins the inventory through the project's containers that mount it.
 */
export async function readOwnServerTeardownVolumes(input: Readonly<{
    projects: Iterable<string>; machineId: string; run: TeardownNativeRun;
    activatedVolumes?: readonly string[];
    adopted?: Readonly<{ containerIds: readonly string[]; namedVolumes: readonly string[]; externalVolumes: readonly string[] }>;
}>): Promise<OwnServerTeardownVolume[]> {
    const projects = new Set(input.projects);
    const [names, anonymous] = await Promise.all([readNativeComposeProjectVolumeNames({ ...input, projects }),
        readNativeComposeProjectAnonymousVolumeNames({ projects, run: input.run, containerIds: input.adopted?.containerIds })]);
    const ownedNames = input.adopted?.namedVolumes;
    const named = ownedNames ? names.filter(name => ownedNames.includes(name)) : names;
    const volume = (id: string) => ({ id, kind: 'data' as const, machineId: input.machineId, ownership: 'owned' as const, disposition: 'retain' as const });
    return [...named.map(volume), ...anonymous.filter(id => !names.includes(id) && !input.adopted?.externalVolumes.includes(id))
        .map(id => ({ ...volume(id), anonymous: true as const }))];
}

/** Capture only mounted named PostgreSQL data from this preview's admitted provision. */
export async function readOwnServerPreviewCleanup(input: Readonly<{
    environment: DeploymentEnvironmentDetailV1;
    services?: readonly string[];
    render: Pick<NativeComposeProjectRender, 'projectName' | 'review'> & Partial<Pick<NativeComposeProjectRender, 'namedVolumes'>>;
    activation: Pick<NativeComposeActivatedProject, 'nativeIdsForService'>;
    machineId: string;
    run: TeardownNativeRun;
}>): Promise<DeploymentPreviewCleanupV1 | undefined> {
    const content = requireOpenedDeploymentEnvironmentForHost(input.environment).content;
    const dataServices = new Set(content.template?.data?.filter(data => data.engine === 'postgres').map(data => data.service));
    if (!isOwnServerPreviewDataEnvironment(input.environment.environment) || !input.services?.length
        || input.services.length !== dataServices.size || !input.services.every(service => dataServices.has(service))) return undefined;
    const dataTargets = new Map(input.services.map(service => [service,
        new Set(content.template?.volumes?.filter(volume => volume.service === service && volume.persistent)
            .map(volume => volume.target))]));
    const targets = input.render.review.services.filter(service => dataServices.has(service.name)).flatMap(service =>
        service.mounts.flatMap(mount => mount.type === 'volume' && mount.source && mount.target && !mount.readOnly
            && dataTargets.get(service.name)?.has(mount.target)
            ? [{ service: service.name, target: mount.target }] : []));
    const expected = new Map(input.services.flatMap(service => input.activation.nativeIdsForService(service).map(id => [id, service] as const)));
    if (!expected.size) return throwNativeComposeVolumeObservationUnavailable();
    const inspected = await input.run(['inspect', '--type', 'container', ...expected.keys()]);
    if (inspected.exitCode !== 0) return throwNativeComposeVolumeObservationUnavailable(inspected.stderr);
    let rows: unknown;
    try { rows = JSON.parse(inspected.stdout); }
    catch (error) { throw withActionFailureCauseDiagnostic(createActionExecuteFailureError({ ok: false,
        errorCode: 'volume_observation_unavailable', error: 'volume_observation_unavailable' }),
        error, 'deployment.teardown.preview_volume_parse'); }
    const ownedNames = await readNativeComposeProjectVolumeNames({ projects: [input.render.projectName], run: input.run,
        activatedVolumes: input.render.namedVolumes?.map(binding => binding.physicalName) });
    const mounted = selectNativeComposePreviewVolumeNames({ projectName: input.render.projectName, targets, expected, observations: rows, ownedNames });
    // What restores of this data replaced goes with it.
    const replaced = mounted.length ? await readNativeComposeReplacedVolumes({ project: input.render.projectName, run: input.run }) : {};
    const names = [...new Set(mounted.flatMap(name => [name, ...readEarlierRestoreCopiesV1(name, replaced).flatMap(copy => copy.external ? [] : [copy.name])]))];
    return DeploymentPreviewCleanupV1Schema.parse({ machines: [input.machineId], volumes: names
        .map(name => ({ machineId: input.machineId, name, disposition: 'delete', confirmation: name })) });
}

export async function observeOwnServerTeardownVolumes(input: Readonly<{
    resources: readonly DeploymentTeardownResourceV1[]; run: TeardownNativeRun;
}>): Promise<'needed' | 'proved'> {
    const removed = input.resources.filter(resource => resource.kind === 'data' && resource.disposition === 'remove');
    if (!removed.length) return 'proved';
    const listed = await input.run(['volume', 'ls', '--format', '{{.Name}}']);
    if (listed.exitCode !== 0) return throwNativeComposeVolumeObservationUnavailable(listed.stderr);
    const present = new Set(listed.stdout.trim().split('\n'));
    return removed.some(resource => present.has(resource.id)) ? 'needed' : 'proved';
}

export async function settleOwnServerTeardownVolumes(input: Readonly<{
    resources: readonly DeploymentTeardownResourceV1[]; run: TeardownNativeRun;
}>): Promise<Readonly<{ kind: 'failed'; reason: 'volume_removal_failed' }> | null> {
    return settleNativeComposeVolumeRemoval({ names: input.resources.filter(resource => resource.kind === 'data'
        && resource.disposition === 'remove').map(resource => resource.id), run: input.run });
}
