import { describe, expect, it, onTestFinished, vi } from 'vitest';
import type { AgentSessionOpenRequest, AgentSessionRuntime, AgentSessionRuntimeContext, AgentSessionRuntimeEvent } from '@happier-dev/plugin-sdk/agents/runtime';
import { buildAgentResumeStateMissingDiagnostic } from '@happier-dev/plugin-sdk/agents/runtime';

import { MessageBuffer } from '@/ui/ink/messageBuffer';
import { logger } from '@/ui/logger';
import { createMutableApiSessionClientFixture } from '@/testkit/backends/sessionFixtures';
import { createTestMetadata } from '@/testkit/backends/sessionMetadata';
import { MessageQueue2 } from './modeMessageQueue';
import { combinePermissionModeQueuedPrompts, type PermissionModeQueuedPrompt, type PermissionModeQueuedPromptMode } from './permissions/queuedPrompt';
import { runPermissionModePromptLoop } from './runPermissionModePromptLoop';
import { createRuntimeOverrideSynchronizers, createRuntimeOverrideTarget } from './createRuntimeOverrideSynchronizers';
import { createNativeAgentSessionOperations } from './registry/engineRegistry/nativeAgentSession';
import { createNativeAgentSessionEffectBoundaryError } from './registry/engineRegistry/nativeAgentSessionBoundaryError';
import { classifyPrimarySessionRuntimeIssue } from './session/errors/classifyPrimarySessionRuntimeIssue';
import type { PermissionMode } from '@/api/types';
import { ProviderEnforcedPermissionHandler } from '@/agent/permissions/providerEnforced/handler';
import { createModelIntentV2MetadataCasCandidate } from '@happier-dev/agents/session/state/metadataWriters';
import { once } from 'node:events';
import { createNativeAgentRuntimeSessionPlanFixture, createExternalContributionFixtures, createLease,
    createSessionHostServiceOwners } from './registry/engineRegistry/nativeAgentSession.composed.testkit';
import { SessionTeamCredentialLaunchUnavailableError } from '@/session/services/sessionTeamCredentialLaunchError';
import { buildPluginSessionBindingInput } from '@/plugins/runtime/runtimeCore/plugin/sessionLaunch';
import { SessionTurnPublicationRejectedError } from '@/api/session/client/transport/mutations/deliverSessionTurnMutation';
import { spawnSupervisedPluginProcess } from '@/plugins/runtime/exec/processSupervisor';
import { PluginError } from '@happier-dev/plugin-sdk';
import { runInHostedSessionScope } from './lifecycle/hostedSessionScope';
import { PRINTED_KEY_FORMS, expectSecretMaskedEverywhere, storeWhatAgentRepeats } from './session/transcripts/repeatedSecret.testkit';
import { bindRequesterSessionCredentialScope } from '@/persistence';
import type { RunnerAgentSessionRuntimeSource } from './registry/engineRegistry/types';
import { AgentProviderRequirementsV1Schema, type ProviderBoundModelRef } from '@happier-dev/protocol';
import { ProviderConnectionIdSchema } from '@happier-dev/protocol/providers/ids';
import { projectAgentSessionProviderBindingV1, SessionProviderBindingMetadataV1Schema } from '@happier-dev/protocol/providers/sessions/bindingMetadataV1';
import { createModelIntentMetadataCasCandidate } from '@happier-dev/agents/session/state/metadataWriters';
import { readSessionModelSelectionV2FromMetadata } from '@happier-dev/agents/session/state/metadataReaders';
import { createSessionModelTransitionAuthorizer } from '@/providers/sessions/authorizeSessionModelTransitionTarget';
import { createSessionModelTransitionCoordinator, mapRuntimeConfigUpdateOutcomeToSessionModelTransitionApplyResult,
    type AuthorizedSessionModelTransitionTarget } from '@/providers/sessions/sessionModelTransitionCoordinator';
import { createSessionProviderInputConsumer } from './session/input/sessionProviderInputConsumer';
import { createSessionProviderInputConsumerSessionAdapter } from './waitForNextPermissionModeMessage';

function createReplacementProviderHandoff(
    selection: Readonly<{ agentTargetKey: string; providerConnectionId: string; modelId: string }>,
    ownedEnvKeys: readonly string[],
) {
    return {
        v: 1 as const,
        materialization: { v: 1 as const, kind: 'spawnEnv' as const },
        sessionBindingMetadata: SessionProviderBindingMetadataV1Schema.parse({
            v: 1, connectionId: selection.providerConnectionId, connectionRevision: 1,
            contributionKey: null, protocol: 'openai-responses', materialization: 'spawnEnv',
            model: { id: selection.modelId, name: selection.modelId },
            compatibilityFingerprint: 'fixture-compatibility', bindingSecurityFingerprint: 'fixture-security',
            displaySnapshot: { providerName: 'Fixture Provider', connectionName: 'Fixture connection',
                connectionRole: 'named', connectionDisplayNameMode: 'automatic' },
            runtimeBindingBasis: {
                v: 1, agentTargetKey: selection.agentTargetKey, connectionId: selection.providerConnectionId,
                contributionKey: null, deployment: { kind: 'external' }, runtimeCredentialTransport: null,
                adapterVersion: 1, prepared: { v: 1, materialization: 'spawnEnv' },
                endpoint: { endpointTemplateId: 'responses', normalizedUrl: 'https://provider.example/v1',
                    protocol: 'openai-responses', publicHeaders: {} },
                credentialAuthorization: { connectionSecurityFingerprint: 'fixture-security', grantFingerprint: 'fixture-grant',
                    selectedSecretBindingId: null, selectedSecretRecordFingerprint: null },
                agentSupport: { acceptsProtocols: ['openai-responses'], required: {},
                    credentialSupport: { supportsNoAuth: true, apiKeyTransports: [] },
                    authIsolation: { suppressConnectedServiceIds: [], ownedEnvKeys },
                    materialization: 'spawnEnv', applyPolicy: 'restart_session', supportsFreeformModelIds: true },
            },
        }),
    };
}

/** What another person's runner holds: its own Session's key, never their Account's. */
const sessionKeyCredentials = (sessionId: string) => bindRequesterSessionCredentialScope({ token: 'synthetic', encryption: {
    type: 'dataKey', machineKey: new Uint8Array(32).fill(1), publicKey: new Uint8Array(32).fill(2),
} }, { serverId: 'home', serverHttpBaseUrl: 'https://home.test', requesterSession: { sessionId, homeServerIdentityId: 'srv_home', attribution: {
    serverId: 'home', accountId: 'another-person', machineId: 'machine', installationId: 'installation' } } });

describe('native prompt loop non-admission recovery', () => {
    it('dispatches the first admitted input to the live launch-only conversation when its permission already matches', async () => {
        const abort = new AbortController();
        const agentId = 'acme-launch-only';
        const sessionId = 'launch-only-first-input';
        const providerSessionId = 'new-native-conversation';
        const directory = '/tmp/launch-only-first-input';
        const contributions = createExternalContributionFixtures(agentId);
        const queue = new MessageQueue2<PermissionModeQueuedPromptMode, PermissionModeQueuedPrompt>(
            mode => mode.permissionMode, { batcher: combinePermissionModeQueuedPrompts });
        const metadata = createTestMetadata({ permissionMode: 'default', permissionModeUpdatedAt: 0 });
        const session = createMutableApiSessionClientFixture({ sessionId, metadata, overrides: {
            // Session persistence re-admits the exact original input before native dispatch.
            reconcileSessionInputForProviderDispatch: async ({ localId }) => localId === 'first-input' ? 'admitted' : 'withdrawn',
            enqueueSessionEventCommitted: async () => ({ persisted: true, delivered: false }),
            enqueueAgentMessageCommitted: async () => ({ persisted: true, delivered: false }),
        } });
        const permissionHandler = new ProviderEnforcedPermissionHandler(session, { logPrefix: '[LaunchOnly]' });
        permissionHandler.setPermissionMode('default');
        const deliveries: string[] = [];
        const causalPermissionAuthority = { kind: 'admittedSessionInputV1', admittedPermissionCeiling: 'default' } as const;
        const plan = await createNativeAgentRuntimeSessionPlanFixture({
            backend: contributions.backend, agent: contributions.agent, lease: createLease(agentId),
            createSessionHostServiceOwners: () => createSessionHostServiceOwners(),
            sessionCapabilities: { open: ['create', 'resume'], delivery: ['newTurn'], cancel: false },
            runtime: { sessions: { async open(request) {
                // Native boundary: an empty conversation is live but cannot be loaded
                // from the provider's history until it has accepted its first input.
                if (request.kind !== 'create') throw new Error('Empty native conversation not found');
                if (request.configuration?.permissionIntent.value !== 'default') throw new Error('Unexpected launch permission');
                let listener: ((event: AgentSessionRuntimeEvent) => void) | undefined;
                let sequence = 0;
                const emit = (event: Record<string, unknown>) => listener?.({
                    sessionId, sequence: ++sequence, emittedAtMs: sequence, ...event,
                } as AgentSessionRuntimeEvent);
                return {
                    async send(input) {
                        deliveries.push(...input.inputIds);
                        emit({ kind: 'input-accepted', inputIds: input.inputIds, delivery: input.delivery });
                        emit({ kind: 'turn-start', turnId: input.delivery.turnId, startedBy: 'host' });
                        emit({ kind: 'turn-complete', turnId: input.delivery.turnId });
                        return { status: 'admitted' };
                    },
                    watch(next) {
                        listener = next;
                        emit({ kind: 'provider-session-id', providerSessionId });
                        return { dispose() { listener = undefined; } };
                    },
                    dispose() {},
                };
            } } },
            sessionInput: buildPluginSessionBindingInput({
                credentials: { token: 'synthetic', encryption: { type: 'legacy', secret: new Uint8Array([1, 2, 3]) } },
                directory,
            }),
        });
        const created = await plan.config.createSessionRuntime({
            directory, metadata, machineId: 'machine', session, transcriptSession: session,
            messageBuffer: new MessageBuffer(), mcpServers: {}, permissionHandler,
            getPermissionMode: () => permissionHandler.getPermissionMode(),
            setThinking: () => undefined, memoryRecallGuidanceEnabled: false,
        } as Parameters<typeof plan.config.createSessionRuntime>[0]);
        const runtime = created.operations;
        queue.push({ text: 'first signed input', localId: 'first-input', userMessageSeq: 1, causalPermissionAuthority },
            { permissionMode: 'default', causalPermissionAuthority });
        try {
            await expect(runPermissionModePromptLoop({
                providerName: 'Launch-only Agent', agentMessageType: 'copilot', explicitPermissionMode: undefined,
                session, messageQueue: queue, permissionHandler, runtime, startRuntimeBeforeFirstPrompt: true,
                createOverrideSynchronizer: isStarted => createRuntimeOverrideSynchronizers({
                    agentTargetKey: `agent:test/${agentId}`, session, isStarted,
                    runtime: createRuntimeOverrideTarget({
                        runtime,
                        transitionModelSelection: async () => { throw new Error('Unexpected model transition'); },
                    }),
                }),
                messageBuffer: new MessageBuffer(), shouldExit: () => abort.signal.aborted, getAbortSignal: () => abort.signal,
                keepAlive() {}, setThinking() {}, sendReady() { abort.abort(); },
                currentPermissionModeUpdatedAt: 0, setCurrentPermissionMode() {}, setCurrentPermissionModeUpdatedAt() {},
                formatPromptErrorMessage: String, registerProviderAcceptedEffect: () => undefined,
                onPromptFailure: error => { throw error; },
            })).resolves.toBeUndefined();
            expect(deliveries).toEqual(['first-input']);
            expect(runtime.readSessionIdentity().sessionId).toBe(providerSessionId);
            await expect(runtime.updateSessionRuntimeConfig({ permissionMode: 'read-only' }))
                .resolves.toMatchObject({ status: 'unsupported' });
        } finally {
            abort.abort();
            await runtime.resetOrDisposeRuntime();
        }
    });

    const openingFailedTurn = { turnId: 'opening', status: 'failed', startedAt: 1, updatedAt: 1, terminalAt: 1,
        lastRuntimeIssue: { v: 1, scope: 'primary_session', status: 'failed', source: 'agent_session_error',
            code: 'agent_startup_failed', occurredAt: 1,
            failureCause: { phase: 'client_start', failureReason: 'unknown' } } } as const;
    // As a real stuck Session recorded it: the Home was briefly away before the turn, and each failure left its notice.
    const undeliveredTurn = { ...openingFailedTurn, turnId: 'undelivered', lastRuntimeIssue: { ...openingFailedTurn.lastRuntimeIssue,
        failureCause: { phase: 'turn_start', failureReason: 'unknown' } } } as const;
    const answeredTurn = { turnId: 'answered', status: 'completed', startedAt: 1, updatedAt: 1, terminalAt: 1 } as const;
    it.each([
        { name: 'opens new when the first message changes the permission', turns: [], opened: ['create', 'resume', 'create'], delivered: ['first', 'second'] },
        { name: 'continues the conversation when a later message changes the permission', later: true,
            opened: ['create', 'resume'], delivered: ['first', 'second'] },
        { name: 'sends only the replacement message when Stop arrives during a permission restart', later: true,
            stopDuringRestart: true, opened: ['create', 'resume'], delivered: ['first', 'replacement'] },
        { name: "opens new for another person's Session when the first message changes the permission", guest: 'session_key', turns: [],
            opened: ['create', 'resume', 'create'], delivered: ['first', 'second'] },
        { name: 'opens new for another person without a sign-in here when the first message changes the permission', guest: 'no_sign_in', turns: [],
            opened: ['create', 'resume', 'create'], delivered: ['first', 'second'] },
        { name: "refuses for another person's Session whose first conversation got an answer", guest: 'session_key', turns: [answeredTurn],
            opened: ['create', 'resume'], because: 'a_turn_reached_the_agent' },
        { name: "refuses for another person's reopened Session, whose origin this runner cannot read", guest: 'session_key', saved: 'lost', turns: [],
            opened: ['resume'], because: 'saved_conversation_unreadable' },
        { name: 'opens new when a restarted Session never had a message', saved: 'never-used', turns: [undeliveredTurn, openingFailedTurn],
            opened: ['resume', 'create'], delivered: ['first', 'second'] },
        { name: 'refuses when the lost conversation had an answer', saved: 'lost', turns: [answeredTurn, openingFailedTurn], opened: ['resume'], because: 'a_turn_reached_the_agent' },
        { name: 'refuses when an older Session has answers but no turns', saved: 'lost', turns: [], answers: true, opened: ['resume'], because: 'answers_exist' },
        { name: 'refuses when the turns are unknown', saved: 'lost', turns: null, opened: ['resume'], because: 'history_incomplete' },
        { name: 'refuses when the person named a conversation of their own', resume: 'own', turns: [], opened: ['resume'], because: 'saved_conversation_unreadable' },
        { name: 'refuses when the lost conversation came from outside', saved: 'lost', turns: [], opened: ['resume'],
            imported: { externalHistoryImportV1: { v: 1 } }, because: 'history_from_elsewhere' },
    ] as ReadonlyArray<Readonly<{ name: string; opened: readonly string[]; delivered?: readonly string[]; later?: boolean; stopDuringRestart?: boolean; answers?: boolean; guest?: 'session_key' | 'no_sign_in';
        saved?: string; resume?: string; imported?: Record<string, unknown>; because?: string;
        turns?: ReadonlyArray<typeof openingFailedTurn | typeof undeliveredTurn | typeof answeredTurn> | null }>>)('$name', async scenario => {
        let abort = new AbortController();
        let exit = false;
        let stopAndSend: (() => Promise<void>) | undefined;
        const observeProviderInputSettlement = vi.fn(async () => true);
        const agentId = 'acme-first-message';
        const sessionId = 'first-message';
        const resume = scenario.saved ?? scenario.resume;
        const contributions = createExternalContributionFixtures(agentId);
        const queue = new MessageQueue2<PermissionModeQueuedPromptMode, PermissionModeQueuedPrompt>(
            mode => mode.permissionMode, { batcher: combinePermissionModeQueuedPrompts });
        const metadata = createTestMetadata({ permissionMode: 'default', permissionModeUpdatedAt: 0,
            ...(scenario.saved && !scenario.guest ? { nativeResumeIdentityV1: { v: 1, vendorResumeId: scenario.saved } } : {}), ...scenario.imported });
        const session = createMutableApiSessionClientFixture({ sessionId, metadata, overrides: {
            // Another person's runner holds only the Session's key: the saved conversation is not in what it can open.
            ...(scenario.guest ? { canWriteOwnerMetadata: () => false, hasOwnerMetadataAuthority: () => scenario.guest === 'session_key' } : {}),
            observeProviderInputSettlement,
            reconcileSessionInputForProviderDispatch: async () => 'admitted',
            enqueueSessionEventCommitted: async () => ({ persisted: true, delivered: false }),
            enqueueAgentMessageCommitted: async () => ({ persisted: true, delivered: false }),
            readSessionTurnsProjection: async () => scenario.turns
                ? { v: 1, sessionId, updatedAt: 1, turns: scenario.turns } : null,
            flush: async () => undefined,
            fetchCommittedTranscriptIdentitySnapshot: async () => ({ complete: true, rows: [
                { localId: 'first', role: 'user', meta: null },
                ...(scenario.turns ?? []).filter(turn => turn.status === 'failed').map(turn => ({ localId: `${turn.turnId}:runtime_issue`,
                    role: 'agent' as const, meta: { source: 'runtime', runtimeIssueV1: turn.lastRuntimeIssue } })),
                ...(scenario.answers ? [{ localId: 'answer', role: 'agent' as const, meta: null }] : []),
            ] }),
        } });
        const permissionHandler = new ProviderEnforcedPermissionHandler(session, { logPrefix: '[FirstMessage]' });
        permissionHandler.setPermissionMode('default');
        const opened: string[] = [];
        const delivered: string[] = [];
        const recorded: Parameters<NonNullable<RunnerAgentSessionRuntimeSource['attestSessionOpen']>>[0][] = [];
        // The Agent keeps a conversation only once it got a message, and says so when asked for another.
        const kept = new Set<string>();
        const plan = await createNativeAgentRuntimeSessionPlanFixture({
            backend: contributions.backend, agent: contributions.agent, lease: createLease(agentId),
            createSessionHostServiceOwners: () => createSessionHostServiceOwners(),
            sessionCapabilities: { open: ['create', 'resume'], delivery: ['newTurn'], cancel: false },
            runtime: { sessions: { async open(request) {
                opened.push(request.kind);
                if (opened.length === 2) await stopAndSend?.();
                if (request.kind === 'resume' && !kept.has(request.providerSessionId)) {
                    throw Object.assign(new Error('Unknown session identifier'),
                        { diagnostic: buildAgentResumeStateMissingDiagnostic({ providerErrorCode: -32602 }) });
                }
                const providerSessionId = request.kind === 'resume' ? request.providerSessionId : `native-${opened.length}`;
                let listener: ((event: AgentSessionRuntimeEvent) => void) | undefined;
                let sequence = 0;
                const emit = (event: Record<string, unknown>) => listener?.({
                    sessionId, sequence: ++sequence, emittedAtMs: sequence, ...event,
                } as AgentSessionRuntimeEvent);
                return {
                    async send(input) {
                        kept.add(providerSessionId);
                        delivered.push(...input.inputIds);
                        emit({ kind: 'input-accepted', inputIds: input.inputIds, delivery: input.delivery });
                        emit({ kind: 'turn-start', turnId: input.delivery.turnId, startedBy: 'host' });
                        emit({ kind: 'turn-complete', turnId: input.delivery.turnId });
                        return { status: 'admitted' };
                    },
                    watch(next) {
                        listener = next;
                        emit({ kind: 'provider-session-id', providerSessionId });
                        // The Session host saves the announced conversation; it stays outside this composition.
                        if (!scenario.guest) void session.updateMetadata(current => ({ ...current, nativeResumeIdentityV1: { v: 1, vendorResumeId: providerSessionId } }));
                        return { dispose() { listener = undefined; } };
                    },
                    dispose() {},
                };
            } } },
            ...(scenario.guest ? { attestSessionOpen: async attested => { recorded.push(attested); } } : {}),
            sessionInput: buildPluginSessionBindingInput({
                credentials: scenario.guest === 'session_key' ? sessionKeyCredentials(sessionId) : { token: 'synthetic', encryption: { type: 'legacy', secret: new Uint8Array([1, 2, 3]) } },
                directory: '/tmp/first-message', ...(resume ? { resume, existingSessionId: sessionId } : {}),
            }),
        });
        const said = vi.spyOn(logger, 'infoFile');
        onTestFinished(() => said.mockRestore());
        const opening = plan.config.createSessionRuntime({
            directory: '/tmp/first-message', metadata, machineId: 'machine', session, transcriptSession: session,
            messageBuffer: new MessageBuffer(), mcpServers: {}, permissionHandler,
            getPermissionMode: () => permissionHandler.getPermissionMode(),
            setThinking: () => undefined, memoryRecallGuidanceEnabled: false,
        } as Parameters<typeof plan.config.createSessionRuntime>[0]);
        const expectRefused = async (attempt: Promise<unknown>) => {
            const failure: unknown = await attempt.then(() => null, error => error);
            expect(classifyPrimarySessionRuntimeIssue({ cause: 'session_error', error: failure, startupPhase: 'client_start' }).code)
                .toBe('AGENT_RESUME_PROVIDER_STATE_MISSING');
            expect(opened).toEqual(scenario.opened);
            // The log names the one condition that kept the refusal.
            expect(said).toHaveBeenCalledWith(expect.any(String), { sessionId, because: scenario.because });
        };
        if (scenario.opened[0] === 'resume' && !scenario.delivered) return await expectRefused(opening);
        const runtime = (await opening).operations;
        const send = (localId: string, permissionMode: 'default' | 'read-only') => queue.push(
            { text: localId, localId, causalPermissionAuthority: { kind: 'admittedSessionInputV1', admittedPermissionCeiling: permissionMode } },
            { permissionMode, causalPermissionAuthority: { kind: 'admittedSessionInputV1', admittedPermissionCeiling: permissionMode } });
        if (scenario.stopDuringRestart) stopAndSend = async () => {
            abort.abort();
            abort = new AbortController();
            send('replacement', 'read-only');
            await runtime.cancelTurn('user');
        };
        const first = resume || scenario.later ? 'default' : 'read-only';
        const second = scenario.later ? 'read-only' : first;
        send('first', first);
        let ready = 0;
        try {
            const loop = runPermissionModePromptLoop({
                providerName: 'First-message Agent', agentMessageType: 'copilot', explicitPermissionMode: undefined,
                session, messageQueue: queue, permissionHandler, runtime, startRuntimeBeforeFirstPrompt: true,
                ...(resume ? { initialResumeId: resume } : {}),
                createOverrideSynchronizer: isStarted => createRuntimeOverrideSynchronizers({
                    agentTargetKey: `agent:test/${agentId}`, session, isStarted,
                    runtime: createRuntimeOverrideTarget({
                        runtime,
                        transitionModelSelection: async () => { throw new Error('Unexpected model transition'); },
                    }),
                }),
                messageBuffer: new MessageBuffer(), shouldExit: () => exit, getAbortSignal: () => abort.signal,
                keepAlive() {}, setThinking() {}, sendReady() {
                    if (++ready === 1) send('second', second);
                    else if (!scenario.stopDuringRestart || delivered.includes('replacement')) exit = true;
                },
                currentPermissionModeUpdatedAt: 0, setCurrentPermissionMode() {}, setCurrentPermissionModeUpdatedAt() {},
                formatPromptErrorMessage: String, registerProviderAcceptedEffect: () => undefined,
                onPromptFailure: error => { throw error; },
            });
            if (!scenario.delivered) return await expectRefused(loop);
            await loop;
            expect(delivered).toEqual(scenario.delivered);
            if (scenario.stopDuringRestart) expect(observeProviderInputSettlement).toHaveBeenCalledWith(
                expect.objectContaining({ kind: 'rejected_before_effect', localId: 'second',
                    diagnostic: expect.objectContaining({ code: 'input_stopped_before_read' }) }),
            );
            expect(opened).toEqual(scenario.opened);
            // The daemon keeps the new conversation, so a later reopening continues it.
            if (scenario.guest) expect(recorded.at(-1)).toMatchObject({ phase: 'commit', providerSessionId: `native-${opened.length}`,
                ...(scenario.guest === 'session_key' ? { replacesProviderSessionId: 'native-1' } : {}) });
        } finally {
            abort.abort();
            await runtime.resetOrDisposeRuntime();
        }
    });

    it.each(['typed_open', 'uncoded_open', 'dispose'] as const)('settles a failed native replacement and reopens only when the next input arrives (%s)', async failure => {
        const abort = new AbortController();
        const agentId = 'acme-replacement-recovery';
        const contributions = createExternalContributionFixtures(agentId);
        const queue = new MessageQueue2<{ permissionMode: PermissionMode }, PermissionModeQueuedPrompt>(mode => mode.permissionMode,
            { batcher: combinePermissionModeQueuedPrompts });
        const session = createMutableApiSessionClientFixture({ sessionId: 'replacement-recovery',
            metadata: createTestMetadata({ permissionMode: 'default', permissionModeUpdatedAt: 0 }), overrides: {
                enqueueSessionEventCommitted: async () => ({ persisted: true, delivered: false }),
                enqueueAgentMessageCommitted: async () => ({ persisted: true, delivered: false }),
            } });
        const permissionHandler = new ProviderEnforcedPermissionHandler(session, { logPrefix: '[ReplacementRecovery]' });
        const completed: string[] = [];
        const failures: unknown[] = [];
        let opens = 0;
        let disposeFailed = false;
        const plan = await createNativeAgentRuntimeSessionPlanFixture({
            backend: contributions.backend, agent: contributions.agent, lease: createLease(agentId),
            createSessionHostServiceOwners: () => createSessionHostServiceOwners(),
            sessionCapabilities: { open: ['create', 'resume'], delivery: ['newTurn'], cancel: false,
                startupInstructions: { versions: [1], revisionChanges: 'resume' } },
            // External native Agent boundary. The replacement's first open
            // refuses; no prompt or host lifecycle owner is substituted.
            runtime: { sessions: { open: async (_request, context) => {
                if (++opens === 2 && failure !== 'dispose') {
                    if (failure === 'uncoded_open') throw new Error('Native replacement open failed');
                    throw new PluginError({ code: 'agent_startup_failed', retryable: false,
                        details: { failureCause: { phase: 'client_start', providerErrorCode: 'native_reopen_refused' } },
                    });
                }
                let listener: ((event: AgentSessionRuntimeEvent) => void) | undefined;
                let sequence = 0;
                return {
                    async send(input) {
                        completed.push(input.inputIds[0]!);
                        const emit = (event: Record<string, unknown>) => listener?.({ sessionId: context.session.id,
                            emittedAtMs: ++sequence, sequence, ...event } as AgentSessionRuntimeEvent);
                        emit({ kind: 'provider-session-id', providerSessionId: 'retained-native-conversation' });
                        emit({ kind: 'input-accepted', inputIds: input.inputIds, delivery: input.delivery });
                        emit({ kind: 'turn-start', turnId: input.delivery.turnId, startedBy: 'host' });
                        emit({ kind: 'turn-complete', turnId: input.delivery.turnId });
                        return { status: 'admitted' as const };
                    },
                    watch(value) { listener = value; return { dispose() { listener = undefined; } }; },
                    dispose: async () => {
                        if (failure === 'dispose' && !disposeFailed) {
                            disposeFailed = true;
                            throw new Error('Native replacement disposal failed');
                        }
                    },
                };
            } } },
            sessionInput: buildPluginSessionBindingInput({
                credentials: { token: 'synthetic', encryption: { type: 'legacy', secret: new Uint8Array([1, 2, 3]) } },
                directory: '/tmp/replacement-recovery',
            }),
        });
        if (!plan.config.createSessionRuntime) throw new Error('Missing factory');
        const created = await plan.config.createSessionRuntime({ directory: '/tmp/replacement-recovery', metadata: {}, machineId: 'machine',
            session, transcriptSession: session, messageBuffer: {}, mcpServers: {}, permissionHandler, getPermissionMode: () => 'default',
            setThinking: () => undefined, memoryRecallGuidanceEnabled: false,
            resolveFreshSessionSystemPrompt: async () => 'INITIAL_PLAN',
        } as never);
        const initialPlan = created.operations.readSessionStartupInstructions?.()?.instructions;
        expect(initialPlan).toBeTruthy();
        let requestedPlan = initialPlan;
        let ready = 0;
        queue.push({ text: 'first', localId: 'first' }, { permissionMode: 'default' });
        try {
            await runPermissionModePromptLoop({ providerName: 'Test', agentMessageType: 'codex', explicitPermissionMode: undefined,
                session, messageQueue: queue, permissionHandler, runtime: created.operations,
                createOverrideSynchronizer: isStarted => createRuntimeOverrideSynchronizers({
                    agentTargetKey: `agent:test/${agentId}`, session, isStarted,
                    runtime: createRuntimeOverrideTarget({ runtime: created.operations,
                        transitionModelSelection: async () => {
                            throw new Error('This startup-plan scenario has no model selection');
                        },
                    }),
                }),
                messageBuffer: new MessageBuffer(), shouldExit: () => abort.signal.aborted, getAbortSignal: () => abort.signal,
                keepAlive() {}, setThinking() {}, sendReady() {
                    if (++ready === 1) {
                        requestedPlan = 'CHANGED_PLAN';
                        queue.push({ text: 'failed', localId: 'failed' }, { permissionMode: 'default' });
                    } else if (ready === 2) {
                        // The original input has settled visibly. No automatic
                        // retry occurs before this independently submitted input.
                        expect(opens).toBe(failure === 'dispose' ? 1 : 2);
                        expect(failures).toHaveLength(1);
                        requestedPlan = initialPlan;
                        queue.push({ text: 'later', localId: 'later' }, { permissionMode: 'default' });
                    } else abort.abort();
                },
                currentPermissionModeUpdatedAt: 0, setCurrentPermissionMode() {}, setCurrentPermissionModeUpdatedAt() {},
                formatPromptErrorMessage: String, registerProviderAcceptedEffect: () => undefined,
                resolveFreshSessionSystemPrompt: async () => requestedPlan,
                readSessionPromptPlanDeliveryState: () => ({ startupInstructionsSupported: true, revisionChanges: 'resume' }),
                onPromptFailure: async error => { failures.push(error); },
            });
            expect(completed).toEqual(['first', 'later']);
            expect(failures).toEqual([expect.objectContaining({ code: 'agent_startup_failed',
                details: expect.objectContaining({ failureCause: expect.objectContaining({
                    phase: 'client_start', ...(failure === 'typed_open'
                        ? { providerErrorCode: 'native_reopen_refused' } : { code: 'agent_startup_failed' }),
                }) }) })]);
            expect(opens).toBe(failure === 'dispose' ? 2 : 3);
        } finally { abort.abort(); await created.operations.resetOrDisposeRuntime(); }
    });

    it.each([
        { selection: 'armed', failure: 'open', proofPublication: 'available' },
        { selection: 'explicit', failure: 'open', proofPublication: 'available' },
        { selection: 'explicit', failure: 'dispose', proofPublication: 'available' },
        { selection: 'explicit', failure: 'open', proofPublication: 'unavailable' },
        { selection: 'explicit', failure: 'provider', proofPublication: 'available', origin: 'native' },
        { selection: 'explicit', failure: 'provider', proofPublication: 'available', origin: 'provider A' },
        { selection: 'explicit', failure: 'provider', proofPublication: 'available', origin: 'native', rearmAfterFailure: true },
        // The message changes only the permission mode and names the model already in use.
        { selection: 'explicit', failure: 'permission', proofPublication: 'available' },
    ] as const)('releases model admission after a closed replacement so later input can reopen ($selection, $failure, proof $proofPublication, origin $origin, rearm $rearmAfterFailure)', async scenario => await runInHostedSessionScope({ environment: {} }, async () => {
        const switchedKey = 'fixture-successor-shared-secret';
        const repeated: string[][] = [];
        const abort = new AbortController();
        const agentId = 'acme-model-replacement-recovery';
        const agentTargetKey = `backend:${agentId}`;
        const rearmAfterFailure = 'rearmAfterFailure' in scenario;
        const oldConnectionId = 'origin' in scenario && scenario.origin === 'provider A' ? ProviderConnectionIdSchema.parse('pc_previous') : null;
        const oldSelection: ProviderBoundModelRef = { agentTargetKey, providerConnectionId: oldConnectionId, modelId: 'old' };
        const oldHandoff = oldConnectionId === null ? undefined : createReplacementProviderHandoff({
            agentTargetKey, providerConnectionId: oldConnectionId, modelId: oldSelection.modelId,
        }, ['FIXTURE_PROVIDER_A_KEY', 'FIXTURE_SHARED_PROVIDER_KEY']);
        const nextSelection: ProviderBoundModelRef = { ...oldSelection, modelId: 'next',
            ...(scenario.failure === 'provider' ? { providerConnectionId: ProviderConnectionIdSchema.parse('pc_replacement') } : {}),
        };
        const scope = { serverId: 'home', accountId: 'account', sessionId: 'model-replacement-recovery' };
        const observeProviderInputSettlement = vi.fn(async () => true);
        const queue = new MessageQueue2<PermissionModeQueuedPromptMode, PermissionModeQueuedPrompt>(
            mode => `${mode.permissionMode}:${mode.modelSelection?.modelId ?? ''}`, { batcher: combinePermissionModeQueuedPrompts });
        const session = createMutableApiSessionClientFixture({ sessionId: scope.sessionId,
            metadata: createTestMetadata({ permissionMode: 'default', permissionModeUpdatedAt: 0,
                modelSelectionIntentV1: { v: 1, updatedAt: 1, selection: oldSelection },
                ...(oldHandoff ? { providerBindingV1: oldHandoff.sessionBindingMetadata } : {}),
            }), overrides: {
                // Home transport is the boundary; queue, metadata CAS, model
                // authorization, coordinator and native replacement stay real.
                observeProviderInputSettlement,
                enqueueSessionEventCommitted: async () => ({ persisted: true, delivered: false }),
                enqueueAgentMessageCommitted: async () => ({ persisted: true, delivered: false }),
            } });
        const permissionHandler = new ProviderEnforcedPermissionHandler(session, { logPrefix: '[ModelReplacementRecovery]' });
        const contributions = createExternalContributionFixtures(agentId);
        const completed: string[] = [];
        const failures: unknown[] = [];
        const publishedActive: string[] = [];
        const revokedActive: string[] = [];
        let replacementCleanupCount = 0;
        const replacementSelections: unknown[] = [];
        const replacementRequests: AgentSessionOpenRequest[] = [];
        const incumbentRequests: AgentSessionOpenRequest[] = [];
        let opens = 0;
        let disposeFailed = false;
        const plan = await createNativeAgentRuntimeSessionPlanFixture({
            backend: contributions.backend, agent: contributions.agent, lease: createLease(agentId),
            createSessionHostServiceOwners: () => createSessionHostServiceOwners(),
            sessionCapabilities: { open: ['create', 'resume'], delivery: ['newTurn'], cancel: false },
            // An unbound daemon launch has no managed Provider to materialize.
            ...(rearmAfterFailure ? { prepareManagedProviderBinding: async () => null } : {}),
            ...(scenario.failure === 'provider' ? {
                // This boundary returns the daemon's exact temporary credential custody.
                prepareProviderBindingReplacement: async ({ selection }) => {
                    if (!('providerConnectionId' in selection)) throw new Error('Expected the saved Provider connection');
                    replacementSelections.push(selection);
                    return {
                        handoff: createReplacementProviderHandoff(selection, ['FIXTURE_PROVIDER_MARKER']),
                        environmentOverlay: [
                            { name: 'FIXTURE_PROVIDER_MARKER', value: 'exact-successor', source: 'provider' },
                            { name: 'FIXTURE_SHARED_PROVIDER_KEY', value: switchedKey, source: 'provider' },
                        ],
                        additionalRedactionValues: [switchedKey],
                        cleanup: async () => { replacementCleanupCount += 1; },
                    };
                },
            } : {}),
            runtime: { sessions: { open: async (request, context) => {
                if (++opens === 1) incumbentRequests.push(request);
                else if (scenario.failure === 'provider') {
                    repeated.push(await Promise.all(PRINTED_KEY_FORMS.map(print => storeWhatAgentRepeats(print(switchedKey)))));
                }
                if (opens === 2 && scenario.failure === 'open') throw new Error('Native replacement open failed');
                if (opens === 2 && scenario.failure === 'permission') {
                    throw new PluginError({ code: 'agent_tool_list_unsupported', message: 'The list needs another mode', retryable: false });
                }
                if (opens === 2 && scenario.failure === 'provider') {
                    replacementRequests.push(request);
                    // The external native Agent reports the typed refusal at open.
                    throw new PluginError({ code: 'agent_startup_failed', retryable: false, details: { failureCause: {
                        code: 'agent_startup_failed', phase: 'client_start',
                        failureReason: 'authentication_required', httpStatus: 401, providerErrorCode: 'invalid_api_key',
                    } } });
                }
                const modelBinding = context.session.services.models.bind({
                    read: () => ({ models: null, currentModelId: 'old' }),
                    subscribe: () => ({ dispose() {} }),
                });
                let listener: ((event: AgentSessionRuntimeEvent) => void) | undefined;
                let sequence = 0;
                return {
                    async send(input) {
                        completed.push(input.inputIds[0]!);
                        const emit = (event: Record<string, unknown>) => listener?.({ sessionId: context.session.id,
                            emittedAtMs: ++sequence, sequence, ...event } as AgentSessionRuntimeEvent);
                        emit({ kind: 'provider-session-id', providerSessionId: 'retained-model-conversation' });
                        emit({ kind: 'input-accepted', inputIds: input.inputIds, delivery: input.delivery });
                        emit({ kind: 'turn-start', turnId: input.delivery.turnId, startedBy: 'host' });
                        emit({ kind: 'turn-complete', turnId: input.delivery.turnId });
                        return { status: 'admitted' as const };
                    },
                    watch(value) { listener = value; return { dispose() { listener = undefined; } }; },
                    async dispose() {
                        modelBinding.dispose();
                        if (scenario.failure === 'dispose' && !disposeFailed) {
                            disposeFailed = true;
                            throw new Error('Native replacement disposal failed');
                        }
                    },
                };
            } } },
            sessionInput: buildPluginSessionBindingInput({
                credentials: { token: 'synthetic', encryption: { type: 'legacy', secret: new Uint8Array([1, 2, 3]) } },
                directory: '/tmp/model-replacement-recovery', backendTarget: { kind: 'backend', backendId: agentId },
                ...(rearmAfterFailure ? { startedBy: 'daemon' } : {}),
                ...(oldHandoff ? {
                    modelSelection: { v: 1, updatedAt: 1, ref: oldSelection },
                    environmentVariables: {
                        Fixture_Provider_A_Key: 'fixture-previous-secret',
                        FIXTURE_SHARED_PROVIDER_KEY: 'fixture-previous-shared-secret',
                        FIXTURE_PROFILE_SETTING: 'fixture-profile-value',
                    },
                    unsetEnvironmentVariables: ['FIXTURE_BASE_UNSET', 'FIXTURE_PROVIDER_MARKER'],
                } : {}),
            }),
        });
        if (!plan.config.createSessionRuntime) throw new Error('Missing factory');
        const created = await plan.config.createSessionRuntime({ directory: '/tmp/model-replacement-recovery',
            metadata: session.getMetadataSnapshot() ?? {}, machineId: 'machine',
            ...(oldHandoff ? { providerBindingLaunchHandoff: oldHandoff } : {}),
            session, transcriptSession: session, messageBuffer: {}, mcpServers: {}, permissionHandler, getPermissionMode: () => 'default',
            setThinking: () => undefined, memoryRecallGuidanceEnabled: false } as never);
        const inputConsumer = createSessionProviderInputConsumer({ messageQueue: queue,
            session: createSessionProviderInputConsumerSessionAdapter(session), reconcileWhenEmpty: 'skip', refreshBeforeQueuedBatch: false });
        const initialTarget: AuthorizedSessionModelTransitionTarget = { selection: oldSelection, policy: 'restart_session',
            providerBinding: oldHandoff ? projectAgentSessionProviderBindingV1({
                metadata: oldHandoff.sessionBindingMetadata, materialization: oldHandoff.materialization,
            }) : null,
            sessionBindingMetadata: oldHandoff?.sessionBindingMetadata ?? null,
            runtimeBindingBasis: oldHandoff?.sessionBindingMetadata.runtimeBindingBasis ?? null,
            revalidateBeforeEffect: async () => true,
        };
        let readActiveTarget = () => initialTarget;
        const authorize = createSessionModelTransitionAuthorizer({ sessionId: scope.sessionId, machineId: 'machine', agentId,
            agentTargetKey, nativeModelApplyPolicy: 'restart_session', readActiveTarget: () => readActiveTarget() });
        let intentOrder = 1;
        const coordinator = createSessionModelTransitionCoordinator({ runId: 'model-replacement-run', agentTargetKey,
            ownerScope: scope, initialActiveTarget: initialTarget, initialActiveTargetConfirmed: true,
            readModelSelectionIntent: () => readSessionModelSelectionV2FromMetadata(session.getMetadataSnapshot()),
            isCurrentRun: () => !abort.signal.aborted, checkCurrentPublisherAuthority: async () => !abort.signal.aborted,
            authorize,
            publishIntent: async (selection, expected) => {
                if ('source' in selection) throw new Error('Expected this fixture to publish a V1 model selection');
                const candidate = createModelIntentMetadataCasCandidate({ selection, ownerScope: scope, nowMs: () => ++intentOrder,
                    ...(expected ? { expected: { owner: 'inactive', scope, ...expected } } : {}) });
                session.updateMetadata(current => candidate.update(current ?? createTestMetadata()));
                const state = candidate.readState();
                return { accepted: state.accepted, updatedAt: state.updatedAt ?? 0 };
            },
            applyRuntime: async target => mapRuntimeConfigUpdateOutcomeToSessionModelTransitionApplyResult(
                await created.operations.updateSessionRuntimeConfig({ modelId: target.selection.modelId })),
            publishActive: async target => { publishedActive.push(target.selection.modelId); },
            revokeActiveSelectionProof: async selection => {
                if (scenario.proofPublication === 'unavailable') throw new Error('Home proof publication unavailable');
                revokedActive.push(selection.modelId);
            },
            fencePromptAdmission: async epochId => { await inputConsumer.enforceProviderInputAdmission({ kind: 'action_required',
                reason: 'generation_pending', serviceId: 'host-runtime', groupId: 'model-transition', epochId }); },
            clearPromptAdmission: async epochId => {
                const result = await inputConsumer.clearProviderInputAdmission({ serviceId: 'host-runtime', groupId: 'model-transition', epochId });
                if (result.status !== 'cleared') throw new Error('Exact model admission was not cleared');
            },
            transferPromptAdmission: (epochId, options) => inputConsumer.runProviderInputDispatchFromAdmission({ ...options,
                admission: { kind: 'action_required', reason: 'generation_pending', serviceId: 'host-runtime', groupId: 'model-transition', epochId } }),
            readRuntimeModelId: () => created.operations.models?.read().currentModelId ?? null,
            subscribeRuntimeModelChanges: handler => {
                const subscription = created.operations.models?.subscribe(snapshot => handler(snapshot.currentModelId));
                return () => subscription?.dispose();
            },
        });
        readActiveTarget = coordinator.readActiveTarget;
        if (scenario.failure === 'provider') {
            created.operations.setRuntimeReplacementLifecycle?.({
                beforeReplacement: async () => undefined,
                readPersonalModelSelection: coordinator.readReplacementPersonalModelSelection,
                onSuccessorBound: () => undefined,
                onSuccessorUsable: async () => undefined,
            });
        }
        let ready = 0;
        queue.push({ text: 'first', localId: 'first' }, { permissionMode: 'default' });
        try {
            await runPermissionModePromptLoop({ providerName: 'Test', agentMessageType: 'codex', explicitPermissionMode: undefined,
                session, messageQueue: queue, inputConsumer, permissionHandler, runtime: created.operations,
                createOverrideSynchronizer: isStarted => createRuntimeOverrideSynchronizers({ agentTargetKey, session, isStarted,
                    runtime: createRuntimeOverrideTarget({ runtime: created.operations,
                        transitionModelSelection: (selection, source) => coordinator.submit(selection, { source }) }) }),
                transitionModelSelectionBeforePrompt: (selection, runWithActiveSelection, restartRuntime) => coordinator.submit(selection,
                    { source: 'prompt', runWithActiveSelection, restartRuntime }),
                readArmedModelSelection: coordinator.readArmedSelection,
                readActiveModelSelection: () => coordinator.readActiveTarget().selection,
                messageBuffer: new MessageBuffer(), shouldExit: () => abort.signal.aborted, getAbortSignal: () => abort.signal,
                keepAlive() {}, setThinking() {}, async sendReady() {
                    if (++ready === 1) {
                        expect(failures).toEqual([]);
                        expect(completed).toEqual(['first']);
                        if (scenario.selection === 'armed') await coordinator.submit(nextSelection, { source: 'command', applyTiming: 'next_prompt' });
                        queue.push({ text: 'failed', localId: 'failed' }, { permissionMode: scenario.failure === 'permission' ? 'yolo' : 'default',
                            ...(scenario.selection === 'explicit'
                                ? { modelSelection: scenario.failure === 'permission' ? oldSelection : nextSelection } : {}) });
                    } else if (ready === 2) {
                        expect(failures).toEqual([expect.anything()]);
                        if (scenario.failure === 'provider') {
                            expect(replacementSelections).toEqual([nextSelection]);
                            expect(replacementRequests).toMatchObject([{ kind: 'resume',
                                providerBinding: { connectionId: nextSelection.providerConnectionId, model: { id: nextSelection.modelId } },
                                launchEnvironment: { values: { FIXTURE_PROVIDER_MARKER: 'exact-successor' } },
                            }]);
                            if (oldHandoff) {
                                expect(incumbentRequests).toMatchObject([{
                                    providerBinding: { connectionId: oldConnectionId },
                                    launchEnvironment: { values: { Fixture_Provider_A_Key: 'fixture-previous-secret' } },
                                }]);
                                const successor = replacementRequests[0]?.launchEnvironment;
                                expect(successor).toMatchObject({ values: {
                                    FIXTURE_PROFILE_SETTING: 'fixture-profile-value',
                                    FIXTURE_PROVIDER_MARKER: 'exact-successor',
                                    FIXTURE_SHARED_PROVIDER_KEY: 'fixture-successor-shared-secret',
                                }, unset: ['FIXTURE_BASE_UNSET', 'FIXTURE_PROVIDER_A_KEY'] });
                                expect(Object.keys(successor?.values ?? {}).map(key => key.toUpperCase()))
                                    .not.toContain('FIXTURE_PROVIDER_A_KEY');
                            }
                            expect(failures[0]).toMatchObject({ name: 'PreTurnPromptFailure', diagnostic: {
                                details: { failureCause: { phase: 'client_start', httpStatus: 401, providerErrorCode: 'invalid_api_key' } },
                            } });
                            expect(replacementCleanupCount).toBe(1);
                        }
                        expect(opens).toBe(scenario.failure === 'dispose' ? 1 : 2);
                        if (scenario.proofPublication === 'unavailable') {
                            expect(inputConsumer.readProviderInputAdmission()).toMatchObject({ kind: 'action_required', groupId: 'model-transition' });
                            expect(await coordinator.readAppliedTarget()).toEqual({ status: 'unavailable', reason: 'reconciliation_required' });
                            expect(publishedActive).not.toContain('next');
                            abort.abort();
                            return;
                        }
                        expect(revokedActive).toEqual(['old']);
                        expect(inputConsumer.readProviderInputAdmission()).toEqual({ kind: 'admitted' });
                        expect(await coordinator.readAppliedTarget()).toEqual({ status: 'unavailable', reason: 'runtime_model_unconfirmed' });
                        expect(coordinator.readArmedSelection()).toBeNull();
                        expect(session.getMetadataSnapshot()?.modelSelectionIntentV1?.selection).toEqual(oldSelection);
                        expect(publishedActive).not.toContain('next');
                        if (rearmAfterFailure) {
                            await coordinator.submit(nextSelection, { source: 'command', applyTiming: 'next_prompt' });
                            expect(session.getMetadataSnapshot()?.modelSelectionIntentV1?.selection).toEqual(nextSelection);
                        }
                        queue.push({ text: 'later', localId: 'later' }, { permissionMode: 'default',
                            ...(rearmAfterFailure ? { modelSelection: oldSelection } : {}),
                        });
                    } else abort.abort();
                },
                currentPermissionModeUpdatedAt: 0, setCurrentPermissionMode() {}, setCurrentPermissionModeUpdatedAt() {},
                formatPromptErrorMessage: String, registerProviderAcceptedEffect: () => undefined,
                onPromptFailure: async error => { failures.push(error); },
            });
            expect(completed).toEqual(scenario.proofPublication === 'unavailable' ? ['first'] : ['first', 'later']);
            expect(opens).toBe(scenario.proofPublication === 'unavailable' || scenario.failure === 'dispose' ? 2 : 3);
            if (rearmAfterFailure) {
                expect(replacementSelections).toEqual([nextSelection]);
                expect(coordinator.readActiveTarget().selection).toEqual(oldSelection);
            }
            if (scenario.failure === 'permission') {
                // The refusal names what was refused; the model never changed.
                expect(classifyPrimarySessionRuntimeIssue({ cause: 'session_error', error: failures[0], startupPhase: 'turn_start' }))
                    .toMatchObject({ code: 'agent_tool_list_unsupported' });
                expect(observeProviderInputSettlement).toHaveBeenCalledWith(expect.objectContaining({
                    kind: 'rejected_before_effect', localId: 'failed', retryable: false,
                    diagnostic: expect.objectContaining({ code: 'agent_tool_list_unsupported' }),
                }));
                return;
            }
            expect(failures).toEqual([expect.objectContaining({ name: 'PreTurnPromptFailure', diagnostic: expect.objectContaining({
                details: expect.objectContaining({ failureCause: expect.objectContaining({ code: 'agent_startup_failed', phase: 'client_start',
                    ...(scenario.failure === 'provider' ? { httpStatus: 401, providerErrorCode: 'invalid_api_key' } : {}),
                }) }),
            }) })]);
            expect(publishedActive).not.toContain('next');
            expect(observeProviderInputSettlement).toHaveBeenCalledWith(expect.objectContaining({
                kind: 'rejected_before_effect',
                localId: 'failed',
                reason: scenario.proofPublication === 'unavailable'
                    ? 'runtime_config_blocked' : 'session_model_transition_apply_failed',
                retryable: scenario.proofPublication === 'unavailable',
            }));
            if (scenario.failure === 'provider') {
                // On the new Provider, and back on the old one: the resumed conversation may still hold the key.
                expect(repeated).toHaveLength(2);
                for (const stored of repeated.flat()) expectSecretMaskedEverywhere(stored, switchedKey);
            }
        } finally { abort.abort(); await created.operations.resetOrDisposeRuntime(); await coordinator.dispose(); }
    }));

    it('reports the Provider binding a Session was started with when it switches back to that Provider', async () => {
        const agentId = 'acme-return-to-launch-provider';
        const agentTargetKey = `backend:${agentId}`;
        const launch: ProviderBoundModelRef = { agentTargetKey, providerConnectionId: ProviderConnectionIdSchema.parse('pc_launch'), modelId: 'launch' };
        const handoff = createReplacementProviderHandoff({ agentTargetKey, providerConnectionId: 'pc_launch', modelId: 'launch' }, ['FIXTURE_PROVIDER_KEY']);
        const contributions = createExternalContributionFixtures(agentId);
        const session = createMutableApiSessionClientFixture({ sessionId: 'return-to-launch-provider',
            metadata: createTestMetadata({ permissionMode: 'default', permissionModeUpdatedAt: 0 }) });
        const opened: Array<string | null> = [];
        const plan = await createNativeAgentRuntimeSessionPlanFixture({
            backend: contributions.backend, agent: contributions.agent, lease: createLease(agentId),
            createSessionHostServiceOwners: () => createSessionHostServiceOwners(),
            sessionCapabilities: { open: ['create', 'resume'], delivery: ['newTurn'], cancel: false },
            runtime: { sessions: { open: async request => {
                opened.push(request.providerBinding?.connectionId ?? null);
                return { send: async () => ({ status: 'admitted' as const }), watch: () => ({ dispose() {} }), dispose() {} };
            } } },
            sessionInput: buildPluginSessionBindingInput({
                credentials: { token: 'synthetic', encryption: { type: 'legacy', secret: new Uint8Array([1, 2, 3]) } },
                directory: '/tmp/return-to-launch-provider', backendTarget: { kind: 'backend', backendId: agentId },
                modelSelection: { v: 1, updatedAt: 1, ref: launch },
                environmentVariables: { FIXTURE_PROVIDER_KEY: 'fixture-launch-secret' },
            }),
        });
        const createSessionRuntime = plan.config.createSessionRuntime;
        if (!createSessionRuntime) throw new Error('Missing factory');
        const reopenOn = async (ref: ProviderBoundModelRef) => {
            const created = await createSessionRuntime({ directory: '/tmp/return-to-launch-provider',
                metadata: session.getMetadataSnapshot() ?? {}, machineId: 'machine', providerBindingLaunchHandoff: handoff,
                replacementPersonalModelSelection: { v: 1, updatedAt: 2, ref },
                session, transcriptSession: session, messageBuffer: {}, mcpServers: {},
                permissionHandler: new ProviderEnforcedPermissionHandler(session, { logPrefix: '[ReturnToLaunchProvider]' }),
                getPermissionMode: () => 'default', setThinking: () => undefined, memoryRecallGuidanceEnabled: false } as never);
            await created.operations.resetOrDisposeRuntime();
            return (created as Readonly<{ admittedProviderBindingHandoff?: unknown }>).admittedProviderBindingHandoff;
        };

        const native = await reopenOn({ agentTargetKey, providerConnectionId: null, modelId: 'own' });
        const back = await reopenOn(launch);

        expect(opened).toEqual([null, 'pc_launch']);
        expect(native).toBeUndefined();
        // Without it the switch has no binding to apply and refuses the message.
        expect(back).toEqual(handoff);
    });

    it('leaves the own Provider a Session was started with for a Team model', async () => {
        const agentId = 'acme-own-provider-to-team';
        const agentTargetKey = `backend:${agentId}`;
        const launch: ProviderBoundModelRef = { agentTargetKey, providerConnectionId: ProviderConnectionIdSchema.parse('pc_launch'), modelId: 'launch' };
        const handoff = createReplacementProviderHandoff({ agentTargetKey, providerConnectionId: 'pc_launch', modelId: 'launch' }, ['FIXTURE_PROVIDER_KEY']);
        const contributions = createExternalContributionFixtures(agentId);
        const session = createMutableApiSessionClientFixture({ sessionId: 'own-provider-to-team',
            metadata: createTestMetadata({ permissionMode: 'default', permissionModeUpdatedAt: 0 }) });
        let accepted: { v: 1; slot: { kind: 'provider_model' }; resourceId: string; expectedResourceRevision: number; deliveryMode: 'brokered'; teamId: string } | undefined;
        Object.assign(session, { getAcceptedTeamCredentialBinding: () => accepted });
        const opened: unknown[] = [];
        const plan = await createNativeAgentRuntimeSessionPlanFixture({
            backend: contributions.backend, agent: contributions.agent, lease: createLease(agentId),
            createSessionHostServiceOwners: () => createSessionHostServiceOwners(),
            sessionCapabilities: { open: ['create', 'resume'], delivery: ['newTurn'], cancel: false },
            runtime: { sessions: { open: async request => {
                opened.push({ source: request.providerBinding?.source ?? request.providerBinding?.connectionId, model: request.configuration?.model.value,
                    ownKey: request.launchEnvironment?.values.FIXTURE_PROVIDER_KEY });
                return { send: async () => ({ status: 'admitted' as const }), watch: () => ({ dispose() {} }), dispose() {} };
            } } },
            // The Team's credential is prepared outside this process.
            prepareTeamCredentialProviderBinding: async request => ({
                providerBinding: { source: { kind: 'team_resource', resourceId: request.resourceId, resourceRevision: request.expectedResourceRevision },
                    upstream: { protocol: 'openai-responses', normalizedUrl: 'http://127.0.0.1:8741/v1', credential: 'apiKey' },
                    model: { id: request.modelId, name: 'Team model' }, materialization: { v: 1, kind: 'spawnEnv' } },
                environmentOverlay: [], additionalRedactionValues: [], cleanup: () => undefined,
            }),
            sessionInput: buildPluginSessionBindingInput({
                credentials: { token: 'synthetic', encryption: { type: 'legacy', secret: new Uint8Array([1, 2, 3]) } },
                directory: '/tmp/own-provider-to-team', backendTarget: { kind: 'backend', backendId: agentId },
                modelSelection: { v: 1, updatedAt: 1, ref: launch },
                environmentVariables: { FIXTURE_PROVIDER_KEY: 'fixture-launch-secret' },
            }),
        });
        const createSessionRuntime = plan.config.createSessionRuntime;
        if (!createSessionRuntime) throw new Error('Missing factory');
        const created = await createSessionRuntime({ directory: '/tmp/own-provider-to-team',
            metadata: session.getMetadataSnapshot() ?? {}, machineId: 'machine', providerBindingLaunchHandoff: handoff,
            session, transcriptSession: session, messageBuffer: {}, mcpServers: {},
            permissionHandler: new ProviderEnforcedPermissionHandler(session, { logPrefix: '[OwnProviderToTeam]' }),
            getPermissionMode: () => 'default', setThinking: () => undefined, memoryRecallGuidanceEnabled: false } as never);
        await session.updateMetadata(createModelIntentV2MetadataCasCandidate({ selection: { v: 2, updatedAt: 2, ref: {
            source: 'team_resource', resourceId: 'shared', teamId: 'team', expectedResourceRevision: 3,
            deliveryMode: 'brokered', agentTargetKey, modelId: 'team-model' } } }).update as never);
        accepted = { v: 1, slot: { kind: 'provider_model' }, resourceId: 'shared', expectedResourceRevision: 3, deliveryMode: 'brokered', teamId: 'team' };
        await created.operations.resetOrDisposeRuntime(undefined, { kind: 'create' });
        await created.operations.resetOrDisposeRuntime();

        expect(opened).toEqual([
            { source: 'pc_launch', model: 'launch', ownKey: 'fixture-launch-secret' },
            { source: { kind: 'team_resource', resourceId: 'shared', resourceRevision: 3 }, model: 'team-model', ownKey: undefined },
        ]);
    });

    it.each([
        { launched: 'own', picked: 'provider' },
        { launched: 'agent default', picked: 'provider' },
        { launched: 'provider', picked: 'own' },
    ] as const)('starts on the launched $launched model when $picked was picked while it was starting', async ({ launched }) => {
        const agentId = 'acme-pick-while-starting';
        const agentTargetKey = `backend:${agentId}`;
        const own: ProviderBoundModelRef = { agentTargetKey, providerConnectionId: null, modelId: 'own' };
        const provider: ProviderBoundModelRef = { agentTargetKey, providerConnectionId: ProviderConnectionIdSchema.parse('pc_provider'), modelId: 'provider-model' };
        const handoff = createReplacementProviderHandoff({ agentTargetKey, providerConnectionId: 'pc_provider', modelId: 'provider-model' }, ['FIXTURE_PROVIDER_KEY']);
        const contributions = createExternalContributionFixtures(agentId);
        const session = createMutableApiSessionClientFixture({ sessionId: 'pick-while-starting',
            metadata: createTestMetadata({ permissionMode: 'default', permissionModeUpdatedAt: 0,
                modelSelectionIntentV1: { v: 1, updatedAt: 2, selection: launched === 'provider' ? own : provider } }) });
        const opened: Array<Readonly<{ connection: string | null; model: string | null | undefined }>> = [];
        const plan = await createNativeAgentRuntimeSessionPlanFixture({
            backend: contributions.backend, agent: contributions.agent, lease: createLease(agentId),
            createSessionHostServiceOwners: () => createSessionHostServiceOwners(),
            sessionCapabilities: { open: ['create', 'resume'], delivery: ['newTurn'], cancel: false },
            // The daemon prepared nothing for a Provider this process was not launched with.
            prepareManagedProviderBinding: async () => null,
            runtime: { sessions: { open: async request => {
                opened.push({ connection: request.providerBinding?.connectionId ?? null, model: request.configuration.model.value });
                return { send: async () => ({ status: 'admitted' as const }), watch: () => ({ dispose() {} }), dispose() {} };
            } } },
            sessionInput: buildPluginSessionBindingInput({
                credentials: { token: 'synthetic', encryption: { type: 'legacy', secret: new Uint8Array([1, 2, 3]) } },
                directory: '/tmp/pick-while-starting', backendTarget: { kind: 'backend', backendId: agentId }, startedBy: 'daemon',
                ...(launched === 'agent default' ? {} : { modelSelection: { v: 1, updatedAt: 1, ref: launched === 'provider' ? provider : own } }),
                ...(launched === 'provider' ? { environmentVariables: { FIXTURE_PROVIDER_KEY: 'fixture-launch-secret' } } : {}),
            }),
        });
        const createSessionRuntime = plan.config.createSessionRuntime;
        if (!createSessionRuntime) throw new Error('Missing factory');

        const created = await createSessionRuntime({ directory: '/tmp/pick-while-starting',
            metadata: session.getMetadataSnapshot() ?? {}, machineId: 'machine',
            ...(launched === 'provider' ? { providerBindingLaunchHandoff: handoff } : {}),
            session, transcriptSession: session, messageBuffer: {}, mcpServers: {},
            permissionHandler: new ProviderEnforcedPermissionHandler(session, { logPrefix: '[PickWhileStarting]' }),
            getPermissionMode: () => 'default', setThinking: () => undefined, memoryRecallGuidanceEnabled: false } as never);
        await created.operations.resetOrDisposeRuntime();

        // The running switch then applies the pick, as for any later one.
        expect(opened).toEqual([launched === 'provider' ? { connection: 'pc_provider', model: 'provider-model' }
            : { connection: null, model: launched === 'own' ? 'own' : 'default' }]);
    });

    it.each(['rejected', 'unavailable', 'cancelled', 'slow_cleanup'] as const)(
        'processes the next prompt after the first is %s before a turn starts',
        async (failure) => {
            const queue = new MessageQueue2<{ permissionMode: PermissionMode }, PermissionModeQueuedPrompt>(
                (mode) => mode.permissionMode,
                { batcher: combinePermissionModeQueuedPrompts },
            );
            queue.push({ text: 'first', localId: 'first' }, { permissionMode: 'default' });
            const listeners = new Set<(event: AgentSessionRuntimeEvent) => void>();
            const delivered: string[] = [];
            let admissionCount = 0;
            let sequence = 0;
            const nativeSession: AgentSessionRuntime = {
                async send(request) {
                    if (request.inputIds[0] === 'first' && failure !== 'slow_cleanup') {
                        return { status: 'rejected', diagnostic: { code: 'not_ready', severity: 'error' }, retryable: true };
                    }
                    delivered.push(request.input.text);
                    for (const listener of listeners) {
                        listener({ sequence: ++sequence, sessionId: 'session-1', emittedAtMs: sequence,
                            kind: 'input-accepted', inputIds: request.inputIds, delivery: request.delivery });
                        listener({ sequence: ++sequence, sessionId: 'session-1', emittedAtMs: sequence,
                            kind: 'turn-start', turnId: request.delivery.turnId, startedBy: 'host' });
                        listener({ sequence: ++sequence, sessionId: 'session-1', emittedAtMs: sequence,
                            kind: 'turn-complete', turnId: request.delivery.turnId });
                    }
                    return { status: 'admitted' };
                },
                watch(listener) {
                    listeners.add(listener);
                    return { dispose: () => { listeners.delete(listener); } };
                },
                dispose: async () => undefined,
            };
            const runtime = createNativeAgentSessionOperations(
                nativeSession, 'session-1', undefined, undefined, undefined, undefined,
                undefined, {
                    // No direct control is declared or exercised by this provider-boundary fixture.
                    context: {} as AgentSessionRuntimeContext,
                    cwd: '/repo', connectedAccounts: [],
                    capabilities: { open: ['create'], delivery: ['newTurn'], cancel: false },
                    cancellation: { declared: false }, configuration: { declared: false },
                    compaction: { capability: null },
                }, undefined, [], undefined, undefined,
                async (_witness, { signal }) => {
                    if (++admissionCount === 1 && failure === 'slow_cleanup') {
                        let finishCleanup!: () => void;
                        const cleanup = new Promise<void>(resolve => { finishCleanup = resolve; });
                        const prior = spawnSupervisedPluginProcess({ command: process.execPath,
                            args: ['-e', 'setInterval(() => {}, 1000)'], env: {},
                            // OS cleanup is delayed at its real boundary, not at the queue owner.
                            terminateProcessTree: async child => {
                                await cleanup;
                                const exited = once(child, 'exit');
                                child.kill('SIGKILL');
                                await exited;
                            },
                        });
                        try {
                            vi.useFakeTimers();
                            const disposal = prior.dispose();
                            void disposal.catch(() => undefined);
                            await vi.advanceTimersByTimeAsync(5_001);
                            vi.useRealTimers();
                            finishCleanup();
                            await disposal;
                        } finally {
                            vi.useRealTimers();
                            finishCleanup();
                            await prior.handle.wait();
                        }
                    } else if (admissionCount === 1 && failure !== 'rejected') {
                        if (failure === 'unavailable') {
                            throw createNativeAgentSessionEffectBoundaryError('authority_unavailable_before_effect');
                        }
                        queueMicrotask(() => { void runtime.cancelTurn(); });
                        await new Promise<void>((_resolve, reject) => {
                            signal.addEventListener('abort', () => reject(signal.reason), { once: true });
                        });
                    }
                    return { status: 'admitted' };
                },
            );
            const abort = new AbortController();
            let readyCount = 0;
            // Server transport boundary; the prompt loop and native lifecycle owner stay real.
            const session = createMutableApiSessionClientFixture({
                sessionId: 'session-1',
                metadata: createTestMetadata({ permissionMode: 'default', permissionModeUpdatedAt: 0 }),
                overrides: {
                    enqueueSessionEventCommitted: async () => ({ persisted: true, delivered: false }),
                    enqueueAgentMessageCommitted: async () => ({ persisted: true, delivered: false }),
                    getLastObservedMessageSeq: () => 0,
                    ensureMetadataSnapshot: async () => createTestMetadata({ permissionMode: 'default', permissionModeUpdatedAt: 0 }),
                },
            });
            const loop = runPermissionModePromptLoop({
                providerName: 'Test Agent', agentMessageType: 'codex', explicitPermissionMode: undefined,
                session,
                messageQueue: queue,
                permissionHandler: { setPermissionMode: vi.fn(), reset: vi.fn() },
                runtime,
                createOverrideSynchronizer: () => ({ syncFromMetadata: () => undefined, flushPendingAfterStart: async () => undefined }),
                messageBuffer: new MessageBuffer(),
                shouldExit: () => abort.signal.aborted,
                getAbortSignal: () => abort.signal,
                keepAlive: vi.fn(), setThinking: vi.fn(),
                sendReady: async () => {
                    if (++readyCount === 1) queue.push({ text: 'second', localId: 'second' }, { permissionMode: 'default' });
                    else abort.abort();
                },
                currentPermissionModeUpdatedAt: 0,
                setCurrentPermissionMode: vi.fn(), setCurrentPermissionModeUpdatedAt: vi.fn(),
                formatPromptErrorMessage: String,
                resolveFreshSessionSystemPrompt: async () => 'SESSION_PLAN',
                registerProviderAcceptedEffect: () => undefined,
            });
            try {
                await loop;
                expect(delivered).toEqual(failure === 'slow_cleanup'
                    ? ['SESSION_PLAN\n\nfirst', 'SESSION_PLAN\n\nsecond']
                    : ['SESSION_PLAN\n\nsecond']);
            } finally {
                abort.abort();
                await runtime.resetOrDisposeRuntime();
                await loop.catch(() => undefined);
            }
        },
    );
});

it('hands over the claimed input when final authorization finds a newer connected-account pool', async () => {
    const abort = new AbortController();
    const authorization = Promise.withResolvers<void>();
    const resumedPreparation = Promise.withResolvers<void>();
    const queue = new MessageQueue2<PermissionModeQueuedPromptMode, PermissionModeQueuedPrompt>(mode => mode.permissionMode,
        { batcher: combinePermissionModeQueuedPrompts });
    const durableInput = { known: true as const, pendingCount: 1, pendingBlockedCount: 0, pendingVersion: 1 };
    const markDispatched = vi.fn();
    const session = createMutableApiSessionClientFixture({ sessionId: 'session-1',
        metadata: createTestMetadata({ permissionMode: 'default', permissionModeUpdatedAt: 0 }),
        overrides: { markPendingProviderInputDispatched: markDispatched },
    });
    const consumer = createSessionProviderInputConsumer({ messageQueue: queue, session: {
        waitForMetadataUpdate: () => new Promise<boolean>(() => {}),
        getPendingQueueState: () => durableInput, readPendingQueueStateForLiveWork: async () => durableInput,
        holdsOnlyUndispatchedProviderInput: ids => ids.join() === 'offline-message' && markDispatched.mock.calls.length === 0,
    } });
    const vendor = vi.fn<AgentSessionRuntime['send']>();
    const runtime = createNativeAgentSessionOperations({
        send: vendor, watch: () => ({ dispose() {} }), dispose: async () => undefined,
    }, 'session-1', undefined, undefined, undefined, undefined, undefined, {
        context: {} as AgentSessionRuntimeContext,
        cwd: '/repo', connectedAccounts: [],
        capabilities: { open: ['create'], delivery: ['newTurn'], cancel: false },
        cancellation: { declared: false }, configuration: { declared: false }, compaction: { capability: null },
    }, undefined, [], undefined, undefined, async () => {
        authorization.resolve();
        await resumedPreparation.promise;
        // The daemon RPC is the process boundary. Its pool decision is tested at the daemon.
        throw Object.assign(createNativeAgentSessionEffectBoundaryError('authority_unavailable_before_effect'), {
            failureCause: { code: 'connected_service_pool_reconciliation_pending', phase: 'turn_start', failureReason: 'unknown', retryable: true },
        });
    });
    const failures: unknown[] = [];
    queue.push({ text: 'birch', localId: 'offline-message' }, { permissionMode: 'default' });
    const loop = runPermissionModePromptLoop({
        providerName: 'Test Agent', agentMessageType: 'codex', explicitPermissionMode: undefined, session, messageQueue: queue,
        inputConsumer: consumer, runtime, permissionHandler: { setPermissionMode() {}, reset() {} },
        createOverrideSynchronizer: () => ({ syncFromMetadata() {}, async flushPendingAfterStart() {} }),
        messageBuffer: new MessageBuffer(), shouldExit: () => abort.signal.aborted, getAbortSignal: () => abort.signal,
        keepAlive() {}, setThinking() {}, sendReady() {},
        currentPermissionModeUpdatedAt: 0, setCurrentPermissionMode() {}, setCurrentPermissionModeUpdatedAt() {},
        formatPromptErrorMessage: String, registerProviderAcceptedEffect() {},
        onPromptFailure: async error => { failures.push(error); },
    });
    try {
        await authorization.promise;
        expect(queue.size()).toBe(0);
        resumedPreparation.resolve();
        expect(markDispatched).not.toHaveBeenCalled();
        await vi.waitFor(async () => {
            await expect(consumer.readLiveWork({ forHandover: true })).resolves.toMatchObject({ input: 'settled' });
        });
        expect(vendor).not.toHaveBeenCalled();
        expect(failures).toEqual([]);
    } finally {
        resumedPreparation.resolve();
        abort.abort();
        await loop;
        await runtime.resetOrDisposeRuntime();
    }
});

it.each(['admission', 'runtime_event', 'clear', 'daemon_restart', 'daemon_restart_bump', 'daemon_restart_model_removed', 'daemon_restart_access_removed'] as const)('reopens the retained Team broker job after two turns, withdrawal and restoration (%s)', async (recoveryPath) => {
    const refusalDelivery = recoveryPath === 'runtime_event' ? 'runtime_event' : 'admission';
    const daemonRestart = recoveryPath.startsWith('daemon_restart');
    const reopenRefusal = recoveryPath === 'daemon_restart_model_removed' ? 'model_not_allowed'
        : recoveryPath === 'daemon_restart_access_removed' ? 'access_removed' : null;
    // A daemon identity restart keeps access but ends the predecessor's
    // broker endpoint; its successor refuses the retained runtime typed.
    let daemonRestartedWithoutReopen = false;
    // Home's fresh binding admission is the boundary a reopen crosses.
    let bindingAdmissions = 0;
    let rejectReopen = false;
    const abort = new AbortController();
    const agentId = 'acme-team-recovery';
    const contributions = createExternalContributionFixtures(agentId);
    const queue = new MessageQueue2<{ permissionMode: PermissionMode }, PermissionModeQueuedPrompt>(mode => mode.permissionMode,
        { batcher: combinePermissionModeQueuedPrompts });
    const session = createMutableApiSessionClientFixture({ sessionId: 'session-1',
        metadata: createTestMetadata({ permissionMode: 'default', permissionModeUpdatedAt: 0 }), overrides: {
            enqueueSessionEventCommitted: async () => ({ persisted: true, delivered: false }),
            enqueueAgentMessageCommitted: async () => ({ persisted: true, delivered: false }),
        } });
    const permissionHandler = new ProviderEnforcedPermissionHandler(session, { logPrefix: '[TeamRecovery]' });
    let revision = 4;
    let available = true;
    let index = 0;

    const admittedRevisions: number[] = [];
    const sealedNames: Array<readonly [string, string | undefined]> = [];
    const completed: string[] = [];
    const opens: string[] = [];
    const failures: unknown[] = [];
    const plan = await createNativeAgentRuntimeSessionPlanFixture({
        backend: contributions.backend, agent: { ...contributions.agent,
            richDefinition: { ...contributions.agent.richDefinition, definition: {
                ...contributions.agent.richDefinition.definition,
                providerRequirements: AgentProviderRequirementsV1Schema.parse({
                    acceptsProtocols: ['openai-responses'], required: {},
                    credentialSupport: { supportsNoAuth: true, apiKeyTransports: [] },
                    authIsolation: { suppressConnectedServiceIds: [], ownedEnvKeys: [] },
                    materialization: 'spawnEnv', applyPolicy: 'next_prompt', supportsFreeformModelIds: true,
                }),
            } },
        }, lease: createLease(agentId),
        createSessionHostServiceOwners: () => createSessionHostServiceOwners(),
        // Daemon new-turn admission is an RPC boundary; the host path beneath it is real.
        authorizeNewTurn: async witness => {
            sealedNames.push([witness.inputId, witness.sealedGitIdentityV1]);
            if (!available && refusalDelivery === 'admission') throw new SessionTurnPublicationRejectedError({
                code: 'session_team_credential_binding_rejected', reason: 'access_removed' });
            if (daemonRestartedWithoutReopen) throw Object.assign(createNativeAgentSessionEffectBoundaryError('authority_unavailable_before_effect'), {
                failureCause: { code: 'team_credential_binding_not_current', phase: 'turn_start', failureReason: 'unknown', retryable: true } });
            return { status: 'admitted' };
        },
        // Daemon RPC is the process boundary. A fresh open uses its current catalog,
        // while each external Agent below retains the signed job it received.
        prepareTeamCredentialProviderBinding: async () => {
            bindingAdmissions++;
            if (rejectReopen && reopenRefusal) {
                throw new SessionTeamCredentialLaunchUnavailableError(reopenRefusal);
            }
            if (!available) throw new Error('resource_forbidden');
            daemonRestartedWithoutReopen = false;
            admittedRevisions.push(revision);
            return { providerBinding: { source: { kind: 'team_resource', resourceId: 'resource', resourceRevision: revision },
                model: { id: 'model', name: 'Model' }, materialization: { v: 1, kind: 'spawnEnv' },
                upstream: { protocol: 'openai-responses', normalizedUrl: 'http://127.0.0.1:8741/v1', credential: 'apiKey' } },
                environmentOverlay: [], additionalRedactionValues: [], cleanup: () => undefined };
        },
        runtime: { sessions: { open: async (request) => {
            opens.push(request.kind);
            const admittedRevision = request.providerBinding?.source?.kind === 'team_resource'
                ? request.providerBinding.source.resourceRevision : -1;
            let listener: ((event: AgentSessionRuntimeEvent) => void) | undefined;
            let sequence = 0;
            const emit = (event: Record<string, unknown>) => listener?.({ sessionId: 'session-1',
                emittedAtMs: ++sequence, sequence, ...event } as AgentSessionRuntimeEvent);
            return {
                send: async input => {
                    emit({ kind: 'provider-session-id', providerSessionId: 'provider-conversation' });
                    emit({ kind: 'input-accepted', inputIds: input.inputIds, delivery: input.delivery });
                    emit({ kind: 'turn-start', turnId: input.delivery.turnId, startedBy: 'host' });
                    if (!available) {
                        const refusal = new SessionTurnPublicationRejectedError({ code: 'session_team_credential_binding_rejected', reason: 'access_removed' });
                        emit({ kind: 'turn-failed', turnId: input.delivery.turnId, diagnostic: {
                            code: refusal.failureCause.code, severity: 'error', details: { v: 1, failureCause: refusal.failureCause } } });
                    } else if (admittedRevision !== revision) {
                        emit({ kind: 'turn-failed', turnId: input.delivery.turnId,
                            diagnostic: { code: 'operation_not_current', severity: 'error' } });
                    } else {
                        completed.push(input.inputIds[0]!);
                        emit({ kind: 'turn-complete', turnId: input.delivery.turnId });
                    }
                    return { status: 'admitted' as const };
                },
                watch(value) { listener = value; return { dispose() { listener = undefined; } }; },
                dispose: async () => undefined,
            };
        } } },
        sessionInput: buildPluginSessionBindingInput({
            credentials: { token: 'synthetic', encryption: { type: 'legacy', secret: new Uint8Array([1, 2, 3]) } },
            directory: '/tmp/team-recovery', backendTarget: { kind: 'backend', backendId: agentId },
            modelSelection: { v: 1, updatedAt: 1, ref: { agentTargetKey: 'backend:' + agentId, providerConnectionId: null, modelId: 'model' } },
            teamCredentialBindings: [{ v: 1, slot: { kind: 'provider_model' }, resourceId: 'resource', teamId: 'team',
                expectedResourceRevision: 4, deliveryMode: 'brokered' }],
        }),
    });
    if (!plan.config.createSessionRuntime) throw new Error('Missing factory');
    const created = await plan.config.createSessionRuntime({ directory: '/tmp/team-recovery', metadata: {}, machineId: 'machine',
        session, transcriptSession: {}, messageBuffer: {}, mcpServers: {}, permissionHandler, getPermissionMode: () => 'default',
        setThinking: () => undefined, memoryRecallGuidanceEnabled: false } as never);
    queue.push({ text: 'first', localId: 'first', sealedGitIdentityV1: 'sealed-name' }, { permissionMode: 'default' });
    try {
        await runPermissionModePromptLoop({ providerName: 'Test', agentMessageType: 'codex', explicitPermissionMode: undefined, session, messageQueue: queue,
            permissionHandler, runtime: created.operations,
            createOverrideSynchronizer: () => ({ syncFromMetadata() {}, async flushPendingAfterStart() {} }),
            messageBuffer: new MessageBuffer(), shouldExit: () => abort.signal.aborted, getAbortSignal: () => abort.signal,
            keepAlive() {}, setThinking() {}, sendReady() {
                index++;
                if (index === 1) expect(sealedNames).toEqual([['first', 'sealed-name']]);
                if (index === 2) expect(sealedNames[1]).toEqual(['second', undefined]);
                if (index === 2 && daemonRestart) {
                    daemonRestartedWithoutReopen = true;
                    bindingAdmissions = 0;
                    if (recoveryPath !== 'daemon_restart') revision = 5;
                    rejectReopen = reopenRefusal !== null;
                } else if (index === 2) { revision = 5; available = false; }
                if (index === 3 && !daemonRestart) { revision = 6; available = true; }
                const prompts = recoveryPath === 'clear'
                    ? ['first', 'second', 'withdrawn', '/clear', 'restored']
                    : daemonRestart ? ['first', 'second', 'after-restart']
                    : ['first', 'second', 'withdrawn', 'restored'];
                if (index === prompts.length) { abort.abort(); return; }
                const text = prompts[index]!;
                queue.push({ text, localId: text === '/clear' ? 'clear' : text }, { permissionMode: 'default' });
            }, currentPermissionModeUpdatedAt: 0, setCurrentPermissionMode() {}, setCurrentPermissionModeUpdatedAt() {},
            formatPromptErrorMessage: String, registerProviderAcceptedEffect: () => undefined,
            onPromptFailure: async error => { failures.push(error); },
        });
        if (daemonRestart) {
            expect(bindingAdmissions).toBe(1);
            if (reopenRefusal) {
                expect(completed).toEqual(['first', 'second']);
                expect(failures).toHaveLength(1);
                const issue = classifyPrimarySessionRuntimeIssue({ cause: 'session_error', error: failures[0], startupPhase: 'turn_start' });
                expect(issue).toMatchObject({ code: reopenRefusal, source: 'team_credential',
                    failureCause: { code: reopenRefusal } });
                expect(opens).toEqual(['create']);
            } else {
                expect(completed).toEqual(['first', 'second', 'after-restart']);
                expect(failures).toEqual([]);
                expect(admittedRevisions).toEqual([4, revision]);
                expect(opens).toEqual(['create', 'resume']);
            }
        } else {
            expect(completed).toEqual(['first', 'second', 'restored']);
            expect(admittedRevisions).toEqual([4, 6]);
            // A runtime diagnostic is already surfaced; an admission throw is published by the loop.
            expect(failures).toHaveLength(refusalDelivery === 'admission' ? 1 : 0);
            expect(opens).toEqual(['create', recoveryPath === 'clear' ? 'create' : 'resume']);
        }
    } finally { abort.abort(); await created.operations.resetOrDisposeRuntime(); }
});
