import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { createServer, request as httpRequest, type IncomingMessage, type RequestOptions } from 'node:http';
import { expect, it, onTestFinished, vi } from 'vitest';
import { createMachineSetupNativeBackend, checkMachineSetupEffectPlan, applyMachineSetupEffectPlan } from '@happier-dev/cli-common/machineSetup';
import { resolveMachineRecipeStepInputsV1 } from '@happier-dev/protocol/machines/setup/machineRecipeV1';

import { createCoderPackageEffects } from '../../../../apps/cli/src/machines/setup/coderPackageEffects.js';
import { coder as recipe } from './coder.js';

const network = vi.hoisted(() => ({ origin: '' }));
vi.mock('node:https', async importOriginal => ({
  ...await importOriginal<typeof import('node:https')>(),
  request(url: URL, options: RequestOptions, callback: (response: IncomingMessage) => void) {
    if (url.hostname !== 'github.com' || !network.origin) throw new Error('Unexpected release asset transport');
    return httpRequest(new URL(url.pathname, network.origin), options, callback);
  },
}));

it.each([false, true])('installs the stable Coder package idempotently and preserves dpkg failures (failure=%s)', async fail => {
  const step = recipe.steps.find(step => step.id === 'install');
  if (step?.kind !== 'coderPackage') throw new Error('Missing Coder package step');
  const version = '2.39.0';
  const name = `coder_${version}_linux_amd64.deb`;
  const assetPath = `/coder/coder/releases/download/v${version}/${name}`;
  const bytes = 'signed-release-fixture';
  let downloads = 0;
  let installed = false;
  const server = createServer((request, response) => {
    if (request.url !== assetPath) { response.writeHead(404).end(); return; }
    downloads++;
    response.end(bytes);
  });
  await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve));
  onTestFinished(async () => {
    network.origin = '';
    vi.unstubAllGlobals();
    server.closeAllConnections();
    await new Promise<void>(resolve => server.close(() => resolve()));
  });
  const address = server.address();
  if (!address || typeof address === 'string') throw new Error('Missing release fixture address');
  network.origin = `http://127.0.0.1:${address.port}`;
  vi.stubGlobal('fetch', async (input: string | URL | Request) => {
    expect(String(input)).toBe('https://api.github.com/repos/coder/coder/releases/latest');
    return Response.json({ tag_name: `v${version}`, draft: false, prerelease: false, assets: [{
      name, browser_download_url: `https://github.com${assetPath}`,
      digest: `sha256:${createHash('sha256').update(bytes).digest('hex')}`,
    }] });
  });
  const coderPackage = createCoderPackageEffects({ platform: 'linux', async run(command) {
    const ok = (stdout = '') => ({ code: 0, stdout, stderr: '' });
    if (command.executable === '/usr/bin/dpkg-query') {
      return installed ? ok(`ii \t${version}`) : { code: 1, stdout: '', stderr: '' };
    }
    if (command.executable === '/usr/bin/dpkg' && command.args[0] === '--print-architecture') return ok('amd64');
    if (command.executable === '/usr/bin/dpkg-deb') {
      expect(await readFile(command.args[1]!, 'utf8')).toBe(bytes);
      return ok(version);
    }
    if (command.executable === '/usr/bin/dpkg' && command.args.includes('-i')) {
      if (fail) return { code: 42, stdout: '', stderr: '' };
      installed = true;
      return ok();
    }
    throw new Error(`Unexpected package command ${command.executable}`);
  } });
  const backend = createMachineSetupNativeBackend({
    platform: 'linux', readNativeInit: async () => 'systemd', coderPackage,
  });
  const basis = { kind: 'setup' as const, machineId: 'coder-fixture', desiredRevision: 0 };
  const apply = async () => applyMachineSetupEffectPlan({
    plan: await checkMachineSetupEffectPlan({ basis, steps: [step], backend }), backend,
  });
  if (fail) {
    expect(await apply()).toMatchObject({ status: 'failed', reason: 'native_effect_failed' });
  } else {
    expect(await apply()).toMatchObject({ status: 'applied' });
    expect(installed).toBe(true);
    expect(await apply()).toMatchObject({ status: 'applied' });
  }
  expect(downloads).toBe(1);
});

it('renders the external URL through the recipe input owner', () => {
  const config = recipe?.steps.find(step => step.id === 'config');
  if (!config) throw new Error('Missing Coder configuration');
  expect(resolveMachineRecipeStepInputsV1(config, { accessUrl: 'https://coder.example.com' })).toMatchObject({
    content: { kind: 'literal', value: 'CODER_ACCESS_URL=https://coder.example.com\nCODER_HTTP_ADDRESS=127.0.0.1:3000\n' },
  });
});
