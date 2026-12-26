// Runs the real launcher with real Git, rsync and pnpm. `ssh` leads to a second home directory on this host.
import assert from 'node:assert/strict';
import { execFileSync, spawn, spawnSync } from 'node:child_process';
import { once } from 'node:events';
import { chmodSync, closeSync, existsSync, mkdirSync, mkdtempSync, openSync, readFileSync, readdirSync, rmSync, statSync, symlinkSync, truncateSync, writeFileSync } from 'node:fs';
import { freemem, tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

const launcher = fileURLToPath(new URL('../bin/hstack-exec', import.meta.url));
const awk = execFileSync('sh', ['-c', 'command -v awk'], { encoding: 'utf8' }).trim();
const skip = process.platform !== 'linux' ? 'uses flock and /proc'
  : freemem() < 22 * 2 ** 30 && 'a worker starts a run only with 20 GB of free memory';

function checkout(t) {
  const base = mkdtempSync(join(tmpdir(), 'hx-'));
  t.after(() => rmSync(base, { recursive: true, force: true }));
  const repo = join(base, 'repo');
  const worker = join(base, 'worker');
  mkdirSync(worker);
  const write = (path, text, mode) => {
    mkdirSync(dirname(join(repo, path)), { recursive: true });
    writeFileSync(join(repo, path), text, { mode });
  };
  write('package.json', '{"name":"root","private":true}');
  write('pnpm-workspace.yaml', 'packages: [packages/*]\nnodeLinker: hoisted\n');
  write('packages/a/package.json', '{"name":"@happier-dev/a","version":"1.0.0","main":"src/index.js"}');
  write('packages/a/src/index.js', 'module.exports = "committed";\n');
  write('packages/c/package.json', '{"name":"plain-name","version":"1.0.0","main":"src/index.js"}');
  write('packages/c/src/index.js', 'module.exports = "linked";\n');
  write('packages/b/package.json', JSON.stringify({ name: '@happier-dev/b', version: '1.0.0',
    dependencies: { '@happier-dev/a': 'workspace:*', 'plain-name': 'workspace:*' }, scripts: { greet: 'node -p "process.argv.slice(1).join()"' } }));
  write('gone.txt', 'here');
  write('.gitignore', 'node_modules\n');
  mkdirSync(join(repo, 'apps/stack/bin'), { recursive: true });
  symlinkSync(launcher, join(repo, 'apps/stack/bin/hstack-exec'));
  execFileSync('pnpm', ['install', '--offline'], { cwd: repo, stdio: 'ignore' });
  execFileSync('git', ['init', '-q'], { cwd: repo });
  execFileSync('git', ['add', '.'], { cwd: repo });
  writeFileSync(join(base, 'workers.json'), JSON.stringify({ commandExecution: { targets: ['w'] },
    targets: [{ name: 'resting', ssh: 'resting', places: 1 }, { name: 'w', ssh: 'w', places: 1 }] }));
  execFileSync('git', ['config', 'happier.workerConfig', join(base, 'workers.json')], { cwd: repo });
  mkdirSync(join(base, 'bin'));
  writeFileSync(join(base, 'bin/ssh'), `#!/bin/bash
printf '%s\\n' "$*" >>${join(base, 'ssh-args')}
while [ $# -gt 0 ]; do case "$1" in -F|-o|-l) shift 2 ;; -*) shift ;; *) break ;; esac; done
echo "$1" >>${join(base, 'asked')}
shift; export HOME="${worker}" PATH="${join(base, 'worker-bin')}:$PATH"; cd; bash -c "$*"; status=$?
[ ! -e lost ] || exit 255
exit $status
`);
  chmodSync(join(base, 'bin/ssh'), 0o755);
  // What a launcher reads as free memory. The host of the tests can be short of it, and every run would wait then.
  writeFileSync(join(base, 'bin/awk'), `#!/bin/bash
case "$*" in *MemAvailable*|*memory.max*) echo 64 ;; *) exec ${awk} "$@" ;; esac
`, { mode: 0o755 });
  mkdirSync(join(base, 'worker-bin'));
  writeFileSync(join(base, 'worker-bin/hostname'), '#!/bin/sh\necho worker\n', { mode: 0o755 });
  const { CI, HSTACK_RUNNING, HAPPIER_DEV_TARGET_EXECUTION, ...env } = process.env;
  env.PATH = `${join(base, 'bin')}:${env.PATH}`;
  const args = [join(repo, 'apps/stack/bin/hstack-exec')];
  return {
    base, repo, worker, write, env, launcher: args[0],
    // A run that never starts fails its test instead of holding up all of them.
    run: (...options) => spawnSync(args[0], options, { cwd: repo, env, encoding: 'utf8', timeout: 120_000 }),
    start: (...options) => spawn(args[0], options, { cwd: repo, env, stdio: ['ignore', 'pipe', 'inherit'] }),
  };
}

/** A lane: a linked checkout that holds only package b and an edited package a, without node_modules. */
function lane({ repo, base }) {
  const path = join(base, 'lane');
  const git = (...args) => execFileSync('git', args, { cwd: path, stdio: 'ignore' });
  execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@localhost', 'commit', '-qm', 'all'], { cwd: repo });
  execFileSync('git', ['worktree', 'add', '-q', '--no-checkout', '--detach', path], { cwd: repo });
  git('sparse-checkout', 'set', '--no-cone', 'package.json', 'pnpm-*.yaml', '.gitignore', 'packages/*/package.json', 'packages/a', 'packages/b');
  git('checkout', '-q');
  writeFileSync(join(path, 'packages/a/src/index.js'), 'module.exports = "edited in the lane";\n');
  return path;
}

const alive = marker => spawnSync('pgrep', ['-f', `^sleep ${marker}$`]).status === 0;
async function gone(marker) {
  for (let i = 0; i < 100 && alive(marker); i++) await sleep(200);
  assert.equal(alive(marker), false);
}

test('runs the command here, in its folder, with its variables and exit code', t => {
  const { run, repo } = checkout(t);
  const plain = run('--cwd=packages/a', '--env=WORD=a b', '--', 'sh', '-c', 'echo "$WORD" "$PWD"; exit 7');
  assert.equal(plain.stdout, `a b ${join(repo, 'packages/a')}\n`);
  assert.equal(plain.status, 7);
  assert.equal(run('--cwd=packages/b', '--script=greet', 'x', 'y').stdout.trim(), 'x,y');
  assert.equal(run('--').status, 64);
});

test('unknown launcher options report the replacement command syntax in one line', () => {
  const result = spawnSync(launcher, ['--class=retired'], { encoding: 'utf8' });
  assert.equal(result.status, 64);
  assert.equal(result.stdout, '');
  const lines = result.stderr.trim().split('\n');
  assert.equal(lines.length, 1, result.stderr);
  assert.match(lines[0], /unknown option --class=retired/);
  assert.match(lines[0], /--target=NAME.*--large.*--base=COMMIT.*after --/);
});

test('with --repo a command keeps its folder inside that checkout, and starts at its top from elsewhere', t => {
  const { base, repo, env, launcher: path } = checkout(t);
  const folder = (cwd, ...options) => spawnSync(path, [`--repo=${repo}`, ...options, '--', 'pwd', '-P'], { cwd, env, encoding: 'utf8' }).stdout.trim();
  const other = join(repo, 'packages/b/other');
  execFileSync('git', ['init', '-q', other]);
  assert.deepEqual([folder(join(repo, 'packages/b')), folder(join(repo, 'packages/b'), '--cwd=packages/a'), folder(base), folder(other)],
    [join(repo, 'packages/b'), join(repo, 'packages/a'), repo, repo]);
});

test('a run that waited for its turn ends with everything it started when its caller is killed', { skip }, async t => {
  const { run, start, repo } = checkout(t);
  execFileSync('git', ['config', 'happier.directTests', 'true'], { cwd: repo });
  execFileSync('git', ['config', 'happier.directTestFreeMemory', '0'], { cwd: repo });
  assert.equal(run('--', 'sh', '-c', 'exit 5').status, 5);
  const marker = 100_000 + process.pid;
  const child = start('--', 'sh', '-c', `echo started; setsid sleep ${marker} & sleep ${marker}`);
  await new Promise(resolve => child.stdout.once('data', resolve));
  child.kill('SIGKILL');
  await gone(marker);
});

test('a run leaves no temporary folder when its whole process group is killed, at its end or on the way', { skip }, async t => {
  const { base, repo, env, launcher: path } = checkout(t);
  execFileSync('git', ['config', 'happier.directTests', 'true'], { cwd: repo });
  execFileSync('git', ['config', 'happier.directTestFreeMemory', '0'], { cwd: repo });
  const own = join(base, 'tmp');
  mkdirSync(own);
  const start = (...options) => spawn(path, options, { cwd: repo, env: { ...env, TMPDIR: own }, stdio: ['ignore', 'pipe', 'inherit'], detached: true });
  const killGroup = child => { try { process.kill(-child.pid, 'SIGKILL'); } catch (error) { assert.equal(error.code, 'ESRCH'); } };
  const removed = async folder => { for (let i = 0; i < 100 && existsSync(folder); i++) await sleep(100); return !existsSync(folder); };
  // An agent's shell kills what is left of the group as soon as the command has ended.
  for (const [when, last] of [['exit', ''], ['stdout', '; sleep 300']]) {
    const child = start('--local', '--', 'sh', '-c', `echo "$TMPDIR"; touch "$TMPDIR/left"${last}`, '--test');
    const ended = once(child, 'exit');
    const [folder] = await once(child.stdout, 'data');
    if (when === 'exit') await ended;
    killGroup(child);
    assert.match(String(folder), /hs\./);
    assert.equal(await removed(String(folder).trim()), true, when);
  }
  writeFileSync(join(base, 'bin/ssh'), '#!/bin/sh\nexec sleep 300\n');
  const sending = start('--target=w', '--', 'true');
  while (!readdirSync(own).length) await sleep(50, null, { signal: t.signal });
  const [folder] = readdirSync(own);
  await sleep(500);
  killGroup(sending);
  assert.equal(await removed(join(own, folder)), true, 'sending');
});

test('a Stack test run keeps the temporary folder that its runner protects', { skip }, t => {
  const { run, repo, base, env } = checkout(t);
  execFileSync('git', ['config', 'happier.directTests', 'true'], { cwd: repo });
  Object.assign(env, { HAPPIER_STACK_TEST_ISOLATED_ROOT: base, TMPDIR: base });
  assert.equal(run('--', 'sh', '-c', 'echo "$TMPDIR"', '--test').stdout.trim(), base);
});

test('a run ends the programs left in its folders, also those in a scope of their own, and no others', { skip }, async t => {
  const { run, base, repo } = checkout(t);
  const leave = (name, folder, ignore = '') => `(mkdir -p "${folder}" && cd "${folder}" && $own sh -c '${ignore} echo $$ >${base}/${name}; exec sleep 300' &) >/dev/null 2>&1 </dev/null; while [ ! -s ${base}/${name} ]; do sleep 0.1; done; `;
  const own = 'if systemctl --user show-environment >/dev/null 2>&1; then own="systemd-run --user --scope --quiet --collect --expand-environment=no"; else own=setsid; fi; ';
  const pid = name => Number(readFileSync(join(base, name), 'utf8'));
  const alive = name => { try { process.kill(pid(name), 0); return true; } catch { return false; } };
  const ended = async names => { for (let i = 0; i < 100 && names.some(alive); i++) await sleep(100); return names.filter(alive); };
  t.after(() => { for (const name of ['deaf', 'plain', 'next', 'temporary', 'checkout']) if (existsSync(join(base, name)) && alive(name)) process.kill(pid(name), 'SIGKILL'); });
  const there = run('--target=w', '--', 'sh', '-c', own + leave('deaf', '$PWD', 'trap "" TERM;') + leave('plain', '$PWD/packages')
    + leave('next', '${PWD}0') + 'echo done');
  assert.equal(there.stdout, 'done\n', there.stderr);
  assert.deepEqual(await ended(['deaf', 'plain']), []);
  assert.equal(alive('next'), true, 'small-10 is not small-1');
  execFileSync('git', ['config', 'happier.directTests', 'true'], { cwd: repo });
  execFileSync('git', ['config', 'happier.directTestFreeMemory', '0'], { cwd: repo });
  // A test gets a temporary folder of its own.
  const here = run('--', 'sh', '-c', own + leave('temporary', '$TMPDIR/home') + leave('checkout', '$PWD/packages') + 'echo done', '--test');
  assert.equal(here.stdout, 'done\n', here.stderr);
  assert.deepEqual(await ended(['temporary']), []);
  assert.equal(alive('checkout'), true);
});

test('a worker gets the files as they are now and keeps nothing of the run', { skip }, async t => {
  const { run, start, write, repo, worker } = checkout(t);
  const show = ['--cwd=packages/b', '--target=w', '--', 'sh', '-c',
    'node -p "require(\'@happier-dev/a\')"; node -p "require(\'plain-name\')"; ls ../../gone.txt; git ls-files ../a | wc -l; echo changed > ../a/package.json; exit 3'];
  const first = run(...show);
  assert.equal(first.status, 3, first.stderr);
  assert.deepEqual(first.stdout.split('\n'), ['committed', 'linked', '../../gone.txt', '2', '']);
  write('packages/a/src/index.js', 'module.exports = require("./new");\n');
  write('packages/a/src/new.js', 'module.exports = "edited";\n');
  // Left by a command with a mistake in it. No program may take such a name for an option.
  for (const name of ['--help', '-.rej']) write(name, '');
  rmSync(join(repo, 'gone.txt'));
  const second = run(...show);
  assert.deepEqual(second.stdout.split('\n'), ['edited', 'linked', '3', ''], second.stderr);
  assert.doesNotMatch(second.stderr, /installing dependencies|unrecognized option/);
  for (const name of ['--help', '-.rej']) rmSync(join(repo, name));

  // Tests leave folders behind that nobody may write to.
  const locked = run('--target=w', '--', 'sh', '-c', 'ls node_modules/.installed/node_modules >/dev/null || exit 9; mkdir -p left/locked; ln packages/a/src/index.js left/locked/; chmod 555 left/locked packages/a');
  assert.equal(locked.status, 0, locked.stderr);

  const marker = 200_000 + process.pid;
  const child = start('--target=w', '--', 'sh', '-c', `echo started; sleep ${marker}`);
  await new Promise(resolve => child.stdout.once('data', resolve));
  child.kill('SIGKILL');
  await gone(marker);
  const runs = join(worker, '.happier-stack/run/runs');
  for (let i = 0; i < 50 && readdirSync(runs).length; i++) await sleep(200);
  assert.deepEqual(readdirSync(runs), []);
  const [mirror] = readdirSync(join(worker, '.happier-stack/run/mirrors'));
  const copy = join(worker, '.happier-stack/run/mirrors', mirror, 'src');
  assert.equal(existsSync(join(copy, 'gone.txt')), false);
  assert.equal(existsSync(join(copy, '--help')), false);
  assert.equal(readFileSync(join(copy, 'packages/a/src/index.js'), 'utf8'), 'module.exports = require("./new");\n');
  assert.equal(statSync(join(copy, 'packages/a/src/index.js')).mode, statSync(join(repo, 'packages/a/src/index.js')).mode);
  assert.match(readFileSync(join(copy, 'packages/a/package.json'), 'utf8'), /1\.0\.0/);
});

test('the bytes that arrive on a worker are those of the last edit', { skip }, t => {
  const { run, write, repo } = checkout(t);
  const at = (path, time) => execFileSync('touch', ['-h', '-d', `@${time}`, join(repo, path)]);
  const link = target => { rmSync(join(repo, 'link'), { force: true }); symlinkSync(target, join(repo, 'link')); at('link', '1700000000.5'); };
  write('same-second.txt', 'one'); at('same-second.txt', '1700000000.1');
  write('set-back.txt', 'one'); at('set-back.txt', '1700000000.5');
  write('older.txt', 'one');
  write('one.txt', '1'); write('two.txt', '2'); link('one.txt');
  const seen = () => {
    const result = run('--target=w', '--', 'sh', '-c',
      'for f in same-second.txt set-back.txt older.txt gone.txt; do echo "$f $(cat $f 2>/dev/null || echo missing)"; done; echo "link $(readlink link) $(cat link)"');
    assert.equal(result.status, 0, result.stderr);
    return result.stdout.trim().split('\n');
  };
  assert.deepEqual(seen(), ['same-second.txt one', 'set-back.txt one', 'older.txt one', 'gone.txt here', 'link one.txt 1']);

  write('same-second.txt', 'two'); at('same-second.txt', '1700000000.9');
  write('set-back.txt', 'two'); at('set-back.txt', '1700000000.5');
  write('older.txt', 'two'); at('older.txt', '1600000000');
  rmSync(join(repo, 'gone.txt')); link('two.txt');
  assert.deepEqual(seen(), ['same-second.txt two', 'set-back.txt two', 'older.txt two', 'gone.txt missing', 'link two.txt 2']);
});

test('a run stops when the folder of an earlier one cannot be removed', { skip: skip || (process.getuid() === 0 && 'root may remove everything') }, t => {
  const { run, worker } = checkout(t);
  const runs = join(worker, '.happier-stack/run/runs');
  mkdirSync(join(runs, 'large-1/old'), { recursive: true });
  chmodSync(runs, 0o555);
  const result = run('--target=w', '--', 'echo', 'started');
  chmodSync(runs, 0o755);
  assert.equal(result.status, 75, result.stderr);
  assert.equal(result.stdout, '');
  assert.match(result.stderr, /could not remove \S+\/runs\/large-1 on /);
});

test('a lost connection is not reported as the result of the command', { skip }, t => {
  const { run, base } = checkout(t);
  const completed = run('--target=w', '--', 'printf', 'completed');
  assert.equal(completed.stdout, 'completed', completed.stderr);
  const sessions = readFileSync(join(base, 'ssh-args'), 'utf8').split('\n')
    .filter(args => args.includes('ServerAliveCountMax='));
  assert.ok(sessions.length > 0);
  for (const args of sessions) {
    assert.match(args, /-o ControlPath=none /);
    assert.match(args, /-o ServerAliveInterval=[1-9]\d* -o ServerAliveCountMax=[1-9]\d* /);
  }
  assert.notEqual(run('--target=w', '--', 'sh', '-c', 'exit 255').status, 75);
  const result = run('--target=w', '--', 'sh', '-c', 'touch "$HOME/lost"');
  assert.equal(result.status, 75, result.stderr);
  assert.match(result.stderr, /lost the connection to w/);
});

test('a script goes to a worker from a checkout whose runs wait for memory, and stays here with --local', { skip }, t => {
  const { run, repo, base } = checkout(t);
  execFileSync('git', ['config', 'happier.directTests', 'true'], { cwd: repo });
  execFileSync('git', ['config', 'happier.directTestFreeMemory', '0'], { cwd: repo });
  const there = run('--cwd=packages/b', '--script=greet', 'x');
  assert.equal(there.stdout.trim(), 'x', there.stderr);
  assert.match(there.stderr, /running on w/);
  // Only the workers listed for it take part in the automatic choice.
  assert.doesNotMatch(readFileSync(join(base, 'asked'), 'utf8'), /resting/);
  const here = run('--cwd=packages/b', '--local', '--local-reason=measures this host', '--script=greet', 'x');
  assert.equal(here.stdout.trim(), 'x', here.stderr);
  assert.doesNotMatch(here.stderr, /running on/);
});

test('a checkout without packages of its own runs with those of the main one, and with its own sources', t => {
  const fixture = checkout(t);
  const { run, repo } = fixture;
  const path = lane(fixture);
  const show = (...options) => {
    const result = run(`--repo=${path}`, '--cwd=packages/b', ...options, '--', 'node', '-p',
      '[require("@happier-dev/a"), require("plain-name"), (() => { try { return require("later"); } catch { return "missing"; } })()].join()');
    assert.equal(result.status, 0, result.stderr);
    return result.stdout.trim();
  };
  mkdirSync(join(repo, 'packages/a/node_modules'), { recursive: true });
  assert.equal(show(), 'edited in the lane,linked,missing');
  assert.deepEqual(readdirSync(join(path, 'packages/a/node_modules')), [], 'nothing is linked from an empty folder');
  assert.equal(execFileSync('git', ['status', '--short'], { cwd: path, encoding: 'utf8' }), ' M packages/a/src/index.js\n');
  // An installation in the main checkout.
  mkdirSync(join(repo, 'node_modules/later'));
  writeFileSync(join(repo, 'node_modules/later/index.js'), 'module.exports = "installed";\n');
  execFileSync('touch', ['-d', '+2 seconds', join(repo, 'node_modules/.modules.yaml')]);
  assert.equal(show(), 'edited in the lane,linked,installed');
  // The lane adds a package to its files.
  execFileSync('git', ['sparse-checkout', 'add', 'packages/c'], { cwd: path });
  writeFileSync(join(path, 'packages/c/src/index.js'), 'module.exports = "c of the lane";\n');
  assert.equal(show(), 'edited in the lane,c of the lane,installed');
});

test('a worker gets the files that a partial checkout leaves out, from its commit', { skip }, t => {
  const fixture = checkout(t);
  const path = lane(fixture);
  fixture.write('packages/c/src/index.js', 'module.exports = "edited in the main checkout";\n');
  const show = () => fixture.run(`--repo=${path}`, '--target=w', '--cwd=packages/b', '--', 'sh', '-c',
    'node -p "require(\'@happier-dev/a\') + require(\'plain-name\')"; cat ../../gone.txt');
  const first = show();
  assert.equal(first.stdout, 'edited in the lanelinked\nhere', first.stderr);
  writeFileSync(join(path, 'packages/a/src/index.js'), 'module.exports = "edited again";\n');
  // The main checkout uses the same copy on the worker in between.
  const main = fixture.run('--target=w', '--cwd=packages/b', '--', 'node', '-p', 'require("@happier-dev/a") + require("plain-name")');
  assert.equal(main.stdout, 'committededited in the main checkout\n', main.stderr);
  const second = show();
  assert.equal(second.stdout, 'edited againlinked\nhere', second.stderr);
});

/** A second repository, as another version of this one has it: without settings of its own. */
function otherRepository({ repo, base }) {
  const path = join(base, 'other');
  execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@localhost', 'commit', '-qm', 'all'], { cwd: repo });
  execFileSync('git', ['clone', '-q', repo, path]);
  return path;
}

test('a checkout installed with yarn is not sent to a worker', t => {
  const fixture = checkout(t);
  const other = otherRepository(fixture);
  rmSync(join(other, 'pnpm-lock.yaml'));
  writeFileSync(join(other, 'yarn.lock'), '');
  for (const option of ['--worker', '--target=w', '--base=HEAD']) {
    const result = fixture.run(`--repo=${other}`, option, '--', 'echo', 'started');
    assert.deepEqual([result.status, result.stdout], [64, '']);
    assert.equal(result.stderr, '[hstack-exec] 0.2 runs only on this computer, large groups on GitHub; leave out --worker, --target and --base\n');
  }
  assert.equal(existsSync(join(fixture.base, 'asked')), false, 'no worker was asked');
  assert.equal(existsSync(join(other, '.git/direct-tests')), false);
  assert.equal(fixture.run(`--repo=${other}`, '--', 'echo', 'started').stdout, 'started\n');
});

test('a run in a checkout without settings has the memory limit of the checkout its launcher is in', { skip }, t => {
  const fixture = checkout(t);
  const other = otherRepository(fixture);
  execFileSync('git', ['config', 'happier.directTests', 'true'], { cwd: fixture.repo });
  const result = fixture.run(`--repo=${other}`, '--', 'sh', '-c', 'cat "/sys/fs/cgroup$(sed -n "s/^0:://p" /proc/self/cgroup)/memory.max"');
  assert.equal(result.stdout.trim(), String(8 * 2 ** 30), result.stderr);
});

test('an edit made and taken back while files are copied does not stay on the worker', { skip }, t => {
  const { run, write, base, repo } = checkout(t);
  const rsync = execFileSync('sh', ['-c', 'command -v rsync'], { encoding: 'utf8' }).trim();
  writeFileSync(join(base, 'bin/rsync'),
    `#!/bin/sh\n[ ! -e ${base}/edit ] || { rm ${base}/edit; echo halfway >gone.txt; }\nexec ${rsync} "$@"\n`, { mode: 0o755 });
  writeFileSync(join(base, 'edit'), '');
  const show = () => run('--target=w', '--', 'cat', 'gone.txt').stdout;
  assert.equal(show(), 'halfway\n');
  write('gone.txt', 'here');
  execFileSync('git', ['status', '--short'], { cwd: repo });
  assert.equal(show(), 'here');
});

test('a command for a phone runs on the named host without a copy of the files', t => {
  const { run, worker, base, repo } = checkout(t);
  writeFileSync(join(base, 'worker-bin/adb'), '#!/bin/sh\nprintf "<%s>" "$@"; exit 4\n', { mode: 0o755 });
  writeFileSync(join(base, 'others.json'), JSON.stringify({ targets: [{ name: 'mac-host', ssh: 'mac' }] }));
  const result = run(`--workers=${join(base, 'others.json')}`, '--target=mac-host', '--', 'adb', 'shell', 'a b', '$HOME');
  assert.equal(result.stdout, '<shell><a b><$HOME>', result.stderr);
  assert.equal(result.status, 4);
  assert.equal(existsSync(join(worker, '.happier-stack')), false);
  const unknown = run('--target=elsewhere', '--', 'true');
  assert.equal(unknown.status, 1);
  assert.match(unknown.stderr, /no worker is called elsewhere/);
  execFileSync('git', ['config', 'happier.workerConfig', join(base, 'none.json')], { cwd: repo });
  writeFileSync(join(base, 'none.json'), '{"commandExecution":{"targets":[]},"targets":[]}');
  assert.equal(run('--worker', '--', 'true').status, 1);
});

test('a worker runs a patch on a commit, without the open edits of the checkout and without a checkout of its own', { skip }, t => {
  const { run, write, repo, base } = checkout(t);
  const git = (...args) => execFileSync('git', args, { cwd: repo, encoding: 'utf8' });
  git('-c', 'user.name=t', '-c', 'user.email=t@localhost', 'commit', '-qm', 'all');
  write('packages/a/src/index.js', 'module.exports = "patched";\n');
  write('packages/a/src/new.txt', 'new');
  git('add', '-N', 'packages/a/src/new.txt');
  writeFileSync(join(base, 'try.patch'), git('diff'));
  write('packages/a/src/index.js', 'module.exports = "an open edit";\n');
  write('packages/c/src/index.js', 'module.exports = "another open edit";\n');
  rmSync(join(repo, 'packages/a/src/new.txt'));
  const before = git('status', '--short');
  const show = (...options) => run('--target=w', '--cwd=packages/b', ...options, '--', 'sh', '-c',
    'node -p "require(\'@happier-dev/a\') + require(\'plain-name\')"; ls ../a/src');
  const patched = show('--base=HEAD', `--patch=${join(base, 'try.patch')}`);
  assert.equal(patched.stdout, 'patchedlinked\nindex.js\nnew.txt\n', patched.stderr);
  assert.equal(show('--base=HEAD').stdout, 'committedlinked\nindex.js\n');
  assert.equal(show().stdout, 'an open editanother open edit\nindex.js\n');
  assert.equal(git('status', '--short'), before);
  writeFileSync(join(base, 'old.patch'), readFileSync(join(base, 'try.patch'), 'utf8').replace('committed', 'something else'));
  const refused = show(`--patch=${join(base, 'old.patch')}`);
  assert.equal(refused.status, 1);
  assert.equal(refused.stdout, '');
  assert.match(refused.stderr, /old\.patch does not apply/);
});

test('a run that names its test files does not wait for a large one', { skip }, async t => {
  const { start, run, write, repo } = checkout(t);
  write('a.test.js', 'console.log(process.cwd())');
  // The configuration of this name in the CLI builds every package first, which needs more memory.
  write('apps/cli/file.txt', '');
  const builds = run('--target=w', '--cwd=apps/cli', '--', 'node', '../../a.test.js', '--config', 'vitest.integration.config.ts');
  assert.match(builds.stdout, /\/runs\/large-1\/apps\/cli\n/, builds.stderr);
  const plain = run('--target=w', '--cwd=packages/b', '--', 'node', '../../a.test.js', '--config', 'vitest.integration.config.ts');
  assert.match(plain.stdout, /\/runs\/small-1\//, plain.stderr);
  execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@localhost', 'commit', '-qm', 'all'], { cwd: repo });
  const types = run('--target=w', '--base=HEAD', '--', 'sh', '-c', 'pwd; : typecheck');
  assert.match(types.stdout, /\/runs\/large-1\n/, types.stderr);
  // The types of one package take 2 GB, those of an app many times that.
  for (const [folder, size] of [['packages/b', 'small'], ['apps/cli', 'large']]) {
    const own = run('--target=w', '--base=HEAD', '--', 'sh', '-c', `pwd; : --dir ${folder} typecheck`);
    assert.match(own.stdout, new RegExp(`/runs/${size}-1\n`), own.stderr);
  }
  // The checks of the documentation take less than 3 GB; an open checkout is no reason for a large place.
  for (const command of ['pnpm --dir apps/docs run types:check', 'pnpm --dir apps/docs run check:content', 'pnpm run tsc -p packages/b/tsconfig.json --noEmit']) {
    const docs = run('--target=w', '--', 'sh', '-c', `pwd; : ${command}`);
    assert.match(docs.stdout, /\/runs\/small-\d\n/, docs.stderr);
  }
  const all = run('--target=w', '--', 'sh', '-c', 'pwd; : pnpm run tsc -p packages/tests/tsconfig.json');
  assert.match(all.stdout, /\/runs\/large-\d\n/, all.stderr);
  // A journey starts a Server, a daemon and an Agent.
  const journey = run('--target=w', '--base=HEAD', '--', 'node', '-p', 'process.cwd()', 'suites/a.slow.e2e.test.ts');
  assert.match(journey.stdout, /\/runs\/large-1\n/, journey.stderr);
  const marker = 300_000 + process.pid;
  const large = start('--target=w', '--', 'sh', '-c', `echo started; sleep ${marker}`);
  await new Promise(resolve => large.stdout.once('data', resolve));
  const small = run('--target=w', '--', 'node', 'a.test.js');
  assert.match(small.stdout, /\/runs\/small-1\n/, small.stderr);
  large.kill('SIGKILL');
  await gone(marker);
});

test('a run that lost a process to its memory limit says so instead of failing like a test', { skip }, t => {
  const { run, repo } = checkout(t);
  execFileSync('git', ['config', 'happier.directTests', 'true'], { cwd: repo });
  execFileSync('git', ['config', 'happier.directTestFreeMemory', '0'], { cwd: repo });
  execFileSync('git', ['config', 'happier.directTestMemory', '200M'], { cwd: repo });
  const result = run('--', 'sh', '-c', 'node -e "Buffer.alloc(6e8, 1)"; echo "1 failed"; exit 1');
  assert.equal(result.status, 137, result.stderr);
  assert.match(result.stderr, /OUT OF MEMORY: this run may use 200M .* not a test result\. With --large it may use more\.\n/);
  assert.doesNotMatch(run('--', 'sh', '-c', 'exit 1').stderr, /OUT OF MEMORY/);
  assert.equal(run('--large', '--', 'node', '-e', 'Buffer.alloc(6e8, 1)').status, 0, 'a large run may use more');
});

test('a large run that waits for memory lets the small ones behind it go first', { skip, timeout: 60_000 }, async t => {
  const { repo, base, env, launcher: command } = checkout(t);
  for (const [name, value] of [['directTests', 'true'], ['directTestFreeMemory', '0']]) {
    execFileSync('git', ['config', `happier.${name}`, value], { cwd: repo });
  }
  // This host has 5 GB of free memory: enough for a small run, too little for a large one.
  writeFileSync(join(base, 'free'), '5');
  writeFileSync(join(base, 'bin/awk'), `#!/bin/bash
case "$*" in *MemAvailable*/proc/meminfo) cat ${join(base, 'free')} ;; *) PATH="\${PATH#*:}" exec awk "$@" ;; esac
`, { mode: 0o755 });
  const large = spawn(command, ['--large', '--', 'echo', 'large'], { cwd: repo, env });
  t.after(() => large.kill());
  let said = '', printed = '';
  large.stdout.on('data', data => { printed += data; });
  await new Promise(resolve => large.stderr.on('data', data => { said += data; if (said.includes('waiting for 13 GB')) resolve(); }));
  const small = spawnSync(command, ['--', 'echo', 'small'], { cwd: repo, env, encoding: 'utf8', timeout: 20_000 });
  assert.equal(small.stdout, 'small\n', small.stderr);
  assert.equal(printed, '', 'the large one still waits');
  writeFileSync(join(base, 'free'), '20');
  assert.deepEqual(await once(large, 'close'), [0, null], said);
  assert.equal(printed, 'large\n');
});

test('a worker uses the pnpm set up for it, and one without pnpm says so before anything is copied', {
  skip: skip || (existsSync('/usr/bin/pnpm') && 'this host has a system pnpm'),
}, t => {
  const { base, repo, worker, run } = checkout(t);
  const pnpm = execFileSync('sh', ['-c', 'command -v pnpm'], { encoding: 'utf8' }).trim();
  symlinkSync('../nowhere/pnpm.js', join(base, 'worker-bin/pnpm'));
  writeFileSync(join(base, 'workers.json'), JSON.stringify({ commandExecution: { targets: ['w'] },
    targets: [{ name: 'w', ssh: 'w', places: 1, remotePath: [join(base, 'worker-bin'), dirname(process.execPath)] }] }));
  const missing = run('--target=w', '--', 'node', '-p', '"ran"');
  assert.notEqual(missing.status, 0);
  assert.match(missing.stderr, /worker has no pnpm/);
  assert.doesNotMatch(missing.stderr, /no connection|running on/);
  assert.ok(!existsSync(join(worker, '.happier-stack/run/mirrors')));
  // The folder is one level deeper on some workers.
  for (const [folder, choice] of [['w', '--target=w'], ['w/0.3', '--worker']]) {
    const bin = join(worker, '.happier/dev-targets', folder, 'cache/pnpm-toolchain/bin');
    mkdirSync(bin, { recursive: true });
    writeFileSync(join(bin, 'pnpm'), `#!/bin/sh\nexec '${pnpm}' "$@"\n`, { mode: 0o755 });
    const result = run(choice, '--', 'sh', '-c', 'command -v pnpm');
    assert.equal(result.stdout, `${join(bin, 'pnpm')}\n`, result.stderr);
    rmSync(join(worker, '.happier/dev-targets'), { recursive: true });
  }
});

test('of several workers that fit, the one with the most room for runs is taken, in memory and on the disk', { skip }, t => {
  const { base, run } = checkout(t);
  const pnpm = execFileSync('sh', ['-c', 'command -v pnpm'], { encoding: 'utf8' }).trim();
  const fake = (name, freeDiskGb, dockerStatus, type) => {
    const bin = join(base, name);
    mkdirSync(bin);
    symlinkSync(pnpm, join(bin, 'pnpm'));
    writeFileSync(join(bin, 'df'), `#!/bin/sh\necho head; echo disk 0 0 ${freeDiskGb * 1e6} 0% /\n`, { mode: 0o755 });
    writeFileSync(join(bin, 'docker'), `#!/bin/sh\nexit ${dockerStatus}\n`, { mode: 0o755 });
    writeFileSync(join(bin, 'uname'), `#!/bin/sh\n[ "$1" != -m ] || { echo ${type}; exit; }\nexec /usr/bin/uname "$@"\n`, { mode: 0o755 });
    return { name, ssh: name, remotePath: [bin, join(base, 'worker-bin'), join(base, 'bin'), dirname(process.execPath)] };
  };
  const launch = (names, command = [], options = []) => {
    writeFileSync(join(base, 'workers.json'), JSON.stringify({ commandExecution: { targets: names },
      targets: [fake(names[0], 500, 1, 'aarch64'), fake(names[1], 30, 0, 'x86_64')] }));
    return run('--worker', ...options, '--', 'true', ...command);
  };
  const order = (...args) => launch(...args).stderr.match(/running on (\w+)/)?.[1];
  // Both have the same memory. The names must not decide. The place of a run that just ended can be taken a moment longer,
  // so the smaller disk has room for that too.
  assert.equal(order(['a', 'b']), 'a');
  assert.equal(order(['d', 'c']), 'd');
  // A journey starts its database in Docker, which the first of the two does not have.
  assert.equal(order(['e', 'f'], ['suites/a.slow.e2e.test.ts']), 'f');
  // What is compiled for one type of computer is no use when the other type made it.
  assert.equal(order(['g', 'h'], [], ['--arch=x64']), 'h');
  assert.equal(order(['i', 'j'], [], ['--arch=arm64']), 'i');
  // A run can say itself that it needs Docker. A worker chosen by name refuses what it cannot do.
  assert.equal(order(['k', 'l'], [], ['--required-tools=docker']), 'l');
  assert.equal(order(['m', 'n'], [], ['--required-tools=docker', '--arch=x64']), 'n');
  for (const [names, options, why] of [
    [['o', 'p'], ['--target=o'], /Docker does not answer/],
    [['q', 'r'], ['--target=r', '--arch=arm64'], /its type is x86_64, needs aarch64/],
    [['s', 't'], ['--required-tools=docker,go'], /only docker/],
  ]) {
    const { status, stderr } = launch(names, [], ['--required-tools=docker', ...options]);
    assert.ok(status > 0, stderr);
    assert.match(stderr, why);
    assert.doesNotMatch(stderr, /running on/);
  }
  assert.equal(order(['u', 'v'], [], ['--required-tools=docker', '--target=v']), 'v');
});

test('a large run starts on a worker with 20 GB of free memory, 4 more than it may use', { skip }, t => {
  const { base, run } = checkout(t);
  writeFileSync(join(base, 'worker-bin/awk'), `#!/bin/sh
case "$*" in *MemAvailable*/proc/meminfo) echo >>${base}/reads; [ "$(wc -l <${base}/reads)" -gt 1 ] && echo 64 || echo 20 ;; *memory.max*) ;; *) exec ${awk} "$@" ;; esac
`, { mode: 0o755 });
  const { stdout, stderr } = run('--worker', '--', 'echo', 'ran');
  assert.equal(stdout, 'ran\n', stderr);
  assert.doesNotMatch(stderr, /waiting/);
});

test('a run waits while the slice of all runs is full, also when the host has memory left', { skip, timeout: 60_000 }, async t => {
  const { base, repo, env, launcher: command } = checkout(t);
  mkdirSync(join(base, 'slice'));
  const slice = (limit, used) => {
    for (const [name, text] of [['max', limit], ['current', used * 2 ** 30],
      ['stat', `active_file ${9 * 2 ** 30}\ninactive_file ${2 ** 31}\nslab_reclaimable ${2 ** 30}`]]) {
      writeFileSync(join(base, 'slice/memory.' + name), `${text}\n`);
    }
  };
  // The host has 64 GB of free memory.
  for (const bin of ['bin', 'worker-bin']) writeFileSync(join(base, bin, 'awk'), `#!/bin/bash
case "$*" in *MemAvailable*/proc/meminfo) echo 64 ;; *) exec ${awk} "\${@/#*happier-jobs.slice/${base}/slice}" ;; esac
`, { mode: 0o755 });
  for (const [name, value] of [['directTests', 'true'], ['directTestFreeMemory', '0']]) {
    execFileSync('git', ['config', `happier.${name}`, value], { cwd: repo });
  }
  for (const [where, ...said] of [['--worker', 'w: 4 GB left for jobs, needs 24'], ['--local', 'waiting for 13 GB', '(4 GB left for jobs']]) {
    slice(48 * 2 ** 30, 47);
    const waiting = spawn(command, [where, '--large', '--', 'echo', 'ran'], { cwd: repo, env });
    t.after(() => waiting.kill());
    let stderr = '', stdout = '';
    waiting.stdout.on('data', data => { stdout += data; });
    waiting.stderr.on('data', data => { stderr += data; });
    const ended = once(waiting, 'close');
    while (!said.every(text => stderr.includes(text))) {
      assert.equal(stdout, '', `${where} started: ${stderr}`);
      await sleep(50, null, { signal: t.signal });
    }
    slice(...(where === '--worker' ? [48 * 2 ** 30, 20] : ['max', 47]));
    assert.deepEqual(await ended, [0, null], stderr);
    assert.equal(stdout, 'ran\n');
  }
});

test('a worker takes as many small runs at once as its list entry says', { skip }, async t => {
  const { base, start, run } = checkout(t);
  writeFileSync(join(base, 'workers.json'), JSON.stringify({ targets: [{ name: 'w', ssh: 'w', places: 1, smallPlaces: 1 }] }));
  const marker = 400_000 + process.pid;
  const first = start('--target=w', '--', 'sh', '-c', `echo started; sleep ${marker}`, 'a.test.js');
  await new Promise(resolve => first.stdout.once('data', resolve));
  const second = start('--target=w', '--', 'sh', '-c', 'pwd', 'a.test.js');
  const output = new Promise(resolve => { let text = ''; second.stdout.on('data', chunk => { text += chunk; }); second.once('close', () => resolve(text)); });
  // A large run has a place of its own. It takes longer than the second one needs to find a free place.
  assert.match(run('--target=w', '--', 'pwd').stdout, /\/runs\/large-1\n/);
  first.kill('SIGKILL');
  assert.match(await output, /\/runs\/small-1\n/);
  await gone(marker);
});

test('a named test that needs more memory than a small run gets a large place with --large', { skip }, t => {
  const { run } = checkout(t);
  const place = (...options) => run('--worker', ...options, '--', 'sh', '-c', 'pwd', 'a.test.mjs').stdout.match(/runs\/(\w+)-/)?.[1];
  assert.equal(place(), 'small');
  assert.equal(place('--large'), 'large');
  // What runs without systemd has no limit.
  const limit = (...options) => run('--worker', ...options, '--', 'sh', '-c',
    'systemctl --user show-environment >/dev/null 2>&1 || { echo none; exit; }; cat "/sys/fs/cgroup$(sed -n s/^0:://p /proc/self/cgroup)/memory.max"').stdout.trim();
  for (const [gigabytes, ...options] of [[16], [20, '--large']]) assert.match(limit(...options), new RegExp(`^(${gigabytes * 2 ** 30}|none)$`));
});

test('a run with --queue-first gets the next place, also before one that asks more often', { skip, timeout: 60_000 }, async t => {
  const { start, worker } = checkout(t);
  mkdirSync(join(worker, '.happier-stack/run/places'), { recursive: true });
  const holder = spawn('flock', ['-F', join(worker, '.happier-stack/run/places/large-1'), 'sleep', '50'], { stdio: 'ignore' });
  t.after(() => holder.kill());
  const order = [];
  const runs = [['--worker', '--queue-first', '--', 'echo', 'first'], ['--target=w', '--', 'echo', 'other']].map(options => {
    const child = start(...options);
    t.after(() => child.kill());
    child.stdout.on('data', data => order.push(String(data).trim()));
    return new Promise(resolve => child.once('close', resolve));
  });
  await sleep(4000);
  holder.kill();
  assert.deepEqual(await Promise.all(runs), [0, 0]);
  assert.deepEqual(order, ['first', 'other']);
});

test('small runs go in the order they came, also those with --queue-first', { skip, timeout: 60_000 }, async t => {
  const { base, start, worker } = checkout(t);
  writeFileSync(join(base, 'workers.json'), JSON.stringify({ targets: [{ name: 'w', ssh: 'w', places: 1, smallPlaces: 1 }] }));
  mkdirSync(join(worker, '.happier-stack/run/places'), { recursive: true });
  const holder = spawn('flock', ['-F', join(worker, '.happier-stack/run/places/small-1'), 'sleep', '50'], { stdio: 'ignore' });
  t.after(() => holder.kill());
  const order = [];
  const small = (word, ...options) => {
    const child = start('--worker', ...options, '--', 'echo', word, 'x.test.mjs');
    t.after(() => child.kill());
    child.stdout.on('data', data => order.push(String(data).split(' ')[0]));
    return new Promise(resolve => child.once('close', resolve));
  };
  const runs = [small('earlier')];
  await sleep(1500);
  runs.push(small('later', '--queue-first'));
  await sleep(3000);
  holder.kill();
  assert.deepEqual(await Promise.all(runs), [0, 0]);
  assert.deepEqual(order, ['earlier', 'later']);
});

test('launchers that wait for the same worker share its answers, and one of them takes a free place', { skip, timeout: 90_000 }, async t => {
  const { base, repo, env, worker, launcher: command } = checkout(t);
  const list = places => writeFileSync(join(base, 'workers.json'), JSON.stringify({ targets: [{ name: 'w', ssh: 'w', places }] }));
  const lines = name => existsSync(join(base, name)) ? readFileSync(join(base, name), 'utf8').trim().split('\n') : [];
  const until = async check => { while (!check()) await sleep(50, null, { signal: t.signal }); };
  list(1);
  mkdirSync(join(worker, '.happier-stack/run/places'), { recursive: true });
  const holder = spawn('flock', ['-F', join(worker, '.happier-stack/run/places/large-1'), 'sleep', '80'], { stdio: 'ignore' });
  writeFileSync(join(base, 'hold'), '');
  const said = {}, ended = [], children = [];
  t.after(() => { for (const child of [holder, ...children]) child.kill(); });
  const wait = (name, ...options) => {
    const child = spawn(command, ['--worker', ...options, '--', 'sh', '-c', `echo ${name} >>${base}/ran; while [ -e ${base}/hold ]; do sleep 0.1; done`], { cwd: repo, env });
    children.push(child); said[name] = '';
    child.stderr.on('data', data => { said[name] += data; });
    ended.push(once(child, 'close'));
    return until(() => said[name].includes('w: all 1 places for large runs are taken'));
  };
  // One that is killed while it asks keeps nobody waiting.
  const ssh = readFileSync(join(base, 'bin/ssh'), 'utf8');
  writeFileSync(join(base, 'bin/ssh'), `#!/bin/bash\ntouch ${base}/asks; exec sleep 80\n`);
  const killed = spawn(command, ['--worker', '--', 'true'], { cwd: repo, env, detached: true, stdio: 'ignore' });
  await until(() => existsSync(join(base, 'asks')));
  process.kill(-killed.pid, 'SIGKILL');
  writeFileSync(join(base, 'bin/ssh'), ssh);
  const names = ['a', 'b', 'c', 'd', 'e', 'f'];
  await Promise.all(names.map(name => wait(name)));
  assert.ok(lines('asked').length <= 2, `${lines('asked').length} logins for one question of six launchers`);
  await wait('urgent', '--queue-first');
  holder.kill();
  await until(() => lines('ran').length);
  assert.deepEqual(lines('ran'), ['urgent']);
  // The others go on waiting, again with one question for all of them.
  const before = lines('asked').length;
  await sleep(12_000);
  assert.ok(lines('asked').length - before <= 4, `${lines('asked').length - before} logins while six launchers waited`);
  assert.deepEqual(lines('ran'), ['urgent']);
  rmSync(join(base, 'hold'));
  list(3);
  for (const [status] of await Promise.all(ended)) assert.equal(status, 0);
  assert.deepEqual(lines('ran').sort(), [...names, 'urgent']);
});

test('of the runs that wait for a worker, the one that has waited longest goes first, unless it was killed', { skip, timeout: 60_000 }, async t => {
  const { base, repo, env, worker, launcher: command } = checkout(t);
  mkdirSync(join(worker, '.happier-stack/run/places'), { recursive: true });
  const holder = spawn('flock', ['-F', join(worker, '.happier-stack/run/places/large-1'), 'sleep', '50'], { stdio: 'ignore' });
  t.after(() => holder.kill());
  const order = [];
  const wait = name => {
    const child = spawn(command, ['--worker', '--', 'echo', name], { cwd: repo, env, detached: true });
    t.after(() => { try { process.kill(-child.pid, 'SIGKILL'); } catch {} });
    child.stdout.on('data', data => order.push(String(data).trim()));
    return { child, ended: once(child, 'close'), full: new Promise(resolve => child.stderr.on('data', data => { if (String(data).includes('places for large runs are taken')) resolve(); })) };
  };
  const killed = wait('killed');
  await killed.full;
  const long = wait('long');
  await long.full;
  process.kill(-killed.child.pid, 'SIGKILL');
  await killed.ended;
  holder.kill();
  // The newcomer asks the worker itself and hears of the free place while the other one still sleeps.
  const answers = join(repo, '.git/direct-tests/answers');
  for (const file of readdirSync(answers, { withFileTypes: true })) if (file.isFile()) rmSync(join(answers, file.name));
  const late = wait('late');
  assert.deepEqual((await Promise.all([long.ended, late.ended])).map(([status]) => status), [0, 0]);
  assert.deepEqual(order, ['long', 'late']);
});

test('a worker keeps disk free for the runs that have just started there', { skip, timeout: 60_000 }, async t => {
  const { base, start, run } = checkout(t);
  writeFileSync(join(base, 'workers.json'), JSON.stringify({ targets: [{ name: 'w', ssh: 'w', places: 3, smallPlaces: 3 }] }));
  writeFileSync(join(base, 'worker-bin/df'), '#!/bin/sh\necho head; echo disk 0 0 23000000 0% /\n', { mode: 0o755 });
  const first = start('--worker', '--', 'sh', '-c', 'echo runs; sleep 6; echo ended');
  let said = '';
  first.stdout.on('data', data => { said += data; });
  t.after(() => first.kill());
  while (!said.includes('runs')) await sleep(50, null, { signal: t.signal });
  const second = run('--worker', '--', 'echo', 'second');
  assert.match(second.stderr, /w: 19 GB of disk left \(23 free, less what runs that just started will write\), needs 20/);
  assert.equal(second.stdout, 'second\n', 'the first run has ended, so nothing is kept for it');
  // Runs that name their tests write less, so less is kept for them.
  const small = start('--worker', '--', 'sh', '-c', 'echo small; sleep 6', 'a.test.mjs');
  small.stdout.on('data', data => { said += data; });
  t.after(() => small.kill());
  while (!said.includes('small')) await sleep(50, null, { signal: t.signal });
  assert.doesNotMatch(run('--worker', '--', 'echo', 'third').stderr, /waiting/);
});

test('a run that waits says of each worker why it cannot take it', { skip, timeout: 60_000 }, async t => {
  const { base, repo, launcher: command, worker, env } = checkout(t);
  for (const [name, bytes] of [['disk', 19_400_000], ['taken', 500_000_000]]) {
    mkdirSync(join(base, name));
    writeFileSync(join(base, name, 'df'), `#!/bin/sh\necho head; echo disk 0 0 ${bytes} 0% /\n`, { mode: 0o755 });
  }
  const pnpm = dirname(execFileSync('sh', ['-c', 'command -v pnpm'], { encoding: 'utf8' }).trim());
  const target = (name, folder) => ({ name, ssh: name, places: 1, remotePath: [folder, join(base, 'worker-bin'), join(base, 'bin'), pnpm, dirname(process.execPath)] });
  writeFileSync(join(base, 'workers.json'), JSON.stringify({ commandExecution: { targets: ['full', 'taken', 'gone'] },
    targets: [target('full', join(base, 'disk')), target('taken', join(base, 'taken')), target('gone', join(base, 'taken'))] }));
  writeFileSync(join(base, 'bin/ssh'), readFileSync(join(base, 'bin/ssh'), 'utf8').replace('shift; export', '[ "$1" != gone ] || exit 255\nshift; export'));
  mkdirSync(join(worker, '.happier-stack/run/places'), { recursive: true });
  const holder = spawn('flock', [join(worker, '.happier-stack/run/places/large-1'), 'sleep', '50'], { stdio: 'ignore' });
  t.after(() => holder.kill());
  const waiting = spawn(command, ['--worker', '--', 'true'], { cwd: repo, env });
  t.after(() => waiting.kill());
  let said = '';
  await new Promise(resolve => waiting.stderr.on('data', chunk => { said += chunk; if (/taken: .*\n/.test(said)) resolve(); }));
  assert.match(said, /full: 19 GB of disk left \(19 free, .*\), needs 20\n/);
  assert.match(said, /gone: no answer\n/);
  assert.match(said, /taken: all 1 places for large runs are taken\n/);
  // When a reason changes, it says so again; other numbers alone are no news.
  writeFileSync(join(base, 'disk/df'), '#!/bin/sh\necho head; echo disk 0 0 500000000 0% /\n', { mode: 0o755 });
  while (!/full: all 1 places for large runs are taken\n/.test(said)) await sleep(50, null, { signal: t.signal });
  // The list is read again at each try: this run goes to a worker that was added while it waited, not to one taken off.
  writeFileSync(join(base, 'workers.json'), JSON.stringify({ commandExecution: { targets: ['added'] },
    targets: [target('full', join(base, 'taken')), { ...target('added', join(base, 'taken')), places: 2 }] }));
  writeFileSync(join(base, 'asked'), '');
  assert.equal(await new Promise(resolve => waiting.once('close', resolve)), 0);
  assert.deepEqual([...new Set(readFileSync(join(base, 'asked'), 'utf8').trim().split('\n'))], ['added']);
});

test('the module cache keeps what was read last, also when that was not the first time', { skip }, async t => {
  const { run, repo } = checkout(t);
  for (const [name, value] of [['directTests', 'true'], ['directTestFreeMemory', '0']]) {
    execFileSync('git', ['config', `happier.${name}`, value], { cwd: repo });
  }
  const state = join(repo, '.git/direct-tests');
  const cache = join(state, 'cache');
  mkdirSync(cache, { recursive: true });
  // Empty files that claim 2.5 GB each; three of them are more than the limit.
  const read = async name => { await sleep(50); execFileSync('head', ['-c', '1', join(cache, name)]); await sleep(50); };
  const add = async name => {
    writeFileSync(join(cache, name), '');
    truncateSync(join(cache, name), 2.5e9);
    await read(name);
  };
  const trim = async done => {
    rmSync(join(state, 'trimmed-cache'), { force: true });
    const before = Date.now();
    run('--', 'true');
    for (let tries = 0; !done(before) && tries < 50; tries += 1) await sleep(100);
  };
  await add('hot');
  await add('cold');
  await trim(before => ['hot', 'cold'].every(name => statSync(join(cache, name)).ctimeMs >= before));
  await read('hot');
  await add('new');
  await trim(() => !existsSync(join(cache, 'cold')) || !existsSync(join(cache, 'hot')));
  assert.deepEqual(readdirSync(cache).filter(name => name.length < 5).sort(), ['hot', 'new']);
});

test('a file deleted while files are copied is gone on the worker too, and a test named in the command is missed', { skip }, t => {
  const { run, write, base, repo } = checkout(t);
  const rsync = execFileSync('sh', ['-c', 'command -v rsync'], { encoding: 'utf8' }).trim();
  writeFileSync(join(base, 'bin/rsync'), `#!/bin/sh
while read -r file; do rm -f "$file"; done <${base}/delete; : >${base}/delete
exec ${rsync} "$@"\n`, { mode: 0o755 });
  const files = ['packages/a/kept.test.js', 'packages/a/named.test.js', 'packages/a/other.txt'];
  const all = ['--target=w', '--', 'sh', '-c', 'cat packages/a/*.t*'];
  // The worker holds a copy; then every file changes, so that all are sent again, and one goes away meanwhile.
  const second = (gone, ...command) => {
    writeFileSync(join(base, 'delete'), '');
    for (const file of files) write(file, 'old\n');
    assert.equal(run(...all).stdout, 'old\nold\nold\n');
    for (const file of files) write(file, 'new text\n');
    writeFileSync(join(base, 'delete'), `${join(repo, gone)}\n`);
    return run(...command);
  };
  const unrelated = second(files[2], ...all);
  assert.equal(unrelated.stdout, 'new text\nnew text\n', unrelated.stderr);
  assert.equal(unrelated.status, 0);
  // Vitest passes when one of two named files is missing.
  const named = second(files[1], '--target=w', '--', 'sh', '-c', 'cd packages/a; echo ran', 'vitest', 'run', 'kept.test.js', 'named.test.js');
  assert.notEqual(named.status, 0, named.stdout);
  assert.match(named.stderr, /packages\/a\/named\.test\.js .*deleted/);
  assert.doesNotMatch(named.stdout, /ran/);
  // The same for a file Git knows; a run of a commit still has it.
  const git = (...args) => execFileSync('git', args, { cwd: repo });
  for (const file of files) write(file, 'new text\n');
  git('add', '.'); git('-c', 'user.name=t', '-c', 'user.email=t@localhost', 'commit', '-qm', 'all');
  const tracked = second(files[1], ...all);
  assert.equal(tracked.stdout, 'new text\nnew text\n', tracked.stderr);
  const commit = run('--base=HEAD', ...all);
  assert.equal(commit.stdout, 'new text\nnew text\nnew text\n', commit.stderr);
});

test('a folder whose files are gone here is gone in the next run too, whichever copy it is in', { skip }, t => {
  const { run, write, repo, worker } = checkout(t);
  const folders = () => run('--target=w', '--', 'sh', '-c', 'ls packages/a').stdout.split('\n').filter(Boolean);
  write('packages/a/first/deep/file.sql', '1');
  // The copy of the installed packages is made now, and the second folder arrives after it.
  assert.deepEqual(folders(), ['first', 'package.json', 'src']);
  write('packages/a/second/deep/file.sql', '2');
  assert.deepEqual(folders(), ['first', 'package.json', 'second', 'src']);
  rmSync(join(repo, 'packages/a/first'), { recursive: true });
  rmSync(join(repo, 'packages/a/second'), { recursive: true });
  assert.deepEqual(folders(), ['package.json', 'src']);
  // An older launcher in another checkout leaves such folders in the shared copy, and nothing is deleted after it.
  const mirrors = join(worker, '.happier-stack/run/mirrors');
  mkdirSync(join(mirrors, readdirSync(mirrors)[0], 'src/packages/a/third/deep'), { recursive: true });
  assert.deepEqual(folders(), ['package.json', 'src']);
});

test('a worker installs again only for what an installation reads, and keeps the copies of versions that take turns', { skip }, t => {
  const { run, write } = checkout(t);
  const manifest = (change = {}) => write('packages/a/package.json', JSON.stringify({ name: '@happier-dev/a', version: '1.0.0', main: 'src/index.js', ...change }));
  const installs = () => {
    const result = run('--target=w', '--', 'node', '-p', 'JSON.stringify(require("./packages/a/package.json"))');
    assert.equal(result.status, 0, result.stderr);
    return [/installing dependencies/.test(result.stderr), JSON.parse(result.stdout)];
  };
  const versions = ['one', 'two', 'three', 'four'];
  for (const keywords of versions) { manifest({ keywords: [keywords] }); assert.equal(installs()[0], true); }
  for (const keywords of versions) { manifest({ keywords: [keywords] }); assert.equal(installs()[0], false, keywords); }
  manifest({ keywords: ['four'], scripts: { check: 'true' }, exports: { './*': './src/*' } });
  const [again, seen] = installs();
  assert.equal(again, false);
  assert.deepEqual([seen.scripts, seen.exports], [{ check: 'true' }, { './*': './src/*' }]);
  manifest({ keywords: ['four'], scripts: { postinstall: 'true' } });
  assert.equal(installs()[0], true);
});

test('an installation that fails or is broken off leaves no folder on the worker', { skip }, t => {
  const { run, write, base, worker } = checkout(t);
  const show = () => run('--target=w', '--', 'cat', 'gone.txt');
  assert.equal(show().stdout, 'here');
  const mirrors = join(worker, '.happier-stack/run/mirrors');
  const mirror = join(mirrors, readdirSync(mirrors)[0]);
  const folders = () => readdirSync(mirror, { withFileTypes: true })
    .filter(entry => entry.isDirectory() && entry.name.startsWith('installed-')).map(entry => entry.name).sort();
  const [good] = folders();
  writeFileSync(join(base, 'worker-bin/pnpm'), '#!/bin/sh\necho "the lockfile is outdated"; exit 1\n', { mode: 0o755 });
  write('packages/a/package.json', '{"name":"@happier-dev/a","version":"1.0.1"}');
  const failed = show();
  assert.equal(failed.status, 1);
  assert.match(failed.stderr, /the lockfile is outdated/);
  assert.deepEqual(folders(), [good]);
  // A killed installation has no mark. One that still runs has none either, but holds its lock.
  for (const name of ['installed-killed', 'installed-running']) mkdirSync(join(mirror, name, 'files'), { recursive: true });
  const lock = openSync(join(mirror, 'installed-running.lock'), 'w');
  t.after(() => closeSync(lock));
  execFileSync('flock', ['-n', '3'], { stdio: ['ignore', 'inherit', 'inherit', lock] });
  write('packages/a/package.json', '{"name":"@happier-dev/a","version":"1.0.0","main":"src/index.js"}');
  assert.equal(show().stdout, 'here');
  assert.deepEqual(folders(), [good, 'installed-running'].sort());
});

test('a run on a worker finds the Session holder and the Iroh addon, compiled once for all installations, or hears that they are missing', { skip }, t => {
  const { run, write, base, worker } = checkout(t);
  const iroh = 'packages/iroh-native';
  for (const file of ['scripts/build-node-addon.mjs', 'scripts/ensure-rust-toolchain.mjs', 'rust-toolchain.toml']) {
    write(`${iroh}/${file}`, readFileSync(new URL(`../../../${iroh}/${file}`, import.meta.url)));
  }
  write('.gitignore', 'node_modules\nnative/\n.project/\nunpacked/\n');
  write('packages/cli-common/registerSourceRuntime.mjs', '');
  // Stands for the CLI's own preparation, which builds the holder with the same script.
  write('apps/cli/src/test-setup.ts', `import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
    export const prepareNativeCustody = async () => {
      if (existsSync('apps/cli/.project/tmp/holder-publication.json')) return;
      await (await import(process.cwd() + '/${iroh}/scripts/build-node-addon.mjs')).buildSessionHolder();
      mkdirSync('apps/cli/.project/tmp', { recursive: true }); mkdirSync('apps/cli/tools/unpacked', { recursive: true });
      writeFileSync('apps/cli/tools/unpacked/happier-process-custody', ''); writeFileSync('apps/cli/.project/tmp/holder-publication.json', '');
    };`);
  const tools = join(worker, '.cargo/bin');
  mkdirSync(tools, { recursive: true });
  writeFileSync(join(tools, 'rustup'), '#!/bin/sh\n', { mode: 0o755 });
  writeFileSync(join(tools, 'cargo'), `#!/bin/sh
case "$*" in *happier-session-holder*) name=happier-session-holder ;; *) name=libhappier_iroh_node.so; [ ! -e ${base}/broken ] || exit 1 ;; esac
echo "$name" >>${base}/compiled
while [ "$1" != --target ]; do shift; done
mkdir -p "$CARGO_TARGET_DIR/$2/release"; echo "$name" >"$CARGO_TARGET_DIR/$2/release/$name"
`, { mode: 0o755 });
  const show = () => run('--target=w', '--', 'sh', '-c', `cat ${iroh}/native/*`);
  const found = show();
  assert.equal(found.stdout, 'libhappier_iroh_node.so\nhappier-session-holder\n', found.stderr);
  assert.equal(readFileSync(join(base, 'compiled'), 'utf8'), 'happier-session-holder\nlibhappier_iroh_node.so\n');
  assert.doesNotMatch(found.stderr, /native helpers could not/);
  // Another lockfile, the same native sources: the programs are taken over.
  write('packages/a/package.json', '{"name":"@happier-dev/a","version":"1.0.1"}');
  const taken = show();
  assert.match(taken.stderr, /installing dependencies/);
  assert.equal(taken.stdout, found.stdout, taken.stderr);
  assert.equal(readFileSync(join(base, 'compiled'), 'utf8'), 'happier-session-holder\nlibhappier_iroh_node.so\n');
  writeFileSync(join(base, 'broken'), '');
  write(`${iroh}/rust/lib.rs`, '// changed');
  const without = show();
  assert.equal(without.stdout, 'happier-session-holder\n', without.stderr);
  assert.match(without.stderr, /the native helpers could not be built/);
});

test('runs with an installed copy do not wait for the installation of another run', { skip }, async t => {
  const { run, start, write, base, worker } = checkout(t);
  const pnpm = execFileSync('sh', ['-c', 'command -v pnpm'], { encoding: 'utf8' }).trim();
  writeFileSync(join(base, 'worker-bin/pnpm'),
    `#!/bin/sh\n[ "$1" != install ] || [ ! -e ${base}/hold ] || { touch ${base}/held; while [ -e ${base}/hold ]; do sleep 0.1; done; }\nexec '${pnpm}' "$@"\n`, { mode: 0o755 });
  const show = ['--target=w', '--', 'sh', '-c', 'cat gone.txt; node -p "require(\'./packages/b/node_modules/@happier-dev/a\')"'];
  assert.equal(run(...show).stdout, 'herecommitted\n');
  const manifest = readFileSync(join(base, 'repo/packages/c/package.json'), 'utf8');
  writeFileSync(join(base, 'hold'), '');
  write('packages/c/package.json', manifest.replace('{', '{"keywords":["new"],'));
  write('gone.txt', 'with the new installation ');
  const installing = start(...show);
  let output = '';
  installing.stdout.on('data', chunk => { output += chunk; });
  const ended = new Promise(resolve => installing.once('close', resolve));
  for (let i = 0; i < 300 && !existsSync(join(base, 'held')); i++) await sleep(100);
  assert.equal(existsSync(join(base, 'held')), true);
  // The checkout goes back to the first state and changes another file meanwhile.
  write('packages/c/package.json', manifest);
  write('gone.txt', 'later ');
  const other = spawnSync('timeout', ['30', ...[join(base, 'repo/apps/stack/bin/hstack-exec'), ...show, 'a.test.js']],
    { cwd: join(base, 'repo'), env: { ...process.env, CI: '', HSTACK_RUNNING: '', HAPPIER_DEV_TARGET_EXECUTION: '', PATH: `${join(base, 'bin')}:${process.env.PATH}` }, encoding: 'utf8' });
  rmSync(join(base, 'hold'));
  await ended;
  assert.equal(other.stdout, 'later committed\n', other.stderr);
  assert.equal(output, 'with the new installation committed\n');
  const places = readdirSync(join(worker, '.happier-stack/run/places')).filter(name => name.endsWith('.sources')).join();
  assert.equal(places, '', 'the sources taken along are gone');
});

test('a command that writes into a source file changes it for itself only', { skip }, async t => {
  const { base, run, start, write, worker } = checkout(t);
  write('a.test.js', `const fs = require('fs'); console.log('started');
    const wait = setInterval(() => { if (!fs.existsSync('${base}/go')) return; clearInterval(wait); console.log(require('./packages/a')); }, 50);\n`);
  const reading = start('--target=w', '--', 'node', 'a.test.js');
  t.after(() => reading.kill());
  let output = '';
  await new Promise(resolve => reading.stdout.on('data', chunk => { output += chunk; resolve(); }));
  const ended = new Promise(resolve => reading.once('close', resolve));
  const writing = run('--target=w', '--', 'sh', '-c', 'echo "module.exports = 1;" >> packages/a/src/index.js; node -p "require(\'./packages/a\')"');
  assert.equal(writing.stdout, '1\n', writing.stderr);
  const mirrors = join(worker, '.happier-stack/run/mirrors');
  assert.equal(readFileSync(join(mirrors, readdirSync(mirrors)[0], 'src/packages/a/src/index.js'), 'utf8'), 'module.exports = "committed";\n');
  writeFileSync(join(base, 'go'), '');
  await ended;
  assert.equal(output, 'started\ncommitted\n');
});
