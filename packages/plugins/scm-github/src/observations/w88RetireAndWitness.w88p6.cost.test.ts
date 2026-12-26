import { describe, expect, it, vi } from 'vitest';
import { createInMemoryAccountCollection } from '@happier-dev/plugin-sdk/collections';
import { createGithubAutomationEventCheckpointedPullObserver } from './githubAutomationEventObserver.js';
import {
  createGithubAutomationEventCheckpointRowId,
  createGithubAutomationEventCheckpointRowV1,
  GITHUB_AUTOMATION_EVENT_CHECKPOINT_COLLECTION,
  GITHUB_AUTOMATION_EVENT_CHECKPOINT_INDEX_ID,
} from './githubAutomationEventCheckpoint.js';
import { GITHUB_AUTOMATION_EVENT_LOCAL_IDS } from '../githubAutomationEvents.js';
import { withGithubReadCadence } from './githubChannelPollCadence.js';
import { GITHUB_PLUGIN_ID } from './githubProviderContracts.js';
import { readGithubChecksConditionBatch } from '../triage/checksCondition.js';
import {
  createStubGithubTransport,
  type StubHttpResponse,
  createTestGithubApiClient,
} from '../triage/testkit/githubTriage.test-support.js';

const delay = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

describe('SCM-GitHub checkpoint retirement batch & witness pagination cost contract (W88-P6 W9)', () => {
  it.each([false, true])('retires checkpoints in one batch per attempt (concurrent revision: %s)', async (concurrentRevision) => {
    const { collection: raw } = createInMemoryAccountCollection({
      definition: GITHUB_AUTOMATION_EVENT_CHECKPOINT_COLLECTION,
      pluginId: GITHUB_PLUGIN_ID,
    });
    const localId = Object.values(GITHUB_AUTOMATION_EVENT_LOCAL_IDS)[0]!;
    for (let i = 0; i < 6; i += 1) {
      const eventRef = { pluginId: GITHUB_PLUGIN_ID, localId };
      const checkpointRowId = createGithubAutomationEventCheckpointRowId({
        automationId: `auto-${i}`,
        triggerId: `trig-${i}`,
        eventRef,
        sourceSelectorId: `sel-${i}`,
      });
      await raw.put(createGithubAutomationEventCheckpointRowV1({
        checkpointRowId,
        automationId: `auto-${i}`,
        triggerId: `trig-${i}`,
        eventRef,
        sourceSelectorId: `sel-${i}`,
        sourceInstanceId: `github:repository:${100 + i}`,
        sourceContractVersion: 1,
        cursor: null,
        lastContiguousOccurrenceId: null,
        baseline: { kind: 'currentHead', establishedAt: 1000 },
        lastEvaluatedTriggerRevision: 1,
        continuity: null,
      }), { expectedRevision: 'absent' });
    }

    const deleteSpy = vi.spyOn(raw, 'delete');
    const batchSpy = vi.spyOn(raw, 'batch');

    let changeRevision = concurrentRevision;
    const catalogStates: unknown[] = [];
    const remaining = () => raw.query({ index: GITHUB_AUTOMATION_EVENT_CHECKPOINT_INDEX_ID.byAutomationEventSource, order: 'asc', limit: 20 });
    const observer = createGithubAutomationEventCheckpointedPullObserver({ now: () => 2_000 });
    const actions = {
      execute: vi.fn(async (actionId: string, input: Record<string, unknown>) => {
        if (actionId === 'automation.event.source.status.report') {
          if (input.kind === 'catalogReconciliation') catalogStates.push(input.state);
          return {};
        }
        if (actionId === 'automation.event.sources.list') {
          if (input.checkpointRetirementCandidates !== undefined) {
            if (changeRevision) {
              changeRevision = false;
              const checkpoint = (await remaining()).rows[0]!;
              await raw.put(checkpoint.value, { expectedRevision: checkpoint.revision });
            }
            return {
              kind: 'unchanged',
              revision: '7',
              checkpointRetirements: input.checkpointRetirementCandidates,
            };
          }
          return { kind: 'page', revision: '7', nextCursor: null, definitions: [] };
        }
        throw new Error(`unexpected action ${actionId}`);
      }),
    };

    const context = {
      plugin: { id: GITHUB_PLUGIN_ID, version: '0.0.0' }, surface: 'background', materialization: { machineId: 'm1', materializationId: 'mat-1', pluginId: GITHUB_PLUGIN_ID },
      signal: new AbortController().signal,
      logger: { debug: vi.fn(), info: vi.fn(), warn: vi.fn(), error: vi.fn() },
      services: {
        actions,
        storage: {
          account: {
            collection: () => raw,
          },
        },
        events: {
          host: {
            subscribe: () => ({ dispose: () => {} }),
          },
        },
      },
    };

    await observer.runCycle(context as never);

    expect(batchSpy).toHaveBeenCalledTimes(1);
    expect(deleteSpy).toHaveBeenCalledTimes(0);
    if (concurrentRevision) {
      expect((await remaining()).rows).toHaveLength(6);
      expect(catalogStates).not.toContain('current');
      await observer.runCycle(context as never);
      expect(batchSpy).toHaveBeenCalledTimes(2);
      expect(deleteSpy).toHaveBeenCalledTimes(0);
    }
    expect((await remaining()).rows).toHaveLength(0);
    expect(catalogStates).toContain('current');
  });

  it('paginates check-runs and commit-status conditional witness follow-up pages concurrently', async () => {
    let inFlightFollowUp = 0;
    let maxInFlightFollowUp = 0;
    const sha = 'a'.repeat(40);

    const transport = createStubGithubTransport({
      respond: async (req): Promise<StubHttpResponse> => {
        const url = req.url;
        if (url.endsWith('/graphql')) {
          return {
            status: 200,
            body: {
              data: {
                repo0: {
                  databaseId: 4210,
                  pr0: {
                    headRefOid: sha,
                    commits: {
                      nodes: [{
                        commit: {
                          oid: sha,
                          statusCheckRollup: {
                            contexts: {
                              pageInfo: { hasNextPage: false, endCursor: null },
                              nodes: [],
                            },
                          },
                        },
                      }],
                    },
                  },
                },
              },
            },
          };
        }
        if (url.includes('/pulls/7')) {
          return { status: 200, headers: { etag: '"pr-e1"' }, body: {} };
        }
        if (url.includes('/check-runs') && !url.includes('page=2')) {
          return {
            status: 200,
            headers: { etag: '"cr-p1"', link: `<${url}&page=2>; rel="next"` },
            body: { total_count: 0, check_runs: [] },
          };
        }
        if (url.includes('/status') && !url.includes('page=2')) {
          return {
            status: 200,
            headers: { etag: '"st-p1"', link: `<${url}&page=2>; rel="next"` },
            body: { statuses: [] },
          };
        }
        if (url.includes('page=2')) {
          inFlightFollowUp += 1;
          maxInFlightFollowUp = Math.max(maxInFlightFollowUp, inFlightFollowUp);
          await delay(25);
          inFlightFollowUp -= 1;
          return {
            status: 200,
            headers: { etag: url.includes('/check-runs') ? '"cr-p2"' : '"st-p2"' },
            body: {},
          };
        }
        return { status: 200, headers: { etag: '"repo-e1"' }, body: {} };
      },
    });

    const baseClient = await createTestGithubApiClient(transport);
    const reads = await withGithubReadCadence(baseClient, 1_000, 'channelPoll', async (client) => {
      return await readGithubChecksConditionBatch(
        [{
          route: { owner: 'acme', name: 'app' },
          pullRequestNumber: 7,
          headSha: sha,
          includeStatus: true,
        }],
        { client, now: () => 1_000, signal: transport.context.signal },
      );
    });

    expect(reads).toHaveLength(1);
    expect(maxInFlightFollowUp).toBeGreaterThanOrEqual(2);
  });
});
