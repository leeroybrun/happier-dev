import { describe, expect, it } from 'vitest';
import { createSessionFixture } from '@/dev/testkit/fixtures/sessionFixtures';

import type { Message, ToolCallMessage } from "@happier-dev/session-core/messages";
import type { MessageMeta } from "@happier-dev/session-core/messages";
import { deriveSessionSubagents } from './deriveSessionSubagents';
import { deriveSessionSubagentActivityPreview } from './deriveSessionSubagentActivityPreview';
import { resolveToolTranscriptSidechainId } from '@/components/tools/shell/views/resolveToolTranscriptSidechainId';

function createToolMessage(params: {
    id: string;
    name: string;
    state: 'running' | 'completed' | 'error';
    seq?: number;
    createdAt?: number;
    input?: any;
    result?: any;
    toolExtras?: Record<string, unknown>;
}): ToolCallMessage {
    const now = typeof params.createdAt === 'number' ? params.createdAt : Date.now();
    return {
        kind: 'tool-call',
        id: params.id,
        ...(typeof params.seq === 'number' ? { seq: params.seq } : {}),
        localId: null,
        createdAt: now,
        tool: {
            name: params.name,
            state: params.state,
            input: params.input ?? {},
            createdAt: now,
            startedAt: now,
            completedAt: params.state === 'running' ? null : now + 1,
            description: null,
            ...(params.result !== undefined ? { result: params.result } : {}),
            ...(params.toolExtras ?? {}),
        },
        children: [],
    };
}

function createUserTextMessage(params: { id: string; text: string; seq?: number; meta?: MessageMeta }): Message {
    return {
        kind: 'user-text',
        id: params.id,
        ...(typeof params.seq === 'number' ? { seq: params.seq } : {}),
        localId: null,
        createdAt: Date.now(),
        text: params.text,
        ...(params.meta ? { meta: params.meta } : {}),
    } as Message;
}

function deriveSubagents(params: {
    session: any;
    messages: readonly Message[];
    activeExecutionRuns?: readonly { runId: string; status?: string | null }[];
    nowMs?: number;
}) {
    return deriveSessionSubagents(params);
}

describe('deriveSessionSubagents', () => {
    it('binds a proven native child turn to its transcript and preserves explicit interruption', () => {
        const message = createToolMessage({ id: 'native', name: 'SubAgent', state: 'completed', toolExtras: { id: JSON.stringify(['child', 'turn-1']) }, input: { sidechainId: 'child', threadId: 'child', providerTurnId: 'turn-1' }, result: { sidechainId: 'child', status: 'interrupted' } });
        expect(deriveSessionSubagents({ session: createSessionFixture({ metadata: { path: '/repo', host: 'test', flavor: 'codex' } }), messages: [message] })[0]).toMatchObject({ status: 'cancelled', transcript: { sidechainId: 'child' } });
    });

    it('preserves interruption from an error-shaped native occurrence result', () => {
        const sidechainId = JSON.stringify(['thread-resumed-child', 'child-first']);
        const message = createToolMessage({ id: 'native-error', name: 'SubAgent', state: 'error',
            toolExtras: { id: sidechainId },
            input: { threadId: 'thread-resumed-child', providerTurnId: 'child-first', sidechainId },
            result: { threadId: 'thread-resumed-child', providerTurnId: 'child-first', sidechainId, status: 'interrupted' },
        });
        expect(deriveSessionSubagents({ session: createSessionFixture({ metadata: { path: '/repo', host: 'test', flavor: 'codex' } }), messages: [message] })[0])
            .toMatchObject({ status: 'cancelled', transcript: { sidechainId, toolId: sidechainId } });
    });

    it('opens the exact resumed native occurrence while retaining its completed history', () => {
        const firstSidechainId = JSON.stringify(['thread-resumed-child', 'child-first']);
        const resumedSidechainId = JSON.stringify(['thread-resumed-child', 'child-resumed']);
        const first = createToolMessage({ id: 'native-first', name: 'SubAgent', state: 'completed', seq: 1,
            toolExtras: { id: firstSidechainId },
            input: { threadId: 'thread-resumed-child', providerTurnId: 'child-first', sidechainId: firstSidechainId },
            result: { threadId: 'thread-resumed-child', providerTurnId: 'child-first', sidechainId: firstSidechainId, status: 'completed' },
        });
        const resumed = createToolMessage({ id: 'native-resumed', name: 'SubAgent', state: 'running', seq: 2,
            toolExtras: { id: resumedSidechainId },
            input: { threadId: 'thread-resumed-child', providerTurnId: 'child-resumed', sidechainId: resumedSidechainId },
        });
        const reducerState = { sidechains: new Map([
            [firstSidechainId, [{ text: 'First turn output' }]],
            [resumedSidechainId, [{ text: 'Resumed turn output' }]],
        ]) };
        for (const messages of [[first, resumed], [resumed, first]]) {
            const rows = deriveSessionSubagents({ session: createSessionFixture({ metadata: { path: '/repo', host: 'test', flavor: 'codex' } }), messages });
            expect(rows).toHaveLength(2);
            const current = rows.filter((row) => row.status === 'running');
            expect(current).toHaveLength(1);
            expect(current[0]?.transcript).toMatchObject({ sidechainId: resumedSidechainId, toolId: resumedSidechainId });
            expect(resolveToolTranscriptSidechainId({ tool: resumed.tool, normalizedToolName: 'SubAgent' })).toBe(resumedSidechainId);
            expect(deriveSessionSubagentActivityPreview({ subagent: current[0]!, reducerState })).toBe('Resumed turn output');
            const history = rows.find((row) => row.status === 'succeeded');
            expect(history?.transcript.sidechainId).toBe(firstSidechainId);
            expect(deriveSessionSubagentActivityPreview({ subagent: history!, reducerState })).toBe('First turn output');
        }
    });

    it('projects the newest native turn of a retained child independently of transcript input order', () => {
        const oldTurn = createToolMessage({ id: 'old', name: 'SubAgent', state: 'completed', toolExtras: { id: JSON.stringify(['child', 'turn-1']) }, input: { sidechainId: 'child' }, result: { sidechainId: 'child', status: 'completed' } });
        oldTurn.createdAt = 1_000;
        const newTurn = createToolMessage({ id: 'new', name: 'SubAgent', state: 'running', toolExtras: { id: JSON.stringify(['child', 'turn-2']) }, input: { sidechainId: 'child' } });
        newTurn.createdAt = 5_000;
        for (const messages of [[oldTurn, newTurn], [newTurn, oldTurn]]) {
            const rows = deriveSessionSubagents({ session: createSessionFixture({ metadata: { path: '/repo', host: 'test', flavor: 'codex' } }), messages });
            expect(rows).toHaveLength(1);
            expect(rows[0]).toMatchObject({ status: 'running', transcript: { sidechainId: 'child', toolId: JSON.stringify(['child', 'turn-2']) } });
        }
    });


    it('derives running execution run subagents with control capabilities', async () => {
        const subagents = await deriveSubagents({
            session: { metadata: { flavor: 'claude' } },
            messages: [
                createToolMessage({
                    id: 'message_run_1',
                    name: 'SubAgentRun',
                    state: 'running',
                    input: { runId: 'run_1', display: { title: 'Reviewer A' } },
                    result: { sidechainId: 'subagent_run_1' },
                    toolExtras: { id: 'tool_subagent_run_1' },
                }),
            ],
        });

        expect(subagents).toEqual(
            expect.arrayContaining([
                expect.objectContaining({
                    id: 'execution_run:run_1',
                    kind: 'execution_run',
                    status: 'running',
                    display: expect.objectContaining({ title: 'Reviewer A' }),
                    transcript: expect.objectContaining({
                        sidechainId: 'subagent_run_1',
                        toolMessageRouteId: 'message_run_1',
                        toolId: 'tool_subagent_run_1',
                    }),
                    recipient: expect.objectContaining({ kind: 'execution_run', runId: 'run_1' }),
                    capabilities: expect.objectContaining({
                        canOpen: true,
                        canSend: true,
                        canStop: true,
                        canOpenAdvancedRun: true,
                    }),
                }),
            ]),
        );
    });

    it('derives claude teammate subagents with sidechain routing and send capability', async () => {
        const subagents = await deriveSubagents({
            session: { metadata: { flavor: 'claude' } },
            messages: [
                createToolMessage({
                    id: 'message_team_create',
                    name: 'AgentTeamCreate',
                    state: 'completed',
                    input: { team_name: 'probe' },
                }),
                createToolMessage({
                    id: 'message_task_spawn',
                    name: 'Task',
                    state: 'running',
                    input: { team_name: 'probe', name: 'alpha' },
                    result: { tool_use_result: { status: 'teammate_spawned', agent_id: 'alpha@probe', team_name: 'probe', name: 'alpha' } },
                    toolExtras: { id: 'tool_task_alpha' },
                }),
            ],
        });

        expect(subagents).toEqual(
            expect.arrayContaining([
                expect.objectContaining({
                    id: 'agent_team_member:probe:alpha@probe',
                    kind: 'agent_team_member',
                    status: 'running',
                    display: expect.objectContaining({
                        title: 'alpha',
                        groupKey: 'probe',
                        groupLabel: 'probe',
                    }),
                    transcript: expect.objectContaining({
                        sidechainId: 'tool_task_alpha',
                        toolMessageRouteId: 'message_task_spawn',
                        toolId: 'tool_task_alpha',
                    }),
                    recipient: expect.objectContaining({
                        kind: 'agent_team_member',
                        teamId: 'probe',
                        memberId: 'alpha@probe',
                    }),
                    capabilities: expect.objectContaining({
                        canOpen: true,
                        canSend: true,
                        canDelete: true,
                    }),
                }),
            ]),
        );
    });

    it('does not lend a legacy bundled flavor label or team behavior to an external Agent owner', async () => {
        const subagents = await deriveSubagents({
            session: {
                metadata: {
                    flavor: 'claude',
                    machineId: 'machine-external',
                    runtimeDescriptorV1: { v: 1, agentId: 'acme.agent', agent: {} },
                },
            },
            messages: [
                createToolMessage({
                    id: 'message_external_agent',
                    name: 'Agent',
                    state: 'running',
                    input: { name: 'worker' },
                    toolExtras: { id: 'tool_external_agent' },
                }),
            ],
        });

        expect(subagents).toHaveLength(1);
        expect(subagents[0]).toMatchObject({
            kind: 'subagent_sidechain',
            display: { title: 'worker' },
        });
        expect(subagents[0]?.display).not.toHaveProperty('providerLabel');
    });

    it('keeps a newly launched Claude teammate visible from subagent_launch.v1 meta even after the session already has team tool history', async () => {
        const subagents = await deriveSubagents({
            session: { metadata: { flavor: 'claude' } },
            messages: [
                createToolMessage({
                    id: 'message_team_create',
                    name: 'AgentTeamCreate',
                    state: 'completed',
                    input: { team_name: 'probe' },
                    result: { ok: true },
                }),
                createToolMessage({
                    id: 'message_task_spawn',
                    name: 'Task',
                    state: 'completed',
                    input: { team_name: 'probe', name: 'alpha' },
                    result: { tool_use_result: { status: 'teammate_spawned', agent_id: 'alpha@probe', team_name: 'probe', name: 'alpha' } },
                    toolExtras: { id: 'tool_task_alpha' },
                }),
                createUserTextMessage({
                    id: 'message_member_launch',
                    text: 'Launch teammate gamma',
                    meta: {
                        happier: {
                            kind: 'subagent_launch.v1',
                            payload: {
                                kind: 'agent_team_member_create',
                                teamId: 'probe',
                                memberLabel: 'gamma',
                                instructions: 'Investigate gamma and reply.',
                                runInBackground: true,
                            },
                        },
                    },
                }),
            ],
        });

        expect(subagents).toEqual(
            expect.arrayContaining([
                expect.objectContaining({
                    id: 'agent_team_member:probe:gamma@probe',
                    kind: 'agent_team_member',
                    status: 'running',
                    display: expect.objectContaining({
                        title: 'gamma',
                        groupKey: 'probe',
                    }),
                    recipient: expect.objectContaining({
                        kind: 'agent_team_member',
                        teamId: 'probe',
                        memberId: 'gamma@probe',
                        memberLabel: 'gamma',
                    }),
                    capabilities: expect.objectContaining({
                        canOpen: false,
                        canSend: true,
                        canDelete: true,
                    }),
                }),
            ]),
        );
    });

    it('keeps the spawn tool route as the canonical full-open target for claude teammates', async () => {
        const subagents = await deriveSubagents({
            session: { metadata: { flavor: 'claude' } },
            messages: [
                createToolMessage({
                    id: 'message_team_create',
                    name: 'AgentTeamCreate',
                    state: 'completed',
                    input: { team_name: 'probe' },
                }),
                createToolMessage({
                    id: 'message_task_spawn',
                    name: 'Task',
                    state: 'running',
                    input: { team_name: 'probe', name: 'alpha' },
                    result: { tool_use_result: { status: 'teammate_spawned', agent_id: 'alpha@probe', team_name: 'probe', name: 'alpha' } },
                    toolExtras: { id: 'tool_task_alpha' },
                }),
                createToolMessage({
                    id: 'message_agent_descendant',
                    name: 'Agent',
                    state: 'running',
                    input: { team_name: 'probe', name: 'alpha' },
                    result: { status: 'running' },
                    toolExtras: { id: 'tool_agent_descendant' },
                }),
            ],
        });

        expect(subagents).toEqual(
            expect.arrayContaining([
                expect.objectContaining({
                    id: 'agent_team_member:probe:alpha@probe',
                    transcript: expect.objectContaining({
                        toolMessageRouteId: 'message_task_spawn',
                        toolId: 'tool_task_alpha',
                        sidechainId: 'tool_task_alpha',
                    }),
                }),
            ]),
        );
    });

    it('upgrades a claude teammate route from a descendant agent tool to the later spawn task route', async () => {
        const subagents = await deriveSubagents({
            session: { metadata: { flavor: 'claude' } },
            messages: [
                createToolMessage({
                    id: 'message_team_create',
                    name: 'AgentTeamCreate',
                    state: 'completed',
                    input: { team_name: 'probe' },
                }),
                createToolMessage({
                    id: 'message_agent_descendant',
                    name: 'Agent',
                    state: 'running',
                    input: { team_name: 'probe', name: 'alpha' },
                    result: { status: 'running' },
                    toolExtras: { id: 'tool_agent_descendant' },
                }),
                createToolMessage({
                    id: 'message_task_spawn',
                    name: 'Task',
                    state: 'running',
                    input: { team_name: 'probe', name: 'alpha' },
                    result: { tool_use_result: { status: 'teammate_spawned', agent_id: 'alpha@probe', team_name: 'probe', name: 'alpha' } },
                    toolExtras: { id: 'tool_task_alpha' },
                }),
            ],
        });

        expect(subagents).toEqual(
            expect.arrayContaining([
                expect.objectContaining({
                    id: 'agent_team_member:probe:alpha@probe',
                    transcript: expect.objectContaining({
                        toolMessageRouteId: 'message_task_spawn',
                        toolId: 'tool_task_alpha',
                        sidechainId: 'tool_task_alpha',
                    }),
                }),
            ]),
        );
    });

    it('keeps the explicit spawn task route when later teammate task activity appears', async () => {
        const subagents = await deriveSubagents({
            session: { metadata: { flavor: 'claude' } },
            messages: [
                createToolMessage({
                    id: 'message_team_create',
                    name: 'AgentTeamCreate',
                    state: 'completed',
                    input: { team_name: 'probe' },
                }),
                createToolMessage({
                    id: 'message_task_spawn',
                    name: 'Task',
                    state: 'running',
                    input: { team_name: 'probe', name: 'alpha' },
                    result: { tool_use_result: { status: 'teammate_spawned', agent_id: 'alpha@probe', team_name: 'probe', name: 'alpha' } },
                    toolExtras: { id: 'tool_task_spawn' },
                }),
                createToolMessage({
                    id: 'message_task_descendant',
                    name: 'Task',
                    state: 'running',
                    input: { team_name: 'probe', name: 'alpha', prompt: 'follow-up work' },
                    result: { status: 'running' },
                    toolExtras: { id: 'tool_task_descendant' },
                }),
            ],
        });

        expect(subagents).toEqual(
            expect.arrayContaining([
                expect.objectContaining({
                    id: 'agent_team_member:probe:alpha@probe',
                    transcript: expect.objectContaining({
                        toolMessageRouteId: 'message_task_spawn',
                        toolId: 'tool_task_spawn',
                        sidechainId: 'tool_task_spawn',
                    }),
                }),
            ]),
        );
    });

    it('derives generic SubAgent sidechains as monitor-only subagents when they are not execution runs or claude teammates', async () => {
        const subagents = await deriveSubagents({
            session: { metadata: { flavor: 'codex' } },
            messages: [
                createToolMessage({
                    id: 'message_task_generic',
                    name: 'SubAgent',
                    state: 'running',
                    input: { prompt: 'Search the repo' },
                    result: { status: 'running' },
                    toolExtras: { id: 'tool_task_generic' },
                }),
            ],
        });

        expect(subagents).toEqual(
            expect.arrayContaining([
                expect.objectContaining({
                    id: 'subagent_sidechain:tool_task_generic',
                    kind: 'subagent_sidechain',
                    status: 'running',
                    display: expect.objectContaining({
                        providerLabel: 'Codex',
                    }),
                    transcript: expect.objectContaining({
                        sidechainId: 'tool_task_generic',
                        toolMessageRouteId: 'tool:tool_task_generic',
                        toolId: 'tool_task_generic',
                    }),
                    recipient: null,
                    capabilities: expect.objectContaining({
                        canOpen: true,
                        canSend: false,
                        canStop: false,
                        canDelete: false,
                    }),
                }),
            ]),
        );
    });

    it('prefers a pending permission tool route for generic subagents until the provider sidechain can proceed', async () => {
        const subagents = await deriveSubagents({
            session: { metadata: { flavor: 'opencode' } },
            messages: [
                createToolMessage({
                    id: 'message_permission_generic',
                    name: 'task',
                    state: 'running',
                    input: {
                        permission: 'task',
                        patterns: ['general'],
                        always: ['*'],
                        metadata: {
                            description: 'Run pwd',
                            subagent_type: 'general',
                        },
                    },
                    toolExtras: {
                        id: 'per_subagent_1',
                        permission: {
                            id: 'per_subagent_1',
                            status: 'pending',
                            kind: 'permission',
                        },
                    },
                }),
                createToolMessage({
                    id: 'message_task_generic',
                    name: 'SubAgent',
                    state: 'running',
                    input: {
                        description: 'Run pwd',
                        prompt: 'Use the Bash tool to run `pwd` and return the output.',
                        subagent_type: 'general',
                    },
                    result: { status: 'running' },
                    toolExtras: { id: 'call_subagent_1' },
                }),
            ],
        });

        expect(subagents).toEqual(
            expect.arrayContaining([
                expect.objectContaining({
                    id: 'subagent_sidechain:call_subagent_1',
                    kind: 'subagent_sidechain',
                    display: expect.objectContaining({ title: 'Run pwd' }),
                    transcript: expect.objectContaining({
                        sidechainId: 'call_subagent_1',
                        toolMessageRouteId: 'tool:per_subagent_1',
                        toolId: 'call_subagent_1',
                    }),
                }),
            ]),
        );
    });

    it('keeps legacy Task and Agent tool names compatible with generic subagent derivation', async () => {
        const subagents = await deriveSubagents({
            session: { metadata: { flavor: 'opencode' } },
            messages: [
                createToolMessage({
                    id: 'message_task_generic',
                    name: 'Task',
                    state: 'running',
                    input: { prompt: 'Search the repo' },
                    result: { status: 'running' },
                    toolExtras: { id: 'tool_task_generic' },
                }),
                createToolMessage({
                    id: 'message_agent_generic',
                    name: 'Agent',
                    state: 'completed',
                    input: { prompt: 'Summarize the repo' },
                    result: { status: 'completed' },
                    toolExtras: { id: 'tool_agent_generic' },
                }),
            ],
        });

        expect(subagents).toEqual(
            expect.arrayContaining([
                expect.objectContaining({
                    id: 'subagent_sidechain:tool_task_generic',
                    kind: 'subagent_sidechain',
                }),
                expect.objectContaining({
                    id: 'subagent_sidechain:tool_agent_generic',
                    kind: 'subagent_sidechain',
                }),
            ]),
        );
    });

});

describe('deriveSessionSubagents: sidechain rows after the owning session runtime is gone', () => {
    const NOW_MS = 1_800_000_000_000;
    const MINUTE_MS = 60_000;

    function deriveSidechainStatus(params: {
        session: any;
        toolCreatedAt?: number;
    }): string | undefined {
        const subagents = deriveSubagents({
            session: params.session,
            nowMs: NOW_MS,
            messages: [
                createToolMessage({
                    id: 'message_task_generic',
                    name: 'SubAgent',
                    state: 'running',
                    createdAt: params.toolCreatedAt ?? NOW_MS - 30 * MINUTE_MS,
                    input: { prompt: 'Search the repo' },
                    result: { status: 'running' },
                    toolExtras: { id: 'tool_task_generic' },
                }),
            ],
        });
        return subagents.find((subagent) => subagent.kind === 'subagent_sidechain')?.status;
    }

    it('preserves sidechain evidence newer than an old loss witness', () => {
        const message = createToolMessage({ id: 'launch', name: 'SubAgent', state: 'running', createdAt: NOW_MS - 30 * MINUTE_MS, toolExtras: { id: 'child' } });
        message.children = [{ kind: 'agent-text', id: 'child-activity', localId: null, createdAt: NOW_MS - MINUTE_MS, text: 'Still working' }];
        const result = deriveSubagents({ session: { metadata: { flavor: 'codex' }, active: false, activeAt: NOW_MS - 20 * MINUTE_MS, presence: NOW_MS - 20 * MINUTE_MS }, messages: [message], nowMs: NOW_MS });
        expect(result[0]?.status).toBe('running');
    });

    it('retires an otherwise-running sidechain once the owning session runtime is durably gone', () => {
        expect(deriveSidechainStatus({
            session: {
                metadata: { flavor: 'codex' },
                active: false,
                activeAt: NOW_MS - 20 * MINUTE_MS,
                presence: NOW_MS - 20 * MINUTE_MS,
            },
        })).toBe('unknown');
    });

    it('retires an archived session\'s sidechain even though its final report said running', () => {
        expect(deriveSidechainStatus({
            session: {
                metadata: { flavor: 'codex' },
                active: false,
                activeAt: NOW_MS - 20 * MINUTE_MS,
                presence: NOW_MS - 20 * MINUTE_MS,
                archivedAt: NOW_MS - 10 * MINUTE_MS,
            },
        })).toBe('unknown');
    });

    it('leaves the sidechain running while the owning session runtime is still attached', () => {
        expect(deriveSidechainStatus({
            session: {
                metadata: { flavor: 'codex' },
                active: true,
                activeAt: NOW_MS - 1_000,
                presence: 'online',
            },
        })).toBe('running');
    });

    it('reads a brief detachment as inactivity rather than death', () => {
        expect(deriveSidechainStatus({
            session: {
                metadata: { flavor: 'codex' },
                active: false,
                activeAt: NOW_MS - 5_000,
                presence: NOW_MS - 5_000,
            },
        })).toBe('running');
    });

    it('leaves the sidechain running when its own evidence is newer than the last time the runtime was seen', () => {
        expect(deriveSidechainStatus({
            session: {
                metadata: { flavor: 'codex' },
                active: false,
                activeAt: NOW_MS - 20 * MINUTE_MS,
                presence: NOW_MS - 20 * MINUTE_MS,
            },
            toolCreatedAt: NOW_MS - MINUTE_MS,
        })).toBe('running');
    });

    /**
     * The launch acknowledgement is the harder half of the same rule.
     *
     * A generic sub-agent tool is launched ASYNCHRONOUSLY: the call completes within milliseconds
     * carrying only `status: 'async_launched'` while the agent runs on, so
     * `deriveSubAgentSidechainSubagents` reads that completed call as `running` rather than as an
     * answer. That reading is what keeps a live agent honest — and it is exactly what would leave a
     * dead one claiming work forever, because the agent is a child of the session process and
     * nothing can supersede the acknowledgement once that process is gone.
     *
     * Retirement is therefore stated against the DERIVED status rather than against the tool state,
     * which is what makes these rows reachable at all: their tool state is `completed`.
     */
    function deriveAsyncLaunchedSidechainStatus(session: any): string | undefined {
        const subagents = deriveSubagents({
            session,
            nowMs: NOW_MS,
            messages: [
                createToolMessage({
                    id: 'message_async_launch',
                    name: 'Agent',
                    state: 'completed',
                    createdAt: NOW_MS - 30 * MINUTE_MS,
                    input: { prompt: 'Audit the corridor' },
                    // The transcript normalizer JSON-encodes the raw `toolUseResult`, so this is the
                    // shape the reducer actually hands the derivation.
                    result: JSON.stringify({
                        isAsync: true,
                        status: 'async_launched',
                        agentId: 'aec7336148831a599',
                        description: 'Audit the corridor',
                    }),
                    toolExtras: { id: 'tool_async_launch' },
                }),
            ],
        });
        return subagents.find((subagent) => subagent.kind === 'subagent_sidechain')?.status;
    }

    it('retires an async-launched sidechain once the owning session runtime is durably gone', () => {
        expect(deriveAsyncLaunchedSidechainStatus({
            metadata: { flavor: 'claude' },
            active: false,
            activeAt: NOW_MS - 20 * MINUTE_MS,
            presence: NOW_MS - 20 * MINUTE_MS,
        })).toBe('unknown');
    });

    it('keeps an async-launched sidechain running while its session runtime is still attached', () => {
        expect(deriveAsyncLaunchedSidechainStatus({
            metadata: { flavor: 'claude' },
            active: true,
            activeAt: NOW_MS - 1_000,
            presence: 'online',
        })).toBe('running');
    });
});
