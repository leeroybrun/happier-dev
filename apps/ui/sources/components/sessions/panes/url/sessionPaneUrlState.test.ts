import { describe, expect, it, vi } from 'vitest';

import type { SessionScmReviewComparison } from '../details/sessionDetailsTabBuilders';

import { applySessionPaneUrlState, buildActiveDetailsRouteParams, createSessionPaneDetailsTab, deriveSessionPaneUrlStateFromScopeState, parseSessionPaneUrlState, reconcileSessionPaneScopeFromUrlState, serializeSessionPaneUrlState } from './sessionPaneUrlState';

describe('sessionPaneUrlState', () => {
    it('keeps the original terminal pane on the standalone Details address after reload', () => {
        const terminal = { kind: 'terminal' as const, terminalInstanceId: 'shell-a' };
        const tab = createSessionPaneDetailsTab(terminal)!;
        const source = 'workspace:pane:original-tab:session:shared-session';
        const params = buildActiveDetailsRouteParams([tab], tab.key, undefined, source);
        const restored = parseSessionPaneUrlState(params)?.details;
        expect(restored).toEqual({ ...terminal, terminalPaneInstanceKey: 'original-tab' });
        const restoredTab = createSessionPaneDetailsTab(restored!)!;
        expect(buildActiveDetailsRouteParams([restoredTab], restoredTab.key)).toEqual(params);
    });

    it.each(['included', 'pending'] as const)('preserves a captured %s review across tab restore and URL reload', area => {
        const target = { kind: 'scmReview' as const,
            comparison: { kind: 'workingTree' as const, area, comparisonId: 'captured' }, view: 'files' as const };
        expect(parseSessionPaneUrlState(serializeSessionPaneUrlState({ details: target }))?.details).toEqual(target);
        const tab = createSessionPaneDetailsTab(target)!;
        expect(parseSessionPaneUrlState(buildActiveDetailsRouteParams([tab], tab.key))?.details).toEqual(target);
    });
    it.each(['/repo', 'C:\\Users\\Zoë\\repo', '\\\\server\\share\\repo'])('retains captured base %s through View/Edit, scope changes and URL reload without merging cwd-relative tabs', (rootPath) => {
        const target = { kind: 'file' as const, path: 'nested/a.ts', rootPath, view: 'changes' as const,
            changes: { kind: 'turnCheckpoint' as const, turnId: 'turn-4' } };
        const tab = createSessionPaneDetailsTab(target)!;
        const cwdTab = createSessionPaneDetailsTab({ kind: 'file', path: target.path })!;
        expect(tab.key).not.toBe(cwdTab.key);
        const params = buildActiveDetailsRouteParams([tab], tab.key, {
            [tab.key]: { view: { mode: 'edit', changesScope: { kind: 'workingTree' } } },
        });
        const restored = parseSessionPaneUrlState(params)?.details;
        expect(restored).toMatchObject({ path: target.path, rootPath, view: 'edit', changes: { kind: 'workingTree' } });
        expect(createSessionPaneDetailsTab(restored!)?.key).toBe(tab.key);
    });
    it('uses the canonical Windows root identity across equivalent separator and case spelling', () => {
        const tab = createSessionPaneDetailsTab({ kind: 'file', path: 'nested/a.ts', rootPath: 'C:\\Users\\Zoë\\repo\\' });
        const same = createSessionPaneDetailsTab({ kind: 'file', path: 'nested/a.ts', rootPath: 'c:/users/zoë/repo' });
        expect(tab?.key).toBe(same?.key);
    });

    it('keeps exact revision range endpoints in comparison and file deep links', () => {
        const before = 'a'.repeat(40);
        const after = 'b'.repeat(40);
        const target = { kind: 'scmReview' as const, comparison: { kind: 'revisionRange' as const, baseOid: before, headOid: after }, view: 'files' as const };
        const params = serializeSessionPaneUrlState({ details: target });
        expect(parseSessionPaneUrlState(params)?.details).toEqual(target);
        const tab = createSessionPaneDetailsTab(target)!;
        expect(parseSessionPaneUrlState(buildActiveDetailsRouteParams([tab], tab.key))?.details).toEqual(target);
        expect(parseSessionPaneUrlState({ ...params, baseOid: 'HEAD' })?.details).toEqual({ kind: 'scmReview', view: 'files' });
    });

    it('preserves literal file path spelling through parsing, construction and outward links', () => {
        const path = ' leading /LICENSE ';
        const state = parseSessionPaneUrlState({ details: 'file', path });
        expect(state?.details).toEqual({ kind: 'file', path });
        const tab = createSessionPaneDetailsTab({ kind: 'file', path })!;
        expect(tab.resource).toMatchObject({ path });
        expect(buildActiveDetailsRouteParams([tab], tab.key)).toMatchObject({ path });
    });
    it('reflects current file view rather than replaying the opening link after a user changes mode', () => {
        const tab = createSessionPaneDetailsTab({ kind: 'file', path: 'src/a.ts', view: 'changes' })!;
        const read = (mode: 'file' | 'diff' | 'markdown' | 'edit') => deriveSessionPaneUrlStateFromScopeState({
            right: { isOpen: false, activeTabId: null }, bottom: { isOpen: false, activeTabId: null },
            details: { isOpen: true, tabs: [tab], activeTabKey: tab.key, tabState: { [tab.key]: { view: { mode } } } },
        })?.details;
        expect(read('file')).toMatchObject({ view: 'view' });
        expect(read('diff')).toMatchObject({ view: 'changes' });
        expect(read('markdown')).not.toHaveProperty('view');
        expect(read('edit')).toMatchObject({ view: 'edit' });
        expect(parseSessionPaneUrlState(buildActiveDetailsRouteParams([tab], tab.key, {
            [tab.key]: { view: { mode: 'edit' } },
        }))?.details).toMatchObject({ view: 'edit' });
    });
    it('uses the tab view Changes scope after file.view.set supersedes its opening link', () => {
        const tab = createSessionPaneDetailsTab({ kind: 'file', path: 'src/a.ts', changes: { kind: 'turnCheckpoint', turnId: 'turn-4' } })!;
        const state = { right: { isOpen: false, activeTabId: null }, bottom: { isOpen: false, activeTabId: null },
            details: { isOpen: true, tabs: [tab], activeTabKey: tab.key, tabState: { [tab.key]: { view: { changesScope: { kind: 'workingTree' } } } } } };
        expect(deriveSessionPaneUrlStateFromScopeState(state)?.details)
            .toMatchObject({ changes: { kind: 'workingTree' } });
    });
    it.each<SessionScmReviewComparison>([
        { kind: 'turnCheckpoint', turnId: 'turn-4' },
        { kind: 'session' },
        { kind: 'workingTree' },
    ])('carries a file Changes scope through links and the existing file tab identity ($kind)', (changes) => {
        const target = { kind: 'file' as const, path: 'src/a.ts', changes };
        const params = serializeSessionPaneUrlState({ details: target });
        expect(parseSessionPaneUrlState(params)?.details).toEqual(target);
        const tab = createSessionPaneDetailsTab(target);
        expect(tab?.key).toBe('file:src/a.ts');
        expect(tab?.resource).toMatchObject({ changes });
        expect(parseSessionPaneUrlState(buildActiveDetailsRouteParams([tab], tab!.key))?.details).toEqual(target);
    });
    it('roundtrips the explicitly chosen evidence Session without treating it as destination authority', () => {
        const params = { details: 'scmReview', comparison: 'turnCheckpoint', turnId: 'turn-2', view: 'files', evidenceSessionId: 'chosen-session' };
        const state = parseSessionPaneUrlState(params);
        expect(state?.details).toMatchObject({ evidenceSessionId: 'chosen-session' });
        const tab = createSessionPaneDetailsTab(state!.details!);
        expect(serializeSessionPaneUrlState(state!)).toEqual(params);
        expect(buildActiveDetailsRouteParams([tab], tab!.key)).toEqual(params);
    });
    it.each([true, false])('preserves Files Explain=%s through navigation and the shared pane target', (explain) => {
        const state = parseSessionPaneUrlState({ details: 'scmReview', comparison: 'workingTree', view: 'files', explain: String(explain) });
        expect(state?.details).toMatchObject({ kind: 'scmReview', explain });
        const params = serializeSessionPaneUrlState(state!);
        expect(params.explain).toBe(String(explain));
        const tab = createSessionPaneDetailsTab(state!.details!);
        expect(tab?.resource).toMatchObject({ kind: 'scmReview', explain });
        expect(parseSessionPaneUrlState(buildActiveDetailsRouteParams([tab], tab!.key))).toEqual(state);
    });
    it('keeps old Files links valid and ignores malformed Explain values', () => {
        for (const params of [{ details: 'scmReview' }, { details: 'scmReview', explain: 'yes' }]) {
            const state = parseSessionPaneUrlState(params);
            expect(state).toEqual({ details: { kind: 'scmReview' } });
            expect(createSessionPaneDetailsTab(state!.details!)?.resource).toEqual({ kind: 'scmReview', scope: 'working' });
        }
    });
    it('carries a typed file anchor through URL, destination tab and active-tab URL', () => {
        const target = { kind: 'file' as const, path: 'src/a.ts', anchor: { kind: 'fileLine' as const, startLine: 12 } };
        const params = serializeSessionPaneUrlState({ details: target });
        expect(parseSessionPaneUrlState(params)?.details).toEqual(target);
        const tab = createSessionPaneDetailsTab(target, { sessionId: 's1', serverId: 'home-a' });
        expect(tab?.resource).toMatchObject({ path: 'src/a.ts', anchor: target.anchor });
        expect(parseSessionPaneUrlState(buildActiveDetailsRouteParams([tab], tab!.key))?.details).toEqual(target);
    });
    it('preserves an explicit diff range source without inferring it from a side', () => {
        const target = { kind: 'file' as const, path: 'src/a.ts', anchorSource: 'diff' as const,
            anchor: { kind: 'range' as const, filePath: 'src/a.ts', startLine: 12, endLine: 14 } };
        const params = serializeSessionPaneUrlState({ details: target });
        expect(parseSessionPaneUrlState(params)?.details).toEqual(target);
        const tab = createSessionPaneDetailsTab(target, { sessionId: 's1', serverId: 'home-a' });
        expect(parseSessionPaneUrlState(buildActiveDetailsRouteParams([tab], tab!.key))?.details).toEqual(target);
        expect(deriveSessionPaneUrlStateFromScopeState({ right: { isOpen: false, activeTabId: null }, bottom: { isOpen: false, activeTabId: null },
            details: { isOpen: true, tabs: [tab!], activeTabKey: tab!.key } })?.details).toEqual(target);
    });
    it('roundtrips a receipt-only captured turn without inventing a turn id', () => {
        const params = { details: 'scmReview', comparison: 'turnCheckpoint', checkpointReceiptId: 'receipt-4', comparisonId: 'captured-4', view: 'walkthrough' };
        const state = parseSessionPaneUrlState(params);
        expect(state?.details).toMatchObject({ comparison: { kind: 'turnCheckpoint', checkpointReceiptId: 'receipt-4', comparisonId: 'captured-4' } });
        if (!state) throw new Error('The captured receipt-only turn must be a valid pane target');
        expect(serializeSessionPaneUrlState(state)).toEqual(params);
    });
    it('preserves a receipt saved-result address through links and tab resources', () => {
        const comparison = { kind: 'workingTree' as const, comparisonId: 'captured-reading',
            savedResult: { cwd: '/other checkout/reading', resultId: 'saved-reading' } };
        const target = { kind: 'scmReview' as const, comparison, view: 'walkthrough' as const };
        const params = serializeSessionPaneUrlState({ details: target });
        expect(parseSessionPaneUrlState(params)?.details).toEqual(target);
        const tab = createSessionPaneDetailsTab(target, { sessionId: 'carrier', serverId: 'home' })!;
        expect(parseSessionPaneUrlState(buildActiveDetailsRouteParams([tab], tab.key))?.details).toEqual(target);
    });
    it('preserves a captured comparison identity through links and tab resources', () => {
        const target = { kind: 'scmReview' as const, comparison: { kind: 'session' as const, comparisonId: 'captured-1' }, view: 'walkthrough' as const };
        const state = parseSessionPaneUrlState({ details: 'scmReview', comparison: 'session', comparisonId: 'captured-1', view: 'walkthrough' });
        expect(state?.details).toEqual(target);
        const tab = createSessionPaneDetailsTab(target, { sessionId: 's', serverId: 'home' });
        expect(buildActiveDetailsRouteParams([tab], tab!.key)).toMatchObject({ comparisonId: 'captured-1' });
        const pr = { kind: 'scmReview' as const, comparison: { kind: 'pullRequest' as const,
            locator: { providerId: 'github', repository: 'org/repo', number: 42, baseOid: 'base', headOid: 'head' }, comparisonId: 'pr-captured' }, view: 'walkthrough' as const };
        const prTab = createSessionPaneDetailsTab(pr, { sessionId: 's', serverId: 'home' });
        const route = buildActiveDetailsRouteParams([prTab], prTab!.key);
        expect(parseSessionPaneUrlState(route)?.details).toEqual(pr);
    });
    it('carries the Session Computer through the link, the destination tab and the active-tab URL', () => {
        const machineId = 'machine-1';
        const params = { details: 'computer', machineId };
        const state = parseSessionPaneUrlState(params);
        expect(state).toEqual({ details: { kind: 'computerScreen', machineId } });
        expect(serializeSessionPaneUrlState(state!)).toEqual(params);
        const tab = createSessionPaneDetailsTab(state!.details!);
        expect(tab).toMatchObject({ key: `computer-screen:${machineId}`, kind: 'computerScreen',
            resource: { kind: 'computerScreen', machineId }, isPinned: true });
        expect(buildActiveDetailsRouteParams([tab], tab!.key)).toEqual(params);
        expect(deriveSessionPaneUrlStateFromScopeState({ right: { isOpen: false, activeTabId: null }, bottom: { isOpen: false, activeTabId: null },
            details: { isOpen: true, tabs: [tab!], activeTabKey: tab!.key } })).toEqual(state);
        // A Computer link without its machine names nothing to show.
        expect(parseSessionPaneUrlState({ details: 'computer' })).toBeNull();
    });
    it('constructs independent route-selected surfaces without writing shared pane selection', () => {
        const address = { serverId: 'home-a', sessionId: 'same-session' };
        const first = createSessionPaneDetailsTab({ kind: 'file', path: 'src/first.ts' }, address);
        const second = createSessionPaneDetailsTab({ kind: 'file', path: 'src/second.ts' }, address);
        expect(buildActiveDetailsRouteParams([first], first?.key ?? null)).toEqual({ details: 'file', path: 'src/first.ts' });
        expect(buildActiveDetailsRouteParams([second], second?.key ?? null)).toEqual({ details: 'file', path: 'src/second.ts' });
        expect(first).toMatchObject({ isPinned: true, isPreview: false, resource: { path: 'src/first.ts' } });
        const discussion = createSessionPaneDetailsTab({ kind: 'discussion', discussionId: 'discussion-1' }, address);
        expect(discussion?.resource).toMatchObject({ target: { address, discussionId: 'discussion-1' } });
        expect(createSessionPaneDetailsTab({ kind: 'discussion', discussionId: 'discussion-1' })).toBeNull();
        expect(createSessionPaneDetailsTab({ kind: 'file', path: '../private' }, address)).toBeNull();
        expect(createSessionPaneDetailsTab({ kind: 'scmPullRequest' }, address)?.resource).toEqual({ kind: 'scmPullRequest' });
        expect(createSessionPaneDetailsTab({ kind: 'board', focusTarget: { kind: 'item', itemId: 'board-item' } }, address)?.resource).toEqual({ kind: 'board', focusTarget: { kind: 'item', itemId: 'board-item' } });
    });

    it('carries the Files comparison and view through the link and the tab, so a turn card opens that exact turn', () => {
        const address = { serverId: 'home-a', sessionId: 'session-1' };
        const parsed = parseSessionPaneUrlState({ details: 'scmReview', comparison: 'turnCheckpoint', turnId: 'turn-4', view: 'files' });
        expect(parsed).toEqual({ details: { kind: 'scmReview', comparison: { kind: 'turnCheckpoint', turnId: 'turn-4' }, view: 'files' } });
        if (!parsed?.details) throw new Error('Expected the review destination to parse');
        expect(serializeSessionPaneUrlState(parsed)).toEqual({ details: 'scmReview', comparison: 'turnCheckpoint', turnId: 'turn-4', view: 'files' });
        const tab = createSessionPaneDetailsTab(parsed.details, address);
        expect(tab?.key).toBe('scmReview:working');
        expect(tab?.resource).toEqual({ kind: 'scmReview', scope: 'working', comparison: { kind: 'turnCheckpoint', turnId: 'turn-4' }, view: 'files' });
        // The tab says which view of which comparison it shows (lab WT8: "Files · This session").
        expect(tab?.title).toBe('Files · Turn');
        expect(createSessionPaneDetailsTab({ kind: 'scmReview', comparison: { kind: 'session' }, view: 'files' }, address)?.title).toBe('Files · This session');
        expect(createSessionPaneDetailsTab({ kind: 'scmReview', comparison: { kind: 'workingTree' } }, address)?.title).toBe('Files · Pending changes');
        expect(buildActiveDetailsRouteParams([tab], tab?.key ?? null)).toEqual({ details: 'scmReview', comparison: 'turnCheckpoint', turnId: 'turn-4', view: 'files' });
        expect(deriveSessionPaneUrlStateFromScopeState({
            right: { isOpen: false, activeTabId: null },
            bottom: { isOpen: false, activeTabId: null },
            details: { isOpen: true, tabs: [tab!], activeTabKey: tab!.key },
        })).toEqual({ details: { kind: 'scmReview', comparison: { kind: 'turnCheckpoint', turnId: 'turn-4' }, view: 'files' } });

        expect(parseSessionPaneUrlState({ details: 'scmReview', comparison: 'branch', head: 'feature', base: 'main' })?.details)
            .toEqual({ kind: 'scmReview', comparison: { kind: 'branch', head: 'feature', base: 'main' } });
        expect(parseSessionPaneUrlState({ details: 'scmReview', comparison: 'commit', commit: 'abc1234' })?.details)
            .toEqual({ kind: 'scmReview', comparison: { kind: 'commit', commit: 'abc1234' } });
        expect(parseSessionPaneUrlState({ details: 'scmReview', comparison: 'turnCheckpoint', turnId: 'turn-4', evidence: 'checkpoint' })?.details)
            .toEqual({ kind: 'scmReview', comparison: { kind: 'turnCheckpoint', turnId: 'turn-4', evidence: 'checkpoint' } });
        expect(parseSessionPaneUrlState({ details: 'scmReview', comparison: 'turnCheckpoint', turnId: 'turn-4', evidence: 'guess' })?.details)
            .toEqual({ kind: 'scmReview', comparison: { kind: 'turnCheckpoint', turnId: 'turn-4' } });
        expect(parseSessionPaneUrlState({ details: 'scmReview', comparison: 'session' })?.details)
            .toEqual({ kind: 'scmReview', comparison: { kind: 'session' } });
        // An incomplete selector is not guessed: the link opens the default comparison instead of a wrong one.
        expect(parseSessionPaneUrlState({ details: 'scmReview', comparison: 'turnCheckpoint' })?.details).toEqual({ kind: 'scmReview' });
        expect(parseSessionPaneUrlState({ details: 'scmReview', comparison: 'branch', head: 'feature' })?.details).toEqual({ kind: 'scmReview' });
        expect(parseSessionPaneUrlState({ details: 'scmReview', view: 'sideways' })?.details).toEqual({ kind: 'scmReview' });
    });

    describe('parseSessionPaneUrlState', () => {
        it('returns null when no pane params are present', () => {
            expect(parseSessionPaneUrlState({})).toBeNull();
        });

        it('parses right tab id', () => {
            expect(parseSessionPaneUrlState({ right: 'collaboration' })).toEqual({ rightTabId: 'collaboration' });
            expect(parseSessionPaneUrlState({ right: 'files' })).toEqual({ rightTabId: 'files' });
            expect(parseSessionPaneUrlState({ right: 'git' })).toEqual({ rightTabId: 'git' });
            expect(parseSessionPaneUrlState({ right: 'terminal' })).toEqual({ rightTabId: 'terminal' });
        });

        it('parses bottom terminal tab id', () => {
            expect(parseSessionPaneUrlState({ bottom: 'terminal' })).toEqual({ bottomTabId: 'terminal' });
        });

        it('parses file details target', () => {
            expect(parseSessionPaneUrlState({ details: 'file', path: 'src/app.ts' })).toEqual({
                details: { kind: 'file', path: 'src/app.ts' },
            });
        });

        it('parses file details target with spaces', () => {
            expect(parseSessionPaneUrlState({ details: 'file', path: 'dir/my file.ts' })).toEqual({
                details: { kind: 'file', path: 'dir/my file.ts' },
            });
        });

        it('rejects unsafe file details paths', () => {
            expect(parseSessionPaneUrlState({ details: 'file', path: '/etc/passwd' })).toBeNull();
            expect(parseSessionPaneUrlState({ details: 'file', path: '~/secrets.txt' })).toBeNull();
            expect(parseSessionPaneUrlState({ details: 'file', path: '../secrets.txt' })).toBeNull();
            expect(parseSessionPaneUrlState({ details: 'file', path: 'src/../../secrets.txt' })).toBeNull();
            expect(parseSessionPaneUrlState({ details: 'file', path: 'C:\\\\Windows\\\\system.ini' })).toBeNull();
        });

        it('parses commit details target', () => {
            expect(parseSessionPaneUrlState({ details: 'commit', sha: '0338a0f' })).toEqual({
                details: { kind: 'commit', sha: '0338a0f' },
            });
        });

        it('parses SCM review details target', () => {
            expect(parseSessionPaneUrlState({ details: 'scmReview' })).toEqual({
                details: { kind: 'scmReview' },
            });
        });

        it('parses SCM stash details target', () => {
            expect(parseSessionPaneUrlState({ details: 'scmStash' })).toEqual({
                details: { kind: 'scmStash' },
            });
        });

        it('reopens the new pull request destination from its link', () => {
            const parsed = parseSessionPaneUrlState({ details: 'scmPullRequest' });
            expect(parsed).toEqual({ details: { kind: 'scmPullRequest' } });
            if (!parsed) throw new Error('Expected the pull request destination to parse');
            const pane = { openRight: vi.fn(), setRightTab: vi.fn(), openBottom: vi.fn(), setBottomTab: vi.fn(), openDetailsTab: vi.fn() };
            applySessionPaneUrlState(pane as any, parsed);
            expect(pane.openDetailsTab).toHaveBeenCalledWith(
                expect.objectContaining({ key: 'scmPullRequest', kind: 'scmPullRequest', resource: { kind: 'scmPullRequest' } }),
                { intent: 'pinned', present: false },
            );
        });

        it('parses terminal details target', () => {
            expect(parseSessionPaneUrlState({ details: 'terminal' })).toEqual({
                details: { kind: 'terminal' },
            });
        });

        it('parses terminal details target with an explicit terminal instance id', () => {
            expect(parseSessionPaneUrlState({ details: 'terminal', terminalInstanceId: 'term-7' })).toEqual({
                details: { kind: 'terminal', terminalInstanceId: 'term-7' },
            });
        });

        it('parses exact discussion details targets without parsing the Session address from a compound key', () => {
            expect(parseSessionPaneUrlState({
                details: 'discussion',
                discussionId: 'discussion:1',
            })).toEqual({
                details: { kind: 'discussion', discussionId: 'discussion:1' },
            });
            expect(parseSessionPaneUrlState({ details: 'discussion' })).toBeNull();
        });

        it('parses a Board item as a typed focus target without parsing a compound tab key', () => {
            expect(parseSessionPaneUrlState({
                details: 'board',
                boardItemId: 'item:with:colons',
            })).toEqual({
                details: { kind: 'board', focusTarget: { kind: 'item', itemId: 'item:with:colons' } },
            });
            expect(parseSessionPaneUrlState({ details: 'board' })).toEqual({
                details: { kind: 'board' },
            });
        });
    });

    describe('applySessionPaneUrlState', () => {
        it('opens the exact Board item through the typed Details tab owner', () => {
            const pane = {
                openRight: vi.fn(),
                setRightTab: vi.fn(),
                openBottom: vi.fn(),
                setBottomTab: vi.fn(),
                openDetailsTab: vi.fn(),
            };

            applySessionPaneUrlState(pane as any, {
                details: { kind: 'board', focusTarget: { kind: 'item', itemId: 'item:with:colons' } },
            });

            expect(pane.openDetailsTab).toHaveBeenCalledWith(
                expect.objectContaining({
                    kind: 'board',
                    resource: {
                        kind: 'board',
                        focusTarget: { kind: 'item', itemId: 'item:with:colons' },
                    },
                }),
                { intent: 'pinned', present: false },
            );
        });
        it('opens right + details panes from url state', () => {
            const pane = {
                openRight: vi.fn(),
                setRightTab: vi.fn(),
                openDetailsTab: vi.fn(),
            };

            applySessionPaneUrlState(pane as any, {
                rightTabId: 'files',
                details: { kind: 'file', path: 'apps/ui/sources/index.ts' },
            });

            expect(pane.openRight).toHaveBeenCalledWith({ tabId: 'files', present: false });

            expect(pane.openDetailsTab).toHaveBeenCalledWith(
                expect.objectContaining({
                    key: 'file:apps/ui/sources/index.ts',
                    kind: 'file',
                    title: 'index.ts',
                    resource: { kind: 'file', path: 'apps/ui/sources/index.ts' },
                }),
                { present: false },
            );
        });

        it('opens the terminal tab when requested in url state', () => {
            const pane = {
                openRight: vi.fn(),
                setRightTab: vi.fn(),
                openBottom: vi.fn(),
                setBottomTab: vi.fn(),
                openDetailsTab: vi.fn(),
            };

            applySessionPaneUrlState(pane as any, {
                rightTabId: 'terminal',
            });

            expect(pane.openRight).toHaveBeenCalledWith({ tabId: 'terminal', present: false });

            expect(pane.openBottom).toHaveBeenCalledTimes(0);
            expect(pane.setBottomTab).toHaveBeenCalledTimes(0);
            expect(pane.openDetailsTab).toHaveBeenCalledTimes(0);
        });

        it('opens the bottom terminal tab when requested in url state', () => {
            const pane = {
                openRight: vi.fn(),
                setRightTab: vi.fn(),
                openBottom: vi.fn(),
                setBottomTab: vi.fn(),
                openDetailsTab: vi.fn(),
            };

            applySessionPaneUrlState(pane as any, {
                bottomTabId: 'terminal',
            });

            expect(pane.openBottom).toHaveBeenCalledWith({ tabId: 'terminal' });
            expect(pane.setBottomTab).toHaveBeenCalledWith('terminal');
            expect(pane.openRight).toHaveBeenCalledTimes(0);
            expect(pane.setRightTab).toHaveBeenCalledTimes(0);
            expect(pane.openDetailsTab).toHaveBeenCalledTimes(0);
        });

        it('opens the details terminal tab when requested in url state', () => {
            const pane = {
                openRight: vi.fn(),
                setRightTab: vi.fn(),
                openBottom: vi.fn(),
                setBottomTab: vi.fn(),
                openDetailsTab: vi.fn(),
            };

            applySessionPaneUrlState(pane as any, {
                details: { kind: 'terminal' },
            });

            expect(pane.openRight).toHaveBeenCalledTimes(0);
            expect(pane.openBottom).toHaveBeenCalledTimes(0);
            expect(pane.openDetailsTab).toHaveBeenCalledWith(
                expect.objectContaining({
                    key: 'terminal:embedded',
                    kind: 'terminal',
                    resource: expect.objectContaining({
                        kind: 'terminal',
                        terminalInstanceId: 'embedded',
                    }),
                }),
                { intent: 'pinned', present: false },
            );
        });

        it('restores an explicit terminal details instance from url state', () => {
            const pane = {
                openRight: vi.fn(),
                setRightTab: vi.fn(),
                openBottom: vi.fn(),
                setBottomTab: vi.fn(),
                openDetailsTab: vi.fn(),
            };

            applySessionPaneUrlState(pane as any, {
                details: { kind: 'terminal', terminalInstanceId: 'term-7' },
            });

            expect(pane.openDetailsTab).toHaveBeenCalledWith(
                expect.objectContaining({
                    key: 'terminal:term-7',
                    kind: 'terminal',
                    resource: expect.objectContaining({
                        kind: 'terminal',
                        terminalInstanceId: 'term-7',
                    }),
                }),
                { intent: 'pinned', present: false },
            );
        });

        it('opens the SCM review details tab when requested in url state', () => {
            const pane = {
                openRight: vi.fn(),
                setRightTab: vi.fn(),
                openBottom: vi.fn(),
                setBottomTab: vi.fn(),
                openDetailsTab: vi.fn(),
            };

            applySessionPaneUrlState(pane as any, {
                details: { kind: 'scmReview' },
            });

            expect(pane.openDetailsTab).toHaveBeenCalledWith(
                expect.objectContaining({
                    key: 'scmReview:working',
                    kind: 'scmReview',
                    resource: { kind: 'scmReview', scope: 'working' },
                }),
                { intent: 'pinned', present: false },
            );
        });

        it('opens the SCM stash details tab when requested in url state', () => {
            const pane = {
                openRight: vi.fn(),
                setRightTab: vi.fn(),
                openBottom: vi.fn(),
                setBottomTab: vi.fn(),
                openDetailsTab: vi.fn(),
            };

            applySessionPaneUrlState(pane as any, {
                details: { kind: 'scmStash' },
            });

            expect(pane.openDetailsTab).toHaveBeenCalledWith(
                expect.objectContaining({
                    key: 'scmStash',
                    kind: 'scmStash',
                    resource: { kind: 'scmStash' },
                }),
                { intent: 'pinned', present: false },
            );
        });

        it('opens a discussion using the separately supplied exact Session address', () => {
            const pane = {
                openRight: vi.fn(),
                setRightTab: vi.fn(),
                openBottom: vi.fn(),
                setBottomTab: vi.fn(),
                openDetailsTab: vi.fn(),
            };

            applySessionPaneUrlState(pane as any, {
                details: { kind: 'discussion', discussionId: 'discussion:1' },
            }, { serverId: 'home:a', sessionId: 'session:1' });

            expect(pane.openDetailsTab).toHaveBeenCalledWith(expect.objectContaining({
                key: 'discussion:["home:a","session:1"]:discussion:1',
                resource: {
                    kind: 'discussion',
                    target: {
                        kind: 'discussion',
                        address: { serverId: 'home:a', sessionId: 'session:1' },
                        discussionId: 'discussion:1',
                    },
                },
            }), { present: false });
        });

        it('ignores unsafe file paths in url state', () => {
            const pane = {
                openRight: vi.fn(),
                setRightTab: vi.fn(),
                openDetailsTab: vi.fn(),
            };

            applySessionPaneUrlState(pane as any, {
                rightTabId: 'files',
                details: { kind: 'file', path: '/etc/passwd' },
            });

            expect(pane.openRight).toHaveBeenCalledWith({ tabId: 'files', present: false });

            expect(pane.openDetailsTab).toHaveBeenCalledTimes(0);
        });
    });

    describe('serializeSessionPaneUrlState', () => {
        it('serializes terminal tab state', () => {
            expect(
                serializeSessionPaneUrlState({
                    rightTabId: 'terminal',
                })
            ).toEqual({
                right: 'terminal',
            });
        });

        it('serializes bottom terminal tab state', () => {
            expect(
                serializeSessionPaneUrlState({
                    bottomTabId: 'terminal',
                })
            ).toEqual({
                bottom: 'terminal',
            });
        });

        it('serializes file details state', () => {
            expect(
                serializeSessionPaneUrlState({
                    rightTabId: 'files',
                    details: { kind: 'file', path: 'src/app.ts' },
                })
            ).toEqual({
                right: 'files',
                details: 'file',
                path: 'src/app.ts',
            });
        });

        it('serializes commit details state', () => {
            expect(
                serializeSessionPaneUrlState({
                    rightTabId: 'git',
                    details: { kind: 'commit', sha: '0338a0f' },
                })
            ).toEqual({
                right: 'git',
                details: 'commit',
                sha: '0338a0f',
            });
        });

        it('serializes SCM review details state', () => {
            expect(
                serializeSessionPaneUrlState({
                    details: { kind: 'scmReview' },
                })
            ).toEqual({
                details: 'scmReview',
            });
        });

        it('serializes SCM stash details state', () => {
            expect(
                serializeSessionPaneUrlState({
                    details: { kind: 'scmStash' },
                })
            ).toEqual({
                details: 'scmStash',
            });
        });

        it('serializes terminal details state', () => {
            expect(
                serializeSessionPaneUrlState({
                    details: { kind: 'terminal' },
                })
            ).toEqual({
                details: 'terminal',
            });
        });

        it('serializes terminal details state with an explicit terminal instance id', () => {
            expect(
                serializeSessionPaneUrlState({
                    details: { kind: 'terminal', terminalInstanceId: 'term-7' },
                })
            ).toEqual({
                details: 'terminal',
                terminalInstanceId: 'term-7',
            });
        });
    });

    describe('deriveSessionPaneUrlStateFromScopeState', () => {
        it('uses the Details route classification for a legacy commit resource', () => {
            const tab = { key: 'commit:0338a0f', kind: 'commit', resource: { commitHash: '0338a0f subject' } };
            const routeState = parseSessionPaneUrlState(buildActiveDetailsRouteParams([tab], tab.key));
            expect(routeState).toEqual({ details: { kind: 'commit', sha: '0338a0f' } });
            expect(deriveSessionPaneUrlStateFromScopeState({
                right: { isOpen: false, activeTabId: null },
                bottom: { isOpen: false, activeTabId: null },
                details: { isOpen: true, tabs: [tab], activeTabKey: tab.key },
            })).toEqual(routeState);
        });

        it('derives an active file tab', () => {
            expect(
                deriveSessionPaneUrlStateFromScopeState({
                    right: { isOpen: true, activeTabId: 'files', tabState: {} },
                    bottom: { isOpen: false, activeTabId: null, tabState: {} },
                    details: {
                        isOpen: true,
                        tabs: [
                            {
                                key: 'file:src/app.ts',
                                kind: 'file',
                                title: 'app.ts',
                                resource: { kind: 'file', path: 'src/app.ts' },
                                isPinned: true,
                                isPreview: false,
                            },
                        ],
                        activeTabKey: 'file:src/app.ts',
                    },
                } as any)
            ).toEqual({
                rightTabId: 'files',
                details: { kind: 'file', path: 'src/app.ts' },
            });
        });

        it('derives an active terminal tab', () => {
            expect(
                deriveSessionPaneUrlStateFromScopeState({
                    right: { isOpen: true, activeTabId: 'terminal', tabState: {} },
                    bottom: { isOpen: false, activeTabId: null, tabState: {} },
                    details: {
                        isOpen: false,
                        tabs: [],
                        activeTabKey: null,
                    },
                } as any)
            ).toEqual({
                rightTabId: 'terminal',
            });
        });

        it('derives an active bottom terminal tab', () => {
            expect(
                deriveSessionPaneUrlStateFromScopeState({
                    right: { isOpen: false, activeTabId: null, tabState: {} },
                    bottom: { isOpen: true, activeTabId: 'terminal', tabState: {} },
                    details: {
                        isOpen: false,
                        tabs: [],
                        activeTabKey: null,
                    },
                } as any)
            ).toEqual({
                bottomTabId: 'terminal',
            });
        });

        it('derives an active terminal details tab', () => {
            expect(
                deriveSessionPaneUrlStateFromScopeState({
                    right: { isOpen: false, activeTabId: null, tabState: {} },
                    bottom: { isOpen: false, activeTabId: null, tabState: {} },
                    details: {
                        isOpen: true,
                        tabs: [
                            {
                                key: 'terminal:terminal-instance-7',
                                kind: 'terminal',
                                title: 'Terminal',
                                resource: { kind: 'terminal', terminalInstanceId: 'terminal-instance-7' },
                                isPinned: true,
                                isPreview: false,
                            },
                        ],
                        activeTabKey: 'terminal:terminal-instance-7',
                    },
                } as any)
            ).toEqual({
                details: { kind: 'terminal', terminalInstanceId: 'terminal-instance-7' },
            });
        });

        it('derives an active SCM review details tab', () => {
            expect(
                deriveSessionPaneUrlStateFromScopeState({
                    right: { isOpen: false, activeTabId: null, tabState: {} },
                    bottom: { isOpen: false, activeTabId: null, tabState: {} },
                    details: {
                        isOpen: true,
                        tabs: [
                            {
                                key: 'scmReview:working',
                                kind: 'scmReview',
                                title: 'Review',
                                resource: { kind: 'scmReview', scope: 'working' },
                                isPinned: true,
                                isPreview: false,
                            },
                        ],
                        activeTabKey: 'scmReview:working',
                    },
                } as any)
            ).toEqual({
                details: { kind: 'scmReview' },
            });
        });

        it('derives an active SCM stash details tab', () => {
            expect(
                deriveSessionPaneUrlStateFromScopeState({
                    right: { isOpen: false, activeTabId: null, tabState: {} },
                    bottom: { isOpen: false, activeTabId: null, tabState: {} },
                    details: {
                        isOpen: true,
                        tabs: [
                            {
                                key: 'scmStash',
                                kind: 'scmStash',
                                title: 'Stashed changes',
                                resource: { kind: 'scmStash' },
                                isPinned: true,
                                isPreview: false,
                            },
                        ],
                        activeTabKey: 'scmStash',
                    },
                } as any)
            ).toEqual({
                details: { kind: 'scmStash' },
            });
        });

        it('keeps legacy singleton terminal details tabs routable during migration', () => {
            expect(
                deriveSessionPaneUrlStateFromScopeState({
                    right: { isOpen: false, activeTabId: null, tabState: {} },
                    bottom: { isOpen: false, activeTabId: null, tabState: {} },
                    details: {
                        isOpen: true,
                        tabs: [
                            {
                                key: 'terminal:embedded',
                                kind: 'terminal',
                                title: 'Terminal',
                                resource: { kind: 'terminal' },
                                isPinned: true,
                                isPreview: false,
                            },
                        ],
                        activeTabKey: 'terminal:embedded',
                    },
                } as any)
            ).toEqual({
                details: { kind: 'terminal' },
            });
        });
    });

    describe('buildActiveDetailsRouteParams', () => {
        it('serializes an active SCM review details tab into route params', () => {
            expect(buildActiveDetailsRouteParams([
                {
                    key: 'scmReview:working',
                    kind: 'scmReview',
                    resource: { kind: 'scmReview', scope: 'working' },
                },
            ], 'scmReview:working')).toEqual({
                details: 'scmReview',
            });
        });

        it('serializes an active SCM stash details tab into route params', () => {
            expect(buildActiveDetailsRouteParams([
                {
                    key: 'scmStash',
                    kind: 'scmStash',
                    resource: { kind: 'scmStash' },
                },
            ], 'scmStash')).toEqual({
                details: 'scmStash',
            });
        });
    });

    describe('reconcileSessionPaneScopeFromUrlState', () => {
        it('closes right and details when url state is null', () => {
            const pane = {
                openRight: vi.fn(),
                closeRight: vi.fn(),
                setRightTab: vi.fn(),
                openBottom: vi.fn(),
                closeBottom: vi.fn(),
                setBottomTab: vi.fn(),
                openDetailsTab: vi.fn(),
                closeDetails: vi.fn(),
            };

            reconcileSessionPaneScopeFromUrlState(pane as any, null);

            expect(pane.closeRight).toHaveBeenCalledTimes(1);
            expect(pane.closeBottom).toHaveBeenCalledTimes(1);
            expect(pane.closeDetails).toHaveBeenCalledTimes(1);
            expect(pane.openRight).toHaveBeenCalledTimes(0);
            expect(pane.openBottom).toHaveBeenCalledTimes(0);
            expect(pane.openDetailsTab).toHaveBeenCalledTimes(0);
        });

        it('closes details when url state omits details', () => {
            const pane = {
                openRight: vi.fn(),
                closeRight: vi.fn(),
                setRightTab: vi.fn(),
                openBottom: vi.fn(),
                closeBottom: vi.fn(),
                setBottomTab: vi.fn(),
                openDetailsTab: vi.fn(),
                closeDetails: vi.fn(),
            };

            reconcileSessionPaneScopeFromUrlState(pane as any, { rightTabId: 'files' });

            expect(pane.openRight).toHaveBeenCalledWith({ tabId: 'files', present: false });

            expect(pane.closeBottom).toHaveBeenCalledTimes(1);
            expect(pane.closeDetails).toHaveBeenCalledTimes(1);
            expect(pane.openDetailsTab).toHaveBeenCalledTimes(0);
        });

        it('closes right when url state omits right', () => {
            const pane = {
                openRight: vi.fn(),
                closeRight: vi.fn(),
                setRightTab: vi.fn(),
                openBottom: vi.fn(),
                closeBottom: vi.fn(),
                setBottomTab: vi.fn(),
                openDetailsTab: vi.fn(),
                closeDetails: vi.fn(),
            };

            reconcileSessionPaneScopeFromUrlState(pane as any, { details: { kind: 'commit', sha: '0338a0f' } });

            expect(pane.closeRight).toHaveBeenCalledTimes(1);
            expect(pane.closeBottom).toHaveBeenCalledTimes(1);
            expect(pane.openDetailsTab).toHaveBeenCalledWith(
                expect.objectContaining({
                    key: 'commit:0338a0f',
                    kind: 'commit',
                }),
                { present: false },
            );
        });

        it('re-opens the bottom terminal when url state requests it', () => {
            const pane = {
                openRight: vi.fn(),
                closeRight: vi.fn(),
                setRightTab: vi.fn(),
                openBottom: vi.fn(),
                closeBottom: vi.fn(),
                setBottomTab: vi.fn(),
                openDetailsTab: vi.fn(),
                closeDetails: vi.fn(),
            };

            reconcileSessionPaneScopeFromUrlState(pane as any, { bottomTabId: 'terminal' });

            expect(pane.closeRight).toHaveBeenCalledTimes(1);
            expect(pane.openBottom).toHaveBeenCalledWith({ tabId: 'terminal' });
            expect(pane.setBottomTab).toHaveBeenCalledWith('terminal');
            expect(pane.closeDetails).toHaveBeenCalledTimes(1);
        });
    });
});
