import { createHash, randomUUID } from 'node:crypto';
import { chmod, mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { createRequire } from 'node:module';
import { watch } from 'node:fs';
import { create as createTar } from 'tar';
import type { DeploymentImageV1 } from '@happier-dev/deployments/contracts/v1';

type DockerImageFixture = Readonly<{ image: DeploymentImageV1; archive: string; nativeId: string;
    archiveDirectory: string; manifest: string; configuration: string; containerd?: boolean }>;
export type OwnServerDockerInvocation = Readonly<{
    args: readonly string[];
    cwd: string;
    environmentKeys: readonly string[];
    dockerHostMatchesExpected?: boolean;
    files: readonly Readonly<{ path: string; content: string }>[];
}>;

/** A real executable substitutes Docker only; all host process and domain owners remain real. */
export async function createOwnServerDockerBoundary(directory: string, options?: Readonly<{ operatingSystem?: string; engineId?: string; expectedDockerHost?: string;
    runtimeInventoryFailure?: boolean;
    sourceNormalizationFailure?: boolean;
    dockerAccessDenied?: boolean;
    activationCommandFailure?: boolean | 'afterCreate';
    recreateContainerIds?: boolean;
    accounting?: Readonly<{ memoryBytes: number }>;
    nativeCaddy?: Readonly<Record<string, unknown>>; nativeCloudflare?: Readonly<Record<string, unknown>> }>) {
    await mkdir(directory, { recursive: true });
    const statePath = join(directory, 'docker-state.json');
    const invocationsPath = join(directory, 'docker-invocations.jsonl');
    const executablePath = join(directory, 'docker');
    const writeState = async (value: unknown) => {
        const nextPath = `${statePath}.${randomUUID()}.next`;
        await writeFile(nextPath, JSON.stringify(value));
        await rename(nextPath, statePath);
    };
    const readPrivateRelay = async (hostname: string) => {
        const state = JSON.parse(await readFile(statePath, 'utf8')) as { privateRelays?: Readonly<Record<string, {
            name: string; directory: string; running: boolean;
        }>> };
        return Object.values(state.privateRelays ?? {}).find(row => row.name === hostname);
    };
    await writeFile(statePath, JSON.stringify({ images: {}, tags: {}, containers: [], networks: [], volumes: [], health: {}, imageHealth: {},
        engineId: options?.engineId ?? 's0-docker-engine', operatingSystem: options?.operatingSystem ?? 'Ubuntu 24.04.3 LTS',
        runtimeInventoryFailure: options?.runtimeInventoryFailure ?? false,
        sourceNormalizationFailure: options?.sourceNormalizationFailure ?? false,
        dockerAccessDenied: options?.dockerAccessDenied ?? false,
        activationCommandFailure: options?.activationCommandFailure ?? false,
        ...(options?.recreateContainerIds ? { recreateContainerIds: true } : {}),
        ...(options?.accounting ? { accounting: options.accounting } : {}),
        ...(options?.nativeCaddy ? { nativeCaddy: options.nativeCaddy } : {}),
        ...(options?.nativeCloudflare ? { nativeCloudflare: options.nativeCloudflare } : {}),
        ...(options?.expectedDockerHost !== undefined ? { expectedDockerHost: options.expectedDockerHost } : {}) }));
    await writeFile(invocationsPath, '');
    const failuresPath = join(directory, 'docker-failures.jsonl');
    await writeFile(failuresPath, '');
    const require = createRequire(import.meta.url);
    await writeFile(executablePath, `#!${process.execPath}\nconst tar = require(${JSON.stringify(require.resolve('tar'))});\nconst yaml = require(${JSON.stringify(require.resolve('yaml'))});\n` + String.raw`
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const nativeArgs = process.argv.slice(2);
let rootOffset = 0;
let explicitHost;
let explicitContext;
while (rootOffset < nativeArgs.length) {
    const token = nativeArgs[rootOffset];
    const name = token.split('=')[0];
    if (['--host', '-H', '--context', '-c', '--config', '--tlscacert', '--tlscert', '--tlskey'].includes(name)) {
        const value = token.includes('=') ? token.slice(token.indexOf('=') + 1) : nativeArgs[++rootOffset];
        if (name === '--host' || name === '-H') explicitHost = value;
        if (name === '--context' || name === '-c') explicitContext = value;
        rootOffset++; continue;
    }
    if (/^--tls(?:verify)?(?:=|$)/.test(token)) { rootOffset++; continue; }
    break;
}
const args = nativeArgs.slice(rootOffset);
function appendFixtureLog(name, entry) {
    // Observers can finish while the test removes the fixture. Never recreate
    // its logs after the owning temporary directory has started closing.
    try {
        fs.appendFileSync(path.join(__dirname, name), JSON.stringify(entry) + '\n',
            { flag: fs.constants.O_WRONLY | fs.constants.O_APPEND });
    } catch (error) {
        if (error?.code !== 'ENOENT') throw error;
    }
}
process.on('uncaughtExceptionMonitor', error => {
    // Preserve a secret-free reason from the substituted native executable.
    // Arguments, source documents and environment values stay private.
    appendFixtureLog('docker-failures.jsonl', {
        command: args[0], operation: args[0] === 'compose'
            ? ['config', 'create', 'up', 'start'].find(operation => args.includes(operation)) : args[1],
        errorClass: error?.name, fixtureCode: /^fixture_[a-z_]+/.exec(error?.message || '')?.[0],
    });
});
const statePath = path.join(__dirname, 'docker-state.json');
const state = JSON.parse(fs.readFileSync(statePath, 'utf8'));
const files = args.flatMap((arg, index) => arg === '--file' ? [{ path: args[index + 1],
    content: fs.readFileSync(args[index + 1] === '-' ? 0 : args[index + 1], 'utf8') }] : []);
const observedHost = explicitHost || (explicitContext && explicitContext !== 'default'
    ? state.contextEndpoints?.[explicitContext] : process.env.DOCKER_HOST);
appendFixtureLog('docker-invocations.jsonl', { args: nativeArgs, cwd: process.cwd(),
    environmentKeys: Object.keys(process.env).sort(), files: files.map(file => file.path === '-'
        ? { path: '-', content: '[private native stdin omitted]' } : file),
    ...(state.expectedDockerHost !== undefined ? { dockerHostMatchesExpected: observedHost === state.expectedDockerHost } : {}) });
const write = value => process.stdout.write(typeof value === 'string' ? value : JSON.stringify(value));
if (args[0] === 'context' && args[1] === 'inspect') {
    write(JSON.stringify(observedHost || 'unix:///var/run/docker.sock')); process.exit(0);
}
const writeOperation = value => state.operationStdoutBase64 === undefined ? write(value)
    : process.stdout.write(Buffer.from(state.operationStdoutBase64, 'base64'));
const save = (value = state) => {
    // Independent Docker commands can publish at the same time.
    const nextPath = statePath + '.' + process.pid + '.next';
    fs.writeFileSync(nextPath, JSON.stringify(value));
    fs.renameSync(nextPath, statePath);
};
const withStateLock = fn => {
    const lockPath = statePath + '.lock';
    let fd;
    const deadline = Date.now() + 5000;
    while (true) {
        try { fd = fs.openSync(lockPath, 'wx'); break; }
        catch (err) {
            if (err?.code !== 'EEXIST' || Date.now() > deadline) throw err;
            Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 5);
        }
    }
    try {
        const current = JSON.parse(fs.readFileSync(statePath, 'utf8'));
        const result = fn(current);
        save(current);
        return result;
    } finally {
        try { fs.closeSync(fd); } catch {}
        try { fs.unlinkSync(lockPath); } catch {}
    }
};
const waitForFixtureRelease = (heldKey) => {
    withStateLock(current => { current.heldDeployCommandPid = process.pid; });
    const release = () => {
        if (!JSON.parse(fs.readFileSync(statePath, 'utf8'))[heldKey]) process.exit(1);
    };
    fs.watch(__dirname, (_, file) => { if (String(file) === 'docker-state.json') release(); });
    release();
};
const imageFor = (reference, source = state) => {
    // Docker resolves a tagged digest reference by digest, independently of its tag.
    const digestReference = reference.replace(/:[^/:@]+(?=@)/, '');
    return source.images[source.tags[reference] || reference]
        || source.images[source.tags[digestReference] || digestReference];
};
// Docker 29's containerd store reports a digest derived from every native tag.
// These projected entries are not independent aliases in the image store.
const storageRepoDigests = (image, defaultDigests) => {
    const row = state.pruneImages?.[image.nativeId];
    const digests = row?.repoDigests ?? defaultDigests;
    if (!image.containerd) return digests;
    return [...new Set([...digests, ...(row?.repoTags ?? []).filter(tag => !tag.includes('@'))
        .map(tag => tag.slice(0, tag.lastIndexOf(':')) + '@' + image.nativeId)])];
};
const hash = value => crypto.createHash('sha256').update(value).digest('hex');
// Docker gives each image VOLUME that no service mount covers an anonymous
// volume (label com.docker.volume.anonymous). Compose recreation re-mounts the
// replaced container's volume by name, so it outlives that container.
const imageVolumeMounts = (image, definition, id, replaced) => {
    const covered = new Set((definition.volumes || []).map(mount => mount.target));
    const declared = Object.keys((image.configuration && JSON.parse(image.configuration).config?.Volumes) || {});
    return declared.filter(target => !covered.has(target)).map(target => {
        const inherited = (replaced?.Mounts || []).find(mount => mount.Type === 'volume' && mount.Destination === target);
        const name = inherited ? inherited.Name : hash('anonymous/' + id + target);
        if (!inherited) state.volumes.push({ name, anonymous: true });
        return { Type: 'volume', Name: name, Source: '/var/lib/docker/volumes/' + name + '/_data', Destination: target, RW: true };
    });
};
// Genuine OS/Docker boundary substitute, pinned to compose-go2.9 native
// include/ResolveEnvironment and config escapeDollarSign semantics. This is
// not a host parser or an admission replacement; unsupported fixture syntax
// fails loudly rather than inventing another source language.
const parseEnvironment = filename => Object.fromEntries(fs.readFileSync(filename, 'utf8').split('\n').filter(Boolean).map(line => {
    const equal = line.indexOf('=');
    if (equal < 1) throw new Error('fixture_invalid_env_file');
    const name = line.slice(0, equal);
    let value = line.slice(equal + 1);
    if (value.startsWith('"')) {
        if (!value.endsWith('"')) throw new Error('fixture_invalid_env_file');
        value = value.slice(1, -1).replace(/\\([\\"$rn])/g, (_, escaped) => ({ r: '\r', n: '\n' }[escaped] ?? escaped));
    }
    return [name, value];
}));
const projectName = args[args.indexOf('--project-name') + 1];
const globalEnvFile = args.includes('--env-file') ? args[args.indexOf('--env-file') + 1] : undefined;
const nativeEnvironment = { ...(globalEnvFile ? parseEnvironment(globalEnvFile) : {}), ...process.env,
    ...(args.includes('--project-name') ? { COMPOSE_PROJECT_NAME: projectName } : {}) };
const interpolate = (value, environment = nativeEnvironment) => typeof value === 'string'
    ? value.replace(/\$\$|\$\{([A-Z_][A-Z0-9_]*)(?::\?[^}]*)?\}/g, (token, name) => {
        if (token === '$$') return '$';
        if (token.includes(':?') && !environment[name]) {
            // compose-go MissingRequiredError: retain its native diagnostic at
            // the process boundary, including an arbitrary private reason.
            process.stderr.write('error while interpolating services.app.environment: required variable ' + name
                + ' is missing a value: ' + token.slice(token.indexOf(':?') + 2, -1) + '\n');
            process.exit(1);
        }
        if (environment[name] === undefined) throw new Error('fixture_binding_unavailable:' + name);
        return environment[name];
    }) : Array.isArray(value) ? value.map(item => interpolate(item, environment))
        : value && typeof value === 'object' ? Object.fromEntries(Object.entries(value).map(([key, item]) => [key, interpolate(item, environment)])) : value;
const resolveEnvironment = (model, environment) => {
    for (const service of Object.values(model.services || {})) {
        if (Array.isArray(service.environment)) service.environment = Object.fromEntries(service.environment.map(entry => {
            const equal = entry.indexOf('=');
            const name = equal < 0 ? entry : entry.slice(0, equal);
            return [name, equal < 0 ? environment[name] ?? null : entry.slice(equal + 1)];
        }));
    }
    for (const kind of ['secrets', 'configs']) for (const resource of Object.values(model[kind] || {})) {
        if (typeof resource.environment === 'string' && environment[resource.environment] !== undefined) {
            resource[kind === 'secrets' ? 'x-#value' : 'content'] = environment[resource.environment];
        }
    }
    return model;
};
const loadNativeModel = (file, noInterpolate = false) => {
    let model = yaml.parse(file.content);
    if (model.include) {
        if (model.include.length !== 1) throw new Error('fixture_single_include_required');
        const included = model.include[0];
        const environment = { ...parseEnvironment(included.env_file), ...nativeEnvironment };
        model = yaml.parse(fs.readFileSync(included.path, 'utf8'));
        model = resolveEnvironment(noInterpolate ? model : interpolate(model, environment), environment);
    } else model = resolveEnvironment(noInterpolate ? model : interpolate(model), nativeEnvironment);
    for (const [key, definition] of Object.entries(model.volumes || {})) {
        const volume = definition || {};
        if (volume.name === undefined) {
            if (volume.external) volume.name = typeof volume.external === 'object' && volume.external.name || key;
            else {
                const project = nativeEnvironment.COMPOSE_PROJECT_NAME || model.name;
                if (!project) throw new Error('fixture_volume_project_unavailable');
                volume.name = project + '_' + key;
            }
        }
        model.volumes[key] = volume;
    }
    for (const service of Object.values(model.services || {})) {
        if (service.network_mode !== undefined) continue;
        service.networks = Array.isArray(service.networks)
            ? Object.fromEntries(service.networks.map(key => [key, null])) : service.networks || { default: null };
        for (const key of Object.keys(service.networks)) {
            model.networks ||= {};
            const network = model.networks[key] ||= {};
            if (network.name === undefined) {
                const project = nativeEnvironment.COMPOSE_PROJECT_NAME || model.name;
                if (!network.external && !project) throw new Error('fixture_network_project_unavailable');
                network.name = network.external ? key : project + '_' + key;
            }
        }
    }
    return model;
};
const findNetwork = definition => state.networks.find(row => row.Name === definition.name || definition.external && row.Id === definition.name);
const ensureNetworks = (model, project) => {
    for (const [key, definition] of Object.entries(model.networks || {})) {
        if (findNetwork(definition)) continue;
        if (definition.external) throw new Error('fixture_external_network_unavailable');
        const gateway = Object.values(require('node:os').networkInterfaces()).flat()
            .find(address => address.family === 'IPv4' && !address.internal)?.address || '127.0.0.1';
        state.networks.push({ Id: hash(definition.name), Name: definition.name, Driver: definition.driver || 'bridge', Scope: 'local',
            IPAM: { Config: [{ Subnet: gateway + '/32', Gateway: gateway }] },
            Labels: { 'com.docker.compose.project': project, 'com.docker.compose.network': key }, Containers: {} });
    }
};
if (args[0] === 'system' && args[1] === 'dial-stdio') {
    // The production owner consumes Engine HTTP events over this native transport.
    // Mock only that native transport, retaining real HTTP framing and processes.
    let ready = false;
    let previous = state;
    const emitContainerEvent = (row, action) => {
        const event = JSON.stringify({ Type: 'container', Action: action, Actor: { ID: row.Id } })+'\n';
        write(Buffer.byteLength(event).toString(16)+'\r\n'+event+'\r\n');
    };
    const changed = () => {
        if (!ready) return;
        const current = JSON.parse(fs.readFileSync(statePath, 'utf8'));
        for (const row of current.containers) {
            const previousStatus = previous.containers.find(container => container.Id === row.Id)?.State.Status;
            if (previousStatus !== row.State.Status) {
                if (row.State.Status === 'exited') emitContainerEvent(row, 'die');
                if (row.State.Status === 'running') emitContainerEvent(row, 'start');
            }
            const service = row.Config.Labels['com.docker.compose.service'];
            if (previous.health[service] !== current.health[service]) {
                emitContainerEvent(row, 'health_status: '+(current.health[service] || 'healthy'));
            }
        }
        previous = current;
    };
    const watcher = fs.watch(__dirname, (_, file) => { if (String(file) === 'docker-state.json') changed(); });
    process.stdin.once('data', request => {
        const url = new URL(request.toString().split(' ')[1], 'http://docker');
        if (url.pathname === '/system/df') {
            if (JSON.stringify(url.searchParams.getAll('type').sort()) !== JSON.stringify(['build-cache', 'image', 'volume'])) {
                throw new Error('fixture_requires_storage_only_disk_usage');
            }
            if (state.storageDiskUsageUnavailable) {
                write('HTTP/1.1 503 Service Unavailable\r\nContent-Length: 0\r\n\r\n');
            } else {
                const images = [...new Map(Object.values(state.images).map(image => [image.nativeId, image])).values()];
                const body = JSON.stringify({ LayersSize: images.length * 100,
                    Images: images.map(image => ({ Id: image.nativeId, Size: 100, SharedSize: 20,
                        Descriptor: { digest: image.image.manifestDigest, mediaType: 'application/vnd.oci.image.manifest.v1+json' },
                        Containers: state.containers.filter(row => row.Image === image.nativeId).length,
                        RepoTags: state.pruneImages?.[image.nativeId]?.repoTags ?? [],
                        RepoDigests: storageRepoDigests(image, []),
                        ...state.storageImageUsage?.[image.nativeId] })),
                    Volumes: [{ Name: 'database', UsageData: { Size: 200, RefCount: 1 } }],
                    BuildCache: [{ ID: 'unproven-cache', Size: 300, Shared: false, InUse: false }] });
                write('HTTP/1.1 200 OK\r\nContent-Type: application/json\r\nContent-Length: '+Buffer.byteLength(body)+'\r\n\r\n'+body);
            }
            watcher.close();
            return;
        }
        write('HTTP/1.1 200 OK\r\nContent-Type: application/json\r\nTransfer-Encoding: chunked\r\n\r\n');
        ready = true; changed();
    });
    process.stdin.on('end', () => { watcher.close(); process.exit(0); });
    process.stdin.resume();
} else if (args[0] === 'compose' && args[1] === 'version') write('2.39.4\n');
else if (args[0] === 'version') {
    if (state.dockerAccessDenied) {
        process.stderr.write('permission denied while trying to connect to the docker API at unix:///var/run/docker.sock: private-source-config-sentinel\n');
        process.exit(1);
    }
    write('linux/amd64\n');
}
else if (args[0] === 'info') write(args.at(-1) === '{{json .}}'
    ? { ID: state.engineId, OperatingSystem: state.operatingSystem } : state.engineId+'\n');
else if (args[0] === 'image' && args[1] === 'pull' && args.at(-1) === state.holdPullReply) {
    waitForFixtureRelease('holdPullReply');
} else if (args[0] === 'image' && args[1] === 'pull' && /^docker\.io\/library\/haproxy@sha256:[a-f0-9]{64}$/.test(args[2])) {
    (state.relayImages ||= {})[args[2]] = 'sha256:' + hash(args[2]); save();
} else if (args[0] === 'image' && args[1] === 'inspect' && state.relayImages?.[args.at(-1)]) {
    write(state.relayImages[args.at(-1)]);
} else if (args[0] === 'container' && args[1] === 'ls' && args.includes('label=dev.happier.private-relay.directory')) {
    const relay = Object.values(state.privateRelays || {}).find(row => args.includes('name=^/' + row.name + '$'));
    if (relay) write(relay.id + ' ' + relay.directory);
} else if (args[0] === 'container' && args[1] === 'create' && args.includes('haproxy')) {
    const name = args[args.indexOf('--name') + 1];
    const directory = args[args.indexOf('--label') + 1].split('=').slice(1).join('=');
    const networkId = args[args.indexOf('--network') + 1];
    const network = state.networks.find(row => row.Id === networkId);
    if (!state.relayImages?.[args[args.indexOf('haproxy') - 1]] || !network
        || !fs.statSync(path.join(directory, 'forward.sock')).isSocket()) throw new Error('fixture_relay_unavailable');
    const id = hash(name);
    const relays = state.privateRelays ||= {};
    if (relays[id]) throw new Error('fixture_relay_already_exists');
    relays[id] = { id, name, directory, networkId, running: false };
    save(); write(id);
} else if (args[0] === 'container' && args[1] === 'start' && state.privateRelays?.[args[2]]) {
    const relay = state.privateRelays[args[2]];
    const network = state.networks.find(row => row.Id === relay.networkId);
    if (!network) throw new Error('fixture_relay_network_missing');
    relay.running = true;
    network.Containers[relay.id] = { Name: relay.name };
    save(); write(relay.name);
} else if (args[0] === 'container' && args[1] === 'rm' && state.privateRelays?.[args.at(-1)]) {
    const relay = state.privateRelays[args.at(-1)];
    const network = state.networks.find(row => row.Id === relay.networkId);
    if (network) delete network.Containers[relay.id];
    delete state.privateRelays[args.at(-1)]; save();
}
else if (args[0] === 'container' && args[1] === 'ls' && args.includes('label=dev.happier.machine-setup.recipe=caddy@1')) {
    write(state.nativeCaddy ? JSON.stringify(state.nativeCaddy.Id)+'\n' : '');
} else if (args[0] === 'container' && args[1] === 'inspect' && args.at(-1) === state.nativeCaddy?.Id) {
    write([state.nativeCaddy]);
} else if (args[0] === 'container' && args[1] === 'ls' && args.some(arg => arg.startsWith('name=^/happier-cloudflared-'))) {
    const connector = state.nativeCloudflare;
    if (connector) {
        const format = args[args.indexOf('--format') + 1];
        if (format === '{{json .ID}}') write(JSON.stringify(connector.Id)+'\n');
        else if (format === '{{json .Names}}') write(JSON.stringify(connector.Name.slice(1))+'\n');
        else throw new Error('unexpected fixture connector inventory format');
    }
} else if (args[0] === 'container' && args[1] === 'inspect' && args.at(-1) === state.nativeCloudflare?.Id) {
    write([state.nativeCloudflare]);
} else if (args[0] === 'container' && args[1] === 'stop' && args.at(-1) === state.nativeCloudflare?.Id) {
    state.nativeCloudflare.State.Running = false; save();
} else if (args[0] === 'container' && args[1] === 'rm' && args.at(-1) === state.nativeCloudflare?.Id) {
    delete state.nativeCloudflare; save();
}
else if (args[0] === 'image' && args[1] === 'ls') {
    const reference = args.at(-1);
    const referenceFilter = args[args.indexOf('--filter') + 1];
    if (state.imageAliasInventoryUnavailable) { process.stderr.write('native inventory unavailable\n'); process.exitCode = 1; }
    else if (args.includes('--filter') && args.includes('--all') && reference === '{{.Repository}}:{{.Tag}}'
        && /^reference=happier-deployment\/[a-f0-9]{64}\/\*:\*$/.test(referenceFilter)) {
        const namespace = referenceFilter.slice('reference='.length, -3);
        write(Object.keys(state.tags).filter(tag => tag.startsWith(namespace) && !tag.includes('@')).join('\n'));
    } else {
        if (args.length !== 6 || !args.includes('--all') || !args.includes('--quiet') || !args.includes('--no-trunc')
            || reference.startsWith('-')) throw new Error('fixture_requires_exact_image_alias');
        write((imageFor(reference)?.nativeId || '')+'\n');
    }
} else if (args[0] === 'container' && args[1] === 'ls' && args.includes('--all') && args.includes('--quiet')) {
    const ancestor = args[args.indexOf('--filter')+1];
    if (!ancestor?.startsWith('ancestor=')) throw new Error('fixture_unknown_container_filter');
    write(state.containers.filter(row => row.Image === ancestor.slice('ancestor='.length)).map(row => row.Id).join('\n'));
} else if (args[0] === 'image' && args[1] === 'rm') {
    if (args.length !== 4 || args[2] !== '--no-prune') throw new Error('fixture_unsafe_image_removal');
    const reference = args[3];
    const image = imageFor(reference);
    const id = image?.nativeId;
    const row = state.pruneImages?.[id];
    const aliases = image ? [...new Set([...(row?.repoTags || []), ...(row?.repoDigests || []),
        ...Object.keys(state.tags).filter(alias => imageFor(alias)?.nativeId === id)])] : [];
    if (!image || state.containers.some(container => container.Image === id)
        || reference === id && aliases.length) {
        process.stderr.write('native image is referenced\n'); process.exitCode = 1;
    } else {
        if (reference !== id) {
            delete state.tags[reference];
            if (row) { row.repoTags = row.repoTags.filter(alias => alias !== reference); row.repoDigests = row.repoDigests.filter(alias => alias !== reference); }
        }
        if (reference === id || aliases.every(alias => alias === reference)) {
            for (const [alias, fixture] of Object.entries(state.images)) if (fixture.nativeId === id) delete state.images[alias];
            if (state.pruneImages) delete state.pruneImages[id];
        }
        save(); write((reference === id ? 'Deleted: ' : 'Untagged: ')+reference+'\n');
        if (state.loseImageRemovalAcknowledgement) process.kill(process.pid, 'SIGKILL');
        if (state.holdImageRemovalReplies) { process.stdin.resume(); setInterval(() => {}, 1000); }
    }
}
else if (args[0] === 'image' && args[1] === 'inspect') {
    if (typeof state.imageInspectionOutput === 'string') { write(state.imageInspectionOutput); process.exit(0); }
    const reference = args.at(-1);
    const image = imageFor(reference);
    if (!image) throw new Error('fixture_image_unavailable');
    if (image.image.registryReference === state.holdPullReply) {
        process.stderr.write('Error response from daemon: No such image: ' + reference + '\n');
        process.exit(1);
    }
    write([{ Id: image.nativeId, Descriptor: { digest: image.image.manifestDigest, mediaType: 'application/vnd.oci.image.manifest.v1+json' },
        RepoTags: [...new Set([...(state.pruneImages?.[image.nativeId]?.repoTags || []),
            ...Object.keys(state.tags).filter(alias => !alias.includes('@') && imageFor(alias)?.nativeId === image.nativeId)])],
        RepoDigests: [...new Set([...storageRepoDigests(image, [image.image.registryReference]),
            ...Object.keys(state.tags).filter(alias => alias.includes('@') && imageFor(alias)?.nativeId === image.nativeId)])] }]);
} else if (args[0] === 'buildx' && args[1] === 'imagetools' && args[2] === 'inspect'
    && args.at(-1).startsWith('ghcr.io/railwayapp/railpack-frontend:') && args[args.indexOf('--format') + 1] === '{{.Manifest.Digest}}') {
    // The registry names the builder's own image; the app's images follow below.
    write('sha256:' + hash(args.at(-1)));
} else if (args[0] === 'buildx' && args[1] === 'imagetools' && args[2] === 'inspect') {
    const image = imageFor(args.at(-1));
    if (!image) throw new Error('fixture_image_unavailable');
    if (args.includes('--raw')) write(state.registryManifests?.[args.at(-1)] ?? image.manifest);
    else if (args[args.indexOf('--format') + 1] === '{{json .Image}}') write(image.configuration);
    else throw new Error('fixture_unexpected_image_inspection');
} else if (args[0] === 'image' && args[1] === 'save') {
    const image = imageFor(args.at(-1));
    if (!image) throw new Error('fixture_image_unavailable');
    fs.copyFileSync(image.archive, args[args.indexOf('--output') + 1]);
} else if (args[0] === 'image' && args[1] === 'load') {
    const archive = args[args.indexOf('--input') + 1];
    const unpacked = fs.mkdtempSync(path.join(__dirname, 'load-'));
    try {
        tar.extractSync({ cwd: unpacked, file: archive });
        const manifest = JSON.parse(fs.readFileSync(path.join(unpacked, 'manifest.json'), 'utf8'));
        withStateLock(current => {
            for (const entry of manifest) {
                const configuration = fs.readFileSync(path.join(unpacked, entry.Config));
                const image = imageFor('sha256:' + hash(configuration), current);
                if (!image) throw new Error('fixture_unregistered_build_image');
                for (const tag of entry.RepoTags || []) current.tags[tag] = image.image.registryReference;
            }
        });
    } finally { fs.rmSync(unpacked, { recursive: true, force: true }); }
} else if (args[0] === 'image' && args[1] === 'tag') {
    withStateLock(current => {
        if (!imageFor(args[2], current)) throw new Error('fixture_image_unavailable');
        current.tags[args[3]] = current.tags[args[2]] || args[2];
    });
} else if (args[0] === 'compose' && args.includes('config')) {
    if (files.length !== 1) throw new Error('fixture_compose_file_required');
    if (args.includes('--variables')) {
        const variables = {};
        files[0].content.replace(/\$\$|\$\{([A-Z_][A-Z0-9_]*)(?::\?[^}]*)?\}/g, (token, name) => {
            if (name) variables[name] = { required: token.includes(':?') };
            return token;
        });
        write(variables);
    } else {
    if (state.sourceNormalizationFailure && args.includes('--no-interpolate')) {
        process.stderr.write('private-source-config-sentinel\n');
        process.exit(1);
    }
    const model = loadNativeModel(files[0], args.includes('--no-interpolate'));
    if (!args.includes('--no-normalize')) {
        for (const service of Object.values(model.services || {})) {
            service.volumes = (service.volumes || []).map(mount => {
                if (typeof mount !== 'string') return mount;
                const parts = mount.split(':');
                if (parts.length < 2 || parts.length > 3) throw new Error('fixture_mount_syntax_unavailable');
                return { type: parts[0].startsWith('/') || parts[0].startsWith('.') ? 'bind' : 'volume',
                    source: parts[0], target: parts[1], read_only: parts[2] === 'ro' };
            });
        }
    }
    // Real Compose 5.6 rejects the image-free intermediate review model unless
    // this read-only query explicitly skips full project consistency.
    const incomplete = Object.values(model.services || {}).some(service => !service.image && !service.build);
    if (incomplete && (!args.includes('--no-consistency') || state.runtimeInventoryFailure)) {
        process.stderr.write('service has neither an image nor a build context specified: invalid compose project\n');
        if (state.runtimeInventoryFailure) process.stderr.write('private-runtime-config-sentinel\n');
        process.exit(1);
    }
    const projectDirectory = args[args.indexOf('--project-directory') + 1] || path.dirname(files[0].path);
    // Compose's config contract resolves build paths independently of model
    // normalization. Buildx later runs from the host's empty build directory.
    for (const definition of Object.values(model.services || {})) {
        if (typeof definition.build === 'string') definition.build = { context: path.resolve(projectDirectory, definition.build) };
        else if (definition.build?.context) definition.build.context = path.resolve(projectDirectory, definition.build.context);
    }
    if (!args.includes('--no-interpolate')) {
        // Effective config resolves bind sources from the Compose project directory.
        for (const service of Object.values(model.services || {})) {
            for (const mount of service.volumes || []) {
                if (mount.type === 'bind') mount.source = path.resolve(projectDirectory, mount.source);
            }
        }
        // Native config selects the requested services and their dependency
        // closure. The unresolved source inventory still contains every service.
        const requested = args.slice(args.indexOf('config') + 1).filter(arg => Object.hasOwn(model.services || {}, arg));
        if (requested.length) {
            const selected = new Set();
            const include = service => {
                if (selected.has(service)) return;
                if (!model.services[service]) throw new Error('fixture_service_unavailable');
                selected.add(service);
                const dependencies = model.services[service].depends_on || {};
                for (const dependency of Array.isArray(dependencies) ? dependencies : Object.keys(dependencies)) include(dependency);
            };
            requested.forEach(include);
            model.services = Object.fromEntries(Object.entries(model.services).filter(([service]) => selected.has(service)));
        }
        // Native typed MarshalJSON intentionally conceals environment slot
        // values; the private raw ToModel query is required to preserve them.
        for (const resource of Object.values(model.secrets || {})) delete resource['x-#value'];
        for (const resource of Object.values(model.configs || {})) if (resource.environment) delete resource.content;
    }
    write(args.includes('--no-interpolate') ? model : JSON.stringify(model).replaceAll('$', () => '$$'));
    }
} else if (args[0] === 'buildx' && args[1] === 'build') {
    // At this boundary a test can hold a real child process inside Buildx.
    // Releasing the fixture is cleanup and never completes the build.
    if (state.holdBuildReply) {
        waitForFixtureRelease('holdBuildReply');
        return;
    }
    const plan = files.length === 1 && JSON.parse(files[0].content);
    const planSecretNames = args.flatMap((arg, index) => arg === '--secret' ? [args[index + 1].match(/^id=([^,]+),env=/)?.[1]] : []);
    if (!plan || !Array.isArray(plan.steps) || !plan.deploy?.startCommand || !Array.isArray(plan.secrets)
        || JSON.stringify(planSecretNames) !== JSON.stringify(plan.secrets)
        || !args.includes('--provenance=false') || !args.includes('linux/amd64'))
        throw new Error('fixture_railpack_plan_unavailable');
    if (!fs.statSync(path.join(args.at(-1), 'index.html')).isFile()
        || fs.existsSync(path.join(args.at(-1), 'compose.yaml'))) throw new Error('fixture_bare_railpack_source_required');
    const reference = args[args.indexOf('--tag') + 1];
    const output = args[args.indexOf('--output') + 1];
    const image = imageFor(state.buildImages?.web);
    if (!reference || !output?.startsWith('type=docker,dest=') || !image) throw new Error('fixture_build_output_unavailable');
    const configurationFile = image.image.configDigest.slice('sha256:'.length) + '.json';
    fs.writeFileSync(path.join(image.archiveDirectory, 'manifest.json'), JSON.stringify([
        { Config: configurationFile, RepoTags: [reference], Layers: [] }]));
    tar.createSync({ cwd: image.archiveDirectory, file: output.slice('type=docker,dest='.length) }, [configurationFile, 'manifest.json']);
    fs.writeFileSync(args[args.indexOf('--metadata-file') + 1], JSON.stringify({
        'containerimage.config.digest': image.image.configDigest, 'containerimage.digest': image.image.manifestDigest,
        'containerimage.descriptor': { digest: image.image.manifestDigest, mediaType: 'application/vnd.oci.image.manifest.v1+json' },
    }));
} else if (args[0] === 'buildx' && args[1] === 'bake') {
    if (files.length !== 1) throw new Error('fixture_bake_projection_required');
    const projection = JSON.parse(files[0].content);
    const requested = args.filter(arg => /^[a-z][a-z0-9_-]*-native$/.test(arg));
    const services = requested.length ? requested.map(target => target.slice(0, -7)) : Object.keys(projection.services);
    const target = Object.fromEntries(services.map(service => {
        const definition = projection.services[service];
        if (!definition?.build) throw new Error('fixture_build_service_required');
        const build = typeof definition.build === 'string' ? { context: definition.build } : definition.build;
        const context = path.resolve(build.context);
        const dockerfile = path.resolve(context, build.dockerfile || 'Dockerfile');
        // Docker is the substituted system. The real host must supply an
        // exported immutable source tree and its existing build instructions.
        if (!fs.statSync(dockerfile).isFile()) throw new Error('fixture_dockerfile_unavailable');
        return [service + '-native', { context, dockerfile, tags: build.tags?.length ? build.tags : [definition.image],
            args: build.args || {}, secret: [] }];
    }));
    if (args.includes('--print')) write({ target });
    else {
        const settings = args.flatMap((arg, index) => arg === '--set' ? [args[index + 1]] : []);
        if (!settings.includes('*.platform=linux/amd64')) throw new Error('fixture_build_platform_unavailable');
        const metadata = {};
        for (const service of services) {
            const name = service + '-native';
            const output = settings.find(setting => setting.startsWith(name + '.output=type=docker,dest='));
            const reference = settings.find(setting => setting.startsWith(name + '.tags='))?.slice((name + '.tags=').length);
            const image = imageFor(state.buildImages?.[service]);
            if (!output || !reference || !image) throw new Error('fixture_build_output_unavailable');
            const archive = output.slice((name + '.output=type=docker,dest=').length);
            const configurationFile = image.image.configDigest.slice('sha256:'.length) + '.json';
            fs.writeFileSync(path.join(image.archiveDirectory, 'manifest.json'), JSON.stringify([
                { Config: configurationFile, RepoTags: [reference], Layers: [] }]));
            tar.createSync({ cwd: image.archiveDirectory, file: archive }, [configurationFile, 'manifest.json']);
            metadata[name] = { 'containerimage.config.digest': image.image.configDigest,
                'containerimage.digest': image.image.manifestDigest, 'containerimage.descriptor': {
                    digest: image.image.manifestDigest, mediaType: 'application/vnd.oci.image.manifest.v1+json' } };
        }
        fs.writeFileSync(args[args.indexOf('--metadata-file') + 1], JSON.stringify(metadata));
    }
} else if (args[0] === 'compose' && args.includes('start')) {
    const project = args[args.indexOf('--project-name') + 1];
    const services = args.slice(args.indexOf('start') + 1).filter(value => !value.startsWith('--'));
    for (const row of state.containers) if (row.Config.Labels['com.docker.compose.project'] === project
        && services.includes(row.Config.Labels['com.docker.compose.service'])) row.State.Status = 'running';
    save();
    if (state.containers.some(row => row.Config.Labels['com.docker.compose.project'] === project
        && services.includes(row.Config.Labels['com.docker.compose.service']) && row.State.Health?.Status === 'unhealthy')) process.exit(1);
} else if (args[0] === 'compose' && args.includes('create')) {
    if (!args.includes('--no-build') || args[args.indexOf('--pull') + 1] !== 'never'
        || !args.includes('--scale') || !args[args.indexOf('--scale') + 1].endsWith('=0'))
        throw new Error('fixture_unsupported_compose_create');
    ensureNetworks(loadNativeModel(files[0]), args[args.indexOf('--project-name') + 1]);
    save();
} else if (args[0] === 'compose' && args.includes('up')) {
    if (!args.includes('--no-build') || args[args.indexOf('--pull') + 1] !== 'never') throw new Error('fixture_unpinned_activation');
    if (state.activationCommandFailure === true) {
        process.stderr.write('OCI runtime create failed: exec: /private-missing-entrypoint-sentinel: no such file or directory\n');
        process.exit(1);
    }
    const model = loadNativeModel(files[0]);
    const project = args[args.indexOf('--project-name') + 1];
    ensureNetworks(model, project);
    const incarnation = state.recreateContainerIds ? '/up-' + (state.incarnation = (state.incarnation || 0) + 1) : '';
    const retainedVolumeMounts = state.retainContainersForVolumeNameOnlyChanges === true;
    const selected = retainedVolumeMounts && args.includes('--no-deps') ? args.slice(args.indexOf('--pull') + 2) : undefined;
    state.containers = [...state.containers.filter(row => row.Config.Labels['com.docker.compose.project'] !== project
        || selected && !selected.includes(row.Config.Labels['com.docker.compose.service'])),
        ...Object.entries(model.services).flatMap(([service, definition]) => {
        if (selected && !selected.includes(service)) return [];
        const image = imageFor(definition.image);
        if (!image || definition.build !== undefined || definition.pull_policy !== 'never') throw new Error('fixture_unpinned_image');
        return Array.from({ length: definition.deploy?.replicas ?? 1 }, (_, replica) => {
            const volumeIdentity = (definition.volumes || []).filter(mount => mount.type === 'volume')
                .map(mount => model.volumes[mount.source].name).join('/');
            const id = hash(project + '/' + service + '/' + definition.image + (replica ? '/'+replica : '') + volumeIdentity
                // Real Compose hashes labels, not the content of configs or secrets.
                + (definition.labels ? JSON.stringify(definition.labels) : '') + incarnation);
            const previous = state.containers.find(row => row.Id === id);
            const replaced = state.containers.find(row => row.Config.Labels['com.docker.compose.project'] === project
                && row.Config.Labels['com.docker.compose.service'] === service
                && row.Config.Labels['com.docker.compose.container-number'] === String(replica + 1));
            // Compose v5.6 retains a container when only the top-level volume
            // name changes, unless recreation is explicit.
            const retained = retainedVolumeMounts && (!args.includes('--force-recreate') || state.retainStaleVolumeBinding === volumeIdentity)
                ? state.containers.find(row =>
                row.Config.Labels['com.docker.compose.project'] === project
                && row.Config.Labels['com.docker.compose.service'] === service
                && row.Config.Labels['com.docker.compose.container-number'] === String(replica + 1)
                && row.Image === image.nativeId) : undefined;
            return { Id: retained ? retained.Id : id, Name: '/' + project + '-' + service + '-' + (replica + 1), Image: image.nativeId,
            Config: { Labels: { 'com.docker.compose.project': project, 'com.docker.compose.service': service,
                'com.docker.compose.project.working_dir': args[args.indexOf('--project-directory') + 1],
                'com.docker.compose.project.config_files': files.map(file => file.path).join(','),
                'com.docker.compose.oneoff': 'False',
                'com.docker.compose.container-number': String(replica+1) },
                Env: Object.entries(definition.environment || {}).map(([name, value]) => name + '=' + value),
                StopTimeout: definition.stop_grace_period === undefined ? undefined
                    : Number(String(definition.stop_grace_period).replace(/s$/, '')) },
            HostConfig: { RestartPolicy: { Name: definition.restart || 'no', MaximumRetryCount: 0 },
                Memory: 0, CpuShares: 0 },
            State: { Status: state.imageExit?.[image.image.configDigest] ? 'exited'
                : args.includes('--no-start') ? retained?.State.Status ?? 'created' : 'running',
                ExitCode: state.imageExit?.[image.image.configDigest] ?? 0,
                Health: definition.healthcheck?.disable ? undefined
                    : { Status: state.imageHealth[image.image.configDigest] || state.health[service] || 'healthy' } },
            Mounts: retained ? retained.Mounts : [...(definition.volumes || []).filter(mount => mount.type === 'volume').map(mount => ({
                Type: 'volume', Name: model.volumes[mount.source].name,
                Source: '/var/lib/docker/volumes/' + model.volumes[mount.source].name + '/_data',
                Destination: mount.target, RW: mount.read_only !== true })), ...imageVolumeMounts(image, definition, id, replaced)],
            RestartCount: previous?.RestartCount ?? 0, NetworkSettings: { Ports: Object.fromEntries(
                [...new Set((definition.ports || []).map(port => String(port.target) + '/' + (port.protocol || 'tcp')))]
                    .map(key => [key, definition.ports.filter(port => String(port.target) + '/' + (port.protocol || 'tcp') === key)
                        .map(port => {
                            // Docker assigns an ephemeral host port when Compose omits it or requests zero.
                            const published = Number(port.published) > 0 ? port.published
                                : (state.nextPublishedPort = (state.nextPublishedPort || 49151) + 1);
                            return { HostIp: port.host_ip || '0.0.0.0', HostPort: String(published) };
                        })])),
                Networks: Object.fromEntries(Object.keys(definition.networks || {}).map(key => {
                    const network = findNetwork(model.networks[key]);
                    if (!network) throw new Error('fixture_network_unavailable');
                    return [network.Name, { NetworkID: network.Id }];
                })) } };
        });
    })];
    // Compose creates a project-labelled named volume when it starts the first
    // service that mounts it. Native cleanup reads this Docker inventory.
    for (const definition of Object.values(model.services)) for (const mount of definition.volumes || []) {
        if (mount.type !== 'volume') continue;
        const volume = model.volumes[mount.source];
        if (volume.external || state.volumes.some(row => row.name === volume.name)) continue;
        state.volumes.push({ name: volume.name, project });
    }
    save();
    for (const row of state.containers) if (row.State.ExitCode) {
        state.logs ||= {};
        state.logs[row.Id] = { stdout: '', stderr: 'candidate failed: exit '+row.State.ExitCode+' password=' +
            row.Config.Env.find(value => value.startsWith('DEPLOY_PASSWORD=')).slice('DEPLOY_PASSWORD='.length)+'\n' };
    }
    save();
    if (state.containers.some(row => row.Config.Labels['com.docker.compose.project'] === project && row.State.ExitCode)) {
        process.stderr.write('container exited (2)\n'); process.exit(1);
    }
    if (args.includes('--wait') && state.containers.some(row => row.Config.Labels['com.docker.compose.project'] === project
        && row.State.Health?.Status === 'unhealthy')) {
        process.stderr.write('container candidate is unhealthy\n');
        process.exit(1);
    }
    if (state.activationCommandFailure === 'afterCreate') {
        process.stderr.write('OCI runtime create failed: exec: /private-missing-entrypoint-sentinel: no such file or directory\n');
        process.exit(1);
    }
    if (state.holdActivationReply) {
        state.holdingActivationReply = true; save();
        let released = false;
        const release = () => {
            if (released || JSON.parse(fs.readFileSync(statePath, 'utf8')).holdActivationReply) return;
            released = true; watcher.close();
        };
        const watcher = fs.watch(__dirname, (_, file) => { if (String(file) === 'docker-state.json') release(); });
        release();
    }
    if (state.stageOutputEnvironmentKey) {
        // Reproduce Compose 5.6.0's repeated resource progress on stderr,
        // observed directly on nl3 without Happier's writer in the path.
        for (const resource of ['Network '+project+'_default', 'Volume '+project+'_data']) {
            for (const transition of ['Creating', 'Created']) {
                process.stderr.write(' '+resource+' '+transition+' \n');
                process.stderr.write(' '+resource+' '+transition+' \n');
            }
        }
        for (const transition of ['Creating', 'Created', 'Starting', 'Started', 'Waiting', 'Healthy']) {
            process.stderr.write(' Container '+project+'-app-1 '+transition+' \n');
        }
        const value = Object.values(model.services).map(service => service.environment?.[state.stageOutputEnvironmentKey])
            .find(value => typeof value === 'string' && value.length > 0);
        if (!value) throw new Error('fixture_stage_environment_missing');
        // Retain only this fixture's diagnostic sentinel for the later native
        // cleanup response; this does not inject an undeclared app variable.
        state.stageOutputValue = value; save();
        const split = Math.floor(value.length / 2);
        process.stdout.write('native rollout '+value.slice(0, split));
        setImmediate(() => {
            process.stdout.write(value.slice(split)+' PORT=3000\n');
            process.stderr.write('native diagnostic '+value.slice(0, split));
            setImmediate(() => process.stderr.write(value.slice(split)+' PORT=3000\n'));
        });
    }
} else if (args[0] === 'run' || args[0] === 'create') {
    if (args[0] === 'run' && !args.includes('--rm') || args[args.indexOf('--pull') + 1] !== 'never') throw new Error('fixture_unsafe_operation_container');
    const mounts = args.flatMap((arg, index) => arg === '--mount' ? [Object.fromEntries(args[index + 1].split(',').map(field => {
        const equals = field.indexOf('='); return equals < 0 ? [field, true] : [field.slice(0, equals), field.slice(equals + 1)];
    }))] : []);
    const image = args.find(arg => imageFor(arg));
    if (!image) throw new Error('fixture_missing_operation_image');
    const isolatedHelper = !args.includes('--repo') && args.includes('--read-only') && args[args.indexOf('--network') + 1] === 'none';
    const sqliteHelper = isolatedHelper && imageFor(image).image.service === 'sqlite' && args.includes('-batch') && args.includes('-bail');
    for (const mount of mounts) {
        const repository = mount.type === 'bind' && mount.target === '/run/happier/backup/repository';
        const restoreStage = mount.type === 'volume' && mount.target === '/happier/staging';
        const sqliteWalSource = sqliteHelper && args.includes('-readonly') && mount.type === 'volume'
            && mount.target === '/happier/source' && mount['volume-nocopy'] === true;
        if (!repository && !restoreStage && !sqliteWalSource && mount.readonly !== true) throw new Error('fixture_writable_backup_mount');
        if (mount.type === 'bind' && !(repository ? fs.statSync(mount.source).isDirectory() : fs.statSync(mount.source).isFile())) {
            throw new Error('fixture_missing_bind_source');
        }
    }
    const environment = Object.fromEntries(args.flatMap((arg, index) => arg === '--env' ? [args[index + 1]] : []).map(entry => {
        const equal = entry.indexOf('='); return equal < 0 ? [entry, process.env[entry]] : [entry.slice(0, equal), entry.slice(equal + 1)];
    }));
    const password = mounts.find(mount => mount.type === 'bind' && mount.target === environment.RESTIC_PASSWORD_FILE);
    const entrypoint = args[args.indexOf('--entrypoint') + 1];
    const archiveTool = entrypoint === '/bin/tar';
    const stageReader = isolatedHelper && entrypoint === '/bin/cat' && imageFor(image).image.service === 'restic'
        && mounts.some(mount => mount.type === 'volume' && mount.target === '/happier/staging');
    if (!password && !archiveTool && !sqliteHelper && !stageReader) throw new Error('fixture_missing_operation_credentials');
    const output = { passwordReadable: password ? fs.readFileSync(password.source, 'utf8').startsWith('repository-') : false,
        accessPresent: environment.AWS_ACCESS_KEY_ID?.startsWith('access-') === true,
        secretPresent: environment.AWS_SECRET_ACCESS_KEY?.startsWith('secret-') === true,
        readOnlyData: mounts.some(mount => mount.type === 'volume' && mount.readonly === true && mount['volume-nocopy'] === true) };
    const name = args[args.indexOf('--name') + 1];
    const id = hash(name);
    const row = { Id: id, Name: '/' + name, Image: imageFor(image).nativeId,
        Config: { Labels: { 'happier.operation': name } }, Mounts: [],
        State: { Status: args[0] === 'create' ? 'created' : 'running', ExitCode: 0 } };
    const finish = () => {
        withStateLock(current => {
            if (!current.containers.some(value => value.Id === id)) current.containers.push(row);
            current.operationOutputs = { ...current.operationOutputs, [id]: output };
            if (args[0] === 'run') current.containers = current.containers.filter(value => value.Id !== id);
        });
        if (args[0] === 'create') write(id + '\n'); else writeOperation(output);
    };
    if (state.holdOperationConstruction) {
        state.pendingOperation = { kind: args[0], row, output }; save();
        let completed = false;
        const release = () => {
            if (completed || JSON.parse(fs.readFileSync(statePath, 'utf8')).holdOperationConstruction) return;
            completed = true; watcher.close(); finish();
        };
        const watcher = fs.watch(__dirname, (_, file) => { if (String(file) === 'docker-state.json') release(); });
        release();
    } else finish();
} else if (args[0] === 'restart') {
    const selected = state.containers.filter(row => args.slice(1).includes(row.Id));
    if (!selected.length || selected.length !== args.length - 1) throw new Error('fixture_missing_restart_container');
    for (const row of selected) row.State.Status = 'running';
    save();
} else if (args[0] === 'start') {
    if (!args.includes('--attach') || !args.includes('--interactive')) throw new Error('fixture_unattached_operation_start');
    const started = withStateLock(current => {
        const row = current.containers.find(row => row.Id === args.at(-1));
        if (!row || !current.operationOutputs?.[row.Id]) throw new Error('fixture_missing_created_operation');
        row.State.Status = 'exited';
        return { id: row.Id, exitCode: row.State.ExitCode, output: current.operationOutputs[row.Id] };
    });
    const perContainerStdout = path.join(__dirname, 'op-stdout-' + started.id);
    if (fs.existsSync(perContainerStdout)) {
        process.stdout.write(fs.readFileSync(perContainerStdout));
        try { fs.unlinkSync(perContainerStdout); } catch {}
    } else {
        writeOperation(started.output);
    }
    process.exitCode = started.exitCode;
} else if (args[0] === 'compose' && (args.includes('exec') || args.includes('run'))) {
    const mode = args.includes('exec') ? 'exec' : 'run';
    const offset = args.indexOf(mode);
    const shell = mode === 'exec' && args[offset + 1] === '-it' && args[offset + 3] === '/bin/sh'
        && args.length === offset + 4;
    if (!shell && (!args.includes('-T') || args.includes('-it') || mode === 'run'
        && (!args.includes('--rm') || !args.includes('--no-deps') || args.includes('--no-build')
            || args[args.indexOf('--pull') + 1] !== 'never'))) throw new Error('fixture_unsafe_finite_command');
    const outcome = state.commandOutcome || {};
    const runModel = mode === 'run' ? loadNativeModel(files[0]) : undefined;
    let serviceIndex = mode === 'run' ? args.indexOf('--no-deps') + 1 : offset + 2;
    const environmentOverrides = new Map();
    while (args[serviceIndex] === '--env') {
        const name = args[serviceIndex + 1];
        environmentOverrides.set(name, process.env[name]);
        serviceIndex += 2;
    }
    const runService = mode === 'run' ? args[serviceIndex] : undefined;
    const commandService = runService ? runModel?.services?.[runService] : undefined;
    const argv = args.slice(serviceIndex + 1);
    state.commands = [...(state.commands || []), { mode, argv, running: !!outcome.hold,
        ...(commandService ? { imageConfigDigest: imageFor(commandService.image)?.image.configDigest,
            environmentMatchesExpected: Object.entries(outcome.expectedServiceValues?.environment || {})
                .every(([name, value]) => commandService.environment?.[name] === value) } : {}) }]; save();
    const complete = () => {
    if (outcome.expectedRunImageConfigDigest) {
        const service = runService;
        const nativeImage = imageFor(runModel?.services?.[service]?.image);
        write(JSON.stringify({ candidateImageMatches: nativeImage?.image.configDigest === outcome.expectedRunImageConfigDigest }));
    }
    if (outcome.expectedServiceValues) {
        const service = runService ? runModel?.services?.[runService] : undefined;
        const expected = outcome.expectedServiceValues;
        write(JSON.stringify({ environmentMatchesExpected: Object.entries(expected.environment || {}).every(([name, value]) => service?.environment?.[name] === value)
                && (expected.absentEnvironmentKeys || []).every(name => !Object.hasOwn(service?.environment || {}, name)),
            labelsMatchExpected: Object.entries(expected.labels || {}).every(([name, value]) => service?.labels?.[name] === value) }));
    }
    // Only this fixture's Docker client dies: the native command's exit ACK
    // never arrives, so client-tree settlement cannot prove native completion.
    if (outcome.loseExitAcknowledgement) { process.kill(process.pid, 'SIGTERM'); return; }
    if (!outcome.hold) {
        const current = JSON.parse(fs.readFileSync(statePath, 'utf8'));
        const command = current.commands.at(-1);
        if (command) { command.running = false; command.completed = true; command.exitCode = outcome.exitCode || 0; }
        save(current);
    }
    if (outcome.environmentKey) {
        const project = args[args.indexOf('--project-name') + 1];
        const service = args[serviceIndex];
        const container = state.containers.find(row => row.Config.Labels['com.docker.compose.project'] === project
            && row.Config.Labels['com.docker.compose.service'] === service && row.State.Status === 'running');
        const value = environmentOverrides.has(outcome.environmentKey) ? environmentOverrides.get(outcome.environmentKey)
            : mode === 'exec' ? container?.Config.Env.find(entry => entry.startsWith(outcome.environmentKey + '='))
                ?.slice(outcome.environmentKey.length + 1) : runModel?.services?.[service]?.environment?.[outcome.environmentKey];
        write(outcome.expectedEnvironmentValue === undefined ? value || '' : JSON.stringify({
            matchesExpected: (value ?? '') === outcome.expectedEnvironmentValue, present: value !== undefined }));
    }
    if (outcome.stdout) write(outcome.stdout);
    if (outcome.resource) {
        const { kind, source, expectedValue } = outcome.resource;
        const service = runService;
        const reference = runModel?.services?.[service]?.[kind]?.find(item => typeof item === 'string' ? item === source : item.source === source);
        const resource = reference ? runModel?.[kind]?.[source] : undefined;
        let value;
        if (resource) {
            if (resource.file !== undefined) throw new Error('fixture_resource_requires_native_injection');
            value = resource[kind === 'secrets' ? 'x-#value' : 'content'];
            if (resource.environment && (kind === 'configs' || !value)) {
                if (!Object.hasOwn(nativeEnvironment, resource.environment)) throw new Error('fixture_resource_environment_unavailable');
                value = nativeEnvironment[resource.environment];
            }
        }
        write(JSON.stringify({ exists: !!reference, matchesExpected: value === expectedValue,
            ...(reference && typeof reference === 'object' ? { uid: reference.uid, gid: reference.gid, mode: reference.mode } : {}) }));
    }
    if (outcome.stderr) process.stderr.write(outcome.stderr);
    if (outcome.hold) { process.stdin.resume(); setInterval(() => {}, 1000); }
    else process.exitCode = outcome.exitCode || 0;
    };
    if (state.holdCommandReplies && !outcome.hold) {
        let emitted = false;
        const release = () => {
            if (emitted || JSON.parse(fs.readFileSync(statePath, 'utf8')).holdCommandReplies) return;
            emitted = true; watcher.close(); complete();
        };
        const watcher = fs.watch(__dirname, (_, file) => { if (String(file) === 'docker-state.json') release(); });
        release();
    } else complete();
} else if (args[0] === 'ps') {
    const filters = args.flatMap((arg, index) => arg === '--filter' ? [args[index + 1]] : []);
    const includesNetwork = filters.some(filter => filter.startsWith('network='));
    const relays = includesNetwork ? Object.values(state.privateRelays || {}).flatMap(relay => {
        const network = state.networks.find(row => row.Id === relay.networkId);
        return network ? [{ Id: relay.id, Mounts: [], State: { Running: relay.running },
            Config: { Labels: { 'dev.happier.private-relay.directory': relay.directory } },
            NetworkSettings: { Networks: { [network.Name]: { NetworkID: network.Id } } } }] : [];
    }) : [];
    const rows = [...state.containers, ...(state.nativeCaddy && includesNetwork ? [state.nativeCaddy] : []), ...relays];
    write(rows.filter(row => (args.includes('--all') || row.State.Status === 'running' || row.State.Running === true) && filters.every(filter => {
        if (filter.startsWith('status=')) return row.State.Status === filter.slice('status='.length);
        if (filter.startsWith('volume=')) return row.Mounts.some(mount => mount.Name === filter.slice('volume='.length));
        if (filter.startsWith('id=')) return row.Id === filter.slice('id='.length);
        if (filter.startsWith('network=')) return Object.entries(row.NetworkSettings.Networks).some(([name, attachment]) =>
            name === filter.slice('network='.length) || attachment.NetworkID === filter.slice('network='.length));
        const label = filter.slice('label='.length);
        const separator = label.indexOf('=');
        return separator < 0 ? Object.hasOwn(row.Config.Labels, label)
            : row.Config.Labels[label.slice(0, separator)] === label.slice(separator + 1);
    })).map(row => args.at(-1).includes('.Label "com.docker.compose.project"')
        ? row.Id + ' ' + row.Config.Labels['com.docker.compose.project'] : row.Id).join('\n'));
} else if (args[0] === 'volume' && args[1] === 'create') {
    const name = args.at(-1);
    if (state.volumes.some(row => row.name === name)) throw new Error('fixture_volume_already_exists');
    const label = key => args.find(arg => arg.startsWith(key + '='))?.slice(key.length + 1);
    state.volumes.push({ name, project: label('com.docker.compose.project'), replaces: label('happier.replaces'),
        restoredAt: label('happier.restored-at') }); save(); write(name);
} else if (args[0] === 'volume' && args[1] === 'ls') {
    const project = args.find(arg => arg.startsWith('label=com.docker.compose.project='))?.slice('label=com.docker.compose.project='.length);
    const anonymous = args.includes('label=com.docker.volume.anonymous');
    const replaces = args.includes('label=happier.replaces');
    write(state.volumes.filter(row => (!project || row.project === project) && (!anonymous || row.anonymous) && (!replaces || row.replaces))
        .map(row => replaces ? [row.name, row.replaces, row.restoredAt].join('\t') : row.name).join('\n'));
} else if (args[0] === 'volume' && args[1] === 'rm') {
    const names = args.slice(2);
    state.volumes = state.volumes.filter(row => !names.includes(row.name));
    save();
} else if (args[0] === 'network' && args[1] === 'inspect') {
    const selected = state.networks.filter(row => args.slice(2).some(identity => identity === row.Id || identity === row.Name));
    if (selected.length !== args.length - 2) process.exitCode = 1;
    else write(selected);
} else if (args[0] === 'network' && args[1] === 'ls') {
    const filters = args.flatMap((arg, index) => arg === '--filter' ? [args[index + 1]] : []);
    write(state.networks.filter(row => filters.every(filter => {
        const label = filter.slice('label='.length);
        const separator = label.indexOf('=');
        return separator < 0 ? Object.hasOwn(row.Labels, label)
            : row.Labels[label.slice(0, separator)] === label.slice(separator + 1);
    })).map(row => {
        const format = args.includes('--format') ? args[args.indexOf('--format') + 1] : '';
        if (format === '{{.ID}}\t{{.Name}}\t{{.Label "com.docker.compose.project"}}') {
            return row.Id + '\t' + row.Name + '\t' + (row.Labels['com.docker.compose.project'] ?? '');
        }
        if (format === '{{.ID}}\t{{.Label "com.docker.compose.project"}}') {
            return row.Id + '\t' + (row.Labels['com.docker.compose.project'] ?? '');
        }
        return format === '{{.ID}}\t{{.Name}}' ? row.Id + '\t' + row.Name : row.Id;
    }).join('\n'));
} else if (args[0] === 'network' && args[1] === 'connect') {
    const network = state.networks.find(row => row.Id === args[2] || row.Name === args[2]);
    const caddy = state.nativeCaddy;
    if (!network || caddy?.Id !== args[3] || Object.hasOwn(network.Containers, caddy.Id)) process.exitCode = 1;
    else {
        network.Containers[caddy.Id] = { Name: caddy.Name.slice(1) };
        caddy.NetworkSettings.Networks[network.Name] = { NetworkID: network.Id };
        save();
    }
} else if (args[0] === 'network' && args[1] === 'disconnect') {
    const network = state.networks.find(row => row.Id === args[2]);
    const caddy = state.nativeCaddy;
    const attachment = Object.entries(caddy?.NetworkSettings.Networks || {}).find(([, value]) => value.NetworkID === args[2]);
    if (!network || caddy?.Id !== args[3] || !attachment || !Object.hasOwn(network.Containers, caddy.Id)) process.exitCode = 1;
    else {
        delete network.Containers[caddy.Id];
        delete caddy.NetworkSettings.Networks[attachment[0]];
        save();
    }
} else if (args[0] === 'network' && args[1] === 'rm') {
    // Docker's engine serializes concurrent removals; teardown issues them in parallel.
    withStateLock(current => {
        for (const id of args.slice(2)) {
            const network = current.networks.find(row => row.Id === id);
            // Docker also retains stopped container references omitted by network inspect.
            if (!network || Object.keys(network.Containers).length || current.containers.some(row =>
                Object.values(row.NetworkSettings.Networks).some(attachment => attachment.NetworkID === id))) {
                process.exitCode = 1; continue;
            }
            current.networks = current.networks.filter(row => row.Id !== id);
        }
    });
} else if (args[0] === 'stats') {
    for (const row of state.containers.filter(row => args.includes(row.Id) && row.State.Status === 'running')) {
        write(JSON.stringify({ ID: row.Id, CPUPerc: '--', MemUsage: state.accounting ? state.accounting.memoryBytes+'B / --' : '-- / --' })+'\n');
    }
} else if (args[0] === 'inspect' && args[1] === '--type' && args[2] === 'container') {
    const emit = () => {
        const current = JSON.parse(fs.readFileSync(statePath, 'utf8'));
        write(current.containers.filter(row => args.includes(row.Id)).map(row => ({ ...row,
            ...(row.State.Status === 'exited' && row.Config?.Env?.some(value => value.startsWith('OTEL_EXPORTER_OTLP_ENDPOINT='))
                ? { NetworkSettings: { ...row.NetworkSettings, Networks: Object.fromEntries(
                    Object.keys(row.NetworkSettings.Networks).map(name => [name, { NetworkID: '' }])) } } : {}),
            State: { ...row.State, Health: !row.State.Health || current.health[row.Config.Labels['com.docker.compose.service']] === 'not_reported' ? undefined : { Status: Object.values(current.images).find(image => image.nativeId === row.Image)
                && current.imageHealth[Object.values(current.images).find(image => image.nativeId === row.Image).image.configDigest]
                || current.health[row.Config.Labels['com.docker.compose.service']] || 'healthy' } } })));
    };
    if (state.holdNextContainerInspection) {
        // Consume one reply only: concurrent read-only cold selection must
        // still receive its genuine Docker evidence while supervision waits.
        state.holdNextContainerInspection = false;
        state.holdingContainerInspection = true;
        save();
        let emitted = false;
        const release = () => {
            if (emitted || JSON.parse(fs.readFileSync(statePath, 'utf8')).holdingContainerInspection) return;
            emitted = true; watcher.close(); emit();
        };
        const watcher = fs.watch(__dirname, (_, file) => { if (String(file) === 'docker-state.json') release(); });
        release();
    } else emit();
} else if (args[0] === 'exec') {
    // The SQL client is the external native boundary. Keep the production
    // service selection, process supervision, role setup and query parser real.
    const container = state.containers.find(row => row.Id === args[2]);
    if (!container) throw new Error('fixture_data_query_unconfigured');
    if (state.nativePostgresql && args.includes('/bin/bash')) {
        // Docker's container loopback maps to this fixture's actual PostgreSQL.
        // Keep the driver protocol, authentication, SQL and cancellation real.
        const socket = require('node:net').createConnection({ host: '127.0.0.1', port: state.nativePostgresql.port });
        socket.on('error', () => { process.exitCode = 1; process.stdin.destroy(); });
        socket.on('close', () => { process.stdin.unpipe(socket); process.stdin.destroy(); });
        process.stdin.pipe(socket); socket.pipe(process.stdout);
    } else {
    const script = fs.readFileSync(0, 'utf8');
    if (state.nativePostgresql) {
        const environment = Object.fromEntries(container.Config.Env.map(value => {
            const equal = value.indexOf('='); return [value.slice(0, equal), value.slice(equal + 1)];
        }));
        const result = require('node:child_process').spawnSync('/bin/sh', ['-s'], { input: script, encoding: 'utf8',
            env: { ...process.env, ...environment, PATH: path.dirname(state.nativePostgresql.clientPath) + path.delimiter + process.env.PATH,
                PGHOST: '127.0.0.1', PGHOSTADDR: '127.0.0.1' } });
        if (script.includes('ALTER ROLE happier_ro')) { state.readRoleBootstrapCount = (state.readRoleBootstrapCount || 0) + 1; save(); }
        process.stdout.write(result.stdout || ''); process.stderr.write(result.stderr || ''); process.exitCode = result.status ?? 1;
    } else if (script.includes('ALTER ROLE happier_ro')) {
        if (state.expectedReadRolePassword && !script.includes(Buffer.from(state.expectedReadRolePassword).toString('base64'))) {
            throw new Error('fixture_data_role_password_mismatch');
        }
        state.readRoleBootstrapCount = (state.readRoleBootstrapCount || 0) + 1; save();
        // The same exec also proves the new login with one read.
        if (script.includes('HAPPIER_PROOF')) write('1\n');
    } else {
        if (!script.includes('happier_ro')) throw new Error('fixture_data_query_requires_dedicated_role');
        if (state.expectedReadRolePassword && !script.includes(state.expectedReadRolePassword)) throw new Error('fixture_data_query_password_mismatch');
        write(state.readOnlyQueryOutput);
    }
    }
} else if (args[0] === 'logs') {
    const emit = () => {
        const current = JSON.parse(fs.readFileSync(statePath, 'utf8'));
        if (!current.containers.some(row => row.Id === args.at(-1))) {
            process.stderr.write('No such container\n'); process.exitCode = 1; return;
        }
        const output = current.logs && current.logs[args.at(-1)];
        if (output) { process.stdout.write(output.stdout); process.stderr.write(output.stderr); }
        else write('s0 deployment diagnostic\n');
    };
    if (state.holdLogs) {
        let emitted = false;
        const release = () => {
            if (emitted || JSON.parse(fs.readFileSync(statePath, 'utf8')).holdLogs) return;
            emitted = true; watcher.close(); emit();
        };
        const watcher = fs.watch(__dirname, (_, file) => { if (String(file) === 'docker-state.json') release(); });
        // The controller can release after the invocation is recorded but
        // before this watcher exists. Recheck after installing the watch.
        release();
    } else emit();
} else if (args[0] === 'container' && args[1] === 'stop') {
    if (args.includes('--timeout')) throw new Error('fixture_competing_stop_timeout');
    withStateLock(current => {
        for (const row of current.containers) if (args.includes(row.Id)) row.State.Status = 'exited';
    });
} else if (args[0] === 'container' && args[1] === 'rm') {
    if (fs.existsSync(path.join(__dirname, 'refuse-container-removal'))) {
        process.stderr.write('Docker could not remove the candidate\n');
        process.exitCode = 1; return;
    }
    if (args.includes('--volumes')) throw new Error('fixture_volume_removal_denied');
    const rmResult = withStateLock(current => {
        if (!args.includes('--force') && current.containers.some(row => args.includes(row.Id) && row.State.Status === 'running')) {
            return { blocked: true };
        }
        current.containers = current.containers.filter(row => !args.includes(row.Id));
        for (const id of args.slice(2)) if (current.logs) delete current.logs[id];
        for (const network of current.networks) for (const id of args.slice(2)) delete network.Containers[id];
        return { blocked: false, stageOutputEnvironmentKey: current.stageOutputEnvironmentKey, stageOutputValue: current.stageOutputValue };
    });
    if (rmResult.blocked) { process.exitCode = 1; return; }
    if (rmResult.stageOutputEnvironmentKey) {
        const value = rmResult.stageOutputValue;
        if (!value) throw new Error('fixture_stage_environment_missing');
        const split = Math.floor(value.length / 2);
        process.stdout.write('native cleanup '+value.slice(0, split));
        setImmediate(() => {
            process.stdout.write(value.slice(split)+' PORT=3000\n');
            process.stderr.write('native diagnostic '+value.slice(0, split));
            setImmediate(() => process.stderr.write(value.slice(split)+' PORT=3000\n'));
        });
    }
}
else throw new Error('fixture_unexpected_docker_command:' + JSON.stringify(args));
`);
    await chmod(executablePath, 0o755);

    async function registerImage(service: string, revision: string, options?: Readonly<{
        volumes?: readonly string[]; registryReferences?: readonly string[]; containerd?: boolean;
    }>) {
        const imageDirectory = join(directory, `image-${service}-${revision}`);
        // Composed journeys may register the same service/revision more than once
        // while sharing a Docker boundary; keep the fixture registration idempotent.
        await mkdir(imageDirectory, { recursive: true });
        const config = Buffer.from(JSON.stringify({ architecture: 'amd64', os: 'linux',
            config: { Labels: { 's0.revision': revision, 's0.service': service },
                ...(options?.volumes ? { Volumes: Object.fromEntries(options.volumes.map(target => [target, {}])) } : {}) },
            rootfs: { type: 'layers', diff_ids: [] } }));
        const configHex = createHash('sha256').update(config).digest('hex');
        const configFile = `${configHex}.json`;
        const manifestBytes = Buffer.from(JSON.stringify({ schemaVersion: 2,
            mediaType: 'application/vnd.oci.image.manifest.v1+json',
            config: { mediaType: 'application/vnd.oci.image.config.v1+json', digest: `sha256:${configHex}`, size: config.byteLength }, layers: [] }));
        const manifestHex = createHash('sha256').update(manifestBytes).digest('hex');
        const reference = `example/s0-${service}@sha256:${manifestHex}`;
        const image = { service, platform: 'linux/amd64', configDigest: `sha256:${configHex}`,
            manifestDigest: `sha256:${manifestHex}`, registryReference: reference } satisfies DeploymentImageV1;
        await writeFile(join(imageDirectory, configFile), config);
        await writeFile(join(imageDirectory, 'manifest.json'), JSON.stringify([{ Config: configFile, RepoTags: [], Layers: [] }]));
        const archive = join(directory, `image-${service}-${revision}.tar`);
        await createTar({ cwd: imageDirectory, file: archive }, [configFile, 'manifest.json']);
        const fixture = { image, archive, archiveDirectory: imageDirectory, containerd: options?.containerd,
            nativeId: options?.containerd ? image.manifestDigest : `sha256:${createHash('sha256').update(`native-store:${service}:${revision}`).digest('hex')}`,
            manifest: manifestBytes.toString('utf8'), configuration: config.toString('utf8') };
        const state = JSON.parse(await readFile(statePath, 'utf8')) as { images: Record<string, DockerImageFixture>;
            tags: Record<string, string>; registryManifests?: Record<string, string> };
        state.images[reference] = fixture;
        state.images[image.configDigest] = fixture;
        state.images[fixture.nativeId] = fixture;
        // The substituted registry serves the same CONFIG/manifest through its
        // authored tag and immutable repository digest, as Docker/Buildx does.
        for (const alias of options?.registryReferences ?? []) {
            const repository = alias.replace(/:[^/:@]+$/u, '');
            const immutable = `${repository}@${image.manifestDigest}`;
            state.tags[alias] = reference;
            state.tags[immutable] = reference;
            state.registryManifests = { ...state.registryManifests, [alias]: fixture.manifest,
                [immutable]: fixture.manifest };
        }
        await writeState(state);
        return image;
    }

    return {
        executablePath,
        registerImage,
        async readFailures(): Promise<readonly Readonly<{ command: string; operation?: string; errorClass: string; fixtureCode?: string }>[]> {
            return (await readFile(failuresPath, 'utf8')).trim().split('\n').filter(Boolean).map(line => JSON.parse(line));
        },
        async setImageContainerReference(nativeId: string, stateKind: 'running' | 'exited' | null, composeProject?: string, attachedNetwork?: string,
            workingDirectory?: string, composeService = 'app') {
            const state = JSON.parse(await readFile(statePath, 'utf8')) as { containers: Array<{ Id: string; Image: string;
                State: { Status: string }; Config: { Labels: Record<string, string>; Env: string[] };
                Mounts?: []; NetworkSettings?: { Ports: object; Networks: object } }> };
            const id = composeProject ? createHash('sha256').update(composeProject + nativeId).digest('hex')
                : `prune-container-${nativeId.slice('sha256:'.length)}`;
            state.containers = state.containers.filter(container => container.Id !== id);
            if (stateKind) state.containers.push({ Id: id, Image: nativeId, State: { Status: stateKind },
                Config: { Labels: composeProject ? { 'com.docker.compose.project': composeProject, 'com.docker.compose.service': composeService,
                    ...(workingDirectory ? { 'com.docker.compose.project.working_dir': workingDirectory } : {}) } : {}, Env: [] },
                Mounts: [], NetworkSettings: { Ports: {}, Networks: attachedNetwork ? { [attachedNetwork]: { NetworkID: attachedNetwork } } : {} } });
            await writeState(state);
        },
        async setPruneEngineId(engineId: string) {
            const state = JSON.parse(await readFile(statePath, 'utf8')) as Record<string, unknown>;
            state.engineId = engineId; await writeState(state);
        },
        async setImageInspectionOutput(output: string | null) {
            const state = JSON.parse(await readFile(statePath, 'utf8')) as Record<string, unknown>;
            if (output === null) delete state.imageInspectionOutput;
            else state.imageInspectionOutput = output;
            await writeState(state);
        },
        async holdImageRemovalReplies(hold: boolean) {
            const state = JSON.parse(await readFile(statePath, 'utf8')) as Record<string, unknown>;
            state.holdImageRemovalReplies = hold; await writeState(state);
        },
        async holdBuildReply(hold: boolean) {
            const state = JSON.parse(await readFile(statePath, 'utf8')) as Record<string, unknown>;
            state.holdBuildReply = hold; await writeState(state);
        },
        async holdPullReply(reference?: string) {
            const state = JSON.parse(await readFile(statePath, 'utf8')) as Record<string, unknown>;
            state.holdPullReply = reference; await writeState(state);
        },
        async readHeldDeployCommandPid(): Promise<number | undefined> {
            const state = JSON.parse(await readFile(statePath, 'utf8')) as { heldDeployCommandPid?: number };
            return state.heldDeployCommandPid;
        },
        async holdActivationReply(hold: boolean) {
            const state = JSON.parse(await readFile(statePath, 'utf8')) as Record<string, unknown>;
            state.holdActivationReply = hold; await writeState(state);
        },
        async waitForActivationReplyHeld() {
            await new Promise<void>((resolve, reject) => {
                const check = async () => {
                    try {
                        const state = JSON.parse(await readFile(statePath, 'utf8')) as { holdingActivationReply?: boolean };
                        if (state.holdingActivationReply) { watcher.close(); resolve(); }
                    } catch (error) { watcher.close(); reject(error); }
                };
                const watcher = watch(directory, (_, file) => { if (String(file) === 'docker-state.json') void check(); });
                watcher.on('error', reject);
                void check();
            });
        },
        async loseImageRemovalAcknowledgement(lose: boolean) {
            const state = JSON.parse(await readFile(statePath, 'utf8')) as Record<string, unknown>;
            state.loseImageRemovalAcknowledgement = lose; await writeState(state);
        },
        async setImageAliasInventoryUnavailable(unavailable: boolean) {
            const state = JSON.parse(await readFile(statePath, 'utf8')) as Record<string, unknown>;
            state.imageAliasInventoryUnavailable = unavailable; await writeState(state);
        },
        async readPruneReference(reference: string): Promise<string | null> {
            const state = JSON.parse(await readFile(statePath, 'utf8')) as { tags: Record<string, string>; images: Record<string, DockerImageFixture> };
            return state.images[state.tags[reference] || reference]?.nativeId ?? null;
        },
        async readPruneImageIds(): Promise<readonly string[]> {
            const state = JSON.parse(await readFile(statePath, 'utf8')) as { images: Record<string, DockerImageFixture> };
            return [...new Set(Object.values(state.images).map(image => image.nativeId))];
        },
        /** Recorded public registry/OS bytes, consumed by real image proof. */
        async registerRecordedImage(service: string, rootReference: string,
            record: Readonly<{ index: string; manifest: string; config: string }>) {
            const digest = (value: string) => `sha256:${createHash('sha256').update(value).digest('hex')}`;
            if (!rootReference.endsWith(`@${digest(record.index)}`)) throw new Error('fixture_registry_index_mismatch');
            const manifestDigest = digest(record.manifest);
            const manifest = JSON.parse(record.manifest) as { config: { digest: string } };
            if (manifest.config.digest !== digest(record.config)) throw new Error('fixture_registry_config_mismatch');
            const repository = rootReference.slice(0, rootReference.lastIndexOf('@'));
            const image = { service, platform: 'linux/amd64', indexDigest: digest(record.index), manifestDigest,
                configDigest: manifest.config.digest, registryReference: `${repository}@${manifestDigest}` };
            const archiveDirectory = join(directory, `image-${service}-recorded`);
            await mkdir(archiveDirectory);
            const file = image.configDigest.slice(7) + '.json';
            await writeFile(join(archiveDirectory, file), record.config);
            await writeFile(join(archiveDirectory, 'manifest.json'), JSON.stringify([{ Config: file, RepoTags: [], Layers: [] }]));
            const archive = join(directory, `image-${service}-recorded.tar`);
            await createTar({ cwd: archiveDirectory, file: archive }, [file, 'manifest.json']);
            const nativeId = image.configDigest;
            const fixture = { image, nativeId, archiveDirectory, archive, manifest: record.manifest, configuration: record.config };
            const state = JSON.parse(await readFile(statePath, 'utf8')) as { images: Record<string, DockerImageFixture>;
                registryManifests?: Record<string, string> };
            for (const name of [image.registryReference, image.configDigest, rootReference]) state.images[name] = fixture;
            state.registryManifests = { ...state.registryManifests, [rootReference]: record.index,
                [image.registryReference]: record.manifest };
            await writeState(state);
        },
        /** Only external Docker state changes; receipt/native identity logic remains production. */
        async setImagePruneState(reference: string, facts: Readonly<{ repoTags: readonly string[]; repoDigests: readonly string[] }>): Promise<string> {
            const state = JSON.parse(await readFile(statePath, 'utf8')) as { images: Record<string, DockerImageFixture>;
                tags: Record<string, string>; pruneImages?: Record<string, { repoTags: string[]; repoDigests: string[] }> };
            const image = state.images[state.tags[reference] || reference];
            if (!image) throw new Error('fixture_image_unavailable');
            state.pruneImages ??= {};
            for (const alias of [...(state.pruneImages[image.nativeId]?.repoTags ?? []), ...(state.pruneImages[image.nativeId]?.repoDigests ?? [])]) {
                if (state.images[state.tags[alias]]?.nativeId === image.nativeId) delete state.tags[alias];
            }
            state.pruneImages[image.nativeId] = { repoTags: [...facts.repoTags], repoDigests: [...facts.repoDigests] };
            for (const alias of [...facts.repoTags, ...facts.repoDigests]) state.tags[alias] = image.nativeId;
            await writeState(state);
            return image.nativeId;
        },
        async setStorageDiskUsageUnavailable(unavailable: boolean) {
            const state = JSON.parse(await readFile(statePath, 'utf8'));
            state.storageDiskUsageUnavailable = unavailable;
            await writeState(state);
        },
        async setStorageImageUsage(nativeId: string, usage: Readonly<{ SharedSize?: number; Containers?: number; Descriptor?: null }>) {
            const state = JSON.parse(await readFile(statePath, 'utf8'));
            state.storageImageUsage = { ...state.storageImageUsage, [nativeId]: usage };
            await writeState(state);
        },
        /** Deterministic Docker build output; host source/build/receipt logic stays real. */
        async registerBuildResult(service: string, revision: string) {
            const image = await registerImage(service, revision);
            const state = JSON.parse(await readFile(statePath, 'utf8')) as { buildImages?: Record<string, string> };
            state.buildImages = { ...state.buildImages, [service]: image.registryReference };
            await writeState(state);
            return image;
        },
        async setNativeRestartCount(service: string, restartCount: number) {
            const state = JSON.parse(await readFile(statePath, 'utf8')) as { containers: Array<{
                Config: { Labels: Record<string, string> }; RestartCount: number;
            }> };
            for (const row of state.containers) if (row.Config.Labels['com.docker.compose.service'] === service) row.RestartCount = restartCount;
            await writeState(state);
        },
        async seedVolume(name: string, project: string) {
            const state = JSON.parse(await readFile(statePath, 'utf8')) as { volumes: Array<{ name: string; project: string }> };
            state.volumes.push({ name, project });
            await writeState(state);
        },
        async readVolumeNames() {
            const state = JSON.parse(await readFile(statePath, 'utf8')) as { volumes: Array<{ name: string; anonymous?: true }> };
            return state.volumes.filter(volume => !volume.anonymous).map(volume => volume.name).sort();
        },
        async readAnonymousVolumeNames() {
            const state = JSON.parse(await readFile(statePath, 'utf8')) as { volumes: Array<{ name: string; anonymous?: true }> };
            return state.volumes.filter(volume => volume.anonymous).map(volume => volume.name).sort();
        },
        async setVolumeMountSource(name: string, source: string) {
            const state = JSON.parse(await readFile(statePath, 'utf8')) as {
                containers: Array<{ Mounts: Array<{ Type: string; Name?: string; Source?: string }> }> };
            for (const container of state.containers) for (const mount of container.Mounts) {
                if (mount.Type === 'volume' && mount.Name === name) mount.Source = source;
            }
            await writeState(state);
        },
        async setStageOutputEnvironmentKey(name: string) {
            const state = JSON.parse(await readFile(statePath, 'utf8')) as Record<string, unknown>;
            state.stageOutputEnvironmentKey = name;
            await writeState(state);
        },
        async setOperationStdout(bytes: Uint8Array) {
            const state = JSON.parse(await readFile(statePath, 'utf8')) as Record<string, unknown>;
            state.operationStdoutBase64 = Buffer.from(bytes).toString('base64');
            await writeState(state);
        },
        async holdRuntimeLogReads(hold: boolean) {
            const state = JSON.parse(await readFile(statePath, 'utf8')) as Record<string, unknown>;
            state.holdLogs = hold;
            await writeState(state);
        },
        async holdNextContainerInspection(hold: boolean) {
            const state = JSON.parse(await readFile(statePath, 'utf8')) as Record<string, unknown>;
            state.holdNextContainerInspection = hold;
            state.holdingContainerInspection = false;
            await writeState(state);
        },
        async isContainerInspectionHeld() {
            const state = JSON.parse(await readFile(statePath, 'utf8')) as Record<string, unknown>;
            return state.holdingContainerInspection === true;
        },
        async setCommandOutcome(outcome: Readonly<{ stdout?: string; stderr?: string; exitCode?: number; environmentKey?: string; hold?: boolean;
            loseExitAcknowledgement?: boolean;
            expectedEnvironmentValue?: string;
            expectedRunImageConfigDigest?: string;
            expectedServiceValues?: Readonly<{ environment?: Readonly<Record<string, string>>; labels?: Readonly<Record<string, string>>;
                absentEnvironmentKeys?: readonly string[] }>;
            resource?: Readonly<{ kind: 'secrets' | 'configs'; source: string; expectedValue?: string }> }>) {
            const state = JSON.parse(await readFile(statePath, 'utf8')) as Record<string, unknown>;
            state.commandOutcome = outcome;
            await writeState(state);
        },
        async setReadOnlyQueryOutput(stdout: string, expectedPassword?: string) {
            const state = JSON.parse(await readFile(statePath, 'utf8')) as Record<string, unknown>;
            state.readOnlyQueryOutput = stdout;
            state.expectedReadRolePassword = expectedPassword;
            await writeState(state);
        },
        /** Map the existing Docker process boundary to a real PostgreSQL fixture. */
        async attachNativePostgresql(input: Readonly<{ port: number; psqlPath: string }>) {
            const clientDirectory = join(directory, 'native-postgresql');
            await mkdir(clientDirectory, { recursive: true });
            const clientPath = join(clientDirectory, 'psql');
            await writeFile(clientPath, `#!${process.execPath}\n` + `const { spawnSync } = require('node:child_process');\n`
                + `const args = process.argv.slice(2).map((value, index, all) => value.startsWith('--port=') ? '--port=${input.port}' : all[index - 1] === '--port' ? '${input.port}' : value);\n`
                + `const result = spawnSync(${JSON.stringify(input.psqlPath)}, args, { stdio: 'inherit', env: process.env }); process.exitCode = result.status ?? 1;\n`);
            await chmod(clientPath, 0o755);
            const state = JSON.parse(await readFile(statePath, 'utf8')) as Record<string, unknown>;
            state.nativePostgresql = { ...input, clientPath };
            await writeState(state);
        },
        async readReadRoleBootstrapCount(): Promise<number> {
            const state = JSON.parse(await readFile(statePath, 'utf8')) as { readRoleBootstrapCount?: number };
            return state.readRoleBootstrapCount ?? 0;
        },
        /** Test verifier reads actual finite native-boundary evidence, not an admission stub. */
        async readCommandConfigurations(): Promise<readonly Readonly<{ imageConfigDigest?: string; environmentMatchesExpected?: boolean }>[]> {
            const state = JSON.parse(await readFile(statePath, 'utf8')) as { commands?: readonly {
                mode: string; imageConfigDigest?: string; environmentMatchesExpected?: boolean;
            }[] };
            return (state.commands ?? []).filter(command => command.mode === 'run').map(command => ({
                imageConfigDigest: command.imageConfigDigest, environmentMatchesExpected: command.environmentMatchesExpected,
            }));
        },
        /** Test verifier reads actual finite native-boundary evidence, not an admission stub. */
        async readCompletedCommand(argv: readonly string[]): Promise<number | null> {
            const state = JSON.parse(await readFile(statePath, 'utf8')) as { commands?: readonly {
                mode: string; argv: readonly string[]; running: boolean; completed?: boolean; exitCode?: number;
            }[] };
            const command = state.commands?.find(row => row.mode === 'run' && row.completed && !row.running
                && row.argv.length === argv.length && argv.every((arg, index) => row.argv[index] === arg));
            return typeof command?.exitCode === 'number' ? command.exitCode : null;
        },
        async holdCommandReplies(hold: boolean) {
            const state = JSON.parse(await readFile(statePath, 'utf8')) as Record<string, unknown>;
            state.holdCommandReplies = hold;
            await writeState(state);
        },
        /** `anonymousVolumes` are image VOLUME mounts Docker created for this container. */
        async seedComposeGeneration(projectName: string, health?: 'healthy', anonymousVolumes: readonly string[] = []) {
            const state = JSON.parse(await readFile(statePath, 'utf8')) as { containers: unknown[];
                volumes: Array<{ name: string; anonymous: true }> };
            const id = '9'.repeat(64);
            for (const name of anonymousVolumes) state.volumes.push({ name, anonymous: true });
            state.containers.push({ Id: id, RestartCount: 0,
                State: { Status: 'running', ...(health ? { Health: { Status: health } } : {}) },
                Mounts: anonymousVolumes.map(name => ({ Type: 'volume', Name: name, Source: `/var/lib/docker/volumes/${name}/_data`,
                    Destination: '/var/lib/postgresql/data', RW: true })), NetworkSettings: { Ports: {}, Networks: {} },
                Config: { Labels: { 'com.docker.compose.project': projectName, 'com.docker.compose.service': 'app' } } });
            await writeState(state);
        },
        /** Docker network inventory, including exact labels and active endpoints. */
        async seedNetwork(id: string, project?: string, endpointIds: readonly string[] = [],
            bridge?: Readonly<{ subnet: string; gateway: string }>) {
            const state = JSON.parse(await readFile(statePath, 'utf8')) as { networks: Array<{
                Id: string; Labels: Record<string, string>; Containers: Record<string, object>;
            }> };
            state.networks.push({ Id: id, Labels: project ? { 'com.docker.compose.project': project } : {},
                Containers: Object.fromEntries(endpointIds.map(endpoint => [endpoint, {}])),
                ...(bridge ? { Name: id, Driver: 'bridge', Scope: 'local',
                    IPAM: { Config: [{ Subnet: bridge.subnet, Gateway: bridge.gateway }] } } : {}) });
            await writeState(state);
        },
        async readNativeCaddyAttachments(): Promise<Readonly<{ containerId: string; networkIds: readonly string[] }> | null> {
            const state = JSON.parse(await readFile(statePath, 'utf8')) as { nativeCaddy?: {
                Id: string; NetworkSettings: { Networks: Record<string, { NetworkID: string }> };
            } };
            return state.nativeCaddy ? { containerId: state.nativeCaddy.Id,
                networkIds: Object.values(state.nativeCaddy.NetworkSettings.Networks).map(network => network.NetworkID) } : null;
        },
        async readNetworkEndpoints(id: string): Promise<readonly string[]> {
            const state = JSON.parse(await readFile(statePath, 'utf8')) as { networks: Array<{ Id: string; Containers: Record<string, object> }> };
            return Object.keys(state.networks.find(network => network.Id === id)?.Containers ?? {});
        },
        async readNetworkIds(project?: string): Promise<readonly string[]> {
            const state = JSON.parse(await readFile(statePath, 'utf8')) as { networks: Array<{ Id: string; Labels: Record<string, string> }> };
            return state.networks.filter(network => project === undefined || network.Labels['com.docker.compose.project'] === project)
                .map(network => network.Id);
        },
        async stopCurrentContainers() {
            const state = JSON.parse(await readFile(statePath, 'utf8')) as { containers: Array<{ State: { Status: string } }> };
            for (const row of state.containers) row.State.Status = 'exited';
            await writeState(state);
        },
        async holdOperationConstruction() {
            const state = JSON.parse(await readFile(statePath, 'utf8')) as Record<string, unknown>;
            state.holdOperationConstruction = true;
            delete state.pendingOperation;
            await writeState(state);
        },
        async waitForOperationConstruction(): Promise<'run' | 'create'> {
            return new Promise((resolve, reject) => {
                const watcher = watch(directory, (_event, file) => { if (String(file) === 'docker-state.json') void read(); });
                const read = async () => {
                    try {
                        const state = JSON.parse(await readFile(statePath, 'utf8')) as { pendingOperation?: { kind: 'run' | 'create' } };
                        if (state.pendingOperation) { watcher.close(); resolve(state.pendingOperation.kind); }
                    } catch (error) { watcher.close(); reject(error); }
                };
                void read();
            });
        },
        async releaseOperationConstruction() {
            const state = JSON.parse(await readFile(statePath, 'utf8')) as { holdOperationConstruction?: boolean;
                containers: Array<{ Id: string }>; pendingOperation?: { row: { Id: string }; output: unknown };
                operationOutputs?: Record<string, unknown> };
            const pending = state.pendingOperation;
            if (!pending) throw new Error('Expected a held native constructor');
            // Docker Engine commits independently of a cancelled local CLI.
            state.containers.push(pending.row);
            state.operationOutputs = { ...state.operationOutputs, [pending.row.Id]: pending.output };
            state.holdOperationConstruction = false;
            await writeState(state);
        },
        async readContainerIds(project?: string): Promise<readonly string[]> {
            const state = JSON.parse(await readFile(statePath, 'utf8')) as {
                containers: Array<{ Id: string; Config: { Labels: Record<string, string> } }> };
            return state.containers.filter(row => project === undefined || row.Config.Labels['com.docker.compose.project'] === project)
                .map(row => row.Id);
        },
        async readOperationContainerIds(): Promise<readonly string[]> {
            const state = JSON.parse(await readFile(statePath, 'utf8')) as { containers: Array<{ Id: string; Config: { Labels: Record<string, string> } }> };
            return state.containers.filter(row => row.Config.Labels['happier.operation']).map(row => row.Id);
        },
        async setActivationCommandFailure(failure: boolean | 'afterCreate') {
            const state = JSON.parse(await readFile(statePath, 'utf8')) as { activationCommandFailure: boolean | 'afterCreate' };
            state.activationCommandFailure = failure;
            await writeState(state);
        },
        async failImageHealth(configDigest: string) {
            const state = JSON.parse(await readFile(statePath, 'utf8')) as { imageHealth: Record<string, string> };
            state.imageHealth[configDigest] = 'unhealthy';
            await writeState(state);
        },
        async exitImage(configDigest: string, exitCode: number) {
            const state = JSON.parse(await readFile(statePath, 'utf8')) as { imageExit?: Record<string, number> };
            state.imageExit = { ...state.imageExit, [configDigest]: exitCode };
            await writeState(state);
        },
        async readRunningImageConfig(service: string): Promise<string | null> {
            const state = JSON.parse(await readFile(statePath, 'utf8')) as {
                containers: readonly { Image: string; Config: { Labels: Readonly<Record<string, string>> } }[];
                images: Readonly<Record<string, DockerImageFixture>>;
            };
            const row = state.containers.find(container => container.Config.Labels['com.docker.compose.service'] === service);
            return row ? Object.values(state.images).find(image => image.nativeId === row.Image)?.image.configDigest ?? null : null;
        },
        /** Verifier memory only; ordinary inspect/log readers keep their real host projection. */
        async readRuntimeEnvironment(service: string): Promise<Readonly<Record<string, string>>> {
            const state = JSON.parse(await readFile(statePath, 'utf8')) as { containers: readonly {
                Config: { Labels: Readonly<Record<string, string>>; Env: readonly string[] };
            }[] };
            const row = state.containers.find(container => container.Config.Labels['com.docker.compose.service'] === service);
            if (!row) throw new Error('fixture_native_service_missing');
            return Object.fromEntries(row.Config.Env.map(entry => {
                const equals = entry.indexOf('=');
                return [entry.slice(0, equals), entry.slice(equals + 1)];
            }));
        },
        async readPrivateRelaySocketPath(hostname: string): Promise<string> {
            const relay = await readPrivateRelay(hostname);
            if (!relay) throw new Error('fixture_private_relay_missing');
            return join(relay.directory, 'forward.sock');
        },
        async waitForRunningPrivateRelaySocketPath(hostname: string, signal: AbortSignal): Promise<string> {
            signal.throwIfAborted();
            const watcher = watch(directory);
            let onAbort: (() => void) | undefined;
            try {
                return await new Promise<string>((resolve, reject) => {
                    onAbort = () => reject(signal.reason);
                    signal.addEventListener('abort', onAbort, { once: true });
                    watcher.on('error', reject);
                    const read = async () => {
                        try {
                            const relay = await readPrivateRelay(hostname);
                            if (relay?.running) resolve(join(relay.directory, 'forward.sock'));
                        } catch (error) {
                            reject(error);
                        }
                    };
                    watcher.on('change', (_event, file) => {
                        if (String(file) === 'docker-state.json') void read();
                    });
                    void read();
                });
            } finally {
                watcher.close();
                if (onAbort) signal.removeEventListener('abort', onAbort);
            }
        },
        /** Post-detach native output, including one secret split across stdout/stderr. */
        async emitRuntimeLogFromEnvironment(service: string, name: string): Promise<void> {
            const state = JSON.parse(await readFile(statePath, 'utf8')) as { containers: readonly {
                Id: string; Config: { Labels: Readonly<Record<string, string>>; Env: readonly string[] };
            }[]; logs?: Record<string, { stdout: string; stderr: string }> };
            const row = state.containers.find(container => container.Config.Labels['com.docker.compose.service'] === service);
            const value = row?.Config.Env.find(entry => entry.startsWith(`${name}=`))?.slice(name.length + 1);
            if (!row || !value) throw new Error('fixture_native_environment_missing');
            const midpoint = Math.floor(value.length / 2);
            state.logs ??= {};
            state.logs[row.Id] = { stdout: value.slice(0, midpoint), stderr: `${value.slice(midpoint)} PORT=3000\n` };
            await writeState(state);
        },
        async readInvocations(): Promise<readonly OwnServerDockerInvocation[]> {
            return (await readFile(invocationsPath, 'utf8')).trim().split('\n').filter(Boolean)
                .map(line => JSON.parse(line) as OwnServerDockerInvocation);
        },
        async changeNativeHealth(service: string, health: 'healthy' | 'unhealthy' | 'not_reported') {
            const state = JSON.parse(await readFile(statePath, 'utf8')) as { health: Record<string, string> };
            state.health[service] = health;
            await writeState(state);
        },
    };
}
