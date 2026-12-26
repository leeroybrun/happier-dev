import { readSpokenActionOutcomeOwner } from '@/voice/context/spokenActionOutcome';
import { resolveVoiceToolResultHumanSummary } from '@/voice/context/resolveVoiceToolResultHumanSummary';
import { getVoiceContextFormatterPrefs } from '@/voice/context/voiceContextPrefs';
import { resolveVoiceSessionLabel } from '@/voice/context/resolveVoiceSessionLabel';
import type { VoiceHostTextPlayback } from '@happier-dev/plugin-sdk/voice/client';
import type { SpokenActionTurnOrigin } from '@/voice/tools/executeSpokenAction';
import { isVoiceActionApprovalPending, readLocalVoiceSpokenDecisionLedger } from '@/sync/ops/actions/voiceActionApprovalAuthority';
import type { SessionAddress } from '@/sync/domains/session/sessionAddress';
import {
  createVoiceToolHandlers,
  resolveVoiceToolEffectClass,
  type VoiceToolHandler,
} from '@/voice/tools/handlers';
import { admitVoiceVisualTurn, finishVoiceVisualTurn } from '@/voice/visual/voiceVisualTurn';
import { resolveToolSessionAddress, resolveToolSessionId } from '@/voice/tools/resolveToolSessionId';
import { resolveVoiceBindingBySessionId } from '@/voice/binding/resolveVoiceBindingBySessionId';
import { readAdmittedVoiceSessionExecutionTarget } from '@/voice/session/voiceSessionStore';
import {
  readVoiceAgentActionEffectId,
  type VoiceAgentAcceptedOutputV1,
  type VoiceAgentSendTurnOptions,
} from '@/voice/agent/types';
import {
  getRetainedLocalVoiceEffectOutcomes,
  type LocalVoiceAgentToolResultEntry,
  type RetainedLocalVoiceEffectOutcome,
} from '@/voice/tools/localVoiceEffectOutcomeCustody';
import { storage } from '@/sync/domains/state/storage';
import { readVoicePrivacySettings } from '@/sync/domains/settings/readVoicePrivacySettings';
import type { VoiceToolResultRedactionPrefs } from '@/voice/context/redactVoiceToolResult';
import { buildToolResultsFollowUpPrompt, projectVoiceToolResultsForFollowUp } from '@/voice/context/buildVoiceToolResultsFollowUp';
import type { VoiceCurrentUiToolPort } from '@/voice/tools/currentUiContextToolPort';
import { resolveVoiceToolExecutionFailure } from '@/voice/tools/voiceToolExecutionFailure';
import { executeVoiceToolSequence } from '@/voice/tools/executeVoiceToolSequence';

type VoiceToolAction = Readonly<{ t?: unknown; args?: unknown }>;

/**
 * Privacy controls that gate what tool-result detail is serialized back to the voice provider on
 * the follow-up turn. Sourced from the canonical voice privacy settings so the local agent honors
 * the same file-path, session-summary, permission-request, and device-inventory prefs as the
 * push-based context formatters. Redaction itself is owned by
 * `@/voice/context/redactVoiceToolResult` plus the canonical inventory action policy.
 */
export type VoiceToolResultPrivacyPrefs = VoiceToolResultRedactionPrefs;

function resolveVoiceToolResultPrivacyPrefs(): VoiceToolResultPrivacyPrefs {
  return readVoicePrivacySettings(storage.getState().settings);
}

type VoiceAgentSessionsLike = Readonly<{
  readVoiceAgentHandle?: (sessionId: string) => import('@/voice/agent/types').VoiceAgentHandle | undefined;
  commitUserTranscript?: (sessionId: string, userText: string, localId: string) => Promise<void>;
  sendTurn: (
    sessionId: string,
    userText: string,
    opts?: VoiceAgentSendTurnOptions,
  ) => Promise<{ assistantText: string; actions?: ReadonlyArray<unknown> }>;
}>;

export type { LocalVoiceAgentToolResultEntry } from '@/voice/tools/localVoiceEffectOutcomeCustody';

export type LocalVoiceAgentTurnDisposition = 'completed';

function createAbortError() {
  return Object.assign(new Error('turn_aborted'), { name: 'AbortError' });
}

function isAbortRequested(signal: AbortSignal | undefined): boolean {
  return signal?.aborted === true;
}

function throwIfAborted(signal: AbortSignal | undefined): void {
  if (isAbortRequested(signal)) throw createAbortError();
}

function parseToolResult(value: string): unknown {
  const trimmed = String(value ?? '').trim();
  if (!trimmed) return '';
  try {
    return JSON.parse(trimmed);
  } catch {
    return trimmed;
  }
}

function stableEffectValue(value: unknown): string {
  if (value === null) return 'null';
  if (value === undefined) return 'undefined';
  if (typeof value === 'string' || typeof value === 'boolean' || typeof value === 'number') {
    return JSON.stringify(value);
  }
  if (Array.isArray(value)) {
    return `[${value.map((entry) => stableEffectValue(entry)).join(',')}]`;
  }
  if (typeof value === 'object') {
    return `{${Object.keys(value as Record<string, unknown>)
      .sort()
      .map((key) => `${JSON.stringify(key)}:${stableEffectValue((value as Record<string, unknown>)[key])}`)
      .join(',')}}`;
  }
  return JSON.stringify(String(value));
}

function localEffectFingerprint(toolName: string, args: unknown): string {
  return `${JSON.stringify(toolName)}:${stableEffectValue(args)}`;
}

function createLocalToolErrorResult(
  toolName: string,
  args: unknown,
  errorCode: string,
): LocalVoiceAgentToolResultEntry {
  return {
    t: toolName,
    args,
    result: { ok: false, errorCode, errorMessage: errorCode },
  };
}

function readToolResultErrorCode(value: unknown): string | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  const record = value as Readonly<Record<string, unknown>>;
  if (record.ok !== false) return null;
  return typeof record.errorCode === 'string' ? record.errorCode : null;
}

function permitsNextEffect(value: unknown): boolean {
  return !(value && typeof value === 'object' && 'ok' in value && value.ok === false)
    && !isVoiceActionApprovalPending(value);
}

function redactCompletedLocalEffectOutcome(
  entry: LocalVoiceAgentToolResultEntry,
): LocalVoiceAgentToolResultEntry {
  return projectVoiceToolResultsForFollowUp(
    [entry],
    resolveVoiceToolResultPrivacyPrefs(),
  )[0] ?? createLocalToolErrorResult(entry.t, null, 'redaction_failed');
}

export async function runVoiceAgentTurnWithTools(params: Readonly<{
  sessionId: string;
  userText: string;
  context?: string;
  turnOrigin?: SpokenActionTurnOrigin;
  continuesPersonTurn?: boolean;
  speechTurnSeq?: number;
  durableLocalId: string;
  currentToolSessionId?: string | null;
  currentToolSessionAddress?: SessionAddress | null;
  currentUiContext?: VoiceCurrentUiToolPort;
  playHostText?: VoiceHostTextPlayback;
  voiceAgentSessions: VoiceAgentSessionsLike;
  signal?: AbortSignal;
  onOutputEvent?: (output: VoiceAgentAcceptedOutputV1) => void | Promise<void>;
  onPreparedInstructionsFor?: VoiceAgentSendTurnOptions['onPreparedInstructionsFor'];
  onUserTranscriptAccepted?: () => void | Promise<void>;
  onAssistantTurn?: (params: Readonly<{
    assistantText: string;
    actions: ReadonlyArray<unknown>;
    turnIndex: number;
  }>) => void | Promise<void>;
  onToolResults?: (params: Readonly<{
    toolResults: ReadonlyArray<LocalVoiceAgentToolResultEntry>;
    turnIndex: number;
  }>) => void | Promise<void>;
}>): Promise<
  Readonly<{
    disposition: LocalVoiceAgentTurnDisposition;
    assistantTurns: ReadonlyArray<string>;
    toolResultBatches: ReadonlyArray<ReadonlyArray<LocalVoiceAgentToolResultEntry>>;
    totalActions: number;
  }>
> {
  throwIfAborted(params.signal);

  // Global Voice has no coding Session target, but its admitted conversation
  // still owns an exact Home. Capture it before any provider/tool await so
  // Account Actions never depend on whichever Home the UI focuses later.
  const binding = resolveVoiceBindingBySessionId({ sessionId: params.sessionId });
  const serverId = params.currentToolSessionAddress?.serverId
    ?? binding?.conversationSessionAddress.serverId;
  const currentExecutionTarget = binding ? readAdmittedVoiceSessionExecutionTarget({ adapterId: binding.adapterId,
    controlSessionId: binding.controlSessionId, serverId }) : null;
  const decisionLedger = readLocalVoiceSpokenDecisionLedger(params.voiceAgentSessions)!;
  const resumedTurnSeq = params.continuesPersonTurn ? decisionLedger.currentPersonTurnSeq() || undefined : undefined;
  // A reply that goes on after a tap may look at what the person shared, but the host opened it: it is not the person's own yes.
  const effectiveTurnOrigin: SpokenActionTurnOrigin = params.turnOrigin ?? 'person';
  const personTurnSeq = resumedTurnSeq ?? (effectiveTurnOrigin === 'person' ? params.speechTurnSeq ?? decisionLedger.beginPersonTurn() : undefined);
  if (personTurnSeq !== undefined) {
    await admitVoiceVisualTurn(decisionLedger, personTurnSeq,
      params.voiceAgentSessions.readVoiceAgentHandle?.(params.sessionId)?.accountLifetime.scope ?? storage.getState().profileScope);
  }
  let tools: ReturnType<typeof createVoiceToolHandlers> | undefined;
  const getTools = () => tools ??= createVoiceToolHandlers({
    ...(params.voiceAgentSessions.readVoiceAgentHandle ? {
      readVoiceAgentHandle: () => params.voiceAgentSessions.readVoiceAgentHandle?.(params.sessionId),
    } : {}),
    decisionLedger,
    voiceSessionBinding: binding,
    currentSessionAddress: params.currentToolSessionAddress ?? null,
    resolveCurrentSessionAddress: () => resolveToolSessionAddress({
      binding: resolveVoiceBindingBySessionId({ sessionId: params.sessionId }),
      currentSessionId: params.currentToolSessionAddress?.sessionId ?? params.currentToolSessionId ?? null,
      currentServerId: params.currentToolSessionAddress?.serverId ?? null,
    }),
    currentServerId: serverId,
    currentExecutionTarget,
    resolveSessionId: async (explicitSessionId) =>
      await resolveToolSessionId({
        explicitSessionId,
        currentSessionId: params.currentToolSessionAddress?.sessionId ?? params.currentToolSessionId ?? null,
        currentServerId: params.currentToolSessionAddress?.serverId ?? null,
      }),
    ...(params.currentUiContext ? { currentUiContext: params.currentUiContext } : {}),
    ...(params.playHostText ? { playHostText: params.playHostText } : {}),
  });

  let userTranscriptAccepted = false;
  const noteUserTranscriptAccepted = async () => {
    if (userTranscriptAccepted) return;
    userTranscriptAccepted = true;
    await params.onUserTranscriptAccepted?.();
  };

  const retainedEffectOutcomes = getRetainedLocalVoiceEffectOutcomes(params.sessionId);
  const browserTurn = {};

  const runRetainedEffect = async (input: Readonly<{
    effectId: string;
    toolName: string;
    args: unknown;
    handler: VoiceToolHandler;
    turnOrigin: SpokenActionTurnOrigin;
  }>): Promise<Readonly<{
    result: LocalVoiceAgentToolResultEntry;
    permitsNextEffect: boolean;
    completedOrReused: boolean;
  }>> => {
    const fingerprint = localEffectFingerprint(input.toolName, input.args);
    const existing = retainedEffectOutcomes.get(input.effectId);
    if (existing) {
      if (existing.fingerprint !== fingerprint) {
        return {
          result: createLocalToolErrorResult(input.toolName, input.args, 'tool_call_identity_conflict'),
          permitsNextEffect: false,
          completedOrReused: false,
        };
      }
      return { ...await existing.outcome, completedOrReused: true };
    }

    const outcome: RetainedLocalVoiceEffectOutcome['outcome'] = (async () => {
      try {
        const parsedResult = parseToolResult(await input.handler(input.args, {
          ...(params.signal ? { signal: params.signal } : {}),
          effectId: input.effectId,
          turnOrigin: input.turnOrigin,
          personTurnSeq,
          browserTurn,
        }));
        const result = readToolResultErrorCode(parsedResult) === 'action_failed'
          ? createLocalToolErrorResult(input.toolName, input.args, 'outcome_unknown')
          : { t: input.toolName, args: input.args, result: parsedResult };
        return { result: redactCompletedLocalEffectOutcome(result), permitsNextEffect: permitsNextEffect(result.result) };
      } catch (error) {
        return { result: redactCompletedLocalEffectOutcome({ t: input.toolName, args: input.args,
          result: resolveVoiceToolExecutionFailure(error, true) }), permitsNextEffect: false };
      }
    })();
    retainedEffectOutcomes.set(input.effectId, { fingerprint, outcome });
    return { ...await outcome, completedOrReused: true };
  };

  const runActionsOnce = async (
    actions: ReadonlyArray<unknown>,
    turnOrigin: SpokenActionTurnOrigin,
  ): Promise<Readonly<{
    results: LocalVoiceAgentToolResultEntry[];
    interruptedAfterRetainedOutcome: boolean;
  }>> => {
    const calls = actions.flatMap(raw => {
      const action = raw as VoiceToolAction;
      const toolName = typeof action?.t === 'string' ? action.t.trim() : '';
      return toolName ? [{ toolName, args: action.args ?? null, effectId: readVoiceAgentActionEffectId(raw) }] : [];
    });
    let interruptedAfterRetainedOutcome = false;
    const results = await executeVoiceToolSequence<typeof calls[number], LocalVoiceAgentToolResultEntry>(
      calls, ({ toolName, args, effectId }) => {
        const handler = (getTools() as Record<string, VoiceToolHandler>)[toolName];
        if (typeof handler !== 'function') return { refusal: createLocalToolErrorResult(toolName, args, 'tool_not_supported') };
        const readOnly = resolveVoiceToolEffectClass(toolName, args) === 'read_only';
        if (!readOnly && !effectId) return { refusal: createLocalToolErrorResult(toolName, args, 'tool_call_identity_required') };
        return {
          readOnly,
          async run() {
            if (!readOnly && effectId) {
              const retained = await runRetainedEffect({ effectId, toolName, args, handler, turnOrigin });
              interruptedAfterRetainedOutcome = retained.completedOrReused && isAbortRequested(params.signal);
              return retained;
            }
            try {
              const value = await handler(args, {
                ...(params.signal ? { signal: params.signal } : {}),
                ...(effectId ? { effectId } : {}),
                turnOrigin, personTurnSeq, browserTurn,
              });
              const result = parseToolResult(value);
              return { result: { t: toolName, args, result }, permitsNextEffect: permitsNextEffect(result) };
            } catch (error) {
              return { result: { t: toolName, args, result: resolveVoiceToolExecutionFailure(error, false) },
                permitsNextEffect: false };
            }
          },
        };
      }, params.signal, call => createLocalToolErrorResult(call.toolName, call.args, 'tool_cancelled'),
    );
    if (!interruptedAfterRetainedOutcome) throwIfAborted(params.signal);
    return { results, interruptedAfterRetainedOutcome };
  };

  const assistantTurns: string[] = [];
  const toolResultBatches: Array<ReadonlyArray<LocalVoiceAgentToolResultEntry>> = [];
  let totalActions = 0;
  let nextPrompt = params.userText;
  let spokenActionOutcome: string | null = null;
  let ownerPresentsOutcome = false;

  try {
    for (let turnIndex = 0; ; turnIndex += 1) {
      throwIfAborted(params.signal);

      const response = await params.voiceAgentSessions.sendTurn(
        params.sessionId,
        nextPrompt,
        {
          turnOrigin: effectiveTurnOrigin,
          ...(personTurnSeq !== undefined ? { personTurnSeq } : {}),
          ...(params.playHostText ? { playHostText: params.playHostText } : {}),
          ...(turnIndex === 0 && effectiveTurnOrigin === 'person' ? { includeSharedPicture: true } : {}),
          ...(turnIndex === 0 && params.context ? { context: params.context } : {}),
          onOutputEvent: async output => {
            if (output.effects.some(effect => effect.kind === 'execute_side_effect'
              && readSpokenActionOutcomeOwner(effect.action.t, effect.action.args))) ownerPresentsOutcome = true;
            // Action-bearing prose precedes execution; follow-up prose can contradict
            // a refusal. Neither can replace this mutation owner's settlement.
            await params.onOutputEvent?.(ownerPresentsOutcome ? { ...output,
              effects: output.effects.filter(effect => effect.kind !== 'speak' && effect.kind !== 'persist_final'),
            } : output);
          },
          ...(params.onPreparedInstructionsFor ? { onPreparedInstructionsFor: params.onPreparedInstructionsFor } : {}),
          ...(params.signal ? { signal: params.signal } : {}),
          ...(turnIndex === 0
            ? { onUserTranscriptAccepted: noteUserTranscriptAccepted }
            : {}),
          userTranscript: turnIndex === 0
            // Pending already owns this durable input. A second native write
            // under the same localId has different metadata/sidechain and makes
            // Pending's exact-envelope settlement conflict. Keep the id for
            // provider correlation; the acceptance callback settles the sole row.
            ? { mode: 'suppress' as const, localId: params.durableLocalId }
            : { mode: 'suppress' as const },
        },
      );

      throwIfAborted(params.signal);

      const actions = Array.isArray(response.actions) ? response.actions : [];
      totalActions += actions.length;
      if (actions.length === 0) {
        // Action-bearing text precedes execution and cannot confirm an outcome.
        // Only the follow-up informed by the real result is a spoken answer.
        const assistantText = spokenActionOutcome ?? String(response.assistantText ?? '').trim();
        assistantTurns.push(assistantText);
        await params.onAssistantTurn?.({ assistantText, actions, turnIndex });
        return {
          disposition: 'completed',
          assistantTurns,
          toolResultBatches,
          totalActions,
        };
      }

      // Tool-result rounds continue the initiating turn, including its approval authority.
      const actionRun = await runActionsOnce(actions, effectiveTurnOrigin);
      const toolResults = actionRun.results;
      toolResultBatches.push(toolResults);
      const summaryPrefs = resolveVoiceToolResultPrivacyPrefs();
      const outcomes = projectVoiceToolResultsForFollowUp(toolResults, summaryPrefs).map(entry => resolveVoiceToolResultHumanSummary({
        toolName: entry.t, toolInput: entry.args, toolResult: entry.result,
        shareFilePaths: summaryPrefs.shareFilePaths, shareSessionSummary: summaryPrefs.shareSessionSummary,
        outcomeOnly: true,
        resolveSentToLabel: input => {
          const sessionId = input?.sessionId ?? params.currentToolSessionAddress?.sessionId;
          const serverId = input?.serverId ?? params.currentToolSessionAddress?.serverId;
          if (typeof sessionId !== 'string' || typeof serverId !== 'string') return null;
          const target = { serverId, sessionId };
          const prefs = getVoiceContextFormatterPrefs({ settings: storage.getState().settings,
            sessionId, sessionAddress: target });
          return resolveVoiceSessionLabel(target, prefs, { fallbackLabel: 'the session' });
        },
      })).filter(outcome => outcome !== null);
      if (outcomes.length > 0) {
        ownerPresentsOutcome = true;
        spokenActionOutcome = [spokenActionOutcome, ...outcomes.filter(outcome => typeof outcome === 'string')]
          .filter(Boolean).join(' ');
      }
      await params.onToolResults?.({
        toolResults,
        turnIndex,
      });

      if (actionRun.interruptedAfterRetainedOutcome || outcomes.some(outcome =>
        typeof outcome !== 'string' && outcome.kind === 'delegated_reply')) {
        return {
          disposition: 'completed',
          assistantTurns,
          toolResultBatches,
          totalActions,
        };
      }

      if (toolResults.length === 0) {
        return {
          disposition: 'completed',
          assistantTurns,
          toolResultBatches,
          totalActions,
        };
      }

      nextPrompt = buildToolResultsFollowUpPrompt(toolResults, resolveVoiceToolResultPrivacyPrefs());
    }
  } finally {
    if (personTurnSeq !== undefined) finishVoiceVisualTurn(decisionLedger, personTurnSeq);
  }

}
