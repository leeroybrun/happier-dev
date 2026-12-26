#!/usr/bin/env node
// Lands named files, or a patch, on v0.3 from a checkout that many people edit at the same time.
// Each file is merged three ways: its bytes here, the version this checkout started from, and the
// newest landed version. After the push the checkout moves on the same way and keeps every open edit.
import { spawnSync } from 'node:child_process';
import { closeSync, existsSync, linkSync, lstatSync, mkdirSync, mkdtempSync, openSync, readdirSync, readFileSync, readlinkSync, realpathSync, renameSync, rmdirSync, rmSync, writeFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { tmpdir } from 'node:os';
import { dirname, join, posix, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { madeByScript } from '../landed/generated.mjs';

const BRANCH = 'refs/heads/v0.3';
const ORIGIN = 'refs/remotes/origin/v0.3';
const usage = `Usage: node scripts/git/commitFromPrivateIndex.mjs --message-file FILE [--dry-run] [--merged FILE@COMMIT]... (--patch-file PATCH | -- <files>)
       node scripts/git/commitFromPrivateIndex.mjs --catch-up`;

const LANE = /^Lane:\s*(.+?)\s*$/mu;

/** What is at a path, if anything. */
function statOf(path) {
  try { return lstatSync(path); }
  catch (error) { if (error.code === 'ENOENT' || error.code === 'ENOTDIR') return undefined; throw error; }
}

function openRepo(cwd) {
  for (const name of ['GIT_DIR', 'GIT_WORK_TREE', 'GIT_INDEX_FILE', 'GIT_COMMON_DIR', 'GIT_LITERAL_PATHSPECS']) delete process.env[name];
  const raw = (args, { input, index, exits = [0], encoding = 'utf8', at = cwd, literal = true } = {}) => {
    const run = spawnSync('git', args, { cwd: at, input: input && Buffer.from(input), encoding, maxBuffer: 2 ** 31 - 1,
      env: { ...process.env, LC_ALL: 'C', ...(literal && { GIT_LITERAL_PATHSPECS: '1' }), ...(index && { GIT_INDEX_FILE: index }) } });
    if (run.error) throw run.error;
    if (!exits.includes(run.status)) throw Object.assign(new Error(`git ${args[0]}: ${String(run.stderr).trim() || run.signal}`), { status: run.status });
    return run;
  };
  const root = raw(['rev-parse', '--show-toplevel']).stdout.trim();
  const git = (args, options) => raw(args, { at: root, ...options }).stdout;
  const common = git(['rev-parse', '--path-format=absolute', '--git-common-dir']).trim();
  const rev = name => git(['rev-parse', '--verify', '--quiet', `${name}^{commit}`]).trim();
  return { root, common, git, raw: (args, options) => raw(args, { at: root, ...options }), rev };
}

// A version of a file is "<mode> <blob>", or undefined when it does not exist.
const list = text => text.split('\0').filter(Boolean);
const inputPaths = names => names.map(name => `${name}\0`).join('');

function versions({ git }, tree, names) {
  const found = new Map();
  for (let i = 0; i < names.length; i += 500) {
    for (const row of list(git(['ls-tree', '-r', '-z', tree, '--', ...names.slice(i, i + 500)]))) {
      const [meta, name] = row.split('\t');
      const [mode, , blob] = meta.split(' ');
      found.set(name, `${mode} ${blob}`);
    }
  }
  return found;
}

function indexVersions({ git }, index) {
  return new Map(list(git(['ls-files', '-s', '-z'], { index })).map(row => {
    const [meta, name] = row.split('\t');
    return [name, meta.split(' ').slice(0, 2).join(' ')];
  }));
}

/** Whether the file's folder is a real folder of the checkout or doesn't exist yet, and not behind a link. */
function inside({ root }, name) {
  for (let dir = dirname(join(root, name)); ; dir = dirname(dir)) {
    try { return realpathSync(dir) === dir; }
    catch (error) { if (error.code !== 'ENOENT') return false; }
  }
}

/** The files as they are in the checkout now. */
function drafts(repo, names, scratch) {
  const index = join(scratch, 'drafts');
  rmSync(index, { force: true });
  const files = names.filter(name => {
    if (!inside(repo, name)) return false;
    const stat = statOf(join(repo.root, name));
    return stat && !stat.isDirectory();
  });
  if (!files.length) return new Map();
  repo.git(['update-index', '--add', '-z', '--stdin'], { index, input: inputPaths(files) });
  return indexVersions(repo, index);
}

const indexInfo = entries => [...entries].map(([name, version]) =>
  (version ? `${version}\t${name}` : `0 ${'0'.repeat(40)}\t${name}`) + '\0').join('');

function changes({ git }, from, to) {
  const rows = list(git(['diff-tree', '-r', '-z', '--raw', '--no-renames', '--no-abbrev', from, to]));
  const version = (mode, blob) => mode === '000000' ? undefined : `${mode} ${blob}`;
  return Array.from({ length: rows.length / 2 }, (_, i) => {
    const [oldMode, newMode, oldBlob, newBlob] = rows[2 * i].slice(1).split(' ');
    return { name: rows[2 * i + 1], from: version(oldMode, oldBlob), to: version(newMode, newBlob) };
  });
}

const blobOf = version => version.split(' ')[1];

function hunks({ git }, from, to) {
  const diff = git(['diff', '--no-ext-diff', '--no-textconv', '--no-color', '--no-indent-heuristic', '--inter-hunk-context=0', '-U0',
    blobOf(from), blobOf(to)], { encoding: 'latin1' });
  if (/^Binary files /mu.test(diff)) return;
  return [...diff.matchAll(/^@@ -(\d+)(?:,(\d+))? \+(\d+)(?:,(\d+))? @@/gmu)]
    .map(([, oldStart, oldCount = 1, newStart, newCount = 1]) =>
      ({ oldStart: +oldStart, oldCount: +oldCount, newStart: +newStart, newCount: +newCount }));
}

/** Whether the draft surely has every change that landed between base and landed. Git merges what is unclear. */
function contains(repo, draft, base, landed) {
  const landedHunks = hunks(repo, base, landed);
  const edits = hunks(repo, landed, draft);
  if (!landedHunks || !edits) return false;
  const span = (start, count) => count ? [start - 1, start - 1 + count] : [start, start];
  return !landedHunks.some(hunk => edits.some(edit => {
    const [from, to] = span(hunk.newStart, hunk.newCount);
    const [start, end] = span(edit.oldStart, edit.oldCount);
    if (start < to && from < end) return true;
    // Where lines were removed, text the draft has at that place may be those lines, edited.
    return hunk.oldCount > hunk.newCount && edit.newCount > 0 && start <= to && from <= end;
  }));
}

/** The draft plus everything that landed since base. `false` when both changed the same lines. */
function combine(repo, draft, base, landed) {
  if (draft === landed || base === landed) return draft;
  if (draft === base) return landed;
  if (!draft || !base || !landed) return false;
  if ([draft, base, landed].some(version => !version.startsWith('100'))) return false;
  const [draftMode, baseMode, landedMode] = [draft, base, landed].map(version => version.split(' ')[0]);
  const mode = draftMode === baseMode ? landedMode : draftMode;
  if (contains(repo, draft, base, landed)) return `${mode} ${blobOf(draft)}`;
  const dir = mkdtempSync(join(tmpdir(), 'happier-merge-'));
  try {
    const files = [draft, base, landed].map((version, i) => {
      writeFileSync(join(dir, String(i)), repo.git(['cat-file', 'blob', blobOf(version)], { encoding: 'buffer' }));
      return join(dir, String(i));
    });
    // 1 to 127 is the number of conflicts, 255 a file Git cannot merge.
    const merged = repo.raw(['merge-file', '-p', ...files], { encoding: 'buffer', exits: Array.from({ length: 256 }, (_, i) => i) });
    if (merged.status !== 0) return false;
    return `${mode} ${repo.git(['hash-object', '-w', '--stdin'], { input: merged.stdout }).trim()}`;
  } finally { rmSync(dir, { recursive: true, force: true }); }
}

const diffFlags = ['-p', '-U0', '--no-renames', '--full-index', '--first-parent', '--no-ext-diff', '--no-textconv', '--no-color', '--src-prefix=a/', '--dst-prefix=b/'];

/** What a patch changes in each file: line -> how often it came (above 0) or went (below 0). Lines that only moved don't count. */
function changedLines(patch) {
  const files = new Map();
  let lines;
  let blobs;
  let inBody = false;
  const count = (line, n) => {
    const sum = (lines.get(line) ?? 0) + n;
    if (sum) lines.set(line, sum); else lines.delete(line);
  };
  for (const row of patch.split('\n')) {
    if (row.startsWith('diff --git ')) {
      // "diff --git a/<name> b/<name>"
      files.set(row.slice(-(row.length - 16) / 2), lines = new Map());
      inBody = false;
    }
    else if (row.startsWith('@@')) inBody = true;
    else if (inBody) { if (/^[+-].*\S/u.test(row)) count(row.slice(1).trim(), row[0] === '+' ? 1 : -1); }
    else if (row.startsWith('index ')) blobs = row.split(' ')[1].split('..');
    else if (row.startsWith('Binary files ')) { count(`binary file ${blobs[0]}`, -1); count(`binary file ${blobs[1]}`, 1); }
  }
  return files;
}

/**
 * The landings of other Lanes that this one would undo: nothing they changed in a file would be left. An older
 * copy of the file does that, and then always to the newest landings in it, so the last few of two days are enough.
 * Taking out what somebody only added is also ordinary work: that counts for six hours.
 */
function undoneLandings(repo, base, tree, names, message, merged) {
  const { git } = repo;
  if (!names.length) return [];
  const lane = message.match(LANE)?.[1];
  const landings = new Map();
  const last = new Map(names.map(name => [name, new Set()]));
  const log = git(['log', '--first-parent', '--since=2.days', '-z', '--name-only', '--no-renames',
    '--format=%x01%h%x09%ct%x09%(trailers:key=Lane,valueonly,separator=%x2C)%x09%s', base, '--', ...names]);
  for (const entry of log.split('\x01').slice(1)) {
    const [head, ...files] = entry.split(/[\0\n]+/u);
    const [commit, time, by, subject] = head.split('\t');
    if (lane && by.trim() === lane) continue;
    landings.set(commit, { commit, by, subject, minutes: Math.round((Date.now() / 1000 - time) / 60) });
    for (const file of files) {
      const known = merged.get(file);
      if (last.get(file)?.size < 5 && !(known && isAncestor(repo, commit, known))) last.get(file).add(commit);
    }
  }
  const commits = [...landings.keys()].filter(commit => names.some(name => last.get(name).has(commit)));
  if (!commits.length) return [];
  const mine = changedLines(git(['-c', 'core.quotepath=off', 'diff', ...diffFlags, base, tree, '--', ...names]));
  const found = [];
  for (const entry of git(['-c', 'core.quotepath=off', 'show', '--format=%x01%h', ...diffFlags, ...commits, '--', ...names]).split('\x01').slice(1)) {
    const commit = entry.slice(0, entry.indexOf('\n'));
    const changed = changedLines(entry);
    for (const name of names) {
      const lines = last.get(name).has(commit) && changed.get(name);
      const undone = lines?.size && [...lines].every(([line, n]) => (mine.get(name)?.get(line) ?? 0) * -Math.sign(n) >= Math.abs(n));
      const onlyAdded = undone && [...lines.values()].every(n => n > 0);
      if (undone && !(onlyAdded && landings.get(commit).minutes > 360)) found.push({ name, ...landings.get(commit), lines });
    }
  }
  return found;
}

function undoneText(found, base) {
  const files = new Map();
  for (const landing of found) files.set(landing.name, [...files.get(landing.name) ?? [], landing]);
  const text = [...files].map(([name, landings]) => {
    let left = 10;
    return [`  ${name}`, ...landings.flatMap(({ commit, by, minutes, subject, lines }) => {
      const shown = [...lines].slice(0, left);
      left -= shown.length;
      return [`    ${commit} ${subject} (${by || 'no Lane'}, ${minutes} min ago)`,
        ...shown.map(([line, n]) => `      ${n > 0 ? 'would be lost:  ' : 'would come back:'} ${line.slice(0, 160)}`),
        ...(lines.size > shown.length ? [`      and ${lines.size - shown.length} more lines`] : [])];
    })].join('\n');
  });
  return `This would undo what others landed:\n${text.join('\n')}\n`
    + 'An older copy of these files does that. Put your change into the newest v0.3 and land again. Only if these lines shall go: add '
    + `--merged <file>@${base.slice(0, 11)} for each.`;
}

// A file whose open edit conflicts with a landed change keeps its bytes. Its hold remembers which
// landed version the edit started from, so that landing the file later cannot undo that change.
const holdFile = (repo, name) => join(repo.common, 'p03-checkout-holds', createHash('sha256').update(name).digest('hex'));
function holdOf(repo, name) {
  try { return JSON.parse(readFileSync(holdFile(repo, name), 'utf8')).from; }
  catch (error) { if (error.code === 'ENOENT') return undefined; throw error; }
}
function setHold(repo, name, from, to) {
  const file = holdFile(repo, name);
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(`${file}.new`, JSON.stringify({ path: name, from, to }) + '\n');
  renameSync(`${file}.new`, file);
}
/** The held files that only a script writes. */
function heldMadeFiles(repo) {
  const dir = join(repo.common, 'p03-checkout-holds');
  if (!existsSync(dir)) return [];
  return readdirSync(dir).filter(file => !file.endsWith('.new'))
    .map(file => JSON.parse(readFileSync(join(dir, file), 'utf8')).path).filter(madeByScript);
}
const clearHold = (repo, name) => rmSync(holdFile(repo, name), { force: true });

// An editor can save a file at any moment. So a file is never written over: the present one is moved
// aside, and what was really moved decides. Everything lies in .git/p03-swap: "new" has the next
// versions, "old" the files they replace, "gone" the files that go away.
const swapDir = repo => join(repo.common, 'p03-swap');

/** Gives a file one more name, if that name is free. */
function linkFree(file, name) {
  mkdirSync(dirname(name), { recursive: true });
  try { linkSync(file, name); return true; }
  catch (error) { if (error.code === 'EEXIST') return false; throw error; }
}

/** Returns a file that was moved aside. If its place is taken by now, both stay. */
function putBack(repo, aside, name) {
  const place = join(repo.root, name);
  let target = place;
  for (let i = 1; !linkFree(aside, target); i += 1) target = `${place}.saved-${i}`;
  rmSync(aside);
  if (target !== place) console.error(`${name} was saved twice while v0.3 moved on. The other version is in ${relative(repo.root, target)}`);
}

/** After an interruption, returns every file that was moved aside and not replaced yet. */
function recoverSwap(repo) {
  const dir = swapDir(repo);
  if (!existsSync(dir)) return;
  for (const kind of ['old', 'gone']) {
    const top = join(dir, kind);
    if (!existsSync(top)) continue;
    for (const entry of readdirSync(top, { recursive: true, withFileTypes: true })) {
      if (entry.isDirectory()) continue;
      const aside = join(entry.parentPath, entry.name);
      const name = relative(top, aside);
      const next = statOf(join(dir, 'new', name));
      const place = statOf(join(repo.root, name));
      // The next version leaves "new" only when it is in place, and that only after the comparison.
      if (kind === 'old' && place && (!next || next.ino === place.ino)) continue;
      putBack(repo, aside, name);
    }
  }
  rmSync(dir, { recursive: true, force: true });
}

const fingerprint = file => {
  const stat = lstatSync(file);
  return `${stat.size} ${stat.mtimeMs} ${stat.mode}`;
};

/** Whether the file moved aside is exactly this version. */
function isVersion({ git }, file, name, version) {
  const [mode, blob] = version.split(' ');
  const stat = lstatSync(file);
  if (mode !== (stat.isSymbolicLink() ? '120000' : stat.mode & 0o100 ? '100755' : '100644')) return false;
  const bytes = stat.isSymbolicLink() ? Buffer.from(readlinkSync(file)) : readFileSync(file);
  if (createHash('sha1').update(`blob ${bytes.length}\0`).update(bytes).digest('hex') === blob) return true;
  // Git may store a file in another form than it has here, such as with other line ends.
  return !stat.isSymbolicLink() && git(['hash-object', '--stdin', '--path', name], { input: bytes }).trim() === blob;
}

/**
 * Replaces files whose present version is still `draft`, and returns the names of those that were.
 * `blocked` gets the names whose place cannot take a file.
 */
function swap(repo, files, scratch, blocked) {
  const { root, git } = repo;
  const dir = swapDir(repo);
  const index = join(scratch, 'write');
  rmSync(index, { force: true });
  const present = files.filter(file => file.next);
  if (present.length) {
    git(['update-index', '-z', '--index-info'], { index, input: indexInfo(present.map(({ name, next }) => [name, next])) });
    git(['checkout-index', '-z', '--stdin', `--prefix=${join(dir, 'new')}/`], { index, input: inputPaths(present.map(file => file.name)) });
  }
  const done = new Set();
  const replaced = [];
  // Files that go away come first: a folder may become a file, or a file a folder.
  for (const { name, draft, next } of [...files.filter(file => !file.next), ...present]) {
    const place = join(root, name);
    const aside = join(dir, next ? 'old' : 'gone', name);
    if (draft) {
      mkdirSync(dirname(aside), { recursive: true });
      try { renameSync(place, aside); }
      catch (error) { if (error.code === 'ENOENT' || error.code === 'ENOTDIR') continue; throw error; }
      if (lstatSync(aside).isDirectory()) { renameSync(aside, place); continue; }
      const seen = fingerprint(aside);
      if (!isVersion(repo, aside, name, draft)) { putBack(repo, aside, name); continue; }
      replaced.push({ name, aside, seen });
    }
    if (next) {
      if (!inside(repo, name) || statOf(place)?.isDirectory()) { blocked.push(name); continue; }
      const file = join(dir, 'new', name);
      if (!linkFree(file, place)) continue; // Saved again meanwhile: that version is the draft now.
      rmSync(file);
    } else {
      for (let parent = dirname(place); parent !== root; parent = dirname(parent)) {
        try { rmdirSync(parent); } catch { break; }
      }
    }
    done.add(name);
  }
  // Somebody who had the old file open may have written to it after the comparison.
  for (const { name, aside, seen } of replaced) if (fingerprint(aside) !== seen) putBack(repo, aside, name);
  rmSync(dir, { recursive: true, force: true });
  return done;
}

/** Moves the checkout from its HEAD to a landed commit. Can be repeated after an interruption. */
function advance(repo, to, scratch, merged = new Map(), from = repo.rev('HEAD')) {
  const { git } = repo;
  const all = from === to ? [] : changes(repo, from, to);
  const moving = new Set(all.map(row => row.name));
  const left = heldMadeFiles(repo).filter(name => !moving.has(name));
  if (left.length) all.push(...[...versions(repo, to, left)].map(([name, landed]) => ({ name, from: landed, to: landed })));
  if (!all.length && from === to) return;
  const held = [];
  for (let rows = all, round = 1; rows.length; round += 1) {
    const here = drafts(repo, rows.map(row => row.name), scratch);
    const hold = (name, start) => { setHold(repo, name, start ?? from, to); held.push(name); };
    const files = [];
    const starts = new Map();
    for (const { name, from: old, to: landed } of rows) {
      const draft = here.get(name);
      const start = merged.get(name) ?? holdOf(repo, name);
      const base = start ? versions(repo, start, [name]).get(name) : old;
      let next = combine(repo, draft, base, landed);
      // An old copy of a file that only a script writes holds nobody's work.
      if (next === false && madeByScript(name)) next = landed;
      // A file that never comes to rest waits for its author.
      if (next === false || round > 20) hold(name, start);
      else if (next !== draft) { files.push({ name, draft, next }); starts.set(name, start); }
      else if (start) clearHold(repo, name);
    }
    const blocked = [];
    const done = files.length ? swap(repo, files, scratch, blocked) : new Set();
    for (const name of blocked) hold(name, starts.get(name));
    for (const name of done) if (starts.get(name)) clearHold(repo, name);
    // Somebody saved the others since they were read. Look at those again.
    rows = rows.filter(({ name }) => starts.has(name) && !done.has(name) && !blocked.includes(name));
  }
  // Staged changes of others stay staged.
  const names = all.map(row => row.name);
  for (let attempt = 0; ; attempt += 1) {
    try {
      const staged = new Map();
      for (let i = 0; i < names.length; i += 500) {
        for (const row of list(git(['ls-files', '-s', '-z', '--', ...names.slice(i, i + 500)]))) {
          const [meta, name] = row.split('\t');
          staged.set(name, meta.split(' ').slice(0, 2).join(' '));
        }
      }
      const follow = all.filter(({ name, from: old }) => staged.get(name) === old).map(({ name, to: landed }) => [name, landed]);
      if (follow.length) git(['update-index', '--add', '-z', '--index-info'], { input: indexInfo(follow) });
      break;
    } catch (error) {
      if (attempt === 50 || !/index\.lock/u.test(error.message)) throw error;
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 200);
    }
  }
  if (repo.rev('HEAD') !== to) git(['update-ref', '-m', 'follow v0.3', 'HEAD', to, from]);
  if (held.length) {
    console.error(`These files keep an open edit to lines that also changed in v0.3:\n${held.map(name => `  ${name}`).join('\n')}`);
  }
}

const SECRET = /\bsk-ant-[\w-]{24,}|\bgh[pousr]_[A-Za-z0-9]{36}\b|\bgithub_pat_\w{50,}|\bAKIA(?!\w*EXAMPLE)[0-9A-Z]{16}\b|\bxox[abpr]-[0-9A-Za-z-]{20,}|\bsk_live_[0-9A-Za-z]{20,}|\bsk-proj-[\w-]{40,}/u;
const KEY_BODY = /-----BEGIN [A-Z ]*PRIVATE KEY-----(?:\\n|\n)?\+?[A-Za-z0-9+/=]{40,}/u;
const AI_AUTHOR = /^co-authored-by:.*\b(?:claude|anthropic|codex|openai|gpt|copilot|cursor|gemini)\b|generated with .*claude/imu;
const MIGRATION = /^(apps\/server\/prisma\/(?:(?:mysql|sqlite)\/)?migrations\/[^/]+)\//u;

function problems(repo, { base, tree, rows, message }) {
  const { git, root } = repo;
  const found = [];
  if (AI_AUTHOR.test(message)) found.push('The message names an AI as author. Remove that line.');
  for (const { name } of rows) if (/^\.project(?:\/|$)/u.test(name)) found.push(`${name}: .project is never landed`);

  if (!/^Migration-Consolidation: approved$/mu.test(message)) {
    const folders = [...new Set(rows.map(({ name }) => MIGRATION.exec(name)?.[1]).filter(Boolean))];
    if (folders.length) {
      const landed = [...versions(repo, base, folders).keys()].map(name => MIGRATION.exec(name)[1]);
      for (const folder of new Set(landed)) found.push(`${folder}: a landed migration does not change. Add a new one.`);
    }
  }

  let file = '';
  let added = '';
  const flush = () => {
    if (SECRET.test(added) || KEY_BODY.test(added)) found.push(`${file}: looks like a real key or token. In a test, build it from two strings.`);
    if (/^\+<{7} /mu.test(added) && /^\+>{7} /mu.test(added)) found.push(`${file}: has conflict markers`);
    added = '';
  };
  for (const line of git(['diff-tree', '-r', '-p', '-U0', '--no-renames', '--no-ext-diff', '--no-textconv', '--no-color', base, tree]).split('\n')) {
    if (line.startsWith('+++ ')) { flush(); file = line.slice(6); } else if (line[0] === '+') added += line + '\n';
  }
  flush();

  // A new file that a landed file imports but that nobody named.
  const sources = rows.filter(row => row.to && /\.[cm]?[jt]sx?$/u.test(row.name));
  if (sources.length) {
    const landed = new Set(list(git(['ls-tree', '-r', '-z', '--name-only', tree])));
    const missing = new Map();
    const text = readBlobs(repo, sources.map(row => blobOf(row.to)));
    sources.forEach(({ name }, i) => {
      for (const [, specifier] of text[i].matchAll(/(?:\bfrom|\bimport|\brequire)\s*\(?\s*['"](\.{1,2}\/[^'"]+)['"]/gu)) {
        const target = posix.join(posix.dirname(name), specifier);
        const stem = target.replace(/\.([cm]?)jsx?$/u, '');
        const candidates = [target, ...[target, stem, `${target}/index`].flatMap(path =>
          ['.ts', '.tsx', '.mts', '.cts', '.js', '.mjs', '.cjs', '.json'].map(extension => path + extension))];
        if (candidates.some(path => landed.has(path))) continue;
        const local = candidates.find(path => statOf(join(root, path))?.isFile());
        if (local) missing.set(local, name);
      }
    });
    if (missing.size) {
      const ignored = new Set(list(repo.raw(['check-ignore', '-z', '--stdin'],
        { input: inputPaths([...missing.keys()]), exits: [0, 1], literal: false }).stdout));
      for (const [path, importer] of missing) if (!ignored.has(path)) found.push(`${path}: imported by ${importer}, but not landed. Name it too.`);
    }
  }

  const manifests = rows.filter(row => row.to && /^(?:(?:apps|packages)\/.+\/)?package\.json$/u.test(row.name));
  if (manifests.length) {
    const lock = git(['show', `${tree}:pnpm-lock.yaml`], { exits: [0, 128] });
    for (const { name, from, to } of manifests) {
      const names = version => {
        const manifest = version ? JSON.parse(git(['cat-file', 'blob', blobOf(version)])) : {};
        return Object.keys({ ...manifest.dependencies, ...manifest.devDependencies, ...manifest.optionalDependencies });
      };
      const dir = posix.dirname(name).replace(/[.*+?^${}()|[\]\\]/gu, '\\$&');
      const importer = new RegExp(`^  '?${dir}'?:(?: \\{\\})?\\n((?:    .*\\n|\\n(?=    ))*)`, 'mu').exec(lock)?.[1];
      const before = new Set(names(from));
      const fresh = names(to).filter(dependency => !before.has(dependency));
      if (!lock || (from && !fresh.length)) continue;
      if (importer === undefined) { if (/^(?:apps|packages(?:\/plugins)?)\/[^/]+\/package\.json$/u.test(name)) found.push(`${name}: pnpm-lock.yaml does not know this package. Run pnpm install --lockfile-only and land both.`); continue; }
      for (const dependency of fresh) {
        if (!importer.includes(`      ${dependency}:\n`) && !importer.includes(`      '${dependency}':\n`)) found.push(`${name}: ${dependency} is missing in pnpm-lock.yaml. Run pnpm install --lockfile-only and land both.`);
      }
    }
  }
  return found;
}

function readBlobs({ git }, blobs) {
  const out = git(['cat-file', '--batch'], { input: blobs.join('\n') + '\n', encoding: 'buffer' });
  let at = 0;
  return blobs.map(() => {
    const end = out.indexOf(10, at);
    const size = Number(out.toString('latin1', at, end).split(' ')[2]);
    at = end + size + 2;
    return out.toString('utf8', end + 1, end + 1 + size);
  });
}

function withLock(repo, run) {
  const scratch = mkdtempSync(join(tmpdir(), 'happier-land-'));
  const fd = openSync(join(repo.common, 'p03-commit-partial.lock'), 'a');
  try {
    // The kernel releases the lock when this process ends, however it ends.
    if (process.platform === 'linux') {
      const lock = spawnSync('flock', ['3'], { stdio: ['ignore', 'ignore', 'inherit', fd] });
      if (lock.status !== 0) throw new Error('Could not lock the checkout for landing');
    }
    recoverSwap(repo);
    return run(scratch);
  } finally {
    closeSync(fd);
    rmSync(scratch, { recursive: true, force: true });
  }
}

const fetchTip = repo => {
  repo.git(['fetch', '--quiet', '--no-tags', '--no-write-fetch-head', '--no-auto-maintenance', 'origin', `+${BRANCH}:${ORIGIN}`]);
  return repo.rev(ORIGIN);
};
const follows = repo => repo.raw(['symbolic-ref', '--quiet', 'HEAD'], { exits: [0, 1] }).stdout.trim() === BRANCH;
const isAncestor = (repo, older, newer) => repo.raw(['merge-base', '--is-ancestor', older, newer], { exits: [0, 1] }).status === 0;
const startOf = (repo, name, merged) => (merged.get(name) ?? holdOf(repo, name) ?? repo.rev('HEAD')).slice(0, 11);
const conflict = (repo, names, base, merged) => new Error(`Lines you changed also changed in v0.3:\n${names.map(name =>
  `  ${name}   see: git diff ${startOf(repo, name, merged)} ${base.slice(0, 11)} -- ${name}`).join('\n')}\nPut both changes in the file, then land again with --merged <file>@${base.slice(0, 11)} for each.`);

/** `<file>@<commit>`: the file here already has everything that had landed in it up to that commit of v0.3. */
function mergedWith(repo, entries, base) {
  return new Map(entries.map(entry => {
    const at = entry.lastIndexOf('@');
    if (at < 1) throw new Error(`Write --merged ${entry}@<commit>, with the commit of v0.3 you merged with. The refusal names it.`);
    const commit = repo.raw(['rev-parse', '--verify', '--quiet', `${entry.slice(at + 1)}^{commit}`], { exits: [0, 1, 128] }).stdout.trim();
    if (!commit || !isAncestor(repo, commit, base)) throw new Error(`--merged ${entry}: that commit is not on v0.3`);
    return [entry.slice(0, at), commit];
  }));
}

/** The check after landing reads an app's types about every two hours; the Lane hears of its new errors at its next landing. */
function tellTypeErrors({ common }, message) {
  const found = join(dirname(common), '.project/tmp/P03-ASSESS-1223/LANDED-types.txt');
  const lane = message.match(LANE)?.[1];
  if (!lane || !existsSync(found)) return;
  const own = readFileSync(found, 'utf8').split('\n').map(row => row.split('\t')).filter(([, since, , by]) => since === 'new' && by === lane);
  if (own.length) console.error([`${lane} has ${own.length} new type error(s) in product code as last read. Repair them first, unless a later landing did:`,
    ...own.slice(0, 5).map(([text, , commit]) => `  ${text.slice(0, 200)} <- ${commit}`), ...own.length > 5 ? [`  All: ${found}`] : []].join('\n'));
}

export function land({ cwd = process.cwd(), paths = [], patchFile, messageFile, merged: mergedFiles = [], dry = false }) {
  const repo = openRepo(cwd);
  const { git, rev } = repo;
  const message = readFileSync(messageFile, 'utf8');
  if (!message.trim()) throw new Error('The message is empty');
  if (!paths.length === !patchFile) throw new Error(usage);
  for (const name of paths) {
    if (name.startsWith('/') || posix.normalize(name) !== name || name.startsWith('../')) throw new Error(`${name}: name files from the top of the repository`);
    if (statOf(join(repo.root, name))?.isDirectory()) throw new Error(`${name}: name the files, not the folder`);
  }
  return withLock(repo, scratch => {
    let base = repo.raw(['rev-parse', '--verify', '--quiet', ORIGIN], { exits: [0, 1] }).stdout.trim() || fetchTip(repo);
    const merged = mergedWith(repo, mergedFiles, base);
    for (;;) {
      const head = rev('HEAD');
      if (!isAncestor(repo, head, base)) {
        const fetched = fetchTip(repo);
        if (fetched === base) throw new Error(`This checkout has commits that are not on origin (${head.slice(0, 11)}). Land files, not local commits.`);
        base = fetched;
        continue;
      }
      const index = join(scratch, 'land');
      git(['read-tree', base], { index });
      if (patchFile) {
        try { git(['apply', '--cached', '--3way', '--whitespace=nowarn', '--', patchFile], { index }); }
        catch (error) { throw new Error(`The patch does not fit the newest v0.3 (${base.slice(0, 11)}):\n${error.message}`); }
      } else {
        const here = drafts(repo, paths, scratch);
        const [start, landed] = [head, base].map(tree => versions(repo, tree, paths));
        const conflicts = [];
        const next = paths.map(name => {
          const hold = merged.get(name) ?? holdOf(repo, name);
          const old = hold ? versions(repo, hold, [name]).get(name) : start.get(name);
          const version = combine(repo, here.get(name), old, landed.get(name));
          if (version === false) conflicts.push(name);
          else if (!version && !old && !landed.get(name)) throw new Error(`${name}: no such file`);
          return [name, version];
        });
        if (conflicts.length) throw conflict(repo, conflicts, base, merged);
        git(['update-index', '--add', '-z', '--index-info'], { index, input: indexInfo(next) });
      }
      const tree = git(['write-tree'], { index }).trim();
      const rows = changes(repo, base, tree);
      if (!rows.length) throw new Error('Nothing to land: v0.3 already has this');
      if (patchFile) {
        const held = rows.filter(row => {
          const hold = merged.get(row.name) ?? holdOf(repo, row.name);
          const old = hold && versions(repo, hold, [row.name]).get(row.name);
          return hold && old !== row.from && !(row.to && row.from && old && contains(repo, row.to, old, row.from));
        });
        if (held.length) throw conflict(repo, held.map(row => row.name), base, merged);
      }
      const undone = undoneLandings(repo, base, tree, rows.map(row => row.name), message, merged);
      if (undone.length) throw new Error(undoneText(undone, base));
      const found = problems(repo, { base, tree, rows, message });
      if (found.length) throw new Error(`Not landed:\n${found.map(line => `  ${line}`).join('\n')}`);
      const commit = git(['commit-tree', tree, '-p', base, '-F', resolve(messageFile)]).trim();
      if (dry) return commit;
      try { git(['push', '--quiet', '--no-follow-tags', 'origin', `${commit}:${BRANCH}`]); }
      catch (error) {
        const tip = fetchTip(repo);
        if (tip === base) throw error;
        // Somebody landed from another checkout first. Merge with that, too.
        if (tip !== commit) { base = tip; continue; }
      }
      git(['update-ref', ORIGIN, commit]);
      console.error(`Landed ${commit.slice(0, 11)}: ${rows.length} file(s)`);
      if (follows(repo)) advance(repo, commit, scratch, patchFile ? undefined : merged);
      tellTypeErrors(repo, message);
      return commit;
    }
  });
}

/** Brings a checkout of v0.3 to the newest landed version. */
export function catchUp(cwd = process.cwd()) {
  const repo = openRepo(cwd);
  if (!follows(repo)) throw new Error('Only a checkout of v0.3 can follow origin');
  return withLock(repo, scratch => {
    const head = repo.rev('HEAD');
    const tip = fetchTip(repo);
    if (!isAncestor(repo, head, tip)) throw new Error(`This checkout has commits that are not on origin (${head.slice(0, 11)})`);
    advance(repo, tip, scratch);
    return head !== tip;
  });
}

function main(args) {
  if (args.length === 1 && args[0] === '--catch-up') {
    catchUp();
    return;
  }
  const options = { paths: [], merged: [] };
  for (let i = 0; i < args.length; i += 1) {
    const arg = args[i];
    if (arg === '--message-file') options.messageFile = resolve(args[++i]);
    else if (arg === '--patch-file') options.patchFile = resolve(args[++i]);
    else if (arg === '--merged') options.merged.push(args[++i]);
    else if (arg === '--dry-run' || arg === '--dry') options.dry = true;
    else if (arg === '--queue-first') continue; // Written in many notes. There is no queue any more.
    else if (arg === '--base') i += 1; // The merge finds the base itself.
    else if (arg === '--') { options.paths = args.slice(i + 1); break; } else throw new Error(usage);
  }
  if (!options.messageFile) throw new Error(usage);
  console.log(land(options));
}

if (process.argv[1] && fileURLToPath(import.meta.url) === resolve(process.argv[1])) {
  try { main(process.argv.slice(2)); } catch (error) { console.error(error.message); process.exitCode = 1; }
}
