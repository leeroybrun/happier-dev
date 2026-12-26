import { createExternalSessionNonTranscriptDiagnostic } from '@happier-dev/plugin-sdk/sessions/external';
import { createExternalSessionCandidateMetadataMatcher } from '@happier-dev/plugin-sdk/sessions/external';
import { mapWithConcurrency } from '@happier-dev/plugin-sdk/async';
import { isPluginError } from '@happier-dev/plugin-sdk';
import { isUtf8 } from 'node:buffer';
import { createHash } from 'node:crypto';
import type { Dir, Dirent } from 'node:fs';
import { lstat, open, opendir, readdir, stat } from 'node:fs/promises';
import { basename, dirname, isAbsolute, join, resolve } from 'node:path';

import type {
  AgentExternalSessionsListCandidatesRequest,
  AgentExternalSessionLinkData,
  AgentExternalSessionTranscriptItem,
  AgentExternalSessionsContribution,
  AgentExternalSessionsFailureCode,
  AgentExternalSessionsResult,
  AgentExternalSessionsPageTranscriptRequest,
} from '@happier-dev/plugin-sdk/sessions/external';
import type {
  AgentExternalSessionCandidate,
  AgentExternalSessionSource,
  AgentExternalSessionsListCandidatesResult,
  AgentExternalSessionsReadAfterTranscriptResult,
  AgentExternalSessionsTranscriptPage,
} from '@happier-dev/plugin-sdk/sessions/external';
import {
  compareExternalSessionCandidatePrecedence,
  createAgentExternalSessionsProducerOverflowFailure,
  createExternalSessionCandidateArrayByteCounter,
  ExternalSessionActivityPageBudgetError,
  getAgentExternalSessionsInvocationFailure,
  pageExternalSessionCandidatesByActivity,
  parseExternalSessionActivityPosition,
  type ExternalSessionActivityPosition,
  projectExternalSessionCandidateTitle,
  readSessionInputPromptUserTextV1,
  isAgentExternalSessionsResultWithinByteBudget,
} from '@happier-dev/plugin-sdk/sessions/external';
import {
  canonicalizePath,
  canonicalizePathSync } from '@happier-dev/plugin-sdk/fs';
import {
  isRecord,
  parseTimestampMs,
  readString,
} from '@happier-dev/plugin-sdk';
import {
  readJsonlFileBackwardPage,
  createExternalSessionUnsupportedTranscriptItem,
  extractUserMessageText,
  readJsonlFileForward,
  discoverAgentAccountingJsonlSource,
  createExternalSessionContentSearchControl,
  ExternalSessionContentSearchYield,
  searchExternalSessionContent,
  type JsonlScannerFileSystem,
} from '@happier-dev/plugin-sdk/sessions/file-stores';

import { buildPiAgentRuntimeDescriptorV1 } from '../../protocol/runtimeDescriptorV1.js';
import { formatPiSessionDirectoryForCwd } from '../sessionFiles.js';
import { PI_NATIVE_ACCOUNTING_SOURCE, readPiNativeAccounting } from '../usage/nativeAccounting.js';
import {
  formatPiExternalSessionFileGeneration,
  isPiSessionFileInside,
} from './files.js';
import {
  resolvePiExternalSessionSource,
  type ResolvedPiExternalSessionSource,
} from './source.js';
import {
  foldPiV3SessionTree,
  isPiV3SessionJsonValue,
  projectPiV3SessionEntry,
  isPiV3SessionFileRecord,
  readPiV3TreeEntry,
  type PiV3SessionTreeEntry,
  type PiV3SessionTreeFold,
} from '@happier-dev/plugin-sdk/sessions/file-stores';

type PiCandidateScanPosition = Readonly<{
  rootEntryOffset: number;
  rootName: string | null;
  rootGeneration: string | null;
  fileEntryOffset: number;
}>;

type PiCandidateScanTarget = 'metadata' | 'content' | 'logFacts';

type PiCandidateCursor = Readonly<{
  v: 3;
  kind: 'piCandidateIndexScan';
  sourceKey: string;
  sourceGeneration: string;
  searchTerm: string;
  searchTarget: PiCandidateScanTarget;
  position: PiCandidateScanPosition;
  scanned: number;
  contentProgress?: PiContentSearchProgress;
}>;

type PiTranscriptOlderProjectionCursor = Readonly<{
  kind: 'older';
  nativeMaxItems: number;
  nativeMaxSerializedBytes: number;
  itemEnd: number;
  resumeEndOffsetBytes: number;
  resumeActiveLeafId: string | null;
}>;

type PiTranscriptAfterProjectionCursor = Readonly<{
  kind: 'after';
  nativeMaxItems: number;
  nativeMaxSerializedBytes: number;
  nextItemIndex: number;
  resumeEndOffsetBytes: number;
  resumeActiveLeafId: string | null;
  resumeActiveLeafFingerprint: string | null;
}>;

type PiTranscriptProjectionCursor =
  | PiTranscriptOlderProjectionCursor
  | PiTranscriptAfterProjectionCursor;

type PiTranscriptCursorV2 = Readonly<{
  v: 2;
  kind: 'piTranscript';
  sessionFile: string;
  sourceGeneration: string;
  endOffsetBytes: number;
  activeLeafId: string | null;
  activeLeafFingerprint: string | null;
  projection?: PiTranscriptProjectionCursor;
}>;

type ResolvedPiSource = ResolvedPiExternalSessionSource;

type ResolvedPiSessionFile = Readonly<{
  filePath: string;
  fileSize: number;
  sourceGeneration: string;
  statStamp: string;
}>;

/**
 * Resolved link-identity link data.
 *
 * The host projects this record minus `source` straight into TOP-LEVEL session
 * owner metadata, whose strict allow-list rejects unknown keys. Only
 * `runtimeDescriptorV1` is an owner-metadata key, so the resolved session file
 * travels on `source.sessionFile` — the carrier every Pi read path already uses.
 */
function buildPiExternalSessionLinkData(params: Readonly<{
  remoteSessionId: string;
  sessionFile: string;
}>): AgentExternalSessionLinkData {
  const runtimeDescriptorV1 = buildPiAgentRuntimeDescriptorV1({
    resumeStrategy: 'sessionFileAbsolutePreferred',
    providerSessionId: params.remoteSessionId,
    sessionFile: params.sessionFile,
  });
  if (!isPiV3SessionJsonValue(runtimeDescriptorV1, new Set())) {
    throw new Error('Pi runtime descriptor is not valid external-session link data.');
  }
  return { runtimeDescriptorV1 };
}

const PI_CANDIDATE_TITLE_MAX_CHARS = 120;
// Candidate precedence must not vary with the smaller link-result envelope.
// Keep the private inspection ceiling aligned with the established Browse
// maximum, while each public operation still enforces its own output bound.
const PI_CANDIDATE_INSPECTION_MAX_BYTES = 1_048_576;
const PI_INITIAL_HEAD_INSPECTION_BYTES = 64 * 1024;
const PI_INITIAL_TAIL_INSPECTION_BYTES = 64 * 1024;
const PI_TAIL_ANCHOR_CHUNK_BYTES = 4096;
const PI_ACTIVITY_TAIL_CHUNK_BYTES = 8192;
const PI_IO_CONCURRENCY = 16;

/**
 * Pi never persists an agent-authored title, so a candidate's only title evidence
 * is the first user message the bounded session scan already returned.
 */
function formatPiCandidateTitle(value: string | null): string | null {
  if (typeof value !== 'string') return null;
  const normalized = projectExternalSessionCandidateTitle(
    readSessionInputPromptUserTextV1(value), { source: 'prompt' });
  if (!normalized) return null;
  return normalized.length <= PI_CANDIDATE_TITLE_MAX_CHARS
    ? normalized
    : `${normalized.slice(0, PI_CANDIDATE_TITLE_MAX_CHARS - 3).trimEnd()}...`;
}

function ok<T>(value: T): AgentExternalSessionsResult<T> {
  return { ok: true, value };
}

function failed(
  code: AgentExternalSessionsFailureCode,
  message: string,
  retryable?: boolean,
): AgentExternalSessionsResult<never> {
  return {
    ok: false,
    code,
    message,
    ...(retryable === undefined ? {} : { retryable }),
  };
}

/**
 * A branch folded across a duplicated entry id or a parent cycle is not a
 * smaller transcript — it is a WRONG one. A duplicate id silently shadows one
 * record, and a cycle silently truncates the walk, so the page that carries the
 * result looks like ordinary success while history is missing and the cursor
 * advances past it. These are branch-integrity failures; an unsupported native
 * body is represented separately and does not invalidate the tree.
 *
 * A missing parent is deliberately NOT an integrity failure: every page folds a
 * WINDOW of the file, so its oldest entry always names a parent outside that
 * window, and this leaf already consumes exactly that id as the next page's
 * active leaf.
 */
function foldIntegrityFailure(fold: PiV3SessionTreeFold): AgentExternalSessionsResult<never> | null {
  const { duplicateEntryIds, cycleEntryIds } = fold.diagnostics;
  if (duplicateEntryIds.length === 0 && cycleEntryIds.length === 0) return null;
  return failed(
    'agent_error',
    'Pi transcript branch could not be folded from unambiguous provider records.',
  );
}

function readOptionalString(value: unknown): string | null {
  return typeof value === 'string' && value.trim().length > 0 ? value.trim() : null;
}

function encodeCursor(
  value: PiCandidateCursor | PiTranscriptCursorV2 | PiActivityCandidateCursor,
): string {
  return Buffer.from(JSON.stringify(value), 'utf8').toString('base64url');
}

function decodeCursorRecord(raw: string | null | undefined): Record<string, unknown> | null {
  if (!readOptionalString(raw)) return null;
  try {
    const parsed = JSON.parse(Buffer.from(raw as string, 'base64url').toString('utf8')) as unknown;
    return isRecord(parsed) ? parsed : null;
  } catch {
    return null;
  }
}

function isNonNegativeInteger(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0;
}

function parseContentSearchProgress(value: unknown): PiContentSearchProgress | null {
  if (!isRecord(value) || !readOptionalString(value.sourceIdentity)
    || !isNonNegativeInteger(value.maxItems) || value.maxItems < 1
    || !isNonNegativeInteger(value.maxSerializedBytes) || value.maxSerializedBytes < 1
    || typeof value.complete !== 'boolean' || !isNonNegativeInteger(value.itemCount)
    || (value.cursor !== undefined && !readOptionalString(value.cursor))) return null;
  let match: PiContentSearchProgress['match'] = null;
  if (value.match !== null) {
    if (!isRecord(value.match) || !readOptionalString(value.match.id)
      || (value.match.cursor !== undefined && !readOptionalString(value.match.cursor))
      || !isNonNegativeInteger(value.match.distanceFromEnd) || value.match.distanceFromEnd < 1
      || value.match.distanceFromEnd > value.itemCount) return null;
    match = { id: String(value.match.id), distanceFromEnd: value.match.distanceFromEnd,
      ...(value.match.cursor === undefined ? {} : { cursor: String(value.match.cursor) }) };
  }
  return {
    sourceIdentity: String(value.sourceIdentity), maxItems: value.maxItems,
    maxSerializedBytes: value.maxSerializedBytes, complete: value.complete,
    itemCount: value.itemCount, match,
    ...(value.cursor === undefined ? {} : { cursor: String(value.cursor) }),
  };
}

function decodeCandidateCursor(raw: string | undefined): PiCandidateCursor | null {
  const record = decodeCursorRecord(raw);
  if (
    !record
    || record.v !== 3
    || record.kind !== 'piCandidateIndexScan'
    || !readOptionalString(record.sourceKey)
    || !readOptionalString(record.sourceGeneration)
    || typeof record.searchTerm !== 'string'
    || (record.searchTarget !== 'metadata' && record.searchTarget !== 'content' && record.searchTarget !== 'logFacts')
    || !isNonNegativeInteger(record.scanned)
    || !isRecord(record.position)
  ) {
    return null;
  }
  const position = record.position;
  if (!isNonNegativeInteger(position.rootEntryOffset) || !isNonNegativeInteger(position.fileEntryOffset)
    || (position.rootName !== null && (typeof position.rootName !== 'string'
      || !position.rootName || /[/\\]/.test(position.rootName) || position.rootName === '.' || position.rootName === '..'))
    || (position.rootGeneration !== null && !readOptionalString(position.rootGeneration))
    || ((position.rootName === null) !== (position.rootGeneration === null))
    || (position.rootName === null && position.fileEntryOffset !== 0)
    || (position.rootName !== null && position.rootEntryOffset === 0)) return null;
  const contentProgress = record.contentProgress === undefined ? undefined : parseContentSearchProgress(record.contentProgress);
  if (record.contentProgress !== undefined && (!contentProgress || record.searchTarget !== 'content' || position.rootName === null)) return null;
  return {
    v: 3,
    kind: 'piCandidateIndexScan',
    sourceKey: String(record.sourceKey),
    sourceGeneration: String(record.sourceGeneration),
    searchTerm: record.searchTerm,
    searchTarget: record.searchTarget,
    position: { rootEntryOffset: position.rootEntryOffset, rootName: position.rootName,
      rootGeneration: position.rootGeneration === null ? null : String(position.rootGeneration), fileEntryOffset: position.fileEntryOffset },
    scanned: record.scanned,
    ...(contentProgress ? { contentProgress } : {}),
  };
}

function decodeTranscriptProjectionCursor(value: unknown): PiTranscriptProjectionCursor | null {
  if (!isRecord(value)) return null;
  const nativeMaxItems = value.nativeMaxItems;
  const nativeMaxSerializedBytes = value.nativeMaxSerializedBytes;
  const resumeEndOffsetBytes = value.resumeEndOffsetBytes;
  const resumeActiveLeafId = value.resumeActiveLeafId;
  if (
    typeof nativeMaxItems !== 'number'
    || !Number.isSafeInteger(nativeMaxItems)
    || nativeMaxItems < 1
    || typeof nativeMaxSerializedBytes !== 'number'
    || !Number.isSafeInteger(nativeMaxSerializedBytes)
    || nativeMaxSerializedBytes < 1
    || typeof resumeEndOffsetBytes !== 'number'
    || !Number.isSafeInteger(resumeEndOffsetBytes)
    || resumeEndOffsetBytes < 0
    || (resumeActiveLeafId !== null && typeof resumeActiveLeafId !== 'string')
  ) return null;
  if (value.kind === 'older') {
    const itemEnd = value.itemEnd;
    if (typeof itemEnd !== 'number' || !Number.isSafeInteger(itemEnd) || itemEnd < 1) return null;
    return {
      kind: 'older',
      nativeMaxItems,
      nativeMaxSerializedBytes,
      itemEnd,
      resumeEndOffsetBytes,
      resumeActiveLeafId,
    };
  }
  if (value.kind === 'after') {
    const nextItemIndex = value.nextItemIndex;
    const resumeActiveLeafFingerprint = value.resumeActiveLeafFingerprint;
    if (
      typeof nextItemIndex !== 'number'
      || !Number.isSafeInteger(nextItemIndex)
      || nextItemIndex < 1
      || (resumeActiveLeafFingerprint !== null && typeof resumeActiveLeafFingerprint !== 'string')
    ) return null;
    return {
      kind: 'after',
      nativeMaxItems,
      nativeMaxSerializedBytes,
      nextItemIndex,
      resumeEndOffsetBytes,
      resumeActiveLeafId,
      resumeActiveLeafFingerprint,
    };
  }
  return null;
}

function decodeTranscriptCursor(raw: string | undefined): PiTranscriptCursorV2 | null {
  const record = decodeCursorRecord(raw);
  const sessionFile = readOptionalString(record?.sessionFile);
  const sourceGeneration = readOptionalString(record?.sourceGeneration);
  const endOffsetBytes = record?.endOffsetBytes;
  const activeLeafId = record?.activeLeafId;
  const activeLeafFingerprint = record?.activeLeafFingerprint;
  const projection = record?.projection === undefined
    ? undefined
    : decodeTranscriptProjectionCursor(record.projection);
  if (
    !record
    || record.v !== 2
    || record.kind !== 'piTranscript'
    || !sessionFile
    || !sourceGeneration
    || typeof endOffsetBytes !== 'number'
    || !Number.isFinite(endOffsetBytes)
    || endOffsetBytes < 0
    || (activeLeafId !== null && typeof activeLeafId !== 'string')
    || (
      activeLeafFingerprint !== null
      && typeof activeLeafFingerprint !== 'string'
    )
    || (record.projection !== undefined && !projection)
  ) {
    return null;
  }
  return {
    v: 2,
    kind: 'piTranscript',
    sessionFile,
    sourceGeneration,
    endOffsetBytes: Math.trunc(endOffsetBytes),
    activeLeafId,
    activeLeafFingerprint,
    ...(projection ? { projection } : {}),
  };
}

function sourceKey(source: Pick<ResolvedPiSource, 'agentDir' | 'sessionsRoot'>): string {
  return JSON.stringify([source.agentDir, source.sessionsRoot]);
}

function usesCustomPiSessionRoot(source: ResolvedPiSource): boolean {
  return source.sessionsRoot !== join(source.agentDir, 'sessions');
}

function resolvePiSource(params: Readonly<{
  source: AgentExternalSessionSource;
  env: NodeJS.ProcessEnv;
}>): AgentExternalSessionsResult<ResolvedPiSource> {
  const resolved = resolvePiExternalSessionSource(params);
  return resolved
    ? ok(resolved)
    : failed('source_invalid', 'agent/source mismatch');
}

async function readPiV3Header(params: Readonly<{
  filePath: string;
  maxBytes: number;
}>): Promise<Readonly<{ sessionId: string; createdAtMs: number | null }> | null> {
  const page = await readJsonlFileForward({
    filePath: params.filePath,
    offsetBytes: 0,
    maxBytes: params.maxBytes,
    maxItems: 1,
    chunkBytes: PI_TAIL_ANCHOR_CHUNK_BYTES,
    maxOversizeLineBytes: params.maxBytes,
  });
  const header = page.items[0]?.value;
  if (!isRecord(header) || header.type !== 'session' || header.version !== 3) return null;
  const sessionId = readOptionalString(header.id);
  if (!sessionId) return null;
  return {
    sessionId,
    createdAtMs: parseTimestampMs(header.timestamp),
  };
}

function formatPiStatStamp(metadata: Readonly<{
  dev: bigint;
  ino: bigint;
  birthtimeNs: bigint;
  size: bigint;
  mtimeNs: bigint;
  ctimeNs: bigint;
}>): string {
  return `${metadata.dev}:${metadata.ino}:${metadata.birthtimeNs}:${metadata.size}:${metadata.mtimeNs}:${metadata.ctimeNs}`;
}

async function canonicalizePiSessionFile(params: Readonly<{
  source: ResolvedPiSource;
  filePath: string;
  remoteSessionId: string;
  maxBytes?: number;
}>): Promise<ResolvedPiSessionFile | null> {
  const canonicalSessionsRoot = await canonicalizePath(params.source.sessionsRoot);
  const canonicalFilePath = await canonicalizePath(params.filePath);
  if (!isPiSessionFileInside(canonicalSessionsRoot, canonicalFilePath)) return null;

  const fileMetadata = await lstat(canonicalFilePath).catch(() => null);
  if (!fileMetadata?.isFile() || fileMetadata.isSymbolicLink()) return null;
  const header = await readPiV3Header({
    filePath: canonicalFilePath,
    // A missing identity result budget does not impose a native header cap.
    // The scanner reads chunks and stops after its first record; the inspected
    // file frontier bounds an otherwise unbudgeted read without a sentinel.
    maxBytes: params.maxBytes ?? fileMetadata.size,
  });
  if (!header || header.sessionId !== params.remoteSessionId) return null;
  const fileStat = await stat(canonicalFilePath, { bigint: true }).catch(() => null);
  if (!fileStat?.isFile()) return null;
  const sourceGeneration = formatPiExternalSessionFileGeneration(header.sessionId, {
    dev: fileStat.dev,
    ino: fileStat.ino,
    birthtimeMs: Number(fileStat.birthtimeNs / 1_000_000n),
    mtimeMs: Number(fileStat.mtimeNs / 1_000_000n),
  });
  return {
    filePath: canonicalFilePath,
    fileSize: Math.max(0, Number(fileStat.size)),
    sourceGeneration,
    statStamp: formatPiStatStamp(fileStat),
  };
}

type PiCandidateDirectory = Readonly<{
  name: string;
  path: string;
  generation: string;
  handle: Dir;
  hasEntries: boolean;
  entriesRead: number;
}>;

type PiCandidateScanState = {
  readonly sourceKey: string;
  readonly sourceGeneration: string;
  readonly sessionsRoot: string;
  readonly includesRootFiles: boolean;
  readonly searchTerm: string;
  searchTarget?: PiCandidateScanTarget;
  readonly rootDirectory: Dir | null;
  rootEntriesRead: number;
  readonly rootGenerations: Map<string, string>;
  currentDirectory: PiCandidateDirectory | null;
  pendingFilePath: string | null;
  lastFilePosition: PiCandidateScanPosition | null;
  contentProgress: PiContentSearchProgress | null;
  scanned: number;
  complete: boolean;
};

type PiContentSearchProgress = NonNullable<Parameters<typeof searchExternalSessionContent>[0]['pageProgress']> & {
  readonly sourceIdentity: string;
  readonly maxItems: number;
  readonly maxSerializedBytes: number;
};

async function readContentSourceIdentity(filePath: string): Promise<string> {
  const metadata = await stat(filePath, { bigint: true }).catch(() => null);
  if (!metadata?.isFile()) throw new PiCandidateSourceChangedError('Pi transcript is unavailable during content search.');
  return [metadata.dev, metadata.ino, metadata.birthtimeNs, metadata.size, metadata.mtimeNs, metadata.ctimeNs].join(':');
}

function readContentItemText(item: AgentExternalSessionsTranscriptPage['items'][number]): string | null {
  const content = item.raw.content;
  if (!isRecord(content)) return null;
  if (content.type === 'text' && typeof content.text === 'string') return content.text;
  if (content.type === 'acp' && 'data' in content && isRecord(content.data) && content.data.type === 'message'
    && typeof content.data.message === 'string') return content.data.message;
  return null;
}

class PiCandidateSourceChangedError extends Error {
  readonly name = 'PiCandidateSourceChangedError';
}

async function readDirectoryGeneration(path: string): Promise<string | null> {
  const metadata = await stat(path, { bigint: true }).catch(() => null);
  if (!metadata?.isDirectory()) return null;
  return [
    metadata.dev,
    metadata.ino,
    metadata.birthtimeNs,
    metadata.mtimeNs,
    metadata.ctimeNs,
  ].join(':');
}

async function closeDirectory(directory: Dir | null): Promise<void> {
  await directory?.close().catch(() => undefined);
}

async function closeCandidateScan(state: PiCandidateScanState | null): Promise<void> {
  if (!state) return;
  await Promise.all([
    closeDirectory(state.rootDirectory),
    closeDirectory(state.currentDirectory?.handle ?? null),
  ]);
  state.currentDirectory = null;
}

async function createCandidateScan(
  source: ResolvedPiSource,
  searchTerm: string,
): Promise<PiCandidateScanState> {
  const sourceGeneration = await readDirectoryGeneration(source.sessionsRoot) ?? `missing:${source.sessionsRoot}`;
  return {
    sourceKey: sourceKey(source),
    sourceGeneration,
    sessionsRoot: source.sessionsRoot,
    includesRootFiles: usesCustomPiSessionRoot(source),
    searchTerm,
    rootDirectory: await opendir(source.sessionsRoot).catch(() => null),
    rootEntriesRead: 0,
    rootGenerations: new Map(),
    currentDirectory: null,
    pendingFilePath: null,
    lastFilePosition: null,
    contentProgress: null,
    scanned: 0,
    complete: false,
  };
}

function candidateScanPosition(scan: PiCandidateScanState): PiCandidateScanPosition {
  return { rootEntryOffset: scan.rootEntriesRead, rootName: scan.currentDirectory?.name ?? null,
    rootGeneration: scan.currentDirectory?.generation ?? null, fileEntryOffset: scan.currentDirectory?.entriesRead ?? 0 };
}

function encodeCandidateScan(scan: PiCandidateScanState): string {
  return encodeCursor({ v: 3, kind: 'piCandidateIndexScan', sourceKey: scan.sourceKey,
    sourceGeneration: scan.sourceGeneration, searchTerm: scan.searchTerm, searchTarget: scan.searchTarget ?? 'metadata',
    scanned: scan.scanned,
    // A yielded/overflowing candidate is re-read from native storage rather
    // than trusting serialized candidate text, snippets or paths.
    position: scan.pendingFilePath && scan.lastFilePosition ? scan.lastFilePosition : candidateScanPosition(scan),
    ...(scan.contentProgress ? { contentProgress: scan.contentProgress } : {}),
  });
}

async function resumeCandidateScan(scan: PiCandidateScanState, cursor: PiCandidateCursor, signal: AbortSignal): Promise<void> {
  if (scan.sourceGeneration !== cursor.sourceGeneration) throw new PiCandidateSourceChangedError('Pi candidate source changed while paging.');
  // Like OhMyPi's native directory cursor, offsets are replayed only within a
  // generation-checked directory. Handles and bodies never outlive this call.
  const position = cursor.position;
  let rootEntry: Dirent | null = null;
  while (scan.rootEntriesRead < position.rootEntryOffset) {
    signal.throwIfAborted();
    rootEntry = await scan.rootDirectory?.read() ?? null;
    if (!rootEntry) throw new PiCandidateSourceChangedError('Pi candidate root frontier is unavailable.');
    scan.rootEntriesRead += 1;
  }
  if (position.rootName !== null) {
    if (!rootEntry?.isDirectory() || rootEntry.isSymbolicLink() || rootEntry.name !== position.rootName) {
      throw new PiCandidateSourceChangedError('Pi candidate workspace frontier changed.');
    }
    const path = join(scan.sessionsRoot, rootEntry.name);
    const metadata = await lstat(path).catch(() => null);
    const generation = await readDirectoryGeneration(path);
    if (!metadata?.isDirectory() || metadata.isSymbolicLink() || !generation || generation !== position.rootGeneration) {
      throw new PiCandidateSourceChangedError('Pi candidate workspace changed while paging.');
    }
    const handle = await opendir(path);
    scan.currentDirectory = { name: rootEntry.name, path, generation, handle,
      entriesRead: position.fileEntryOffset, hasEntries: position.fileEntryOffset > 0 };
    scan.rootGenerations.set(path, generation);
    for (let index = 0; index < position.fileEntryOffset; index += 1) {
      signal.throwIfAborted();
      if (!await handle.read()) throw new PiCandidateSourceChangedError('Pi candidate file frontier is unavailable.');
    }
  }
  scan.scanned = cursor.scanned;
  scan.contentProgress = cursor.contentProgress ?? null;
}

async function validateCandidateScan(state: PiCandidateScanState): Promise<void> {
  const rootEntries = [...state.rootGenerations.entries()];
  const [sourceGenRaw, rootGenerations] = await Promise.all([
    readDirectoryGeneration(state.sessionsRoot),
    mapWithConcurrency(rootEntries, PI_IO_CONCURRENCY, ([path]) => readDirectoryGeneration(path)),
  ]);
  const sourceGeneration = sourceGenRaw ?? `missing:${state.sessionsRoot}`;
  if (sourceGeneration !== state.sourceGeneration) {
    throw new PiCandidateSourceChangedError(
      'Pi candidate source changed during its bounded scan.',
    );
  }
  for (let index = 0; index < rootEntries.length; index += 1) {
    const [, expectedGeneration] = rootEntries[index]!;
    if (rootGenerations[index] !== expectedGeneration) {
      throw new PiCandidateSourceChangedError(
        'Pi candidate session root changed while scanning or paging.',
      );
    }
  }
}

type PiCandidateChunkBudget = {
  rootEntries: number;
  fileEntries: number;
  readonly limit: number;
};

function isPiSessionFileEntry(entry: Dirent): boolean {
  return entry.isFile() && entry.name.endsWith('.jsonl');
}

async function nextCandidateFile(
  state: PiCandidateScanState,
  budget: PiCandidateChunkBudget,
  signal: AbortSignal,
): Promise<string | null> {
  while (!state.complete && budget.fileEntries < budget.limit) {
    signal.throwIfAborted();
    if (state.currentDirectory) {
      const position = candidateScanPosition(state);
      const entry = await state.currentDirectory.handle.read();
      signal.throwIfAborted();
      if (!entry) {
        const finished = state.currentDirectory;
        if (!finished.hasEntries) state.scanned += 1;
        const finalGeneration = await readDirectoryGeneration(finished.path);
        if (finalGeneration !== finished.generation) {
          throw new PiCandidateSourceChangedError(
            'Pi candidate session root changed during its bounded scan chunk.',
          );
        }
        await closeDirectory(finished.handle);
        state.currentDirectory = null;
        continue;
      }
      budget.fileEntries += 1;
      state.currentDirectory = { ...state.currentDirectory, hasEntries: true, entriesRead: state.currentDirectory.entriesRead + 1 };
      state.scanned += 1;
      if (!isPiSessionFileEntry(entry)) continue;
      state.lastFilePosition = position;
      return join(state.currentDirectory.path, entry.name);
    }

    if (!state.rootDirectory) {
      state.complete = true;
      break;
    }
    if (budget.rootEntries >= budget.limit) break;
    const position = candidateScanPosition(state);
    const entry = await state.rootDirectory.read();
    signal.throwIfAborted();
    if (!entry) {
      await closeDirectory(state.rootDirectory);
      state.complete = true;
      break;
    }
    budget.rootEntries += 1;
    state.rootEntriesRead += 1;
    if (state.includesRootFiles && isPiSessionFileEntry(entry)) {
      budget.fileEntries += 1;
      state.scanned += 1;
      state.lastFilePosition = position;
      return join(state.sessionsRoot, entry.name);
    }
    if (!entry.isDirectory() || entry.isSymbolicLink()) {
      state.scanned += 1;
      continue;
    }
    const path = join(state.sessionsRoot, entry.name);
    const metadata = await lstat(path).catch(() => null);
    if (!metadata?.isDirectory() || metadata.isSymbolicLink()) {
      state.scanned += 1;
      continue;
    }
    const generation = await readDirectoryGeneration(path);
    if (!generation) {
      state.scanned += 1;
      continue;
    }
    const handle = await opendir(path).catch(() => null);
    if (!handle) {
      state.scanned += 1;
      continue;
    }
    state.rootGenerations.set(path, generation);
    state.currentDirectory = { name: entry.name, path, generation, handle, hasEntries: false, entriesRead: 0 };
  }
  return null;
}

async function readLastRecordTimestampMs(params: Readonly<{
  filePath: string;
  maxBytes: number;
}>): Promise<number | null> {
  const tail = await readJsonlFileBackwardPage({
    filePath: params.filePath,
    endOffsetBytes: null,
    maxBytes: params.maxBytes,
    maxItems: 1,
    chunkBytes: PI_ACTIVITY_TAIL_CHUNK_BYTES,
    maxOversizeLineBytes: params.maxBytes,
  });
  const record = tail.items.at(-1)?.value;
  return isRecord(record) ? parseTimestampMs(record.timestamp) : null;
}

function parseJsonLine(raw: string): unknown | null {
  if (!raw) return null;
  try {
    return JSON.parse(raw) as unknown;
  } catch {
    return null;
  }
}

function decodeUtf8LinesFromBuffer(buffer: Buffer, options: Readonly<{ skipLeadingPartial: boolean; includeTrailingPartial: boolean }>): string[] {
  const lines: string[] = [];
  let start = 0;
  if (options.skipLeadingPartial) {
    const firstNewline = buffer.indexOf(0x0a);
    if (firstNewline < 0) {
      if (!options.includeTrailingPartial) return lines;
    } else {
      start = firstNewline + 1;
    }
  }
  while (start < buffer.byteLength) {
    const nl = buffer.indexOf(0x0a, start);
    if (nl < 0) {
      if (options.includeTrailingPartial) {
        const slice = buffer.subarray(start);
        if (slice.byteLength > 0 && isUtf8(slice)) {
          const trimmed = slice.toString('utf8').trim();
          if (trimmed.length > 0) lines.push(trimmed);
        }
      }
      break;
    }
    const slice = buffer.subarray(start, nl);
    if (slice.byteLength > 0 && isUtf8(slice)) {
      const trimmed = slice.toString('utf8').trim();
      if (trimmed.length > 0) lines.push(trimmed);
    }
    start = nl + 1;
  }
  return lines;
}

async function readExactRange(
  handle: Awaited<ReturnType<typeof open>>,
  position: number,
  length: number,
): Promise<Buffer> {
  if (length <= 0) return Buffer.alloc(0);
  const buffer = Buffer.alloc(length);
  let offset = 0;
  while (offset < length) {
    const { bytesRead } = await handle.read(buffer, offset, length - offset, position + offset);
    if (bytesRead === 0) break;
    offset += bytesRead;
  }
  return buffer.subarray(0, offset);
}

async function inspectPiCandidateFile(params: Readonly<{
  filePath: string;
  fullScanLineLimit?: number;
  matchesMetadata?: ReturnType<typeof createExternalSessionCandidateMetadataMatcher>;
  /** Activity already read by the Browse ordering pass; skips a second tail read. */
  updatedAtMs?: number;
}>): Promise<AgentExternalSessionCandidate | null> {
  let handle: Awaited<ReturnType<typeof open>>;
  try {
    handle = await open(params.filePath, 'r');
  } catch (error) {
    if (isMissingFile(error)) return null;
    throw error;
  }
  try {
    const fileStat = await handle.stat();
    const fileSize = Math.max(0, Math.trunc(fileStat.size));
    if (fileSize === 0) return null;

    const maxInspectionBytes = Math.min(fileSize, PI_CANDIDATE_INSPECTION_MAX_BYTES);
    const lineLimit = typeof params.fullScanLineLimit === 'number' && Number.isFinite(params.fullScanLineLimit) && params.fullScanLineLimit > 0
      ? Math.trunc(params.fullScanLineLimit)
      : 2_000;

    // Progressive head read: start at 64KB and expand up to 1MB only if
    // the v3 header or first user message is not yet complete.
    let headBuf: Buffer = Buffer.alloc(0);
    let headLimit = Math.min(maxInspectionBytes, PI_INITIAL_HEAD_INSPECTION_BYTES);
    let sessionId: string | null = null;
    let createdAtMs: number | null = null;
    let cwd: string | null = null;
    let headerTitle: string | null = null;
    let headTitle: string | null = null;
    let firstUserMessage: string | null = null;
    let tailTitleFromHead: string | null = null;
    let lastTimestampFromHead: number | null = null;

    while (true) {
      const more = await readExactRange(handle, headBuf.byteLength, headLimit - headBuf.byteLength);
      headBuf = headBuf.byteLength === 0 ? more : Buffer.concat([headBuf, more], headBuf.byteLength + more.byteLength);
      const reachedEof = headBuf.byteLength >= fileSize;
      const hasFirstNewline = headBuf.indexOf(0x0a) >= 0;

      if (!hasFirstNewline && !reachedEof && headLimit < maxInspectionBytes) {
        headLimit = Math.min(maxInspectionBytes, headLimit * 4);
        continue;
      }

      const headLines = decodeUtf8LinesFromBuffer(headBuf, {
        skipLeadingPartial: false,
        includeTrailingPartial: reachedEof,
      });
      if (headLines.length === 0) return null;

      const firstRecord = parseJsonLine(headLines[0]!);
      if (!isRecord(firstRecord) || firstRecord.type !== 'session' || firstRecord.version !== 3) return null;
      sessionId = readOptionalString(firstRecord.id);
      createdAtMs = parseTimestampMs(firstRecord.timestamp);
      if (!sessionId || createdAtMs === null) return null;
      cwd = readString(firstRecord.cwd);
      headerTitle = readString(firstRecord.title);

      headTitle = null;
      firstUserMessage = null;
      tailTitleFromHead = null;
      lastTimestampFromHead = null;
      let linesChecked = 0;

      for (const rawLine of headLines) {
        const record = parseJsonLine(rawLine);
        if (!isRecord(record)) {
          linesChecked += 1;
          continue;
        }
        if (headTitle === null && record.type === 'title') {
          const t = readString(record.title);
          if (t) headTitle = t;
        }
        if (firstUserMessage === null && linesChecked < lineLimit) {
          const text = extractUserMessageText(record);
          if (text) {
            const userText = readSessionInputPromptUserTextV1(text);
            if (userText.trim()) firstUserMessage = userText;
          }
        }
        if (reachedEof) {
          if (record.type === 'session_info') {
            const name = readString(record.name);
            if (name) tailTitleFromHead = name;
          }
          const ts = parseTimestampMs(record.timestamp);
          if (ts !== null) lastTimestampFromHead = ts;
        }
        linesChecked += 1;
      }

      if (
        !reachedEof
        && firstUserMessage === null
        && headLines.length < lineLimit
        && headLimit < maxInspectionBytes
      ) {
        headLimit = Math.min(maxInspectionBytes, headLimit * 4);
        continue;
      }
      break;
    }

    if (!sessionId || createdAtMs === null) return null;

    let tailTitle: string | null = tailTitleFromHead;
    let lastRecordTimestampMs: number | null = lastTimestampFromHead;
    const headReachedEof = headBuf.byteLength >= fileSize;

    if (!headReachedEof) {
      // Bounded 64KB tail read on the same FileHandle; expand up to 1MB only if
      // updatedAtMs is unknown and the final record did not fit in 64KB.
      let tailBytes = Math.min(maxInspectionBytes, PI_INITIAL_TAIL_INSPECTION_BYTES);
      while (true) {
        const tailStart = Math.max(0, fileSize - tailBytes);
        const tailBuf = await readExactRange(handle, tailStart, fileSize - tailStart);
        const tailLines = decodeUtf8LinesFromBuffer(tailBuf, {
          skipLeadingPartial: tailStart > 0,
          includeTrailingPartial: true,
        });
        tailTitle = null;
        lastRecordTimestampMs = null;
        for (let i = tailLines.length - 1; i >= 0; i -= 1) {
          const record = parseJsonLine(tailLines[i]!);
          if (!isRecord(record)) continue;
          if (lastRecordTimestampMs === null) {
            const ts = parseTimestampMs(record.timestamp);
            if (ts !== null) lastRecordTimestampMs = ts;
          }
          if (tailTitle === null && record.type === 'session_info') {
            const name = readString(record.name);
            if (name) tailTitle = name;
          }
          if (lastRecordTimestampMs !== null && (headTitle !== null || tailTitle !== null)) break;
        }
        if (
          params.updatedAtMs === undefined
          && lastRecordTimestampMs === null
          && tailBytes < maxInspectionBytes
        ) {
          tailBytes = Math.min(maxInspectionBytes, tailBytes * 4);
          continue;
        }
        break;
      }
    }

    const persistedTitle = headTitle ?? tailTitle ?? headerTitle;
    const title = persistedTitle ?? formatPiCandidateTitle(firstUserMessage);
    if (params.matchesMetadata && !params.matchesMetadata(sessionId, title ?? '', cwd ?? '')) return null;
    return {
      remoteSessionId: sessionId,
      ...(title ? { title } : {}),
      updatedAtMs: params.updatedAtMs ?? Math.max(createdAtMs, lastRecordTimestampMs ?? createdAtMs),
      createdAtMs,
      linkData: { sessionFile: params.filePath },
      ...(cwd ? { cwd } : {}),
    };
  } finally {
    await handle.close();
  }
}

type PiActivityCandidateCursor = Readonly<{
  v: 4;
  kind: 'piCandidateActivity';
  sourceKey: string;
  after: ExternalSessionActivityPosition;
}>;

function decodeActivityCandidateCursor(raw: string): PiActivityCandidateCursor | null {
  const record = decodeCursorRecord(raw);
  const after = record ? parseExternalSessionActivityPosition(record.after) : null;
  return record && record.v === 4 && record.kind === 'piCandidateActivity' && typeof record.sourceKey === 'string' && after
    ? { v: 4, kind: 'piCandidateActivity', sourceKey: record.sourceKey, after }
    : null;
}

function isMissingFile(error: unknown): boolean {
  return Boolean(error && typeof error === 'object' && 'code' in error && (error.code === 'ENOENT' || error.code === 'ENOTDIR'));
}

/** Pi 0.84.3 SessionManager embeds the creation timestamp and ID in native filenames. */
async function readPiLogFacts(filePath: string) {
  const match = /^(\d{4}-\d{2}-\d{2}T\d{2})-(\d{2})-(\d{2})-(\d{3})Z_([A-Za-z0-9](?:[A-Za-z0-9._-]*[A-Za-z0-9])?)\.jsonl$/.exec(basename(filePath));
  if (!match) return null;
  const [, hour, minute, second, millisecond, remoteSessionId] = match;
  if (!remoteSessionId) return null;
  const createdAtMs = parseTimestampMs(`${hour}:${minute}:${second}.${millisecond}Z`);
  if (createdAtMs === null) return null;
  const metadata = await lstat(filePath).catch((error: unknown) => {
    if (isMissingFile(error)) return null;
    throw error;
  });
  if (!metadata?.isFile()) return null;
  return { remoteSessionId, createdAtMs, mtimeMs: metadata.mtimeMs, sizeBytes: metadata.size };
}

function projectPiLogCandidate(filePath: string, facts: NonNullable<Awaited<ReturnType<typeof readPiLogFacts>>>): AgentExternalSessionCandidate {
  return {
    remoteSessionId: facts.remoteSessionId,
    createdAtMs: facts.createdAtMs,
    updatedAtMs: facts.mtimeMs,
    linkData: { sessionFile: filePath },
    logFacts: { sizeBytes: facts.sizeBytes, primaryPath: filePath },
  };
}

/**
 * Pi's activity truth is its records' timestamps, not file mtime: a session's
 * place in Browse is its last record's time (its header's when the tail has
 * none). One bounded tail read per session file; titles and identity are read
 * only for the rows a page serves. The ordering tie-break is the file's path
 * under the sessions root, which is unique without opening the header.
 */
async function listPiSessionActivity(params: Readonly<{
  source: ResolvedPiSource;
  signal: AbortSignal;
}>): Promise<readonly Readonly<{ remoteSessionId: string; updatedAtMs: number; filePath: string }>[]> {
  const sessionsRoot = params.source.sessionsRoot;
  const workspaces = await readdir(sessionsRoot, { withFileTypes: true }).catch((error: unknown) => {
    if (isMissingFile(error)) return [];
    throw error;
  });
  const pendingFiles: Array<Readonly<{ remoteSessionId: string; filePath: string }>> = [];
  if (usesCustomPiSessionRoot(params.source)) {
    for (const file of workspaces) {
      if (isPiSessionFileEntry(file)) {
        pendingFiles.push({ remoteSessionId: file.name, filePath: join(sessionsRoot, file.name) });
      }
    }
  }
  const workspaceDirs = workspaces.filter((workspace) => workspace.isDirectory() && !workspace.isSymbolicLink());
  const workspaceFileLists = await mapWithConcurrency(workspaceDirs, PI_IO_CONCURRENCY, async (workspace) => {
    params.signal.throwIfAborted();
    const workspacePath = join(sessionsRoot, workspace.name);
    const files = await readdir(workspacePath, { withFileTypes: true }).catch((error: unknown) => {
      if (isMissingFile(error)) return [];
      throw error;
    });
    const out: Array<Readonly<{ remoteSessionId: string; filePath: string }>> = [];
    for (const file of files) {
      if (isPiSessionFileEntry(file)) {
        out.push({ remoteSessionId: `${workspace.name}/${file.name}`, filePath: join(workspacePath, file.name) });
      }
    }
    return out;
  });
  for (const list of workspaceFileLists) {
    for (const item of list) pendingFiles.push(item);
  }
  const resolvedRows = await mapWithConcurrency(pendingFiles, PI_IO_CONCURRENCY, async (item) => {
    if (params.signal.aborted) return null;
    try {
      const updatedAtMs = await readLastRecordTimestampMs({ filePath: item.filePath, maxBytes: PI_CANDIDATE_INSPECTION_MAX_BYTES })
        ?? (await readPiV3Header({ filePath: item.filePath, maxBytes: PI_CANDIDATE_INSPECTION_MAX_BYTES }))?.createdAtMs;
      return updatedAtMs == null ? null : { remoteSessionId: item.remoteSessionId, updatedAtMs, filePath: item.filePath };
    } catch (error) {
      if (isMissingFile(error)) return null;
      throw error;
    }
  });
  params.signal.throwIfAborted();
  return resolvedRows.filter((row): row is Readonly<{ remoteSessionId: string; updatedAtMs: number; filePath: string }> => row !== null);
}

/**
 * The conversation Pi's own `--continue` means in `cwd`: the newest in the folder's session
 * directory. A configured directory is shared by all folders, so there the header's cwd decides.
 */
export async function findNewestPiSessionInFolder(params: Readonly<{
  cwd: string;
  env: NodeJS.ProcessEnv;
}>): Promise<Readonly<{ directory: string; sessionId: string | null }>> {
  // Pi names the directory after its physical cwd; Windows keeps the path as it was given.
  const cwd = process.platform === 'win32' ? resolve(params.cwd) : canonicalizePathSync(params.cwd);
  // Pi's session directory variable wins over its agent directory.
  const env = params.env.PI_CODING_AGENT_SESSION_DIR
    ? { ...params.env, PI_CODING_AGENT_DIR: undefined }
    : params.env;
  const source = resolvePiExternalSessionSource({ source: { kind: 'piAgentDir' }, env, cwd })!;
  const shared = usesCustomPiSessionRoot(source);
  const directory = shared ? source.sessionsRoot : join(source.sessionsRoot, formatPiSessionDirectoryForCwd(cwd));
  const entries = await readdir(directory, { withFileTypes: true }).catch((error: unknown) => {
    if (isMissingFile(error)) return [];
    throw error;
  });
  const files = await mapWithConcurrency(entries.filter(isPiSessionFileEntry), PI_IO_CONCURRENCY, async (entry) => {
    const filePath = join(directory, entry.name);
    try {
      return { filePath, mtimeMs: (await stat(filePath)).mtimeMs };
    } catch (error) {
      if (isMissingFile(error)) return null;
      throw error;
    }
  });
  // Pi's stable mtime sort keeps directory enumeration order on ties.
  const newestFirst = files.filter((file) => file !== null).sort((left, right) => right.mtimeMs - left.mtimeMs);
  for (const { filePath, mtimeMs } of newestFirst) {
    const candidate = await inspectPiCandidateFile({ filePath, updatedAtMs: mtimeMs });
    if (!candidate) continue;
    if (shared && (!candidate.cwd || canonicalizePathSync(candidate.cwd) !== canonicalizePathSync(cwd))) continue;
    return { directory, sessionId: candidate.remoteSessionId };
  }
  return { directory, sessionId: null };
}

/**
 * Unsearched Browse in activity order (see `listPiSessionActivity`). A cursor
 * from the retired directory scan is a stale source continuation.
 */
async function listPiCandidatesByActivity(params: Readonly<{
  request: AgentExternalSessionsListCandidatesRequest;
  source: ResolvedPiSource;
}>): Promise<AgentExternalSessionsResult<AgentExternalSessionsListCandidatesResult>> {
  const { request } = params;
  const key = sourceKey(params.source);
  const cursor = request.cursor ? decodeActivityCandidateCursor(request.cursor) : null;
  if (request.cursor && !cursor) {
    // A continuation of the retired directory scan is stale, not malformed.
    return decodeCandidateCursor(request.cursor)?.sourceKey === key
      ? failed('source_invalid', 'Pi candidate cursor source generation is stale or unavailable.', true)
      : failed('invalid_request', 'Pi candidate cursor does not match the resolved source.');
  }
  if (cursor && cursor.sourceKey !== key) {
    return failed('invalid_request', 'Pi candidate cursor does not match the resolved source.');
  }
  const updatedAfterMs = request.updatedAfterMs;
  const entries = (await listPiSessionActivity({ source: params.source, signal: request.signal }))
    .filter((entry) => updatedAfterMs === undefined || entry.updatedAtMs >= updatedAfterMs);
  const countCandidateBytes = createExternalSessionCandidateArrayByteCounter<AgentExternalSessionCandidate>(
    (candidate) => Buffer.byteLength(JSON.stringify(candidate), 'utf8'),
  );
  let page;
  try {
    page = await pageExternalSessionCandidatesByActivity({
      entries,
      after: cursor?.after ?? null,
      limit: request.maxItems,
      signal: request.signal,
      readRows: async (rows) => await mapWithConcurrency(rows, PI_IO_CONCURRENCY, async (row) => await inspectPiCandidateFile({
        filePath: row.filePath,
        fullScanLineLimit: request.maxItems,
        updatedAtMs: row.updatedAtMs,
      })),
      fitsAppend: (candidates, proposed, next) => {
        if (request.maxSerializedBytes === undefined) return true;
        const envelopeBytes = Buffer.byteLength(JSON.stringify(ok({
          candidates: [],
          nextCursor: next ? encodeCursor({ v: 4, kind: 'piCandidateActivity', sourceKey: key, after: next }) : null,
        })), 'utf8');
        return envelopeBytes + countCandidateBytes(candidates, proposed) <= request.maxSerializedBytes;
      },
    });
  } catch (error) {
    if (error instanceof ExternalSessionActivityPageBudgetError) {
      return createAgentExternalSessionsProducerOverflowFailure('Pi candidate result byte budget cannot fit one candidate.');
    }
    throw error;
  }
  const result = ok({
    candidates: page.candidates,
    nextCursor: page.next ? encodeCursor({ v: 4, kind: 'piCandidateActivity', sourceKey: key, after: page.next }) : null,
  });
  return isAgentExternalSessionsResultWithinByteBudget(result, request.maxSerializedBytes)
    ? result
    : createAgentExternalSessionsProducerOverflowFailure('Pi candidate result byte budget cannot fit the page envelope.');
}

type PiTranscriptBranchProjection = Readonly<{
  items: readonly AgentExternalSessionTranscriptItem[];
  knownNonTranscriptPositions: readonly number[];
  unsupportedPositions: readonly number[];
}>;

function projectBranch(
  remoteSessionId: string,
  entries: readonly PiV3SessionTreeEntry[],
  records: readonly Readonly<{ value: unknown; startOffsetBytes: number }>[],
): PiTranscriptBranchProjection {
  const items: AgentExternalSessionTranscriptItem[] = [];
  const knownNonTranscriptPositions: number[] = [];
  const unsupportedPositions: number[] = [];
  const entriesByRecord = new Map(entries.map((entry) => [entry.record, entry]));
  for (const [index, scanned] of records.entries()) {
    const entry = isRecord(scanned.value) ? entriesByRecord.get(scanned.value) : undefined;
    if (!entry) {
      if (isPiV3SessionFileRecord(scanned.value)) continue;
      unsupportedPositions.push(index);
      const id = `pi:${remoteSessionId}:offset:${scanned.startOffsetBytes}`;
      items.push(createExternalSessionUnsupportedTranscriptItem({ agentId: 'pi', id, localId: id,
        createdAtMs: isRecord(scanned.value) ? parseTimestampMs(scanned.value.timestamp) ?? 0 : 0 }));
      continue;
    }
    const projected = projectPiV3SessionEntry({ agentId: 'pi', agentName: 'Pi' }, remoteSessionId, entry);
    if (projected.kind === 'item') {
      items.push(...projected.items);
    } else if (projected.kind === 'known_non_transcript') {
      knownNonTranscriptPositions.push(index);
    } else {
      unsupportedPositions.push(index);
      const id = `pi:${remoteSessionId}:${entry.id}`;
      items.push(createExternalSessionUnsupportedTranscriptItem({ agentId: 'pi', id, localId: id,
        createdAtMs: entry.timestampMs ?? 0 }));
    }
  }
  return { items, knownNonTranscriptPositions, unsupportedPositions };
}

function fingerprintTreeEntry(entry: PiV3SessionTreeEntry): string {
  return createHash('sha256')
    .update(JSON.stringify(entry.record), 'utf8')
    .digest('base64url');
}

function encodeTranscriptCursor(params: Readonly<{
  file: ResolvedPiSessionFile;
  endOffsetBytes: number;
  activeLeafId: string | null;
  activeLeafFingerprint: string | null;
  projection?: PiTranscriptProjectionCursor;
}>): string {
  return encodeCursor({
    v: 2,
    kind: 'piTranscript',
    sessionFile: params.file.filePath,
    sourceGeneration: params.file.sourceGeneration,
    endOffsetBytes: params.endOffsetBytes,
    activeLeafId: params.activeLeafId,
    activeLeafFingerprint: params.activeLeafFingerprint,
    ...(params.projection ? { projection: params.projection } : {}),
  });
}

const FOUND_PI_TREE_ENTRY = Symbol('FOUND_PI_TREE_ENTRY');

async function readLastTreeEntryAtOffset(params: Readonly<{
  filePath: string;
  endOffsetBytes: number;
  maxBytes: number;
}>): Promise<Readonly<{ entry: PiV3SessionTreeEntry | null; readable: boolean }>> {
  let foundEntry: PiV3SessionTreeEntry | null = null;
  try {
    const page = await readJsonlFileBackwardPage({
      filePath: params.filePath,
      endOffsetBytes: params.endOffsetBytes,
      maxBytes: params.maxBytes,
      // The byte window bounds this scan; malformed or non-tree rows cannot
      // displace the last addressable native entry used as the branch anchor.
      maxItems: params.maxBytes,
      chunkBytes: PI_TAIL_ANCHOR_CHUNK_BYTES,
      maxOversizeLineBytes: params.maxBytes,
      onLine(line) {
        const entry = readPiV3TreeEntry(line.value);
        if (entry) {
          foundEntry = entry;
          throw FOUND_PI_TREE_ENTRY;
        }
      },
    });
    if (!page.reachedStart && page.nextEndOffsetBytes >= params.endOffsetBytes) {
      return { entry: null, readable: false };
    }
    return { entry: null, readable: true };
  } catch (error) {
    if (error === FOUND_PI_TREE_ENTRY) {
      return { entry: foundEntry, readable: true };
    }
    throw error;
  }
}

async function readTranscriptCursorAnchor(params: Readonly<{
  file: ResolvedPiSessionFile;
  cursor: PiTranscriptCursorV2;
  maxBytes: number;
}>): Promise<Readonly<{
  entry: PiV3SessionTreeEntry | null;
  matches: boolean | null;
}>> {
  const found = await readLastTreeEntryAtOffset({
    filePath: params.file.filePath,
    endOffsetBytes: params.cursor.endOffsetBytes,
    maxBytes: params.maxBytes,
  });
  if (!found.readable) {
    return { entry: null, matches: null };
  }
  const activeLeaf = found.entry;
  const matches = params.cursor.activeLeafId === null
    ? activeLeaf === null && params.cursor.activeLeafFingerprint === null
    : (
      activeLeaf?.id === params.cursor.activeLeafId
      && params.cursor.activeLeafFingerprint !== null
      && fingerprintTreeEntry(activeLeaf) === params.cursor.activeLeafFingerprint
    );
  return { entry: activeLeaf, matches };
}

function buildCurrentTailFromLeaf(
  file: ResolvedPiSessionFile,
  activeLeaf: PiV3SessionTreeEntry | null,
): Readonly<{
  cursor: string;
  activeLeafId: string | null;
  activeLeafFingerprint: string | null;
}> {
  const activeLeafId = activeLeaf?.id ?? null;
  const activeLeafFingerprint = activeLeaf
    ? fingerprintTreeEntry(activeLeaf)
    : null;
  return {
    activeLeafId,
    activeLeafFingerprint,
    cursor: encodeTranscriptCursor({
      file,
      endOffsetBytes: file.fileSize,
      activeLeafId,
      activeLeafFingerprint,
    }),
  };
}

async function readCurrentTail(params: Readonly<{
  file: ResolvedPiSessionFile;
  maxBytes: number;
}>): Promise<Readonly<{
  cursor: string;
  activeLeafId: string | null;
  activeLeafFingerprint: string | null;
}>> {
  const found = await readLastTreeEntryAtOffset({
    filePath: params.file.filePath,
    endOffsetBytes: params.file.fileSize,
    maxBytes: params.maxBytes,
  });
  return buildCurrentTailFromLeaf(params.file, found.entry);
}

function readSessionFileFromIdentity(
  source: AgentExternalSessionSource,
  linkData?: AgentExternalSessionLinkData,
): string | null {
  const sourceFile = readOptionalString(source.sessionFile);
  const linkFile = readOptionalString(linkData?.sessionFile);
  if (sourceFile && linkFile && canonicalizePathSync(sourceFile) !== canonicalizePathSync(linkFile)) {
    return null;
  }
  return linkFile ?? sourceFile;
}

async function resolvePiInventoryFile(
  source: ResolvedPiSource,
  linkData?: AgentExternalSessionLinkData,
): Promise<string | null> {
  const filePath = readSessionFileFromIdentity(source.source, linkData);
  if (!filePath || !isAbsolute(filePath) || !isPiSessionFileInside(source.sessionsRoot, filePath)) return null;
  const directory = dirname(filePath);
  const directCustomRootFile = directory === source.sessionsRoot && usesCustomPiSessionRoot(source);
  if (!directCustomRootFile && dirname(directory) !== source.sessionsRoot) return null;
  return await canonicalizePath(filePath) === filePath ? filePath : null;
}

/**
 * A public ref carries no private `sessionFile`, so the leaf must replay its
 * own candidate discovery and select the exact winner by the shared candidate
 * precedence contract. Like browse pages, it owns no cache or cross-invocation
 * candidate state.
 */
async function resolvePiUnqualifiedSessionFile(params: Readonly<{
  source: ResolvedPiSource;
  remoteSessionId: string;
  signal: AbortSignal;
}>): Promise<ResolvedPiSessionFile | null> {
  const scan = await createCandidateScan(params.source, '');
  try {
    const budget: PiCandidateChunkBudget = {
      rootEntries: 0,
      fileEntries: 0,
      limit: Number.MAX_SAFE_INTEGER,
    };
    let winner: AgentExternalSessionCandidate | null = null;
    while (!scan.complete) {
      params.signal.throwIfAborted();
      const batch: string[] = [];
      while (batch.length < PI_IO_CONCURRENCY && !scan.complete) {
        const filePath = await nextCandidateFile(scan, budget, params.signal);
        if (!filePath) break;
        batch.push(filePath);
      }
      if (batch.length === 0) break;
      const inspected = await Promise.all(batch.map(async (filePath) => await inspectPiCandidateFile({
        filePath,
        fullScanLineLimit: 1,
      })));
      for (const candidate of inspected) {
        if (
          candidate?.remoteSessionId === params.remoteSessionId
          && (!winner || compareExternalSessionCandidatePrecedence(candidate, winner) < 0)
        ) {
          winner = candidate;
        }
      }
    }
    await validateCandidateScan(scan);
    const winnerPath = readOptionalString(winner?.linkData?.sessionFile);
    if (!winnerPath) return null;
    const resolved = await canonicalizePiSessionFile({
      source: params.source,
      filePath: winnerPath,
      remoteSessionId: params.remoteSessionId,
      maxBytes: PI_CANDIDATE_INSPECTION_MAX_BYTES,
    });
    await validateCandidateScan(scan);
    return resolved;
  } finally {
    await closeCandidateScan(scan);
  }
}

export function createPiExternalSessionsContribution(params: Readonly<{
  env?: NodeJS.ProcessEnv;
}> = {}): AgentExternalSessionsContribution {
  const readEnv = () => params.env ?? process.env;

  const contribution = Object.freeze({
    localHistory: {
      storage: 'files',
      resolveRoots(request) {
        const stopped = getAgentExternalSessionsInvocationFailure(request);
        if (stopped) return stopped;
        const resolved = resolvePiSource({ source: request.source, env: readEnv() });
        return resolved.ok ? ok({ roots: [resolved.value.sessionsRoot] }) : resolved;
      },
      async findCandidates(request) {
        const stopped = getAgentExternalSessionsInvocationFailure(request);
        if (stopped) return stopped;
        const resolved = resolvePiSource({ source: request.source, env: readEnv() });
        if (!resolved.ok) return resolved;
        try {
          const candidates = await Promise.all(request.paths.map(async (path) => {
            const filePath = await resolvePiInventoryFile(resolved.value, { sessionFile: path });
            if (!filePath) return null;
            const facts = await readPiLogFacts(filePath);
            return facts ? projectPiLogCandidate(filePath, facts) : null;
          }));
          return getAgentExternalSessionsInvocationFailure(request) ?? ok({ candidates: candidates.filter(candidate => candidate !== null) });
        } catch {
          return getAgentExternalSessionsInvocationFailure(request)
            ?? failed('agent_error', 'Pi local history metadata could not be read.', true);
        }
      },
      async describeLogs(request) {
        const stopped = getAgentExternalSessionsInvocationFailure(request);
        if (stopped) return stopped;
        const resolved = resolvePiSource({ source: request.source, env: readEnv() });
        if (!resolved.ok) return resolved;
        try {
          const logs = await Promise.all(request.candidates.map(async (candidate) => {
            const { remoteSessionId } = candidate;
            const filePath = await resolvePiInventoryFile(resolved.value, candidate.linkData);
            const facts = filePath ? await readPiLogFacts(filePath) : null;
            const exists = facts?.remoteSessionId === remoteSessionId;
            return {
              remoteSessionId,
              exists,
              sizeBytes: exists ? facts.sizeBytes : null,
              subagentTranscripts: null,
              paths: exists && filePath ? [filePath] : null,
              mtimeMs: exists ? facts.mtimeMs : null,
            };
          }));
          return getAgentExternalSessionsInvocationFailure(request) ?? ok({ logs });
        } catch {
          return getAgentExternalSessionsInvocationFailure(request)
            ?? failed('agent_error', 'Pi local history metadata could not be read.', true);
        }
      },
    },
    readAccounting(request) {
      return readPiNativeAccounting(request, readEnv());
    },
    async resolveSource(request) {
      const stopped = getAgentExternalSessionsInvocationFailure(request);
      if (stopped) return stopped;
      const resolved = resolvePiSource({ source: request.source, env: readEnv() });
      if (!resolved.ok) return resolved;
      if (request.includeAccountingSource === false) return ok({ source: resolved.value.source });
      const inventory = await discoverAgentAccountingJsonlSource([resolved.value.sessionsRoot], request.signal);
      return ok({ source: resolved.value.source, accountingSource: {
        accountingSources: [PI_NATIVE_ACCOUNTING_SOURCE],
        discoveredFileCount: inventory.files.length,
        rootPath: resolved.value.sessionsRoot, rootField: 'sessionsRoot',
        resourceKey: `pi:accounting:${createHash('sha256').update(resolved.value.sessionsRoot).digest('base64url')}`,
        changeObservation: 'watch_file_changes' as const,
        watchFileChanges: { files: [...inventory.files], topologyDirectories: [...inventory.topologyDirectories] },
      } });
    },

    async listCandidates(request): Promise<AgentExternalSessionsResult<AgentExternalSessionsListCandidatesResult>> {
      const stopped = getAgentExternalSessionsInvocationFailure(request);
      if (stopped) return stopped;
      if (!Number.isFinite(request.maxItems) || request.maxItems < 1) {
        return failed('invalid_request', 'Pi external-session candidate limit must be positive.');
      }
      const resolved = resolvePiSource({ source: request.source, env: readEnv() });
      if (!resolved.ok) return resolved;
      const searchTarget = request.logFacts ? 'logFacts' : request.searchTarget ?? 'metadata';
      const contentSearch = searchTarget === 'content';
      const searchTerm = contentSearch ? request.searchTerm ?? '' : readOptionalString(request.searchTerm)?.toLowerCase() ?? '';
      const matchesMetadata = createExternalSessionCandidateMetadataMatcher(searchTerm, 'invariant', 'space-separated');
      const control = contentSearch ? createExternalSessionContentSearchControl({
        signal: request.signal,
        deadlineAtMs: request.scanDeadlineAtMs ?? request.deadlineAtMs,
      }) : null;
      if (!searchTerm && searchTarget === 'metadata') {
        try {
          return await listPiCandidatesByActivity({ request, source: resolved.value });
        } catch (error) {
          const after = getAgentExternalSessionsInvocationFailure(request);
          if (after) return after;
          if (isPluginError(error) && error.code === 'JSONL_RECORD_TOO_LARGE') return failed(error.code, error.message, error.retryable);
          return failed('agent_error', error instanceof Error ? error.message : 'Pi external-session listing failed.', true);
        }
      }
      let yielded = false;
      let partial = false;
      const decodedCursor = request.cursor ? decodeCandidateCursor(request.cursor) : null;
      if (request.cursor && (!decodedCursor || decodedCursor.sourceKey !== sourceKey(resolved.value))) {
        return failed('invalid_request', 'Pi candidate cursor does not match the resolved source.');
      }

      let scan: PiCandidateScanState | null = null;
      try {
        if (decodedCursor && (decodedCursor.searchTerm !== searchTerm || decodedCursor.searchTarget !== searchTarget)) {
          return failed(
            'source_invalid',
            'Pi candidate cursor source generation is stale or unavailable.',
            true,
          );
        }
        scan = await createCandidateScan(resolved.value, searchTerm);
        scan.searchTarget = searchTarget;
        if (decodedCursor) await resumeCandidateScan(scan, decodedCursor, request.signal);
        await validateCandidateScan(scan);
        const limit = Math.trunc(request.maxItems);
        const budget: PiCandidateChunkBudget = {
          rootEntries: 0,
          fileEntries: 0,
          limit,
        };
        const candidates: AgentExternalSessionCandidate[] = [];
        const countCandidateBytes = createExternalSessionCandidateArrayByteCounter<AgentExternalSessionCandidate>(
          (candidate) => Buffer.byteLength(JSON.stringify(candidate), 'utf8'),
        );
        const fitsCandidate = (proposed: AgentExternalSessionCandidate, nextCursor: string): boolean => {
          if (request.maxSerializedBytes === undefined) return true;
          const envelopeBytes = Buffer.byteLength(JSON.stringify(ok({
            candidates: [],
            nextCursor,
            ...(searchTerm ? { searchIncomplete: true } : {}),
            ...(contentSearch ? { contentCoverage: 'partial' as const } : {}),
          })), 'utf8');
          return envelopeBytes + countCandidateBytes(candidates, proposed) <= request.maxSerializedBytes;
        };
        if (!contentSearch) {
          while (budget.fileEntries < limit && !scan.complete) {
            request.signal.throwIfAborted();
            const batch: Array<Readonly<{
              filePath: string;
              positionBefore: PiCandidateScanPosition | null;
              positionAfter: PiCandidateScanPosition;
              scannedBefore: number;
              scannedAfter: number;
            }>> = [];
            while (batch.length < PI_IO_CONCURRENCY && budget.fileEntries < limit && !scan.complete) {
              const filePath = await nextCandidateFile(scan, budget, request.signal);
              if (!filePath) break;
              batch.push({
                filePath,
                positionBefore: scan.lastFilePosition,
                positionAfter: candidateScanPosition(scan),
                scannedBefore: scan.scanned - 1,
                scannedAfter: scan.scanned,
              });
            }
            if (batch.length === 0) break;
            const inspected = await Promise.all(batch.map(async (item) => {
              if (searchTarget === 'logFacts') {
                const facts = await readPiLogFacts(item.filePath);
                return facts
                  && (request.updatedAfterMs === undefined || facts.mtimeMs >= request.updatedAfterMs)
                  && matchesMetadata(facts.remoteSessionId)
                  ? projectPiLogCandidate(item.filePath, facts)
                  : null;
              }
              return await inspectPiCandidateFile({
                filePath: item.filePath,
                fullScanLineLimit: request.maxItems,
                matchesMetadata,
              });
            }));
            let overflowed = false;
            for (let i = 0; i < batch.length; i += 1) {
              const item = batch[i]!;
              const candidate = inspected[i] ?? null;
              if (!candidate) continue;
              const nextCursor = encodeCursor({
                v: 3,
                kind: 'piCandidateIndexScan',
                sourceKey: scan.sourceKey,
                sourceGeneration: scan.sourceGeneration,
                searchTerm: scan.searchTerm,
                searchTarget: scan.searchTarget ?? 'metadata',
                scanned: item.scannedAfter,
                position: item.positionAfter,
              });
              if (!fitsCandidate(candidate, nextCursor)) {
                if (candidates.length === 0) {
                  return createAgentExternalSessionsProducerOverflowFailure(
                    'Pi candidate result byte budget cannot fit one candidate.',
                  );
                }
                scan.pendingFilePath = item.filePath;
                scan.lastFilePosition = item.positionBefore;
                scan.scanned = item.scannedBefore;
                overflowed = true;
                break;
              }
              candidates.push(candidate);
            }
            if (overflowed) break;
          }
        } else {
        while (budget.fileEntries < limit) {
          request.signal.throwIfAborted();
          const filePath = await nextCandidateFile(scan, budget, request.signal);
          if (!filePath) break;
          let candidate: AgentExternalSessionCandidate | null;
          try {
            if (scan.contentProgress && scan.contentProgress.sourceIdentity !== await readContentSourceIdentity(filePath)) {
              throw new PiCandidateSourceChangedError('Pi transcript changed during content search.');
            }
            candidate = await inspectPiCandidateFile({
              filePath,
              fullScanLineLimit: request.maxItems,
            });
            if (candidate && control) {
              const remoteSessionId = candidate.remoteSessionId;
              const resumingContent = scan.contentProgress !== null;
              const sourceIdentity = scan.contentProgress?.sourceIdentity ?? await readContentSourceIdentity(filePath);
              const progress: PiContentSearchProgress = scan.contentProgress ?? {
                sourceIdentity, maxItems: request.maxItems, maxSerializedBytes: request.maxSerializedBytes,
                cursor: undefined, complete: false, itemCount: 0, match: null,
              };
              scan.contentProgress = progress;
              // The native page is indivisible: commit its branch/byte cursor
              // before cooperative yield. Native reads still observe cancellation.
              const nativeControl = createExternalSessionContentSearchControl({ signal: request.signal });
              const readPage = (cursor: string | undefined) => contribution.pageTranscript({
                ...request, maxItems: progress.maxItems, maxSerializedBytes: progress.maxSerializedBytes,
                source: { ...resolved.value.source, sessionFile: filePath }, remoteSessionId,
                direction: 'older', cursor, scannerFileSystem: nativeControl.fileSystem,
              });
              const searched = await searchExternalSessionContent({
                query: searchTerm,
                ...(resumingContent ? {} : { paths: [filePath] }),
                ripgrep: request.ripgrep,
                control,
                pageProgress: progress,
                async decode(matchText, cursor) {
                  if (await readContentSourceIdentity(filePath) !== progress.sourceIdentity) {
                    throw new PiCandidateSourceChangedError('Pi transcript changed during content search.');
                  }
                  const page = await readPage(cursor);
                  if (await readContentSourceIdentity(filePath) !== progress.sourceIdentity) {
                    throw new PiCandidateSourceChangedError('Pi transcript changed during content search.');
                  }
                  if (!page.ok || page.value.truncated) return { records: [], partial: true };
                  return { records: page.value.items.map((item) => {
                    const text = readContentItemText(item);
                    const snippet = text === null ? null : matchText(text);
                    return { id: item.id, ...(snippet === null ? {} : { snippet }) };
                  }), nextCursor: page.value.nextCursor, partial: false };
                },
              });
              if (await readContentSourceIdentity(filePath) !== progress.sourceIdentity) {
                throw new PiCandidateSourceChangedError('Pi transcript changed during content search.');
              }
              scan.contentProgress = null;
              partial ||= searched.partial;
              candidate = searched.match ? { ...candidate, match: searched.match,
                ...(!searched.partial ? { messageCount: progress.itemCount } : {}) } : null;
            }
          } catch (error) {
            if (!(error instanceof ExternalSessionContentSearchYield)) throw error;
            scan.pendingFilePath = filePath;
            scan.scanned -= 1;
            yielded = true;
            break;
          }
          if (!candidate) continue;
          const nextCursor = encodeCandidateScan(scan);
          if (!fitsCandidate(candidate, nextCursor)) {
            if (candidates.length === 0) {
              return createAgentExternalSessionsProducerOverflowFailure(
                'Pi candidate result byte budget cannot fit one candidate.',
              );
            }
            scan.pendingFilePath = filePath;
            scan.scanned -= 1;
            break;
          }
          candidates.push(candidate);
        }
        }

        if (!yielded && !scan.complete && !scan.pendingFilePath) {
          const peekBudget: PiCandidateChunkBudget = {
            rootEntries: budget.rootEntries,
            fileEntries: budget.fileEntries,
            limit: limit + 1,
          };
          const nextFilePath = await nextCandidateFile(scan, peekBudget, request.signal);
          if (nextFilePath) {
            scan.pendingFilePath = nextFilePath;
            scan.scanned -= 1;
          }
        }
        await validateCandidateScan(scan);
        request.signal.throwIfAborted();
        const after = getAgentExternalSessionsInvocationFailure(request);
        if (after) {
          return after;
        }
        const hasMore = !scan.complete || scan.pendingFilePath !== null;
        const nextCursor = hasMore
          ? encodeCandidateScan(scan)
          : null;
        const value: AgentExternalSessionsListCandidatesResult = {
          candidates,
          nextCursor,
          ...(searchTerm && hasMore ? { searchIncomplete: true } : {}),
          ...(contentSearch ? { contentCoverage: hasMore || partial ? 'partial' as const : 'complete' as const } : {}),
        };
        const result = ok(value);
        if (!isAgentExternalSessionsResultWithinByteBudget(result, request.maxSerializedBytes)) {
          return createAgentExternalSessionsProducerOverflowFailure(
            'Pi candidate result byte budget cannot fit the page envelope.',
          );
        }
        return result;
      } catch (error) {
        const after = getAgentExternalSessionsInvocationFailure(request);
        if (after) {
          return after;
        }
        if (isPluginError(error) && error.code === 'JSONL_RECORD_TOO_LARGE') return failed(error.code, error.message, error.retryable);
        if (error instanceof PiCandidateSourceChangedError) {
          return failed('source_invalid', error.message, true);
        }
        return failed(
          'agent_error',
          error instanceof Error ? error.message : 'Pi external-session listing failed.',
          true,
        );
      } finally {
        await closeCandidateScan(scan);
      }
    },

    async hydrateCandidates(request) {
      const stopped = getAgentExternalSessionsInvocationFailure(request);
      if (stopped) return stopped;
      const resolved = resolvePiSource({ source: request.source, env: readEnv() });
      if (!resolved.ok) return resolved;
      try {
        const candidates = await Promise.all(request.candidates.map(async (candidate) => {
          const filePath = await resolvePiInventoryFile(resolved.value, candidate.linkData);
          if (!filePath) return candidate;
          const metadata = await lstat(filePath).catch((error: unknown) => {
            if (isMissingFile(error)) return null;
            throw error;
          });
          if (!metadata?.isFile()) return candidate;
          const inspected = await inspectPiCandidateFile({
            filePath,
            updatedAtMs: candidate.updatedAtMs,
          }).catch((error: unknown) => {
            if (isMissingFile(error)) return null;
            throw error;
          });
          if (inspected?.remoteSessionId !== candidate.remoteSessionId) return candidate;
          return {
            ...candidate,
            ...(inspected.title ? { title: inspected.title } : {}),
            ...(inspected.cwd ? { cwd: inspected.cwd } : {}),
          };
        }));
        const result = getAgentExternalSessionsInvocationFailure(request) ?? ok({ candidates });
        return isAgentExternalSessionsResultWithinByteBudget(result, request.maxSerializedBytes)
          ? result
          : createAgentExternalSessionsProducerOverflowFailure('Pi candidate hydration exceeds the host byte bound.');
      } catch {
        return getAgentExternalSessionsInvocationFailure(request)
          ?? failed('agent_error', 'Pi candidate display details could not be read.', true);
      }
    },

    async resolveLinkIdentity(request) {
      const stopped = getAgentExternalSessionsInvocationFailure(request);
      if (stopped) return stopped;
      const resolved = resolvePiSource({ source: request.source, env: readEnv() });
      if (!resolved.ok) return resolved;
      const requestedFile = readSessionFileFromIdentity(request.source, request.linkData);
      let file: ResolvedPiSessionFile | null;
      try {
        file = requestedFile
          ? await canonicalizePiSessionFile({
              source: resolved.value,
              filePath: requestedFile,
              remoteSessionId: request.remoteSessionId,
              maxBytes: PI_CANDIDATE_INSPECTION_MAX_BYTES,
            })
          : await resolvePiUnqualifiedSessionFile({
              source: resolved.value,
              remoteSessionId: request.remoteSessionId,
              signal: request.signal,
            });
      } catch (error) {
        const after = getAgentExternalSessionsInvocationFailure(request);
        if (after) return after;
        if (error instanceof PiCandidateSourceChangedError) {
          return failed('source_invalid', error.message, true);
        }
        return failed(
          'agent_error',
          error instanceof Error ? error.message : 'Pi external-session identity resolution failed.',
          true,
        );
      }
      const after = getAgentExternalSessionsInvocationFailure(request);
      if (after) return after;
      if (!file) return failed('candidate_not_found', 'Pi external-session candidate was not found.');
      return ok({
        source: {
          ...resolved.value.source,
          sessionFile: file.filePath,
        },
        remoteSessionId: request.remoteSessionId,
        linkData: buildPiExternalSessionLinkData({
          remoteSessionId: request.remoteSessionId,
          sessionFile: file.filePath,
        }),
      });
    },

    async resolveLinkedIdentity(request) {
      const stopped = getAgentExternalSessionsInvocationFailure(request);
      if (stopped) return stopped;
      const resolved = resolvePiSource({ source: request.source, env: readEnv() });
      if (!resolved.ok) return resolved;
      const requestedFile = readSessionFileFromIdentity(request.source, request.linkData);
      if (!requestedFile) {
        return failed('invalid_request', 'Pi linked identity requires a source-qualified session file.');
      }
      const file = await canonicalizePiSessionFile({
        source: resolved.value,
        filePath: requestedFile,
        remoteSessionId: request.remoteSessionId,
        maxBytes: request.maxSerializedBytes,
      }).catch(() => null);
      const after = getAgentExternalSessionsInvocationFailure(request);
      if (after) return after;
      if (!file) return failed('unavailable', 'Pi linked session file is unavailable.', true);
      return ok({
        source: {
          ...resolved.value.source,
          sessionFile: file.filePath,
        },
        remoteSessionId: request.remoteSessionId,
        linkData: buildPiExternalSessionLinkData({
          remoteSessionId: request.remoteSessionId,
          sessionFile: file.filePath,
        }),
      });
    },

    async pageTranscript(request: AgentExternalSessionsPageTranscriptRequest & Readonly<{ scannerFileSystem?: JsonlScannerFileSystem }>): Promise<AgentExternalSessionsResult<AgentExternalSessionsTranscriptPage>> {
      try {
        const stopped = getAgentExternalSessionsInvocationFailure(request);
        if (stopped) return stopped;
        if (request.direction !== 'older') {
          return failed('unsupported', 'Pi transcript paging supports only older pages.');
        }
        if (!Number.isFinite(request.maxItems) || request.maxItems < 1) {
          return failed('invalid_request', 'Pi external-session transcript limit must be positive.');
        }
        const resolved = resolvePiSource({ source: request.source, env: readEnv() });
        if (!resolved.ok) return resolved;
        const requestedFile = readSessionFileFromIdentity(request.source);
        if (!requestedFile) return failed('invalid_request', 'Pi transcript source requires a session file.');
        const file = await canonicalizePiSessionFile({
          source: resolved.value,
          filePath: requestedFile,
          remoteSessionId: request.remoteSessionId,
          maxBytes: request.maxSerializedBytes,
        }).catch((error: unknown) => {
          if (isPluginError(error) && error.code === 'JSONL_RECORD_TOO_LARGE') throw error;
          return null;
        });
        if (!file) return failed('unavailable', 'Pi linked session file is unavailable.', true);

        const decodedCursor = request.cursor ? decodeTranscriptCursor(request.cursor) : null;
        if (request.cursor && (!decodedCursor || decodedCursor.sessionFile !== file.filePath)) {
          return failed('invalid_request', 'Pi transcript cursor does not match the resolved source.');
        }
        const sourceReplaced = Boolean(decodedCursor && decodedCursor.sourceGeneration !== file.sourceGeneration);
        const projection = sourceReplaced ? undefined : decodedCursor?.projection;
        if (projection?.kind === 'after') {
          return failed('invalid_request', 'Pi transcript cursor is not valid for older paging.');
        }
        const endOffsetBytes = sourceReplaced || !decodedCursor
          ? file.fileSize
          : Math.min(file.fileSize, decodedCursor.endOffsetBytes);
        const expectedLeafId = sourceReplaced ? undefined : decodedCursor?.activeLeafId;
        const page = await readJsonlFileBackwardPage({
          filePath: file.filePath,
          endOffsetBytes,
          includeMalformedRecords: true,
          maxBytes: projection?.nativeMaxSerializedBytes ?? request.maxSerializedBytes,
          maxItems: projection?.nativeMaxItems ?? Math.trunc(request.maxItems),
          maxOversizeLineBytes: projection?.nativeMaxSerializedBytes ?? request.maxSerializedBytes,
          ...(request.scannerFileSystem ? { fileSystem: request.scannerFileSystem } : {}),
        });
        const afterPage = getAgentExternalSessionsInvocationFailure(request);
        if (afterPage) return afterPage;
        if (!page.reachedStart && page.nextEndOffsetBytes >= endOffsetBytes) {
          const result = ok({ items: [], nextCursor: null, hasMore: false, truncated: true });
          return isAgentExternalSessionsResultWithinByteBudget(result, request.maxSerializedBytes)
            ? result
            : createAgentExternalSessionsProducerOverflowFailure(
              'Pi transcript result byte budget cannot fit the page envelope.',
            );
        }
        const values = page.items.map((item) => item.value);
        const expectedLeafPresent = expectedLeafId === undefined
          || expectedLeafId === null
          || values.some((value) => isRecord(value) && value.id === expectedLeafId);
        if (projection && !expectedLeafPresent) {
          return failed('source_invalid', 'Pi transcript changed while replaying a partial record.', true);
        }
        const folded = foldPiV3SessionTree(values, {
          ...(expectedLeafId == null ? {} : { activeLeafId: expectedLeafId }),
        });
        const foldIntegrity = foldIntegrityFailure(folded);
        if (foldIntegrity) return foldIntegrity;
        const projectedBranch = projectBranch(request.remoteSessionId,
          expectedLeafPresent ? folded.activeBranch : [], page.items);
        const items = projectedBranch.items;
        const earliest = expectedLeafPresent ? folded.activeBranch[0] ?? null : null;
        const nextActiveLeafId = expectedLeafPresent
          ? earliest?.parentId ?? null
          : expectedLeafId ?? null;
        if (projection && page.nextEndOffsetBytes !== projection.resumeEndOffsetBytes) {
          return failed('source_invalid', 'Pi transcript changed while replaying a partial record.', true);
        }
        const limit = Math.trunc(request.maxItems);
        let emittedItems: readonly AgentExternalSessionTranscriptItem[] = items;
        let hasMore = !page.reachedStart && (Boolean(nextActiveLeafId) || folded.activeBranch.length === 0);
        let nextCursor: string | null = hasMore
          ? encodeTranscriptCursor({
            file,
            endOffsetBytes: page.nextEndOffsetBytes,
            activeLeafId: nextActiveLeafId,
            activeLeafFingerprint: null,
          })
          : null;
        if (projection) {
          if (projection.itemEnd > items.length) {
            return failed('source_invalid', 'Pi transcript changed while replaying a partial record.', true);
          }
          const itemStart = Math.max(0, projection.itemEnd - limit);
          emittedItems = items.slice(itemStart, projection.itemEnd);
          if (emittedItems.length === 0) {
            return failed('source_invalid', 'Pi transcript changed while replaying a partial record.', true);
          }
          if (itemStart > 0) {
            hasMore = true;
            nextCursor = encodeTranscriptCursor({
              file,
              endOffsetBytes,
              activeLeafId: decodedCursor?.activeLeafId ?? null,
              activeLeafFingerprint: null,
              projection: { ...projection, itemEnd: itemStart },
            });
          } else {
            hasMore = Boolean(projection.resumeActiveLeafId);
            nextCursor = hasMore
              ? encodeTranscriptCursor({
                file,
                endOffsetBytes: projection.resumeEndOffsetBytes,
                activeLeafId: projection.resumeActiveLeafId,
                activeLeafFingerprint: null,
              })
              : null;
          }
        } else if (items.length > limit) {
          const itemStart = items.length - limit;
          emittedItems = items.slice(itemStart);
          hasMore = true;
          nextCursor = encodeTranscriptCursor({
            file,
            endOffsetBytes,
            activeLeafId: folded.activeLeafId,
            activeLeafFingerprint: null,
            projection: {
              kind: 'older',
              nativeMaxItems: limit,
              nativeMaxSerializedBytes: request.maxSerializedBytes,
              itemEnd: itemStart,
              resumeEndOffsetBytes: page.nextEndOffsetBytes,
              resumeActiveLeafId: nextActiveLeafId,
            },
          });
        }
        // A missing parent inside a WINDOW is the pagination handoff. A missing
        // parent once the backward reader has consumed the first byte of the file
        // is not: the branch has no root in this source, so its reachable suffix
        // is not the transcript. Reporting ordinary completion here publishes a
        // partial history as authoritative and retires the continuation that
        // would have surfaced the gap.
        if (!hasMore && page.reachedStart && nextActiveLeafId !== null && !page.diagnostics?.length) {
          return failed(
            'agent_error',
            'Pi transcript branch reaches the start of its source with an unresolved parent entry.',
          );
        }
        const tail = request.cursor && !sourceReplaced
          ? null
          : folded.activeBranch.length > 0
            ? buildCurrentTailFromLeaf(file, folded.activeBranch.at(-1)!)
            : page.reachedStart
              ? buildCurrentTailFromLeaf(file, null)
              : await readCurrentTail({ file, maxBytes: request.maxSerializedBytes });
        const afterTail = getAgentExternalSessionsInvocationFailure(request);
        if (afterTail) return afterTail;
        const diagnostics = [
          ...(page.diagnostics ?? []),
          ...(projectedBranch.unsupportedPositions.length > 0 ? [{
            code: 'external_sessions_transcript_unsupported_record', severity: 'benign' as const,
            count: projectedBranch.unsupportedPositions.length,
            positions: projectedBranch.unsupportedPositions.slice(0, 200),
          }] : []),
        ];
        const result: AgentExternalSessionsResult<AgentExternalSessionsTranscriptPage> = ok({
          items: emittedItems,
          nextCursor,
          ...(tail ? { tailCursor: tail.cursor } : {}),
          hasMore,
          ...(diagnostics.length ? { diagnostics } : {}),
          ...(sourceReplaced || page.tailOffsetBytes !== endOffsetBytes ? { truncated: true } : {}),
        });
        return isAgentExternalSessionsResultWithinByteBudget(result, request.maxSerializedBytes)
          ? result
          : createAgentExternalSessionsProducerOverflowFailure(
            'Pi transcript result byte budget cannot fit the page envelope.',
          );
      } catch (error) {
        const stopped = getAgentExternalSessionsInvocationFailure(request);
        if (stopped) return stopped;
        if (isPluginError(error) && error.code === 'JSONL_RECORD_TOO_LARGE') return failed(error.code, error.message, error.retryable);
        throw error;
      }
    },

    async readAfterTranscript(request) {
      try {
        const stopped = getAgentExternalSessionsInvocationFailure(request);
        if (stopped) return stopped;
        if (!Number.isFinite(request.maxItems) || request.maxItems < 1) {
          return failed('invalid_request', 'Pi external-session transcript limit must be positive.');
        }
        const resolved = resolvePiSource({ source: request.source, env: readEnv() });
        if (!resolved.ok) return resolved;
        const requestedFile = readSessionFileFromIdentity(request.source);
        if (!requestedFile) return failed('invalid_request', 'Pi transcript source requires a session file.');
        const file = await canonicalizePiSessionFile({
          source: resolved.value,
          filePath: requestedFile,
          remoteSessionId: request.remoteSessionId,
          maxBytes: request.maxSerializedBytes,
        }).catch((error: unknown) => {
          if (isPluginError(error) && error.code === 'JSONL_RECORD_TOO_LARGE') throw error;
          return null;
        });
        if (!file) return ok({ outcome: 'source_unavailable' });
        const cursor = decodeTranscriptCursor(request.cursor);
        if (!cursor || cursor.sessionFile !== file.filePath) {
          return ok({ outcome: 'source_replaced' });
        }
        const projection = cursor.projection;
        if (projection?.kind === 'older') {
          return ok({ outcome: 'source_replaced' });
        }
        if (
          cursor.sourceGeneration !== file.sourceGeneration
          || cursor.endOffsetBytes > file.fileSize
        ) {
          return ok({ outcome: 'source_replaced' });
        }
        const anchor = await readTranscriptCursorAnchor({
          file,
          cursor,
          maxBytes: request.maxSerializedBytes,
        });
        const afterAnchor = getAgentExternalSessionsInvocationFailure(request);
        if (afterAnchor) return afterAnchor;
        if (anchor.matches === null) return ok({ outcome: 'read_failed' });
        if (!anchor.matches) {
          return ok({ outcome: 'source_replaced' });
        }
        if (cursor.endOffsetBytes === file.fileSize && !projection) {
          return ok({ outcome: 'already_current' });
        }

        const page = await readJsonlFileForward({
          filePath: file.filePath,
          offsetBytes: cursor.endOffsetBytes,
          includeMalformedRecords: true,
          chunkBytes: PI_ACTIVITY_TAIL_CHUNK_BYTES,
          maxBytes: projection?.nativeMaxSerializedBytes ?? request.maxSerializedBytes,
          maxItems: projection?.nativeMaxItems ?? Math.trunc(request.maxItems),
          maxOversizeLineBytes: projection?.nativeMaxSerializedBytes ?? request.maxSerializedBytes,
        });
        const afterPage = getAgentExternalSessionsInvocationFailure(request);
        if (afterPage) return afterPage;
        const pageValues = page.items.map((item) => item.value);
        const afterStat = await stat(file.filePath, { bigint: true }).catch(() => null);
        if (!afterStat?.isFile()) {
          return ok({ outcome: 'source_replaced' });
        }
        const afterGeneration = formatPiExternalSessionFileGeneration(request.remoteSessionId, {
          dev: afterStat.dev,
          ino: afterStat.ino,
          birthtimeMs: Number(afterStat.birthtimeNs / 1_000_000n),
          mtimeMs: Number(afterStat.mtimeNs / 1_000_000n),
        });
        if (afterGeneration !== file.sourceGeneration || Number(afterStat.size) < cursor.endOffsetBytes) {
          return ok({ outcome: 'source_replaced' });
        }
        if (formatPiStatStamp(afterStat) !== file.statStamp) {
          const anchorAfterPage = await readTranscriptCursorAnchor({
            file,
            cursor,
            maxBytes: request.maxSerializedBytes,
          });
          const afterAnchorRecheck = getAgentExternalSessionsInvocationFailure(request);
          if (afterAnchorRecheck) return afterAnchorRecheck;
          if (anchorAfterPage.matches === null) return ok({ outcome: 'read_failed' });
          if (!anchorAfterPage.matches) {
            return ok({ outcome: 'source_replaced' });
          }
        }

        const folded = foldPiV3SessionTree([
          ...(anchor.entry ? [anchor.entry.record] : []),
          ...pageValues,
        ]);
        const foldIntegrity = foldIntegrityFailure(folded);
        if (foldIntegrity) return foldIntegrity;
        const previousLeafIndex = cursor.activeLeafId === null
          ? null
          : folded.activeBranch.findIndex((entry) => entry.id === cursor.activeLeafId);
        const previousLeaf = previousLeafIndex === null || previousLeafIndex < 0
          ? null
          : folded.activeBranch[previousLeafIndex] ?? null;
        if (
          (previousLeafIndex === null && folded.activeBranch[0]?.parentId !== null)
          || (previousLeafIndex !== null && previousLeafIndex < 0)
          || (
            previousLeaf !== null
            && (
              cursor.activeLeafFingerprint === null
              || fingerprintTreeEntry(previousLeaf) !== cursor.activeLeafFingerprint
            )
          )
        ) {
          return ok({ outcome: 'gap_or_cursor_expired' });
        }
        const newBranch = previousLeafIndex === null
          ? folded.activeBranch
          : folded.activeBranch.slice(previousLeafIndex + 1);
        const projectedBranch = projectBranch(request.remoteSessionId, newBranch, page.items);
        const items = projectedBranch.items;
        const knownNonTranscriptPositions = projectedBranch.knownNonTranscriptPositions;
        const diagnostics = [
          ...(page.diagnostics ?? []),
          ...(projectedBranch.unsupportedPositions.length > 0 ? [{
            code: 'external_sessions_transcript_unsupported_record', severity: 'benign' as const,
            count: projectedBranch.unsupportedPositions.length,
            positions: projectedBranch.unsupportedPositions.slice(0, 200),
          }] : []),
          ...(knownNonTranscriptPositions.length > 0
            ? [createExternalSessionNonTranscriptDiagnostic(knownNonTranscriptPositions)]
            : []),
        ];
        if (items.length === 0 && newBranch.length === 0 && !page.diagnostics?.length) {
          return ok({ outcome: 'gap_or_cursor_expired' });
        }
        const nextActiveLeaf = folded.activeBranch.at(-1) ?? null;
        if (projection && page.nextOffsetBytes !== projection.resumeEndOffsetBytes) {
          return failed('source_invalid', 'Pi transcript changed while replaying a partial record.', true);
        }
        const limit = Math.trunc(request.maxItems);
        let emittedItems: readonly AgentExternalSessionTranscriptItem[] = items;
        let nextCursor = encodeTranscriptCursor({
          file,
          endOffsetBytes: page.nextOffsetBytes,
          activeLeafId: nextActiveLeaf?.id ?? null,
          activeLeafFingerprint: nextActiveLeaf
            ? fingerprintTreeEntry(nextActiveLeaf)
            : null,
        });
        let boundary = nextActiveLeaf?.id ?? `offset:${page.nextOffsetBytes}`;
        if (projection) {
          if (projection.nextItemIndex > items.length) {
            return failed('source_invalid', 'Pi transcript changed while replaying a partial record.', true);
          }
          emittedItems = items.slice(projection.nextItemIndex, projection.nextItemIndex + limit);
          if (emittedItems.length === 0) {
            return failed('source_invalid', 'Pi transcript changed while replaying a partial record.', true);
          }
          const nextItemIndex = projection.nextItemIndex + emittedItems.length;
          boundary = `${nextActiveLeaf?.id ?? `offset:${page.nextOffsetBytes}`}:item:${nextItemIndex}`;
          nextCursor = nextItemIndex < items.length
            ? encodeTranscriptCursor({
              file,
              endOffsetBytes: cursor.endOffsetBytes,
              activeLeafId: cursor.activeLeafId,
              activeLeafFingerprint: cursor.activeLeafFingerprint,
              projection: { ...projection, nextItemIndex },
            })
            : encodeTranscriptCursor({
              file,
              endOffsetBytes: projection.resumeEndOffsetBytes,
              activeLeafId: projection.resumeActiveLeafId,
              activeLeafFingerprint: projection.resumeActiveLeafFingerprint,
            });
        } else if (items.length > limit) {
          emittedItems = items.slice(0, limit);
          boundary = `${nextActiveLeaf?.id ?? `offset:${page.nextOffsetBytes}`}:item:${emittedItems.length}`;
          nextCursor = encodeTranscriptCursor({
            file,
            endOffsetBytes: cursor.endOffsetBytes,
            activeLeafId: cursor.activeLeafId,
            activeLeafFingerprint: cursor.activeLeafFingerprint,
            projection: {
              kind: 'after',
              nativeMaxItems: limit,
              nativeMaxSerializedBytes: request.maxSerializedBytes,
              nextItemIndex: emittedItems.length,
              resumeEndOffsetBytes: page.nextOffsetBytes,
              resumeActiveLeafId: nextActiveLeaf?.id ?? null,
              resumeActiveLeafFingerprint: nextActiveLeaf
                ? fingerprintTreeEntry(nextActiveLeaf)
                : null,
            },
          });
        }
        const result: AgentExternalSessionsResult<AgentExternalSessionsReadAfterTranscriptResult> = ok({
          outcome: 'advanced',
          items: emittedItems,
          nextCursor,
          boundary,
          hasMore:
            page.nextOffsetBytes < file.fileSize
            || (
              projection !== undefined
                ? projection.nextItemIndex + emittedItems.length < items.length
                : items.length > limit
            ),
          ...(diagnostics.length > 0 ? { diagnostics } : {}),
        });
        return isAgentExternalSessionsResultWithinByteBudget(result, request.maxSerializedBytes)
          ? result
          : createAgentExternalSessionsProducerOverflowFailure(
            'Pi transcript result byte budget cannot fit the readAfter envelope.',
          );
      } catch (error) {
        const stopped = getAgentExternalSessionsInvocationFailure(request);
        if (stopped) return stopped;
        if (isPluginError(error) && error.code === 'JSONL_RECORD_TOO_LARGE') return failed(error.code, error.message, error.retryable);
        throw error;
      }
    },
  } satisfies AgentExternalSessionsContribution);
  return contribution;
}

export const piExternalSessionsContribution: AgentExternalSessionsContribution = createPiExternalSessionsContribution();
