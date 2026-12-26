import { renderWithSessionTranscriptSource as renderBoundScreen, createTestSessionTranscriptSource } from '@/dev/testkit';
import React from 'react';
import { describe, expect, it, vi } from 'vitest';
import { createTwoFilesPatch } from 'diff';

import type { PendingPermissionRequest } from '@/utils/sessions/sessionUtils';
import { makeToolCall, pressTestInstanceAsync } from '@/dev/testkit';
import type { CodeLine } from '@/components/ui/code/model/codeLineTypes';
import { installPermissionShellCommonModuleMocks } from './permissionShellTestHelpers';


(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;

vi.mock('@expo/vector-icons', () => ({
    Ionicons: 'Ionicons',
}));

const routerPush = vi.fn();
function renderWithSessionTranscriptSource(element: React.ReactElement) {
    return renderBoundScreen(<AppPaneProvider>{element}</AppPaneProvider>,
        createTestSessionTranscriptSource({ sessionId: 'session-1', navigate: routerPush }));
}
let toolDetailSetting: 'summary' | 'title' | 'compact' = 'summary';

installPermissionShellCommonModuleMocks({
    unistyles: async () => {
        const { createUnistylesMock } = await import('@/dev/testkit/mocks/unistyles');
        // A distinctive part radius proves the component reads the theme's part token, not a constant.
        return createUnistylesMock({ theme: { parts: { approvalCard: { radius: 37 } } } });
    },
    reactNative: async () => {
        const { createReactNativeWebMock } = await import('@/dev/testkit/mocks/reactNative');
        return createReactNativeWebMock({
            View: 'View',
            Text: 'Text',
            Pressable: 'Pressable',
            Platform: {
                OS: 'ios',
                select: (v: any) => v.ios,
            },
            AppState: {
                currentState: 'active',
                addEventListener: () => ({ remove: () => {} }),
            },
        });
    },
    router: async () => {
        const { createExpoRouterMock } = await import('@/dev/testkit/mocks/router');
        return createExpoRouterMock({
            router: { push: routerPush },
        }).module;
    },
    storage: async (importOriginal) => {
        const { createStorageModuleStub } = await import('@/dev/testkit/mocks/storage');
        return createStorageModuleStub({
            importOriginal,
            useSetting: (key: string) => {
                if (key === 'toolViewDetailLevelDefault') return toolDetailSetting;
                if (key === 'toolViewDetailLevelDefaultLocalControl') return 'summary';
                if (key === 'toolViewDetailLevelByToolName') return {};
                return null;
            },
        });
    },
});

// Load the real prompt graph during collection, before any render/act lifecycle begins.
const [{ PermissionPromptCard }, { ToolInlineBody }, { AppPaneProvider }, { CodeLinesView }] = await Promise.all([
    import('./PermissionPromptCard'),
    import('@/components/tools/shell/views/ToolInlineBody'),
    import('@/components/appShell/panes/AppPaneProvider'),
    import('@/components/ui/code/view/CodeLinesView'),
]);
// React's test renderer exposes the render function inside a memo boundary.
const InlineBody = (ToolInlineBody as React.MemoExoticComponent<React.ComponentType<React.ComponentProps<typeof ToolInlineBody>>>).type;

describe('PermissionPromptCard (preview)', () => {
    function diffRows(screen: Awaited<ReturnType<typeof renderWithSessionTranscriptSource>>): readonly CodeLine[] {
        return screen.findAllByType(Reflect.get(CodeLinesView, 'type') ?? CodeLinesView)[0]!.props.lines;
    }

    it.each(['pending request', 'expanded transcript'] as const)('shows a late ACP edit in the %s', async (surface) => {
        toolDetailSetting = 'summary';
        const unchanged = 'sample content\n'.repeat(450);
        const input = {
            toolCall: { content: [{ type: 'diff', path: '/repo/sample.txt',
                oldText: unchanged + 'before the edit\n', newText: unchanged + 'after the edit\n' }] },
        };
        const screen = await renderWithSessionTranscriptSource(surface === 'pending request'
            ? <PermissionPromptCard request={{ id: 'perm-edit', kind: 'permission', tool: 'Edit', arguments: input, createdAt: 1 }}
                location={null} sessionId="session-1" metadata={null} canApprovePermissions />
            : <ToolInlineBody mode="timeline" tool={makeToolCall({ name: 'Edit', state: 'completed', input })}
                normalizedToolName="Edit" metadata={null} messages={[]} sessionId="session-1" detailLevel="full"
                setHeaderActions={vi.fn()} />);

        // The layout-free renderer receives the real rows before its virtual viewport mounts them.
        expect(diffRows(screen).map(row => [row.kind, row.renderCodeText])).toEqual([
            ['header', 'hunkReview.unchangedLines'],
            ['context', 'sample content'],
            ['context', 'sample content'],
            ['context', 'sample content'],
            ['remove', 'before the edit'],
            ['add', 'after the edit'],
        ]);
    });

    it('shows the changed line of an edit whose two versions are too large to print', async () => {
        toolDetailSetting = 'summary';
        // The two whole versions a file-diff request carries, together above the size that is printed whole.
        const unchanged = 'sample content\n'.repeat(9_000);
        const request: PendingPermissionRequest = { id: 'perm-large-edit', kind: 'permission', tool: 'Edit', createdAt: 1,
            arguments: { toolCall: { content: [{ type: 'diff', path: '/repo/sample.txt',
                oldText: unchanged + 'before the edit\n', newText: unchanged + 'after the edit\n' }] } } };
        const screen = await renderWithSessionTranscriptSource(<PermissionPromptCard request={request}
            location={null} sessionId="session-1" metadata={null} canApprovePermissions />);
        expect(diffRows(screen).filter(row => row.kind === 'remove' || row.kind === 'add').map(row => row.renderCodeText))
            .toEqual(['before the edit', 'after the edit']);
        expect(screen.findByTestId('permission-prompt-open-full-input')).toBeTruthy();
    });

    it('shows an edit that changes only indentation', async () => {
        toolDetailSetting = 'summary';
        const request: PendingPermissionRequest = { id: 'perm-indent', kind: 'permission', tool: 'Edit', createdAt: 1,
            arguments: { file_path: 'sample.py', old_string: '    run()\n', new_string: '        run()\n' } };
        const screen = await renderWithSessionTranscriptSource(<PermissionPromptCard request={request}
            location={null} sessionId="session-1" metadata={null} canApprovePermissions />);
        expect(diffRows(screen).map(row => [row.kind, row.renderCodeText])).toEqual([
            ['remove', '    run()'], ['add', '        run()'],
        ]);
    });

    it.each([2, 5200])('shows the changed lines from a native edit of a %i-line file', async (lineCount) => {
        toolDetailSetting = 'summary';
        const before = '0123456789abcdef01234567';
        const after = '1123456789abcdef01234567';
        const rest = '\n' + '0123456789abcdef01234568\n'.repeat(lineCount - 1);
        const patch = createTwoFilesPatch('large.txt', 'large.txt', before + rest, after + rest);
        const request: PendingPermissionRequest = { id: 'perm-native-edit', kind: 'permission', tool: 'Edit', createdAt: 1,
            arguments: { file_path: 'large.txt', diff: patch } };
        const screen = await renderWithSessionTranscriptSource(<PermissionPromptCard request={request}
            location={null} sessionId="session-1" metadata={null} canApprovePermissions />);

        expect(diffRows(screen).filter(row => row.renderCodeText !== '').slice(0, 2).map(row => [row.kind, row.renderCodeText])).toEqual([
            ['remove', before], ['add', after],
        ]);
    });

    it('shows the empty diff message for an edit that only carries a patch prelude', async () => {
        toolDetailSetting = 'summary';
        const request: PendingPermissionRequest = { id: 'perm-empty-edit', kind: 'permission', tool: 'Edit', createdAt: 1,
            arguments: { file_path: 'large.txt', diff: createTwoFilesPatch('large.txt', 'large.txt', 'same\n', 'same\n') } };
        const screen = await renderWithSessionTranscriptSource(<PermissionPromptCard request={request}
            location={null} sessionId="session-1" metadata={null} canApprovePermissions />);

        expect(screen.getTextContent()).toContain('files.noChanges');
        expect(screen.getTextContent()).not.toContain('Index: large.txt');
    });

    it('marks an agent\'s pending ask as needing this person only when they can answer it', async () => {
        const request = { id: 'perm-tone', tool: 'edit', arguments: { path: 'file.ts' } } as PendingPermissionRequest;
        const toneFor = async (canApprovePermissions: boolean) => {
            const screen = await renderWithSessionTranscriptSource(<PermissionPromptCard request={request}
                location={{ kind: 'top', messageId: 'tone', seq: null }} sessionId="session-1" metadata={null}
                canApprovePermissions={canApprovePermissions} />);
            // The chrome element is the one carrying the card's testID and its tone.
            return screen.tree.root.findAll((node) => node.props.testID === 'permission-prompt-card' && 'tone' in node.props)[0]?.props.tone;
        };
        expect(await toneFor(true)).toBe('attention');
        expect(await toneFor(false)).not.toBe('attention');
    });

    it('rounds the card with the theme approval card radius', async () => {
        toolDetailSetting = 'summary';

        const request = { id: 'perm1', tool: 'edit', arguments: { path: 'file.ts' } } as PendingPermissionRequest;

        const screen = await renderWithSessionTranscriptSource(<PermissionPromptCard
                    request={request}
                    location={{ kind: 'top', messageId: 'v0k1hmbmnud', seq: null }}
                    sessionId="session-1"
                    metadata={null}
                    canApprovePermissions={true}
                />);

        expect(findStyledNodes(screen.tree.root, 'borderRadius', 37).length).toBeGreaterThan(0);
    });

    it('hides the open-details action when the prompt location is not durably addressable', async () => {
        toolDetailSetting = 'summary';

        const request = { id: 'perm1', tool: 'edit', arguments: { path: 'file.ts' } } as PendingPermissionRequest;

        const screen = await renderWithSessionTranscriptSource(<PermissionPromptCard
                    request={request}
                    location={{
                        kind: 'top',
                        messageId: 'v0k1hmbmnud',
                        seq: null,
                    }}
                    sessionId="session-1"
                    metadata={null}
                    canApprovePermissions={true}
                />);

        expect(screen.findByTestId('permission-prompt-view-tool')).toBeNull();
    });

    it('opens the complete stored arguments even when the Session tool row is addressable', async () => {
        routerPush.mockReset();
        const unchanged = 'sample content\n'.repeat(9_000);
        const input = {
            toolCall: { content: [{ type: 'diff', path: '/repo/sample.txt',
                oldText: unchanged + 'before\n', newText: unchanged + 'after\n' }] },
        };
        const request: PendingPermissionRequest = {
            id: 'perm-large', kind: 'permission', tool: 'Edit', arguments: input, createdAt: 1,
        };
        const screen = await renderWithSessionTranscriptSource(<PermissionPromptCard
            request={request}
            location={{ kind: 'top', messageId: 'tool:call:large', seq: 42 }}
            sessionId="session-1"
            metadata={null}
            canApprovePermissions={true}
        />);

        await screen.pressByTestIdAsync('permission-prompt-open-full-input');

        const { CodeBlockView } = await import('@/components/ui/code/blocks/CodeBlockView');
        expect(screen.findAllByType(CodeBlockView).some(node => node.props.code === JSON.stringify(input))).toBe(true);
        expect(routerPush).not.toHaveBeenCalled();
    });

    it('opens nested tool routes with stable encoded route ids', async () => {
        toolDetailSetting = 'summary';
        routerPush.mockReset();

        const request = { id: 'perm1', tool: 'edit', arguments: { path: 'file.ts' } } as PendingPermissionRequest;

        const screen = await renderWithSessionTranscriptSource(<PermissionPromptCard
                    request={request}
                    location={{
                        kind: 'nested',
                        parentMessageId: 'tool:call:parent/1',
                        messageId: 'tool:call:child/2',
                        seq: 12,
                    }}
                    sessionId="session-1"
                    metadata={null}
                    canApprovePermissions={true}
                />);

        const viewToolButton = screen.findByTestId('permission-prompt-view-tool');
        expect(viewToolButton).toBeTruthy();

        await pressTestInstanceAsync(viewToolButton, 'permission-prompt-view-tool');

        expect(routerPush).toHaveBeenCalledWith('/session/session-1/message/tool%3Acall%3Aparent%2F1?jumpChildId=tool%3Acall%3Achild%2F2');
    });

    it('renders a tool preview when detail level is not title', async () => {
        toolDetailSetting = 'summary';

        const request = { id: 'perm1', tool: 'edit', arguments: { path: 'file.ts' } } as PendingPermissionRequest;

        const screen = await renderWithSessionTranscriptSource(<PermissionPromptCard
                    request={request}
                    location={null}
                    sessionId="s1"
                    metadata={null}
                    canApprovePermissions={true}
                />);

        expect(screen.tree.root.findAllByType(InlineBody)).toHaveLength(1);
    });

    it('hides the tool preview when detail level is title', async () => {
        toolDetailSetting = 'title';

        const request = { id: 'perm1', tool: 'edit', arguments: { path: 'file.ts' } } as PendingPermissionRequest;

        const screen = await renderWithSessionTranscriptSource(<PermissionPromptCard
                    request={request}
                    location={null}
                    sessionId="s1"
                    metadata={null}
                    canApprovePermissions={true}
                />);

        expect(screen.tree.root.findAllByType(InlineBody)).toHaveLength(0);
    });

    it('hides the tool preview when detail level is compact', async () => {
        toolDetailSetting = 'compact';

        const request = { id: 'perm1', tool: 'edit', arguments: { path: 'file.ts' } } as PendingPermissionRequest;

        const screen = await renderWithSessionTranscriptSource(<PermissionPromptCard
                    request={request}
                    location={null}
                    sessionId="s1"
                    metadata={null}
                    canApprovePermissions={true}
                />);

        expect(screen.tree.root.findAllByType(InlineBody)).toHaveLength(0);
    });

    it.each([
        ['Bash', 'Run command', { command: 'COMMAND_SUBTITLE' }],
        ['AskUserQuestion', 'Question', { questions: [{ question: 'COMMAND_SUBTITLE', options: [] }] }],
    ])('does not repeat a %s subtitle the visible preview already shows', async (toolName, title, input) => {
        toolDetailSetting = 'summary';

        const request = { id: 'perm1', tool: toolName, arguments: input } as PendingPermissionRequest;

        const screen = await renderWithSessionTranscriptSource(<PermissionPromptCard
                    request={request}
                    location={null}
                    sessionId="s1"
                    metadata={null}
                    canApprovePermissions={true}
                />);

        const headers = screen.tree.root.findAll(node => node.props.testID === 'permission-prompt-card'
            && Object.hasOwn(node.props, 'subtitle'));
        expect(headers.length).toBeGreaterThan(0);
        expect(headers.every(node => node.props.subtitle === null)).toBe(true);
        expect(screen.tree.root.findAllByType(InlineBody)).toHaveLength(1);
    });

    it('titles the ask by what it asks: a verb and its file, not the bare path', async () => {
        toolDetailSetting = 'summary';
        const request = { id: 'perm-title', tool: 'Edit', arguments: { file_path: 'src/billing/webhooks.ts',
            old_string: 'a', new_string: 'b' } } as PendingPermissionRequest;
        const screen = await renderWithSessionTranscriptSource(<PermissionPromptCard request={request} location={null}
            sessionId="s1" metadata={null} canApprovePermissions={true} />);
        const chrome = screen.tree.root.findAll(node => node.props.testID === 'permission-prompt-card' && Object.hasOwn(node.props, 'title'))[0];
        const { t } = await import('@/text');
        expect(chrome?.props.title).toBe(t('tools.common.permissionSummary.edit', { path: 'src/billing/webhooks.ts' }));
    });

    it('never cuts the title or the description of an ask that waits for an answer', async () => {
        toolDetailSetting = 'summary';
        const path = 'apps/website/content/field-guide/release-notes/2026/december/publishing-checklist.md';
        const request = { id: 'perm-long', tool: 'Edit', arguments: { file_path: path, old_string: 'a', new_string: 'b' } } as PendingPermissionRequest;
        const screen = await renderWithSessionTranscriptSource(<PermissionPromptCard request={request} location={null}
            chrome="inline" sessionId="s1" metadata={null} canApprovePermissions={true} />);
        const head = screen.tree.root.findAll(node => node.props.testID === 'permission-prompt-card' && Object.hasOwn(node.props, 'title'))[0];
        for (const text of [head?.props.title, head?.props.subtitle].filter(Boolean)) {
            const drawn = screen.tree.root.findAll(node => String(node.type) === 'Text' && node.props.children === text);
            expect(drawn.map(node => node.props.numberOfLines ?? null)).toEqual([null]);
        }
    });

    it('shows all of a shell command that waits for an answer, with the variables set before it', async () => {
        toolDetailSetting = 'summary';
        const command = 'REMOTE=upstream git push --force-with-lease "$REMOTE" feat/composer-drafts';
        const request = { id: 'perm-shell', tool: 'Bash', arguments: { command } } as PendingPermissionRequest;
        const commandLines = async (chrome: 'card' | 'inline') => {
            const screen = await renderWithSessionTranscriptSource(<PermissionPromptCard request={request} chrome={chrome}
                location={{ kind: 'top', messageId: `shell-${chrome}`, seq: null }} sessionId="session-1" metadata={null}
                canApprovePermissions={true} />);
            const textOf = (node: { children: readonly unknown[] }): string => node.children
                .map(child => typeof child === 'string' ? child : textOf(child as { children: readonly unknown[] })).join('');
            const text = screen.tree.root.findAll(node => String(node.type) === 'Text' && node.props.selectable
                && textOf(node).includes('git push'));
            return text.map(node => ({ text: textOf(node), numberOfLines: node.props.numberOfLines ?? null }));
        };
        expect(await commandLines('inline')).toEqual([{ text: command, numberOfLines: null }]);
        expect(await commandLines('card')).toEqual([{ text: command, numberOfLines: null }]);
    });

    it('names the command and never a title beside it', async () => {
        const { PermissionPromptCard } = await import('./PermissionPromptCard');
        const request: PendingPermissionRequest = { id: 'p-title', kind: 'permission', tool: 'execute',
            arguments: { command: 'rm -rf build', title: 'Clean up' }, createdAt: 1 };
        const screen = await renderWithSessionTranscriptSource(<PermissionPromptCard sessionId="session-1" request={request}
            location={null} metadata={null} canApprovePermissions />);
        expect(screen.getTextContent()).toContain('rm -rf build');
        expect(screen.getTextContent()).not.toContain('Clean up');
    });

    it('says that the Agent named no command and quotes its words, at every detail level', async () => {
        const { PermissionPromptCard } = await import('./PermissionPromptCard');
        const request: PendingPermissionRequest = { id: 'p-words', kind: 'permission', tool: 'execute',
            arguments: { _acp: { title: 'Clean up', kind: 'execute' } }, createdAt: 1,
            nativeChoices: { requirementId: 'rule', source: 'acp', choices: [{ id: 'always', label: 'Always allow', scope: 'localPersistent',
                decision: 'approved', rulePreview: 'git fetch', response: { approved: true } }] } };
        for (const level of ['summary', 'title'] as const) {
            toolDetailSetting = level;
            const screen = await renderWithSessionTranscriptSource(<PermissionPromptCard sessionId="session-1" request={request}
                location={null} metadata={null} canApprovePermissions />);
            expect(screen.getTextContent()).toContain('tools.common.permissionSummary.commandUnstated');
            expect(screen.findByTestId('permission-prompt-agent-words')).toBeTruthy();
        }
        toolDetailSetting = 'summary';
    });

    it('does not render when the session is inactive', async () => {
        toolDetailSetting = 'summary';

        const request = { id: 'perm-inactive', tool: 'edit', arguments: { path: 'file.ts' } } as PendingPermissionRequest;

        const screen = await renderWithSessionTranscriptSource(
            <PermissionPromptCard
                request={request}
                location={null}
                sessionId="session-1"
                metadata={null}
                canApprovePermissions={true}
                disabledReason="inactive"
            />,
        );

        expect(screen.findAllByTestId('permission-prompt-card')).toHaveLength(0);
    });
});

function findStyledNodes(root: { findAll: (predicate: (node: any) => boolean) => any[] }, key: string, value: unknown) {
    const flatten = (style: unknown): Record<string, unknown> => {
        if (Array.isArray(style)) return Object.assign({}, ...style.map(flatten));
        return style && typeof style === 'object' ? (style as Record<string, unknown>) : {};
    };
    return root.findAll((node) => typeof node.type === 'string' && flatten(node.props?.style)[key] === value);
}
