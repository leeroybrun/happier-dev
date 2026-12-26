import {
  chmodSync,
  closeSync,
  constants,
  fstatSync,
  fsyncSync,
  lstatSync,
  mkdirSync,
  openSync,
  readFileSync,
  type Stats,
} from 'node:fs';
import {
  chmod,
  link,
  lstat,
  mkdir,
  mkdtemp,
  open,
  readdir,
  rename,
  rm,
  type FileHandle,
} from 'node:fs/promises';
import { randomUUID } from 'node:crypto';
import { basename, dirname, join, resolve } from 'node:path';

import {
  createWindowsProtectedAclBoundary,
  createWindowsProtectedAclBoundarySync,
  type WindowsProtectedAclBoundary,
  type WindowsProtectedAclBoundarySync,
  type WindowsProtectedAclCommandResult,
  type WindowsProtectedAclCommandRunner,
  type WindowsProtectedPathKind,
} from '@happier-dev/cli-common/fs/windowsProtectedAcl';

export type ProtectedLocalStateKind = WindowsProtectedPathKind;
export type WindowsProtectedLocalStateCommandResult = WindowsProtectedAclCommandResult;
export type WindowsProtectedLocalStateCommandRunner = WindowsProtectedAclCommandRunner;
export type WindowsProtectedLocalStateAclBoundary = WindowsProtectedAclBoundary;
export type WindowsProtectedLocalStateAclBoundarySync = WindowsProtectedAclBoundarySync;
export const createWindowsProtectedLocalStateAclBoundary = createWindowsProtectedAclBoundary;
export const createWindowsProtectedLocalStateAclBoundarySync = createWindowsProtectedAclBoundarySync;

/**
 * Who owns the protected shape of a path that already exists when a call runs.
 *
 * - `admitted` (default): the path must already carry the protected shape. This
 *   call never repairs it, so a wrong shape surfaces the placement bug that
 *   produced it instead of being silently masked.
 * - `owned`: this call owns the path. A pre-existing path must still pass the
 *   identity checks — not a symbolic link, the expected kind, owned by this user
 *   on POSIX — after which the protected shape is re-applied rather than
 *   refused. Callers that create and maintain their own private state use this so
 *   a directory left looser by an older release, or a file this call is about to
 *   replace wholesale, cannot wedge them.
 */
export type ProtectedLocalStateAuthority = 'admitted' | 'owned';

export type ProtectedLocalStateOptions = Readonly<{
  platform?: NodeJS.Platform;
  expectedUid?: number;
  windowsAclBoundary?: WindowsProtectedLocalStateAclBoundary;
  windowsAclBoundarySync?: WindowsProtectedLocalStateAclBoundarySync;
  authority?: ProtectedLocalStateAuthority;
  /** Read an atomically published snapshot even if publication wins the race to open it. */
  atomicSnapshot?: boolean;
}>;

export type ProtectedLocalStateWriteOptions = ProtectedLocalStateOptions & Readonly<{
  /** Allows the newest writes to be lost on machine power failure. */
  durability?: 'cache';
}>;

let defaultWindowsAclBoundary: WindowsProtectedLocalStateAclBoundary | null = null;
let defaultWindowsAclBoundarySync: WindowsProtectedLocalStateAclBoundarySync | null = null;

function isErrno(error: unknown, code: string): boolean {
  return typeof error === 'object'
    && error !== null
    && 'code' in error
    && (error as NodeJS.ErrnoException).code === code;
}

function resolvePlatform(options: ProtectedLocalStateOptions): NodeJS.Platform {
  return options.platform ?? process.platform;
}

function resolveWindowsAclBoundary(
  options: ProtectedLocalStateOptions,
): WindowsProtectedLocalStateAclBoundary {
  if (options.windowsAclBoundary) return options.windowsAclBoundary;
  defaultWindowsAclBoundary ??= createWindowsProtectedLocalStateAclBoundary();
  return defaultWindowsAclBoundary;
}

function resolveWindowsAclBoundarySync(
  options: ProtectedLocalStateOptions,
): WindowsProtectedLocalStateAclBoundarySync {
  if (options.windowsAclBoundarySync) return options.windowsAclBoundarySync;
  defaultWindowsAclBoundarySync ??= createWindowsProtectedLocalStateAclBoundarySync();
  return defaultWindowsAclBoundarySync;
}

function resolveExpectedUid(options: ProtectedLocalStateOptions): number {
  if (options.expectedUid !== undefined) return options.expectedUid;
  const uid = process.getuid?.();
  if (uid === undefined) {
    throw new Error('POSIX protected local state requires a current process UID');
  }
  return uid;
}

const FORBIDDEN_POSIX_BITS = 0o077;

function resolveAuthority(options: ProtectedLocalStateOptions): ProtectedLocalStateAuthority {
  return options.authority ?? 'admitted';
}

function validateStats(params: Readonly<{
  stats: Stats;
  kind: ProtectedLocalStateKind;
  platform: NodeJS.Platform;
  expectedUid?: number;
  verifyPermissions?: boolean;
  allowDirectoryTraversal?: boolean;
}>): void {
  if (params.stats.isSymbolicLink()) {
    throw new Error('Protected local state must not be a symbolic link');
  }
  if (params.kind === 'directory' ? !params.stats.isDirectory() : !params.stats.isFile()) {
    throw new Error(`Protected local state must be a regular ${params.kind}`);
  }
  if (params.platform !== 'win32') {
    if (Number(params.stats.uid) !== params.expectedUid) {
      throw new Error('Protected local state has an unexpected owner UID');
    }
    if (
      params.verifyPermissions !== false
      && (Number(params.stats.mode) & (params.kind === 'directory' && params.allowDirectoryTraversal
        ? FORBIDDEN_POSIX_BITS & ~0o010 : FORBIDDEN_POSIX_BITS)) !== 0
    ) {
      throw new Error('Protected local state has unsafe group/world permissions');
    }
  }
}

async function fsyncDirectory(path: string, platform: NodeJS.Platform): Promise<void> {
  if (platform === 'win32') return;
  const handle = await open(path, 'r');
  try {
    await handle.sync();
  } finally {
    await handle.close();
  }
}

async function syncVerifiedPublicationDirectory(path: string, platform: NodeJS.Platform): Promise<void> {
  try {
    await fsyncDirectory(dirname(path), platform);
  } catch {
    process.emitWarning('Could not sync the parent of verified protected local state', {
      code: 'HAPPIER_PROTECTED_LOCAL_STATE_SYNC_FAILED',
    });
  }
}

function fsyncDirectorySync(path: string, platform: NodeJS.Platform): void {
  if (platform === 'win32') return;
  const descriptor = openSync(path, 'r');
  try {
    fsyncSync(descriptor);
  } finally {
    closeSync(descriptor);
  }
}

async function assertProtectedPath(
  path: string,
  kind: ProtectedLocalStateKind,
  options: ProtectedLocalStateOptions,
  allowDirectoryTraversal = false,
): Promise<Awaited<ReturnType<typeof lstat>>> {
  const platform = resolvePlatform(options);
  const stats = await lstat(path);
  validateStats({
    stats,
    kind,
    platform,
    expectedUid: platform === 'win32' ? undefined : resolveExpectedUid(options),
    allowDirectoryTraversal,
  });
  if (platform === 'win32') {
    await resolveWindowsAclBoundary(options).verify({ path, kind });
  }
  return stats;
}

/**
 * Checks only that a pre-existing path is the thing this process may act on —
 * not a symbolic link, the expected kind, and owned by this user on POSIX —
 * without requiring the protected permissions or DACL to already be in place.
 * Only the `owned` authority uses this, immediately before re-applying or
 * wholesale replacing the protected shape.
 */
async function assertProtectedIdentity(
  path: string,
  kind: ProtectedLocalStateKind,
  options: ProtectedLocalStateOptions,
): Promise<void> {
  const platform = resolvePlatform(options);
  validateStats({
    stats: await lstat(path),
    kind,
    platform,
    expectedUid: platform === 'win32' ? undefined : resolveExpectedUid(options),
    verifyPermissions: false,
  });
}

function assertProtectedIdentitySync(
  path: string,
  kind: ProtectedLocalStateKind,
  options: ProtectedLocalStateOptions,
): void {
  const platform = resolvePlatform(options);
  validateStats({
    stats: lstatSync(path),
    kind,
    platform,
    expectedUid: platform === 'win32' ? undefined : resolveExpectedUid(options),
    verifyPermissions: false,
  });
}

function assertProtectedPathSync(
  path: string,
  kind: ProtectedLocalStateKind,
  options: ProtectedLocalStateOptions,
): void {
  const platform = resolvePlatform(options);
  validateStats({
    stats: lstatSync(path),
    kind,
    platform,
    expectedUid: platform === 'win32' ? undefined : resolveExpectedUid(options),
  });
  if (platform === 'win32') {
    resolveWindowsAclBoundarySync(options).verify({ path, kind });
  }
}

/**
 * Checks a file this call has just made in an admitted folder. Windows gave it the folder's own
 * access rules, so only its identity is left to check; reading it later checks the rules again.
 */
async function assertCreatedFile(path: string, options: ProtectedLocalStateOptions): Promise<void> {
  if (resolvePlatform(options) === 'win32') await assertProtectedIdentity(path, 'file', options);
  else await assertProtectedPath(path, 'file', options);
}

/**
 * Applies the restrictive shape this module guarantees: mode `0700`/`0600` on
 * POSIX, and an owner-plus-LOCAL SYSTEM protected DACL on Windows. Windows is
 * the platform that cannot express the POSIX mode, so it is the platform that
 * must run its own boundary rather than silently skipping the step.
 */
async function applyProtection(
  path: string,
  kind: ProtectedLocalStateKind,
  options: ProtectedLocalStateOptions,
  preserveTraversal = false,
): Promise<void> {
  if (resolvePlatform(options) === 'win32') {
    await resolveWindowsAclBoundary(options).applyAndVerify({ path, kind });
    return;
  }
  await chmod(path, kind === 'directory'
    ? preserveTraversal ? privateDirectoryModePreservingTraversal(await lstat(path), options) : 0o700
    : 0o600);
}

function applyProtectionSync(
  path: string,
  kind: ProtectedLocalStateKind,
  options: ProtectedLocalStateOptions,
): void {
  if (resolvePlatform(options) === 'win32') {
    resolveWindowsAclBoundarySync(options).applyAndVerify({ path, kind });
    return;
  }
  chmodSync(path, kind === 'directory' ? 0o700 : 0o600);
}

/**
 * Verifies a pre-existing local-state path without changing its authority or
 * contents. Callers use this before admitting a path as a secret-bearing root.
 */
export async function verifyProtectedLocalStatePath(
  path: string,
  kind: ProtectedLocalStateKind,
  options: ProtectedLocalStateOptions = {},
): Promise<void> {
  await assertProtectedPath(path, kind, options);
}

export function verifyProtectedLocalStatePathSync(
  path: string,
  kind: ProtectedLocalStateKind,
  options: ProtectedLocalStateOptions = {},
): void {
  assertProtectedPathSync(path, kind, options);
}

async function pathExists(path: string): Promise<boolean> {
  try {
    await lstat(path);
    return true;
  } catch (error) {
    if (isErrno(error, 'ENOENT')) return false;
    throw error;
  }
}

function pathExistsSync(path: string): boolean {
  try {
    lstatSync(path);
    return true;
  } catch (error) {
    if (isErrno(error, 'ENOENT')) return false;
    throw error;
  }
}

export async function ensureProtectedLocalStateDirectory(
  path: string,
  options: ProtectedLocalStateOptions & Readonly<{ createIfMissing?: boolean }> = {},
): Promise<void> {
  await ensureProtectedDirectory(path, options, false);
}

/** Files remain private when their custodian-owned parent permits only traversal. */
export async function ensureProtectedLocalStateFileParentDirectory(
  path: string,
  options: ProtectedLocalStateOptions & Readonly<{ createIfMissing?: boolean }> = {},
): Promise<void> {
  await ensureProtectedDirectory(path, options, true);
}

async function ensureProtectedDirectory(
  path: string,
  options: ProtectedLocalStateOptions & Readonly<{ createIfMissing?: boolean }>,
  preserveTraversal: boolean,
): Promise<void> {
  const existed = await pathExists(path);
  if (!existed) {
    if (options.createIfMissing === false) {
      throw Object.assign(new Error('Protected local state directory does not exist'), { code: 'ENOENT' });
    }
    await mkdir(path, { recursive: true, mode: 0o700 });
    await applyProtection(path, 'directory', options, preserveTraversal);
  } else if (resolveAuthority(options) === 'owned') {
    await assertProtectedIdentity(path, 'directory', options);
    await applyProtection(path, 'directory', options, preserveTraversal);
  }
  await assertProtectedPath(path, 'directory', options, preserveTraversal);
  if (!existed) {
    await fsyncDirectory(dirname(path), resolvePlatform(options));
  }
}

/** Synchronous owner used by synchronous persistence engines before opening state. */
export function ensureProtectedLocalStateDirectorySync(
  path: string,
  options: ProtectedLocalStateOptions = {},
): void {
  const existed = pathExistsSync(path);
  if (!existed) {
    mkdirSync(path, { recursive: true, mode: 0o700 });
    applyProtectionSync(path, 'directory', options);
  } else if (resolveAuthority(options) === 'owned') {
    assertProtectedIdentitySync(path, 'directory', options);
    applyProtectionSync(path, 'directory', options);
  }
  assertProtectedPathSync(path, 'directory', options);
  if (!existed) fsyncDirectorySync(dirname(path), resolvePlatform(options));
}

function privateDirectoryModePreservingTraversal(stats: Stats, options: ProtectedLocalStateOptions = {}): number {
  validateStats({ stats, kind: 'directory', platform: resolvePlatform(options),
    expectedUid: resolveExpectedUid(options), verifyPermissions: false });
  // A reviewed named-user execute ACL uses the group execute mask. Keep that
  // mask without granting traversal or retaining read/list/write access.
  return 0o700 | (stats.mode & 0o010);
}

/** Private containers may retain the native owner's execute-only ACL grants. */
export async function ensurePrivateDirectoryPreservingTraversal(path: string): Promise<void> {
  await ensureProtectedLocalStateFileParentDirectory(path, { authority: 'owned' });
}

export function ensurePrivateDirectoryPreservingTraversalSync(path: string): void {
  if (process.platform === 'win32') {
    ensureProtectedLocalStateDirectorySync(path, { authority: 'owned' });
    return;
  }
  mkdirSync(path, { recursive: true, mode: 0o700 });
  chmodSync(path, privateDirectoryModePreservingTraversal(lstatSync(path)));
}

/** Re-applies and verifies protection for an owner-managed file when it exists. */
export function ensureProtectedLocalStateFileSync(
  path: string,
  options: ProtectedLocalStateOptions = {},
): void {
  if (!pathExistsSync(path)) return;
  if (resolveAuthority(options) === 'owned') {
    assertProtectedIdentitySync(path, 'file', options);
    applyProtectionSync(path, 'file', options);
  }
  assertProtectedPathSync(path, 'file', options);
}

export async function createProtectedLocalStateDirectory(
  pathPrefix: string,
  options: ProtectedLocalStateOptions = {},
): Promise<string> {
  const path = await mkdtemp(pathPrefix);
  try {
    if (resolvePlatform(options) === 'win32') {
      await resolveWindowsAclBoundary(options).applyAndVerify({ path, kind: 'directory' });
    } else {
      await chmod(path, 0o700);
    }
    await assertProtectedPath(path, 'directory', options);
  } catch (error) {
    await rm(path, { recursive: true, force: true }).catch(() => {});
    throw error;
  }
  await syncVerifiedPublicationDirectory(path, resolvePlatform(options));
  return path;
}

export async function createProtectedLocalStateFileExclusive(
  path: string,
  contents: string | Uint8Array,
  options: ProtectedLocalStateWriteOptions = {},
): Promise<void> {
  // Cache writers admit their private directory before creating files.
  await ensureProtectedLocalStateFileParentDirectory(dirname(path),
    options.durability === 'cache' ? { ...options, createIfMissing: false } : options);
  await createProtectedLocalStateFileInAdmittedParent(path, contents, options);
}

async function createProtectedLocalStateFileInAdmittedParent(
  path: string,
  contents: string | Uint8Array,
  options: ProtectedLocalStateWriteOptions,
): Promise<void> {
  const platform = resolvePlatform(options);
  const flags = platform === 'win32'
    ? 'wx'
    : constants.O_WRONLY | constants.O_CREAT | constants.O_EXCL | constants.O_NOFOLLOW;
  const handle = await open(path, flags, 0o600);
  try {
    const stats = await handle.stat();
    validateStats({
      stats,
      kind: 'file',
      platform,
      expectedUid: platform === 'win32' ? undefined : resolveExpectedUid(options),
    });
    await handle.writeFile(contents);
    if (options.durability !== 'cache') await handle.sync();
  } catch (error) {
    await handle.close().catch(() => {});
    await rm(path, { force: true }).catch(() => {});
    throw error;
  }
  try {
    await handle.close();
    await assertCreatedFile(path, options);
  } catch (error) {
    await rm(path, { force: true }).catch(() => {});
    throw error;
  }
  if (options.durability !== 'cache') await syncVerifiedPublicationDirectory(path, platform);
}

/**
 * Disclosure reads validate the containing directory as well as the file.
 *
 * A protected file inside a group- or world-writable directory may already have
 * been replaced, so the directory's shape is part of what makes the bytes
 * trustworthy. On POSIX that is the parent's owner UID and the absence of any
 * group/world read or write bit. An execute-only named-user ACL mask is safe
 * for a private file; directory listing still requires the strict directory
 * contract. Windows has no mode to read: the parent's protected DACL is
 * applied and verified where the directory is created
 * (`ensureProtectedLocalStateDirectory`), and the read verifies the file's own
 * DACL. Refusing a symbolic link at either the file or its immediate parent,
 * together with the `O_NOFOLLOW` open below, is what keeps a link from
 * redirecting the read.
 */
function assertProtectedFileReadIdentity(params: Readonly<{
  parentStats: Stats;
  fileStats: Stats;
  platform: NodeJS.Platform;
  expectedUid?: number;
}>): void {
  validateStats({
    stats: params.parentStats,
    kind: 'directory',
    platform: params.platform,
    expectedUid: params.expectedUid,
    allowDirectoryTraversal: true,
  });
  validateStats({
    stats: params.fileStats,
    kind: 'file',
    platform: params.platform,
    expectedUid: params.expectedUid,
  });
}

/**
 * A device or inode reported as `0` carries no identity, which some Windows
 * filesystems do. Comparing it as a value would reject an unchanged file, so an
 * absent identity component is skipped rather than treated as a mismatch.
 */
function hasSameOpenIdentity(before: Stats, opened: Stats): boolean {
  const sameDevice = before.dev === 0 || opened.dev === 0 || before.dev === opened.dev;
  const sameInode = before.ino === 0 || opened.ino === 0 || before.ino === opened.ino;
  return sameDevice && sameInode;
}

function assertUnchangedOpenIdentity(before: Stats, opened: Stats): void {
  if (!hasSameOpenIdentity(before, opened)) {
    throw new Error('Protected local state changed during no-follow open');
  }
}

/** Retains the protection owner's verified file object for bounded reads or append-only output. */
export async function openProtectedLocalStateFile(
  path: string,
  mode: 'r' | 'a',
  options: ProtectedLocalStateOptions = {},
): Promise<FileHandle> {
  return (await openProtectedLocalStateFileWithStats(path, mode, options)).handle;
}

export async function openProtectedLocalStateFileWithStats(
  path: string,
  mode: 'r' | 'a' | 'a+',
  options: ProtectedLocalStateOptions = {},
): Promise<{ handle: FileHandle; stats: Stats }> {
  const platform = resolvePlatform(options);
  const expectedUid = platform === 'win32' ? undefined : resolveExpectedUid(options);
  const resolvedPath = resolve(path);
  const parentPath = dirname(resolvedPath);
  const [parentStats, fileStats] = await Promise.all([
    lstat(parentPath),
    lstat(resolvedPath),
  ]);
  assertProtectedFileReadIdentity({ parentStats, fileStats, platform, expectedUid });
  if (platform === 'win32') {
    await resolveWindowsAclBoundary(options).verify({ path: resolvedPath, kind: 'file' });
  }
  const accessFlags = mode === 'r' ? constants.O_RDONLY
    : constants.O_APPEND | (mode === 'a+' ? constants.O_RDWR : constants.O_WRONLY);
  const flags = platform === 'win32' ? (mode === 'a+' ? accessFlags : mode) : accessFlags | constants.O_NOFOLLOW;
  const handle = await open(resolvedPath, flags);
  try {
    const opened = await handle.stat();
    validateStats({ stats: opened, kind: 'file', platform, expectedUid });
    if (mode === 'r' && options.atomicSnapshot && !hasSameOpenIdentity(fileStats, opened)) {
      // The writer can replace a complete snapshot while we open it, and again right after. The opened
      // file itself passed the owner and mode check above, so only its directory has to be the same.
      const currentParent = await lstat(parentPath);
      assertProtectedFileReadIdentity({ parentStats: currentParent, fileStats: opened, platform, expectedUid });
      assertUnchangedOpenIdentity(parentStats, currentParent);
      if (platform === 'win32') {
        // Its access list is read by path, so there the path must still name the opened file.
        await resolveWindowsAclBoundary(options).verify({ path: resolvedPath, kind: 'file' });
        assertUnchangedOpenIdentity(await lstat(resolvedPath), opened);
      }
    } else {
      assertUnchangedOpenIdentity(fileStats, opened);
    }
    return { handle, stats: opened };
  } catch (error) { await handle.close(); throw error; }
}

export async function readProtectedLocalStateFile(
  path: string,
  options: ProtectedLocalStateOptions = {},
): Promise<string> {
  const handle = await openProtectedLocalStateFile(path, 'r', options);
  try { return await handle.readFile('utf8'); }
  finally { await handle.close(); }
}

/**
 * The synchronous mirror of {@link readProtectedLocalStateFile}, for the
 * synchronous directory scans that cannot await. It carries the same
 * guarantees, through the synchronous Windows ACL boundary.
 */
export function readProtectedLocalStateFileSync(
  path: string,
  options: ProtectedLocalStateOptions = {},
): string {
  const platform = resolvePlatform(options);
  const expectedUid = platform === 'win32' ? undefined : resolveExpectedUid(options);
  const resolvedPath = resolve(path);
  const parentPath = dirname(resolvedPath);
  const before = lstatSync(resolvedPath);
  assertProtectedFileReadIdentity({
    parentStats: lstatSync(parentPath),
    fileStats: before,
    platform,
    expectedUid,
  });
  if (platform === 'win32') {
    resolveWindowsAclBoundarySync(options).verify({ path: resolvedPath, kind: 'file' });
  }
  const flags = platform === 'win32'
    ? constants.O_RDONLY
    : constants.O_RDONLY | constants.O_NOFOLLOW;
  const descriptor = openSync(resolvedPath, flags);
  try {
    const opened = fstatSync(descriptor);
    validateStats({ stats: opened, kind: 'file', platform, expectedUid });
    assertUnchangedOpenIdentity(before, opened);
    return readFileSync(descriptor, 'utf8');
  } finally {
    closeSync(descriptor);
  }
}

/**
 * Reads a one-time protected payload and removes its directory entry before
 * returning it. Callers still need an idempotent durable receipt for
 * crash-before-removal recovery; local file deletion is not a transaction.
 */
export async function consumeProtectedLocalStateFile(
  path: string,
  options: ProtectedLocalStateOptions = {},
): Promise<string> {
  const contents = await readProtectedLocalStateFile(path, options);
  await removeProtectedLocalStateFile(path, options);
  return contents;
}

export async function writeProtectedLocalStateFileAtomic(
  path: string,
  contents: string | Uint8Array,
  options: ProtectedLocalStateWriteOptions = {},
): Promise<void> {
  await ensureProtectedLocalStateFileParentDirectory(dirname(path), options);
  if (await pathExists(path)) {
    // `owned` replaces the file wholesale, so it only has to be the thing this
    // process may act on. Requiring the protected shape here would wedge an
    // owner on a file an older release left looser — the case the authority
    // exists to survive.
    if (resolveAuthority(options) === 'owned') {
      await assertProtectedIdentity(path, 'file', options);
    } else {
      await assertProtectedPath(path, 'file', options);
    }
  }
  const temporaryPath = `${path}.${process.pid}.${randomUUID()}.tmp`;
  await createProtectedLocalStateFileInAdmittedParent(temporaryPath, contents, options);
  let published = false;
  try {
    await rename(temporaryPath, path);
    published = true;
    await assertCreatedFile(path, options);
  } catch (error) {
    await rm(temporaryPath, { force: true }).catch(() => {});
    if (published) {
      await rm(path, { force: true }).catch(() => {});
    }
    throw error;
  }
  if (options.durability !== 'cache') await syncVerifiedPublicationDirectory(path, resolvePlatform(options));
}

/**
 * Publishes a protected file only when the path is still free, reporting
 * whether this call is the one that created it. The bytes are written into a
 * temporary protected file first and the visible path is a hard link to it, so
 * a concurrent reader never observes a partially written secret — unlike an
 * exclusive create, which is visible from its first empty byte.
 */
export async function publishProtectedLocalStateFileIfAbsent(
  path: string,
  contents: string | Uint8Array,
  options: ProtectedLocalStateOptions = {},
): Promise<boolean> {
  await ensureProtectedLocalStateFileParentDirectory(dirname(path), options);
  const temporaryPath = `${path}.${process.pid}.${randomUUID()}.tmp`;
  await createProtectedLocalStateFileInAdmittedParent(temporaryPath, contents, options);
  try {
    try {
      await link(temporaryPath, path);
    } catch (error) {
      if (isErrno(error, 'EEXIST')) return false;
      throw error;
    }
    try {
      await assertCreatedFile(path, options);
    } catch (error) {
      await rm(path, { force: true }).catch(() => {});
      throw error;
    }
    await syncVerifiedPublicationDirectory(path, resolvePlatform(options));
    return true;
  } finally {
    await rm(temporaryPath, { force: true }).catch(() => {});
  }
}

export async function removeProtectedLocalStateFile(
  path: string,
  options: ProtectedLocalStateOptions = {},
): Promise<void> {
  await assertProtectedPath(path, 'file', options);
  await rm(path);
  await fsyncDirectory(dirname(path), resolvePlatform(options));
}

/** The caller must own the canonical file's lifecycle exclusively. */
export async function removeProtectedLocalStateAtomicScratchSiblings(path: string): Promise<void> {
  const directory = dirname(path);
  const prefix = `${basename(path)}.`;
  // Matches the suffix both atomic publishers create using process.pid and randomUUID().
  const scratchSuffix = /^[1-9]\d*\.[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}\.tmp$/u;
  await assertProtectedPath(directory, 'directory', {});
  for (const entry of await readdir(directory, { withFileTypes: true })) {
    if (!entry.isFile() || !entry.name.startsWith(prefix) || !scratchSuffix.test(entry.name.slice(prefix.length))) continue;
    await removeProtectedLocalStateFile(join(directory, entry.name));
  }
}

export async function listProtectedLocalStateDirectory(
  path: string,
  options: ProtectedLocalStateOptions = {},
): Promise<readonly string[]> {
  await assertProtectedPath(path, 'directory', options);
  return readdir(path);
}
