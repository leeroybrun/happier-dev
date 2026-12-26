import { PluginError } from '@happier-dev/plugin-sdk/errors';
import { nativeComposeContainerDnsName } from './nativeComposeDnsName';
import type { DeploymentImageV1 } from '@happier-dev/deployments/contracts/v1';
import { captureNativeComposeConfiguration, type NativeComposeConfigurationMatcher } from './nativeComposeConfiguration';
import type { NativeComposeRoutingGeneration } from './nativeComposeStartFirst';

const record = (value: unknown): value is Record<string, unknown> => value !== null && typeof value === 'object' && !Array.isArray(value);
const refuse = (reason: string): never => { throw new PluginError({ code: 'native_failed',
    message: 'Native Compose operation could not be completed', details: { reason } }); };
type Container = Record<string, unknown> & { Id: string; RestartCount: number };

/** Native Compose's successful-init condition is also used when selecting the
 * readiness-only wait after the complete project's dependency start. */
export function nativeComposeCompletedServices(model: Record<string, unknown>): ReadonlySet<string> {
    const completed = new Set<string>();
    const requiresRunning = new Set<string>();
    if (record(model.services)) for (const service of Object.values(model.services)) {
        if (!record(service) || !record(service.depends_on)) continue;
        for (const [dependency, requirement] of Object.entries(service.depends_on)) {
            if (record(requirement) && requirement.condition === 'service_completed_successfully') completed.add(dependency);
            else requiresRunning.add(dependency);
        }
    }
    return new Set([...completed].filter(service => !requiresRunning.has(service)));
}

/** One native snapshot/baseline owner for activation and subsequent generation observations. */
export function createNativeComposeGenerationProof(input: Readonly<{
    projectName: string;
    run(args: readonly string[], signal?: AbortSignal): Promise<Readonly<{ stdout: string }>>;
    pin(service: string): DeploymentImageV1;
}>) {
    let baseline: ReadonlyMap<string, number> | undefined;
    const read = async (signal?: AbortSignal) => {
        const ids = (await input.run(['ps', '--all', '--no-trunc', '--filter',
            `label=com.docker.compose.project=${input.projectName}`, '--format', '{{.ID}}'], signal)).stdout.trim().split('\n').filter(Boolean);
        if (ids.some(id => !/^[a-f0-9]{64}$/u.test(id)) || new Set(ids).size !== ids.length) return refuse('deployment_generation_unavailable');
        if (!ids.length) return { ids, rows: [] as Container[] };
        const observed: unknown = JSON.parse((await input.run(['inspect', '--type', 'container', ...ids], signal)).stdout);
        if (!Array.isArray(observed) || observed.length !== ids.length) return refuse('deployment_generation_unavailable');
        const selectedIds = new Set(ids);
        const rows: Container[] = [];
        for (const row of observed) {
            if (!record(row) || typeof row.Id !== 'string' || !selectedIds.delete(row.Id)
                || typeof row.RestartCount !== 'number' || !Number.isSafeInteger(row.RestartCount) || row.RestartCount < 0
                || !record(row.Config) || !record(row.Config.Labels)
                || row.Config.Labels['com.docker.compose.project'] !== input.projectName) return refuse('deployment_generation_unavailable');
            rows.push({ ...row, Id: row.Id, RestartCount: row.RestartCount });
        }
        return { ids, rows };
    };
    return {
        snapshot: read,
        /** Restarted since the baseline: Docker reads as running again and no longer shows the exit. */
        restarted: (row: Container) => row.RestartCount > (baseline?.get(row.Id) ?? 0),
        /** The exit code of the start before the current one, which Docker keeps in its events only. Both bounds are its own clock. */
        async readPreviousExitCode(row: Container, signal?: AbortSignal): Promise<number | undefined> {
            if (typeof row.Created !== 'string' || !record(row.State) || typeof row.State.StartedAt !== 'string') return undefined;
            const last = (await input.run(['events', '--since', row.Created, '--until', row.State.StartedAt, '--filter', `container=${row.Id}`,
                '--filter', 'event=die', '--format', '{{json .}}'], signal)).stdout.trim().split('\n').at(-1);
            const event: unknown = last ? JSON.parse(last) : undefined;
            const code = record(event) && record(event.Actor) && record(event.Actor.Attributes) ? Number(event.Actor.Attributes.exitCode) : NaN;
            return Number.isInteger(code) ? code : undefined;
        },
        async captureBaseline(signal?: AbortSignal) {
            const snapshot = await read(signal);
            baseline = new Map(snapshot.rows.map(row => [row.Id, row.RestartCount]));
            return snapshot.ids;
        },
        async inspect(current: Readonly<{ services: readonly string[]; healthServices: readonly string[]; model: Record<string, unknown>;
            proveImage(reference: string, image: DeploymentImageV1): Promise<unknown>; signal?: AbortSignal;
            /** Losing-generation identity for witnessed retirement, never readiness. */
            purpose?: 'retire';
            /** Restore preserves services the admitted native observation found stopped. */
            stoppedServices?: readonly string[];
            reboundVolume?: Readonly<{ physicalName: string; targetsByService: ReadonlyMap<string, readonly string[]> }>;
            snapshot?: Awaited<ReturnType<typeof read>> }>) {
            const retiring = current.purpose === 'retire';
            const { rows } = current.snapshot ?? await read(current.signal);
            // A recovered read-only observation starts at its first native
            // snapshot. Activation instead captures BEFORE up, including empty.
            baseline ??= new Map(rows.map(row => [row.Id, row.RestartCount]));
            const byService = new Map<string, Container[]>();
            for (const row of rows) {
                const labels = record(row.Config) && record(row.Config.Labels) ? row.Config.Labels : {};
                const service = labels['com.docker.compose.service'];
                // `docker compose run` adds containers of its own to a service; they are not the deployed app.
                if (typeof service === 'string' && labels['com.docker.compose.oneoff'] !== 'True') {
                    const group = byService.get(service) ?? [];
                    group.push(row);
                    byService.set(service, group);
                }
            }
            const completed = nativeComposeCompletedServices(current.model);
            const participants = new Set(current.healthServices);
            const stopped = new Set(current.stoppedServices);
            const serviceNativeIds = new Map<string, readonly string[]>();
            const serviceContainerImages = new Map<string, readonly Readonly<{ id: string; nativeImageId: string; imageConfigDigest: string;
                configurationMatches: NativeComposeConfigurationMatcher }>[]>();
            let health: 'healthy' | 'unverified' = !retiring && participants.size ? 'healthy' : 'unverified';
            for (const service of current.services) {
                const containers = byService.get(service);
                if (!containers?.length) return refuse('deployment_generation_unavailable');
                const containerImages: { id: string; nativeImageId: string; imageConfigDigest: string;
                    configurationMatches: NativeComposeConfigurationMatcher }[] = [];
                const init = completed.has(service);
                const reboundVolume = current.reboundVolume;
                const mountTargets = reboundVolume?.targetsByService.get(service);
                for (const row of containers) {
                    if (!record(row.State) || typeof row.Image !== 'string' || !/^sha256:[a-f0-9]{64}$/u.test(row.Image)
                        || !retiring && row.RestartCount !== (baseline.get(row.Id) ?? 0)) return refuse('deployment_activation_failed');
                    const finished = init && row.State.Status === 'exited' && row.State.ExitCode === 0;
                    if (!retiring && stopped.has(service) && row.State.Status !== 'created' && row.State.Status !== 'exited') return refuse('deployment_activation_failed');
                    if (!retiring && !stopped.has(service) && !finished && (init || row.State.Status !== 'running'
                        || participants.has(service) && record(row.State.Health) && row.State.Health.Status !== 'healthy')) return refuse('deployment_activation_failed');
                    if (reboundVolume && mountTargets) {
                        const mounts = row.Mounts;
                        if (!Array.isArray(mounts) || !mountTargets.every(target => mounts.some(mount =>
                            record(mount) && mount.Type === 'volume' && mount.Name === reboundVolume.physicalName
                            && mount.Destination === target))) return refuse('deployment_activation_failed');
                    }
                    if (participants.has(service) && !finished && !record(row.State.Health)) health = 'unverified';
                    const image = input.pin(service);
                    await current.proveImage(row.Image, image);
                    containerImages.push({ id: row.Id, nativeImageId: row.Image, imageConfigDigest: image.configDigest,
                        configurationMatches: captureNativeComposeConfiguration(row.Config, row.HostConfig) });
                }
                serviceContainerImages.set(service, Object.freeze(containerImages));
                serviceNativeIds.set(service, Object.freeze(containers.map(row => row.Id)));
            }
            const ownedNetworkIds = (names: ReadonlySet<string>) => [...new Set(current.services.flatMap(service =>
                byService.get(service)!.flatMap(row => {
                    const networks = record(row.NetworkSettings) ? row.NetworkSettings.Networks : undefined;
                    return record(networks) ? Object.entries(networks).flatMap(([name, network]) =>
                        names.has(name) && record(network) && typeof network.NetworkID === 'string' ? [network.NetworkID] : []) : [];
                })))];
            const mountedVolumeNames = () => new Set(current.services.flatMap(service =>
                byService.get(service)!.flatMap(row => (Array.isArray(row.Mounts) ? row.Mounts : []).flatMap(mount =>
                    record(mount) && mount.Type === 'volume' && typeof mount.Name === 'string' ? [mount.Name] : []))));
            const routingServices = (): NativeComposeRoutingGeneration['services'] => current.services.map(service => {
                const containers = byService.get(service)!;
                const definition = record(current.model.services) ? current.model.services[service] : undefined;
                const deploy = record(definition) && record(definition.deploy) ? definition.deploy : undefined;
                const count = record(definition) ? definition.scale ?? deploy?.replicas ?? 1 : undefined;
                if (containers.length !== count) return refuse('deployment_generation_unavailable');
                return { service, stopGracePeriodSeconds: record(containers[0]!.Config)
                    && typeof containers[0]!.Config.StopTimeout === 'number' ? containers[0]!.Config.StopTimeout : undefined,
                    replicas: containers.map(row => {
                        if (typeof row.Name !== 'string' || !row.Name.startsWith('/')
                            || !record(row.NetworkSettings) || !record(row.NetworkSettings.Networks)) return refuse('deployment_generation_unavailable');
                        return { id: row.Id, name: nativeComposeContainerDnsName(row.Id, row.Name.slice(1)), networks: Object.keys(row.NetworkSettings.Networks) };
                    }) };
            });
            return { serviceNativeIds, serviceContainerImages, health, routingServices, ownedNetworkIds, mountedVolumeNames };
        },
    };
}
