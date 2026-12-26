import { expect, it } from 'vitest';
import { createNativeComposeGenerationProof } from './nativeComposeGeneration';

it.each([
    { state: { Status: 'exited', ExitCode: 0 }, what: 'finished' },
    { state: { Status: 'running', ExitCode: 0 }, what: 'still running' },
])('leaves a $what `compose run` container of the same service out of the deployed app', async ({ state }) => {
    const row = (id: string, oneoff: string, State: object) => ({ Id: id.repeat(64), RestartCount: 0, Image: `sha256:${'c'.repeat(64)}`,
        Config: { Labels: { 'com.docker.compose.project': 'shop', 'com.docker.compose.service': 'web', 'com.docker.compose.oneoff': oneoff } },
        State });
    const rows = [row('a', 'False', { Status: 'running' }), row('b', 'True', state)];
    // The Docker CLI is the boundary: `ps` lists the project, `inspect` returns its rows.
    const proof = createNativeComposeGenerationProof({ projectName: 'shop',
        run: async args => ({ stdout: args[0] === 'ps' ? rows.map(container => container.Id).join('\n') : JSON.stringify(rows) }),
        pin: service => ({ service, platform: 'linux/amd64', configDigest: `sha256:${'d'.repeat(64)}`, manifestDigest: `sha256:${'e'.repeat(64)}` }) });
    const generation = await proof.inspect({ services: ['web'], healthServices: [], model: { services: { web: {} } }, proveImage: async () => {} });
    expect(generation.serviceNativeIds.get('web')).toEqual(['a'.repeat(64)]);
});
