import chalk from 'chalk';
import { randomUUID } from 'node:crypto';
import { SESSION_CONTENT_ROOT_UPGRADE_PENDING_CODE } from '@happier-dev/protocol/sessions/creation/sessionCreationCorrespondenceV1';
import {
  readSessionSpawnNewActionResultV1,
  type SessionSpawnNewInitialInputDispositionV1,
  SessionSpawnNewMachineActionResultV1Schema,
} from '@happier-dev/protocol/sessions/creation/sessionSpawnNewResultV1';
import { invalidCommandArguments, hasFlag } from '@/cli/commands/shared/argvFlags';
import { printJsonEnvelope, writeJsonStdout } from '@/cli/output/jsonEnvelope';
import { hasStoredSessionCredentialProvenance, type StoredCredentials } from '@/persistence';
import { createCliActionExecutorFromCredentials } from '@/session/actions/createCliActionExecutorFromCredentials';
import { formatCliActionFailureText, normalizeActionExecuteResult, normalizeCliActionThrownError, projectCliActionFailure } from '@/cli/commands/session/shared/normalizeActionExecuteResult';
import { resolveActionFailureMessage } from '@/cli/commands/session/shared/projectCliActionFailure';
import { tryHandleApprovalRequestCreated } from '@/cli/commands/session/shared/tryHandleApprovalRequestCreated';
import type { NormalizedCliActionExecuteResult } from './shared/normalizeActionExecuteResult';
import { resolveSessionCliPath } from './shared/readSessionTargetFlags';
import { SESSION_HELP_LINES } from '@/cli/commands/session/shared/sessionCommandUsage';
import { parseSessionCreateSpawnOptions } from './create/parseSessionCreateSpawnOptions';
import { normalizeSessionCreateSpawnRequest } from './create/normalizeSessionCreateSpawnRequest';
import {
  executeSessionWaitAction,
  printSessionWaitSuccess,
  readSessionWaitTimeoutSecondsFlag,
} from './shared/sessionWaitAction';
import { cmd, fail } from '@happier-dev/cli-common/output';
import { logger } from '@/ui/logger';

const SESSION_CREATE_USAGE = `Usage: ${SESSION_HELP_LINES.create}`;

function hasSpawnNonce(details: unknown): boolean {
  return Boolean(details && typeof details === 'object'
    && (details as { accepted?: unknown }).accepted === true
    && typeof (details as { spawnNonce?: unknown }).spawnNonce === 'string'
    && (details as { spawnNonce: string }).spawnNonce.trim());
}

async function waitForInitialTurn(params: Readonly<{
  credentials: StoredCredentials;
  serverId: string;
  sessionId: string;
  input: Exclude<SessionSpawnNewInitialInputDispositionV1, { status: 'notRequested' }>;
  timeoutSeconds: number;
  signal?: AbortSignal;
}>): Promise<NormalizedCliActionExecuteResult> {
  const { input } = params;
  if (input.status === 'rejected') return { ok: false, errorCode: input.code };

  const { waitForSessionInputResult } = await import('@/session/services/sendSessionMessage');
  const observed = await waitForSessionInputResult({
    credentials: params.credentials,
    serverId: params.serverId,
    idOrPrefix: params.sessionId,
    localId: input.localId,
    timeoutMs: params.timeoutSeconds * 1_000,
    signal: params.signal,
  });

  if (!observed.ok) {
    return { ok: false, errorCode: observed.code, candidates: observed.candidates };
  }
  switch (observed.result.kind) {
    case 'failed':
      return {
        ok: false,
        errorCode: 'session_input_turn_failed',
        errorMessage: observed.result.runtimeIssueV1?.sanitizedPreview ?? observed.result.message,
        ...(observed.result.runtimeIssueV1 ? { details: { runtimeIssueV1: observed.result.runtimeIssueV1 } } : {}),
      };
    case 'cancelled':
      return { ok: false, errorCode: 'session_input_turn_cancelled', errorMessage: observed.result.message };
    case 'pending':
      return { ok: false, errorCode: input.status === 'outcomeUnknown' ? input.code : 'timeout' };
    case 'final_text':
    case 'terminal_no_result':
      return { ok: true, data: observed.result };
  }
}

export async function cmdSessionCreate(
  argv: string[],
  deps: Readonly<{ readCredentialsFn: () => Promise<StoredCredentials | null>; signal?: AbortSignal }>,
): Promise<void> {
  if (hasFlag(argv, '--help') || hasFlag(argv, '-h')) {
    throw invalidCommandArguments(SESSION_CREATE_USAGE);
  }
  const waitAfterCreation = hasFlag(argv, '--wait');
  const followAfterCreation = hasFlag(argv, '--follow');
  const jsonl = hasFlag(argv, '--jsonl');
  if (waitAfterCreation && followAfterCreation) {
    throw new Error('Choose only one of --wait or --follow.');
  }
  if (followAfterCreation && hasFlag(argv, '--json')) {
    throw new Error('--follow requires --jsonl instead of --json.');
  }
  if (jsonl && !followAfterCreation) {
    throw new Error('--jsonl requires --follow.');
  }
  const parsedOptions = parseSessionCreateSpawnOptions(argv);
  const { json, backendRaw, backendTargetKey, spawnAttemptId, resumeSpawnAttempt } = parsedOptions;
  const structuredCreationOutput = json || jsonl;
  const effectiveSpawnAttemptId = spawnAttemptId ?? randomUUID();
  const startupStartedAt = performance.now();
  let startupPhaseStartedAt = startupStartedAt;
  const recordStartupPhase = (phase: 'entered' | 'credentials' | 'normalization' | 'spawn_dispatch'): void => {
    const now = performance.now();
    try {
      logger.infoFile('[session-create] Startup phase', { phase, spawnAttemptId: effectiveSpawnAttemptId,
        durationMs: Math.round(now - startupPhaseStartedAt), elapsedMs: Math.round(now - startupStartedAt),
        processUptimeMs: Math.round(process.uptime() * 1000) });
    } catch { /* Diagnostics cannot change Session admission. */ }
    startupPhaseStartedAt = now;
  };
  recordStartupPhase('entered');

  const credentials = await deps.readCredentialsFn();
  recordStartupPhase('credentials');
  if (!credentials) {
    if (structuredCreationOutput) {
      await printJsonEnvelope({ ok: false, kind: 'session_create', error: { code: 'not_authenticated' } });
      return;
    }
    console.error(fail(`Not signed in. Run ${cmd('happier auth login')} first.`));
    process.exit(1);
  }

  if (backendRaw && !backendTargetKey) {
    throw invalidCommandArguments(SESSION_CREATE_USAGE);
  }

  const spawnRequest = { ...parsedOptions.spawnRequest };
  const executor = createCliActionExecutorFromCredentials({
    credentials,
    externalActionClient: true,
    ...(spawnRequest.machineId ? { machineId: spawnRequest.machineId } : {}),
  });
  const useProjectPlacement = spawnRequest.projectContext !== undefined && hasStoredSessionCredentialProvenance(credentials);
  if (!spawnRequest.machineId && !useProjectPlacement) {
    const machineTarget = await executor.resolveMachineTarget();
    if (!machineTarget.ok) {
      if (structuredCreationOutput) {
        await printJsonEnvelope({
          ok: false,
          kind: 'session_create',
          error: {
            code: machineTarget.code,
            ...(machineTarget.candidates ? { candidates: machineTarget.candidates } : {}),
            ...(machineTarget.details ? { details: machineTarget.details } : {}),
          },
        });
        return;
      }
      throw Object.assign(new Error(machineTarget.code), {
        code: machineTarget.code,
        ...(machineTarget.candidates ? { candidates: machineTarget.candidates } : {}),
        ...(machineTarget.details ? { details: machineTarget.details } : {}),
      });
    }
    spawnRequest.machineId = machineTarget.machineId;
  }
  let actionRes;
  try {
    const directory = await resolveSessionCliPath(spawnRequest.directory, parsedOptions.spawnRequest.machineId);
    const normalizedSpawn = await normalizeSessionCreateSpawnRequest({ ...spawnRequest, directory });
    recordStartupPhase('normalization');
    const start = () => executor.execute(
      'session.spawn_new',
      normalizedSpawn.input,
      {
        surface: 'cli',
        defaultSessionId: null,
        actionRequestId: effectiveSpawnAttemptId,
        ...(resumeSpawnAttempt ? { resumeActionRequest: true } : {}),
      },
    );
    const target = normalizedSpawn.input.executionTarget;
    actionRes = target?.machineId && credentials.credentialProvenance !== 'api_token' ? await (await import('@/cli/actions/projectSetupApprovalNotice')).withSessionStartSetupNotice({
      execute: (actionId, input, signal) => executor.execute(actionId, input, { surface: 'cli', defaultSessionId: null,
        actionRequestId: randomUUID(), ...(signal ? { signal } : {}) }),
      token: credentials.token, serverId: target.serverId, machineId: target.machineId, requestId: effectiveSpawnAttemptId,
    }, start) : await start();
    recordStartupPhase('spawn_dispatch');
  } catch (error) {
    const actionFailure = normalizeCliActionThrownError(error).failure;
    const failure = projectCliActionFailure(actionFailure);
    if (structuredCreationOutput) {
      await printJsonEnvelope({
        ok: false,
        kind: 'session_create',
        error: failure,
      });
      return;
    }
    const { message, ...failureMetadata } = failure;
    throw Object.assign(new Error(formatCliActionFailureText(message, actionFailure)), failureMetadata);
  }

  const result = normalizeActionExecuteResult(actionRes, { modelId: spawnRequest.modelId });
  if (!result.ok) {
    const isAmbiguousSpawn = hasSpawnNonce(result.details);
    const failure = projectCliActionFailure(result);
    if (structuredCreationOutput) {
      await printJsonEnvelope({
        ok: false,
        kind: 'session_create',
        error: {
          ...failure,
          ...(isAmbiguousSpawn ? { spawnAttemptId: effectiveSpawnAttemptId } : {}),
        },
      });
      return;
    }
    const retryHint = isAmbiguousSpawn
      ? ` Retry with --spawn-attempt-id ${effectiveSpawnAttemptId} --resume-spawn-attempt.`
      : '';
    const { message, ...failureMetadata } = failure;
    throw Object.assign(new Error(formatCliActionFailureText(message, result, { suffix: retryHint.trim() })), failureMetadata);
  }
  const rawCreated = result.data;
  if (await tryHandleApprovalRequestCreated({
    envelopeKind: 'session_create',
    json: structuredCreationOutput,
    result: rawCreated,
  })) {
    return;
  }
  const parsedCreated = SessionSpawnNewMachineActionResultV1Schema.safeParse(rawCreated);
  if (!parsedCreated.success) {
    throw new Error('session_create_failed');
  }
  const created = readSessionSpawnNewActionResultV1(parsedCreated.data);
  if (created.type === 'error') {
    const { type: _type, code, retryable, ...cause } = created;
    const error = { code, ...(retryable ? { retryable: true } : {}), ...cause };
    if (structuredCreationOutput) {
      await printJsonEnvelope({
        ok: false,
        kind: 'session_create',
        error,
      });
      return;
    }
    const launchError = 'launchError' in created ? created.launchError : undefined;
    const launchMessage = code === 'agent_signed_out'
      || launchError?.code === 'server_unreachable'
      || launchError?.code === SESSION_CONTENT_ROOT_UPGRADE_PENDING_CODE
      || (launchError?.code === 'CHILD_EXITED_BEFORE_WEBHOOK' && launchError.childExit)
      ? launchError?.message ?? code : code;
    const message = code === 'session_access_authentication_required'
      ? 'Sign in with a method accepted by this Team, then try again.'
      : code === 'session_access_authentication_unavailable'
        ? 'This Team’s required sign-in methods are unavailable. Contact your Home administrator.'
        : resolveActionFailureMessage(launchMessage, undefined, code, cause, { modelId: spawnRequest.modelId }) ?? code;
    throw Object.assign(new Error(formatCliActionFailureText(message, { errorCode: code, errorMessage: message, ...cause })), error);
  }
  if (created.type === 'pending') {
    if (structuredCreationOutput) {
      await printJsonEnvelope({
        ok: false,
        kind: 'session_create',
        error: {
          code: 'session_create_pending',
          ...(created.retryWithSameCreationKey ? { retryWithSameCreationKey: true } : {}),
          outcome: created.outcome,
          ...(created.operation ? { operation: created.operation } : {}),
          spawnAttemptId: effectiveSpawnAttemptId,
        },
      });
      return;
    }
    // The spawn attempt id is this creation's stable retry identity. A human
    // run must see it too, or the only safe retry is unavailable to them.
    throw Object.assign(
      new Error(
        `session_create_pending Retry with --spawn-attempt-id ${effectiveSpawnAttemptId} --resume-spawn-attempt.${created.operation
          ? ` Operation: ${JSON.stringify(created.operation)}.` : ''}`,
      ),
      { code: 'session_create_pending', spawnAttemptId: effectiveSpawnAttemptId,
        ...(created.operation ? { operation: created.operation } : {}) },
    );
  }

  const output = {
    created: created.disposition === 'created',
    session: { id: created.sessionId },
    initialInput: created.initialInput,
  };

  if (waitAfterCreation) {
    const input = created.initialInput;
    const timeoutSeconds = readSessionWaitTimeoutSecondsFlag(argv);
    const wait = input.status === 'notRequested'
      ? executeSessionWaitAction({ executor, sessionId: created.sessionId, timeoutSeconds })
      : waitForInitialTurn({
        credentials,
        serverId: created.executionTarget.serverId,
        sessionId: created.sessionId,
        input,
        timeoutSeconds,
        signal: deps.signal,
      });
    const waitResult = await wait.catch(error => ({ ok: false as const, ...normalizeCliActionThrownError(error).failure }));
    if (!waitResult.ok) {
      const failure = { ...projectCliActionFailure(waitResult), sessionId: created.sessionId };
      if (json) {
        await printJsonEnvelope({
          ok: false,
          kind: 'session_create',
          error: failure,
        });
        return;
      }
      const { message, ...failureMetadata } = failure;
      throw Object.assign(new Error(formatCliActionFailureText(message, waitResult, {
        suffix: `Session ${created.sessionId} was created.`,
      })), failureMetadata);
    }
    if (await tryHandleApprovalRequestCreated({
      envelopeKind: 'session_create',
      json,
      result: waitResult.data,
    })) {
      return;
    }
    if (json) {
      await printJsonEnvelope({ ok: true, kind: 'session_create', data: output });
      return;
    }
    if (input.status === 'notRequested') printSessionWaitSuccess();
    else console.log(chalk.green('✓'), 'initial turn completed');
    return;
  }
  if (followAfterCreation) {
    if (jsonl) {
      await printJsonEnvelope({ ok: true, kind: 'session_create', data: output });
    }
    const { cmdSessionHistory } = await import('./history');
    await cmdSessionHistory([
      'history',
      created.sessionId,
      '--follow',
      ...(jsonl ? ['--jsonl'] : []),
    ], {
      ...deps,
      initialFollowCursor: '0',
      ...(deps.signal ? { signal: deps.signal } : {}),
    });
    return;
  }

  if (json) {
    await printJsonEnvelope({ ok: true, kind: 'session_create', data: output });
    return;
  }

  console.log(chalk.green('✓'), 'session created');
  await writeJsonStdout(output, { pretty: true });
}
