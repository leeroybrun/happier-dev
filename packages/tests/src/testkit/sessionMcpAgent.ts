import { randomUUID } from 'node:crypto';
import { CallToolResultSchema } from '@modelcontextprotocol/core';
import type { ActionId } from '@happier-dev/protocol/actions/actionIds';
import { ActionApprovalRequestCreatedResultSchema, ActionOperationAcceptedResultSchema, type ActionExecuteResult } from '@happier-dev/protocol/actions/actionExecutionResult';
import { ACTION_OPERATION_GET_ACTION_ID_V1 } from '@happier-dev/protocol/actions/operations/actionIdsV1';
import { ActionOperationGetV1ResponseSchema, readActionOperationTerminalResultV1 } from '@happier-dev/protocol/actions/operations/v1';
import { SessionMessageSendResultV1Schema } from '@happier-dev/protocol/sessions/messages/sessionInputAdmission';
import { daemonControlPostJson } from './daemon/controlServerClient';
import type { DaemonState } from './daemon/daemon';
import {
  createIsolatedFakeClaudeControlShim,
  readFakeClaudeSessionMcpToolOutcome,
} from './fakeClaude';
import { parseMcpActionExecuteResult } from './externalMcp';
import { waitFor } from './timing';

type ReviewedApprovalOptions = Omit<Parameters<typeof import('../../../../apps/cli/src/session/actions/approvals/deferredResult')['consumeDeferredCliApprovalResult']>[1], 'onApprovalRequested'>;

/**
 * Collect a reviewed Action's result once the App that decided it has closed. The result is recorded while that App
 * still closes, and this process holds one App at a time: a second one opened then never answers.
 */
export async function collectReviewedApproval(result: ActionExecuteResult, options: ReviewedApprovalOptions & Readonly<{
  decide: (artifactId: string, signal: AbortSignal) => Promise<ActionExecuteResult>;
}>): Promise<ActionExecuteResult> {
  const { consumeDeferredCliApprovalResult } = await import('../../../../apps/cli/src/session/actions/approvals/deferredResult');
  const { decide, ...collect } = options;
  let deciding: Promise<ActionExecuteResult> | undefined;
  try {
    return await consumeDeferredCliApprovalResult(result, { ...collect,
      onApprovalRequested: (artifactId, signal) => deciding = decide(artifactId, signal) });
  } finally { await deciding?.catch(() => undefined); }
}

/** Collect the result of a Session's own reviewed Action without re-invoking it as the person. */
export async function settleReviewedSessionMcpAction(result: ActionExecuteResult, params: Readonly<{
  serverId: string;
  serverHttpBaseUrl: string;
  token: string;
  execute: (actionId: ActionId, input: unknown) => Promise<ActionExecuteResult>;
  decide: (artifactId: string) => Promise<ActionExecuteResult>;
}>): Promise<ActionExecuteResult> {
  if (!result.ok) return result;
  const pending = ActionApprovalRequestCreatedResultSchema.safeParse(result.result);
  if (pending.success) {
    result = await collectReviewedApproval(result, params);
    if (!result.ok) return result;
  }
  const accepted = ActionOperationAcceptedResultSchema.safeParse(result.result);
  if (!accepted.success) return result;
  const observed = await params.execute(ACTION_OPERATION_GET_ACTION_ID_V1, {
    serverId: params.serverId, machineId: accepted.data.machineId, operationId: accepted.data.operationId, waitForTerminal: true,
  });
  if (!observed.ok) return observed;
  const receipt = ActionOperationGetV1ResponseSchema.parse(observed.result);
  const terminal = receipt.kind === 'found' && readActionOperationTerminalResultV1(receipt.operation);
  if (!terminal) throw new Error('The reviewed Session Action operation did not settle');
  return terminal;
}

/** The live Session relay supplies the Agent caller and its admitted authority. */
export async function startSessionMcpAgent(params: Readonly<{
  testDir: string;
  directory: string;
  daemonState: Pick<DaemonState, 'httpPort' | 'controlToken'>;
  executeAsPerson: (actionId: ActionId, input: unknown) => Promise<ActionExecuteResult>;
  repair?: Readonly<{ prompt: string; path: string; replacements: ReadonlyArray<Readonly<{ from: string; to: string }>> }>;
}>) {
  const vendor = await createIsolatedFakeClaudeControlShim({
    testDir: params.testDir, invocationId: randomUUID(), scenario: 'session-mcp-tool',
    captureEnvironmentKeys: [], logFullStdin: false,
  });
  const spawned = await daemonControlPostJson<{ success: boolean; sessionId?: string; error?: string; errorCode?: string }>({
    port: params.daemonState.httpPort, controlToken: params.daemonState.controlToken,
    path: '/spawn-session', body: {
      directory: params.directory, backendTarget: { kind: 'builtInAgent', agentId: 'claude' },
      terminal: { mode: 'plain' },
      environmentVariables: {
        HAPPIER_CLAUDE_PATH: vendor.executablePath,
        ...(params.repair && { HAPPIER_E2E_FAKE_CLAUDE_REPAIR: JSON.stringify(params.repair) }),
      },
    },
  });
  const sessionId = spawned.data.sessionId;
  if (spawned.status !== 200 || !spawned.data.success || !sessionId) {
    throw new Error(`Agent Session failed to start (HTTP ${spawned.status}): ${spawned.data.errorCode ?? ''} ${spawned.data.error ?? ''}`);
  }
  return bindSessionMcpAgent({ sessionId, executeAsPerson: params.executeAsPerson, logPath: vendor.logPath });
}

function readToolOutcome(outcome: NonNullable<Awaited<ReturnType<typeof readFakeClaudeSessionMcpToolOutcome>>>) {
  if (outcome.failure) throw new Error(`Agent MCP failed (${JSON.stringify(outcome.failure)})`);
  return parseMcpActionExecuteResult(CallToolResultSchema.parse(outcome.result));
}

/** Drive the vendor test boundary of an already-enrolled Session. */
export async function bindSessionMcpAgent(params: Readonly<{
  sessionId: string;
  executeAsPerson: (actionId: ActionId, input: unknown) => Promise<ActionExecuteResult>;
  logPath: string;
  alreadyWarmed?: true;
}>) {
  const { sessionId } = params;
  // A completed ordinary turn lets the native runtime confirm its applied
  // model before a tool spends that Session's Agent-start authority.
  if (!params.alreadyWarmed) {
    const warmed = await params.executeAsPerson('session.message.send', {
      sessionId, message: 'Confirm this Session is ready.', reply: 'wait',
    });
    if (!warmed.ok) {
      await params.executeAsPerson('session.stop', { sessionId });
      throw new Error(`Agent warm-up turn refused (${warmed.errorCode})`);
    }
  }
  return {
    sessionId,
    stop: () => params.executeAsPerson('session.stop', { sessionId }),
    /** `deliver` sends the command as someone's own message, for example from a contributor's App. */
    async execute(actionId: string, input: unknown, deliver?: (message: string) => Promise<void>) {
      const commandId = randomUUID();
      const message = JSON.stringify({ id: commandId, name: 'action_execute', arguments: { actionId, input } });
      if (deliver) {
        await deliver(message);
        let delivered: Awaited<ReturnType<typeof readFakeClaudeSessionMcpToolOutcome>>;
        await waitFor(async () => (delivered = await readFakeClaudeSessionMcpToolOutcome(params.logPath, commandId)) !== undefined,
          { context: 'the delivered message makes the agent finish its tool call', timeoutMs: 120_000, intervalMs: 500 });
        return readToolOutcome(delivered!);
      }
      const sent = await params.executeAsPerson('session.message.send', {
        sessionId, localId: commandId, message, reply: 'wait',
      });
      if (!sent.ok) throw new Error(`Agent turn refused (${sent.errorCode})`);
      const turn = SessionMessageSendResultV1Schema.safeParse(sent.result).data;
      if (turn?.status !== 'replied' || turn.localId !== commandId) {
        const cause = turn && 'code' in turn ? `: ${turn.code}` : '';
        throw new Error(`Agent tool turn did not settle (${turn?.status ?? 'invalid_result'}${cause})`);
      }
      // The fake vendor publishes this command's outcome before completing the turn.
      const outcome = await readFakeClaudeSessionMcpToolOutcome(params.logPath, commandId);
      if (!outcome) throw new Error(`Agent tool turn completed without a tool outcome (${turn.outcome.kind})`);
      return readToolOutcome(outcome);
    },
  };
}
