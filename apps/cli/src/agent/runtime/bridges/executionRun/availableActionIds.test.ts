import { describe, expect, it } from 'vitest';

import { PluginExecutionRunProfileContributionV2Schema } from '@happier-dev/protocol';
import { REVIEW_COMMENT_CREATE_ACTION_ID_V1 } from '@happier-dev/protocol/actions/actionIds';

import { createCodeRabbitAgentOutput } from '../../../../../../../packages/plugins/review-coderabbit/src/agent/reviews/agentOutput';
import { createCodeRabbitReviewExecutionProfile } from '../../../../../../../packages/plugins/review-coderabbit/src/agent/reviews/profile';
import { buildExecutionRunProfileCatalog } from '@/agent/executionRuns/profiles/intentRegistry';

import { getExecutionRunAvailableActionIds } from './availableActionIds';
import type { ExecutionRunState } from './executionRunTypes';

describe('getExecutionRunAvailableActionIds', () => {
  it('does not offer a second comment Action for a finding produced by the bundled CodeRabbit profile', () => {
    const sourceCustody = { kind: 'managed', immutableGenerationId: 'immutable-coderabbit', installSource: 'archive' } as const;
    const pluginId = 'happier.review.coderabbit';
    const catalog = buildExecutionRunProfileCatalog([{
      pluginId, sourceCustody, definition: PluginExecutionRunProfileContributionV2Schema.parse(createCodeRabbitReviewExecutionProfile()),
    }]);
    const chunks: string[] = [];
    const output = createCodeRabbitAgentOutput(chunk => chunks.push(chunk));
    output.write(new TextEncoder().encode([
      { type: 'finding', severity: 'major', fileName: 'src/a.ts', startLine: 3, title: 'Handle failure', comment: 'Report the error.' },
      { type: 'complete', status: 'review_completed', findings: 1 },
    ].map(event => JSON.stringify(event)).join('\n')));
    expect(output.finish(0).hasReviewResult).toBe(true);
    const review = JSON.parse(chunks.join(''));
    expect(review.findings).toHaveLength(1);
    expect(review.proposedComments).toHaveLength(1);
    const run: ExecutionRunState = {
      runId: 'run_1', callId: 'call_1', sidechainId: 'call_1', sessionId: 'session_1', depth: 0,
      intent: 'review', profileId: `${pluginId}/review`, profileSourceCustody: sourceCustody,
      backendTarget: { kind: 'builtInAgent', agentId: 'coderabbit' }, backendId: 'coderabbit',
      instructions: 'Review', permissionMode: 'read_only', retentionPolicy: 'ephemeral',
      runClass: 'bounded', ioMode: 'streaming', startedAtMs: 1, status: 'succeeded',
      structuredMeta: { kind: 'review_findings.v2', payload: {
        ...review, runRef: { runId: 'run_1', callId: 'call_1', backendId: 'coderabbit' },
      } },
    };
    expect(getExecutionRunAvailableActionIds(run, null, catalog)).not.toContain(REVIEW_COMMENT_CREATE_ACTION_ID_V1);
  });
  it('uses contributed execution-run profiles through the profile-id catalog lookup', () => {
    const catalog = buildExecutionRunProfileCatalog([
      {
        id: 'acme-review-profile',
        title: 'Acme review',
        promptAsset: 'review-prompt',
        intent: 'review',
        compatibleAgents: ['claude'],
        defaults: { retention: 'ephemeral', runClass: 'bounded', io: 'streaming' },
        actions: [{ kind: 'contributionAction', action: 'acme-review-promote' }],
      },
    ]);
    const run: ExecutionRunState & Readonly<{ profileId: string }> = {
      runId: 'run_1',
      callId: 'call_1',
      sidechainId: 'sidechain_1',
      sessionId: 'session_1',
      depth: 0,
      intent: 'review',
      profileId: 'acme-review-profile',
      backendTarget: { kind: 'builtInAgent', agentId: 'claude' },
      backendId: 'claude',
      instructions: 'Review this change',
      permissionMode: 'default',
      retentionPolicy: 'ephemeral',
      runClass: 'bounded',
      ioMode: 'request_response',
      structuredMeta: { kind: 'review_findings.v2', payload: {} },
      status: 'running',
      startedAtMs: 1,
    };

    expect(getExecutionRunAvailableActionIds(run, null, catalog)).toContain('acme-review-promote');
  });

  it.each([
    ['was updated since', [{ kind: 'managed', immutableGenerationId: 'newer', installSource: 'archive' } as const]],
    ['was removed', []],
  ])('keeps a finished Run readable when its review tool %s', (_case, installed) => {
    const pluginId = 'happier.review.coderabbit';
    const catalog = buildExecutionRunProfileCatalog(installed.map(sourceCustody => ({
      pluginId, sourceCustody, definition: PluginExecutionRunProfileContributionV2Schema.parse(createCodeRabbitReviewExecutionProfile()),
    })));
    const run: ExecutionRunState = {
      runId: 'run_1', callId: 'call_1', sidechainId: 'call_1', sessionId: 'session_1', depth: 0,
      intent: 'review', profileId: `${pluginId}/review`,
      profileSourceCustody: { kind: 'managed', immutableGenerationId: 'older', installSource: 'archive' },
      backendTarget: { kind: 'builtInAgent', agentId: 'coderabbit' }, backendId: 'coderabbit',
      instructions: 'Review', permissionMode: 'read_only', retentionPolicy: 'ephemeral',
      runClass: 'bounded', ioMode: 'streaming', startedAtMs: 1, status: 'succeeded',
    };
    expect(getExecutionRunAvailableActionIds(run, null, catalog)).toEqual(['approval_profile.set']);
  });
});
