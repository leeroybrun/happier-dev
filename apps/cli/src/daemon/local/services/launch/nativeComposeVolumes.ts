import { createActionExecuteFailureError } from '@happier-dev/protocol/actions/actionExecutionResult';
import type { DeploymentRestoreCopyV1 } from '@happier-dev/deployments';
import { isNativeDefinitionRecord as record } from '@/workspaces/projectSetup/nativePackageScripts';

import { readNativeComposeProjectContainers } from './nativeComposeEngine';
import { readNativeDockerSocketAccessFailure } from './nativeComposeFailure';

type NativeVolumeRun = (args: readonly string[]) => Promise<Readonly<{ exitCode: number | null; stdout: string; stderr?: string }>>;

export function throwNativeComposeVolumeObservationUnavailable(stderr?: string): never {
    const socketFailure = stderr
        ? readNativeDockerSocketAccessFailure(stderr, 'native_tool_unavailable', 'deployment.teardown.volume_observation')
        : undefined;
    throw createActionExecuteFailureError(socketFailure ?? {
        ok: false, errorCode: 'volume_observation_unavailable', error: 'volume_observation_unavailable',
    });
}

function unavailable(stderr?: string): never {
    return throwNativeComposeVolumeObservationUnavailable(stderr);
}

/** Compose labels, rather than supplied names or prefixes, own volume membership. */
export async function readNativeComposeProjectVolumeNames(input: Readonly<{
    projects: Iterable<string>; run: NativeVolumeRun;
    /** Receipt-captured service data activated from a Happier-owned restore stage. */
    activatedVolumes?: readonly string[];
}>): Promise<string[]> {
    const names = new Set<string>();
    const projectList = [...input.projects];
    const [projectResults, activatedResult] = await Promise.all([
        Promise.all(projectList.map(project =>
            input.run(['volume', 'ls', '--filter', `label=com.docker.compose.project=${project}`, '--format', '{{.Name}}']))),
        input.activatedVolumes?.length
            ? input.run(['volume', 'ls', '--filter', 'label=happier.operation', '--format', '{{.Name}}'])
            : Promise.resolve(null),
    ]);
    for (const listed of projectResults) {
        if (listed.exitCode !== 0) return unavailable(listed.stderr);
        for (const name of listed.stdout.trim().split('\n').filter(Boolean)) names.add(name);
    }
    if (input.activatedVolumes?.length && activatedResult) {
        if (activatedResult.exitCode !== 0) return unavailable(activatedResult.stderr);
        const owned = new Set(activatedResult.stdout.trim().split('\n').filter(Boolean));
        for (const name of input.activatedVolumes) if (owned.has(name)) names.add(name);
    }
    return [...names].sort();
}

/** What a restored volume took the place of, and when. Docker keeps both labels for the volume's whole life. */
const REPLACES_LABEL = 'happier.replaces';
const RESTORED_AT_LABEL = 'happier.restored-at';

/** The project label makes a restore's volume part of its Environment's data, bound or left behind. */
export function buildNativeComposeRestoreVolumeCreateArgs(input: Readonly<{
    name: string; operationId: string; project: string; replaces?: string;
}>): string[] {
    return ['volume', 'create', '--label', `happier.operation=${input.operationId}`, '--label', `com.docker.compose.project=${input.project}`,
        ...(input.replaces ? ['--label', `${REPLACES_LABEL}=${input.replaces}`, '--label', `${RESTORED_AT_LABEL}=${new Date().toISOString()}`] : []),
        input.name];
}

/** Restored volume to the copy it left, for as long as that one still exists. One outside the project is `external`. */
export async function readNativeComposeReplacedVolumes(input: Readonly<{
    project: string; run: NativeVolumeRun;
}>): Promise<Record<string, DeploymentRestoreCopyV1>> {
    const [all, restored, owned] = await Promise.all([input.run(['volume', 'ls', '--format', '{{.Name}}']),
        input.run(['volume', 'ls', '--filter', `label=${REPLACES_LABEL}`, '--format',
            `{{.Name}}\t{{.Label "${REPLACES_LABEL}"}}\t{{.Label "${RESTORED_AT_LABEL}"}}`]),
        readNativeComposeProjectVolumeNames({ projects: [input.project], run: input.run })]);
    if (all.exitCode !== 0) return unavailable(all.stderr);
    if (restored.exitCode !== 0) return unavailable(restored.stderr);
    const present = new Set(all.stdout.trim().split(/\r?\n/u));
    return Object.fromEntries(restored.stdout.trim().split(/\r?\n/u).flatMap(line => {
        const [name, replaced, restoredAt = ''] = line.split('\t');
        return name && replaced && present.has(replaced)
            ? [[name, { name: replaced, restoredAt, ...(owned.includes(replaced) ? {} : { external: true as const }) }]] : [];
    }));
}

/** Deletes a copy the reader above listed as this project's own. */
export async function removeNativeComposeReplacedVolume(input: Readonly<{ name: string; run: NativeVolumeRun }>): Promise<void> {
    const failed = await settleNativeComposeVolumeRemoval({ names: [input.name], run: input.run });
    if (failed) throw createActionExecuteFailureError({ ok: false, errorCode: failed.reason, error: failed.reason });
}

/**
 * Image VOLUME data Docker created without a name (label com.docker.volume.anonymous) that these
 * projects' containers mount, including data a recreated container inherited. Compose labels never
 * name it, so only the mounting containers place it in a project.
 */
export async function readNativeComposeProjectAnonymousVolumeNames(input: Readonly<{
    projects: ReadonlySet<string>; run: NativeVolumeRun;
    containerIds?: readonly string[];
}>): Promise<string[]> {
    const [ids, anonymous] = await Promise.all([
        input.containerIds ?? readNativeComposeProjectContainers(input).then(containers =>
            containers ? [...new Set([...containers.values()].flat())] : null),
        input.run(['volume', 'ls', '--filter', 'label=com.docker.volume.anonymous', '--format', '{{.Name}}']),
    ]);
    if (!ids || anonymous.exitCode !== 0) return unavailable(anonymous.exitCode !== 0 ? anonymous.stderr : undefined);
    const anonymousNames = new Set(anonymous.stdout.trim().split(/\r?\n/u).filter(Boolean));
    if (!ids.length || !anonymousNames.size) return [];
    const inspected = await input.run(['inspect', '--type', 'container', ...ids]);
    if (inspected.exitCode !== 0) return unavailable(inspected.stderr);
    let rows: unknown;
    try { rows = JSON.parse(inspected.stdout); } catch { return unavailable(); }
    if (!Array.isArray(rows)) return unavailable();
    const names = new Set<string>();
    for (const row of rows) {
        if (!record(row) || !Array.isArray(row.Mounts)) return unavailable();
        for (const mount of row.Mounts) {
            if (record(mount) && mount.Type === 'volume' && typeof mount.Name === 'string' && anonymousNames.has(mount.Name)) names.add(mount.Name);
        }
    }
    return [...names].sort();
}

/** Select actual writable mounts from the witnessed containers and project inventory. */
export function selectNativeComposePreviewVolumeNames(input: Readonly<{
    projectName: string;
    targets: readonly Readonly<{ service: string; target: string }>[];
    expected: ReadonlyMap<string, string>;
    observations: unknown;
    ownedNames: readonly string[];
}>): string[] {
    const rows = input.observations;
    if (!input.expected.size || !Array.isArray(rows) || rows.length !== input.expected.size) return unavailable();
    const targets = new Map<string, Set<string>>();
    for (const { service, target } of input.targets) {
        const selected = targets.get(service) ?? new Set<string>();
        selected.add(target);
        targets.set(service, selected);
    }
    const mounted = new Set<string>();
    const seen = new Set<string>();
    for (const row of rows) {
        if (!record(row) || typeof row.Id !== 'string' || seen.has(row.Id) || !input.expected.has(row.Id)
            || !record(row.Config) || !record(row.Config.Labels) || !Array.isArray(row.Mounts)) return unavailable();
        seen.add(row.Id);
        const service = input.expected.get(row.Id)!;
        if (row.Config.Labels['com.docker.compose.project'] !== input.projectName
            || row.Config.Labels['com.docker.compose.service'] !== service) return unavailable();
        for (const mount of row.Mounts) {
            if (record(mount) && mount.Type === 'volume' && typeof mount.Name === 'string' && mount.Name
                && mount.RW !== false && typeof mount.Destination === 'string' && targets.get(service)?.has(mount.Destination)) mounted.add(mount.Name);
        }
    }
    return input.ownedNames.filter(name => mounted.has(name));
}

export async function settleNativeComposeVolumeRemoval(input: Readonly<{
    names: readonly string[]; run: NativeVolumeRun;
}>): Promise<Readonly<{ kind: 'failed'; reason: 'volume_removal_failed' }> | null> {
    if (!input.names.length) return null;
    const listed = await input.run(['volume', 'ls', '--format', '{{.Name}}']);
    if (listed.exitCode !== 0) return { kind: 'failed', reason: 'volume_removal_failed' };
    const present = new Set(listed.stdout.trim().split('\n'));
    const names = input.names.filter(name => present.has(name));
    if (names.length && (await input.run(['volume', 'rm', ...names])).exitCode !== 0) return { kind: 'failed', reason: 'volume_removal_failed' };
    return null;
}
