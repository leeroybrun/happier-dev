import { disconnectNativeCaddyNetworks } from '@happier-dev/cli-common/machineSetup';

type NetworkRunner = (args: readonly string[]) => Promise<Readonly<{ exitCode: number | null; stdout: string; stderr?: string }>>;
const readNetworkHolders = (run: NetworkRunner, id: string) =>
    run(['ps', '--all', '--no-trunc', '--filter', `network=${id}`, '--format', '{{.ID}}']);

/** Imported projects can share a network with native services outside the witnessed activation. */
export async function settleAdoptedComposeNetworks(input: Readonly<{
    project: string; ids: readonly string[]; mode: 'observe' | 'remove'; run: NetworkRunner;
}>): Promise<'proved' | 'needed' | 'network_observation_unavailable' | 'network_removal_failed' | 'network_removal_unproved'> {
    if (!input.ids.length) return 'proved';
    const listed = await input.run(['network', 'ls', '--no-trunc', '--filter',
        `label=com.docker.compose.project=${input.project}`, '--format', '{{.ID}}']);
    if (listed.exitCode !== 0) return 'network_observation_unavailable';
    const present = new Set(listed.stdout.trim().split(/\r?\n/u));
    for (const id of input.ids) {
        if (!present.has(id)) continue;
        const holders = await readNetworkHolders(input.run, id);
        if (holders.exitCode !== 0) return 'network_observation_unavailable';
        if (holders.stdout.trim()) continue;
        if (input.mode === 'observe') return 'needed';
        const removal = await input.run(['network', 'rm', id]);
        if (removal.exitCode !== 0) {
            const attached = await readNetworkHolders(input.run, id);
            if (attached.exitCode === 0 && attached.stdout.trim()) continue;
            return removal.exitCode === null ? 'network_removal_unproved' : 'network_removal_failed';
        }
    }
    return 'proved';
}

/** Release project-owned networks without disturbing another running or stopped workload. */
export async function removeUnusedNativeComposeNetworks(input: Readonly<{
    projects: readonly string[];
    retainedNetworkNames?: ReadonlySet<string>;
    run: NetworkRunner;
}>): Promise<Readonly<{ warning: string | null; heldProjects: ReadonlySet<string> }>> {
    const networksById = new Map<string, string>();
    const heldProjects = new Set<string>();
    const projectSet = new Set(input.projects);
    if (!projectSet.size) return { warning: null, heldProjects };
    const format = input.retainedNetworkNames
        ? '{{.ID}}\t{{.Name}}\t{{.Label "com.docker.compose.project"}}'
        : '{{.ID}}\t{{.Label "com.docker.compose.project"}}';
    const networks = await input.run(['network', 'ls', '--no-trunc', '--filter',
        'label=com.docker.compose.project', '--format', format]);
    if (networks.exitCode !== 0) return { warning: 'network_observation_unavailable', heldProjects };
    for (const row of networks.stdout.trim().split(/\r?\n/u).filter(Boolean)) {
        const parts = row.split('\t');
        const id = parts[0];
        const name = input.retainedNetworkNames ? parts[1] : undefined;
        const project = input.retainedNetworkNames ? parts[2] : parts[1];
        if (!id || (input.retainedNetworkNames && !name)) return { warning: 'network_observation_unavailable', heldProjects };
        if (!project || !projectSet.has(project)) continue;
        // An external declaration can reference a native network by ID.
        if (name && (input.retainedNetworkNames?.has(name) || input.retainedNetworkNames?.has(id))) continue;
        networksById.set(id, project);
    }
    if (!networksById.size) return { warning: null, heldProjects };
    const detached = await disconnectNativeCaddyNetworks({ networkIds: [...networksById.keys()], onlyUnused: true }, {
        run: async command => {
            const result = await input.run(command.args);
            return { code: result.exitCode, stdout: result.stdout, stderr: result.stderr ?? '' };
        },
    });
    if (detached.status !== 'ready') return { warning: detached.reason, heldProjects };
    const removals = await Promise.all([...networksById].map(async ([id, project]) => {
        // Network inspect omits stopped containers. Docker's all-state listing
        // is the holder authority, including another retained generation.
        const holders = await readNetworkHolders(input.run, id);
        if (holders.exitCode !== 0) return 'network_observation_unavailable';
        if (holders.stdout.trim()) {
            heldProjects.add(project);
            return null;
        }
        const removal = await input.run(['network', 'rm', id]);
        if (removal.exitCode !== 0) return removal.exitCode === null ? 'network_removal_unproved' : 'network_removal_failed';
        return null;
    }));
    return { warning: removals.find(result => result !== null) ?? null, heldProjects };
}
