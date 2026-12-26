import { Buffer } from 'node:buffer';
import type { ProcessEnvInput } from '@/utils/processEnv/buildScopedProcessEnv';
import { invalidateProcessLaunchDiscovery } from '@/processes/launchNotification';
import { withProcessOwnerEnvironment } from '@/processes/ownerTag';
import { stripCliApiTokenEnvironment } from '@/auth/cliApiToken';
import { randomUUID } from 'node:crypto';
import { stripVTControlCharacters } from 'node:util';
import { probeProcessGroupLiveness } from '@happier-dev/cli-common/process';

import { TERMINAL_STREAM_MAX_FRAME_DECODED_BYTES, TERMINAL_STREAM_MAX_FRAMES } from '@happier-dev/protocol/terminal/stream';
import { terminalInputEventToPtyAction } from '@happier-dev/protocol/terminal/inputEncoding';
import type {
  DaemonTerminalErrorCode,
  DaemonTerminalListEntryV1,
  TerminalStreamFrame,
  TerminalStreamReadRequest,
  TerminalStreamReadResponse,
  TerminalStreamInputRequest,
  TerminalStreamInputResponse,
} from '@happier-dev/protocol';

import type { TerminalProcessRegistry } from '@/daemon/local/services/inventory/terminalRegistry';
import type { OwnerRemainderCapture, OwnerRemainderPort } from '@/daemon/processes/endOwnerRemainder';
import type { LiveWorkItemV1, LiveWorkProducerV1 } from '@/daemon/lifecycle/managedActivity';
import type { DaemonAdmissionDrain } from '@/daemon/lifecycle/admissionDrain';
import type { TerminalGuardStateV1 } from '@happier-dev/protocol/machines/guard/terminalGuardStateV1';
import { waitForChangeOrDeadline } from '@/daemon/lifecycle/waitForChangeOrDeadline';
import { captureEndedProcessGroup, createProcessTreeTerminator, terminateProcessTree, type ProcessTreeOptions, type ProcessTreeRoot } from '@/processes/terminate/terminateProcessTree';
import {
  queryProcessCustodyJob,
  type ProcessCustodyExecFile,
} from '@/subprocess/supervision/processCustody';

import { createTerminalByteRing, type TerminalByteRing, type TerminalByteRingChunk } from './byteRing';
import { normalizeByteOffset } from './cursors';
import { createUtf8StreamDecoder } from './decode';
import { createTerminalPtyMetrics, type TerminalPtyMetrics } from './metrics';
import type { Disposable, PtyProvider, PtyProcess } from './provider';
import type { TerminalLaunchProcess } from './launch';
import type { HostAuthorizedPluginExecLaunch } from '@/plugins/runtime/invocation/services/exec';
import type { ProviderRedactionLease } from '@/providers/spawn/redaction';
import { resolveTerminalShell } from './shells';
import { createTerminalNativeLaunch } from './nativeLaunch';
import { withAgentLaunchOperationSelfRetirement } from '@/daemon/agentIsolation/agentLaunchFrame';
import { readAgentLaunchTerminalExecFailure } from '@/daemon/agentIsolation/agentLaunchDiagnostics';
import type { AgentIsolationMemberNativeIdentity } from '@/daemon/agentIsolation/agentIsolationNativeIdentity';
import { createTerminalUrlDetector, type DetectedTerminalUrl } from './urlDetection';
import { classifySpawnFailure, spawnFailureMessage, type SpawnFailure, type SpawnFailureLimitsReader } from '@/processes/spawnFailure/classifySpawnFailure';
import { resolveWorkspacePtyTarget } from '@/daemon/sessions/sessionTargetWorkspaces';
import type { WorkspaceSourcePlacement } from '@/workspaces/source/workspaceSource';
import { resolveSessionProcessPtyTarget } from '@/subprocess/supervision/sessionHolder';
import { resolveHolderWorkspaceCommand } from '@/workspaces/source/holderWorkspaceCommand';
import { spawnHolderPtyProcess, startAuxiliaryAgentPtyProcess, type HeldAgentPtyProcess, type HeldAgentPtyRequest } from './holderProcess';
import { createTerminalServiceProcess } from './serviceProcess';
import type { PluginProcessOutput } from '@happier-dev/plugin-sdk/exec';
import { PluginError } from '@happier-dev/plugin-sdk';

type ErrorResult = Readonly<{
  ok: false;
  errorCode: DaemonTerminalErrorCode;
  error: string;
  spawnFailure?: SpawnFailure;
}>;

type EnsureOk = Readonly<{ ok: true; terminalId: string; reused: boolean; personShell?: import('@happier-dev/protocol/daemon/terminal').DaemonPersonTerminalPresentationV1 }>;
type EnsureResult = EnsureOk | ErrorResult | NonNullable<ReturnType<typeof readAgentLaunchTerminalExecFailure>>;
type SimpleOk = Readonly<{ ok: true }>;

export type TerminalProcessExitObservation =
  | Readonly<{ kind: 'exited'; exit: Readonly<{ exitCode: number | null; signal: number | null }>;
      /** Host-private cause; native code/signal remain unmodified on both stream transports. */
      terminationCause?: 'stop_requested' }>
  | Readonly<{ kind: 'unavailable' }>;

export type TerminalProcessStopObservation = Readonly<{ kind: 'requested' | 'unconfirmed' | 'exited' | 'unavailable' }>;
type TerminalProcessExitEvent = TerminalProcessExitObservation | Readonly<{ kind: 'outcome_uncertain' }>;

/** Host-private accepted attribution. This is never parsed from a terminal request. */
type TerminalPtyCustodyBase = Readonly<{
  /** Immutable admitted Home; serverId remains the local routing profile. */
  homeServerIdentityId?: string;
  serverId: string;
  requesterAccountId: string;
  machineId: string;
  installationId: string;
  rootPath: string;
}>;

export type TerminalPtyProjectCustody = TerminalPtyCustodyBase & Readonly<{
  kind?: undefined;
  sessionId?: never;
  workspaceRefId: string;
  projectKey: string;
  workspace?: WorkspaceSourcePlacement['workspace'];
}>;
export type TerminalPtySessionCustody = TerminalPtyCustodyBase & Readonly<{
  kind: 'session'; sessionId: string; requiresManagedTarget?: true; workspaceRefId?: never; projectKey?: never;
}>;
export type TerminalPtyMachineCustody = TerminalPtyCustodyBase & Readonly<{
  kind: 'machine'; sessionId?: never; workspaceRefId?: never; projectKey?: never;
}>;
export type TerminalPtyCustody = TerminalPtyProjectCustody | TerminalPtySessionCustody | TerminalPtyMachineCustody;

type TerminalPtyInputOptions = Readonly<{
  signal?: AbortSignal;
  /** A viewer that types takes the size it last asked for (the most recently active viewer sets the size). */
  viewerId?: string;
}>;

export type TerminalPtyEnsureInput = Readonly<{
  terminalKey: string;
  cwd: string;
  cols?: number;
  rows?: number;
  launchProcess?: TerminalLaunchProcess;
  /** Launch environment retained by this owner for a Session restart. */
  recordedEnvironment?: NodeJS.ProcessEnv;
  /** Actual B4 final tuple, supplied only by the host Project preparation owner. */
  authorizedProjectLaunch?: HostAuthorizedPluginExecLaunch;
  /** Output custody borrowed from an admitted service generation until the shell exits. */
  outputRedaction?: ProviderRedactionLease;
  /** Supervisor-only native launch; public terminal requests cannot create this classification. */
  serviceProcess?: true;
  /** Canonical finalizer output for an admitted non-Project person shell. */
  authorizedNativeLaunch?: HostAuthorizedPluginExecLaunch;
  /** The Session's existing launch owner supplies the native tuple for its auxiliary presenter. */
  auxiliaryAgent?: true;
  /** Observed OS tuple from the same prepared native-operation owner. */
  nativeExecutionIdentity?: AgentIsolationMemberNativeIdentity;
  personShell?: EnsureOk['personShell'];
  sessionId?: string;
  /** Authenticated custody; supplied by the admitting owner, never a terminal request body. */
  requesterAccountId?: string;
  custody?: TerminalPtyCustody;
  /** Finite direct processes retain custody until observed process settlement. */
  holdUntilExit?: true;
  /** Raw Machine starts supply the canonical drain; accepted finite work has its own admission owner. */
  admissionDrain?: DaemonAdmissionDrain;
  /**
   * A Session's terminal-mode Agent (the PTY terminal host). Its launch environment is used
   * as given, and the host's screen observes its output and exit from the moment it starts.
   */
  agent?: TerminalPtyAgentLaunch;
  signal?: AbortSignal;
}>;

export type TerminalPtyAgentLaunch = Readonly<{
  /**
   * Starts the Agent as the Session holder's held primary, or adopts the one a previous
   * runner started. Without it the manager's provider spawns the Agent (tests).
   */
  startHeld?: (request: HeldAgentPtyRequest) => Promise<HeldAgentPtyProcess>;
  requiredFiles?: readonly string[];
  /** Native launch material for a fresh Agent; an adopted Agent already consumed it. */
  stdinPreamble?: Uint8Array;
  onOutput(bytes: Uint8Array): void;
  onExit(exit: Readonly<{ exitCode: number | null; signal: number | null }>): void;
  /** The terminal took a new size (the host's screen model follows it). */
  onResize(cols: number, rows: number): void;
}>;

function terminalStorageKey(input: TerminalPtyEnsureInput): string {
  const custody = input.custody;
  return custody ? JSON.stringify([custody.kind ?? 'project', custody.serverId, custody.requesterAccountId, custody.machineId, custody.installationId,
    custody.kind === 'session' ? ['session', custody.sessionId] : custody.kind === 'machine' ? ['machine'] : [custody.workspaceRefId, custody.projectKey, ...(custody.workspace ? [custody.workspace.managedId] : [])],
    custody.rootPath, input.sessionId ?? null, input.terminalKey])
    : input.sessionId ? JSON.stringify(['session', input.sessionId, input.terminalKey]) : input.terminalKey;
}

export type TerminalPtySessionManagerConfig = Readonly<{
  bufferMaxBytes: number;
  bufferMaxEvents: number;
  urlParseBufferLimit: number;
  urlDedupeLimit?: number;
  maxWriteChunkBytes: number;
  defaultCols: number;
  defaultRows: number;
}>;

export type TerminalByteReadResult =
  | Readonly<{
      ok: true;
      terminalId: string;
      mode: 'bytes';
      chunks: readonly TerminalByteRingChunk[];
      nextByteOffset: number;
      availableByteOffset: number;
      droppedBeforeByteOffset: number;
      done: boolean;
      gap?: Readonly<{
        droppedBeforeByteOffset: number;
        nextAvailableByteOffset: number;
        reason: 'ring_overflow' | 'consumer_too_slow';
      }>;
      exit?: Readonly<{ exitCode: number | null; signal: number | null }>;
    }>
  | Readonly<{
      ok: true;
      terminalId: string;
      mode: 'legacyOnly';
      provider: 'windows-conpty' | 'python-relay' | 'unknown';
      reason: string;
      done: boolean;
    }>
  | ErrorResult;

export type TerminalByteStreamReadRequest = TerminalStreamReadRequest;

export type TerminalByteStreamFrame = TerminalStreamFrame;

export type TerminalByteStreamReadResponse = TerminalStreamReadResponse;

export type TerminalByteStreamAckRequest = Readonly<{
  terminalId: string;
  ackedByteOffset: number;
  rendererId?: string;
  surfaceEpoch?: number;
  creditBytes?: number;
}>;

export type TerminalByteStreamAckResponse = Readonly<{ ok: true }> | Readonly<{ ok: false; code: string; message: string }>;

type TerminalGuardTiming = Readonly<{ afterMs: number; warnBeforeMs: number }>;
type TerminalGuardWarning = Readonly<{ timing: TerminalGuardTiming } & (
  { kind: 'pending'; state: TerminalGuardStateV1 } | { kind: 'unavailable' }
)>;

export type TerminalPtySessionManager = Readonly<{
  list: () => DaemonTerminalListEntryV1[];
  get: (terminalId: string) => DaemonTerminalListEntryV1 | undefined;
  getLiveWorkProducer: () => LiveWorkProducerV1;
  readGuardResources(): readonly TerminalGuardResource[];
  setGuardState(input: Readonly<{ terminalId: string; expectedLastActivityAtMs: number; warning?: TerminalGuardWarning }>): boolean;
  clearGuardWarningFailures(): void;
  keepGuardRunning(input: Readonly<{ terminalId: string; expectedLastActivityAtMs: number }>): boolean;
  closeGuardIdle(input: Readonly<{ terminalId: string; expectedLastActivityAtMs: number; signal: AbortSignal; verifyCurrent(): Promise<boolean> }>): Promise<SimpleOk | ErrorResult>;
  getCustody: (terminalId: string) => TerminalPtyCustody | null;
  getNativeExecutionIdentity?: (terminalId: string) => AgentIsolationMemberNativeIdentity | null;
  isFiniteHeld: (terminalId: string) => boolean;
  /** Born as admitted finite work (`holdUntilExit`); fixed for the terminal's life, unlike the settling hold. */
  isFiniteRun: (terminalId: string) => boolean;
  isServiceOwned: (terminalId: string) => boolean;
  /** The tab that opened this finite command finds it under its own key; the command's owner keeps its operation key. */
  claimForTab(input: Readonly<{ terminalId: string; tabKey: string }>): void;
  /** The finite command a tab of this Account opened last, running or ended. */
  getTabCommand(input: Readonly<{ tabKey: string; requesterAccountId: string }>): DaemonTerminalListEntryV1 | undefined;
  ensure: (input: TerminalPtyEnsureInput) => Promise<EnsureResult>;
  getRecordedRestartInput: (terminalId: string) => TerminalPtyEnsureInput | undefined;
  readRecordedProgramFailures: (accountId: string) => readonly DaemonTerminalListEntryV1[];
  spawnManagedService(input: Readonly<{ terminalKey: string; custody: TerminalPtyProjectCustody;
    launch: HostAuthorizedPluginExecLaunch; signal?: AbortSignal }>): Promise<ReturnType<typeof createTerminalServiceProcess> & Readonly<{ terminalId: string; cwd: string; windowsJobName?: string }>>;
  waitForExit: (input: Readonly<{ terminalId: string; signal?: AbortSignal; onOutcomeUncertain?: () => void }>) => Promise<TerminalProcessExitObservation>;
  requestStop: (input: Readonly<{ terminalId: string }>) => Promise<TerminalProcessStopObservation>;
  /** Observe a bounded presentation of the existing retained output, never another log. */
  observeOutput: (input: Readonly<{ terminalId: string; maxLength: number; onOutput(line: string): void }>) => () => void;
  readBytes: (input: Readonly<{ terminalId: string; byteOffset: number; maxBytes: number; maxChunks: number }>) => TerminalByteReadResult;
  readByteStream: (input: TerminalByteStreamReadRequest) => TerminalByteStreamReadResponse;
  /** Settles on this terminal's next output, exit or removal; the caller re-reads. */
  waitForByteStreamChange?: (input: Readonly<{ terminalId: string; signal: AbortSignal; remainingMs?: number }>) => Promise<'changed' | 'deadline' | 'aborted'>;
  acknowledgeByteStream: (input: TerminalByteStreamAckRequest) => TerminalByteStreamAckResponse;
  inputEvent: (input: TerminalStreamInputRequest, options?: TerminalPtyInputOptions) => Promise<TerminalStreamInputResponse>;
  input: (input: Readonly<{ terminalId: string; data: string }>, options?: TerminalPtyInputOptions) => Promise<SimpleOk | ErrorResult>;
  /** With `viewerId`, the size is that viewer's until another viewer resizes or types. */
  resize: (input: Readonly<{ terminalId: string; cols: number; rows: number; viewerId?: string }>) => SimpleOk | ErrorResult;
  /** A viewer left; the terminal keeps its current size. */
  forgetViewer: (input: Readonly<{ terminalId: string; viewerId: string }>) => void;
  close: (input: Readonly<{ terminalId: string }>) => SimpleOk | ErrorResult;
  dispose: (options?: Readonly<{ retainManagedWork?: true }>) => Promise<void>;
  restart: (input: TerminalPtyEnsureInput) => Promise<EnsureResult>;
  metrics: () => ReturnType<TerminalPtyMetrics['snapshot']>;
}>;

/** Private captured PTY facts; logical keys are presentation, not native authority. */
export type TerminalGuardResource = Readonly<{
  terminalId: string; terminalKey: string; pid: number; foregroundPid: number; cwd: string; sessionId?: string;
  custody?: TerminalPtyCustody; lastActivityAtMs: number; ended: boolean;
  finiteHold: boolean; stopPending: boolean; stopUnconfirmed: boolean;
  guardWarning?: TerminalGuardWarning;
}>;

function okDisabled(errorCode: DaemonTerminalErrorCode): ErrorResult {
  return { ok: false, errorCode, error: errorCode };
}

function isTerminalResizeUnavailableError(error: unknown): boolean {
  return error instanceof Error && error.message === 'terminal_resize_unavailable';
}

// Avoid splitting a multi-byte UTF-8 sequence when paginating managed-service logs from byteRing.
function completeUtf8PrefixLength(bytes: Buffer): number {
  const len = bytes.length;
  if (len === 0) return 0;
  for (let back = 1; back <= 3 && back <= len; back += 1) {
    const b = bytes[len - back]!;
    if ((b & 0xc0) === 0x80) continue;
    const expected = b < 0x80 ? 1 : (b & 0xe0) === 0xc0 ? 2 : (b & 0xf0) === 0xe0 ? 3 : (b & 0xf8) === 0xf0 ? 4 : 1;
    return back < expected ? len - back : len;
  }
  return len;
}

type ByteMode =
  | Readonly<{ kind: 'bytes' }>
  | Readonly<{ kind: 'legacyOnly'; provider: 'windows-conpty' | 'python-relay' | 'unknown'; reason: string }>;

type SequencedTerminalControlFrame = Readonly<{
  seq: number;
  frame: Extract<TerminalByteStreamFrame, { t: 'url' }>;
}>;

type PtySession = {
  recordedRestart?: TerminalPtyEnsureInput;
  terminalId: string;
  terminalKey: string;
  /** Set when a tab opened this finite command; what the tab lists it under. */
  tabKey?: string;
  storageKey: string;
  cwd: string;
  sessionId?: string;
  requesterAccountId?: string;
  custody?: TerminalPtyCustody;
  finiteRun: boolean;
  serviceOwned: boolean;
  finiteHold: boolean;
  stopPending: boolean;
  stopUnconfirmed: boolean;
  stopRequested: boolean;
  /** Programs a finite command left in its own group, read when its first process ended. */
  leftInGroup?: ReturnType<typeof captureEndedProcessGroup>;
  exitObservers: Set<(observation: TerminalProcessExitEvent) => void>;
  byteStreamWakes: Set<() => void>;
  outputObservers: Set<() => void>;
  processOutputObservers: Set<(chunk: PluginProcessOutput) => void>;
  outputSequence: number;
  cols: number;
  rows: number;
  pid: number;
  foregroundPid: number;
  pty: PtyProcess | null;
  disposables: Disposable[];
  byteRing: TerminalByteRing;
  byteMode: ByteMode;
  ended: boolean;
  exit: Readonly<{ exitCode: number | null; signal: number | null }> | null;
  lastActivityAtMs: number;
  guardWarning?: TerminalGuardWarning;
  urlDetector?: ReturnType<typeof createTerminalUrlDetector>;
  decoder?: ReturnType<typeof createUtf8StreamDecoder>;
  controlFrames: SequencedTerminalControlFrame[];
  nextControlFrameSeq: number;
  rendererAcks: Map<string, number>;
  ownerCapture?: Promise<OwnerRemainderCapture | undefined>;
  ownerRetirement?: Promise<void>;
  nativeLaunch?: ReturnType<typeof createTerminalNativeLaunch>;
  selfRetiredRuntimeHome?: boolean;
  onOperationRuntimeSelfRetired?: () => void;
  nativeExecutionIdentity?: AgentIsolationMemberNativeIdentity;
  personShell?: EnsureOk['personShell'];
  agent?: TerminalPtyAgentLaunch;
  /** The size each viewer last asked for. */
  viewerSizes: Map<string, Readonly<{ cols: number; rows: number }>>;
};

function isRecordedProgramFailure(session: PtySession): boolean {
  const exit = session.exit;
  return Boolean(session.recordedRestart && exit && ((exit.exitCode !== null && exit.exitCode !== 0) || exit.signal));
}

function resolveTerminalSpawnEnv(env: ProcessEnvInput): Record<string, string> {
  const configuredPromptEolMark = env.HAPPIER_DAEMON_TERMINAL_PROMPT_EOL_MARK;
  return stripCliApiTokenEnvironment({
    ...env,
    PROMPT_EOL_MARK: typeof configuredPromptEolMark === 'string'
      ? configuredPromptEolMark
      : (env.PROMPT_EOL_MARK ?? ''),
  });
}

function isByteCapablePlatform(platform: NodeJS.Platform): boolean {
  return platform !== 'win32';
}

function pushControlFrame(
  session: PtySession,
  frame: Extract<TerminalByteStreamFrame, { t: 'url' }>,
  config: TerminalPtySessionManagerConfig,
): void {
  session.controlFrames.push({ seq: session.nextControlFrameSeq, frame });
  session.nextControlFrameSeq += 1;
  const maxFrames = Math.max(1, Math.trunc(config.bufferMaxEvents));
  while (session.controlFrames.length > maxFrames) {
    session.controlFrames.shift();
  }
}

function pushDetectedUrls(
  session: PtySession,
  urls: readonly DetectedTerminalUrl[],
  config: TerminalPtySessionManagerConfig,
  streamByteOffset?: number,
): void {
  if (streamByteOffset === undefined) return;
  for (const url of urls) {
    pushControlFrame(session, {
      t: 'url',
      terminalId: session.terminalId,
      byteOffset: streamByteOffset,
      ...url,
    }, config);
  }
}

function pushDecodedText(
  session: PtySession,
  text: string,
  config: TerminalPtySessionManagerConfig,
  streamByteOffset?: number,
): void {
  if (!text) return;
  if (session.urlDetector) {
    pushDetectedUrls(session, session.urlDetector.ingest(text), config, streamByteOffset);
  }
  for (const observer of session.outputObservers) observer();
}

function latestRetainedOutputLine(byteRing: TerminalByteRing, maxLength: number): string | null {
  const tailChunks: Buffer[] = [];
  let latest = '';
  byteRing.forEachChunkReverse((chunkBytes) => {
    tailChunks.push(chunkBytes);
    // Decode terminal controls across retained chunk boundaries; CR is an updated line.
    const raw = tailChunks.length === 1
      ? tailChunks[0]!.toString('utf8')
      : Buffer.concat(tailChunks.slice().reverse()).toString('utf8');
    const lines = stripVTControlCharacters(raw).replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, '').split(/\r\n|[\r\n]/);
    let last = -1;
    for (let lineIndex = lines.length - 1; lineIndex >= 0; lineIndex -= 1) {
      if (lines[lineIndex]!.trim().length > 0) {
        last = lineIndex;
        break;
      }
    }
    if (last < 0) return true;
    latest = lines[last]!.trim();
    // A preceding newline proves the full line; otherwise read earlier retained chunks.
    // The caller's schema bound also lets us stop at the latest visible suffix of a long line.
    if (last > 0 || latest.length >= maxLength) return false;
    return true;
  });
  if (!latest) return null;
  const bounded = latest.slice(-maxLength);
  // Do not cut an astral character in half at the strict schema's UTF-16 bound.
  return /^[\udc00-\udfff]/.test(bounded) ? bounded.slice(1) : bounded;
}

export function createTerminalPtySessionManager(params: Readonly<{
  /** Spawns terminals in this process; absent for a manager that holds only held Agents. */
  ptyProvider?: PtyProvider;
  config: TerminalPtySessionManagerConfig;
  now?: () => number;
  env?: ProcessEnvInput;
  platform?: NodeJS.Platform;
  readSpawnFailureLimits?: SpawnFailureLimitsReader;
  /**
   * Optional terminal->port registration store. When supplied, the manager registers
   * each spawned pid (with workspace + session + terminal attribution) so the
   * local-services scanner can deterministically scope/attribute the listener, and
   * identity-checked-unregisters on close/exit. Defaults to no-op so unit
   * tests and non-daemon callers stay unaffected.
   */
  terminalRegistry?: TerminalProcessRegistry;
  /** Shared daemon ownership observation; terminal close does not kill nohup survivors. */
  ownerRemainder?: OwnerRemainderPort;
  /** OS process-tree boundary; the default is the existing cross-platform process owner. */
  stopProcessTree?: (root: ProcessTreeRoot, options?: ProcessTreeOptions) => Promise<void>;
  /** Genuine OS group observation boundary, shared with the process-tree owner. */
  probeProcessGroup?: typeof probeProcessGroupLiveness;
  /** Genuine native-helper execution boundary; custody policy stays at its existing owner. */
  processCustodyExecFile?: ProcessCustodyExecFile;
  /** Genuine OS census/signal ports; Windows finite custody uses the same canonical terminator. */
  processTreeSystemBoundary?: Parameters<typeof createProcessTreeTerminator>[0];
}>): TerminalPtySessionManager {
  const now = params.now ?? (() => Date.now());
  const env = params.env ?? process.env;
  const platform = params.platform ?? process.platform;
  const config = params.config;
  const maxRendererAckIdentities = Number.isFinite(config.bufferMaxEvents)
    ? Math.max(1, Math.trunc(config.bufferMaxEvents))
    : 1;
  const terminalRegistry = params.terminalRegistry ?? null;
  const metrics = createTerminalPtyMetrics();
  const stopProcessTree = params.stopProcessTree ?? terminateProcessTree;
  const terminateOwnedTree = params.processTreeSystemBoundary
    ? createProcessTreeTerminator(params.processTreeSystemBoundary) : terminateProcessTree;
  const probeProcessGroup = params.probeProcessGroup ?? probeProcessGroupLiveness;

  const sessionsById = new Map<string, PtySession>();
  const endedSessionsById = new Map<string, PtySession>();
  const endedBufferedSessionIds = new Set<string>();
  let endedRetainedBytes = 0;
  const maxEndedRetainedBytes = Math.max(1, Math.trunc(config.bufferMaxBytes));
  const terminalIdByKey = new Map<string, string>();
  const liveWorkListeners = new Set<() => void>();
  const getSession = (terminalId: string): PtySession | undefined =>
    sessionsById.get(terminalId) ?? endedSessionsById.get(terminalId);
  const allSessions = (): PtySession[] => [...sessionsById.values(), ...endedSessionsById.values()];
  const tabCommand = (tabKey: string, requesterAccountId: string | undefined): PtySession | undefined =>
    allSessions().find(session => session.tabKey === tabKey && session.requesterAccountId === requesterAccountId);
  const disposeSessionListeners = (session: PtySession): void => {
    for (const d of session.disposables) {
      try {
        d.dispose();
      } catch {
        // best-effort
      }
    }
    session.disposables.length = 0;
  };
  const releaseEndedSessionBuffer = (session: PtySession): void => {
    const bounds = session.byteRing.bounds();
    if (endedBufferedSessionIds.delete(session.terminalId)) {
      endedRetainedBytes = Math.max(0, endedRetainedBytes - bounds.retainedBytes);
    }
    if (bounds.chunkCount > 0) {
      metrics.recordChunksDropped(bounds.chunkCount);
    }
    session.byteRing.clear();
    session.controlFrames.length = 0;
    session.rendererAcks.clear();
  };
  const settleEndedSession = (session: PtySession): void => {
    if (!session.ended || session.finiteHold || session.stopPending || session.stopUnconfirmed) return;
    if (!session.serviceOwned) {
      session.pty = null;
    }
    if (sessionsById.delete(session.terminalId)) {
      endedSessionsById.set(session.terminalId, session);
      // The service owner can still read output after exit and releases it on retirement.
      if (session.serviceOwned) return;
      const retainedBytes = session.byteRing.bounds().retainedBytes;
      if (retainedBytes > 0) {
        endedBufferedSessionIds.add(session.terminalId);
        endedRetainedBytes += retainedBytes;
        // Reuse the canonical bufferMaxBytes budget across settled ended sessions so
        // unique-key exits cannot retain unbounded byteRing buffers. Never evict the
        // session that just settled; evicted sessions surface an observable
        // ring_overflow gap while preserving exit metadata.
        for (const oldestId of endedBufferedSessionIds) {
          if (endedRetainedBytes <= maxEndedRetainedBytes || oldestId === session.terminalId) break;
          const oldest = endedSessionsById.get(oldestId);
          if (oldest) releaseEndedSessionBuffer(oldest);
          else endedBufferedSessionIds.delete(oldestId);
        }
      } else {
        session.controlFrames.length = 0;
        session.rendererAcks.clear();
      }
    }
  };
  let disposed = false;
  const notifyLiveWorkChanged = () => {
    for (const listener of liveWorkListeners) {
      try { listener(); } catch { /* Observation cannot alter retained PTY custody. */ }
    }
  };
  const wakeByteStreamReads = (session: PtySession) => {
    for (const wake of session.byteStreamWakes) wake();
    session.byteStreamWakes.clear();
  };
  const recordIo = (session: PtySession) => {
    wakeByteStreamReads(session);
    session.lastActivityAtMs = now();
    const hadWarning = session.guardWarning?.kind === 'pending';
    delete session.guardWarning;
    if (hadWarning) notifyLiveWorkChanged();
  };
  const getLiveWorkProducer = (): LiveWorkProducerV1 => ({
    read: () => ({
      coverage: disposed ? 'unknown' : 'complete',
      items: allSessions().map((session): LiveWorkItemV1 => ({
        category: 'terminal',
        ownerRef: session.terminalId,
        // Access-loss inventory is compared with the receiver's routing profile;
        // Process roots below carry the separate immutable Home birth.
        attribution: session.custody ? {
          serverId: session.custody.serverId, accountId: session.custody.requesterAccountId,
          machineId: session.custody.machineId, installationId: session.custody.installationId,
        } : { kind: 'unknown' },
        state: session.stopUnconfirmed ? 'unknown' : session.stopPending || session.finiteHold || !session.ended ? 'active' : 'settled',
        ...(session.ended ? { settledAt: session.lastActivityAtMs } : {}),
      })),
    }),
    subscribe: listener => {
      liveWorkListeners.add(listener);
      return () => { liveWorkListeners.delete(listener); };
    },
  });

  const retireSessionOwner = (session: PtySession, closePty?: () => void): void => {
    const unregister = () => terminalRegistry?.unregister({ terminalKey: session.storageKey, terminalId: session.terminalId });
    const capture = session.ownerCapture;
    const remainder = params.ownerRemainder;
    if (!capture || !remainder) {
      closePty?.();
      unregister();
      return;
    }
    if (session.ownerRetirement) {
      if (closePty) void capture.then(closePty);
      return;
    }
    // Keep the incumbent root registered and alive until its first native witness
    // settles. The synchronous close API releases presenter state immediately.
    session.ownerRetirement = capture.then(async captured => {
      closePty?.();
      unregister();
      await remainder.observeEnd(
        { kind: 'terminal', terminalId: session.terminalId, ...(session.sessionId ? { sessionId: session.sessionId } : {}) },
        captured,
      ).finally(() => {
        if (terminalRegistry && session.sessionId) invalidateProcessLaunchDiscovery(terminalRegistry);
      });
    }).catch(() => { /* Shared observation owns diagnostics; terminal bytes never reach a durable sink. */ });
  };

  const removeSession = (session: PtySession): void => {
    session.nativeLaunch?.finish();
    session.nativeLaunch = undefined;
    session.onOperationRuntimeSelfRetired = undefined;
    session.agent = undefined;
    for (const observer of session.exitObservers) observer({ kind: 'unavailable' });
    session.exitObservers.clear();
    session.outputObservers.clear();
    session.processOutputObservers.clear();
    session.viewerSizes.clear();
    session.rendererAcks.clear();
    session.controlFrames.length = 0;
    wakeByteStreamReads(session);
    const livePty = !session.ended ? session.pty : null;
    retireSessionOwner(session, () => {
      if (livePty) {
        try {
          livePty.kill();
        } catch {
          // best-effort
        }
      }
      disposeSessionListeners(session);
    });
    session.pty = null;
    session.urlDetector = undefined;
    session.decoder = undefined;
    if (endedBufferedSessionIds.delete(session.terminalId)) {
      endedRetainedBytes = Math.max(0, endedRetainedBytes - session.byteRing.bounds().retainedBytes);
    }
    session.byteRing.clear();
    sessionsById.delete(session.terminalId);
    endedSessionsById.delete(session.terminalId);
    if (terminalRegistry && isRecordedProgramFailure(session)) invalidateProcessLaunchDiscovery(terminalRegistry);
    if (terminalIdByKey.get(session.storageKey) === session.terminalId) {
      terminalIdByKey.delete(session.storageKey);
    }
    notifyLiveWorkChanged();
  };

  const closeById = (terminalId: string): SimpleOk => {
    const session = getSession(terminalId);
    if (session) removeSession(session);
    return { ok: true };
  };

  const ensure = async (input: TerminalPtyEnsureInput): Promise<EnsureResult> => {
    const requesterAccountId = input.custody?.requesterAccountId ?? input.requesterAccountId;
    // Interactive Project terminals start at the accepted root. Finite host
    // admission supplies the already-reviewed final cwd, which may be a script
    // subdirectory; its accepted root remains custody, not another cwd resolver.
    if (input.custody && ((!input.holdUntilExit && !input.serviceProcess && input.cwd !== input.custody.rootPath)
      || input.requesterAccountId !== undefined && input.requesterAccountId !== requesterAccountId)) return okDisabled('terminal_forbidden');
    if (input.custody?.kind === 'session' && input.sessionId !== input.custody.sessionId) return okDisabled('terminal_forbidden');
    const storageKey = terminalStorageKey(input);
    if (input.holdUntilExit && (!input.launchProcess || input.launchProcess.initialInput)) {
      return okDisabled('terminal_invalid_request');
    }
    if (input.auxiliaryAgent && (!input.authorizedNativeLaunch || !input.sessionId)) return okDisabled('terminal_invalid_request');
    if (input.nativeExecutionIdentity && !(input.authorizedNativeLaunch ?? input.authorizedProjectLaunch)?.stdinPreamble) return okDisabled('terminal_forbidden');
    if (!input.nativeExecutionIdentity && input.custody?.kind === 'session' && !terminalIdByKey.has(storageKey)) {
      // Fresh exact Session authority can adopt its retained association.
      // Standalone legacy records have no resource witness and are never inferred.
      const legacyId = terminalIdByKey.get(terminalStorageKey({ ...input, custody: undefined, requesterAccountId: undefined }));
      const legacy = legacyId ? getSession(legacyId) : undefined;
      if (legacy && !legacy.custody && legacy.sessionId === input.custody.sessionId && legacy.cwd === input.cwd
        && !legacy.finiteHold && !legacy.stopPending && !legacy.stopUnconfirmed) {
        terminalRegistry?.unregister({ terminalKey: legacy.storageKey, terminalId: legacy.terminalId });
        terminalIdByKey.delete(legacy.storageKey);
        legacy.storageKey = storageKey;
        legacy.requesterAccountId = requesterAccountId;
        legacy.custody = Object.freeze({ ...input.custody });
        if (legacy.recordedRestart) {
          legacy.recordedRestart = { ...legacy.recordedRestart, custody: legacy.custody, requesterAccountId };
        }
        terminalIdByKey.set(storageKey, legacy.terminalId);
        if (terminalRegistry && legacy.pid && !legacy.ended) terminalRegistry.registerTerminalProcesses({
          terminalKey: storageKey, workspacePath: legacy.cwd, pids: [legacy.pid], terminalId: legacy.terminalId,
          sessionId: legacy.sessionId, foregroundPid: legacy.pty?.ownedProcessGroupId ?? undefined,
          ...(legacy.recordedRestart ? { restartTerminalKey: legacy.terminalKey } : {}),
        });
        notifyLiveWorkChanged();
      }
    }
    const existingId = terminalIdByKey.get(storageKey) ?? null;
    if (existingId) {
      const existing = getSession(existingId);
      if (existing && existing.requesterAccountId !== requesterAccountId) return okDisabled('terminal_not_found');
      if (existing) {
        const prior = existing.nativeExecutionIdentity, next = input.nativeExecutionIdentity;
        if (!!prior !== !!next || prior && next && (prior.digest !== next.digest || prior.username !== next.username
          || prior.agentUid !== next.agentUid || prior.agentGid !== next.agentGid || prior.home !== next.home)) return okDisabled('terminal_forbidden');
      }
      if (existing && existing.serviceOwned !== (input.serviceProcess === true)) return okDisabled('terminal_busy');
      // A live Agent terminal has one host; a second start would leave its screen without output.
      if (existing && !existing.ended && (input.agent || input.auxiliaryAgent)) return okDisabled('terminal_busy');
      if (existing?.ended && (existing.finiteHold || existing.stopPending || existing.stopUnconfirmed)) return okDisabled('terminal_busy');
      if (existing && !existing.ended && existing.pty) {
        const cols = typeof input.cols === 'number' && Number.isFinite(input.cols) ? Math.max(2, Math.trunc(input.cols)) : existing.cols;
        const rows = typeof input.rows === 'number' && Number.isFinite(input.rows) ? Math.max(2, Math.trunc(input.rows)) : existing.rows;
        if (cols !== existing.cols || rows !== existing.rows) {
          try {
            existing.pty.resize(cols, rows);
            existing.cols = cols;
            existing.rows = rows;
            existing.agent?.onResize(cols, rows);
          } catch (error) {
            return okDisabled(isTerminalResizeUnavailableError(error) ? 'terminal_resize_unavailable' : 'terminal_not_found');
          }
        }
        return { ok: true, terminalId: existingId, reused: true, ...(existing.personShell ? { personShell: existing.personShell } : {}) };
      }
    }

    if (input.admissionDrain?.isQuiescing()) return okDisabled('terminal_busy');

    const terminalId = randomUUID();
    const cols = typeof input.cols === 'number' && Number.isFinite(input.cols) ? Math.max(2, Math.trunc(input.cols)) : config.defaultCols;
    const rows = typeof input.rows === 'number' && Number.isFinite(input.rows) ? Math.max(2, Math.trunc(input.rows)) : config.defaultRows;
    const workspace = input.custody && input.custody.kind === undefined ? input.custody.workspace : undefined;
    const byteCapablePlatform = isByteCapablePlatform(workspace ? 'linux' : platform);

    const shell = workspace ? resolveTerminalShell({}, 'linux') : resolveTerminalShell(env, platform);
    const authorizedProjectLaunch = input.authorizedNativeLaunch ?? input.authorizedProjectLaunch;
    const process: TerminalLaunchProcess = authorizedProjectLaunch
      ? { ...input.launchProcess, file: authorizedProjectLaunch.command, args: authorizedProjectLaunch.args,
        env: authorizedProjectLaunch.env, windowsVerbatimArguments: authorizedProjectLaunch.windowsVerbatimArguments }
      : input.launchProcess ?? { file: shell.file, args: shell.args.slice() };
    const cwd = authorizedProjectLaunch?.cwd ?? input.cwd;
    // Login input and native operation material belong to their original launch owner.
    const recordedRestart = input.sessionId && input.launchProcess?.recordedShellCommand
      && !authorizedProjectLaunch && !input.agent && !input.auxiliaryAgent && !input.holdUntilExit
      && !input.serviceProcess && !input.outputRedaction
      ? {
          terminalKey: input.terminalKey, sessionId: input.sessionId, cwd,
          launchProcess: { ...process, args: [...process.args], env: process.env && { ...process.env } },
          recordedEnvironment: input.recordedEnvironment ?? { ...env, ...process.env },
          custody: input.custody, requesterAccountId,
        } satisfies TerminalPtyEnsureInput
      : undefined;

    let pty: PtyProcess;
    let held: HeldAgentPtyProcess | undefined;
    try {
      // Removing a prior terminal publishes an owner edge; recheck the same
      // admission decision at the actual native effect boundary.
      if (input.admissionDrain?.isQuiescing()) return okDisabled('terminal_busy');
      const agentTerminal = input.agent || input.auxiliaryAgent;
      const daemonTarget = !agentTerminal ? resolveWorkspacePtyTarget({
        sessionId: input.sessionId, workspace, requesterAccountId: input.custody?.requesterAccountId,
      }) : null;
      if (workspace && !daemonTarget) return okDisabled('terminal_unavailable');
      const scopedTarget = daemonTarget || agentTerminal ? null : resolveSessionProcessPtyTarget();
      const target = daemonTarget ?? scopedTarget;
      const startAgent = input.auxiliaryAgent ? startAuxiliaryAgentPtyProcess : input.agent?.startHeld;
      if (startAgent) {
        input.signal?.throwIfAborted();
        const requiredFiles = authorizedProjectLaunch?.requiredFiles ?? input.agent?.requiredFiles;
        held = await startAgent({ command: process.file, args: process.args,
          cwd: authorizedProjectLaunch?.launcherCwd ?? cwd, env: process.env ?? {}, cols, rows,
          ...(requiredFiles ? { requiredFiles } : {}),
          ...(process.windowsVerbatimArguments ? { windowsVerbatimArguments: true } : {}) });
        pty = held.pty;
      } else if (target) {
        const launch = resolveHolderWorkspaceCommand(target.rootPath, { command: process.file, args: process.args, cwd,
          env: process.env });
        const release = daemonTarget?.hold?.();
        let holder: ReturnType<typeof target.openHolder>;
        try { holder = target.openHolder(); }
        catch (error) { release?.(); throw error; }
        pty = await spawnHolderPtyProcess(holder, { ...launch, cols, rows },
          scopedTarget ? () => holder.detach() : release);
      } else {
        if (input.custody?.kind === 'session' && input.custody.requiresManagedTarget) return okDisabled('terminal_unavailable');
        if (!params.ptyProvider) throw new Error('This terminal owner spawns no local terminals');
        await params.ptyProvider.prepare?.();
        pty = params.ptyProvider.spawn({
          file: process.file,
          args: platform === 'win32' && process.windowsVerbatimArguments
            ? process.args.join(' ')
            : [...process.args],
          options: {
            name: 'xterm-256color',
            cols,
            rows,
            cwd: authorizedProjectLaunch?.launcherCwd ?? cwd,
            // Finalized Project launches preserve native unsets without acquiring a
            // finite hold. Ordinary shell/login launch overlays remain unchanged.
            env: input.serviceProcess ? { ...authorizedProjectLaunch!.env }
              : input.agent ? { ...process.env }
              : withProcessOwnerEnvironment(input.holdUntilExit
              ? stripCliApiTokenEnvironment(process.env ?? env)
              : resolveTerminalSpawnEnv(authorizedProjectLaunch ? authorizedProjectLaunch.env
                : recordedRestart?.recordedEnvironment ?? { ...env, ...process.env }),
              { kind: 'terminal', terminalId }, env.HAPPIER_HOME_DIR),
            encoding: byteCapablePlatform ? null : 'utf8',
          },
          ...(input.holdUntilExit || input.serviceProcess ? { finiteProcess: true } : {}),
        });
      }
    } catch (error) {
      // An Agent's host keeps the start's own typed refusal (e.g. the holder unavailable).
      if (input.agent) throw error;
      const spawnFailure = classifySpawnFailure(error, { platform, limits: params.readSpawnFailureLimits?.() });
      return { ...okDisabled('terminal_spawn_failed'), error: spawnFailureMessage(spawnFailure, 'terminal_spawn_failed'), spawnFailure };
    }

    const byteRing = createTerminalByteRing({
      maxBytes: config.bufferMaxBytes,
      maxChunks: config.bufferMaxEvents,
      now,
    });
    const urlDetector = createTerminalUrlDetector({
      bufferLimit: config.urlParseBufferLimit,
      seenLimit: config.urlDedupeLimit,
    });
    // An adopted held Agent consumed its launch preamble when the previous runner started it.
    const rawStdinPreamble = authorizedProjectLaunch?.stdinPreamble ?? (held?.adopted ? undefined : input.agent?.stdinPreamble);
    const selfRetiringPreamble = input.holdUntilExit && authorizedProjectLaunch?.onOperationRuntimeSelfRetired && rawStdinPreamble?.byteLength
      ? withAgentLaunchOperationSelfRetirement(rawStdinPreamble)
      : null;
    const stdinPreamble = selfRetiringPreamble ?? rawStdinPreamble;
    const onSelfRetired = selfRetiringPreamble ? authorizedProjectLaunch?.onOperationRuntimeSelfRetired : undefined;
    const nativeLaunch = stdinPreamble?.byteLength
      ? createTerminalNativeLaunch(
        stdinPreamble,
        data => pty.write(data),
        onSelfRetired ? {
          onOperationRuntimeRetired: () => {
            session.selfRetiredRuntimeHome = true;
            onSelfRetired();
          },
        } : undefined,
      )
      : undefined;
    const session: PtySession = {
      ...(recordedRestart ? { recordedRestart } : {}),
      ...(nativeLaunch ? { nativeLaunch } : {}),
      ...(onSelfRetired ? { onOperationRuntimeSelfRetired: onSelfRetired } : {}),
      ...(input.nativeExecutionIdentity ? { nativeExecutionIdentity: input.nativeExecutionIdentity } : {}),
      ...(input.personShell ? { personShell: input.personShell } : {}),
      ...(input.agent ? { agent: input.agent } : {}),
      terminalId,
      terminalKey: input.terminalKey,
      storageKey,
      cwd,
      ...(input.sessionId ? { sessionId: input.sessionId } : {}),
      ...(requesterAccountId ? { requesterAccountId } : {}),
      ...(input.custody ? { custody: Object.freeze({ ...input.custody }) } : {}),
      finiteRun: input.holdUntilExit === true,
      serviceOwned: input.serviceProcess === true,
      finiteHold: input.holdUntilExit === true,
      stopPending: false,
      stopUnconfirmed: false,
      stopRequested: false,
      exitObservers: new Set(),
      byteStreamWakes: new Set(),
      outputObservers: new Set(),
      processOutputObservers: new Set(),
      outputSequence: 0,
      cols,
      rows,
      pid: pty.pid,
      foregroundPid: Number.isSafeInteger(pty.ownedProcessGroupId) && pty.ownedProcessGroupId! > 0
        ? pty.ownedProcessGroupId! : pty.pid,
      pty,
      disposables: [],
      byteRing,
      // The holder carries the terminal's own bytes on every OS (on Windows: the pseudoconsole's output).
      byteMode: byteCapablePlatform || held
        ? { kind: 'bytes' }
        : { kind: 'legacyOnly', provider: 'windows-conpty', reason: 'Windows ConPTY raw byte fidelity has not been proven' },
      ended: false,
      exit: null,
      lastActivityAtMs: now(),
      urlDetector,
      decoder: createUtf8StreamDecoder(),
      controlFrames: [],
      nextControlFrameSeq: 0,
      rendererAcks: new Map(),
      viewerSizes: new Map(),
    };
    if (session.byteMode.kind === 'legacyOnly') {
      metrics.recordLegacyOnlyProvider();
    }

    const consumePayloadBytes = (bytes: Buffer) => {
      if (!bytes.length) return;
      recordIo(session);
      const before = session.byteRing.bounds().chunkCount;
      const written = session.byteRing.write(bytes);
      const after = session.byteRing.bounds().chunkCount;
      if (written) {
        metrics.recordBytesWritten(written.byteLength);
      }
      if (after < before + (written ? 1 : 0)) {
        metrics.recordChunksDropped(before + (written ? 1 : 0) - after);
      }
      const decoded = session.decoder ? session.decoder.decode(bytes) : bytes.toString('utf8');
      pushDecodedText(
        session,
        decoded,
        config,
        written ? written.byteOffset + written.byteLength : session.byteRing.bounds().totalBytesWritten,
      );
      const chunk: PluginProcessOutput = { sequence: session.outputSequence++, stream: 'stdout', data: bytes };
      for (const observer of session.processOutputObservers) observer(chunk);
    };

    // Mask before publishing to either terminal representation or inspecting URLs.
    const outputSanitizer = input.outputRedaction?.createStreamingSanitizer();
    const publishOutput = outputSanitizer
      ? (bytes: Buffer) => consumePayloadBytes(Buffer.from(outputSanitizer.pushBytes(bytes)))
      : consumePayloadBytes;
    const consumeBytes = (bytes: Buffer) => nativeLaunch
      ? nativeLaunch.consume(bytes, publishOutput) : publishOutput(bytes);

    const consumeLegacyString = (text: string) => {
      if (nativeLaunch) { consumeBytes(Buffer.from(text, 'utf8')); return; }
      if (session.byteMode.kind === 'bytes') {
        session.byteMode = { kind: 'legacyOnly', provider: 'unknown', reason: 'PTY provider emitted decoded strings instead of raw bytes' };
        metrics.recordLegacyOnlyProvider();
      }
      if (outputSanitizer) { consumeBytes(Buffer.from(text, 'utf8')); return; }
      const decodedText = String(text ?? '');
      if (decodedText) {
        recordIo(session);
        const bytes = Buffer.from(decodedText, 'utf8');
        session.byteRing.write(bytes);
        pushDecodedText(session, decodedText, config);
        const chunk: PluginProcessOutput = { sequence: session.outputSequence++, stream: 'stdout', data: bytes };
        for (const observer of session.processOutputObservers) observer(chunk);
      }
    };

    if (input.agent) {
      const agent = input.agent;
      session.processOutputObservers.add(chunk => agent.onOutput(chunk.data));
    }

    if ((byteCapablePlatform || held) && typeof pty.onDataBytes === 'function') {
      session.disposables.push(pty.onDataBytes((data) => {
        if (Buffer.isBuffer(data)) {
          consumeBytes(Buffer.from(data));
          return;
        }
        consumeLegacyString(String(data ?? ''));
      }));
    } else {
      session.disposables.push(
        pty.onData((data) => {
          if (Buffer.isBuffer(data)) {
            consumeBytes(data);
            return;
          }
          consumeLegacyString(String(data ?? ''));
        }),
      );
    }

    session.disposables.push(
      pty.onExit((e) => {
        nativeLaunch?.finish(publishOutput);
        if (outputSanitizer) consumePayloadBytes(Buffer.from(outputSanitizer.flushBytes()));
        session.lastActivityAtMs = now();
        const finalByteOffset = session.byteRing.bounds().totalBytesWritten;
        pushDecodedText(session, session.decoder?.flush() ?? '', config, finalByteOffset);
        pushDetectedUrls(session, session.urlDetector?.flush() ?? [], config, finalByteOffset);
        disposeSessionListeners(session);
        session.decoder = undefined;
        session.urlDetector = undefined;
        session.nativeLaunch = undefined;
        session.onOperationRuntimeSelfRetired = undefined;
        session.processOutputObservers.clear();
        session.viewerSizes.clear();
        session.ended = true;
        session.exit = { exitCode: e.exitCode ?? null, signal: typeof e.signal === 'number' ? e.signal : null };
        wakeByteStreamReads(session);
        const leftGroupId = session.pty?.ownedProcessGroupId;
        if (session.finiteHold && leftGroupId && leftGroupId > 1 && !params.stopProcessTree) {
          session.leftInGroup = captureEndedProcessGroup(leftGroupId).catch(() => []);
        }
        if (!session.stopPending && !session.stopUnconfirmed) {
          const windowsCustody = session.pty?.windowsJobCustody;
          const groupId = session.pty?.ownedProcessGroupId;
          const ownedGroup = typeof groupId === 'number' && Number.isInteger(groupId)
            && groupId > 1 && groupId <= 2_147_483_647;
          if (session.finiteHold && windowsCustody) {
            // Native PTY exit can precede our private establishment read (or
            // be a transport error). Neither event proves the exact Job empty.
            session.stopUnconfirmed = true;
            void (async () => {
              const established = await windowsCustody.established;
              const state = established ? await queryProcessCustodyJob({
                ...windowsCustody, execFile: params.processCustodyExecFile,
              }) : 'unavailable';
              if (getSession(session.terminalId) !== session) return;
              if (state === 'absent' && !session.stopPending && session.exit) {
                session.stopUnconfirmed = false;
                session.finiteHold = false;
                for (const observer of session.exitObservers) observer({ kind: 'exited', exit: session.exit });
                session.exitObservers.clear();
                settleEndedSession(session);
              } else if (state !== 'absent') {
                for (const observer of session.exitObservers) observer({ kind: 'outcome_uncertain' });
              }
              notifyLiveWorkChanged();
            })().catch(() => {
              if (getSession(session.terminalId) !== session) return;
              for (const observer of session.exitObservers) observer({ kind: 'outcome_uncertain' });
              notifyLiveWorkChanged();
            });
          } else if (session.finiteHold && (!ownedGroup || probeProcessGroup(groupId) !== 'absent')) {
            session.stopUnconfirmed = true;
            for (const observer of session.exitObservers) observer({ kind: 'outcome_uncertain' });
          } else {
            session.finiteHold = false;
            for (const observer of session.exitObservers) observer({ kind: 'exited', exit: session.exit });
            session.exitObservers.clear();
            settleEndedSession(session);
          }
        }
        metrics.recordExit();
        input.agent?.onExit(session.exit);
        session.agent = undefined;
        // Preserve the first native witness before identity-checked unregister;
        // the canonical owner retains ended roots and observes surviving children.
        retireSessionOwner(session);
        if (getSession(session.terminalId) === session) notifyLiveWorkChanged();
      }),
    );

    const supersededId = terminalIdByKey.get(storageKey);
    const superseded = supersededId ? getSession(supersededId) : undefined;
    if (superseded && superseded.ended && !superseded.finiteHold && !superseded.stopPending && !superseded.stopUnconfirmed) {
      removeSession(superseded);
    }
    sessionsById.set(terminalId, session);
    terminalIdByKey.set(storageKey, terminalId);
    notifyLiveWorkChanged();

    // Register on spawn (replace-by-terminalKey). sessionId is attribution metadata,
    // passed through when present. Skip when the backend could not supply a pid
    // (pid 0) — never register a bogus pid.
    const foregroundPid = terminalRegistry && input.sessionId && !session.serviceOwned && pty.ownedProcessGroupReady
      ? await pty.ownedProcessGroupReady
      : pty.ownedProcessGroupId;
    if (terminalRegistry && pty.pid && !session.serviceOwned && !session.ended
      && terminalIdByKey.get(storageKey) === terminalId) {
      terminalRegistry.registerTerminalProcesses({
        terminalKey: storageKey,
        workspacePath: input.cwd,
        pids: [pty.pid],
        terminalId,
        foregroundPid: foregroundPid ?? undefined,
        ...(recordedRestart ? { restartTerminalKey: input.terminalKey } : {}),
        ...(input.sessionId ? { sessionId: input.sessionId } : {}),
      });
      if (params.ownerRemainder) {
        session.ownerCapture = params.ownerRemainder.capture(
          { kind: 'terminal', terminalId, ...(input.sessionId ? { sessionId: input.sessionId } : {}) },
          session.finiteRun ? { pids: [pty.pid], includeDescendants: true } : undefined,
        ).then(captured => {
          // Presenter removal can precede the pending native census. Preserve
          // the admitted birth only where that census could no longer read it.
          const custody = session.custody;
          const homeServerIdentityId = custody?.homeServerIdentityId;
          if (!captured || !custody || !homeServerIdentityId) return captured;
          return { ...captured, roots: captured.roots.map(root => root.owner.kind === 'terminal'
            && root.owner.terminalId === terminalId && !root.requesterWorkAttributionV1
            ? { ...root, requesterWorkAttributionV1: {
              serverId: homeServerIdentityId, machineId: custody.machineId,
              installationId: custody.installationId, accountId: custody.requesterAccountId,
            } } : root) };
        }).catch(() => {
          // Shared observation owns diagnostics; an unavailable census cannot block native close.
          return undefined;
        });
      }
    }

    // A held Agent's output flows once every observer above is wired.
    held?.start();
    // An Agent's host returns at once; its screen observes the launch handshake.
    if (nativeLaunch && !input.agent) {
      const abort = () => { nativeLaunch.finish(); try { pty.kill('SIGTERM'); } catch { /* Exit remains unconfirmed. */ } };
      input.signal?.addEventListener('abort', abort, { once: true });
      if (input.signal?.aborted) abort();
      const accepted = await nativeLaunch.ready;
      input.signal?.removeEventListener('abort', abort);
      if (!accepted || input.signal?.aborted) {
        const stopped = await requestStop({ terminalId });
        if (stopped.kind === 'requested') await waitForExit({ terminalId });
        const forbidden = input.signal?.aborted;
        // Finite work already owns native launch settlement and refusal recovery.
        const failure = !forbidden && !input.holdUntilExit
          ? readAgentLaunchTerminalExecFailure(Buffer.concat(session.byteRing.read({
            byteOffset: 0, maxBytes: config.bufferMaxBytes, maxChunks: config.bufferMaxEvents,
          }).chunks.map(chunk => chunk.bytes)).toString('utf8'))
          : undefined;
        if (stopped.kind !== 'unconfirmed') closeById(terminalId);
        return failure ?? okDisabled(forbidden ? 'terminal_forbidden' : 'terminal_spawn_failed');
      }
    }
    if (input.launchProcess?.initialInput) {
      const sent = await inputData({ terminalId, data: input.launchProcess.initialInput }, { signal: input.signal });
      if (!sent.ok) {
        closeById(terminalId);
        return sent.errorCode === 'terminal_forbidden' ? sent : okDisabled('terminal_spawn_failed');
      }
    }
    return { ok: true, terminalId, reused: false, ...(session.personShell ? { personShell: session.personShell } : {}) };
  };

  const restart = async (input: TerminalPtyEnsureInput): Promise<EnsureResult> => {
    if (input.admissionDrain?.isQuiescing()) return okDisabled('terminal_busy');
    // Retain the predecessor's own unqualified restart only for one unambiguous
    // legacy record. It cannot select a Project/requester-attributed terminal.
    const legacy = !input.custody && !input.sessionId
      ? allSessions().filter(session => !session.custody && session.terminalKey === input.terminalKey
        && session.requesterAccountId === input.requesterAccountId) : [];
    if (legacy.length > 1) return okDisabled('terminal_not_found');
    const existing = terminalIdByKey.get(terminalStorageKey(input)) ?? legacy[0]?.terminalId ?? null;
    const previous = existing ? getSession(existing) : undefined;
    if (previous && previous.requesterAccountId !== (input.custody?.requesterAccountId ?? input.requesterAccountId)) return okDisabled('terminal_not_found');
    if (previous?.serviceOwned || previous?.finiteHold || previous?.stopPending || previous?.stopUnconfirmed) return okDisabled('terminal_busy');
    const sessionId = input.sessionId ?? previous?.sessionId;
    if (existing) {
      closeById(existing);
    }
    return ensure({ ...input, ...(sessionId ? { sessionId } : {}) });
  };

  const readBytes = (input: Readonly<{ terminalId: string; byteOffset: number; maxBytes: number; maxChunks: number }>): TerminalByteReadResult => {
    const session = getSession(input.terminalId);
    if (!session) return okDisabled('terminal_not_found');
    if (session.byteMode.kind === 'legacyOnly') {
      return {
        ok: true,
        terminalId: input.terminalId,
        mode: 'legacyOnly',
        provider: session.byteMode.provider,
        reason: session.byteMode.reason,
        done: session.ended,
      };
    }
    const result = session.byteRing.read({
      byteOffset: normalizeByteOffset(input.byteOffset),
      maxBytes: input.maxBytes,
      maxChunks: input.maxChunks,
    });
    if (result.gap) {
      metrics.recordGapRead();
    }
    metrics.recordBytesRead(result.chunks.reduce((sum, chunk) => sum + chunk.byteLength, 0));
    return {
      ok: true,
      terminalId: input.terminalId,
      mode: 'bytes',
      chunks: result.chunks,
      nextByteOffset: result.nextByteOffset,
      availableByteOffset: result.availableByteOffset,
      droppedBeforeByteOffset: result.droppedBeforeByteOffset,
      done: session.ended && result.nextByteOffset >= result.totalBytesWritten,
      ...(result.gap ? { gap: result.gap } : {}),
      ...(session.exit && result.nextByteOffset >= result.totalBytesWritten ? { exit: session.exit } : {}),
    };
  };

  const readByteStream = (input: TerminalByteStreamReadRequest): TerminalByteStreamReadResponse => {
    const requestedMaxBytes = Math.max(1, Math.trunc(input.maxBytes ?? config.maxWriteChunkBytes));
    const creditBytes = typeof input.creditBytes === 'number' && Number.isFinite(input.creditBytes)
      ? Math.max(0, Math.trunc(input.creditBytes))
      : requestedMaxBytes;
    const maxBytes = Math.min(requestedMaxBytes, creditBytes);
    const maxFrames = Math.min(
      TERMINAL_STREAM_MAX_FRAMES,
      Math.max(1, Math.trunc(input.maxFrames ?? config.bufferMaxEvents)),
    );
    const controlCursorRequested = input.controlCursor !== undefined;
    const controlCursor = normalizeByteOffset(input.controlCursor ?? 0);
    if (input.ackedByteOffset !== undefined) {
      const ack = acknowledgeByteStream({
        terminalId: input.terminalId,
        ackedByteOffset: input.ackedByteOffset,
        ...(input.rendererId ? { rendererId: input.rendererId } : {}),
        ...(input.surfaceEpoch !== undefined ? { surfaceEpoch: input.surfaceEpoch } : {}),
        ...(input.creditBytes !== undefined ? { creditBytes: input.creditBytes } : {}),
      });
      if (!ack.ok) return ack;
    }
    if (maxBytes <= 0) {
      const session = getSession(input.terminalId);
      if (!session) return { ok: false, code: 'terminal_not_found', message: 'terminal_not_found' };
      if (session.byteMode.kind === 'legacyOnly') {
        return {
          ok: true,
          terminalId: input.terminalId,
          frames: [{
            t: 'legacyOnly',
            terminalId: input.terminalId,
            provider: session.byteMode.provider,
            reason: session.byteMode.reason,
          }],
          nextByteOffset: input.byteOffset,
          availableByteOffset: input.byteOffset,
          droppedBeforeByteOffset: input.byteOffset,
          done: session.ended,
        };
      }
      const bounds = session.byteRing.bounds();
      const requested = normalizeByteOffset(input.byteOffset);
      const nextByteOffset = Math.max(Math.min(requested, bounds.totalBytesWritten), bounds.droppedBeforeByteOffset);
      const frames: TerminalByteStreamFrame[] = requested < bounds.droppedBeforeByteOffset
        ? [{
            t: 'gap',
            terminalId: input.terminalId,
            droppedBeforeByteOffset: bounds.droppedBeforeByteOffset,
            nextAvailableByteOffset: bounds.droppedBeforeByteOffset,
            reason: 'ring_overflow',
          }]
        : [];
      session.controlFrames = session.controlFrames.filter(({ frame }) => frame.byteOffset >= bounds.droppedBeforeByteOffset);
      let nextControlCursor = controlCursor;
      for (const entry of session.controlFrames) {
        if (frames.length >= maxFrames) break;
        if (entry.seq < controlCursor) continue;
        const frame = entry.frame;
        if (frame.byteOffset < requested || frame.byteOffset > bounds.totalBytesWritten) continue;
        frames.push(frame);
        nextControlCursor = entry.seq + 1;
      }
      const deliveredAllBytes = nextByteOffset >= bounds.totalBytesWritten;
      let deliveredExit = false;
      if (session.exit && deliveredAllBytes && frames.length < maxFrames) {
        frames.push({
          t: 'exit',
          terminalId: input.terminalId,
          byteOffset: nextByteOffset,
          exitCode: session.exit.exitCode,
          signal: session.exit.signal,
        });
        deliveredExit = true;
      }
      return {
        ok: true,
        terminalId: input.terminalId,
        frames,
        nextByteOffset,
        availableByteOffset: bounds.totalBytesWritten,
        droppedBeforeByteOffset: bounds.droppedBeforeByteOffset,
        ...(controlCursorRequested ? { nextControlCursor } : {}),
        done: session.ended && deliveredAllBytes && (!session.exit || deliveredExit),
      };
    }
    const raw = readBytes({
      terminalId: input.terminalId,
      byteOffset: input.byteOffset,
      maxBytes,
      maxChunks: maxFrames,
    });
    if (!raw.ok) {
      return { ok: false, code: raw.errorCode, message: raw.error };
    }

    if (raw.mode === 'legacyOnly') {
      return {
        ok: true,
        terminalId: raw.terminalId,
        frames: [{
          t: 'legacyOnly',
          terminalId: raw.terminalId,
          provider: raw.provider,
          reason: raw.reason,
        }],
        nextByteOffset: input.byteOffset,
        availableByteOffset: input.byteOffset,
        droppedBeforeByteOffset: input.byteOffset,
        done: raw.done,
      };
    }

    const session = getSession(raw.terminalId);
    const frames: TerminalByteStreamFrame[] = [];
    let nextControlCursor = controlCursor;
    let streamNextByteOffset = raw.chunks[0]?.byteOffset ?? raw.nextByteOffset;
    if (raw.gap) {
      frames.push({
        t: 'gap',
        terminalId: raw.terminalId,
        droppedBeforeByteOffset: raw.gap.droppedBeforeByteOffset,
        nextAvailableByteOffset: raw.gap.nextAvailableByteOffset,
          reason: raw.gap.reason,
      });
    }
    chunks:
    for (const chunk of raw.chunks) {
      for (
        let start = 0;
        start < chunk.bytes.length;
        start += TERMINAL_STREAM_MAX_FRAME_DECODED_BYTES
      ) {
        if (frames.length >= maxFrames) break chunks;
        const bytes = chunk.bytes.subarray(
          start,
          Math.min(start + TERMINAL_STREAM_MAX_FRAME_DECODED_BYTES, chunk.bytes.length),
        );
        const byteOffset = chunk.byteOffset + start;
        frames.push({
          t: 'bytes',
          terminalId: raw.terminalId,
          seq: chunk.seq,
          byteOffset,
          byteLength: bytes.length,
          encoding: 'base64',
          data: bytes.toString('base64'),
        });
        streamNextByteOffset = byteOffset + bytes.length;
      }
    }
    if (session) {
      const droppedBefore = raw.droppedBeforeByteOffset;
      session.controlFrames = session.controlFrames.filter(({ frame }) => frame.byteOffset >= droppedBefore);
      for (const entry of session.controlFrames) {
        if (frames.length >= maxFrames) break;
        if (entry.seq < controlCursor) continue;
        const frame = entry.frame;
        if (frame.byteOffset < input.byteOffset || frame.byteOffset > streamNextByteOffset) continue;
        frames.push(frame);
        nextControlCursor = entry.seq + 1;
      }
    }
    const deliveredAllReadBytes = streamNextByteOffset >= raw.nextByteOffset;
    let deliveredExit = false;
    if (raw.exit && deliveredAllReadBytes && frames.length < maxFrames) {
      frames.push({
        t: 'exit',
        terminalId: raw.terminalId,
        byteOffset: streamNextByteOffset,
        exitCode: raw.exit.exitCode,
        signal: raw.exit.signal,
      });
      deliveredExit = true;
    }

    return {
      ok: true,
      terminalId: raw.terminalId,
      frames,
      nextByteOffset: streamNextByteOffset,
      availableByteOffset: raw.availableByteOffset,
      droppedBeforeByteOffset: raw.droppedBeforeByteOffset,
      ...(controlCursorRequested ? { nextControlCursor } : {}),
      done: raw.done && deliveredAllReadBytes && (!raw.exit || deliveredExit),
    };
  };

  const acknowledgeByteStream = (input: TerminalByteStreamAckRequest): TerminalByteStreamAckResponse => {
    const session = getSession(input.terminalId);
    if (!session) {
      return { ok: false, code: 'terminal_not_found', message: 'terminal_not_found' };
    }
    const rendererId = input.rendererId ?? 'default';
    const surfaceEpoch = input.surfaceEpoch ?? 0;
    const key = `${rendererId}:${surfaceEpoch}`;
    // ACK identities are retained only for content-free diagnostics. Their LRU
    // bound cannot affect the request-owned byte offset or renderer credit.
    const previous = session.rendererAcks.get(key) ?? 0;
    const next = Math.max(previous, normalizeByteOffset(input.ackedByteOffset));
    if (next !== previous) {
      session.rendererAcks.delete(key);
      session.rendererAcks.set(key, next);
      while (session.rendererAcks.size > maxRendererAckIdentities) {
        const oldest = session.rendererAcks.keys().next().value;
        if (oldest === undefined) break;
        session.rendererAcks.delete(oldest);
      }
      metrics.recordRendererAck({
        ackedByteOffset: next,
        availableByteOffset: session.byteRing.bounds().totalBytesWritten,
      });
    } else if (session.rendererAcks.has(key)) {
      // This is diagnostic-only retention. Keep recently active identities while
      // request byte offsets and credit remain the authoritative stream state.
      session.rendererAcks.delete(key);
      session.rendererAcks.set(key, previous);
    }
    return { ok: true };
  };

  const inputData = async (input: Readonly<{ terminalId: string; data: string }>, options?: TerminalPtyInputOptions): Promise<SimpleOk | ErrorResult> => {
    const session = sessionsById.get(input.terminalId);
    // A first command may exit the shell. Retain its actual native birth before
    // making it writable, using the same witness already owned by retirement.
    if (session?.ownerCapture) {
      const outcome = await waitForChangeOrDeadline({ signal: options?.signal,
        waitForChange: async () => { await session.ownerCapture; } });
      if (outcome === 'aborted') return okDisabled('terminal_forbidden');
    }
    if (options?.signal?.aborted) return okDisabled('terminal_forbidden');
    if (!session || sessionsById.get(input.terminalId) !== session || session.ended || !session.pty) return okDisabled('terminal_not_found');
    const viewerSize = options?.viewerId ? session.viewerSizes.get(options.viewerId) : undefined;
    if (viewerSize && (viewerSize.cols !== session.cols || viewerSize.rows !== session.rows)) {
      const resized = applySize(session, viewerSize.cols, viewerSize.rows);
      if (!resized.ok) return resized;
    }
    try {
      session.pty.write(String(input.data ?? ''));
    } catch {
      return okDisabled('terminal_not_found');
    }
    if (input.data) recordIo(session);
    return { ok: true };
  };

  const inputEvent = async (input: TerminalStreamInputRequest, options?: TerminalPtyInputOptions): Promise<TerminalStreamInputResponse> => {
    const action = terminalInputEventToPtyAction(input.event);
    if (options?.signal?.aborted) {
      return { ok: false, code: 'terminal_forbidden', message: 'terminal_forbidden' };
    }
    if (action.kind === 'unsupported') {
      return { ok: false, code: action.code, message: action.message };
    }
    if (action.kind === 'noop') {
      return { ok: true };
    }
    if (action.kind === 'resize') {
      const result = resize({ terminalId: input.terminalId, cols: action.cols, rows: action.rows,
        ...(options?.viewerId ? { viewerId: options.viewerId } : {}) });
      return result.ok
        ? { ok: true }
        : { ok: false, code: result.errorCode, message: result.error };
    }
    const result = await inputData({ terminalId: input.terminalId, data: action.data }, options);
    return result.ok
      ? { ok: true }
      : { ok: false, code: result.errorCode, message: result.error };
  };

  /** The one place a terminal takes a size: the PTY, then the host's screen model. */
  const applySize = (session: PtySession, cols: number, rows: number): SimpleOk | ErrorResult => {
    if (!session.pty) return okDisabled('terminal_not_found');
    try {
      session.pty.resize(cols, rows);
      session.cols = cols;
      session.rows = rows;
      session.agent?.onResize(cols, rows);
      return { ok: true };
    } catch (error) {
      if (isTerminalResizeUnavailableError(error)) {
        return okDisabled('terminal_resize_unavailable');
      }
      return okDisabled('terminal_not_found');
    }
  };

  const resize = (input: Readonly<{ terminalId: string; cols: number; rows: number; viewerId?: string }>): SimpleOk | ErrorResult => {
    const session = sessionsById.get(input.terminalId);
    if (!session) return okDisabled('terminal_not_found');
    if (session.ended) return okDisabled('terminal_not_found');
    if (input.viewerId) session.viewerSizes.set(input.viewerId, { cols: input.cols, rows: input.rows });
    return applySize(session, input.cols, input.rows);
  };

  const close = (input: Readonly<{ terminalId: string }>): SimpleOk | ErrorResult => getSession(input.terminalId)?.serviceOwned
    ? okDisabled('terminal_busy') : closeById(input.terminalId);

  const waitForExit = (input: Readonly<{ terminalId: string; signal?: AbortSignal; onOutcomeUncertain?: () => void }>): Promise<TerminalProcessExitObservation> => {
    const session = getSession(input.terminalId);
    if (!session || input.signal?.aborted) return Promise.resolve({ kind: 'unavailable' });
    if (session.exit && !session.stopPending && !session.stopUnconfirmed) {
      return Promise.resolve({ kind: 'exited', exit: session.exit,
        ...(session.stopRequested ? { terminationCause: 'stop_requested' as const } : {}) });
    }
    return new Promise((resolve) => {
      const finish = (observation: TerminalProcessExitEvent) => {
        if (observation.kind === 'outcome_uncertain') {
          try { input.onOutcomeUncertain?.(); } catch { /* Observation cannot retire process custody. */ }
          return;
        }
        session.exitObservers.delete(finish);
        input.signal?.removeEventListener('abort', abort);
        resolve(observation.kind === 'exited' && session.stopRequested
          ? { ...observation, terminationCause: 'stop_requested' } : observation);
      };
      const abort = () => finish({ kind: 'unavailable' });
      session.exitObservers.add(finish);
      input.signal?.addEventListener('abort', abort, { once: true });
      if (session.exit && session.stopUnconfirmed) finish({ kind: 'outcome_uncertain' });
    });
  };

  const requestStop = async (input: Readonly<{ terminalId: string }>): Promise<TerminalProcessStopObservation> => {
    const session = getSession(input.terminalId);
    if (!session) return { kind: 'unavailable' };
    if (session.exit && !session.serviceOwned && !session.stopPending && !session.stopUnconfirmed) return { kind: 'exited' };
    if (session.stopPending) return { kind: 'requested' };
    const pty = session.pty;
    if (!pty) return session.exit ? { kind: 'exited' } : { kind: 'unavailable' };
    if (session.nativeLaunch && !session.exit) {
      // sudo forwards this to the exact shim; that identity owns payload-tree
      // termination. The daemon must not infer cross-UID cleanup from a carrier.
      session.stopRequested = true;
      try { pty.kill('SIGTERM'); return { kind: 'requested' }; }
      catch { session.stopUnconfirmed = true; notifyLiveWorkChanged(); return { kind: 'unconfirmed' }; }
    }
    const windowsCustody = pty.windowsJobCustody;
    if (windowsCustody) {
      session.stopRequested = true;
      session.stopPending = true;
      notifyLiveWorkChanged();
      try {
        const established = await windowsCustody.established;
        const outcome = await terminateOwnedTree({ targets: [], policy: 'kill',
          containment: { kind: 'windows_job', name: windowsCustody.jobName } });
        // An absent not-yet-established Job cannot rule out a late helper
        // launch. Missing establishment retains uncertainty even after cleanup.
        if (!established || outcome.status !== 'complete') {
          session.stopUnconfirmed = true;
          return { kind: 'unconfirmed' };
        }
        session.stopUnconfirmed = false;
        if (session.exit) {
          session.finiteHold = false;
          for (const observer of session.exitObservers) observer({ kind: 'exited', exit: session.exit });
          session.exitObservers.clear();
          return { kind: 'exited' };
        }
        return { kind: 'requested' };
      } catch {
        session.stopUnconfirmed = true;
        return { kind: 'unconfirmed' };
      } finally {
        session.stopPending = false;
        settleEndedSession(session);
        notifyLiveWorkChanged();
      }
    }
    const groupId = pty.ownedProcessGroupId;
    const ownedGroup = typeof groupId === 'number' && Number.isInteger(groupId)
      && groupId > 1 && groupId <= 2_147_483_647;
    // A missing root cannot locate reparented descendants. Retry only through
    // a positively owned group, never by guessing from the carrier PID.
    if (session.stopUnconfirmed && session.exit && !ownedGroup) return { kind: 'unconfirmed' };
    if (session.exit && ownedGroup && probeProcessGroup(groupId) === 'absent') {
      // Explicit recovery can prove that the captured group has now settled.
      // Do not signal a terminal root's numeric PID after group disappearance.
      session.stopUnconfirmed = false;
      session.finiteHold = false;
      for (const observer of session.exitObservers) observer({ kind: 'exited', exit: session.exit });
      session.exitObservers.clear();
      settleEndedSession(session);
      notifyLiveWorkChanged();
      return { kind: 'exited' };
    }
    if (!pty.terminateTree && !pty.pid) {
      session.stopUnconfirmed = true;
      notifyLiveWorkChanged();
      return { kind: 'unconfirmed' };
    }
    session.stopRequested = true;
    session.stopPending = true;
    notifyLiveWorkChanged();
    try {
      // The first process is gone, so only what it left behind can still be found and ended.
      const left = await session.leftInGroup;
      if (pty.terminateTree) {
        await pty.terminateTree();
        // A terminal exit settles an interactive presentation. Finite runs and
        // managed services retain custody until their descendant group is proved absent.
        if (session.finiteRun || session.serviceOwned) {
          session.stopUnconfirmed = true;
          return { kind: 'unconfirmed' };
        }
      } else if (ownedGroup && left?.length) {
        const outcome = await terminateOwnedTree({ targets: left, containment: { kind: 'process_group', pgid: groupId } });
        if (outcome.status !== 'complete') throw new Error('The programs left by an ended command did not all stop');
      } else if (ownedGroup) {
        await stopProcessTree({ pid: groupId, ...(session.exit ? { exitCode: session.exit.exitCode } : {}) },
          { ownedProcessGroup: true, ...(session.finiteRun || session.serviceOwned ? { endsWholeProcessGroup: true } : {}) });
      } else {
        await stopProcessTree({ pid: pty.pid });
      }
      session.stopUnconfirmed = false;
      if (session.exit) {
        session.finiteHold = false;
        for (const observer of session.exitObservers) observer({ kind: 'exited', exit: session.exit });
        session.exitObservers.clear();
        return { kind: 'exited' };
      }
      return { kind: 'requested' };
    } catch {
      session.stopUnconfirmed = true;
      return { kind: 'unconfirmed' };
    } finally {
      session.stopPending = false;
      settleEndedSession(session);
      notifyLiveWorkChanged();
    }
  };

  const dispose: TerminalPtySessionManager['dispose'] = async (options) => {
    disposed = true;
    await Promise.all(allSessions().map(async (session) => {
      if (options?.retainManagedWork && (session.serviceOwned || session.finiteRun)) return;
      removeSession(session);
      // The terminal is hung up only once its owner capture settled; a daemon that exits before leaves it running.
      await session.ownerRetirement;
    }));
    notifyLiveWorkChanged();
    liveWorkListeners.clear();
  };

  const guardCurrent = (input: Readonly<{ terminalId: string; expectedLastActivityAtMs: number }>) => {
    const session = sessionsById.get(input.terminalId);
    return session && !session.serviceOwned && !session.ended && !session.finiteHold && !session.stopPending && !session.stopUnconfirmed
      && session.lastActivityAtMs === input.expectedLastActivityAtMs ? session : undefined;
  };

  const projectListEntry = (session: PtySession): DaemonTerminalListEntryV1 => ({
    terminalId: session.terminalId,
    terminalKey: session.tabKey ?? session.terminalKey,
    cwd: session.cwd,
    ...(session.sessionId ? { sessionId: session.sessionId } : {}),
    ended: session.ended,
    exit: session.exit ? { ...session.exit } : null,
    ...(session.guardWarning?.kind === 'pending' ? { terminalGuardStateV1: session.guardWarning.state } : {}),
  });

  return {
    getLiveWorkProducer,
    readGuardResources: () => allSessions().filter(session => !session.serviceOwned).map(session => ({
      terminalId: session.terminalId, terminalKey: session.terminalKey, pid: session.pid, cwd: session.cwd,
      // Native relays expose their owned shell via the existing private control
      // port; their carrier's process group does not describe the PTY foreground.
      foregroundPid: session.foregroundPid,
      ...(session.sessionId ? { sessionId: session.sessionId } : {}), ...(session.custody ? { custody: session.custody } : {}),
      lastActivityAtMs: session.lastActivityAtMs, ended: session.ended, finiteHold: session.finiteHold,
      stopPending: session.stopPending, stopUnconfirmed: session.stopUnconfirmed,
      ...(session.guardWarning ? { guardWarning: session.guardWarning } : {}),
    })),
    setGuardState: input => {
      const session = input.warning?.kind === 'pending' ? guardCurrent(input) : getSession(input.terminalId);
      if (!session || session.lastActivityAtMs !== input.expectedLastActivityAtMs) return false;
      if (!input.warning && !session.guardWarning) return true;
      if (input.warning) session.guardWarning = input.warning;
      else delete session.guardWarning;
      notifyLiveWorkChanged(); return true;
    },
    clearGuardWarningFailures: () => {
      let changed = false;
      for (const session of allSessions()) if (session.guardWarning?.kind === 'unavailable') {
        delete session.guardWarning; changed = true;
      }
      if (changed) notifyLiveWorkChanged();
    },
    keepGuardRunning: input => {
      const session = guardCurrent(input);
      if (session?.guardWarning?.kind !== 'pending') return false;
      recordIo(session); return true;
    },
    closeGuardIdle: async input => {
      const session = guardCurrent(input);
      if (!session) return okDisabled('terminal_not_found');
      let ready = false;
      await waitForChangeOrDeadline({ signal: input.signal, waitForChange: async () => {
        // Initial native capture belongs to the shared owner. Cancellation releases
        // this reader; it never cancels the witness or unregisters the incumbent.
        await session.ownerCapture;
        if (input.signal.aborted || guardCurrent(input) !== session || !await input.verifyCurrent()
          || input.signal.aborted || guardCurrent(input) !== session) return;
        ready = true;
      } });
      if (!ready || input.signal.aborted || guardCurrent(input) !== session) return okDisabled('terminal_not_found');
      removeSession(session);
      await session.ownerRetirement;
      return { ok: true };
    },
    // A read-only projection: listing neither reaps nor renews a terminal's activity.
    list: () => allSessions().map(projectListEntry),
    get: terminalId => {
      const session = getSession(terminalId);
      return session && projectListEntry(session);
    },
    ensure,
    getRecordedRestartInput: terminalId => {
      const terminal = getSession(terminalId);
      return terminal?.recordedRestart && { ...terminal.recordedRestart, cols: terminal.cols, rows: terminal.rows };
    },
    readRecordedProgramFailures: accountId => allSessions()
      .filter(session => session.requesterAccountId === accountId && isRecordedProgramFailure(session))
      .map(projectListEntry),
    async spawnManagedService(input) {
      const opened = await ensure({ terminalKey: input.terminalKey, cwd: input.launch.cwd ?? input.custody.rootPath,
        custody: input.custody, serviceProcess: true, authorizedProjectLaunch: input.launch, signal: input.signal });
      if (!opened.ok) throw new PluginError({ code: opened.errorCode, message: opened.error });
      const session = getSession(opened.terminalId)!;
      const windowsJobCustody = session.pty?.windowsJobCustody;
      const established = windowsJobCustody ? await windowsJobCustody.established : undefined;
      if (windowsJobCustody && !established) {
        await requestStop({ terminalId: session.terminalId });
        throw new PluginError({ code: 'plugin_exec_termination_incomplete', retryable: true });
      }
      const service = createTerminalServiceProcess({ terminalId: session.terminalId, pid: established?.pid ?? session.pid,
        write: data => inputData({ terminalId: session.terminalId, data }),
        waitForExit: () => waitForExit({ terminalId: session.terminalId }),
        requestStop: () => requestStop({ terminalId: session.terminalId }),
        retainedOutput() {
          const result = session.byteRing.read({ byteOffset: 0, maxBytes: config.bufferMaxBytes, maxChunks: config.bufferMaxEvents });
          return { bytes: Buffer.concat(result.chunks.map(chunk => chunk.bytes)), truncated: !!result.gap };
        },
        onOutput(listener) { session.processOutputObservers.add(listener); return { dispose() { session.processOutputObservers.delete(listener); } }; },
        readLog(cursor, maxBytes) {
          const result = session.byteRing.read({
            byteOffset: normalizeByteOffset(cursor),
            maxBytes: Math.max(1, Math.trunc(maxBytes)),
            maxChunks: config.bufferMaxEvents,
          });
          const combined = result.chunks.length === 0
            ? Buffer.alloc(0)
            : result.chunks.length === 1
              ? result.chunks[0]!.bytes
              : Buffer.concat(result.chunks.map(chunk => chunk.bytes));
          let deliveredLength = combined.length;
          if (deliveredLength > 0 && result.nextByteOffset < result.availableByteOffset) {
            const safeLength = completeUtf8PrefixLength(combined);
            if (safeLength > 0) deliveredLength = safeLength;
          }
          const trimmed = combined.length - deliveredLength;
          const text = deliveredLength === combined.length
            ? combined.toString('utf8')
            : combined.subarray(0, deliveredLength).toString('utf8');
          return {
            text,
            nextCursor: result.nextByteOffset - trimmed,
            truncated: !!result.gap,
          };
        },
        observeLog(listener) { session.outputObservers.add(listener); listener(); return () => { session.outputObservers.delete(listener); }; },
      });
      return { ...service, terminalId: session.terminalId, cwd: session.cwd,
        ...(windowsJobCustody ? { windowsJobName: windowsJobCustody.jobName } : {}) };
    },
    getCustody: (terminalId) => getSession(terminalId)?.custody ?? null,
    getNativeExecutionIdentity: terminalId => getSession(terminalId)?.nativeExecutionIdentity ?? null,
    isFiniteHeld: (terminalId) => getSession(terminalId)?.finiteHold === true,
    isFiniteRun: (terminalId) => getSession(terminalId)?.finiteRun === true,
    claimForTab: ({ terminalId, tabKey }) => {
      const session = getSession(terminalId);
      if (!session?.finiteRun) return;
      // The tab shows its newest run; an earlier one stays readable under its operation.
      const previous = tabCommand(tabKey, session.requesterAccountId);
      if (previous && previous !== session) previous.tabKey = undefined;
      session.tabKey = tabKey;
    },
    getTabCommand: ({ tabKey, requesterAccountId }) => {
      const session = tabCommand(tabKey, requesterAccountId);
      return session && projectListEntry(session);
    },
    isServiceOwned: (terminalId) => getSession(terminalId)?.serviceOwned === true,
    waitForExit,
    requestStop,
    observeOutput: ({ terminalId, maxLength, onOutput }) => {
      const session = getSession(terminalId);
      if (!session) return () => {};
      const observe = () => {
        const line = latestRetainedOutputLine(session.byteRing, maxLength);
        if (line !== null) onOutput(line);
      };
      session.outputObservers.add(observe);
      observe();
      return () => { session.outputObservers.delete(observe); };
    },
    restart,
    readBytes,
    readByteStream,
    waitForByteStreamChange: async ({ terminalId, signal, remainingMs }) => await waitForChangeOrDeadline({ signal,
      ...(remainingMs === undefined ? {} : { remainingMs }),
      waitForChange: async released => {
        const session = getSession(terminalId);
        if (!session) return;
        await new Promise<void>(resolve => {
          released.addEventListener('abort', () => { session.byteStreamWakes.delete(resolve); resolve(); }, { once: true });
          session.byteStreamWakes.add(resolve);
        });
      } }),
    acknowledgeByteStream,
    inputEvent,
    input: inputData,
    resize,
    forgetViewer: ({ terminalId, viewerId }) => { sessionsById.get(terminalId)?.viewerSizes.delete(viewerId); },
    close,
    dispose,
    metrics: () => metrics.snapshot(sessionsById.size),
  };
}
