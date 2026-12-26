#!/usr/bin/env node
// Says soon after landing whether generated files, types or tests broke, and which commit did it.
//   node scripts/landed/check.mjs --follow DIR       repeat rounds on the worker, write DIR/LANDED.md and its lists
//   node scripts/landed/check.mjs --step generated   on the worker, in its own clone, results as JSON lines
// Types and tests need no clone: their loops ask for one run after the other through the launcher, which finds a worker
// with room. Types are read where the generated files were last up to date, because some checks refuse outdated ones.
// Settings (git config, in the checkout that follows):
//   happier.landedWorker      ssh arguments, or `here`      happier.landedWorkerDir   its folder, with the clone in `repo`
//                             these four are for the generated files only
//   happier.landedMemory      memory limit, 16G             happier.landedDisk        GB of disk that must stay free, 9
//   happier.landedNote        first line of LANDED.md, such as why a step pauses
//   happier.landedSteps       which steps, all of them      happier.landedLands       `generated`: land what is out of date
// The clone keeps its Git data beside it (`git clone --separate-git-dir`): one generator refuses uncommitted inputs in a
// checkout that has a .git folder.
import { spawn, spawnSync } from 'node:child_process';
import { appendFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, renameSync, rmSync, statfsSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, dirname, join, posix, resolve } from 'node:path';
import { createInterface } from 'node:readline';
import { fileURLToPath } from 'node:url';
import { writeOwnLine } from './ownLine.mjs';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const git = (...args) => {
  const run = spawnSync('git', args, { cwd: root, encoding: 'utf8', maxBuffer: 2 ** 30 });
  if (run.status !== 0) throw new Error(`git ${args[0]}: ${run.stderr || run.signal || run.error}`);
  return run.stdout;
};
const lines = text => text.split('\n').filter(Boolean);
const packageOf = file => /^(?:apps|packages)\/(?:plugins\/)?[^/]+/u.exec(file ?? '')?.[0] ?? 'the repository';
const inTests = ({ file = '' }) => /\.(?:test|spec|testkit)\.|\/(?:__tests__|__fixtures__|testkit|fixtures)\//u.test(file);
const MINUTE = 60_000;
// The worker carries other people's work. A step and all it starts share one unit: whatever outgrows this memory is
// killed there, and nothing outlives the unit. Nothing starts or goes on when the disk has less than FREE_DISK left.
const LIMIT = [`MemoryMax=${process.env.LANDED_MEMORY || '16G'}`, 'MemorySwapMax=0', 'OOMPolicy=continue', 'OOMScoreAdjust=800', 'Nice=10', 'RuntimeMaxSec=12h'].flatMap(one => ['-p', one]);
const FREE_DISK = (process.env.LANDED_DISK || 9) * 2 ** 30;
const NEWEST = 'refs/remotes/origin/v0.3';
const CURRENT = 'refs/p03/generated-current'; // the newest source with the generated files made from it: repo-dev runs it
const FIRST_LOOK = 'c8fdbfb2cad'; // the last revision whose types were read before this tool
// The launcher gives these types a large place each, all others share a small one. Of the apps the one whose
// last reading is the oldest comes first, without one in this order, and they come
// before the runs of others (--queue-first): everybody needs their lists, and reads them here instead of making them again.
const APPS = ['apps/server', 'apps/ui', 'apps/cli'];
export const LARGE = [APPS, ['packages/tests']]; // each group has a loop of its own
const LONGEST = 90; // minutes for a run of several packages: what it did not begin is the next one's
const MEASURED = '--env=CI=true --env=HAPPIER_TYPESCRIPT_CLI_MEASURE_RSS=1';
const TESTS_AT_ONCE = 20; // files in one run of Vitest, with two processes: the workers have other work
const INTEGRATION_AT_ONCE = 5; // one such file can take nine minutes

/** Runs a shell command and returns its output, also when it fails. The two streams come mixed, but only in whole lines. */
function sh(command, { cwd = root, env, minutes = 15, onLine } = {}) {
  return new Promise(done => {
    const child = spawn('timeout', ['-k', '10', `${minutes}m`, 'sh', '-c', command], { cwd, env: { ...process.env, ...env }, stdio: ['ignore', 'pipe', 'pipe'] });
    const said = [];
    for (const stream of [child.stdout, child.stderr]) createInterface({ input: stream }).on('line', onLine ?? (line => said.push(line)));
    child.on('close', code => {
      const output = said.join('\n');
      done({ code, output, reason: code === 124 ? `stopped after ${minutes} minutes` : tail(output) || `exit ${code}` });
    });
    child.on('error', error => done({ code: null, output: '', reason: String(error) }));
  });
}

function needRoom() {
  const { bavail, bsize } = statfsSync(root);
  if (bavail * bsize < FREE_DISK) throw new Error(`stopped: disk, only ${(bavail * bsize / 2 ** 30).toFixed(1)} GB disk free on the worker, ${FREE_DISK / 2 ** 30} GB must stay free`);
}

// ---------------------------------------------------------------- whose change was it

/** The landed commits after `from`, newest first, with the files each one changed. */
export function commitsSince(from, to) {
  return git('log', '--no-merges', '--name-only', '--format=%x01%H%x02%s%x02%(trailers:key=Lane,valueonly,separator=%x2C)%x02', `${from}..${to}`)
    .split('\x01').slice(1).map(entry => {
      const [sha, subject, lane, files] = entry.split('\x02');
      return { sha, subject, lane: lane.trim(), files: lines(files) };
    });
}

/** The files or package folders a source file imports, as path starts. */
export function importsOf(file, text) {
  const app = /^(apps\/[^/]+\/(?:sources|src))\//u.exec(file)?.[1];
  return [...text.matchAll(/(?:from|import|import\(|require\(|mock\()\s*['"]([^'"\n]+)['"]/gu)].flatMap(([, name]) => {
    if (name.startsWith('.')) return [posix.join(posix.dirname(file), name).replace(/\.[cm]?[jt]sx?$/u, '')];
    if (name.startsWith('@/') && app) return [`${app}/${name.slice(2)}`];
    // Elsewhere only a tsconfig knows where these lead. All of them lead into the apps, so each app counts as read.
    if (/^@(?:happier-tests)?\//u.test(name)) return ['apps/cli', 'apps/server', 'apps/ui'];
    const own = /^@happier-dev\/([^/]+)(?:\/(.+))?$/u.exec(name);
    if (!own) return [];
    const folder = own[1].startsWith('plugins-') ? `packages/plugins/${own[1].slice(8)}` : `packages/${own[1]}`;
    return [own[2] ? `${folder}/src/${own[2]}` : `${folder}/src/index`];
  });
}
const meets = (path, start) => path === start || path.startsWith(`${start}.`) || path.startsWith(`${start}/index.`);

export function likelyCommit(file, commits, read = path => readFileSync(join(root, path), 'utf8'), otherwise) {
  const say = (commit, why) => ({ sha: commit.sha.slice(0, 11), subject: commit.subject, lane: commit.lane, why });
  const own = commits.find(commit => commit.files.includes(file));
  if (own) return say(own, 'changed this file');
  let imports = [];
  try { imports = importsOf(file, read(file)); } catch { /* the file is gone or not in the repository */ }
  const near = commits.find(commit => commit.files.some(path => imports.some(start => meets(path, start))));
  if (near) return say(near, 'changed a file it imports');
  if (otherwise) return otherwise(file); // for a first look, anything farther away is a guess
  const packages = new Set(imports.map(start => /^packages\/(?:plugins\/)?[^/]+\//u.exec(start)?.[0]).filter(Boolean));
  const dependency = commits.find(commit => commit.files.some(path => [...packages].some(start => path.startsWith(start))));
  if (dependency) return say(dependency, 'changed a package it imports');
  return commits.length ? { why: `one of ${commits.length} commits ${commits.at(-1).sha.slice(0, 11)}..${commits[0].sha.slice(0, 11)}` } : undefined;
}

// ---------------------------------------------------------------- the steps
// Each changes its own `entry` of the state and calls `tell` whenever something is finished, so that a stop loses only
// what is running. An entry holds the revision it was read at and { key: { file, text, folder?, since, known, by } }.

/** Installs again only when what decides about dependencies has changed. */
async function install(state, sha) {
  const inputs = "pnpm-lock.yaml pnpm-workspace.yaml patches ':(glob)**/package.json' package.json";
  if (state.installed && existsSync(join(root, 'node_modules/.modules.yaml')) && (await sh(`git diff --quiet ${state.installed} ${sha} -- ${inputs}`)).code === 0) return;
  // The packages' own install scripts refuse outdated generated files, which the generated step repairs.
  const run = await sh('pnpm install --frozen-lockfile', { env: { HAPPIER_INSTALL_SCOPE: 'none' } });
  if (run.code !== 0) throw new Error(`pnpm install: ${run.reason}`);
  needRoom();
  state.installed = sha;
}

async function generated({ entry, sha, tell }) {
  if (entry.sha === sha) return;
  const { writeGenerated } = await import('./generated.mjs');
  const started = Date.now();
  const times = [];
  const { failed, changed } = await writeGenerated({ log: line => { console.error(line); times.push(line); } });
  const longest = times.map(line => /([\d.]+) s  (.+)$/u.exec(line)).sort((a, b) => b[1] - a[1])[0];
  const safe = changed.filter(path => !failed.some(({ writes }) => writes.some(start => path.startsWith(start))));
  if (safe.length) git('add', '--intent-to-add', '--', ...safe);
  const patches = Object.fromEntries(safe.map(path => [path, git('diff', '--binary', '--no-ext-diff', 'HEAD', '--', path)]));
  if (safe.length) git('reset', '--quiet');
  const failures = new Map(failed.map(({ name, reason }) => [`${name}: ${reason}`, { file: /(?:apps|packages|scripts)\/[\w./@-]+\.\w+/u.exec(reason)?.[0], text: `generator ${name}: ${reason}` }]));
  const events = compare(entry, { failures }, sha, 'generated');
  Object.assign(entry, { sha, notes: [`${safe.length} generated files were out of date`, `${Math.round((Date.now() - started) / 1000)} s${longest ? `, longest ${longest[2]} ${longest[1]} s` : ''}`] });
  tell({ events, patches });
}

/** Why something failed: its first line that names an error, and how it ended. */
function tail(output) {
  const told = lines(output.replace(/\u001b\[[\d;]*m/gu, '')).filter(line => !/^\s*at |ELIFECYCLE|^\[typescript\]/u.test(line));
  const cause = told.find(line => /(?:^|\s)\[?\w*Error\]?: |Cannot find |ERR_/u.test(line));
  return [...new Set([...cause ? [cause.trim().slice(0, 250)] : [], ...told.slice(-3)])].join(' | ').slice(0, 400);
}
/** The first line of a failure. When a command failed, what it said last follows that line, and the page is read by everybody. */
function cause(message) {
  const [first = '', ...rest] = lines(message);
  const said = first.startsWith('Command failed') || first.startsWith('Error: Command failed') ? rest.filter(line => !/^\s*at /u.test(line)).slice(-3) : [];
  return [first, ...said].map(line => line.trim().replace(/\w+:\/\/\S+|\b\d+(?:\.\d+){3}(?::\d+)?\b/gu, '[address]').slice(0, 300)).join(' | ');
}
/** Errors that belong to no test. Vitest names them only in its text. */
function strayErrors(output) {
  const [, text = ''] = output.replace(/\u001b\[[\d;]*m/gu, '').split(/^⎯+ Unhandled Errors ⎯+$/mu);
  return text.split(/^⎯+ .+ ⎯+$/mu).slice(1).map(one => {
    const file = /originated in "([^"]+)"|while running test file (\S+?)\.?$/mu.exec(one);
    return { file: file?.[1] ?? file?.[2] ?? '', text: /^Caused by: (.*)$/mu.exec(one)?.[1] ?? lines(one)[0] ?? '' };
  });
}
const WORKER = /\/[^\s"'()]*?\/(?:run\/runs\/[^/]+|installed-[^/]+)\//gu; // a run's own folder, or the packages it shares
const DIAGNOSTIC = /^(?:(.+?)\((\d+),\d+\): )?error (TS\d+): (.*)$/u;

/** The compiler's messages in one output; file names become repository paths, line numbers stay out of the key. */
export function diagnostics(output, folder) {
  const found = new Map();
  for (const line of output.split('\n')) {
    const match = DIAGNOSTIC.exec(line.replace(/\u001b\[[\d;]*m/gu, ''));
    if (!match) continue;
    const file = !match[1] ? `${folder}/tsconfig.json` : match[1].startsWith('/') ? match[1].replace(WORKER, '') : posix.join(folder, match[1]);
    const said = match[4].replace(WORKER, ''); // so that an error stays the same one on another worker
    const key = `${file} ${match[3]} ${said}`;
    found.set(key, { file, times: (found.get(key)?.times ?? 0) + 1, text: `${file}(${match[2] ?? 1}): ${match[3]}: ${said.slice(0, 300)}` });
  }
  return found;
}

const SOURCE = /\.[cm]?[jt]sx?$/u;
const TEST = /\.(?:test|spec)\.[cm]?tsx?$/u;
const legacyTestWait = ({ reason }) => reason === 'wait for the next rounds';
const STACK_TEST = /^apps\/stack\/.*\.test\.mjs$/u;
const TEXT = /\.(?:md|txt|css|svg|png|jpe?g|gif|webp|ico|woff2?|ttf|mp[34]|wav)$/u;
const EVERY = 120; // minutes between two readings of each of the large ones
const FIRST = ['apps/cli', 'apps/server', 'packages/protocol', 'apps/ui'];

/** The packages whose types can differ after a change, `changed` missing means all. A source file reaches what imports it,
 *  file by file, and the packages that name its package. What is neither source nor text (settings, data, a package.json, a
 *  .d.ts file) may reach every package that reads anything of its own. A text changes no types: its own package is enough. */
export function packagesToCheck(packages, changed, importers = new Map()) {
  if (!changed || changed.some(path => /^(?:[^/]+\.(?:json|ya?ml)|patches\/.*|scripts\/workspaces\/.*)$/u.test(path))) return new Set(packages.map(({ folder }) => folder));
  const readers = new Map(packages.map(one => [one.folder, new Set(packages.filter(other => other.uses.includes(one.name)).map(({ folder }) => folder))]));
  for (const [file, others] of importers) for (const other of others) if (packageOf(other) !== packageOf(file)) readers.get(packageOf(file))?.add(packageOf(other));
  const found = new Set(changed.map(packageOf));
  const files = new Set(changed.filter(path => SOURCE.test(path) && !/\.d\.[cm]?ts$/u.test(path)));
  const whole = new Set(changed.filter(path => !files.has(path) && !TEXT.test(path)).map(packageOf));
  for (const file of files) {
    found.add(packageOf(file));
    for (const other of [...importers.get(file) ?? [], ...importers.get(packageOf(file)) ?? []]) files.add(other); // a Set visits what is added on the way
  }
  for (const one of packages) if ([...files].some(file => packageOf(file) === one.folder)) for (const other of packages) if (other.uses.includes(one.name)) whole.add(other.folder);
  for (const folder of whole) for (const other of readers.get(folder) ?? []) whole.add(other);
  return new Set(packages.map(({ folder }) => folder).filter(folder => found.has(folder) || whole.has(folder)));
}

/** Reads the types of one group of large packages (`large`), each as a run on whichever worker has room, or of all others in
 *  one run. The launcher brings the packages and the database clients. */
export async function types({ entry, sha, tell, large }) {
  const { source } = entry; // another loop may set it meanwhile
  const files = lines(git('ls-tree', '-r', '--name-only', sha, 'apps', 'packages'));
  const sources = files.filter(path => SOURCE.test(path));
  const text = importLines(sha);
  const packages = files.filter(path => /^(?:apps|packages|packages\/plugins)\/[^/]+\/package\.json$/u.test(path)).map(path => {
    const manifest = JSON.parse(git('show', `${sha}:${path}`));
    return { folder: posix.dirname(path), name: manifest.name, checked: Boolean(manifest.scripts?.typecheck),
      uses: Object.keys({ ...manifest.dependencies, ...manifest.devDependencies, ...manifest.peerDependencies, ...manifest.optionalDependencies }) };
  });
  delete entry.notRun;
  const known = entry.packages ?? {};
  entry.packages = Object.fromEntries(packages.filter(({ checked }) => checked).map(({ folder }) => [folder, { ...known[folder] }]));
  entry.failures = Object.fromEntries(Object.entries(entry.failures).filter(([, { folder }]) => entry.packages[folder]));
  entry.sha = sha;
  // Each package was read at its own revision. What no change since then can reach is as good as read at this one.
  const changes = new Map();
  let importers;
  const since = from => {
    if (!changes.has(from)) {
      const changed = from === sha ? [] : lines(git('diff', '--no-renames', '--name-only', from, sha));
      // Files that are gone stay in, so that what still imports them is found.
      importers ??= changed.some(path => !TEXT.test(path)) ? importersOf([...new Set([...sources, ...changed.filter(path => SOURCE.test(path) && /^(?:apps|packages)\//u.test(path))])], text) : undefined;
      changes.set(from, { own: new Set(changed.map(packageOf)), reached: packagesToCheck(packages, changed, importers) });
    }
    return changes.get(from);
  };
  let due = [];
  // Of those never read, the ones somebody works on come first.
  const recent = new Set(Object.values(entry.packages).every(one => one.sha) ? [] : lines(git('log', '--since=2 days ago', '--format=', '--name-only', sha, '--', 'apps', 'packages')).map(packageOf));
  for (const [folder, one] of Object.entries(entry.packages).filter(([folder]) => large ? large.includes(folder) : !LARGE.flat().includes(folder))) {
    if (one.sha && !since(one.sha).reached.has(folder)) one.sha = sha;
    else if (large && Date.now() < one.began + EVERY * MINUTE) one.next = one.began + EVERY * MINUTE;
    else if (one.tried !== sha) due.push({ folder, changed: one.sha ? since(one.sha).own.has(folder) : recent.has(folder) });
  }
  if (!due.length) return;
  // Of the large ones the oldest reading comes first. Of the small ones, what may end the run again comes last, and
  // first those with a change of their own, then those never read.
  const last = folder => entry.packages[folder];
  due = due.sort((a, b) => large ? (last(a.folder).began ?? 0) - (last(b.folder).began ?? 0) || large.indexOf(a.folder) - large.indexOf(b.folder)
    : Boolean(last(a.folder).reason) - Boolean(last(b.folder).reason) || b.changed - a.changed || Boolean(last(a.folder).sha) - Boolean(last(b.folder).sha)).map(({ folder }) => folder);
  const finish = (folder, started, run) => {
    const found = diagnostics(run.output, folder);
    // The compiler runner says itself when a project did not get to its end. A failure without any message never got to the compiler.
    const unbuilt = /^\[typecheck-declaration-failure\].*$/mu.exec(run.output)?.[0] ?? /^\[hstack-exec\] (the database clients could not be generated)$/mu.exec(run.output)?.[1];
    const broken = unbuilt ?? /^\[typecheck-failure\] (?!.*reason=compiler-exit).*$/mu.exec(run.output)?.[0];
    const complete = run.code === 0 || (found.size > 0 && !broken && ![75, 124, 137].includes(run.code));
    const from = entry.packages[folder].sha ?? null;
    for (const failure of found.values()) Object.assign(failure, { folder, from });
    // Without the packages it reads, a check reports the gap a thousand times. That is no result.
    if (unbuilt) found.clear();
    const before = perLane(entry, folder);
    const events = compare(entry, { failures: found, keep: failure => !complete || failure.folder !== folder }, sha, 'types', text);
    const change = complete && from ? { before, fresh: perLane(entry, folder, failure => failure.known && failure.since === sha) } : entry.packages[folder].change;
    entry.packages[folder] = { began: started, change, tried: sha, sha: complete ? sha : from, reason: complete ? undefined : broken ?? run.reason, worker: run.worker, seconds: Math.round((Date.now() - started) / 1000), waited: run.waited, prepared: run.prepared,
      projects: [...run.output.matchAll(new RegExp(COMPILED, 'gmu'))]
        .map(([, project, size, time]) => `${basename(project).replace(/^source-tsconfig\.|\.?json$/gu, '') || 'one project'} ${(size / 2 ** 20).toFixed(1)} GB ${Math.round(time / 1000)} s`) };
    const own = Object.values(entry.failures).filter(failure => packageOf(failure.file) === folder && !borrowed(entry, failure));
    const tests = own.filter(inTests).length;
    tell({ events, now: [], notes: complete && APPS.includes(folder) ? { [folder]: `${own.length - tests} different errors in product code, ${tests} in tests at ${sha.slice(0, 11)}${source ? ` (v0.3 up to ${source})` : ''}. List: LANDED-types.txt beside this file, the lines that start with ${folder}/` } : {} });
  };
  if (large) {
    for (const folder of due) {
      tell({ now: [folder] });
      const started = Date.now();
      finish(folder, started, await launch(sha, folder, 'pnpm --silent run typecheck', { minutes: 90, options: `${APPS.includes(folder) ? '--queue-first ' : ''}${MEASURED}` }));
    }
    return;
  }
  const started = Date.now();
  const starts = [];
  const { begun, peak, worker, reason } = await launchAll(sha, `--types ${due.join(' ')}`, { options: MEASURED,
    onStart: i => { starts[i] = Date.now(); tell({ now: [due[i]] }); }, onEnd: (i, run) => finish(due[i], starts[i], run) });
  if (!begun) throw new Error(`the small packages: ${reason}`);
  entry.notes = [`${begun} of ${due.length} small packages in one run on ${worker}, ${Math.round((Date.now() - started) / 1000)} s with waiting, at most ${(peak / 2 ** 30).toFixed(1)} GB of memory`];
  tell({});
}

/** Who imports a file, over all source files. Reading them takes about ten seconds, once in a step. */
export function importersOf(files, read) {
  const stem = file => file.replace(/(?:\.(?:web|native|ios|android))?\.[cm]?[jt]sx?$/u, '');
  const byStem = Map.groupBy(files, stem);
  const importers = new Map();
  for (const file of files) {
    for (const start of importsOf(file, read(file))) {
      for (const target of byStem.get(start) ?? byStem.get(`${start}/index`) ?? (/^apps\/[^/]+$/u.test(start) ? [start] : [])) importers.set(target, [...importers.get(target) ?? [], file]);
    }
  }
  return importers;
}

/** The lines with imports of all files of a revision, without a checkout. */
function importLines(sha) {
  const texts = new Map();
  for (const line of lines(git('grep', '-IE', `(from|import|require|mock)\\(? *(['"]|$)|^ *['"]`, sha, '--', 'apps', 'packages'))) {
    const [, file, text] = /^[^:]+:([^:]+):(.*)$/u.exec(line) ?? [];
    if (SOURCE.test(file)) texts.set(file, `${texts.get(file) ?? ''}${text}\n`);
  }
  return file => texts.get(file) ?? '';
}

// Vitest writes its report to a file, and the launcher deletes the folder: the run prints it at its end.
const RUN_TESTS = 'rm -f "$TMPDIR/report"; VITE_CONFIG_NATIVE_IGNORE_WARNING=true pnpm exec vitest run --reporter=default --reporter=json --outputFile.json="$TMPDIR/report" "$@"; code=$?; cat "$TMPDIR/report"; exit $code';
// The contracts with the database need one: this command starts it in Docker and fills it.
const RUN_DATABASE_TESTS = 'node packages/tests/scripts/run-extended-db-docker.mjs --db postgres --mode contract --contract-report "$TMPDIR/report" "$@"; code=$?; cat "$TMPDIR/report"; exit $code';
/** Runs a command at a revision on whichever worker has room. Waiting for one has no limit, the run itself has. */
async function launch(sha, folder, command, { minutes = 15, options = '' } = {}) {
  const [asked, said] = [Date.now(), []];
  let [placed, checking] = [];
  const { code } = await sh(`apps/stack/bin/hstack-exec --base=${sha} --cwd=${folder} ${options} -- timeout -k 10 ${minutes}m ${command}`, { minutes: 1440, onLine: line => {
    said.push(line);
    if (runningOn(line)) placed = Date.now();
    const first = COMPILED.exec(line);
    if (first) checking ??= Date.now() - first[3];
  } });
  const output = said.join('\n');
  const seconds = (from, to) => from && to && Math.max(0, Math.round((to - from) / 1000));
  return { ...result({ code, output }, minutes, runningOn(output)), waited: seconds(asked, placed), prepared: seconds(placed, checking) };
}
/** What the compiler runner says after each project: its name, its memory, its time. */
const COMPILED = /^\[typescript\] \{"project":"([^"]+)".*"maxRssKiB":(\d+).*"elapsedMs":(\d+)/mu;
const runningOn = output => /^\[hstack-exec\] running on (\S+)/mu.exec(output)?.[1];
function result({ code, output }, minutes, worker) {
  const [reports, said] = [[], []];
  for (const line of lines(output)) (/^\{"(?:numTotalTestSuites|graph)"/u.test(line) ? reports : said).push(line);
  const reason = code === 124 ? `stopped after ${minutes} minutes` : tail(said.join('\n')) || `exit ${code}`;
  return { code, output, worker, reports: reports.map(line => JSON.parse(line)), reason: worker ? `${reason}, on ${worker}` : reason };
}

/** Runs several commands one after the other in one run (`each` there), so that they ask for one place and share the packages
 *  built for them. Each result comes as soon as it is there. When the run ends early, the command it was at gets the reason,
 *  and those behind it are not begun. */
async function launchAll(sha, args, { options = '', onStart, onEnd }) {
  const said = [];
  let [begun, open, peak] = [0, false, 0];
  const run = await sh(`apps/stack/bin/hstack-exec --base=${sha} --cwd=. ${options} -- timeout -k 10 ${LONGEST}m node scripts/landed/check.mjs ${args} 2>&1`, { minutes: 1440, onLine: line => {
    let message = {};
    if (/^\{"(?:start|end)":/u.test(line)) try { message = JSON.parse(line); } catch { return; } // cut off with the connection
    else said.push(line);
    if ('start' in message) { [begun, open] = [message.start + 1, true]; onStart(message.start); }
    if (!('end' in message)) return;
    [open, peak] = [false, message.peak];
    onEnd(message.end, result({ code: message.code, output: [...said, message.output].join('\n') }, message.minutes, runningOn(said.join('\n'))));
  } });
  const ended = result({ code: run.code || 1, output: said.join('\n') }, LONGEST, runningOn(said.join('\n')));
  if (open) onEnd(begun - 1, ended);
  return { ...ended, begun, peak };
}

/** The other end of launchAll. */
async function each(items, minutes) {
  // How much memory the whole run used, and how often something in it was killed for memory. Only Linux says so.
  const group = name => { try { return readFileSync(`/sys/fs/cgroup${/^0::(.*)$/mu.exec(readFileSync('/proc/self/cgroup', 'utf8'))[1]}/${name}`, 'utf8'); } catch { return ''; } };
  const killed = () => Number(/^oom_kill (\d+)$/mu.exec(group('memory.events'))?.[1] ?? 0);
  for (const [i, [folder, command]] of items.entries()) {
    console.log(JSON.stringify({ start: i }));
    const before = killed();
    const { code, output } = await sh(command, { cwd: join(root, folder), minutes });
    const memory = killed() > before;
    console.log(JSON.stringify({ end: i, code: memory ? 137 : code, minutes, peak: Number(group('memory.peak')), output: memory ? `${output}\nOUT OF MEMORY: the system killed a part of it` : output }));
  }
}

const ENTRY_LOADS = 'apps/stack/scripts/perf/entry-load.mjs';
/** Whether every start file still loads. What made one fail is looked for since it last loaded. */
async function entryLoads({ entry, sha, tell, read }) {
  const { code, reports, reason } = await launch(sha, '.', `node ${ENTRY_LOADS}`);
  const failures = new Map();
  const loaded = entry.loaded ??= {};
  const seen = new Set(reports.map(({ graph }) => `start file ${graph}`));
  for (const { graph, entry: start, status, firstFailingModule, loadError } of reports) {
    if (status !== 'failed') { loaded[graph] = sha; continue; }
    const file = (firstFailingModule ?? start).replace(/^.*?\/(?=(?:apps|packages|scripts)\/)/u, '');
    failures.set(`start file ${graph}`, { file, from: loaded[graph] ?? null, text: `${start} does not load: ${file}: ${lines(loadError?.message ?? '')[0]?.slice(0, 300) ?? ''}` });
  }
  const whole = code === 0 || code === 1 && failures.size > 0 && !/Entry loads incomplete/u.test(reason);
  entry.starts = whole ? undefined : `whether every start file loads: ${reason}`;
  if (whole && !failures.size) entry.startsLoaded = { sha, at: Date.now(), count: reports.length };
  tell({ events: compare(entry, { failures, keep: (_, key) => !seen.has(key) }, sha, 'tests', read) });
}

/** Runs edited test files, with another attempt for red or interrupted files. */
export async function tests({ entry, sha, tell }) {
  // Older state recorded all test files, including files the follower never selected.
  if ('files' in entry) { delete entry.files; delete entry.notes; }
  for (const [file, gap] of Object.entries(entry.open ?? {})) {
    if (legacyTestWait(gap)) delete entry.open[file];
  }
  const retry = Object.entries(entry.open ?? {}).filter(([, { next }]) => next === 'round' || next === 'revision').map(([file]) => file);
  const failed = Object.entries(entry.failures).flatMap(([key, { file }]) => !key.startsWith('start file ') && TEST.test(file) ? [file] : []);
  if (entry.sha === sha && !retry.length && !failed.length) return;
  if (!entry.sha) {
    Object.assign(entry, { sha, notRun: ['tests: not run yet, they start with the next change'] });
    return tell();
  }
  const started = Date.now();
  const listed = revision => lines(git('ls-tree', '-r', '--name-only', revision, 'apps', 'packages')).filter(path => SOURCE.test(path));
  const known = new Set(listed(sha));
  let imports;
  const read = file => (imports ??= importLines(sha))(file);
  if (entry.sha !== sha && known.has(ENTRY_LOADS)) {
    tell({ now: ['the start files'] });
    await entryLoads({ entry, sha, tell, read });
  }
  const changed = lines(git('diff', '--no-renames', '--name-only', entry.sha, sha)).filter(file => TEST.test(file) || STACK_TEST.test(file));
  const due = [...new Set([...retry, ...changed, ...failed])].filter(file => known.has(file));
  const open = entry.open = Object.fromEntries(Object.entries(entry.open ?? {}).filter(([file]) => known.has(file)));
  const leave = (group, reason, next) => { for (const file of group) open[file] = { reason, next }; };
  const chosen = due.filter(file => !STACK_TEST.test(file));
  leave(due.filter(file => STACK_TEST.test(file)), 'requires the Node test runner', 'change');
  Object.assign(entry, { at: sha, notes: [], notRun: [], ran: Object.fromEntries(Object.entries(entry.ran ?? {}).filter(([file]) => known.has(file))) });
  const keep = (failure, key) => key.startsWith('start file ') || known.has(failure.file);
  const removed = compare(entry, { failures: new Map(), keep }, sha, 'tests', read);
  if (removed.length) tell({ events: removed });
  if (!chosen.length) entry.notRun.push('tests: no tests ran at this commit');
  // A failure is somebody's only when the same file ran before, or did not exist.
  let before;
  const from = file => entry.ran[file] ?? ((before ??= new Set(listed(entry.sha))).has(file) ? null : entry.sha);
  const ran = new Set();
  // The usual setup leaves integration tests out. A package names the setups for them, one after the other, in its own script.
  const named = new Map();
  const setupsOf = folder => {
    if (!named.has(folder)) named.set(folder, [...(known.has(`${folder}/vitest.config.ts`) && JSON.parse(git('show', `${sha}:${folder}/package.json`)).scripts?.['test:integration:local'] || '').matchAll(/(?:-c|--config)[ =](\S+)/gu)].map(([, setup]) => setup));
    return named.get(folder);
  };
  const kindOf = file => /^apps\/server\/.*\.dbcontract\./u.test(file) ? 'database' : file.includes('.integration.') && setupsOf(packageOf(file)).length ? 'integration' : /^packages\/tests\/suites\/core-e2e\/.*\.slow\.e2e\.test\.ts$/u.test(file) ? 'slow' : 'usual';
  const groups = [...Map.groupBy(chosen, file => `${packageOf(file)} ${kindOf(file)}`).values()].flatMap(all => {
    const folder = packageOf(all[0]);
    const kind = kindOf(all[0]);
    const setups = kind === 'integration' ? setupsOf(folder) : kind === 'slow' ? ['vitest.core.slow.config.ts'] : [known.has(`${folder}/vitest.config.ts`) ? 'vitest.config.ts' : posix.relative(folder, 'vitest.config.ts')];
    const size = kind === 'usual' ? TESTS_AT_ONCE : kind === 'slow' ? 1 : INTEGRATION_AT_ONCE;
    return Array.from({ length: Math.ceil(all.length / size) }, (_, i) => ({ folder, kind, setups, setup: 0, group: all.slice(i * size, (i + 1) * size) }));
  });
  const command = ({ folder, group, setups, setup }) => `sh -c ${quote(RUN_TESTS)} sh --config ${setups[setup]} --maxWorkers=2 --passWithNoTests ${group.map(file => quote(posix.relative(folder, file))).join(' ')}`;
  const finish = ({ folder, group, setups, setup, kind }, { code, output, reports: [report], reason }) => {
    const leftOut = [];
    const seen = new Set();
    const skipped = new Set();
    const failures = new Map();
    if (!report) {
      const ended = Map.groupBy(group, file => output.includes(` ${posix.relative(folder, file)} `));
      leave(ended.get(false) ?? [], reason, 'round');
      leave(ended.get(true) ?? [], `finished, but their run did not: ${reason}`, 'round');
    }
    else {
      const suites = report.testResults;
      const strays = strayErrors(output);
      const belongsTo = (stray, file) => `/${stray.file}`.endsWith(`/${posix.relative(folder, file)}`);
      const unassigned = strays.filter(stray => !group.some(file => belongsTo(stray, file)));
      if (unassigned.length) entry.notRun.push(`tests of ${folder}: ${unassigned.map(({ text }) => cause(text)).join(' | ')}`);
      const healthy = code === 0 || suites.some(suite => suite.status === 'failed') || strays.length > 0;
      // What failed did fail. Nothing else is known, not even that an earlier failure is gone.
      const lost = code === 137 ? `a part of the run was killed: ${reason}` : code === 124 ? reason : healthy ? '' : `no test failed, but the run did: ${reason}`;
      for (const file of group) {
        const suite = suites.find(({ name }) => name.endsWith(`/${file}`));
        const red = (suite?.assertionResults ?? []).filter(({ status }) => status === 'failed');
        if (lost) leave([file], lost, 'round');
        if (lost && !red.length) continue;
        if (!suite) { leftOut.push(file); continue; }
        for (const { status, fullName } of suite.assertionResults) if (!['passed', 'failed'].includes(status)) skipped.add(`${file} ${fullName}`);
        if (suite.status !== 'failed' && !suite.assertionResults.some(({ status }) => status === 'passed')) { leave([file], 'skipped, no test of it ran', 'change'); continue; }
        if (!lost) {
          seen.add(file);
          delete open[file];
          if (suite.assertionResults.some(({ status }) => !['passed', 'failed'].includes(status))) leave([file], 'ran in part, some of its cases did not run', 'part');
        }
        const outside = [...suite.message ? [suite.message] : [], ...strays.filter(stray => belongsTo(stray, file)).map(({ text }) => text)];
        if (outside.length || !red.length && suite.status === 'failed') red.push({ fullName: suite.assertionResults.length ? 'outside its tests' : 'does not load', failureMessages: [outside.map(cause).join(' | ')] });
        for (const { fullName, failureMessages } of red) {
          failures.set(`${file} ${fullName}`, { file, from: from(file), text: `${file}: ${fullName}: ${cause(failureMessages?.[0] ?? '')}` });
        }
      }
    }
    if (leftOut.length && setups[setup + 1]) groups.push({ folder, kind, setups, setup: setup + 1, group: leftOut });
    leave(leftOut, 'the configuration leaves it out', 'change');
    const events = compare(entry, { failures, keep: ({ file }, key) => !seen.has(file) || skipped.has(key) || key.startsWith('start file ') }, sha, 'tests', read);
    for (const file of seen) { ran.add(file); entry.ran[file] = sha; }
    tell({ events, now: [] });
  };
  // Those that only name their test files share one run.
  const together = groups.filter(({ kind }) => kind === 'usual');
  if (together.length) {
    const { begun, reason } = await launchAll(sha, `--tests ${quote(JSON.stringify(together.map(one => [one.folder, command(one)])))}`, { onStart: i => tell({ now: [together[i].folder] }), onEnd: (i, run) => finish(together[i], run) });
    for (const { group } of together.slice(begun)) leave(group, `the run ended before them: ${reason}`, 'round');
  }
  for (const one of groups) { // a group whose first setup leaves files out adds another
    if (one.kind === 'usual') continue;
    tell({ now: [one.folder] });
    finish(one, await (one.kind === 'database'
      ? launch(sha, '.', `sh -c ${quote(RUN_DATABASE_TESTS)} sh ${one.group.map(file => `--contract-file ${quote(posix.relative(one.folder, file))}`).join(' ')}`, { minutes: 45, options: '--required-tools=docker' })
      : launch(sha, one.folder, command(one), { minutes: 45 })));
  }
  Object.assign(entry, { sha, notes: [`${ran.size} test files ran`, `${Math.round((Date.now() - started) / 1000)} s with waiting for a worker`] });
  tell();
}

// ---------------------------------------------------------------- one step on the worker

/** Where to look for the cause of a failure that no earlier run could have seen. */
function firstLook(sha) {
  return spawnSync('git', ['merge-base', '--is-ancestor', FIRST_LOOK, sha], { cwd: root }).status === 0 ? FIRST_LOOK : lines(git('rev-list', '--max-count=300', sha)).at(-1);
}
function lastChange(file) {
  const [sha, subject, lane] = file ? git('log', '-1', '--no-merges', '--format=%h%x02%s%x02%(trailers:key=Lane,valueonly,separator=%x2C)', '--', file).trim().split('\x02') : [];
  return sha ? { sha, subject, lane, why: `last changed this file, before ${FIRST_LOOK}`, before: true } : undefined;
}

/** An error in a file counts from the check of the package the file belongs to. The check of another package reads the file with
 *  its own settings and reports what is no fault there. A package without a check has only the others. */
const borrowed = (entry, { file, folder }) => Boolean(folder && folder !== packageOf(file) && entry.packages?.[packageOf(file)]);
const laneOf = ({ by: commit }) => commit && !commit.before ? commit.lane || 'no Lane' : undefined;
/** How many errors one package's check found, per Lane: [in product code, in tests]. */
function perLane(entry, folder, chosen = () => true) {
  const lanes = {};
  for (const failure of Object.values(entry.failures)) {
    const lane = laneOf(failure);
    if (lane && failure.folder === folder && !borrowed(entry, failure) && chosen(failure)) (lanes[lane] ??= [0, 0])[Number(inTests(failure))] += 1;
  }
  return lanes;
}

/** Replaces the failures of an entry by those of a new run and returns what changed. `keep` names those the run could not see. */
export function compare(entry, { failures, keep }, sha, name, read) {
  const before = entry.failures;
  const events = [];
  const ranges = new Map();
  // Few tests ran before this tool, so most that are red at first have long been. The last landing beside them is a place to ask.
  const beside = new Map();
  const firstRun = file => {
    const folder = posix.dirname(file);
    if (!beside.has(folder)) beside.set(folder, git('log', '-1', '--no-merges', '--format=%h %s [%(trailers:key=Lane,valueonly,separator=%x2C)]', sha, '--', `:(glob)${folder}/*`, ...['test', 'spec', 'testkit', 'integration'].map(kind => `:(exclude,glob)${folder}/*.${kind}.*`)).trim());
    return { why: 'red the first time it ran here', before: true, beside: beside.get(folder) };
  };
  entry.failures = Object.fromEntries(Object.entries(before).filter(([key, failure]) => keep?.(failure, key)));
  for (const [key, { file, text, times, folder, from = entry.sha ?? null }] of failures) {
    // The check of the file's own package takes over what another one came upon first.
    if (before[key] && (before[key].folder === folder || folder !== packageOf(file))) { entry.failures[key] = { ...before[key], text, times, ...name === 'tests' && !before[key].known && file ? { by: firstRun(file) } : {} }; continue; }
    if (!ranges.has(from)) ranges.set(from, commitsSince(from ?? firstLook(sha), sha));
    entry.failures[key] = { file, text, times, folder, since: sha, known: Boolean(from),
      by: !from && name === 'tests' ? firstRun(file) : likelyCommit(file ?? '', ranges.get(from), read, from ? undefined : lastChange) };
    if (from) events.push(`NEW ${name} ${text} <- ${by(entry.failures[key].by)}`);
  }
  for (const [key, { text }] of Object.entries(before)) if (!entry.failures[key]) events.push(`GONE ${name} ${text}`);
  return events;
}
const by = commit => !commit ? 'unknown' : commit.sha ? `${commit.sha} ${commit.subject}${commit.lane ? ` (Lane: ${commit.lane})` : ''}, ${commit.why}` : commit.why;

async function step(name) {
  const stateFile = join(root, '../state.json');
  const state = existsSync(stateFile) ? JSON.parse(readFileSync(stateFile, 'utf8')) : {};
  const entry = state[name] ??= { failures: {} };
  const sha = git('rev-parse', 'HEAD').trim();
  const tell = message => {
    writeFileSync(`${stateFile}.new`, JSON.stringify(state));
    renameSync(`${stateFile}.new`, stateFile);
    process.stdout.write(`${JSON.stringify({ state, ...message })}\n`);
  };
  tell();
  // The floor also holds while a command runs. All of them end with the unit, and what they had not finished is asked for again.
  const watch = setInterval(() => {
    try { needRoom(); } catch (error) {
      clearInterval(watch);
      entry.stopped = error.message;
      tell();
      process.stdout.write('', () => process.exit()); // once everything is sent
    }
  }, 5_000);
  watch.unref();
  try {
    needRoom();
    await install(state, sha);
    await generated({ entry, sha, tell });
    delete entry.stopped;
  } catch (error) {
    entry.stopped = error.message;
  }
  tell();
}

/** Starts a step inside LIMIT, at the newest revision if asked. The unit is named after the folder. One that is still there
 *  belongs to a loop that ended: it is stopped, and what it had finished is in the state file. */
function limited(name, newest) {
  const unit = `landed-check-${basename(dirname(root))}`;
  spawnSync('systemctl', ['--user', 'stop', unit], { stdio: 'ignore' });
  needRoom();
  if (newest) {
    git('fetch', '-q', '--no-tags', 'origin', '+refs/heads/v0.3:refs/remotes/origin/v0.3');
    if (git('rev-parse', 'HEAD') !== git('rev-parse', 'origin/v0.3')) { git('checkout', '-qf', '--detach', 'origin/v0.3'); git('clean', '-fdq'); }
  }
  const temporary = mkdtempSync(join(tmpdir(), 'landed-'));
  const env = { LANDED_CHECK_LIMITED: '1', LANDED_DISK: String(FREE_DISK / 2 ** 30), HSTACK_RUNNING: 'worker', CI: 'true', HAPPIER_TYPESCRIPT_CLI_MEASURE_RSS: '1', PATH: process.env.PATH, TMPDIR: temporary };
  const run = spawnSync('systemd-run', ['--user', '--quiet', '--collect', '--wait', '--pipe', '--slice=happier-jobs.slice', `--unit=${unit}`, ...LIMIT,
    '-p', `WorkingDirectory=${root}`, ...Object.entries(env).flatMap(([key, value]) => ['-E', `${key}=${value}`]), process.execPath, fileURLToPath(import.meta.url), '--step', name], { stdio: 'inherit' });
  rmSync(temporary, { recursive: true, force: true });
  process.exitCode = run.status ?? 1;
}

// ---------------------------------------------------------------- the loop on this host

const STEPS = ['types', 'generated', 'tests'];
const MARK = '\t';
/** One line of a complete list: the failure, how sure the commit is, the commit, its Lane. */
export const row = ({ file, text, by: commit, known, times = 1 }) => [`${text}${times > 1 ? ` (${times} times)` : ''}`, !known ? 'first look' : inTests({ file }) ? 'new in a test' : 'new', commit?.sha ? `${commit.sha.slice(0, 11)} ${commit.subject} [${commit.why}]` : commit?.why ?? 'no commit found', commit?.lane || 'no Lane'].join(MARK);
const clock = time => `${new Date(time).toISOString().slice(0, 16).replace('T', ' ')} UTC`;

const standsStill = ({ since, reason }) => `standing still since ${clock(since)}, ${reason.replace(/\s*\n\s*/gu, ' | ')}`;
const OWN_LINE = 'LANDED (writes this line itself): generated files:';

/** What the time went into, in its order: the way to the first compiler run, each of them, and what is left. */
function took({ seconds, waited, prepared, projects = [], worker }) {
  const split = prepared !== undefined;
  const way = split ? [`waiting for a place ${waited} s`, `copying and preparing ${prepared} s`] : [];
  const rest = seconds - [...way, ...projects].reduce((sum, one) => sum + Number(/ (\d+) s$/u.exec(one)?.[1] ?? 0), 0);
  return [...way, ...projects, ...projects.length && rest > 60 ? [`${split ? 'other work' : 'not split'} ${rest} s`] : [], ...worker ? [`on ${worker}`] : []].join(', ');
}

/** Results are of different ages: what was read at the newest commit, at which older ones, and never. Each with its own errors. */
function apart(name, entry, newest) {
  const [what, done] = name === 'types' ? ['packages', 'read'] : ['test files', 'run'];
  const readAt = name === 'types' ? new Map(Object.entries(entry.packages ?? {}).filter(([, one]) => one.sha).map(([folder, one]) => [folder, one.sha])) : new Map(Object.entries(entry.ran ?? {}));
  const all = Object.keys(entry.packages ?? {}).length;
  const errors = Map.groupBy(Object.entries(entry.failures), ([key, { folder, file }]) => key.startsWith('start file ') ? 'start' : readAt.get(name === 'types' ? folder : file));
  const wrong = sha => errors.get(sha)?.length ?? 0;
  const starts = wrong('start') ? [`start files that do not load: ${wrong('start')}`] : entry.startsLoaded?.sha === newest ? [`all ${entry.startsLoaded.count} start files load`] : [];
  if (!readAt.size && !all) return starts;
  const older = [...Map.groupBy([...readAt.values()].filter(sha => sha !== newest), sha => sha)].map(([sha, { length }]) => [sha, length]).sort((a, b) => b[1] - a[1]);
  const sum = i => older.reduce((total, one) => total + (i ? one[1] : wrong(one[0])), 0);
  const unread = Object.keys(entry.packages ?? {}).filter(folder => !readAt.has(folder));
  const inPart = Object.entries(entry.open ?? {}).filter(([file, { next }]) => next === 'part' && readAt.get(file) === newest).length;
  return [
    `at this commit: ${[...readAt.values()].filter(sha => sha === newest).length}${all ? ` of ${all}` : ''} ${what} ${done}${inPart ? `, ${inPart} of them in part` : ''}, ${wrong(newest)} errors`,
    ...older.length ? [`at older commits: ${sum(1)} ${what}, ${sum(0)} errors (${older.map(([sha, number]) => `${sha.slice(0, 11)}: ${number} ${what}, ${wrong(sha)} errors`).join('; ')})`] : [],
    ...unread.length ? [`never read: ${unread.length} packages (${unread.slice(0, 5).join(', ')}${unread.length > 5 ? ', ...' : ''})${wrong(undefined) ? `, ${wrong(undefined)} errors seen before a check of them ended` : ''}`] : [],
    ...starts,
  ];
}

/** What people read: the state of each step, what is new, and older failures as numbers per folder. */
export function render(state, { running = {}, landing, note, restart }) {
  const out = ['# What has landed on v0.3: generated files, types, tests', '', ...state.still ? [`**Generated files: ${standsStill(state.still)}`.replace(', ', '**, '), ''] : [], ...note ? [note, ''] : []];
  out.push('The follower runs edited or added test files and retries red or interrupted ones. It says nothing about the other tests: whole runs of every package are on GitHub, workflow "CI — Tests" (.github/workflows/tests.yml).', '');
  const active = Object.entries(running).map(([name, { since, now }]) => `${name}${now?.size ? ` of ${[...now].map(([folder, start]) => `${folder} since ${clock(start)}`).join(', ')}` : ` since ${clock(since)}`}`);
  if (active.length) out.push(`Running now: ${active.join('; ')}. Everything below is what was finished before.`, '');
  const gaps = [];
  for (const name of STEPS) {
    const entry = state[name];
    const own = [...entry?.stopped ? [`${name}: ${entry.stopped}`] : [], ...entry?.starts ? [entry.starts] : [], ...entry?.notRun ?? []];
    gaps.push(own);
    if (!entry?.sha) { out.push(`- **${name}**: not run yet`); continue; }
    const open = Object.entries(entry.open ?? {}).filter(([, gap]) => !legacyTestWait(gap));
    for (const [group, files] of Map.groupBy(open, ([file, { reason }]) => `tests of ${packageOf(file)}: ${reason}`)) {
      const names = files.map(([file]) => posix.relative(packageOf(file), file));
      own.push(`${group}: ${names.join(', ')}`);
    }
    const packages = Object.entries(entry.packages ?? {});
    const waiting = packages.filter(([, one]) => one.sha !== entry.sha && !(one.tried === entry.sha && one.reason));
    for (const [folder, { reason, tried }] of packages) if (reason && tried === entry.sha) own.push(`types of ${folder}: ${reason}`);
    if (waiting.length) own.push(`types of ${waiting.length} packages at this revision, they wait for their turn: ${waiting.map(([folder]) => folder).slice(0, 5).join(', ')}${waiting.length > 5 ? ', ...' : ''}`);
    const count = Object.keys(entry.failures).length;
    const newest = entry.at ?? entry.sha;
    const parts = apart(name, entry, newest);
    // A round's files count only once the follower has seen them arrive.
    const missing = name === 'generated' && entry.landed !== entry.sha && (entry.notLanded ?? `what was out of date at ${entry.sha.slice(0, 11)} is not on v0.3 yet, the next complete round makes it again`);
    out.push(`- **${name}**: ${missing ? 'NOT LANDED, ' : ''}${own.length ? 'NOT COMPLETE' : count ? parts.length ? 'NOT GREEN' : `${count} failures` : missing ? 'made' : 'green'} at ${newest.slice(0, 11)}${name === 'types' ? `, which is ${entry.source ?? 'a commit of v0.3'} with its generated files: what landed after that is not in here` : ''}${entry.notes?.length && !(name === 'tests' && 'files' in entry) ? ` (${entry.notes.join(', ')})` : ''}`);
    out.push(...parts.map(part => `  - ${part}`));
    // Nothing else looks at these files, so what is wrong with them stays here until it is repaired.
    if (name === 'generated') out.push(...[missing, ...Object.values(entry.failures).map(({ text }) => text)].filter(Boolean).map(text => `  - ${text.slice(0, 1500)}`));
    // An error counts where its file lives, and once, as in the lists by Lane.
    const errors = Map.groupBy(Object.values(entry.failures).filter(failure => !borrowed(entry, failure)), ({ file }) => packageOf(file));
    const found = (folder, tests) => (errors.get(folder) ?? []).filter(one => inTests(one) === tests);
    const sum = (folder, tests) => found(folder, tests).length;
    const told = (folder, tests) => {
      const places = found(folder, tests).reduce((total, { times = 1 }) => total + times, 0);
      return `${sum(folder, tests)}${places > sum(folder, tests) ? ` (in ${places} places)` : ''}`;
    };
    const reading = new Map(Object.entries(running).flatMap(([key, { now }]) => key.startsWith(name) ? [...now ?? []] : []));
    const shown = packages.filter(([folder, one]) => FIRST.includes(folder) || errors.has(folder) || one.reason || reading.has(folder));
    if (shown.length) out.push('', '| package | different errors in product code | in tests | seconds | memory and time of its compiler runs, worker | read at |', '|---|---|---|---|---|---|');
    const order = ([folder]) => (FIRST.indexOf(folder) + FIRST.length + 1) % (FIRST.length + 1);
    for (const [folder, one] of shown.sort((a, b) => order(a) - order(b) || sum(b[0], false) - sum(a[0], false) || sum(b[0], true) - sum(a[0], true))) {
      const now = reading.has(folder) ? `running since ${clock(reading.get(folder))}` : one.reason && one.tried === entry.sha ? 'NOT COMPLETE, see below' : one.sha ? `${one.sha.slice(0, 11)}${one.next > Date.now() ? `, next reading after ${clock(one.next)}` : ''}` : 'not run yet';
      const counts = one.sha ? `${told(folder, false)} | ${told(folder, true)}` : ' | ';
      out.push(`| ${folder} | ${counts} | ${one.seconds ?? ''} | ${took(one)} | ${now} |`);
    }
    const clean = packages.filter(([folder, one]) => one.sha && !shown.some(([other]) => other === folder)).length;
    if (packages.length) out.push('', `${clean} more packages had no error when they were last read.`, '');
  }
  if (landing && !landing.includes('NOT landed')) out.push(`- ${landing}`);
  const all = STEPS.flatMap(name => Object.values(state[name]?.failures ?? {}).filter(failure => !borrowed(state[name], failure)).map(failure => ({ ...failure, fresh: failure.known && failure.since === (state[name].packages?.[failure.folder]?.sha ?? state[name].sha) })));
  const byLane = (title, list) => {
    if (!list.length) return;
    out.push('', `## ${title} (${list.length})`);
    for (const [lane, own] of [...Map.groupBy(list, ({ by: commit }) => commit?.lane || 'no Lane')].sort(([a], [b]) => a.localeCompare(b))) {
      out.push('', `### ${lane} (${own.length})`, ...own.map(({ text, by: commit }) => `- ${text.slice(0, 220)} <- ${commit?.sha ? `${commit.sha.slice(0, 11)} ${commit.why}` : by(commit)}`));
    }
  };
  byLane('New at this revision', all.filter(failure => failure.fresh));
  if (gaps.flat().length) out.push('', '## Not run', ...gaps.flat().map(gap => `- not run: ${gap}`));
  const older = all.filter(failure => !failure.fresh);
  const near = older.filter(laneOf);
  // What the last reading of each package changed. A Lane without errors stays for as long as it has a change to show.
  const changes = Object.entries(state.types?.packages ?? {}).filter(([, { change }]) => change).map(([folder, { change }]) => ({ ...change, now: perLane(state.types, folder) }));
  const open = Map.groupBy(all.filter(laneOf), laneOf);
  const total = (lane, key, i) => changes.reduce((sum, one) => sum + (one[key][lane]?.[i] ?? 0), 0);
  const count = (lane, i) => (open.get(lane) ?? []).filter(one => Number(inTests(one)) === i).length;
  const told = (lane, i) => {
    const now = count(lane, i);
    const before = now - total(lane, 'now', i) + total(lane, 'before', i);
    const fresh = total(lane, 'fresh', i);
    return `${before === now ? '' : `${before} → `}${now}${fresh ? `, new ${fresh}` : ''}`;
  };
  const lanes = [...new Set([...open.keys(), ...changes.flatMap(({ before }) => Object.keys(before))])];
  if (lanes.length) out.push('', `## Open by Lane: the file or one it imports changed since ${FIRST_LOOK}`, 'The commit is the nearest change, not proof. 57 → 41, new 2: before and after the last reading, and how many of the 41 are new. Those in tests are only in the complete lists.', '',
    '| Lane | in product code | in tests |', '|---|---|---|', ...lanes.sort((a, b) => count(b, 0) - count(a, 0) || count(b, 1) - count(a, 1)).map(lane => `| ${lane} | ${told(lane, 0)} | ${told(lane, 1)} |`));
  byLane('Open in product code, by Lane', near.filter(one => !inTests(one)));
  const firstRuns = [...Map.groupBy(older.filter(({ by: commit }) => commit?.beside !== undefined), ({ file }) => file)];
  if (firstRuns.length) out.push('', `## Tests that were red the first time they ran here (${firstRuns.length} files)`, 'Most have been red for long. The commit is the last landing in the code of the same folder, not proof.', '',
    ...firstRuns.map(([file, [{ text, by: commit }, ...others]]) => `- ${text.slice(0, 400)}${others.length ? ` (and ${others.length} more in this file)` : ''} <- ${commit.beside || 'no code in the same folder'}`));
  const rest = Map.groupBy(older.filter(({ by: commit }) => !commit || commit.before && commit.beside === undefined), ({ file }) => file ? posix.dirname(file).split('/').slice(0, 5).join('/') : 'no file');
  if (rest.size) out.push('', `## Open and nobody's: no change near them since ${FIRST_LOOK}. Number per folder`, ...[...rest].sort((a, b) => b[1].length - a[1].length).map(([folder, list]) => `- ${list.length} ${folder}`));
  const others = Object.values(state.types?.failures ?? {}).filter(failure => borrowed(state.types, failure));
  if (others.length) out.push('', `Left out, because the package's own check does not report them: ${[...Map.groupBy(others, ({ file, folder }) => `in files of ${packageOf(file)} from the check of ${folder}`)].map(([where, list]) => `${list.length} ${where}`).join('; ')}.`);
  if (all.length) out.push('', 'Complete lists beside this file: LANDED-types.txt, LANDED-generated.txt, LANDED-tests.txt (failure, commit, Lane; separated by tabs).');
  return `${[...out, '', restart].join('\n')}\n`;
}

async function follow(folder) {
  const get = name => git('config', '--default', '', '--get', `happier.landed${name}`).trim();
  const steps = (get('Steps') || STEPS.join(' ')).split(' ');
  const lands = get('Lands') === 'generated';
  const restart = 'Restart: `systemctl --user restart landed-check` on the development host; its output: `journalctl --user -u landed-check`.';
  mkdirSync(folder, { recursive: true });
  const write = (name, text) => { writeFileSync(join(folder, `${name}.new`), text); renameSync(join(folder, `${name}.new`), join(folder, name)); };
  // The last known state, so that a restart or an unreachable worker does not look like an empty result.
  const state = existsSync(join(folder, 'landed-state.json')) ? JSON.parse(readFileSync(join(folder, 'landed-state.json'), 'utf8')) : {};
  let landing = '';
  const running = {};
  const publish = () => {
    write('landed-state.json', JSON.stringify(state));
    for (const name of steps) write(`LANDED-${name}.txt`, Object.values(state[name]?.failures ?? {}).filter(failure => !borrowed(state[name], failure)).sort((a, b) => inTests(a) - inTests(b)).map(failure => `${row(failure)}\n`).join(''));
    write('LANDED.md', render(state, { running, landing, note: get('Note'), restart }));
  };
  const heard = (name, { now, events, notes = {} }) => {
    for (const [app, text] of Object.entries(notes)) writeOwnLine(join(folder, 'NOW.md'), `LANDED (writes this line itself): types of ${app}:`, text);
    if (now) running[name].now = new Map(now.map(one => [one, running[name].now?.get(one) ?? Date.now()]));
    if (events?.length) appendFileSync(join(folder, 'LANDED.log'), events.map(event => `${clock(Date.now())} ${event}\n`).join(''));
    publish();
  };
  const local = async (name, step, revision, own = name) => {
    for (;;) {
      const entry = state[name] ??= { failures: {} };
      running[own] = { since: Date.now() };
      try {
        git('fetch', '-q', '--no-tags', 'origin', `+refs/heads/v0.3:${NEWEST}`);
        await step({ entry, sha: revision(), tell: message => heard(own, message ?? {}) });
        delete entry.stopped;
      } catch (error) {
        entry.stopped = error.message;
      }
      delete running[own];
      publish();
      await new Promise(next => setTimeout(next, MINUTE));
    }
  };
  const remote = async name => {
    const [worker, home] = [get('Worker'), get('WorkerDir')];
    for (;;) {
      const started = Date.now();
      running[name] = { since: started };
      publish();
      const errors = join(folder, `landed-${name}.err`);
      const settings = `LANDED_MEMORY=${get('Memory') || '16G'} LANDED_DISK=${get('Disk') || '9'}`;
      const inner = `cd ${home}/repo && export PATH=${home}/bin:$PATH TMPDIR=${home}/tmp ${settings} && exec node scripts/landed/check.mjs --step ${name} newest`;
      let patches;
      const run = await sh(`${worker === 'here' ? 'sh -c' : `ssh -o BatchMode=yes -o ServerAliveInterval=30 ${worker}`} ${quote(inner)} 2>${quote(errors)}`, { minutes: 750, onLine: line => {
        let message;
        try { message = JSON.parse(line); } catch { return; } // cut off with the connection: the next round makes it again
        if (message.state) state[name] = { ...message.state[name], landed: state[name]?.landed, notLanded: undefined };
        patches ??= message.patches;
        heard(name, message);
      } });
      delete running[name];
      if (run.code !== 0) state[name] = { failures: {}, ...state[name], stopped: tail(readFileSync(errors, 'utf8')) || run.reason };
      let still = run.code !== 0 && state[name].stopped;
      if (run.code === 0 && patches) {
        landing = await land(patches, state[name].sha, folder, lands, !Object.keys(state[name].failures).length).catch(error => `generated files NOT landed, the next round tries again: ${error.message}`);
        if (/not landed/iu.test(landing)) state[name].notLanded = `${landing} (${Object.keys(patches).join(', ')})`.replace(/\s*\n\s*/gu, ' | ');
        else state[name].landed = state[name].sha;
        appendFileSync(join(folder, 'LANDED.log'), `${clock(Date.now())} ${landing}\n`);
        if (/NOT landed|stays: /u.test(landing)) still = landing.replace(/\s*\n\s*/gu, ' | ');
      }
      // Everybody builds from these files, so the page begins with it, counted from the end of the last good round.
      if (still) state.still = { since: state.still?.since ?? state.lastGood ?? started, reason: still.slice(0, 1000) };
      else { delete state.still; state.lastGood = Date.now(); }
      writeOwnLine(join(folder, 'NOW.md'), OWN_LINE, state.still && standsStill(state.still)); // gone after a good round
      publish();
      await new Promise(next => setTimeout(next, Math.max(5_000, MINUTE - (Date.now() - started))));
    }
  };
  const loops = { generated: () => remote('generated'), tests: () => local('tests', tests, () => git('rev-parse', NEWEST).trim()),
    // One group that waits long for a place holds up no other.
    types: () => Promise.all([...LARGE, undefined].map(large => local('types', options => types({ ...options, large }), () => {
      const sha = git('ls-remote', '--exit-code', 'origin', CURRENT).split(MARK)[0];
      state.types.source = git('merge-base', NEWEST, sha).slice(0, 11);
      return sha;
    }, large === APPS ? 'types' : large ? `types (${large})` : 'types (small packages)'))) };
  // What Stacks built on a worker is none of the launcher's files, so no run cleans it up.
  const sweep = async worker => {
    for (;;) {
      const run = await sh(`apps/stack/bin/hstack-exec --target=${worker} --base=${NEWEST} -- node --conditions=happier-source --import ./packages/cli-common/registerSourceRuntime.mjs apps/stack/scripts/utils/dev_targets/worker_disk_reclaim.mjs`, { minutes: 60 });
      appendFileSync(join(folder, 'LANDED.log'), `${clock(Date.now())} disk of ${worker}: ${tail(run.output) || run.reason}\n`);
      await new Promise(next => setTimeout(next, 60 * MINUTE));
    }
  };
  await Promise.all([...steps.map(name => loops[name]()), ...get('Sweeps').split(' ').filter(Boolean).map(sweep)]);
}
const quote = text => `'${text.replaceAll("'", "'\\''")}'`;

/** Points CURRENT, on origin and in this checkout where repo-dev reads it, at a source with the generated files made from it.
 *  The landed commit is no such thing: others land source while the files are made. So this makes a commit of its own. The one
 *  before is its second parent, and without force Git only moves the ref forward. */
async function moveCurrent(patches, sha, folder, complete) {
  if (!complete) return `; ${CURRENT} stays: not every generator ran`;
  const patch = join(folder, 'generated.all.patch');
  writeFileSync(patch, Object.values(patches).join(''));
  const run = await sh(`set -e
    git read-tree ${sha}; [ ! -s ${quote(patch)} ] || git apply --cached ${quote(patch)}; tree=$(git write-tree)
    before=$(git ls-remote origin ${CURRENT} | cut -f1)
    if [ -n "$before" ]; then
      git fetch -q --no-tags --no-write-fetch-head origin ${CURRENT}
      [ "$(git rev-parse "$before^{tree}")" != "$tree" ] || { echo "$before"; exit 0; }
    fi
    made=$(printf 'chore(generated): %s with its generated files\n\nLane: LANDED-CHECK\n' ${sha.slice(0, 11)} | git commit-tree "$tree" -p ${sha} \${before:+-p "$before"})
    git push -q --no-follow-tags origin "$made:${CURRENT}"
    git -c core.logAllRefUpdates=always fetch -q --no-tags --no-write-fetch-head --no-auto-maintenance origin ${CURRENT}:${CURRENT}
    echo "$made"`, { env: { GIT_INDEX_FILE: join(folder, 'generated.index') } });
  return run.code === 0 ? `; ${CURRENT} is at ${run.output.trim().slice(-40, -29)}, made of ${sha.slice(0, 11)}` : `; ${CURRENT} stays: ${(run.output.trim() || run.reason).replace(/\s*\n\s*/gu, ' | ').slice(0, 600)}`;
}

/** Lands the generated files that nobody changed since they were made. The next round makes the others again. */
export async function land(patches, sha, folder, really = true, complete = true) {
  const current = really ? await moveCurrent(patches, sha, folder, complete) : '';
  if (!Object.keys(patches).length) return `the generated files were current at ${sha.slice(0, 11)}${current}`;
  git('fetch', '-q', '--no-tags', 'origin', `+refs/heads/v0.3:${NEWEST}`);
  const moved = new Set(lines(git('diff', '--no-renames', '--name-only', sha, NEWEST)));
  const [patch, message] = [join(folder, 'generated.patch'), join(folder, 'generated.message')];
  writeFileSync(message, 'chore(generated): refresh generated files\n\nLane: LANDED-CHECK\n');
  const own = Object.keys(patches).filter(path => !moved.has(path));
  writeFileSync(patch, own.map(path => patches[path]).join(''));
  const dropped = Object.keys(patches).length - own.length;
  const count = `${own.length} generated files made at ${sha.slice(0, 11)}${dropped ? `, without ${dropped} that changed since` : ''}`;
  if (!own.length || !really) return `${count}: not landed${own.length ? ', the patch is generated.patch beside this file' : ''}${current}`;
  // They were written from everything landed up to that revision, so an older line in them may go.
  const merged = own.map(path => `--merged ${quote(`${path}@${sha}`)}`).join(' ');
  const run = await sh(`node ${quote(join(root, 'scripts/git/commitFromPrivateIndex.mjs'))} --message-file ${quote(message)} ${merged} --patch-file ${quote(patch)}`);
  return run.code === 0 ? `${count}: landed ${clock(Date.now())}${current}` : `${count}: NOT landed ${clock(Date.now())}, the next round tries again: ${run.output.trim().slice(0, 1500)}${current}`;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const [mode, value, newest] = process.argv.slice(2);
  try {
    if (mode === '--step' && value === 'generated') await (process.env.LANDED_CHECK_LIMITED ? step : limited)(value, newest === 'newest');
    else if (mode === '--follow' && value) await follow(resolve(value));
    // Inside a run of the launcher.
    else if (mode === '--types' && value) await each(process.argv.slice(3).map(folder => [folder, 'pnpm --silent run typecheck']), 20);
    else if (mode === '--tests' && value) await each(JSON.parse(value), 15);
    else throw new Error(`Usage: ${basename(process.argv[1])} --follow DIR | --step generated [newest]`);
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}
