import axios from 'axios';
import { expect, it, vi } from 'vitest';
import { RPC_METHODS } from '@happier-dev/protocol/rpc/methods';
import { AgentStateSchema } from '@happier-dev/session-core/state';
import { normalizeRawMessage } from '@happier-dev/session-core/raw';
import { createReducer, reducer } from '@happier-dev/session-core/reducer';

import { createProtectedFirstInputHomeHarness } from '@/testkit/backends/protectedFirstInputHome.composed.testkit';
import { withClaudeEngine } from './claude';
import { openSession } from './host';

it('keeps one answer to an open question as Home moves a replacement message through Pending', () => withClaudeEngine(async engine => {
  const home = await createProtectedFirstInputHomeHarness();
  try {
    const fixture = await home.createSession('First message', { enqueueViaAccountHttp: true, metadata: { path: engine.cwd } });
    try {
      const conversation = await openSession(engine, null, undefined, undefined, fixture);
      try {
        const { vendor } = engine;
        await vi.waitFor(() => expect(vendor.prompts.map(prompt => prompt.text)).toEqual(['First message']), { timeout: 5_000 });
        const question = 'Where should it go?';
        const told = vendor.askQuestions([{ header: 'Target', question, multiSelect: false, options: [
          { label: 'Preview', description: 'For the team' }, { label: 'Production', description: 'For everybody' },
        ] }]);
        void told.catch(() => undefined);
        const readAgentState = async () => {
          const { data } = await axios.get<{ session: { agentState: string | null } }>(`https://first-input.example.test/v2/sessions/${fixture.sessionId}`);
          return AgentStateSchema.parse(JSON.parse(data.session.agentState ?? '{}'));
        };
        const open = await vi.waitFor(async () => {
          const requests = Object.entries((await readAgentState()).requests ?? {});
          expect(requests).toEqual([[expect.any(String), expect.objectContaining({ tool: 'AskUserQuestion' })]]);
          return requests[0]![0];
        }, { timeout: 5_000 });

        const pending = await fixture.enqueueOwnerInput('Replacement message');
        expect((await fixture.readPending()).filter(row => row.localId === pending)).toMatchObject([{ status: 'queued' }]);
        expect((await readAgentState()).requests?.[open]).toBeDefined();
        const answer = (label: string) => fixture.client.rpcHandlerManager.invokeLocal(RPC_METHODS.SESSION_USER_ACTION_ANSWER,
          { id: open, approved: true, answers: { [question]: [label] } }, { verifiedPeerAuthority: 'present_user' });
        const results = await Promise.all([answer('Preview'), answer('Production')]);
        expect(results.filter(result => result === undefined)).toHaveLength(1);
        expect(results).toContainEqual({ ok: false, errorCode: 'permission_request_not_found', requestId: open });
        const accepted = results[0] === undefined ? 'Preview' : 'Production';
        expect(await told).toEqual({ [question]: accepted });

        await fixture.stopAndSendOwnerInput(pending);
        await vi.waitFor(() => expect(vendor.prompts.map(prompt => prompt.text)).toEqual(['First message', 'Replacement message']), { timeout: 5_000 });
        expect(vendor.stops).toBe(1);
        await vendor.finishTurn();

        await vi.waitFor(async () => {
          const agentState = await readAgentState();
          expect(agentState.requests?.[open]).toBeUndefined();
          const stored = await fixture.readTranscript();
          expect(stored.filter(row => row.localId === pending)).toMatchObject([
            { deliveryResolution: { kind: 'provider_accepted' } },
          ]);
          const rows = stored.flatMap(row => {
            if (row.content.t !== 'plain') throw new Error('Expected plain transcript content');
            const message = normalizeRawMessage(row.id, row.localId, row.createdAt.getTime(), row.content.v, { seq: row.seq });
            return message ? [message] : [];
          });
          const reopened = createReducer();
          reducer(reopened, rows, agentState, [], { mainHistoryStartLoaded: true });
          const tools = [...reopened.messages.values()].flatMap(({ tool }) => tool?.name === 'AskUserQuestion' ? [tool] : []);
          expect(tools).toMatchObject([{
            state: 'completed', permission: { status: 'approved' },
            result: { tool_use_result: { answers: { [question]: accepted } } },
          }]);
        }, { timeout: 5_000 });
      } finally {
        await conversation.dispose();
      }
    } finally {
      await fixture.close();
    }
  } finally {
    await home.close();
  }
}), 60_000);
