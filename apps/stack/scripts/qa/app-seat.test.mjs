// @happier-test-preparation source
import assert from 'node:assert/strict';
import { execFileSync, spawn, spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, mkdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import test from 'node:test';

const launcher = new URL('./app-seat.sh', import.meta.url).pathname;
const worker = new URL('./app-seat-worker.sh', import.meta.url).pathname;

test('Home seat settings accept hostname and URL values but refuse shell syntax', () => {
  const parse = setting => spawnSync('bash', [launcher, 'start', `--home-env=${setting}`], { encoding: 'utf8' });
  for (const value of ['d-preview.leecloud.ch', 'https://viewer.test:10004/path']) {
    const accepted = parse(`HAPPIER_FEATURE_LOCAL_SERVICES_PREVIEW__HOST_ORIGIN_DOMAIN=${value}`);
    assert.notEqual(accepted.status, 0);
    assert.doesNotMatch(accepted.stderr, /Use --home-env/u, value);
    assert.match(accepted.stderr, /Use start --owner=LANE LABEL/u, value);
  }
  for (const value of ['a;b', 'a b', '$(id)', "a'b", 'a\nb', '']) {
    const refused = parse(`HAPPIER_FEATURE_EXAMPLE=${value}`);
    assert.notEqual(refused.status, 0);
    assert.match(refused.stderr, /Use --home-env/u, JSON.stringify(value));
  }
});

test('App seat placement prefers a roomy worker and preserves explicit targeting', t => {
  const root = mkdtempSync(join(tmpdir(), 'app-seat-placement-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  execFileSync('git', ['init', '--quiet', root]);
  const bin = join(root, 'bin');
  mkdirSync(bin);
  for (const [command, body] of Object.entries({
    ssh: `for arg; do case "$arg" in nl1|nl3|nl4|nl2) host=$arg;; esac; command=$arg; done
if [ -n "$TEST_EXCLUDED_PROBE" ] && [ "$host" = nl2 ]; then touch "$TEST_EXCLUDED_PROBE"; fi
if [ "\${TEST_FALLBACK:-}" = yes ] && [ "$host" != nl4 ]; then exit 1; fi
export TEST_HOST=$host
checking_disk=false
disk_command=
while IFS= read -r line; do
  case "$line" in
    'sudo -n tailscale serve status >/dev/null') checking_disk=true ;;
    'sudo -n tailscale status --json '*)
      bash -c "$disk_command" || exit $?
      break ;;
    *) if $checking_disk; then disk_command="$disk_command
$line"; fi ;;
  esac
done <<EOF
$command
EOF
case "$host" in
  nl1) available=83886080; load=.3;;
  nl3) available=125829120; load=.2;;
  nl4) available=314572800; load=1.2;;
  nl2) [ "\${TEST_OTHER:-}" = yes ] || exit 1; available=167772160; load=.1;;
  *) exit 2;;
esac
case "\${TEST_SEAT_PRESSURE:-none}:$host" in
  nl3:nl3|all:nl1|all:nl3) available=10000000;;
esac
worker="$host-worker.test"
if [ "\${TEST_CONTROLLER_FIRST:-}:$host" = yes:nl4 ]; then
  worker=$TEST_HOSTNAME; load=.1
fi
printf 'linux\n%s\n%s.test\n%s\n%s\n' "$available" "$host" "$worker" "$load"`,
    df: `free=30000000
if [ "\${TEST_DISK_PRESSURE:-}" = yes ]; then
  case "$TEST_HOST" in nl3) free=19531249;; esac
fi
if [ "\${TEST_SEAT_FOOTPRINT:-}" = yes ] && [ "$TEST_HOST" = nl2 ]; then
  free=21183228
fi
printf 'Filesystem 1024-blocks Used Available Capacity Mounted on\nfixture 40000000 0 %s 0%% /\n' "$free"`,
  })) writeFileSync(join(bin, command), '#!/bin/sh\n' + body + '\n', { mode: 0o755 });
  const config = join(root, 'dev-targets.json');
  const targets = ['nl1', 'nl3', 'nl4', 'nl2'].map(name => ({
    name, platform: 'posix', ssh: name, repoDir: new URL('../../../../', import.meta.url).pathname,
    cliHomeDir: join(root, name), hostDiskFloorBytes: 20_000_000_000,
  }));
  const configure = commandExecution => writeFileSync(config, JSON.stringify({ version: 3, targets, commandExecution }));
  configure();
  const env = { ...process.env, PATH: bin + ':' + process.env.PATH, HAPPIER_EXEC_CONFIG_PATH: config };
  const flow = (...args) => spawnSync('bash', [launcher, 'placement', ...args], { cwd: root, env, encoding: 'utf8' });
  assert.equal(flow().stdout.trim(), 'nl3');
  assert.equal(flow('--target=nl1').stdout.trim(), 'nl1');
  env.TEST_DISK_PRESSURE = 'yes';
  assert.equal(flow().stdout.trim(), 'nl1');
  const pinned = flow('--target=nl3');
  assert.notEqual(pinned.status, 0);
  assert.match(pinned.stderr, /HSTACK_WORKER_DISK_REFUSED .*freeBytes=19999998976 floorBytes=20000000000/);
  delete env.TEST_DISK_PRESSURE;
  env.TEST_SEAT_PRESSURE = 'nl3';
  assert.equal(flow().stdout.trim(), 'nl1');
  env.TEST_SEAT_PRESSURE = 'all';
  assert.equal(flow().stdout.trim(), 'nl4');
  assert.match(flow('--target=nl3').stderr, /insufficient QA seat headroom/);
  delete env.TEST_SEAT_PRESSURE;
  env.TEST_FALLBACK = 'yes';
  assert.equal(flow().stdout.trim(), 'nl4');
  assert.notEqual(flow('--target=nl1').status, 0);
  delete env.TEST_FALLBACK;
  env.TEST_OTHER = 'yes';
  assert.equal(flow().stdout.trim(), 'nl2');
  env.TEST_SEAT_FOOTPRINT = 'yes';
  const withSeatFootprint = flow();
  assert.equal(withSeatFootprint.stdout.trim(), 'nl3', 'skip nl2 when only its base disk floor fits');
  const pinnedFootprint = flow('--target=nl2');
  assert.notEqual(pinnedFootprint.status, 0);
  assert.match(pinnedFootprint.stderr, /HSTACK_WORKER_DISK_REFUSED .*freeBytes=21691625472 floorBytes=20000000000 requiredAdditionalBytes=7757864960/);
  delete env.TEST_SEAT_FOOTPRINT;
  delete env.TEST_OTHER;
  env.TEST_HOSTNAME = execFileSync('hostname', { encoding: 'utf8' }).trim();
  env.TEST_CONTROLLER_FIRST = 'yes';
  assert.equal(flow().stdout.trim(), 'nl3', 'an eligible dedicated worker precedes nl4 even when nl4 is less loaded');
  assert.equal(flow('--target=nl4').stdout.trim(), 'nl4');
  env.TEST_FALLBACK = 'yes';
  assert.equal(flow().stdout.trim(), 'nl4');

  delete env.TEST_FALLBACK;
  env.TEST_OTHER = 'yes';
  env.TEST_EXCLUDED_PROBE = join(root, 'excluded-probe');
  configure({ mode: 'auto', targets: ['nl1', 'nl3', 'nl4'] });
  assert.equal(flow().stdout.trim(), 'nl3', 'a roomy worker outside the routing pool is ineligible');
  const excluded = flow('--target=nl2');
  assert.equal(excluded.status, 1, excluded.stderr);
  assert.match(excluded.stderr, /nl2 is excluded by commandExecution routing/);
  assert.match(excluded.stderr, /code: 'HSTACK_SEAT_ROUTING_EXCLUDED'/);
  assert.equal(existsSync(env.TEST_EXCLUDED_PROBE), false, 'excluded workers never reach the SSH probe');
  const configured = (...args) => spawnSync(process.execPath, [
    new URL('./app-seat-placement.mjs', import.meta.url).pathname, ...args,
  ], { cwd: root, env, encoding: 'utf8' });
  assert.deepEqual(configured('configured').stdout.trim().split('\n').map(line => line.split('\t')[0]), ['nl1', 'nl3', 'nl4']);
  const registered = configured('registered', 'nl2');
  assert.equal(registered.status, 0, registered.stderr);
  assert.equal(registered.stdout.split('\t')[0], 'nl2', 'existing seats remain addressable off the routing pool');

  configure({ mode: 'prefer-target', target: 'nl1' });
  assert.equal(flow().stdout.trim(), 'nl1');
  configure({ mode: 'local' });
  assert.equal(configured('configured').stdout, '');
});

test('seat placement leaves 10 GB of live host memory after the measured peak for each mode', t => {
  const root = mkdtempSync(join(tmpdir(), 'app-seat-budget-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  execFileSync('git', ['init', '--quiet', root]);
  const bin = join(root, 'bin');
  mkdirSync(bin);
  for (const [command, body] of Object.entries({
    git: 'if [ "$1" = ls-remote ]; then printf "%040d refs/heads/v0.3\\n" 1; else exec "$TEST_GIT" "$@"; fi',
    ssh: [
      'for arg; do last=$arg; done',
      'case "$last" in',
      '  *"/proc/meminfo"*) case "$last" in *MemoryHigh*|*MemoryMax*|*memory-current*) exit 85;; esac; printf "linux\\n%s\\nnl4.test\\n%s\\n1.2\\n" "$MEM_AVAILABLE" "$CONTROLLER_HOST";;',
      '  *"node --input-type=module -e "*) printf "%s\\n" "$last" > "$TEST_FINITE_START"; printf "HSTACK_SEAT_GENERATED_CUT\\n"; read -r picked && [ "$picked" = current ] || exit 89; printf "https://nl4.test:9480\\n19480\\nnone\\nSOURCE %040d\\n" 1;;',
      '  *" app-seat \'prepare\' "*) printf "%s\\n" "$last" > "$TEST_PREPARE";;',
      '  *" app-seat \'fetch-base\' "*) :;;',
      '  *" app-seat \'start\' "*) printf "https://nl4.test:9480\\n19480\\nnone\\n";;',
      '  *) exit 84;;',
      'esac',
    ].join('\n'),
    curl: 'exit 0',
  })) writeFileSync(join(bin, command), '#!/bin/sh\n' + body + '\n', { mode: 0o755 });
  const config = join(root, 'dev-targets.json');
  writeFileSync(config, JSON.stringify({ version: 3, targets: [{
    name: 'nl4', platform: 'posix', ssh: 'nl4', repoDir: '/mirror', cliHomeDir: '/worker/nl4', hostDiskFloorBytes: 8_600_000_000,
    autoHostMemoryFloorKiB: 75_000_000,
  }] }));
  const prepare = join(root, 'prepare');
  const git = (...args) => execFileSync('git', ['-C', root, ...args]);
  git('init', '--quiet');
  writeFileSync(join(root, 'pnpm-workspace.yaml'), 'packages: []\n');
  git('add', 'pnpm-workspace.yaml');
  git('-c', 'user.name=Seat test', '-c', 'user.email=seat@example.invalid', 'commit', '--quiet', '-m', 'Workspace');
  const withEmergencyRoom = peakBytes => String((10_000_000_000 + peakBytes) / 1024);
  const env = {
    ...process.env, PATH: bin + ':' + process.env.PATH, HAPPIER_EXEC_CONFIG_PATH: config, HAPPIER_STACK_REPO_DIR: root,
    TEST_GIT: execFileSync('which', ['git'], { encoding: 'utf8' }).trim(),
    CONTROLLER_HOST: execFileSync('hostname', { encoding: 'utf8' }).trim(),
    TEST_PREPARE: prepare,
    TEST_FINITE_START: join(root, 'finite-start'),
  };
  const flow = (...args) => spawnSync('bash', [launcher, ...args], { cwd: root, env, encoding: 'utf8' });
  const startApp = () => flow('start', '--only=app', '--owner=lane-a', '--home=https://home.test', 'demo');
  env.MEM_AVAILABLE = withEmergencyRoom(20_189_880_320 - 1024);
  const refused = startApp();
  assert.notEqual(refused.status, 0, 'Metro admission needs room for its measured peak');
  assert.match(refused.stderr, /insufficient QA seat headroom/);
  assert.equal(existsSync(env.TEST_FINITE_START), false);

  env.MEM_AVAILABLE = withEmergencyRoom(20_189_880_320);
  const start = startApp();
  assert.equal(start.status, 0, start.stderr);
  assert.equal(existsSync(prepare), false, 'seat preparation must happen inside the finite startup grant');
  const command = readFileSync(env.TEST_FINITE_START, 'utf8').trimEnd();
  assert.match(command, /-- '\/mirror' '8600000000'/);
  assert.match(command, /'nl4\.test' 'false' 'current'$/);
  for (const [options, peakBytes] of [[[], 15_392_083_968], [['--only=home'], 4_211_683_328]]) {
    env.MEM_AVAILABLE = withEmergencyRoom(peakBytes - 1024);
    assert.match(flow('placement', ...options).stderr, /insufficient QA seat headroom/);
    env.MEM_AVAILABLE = withEmergencyRoom(peakBytes);
    assert.equal(flow('placement', ...options).stdout.trim(), 'nl4');
  }
  const guestKiB = 12 * 1024 * 1024;
  const homeKiB = 4_211_683_328 / 1024;
  env.MEM_AVAILABLE = `${homeKiB + Math.ceil(guestKiB * 0.15)} ${guestKiB}`;
  assert.equal(flow('placement', '--only=home').stdout.trim(), 'nl4');
});

test('seat list and stop are scoped to the recorded owner and exact unit', t => {
  const root = mkdtempSync(join(tmpdir(), 'app-seat-lifecycle-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const bin = join(root, 'bin');
  const state = join(root, 'app-seats');
  mkdirSync(bin);
  mkdirSync(join(state, 'mine'), { recursive: true });
  mkdirSync(join(state, 'theirs'), { recursive: true });
  writeFileSync(join(state, 'mine', 'owner'), 'lane-a\napp\n');
  writeFileSync(join(state, 'theirs', 'owner'), 'lane-b\nhome\n');
  writeFileSync(join(bin, 'systemctl'), '#!/bin/sh\ncase "$2" in is-active) case "$*" in *-install.service) exit 3;; *--quiet*) exit 0;; *) echo active;; esac;; stop) printf "%s\\n" "$3" >> "$TEST_STOPS";; esac\n', { mode: 0o755 });
  writeFileSync(join(bin, 'journalctl'), '#!/bin/sh\nprintf "%s.000000 fixture\\n" "$(($(date +%s) - 30))"\n', { mode: 0o755 });
  const env = { ...process.env, PATH: bin + ':' + process.env.PATH, TEST_STOPS: join(root, 'stops') };
  const run = (...args) => spawnSync('bash', [new URL('./app-seat-worker.sh', import.meta.url).pathname, ...args], {
    env, encoding: 'utf8',
  });
  const listing = run('list', root, 'lane-a');
  assert.equal(listing.status, 0, listing.stderr);
  assert.match(listing.stdout, /^mine\s+app\s+active\s+\d+s/m);
  assert.doesNotMatch(listing.stdout, /theirs/);
  assert.notEqual(run('stop', root, 'lane-a', 'theirs').status, 0);
  assert.equal(run('stop', root, 'lane-a', 'mine').status, 0);
  assert.match(execFileSync('cat', [join(root, 'stops')], { encoding: 'utf8' }), /^app-seat-mine-metro\.service\n$/);
});

test('seat stop preserves its checkout and ingress while an outside process uses them', { skip: process.platform !== 'linux' }, t => {
  const root = mkdtempSync(join(tmpdir(), 'app-seat-stop-consumers-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const seat = join(root, 'app-seats', 'mine');
  const checkout = join(seat, 'checkout');
  const peer = join(root, 'app-seats', 'peer');
  const bundle = join(root, 'independent-stack-state', 'source-bundles', 'runtime-old');
  const proc = join(root, 'proc');
  const bin = join(root, 'bin');
  for (const dir of [join(checkout, 'node_modules'), join(bundle, 'apps/server/node_modules'), peer, proc, bin]) {
    mkdirSync(dir, { recursive: true });
  }
  symlinkSync(join(checkout, 'node_modules'), join(bundle, 'apps/server/node_modules/@scope'));
  writeFileSync(join(seat, 'owner'), 'lane-a\napp\n');
  writeFileSync(join(seat, 'urls'), '- https://worker.test:9480\n');
  writeFileSync(join(peer, 'urls'), '- - https://worker.test:9480\n');
  writeFileSync(join(bin, 'systemctl'), '#!/bin/sh\ncase "$2 $3" in "is-active --quiet") case "$4" in *-install.service) exit 3;; esac;; stop*) echo "$3" >> "$TEST_STOPS";; esac\n', { mode: 0o755 });
  const addProcess = (pid, unit, args) => {
    const processDir = join(proc, pid);
    mkdirSync(join(processDir, 'fd'), { recursive: true });
    writeFileSync(join(processDir, 'status'), 'State:\tS\n');
    writeFileSync(join(processDir, 'cgroup'), '0::/user.slice/' + unit + '\n');
    writeFileSync(join(processDir, 'cmdline'), args.join('\0') + '\0');
    writeFileSync(join(processDir, 'maps'), '');
    symlinkSync(root, join(processDir, 'cwd'));
    return () => rmSync(processDir, { recursive: true });
  };
  addProcess('12345', 'app-seat-mine-metro.service', ['node', join(checkout, 'metro.mjs'), 'https://worker.test:9480']);
  const stop = () => spawnSync('bash', [worker, 'stop', root, 'lane-a', 'mine'], {
    env: { ...process.env, PATH: bin + ':' + process.env.PATH, TEST_STOPS: join(root, 'stops'), HAPPIER_QA_SEAT_PROC_ROOT: proc },
    encoding: 'utf8',
  });
  for (const [unit, args, resource] of [
    ['independent-home.service', ['node', join(bundle, 'apps/server/index.mjs')], 'checkout'],
    ['app-seat-peer-server.service', ['node', '/elsewhere/index.mjs'], 'endpoint'],
    ['independent-browser.service', ['chrome', 'https://worker.test:9480/session/one'], 'endpoint'],
  ]) {
    const exit = addProcess('22345', unit, args);
    const blocked = stop();
    assert.notEqual(blocked.status, 0, 'stop must refuse ' + unit);
    assert.match(blocked.stderr, new RegExp('HSTACK_SEAT_IN_USE.*' + unit + '.*' + resource));
    assert.equal(existsSync(join(seat, 'stopped')), false);
    assert.equal(existsSync(join(root, 'stops')), false);
    assert.equal(existsSync(checkout), true);
    assert.equal(readFileSync(join(seat, 'urls'), 'utf8'), '- https://worker.test:9480\n');
    exit();
  }
  const result = stop();
  assert.equal(result.status, 0, result.stderr);
  assert.equal(readFileSync(join(root, 'stops'), 'utf8'), 'app-seat-mine-metro.service\n');
  assert.equal(existsSync(join(seat, 'urls')), false);
});

test('seat list reports the newest journal activity across the seat’s service roles', t => {
  const root = mkdtempSync(join(tmpdir(), 'app-seat-list-activity-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const bin = join(root, 'bin');
  const seat = join(root, 'app-seats', 'demo');
  mkdirSync(bin);
  mkdirSync(seat, { recursive: true });
  const commands = {
    systemctl: 'echo active',
    date: 'echo 1000000',
    journalctl: [
      'while [ "$#" -gt 0 ]; do',
      '  case "$1" in',
      '    -u) shift; if [ -f "$TEST_JOURNAL/$1" ]; then cat "$TEST_JOURNAL/$1"; fi;;',
      '  esac',
      '  shift',
      'done | sort -nr | head -n 1',
    ].join('\n'),
  };
  for (const [command, body] of Object.entries(commands)) {
    writeFileSync(join(bin, command), '#!/bin/sh\n' + body + '\n', { mode: 0o755 });
  }
  const env = { ...process.env, PATH: bin + ':' + process.env.PATH, TEST_JOURNAL: root };
  const home = join(root, 'app-seat-demo-server.service');
  const app = join(root, 'app-seat-demo-metro.service');
  const listIdle = mode => {
    writeFileSync(join(seat, 'owner'), 'lane-a\n' + mode + '\n');
    const result = spawnSync('bash', [worker, 'list', root, 'lane-a'], { env, encoding: 'utf8' });
    assert.equal(result.status, 0, result.stderr);
    return result.stdout.trim().split('\t')[3];
  };

  writeFileSync(home, '985600.000000 Home activity\n');
  writeFileSync(app, '999970.000000 Metro activity\n');
  assert.equal(listIdle('both'), '30s', 'recent Metro activity keeps a paired seat from appearing idle');
  assert.equal(listIdle('home'), '14400s');

  writeFileSync(home, '999980.000000 Home activity\n');
  assert.equal(listIdle('both'), '20s');
  assert.equal(listIdle('app'), '30s');

  rmSync(home);
  assert.equal(listIdle('both'), '30s');
  rmSync(app);
  assert.equal(listIdle('both'), 'unknown');
});

test('stopping an owned pair releases Stack port custody even after its checkout is gone', t => {
  const root = mkdtempSync(join(tmpdir(), 'app-seat-home-port-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const bin = join(root, 'bin');
  const seat = join(root, 'app-seats', 'mine');
  const stack = join(root, 'stack-state', 'app-seat-mine');
  const reservations = join(root, 'stack-state', '.service-port-reservations');
  for (const dir of [bin, seat, stack, reservations]) mkdirSync(dir, { recursive: true });
  const pin = join(stack, 'env');
  const reservation = join(reservations, '19480.stack');
  writeFileSync(pin, 'HAPPIER_STACK_SERVER_PORT=19480\nHAPPIER_STACK_RUNTIME_MODE=source\n');
  writeFileSync(reservation, 'app-seat-mine server\n');
  writeFileSync(join(seat, 'owner'), 'lane-a\nboth\n');
  writeFileSync(join(seat, 'ports'), '9480 19480\n9481 19481\n9482 19482\n');
  writeFileSync(join(bin, 'systemctl'), '#!/bin/sh\nexit 3\n', { mode: 0o755 });
  writeFileSync(join(bin, 'ss'), '#!/bin/sh\nexit 0\n', { mode: 0o755 });
  const config = JSON.stringify({ TCP: Object.fromEntries([9480, 9481, 9482].map(port => [port, { HTTPS: true }])), Web: Object.fromEntries([9480, 9481, 9482].map(port => [
    `nl3.test:${port}`, { Handlers: { '/': { Proxy: `http://127.0.0.1:${port === 9482 ? 39482 : port + 10000}` } } },
  ])) });
  writeFileSync(join(bin, 'sudo'), `#!/bin/sh
    case "$4" in
      status) printf '%s\\n' '${config}';;
      --bg) printf '%s %s\\n' "$5" "$6" >> "$TEST_SERVE";;
      *) exit 88;;
    esac
  `, { mode: 0o755 });
  const run = () => spawnSync('bash', [worker, 'stop', root, 'lane-a', 'mine'], {
    env: { ...process.env, PATH: bin + ':' + process.env.PATH, HAPPIER_QA_SEAT_STACK_REPO: new URL('../../../../', import.meta.url).pathname,
      TEST_SERVE: join(root, 'serve') },
    encoding: 'utf8',
  });
  const result = run();
  assert.equal(result.status, 0, result.stderr);
  assert.equal(execFileSync('cat', [join(root, 'serve')], { encoding: 'utf8' }), '--https=9480 off\n--https=9481 off\n');
  assert.equal(readFileSync(pin, 'utf8'), 'HAPPIER_STACK_RUNTIME_MODE=source\n');
  assert.equal(existsSync(reservation), false);
  assert.equal(existsSync(join(seat, 'ports')), false);
  assert.equal(run().status, 0);
  assert.equal(readFileSync(join(root, 'serve'), 'utf8'), '--https=9480 off\n--https=9481 off\n');
});

test('port recovery releases an orphan route and exact Stack pin while retaining live and foreign routes', t => {
  const root = mkdtempSync(join(tmpdir(), 'app-seat-port-recovery-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const bin = join(root, 'bin');
  const owned = join(root, 'app-seats', 'resuming');
  const orphanStack = join(root, 'stack-state', 'app-seat-old-home');
  for (const dir of [bin, owned, orphanStack]) mkdirSync(dir, { recursive: true });
  writeFileSync(join(owned, 'ports'), '9482 19482\n');
  writeFileSync(join(orphanStack, 'env'), 'HAPPIER_STACK_SERVER_PORT=19480\n');
  const proxies = { 9480: 19480, 9481: 19481, 9482: 19482, 9483: 39843 };
  const config = JSON.stringify({
    TCP: Object.fromEntries(Object.keys(proxies).map(port => [port, { HTTPS: true }])),
    Web: Object.fromEntries(Object.entries(proxies).map(([port, backend]) => [
      `nl4.test:${port}`, { Handlers: { '/': { Proxy: `http://127.0.0.1:${backend}` } } },
    ])),
  });
  const serveLog = join(root, 'serve');
  writeFileSync(join(bin, 'sudo'), `#!/bin/sh
    case "$4" in
      status) printf '%s\\n' '${config}';;
      --bg) printf '%s %s\\n' "$5" "$6" >> "$TEST_SERVE";;
      *) exit 88;;
    esac
  `, { mode: 0o755 });
  writeFileSync(join(bin, 'ss'), '#!/bin/sh\ncase "$*" in *19481*) echo LISTEN;; esac\n', { mode: 0o755 });
  writeFileSync(join(bin, 'systemctl'), '#!/bin/sh\nprintf "ActiveState=inactive\\nMainPID=0\\nControlPID=0\\n"\n', { mode: 0o755 });
  const run = (...args) => spawnSync('bash', [worker, 'reclaim-ports', root, ...args], {
    env: { ...process.env, PATH: bin + ':' + process.env.PATH, TEST_SERVE: serveLog,
      HAPPIER_QA_SEAT_STACK_REPO: new URL('../../../../', import.meta.url).pathname },
    encoding: 'utf8',
  });
  const reclaimed = run('old-home', '--', '9480');
  assert.equal(reclaimed.status, 0, reclaimed.stderr);
  assert.doesNotMatch(readFileSync(join(orphanStack, 'env'), 'utf8'), /HAPPIER_STACK_SERVER_PORT/);
  assert.notEqual(run('--', '9481', '9482', '9483').status, 0);
  assert.equal(readFileSync(serveLog, 'utf8'), '--https=9480 off\n');
});

test('owned stop retires a disposable checkout after its last user and can keep it for reuse', t => {
  const root = mkdtempSync(join(tmpdir(), 'app-seat-retire-checkout-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const bin = join(root, 'bin');
  const source = join(root, 'source');
  const state = join(root, 'app-seats');
  const mine = join(state, 'mine');
  const theirs = join(state, 'theirs');
  const repo = join(state, 'source.git');
  const checkout = join(mine, 'checkout');
  const proc = join(root, 'proc');
  for (const dir of [bin, mine, theirs, proc, join(root, 'stack-state')]) mkdirSync(dir, { recursive: true });
  execFileSync('git', ['init', '--quiet', source]);
  execFileSync('git', ['-C', source, '-c', 'user.name=Fixture', '-c', 'user.email=fixture@example.test', 'commit', '--quiet', '--allow-empty', '-m', 'fixture']);
  execFileSync('git', ['clone', '--quiet', '--bare', source, repo]);
  for (const seat of [mine, theirs]) {
    execFileSync('git', ['-C', repo, 'worktree', 'add', '--quiet', '--detach', join(seat, 'checkout'), 'HEAD']);
  }
  writeFileSync(join(mine, 'owner'), 'lane-a\napp\n');
  writeFileSync(join(theirs, 'owner'), 'lane-b\napp\n');
  writeFileSync(join(mine, 'checkout.lock'), '');
  writeFileSync(join(mine, 'install.log'), 'install evidence');
  writeFileSync(join(checkout, 'install-output'), 'disposable');
  writeFileSync(join(root, 'stack-state', 'retained.sqlite'), 'retained Home state');
  writeFileSync(join(bin, 'systemctl'), '#!/bin/sh\nexit 3\n', { mode: 0o755 });
  const opts = { env: { ...process.env, PATH: bin + ':' + process.env.PATH, HAPPIER_QA_SEAT_PROC_ROOT: proc }, encoding: 'utf8' };
  const stop = ['bash', worker, 'stop', root, 'lane-a', 'mine'];
  let result = spawnSync(stop[0], [...stop.slice(1), '--keep-checkout'], opts);
  assert.equal(result.status, 0, result.stderr);
  assert.equal(existsSync(checkout), true);
  result = spawnSync('flock', ['-s', join(mine, 'checkout.lock'), ...stop], opts);
  assert.equal(result.status, 0, result.stderr);
  assert.match(result.stderr, /checkout is in use/);
  assert.equal(existsSync(checkout), true);

  const pair = '9481 19481\n';
  writeFileSync(join(mine, 'ports'), pair);
  writeFileSync(join(theirs, 'ports'), pair);
  writeFileSync(join(bin, 'sudo'), `#!/bin/sh
    case "$4" in
      status) printf '%s\\n' '{"TCP":{"9481":{"HTTPS":true}},"Web":{"nl3.test:9481":{"Handlers":{"/":{"Proxy":"http://127.0.0.1:19481"}}}}}';;
      *) touch "$TEST_SERVE_MUTATION"; exit 88;;
    esac
  `, { mode: 0o755 });
  opts.env.TEST_SERVE_MUTATION = join(root, 'serve-mutation');
  writeFileSync(join(bin, 'ss'), '#!/bin/sh\necho LISTEN\n', { mode: 0o755 });
  result = spawnSync(stop[0], stop.slice(1), opts);

  assert.equal(result.status, 0, result.stderr);
  assert.equal(existsSync(checkout), false);
  assert.equal(existsSync(join(theirs, 'checkout')), true);
  assert.equal(existsSync(join(mine, 'ports')), false);
  assert.equal(readFileSync(join(theirs, 'ports'), 'utf8'), pair);
  assert.equal(existsSync(opts.env.TEST_SERVE_MUTATION), false);
  assert.equal(existsSync(join(mine, 'install.log')), true);
  assert.equal(existsSync(join(root, 'stack-state', 'retained.sqlite')), true);
  assert.equal(spawnSync(stop[0], stop.slice(1), opts).status, 0);
});

test('legacy retirement preserves worktrees with live units or pathname holders and removes a stopped, unused checkout', { skip: process.platform !== 'linux' }, t => {
  const root = mkdtempSync(join(tmpdir(), 'app-seat-legacy-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const bin = join(root, 'bin');
  const proc = join(root, 'proc');
  const pid = '12345';
  const holder = join(proc, pid);
  const seat = join(root, 'app-seats', 'legacy');
  const repo = join(root, 'app-seats', 'source.git');
  const checkout = join(seat, 'checkout');
  const source = join(root, 'source');
  for (const dir of [bin, seat, join(holder, 'fd')]) mkdirSync(dir, { recursive: true });
  execFileSync('git', ['init', '--quiet', source]);
  execFileSync('git', ['-C', source, '-c', 'user.name=Fixture', '-c', 'user.email=fixture@example.test', 'commit', '--quiet', '--allow-empty', '-m', 'fixture']);
  execFileSync('git', ['clone', '--quiet', '--bare', source, repo]);
  execFileSync('git', ['-C', repo, 'worktree', 'add', '--quiet', '--detach', checkout, 'HEAD']);
  writeFileSync(join(seat, 'owner'), 'lane-a\napp\n');
  writeFileSync(join(seat, 'stopped'), '');
  writeFileSync(join(seat, 'install.log'), 'install evidence');
  writeFileSync(join(holder, 'status'), 'State:\tS\nKthread:\t0\n');
  writeFileSync(join(holder, 'cgroup'), '0::/user.slice/borrowed-metro.service\n');
  const tracked = join(checkout, 'asset name');
  writeFileSync(tracked, 'borrowed contents');
  for (const [command, body] of Object.entries({
    systemctl: [
      'case "$2" in',
      '  show) if [ "$3" = "$TEST_ACTIVE_UNIT" ]; then printf "MainPID=12345\\nControlPID=0\\nActiveState=active\\n";',
      '    else printf "MainPID=0\\nControlPID=0\\nActiveState=inactive\\n"; fi;;',
      '  *) exit 99;;',
      'esac',
    ].join('\n'),
    sudo: 'shift 2; exec "$@"',
  })) writeFileSync(join(bin, command), '#!/bin/sh\n' + body + '\n', { mode: 0o755 });
  const run = (activeUnit = '') => spawnSync('bash', [worker, 'stop', root, 'lane-a', 'legacy', '--retire-legacy'], {
    env: { ...process.env, PATH: bin + ':' + process.env.PATH, HAPPIER_QA_SEAT_PROC_ROOT: proc, TEST_ACTIVE_UNIT: activeUnit },
    encoding: 'utf8',
  });
  const refusal = result => {
    assert.notEqual(result.status, 0, 'legacy retirement must refuse a live holder');
    assert.match(result.stderr, /12345/);
    assert.equal(existsSync(checkout), true);
  };
  for (const role of ['server', 'metro', 'install']) {
    const unit = 'app-seat-legacy-' + role + '.service';
    const active = run(unit);
    refusal(active);
    assert.ok(active.stderr.includes(unit));
  }
  for (const kind of ['cwd', 'open file', 'mapped file']) {
    const cwd = join(holder, 'cwd');
    const fd = join(holder, 'fd', '7');
    symlinkSync(kind === 'cwd' ? checkout : source, cwd);
    if (kind === 'open file') symlinkSync(tracked, fd);
    writeFileSync(join(holder, 'maps'), kind === 'mapped file' ? '1-2 r--p 00000000 00:01 123 ' + tracked + '\n' : '');
    const result = run();
    refusal(result);
    assert.match(result.stderr, /borrowed-metro\.service/);
    rmSync(cwd);
    if (kind === 'open file') rmSync(fd);
  }
  const unavailable = run();
  refusal(unavailable);
  assert.match(unavailable.stderr, /census unavailable/);
  assert.match(unavailable.stderr, /borrowed-metro\.service/);
  writeFileSync(join(holder, 'status'), 'State:\tZ\nKthread:\t0\nThreads:\t2\n');
  const survivingThread = run();
  refusal(survivingThread);
  assert.match(survivingThread.stderr, /borrowed-metro\.service.*census unavailable/);
  const taskStat = (taskId, flags, threads) =>
    `${taskId} (runc (fixture)) D 1 1 1 0 -1 ${flags} 0 0 0 0 0 0 0 0 20 0 ${threads} 0\n`;
  const stat = join(holder, 'stat');
  const rootLink = join(holder, 'root');
  const fd = join(holder, 'fd', '7');
  writeFileSync(join(holder, 'status'), 'State:\tD\nKthread:\t0\n');
  writeFileSync(stat, taskStat(pid, 4, 1));
  symlinkSync(source, rootLink);
  const hasRoot = run();
  refusal(hasRoot);
  assert.match(hasRoot.stderr, /census unavailable/);
  rmSync(rootLink);
  for (const kind of ['open file', 'mapped file']) {
    if (kind === 'open file') symlinkSync(tracked, fd);
    writeFileSync(join(holder, 'maps'), kind === 'mapped file' ? '1-2 r--p 00000000 00:01 123 ' + tracked + '\n' : '');
    const result = run();
    refusal(result);
    assert.match(result.stderr, /HSTACK_SEAT_IN_USE.*12345.*borrowed-metro\.service.*checkout/);
    if (kind === 'open file') rmSync(fd);
  }
  writeFileSync(stat, taskStat(pid, 4, 2));
  const multithreaded = run();
  refusal(multithreaded);
  assert.match(multithreaded.stderr, /borrowed-metro\.service.*census unavailable/);
  writeFileSync(stat, taskStat(pid, 0, 1));
  const stillRunning = run();
  refusal(stillRunning);
  assert.match(stillRunning.stderr, /borrowed-metro\.service.*census unavailable/);
  writeFileSync(stat, taskStat(pid, 4, 1));
  writeFileSync(join(holder, 'maps'), '1-2 r--p 00000000 00:01 123 ' + checkout + '-other/asset\n');

  const leader = join(proc, '23456');
  const thread = join(leader, 'task', '23457');
  mkdirSync(join(leader, 'task', '23456'), { recursive: true });
  mkdirSync(join(thread, 'fd'), { recursive: true });
  mkdirSync(join(thread, 'ns'));
  writeFileSync(join(leader, 'status'), 'State:\tZ\nKthread:\t0\nThreads:\t2\n');
  writeFileSync(join(thread, 'status'), 'State:\tD\nKthread:\t0\nThreads:\t2\n');
  writeFileSync(join(thread, 'stat'), taskStat('23457', 4, 2));
  writeFileSync(join(thread, 'maps'), '');
  writeFileSync(join(leader, 'cgroup'), '0::/system.slice/containerd.service\n');
  writeFileSync(join(thread, 'cgroup'), '0::/system.slice/containerd.service\n');
  const namespace = join(thread, 'ns', 'mnt');
  for (const mountId of [4026531841, 4026532658]) {
    symlinkSync(`mnt:[${mountId}]`, namespace);
    const attached = run();
    assert.notEqual(attached.status, 0);
    assert.match(attached.stderr, /PID 23457 unit containerd\.service.*census unavailable/);
    assert.equal(existsSync(checkout), true);
    rmSync(namespace);
  }
  symlinkSync(tracked, join(thread, 'fd', '7'));
  const inherited = run();
  assert.notEqual(inherited.status, 0);
  assert.match(inherited.stderr, /HSTACK_SEAT_IN_USE.*23457.*containerd\.service.*checkout/);
  assert.equal(existsSync(checkout), true);
  rmSync(join(thread, 'fd', '7'));

  const result = run();
  assert.equal(result.status, 0, result.stderr);
  assert.equal(existsSync(checkout), false);
  assert.doesNotMatch(execFileSync('git', ['-C', repo, 'worktree', 'list', '--porcelain'], { encoding: 'utf8' }), /\/legacy\/checkout/);
  assert.equal(readFileSync(join(seat, 'install.log'), 'utf8'), 'install evidence');
});

function seatWorkerFixture(t, files = {}) {
  const root = mkdtempSync(join(tmpdir(), 'app-seat-worker-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const bin = join(root, 'bin');
  const source = join(root, 'source');
  const state = join(root, 'app-seats');
  const config = join(root, 'config');
  const slice = join(config, 'systemd/user/happier-qa.slice');
  const sliceConfiguration = '[Slice]\nMemoryMax=2097152\n';
  const store = join(root, 'pnpm-store with space');
  for (const dir of [bin, state, join(config, 'systemd/user')]) mkdirSync(dir, { recursive: true });
  writeFileSync(slice, sliceConfiguration);
  execFileSync('git', ['init', '--quiet', source]);
  writeFileSync(join(source, 'package.json'), '{"packageManager":"pnpm@12.14.0+sha512.fixture"}\n');
  for (const [file, contents] of Object.entries(files)) {
    const path = join(source, file);
    mkdirSync(dirname(path), { recursive: true });
    writeFileSync(path, contents);
  }
  execFileSync('git', ['-C', source, 'add', '.']);
  execFileSync('git', ['-C', source, '-c', 'user.name=Fixture', '-c', 'user.email=fixture@example.test', 'commit', '--quiet', '-m', 'fixture']);
  execFileSync('git', ['clone', '--quiet', '--bare', source, join(state, 'source.git')]);
  const revision = execFileSync('git', ['-C', source, 'rev-parse', 'HEAD'], { encoding: 'utf8' }).trim();
  const env = {
    ...process.env, PATH: bin + ':' + process.env.PATH, XDG_CONFIG_HOME: config,
    pnpm_config_store_dir: store,
  };
  return {
    root,
    state,
    env,
    slice,
    sliceConfiguration,
    mock(commands) {
      for (const [command, body] of Object.entries(commands)) {
        writeFileSync(join(bin, command), '#!/bin/sh\n' + body + '\n', { mode: 0o755 });
      }
    },
    start(mode, label, ...pairs) {
      return spawnSync('bash', [
        worker, 'start', root, 'lane-a', mode, label, revision, 'https://peer.test', 'default',
        'worker.test', 'false', revision, ...pairs,
      ], { env, encoding: 'utf8' });
    },
  };
}

test('a failed seat install passes the worker store and retires its partial checkout', { skip: process.platform !== 'linux' }, t => {
  const fixture = seatWorkerFixture(t);
  fixture.mock({
    systemctl: 'case "$2" in is-active) exit 3;; daemon-reload|set-property) exit 99;; esac',
    pnpm: 'printf "12.14.0\n"',
    'systemd-run': 'case "$2" in --slice=happier-qa.slice) ;; *) exit 99;; esac; for arg; do if [ "$arg" = "--store-dir=$pnpm_config_store_dir" ]; then echo fixture-install-failed; exit 42; fi; done; exit 99',
  });
  const result = fixture.start('app', 'demo');
  assert.notEqual(result.status, 0);
  assert.match(result.stderr, /Install failed .*exit 42/);
  assert.equal(readFileSync(fixture.slice, 'utf8'), fixture.sliceConfiguration);
  assert.equal(existsSync(join(fixture.state, 'demo', 'checkout')), false, 'failed startup retires its worktree');
  assert.match(readFileSync(join(fixture.state, 'demo', 'install.log'), 'utf8'), /fixture-install-failed/);
});

test('a refresh moves the running seat in place; a seat that is down starts again with its ports and flags', { skip: process.platform !== 'linux' }, t => {
  const reservations = new URL('../stack/port_reservation.mjs', import.meta.url).href;
  const stackCommand = `
    import { appendFileSync, mkdirSync } from 'node:fs';
    import { join } from 'node:path';
    const [command, stack] = process.argv.slice(3);
    appendFileSync(process.env.TEST_STACK_CALLS, command + '\\n');
    if (command === 'env') {
      const dir = join(process.env.HAPPIER_STACK_STORAGE_DIR, stack);
      mkdirSync(dir, { recursive: true });
      if (process.argv[5] === 'set') appendFileSync(join(dir, 'env'), process.argv.slice(6).map(pair => pair + '\\n').join(''));
    }
  `;
  const fixture = seatWorkerFixture(t, {
    'apps/stack/scripts/stack/port_reservation.mjs': `export * from ${JSON.stringify(reservations)};`,
    'apps/stack/scripts/repo_local.mjs': stackCommand,
    'apps/stack/bin/hstack.mjs': stackCommand,
    'packages/protocol/scripts/generate-embedded-feature-policies.mjs': '',
    'packages/cli-common/registerSourceRuntime.mjs': '',
    'apps/stack/scripts/qa/app-seat-computers.mjs': `
      import { appendFileSync, existsSync } from 'node:fs';
      appendFileSync(process.env.TEST_STACK_CALLS, 'computers ' + process.argv.slice(2).join(' ') + '\\n');
      if (existsSync(process.env.TEST_COMPUTER_REFUSAL)) process.exitCode = 1;`,
  });
  Object.assign(fixture.env, {
    TEST_COMPUTER_REFUSAL: join(fixture.root, 'computer-refusal'),
    TEST_STACK_CALLS: join(fixture.root, 'stack-calls'),
    TEST_SERVICE_ARGS: join(fixture.root, 'service-args'),
    TEST_STOPS: join(fixture.root, 'stops'),
    TEST_DOWN: join(fixture.root, 'down'),
    TEST_LISTENER_PID: String(process.pid),
  });
  fixture.mock({
    systemctl: 'case "$2" in is-active) [ ! -e "$TEST_DOWN" ];; show) cut -d: -f3 "/proc/$TEST_LISTENER_PID/cgroup";; stop) echo "$3" >> "$TEST_STOPS";; esac',
    pnpm: 'printf "12.14.0\n"',
    'systemd-run': 'case "$*" in *--wait*) ;; *) rm -f "$TEST_DOWN"; printf "%s\n" "$@" > "$TEST_SERVICE_ARGS";; esac',
    ss: 'case "$*" in *"( sport"*) ;; *) echo "pid=$TEST_LISTENER_PID";; esac',
    sudo: 'case "$*" in *"status --json") echo "{}";; esac',
    curl: 'echo packager-status:running',
  });
  const started = fixture.start('both', 'demo', 'HAPPIER_PUBLIC_SERVER_URL=https://public.test:10000');
  assert.equal(started.status, 0, started.stderr);
  const seat = join(fixture.state, 'demo');
  const startedService = readFileSync(fixture.env.TEST_SERVICE_ARGS, 'utf8');
  assert.ok(startedService.includes('--server-public-url=https://public.test:10000\n'));
  const startedPorts = readFileSync(join(seat, 'ports'), 'utf8');
  const source = join(fixture.root, 'source');
  const first = execFileSync('git', ['-C', source, 'rev-parse', 'HEAD'], { encoding: 'utf8' }).trim();
  execFileSync('git', ['-C', source, '-c', 'user.name=Fixture', '-c', 'user.email=fixture@example.test',
    'commit', '--quiet', '--allow-empty', '-m', 'next']);
  const next = execFileSync('git', ['-C', source, 'rev-parse', 'HEAD'], { encoding: 'utf8' }).trim();
  execFileSync('git', ['-C', source, '-c', 'user.name=Fixture', '-c', 'user.email=fixture@example.test',
    'commit', '--quiet', '--allow-empty', '-m', 'newer']);
  const newer = execFileSync('git', ['-C', source, 'rev-parse', 'HEAD'], { encoding: 'utf8' }).trim();
  execFileSync('git', ['-C', source, 'push', '--quiet', join(fixture.state, 'source.git'), 'HEAD:refs/heads/next']);
  writeFileSync(fixture.env.TEST_STACK_CALLS, '');
  const stackDir = join(fixture.root, 'stack-state', 'app-seat-demo');
  // The running Stack answers each request: the file goes when the reload is over.
  const loaded = join(fixture.root, 'loaded');
  const stack = spawn('bash', ['-c', `while :; do if [ -e "$1/reload-now" ]; then
    rm -f "$1/reload-failed"; git -C "$2" rev-parse HEAD >> "$3"; [ ! -e "$3.refuse" ] || echo 'server restart failed' > "$1/reload-failed"; rm "$1/reload-now"; fi; sleep 0.05; done`,
  'stack', stackDir, join(seat, 'checkout'), loaded], { stdio: 'ignore' });
  t.after(() => stack.kill('SIGKILL'));

  const refresh = (owner, revision = next) => spawnSync('bash', [worker, 'refresh', fixture.root, owner, 'both', 'demo', revision],
    { env: fixture.env, encoding: 'utf8' });
  const foreign = refresh('lane-b');
  assert.notEqual(foreign.status, 0);
  assert.match(foreign.stderr, /does not belong/u);
  const refreshed = refresh('lane-a');
  assert.equal(refreshed.status, 0, refreshed.stderr);
  assert.equal(refreshed.stdout.trimEnd().split('\n').at(-1), `SOURCE ${next}`);
  assert.equal(readFileSync(loaded, 'utf8').trim(), next, 'the running Stack loads the new revision');
  assert.equal(existsSync(fixture.env.TEST_STOPS), false, 'nothing is stopped');
  assert.equal(readFileSync(fixture.env.TEST_STACK_CALLS, 'utf8'), `computers app-seat-demo ${first}\n`);

  const lastComputerCall = () => readFileSync(fixture.env.TEST_STACK_CALLS, 'utf8').trimEnd().split('\n').at(-1);
  // An existing seat can enter its first refresh without a saved baseline.
  execFileSync('git', ['-C', join(seat, 'checkout'), 'update-ref', '-d', 'refs/worktree/happier-last-successful-refresh']);
  writeFileSync(fixture.env.TEST_COMPUTER_REFUSAL, '');
  assert.notEqual(refresh('lane-a', first).status, 0);
  rmSync(fixture.env.TEST_COMPUTER_REFUSAL);
  const retry = refresh('lane-a', first);
  assert.equal(retry.status, 0, retry.stderr);
  assert.equal(lastComputerCall(), `computers app-seat-demo ${next}`, 'same revision retries the failed computer cut');

  writeFileSync(fixture.env.TEST_COMPUTER_REFUSAL, '');
  assert.notEqual(refresh('lane-a', next).status, 0);
  rmSync(fixture.env.TEST_COMPUTER_REFUSAL);
  const advanced = refresh('lane-a', newer);
  assert.equal(advanced.status, 0, advanced.stderr);
  assert.equal(lastComputerCall(), `computers app-seat-demo ${first}`, 'newer revision still covers the failed computer cut');

  writeFileSync(`${loaded}.refuse`, '');
  const refused = refresh('lane-a', first);
  assert.notEqual(refused.status, 0);
  assert.match(refused.stderr, /server restart failed/u);
  rmSync(`${loaded}.refuse`);
  const recovered = refresh('lane-a', first);
  assert.equal(recovered.status, 0, recovered.stderr);
  assert.equal(lastComputerCall(), `computers app-seat-demo ${newer}`, 'failed Home reload leaves the last successful baseline intact');

  writeFileSync(fixture.env.TEST_DOWN, '');
  writeFileSync(fixture.env.TEST_SERVICE_ARGS, '');
  const revived = refresh('lane-a');
  assert.equal(revived.status, 0, revived.stderr);
  assert.equal(readFileSync(fixture.env.TEST_SERVICE_ARGS, 'utf8'), startedService, 'the service starts again with its flags');
  assert.equal(readFileSync(join(seat, 'ports'), 'utf8'), startedPorts);
  assert.equal(execFileSync('git', ['-C', join(seat, 'checkout'), 'rev-parse', 'HEAD'], { encoding: 'utf8' }).trim(), next);
  assert.equal(readFileSync(join(stackDir, 'env'), 'utf8').match(/^HAPPIER_PUBLIC_SERVER_URL=.*$/gmu).length, 1);
});

test('QA seats advertise the published App ingress to Expo and preserve the Home public origin', { skip: process.platform !== 'linux' }, t => {
  const reservations = new URL('../stack/port_reservation.mjs', import.meta.url).href;
  const stackConfiguration = `
    import { writeFileSync } from 'node:fs';
    if (process.argv[3] === 'env') writeFileSync(process.env.TEST_STACK_ENV_ARGS, JSON.stringify(process.argv.slice(6)));
  `;
  const fixture = seatWorkerFixture(t, {
    'apps/stack/scripts/stack/port_reservation.mjs': `export * from ${JSON.stringify(reservations)};`,
    'apps/stack/scripts/repo_local.mjs': stackConfiguration,
    'apps/stack/bin/hstack.mjs': stackConfiguration,
    'packages/protocol/scripts/generate-embedded-feature-policies.mjs': '',
  });
  // Start without a preinstalled slice. The existing-unit case above cannot
  // catch a launcher which only installs memory limits on a fresh worker.
  fixture.env.XDG_CONFIG_HOME = join(fixture.root, 'fresh-config');
  fixture.env.TEST_STACK_ENV_ARGS = join(fixture.root, 'stack-env-args.json');
  fixture.env.TEST_SERVICE_ARGS = join(fixture.root, 'service-args');
  fixture.env.TEST_LISTENER_PID = String(process.pid);
  fixture.mock({
    systemctl: 'case "$2" in show) cut -d: -f3 "/proc/$TEST_LISTENER_PID/cgroup";; esac',
    pnpm: 'printf "12.14.0\n"',
    'systemd-run': 'case "$*" in *--wait*) ;; *) printf "%s\n" "$@" > "$TEST_SERVICE_ARGS";; esac',
    ss: 'case "$*" in *"( sport"*) ;; *) echo "pid=$TEST_LISTENER_PID";; esac',
    sudo: 'case "$*" in *"status --json") echo "{}";; esac',
    curl: 'echo packager-status:running',
  });

  for (const [mode, publicOrigin] of [['home', 'https://viewer.test:10004'], ['app', ''], ['both', '']]) {
    const pairs = publicOrigin ? [`HAPPIER_PUBLIC_SERVER_URL=${publicOrigin}`, 'HAPPIER_FEATURE_EXAMPLE=1'] : [];
    const result = fixture.start(mode, mode, ...pairs);
    assert.equal(result.status, 0, result.stderr);
    assert.equal(existsSync(join(fixture.env.XDG_CONFIG_HOME, 'systemd/user/happier-qa.slice')), false,
      'seat startup must leave slice policy to the worker administrator');
    const [ingress, , , pairedAppIngress] = result.stdout.split('\n');
    assert.equal(ingress, 'https://worker.test:9480');
    const serviceArgs = readFileSync(fixture.env.TEST_SERVICE_ARGS, 'utf8').trimEnd().split('\n');
    assert.equal(serviceArgs.some(arg => /Memory(?:High|Max)=/.test(arg)), false);
    const envPairs = JSON.parse(readFileSync(fixture.env.TEST_STACK_ENV_ARGS, 'utf8'));
    const expectedHomeOrigin = mode === 'app' ? [] : [publicOrigin || ingress];
    assert.deepEqual(serviceArgs.filter(arg => arg.startsWith('--server-public-url=')),
      expectedHomeOrigin.map(origin => `--server-public-url=${origin}`));
    assert.deepEqual(envPairs.filter(pair => pair.startsWith('HAPPIER_PUBLIC_SERVER_URL=')),
      expectedHomeOrigin.map(origin => `HAPPIER_PUBLIC_SERVER_URL=${origin}`));
    if (publicOrigin) assert.ok(envPairs.includes('HAPPIER_FEATURE_EXAMPLE=1'));
    const expectedAppOrigin = mode === 'both' ? [pairedAppIngress] : mode === 'app' ? [ingress] : [];
    if (mode === 'both') assert.equal(pairedAppIngress, 'https://worker.test:9481');
    assert.deepEqual(envPairs.filter(pair => pair.startsWith('EXPO_PACKAGER_PROXY_URL=')),
      expectedAppOrigin.map(origin => `EXPO_PACKAGER_PROXY_URL=${origin}`),
      `${mode} must give Expo the published App ingress`);
  }
});

test('one command starts a paired bed at the revision acquired by the worker and finds it by lane and label', t => {
  const root = mkdtempSync(join(tmpdir(), 'app-seat-bed-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const realGit = (...args) => execFileSync('git', ['-C', root, ...args], { encoding: 'utf8' }).trim();
  realGit('init', '--quiet');
  realGit('config', 'user.name', 'Seat test');
  realGit('config', 'user.email', 'seat@example.invalid');
  writeFileSync(join(root, 'pnpm-workspace.yaml'), 'packages: []\n');
  realGit('add', 'pnpm-workspace.yaml');
  realGit('commit', '--quiet', '-m', 'Generated cut');
  const generated = realGit('rev-parse', 'HEAD');
  realGit('update-ref', 'refs/p03/generated-current', generated);
  realGit('commit', '--quiet', '--allow-empty', '-m', 'Unrendered origin');
  realGit('update-ref', 'refs/remotes/origin/v0.3', 'HEAD');
  const bin = join(root, 'bin');
  mkdirSync(bin);
  const commands = {
    git: [
      'case "$1" in',
      '  ls-remote|bundle|merge-base|init|update-ref) exit 99;;',
      '  *) exec "$TEST_GIT" "$@";;',
      'esac',
    ],
    ssh: [
      'for arg; do case "$arg" in nl1|nl3|nl4) host=$arg;; -n) no_stdin=yes;; esac; last=$arg; done',
      'case "$last" in *" app-seat \'list\' "*) if [ "${no_stdin:-no}" != yes ]; then cat >/dev/null; fi;; esac',
      'case "$last" in',
      '  *"/proc/meminfo"*) case "$host" in nl1) m=130000000;; *) m=80000000;; esac; printf "linux\\n%s\\n%s.test\\n%s-worker.test\\n.2\\n" "$m" "$host" "$host";;',
      '  *"node --input-type=module -e "*"\'demo\' \'current\' "*" \'current\'"*)',
      '    [ "$host" = nl1 ] || exit 86',
      `    bash -c '
        node() {
          printf "HSTACK_SEAT_GENERATED_CUT\\n"
          read -r picked && [ "$picked" = "$TEST_EXPECTED_CUT" ] || exit 89
          if [ "$picked" = current ]; then picked=$TEST_REVISION; fi
          printf "%s\\n" https://nl1.test:9480 19480 none https://nl1.test:9481 19481 "SOURCE $picked"
        }
        eval "$1"
      ' app-seat-ssh "$last";;`,
      '  "node --input-type=module -e "*"\'viewer\' \'current\' "*"\'HAPPIER_PUBLIC_SERVER_URL=https://viewer.test:10004\'"*)',
      '    cat "$TEST_REPLACEMENT_LAUNCHER" > "$TEST_ACTIVE_LAUNCHER" || exit 89',
      '    printf "HSTACK_SEAT_GENERATED_CUT\\n"',
      '    read -r picked && [ "$picked" = current ] || exit 89',
      '    printf "%s\\n" https://nl1.test:9480 19480 none "SOURCE $TEST_REVISION";;',
      '  "node --input-type=module -e "*"\'named\' \'home-cut\' "*)',
      '    cp "$TEST_NEXT_HOME_RELOAD" "$TEST_HOME_RELOAD"',
      '    printf "HSTACK_SEAT_HOME_CUT\\n"',
      '    read -r picked && [ "$picked" = "$TEST_NEXT_REVISION" ] || exit 87',
      '    printf "%s\\n" https://nl1.test:9481 19481 none "SOURCE $picked";;',
      '  *" app-seat \'list\' "*) if [ "$host" = nl1 ]; then printf "demo\\tboth\\tactive\\t7s\\thttps://nl1.test:9480\\thttps://nl1.test:9481\\n"; fi;;',
      '  *" app-seat \'stop\' \'/worker/nl1\' \'lane-a\' \'demo\'") echo "Stopped demo";;',
      '  *) exit 84;;',
      'esac',
    ],
    curl: [
      'for arg; do case "$arg" in https://nl1.test:9480/health|https://nl1.test:9481/) echo "$arg" >> "$TEST_PROBES"; exit 0;; esac; done',
      'exit 85',
    ],
  };
  for (const [command, lines] of Object.entries(commands)) {
    writeFileSync(join(bin, command), '#!/bin/sh\n' + lines.join('\n') + '\n', { mode: 0o755 });
  }
  const config = join(root, 'dev-targets.json');
  writeFileSync(config, JSON.stringify({ version: 3, targets: ['nl1', 'nl3', 'nl4'].map(name => ({
    name, platform: 'posix', ssh: name, repoDir: '/mirror', cliHomeDir: '/worker/' + name,
  })) }));
  const revision = '1234567890'.repeat(4);
  const nextRevision = 'abcdef0123'.repeat(4);
  const homeSource = join(root, 'stacks', 'home-x', 'source-runtime');
  mkdirSync(homeSource, { recursive: true });
  const homeReload = join(homeSource, 'reload.json');
  const nextHomeReload = join(root, 'next-reload.json');
  writeFileSync(homeReload, JSON.stringify({ status: 'ready', sourceCaptures: { server: { revision } } }));
  writeFileSync(nextHomeReload, JSON.stringify({ status: 'ready', sourceCaptures: { server: { revision: nextRevision } } }));
  const probes = join(root, 'probes');
  const env = {
    ...process.env, PATH: bin + ':' + process.env.PATH, HAPPIER_EXEC_CONFIG_PATH: config,
    HAPPIER_STACK_REPO_DIR: root, HAPPIER_STACK_STORAGE_DIR: join(root, 'stacks'),
    TEST_HOME_RELOAD: homeReload, TEST_NEXT_REVISION: nextRevision,
    TEST_NEXT_HOME_RELOAD: nextHomeReload,
    TEST_REVISION: revision, TEST_EXPECTED_CUT: generated, TEST_PROBES: probes, TEST_GIT: execFileSync('which', ['git'], { encoding: 'utf8' }).trim(),
  };
  const flow = (...args) => spawnSync('bash', [launcher, ...args, '--owner=lane-a'], { cwd: root, env, encoding: 'utf8' });
  const start = flow('start', 'demo');
  assert.equal(start.status, 0, start.stderr || start.stdout);
  assert.match(start.stdout, /HOME https:\/\/nl1\.test:9480/);
  assert.match(start.stdout, /APP https:\/\/nl1\.test:9481/);
  assert.deepEqual(start.stdout.split('\n').filter(line => line.includes(generated)), [`SOURCE ${generated} overlay=none`]);
  assert.equal(execFileSync('cat', [probes], { encoding: 'utf8' }), 'https://nl1.test:9480/health\nhttps://nl1.test:9481/\n');
  realGit('update-ref', '-d', 'refs/p03/generated-current');
  env.TEST_EXPECTED_CUT = 'current';
  const reoffer = flow('start', '--target=nl1', 'demo');
  assert.equal(reoffer.status, 0, reoffer.stderr || reoffer.stdout);
  assert.match(reoffer.stderr, /generated-current.*absent/u);
  assert.ok(reoffer.stdout.includes(`SOURCE ${revision} overlay=none`));
  // The remote launch returns only after the open controller script was edited.
  // Rewriting the scratch file preserves its inode, unlike an atomic rename.
  const activeLauncher = join(root, 'app-seat.sh');
  const replacementLauncher = join(root, 'replacement.sh');
  const launcherSource = readFileSync(launcher);
  writeFileSync(activeLauncher, launcherSource);
  writeFileSync(replacementLauncher, '#!/usr/bin/env bash\n' + '\n'.repeat(launcherSource.length) + 'exit 127\n');
  for (const name of ['app-seat-placement.mjs', 'app-seat-admission.mjs', 'app-seat-worker.sh', 'app-seat-home-cut.mjs']) {
    symlinkSync(join(dirname(launcher), name), join(root, name));
  }
  const viewer = spawnSync('bash', [
    activeLauncher, 'start', '--only=home', '--home-env=HAPPIER_PUBLIC_SERVER_URL=https://viewer.test:10004',
    '--owner=lane-a', 'viewer',
  ], {
    cwd: root, encoding: 'utf8',
    env: { ...env, TEST_ACTIVE_LAUNCHER: activeLauncher, TEST_REPLACEMENT_LAUNCHER: replacementLauncher },
  });
  assert.equal(viewer.status, 0, viewer.stderr || viewer.stdout);
  assert.match(viewer.stdout, /HOME https:\/\/nl1\.test:9480/);
  assert.match(viewer.stdout, new RegExp(`^SOURCE ${revision} overlay=none$`, 'm'));
  const named = flow('start', '--only=app', '--home=https://nl1.test:9480', '--home-stack=home-x', 'named');
  assert.equal(named.status, 0, named.stderr || named.stdout);
  assert.deepEqual(named.stdout.split('\n').filter(line => line.includes(nextRevision)), [`SOURCE ${nextRevision} overlay=none`]);
  const savedConfig = JSON.parse(readFileSync(config, 'utf8'));
  writeFileSync(config, JSON.stringify({ ...savedConfig, commandExecution: { mode: 'local' } }));
  const list = flow('list');
  assert.equal(list.status, 0, list.stderr);
  assert.match(list.stdout, /nl1\s+demo\s+both\s+active\s+7s\s+https:\/\/nl1\.test:9480\s+https:\/\/nl1\.test:9481/);
  const stop = flow('stop', 'demo');
  assert.equal(stop.status, 0, stop.stderr);
  assert.match(stop.stdout, /nl1\s+Stopped demo/);
});
