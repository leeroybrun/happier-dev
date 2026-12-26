// Linux CLI release QA runs test:core:slow for this file with HAPPIER_E2E_LINUX_MANAGED_CERTIFICATE=1 on Linux x64 with Docker, Cargo and the PKCS#11 packages.
import { execFile, spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { access, copyFile, mkdir, mkdtemp, readdir, readFile, rename, rm, writeFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { connect, type AddressInfo } from 'node:net';
import type { Duplex } from 'node:stream';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { promisify } from 'node:util';
import { FeaturesResponseSchema } from '@happier-dev/protocol';
import { ACCOUNT_SIGN_INS_LOGOUT_HTTP_PATH_V1 } from '@happier-dev/protocol/auth/accountSignIns';
import { formatRecoveryKey } from '@happier-dev/protocol/auth/recoveryKey';
import { expect, test } from 'vitest';
import { sameAccountSignIn } from '../../../../apps/cli/src/cloud/decodeJwtPayload';
import { createPqEnrolledTestAccount, createTestAccountRecoveryAuth, createTestAuth } from '../../src/testkit/auth';
import { readDaemonState } from '../../src/testkit/daemon/daemon';
import { fetchJson } from '../../src/testkit/http';
import { reserveAvailablePort } from '../../src/testkit/network/reserveAvailablePort';
import { discardPendingQueueV2 } from '../../src/testkit/pendingQueueV2';
import { repoRootDir } from '../../src/testkit/paths';
import { startServerLight } from '../../src/testkit/process/serverLight';
import { waitFor } from '../../src/testkit/timing';
import { renderNginxFixture } from '../../src/testkit/tls/renderStrictHomeGateway';
import { createPlainSession } from '../../src/testkit/uiE2e/sessionFoldersDrag';

const exec = promisify(execFile);
const nginxImage = 'nginx:1.28.0-alpine@sha256:30f1c0d78e0ad60901648be663a710bdadf19e4c10ac6782c235200619158284';
const bind = (source: string, destination = source, readOnly = true) => ['--mount',
  'type=bind,src=' + source + ',dst=' + destination + (readOnly ? ',readonly' : '')];

// This opt-in journey needs Linux x64, Docker, the native Cargo cache, and Ubuntu PKCS#11 packages.
const canRun = process.platform === 'linux' && process.arch === 'x64'
  && process.env.HAPPIER_E2E_LINUX_MANAGED_CERTIFICATE === '1';

test.runIf(canRun).each([
  { surface: 'Machine lifecycle', foreground: false },
  { surface: 'foreground session receiver', foreground: true },
])('public Linux CLI returns to the same Account with the locked managed grant ($surface)', async ({ foreground }) => {
  const root = repoRootDir();
  const fixture = await mkdtemp(join(tmpdir(), 'managed-cli-softhsm-account.'));
  const file = (name: string) => join(fixture, name);
  const suffix = randomUUID();
  const container = 'managed-cli-account-' + suffix;
  const gateway = 'managed-cli-account-gateway-' + suffix;
  const cliHome = file('home');
  const containers = new Set<string>();
  const tunnels = new Set<Duplex>();
  let connectCount = 0;
  let home: Awaited<ReturnType<typeof startServerLight>> | undefined;
  let proxy: ReturnType<typeof createServer> | undefined;
  let completed = 'fixture setup';
  const [protectedPort, optionalPort, ordinaryPort] = await Promise.all([
    reserveAvailablePort(), reserveAvailablePort(), reserveAvailablePort(),
  ]);
  const endpoint = 'https://127.0.0.1:' + protectedPort + '/home';

  const command = (args: string[], input = false, unattended = false, direct = false) => ['exec', ...(input ? ['-i'] : []),
    ...(unattended ? ['--env', 'HAPPIER_DAEMON_STARTUP_SOURCE=background-service', '--env',
      'HAPPIER_DAEMON_SERVICE_LABEL=managed-cli-disposable-unattended'] : []),
    ...(direct ? ['--env', 'NO_PROXY=127.0.0.1'] : []),
    container, process.execPath, '--conditions=happier-source', '--import',
    './packages/cli-common/registerSourceRuntime.mjs', './apps/cli/src/index.ts', ...args];

  async function cli(label: string, args: string[], input?: string, unattended = false, direct = false) {
    const started = performance.now();
    const child = execFile('docker', command(args, input !== undefined, unattended, direct));
    child.stdin?.on('error', () => undefined);
    child.stdin?.end(input);
    const result = await new Promise<{ stdout: string; stderr: string; code: number | null }>((resolve, reject) => {
      let stdout = '';
      let stderr = '';
      child.stdout?.on('data', chunk => { stdout += String(chunk); });
      child.stderr?.on('data', chunk => { stderr += String(chunk); });
      child.once('error', reject);
      child.once('close', code => resolve({ stdout, stderr, code }));
    });
    let envelope: { ok?: boolean; kind?: string; error?: { code?: string }; data?: { ok?: boolean; idle?: boolean; machineId?: string } } | undefined;
    try { envelope = JSON.parse(result.stdout.trim().split('\n').at(-1) ?? ''); } catch {}
    const message = result.stdout + result.stderr;
    console.info('managed CLI CLI', JSON.stringify({
      label, code: result.code, outcome: envelope?.data?.ok ?? envelope?.ok ?? null,
      kind: envelope?.kind ?? null, errorCode: envelope?.error?.code ?? null,
      elapsedMs: Math.round(performance.now() - started),
      diagnostic: ['ERR_MODULE_NOT_FOUND', 'client_certificate_unavailable', 'daemon_authentication_required']
        .find(value => message.includes(value)) ?? null,
    }));
    return { code: result.code, message, envelope };
  }

  type Observation = { port: number; peer: string; verified: string; route: string; transport: string; status: number };
  async function observations(): Promise<Observation[]> {
    const { stdout } = await exec('docker', ['logs', gateway]);
    return stdout.split('\n').filter(line => line.startsWith('{'))
      .map(line => JSON.parse(line) as Observation).filter(event => event.port === protectedPort && event.verified === 'SUCCESS');
  }
  async function report(label: string, since: number, connects: number) {
    const events = (await observations()).slice(since);
    const snapshot = {
      label, connects: connectCount - connects,
      requests: events.filter(event => event.transport === 'http').length,
      polls: events.filter(event => event.transport === 'polling' && event.status === 200).length,
      upgrades: events.filter(event => event.transport === 'websocket' && event.status === 101).length,
      peers: [...new Set(events.map(event => event.peer))],
    };
    console.info('managed CLI gateway', JSON.stringify(snapshot));
    return snapshot;
  }
  const daemonDiagnosticTerms = [
    'ERR_MODULE_NOT_FOUND', 'ERR_DLOPEN_FAILED', 'client_certificate_unavailable', 'client_certificate_unsupported',
    'daemon_authentication_required', 'EACCES', 'ENOENT', 'ECONNREFUSED', 'EADDRINUSE', 'ENOSPC', 'ENOMEM',
    'Cannot start daemon', 'Failed to start daemon', 'Failed to register machine', 'timed out', 'PKCS11', 'PKCS#11',
    'not signed in', 'Machine control', 'machineControlReady', 'No proxy', 'CONNECT', 'websocket', 'polling',
    'user namespace', 'permission denied', 'read-only file system', 'Network is unreachable', 'offline',
    'certificate verify', 'no suitable certificate', 'unauthorized', 'authentication failed', 'invalid token',
    'Machine enrollment', 'Machine registration', 'direct Iroh', 'spawn failed', 'installed background service',
    'Waiting for verified Home transport', 'managed_identity_unavailable', 'server_unreachable',
  ];
  function reportDaemonMarkers(output: string, markers: Set<string>) {
    for (const term of daemonDiagnosticTerms) if (output.toLowerCase().includes(term.toLowerCase())) markers.add(term);
  }

  try {
    const addon = join(root, 'packages/iroh-native/rust/target/debug/libhappier_iroh_node.so');
    const toolchainCargo = join(process.env.HOME ?? '', '.cargo/bin/cargo');
    const cargo = await access(toolchainCargo).then(() => toolchainCargo, () => 'cargo');
    const started = performance.now();
    try {
      await exec(cargo, ['build', '--offline', '--locked', '--manifest-path', 'packages/iroh-native/rust/Cargo.toml',
        '-p', 'happier-iroh-node', '-j', '2'], { cwd: root, env: { ...process.env, CARGO_TARGET_DIR: join(root, 'packages/iroh-native/rust/target') } });
    } catch (error) {
      const failure = error && typeof error === 'object' && 'stderr' in error ? String(error.stderr) : '';
      const reason = /no matching package named|failed to download|not installed|not found|No space left on device/i.exec(failure)?.[0];
      throw new Error('The selected worker could not build the carrying Linux addon offline' + (reason ? ': ' + reason : ''));
    }
    console.info('managed CLI current native addon prepared', Math.round(performance.now() - started), 'ms');
    await exec('bash', ['packages/tests/src/testkit/tls/prepareLinuxManagedCliFixture.sh', fixture], { cwd: root })
      .catch(() => { throw new Error('Disposable SoftHSM2 initialization failed'); });
    await copyFile(addon, file('native/happier-iroh-native-lifecycle.linux-x64.node'));
    home = await startServerLight({
      testDir: file('server'), dbProvider: 'sqlite',
      extraEnv: {
        HAPPIER_PUBLIC_SERVER_URL: endpoint, HAPPIER_CANONICAL_SERVER_URL: endpoint, HAPPIER_FEATURE_AUTH_MTLS__ENABLED: '0',
        ...(foreground ? {
          HAPPIER_FEATURE_ENCRYPTION__STORAGE_POLICY: 'optional',
          HAPPIER_FEATURE_ENCRYPTION__DEFAULT_ACCOUNT_MODE: 'plain',
        } : {}),
      },
    });
    const gatewayDirectory = file('gateway');
    await mkdir(gatewayDirectory, { mode: 0o700 });
    await Promise.all([
      copyFile(file('ca.pem'), join(gatewayDirectory, 'client-ca.pem')),
      copyFile(file('server.pem'), join(gatewayDirectory, 'server.pem')),
      copyFile(file('server.key'), join(gatewayDirectory, 'server.key')),
    ]);
    const config = renderNginxFixture({
      address: '127.0.0.1', protectedPort, optionalPort, ordinaryPort,
      target: { home: home.baseUrl }, ordinary: { home: home.baseUrl },
    }).replace('"CN=A" A;', '"CN=managed CLI token 01" A;').replace('"CN=B" B;', '"CN=managed CLI token 02" B;')
      .replace('default other;', 'default other;\n    /home' + ACCOUNT_SIGN_INS_LOGOUT_HTTP_PATH_V1 + ' account_sign_out;');
    await exec('sh', ['-c', 'command -v docker']).catch(() => { throw new Error('Docker unavailable on selected worker'); });
    await writeFile(join(gatewayDirectory, 'nginx.conf'), config, { mode: 0o600 });
    await exec('docker', ['run', '--detach', '--rm', '--name', gateway, '--network', 'host',
      ...bind(gatewayDirectory, '/fixture'), nginxImage, 'nginx', '-g', 'daemon off;', '-c', '/fixture/nginx.conf'])
      .catch(() => { throw new Error('The canonical nginx strict gateway could not launch'); });
    containers.add(gateway);
    await waitFor(async () => await new Promise<boolean>(resolve => {
      const socket = connect(protectedPort, '127.0.0.1');
      socket.once('connect', () => { socket.destroy(); resolve(true); });
      socket.once('error', () => resolve(false));
    }), { context: 'strict gateway starts listening' });
    proxy = createServer();
    proxy.on('connect', (req, downstream, head) => {
      if (req.url !== '127.0.0.1:' + protectedPort) { downstream.end('HTTP/1.1 403 Forbidden\r\n\r\n'); return; }
      connectCount++;
      tunnels.add(downstream);
      const target = connect(protectedPort, '127.0.0.1');
      downstream.once('close', () => { tunnels.delete(downstream); target.destroy(); });
      target.once('close', () => downstream.destroy());
      downstream.on('error', () => target.destroy());
      target.on('error', () => downstream.destroy());
      target.on('connect', () => {
        downstream.write('HTTP/1.1 200 Connection Established\r\n\r\n');
        if (head.length) target.write(head);
        downstream.pipe(target).pipe(downstream);
      });
    });
    await new Promise<void>((ready, reject) => proxy!.once('error', reject).listen(0, '127.0.0.1', ready));
    const writePolicy = (id: string) => writeFile(file('policy/policy.json'), JSON.stringify({
      schemaVersion: 4, organization: 'Disposable Linux validation',
      home: { url: endpoint, locked: true, clientCertificate: {
        reference: 'pkcs11:token=MTLS-MACHINE-U4;id=%' + id + '?pin-source=file://' + file('pin.txt'), locked: true,
      } },
    }));
    await writePolicy('01');
    const env = {
      PATH: process.env.PATH ?? '/usr/bin:/bin', HOME: file('workspace-home'),
      SOFTHSM2_CONF: file('softhsm2.conf'), XDG_CONFIG_HOME: file('config'),
      LD_LIBRARY_PATH: file('prefix/usr/lib/x86_64-linux-gnu'),
      HAPPIER_HOME_DIR: cliHome, HAPPIER_SERVER_URL: endpoint, HAPPIER_WEBAPP_URL: endpoint,
      HAPPIER_CLI_RUNTIME_DISABLE: '1', HAPPIER_CLI_UPDATE_CHECK: '0', HAPPIER_VARIANT: 'dev',
      HAPPIER_NO_BROWSER_OPEN: '1', HAPPIER_DISABLE_CAFFEINATE: '1',
      TSX_TSCONFIG_PATH: join(root, 'apps/cli/tsconfig.json'),
      SSL_CERT_FILE: file('ca.pem'), NODE_EXTRA_CA_CERTS: file('ca.pem'),
      HTTPS_PROXY: 'http://127.0.0.1:' + (proxy.address() as AddressInfo).port, HTTP_PROXY: '', ALL_PROXY: '', NO_PROXY: '',
    };
    await mkdir(env.HOME, { mode: 0o700 });
    await writeFile(file('account.env'), Object.entries(env).map(([name, value]) => name + '=' + value + '\n').join(''), { mode: 0o600 });
    const nodeMount = process.execPath.startsWith('/usr/') || process.execPath.startsWith(root + '/') ? [] : bind(process.execPath);
    await exec('docker', ['run', '--detach', '--rm', '--name', container, '--pull=missing',
      '--user', String(process.getuid!()) + ':' + process.getgid!(), '--network=host', '--read-only',
      '--cap-drop=ALL', '--security-opt=no-new-privileges', '--tmpfs', '/tmp:rw,mode=1777', '--workdir', root,
      ...bind('/usr'), ...bind(root), ...nodeMount, ...bind(fixture, fixture, false), ...bind(file('policy'), '/etc/happier'),
      ...bind(file('native'), join(root, 'packages/iroh-native/native')),
      ...['/etc/ssl', '/etc/nsswitch.conf'].flatMap(entry => bind(entry)),
      '--env-file', file('account.env'), 'ubuntu:24.04', '/usr/bin/sleep', 'infinity',
    ]).catch(() => { throw new Error('The selected worker could not launch the isolated public CLI container'); });
    containers.add(container);
    await exec('docker', ['exec', container, '/usr/bin/bash', '-ec', `
      export JP2F6_PROVIDER_PIN="$(cat "$1/pin.txt")"
      for id in 01 02; do
        "$1/prefix/usr/bin/pkcs11-tool" --module "$LD_LIBRARY_PATH/p11-kit-proxy.so" \
          --token-label MTLS-MACHINE-U4 --login --pin env:JP2F6_PROVIDER_PIN \
          --list-objects --type privkey --id "$id" 2>/dev/null | rg -q 'Private Key Object' || exit 1
      done
    `, '_', fixture]).catch(() => { throw new Error('The CLI user could not open both disposable keys through p11-kit'); });
    console.info('managed CLI CLI user can open both non-exportable fixture keys through p11-kit');
    completed = 'strict gateway and isolated product launch';
    const added = await cli('managed-discover', ['server', 'add', '--name', 'Strict Linux',
      '--server-url', endpoint, '--no-use', '--json']);
    const discovery = await report('managed-discover-A', 0, 0);
    expect(added.envelope?.ok).toBe(true);
    expect(discovery).toMatchObject({ peers: ['A'] });
    completed = 'managed profile discovery';

    if (!foreground) {
      const refusalStart = (await observations()).length;
      const refusalConnects = connectCount;
      const refused = await cli('unattended-managed-refusal', ['server', 'test', 'Strict Linux', '--json'], undefined, true);
      expect(refused.code).toBe(1);
      expect(refused.envelope?.error?.code).toBe('client_certificate_unavailable');
      const safeRefusal = !refused.message.includes('pkcs11:') && !refused.message.includes(file('pin.txt'));
      expect(safeRefusal).toBe(true);
      expect(/administrator|authorized|certificate.*key/i.test(refused.message)).toBe(true);
      expect(await report('unattended-managed-refusal', refusalStart, refusalConnects))
        .toMatchObject({ connects: 0, requests: 0, polls: 0, upgrades: 0 });
      completed = 'unattended refusal';
    }

    const featureResponse = await fetch(home.baseUrl + '/v1/features');
    const homeId = FeaturesResponseSchema.parse(await featureResponse.json()).capabilities.serverIdentity.serverIdentityId;
    if (!homeId) throw new Error('The disposable Home omitted its identity');
    const auth = foreground
      ? await createTestAccountRecoveryAuth(home.baseUrl, await createTestAuth(home.baseUrl, { allowPlain: true }))
      : (await createPqEnrolledTestAccount(home.baseUrl, homeId)).auth;
    const login = (label: string) => cli(label, ['auth', 'recovery-key', 'login', '--secrets-json-stdin', '--json'],
      JSON.stringify({ v: 1, secrets: { recoveryKey: formatRecoveryKey(auth.accountSigningSeed) } }));
    const first = await login('account-recovery-enrollment');
    expect(first.envelope?.ok).toBe(true);
    const machineId = first.envelope?.data?.machineId;
    if (typeof machineId !== 'string' || machineId.length === 0) throw new Error('Public CLI did not report a Machine ID');
    completed = 'Account enrollment and Machine identity';

    const serverDir = join(cliHome, 'servers');
    const readCredential = async () => {
      const tokens = (await Promise.all((await readdir(serverDir)).map(async profile => {
        const raw = await readFile(join(serverDir, profile, 'access.key'), 'utf8').catch(() => undefined);
        if (!raw) return undefined;
        let credential: { token?: string };
        try { credential = JSON.parse(raw); } catch { throw new Error('The disposable Home credential was unreadable'); }
        return credential.token ? { token: credential.token, profile } : undefined;
      }))).filter((entry): entry is { token: string; profile: string } => Boolean(entry));
      if (tokens.length !== 1) throw new Error('Exactly one private Home credential should be present');
      return tokens[0];
    };
    const { token: initialToken, profile: initialProfileId } = await readCredential();
    const accountProfile = async (token: string) => {
      const response = await fetch(home!.baseUrl + '/v1/account/profile?projection=self', { headers: { authorization: 'Bearer ' + token } });
      const account = response.ok ? (await response.json() as { id?: string }).id : undefined;
      if (!response.ok) await response.body?.cancel();
      return { code: response.status, account };
    };
    const firstProfile = await accountProfile(initialToken);
    expect(firstProfile.code).toBe(200);
    expect(Boolean(firstProfile.account)).toBe(true);
    const verifySameSignIn = async (beforeRotation: string) => {
      const { token, profile } = await readCredential();
      expect(profile).toBe(initialProfileId);
      expect(sameAccountSignIn(beforeRotation, token)).toBe(true);
      expect(await accountProfile(token)).toEqual(firstProfile);
      console.info('managed CLI receiver kept the same Home profile and Account sign-in', JSON.stringify({ bearerRenewed: beforeRotation !== token }));
      return token;
    };

    if (foreground) {
      const fixtureAccount = { baseUrl: home.baseUrl, token: auth.token };
      const sessionId = await createPlainSession({ ...fixtureAccount, machineId,
        title: 'managed CLI foreground wait', rootPath: fixture, tagPrefix: 'managed-cli-cli',
      });
      const receiverCount = async () => (await readFile(file('server/server.stdout.log'), 'utf8')).split('\n')
        .filter(line => line.includes('User connected:') && line.includes('clientType=session-scoped')).length;
      const exerciseWait = async (peer: string, reconnect: boolean, direct = false) => {
        const localId = randomUUID();
        const queued = await fetchJson<{ error?: string }>(`${fixtureAccount.baseUrl}/v2/sessions/${sessionId}/pending`, {
          method: 'POST', headers: { Authorization: `Bearer ${fixtureAccount.token}`, 'Content-Type': 'application/json' },
          body: JSON.stringify({ localId, messageRole: 'user',
            content: { t: 'plain', v: { role: 'user', content: { type: 'text', text: 'disposable queued input' } } } }),
        });
        expect(queued.status, queued.data?.error).toBe(200);
        const receiverBaseline = await receiverCount();
        const start = (await observations()).length;
        const connects = connectCount;
        const awaiting = cli(`foreground-session-wait-${peer}`, ['session', 'wait', sessionId, '--timeout', '90', '--json'], undefined, false, direct);
        try {
          await Promise.race([
            waitFor(async () => await receiverCount() > receiverBaseline,
              { timeoutMs: 65_000, context: `Home authenticates foreground CLI ${peer}` }),
            awaiting.then(result => { throw new Error(`Foreground Session wait exited before authentication (${result.envelope?.error?.code ?? result.code})`); }),
          ]);
          if (reconnect) {
            for (const socket of tunnels) socket.destroy();
            await waitFor(async () => await receiverCount() >= receiverBaseline + 2,
              { timeoutMs: 65_000, context: 'Home authenticates foreground CLI after CONNECT drops' });
          }
          console.info('managed CLI foreground socket admitted', JSON.stringify({ peer, authenticatedSessionConnections: await receiverCount() - receiverBaseline }));
          const blocked = await fetchJson<{ error?: string }>(`${fixtureAccount.baseUrl}/v2/sessions/${sessionId}/pending/${localId}/delivery/block`, {
            method: 'POST', headers: { Authorization: `Bearer ${fixtureAccount.token}`, 'Content-Type': 'application/json' },
            body: JSON.stringify({ reason: 'session_input_target_unavailable' }),
          });
          expect(blocked.status, blocked.data?.error).toBe(200);
          const result = await awaiting;
          expect(result.envelope?.kind).toBe('session_wait');
          expect(result.envelope?.data?.idle, result.envelope?.error?.code).toBe(true);
          await waitFor(async () => (await observations()).slice(start).some(event =>
            event.peer === peer && event.transport === 'websocket' && event.status === 101),
          { context: `verified foreground ${peer} upgrade closes` });
          const observed = await report(`foreground-session-${peer}`, start, connects);
          expect(observed.peers).toEqual([peer]);
          expect(observed.polls).toBeGreaterThan(0);
          if (direct) expect(observed.connects).toBe(0);
          console.info('managed CLI receiver', JSON.stringify({ peer, authenticatedSessionConnections: await receiverCount() - receiverBaseline, idle: true }));
        } finally {
          await awaiting;
          await report(`foreground-session-${peer}-at-exit`, start, connects);
          const discarded = await discardPendingQueueV2({ ...fixtureAccount, sessionId, localId });
          expect(discarded.status, discarded.data?.error).toBe(200);
        }
      };
      await exerciseWait('A', true);
      const { token: beforeRotation } = await readCredential();
      completed = 'foreground A polling, upgrade and authenticated reconnect';

      await writePolicy('02');
      await rename(file('pin.txt'), file('pin.offline'));
      const withdrawnStart = (await observations()).length;
      const withdrawnConnects = connectCount;
      const withdrawn = await cli('foreground-withdrawal', ['server', 'test', 'Strict Linux', '--json']);
      expect(withdrawn.envelope?.error?.code).toBe('client_certificate_unavailable');
      expect(await report('foreground-withdrawal', withdrawnStart, withdrawnConnects)).toMatchObject({ requests: 0, polls: 0, upgrades: 0 });
      await rename(file('pin.offline'), file('pin.txt'));
      await exerciseWait('B', false, true);
      const retiredToken = await verifySameSignIn(beforeRotation);
      completed = 'foreground B through NO_PROXY after withdrawal and rotation';

      const logoutStart = (await observations()).length;
      const logout = await cli('foreground-deliberate-sign-out', ['auth', 'logout'], 'yes\n', false, true);
      expect(logout.code).toBe(0);
      expect((await accountProfile(retiredToken)).code).toBe(401);
      expect((await observations()).slice(logoutStart).some(event => event.peer === 'B' && event.route === 'account_sign_out' && event.status === 200)).toBe(true);
      console.info('managed CLI receiver previous Account credential HTTP 200 before sign-out and 401 after');
      const coldStart = (await observations()).length;
      const coldConnects = connectCount;
      const cold = await cli('foreground-cold-suppression', ['session', 'wait', sessionId, '--timeout', '10', '--json']);
      expect(cold.code).not.toBe(0);
      expect(await report('foreground-cold-suppression', coldStart, coldConnects)).toMatchObject({ connects: 0, requests: 0, polls: 0, upgrades: 0 });
      completed = 'foreground deliberate sign-out and cold suppression';

      expect((await login('foreground-explicit-account-return')).envelope?.ok).toBe(true);
      const { token: recoveredToken } = await readCredential();
      const returnedProfile = await accountProfile(recoveredToken);
      expect(returnedProfile.code).toBe(200);
      expect(Boolean(firstProfile.account && returnedProfile.account === firstProfile.account)).toBe(true);
      expect((await accountProfile(retiredToken)).code).toBe(401);
      await exerciseWait('B', false);
      completed = 'same Account returned to authenticated foreground B Session';
      return;
    }

    const waitForPolling = async (label: string, since: number, peer: string) => {
      await waitFor(async () => (await observations()).slice(since).some(event =>
        event.peer === peer && event.transport === 'polling' && event.status === 200),
      { timeoutMs: 65_000, context: label });
    };
    const startDaemon = async (label: string, peer: string, direct = false) => {
      const started = performance.now();
      const start = (await observations()).length;
      const connects = connectCount;
      const markers = new Set<string>();
      const child = spawn('docker', command(['daemon', 'start-sync'], false, false, direct), { stdio: ['ignore', 'pipe', 'pipe'] });
      child.stdout.on('data', data => reportDaemonMarkers(String(data), markers));
      child.stderr.on('data', data => reportDaemonMarkers(String(data), markers));
      let launcherError: Error | undefined;
      child.once('error', () => { launcherError = new Error('The Docker daemon launcher could not attach'); });
      child.once('close', (exit, signal) => {
        launcherError ??= new Error(`Public daemon ${label} exited before readiness (code ${exit}, signal ${signal})`);
      });
      try {
        await waitFor(async () => {
          if (launcherError) throw launcherError;
          return (await readDaemonState(cliHome))?.machineControlReady === true &&
            (await observations()).slice(start).some(event => event.peer === peer && event.transport === 'polling' && event.status === 200);
        }, { timeoutMs: 300_000, context: label, intervalMs: 250, failFast: true });
      } catch (error) {
        await report(`${label} before readiness failure`, start, connects);
        const state = await readDaemonState(cliHome);
        const logDir = join(cliHome, 'logs');
        const daemonLogs = (await readdir(logDir).catch(() => [])).filter(name => name.endsWith('-daemon.log'));
        const latest = daemonLogs.sort().at(-1);
        if (latest) {
          const output = await readFile(join(logDir, latest), 'utf8').catch(() => '');
          reportDaemonMarkers(output, markers);
        }
        console.info('managed CLI daemon diagnostics', JSON.stringify({ label, published: Boolean(state),
          ready: state?.machineControlReady ?? null, daemonLogPresent: Boolean(latest), markers: [...markers],
          elapsedMs: Math.round(performance.now() - started) }));
        throw error;
      }
      console.info('managed CLI daemon authenticated', JSON.stringify({ label, elapsedMs: Math.round(performance.now() - started) }));
      return { start, connects };
    };
    const initial = await startDaemon('daemon-A', 'A');
    completed = 'Account and Machine polling';
    const preDrop = (await observations()).length;
    const connectsBeforeDrop = connectCount;
    for (const socket of tunnels) socket.destroy();
    await waitForPolling('Machine gets new authenticated polling after transport loss', preDrop, 'A');
    expect((await report('original-A-upgrade', initial.start, initial.connects)).upgrades).toBeGreaterThan(0);
    completed = 'native polling, first upgrade and reconnect';

    const registeredMachineUnchanged = async () => {
      const registration: { machineId?: string; confirmedByServer?: boolean } = JSON.parse(await readFile(
        join(serverDir, initialProfileId, 'machine-registration.json'), 'utf8'));
      return registration.machineId === machineId && registration.confirmedByServer === true;
    };
    expect(await registeredMachineUnchanged()).toBe(true);
    expect((await cli('daemon-stop-A', ['daemon', 'stop'])).code).toBe(0);
    expect((await report('A-reconnect-closed', preDrop, connectsBeforeDrop)).upgrades).toBeGreaterThanOrEqual(2);
    const { token: beforeRotation } = await readCredential();

    await writePolicy('02');
    await rename(file('pin.txt'), file('pin.offline'));
    const withdrawnStart = (await observations()).length;
    const withdrawnConnects = connectCount;
    const withdrawn = await cli('withdrawn-managed-grant', ['server', 'test', 'Strict Linux', '--json']);
    expect(withdrawn.envelope?.error?.code).toBe('client_certificate_unavailable');
    expect(await report('withdrawal', withdrawnStart, withdrawnConnects)).toMatchObject({ requests: 0, polls: 0, upgrades: 0 });
    await rename(file('pin.offline'), file('pin.txt'));
    const rotated = await startDaemon('daemon-rotated-B-same-machine', 'B', true);
    expect(await registeredMachineUnchanged()).toBe(true);
    const retiredToken = await verifySameSignIn(beforeRotation);
    const rotatedOpen = await report('rotated-B-under-NO_PROXY', rotated.start, rotated.connects);
    expect(rotatedOpen).toMatchObject({ connects: 0, peers: ['B'] });
    expect(rotatedOpen.polls).toBeGreaterThan(0);
    completed = 'rotation kept the same Account sign-in and Machine with B';

    const logoutStarted = (await observations()).length;
    const logout = await cli('deliberate-account-sign-out', ['auth', 'logout'], 'yes\n', false, true);
    expect(logout.code).toBe(0);
    expect(logout.message.split('\n').some(line => line.trim().endsWith(' Signed out'))).toBe(true);
    expect((await accountProfile(retiredToken)).code).toBe(401);
    await waitFor(async () => (await observations()).slice(rotated.start).some(event =>
      event.peer === 'B' && event.transport === 'websocket' && event.status === 101), { context: 'B socket closes on sign-out' });
    expect((await observations()).slice(logoutStarted).some(event => event.peer === 'B' && event.route === 'account_sign_out' && event.status === 200)).toBe(true);
    await report('rotated-B-closed-on-signout', rotated.start, rotated.connects);
    console.info('managed CLI receiver previous Account credential HTTP 200 before sign-out and 401 after');
    completed = 'receiver retired signed-in credential';

    const coldStart = (await observations()).length;
    const coldConnects = connectCount;
    const cold = await cli('cold-start-after-sign-out', ['daemon', 'start-sync']);
    expect(cold.code).not.toBe(0);
    expect(await report('cold-suppression', coldStart, coldConnects)).toMatchObject({ connects: 0, requests: 0, polls: 0, upgrades: 0 });
    completed = 'cold sign-in suppression';
    const returned = await login('explicit-account-return');
    expect(returned.envelope?.ok).toBe(true);
    expect(Boolean(returned.envelope?.data?.machineId)).toBe(true);
    const after = await startDaemon('daemon-returns-B', 'B');
    const { token: newToken } = await readCredential();
    const returnedProfile = await accountProfile(newToken);
    expect(returnedProfile.code).toBe(200);
    expect(Boolean(firstProfile.account && returnedProfile.account === firstProfile.account)).toBe(true);
    expect((await accountProfile(retiredToken)).code).toBe(401);
    expect((await cli('daemon-stop-B', ['daemon', 'stop'])).code).toBe(0);
    const resumed = await report('returned-B', after.start, after.connects);
    expect(resumed.peers).toEqual(['B']);
    expect(resumed.upgrades).toBeGreaterThan(0);
    completed = 'same Account returned with verified B socket';
  } finally {
    console.info('managed CLI completed phase', completed);
    try {
      await Promise.all([...containers].map(name => exec('docker', ['stop', name])));
    } finally {
      for (const socket of tunnels) socket.destroy();
      await Promise.all([home?.stop(), proxy && new Promise<void>(resolve => proxy!.close(() => resolve()))]);
      await rm(fixture, { recursive: true, force: true });
    }
  }
}, 900_000);
