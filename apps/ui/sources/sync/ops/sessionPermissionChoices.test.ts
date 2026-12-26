import { describe, expect, it, vi } from 'vitest';
import { createMcpCatalogPermissionChoiceV1 } from '@happier-dev/protocol/mcp/servers/tools/mcpToolIdentityV1';
import type { NativePermissionChoicesV1 } from '@happier-dev/protocol/sessions/permissions/nativeChoicesV1';
import { createTextModuleMock } from '@/dev/testkit/mocks/text';

vi.mock('@/text', () => createTextModuleMock());

import { resolveSessionPermissionChoices, selectSessionPermissionChoiceForDecision } from './sessionPermissionChoices';
import { resolveNativePermissionAnswer } from '@/components/approvals/approvalStatusLabel';
import { answerSessionPermission, resolveSessionPermissionBehavior } from './sessionPermissionAnswers';
import { createClaudePermissionEngine, type ClaudePermissionContext } from '../../../../../packages/plugins/claude/src/agent/permissions/createClaudePermissionEngine';
import { buildClaudePermissionChoices } from '../../../../../packages/plugins/claude/src/agent/permissions/permissionChoices';
import { createMcpPermissionChoices } from '../../../../cli/src/mcp/runtime/mcpPermissionChoices';
import { buildCodexPermissionChoices } from '../../../../../packages/plugins/codex/src/agent/runtime/core/permissionChoices';
import { buildOpenCodePermissionApprovalRequest } from '../../../../../packages/plugins/opencode/src/agent/runtime/server/permissionBridge';

const mcpTool = { server: 'docs', tool: 'mutate', serverTitle: 'Docs', item: { serverId: 'docs-id' },
    decision: { exposed: true, approval: 'ask' as const, effectClass: 'write' as const, source: 'server_default' as const } };
const toolName = 'mcp__docs__mutate';
type NativeChoice = NativePermissionChoicesV1['choices'][number];

function withCatalogOffer(native: NativePermissionChoicesV1, grantId: string): NativePermissionChoicesV1 {
    const grant = native.choices.find(choice => choice.id === grantId);
    if (!grant) throw new Error(`Missing ${native.source} grant ${grantId}`);
    const catalog = createMcpCatalogPermissionChoiceV1({ mcpTool, grant, existingChoices: native.choices });
    if (!catalog) throw new Error('Missing MCP catalog offer');
    return { ...native, choices: [...native.choices, catalog] };
}

// Pi RPC operations fixture and Muse's captured MCP approval (QA-R1112U),
// with request identities and the MCP wire name replaced by the shared test subject.
const piChoices = { requirementId: 'dialog/opaque', source: 'pi', choices: [
    { id: 'allow', label: 'Allow once', decision: 'approved', scope: 'once', response: { approved: true, decision: 'approved' } },
    { id: 'allow_session', label: 'Allow for this session', decision: 'approved_for_session', scope: 'session',
        response: { approved: true, decision: 'approved_for_session', allowedTools: [toolName] } },
    { id: 'deny', label: 'Deny', decision: 'denied', scope: 'once', response: { approved: false, decision: 'denied' } },
    { id: 'stop', label: 'Stop', decision: 'abort', scope: 'once', response: { approved: false, decision: 'abort' } },
] } satisfies NativePermissionChoicesV1;
const museChoices = { requirementId: '{"approvalId":"muse-mcp","sourceIndex":0}', source: 'muse', choices: [
    { id: 'allow_once', label: 'Allow once', decision: 'approved', scope: 'once', response: { approved: true, decision: 'approved' } },
    { id: 'allow_session', label: 'Allow for this session', decision: 'approved_for_session', scope: 'session', rulePreview: `tool ${toolName}`,
        response: { approved: true, decision: 'approved_for_session' } },
    { id: 'allow_local_mcp_tool', label: 'Always allow this MCP tool', decision: 'approved_execpolicy_amendment', scope: 'localPersistent',
        rulePreview: `tool \`${toolName}\``, response: { approved: true, decision: 'approved_execpolicy_amendment' } },
    { id: 'abort', label: 'Reject', decision: 'abort', scope: 'once', allowsFeedback: true, response: { approved: false, decision: 'abort' } },
] } satisfies NativePermissionChoicesV1;

describe('Session permission offered choices', () => {
    it('uses only native offers for Muse and never guesses a Claude grant for an offerless request', () => {
        const permissionBehavior = resolveSessionPermissionBehavior({ agentId: 'muse', metadata: { flavor: 'muse' }, accountScope: null });
        expect(resolveSessionPermissionChoices({ toolName: 'Bash', permissionBehavior }))
            .toEqual([{ id: 'deny', label: 'common.no', response: { approved: false, decision: 'denied' } }]);
        const nativeChoices = { requirementId: 'muse-approval', source: 'native-agent', choices: [
            { id: 'muse:once', label: 'Allow once', decision: 'approved' as const, scope: 'once' as const,
                response: { approved: true } },
        ] };
        expect(resolveSessionPermissionChoices({ toolName: 'Bash', permissionBehavior, nativeChoices }))
            .toEqual([{ id: 'muse:once', label: 'settingsDesktop.overlay.notchAllowOnce', decision: 'approved', scope: 'once',
                response: { nativeChoice: { requirementId: 'muse-approval', choiceId: 'muse:once' } } }]);
    });
    // QA-DESIGN-R3 R5: an ACP agent (Grok) names its options in lowercase; every presenter shows them in sentence case.
    it('names an answer whose meaning the App knows and keeps the words an agent chose itself, in sentence case', () => {
        const nativeChoices = { requirementId: 'acp-1', source: 'acp', choices: [
            { id: 'always', label: 'always allow', decision: 'approved' as const, scope: 'localPersistent' as const, response: { approved: true } },
            { id: 'once', label: 'allow once', decision: 'approved' as const, scope: 'once' as const, response: { approved: true } },
            { id: 'reject', label: 'reject once', decision: 'denied' as const, scope: 'once' as const, response: { approved: false } },
            { id: 'always-other', label: 'allow, and use the staging key', decision: 'approved' as const, scope: 'once' as const, response: { approved: true } },
            { id: 'cmd', label: 'Always allow `npm test`', decision: 'approved' as const, scope: 'localPersistent' as const, response: { approved: true } },
        ] };
        expect(resolveSessionPermissionChoices({ toolName: 'Bash', nativeChoices }).map(choice => choice.label))
            .toEqual(['settingsDesktop.overlay.notchAlwaysAllow', 'settingsDesktop.overlay.notchAllowOnce',
                'Allow, and use the staging key', 'Always allow `npm test`', 'tools.exitPlanMode.reject']);
    });
    it('keeps the agent’s words for two answers the App would name the same', () => {
        const choice = (id: string, label: string) => ({ id, label, decision: 'approved' as const, scope: 'once' as const, response: { approved: true } });
        expect(resolveSessionPermissionChoices({ toolName: 'Bash', nativeChoices: { requirementId: 'acp-2', source: 'acp',
            choices: [choice('a', 'allow'), choice('b', 'allow once')] } }).map(({ label }) => label)).toEqual(['Allow', 'Allow once']);
    });
    // SEC-REVIEW 12-23, L1 to L3 and the two mismatched labels: each row is the button and the line after it was pressed.
    const ONCE = 'settingsDesktop.overlay.notchAllowOnce', SESSION = 'capabilities.session.ask.allowSession';
    const answer = (id: string, label: string, decision: NativeChoice['decision'], scope: NativeChoice['scope'],
        response: Partial<NativeChoice['response']> = {}): NativeChoice =>
        ({ id, label, decision, scope, response: { approved: decision !== 'denied' && decision !== 'abort', decision, ...response } });
    it.each<[string, NativeChoice[], string[]]>([
        ['an "always" offered as once', [answer('a', 'Always allow', 'approved', 'once')], ['Always allow']],
        ['a Session grant offered as once', [answer('a', 'allow for this session', 'approved', 'once')], ['Allow for this session']],
        ['an "always" the host limits to the Session', [answer('a', 'Always allow', 'approved_for_session', 'session')], [SESSION]],
        ['an "always" nobody limits', [answer('a', 'Always allow', 'approved', 'session')], ['Always allow']],
        ['a mode change for once', [answer('a', 'Allow', 'approved', 'once', { mode: 'bypassPermissions' })], ['Allow']],
        ['a mode change for the Session', [answer('a', 'Allow', 'approved', 'session', { mode: 'bypassPermissions' })], ['Allow']],
        ['a lasting mode change', [answer('a', 'Always allow', 'approved', 'localPersistent', { mode: 'bypassPermissions' })], ['Always allow']],
        ['a once that saves a rule', [answer('a', 'Allow', 'approved', 'once', { allowedTools: ['Bash'] })], ['Allow']],
        ['two answers with one App name', [answer('a', 'always allow', 'approved', 'once'), answer('b', 'allow once', 'approved', 'once'),
            answer('c', 'allow', 'approved', 'once')], ['Always allow', 'Allow once', 'Allow']],
        ['a refusal called "Always allow"', [answer('a', 'Allow once', 'approved', 'once'), answer('b', 'Always allow', 'denied', 'once')],
            [ONCE, 'notifications.actions.deny']],
        ['a grant called "Reject"', [answer('a', 'Reject', 'approved', 'once'), answer('b', 'Allow once', 'approved', 'once')], [ONCE, 'Allow once']],
    ])('says the same true words on the button and afterwards: %s', (_case, choices, labels) => {
        const native = { requirementId: 'sec', source: 'acp', choices };
        const buttons = resolveSessionPermissionChoices({ toolName: 'Bash', nativeChoices: native });
        expect(buttons.map(({ label }) => label)).toEqual(labels);
        for (const button of buttons) {
            expect(resolveNativePermissionAnswer({ id: 'p', status: 'approved', nativeChoices: native,
                nativeChoice: button.response.nativeChoice! })?.label).toBe(button.label);
        }
    });
    it('offers no grant when two answers share an id, and keeps a refusal that has its own', () => {
        const shared = [answer('x', 'Always allow', 'approved', 'localPersistent'), answer('x', 'Deny', 'denied', 'once')];
        const offer = (choices: NativeChoice[]) => resolveSessionPermissionChoices({ toolName: 'Bash',
            nativeChoices: { requirementId: 'sec', source: 'acp', choices } }).map(({ id }) => id);
        expect(offer(shared)).toEqual([]);
        expect(offer([...shared, answer('once', 'Allow once', 'approved', 'once'), answer('stop', 'Stop', 'abort', 'once')])).toEqual(['stop']);
    });
    it('shows every answer Happier writes for an Agent in the App’s words and sends the offered choice unchanged', () => {
        const claude = (tool: string, toolInput: unknown = {}) => buildClaudePermissionChoices({ requestId: 'claude-1', toolName: tool, toolInput, mcpTool });
        const offers = {
            codex: buildCodexPermissionChoices('codex-1', ['accept', 'acceptForSession',
                { acceptWithExecpolicyAmendment: { execpolicy_amendment: ['git', 'push'] } }, 'decline', 'cancel'], ['Patch(/repo/a.txt)']),
            openCode: buildOpenCodePermissionApprovalRequest({ requestId: 'open-1', providerSessionId: null, permission: 'bash', patterns: ['*'] }, '/repo').nativeChoices!,
            pi: piChoices,
            muse: { ...museChoices, choices: [
                { ...museChoices.choices[0]!, label: 'Run git once (1/3)' }, { ...museChoices.choices[0]!, id: 'network', label: 'Allow network once' },
                { ...museChoices.choices[2]!, label: 'Always allow in Muse' }, museChoices.choices[3]!] },
            claudeBash: claude('Bash', { command: 'git push origin' }),
            claudeEdit: claude('Edit'), claudePlan: claude('ExitPlanMode'), claudeMcp: claude(toolName),
            mcpHost: createMcpPermissionChoices('codex', mcpTool),
        };
        for (const [agent, native] of Object.entries(offers)) {
            const choices = resolveSessionPermissionChoices({ toolName: 'Bash', nativeChoices: native });
            expect(choices.map(choice => choice.id).sort(), agent).toEqual(native.choices.map(choice => choice.id).sort());
            for (const choice of choices) {
                expect(choice.label, `${agent} ${choice.id}`).toMatch(/^(settingsDesktop|capabilities|notifications|common|tools)\.[\w.]+/);
                expect(choice.response).toEqual({ nativeChoice: { requirementId: native.requirementId, choiceId: choice.id } });
                expect(resolveNativePermissionAnswer({ id: 'p', status: 'approved', nativeChoices: native,
                    nativeChoice: choice.response.nativeChoice! })?.label, `${agent} ${choice.id}`).toBe(choice.label);
            }
        }
    });
    it('keeps the existing catalog consent reachable for a live external Claude MCP request', async () => {
        // The plugin's host permission service is the external SDK boundary.
        const requestDecision = vi.fn(async (_request: Parameters<ClaudePermissionContext['sessions']['current']['permissions']['requestDecision']>[0],
            _options?: Parameters<ClaudePermissionContext['sessions']['current']['permissions']['requestDecision']>[1]) => ({ decision: 'approved' as const }));
        const context = { sessions: { current: { permissions: { requestDecision } } } } as ClaudePermissionContext;
        await createClaudePermissionEngine(context).canCallTool('mcp__docs__mutate', { page: 'draft' }, { requestId: 'live-mcp' });
        const request = requestDecision.mock.calls[0]![0];
        if (!request.toolName) throw new Error('Expected the requested tool name');
        const nativeChoices = requestDecision.mock.calls[0]![1]?.buildNativeChoices?.({ mcpTool });
        const choices = resolveSessionPermissionChoices({ toolName: request.toolName, toolInput: request.input,
            nativeChoices, canWriteCatalog: true,
            permissionBehavior: resolveSessionPermissionBehavior({ agentId: 'claude', metadata: { flavor: 'claude' }, accountScope: null }),
            mcpTool,
        });
        expect(choices.map(choice => choice.id)).toEqual(['allow', 'mcp_always_allow', 'always_allow', 'deny', 'stop']);
        expect(choices.find(choice => choice.id === 'always_allow')?.label).toBe('capabilities.session.ask.allowSession');
        expect(choices.find(choice => choice.id === 'mcp_always_allow')?.followUp).toEqual({
            actionId: 'mcp.servers.tools.set', input: { serverId: 'docs-id', tools: { mutate: 'allow' } },
        });
    });
    it.each([
        [buildCodexPermissionChoices('codex-approval', undefined, ['Patch(/repo/a.txt)']), 'acceptForSession', ['accept', 'acceptForSession', 'mcp_always_allow', 'decline', 'cancel']],
        [buildOpenCodePermissionApprovalRequest({ requestId: 'native-permission/opaque', providerSessionId: null, permission: toolName,
            patterns: ['*'] }, '/repo').nativeChoices!, 'allow_session', ['allow', 'allow_session', 'mcp_always_allow', 'deny', 'stop']],
        [piChoices, 'allow_session', ['allow', 'allow_session', 'mcp_always_allow', 'deny', 'stop']],
        [museChoices, 'allow_once', ['allow_once', 'allow_session', 'allow_local_mcp_tool', 'mcp_always_allow', 'abort']],
    ] satisfies [NativePermissionChoicesV1, string, string[]][])('keeps the session grant and puts refusals last (%#)', (native, grantId, expectedIds) => {
        const choices = resolveSessionPermissionChoices({ toolName, mcpTool, canWriteCatalog: true,
            nativeChoices: withCatalogOffer(native, grantId) });
        expect(choices.map(choice => choice.id)).toEqual(expectedIds);
        expect(choices.find(choice => choice.scope === 'session')?.label).toBe('capabilities.session.ask.allowSession');
        expect(choices.find(choice => choice.followUp)).toMatchObject({
            label: 'capabilities.session.offered.forAccount',
            response: { nativeChoice: { requirementId: native.requirementId, choiceId: 'mcp_always_allow' } },
            followUp: { actionId: 'mcp.servers.tools.set', input: { serverId: 'docs-id', tools: { mutate: 'allow' } } },
        });
    });
    it.each(['tool mcp__docs__mutate', 'tool `mcp__docs__mutate`'])('preserves both producer offers when preview text describes the same tool (%s)', rulePreview => {
        const nativeChoices = withCatalogOffer({ ...museChoices, choices: museChoices.choices.map((choice): NativeChoice =>
            choice.id === 'allow_local_mcp_tool' ? { ...choice, rulePreview } : choice) }, 'allow_once');
        const choices = resolveSessionPermissionChoices({ toolName, mcpTool, canWriteCatalog: true, nativeChoices });
        expect(choices.filter(choice => choice.scope === 'localPersistent')).toMatchObject([
            { id: 'allow_local_mcp_tool', label: 'Always allow this MCP tool', rulePreview },
            { id: 'mcp_always_allow', label: 'capabilities.session.offered.forAccount', followUp: { actionId: 'mcp.servers.tools.set' } },
        ]);
    });
    it('retains a native persistent rule when the catalog does not cover that rule', () => {
        const nativeChoices = withCatalogOffer({ ...museChoices, choices: museChoices.choices.map((choice): NativeChoice =>
            choice.id === 'allow_local_mcp_tool' ? { ...choice, rulePreview: 'tool mcp__docs__other' } : choice) }, 'allow_once');
        const choices = resolveSessionPermissionChoices({ toolName, mcpTool, canWriteCatalog: true, nativeChoices });
        expect(choices.map(choice => choice.id)).toContain('allow_local_mcp_tool');
        expect(resolveSessionPermissionChoices({ toolName, nativeChoices: museChoices }).map(choice => choice.id))
            .toContain('allow_local_mcp_tool');
    });
    it('preserves both offers and the catalog authority decision when catalog access is withheld', () => {
        const choices = resolveSessionPermissionChoices({ toolName, mcpTool, canWriteCatalog: true,
            nativeChoices: withCatalogOffer(museChoices, 'allow_once'),
            nativeChoiceAvailability: [{ choiceId: 'mcp_always_allow', allowed: false, reason: 'owner_required' }],
        });
        expect(choices.filter(choice => choice.scope === 'localPersistent')).toMatchObject([
            { id: 'allow_local_mcp_tool' },
            { id: 'mcp_always_allow', availability: { allowed: false, reason: 'owner_required' } },
        ]);
    });
    it.each([
        { label: 'available once', allowed: true, omitOnce: false, expected: 'opaque:once' },
        { label: 'unavailable once', allowed: false, omitOnce: false, expected: undefined },
        { label: 'only broader grants', allowed: true, omitOnce: true, expected: undefined },
        { label: 'a broader decision with once scope', allowed: true, omitOnce: false, mislabeled: true, expected: undefined },
    ])('maps Yes only to an available once grant ($label), and No to Deny rather than Stop', ({ allowed, omitOnce, mislabeled, expected }) => {
        const choices = resolveSessionPermissionChoices({ toolName: 'Shell', nativeChoices: {
            requirementId: 'spoken-occurrence', source: 'native-agent', choices: [
                { id: 'opaque:session', label: 'Grant session', decision: 'approved_for_session', scope: 'session',
                    response: { approved: true, decision: 'approved_for_session' } },
                { id: 'opaque:stop', label: 'Stop', decision: 'abort', scope: 'once', response: { approved: false, decision: 'abort' } },
                ...(!omitOnce ? [{ id: 'opaque:once', label: 'Grant once', decision: mislabeled ? 'approved_for_session' : 'approved', scope: 'once',
                    response: { approved: true, decision: 'approved' } }] : []),
                { id: 'opaque:deny', label: 'Refuse', decision: 'denied', scope: 'once', response: { approved: false, decision: 'denied' } },
            ],
        }, nativeChoiceAvailability: [{ choiceId: 'opaque:once', allowed }] });
        expect(selectSessionPermissionChoiceForDecision(choices, 'approved')?.response.nativeChoice)
            .toEqual(expected ? { requirementId: 'spoken-occurrence', choiceId: expected } : undefined);
        expect(selectSessionPermissionChoiceForDecision(choices, 'denied')?.response.nativeChoice)
            .toEqual({ requirementId: 'spoken-occurrence', choiceId: 'opaque:deny' });
    });

    it.each(['session', 'localPersistent'] as const)('selects only the requested %s grant', scope => {
        const choices = resolveSessionPermissionChoices({ toolName: 'Shell', nativeChoices: {
            requirementId: 'occurrence', source: 'native-agent', choices: [
                { id: 'one', label: 'Allow once', decision: 'approved', scope: 'once', response: { approved: true } },
                { id: 'lasting', label: 'Allow rule', decision: 'approved', scope, response: { approved: true } },
            ],
        } });
        const lasting = choices.find(choice => choice.id === 'lasting')!;
        expect(selectSessionPermissionChoiceForDecision(choices, scope)?.response.nativeChoice)
            .toEqual({ requirementId: 'occurrence', choiceId: 'lasting' });
        expect(selectSessionPermissionChoiceForDecision(choices, scope === 'session' ? 'localPersistent' : 'session')).toBeUndefined();
        expect(selectSessionPermissionChoiceForDecision([...choices, { ...lasting, id: 'second' }], scope)).toBeUndefined();
        expect(selectSessionPermissionChoiceForDecision([{ ...lasting, availability: { choiceId: 'lasting', allowed: false } }], scope))
            .toBeUndefined();
    });

    it.each([true, false])('maps No to the offered Stop only when available (%s), never to Yes', allowed => {
        const choices = resolveSessionPermissionChoices({ toolName: 'Shell', nativeChoices: {
            requirementId: 'stop-only', source: 'native-agent', choices: [
                { id: 'stop-only', label: 'Stop', decision: 'abort', scope: 'once', response: { approved: false, decision: 'abort' } },
            ],
        }, nativeChoiceAvailability: [{ choiceId: 'stop-only', allowed }] });
        expect(selectSessionPermissionChoiceForDecision(choices, 'approved')).toBeUndefined();
        // Voice ORCH RUN107 ruling: No selects Stop when no Deny was offered.
        expect(selectSessionPermissionChoiceForDecision(choices, 'denied')?.response.nativeChoice)
            .toEqual(allowed ? { requirementId: 'stop-only', choiceId: 'stop-only' } : undefined);
        expect(selectSessionPermissionChoiceForDecision([], 'approved')).toBeUndefined();
        expect(selectSessionPermissionChoiceForDecision([], 'denied')).toBeUndefined();
    });

    it.each(['claude', 'codex'])('keeps stored %s occurrences answerable after live descriptor policy removal', agentId => {
        const behavior = resolveSessionPermissionBehavior({ agentId, metadata: { flavor: agentId }, accountScope: null });
        const choices = resolveSessionPermissionChoices({ toolName: 'Bash', permissionBehavior: behavior });
        expect(choices.map(choice => choice.id)).toContain('allow');
        expect(choices.find(choice => choice.id === 'always_allow')?.response).toMatchObject(agentId === 'claude'
            ? { allowedTools: ['Bash'], updatedPermissions: [{ type: 'addRules', rules: [{ toolName: 'Bash' }], behavior: 'allow', destination: 'session' }] }
            : { decision: 'approved_for_session' });
        expect(choices.find(choice => choice.id === 'stop')?.response).toEqual({ approved: false, decision: agentId === 'claude' ? 'abort' : 'denied' });
    });
    it.each(['opencode', 'pi', 'gemini', 'ohMyPi'])('keeps stored %s grant and stop semantics after live descriptor policy removal', agentId => {
        const behavior = resolveSessionPermissionBehavior({ agentId, metadata: { flavor: agentId }, accountScope: null });
        const choices = resolveSessionPermissionChoices({ toolName: 'Bash', permissionBehavior: behavior });
        expect(choices.find(choice => choice.id === 'allow')?.response).toEqual({ approved: true, decision: 'approved' });
        expect(choices.find(choice => choice.id === 'always_allow')?.response).toEqual({ approved: true, decision: 'approved_for_session' });
        expect(choices.find(choice => choice.id === 'stop')?.response).toEqual({ approved: false, decision: 'abort' });
    });
    it('submits the native selection without inventing normalized aliases', async () => {
        const respondToPermission = vi.fn(async () => {});
        await answerSessionPermission({ requestId: 'pending', turnId: 'turn',
            nativeChoice: { requirementId: 'occurrence', choiceId: 'opaque:stop', feedback: 'Stop here' },
            respondToPermission });
        expect(respondToPermission).toHaveBeenCalledWith({ id: 'pending', turnId: 'turn',
            nativeChoice: { requirementId: 'occurrence', choiceId: 'opaque:stop', feedback: 'Stop here' } });
    });
    it('projects only the offered opaque IDs and submits occurrence-bound selections', () => {
        const nativeChoices = {
            requirementId: 'requirement-child-2', source: 'native-test',
            origin: { sessionId: 'child-session', subagentId: 'worker' },
            choices: [
                { id: 'grant-workspace:opaque', label: 'Grant workspace', decision: 'approved_for_session' as const,
                    scope: 'session' as const, rulePreview: 'workspace edits',
                    response: { approved: true as const, mode: 'acceptEdits' as const } },
                { id: 'halt:opaque', label: 'Stop this turn', decision: 'abort' as const,
                    scope: 'once' as const, response: { approved: false as const, decision: 'abort' as const } },
            ],
        };
        const choices = resolveSessionPermissionChoices({ toolName: 'Write', nativeChoices,
            permissionBehavior: undefined, canWriteCatalog: true });
        expect(choices).toEqual(nativeChoices.choices.map(choice => ({
            id: choice.id, label: choice.label, decision: choice.decision, scope: choice.scope,
            ...(choice.rulePreview ? { rulePreview: choice.rulePreview } : {}),
            response: { nativeChoice: { requirementId: 'requirement-child-2', choiceId: choice.id } },
        })));
    });

    it('preserves the frozen stored-request reader when no offered choices were recorded', () => {
        const choices = resolveSessionPermissionChoices({ toolName: 'Bash', permissionBehavior: {
            promptProtocol: 'claude', footer: { usePermissionUpdates: true, stopHandling: 'denyOnly' },
        } });
        expect(choices.find(choice => choice.id === 'always_allow')?.response).toMatchObject({
            approved: true, allowedTools: ['Bash'],
            updatedPermissions: [{ type: 'addRules', rules: [{ toolName: 'Bash' }], behavior: 'allow', destination: 'session' }],
        });
        expect(choices.find(choice => choice.id === 'stop')?.response).toEqual({ approved: false, decision: 'denied' });
    });

    it('preserves an empty offer and the authority owner\'s unavailable-choice result', () => {
        expect(resolveSessionPermissionChoices({ toolName: 'Bash', permissionBehavior: undefined,
            nativeChoices: { requirementId: 'empty', source: 'agent', choices: [] } })).toEqual([]);
        const availability = { choiceId: 'persistent', allowed: false, reason: 'owner_required' as const };
        expect(resolveSessionPermissionChoices({ toolName: 'Bash', permissionBehavior: undefined,
            nativeChoices: { requirementId: 'restricted', source: 'agent', choices: [{ id: 'persistent',
                label: 'Save policy', decision: 'approved', scope: 'localPersistent', allowsFeedback: true,
                response: { approved: true, mode: 'acceptEdits' } }] },
            nativeChoiceAvailability: [availability],
        })).toEqual([{ id: 'persistent', label: 'Save policy', decision: 'approved', scope: 'localPersistent',
            allowsFeedback: true, availability,
            response: { nativeChoice: { requirementId: 'restricted', choiceId: 'persistent' } } }]);
    });

    it.each([null, {}, { requirementId: 'broken', source: 'agent', choices: 'invalid' }])('never downgrades malformed native facts to generic grants (%j)', nativeChoices => {
        expect(resolveSessionPermissionChoices({ toolName: 'Bash', nativeChoices,
            permissionBehavior: { promptProtocol: 'claude', footer: { usePermissionUpdates: true } },
        })).toEqual([]);
    });
});
