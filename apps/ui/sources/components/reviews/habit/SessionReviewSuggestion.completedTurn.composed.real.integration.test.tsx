import * as React from 'react';
import { act } from 'react-test-renderer';
import { expect, it, vi } from 'vitest';
import 'fake-indexeddb/auto';
import { AgentSessionRuntimeEventSchema } from '@happier-dev/protocol';
import { projectAutomationSessionLifecycleLaunchProfileId } from '@happier-dev/protocol/automations/automationSessionLifecycle';
import { MACHINE_ACCESS_CLASS_HTTP_HEADER_V1 } from '@happier-dev/protocol/machines/machineAccessV1';
import { SessionTurnMutationV1Schema } from '@happier-dev/protocol/sessions/turns/sessionTurnMutationV1';
import { buildSessionTurnsProjectionV1 } from '@happier-dev/protocol/sessions/turns/sessionTurnV1';
import type { SessionMessageV1 } from '@happier-dev/protocol/sessions/messages/sessionMessagesPageV1';
import '@/sync/ops/actions/defaultActionExecutor';
import { PluginSurfaceFocusEligibilityProvider } from '@/components/ui/presentation/PluginSurfaceFocusEligibility';
import { createMachineReadBatchResponseFixture, createPlainMachineRowFixture } from '@/dev/testkit/fixtures/machineFixtures';
import { createPlainSessionCurrentProjectionRecordFixture } from '@/dev/testkit/fixtures/sessionFixtures';
import { createHomeGovernanceHarness, installHomeGovernanceBoundaries, waitForHomeGovernance } from '@/dev/testkit/harness/homeGovernanceHarness';
import { installDisconnectedServerSocketBoundary, restoreServerAccountForTest } from '@/dev/testkit/harness/serverAccountConnectionHarness';
import { createSessionReadBatchFetchBoundary } from '@/dev/testkit/harness/sessionReadBatchHttpBoundary';
import { createWorkflowAutomationHttpBoundary } from '@/dev/testkit/harness/workflowAutomationHttpBoundary';
import { flushHookEffects } from '@/dev/testkit/hooks/flushHookEffects';
import { renderScreen } from '@/dev/testkit/render/renderScreen';
import { addWorkflowTrigger, listWorkflowTriggerSets } from '@/sync/domains/workflows/workflowTriggerActions';
import { storage } from '@/sync/domains/state/storageStore';
import { sync } from '@/sync/sync';
import { captureActiveServerAccountScopeLifetime } from '@/sync/domains/scope/activeServerAccountScope';
import { getSessionDraftDocumentField } from '@/sync/ops/sessionDrafts/sessionDraftDocumentFields';
import { executionRunLauncherDraftFieldPath, getSessionDraftSnapshot, prepareLocalSessionDraftScope } from '@/sync/ops/sessionDrafts/sessionDraftRepository';
import { executionRunLauncherDraftKey } from '@/components/sessions/agents/launch/agentStartDrafts';
import { decideSessionTurnMutation, resolveSessionTurnTerminalStatus } from '../../../../../server/sources/app/session/turns/decideSessionTurnMutation';
import { parseStoredSessionTurns, type SessionTurnStoredRow } from '../../../../../server/sources/app/session/turns/parseSessionTurnState';
import { publishRuntimeTurnChangeSet, type RuntimeTranscriptProjectionSession } from '../../../../../cli/src/agent/runtime/session/transcripts/projectRuntimeTranscriptEvent';
import { buildAcpAgentMessageEnvelope } from '../../../../../cli/src/api/session/acpMessageEnvelope';
import { createSessionTurnLifecycle, type SessionTurnLifecycleMutationPort } from '../../../../../cli/src/agent/runtime/session/turn/lifecycle';
import { buildReviewHabitTriggerRequest, readReviewHabitLaunchProfile } from './reviewHabit';
import { SessionReviewSuggestion } from './SessionReviewSuggestion';

vi.mock('react-native', async () => (await import('@/dev/testkit/mocks/reactNative')).createReactNativeWebMock());
vi.mock('react-native-unistyles', async () => (await import('@/dev/testkit/mocks/unistyles')).createUnistylesMock());
vi.mock('expo-router', async () => (await import('@/dev/testkit/mocks/router')).createExpoRouterMock().module);

const homes = createHomeGovernanceHarness();
installHomeGovernanceBoundaries(homes);
installDisconnectedServerSocketBoundary();

it('reads a changed-turn Review suggestion on reveal and hides it for an enabled matching Habit', async () => {
    const baseUrl = 'https://retained-suggestion.example';
    const accountId = 'retained-suggestion-account';
    const sessionId = 'retained-suggestion-session';
    const machineId = 'retained-suggestion-machine';
    const initialProfileId = 'first-profile';
    const matchingProfileId = 'review-profile';
    const serverId = await homes.addHome({
        name: 'Retained Suggestion', serverUrl: baseUrl, accountId, hostedEscrowEnabled: false,
    });
    homes.answer(serverId, 'POST /v1/reviews/list', { body: { items: [], cursor: null } });
    const machine = createPlainMachineRowFixture({ id: machineId, accountId });
    homes.answer(serverId, 'GET /v1/machines', { body: [machine] });
    homes.answer(serverId, `GET /v1/machines/${machineId}`, { select: (_input, request) => ({
        body: { machine: new Headers(request.init?.headers).get(MACHINE_ACCESS_CLASS_HTTP_HEADER_V1) === '1'
            ? { ...machine, accessClass: 'full' }
            : machine },
    }) });
    const automations = createWorkflowAutomationHttpBoundary();
    let habitReads = 0;
    const messages: SessionMessageV1[] = [];
    const turns = new Map<string, SessionTurnStoredRow>();
    const startedAt = Date.now();
    let observedAt = startedAt;
    let latestTurnId: string | undefined;
    let profileId = initialProfileId;
    let eventSequence = 0;
    const changeFacts = new Map<string, boolean | null>();

    // Persistence is the fixture. The CLI produces the transcript and facts, the Server admits
    // the transition and projects stored turns, and UI reads both through its real Sync intake.
    const transcript: RuntimeTranscriptProjectionSession = {
        sessionId,
        enqueueAgentMessageCommitted: async (provider, body, options) => {
            messages.push({ id: options.localId, seq: messages.length + 1, localId: options.localId,
                sidechainId: null, messageRole: 'agent', createdAt: options.createdAt ?? observedAt,
                updatedAt: options.updatedAt ?? observedAt, transcriptObservationProvenance: options.provenance,
                content: { t: 'plain', v: buildAcpAgentMessageEnvelope({ provider, body, meta: options.meta }) },
            });
            return { persisted: true, delivered: true };
        },
    };
    const enqueueSessionTurnMutation: NonNullable<SessionTurnLifecycleMutationPort['enqueueSessionTurnMutation']> = async input => {
        const mutation = SessionTurnMutationV1Schema.parse(input.action === 'complete'
            ? { ...input, automationLifecycleFacts: {
                ...input.automationLifecycleFacts, changedFiles: changeFacts.get(input.turnId) ?? null,
            } }
            : input);
        if (mutation.action !== 'begin' && mutation.action !== 'complete') {
            throw new Error(`Unexpected Session lifecycle mutation: ${mutation.action}`);
        }
        const { turnId } = mutation;
        const current = turns.get(turnId);
        const terminalStatus = resolveSessionTurnTerminalStatus(mutation);
        const decision = await decideSessionTurnMutation({ mutation,
            currentTurn: current ? { status: current.status, startedAt: Number(current.startedAt), updatedAt: Number(current.updatedAt) } : null,
            targetTurnId: turnId, requestedTurnId: turnId, latestTurnId: latestTurnId ?? null, terminalStatus,
            loadLatestTurnStatus: async id => turns.get(id)?.status ?? null,
        });
        expect(decision.ok).toBe(true);
        latestTurnId = turnId;
        turns.set(turnId, { turnId, status: terminalStatus ?? 'in_progress', startedAt: current?.startedAt ?? mutation.observedAt,
            updatedAt: mutation.observedAt, ...(terminalStatus ? { terminalAt: mutation.observedAt } : {}),
            ...(mutation.action === 'complete' ? { automationLifecycleFactsJson: JSON.stringify(mutation.automationLifecycleFacts) } : {}),
        });
    };
    const lifecycle = createSessionTurnLifecycle({
        session: { sessionId, getMetadataSnapshot: () => ({ profileId }), enqueueSessionTurnMutation },
    });
    const observe = async (kind: 'turn-start' | 'turn-complete', turnId: string) => {
        lifecycle.observeRuntimeEvent(AgentSessionRuntimeEventSchema.parse({
            kind, sessionId, turnId, sequence: ++eventSequence, emittedAtMs: ++observedAt,
            ...(kind === 'turn-start' ? { startedBy: 'host' } : {}),
        }));
        await lifecycle.drainAcceptedLifecycle();
    };
    const complete = async (turnId: string, filePath?: string) => {
        let facts: { turnId: string; changedFiles: boolean | null } | undefined;
        const firstSeq = messages.length + 1;
        await publishRuntimeTurnChangeSet({ session: transcript, provider: 'codex',
            source: { protocol: 'native', agent: { pluginId: 'happier.agent.codex', localId: 'codex' } },
            eventKind: 'turn-complete', hasToolActivity: Boolean(filePath),
            turnChangeSet: { sessionId, turnId, seqRange: { startSeqInclusive: firstSeq, endSeqInclusive: firstSeq + 1 },
                status: 'completed', provider: 'codex', derivedAt: observedAt,
                files: filePath ? [{ filePath, changeKind: 'modified', oldText: 'old\n', newText: 'new\n',
                    source: 'provider_tool', confidence: 'exact', provider: 'codex' }] : [],
            },
            onTurnChangeFacts: producerFacts => { facts = producerFacts; },
        });
        if (!facts) throw new Error('Runtime did not publish completion evidence');
        expect(facts.turnId).toBe(turnId);
        changeFacts.set(facts.turnId, facts.changedFiles);
        await observe('turn-complete', turnId);
        changeFacts.delete(turnId);
    };
    const request = createSessionReadBatchFetchBoundary(async (url, init) => {
        const address = new URL(String(url));
        const path = address.pathname;
        if (path === '/v1/machines/read-batch' && init?.method === 'POST') {
            const includeAccessClass = new Headers(init.headers).get(MACHINE_ACCESS_CLASS_HTTP_HEADER_V1) === '1';
            const projectedMachine = includeAccessClass ? { ...machine, accessClass: 'full' } : machine;
            return createMachineReadBatchResponseFixture(init.body, id => id === machineId ? projectedMachine : null);
        }
        const automationResponse = await automations.handle(address, init);
        if (automationResponse) {
            if (path === '/v3/automations/query') habitReads++;
            return automationResponse;
        }
        if (path === `/v2/sessions/${sessionId}`) {
            const session = createPlainSessionCurrentProjectionRecordFixture({ id: sessionId, seq: messages.length,
                active: true, createdAt: startedAt, updatedAt: observedAt, activeAt: observedAt });
            const latest = latestTurnId ? turns.get(latestTurnId) : undefined;
            return Response.json({ session: { ...session, latestTurnId, latestTurnStatus: latest?.status,
                latestTurnStatusObservedAt: latest?.updatedAt } });
        }
        if (path === `/v1/sessions/${sessionId}/turns`) return Response.json(buildSessionTurnsProjectionV1({
            sessionId, latestTurnId, updatedAt: observedAt, turns: parseStoredSessionTurns([...turns.values()]),
        }));
        if (path === `/v1/sessions/${sessionId}/messages`) return Response.json({
            messages: [...messages].reverse(), hasMore: false, nextBeforeSeq: null, nextAfterSeq: null,
        });
        return homes.request(url, init);
    });
    const hydrate = async (turnId: string, status: 'in_progress' | 'completed', changedFiles?: boolean) => {
        const result = await sync.ensureSessionVisibleForMessageRoute(sessionId, { serverId, forceRefresh: true,
            includeTurnsProjection: true, hydrateMessages: true, awaitMessageHydration: true });
        expect(result).toMatchObject({ kind: 'available', sessionId });
        expect(storage.getState().sessions[sessionId]?.sessionTurns?.turns.find(turn => turn.turnId === turnId)).toMatchObject({
            turnId, status, ...(changedFiles === undefined ? {} : {
                automationLifecycleFacts: {
                    changedFiles, launchProfileId: projectAutomationSessionLifecycleLaunchProfileId(profileId),
                },
            }),
        });
    };
    const page = (presented: boolean) => (
        <PluginSurfaceFocusEligibilityProvider active presentationActive={presented}>
            <SessionReviewSuggestion sessionId={sessionId} serverId={serverId} />
        </PluginSurfaceFocusEligibilityProvider>
    );
    let connection: Awaited<ReturnType<typeof restoreServerAccountForTest>> | undefined;
    let screen: Awaited<ReturnType<typeof renderScreen>> | undefined;
    try {
        await observe('turn-start', 'earlier-change');
        await complete('earlier-change', 'src/earlier.ts');
        await observe('turn-start', 'latest-clean');
        await complete('latest-clean');
        connection = await restoreServerAccountForTest({ serverUrl: baseUrl, accountId, request });
        await sync.awaitBootstrapForegroundAcquisition();
        await hydrate('latest-clean', 'completed', false);
        for (const [launchProfileId, enabled] of [
            ['other-profile', true], [initialProfileId, false], [matchingProfileId, true],
        ] as const) {
            const input = buildReviewHabitTriggerRequest({
                kind: 'account', project: { machineId, directory: '/repo' }, launchProfileId,
            }, [{ kind: 'engine', engineId: 'claude' }]);
            if (!input) throw new Error('Expected the authored Account Habit');
            const saved = await addWorkflowTrigger({ ...input, trigger: { ...input.trigger, enabled } });
            const [reopened] = await listWorkflowTriggerSets({ automationId: saved.set.automationId });
            expect(reopened?.automationId).toBe(saved.set.automationId);
            const trigger = reopened?.triggers.find(item => item.id === saved.triggerId);
            expect(trigger).toMatchObject({ kind: 'sessionLifecycle', enabled });
            expect(trigger?.kind === 'sessionLifecycle' && readReviewHabitLaunchProfile(trigger.filter)).toBe(launchProfileId);
        }
        const start = homes.requests.length;
        const startingHabitReads = habitReads;
        const count = () => ({
            reviews: homes.requests.slice(start).filter(request => request.path === '/v1/reviews/list').length,
            habits: habitReads - startingHabitReads,
        });
        screen = await renderScreen(page(true));
        expect(count()).toEqual({ reviews: 0, habits: 0 });
        await observe('turn-start', 'latest-change');
        await act(async () => { await hydrate('latest-change', 'in_progress'); });
        expect(count()).toEqual({ reviews: 0, habits: 0 });
        await act(async () => { screen!.update(page(false)); });
        await complete('latest-change', 'src/latest.ts');
        await act(async () => { await hydrate('latest-change', 'completed', true); });
        await flushHookEffects();
        const hidden = count();
        await act(async () => { screen!.update(page(true)); });
        await waitForHomeGovernance(() => expect(screen!.findHostByTestId('session-review-suggestion')).not.toBeNull());
        const total = count();
        const revealed = { reviews: total.reviews - hidden.reviews, habits: total.habits - hidden.habits };
        console.info('retained_session_review_suggestion_completed_turn_cost', { hidden, revealed });
        expect({ hidden, total }).toEqual({ hidden: { reviews: 0, habits: 0 }, total: { reviews: 1, habits: 2 } });

        profileId = matchingProfileId;
        await observe('turn-start', 'matching-profile');
        await complete('matching-profile', 'src/matching.ts');
        await act(async () => { await hydrate('matching-profile', 'completed', true); });
        await flushHookEffects();
        expect(screen.findHostByTestId('session-review-suggestion')).toBeNull();

        profileId = initialProfileId;
        await observe('turn-start', 'nonmatching-profile');
        await complete('nonmatching-profile', 'src/nonmatching.ts');
        await act(async () => { await hydrate('nonmatching-profile', 'completed', true); });
        await waitForHomeGovernance(() => expect(screen!.findHostByTestId('session-review-suggestion')).not.toBeNull());

        const lifetime = captureActiveServerAccountScopeLifetime();
        if (!lifetime) throw new Error('Expected the active Review Account');
        await prepareLocalSessionDraftScope(lifetime.scope);
        await screen.pressByTestIdAsync('session-review-suggestion:review');
        const draft = getSessionDraftSnapshot(lifetime.scope, { kind: 'session', sessionId });
        const selection = executionRunLauncherDraftFieldPath(executionRunLauncherDraftKey({ intent: 'review' }), 'selection');
        expect(getSessionDraftDocumentField(draft?.document ?? null, selection)?.value)
            .toMatchObject({ actionInput: { sessionId, instructions: '' } });
    } finally {
        lifecycle.dispose();
        await screen?.unmount();
        await connection?.dispose();
        await homes.reset();
    }
});
