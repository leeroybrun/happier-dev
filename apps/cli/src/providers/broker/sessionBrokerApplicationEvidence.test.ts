import { describe, expect, it, onTestFinished, vi } from 'vitest';
import { createSessionBrokerApplicationEvidence } from './sessionBrokerApplicationEvidence';
import { logger } from '@/ui/logger';
import { providerBrokerApplicationFailureHeaders } from './providerBrokerApplicationFailure';
import { createSessionBrokerHttpObserver } from './sessionBrokerHttpObservation';
import { evaluateTeamCredentialRequestPolicyV1 } from './requestPolicyV1';
import { classifyPrimarySessionRuntimeIssue } from '@/agent/runtime/session/errors/classifyPrimarySessionRuntimeIssue';
import { projectRuntimeIssueForServer } from '@/api/session/client/transport/mutations/projectRuntimeIssueForServer';

describe('Session broker application evidence', () => {
  it.each([
    ['/v1/responses', { model: 'model', reasoning: { max_tokens: 1024 } }, 'request_constraint_unsupported'],
    ['/v1/messages', { model: 'model', max_tokens: 32_000, output_config: { effort: 'high' } },
      'reasoning_effort_not_allowed'],
  ])('publishes the request policy refusal for %s with the same reason', async (pathAndQuery, body, reasonCode) => {
    const decision = evaluateTeamCredentialRequestPolicyV1({
      policy: { allowedProtocolKinds: null, allowedModelIds: null,
        reasoningEffort: { allowedValues: ['low'], defaultValue: 'low' } },
      request: { method: 'POST', pathAndQuery, body: new TextEncoder().encode(JSON.stringify(body)) },
    });
    if (decision.ok) throw new Error('expected a policy refusal');
    const evidence = createSessionBrokerApplicationEvidence({ sessionId: 'session-1', pid: 123, processStartTimeMs: 456,
      readActiveTurnId: () => 'turn-1', isCurrent: () => true });
    const observe = createSessionBrokerHttpObserver({ resourceId: 'shared', sessionId: 'session-1', beginRequest: evidence.beginRequest });
    await observe({ kind: 'request', connectionId: 'connection', requestId: 'request' });
    await observe({ kind: 'response', connectionId: 'connection', requestId: 'request', status: 403,
      headers: providerBrokerApplicationFailureHeaders(decision) });
    const { denial } = await evidence.readFailureEvidence('turn-1');
    const issue = classifyPrimarySessionRuntimeIssue({
      agentTurnId: 'turn-1', cause: 'session_error', error: new Error('Agent request failed'), teamCredentialDenial: denial,
    });
    expect(projectRuntimeIssueForServer(issue)).toMatchObject({
      source: 'team_credential', code: 'team_credential',
      teamCredential: { resourceId: 'shared', reasonCode },
    });
  });

  it('keeps for the running turn that the shared connection was turned off', async () => {
    const evidence = createSessionBrokerApplicationEvidence({ sessionId: 'session-1', pid: 123, processStartTimeMs: 456,
      readActiveTurnId: () => 'turn-1', isCurrent: () => true });
    const observe = createSessionBrokerHttpObserver({ resourceId: 'shared', sessionId: 'session-1', beginRequest: evidence.beginRequest });
    await observe({ kind: 'request', connectionId: 'connection', requestId: 'request' });
    await observe({ kind: 'response', connectionId: 'connection', requestId: 'request', status: 403,
      headers: providerBrokerApplicationFailureHeaders({ ok: false, reasonCode: 'shared_connection_off' }) });
    await expect(evidence.readFailureEvidence('turn-1')).resolves.toEqual({
      denial: { v: 1, resourceId: 'shared', reasonCode: 'shared_connection_off' } });
  });

  it.each([false, true])('keeps delayed request outcomes on their captured turn and retires them with the host (logging failed=%s)', async loggingFailed => {
    let turnId: string | null = null;
    let current = true;
    let turnReads = 0;
    let generationReads = 0;
    const log = vi.spyOn(logger, 'infoFile').mockImplementation(() => { if (loggingFailed) throw new Error('File logging unavailable'); });
    onTestFinished(() => log.mockRestore());
    const evidence = createSessionBrokerApplicationEvidence({ sessionId: 'session-1', pid: 123, processStartTimeMs: 456,
      readActiveTurnId: () => { turnReads++; return turnId; }, isCurrent: () => { generationReads++; return current; } });
    const denial = { v: 1, resourceId: 'selected-resource', reasonCode: 'broker_unavailable' } as const;
    evidence.beginRequest()?.(denial); // Startup discovery has no turn.
    expect([turnReads, generationReads]).toEqual([1, 0]);
    turnId = 'first';
    const oldRequest = evidence.beginRequest();
    oldRequest?.(denial);
    await expect(evidence.readFailureEvidence('first')).resolves.toEqual({ denial });
    turnId = 'second';
    const newRequest = evidence.beginRequest();
    newRequest?.(denial);
    oldRequest?.(null); // Late old success must not erase the second turn's denial.
    oldRequest?.(denial); // Nor attribute an old refusal to its successor.
    await expect(evidence.readFailureEvidence('first')).resolves.toEqual({ denial: null });
    await expect(evidence.readFailureEvidence('second')).resolves.toEqual({ denial });
    newRequest?.(null);
    await expect(evidence.readFailureEvidence('second')).resolves.toEqual({ denial: null });
    newRequest?.(denial);
    current = false;
    evidence.beginRequest()?.(denial);
    await expect(evidence.readFailureEvidence('second')).resolves.toEqual({ denial: null });
    // Diagnostics reuse admission/outcome snapshots, including on refused reads.
    expect([turnReads, generationReads]).toEqual([10, 14]);
    const records = log.mock.calls.filter(([message, data]) => message === '[provider-broker-application]'
      && data && typeof data === 'object' && 'stage' in data && data.stage === 'evidence_capture')
      .map(([, record]) => record);
    const context = { stage: 'evidence_capture', sessionId: 'session-1', pid: 123, processStartTimeMs: 456 };
    expect(records).toEqual([
      { ...context, turnId: null, outcome: 'skipped', reason: 'no_admitted_turn' },
      { ...context, turnId: 'first', outcome: 'captured' },
      { ...context, turnId: 'second', outcome: 'captured' },
      { ...context, turnId: 'first', outcome: 'skipped', reason: 'turn_mismatch' },
      { ...context, turnId: 'second', outcome: 'captured' },
      { ...context, turnId: 'second', outcome: 'skipped', reason: 'pid_mismatch' },
    ]);
    expect(log.mock.calls.filter(([message, data]) => message === '[provider-broker-application]'
      && data && typeof data === 'object' && 'stage' in data && data.stage === 'evidence_read').map(([, data]) => data)).toEqual([
      { ...context, stage: 'evidence_read', turnId: 'first', outcome: 'hit' },
      { ...context, stage: 'evidence_read', turnId: 'first', outcome: 'miss', reason: 'turn_mismatch' },
      { ...context, stage: 'evidence_read', turnId: 'second', outcome: 'hit' },
      { ...context, stage: 'evidence_read', turnId: 'second', outcome: 'miss', reason: 'no_evidence' },
      { ...context, stage: 'evidence_read', turnId: 'second', outcome: 'miss', reason: 'pid_mismatch' },
    ]);
  });
});
