// @vitest-environment jsdom
import { watchDesignAppearance } from './designAppearance.js';
import { act } from 'react';
import { DiscussionListQueryV1Schema } from '@happier-dev/protocol/discussions/query';
import { createDiscussionMessageRefV1 } from '@happier-dev/protocol/discussions/messageRefs';
import { describe, expect, it, onTestFinished, vi } from 'vitest';
import { mountedRenderMethodV1, PLUGIN_UI_MOUNTED_RENDER_TRANSPORT_KEY } from '@happier-dev/plugin-sdk/ui/client';
import type { HostedMountedRenderGuestMessageV1, MountedRenderGuestTransport } from '@happier-dev/plugin-sdk/ui/client';
import { pluginActionRequiresPresentUserIntent } from '../../../../../apps/cli/src/plugins/testkit/pluginHostContracts.testkit.js';
import { createHostedMountedRenderBridge, type HostedMountedRenderScope } from '../../../../../apps/ui/sources/components/plugins/surfaces/mountedRenderReceiver.js';

import { DesignLayerEditBatchV1Schema, DesignWorkV1Schema, editDesignWorkLayers } from '../artifacts/designWorkV1.js';
import { importDesignHtml } from '../artifacts/designMarkup.js';
import { lintDesignGeometry } from '../artifacts/designLint.js';
import { DesignLintResultV1Schema } from '@happier-dev/plugin-sdk/protocol';
import { SOCIAL_ACTIONS } from '../../../social/src/actionIds.js';
import type { JsonValue } from '@happier-dev/plugin-sdk';
import type { PluginUiContextEnrichmentV1 } from '@happier-dev/plugin-sdk/ui';
import { CanvasEditProposeInputV1Schema, DiscussionReplyInputV1Schema, SESSION_INPUT_HANDOFF_ACTION_ID_V1, WORKFLOW_RUN_START_ACTION_ID_V1, type PluginAccountActionContext } from '@happier-dev/plugin-sdk/actions';
import { PLUGIN_ACTION_CURRENT_INTENT_REJECTED_CODE, PluginError } from '@happier-dev/plugin-sdk/errors';
import { DESIGN_SYSTEM_ARTIFACT_KIND_V1 } from '@happier-dev/plugin-sdk/resources';
import { createPluginTestkit, createPluginUiTestkit, createSurfaceContextFixture, type PluginUiTestkit } from '@happier-dev/plugin-sdk/testing';
import { createPluginUiRnwSemanticSurfaceAdapter } from '@happier-dev/plugin-ui/testing';
import { DESIGN_ACTION_IDS, designActionName } from '../actions/designActionIds.js';
import { DESIGN_MIX_ATTACHMENT } from '../actions/designMixActions.js';
import { DESIGN_BLOCK_ACTION_IDS, designBlockActions } from '../actions/designBlockActions.js';
import { runDesignRenderAction, type DesignRenderEffects } from '../actions/designRenderActions.js';
import { designActions } from '../actions/designActions.js';
import { designBackgroundRemovalActions } from '../actions/designBackgroundRemoval.js';
import { DesignProposalDiscussionReceiptSchema } from '../actions/designProposalContracts.js';
import { encodeDesignRepoActionMedia } from '../actions/designRepoContracts.js';
import { placeDesignBlock } from '../artifacts/designBlocks.js';
import { createDesignPackageAssetV1, decodeDesignPackageV1, DESIGN_PACKAGE_MIME_V1, encodeDesignPackageV1 } from '../artifacts/designPackageV1.js';
import { connectMountedDesignRender } from '../render/mountedDesignRender.js';
import { insertChoice, openInsertPanel } from '../testkit/insertPanel.js';
import { createPricingWork, layerIdByName } from '../testkit/pricingWork.js';
import { createDesignMixFixture, selection } from '../../testkit/designMixFixture.js';
import { mountDesignEditor, type DesignArtifactEditorOpened } from './mountDesignEditor.js';
import type { OpenSideChatRequest } from '@happier-dev/plugin-sdk/ui';

const emptyDiscussions = { v: 1, serverId: 'home', nextCursor: null, incomplete: false, discussions: [] };

/** Say who the note is for: each opening starts on the agent. */
async function chooseAudience(scope: ParentNode, audience: 'agent' | 'comment') {
    const choices = scope.querySelectorAll<HTMLButtonElement>('[role=radiogroup][aria-label="Who it’s for"] [role=radio]');
    await act(async () => choices[audience === 'agent' ? 0 : 1]!.click());
}

describe('hosted Design editor mounted observation', () => {
    it('reviews a received proposal immediately and reads its teammate decision on focus without opening a thread watch', async () => {
        vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
        const element = document.createElement('main');
        document.body.append(element);
        const lifetime = new AbortController();
        const fixture = await createDesignMixFixture({ team: true });
        const { ref, revision: baseRevision } = selection.destination;
        const work = fixture.rows.get(ref.artifactId)!;
        const proposed = await fixture.invoke(DESIGN_ACTION_IDS.mixApply, { ...selection, proposal: { localId: 'mixed-work' } });
        expect(proposed).toMatchObject({ kind: 'proposed' });
        if (typeof proposed !== 'object' || proposed === null || !('result' in proposed)) throw new Error('Expected the Mix proposal receipt');
        const result = proposed.result;
        const receipt = DesignProposalDiscussionReceiptSchema.parse(result);
        if (!('firstMessage' in receipt)) throw new Error('Expected a new proposal thread');
        const { firstMessage } = receipt;
        const revision = { headerVersion: 2, bodyVersion: 4 };
        const executeAction = vi.fn(async (id: string) => {
            if (id === 'discussion.list') return emptyDiscussions;
            if (id === 'discussion.read') return { v: 1, serverId: 'home', discussionId: firstMessage.discussionId,
                messages: [{ ...firstMessage, docEditProposalDispositionV1: { state: 'accepted', acceptedRevision: revision,
                    decidedBy: { accountId: 'teammate', atMs: 2 } } }],
                hasMoreOlder: false, messageSeq: firstMessage.seq, incomplete: false };
            throw new Error(id);
        });
        const onInitialProposalDisposition = vi.fn();
        const watchDiscussion = vi.fn(async () => ({ dispose() {} }));
        let detach: (() => void) | undefined;
        onTestFinished(async () => {
            await act(async () => detach?.());
            lifetime.abort(); element.remove(); vi.unstubAllGlobals(); await fixture.dispose();
        });
        await act(async () => { detach = mountDesignEditor({ element, signal: lifetime.signal, serverId: 'home', chrome: 'studio',
            opened: { artifactId: ref.artifactId, revision: baseRevision, title: 'Mixed pricing', work }, canEdit: true,
            executeAction, onStatus: vi.fn(), initialProposalResult: result, onInitialProposalDisposition,
            watchDiscussion,
        }); });
        expect(element.querySelector('[aria-label="Proposal"]')).not.toBeNull();
        expect(watchDiscussion).not.toHaveBeenCalled();
        expect(executeAction.mock.calls.map(([id]) => id)).toEqual(['discussion.list']);
        await act(async () => { window.dispatchEvent(new Event('focus')); });
        expect(onInitialProposalDisposition).toHaveBeenCalledExactlyOnceWith({ kind: 'accepted', revision });
        expect(element.querySelector('[aria-label="Proposal"]')).toBeNull();
        await act(async () => { window.dispatchEvent(new Event('focus')); });
        expect(executeAction.mock.calls.map(([id]) => id)).toEqual(['discussion.list', 'discussion.read']);
    });

    it('sends a transcript Review change request to its producing Session', async () => {
        vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
        const element = document.createElement('main');
        document.body.append(element);
        const lifetime = new AbortController();
        const targetSession = { serverId: 'home', sessionId: 'producing-side-chat' };
        const fixture = await createDesignMixFixture({ team: true, targetSession, proposalSessionId: targetSession.sessionId });
        const openSideChat = vi.fn(async () => {});
        let detach: (() => void) | undefined;
        onTestFinished(async () => {
            await act(async () => detach?.());
            lifetime.abort(); element.remove(); vi.unstubAllGlobals(); await fixture.dispose();
        });
        const { ref, revision, frameId, frameRevision } = selection.destination;
        const receipt = DesignProposalDiscussionReceiptSchema.parse(await fixture.invoke(DESIGN_ACTION_IDS.proposalsCreate, {
            target: { v: 1, ref, baseRevision: revision, frameId, frameRevision, nodeId: 'copy' },
            operations: [{ op: 'set_text', nodeId: 'copy', text: 'Producer proposal' }],
            localId: 'transcript-review-proposal', rationale: 'Make the headline explain why.',
        }));
        if (!('firstMessage' in receipt)) throw new Error('Expected a new proposal thread');
        const { firstMessage } = receipt;
        await act(async () => { detach = mountDesignEditor({
            element, signal: lifetime.signal, serverId: ref.serverId, sessionId: 'viewing-session', chrome: 'studio',
            opened: { artifactId: ref.artifactId, revision, title: 'Plans', work: fixture.rows.get(ref.artifactId)! }, canEdit: true,
            onStatus: vi.fn(),
            hostApi: { openSideChat, publishCurrentUiContext() {}, watchCurrentUiAction: async () => ({ dispose() {} }) },
            initialProposalRef: firstMessage.messageRef,
            async executeAction(id, value, options) {
                if (id === 'discussion.list') return { ...emptyDiscussions, discussions: [{ ...receipt.discussion, firstMessage }] };
                if (id === 'discussion.read') return { v: 1, serverId: ref.serverId, discussionId: firstMessage.discussionId,
                    messages: [firstMessage], hasMoreOlder: false, messageSeq: 1, incomplete: false };
                if (id === DESIGN_ACTION_IDS.settings) return { preferences: {} };
                return fixture.executeNative(id, value, options);
            },
        }); });
        expect(openSideChat).not.toHaveBeenCalled();
        const button = (name: string) => [...element.querySelectorAll('button')].find(item => item.textContent?.trim() === name);
        const request = button('Ask for another change');
        expect(request).toBeDefined();
        await act(async () => request!.click());
        const field = element.querySelector<HTMLTextAreaElement>('textarea[aria-label="Ask for another change"]')!;
        const text = 'Keep the legal label and make the headline shorter.';
        await act(async () => {
            Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')!.set!.call(field, text);
            field.dispatchEvent(new Event('input', { bubbles: true }));
        });
        expect(fixture.sends).toEqual([]);
        expect(openSideChat).not.toHaveBeenCalled();
        await act(async () => button('Send')!.click());
        expect(fixture.sends).toHaveLength(1);
        expect(fixture.sends[0]).toMatchObject({ session: targetSession, input: { text } });
        expect(openSideChat).toHaveBeenCalledExactlyOnceWith(
            expect.objectContaining({ kind: 'existing', ...targetSession }),
            expect.objectContaining({ signal: expect.any(AbortSignal) }),
        );
        expect(fixture.revisions.get(ref.artifactId)).toEqual(revision);
    });

    it.each([['an editor', {}], ['a reader', { readOnly: true }]])('offers %s a proposal made elsewhere while the Work is open, and the next one in the same thread', async (_who, access) => {
        vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
        const element = document.createElement('main');
        document.body.append(element);
        const lifetime = new AbortController();
        const fixture = await createDesignMixFixture({ team: true });
        let detach: (() => void) | undefined;
        onTestFinished(async () => {
            await act(async () => detach?.());
            lifetime.abort(); element.remove(); vi.unstubAllGlobals(); await fixture.dispose();
        });
        const { ref, revision, frameId, frameRevision } = selection.destination;
        const receipt = DesignProposalDiscussionReceiptSchema.parse(await fixture.invoke(DESIGN_ACTION_IDS.proposalsCreate, {
            target: { v: 1, ref, baseRevision: revision, frameId, frameRevision, nodeId: 'copy' },
            operations: [{ op: 'set_text', nodeId: 'copy', text: 'Made in a Side Chat' }], localId: 'elsewhere',
        }));
        if (!('firstMessage' in receipt)) throw new Error('Expected a new proposal thread');
        const { firstMessage } = receipt;
        const decided = { ...firstMessage, docEditProposalDispositionV1: { state: 'declined', decidedBy: { accountId: 'teammate', atMs: 2 } } } as const;
        const next = { ...firstMessage, id: 'next-proposal', seq: 2, localId: 'next',
            messageRef: { ...firstMessage.messageRef, messageId: 'next-proposal' } };
        let listed: unknown[] = [];
        let changed!: () => void;
        await act(async () => { detach = mountDesignEditor({
            element, signal: lifetime.signal, serverId: ref.serverId, chrome: 'studio',
            opened: { artifactId: ref.artifactId, revision, title: 'Plans', work: fixture.rows.get(ref.artifactId)! }, canEdit: true, ...access,
            onStatus: vi.fn(),
            watchDiscussions: async (artifactId, listener) => {
                expect(artifactId).toBe(ref.artifactId);
                changed = listener;
                return { dispose() {} };
            },
            async executeAction(id) {
                if (id === 'discussion.list') return { ...emptyDiscussions, discussions: listed };
                if (id === DESIGN_ACTION_IDS.settings) return { preferences: {} };
                throw new Error(id);
            },
        }); });
        const review = () => element.querySelector('.dce-propchip');
        expect(review()).toBeNull();

        listed = [{ ...receipt.discussion, firstMessage }];
        await act(async () => changed());
        await vi.waitFor(() => expect(review()?.textContent).toContain('Review'));

        await act(async () => { detach?.(); });
        listed = [{ ...receipt.discussion, firstMessage: decided }];
        await act(async () => { detach = mountDesignEditor({
            element, signal: lifetime.signal, serverId: ref.serverId, chrome: 'studio',
            opened: { artifactId: ref.artifactId, revision, title: 'Plans', work: fixture.rows.get(ref.artifactId)! }, canEdit: true, ...access,
            onStatus: vi.fn(),
            watchDiscussions: async (_artifactId, listener) => { changed = listener; return { dispose() {} }; },
            async executeAction(id) {
                if (id === 'discussion.list') return { ...emptyDiscussions, discussions: listed };
                if (id === 'discussion.read') return { v: 1, serverId: ref.serverId, discussionId: firstMessage.discussionId,
                    messages: [next], hasMoreOlder: false, messageSeq: 2, incomplete: false };
                if (id === DESIGN_ACTION_IDS.settings) return { preferences: {} };
                throw new Error(id);
            },
        }); });
        expect(review()).toBeNull();
        listed = [{ ...receipt.discussion, messageSeq: 2, firstMessage: decided }];
        await act(async () => changed());
        await vi.waitFor(() => expect(review()?.textContent).toContain('Review'));
    });

    it('says that older comments can’t be read here yet instead of showing none', async () => {
        vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
        const element = document.createElement('main');
        document.body.append(element);
        const lifetime = new AbortController();
        const fixture = await createDesignMixFixture({ team: true });
        let detach: (() => void) | undefined;
        onTestFinished(async () => {
            await act(async () => detach?.());
            lifetime.abort(); element.remove(); vi.unstubAllGlobals(); await fixture.dispose();
        });
        const { ref, revision } = selection.destination;
        const proposed = await fixture.invoke(DESIGN_ACTION_IDS.mixApply, { ...selection, proposal: { localId: 'locked-comment' } });
        if (typeof proposed !== 'object' || proposed === null || !('result' in proposed)) throw new Error('Expected the Mix proposal receipt');
        const { discussion } = DesignProposalDiscussionReceiptSchema.parse(proposed.result);
        await act(async () => { detach = mountDesignEditor({
            element, signal: lifetime.signal, serverId: ref.serverId, chrome: 'studio',
            opened: { artifactId: ref.artifactId, revision, title: 'Plans', work: fixture.rows.get(ref.artifactId)! }, canEdit: false,
            onStatus: vi.fn(),
            async executeAction(id) {
                if (id === 'discussion.list') return { ...emptyDiscussions, incomplete: true, discussions: [{ ...discussion, encryptionMode: 'e2ee',
                    keyReadiness: false, dataEncryptionKey: null, title: null, latestMessage: { ...discussion.latestMessage, content: null } }] };
                if (id === DESIGN_ACTION_IDS.settings) return { preferences: {} };
                throw new Error(id);
            },
        }); });
        await act(async () => [...element.querySelectorAll('button')].find(button => (button.getAttribute('aria-label') ?? button.textContent)?.includes('Comments'))!.click());
        await vi.waitFor(() => expect(element.textContent).toContain('Some earlier comments can’t be read here.'));
        expect(element.textContent).not.toContain('No comments yet');
    });

    it('keeps a decided proposal-only thread readable after opening the Work', async () => {
        vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
        const element = document.createElement('main');
        document.body.append(element);
        const lifetime = new AbortController();
        const fixture = await createDesignMixFixture({ team: true });
        let detach: (() => void) | undefined;
        onTestFinished(async () => {
            await act(async () => detach?.());
            lifetime.abort(); element.remove(); vi.unstubAllGlobals(); await fixture.dispose();
        });
        const { ref, revision, frameId, frameRevision } = selection.destination;
        const receipt = DesignProposalDiscussionReceiptSchema.parse(await fixture.invoke(DESIGN_ACTION_IDS.proposalsCreate, {
            target: { v: 1, ref, baseRevision: revision, frameId, frameRevision, nodeId: 'copy' },
            operations: [{ op: 'set_text', nodeId: 'copy', text: 'Read the decision' }],
            localId: 'decided-proposal', rationale: 'Make the headline explain why.',
        }));
        if (!('firstMessage' in receipt)) throw new Error('Expected a new proposal thread');
        const firstMessage = { ...receipt.firstMessage, docEditProposalDispositionV1: {
            state: 'declined', decidedBy: { accountId: 'teammate', atMs: 2 },
        } } as const;
        await act(async () => { detach = mountDesignEditor({
            element, signal: lifetime.signal, serverId: ref.serverId, chrome: 'studio',
            opened: { artifactId: ref.artifactId, revision, title: 'Plans', work: fixture.rows.get(ref.artifactId)! }, canEdit: true,
            onStatus: vi.fn(),
            async executeAction(id) {
                if (id === 'discussion.list') return { ...emptyDiscussions, discussions: [{ ...receipt.discussion, firstMessage }] };
                if (id === 'discussion.read') return { v: 1, serverId: ref.serverId, discussionId: firstMessage.discussionId,
                    messages: [firstMessage], hasMoreOlder: false, messageSeq: 1, incomplete: false };
                if (id === DESIGN_ACTION_IDS.settings) return { preferences: {} };
                throw new Error(id);
            },
        }); });
        expect(element.querySelector('.dce-propchip')).toBeNull();
        const comments = [...element.querySelectorAll<HTMLButtonElement>('[role="tab"]')]
            .find(tab => tab.textContent?.trim().startsWith('Comments'));
        expect(comments).toBeDefined();
        await act(async () => comments!.click());
        const row = element.querySelector<HTMLButtonElement>('.dce-cm');
        expect(row).not.toBeNull();
        expect(row!.textContent).toContain('Declined');
        await act(async () => row!.click());
        expect(element.querySelector('.dce-thread')?.textContent).toContain('Make the headline explain why.');
        expect(element.querySelector('.dce-thread')?.textContent).toContain('Declined');
        expect(element.querySelector('.dce-thread')?.textContent).toContain('Read the decision');
    });

    it('preserves typed code and token Export refusals through the existing failure presenter', async () => {
        vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
        const host = document.createElement('div');
        document.body.append(host);
        const lifetime = new AbortController();
        const refusal = new PluginError({ code: 'forbidden', message: 'Export permission was withdrawn.' });
        const presentFailure = vi.fn(async () => 'Ask the Work owner for export access.');
        const onStatus = vi.fn();
        let detach: (() => void) | undefined;
        onTestFinished(async () => { await act(async () => detach?.()); lifetime.abort(); host.remove(); vi.unstubAllGlobals(); });
        await act(async () => { detach = mountDesignEditor({
            element: host, signal: lifetime.signal, serverId: 'home', chrome: 'studio',
            opened: { artifactId: 'work', revision: { headerVersion: 1, bodyVersion: 1 }, title: 'Pricing', work: createPricingWork() },
            onStatus, presentFailure,
            async executeAction(id) {
                if (id === 'discussion.list') return emptyDiscussions;
                if (id === DESIGN_ACTION_IDS.exportCode || id === DESIGN_ACTION_IDS.exportTokens) throw refusal;
                throw new Error(id);
            },
        }); });
        await act(async () => [...host.querySelectorAll('button')].find(button => button.textContent?.trim() === 'Export / Code')!.click());
        expect(presentFailure).toHaveBeenLastCalledWith(refusal, lifetime.signal);
        // The sheet says it where the person pressed; a toast would repeat the same sentence.
        expect(onStatus).not.toHaveBeenCalledWith('Ask the Work owner for export access.');
        expect(host.querySelector('[role="alert"]')?.textContent).toContain('Ask the Work owner for export access.');
        await act(async () => host.querySelector<HTMLButtonElement>('button[aria-label="Export format"]')!.click());
        await act(async () => host.querySelector<HTMLButtonElement>('[role="menuitemradio"][data-format="tokens-json"]')!.click());
        expect(presentFailure).toHaveBeenCalledTimes(2);
        expect(host.querySelector('[role="alert"]')?.textContent).toContain('Ask the Work owner for export access.');
    });

    it.each([true, false])('retrieves resolved discussions and follows the owner restore capability (%s)', async canRestore => {
        vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
        const host = document.createElement('div');
        document.body.append(host);
        const lifetime = new AbortController();
        const work = createPricingWork();
        const revision = { headerVersion: 1, bodyVersion: 1 };
        const ref = { serverId: 'home', artifactId: 'work' };
        const discussionId = 'resolved-design-thread';
        const target = { v: 1, ref, baseRevision: revision, frameId: 'pricing-page', frameRevision: work.frames['pricing-page']!.frameRevision,
            nodeId: layerIdByName(work, 'pricing-page', 'Start a Team') };
        const firstMessage = { id: 'comment', seq: 1, discussionId, createdAt: 1, localId: null, authorAccountId: 'designer', accountActor: null,
            producerV1: null, mentionedAccountIds: [], messageRef: { kind: 'discussion', discussion: { serverId: 'home', discussionId }, messageId: 'comment' },
            content: { kind: 'canvas_node_comment', node: target, content: { v: 1, parts: [{ t: 'text', text: 'Keep this decision available.' }] } } };
        const proposal = { ...firstMessage, id: 'resolved-proposal', seq: 2,
            messageRef: { ...firstMessage.messageRef, messageId: 'resolved-proposal' },
            content: { kind: 'canvas_edit_proposal', proposal: { v: 1, target,
                operations: [{ op: 'set_styles', nodeId: target.nodeId, styles: { color: '#000000' } }], rationale: 'Restore contrast' } },
            docEditProposalDispositionV1: { state: 'open' } };
        let archivedAt: number | null = 20;
        let failArchived = true;
        let outcome: 'approval' | 'refused' | 'restored' = 'approval';
        const onStatus = vi.fn();
        const executeAction = vi.fn(async (id: string, value: JsonValue) => {
            if (id === 'discussion.list') {
                const archived = DiscussionListQueryV1Schema.parse(value).state === 'archived';
                if (archived && failArchived) { failArchived = false; throw new Error('Resolved comments unavailable.'); }
                const row = {
                    firstMessage, id: discussionId, ownerAccountId: 'designer', encryptionMode: 'plain', title: 'Design comments',
                    anchor: { kind: 'canvas', canvas: { ref, revision } }, access: 'owner', keyReadiness: true, dataEncryptionKey: null,
                    creationLocalId: null, messageSeq: 1, lastReadSeq: null, unreadCount: 0, unreadMentionCount: 0,
                    recentAuthorAccountIds: [], archivedAt, capabilities: { postMessages: archivedAt === null, rename: true,
                        archive: archivedAt === null, restore: archivedAt !== null && canRestore, askAgent: true, sendToSession: true, manageAccess: true, leave: false },
                    latestMessage: { id: 'comment', seq: 1, localId: null, authorAccountId: 'designer', accountActor: null, producerV1: null, createdAt: 1 },
                };
                const { messageRef: originalReference, ...activeMessage } = { ...firstMessage, id: 'active-comment', discussionId: 'active-design-thread',
                    content: { ...firstMessage.content, content: { v: 1, parts: [{ t: 'text', text: 'An active decision.' }] } } };
                const active = { ...row, id: activeMessage.discussionId, archivedAt: null,
                    latestMessage: { ...row.latestMessage, id: activeMessage.id }, firstMessage: { ...activeMessage,
                        messageRef: createDiscussionMessageRefV1({ serverId: originalReference.discussion.serverId, discussionId: activeMessage.discussionId },
                            { ...activeMessage, content: { t: 'plain', v: activeMessage.content } }),
                    } };
                return { ...emptyDiscussions, nextCursor: archived ? 'archived-next' : 'active-next', discussions: archived ? (archivedAt === null ? [] : [row]) : [active, ...(archivedAt === null ? [row] : [])] };
            }
            if (id === 'discussion.read') return { v: 1, serverId: 'home', discussionId, messages: [firstMessage, proposal],
                hasMoreOlder: false, messageSeq: 2, incomplete: false };
            if (id === 'discussion.restore') {
                if (outcome === 'approval') return { kind: 'approval_request_created', artifactId: 'restore-approval', actionId: id };
                if (outcome === 'refused') throw new PluginError({ code: 'forbidden', message: 'Reopening was refused.' });
                archivedAt = null;
                return { discussion: { id: discussionId, archivedAt } };
            }
            throw new Error(id);
        });
        let detach: (() => void) | undefined;
        onTestFinished(async () => { await act(async () => detach?.()); lifetime.abort(); host.remove(); vi.unstubAllGlobals(); });
        await act(async () => { detach = mountDesignEditor({ element: host, signal: lifetime.signal, serverId: 'home', chrome: 'studio',
            opened: { artifactId: 'work', revision, title: 'Pricing', work }, executeAction, onStatus }); });
        const click = async (label: string) => {
            const button = [...host.querySelectorAll<HTMLButtonElement>('button')].find(button => (button.getAttribute('aria-label') ?? button.textContent?.trim()) === label);
            expect(button, label).toBeDefined();
            await act(async () => button!.click());
        };
        expect(host.querySelectorAll('.dce-pin')).toHaveLength(1);
        await act(async () => [...host.querySelectorAll<HTMLButtonElement>('[role="tab"]')]
            .find(button => button.textContent?.trim().startsWith('Comments'))!.click());
        expect(executeAction.mock.calls.filter(([id]) => id === 'discussion.list')).toEqual([
            ['discussion.list', { state: 'active', anchorCanvasArtifactId: 'work' }, expect.anything()],
        ]);
        await click('Resolved');
        expect(host.querySelector('.dce-cms')?.textContent).toContain('Resolved comments unavailable.');
        expect(host.querySelector('.dce-cms')?.textContent).not.toContain('No resolved discussions.');
        expect(host.querySelectorAll('.dce-pin')).toHaveLength(1);
        await click('Retry discussions');
        expect(executeAction.mock.calls.filter(([id]) => id === 'discussion.list').at(-1)).toEqual(
            ['discussion.list', { state: 'archived', anchorCanvasArtifactId: 'work' }, expect.anything()],
        );
        expect(host.querySelector('.dce-cms')?.textContent).toContain('Keep this decision available.');
        if (!canRestore) {
            expect(host.querySelector('[aria-label="Reopen discussion"]')).toBeNull();
            return;
        }
        await act(async () => host.querySelector<HTMLButtonElement>('.dce-cm')!.click());
        expect(executeAction).toHaveBeenLastCalledWith('discussion.read', { discussionId }, expect.anything());
        expect(host.querySelector('.dce-propchip')).toBeNull();
        await click('Reopen discussion');
        expect(host.querySelector('.dce-cms')?.textContent).toContain('Keep this decision available.');
        outcome = 'refused';
        await click('Reopen discussion');
        expect(onStatus).toHaveBeenLastCalledWith(expect.stringContaining('Reopening was refused.'));
        expect(host.querySelector('.dce-cms')?.textContent).toContain('Keep this decision available.');
        outcome = 'restored';
        await click('Reopen discussion');
        expect(executeAction).toHaveBeenLastCalledWith('discussion.restore', { discussionId }, expect.anything());
        expect(host.querySelector('.dce-cms')?.textContent).not.toContain('Keep this decision available.');
        await click('Open');
        expect(executeAction.mock.calls.filter(([id]) => id === 'discussion.list').at(-1)).toEqual(
            ['discussion.list', { state: 'active', anchorCanvasArtifactId: 'work', cursor: 'active-next' }, expect.anything()],
        );
        expect(host.querySelector('.dce-cms')?.textContent).toContain('Keep this decision available.');
        expect(host.querySelector('.dce-pin')).not.toBeNull();
        // The very same proposal becomes reviewable after restoring its owning Discussion.
        expect(host.querySelector('.dce-propchip')).not.toBeNull();
    });


    it('edits typed parameters on only the selected Library placement and undoes the layer edit', async () => {
        vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
        const host = document.createElement('div');
        document.body.append(host);
        const lifetime = new AbortController();
        const source = createPricingWork();
        const frameId = 'pricing-page';
        const gif = Uint8Array.from(atob('R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7'), char => char.charCodeAt(0));
        const initialImage = createDesignPackageAssetV1('image/gif', gif);
        const blockLayers = importDesignHtml('<article><h2 data-design-param="headline">Default headline</h2><p data-design-param="badge">Badge</p><p data-design-param="accent" style="color:var(--param-accent)">Accent</p><p data-design-param="size">12px</p><p data-design-param="label">Short</p><img data-design-param="image" alt="A card"></article>');
        const imageLayer = Object.values(blockLayers.nodes).find(layer => layer.kind === 'element' && layer.tag === 'img');
        if (imageLayer?.kind !== 'element') throw new Error('The Library fixture needs its image layer.');
        imageLayer.assetId = initialImage.assetId;
        const block = {
            id: 'hero', title: 'Hero', revision: 1,
            layerTree: blockLayers,
            parameters: DesignWorkV1Schema.shape.parameters.unwrap().parse([
                { key: 'headline', label: 'Headline', kind: 'text' },
                { key: 'badge', label: 'Show badge', kind: 'boolean' },
                { key: 'accent', label: 'Accent', kind: 'color', swatches: ['red', 'blue'] },
                { key: 'size', label: 'Size', kind: 'range', min: 12, max: 24, step: 2, unit: 'px' },
                { key: 'label', label: 'Label', kind: 'enum', options: ['Short', 'Long'] },
                { key: 'image', label: 'Hero image', kind: 'image', defaultAssetId: initialImage.assetId },
            ]),
        };
        const first = placeDesignBlock(block, 'system', id => `first-${id}`);
        const second = placeDesignBlock(block, 'system', id => `second-${id}`);
        source.parameters = [...first.parameters, ...second.parameters];
        source.assets.push(initialImage.assetId);
        source.frames[frameId]!.layerTree = { roots: [...first.layerTree.roots, ...second.layerTree.roots],
            nodes: { ...first.layerTree.nodes, ...second.layerTree.nodes } };
        const revision = { headerVersion: 1, bodyVersion: 1 };
        let packageBytes = encodeDesignPackageV1({ snapshot: JSON.stringify(source), assets: [initialImage] });
        let opened: DesignArtifactEditorOpened = { artifactId: 'work', revision, title: 'Pricing', work: source, canEdit: true,
            media: decodeDesignPackageV1(packageBytes) };
        const system = { v: 1, kind: DESIGN_SYSTEM_ARTIFACT_KIND_V1, designMarkdown: '', tokenModes: [], provenance: [], assets: [initialImage.assetId], blocks: [block] };
        const statuses: string[] = [];
        const boundary = { signal: lifetime.signal, accountScope: { serverId: 'home', accountId: 'owner' },
            services: { actions: { async execute(id: string, value: unknown, options?: { artifactBinaryTransfer?: NonNullable<
                import('@happier-dev/plugin-sdk/actions').ActionExecutionOptions['artifactBinaryTransfer']> }) {
                if (id === 'artifact.get') {
                    const { artifactId } = value as { artifactId: string };
                    const snapshot = artifactId === 'system' ? system : opened.work;
                    if (artifactId === 'work') options?.artifactBinaryTransfer?.opened?.('work', packageBytes);
                    return { artifact: { artifactId, header: { kind: snapshot.kind }, access: 'owner',
                        body: artifactId === 'system' ? JSON.stringify(snapshot) : { mime: DESIGN_PACKAGE_MIME_V1 },
                        revision: artifactId === 'system' ? revision : opened.revision } };
                }
                if (id !== 'artifact.update') throw new Error(id);
                const update = value as { uploadHandle: string; expectedRevision: typeof opened.revision };
                packageBytes = options!.artifactBinaryTransfer!.consume!({ artifactId: 'work', ...update })!.bytes;
                const media = decodeDesignPackageV1(packageBytes);
                opened = { ...opened, work: DesignWorkV1Schema.parse(JSON.parse(media.snapshot)), media,
                    revision: { ...opened.revision, bodyVersion: opened.revision.bodyVersion + 1 } };
                return { artifactId: 'work', revision: opened.revision };
            } } } } as unknown as PluginAccountActionContext;
        let detach: (() => void) | undefined;
        onTestFinished(async () => {
            await act(async () => detach?.());
            lifetime.abort();
            host.remove();
            vi.unstubAllGlobals();
        });
        await act(async () => { detach = mountDesignEditor({ element: host, signal: lifetime.signal, serverId: 'home', chrome: 'studio',
            opened, reopen: async () => opened, onStatus: message => { statuses.push(message); },
            editorOptions: { initialSelection: { frameId, layerId: first.layerTree.roots[0]! } },
            async executeAction(id, value) {
                if (id === 'discussion.list') return emptyDiscussions;
                if (id === DESIGN_BLOCK_ACTION_IDS.list) return designBlockActions[id].run(value, boundary);
                if (id === DESIGN_ACTION_IDS.edit) return designActions[id].run(value, boundary);
                throw new Error(id);
            },
        }); });
        const parameters = host.querySelector('[aria-label="Parameters"]');
        expect(parameters).not.toBeNull();
        const headline = parameters!.querySelector<HTMLInputElement>('[aria-label="Headline"]')!;
        expect(headline?.value).toBe('Default headline');
        await act(async () => {
            Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(headline, 'Local headline');
            headline.dispatchEvent(new Event('input', { bubbles: true }));
        });
        expect(opened.revision.bodyVersion).toBe(1);
        await act(async () => headline.dispatchEvent(new FocusEvent('focusout', { bubbles: true })));
        const nodes = () => opened.work.frames[frameId]!.layerTree.nodes;
        const textByCopy = (copy: string) => Object.entries(nodes()).filter(([id]) => id.startsWith(`${copy}-`))
            .flatMap(([, node]) => node.kind === 'text' ? [node.text] : []);
        expect(textByCopy('first')).toContain('Local headline');
        expect(textByCopy('second')).toContain('Default headline');
        await act(async () => parameters!.querySelector<HTMLButtonElement>('[role="switch"][aria-label="Show badge"]')!.click());
        await act(async () => parameters!.querySelector<HTMLButtonElement>('[role="radio"][aria-label="blue"]')!.click());
        const range = parameters!.querySelector<HTMLInputElement>('input[aria-label="Size"]')!;
        await act(async () => {
            range.value = '18';
            range.dispatchEvent(new Event('change', { bubbles: true }));
        });
        const long = [...parameters!.querySelectorAll('button')].find(button => button.textContent === 'Long')!;
        await act(async () => long.click());
        const stylesByCopy = (copy: string) => Object.entries(nodes()).flatMap(([id, node]) =>
            id.startsWith(`${copy}-`) && node.kind === 'element' ? Object.values(node.styles) : []);
        expect(stylesByCopy('first')).toEqual(expect.arrayContaining(['none', 'blue']));
        expect(stylesByCopy('second')).not.toContain('none');
        expect(stylesByCopy('second')).not.toContain('blue');
        expect(textByCopy('first')).toEqual(expect.arrayContaining(['18px', 'Long']));
        expect(textByCopy('second')).toEqual(expect.arrayContaining(['12px', 'Short']));
        const replacement = Uint8Array.of(137, 80, 78, 71, 13, 10, 26, 10, 0);
        const replacementAsset = createDesignPackageAssetV1('image/png', replacement);
        const picker = parameters!.querySelector<HTMLInputElement>('input[aria-label="Replace Hero image"]')!;
        await act(async () => {
            const file = new File([replacement], 'new.png', { type: 'image/png' });
            Object.defineProperty(file, 'arrayBuffer', { value: async () => replacement.buffer });
            Object.defineProperty(picker, 'files', { value: [file] });
            picker.dispatchEvent(new Event('change', { bubbles: true }));
        });
        const imageByCopy = (copy: string) => Object.entries(nodes()).find(([id, node]) =>
            id.startsWith(`${copy}-`) && node.kind === 'element' && node.tag === 'img')?.[1];
        expect(imageByCopy('first')).toMatchObject({ assetId: replacementAsset.assetId, attributes: { alt: 'A card' } });
        expect(imageByCopy('second')).toMatchObject({ assetId: initialImage.assetId });
        expect(opened.media?.assets.get(replacementAsset.assetId)?.bytes).toEqual(replacement);
        const undo = host.querySelector<HTMLButtonElement>('button[aria-label="Undo"]')!;
        expect(undo.disabled).toBe(false);
        await act(async () => undo.click());
        expect(stylesByCopy('first')).toContain('none');
        expect(imageByCopy('first')).toMatchObject({ assetId: initialImage.assetId });
        expect(textByCopy('first')).toContain('Local headline');
        expect(statuses.filter(Boolean)).toEqual([]);
    });

    it('shows a refused library update in Studio and reports removed parameters after retry', async () => {
        vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
        const host = document.createElement('div');
        document.body.append(host);
        const lifetime = new AbortController();
        const work = createPricingWork();
        const frameId = 'pricing-page';
        const old = { id: 'hero', title: 'Hero', revision: 1,
            layerTree: importDesignHtml('<article><p data-design-param="caption">Default caption</p></article>') };
        const { layerTree } = placeDesignBlock(old, 'system', id => `library-${id}`);
        for (const node of Object.values(layerTree.nodes)) {
            if (node.kind === 'text') node.text = 'Custom caption';
        }
        work.frames[frameId]!.layerTree = layerTree;
        const latest = { ...old, revision: 2, layerTree: importDesignHtml('<article><h2>New hero</h2></article>') };
        const system = { v: 1, kind: DESIGN_SYSTEM_ARTIFACT_KIND_V1, designMarkdown: '', tokenModes: [], provenance: [], specimens: [], assets: [], blocks: [latest] };
        const revision = { headerVersion: 1, bodyVersion: 1 };
        let opened: DesignArtifactEditorOpened = { artifactId: 'work', revision, title: 'Pricing', work, canEdit: true };
        let refuse = true;
        const refusal = 'The Work changed while the library was being refreshed.';
        const statuses: string[] = [];
        const boundary = { signal: lifetime.signal, accountScope: { serverId: 'home', accountId: 'owner' },
            services: { actions: { async execute(id: string, value: unknown) {
                if (id === 'artifact.get') {
                    const { artifactId } = value as { artifactId: string };
                    const snapshot = artifactId === 'system' ? system : opened.work;
                    return { artifact: { artifactId, header: { kind: snapshot.kind }, access: 'owner',
                        body: JSON.stringify(snapshot), revision: artifactId === 'system' ? revision : opened.revision } };
                }
                if (id !== 'artifact.update') throw new Error(id);
                if (refuse) throw new PluginError({ code: 'version_mismatch', message: refusal });
                const update = value as { body: string };
                opened = { ...opened, work: DesignWorkV1Schema.parse(JSON.parse(update.body)), revision: { headerVersion: 1, bodyVersion: 2 } };
                return { artifactId: 'work', revision: opened.revision };
            } } } } as unknown as PluginAccountActionContext;
        let detach: (() => void) | undefined;
        onTestFinished(async () => {
            await act(async () => detach?.());
            lifetime.abort();
            host.remove();
            vi.unstubAllGlobals();
        });
        await act(async () => { detach = mountDesignEditor({ element: host, signal: lifetime.signal, serverId: 'home', chrome: 'studio',
            opened, reopen: async () => opened, onStatus: message => { statuses.push(message); },
            editorOptions: { initialSelection: { frameId, layerId: layerTree.roots[0]! } },
            async executeAction(id, value) {
                if (id === 'discussion.list') return emptyDiscussions;
                if (id === DESIGN_BLOCK_ACTION_IDS.list || id === DESIGN_BLOCK_ACTION_IDS.refresh) return designBlockActions[id].run(value, boundary);
                throw new Error(id);
            },
        }); });
        const inspector = () => host.querySelector('[aria-label="Library block"]');
        const update = async () => {
            const button = [...(inspector()?.querySelectorAll('button') ?? [])].find(item => item.textContent?.trim() === 'Update');
            expect(button).toBeDefined();
            await act(async () => button!.click());
        };
        await update();
        expect(statuses.at(-1)).toBe(refusal);
        expect(opened.revision.bodyVersion).toBe(1);
        expect(inspector()?.querySelector('[role="status"]')).toBeNull();
        refuse = false;
        await update();
        expect(opened.revision.bodyVersion).toBe(2);
        expect(statuses.at(-1)).toContain('caption');
    });

    it('refreshes linked tokens in the open Studio and Code panel at the same frame revision', async () => {
        vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
        const host = document.createElement('div');
        document.body.append(host);
        const lifetime = new AbortController();
        const work = createPricingWork();
        const ref = { kind: 'repo', machineId: 'desk', workspaceId: 'site', path: '.happier/designs/pricing/work.json' } as const;
        let token = 'blue';
        const linked = () => ({ repoSaveBasis: { manifestHash: 'a'.repeat(64), files: { 'frames/pricing.html': 'b'.repeat(64) },
            systemFiles: { 'tokens.css': ({ blue: 'c', green: 'd' }[token] ?? 'e').repeat(64) } },
            repoTokenModes: [{ id: 'light', name: 'Light', kind: 'light' as const, tokens: { '--sc-checkout-ink': token } }] });
        const executeAction = vi.fn(async (id: string) => {
            if (id === DESIGN_ACTION_IDS.read) return { ref, title: 'Pricing', header: { title: 'Pricing', kind: work.kind },
                work, diagnostics: [], breakpoints: [1440, 390], ...linked() };
            if (id === DESIGN_ACTION_IDS.exportCode) return { code: `:root { --sc-checkout-ink: ${token}; }` };
            throw new Error(`Unexpected Action ${id}`);
        });
        let detach: (() => void) | undefined;
        onTestFinished(async () => {
            await act(async () => detach?.());
            lifetime.abort();
            host.remove();
            vi.unstubAllGlobals();
        });
        let comeBack: (() => void) | undefined;
        await act(async () => { detach = mountDesignEditor({ element: host, executeAction, signal: lifetime.signal,
            serverId: 'home', chrome: 'studio', onStatus() {}, watchReturn: listener => { comeBack = listener; return () => {}; },
            opened: { ref, work, title: 'Pricing', canEdit: true, diagnostics: [],
                breakpointProjection: { breakpoints: [1440, 390], personalBreakpoints: [] }, ...linked() },
        }); });
        const drawnToken = () => host.querySelector('[data-dce-placement]')?.shadowRoot?.querySelector<HTMLElement>('[data-sc-frame]')
            ?.style.getPropertyValue('--sc-checkout-ink');
        const click = async (label: string) => {
            const button = [...host.querySelectorAll('button')].find(item => item.textContent?.trim() === label);
            expect(button).toBeDefined();
            await act(async () => button!.click());
        };
        expect(drawnToken()).toBe('blue');
        await click('Tokens');
        expect(host.textContent).toContain('--checkout-ink');
        await click('Export / Code');
        expect(host.textContent).toContain('--sc-checkout-ink: blue');
        token = 'green';
        await click('Refresh checkout');
        expect(drawnToken()).toBe('green');
        expect(host.textContent).toContain('--sc-checkout-ink: green');
        // Somebody pulled while another tab was in front: coming back shows the checkout as it is now.
        token = 'red';
        await act(async () => comeBack?.());
        expect(drawnToken()).toBe('red');
    });

    it.each(['with a headline', 'without text', 'with three slides after a managed-render refusal'])('sends a checked image from a Work %s to Composer for accessible publication', async (scene) => {
        vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
        const host = document.createElement('div');
        document.body.append(host);
        const lifetime = new AbortController();
        const work = createPricingWork();
        const frameId = 'pricing-page';
        const carousel = scene === 'with three slides after a managed-render refusal';
        const hasHeadline = scene !== 'without text';
        const slideIds = carousel ? [frameId, 'welcome', 'checkout'] : [frameId];
        if (carousel) {
            work.frames.welcome!.layerTree = importDesignHtml('<h1>Welcome slide</h1><p>Meet the team.</p>');
            work.frames.checkout!.layerTree = importDesignHtml('<h1>Checkout slide</h1><p>Pick a plan.</p>');
        }
        if (!hasHeadline) {
            work.frames[frameId]!.layerTree = importDesignHtml('<div style="width:100px;height:60px;background-color:blue"></div>');
        }
        const revision = { headerVersion: 1, bodyVersion: 3 };
        const digest = 'c'.repeat(64);
        const capture = { artifactRef: { serverId: 'home', artifactId: 'saved-png', revision },
            mime: 'image/png' as const, digest, byteSize: 64 };
        const altText = 'Plans that grow with your agents. Start free on your own machines. Bring your Team when sessions get shared.';
        let missingAlt = hasHeadline && !carousel;
        let mountedRendererReady = true;
        const open = vi.fn<DesignRenderEffects['open']>(async () => ({
            artifact: { artifactId: 'work', header: { kind: work.kind }, revision, body: JSON.stringify(work) },
        }));
        const failureMessage = 'Connect a Machine with managed Chromium.';
        const presentFailure = vi.fn(async () => failureMessage);
        /** Social's own read of the captured revision: its recorded body only, never the image bytes. */
        const artifactGet = vi.fn(async (id: string, request: { artifactId: string; revision: unknown }, options?: { artifactBinaryTransfer?: unknown }) => {
            expect([id, request.revision, options?.artifactBinaryTransfer]).toEqual(['artifact.get', revision, undefined]);
            return { artifact: { artifactId: request.artifactId, revision,
                body: { blobId: '00000000-0000-4000-8000-000000000001', mime: capture.mime, sizeBytes: capture.byteSize, sha256: digest } } };
        });
        const { manifest, plugin } = await import('../../../social/src/manifest.js');
        const { default: surface } = await import('../../../social/src/ui/SocialPostsSurface.js');
        const social = await createPluginTestkit({ manifest, module: plugin, services: {
            actions: { execute: artifactGet },
        } as never });
        let composer: PluginUiTestkit | undefined;
        let latestReport: ReturnType<typeof DesignLintResultV1Schema.parse> | undefined;
        const publishContext = vi.fn<(enrichment: PluginUiContextEnrichmentV1 | null) => void>();
        const publishBoundary = vi.fn(async (_input: JsonValue) => {
            throw new PluginError({ code: 'fixture_publication_boundary', message: 'Provider delivery is outside this mounted fixture.' });
        });
        const effects: DesignRenderEffects = {
            requesterAccountId: 'designer', signal: lifetime.signal,
            open,
            openRepo: async () => { throw new Error('This Work is stored as an Artifact'); },
            render: async () => ({ ok: false, errorCode: 'design_renderer_unavailable' }),
            persist: vi.fn(async (renderedFrameId: string) => carousel
                ? { ...capture, artifactRef: { ...capture.artifactRef, artifactId: 'png-' + renderedFrameId } } : capture),
            async reverse(request) {
                if (!mountedRendererReady) return { v: 1, status: 'unavailable', reason: 'stale_renderer' };
                return {
                    v: 1, status: 'rendered', target: request.target, requesterAccountId: request.requesterAccountId,
                    engine: 'chromium', viewport: { width: 1440, height: 900 },
                    observation: request.operation.kind === 'lint/geometry' ? { kind: 'lint/geometry', nodes: [{
                        nodeId: work.frames[request.target.frameId]!.layerTree.roots[0]!, bounds: { x: 0, y: 0, width: 100, height: 60 },
                        ...(missingAlt
                            ? { missingAlt: true }
                            : hasHeadline ? { text: { color: 'rgb(20, 20, 20)', fontSize: 24, fontWeight: '700', backgrounds: [] } } : {}),
                    }] } : { kind: 'screenshot', pngBase64: request.target.frameId },
                };
            },
        };
        const executeAction = vi.fn(async (id: string, value: JsonValue) => {
            if (id === 'discussion.list') return emptyDiscussions;
            if (id === DESIGN_ACTION_IDS.exportCode) return { code: '<h1>Pricing</h1>' };
            const selected = value as { frameId: string };
            expect(slideIds).toContain(selected.frameId);
            const exact = { ref: { serverId: 'home', artifactId: 'work' }, revision, frameId: selected.frameId,
                frameRevision: work.frames[selected.frameId]!.frameRevision };
            if (id === DESIGN_ACTION_IDS.lint) {
                expect(value).toMatchObject(exact);
                const result = await runDesignRenderAction(id, value, effects);
                latestReport = DesignLintResultV1Schema.parse(result);
                return result;
            }
            if (id !== DESIGN_ACTION_IDS.screenshot) throw new Error(id);
            expect(value).toMatchObject({ ...exact, destination: 'artifact' });
            return runDesignRenderAction(id, value, effects);
        });
        const openSurface = vi.fn(async (_surface: unknown, launchInput: JsonValue) => {
            composer = await createPluginUiTestkit({
                identity: { instanceId: 'social-design-journey', mountNonce: 'compose' },
                authorPlugin: { id: 'happier.social', version: '0.0.0' },
                surface, launchInput,
                surfaceContext: createSurfaceContextFixture({ locale: 'en-US', platform: 'web' }),
                adapter: createPluginUiRnwSemanticSurfaceAdapter(),
                handlers: {
                    publishCurrentUiContext: ({ enrichment }) => publishContext(enrichment),
                    executeAction: ({ action, input }) => {
                        const id = typeof action === 'string' ? action : action.localId;
                        if (id === SOCIAL_ACTIONS.mediaPrepare) return social.invokeAction(id, input, { surface: 'ui' });
                        if (id === SOCIAL_ACTIONS.publish) return publishBoundary(input);
                        if (id === 'scheduled-list') return { items: [], nextCursor: null };
                        // Social saved the post under this id before Design opened.
                        if (id === SOCIAL_ACTIONS.draftsList) return { items: [{ revision: 1, draft: { id: 'draft-1', text: 'Pricing is live.',
                            accounts: [{ accountId: 'designer', service: { pluginId: 'happier.social', localId: 'x' } }] } }] };
                        if (id === SOCIAL_ACTIONS.draftsSave) return { id: 'draft-1', revision: 2 };
                        if (id === 'connectedServices.accounts.list') return { accounts: [{
                            account: { ref: { accountId: 'designer', service: { pluginId: 'happier.social', localId: 'x' } },
                                displayName: 'Designer', status: 'connected' },
                        }] };
                        return null;
                    },
                },
            });
        });
        let detach: (() => void) | undefined;
        onTestFinished(async () => {
            await act(async () => detach?.());
            await composer?.dispose();
            await social.dispose();
            lifetime.abort();
            host.remove();
            vi.unstubAllGlobals();
        });
        await act(async () => { detach = mountDesignEditor({
            element: host, executeAction, signal: lifetime.signal, sessionId: 'session', serverId: 'home', chrome: 'studio',
            hostApi: { openSurface, openSideChat: async () => {}, publishCurrentUiContext() {}, watchCurrentUiAction: async () => ({ dispose() {} }) },
            socialDraft: { text: 'Pricing is live.', draftId: 'draft-1' }, onStatus() {}, presentFailure,
            opened: { artifactId: 'work', revision, title: 'Pricing', work }, canEdit: true,
        }); });
        async function click(label: string) {
            const button = [...host.querySelectorAll('button')].find(item => item.textContent?.trim() === label
                || item.getAttribute('aria-label') === label);
            expect(button, label).toBeDefined();
            await act(async () => button!.click());
        }
        await click('Export / Code');
        if (hasHeadline && !carousel) {
            await click('Image');
            await click('Save as image');
            // A check informs; the person's image is saved all the same.
            await vi.waitFor(() => expect(host.textContent).toContain('Image saved to Artifacts.'));
            expect(host.textContent).toContain('Image needs non-empty alternative text.');
            expect(openSurface).not.toHaveBeenCalled();

            missingAlt = false;
            await click('Run checks');
            expect(host.textContent).toContain('The text backdrop could not be measured.');
            const checks = () => host.querySelector('[aria-label="Design checks"]');
            expect(checks()?.textContent).toContain('Contrast AA: Not checked');
            expect(checks()?.textContent).toContain('Image resolution: Not checked');
            await click('Send to Social');
            expect(checks()?.textContent).toContain('Contrast AA: Not checked');
            await click('Image');
            await click('Save as image');
            expect(host.textContent).toContain('Image saved to Artifacts.');
            expect(openSurface).not.toHaveBeenCalled();
        }

        await click('Send to Social');
        if (carousel) {
            // Select a later slide first. Export follows the Work's slide order.
            for (const id of ['welcome:desktop', 'checkout:mobile']) {
                const option = host.querySelector<HTMLInputElement>(`[data-export-placement="${id}"]`);
                expect(option).not.toBeNull();
                await act(async () => option!.click());
            }
            // With no matching mounted renderer, the real Action opens the retained Work and asks managed Chromium.
            mountedRendererReady = false;
            await click('Open in Social Composer');
            await vi.waitFor(() => expect(host.querySelector('[role="alert"]')?.textContent).toContain(failureMessage));
            expect(presentFailure).toHaveBeenCalledWith(expect.objectContaining({ code: 'design_renderer_unavailable' }), lifetime.signal);
            expect(effects.persist).not.toHaveBeenCalled();
            expect(openSurface).not.toHaveBeenCalled();

            mountedRendererReady = true;
            open.mockClear();
        }
        await click('Open in Social Composer');
        await act(async () => { await openSurface.mock.results[0]?.value; });
        if (carousel) {
            const launch = openSurface.mock.calls[0]?.[1] as { compose: { media: { artifactId: string }[] } };
            expect(launch.compose.media.map(image => image.artifactId)).toEqual([
                'png-pricing-page', 'png-checkout', 'png-welcome',
            ]);
            for (const [index, alt] of [altText, 'Checkout slide. Pick a plan.', 'Welcome slide. Meet the team.'].entries()) {
                const field = document.querySelector<HTMLInputElement>(`[data-testid="social.compose.media.${index}.altText"]`);
                expect(field?.value).toBe(alt);
            }
            expect(effects.persist).toHaveBeenCalledTimes(3);
            expect(artifactGet).toHaveBeenCalledTimes(3);
            expect(open).not.toHaveBeenCalled();
            return;
        }
        expect(openSurface).toHaveBeenCalledWith({ pluginId: 'happier.social', localId: 'posts' }, { compose: {
            draftId: 'draft-1', text: 'Pricing is live.', media: [expect.objectContaining({
                artifactId: 'saved-png', artifactRevision: revision, sha256: digest,
                mimeType: 'image/png', size: 64, ...(hasHeadline ? { altText } : {}),
            })],
        } }, { signal: lifetime.signal });
        const altField = document.querySelector<HTMLInputElement>('[data-testid="social.compose.media.0.altText"]')!;
        const submit = document.querySelector('[data-testid="social.compose.submit"]')!;
        const hint = document.querySelector('[data-testid="social.compose.hint"]')!;
        expect(altField.value).toBe(hasHeadline ? altText : '');
        expect(submit.getAttribute('aria-disabled')).not.toBe('true');
        async function editAlt(value: string) {
            await act(async () => {
                Object.getOwnPropertyDescriptor(Object.getPrototypeOf(altField), 'value')?.set?.call(altField, value);
                altField.dispatchEvent(new Event('input', { bubbles: true }));
            });
        }
        await editAlt('');
        // A missing description is named under the image; posting stays the person's choice.
        expect(submit.getAttribute('aria-disabled')).not.toBe('true');
        expect(document.querySelector('[data-testid="social.compose.designPreflight"]')?.textContent).toContain('Missing alt text');
        const blankAltContext = publishContext.mock.lastCall?.[0];
        const blankAltPublicationCount = publishContext.mock.calls.length;
        await editAlt('Pricing plans');
        expect(publishContext).toHaveBeenCalledTimes(blankAltPublicationCount + 1);
        await editAlt('Pricing plans for solo and Team accounts.');
        expect(publishContext).toHaveBeenCalledTimes(blankAltPublicationCount + 1);
        expect(submit.getAttribute('aria-disabled')).not.toBe('true');
        if (hasHeadline) {
            // The footer points at the per-image list instead of naming one warning as if it were the only one.
            expect(hint.textContent).toBe('1 ready · Design warnings are under each image');
            expect(document.querySelector('[data-testid="social.compose.media.0.checks"]')?.textContent)
                .toContain('The text backdrop could not be measured.');
        }
        expect(effects.persist).toHaveBeenCalledTimes(hasHeadline ? 3 : 1);
        expect(artifactGet).toHaveBeenCalledTimes(1);
        expect(open).not.toHaveBeenCalled();
        const lintScales = executeAction.mock.calls.filter(([id]) => id === DESIGN_ACTION_IDS.lint)
            .map(([, request]) => typeof request === 'object' && request && 'scale' in request ? request.scale : 1);
        expect(lintScales).toEqual(hasHeadline ? [1, 2, 1] : [1]);
        if (hasHeadline) {
            const report = latestReport;
            expect(report?.issues).toContainEqual(expect.objectContaining({ code: 'contrast_not_checked', severity: 'warning' }));
            const editedAltContext = publishContext.mock.lastCall?.[0];
            await act(async () => { (submit as HTMLElement).click(); });
            await vi.waitFor(() => expect(publishBoundary).toHaveBeenCalledTimes(1));
            expect(publishBoundary).toHaveBeenCalledWith(expect.objectContaining({ targets: [expect.objectContaining({
                parts: [expect.objectContaining({ media: [{
                    artifactId: 'saved-png', artifactRevision: revision, path: 'attachment.png', sha256: digest,
                    mimeType: 'image/png', size: 64, altText: 'Pricing plans for solo and Team accounts.',
                }] })],
            })] }));
            const preflight = document.querySelector('[data-testid="social.compose.designPreflight"]');
            expect(preflight?.textContent).toContain('Contrast AA: Not checked');
            expect(preflight?.textContent).toContain('Image resolution: Not checked');
            expect(blankAltContext?.detail).toEqual({ designPreflight: [{
                artifactId: 'saved-png', artifactRevision: revision, report, altTextMissing: true,
            }] });
            expect(editedAltContext?.detail).toEqual({ designPreflight: [{
                artifactId: 'saved-png', artifactRevision: revision, report, altTextMissing: false,
            }] });
        }
    });

    it.each(['agent layer edit', 'agent layers and tokens edit', 'preflight alt text edit'])('adopts and undoes the %s through the editor', async (flow) => {
        vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
        const host = document.createElement('div');
        document.body.append(host);
        const lifetime = new AbortController();
        const work = createPricingWork();
        const frameId = 'pricing-page';
        const layerId = layerIdByName(work, frameId, 'Start a Team');
        const fixesAlt = flow === 'preflight alt text edit';
        const imageId = 'export-image';
        if (fixesAlt) {
            work.frames[frameId]!.layerTree.roots.push(imageId);
            work.frames[frameId]!.layerTree.nodes[imageId] = { kind: 'element', namespace: 'html', tag: 'img', children: [],
                attributes: { 'data-name': 'Cover image' }, styles: { width: '120px', height: '80px' } };
        }
        const combined = flow === 'agent layers and tokens edit';
        const operations = [{ op: 'duplicate', nodeId: layerId, parentId: null },
            ...(combined ? [{ op: 'make_token', nodeId: layerId, modeId: 'light', token: '--sc-agent-button-height', value: '56px' }] : [])];
        const revision = { headerVersion: 1, bodyVersion: work.frames[frameId]!.frameRevision };
        let persisted = work;
        let currentRevision = revision;
        const actionContext = {
            accountScope: { serverId: 'home', accountId: 'designer' },
            signal: lifetime.signal,
            services: { actions: { async execute(id: string, value: { expectedRevision: typeof revision; body: string }) {
                const artifactId = 'work';
                if (id === 'artifact.get') return { artifact: { artifactId, header: { kind: work.kind },
                    revision: currentRevision, body: JSON.stringify(persisted) } };
                expect(id).toBe('artifact.update');
                expect(value.expectedRevision).toEqual(currentRevision);
                persisted = DesignWorkV1Schema.parse(JSON.parse(value.body));
                currentRevision = { ...currentRevision, bodyVersion: currentRevision.bodyVersion + 1 };
                return { artifactId, revision: currentRevision };
            } } },
        } as unknown as PluginAccountActionContext;
        const executeAction = vi.fn(async (id: string, value: JsonValue) => {
            if (id === 'discussion.list') return emptyDiscussions;
            // Supply renderer geometry at the hosted Action boundary; the canonical producer builds the report.
            if (id === DESIGN_ACTION_IDS.lint) {
                expect(value).toMatchObject({
                    ref: { serverId: 'home', artifactId: 'work' }, frameId, revision: currentRevision,
                });
                return lintDesignGeometry(frameId, work.viewports[0]!, {
                    kind: 'lint/geometry', nodes: [{ nodeId: imageId,
                        bounds: { x: 0, y: 0, width: 120, height: 80 }, missingAlt: true }],
                });
            }
            expect(id).toBe(DESIGN_ACTION_IDS.edit);
            expect(value).toMatchObject({ expectedFrameRevision: persisted.frames[frameId]!.frameRevision });
            return await designActions[DESIGN_ACTION_IDS.edit].run(value, actionContext);
        });
        const publishCurrentUiContext = vi.fn();
        let receive: ((event: { action: string; input: JsonValue; result: JsonValue }) => void) | undefined;
        const hostApi = { publishCurrentUiContext, openSideChat: async () => {},
            watchCurrentUiAction: async (listener: NonNullable<typeof receive>) => {
                receive = listener;
                return { dispose() { receive = undefined; } };
            } };
        let detach: (() => void) | undefined;
        onTestFinished(async () => {
            await act(async () => detach?.());
            lifetime.abort();
            host.remove();
            vi.unstubAllGlobals();
        });
        const mount = () => mountDesignEditor({ element: host, executeAction, signal: lifetime.signal,
            serverId: 'home', chrome: 'studio', canEdit: true, hostApi,
            opened: { artifactId: 'work', revision: currentRevision, title: 'Pricing', work: persisted },
            reopen: async () => ({ artifactId: 'work', revision: currentRevision, title: 'Pricing', work: persisted }),
            editorOptions: { initialSelection: { frameId, layerId } }, onStatus() {},
        });
        await act(async () => { detach = mount(); });
        const command = publishCurrentUiContext.mock.lastCall?.[0]?.commands?.[0];
        expect(command?.command).toMatchObject({ kind: 'executeAction',
            input: { ref: { serverId: 'home', artifactId: 'work' }, frameId, expectedFrameRevision: revision.bodyVersion } });
        if (fixesAlt) {
            async function click(label: string) {
                const button = [...host.querySelectorAll('button')].find(item => (item.getAttribute('aria-label') ?? item.textContent?.trim()) === label);
                expect(button, label).toBeDefined();
                await act(async () => button!.click());
            }
            await click('Export / Code');
            await click('Image');
            await click('Run checks');
            await click('Image needs non-empty alternative text.');
            expect(host.querySelector('[role="treeitem"][aria-selected="true"]')?.textContent).toContain('Cover image');
            await click('Edit alt text');
            const field = host.querySelector<HTMLInputElement>('input[aria-label="Alt text"]')!;
            await act(async () => {
                Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set?.call(field, 'Green cover illustration');
                field.dispatchEvent(new Event('input', { bubbles: true }));
            });
            // Hosted frames block native submit before React receives it.
            field.form!.addEventListener('submit', event => { event.preventDefault(); event.stopImmediatePropagation(); }, { capture: true });
            await click('Apply alt text');
            expect(persisted.frames[frameId]!.layerTree.nodes[imageId]).toMatchObject({ attributes: { alt: 'Green cover illustration' } });
        } else {
            const actionInput = { ...command.command.input, operations, mutationId: 'mounted-duplicate' };
            const result = await executeAction(DESIGN_ACTION_IDS.edit, actionInput);
            expect(result).toMatchObject({ designCheck: { action: DESIGN_ACTION_IDS.lint,
                input: { ref: actionInput.ref, revision: currentRevision, frameId,
                    frameRevision: persisted.frames[frameId]!.frameRevision } } });
            const event = { action: DESIGN_ACTION_IDS.edit, input: actionInput, result: JSON.parse(JSON.stringify(result)) };
            await act(async () => {
                receive?.(event);
                receive?.(event);
            });
            if (!combined) {
            // The Side Chat's Undo and Redo are this editor's own Action calls, run by the host as the person.
            const offer = () => publishCurrentUiContext.mock.lastCall?.[0]?.agentEdit;
            const edited = persisted.frames[frameId]!.layerTree;
            expect(offer()).toMatchObject({ title: '1 layer changed', detail: `Saved as version ${currentRevision.bodyVersion}`,
                state: 'applied', action: DESIGN_ACTION_IDS.edit });
            const runOffer = async () => {
                const { action, input } = offer();
                const settled = await designActions[DESIGN_ACTION_IDS.edit].run(input, actionContext);
                await act(async () => receive?.({ action, input, result: JSON.parse(JSON.stringify(settled)) }));
            };
            const canvasButton = (label: string) => host.querySelector<HTMLButtonElement>(`button[aria-label="${label}"]`)!;
            await runOffer();
            expect(persisted.frames[frameId]!.layerTree).toEqual(work.frames[frameId]!.layerTree);
            expect(offer()).toMatchObject({ title: '1 layer changed', state: 'undone' });
            // One history: the canvas now offers Redo for the change the Side Chat reversed.
            expect([canvasButton('Undo').disabled, canvasButton('Redo').disabled]).toEqual([true, false]);
            await runOffer();
            expect(persisted.frames[frameId]!.layerTree).toEqual(edited);
            expect(offer()).toMatchObject({ state: 'applied' });
            }
            if (combined) {
                expect(persisted.themeModes.find(mode => mode.id === 'light')?.tokens['--sc-agent-button-height']).toBe('56px');
                const tokens = [...host.querySelectorAll('button')].find(item => item.textContent?.trim() === 'Tokens');
                expect(tokens).toBeDefined();
                await act(async () => tokens!.click());
                expect(host.textContent).toContain('--agent-button-height');
            }
            const duplicateId = persisted.frames[frameId]!.layerTree.roots.at(-1);
            expect(duplicateId).toBeTruthy();
            expect([...host.querySelectorAll('[data-dce-placement]')].some(placement =>
                placement.shadowRoot?.querySelector(`[data-sc-layer="${duplicateId}"]`))).toBe(true);
        }
        const undo = host.querySelector<HTMLButtonElement>('button[aria-label="Undo"]');
        expect(undo).not.toBeNull();
        expect(undo!.disabled).toBe(false);
        if (fixesAlt) {
            const inlineUndo = [...host.querySelectorAll<HTMLButtonElement>('button')].find(item => item.textContent?.trim() === 'Undo edit');
            expect(inlineUndo).toBeDefined();
            await act(async () => inlineUndo!.click());
        } else {
            await act(async () => undo!.click());
        }
        expect(persisted.frames[frameId]!.layerTree).toEqual(work.frames[frameId]!.layerTree);
        expect(persisted.themeModes).toEqual(work.themeModes);
        expect(undo!.disabled).toBe(true);
        expect(executeAction.mock.calls.filter(([id]) => id === DESIGN_ACTION_IDS.edit)).toHaveLength(2);
        if (!fixesAlt && !combined) {
            // The canvas Undo turned the same offer into Redo. A newer edit to the frame makes that call stale, and the
            // Action refuses it without touching the newer edit.
            const stale = publishCurrentUiContext.mock.lastCall?.[0]?.agentEdit;
            expect(stale).toMatchObject({ state: 'undone' });
            await designActions[DESIGN_ACTION_IDS.edit].run({ ...stale.input, mutationId: 'newer-edit', operations }, actionContext);
            const newer = persisted;
            await expect(designActions[DESIGN_ACTION_IDS.edit].run(stale.input, actionContext)).rejects.toMatchObject({ code: 'version_mismatch' });
            expect(persisted).toBe(newer);
        }
        if (combined) {
            await act(async () => { detach?.(); detach = mount(); });
            expect(persisted.frames[frameId]!.layerTree).toEqual(work.frames[frameId]!.layerTree);
            expect(persisted.themeModes).toEqual(work.themeModes);
            expect([...host.querySelectorAll('[data-dce-placement]')].some(placement =>
                placement.shadowRoot?.querySelector(`[data-sc-layer="${layerId}"]`))).toBe(true);
            expect(host.querySelector<HTMLButtonElement>('button[aria-label="Undo"]')?.disabled).toBe(true);
        }
    });
    it('replays an observed repo replacement when reopening only brings back bound media', async () => {
        vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
        const host = document.createElement('div');
        document.body.append(host);
        const lifetime = new AbortController();
        const work = createPricingWork();
        const frameId = 'pricing-page';
        const layerId = 'repo-image';
        const ref = { kind: 'repo', machineId: 'desk', workspaceId: 'site', path: '.happier/designs/pricing/work.json' } as const;
        const old = createDesignPackageAssetV1('image/gif', new TextEncoder().encode('GIF89a'));
        const next = createDesignPackageAssetV1('image/png', Uint8Array.of(137, 80, 78, 71, 13, 10, 26, 10));
        const frame = work.frames[frameId]!;
        frame.layerTree.roots.push(layerId);
        frame.layerTree.nodes[layerId] = { kind: 'element', namespace: 'html', tag: 'img', children: [],
            attributes: { alt: 'Logo' }, styles: { width: '120px' }, assetId: old.assetId };
        work.assets.push(old.assetId);
        let persisted = work;
        const basis = (revision: number, ...visible: Array<typeof old>) => ({
            manifestHash: (revision === 1 ? 'a' : 'b').repeat(64),
            files: { 'frames/pricing.html': String(revision).repeat(64), ...Object.fromEntries(visible.map(asset =>
                [`assets/${asset.assetId}.image`, asset === old ? 'c'.repeat(64) : 'd'.repeat(64)])) },
        });
        const previousBasis = basis(1, old);
        const receiptBasis = basis(2, old, next);
        const executeAction = vi.fn(async (id: string, value: JsonValue) => {
            const frame = persisted.frames[frameId]!;
            if (id === DESIGN_ACTION_IDS.read) {
                const asset = frame.frameRevision === 3 ? old : next;
                return { ref, title: 'Pricing', header: { title: 'Pricing', kind: work.kind }, work: persisted,
                    diagnostics: [], breakpoints: [1440, 390], repoSaveBasis: basis(frame.frameRevision, asset),
                    media: encodeDesignRepoActionMedia({ assets: [asset] }) };
            }
            expect(id).toBe(DESIGN_ACTION_IDS.edit);
            expect(value).toMatchObject({ repoSaveBasis: basis(frame.frameRevision, old, next), frameId, expectedFrameRevision: frame.frameRevision });
            const operations = DesignLayerEditBatchV1Schema.parse((value as { operations: unknown }).operations);
            const frameRevision = frame.frameRevision + 1;
            const restored = editDesignWorkLayers(persisted, frameId, operations, frameRevision);
            persisted = restored.work;
            return { repoSaveBasis: basis(frameRevision, old, next), frameRevision, result: { inverse: restored.inverse } };
        });
        let receive: ((event: { action: string; input: JsonValue; result: JsonValue }) => void) | undefined;
        let detach: (() => void) | undefined;
        onTestFinished(async () => {
            await act(async () => detach?.());
            lifetime.abort();
            host.remove();
            vi.unstubAllGlobals();
        });
        await act(async () => { detach = mountDesignEditor({
            element: host, executeAction, signal: lifetime.signal, serverId: 'home', chrome: 'studio', onStatus() {},
            opened: { ref, repoSaveBasis: previousBasis, work, title: 'Pricing', canEdit: true, diagnostics: [],
                breakpointProjection: { breakpoints: [1440, 390], personalBreakpoints: [] },
                media: { assets: new Map([[old.assetId, old]]), fontFaces: [] } },
            hostApi: { publishCurrentUiContext() {}, openSideChat: async () => {},
                watchCurrentUiAction: async listener => { receive = listener; return { dispose() {} }; } },
        }); });
        const operations = [{ op: 'set_asset' as const, nodeId: layerId, assetId: next.assetId }];
        const replaced = editDesignWorkLayers({ ...work, assets: [...work.assets, next.assetId] }, frameId, operations, 2);
        persisted = replaced.work;
        await act(async () => receive?.({ action: DESIGN_ACTION_IDS.edit, input: { ref, frameId, operations, repoSaveBasis: previousBasis },
            result: { repoSaveBasis: receiptBasis, frameRevision: 2, result: { inverse: replaced.inverse } } }));
        const undo = host.querySelector<HTMLButtonElement>('button[aria-label="Undo"]')!;
        expect(undo.disabled, host.querySelector('[role="alert"]')?.textContent ?? undefined).toBe(false);
        await act(async () => undo.click());
        expect(persisted.frames[frameId]!.layerTree.nodes[layerId]).toEqual(frame.layerTree.nodes[layerId]);
        const drawnImage = () => [...host.querySelectorAll('[data-dce-placement]')]
            .map(placement => placement.shadowRoot?.querySelector<HTMLImageElement>(`[data-sc-layer="${layerId}"]`)).find(Boolean);
        expect(drawnImage()?.src).toMatch(/^data:image\/gif;base64,/u);
        await act(async () => host.querySelector<HTMLButtonElement>('button[aria-label="Redo"]')!.click());
        expect(persisted.frames[frameId]!.layerTree.nodes[layerId]).toEqual(replaced.work.frames[frameId]!.layerTree.nodes[layerId]);
        expect(drawnImage()?.src).toMatch(/^data:image\/png;base64,/u);
    });

    it('updates only the presence stack on room pushes and disposes with the editor', async () => {
        vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
        const host = document.createElement('div');
        const signal = new AbortController().signal;
        const dispose = vi.fn();
        const executeAction = vi.fn(async () => emptyDiscussions);
        let push: Parameters<NonNullable<Parameters<typeof mountDesignEditor>[0]['watchPresence']>>[1] | undefined;
        const watchPresence = vi.fn<NonNullable<Parameters<typeof mountDesignEditor>[0]['watchPresence']>>(async (_location, listener) => {
            push = listener;
            return { dispose };
        });
        let detach: (() => void) | undefined;
        onTestFinished(async () => {
            await act(async () => detach?.());
            vi.unstubAllGlobals();
        });
        let editorProjections = 0;
        const work = createPricingWork();
        await act(async () => { detach = mountDesignEditor({
            element: host, executeAction, signal, serverId: 'home', chrome: 'studio',
            opened: { artifactId: 'work', revision: { headerVersion: 1, bodyVersion: 1 }, title: 'Pricing', work },
            onStatus: () => {}, watchPresence, selfAccountId: 'self',
            editorOptions: { get showLevels() { editorProjections++; return true; } },
        }); });
        expect(watchPresence).toHaveBeenCalledExactlyOnceWith({ kind: 'artifact', artifactId: 'work' }, expect.any(Function), { signal: expect.any(AbortSignal) });
        const mountedProjectionCount = editorProjections;
        const self = { account: { accountId: 'self', name: 'Self' }, typing: false };
        const peer = { account: { accountId: 'peer', name: 'Mina Lee' }, typing: false };
        await act(async () => push?.({ state: 'active', viewers: [self, peer] }));
        expect(host.querySelector('[aria-label="Here now: Mina Lee"]')?.textContent).toBe('ML');
        await act(async () => push?.({ state: 'active', viewers: [self, { ...peer, typing: true }] }));
        await act(async () => push?.({ state: 'withdrawn', viewers: [] }));
        expect(host.querySelector('.dce-pres')).toBeNull();
        expect(editorProjections - mountedProjectionCount).toBe(0);
        expect(executeAction).toHaveBeenCalledTimes(1);
        await act(async () => detach?.());
        detach = undefined;
        expect(dispose).toHaveBeenCalledTimes(1);
        expect(watchPresence.mock.calls[0]?.[2].signal.aborted).toBe(true);
    });

    it.each([false, true])('exports selected code and tokens from the open Work revision (readOnly: %s)', async (readOnly) => {
        vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
        const host = document.createElement('div');
        document.body.append(host);
        const lifetime = new AbortController();
        const work = createPricingWork();
        const frameId = 'pricing-page';
        const layerId = layerIdByName(work, frameId, 'Start a Team');
        const revision = { headerVersion: 3, bodyVersion: 2 };
        const executeAction = vi.fn(async (id: string, input: unknown) => {
            if (id === 'discussion.list') return emptyDiscussions;
            if (id === DESIGN_ACTION_IDS.exportCode || id === DESIGN_ACTION_IDS.exportTokens) {
                return { code: input && typeof input === 'object' && 'revision' in input
                    ? 'Selected revision content'
                    : 'Different content from latest revision' };
            }
            throw new Error(id);
        });
        let detach: (() => void) | undefined;
        onTestFinished(async () => {
            await act(async () => detach?.());
            lifetime.abort();
            host.remove();
            vi.unstubAllGlobals();
        });
        await act(async () => { detach = mountDesignEditor({
            element: host, executeAction, signal: lifetime.signal, serverId: 'home', chrome: 'studio',
            opened: { artifactId: 'work', revision, title: 'Pricing', work },
            editorOptions: { initialSelection: { frameId, layerId } }, onStatus: () => {}, readOnly,
        }); });
        await act(async () => [...host.querySelectorAll('button')].find(button => button.textContent?.trim() === 'Export / Code')!.click());
        expect(executeAction).toHaveBeenCalledWith(DESIGN_ACTION_IDS.exportCode,
            expect.objectContaining({ frameId, nodeId: layerId, viewportId: expect.any(String), revision }), expect.anything());
        expect(host.textContent).toContain('Selected revision content');
        await act(async () => host.querySelector<HTMLButtonElement>('button[aria-label="Export format"]')!.click());
        const formats = [...host.querySelectorAll<HTMLButtonElement>('[role="menu"][aria-label="Export formats"] [role="menuitemradio"]')];
        expect(formats).toHaveLength(10);
        await act(async () => formats.find(option => option.dataset.format === 'tokens-json')!.click());
        expect(executeAction).toHaveBeenCalledWith(DESIGN_ACTION_IDS.exportTokens,
            { ref: { serverId: 'home', artifactId: 'work' }, format: 'tokens-json', revision }, expect.anything());
    });

    it.each(['imports', 'retries', 'replaces', 'requests approval for'] as const)('Studio Figma %s the selected file', async (outcome) => {
        vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
        const host = document.createElement('div');
        const lifetime = new AbortController();
        const onImportedFigma = vi.fn(async () => {});
        const diagnostics = [{ code: 'unsupported_node', sourceNodeId: 'shape', feature: 'CONNECTOR' }];
        let refuse = outcome === 'retries' || outcome === 'replaces';
        const executeAction = vi.fn(async (id: string, _input: JsonValue) => {
            if (id === 'discussion.list') return emptyDiscussions;
            if (id === DESIGN_ACTION_IDS.importFigma && outcome === 'requests approval for') {
                return { kind: 'approval_request_created', artifactId: 'approval', actionId: id };
            }
            if (id === DESIGN_ACTION_IDS.importFigma && refuse) throw new PluginError({ code: 'target_unavailable' });
            if (id === DESIGN_ACTION_IDS.importFigma) return { artifactId: 'figma-work', diagnostics };
            throw new Error(id);
        });
        const onStatus = vi.fn<Parameters<typeof mountDesignEditor>[0]['onStatus']>();
        let detach: (() => void) | undefined;
        onTestFinished(async () => {
            await act(async () => detach?.());
            lifetime.abort();
            vi.unstubAllGlobals();
        });
        await act(async () => { detach = mountDesignEditor({
            element: host, executeAction, signal: lifetime.signal, serverId: 'home', chrome: 'studio',
            opened: { artifactId: 'work', revision: { headerVersion: 1, bodyVersion: 1 }, title: 'Pricing', work: createPricingWork() },
            figmaImport: { projectKey: 'project', projectSourceId: 'project-source', onImported: onImportedFigma },
            presentFailure: async () => 'No machine could run this.', onStatus,
        }); });
        const input = host.querySelector<HTMLInputElement>('input[type=file][aria-label="Import Figma"]');
        expect(input).not.toBeNull();
        async function pick(text: string) {
            const file = new File([text], 'design.json', { type: 'application/json' });
            Object.defineProperty(file, 'text', { value: async () => text });
            Object.defineProperty(input, 'files', { value: [file], configurable: true });
            await act(async () => input!.dispatchEvent(new Event('change', { bubbles: true })));
        }
        const first = '{"document":{}}';
        const replacement = '{"document":{"name":"Replacement"}}';
        await pick(first);
        if (outcome === 'requests approval for') {
            expect(executeAction.mock.calls.filter(([id]) => id === DESIGN_ACTION_IDS.importFigma)).toHaveLength(1);
            expect(onStatus).toHaveBeenLastCalledWith('Approve the request to finish importing from Figma.');
            expect(onImportedFigma).not.toHaveBeenCalled();
            return;
        }
        if (refuse) {
            expect(onImportedFigma).not.toHaveBeenCalled();
            const [message, retry] = onStatus.mock.lastCall ?? [];
            expect(message).toBe('No machine could run this.');
            expect(retry?.label).toBe('Retry');
            refuse = false;
            if (outcome === 'retries') await act(async () => retry!.run());
            else await pick(replacement);
        }
        const inputs = executeAction.mock.calls.filter(([id]) => id === DESIGN_ACTION_IDS.importFigma);
        expect(inputs).toHaveLength(outcome === 'imports' ? 1 : 2);
        expect(executeAction).toHaveBeenLastCalledWith(DESIGN_ACTION_IDS.importFigma, {
            source: { kind: 'figma-rest-json', text: outcome === 'replaces' ? replacement : first },
            projectKey: 'project', projectSourceId: 'project-source',
        }, expect.anything());
        expect(onImportedFigma).toHaveBeenCalledExactlyOnceWith('figma-work', diagnostics);
        expect(onStatus.mock.lastCall?.[1]).toBeUndefined();
    });

    it.each(['locked', 'invalid-edit'] as const)('loads discussion history on demand, preserves proposal refusals (%s), and applies local results without rereading', async refusalKind => {
        vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
        const host = document.createElement('div');
        document.body.append(host);
        const lifetime = new AbortController();
        const seed = createPricingWork();
        const frameId = 'pricing-page';
        // A genuine inherited lock, or an untouched unlocked scene for the wrong-layer-kind proposal.
        const work = refusalKind === 'locked' ? editDesignWorkLayers(seed, frameId, [{ op: 'set_attributes',
            nodeId: layerIdByName(seed, frameId, 'Team card'), attributes: { 'data-design-lock': 'full' },
        }], seed.frames[frameId]!.frameRevision + 1).work : seed;
        const frame = work.frames[frameId]!;
        const revision = { headerVersion: 1, bodyVersion: frame.frameRevision };
        const ref = { serverId: 'home', artifactId: 'work' };
        const target = { v: 1, ref, baseRevision: revision, frameId: frame.frameId, frameRevision: frame.frameRevision,
            nodeId: layerIdByName(work, frame.frameId, 'Start a Team') };
        const discussionId = 'design-thread';
        const message = (id: string, seq: number, content: unknown) => ({
            id, seq, content, discussionId, createdAt: 1, localId: null, authorAccountId: 'designer', accountActor: null,
            producerV1: null, mentionedAccountIds: [], messageRef: { kind: 'discussion', discussion: { serverId: 'home', discussionId }, messageId: id },
        });
        const root = message('comment', 1, { kind: 'canvas_node_comment', node: target, content: { v: 1, parts: [{ t: 'text', text: 'Raise contrast here.' }] } });
        // Both operations are publicly admissible; the scene owner alone decides whether they can apply.
        const { target: proposedTarget, operations } = CanvasEditProposeInputV1Schema.parse({
            parentMessageRef: root.messageRef, localId: 'proposal-local', target,
            operations: refusalKind === 'locked'
                ? [{ op: 'set_styles', nodeId: target.nodeId, styles: { color: '#000000' } }]
                : [{ op: 'set_text', nodeId: target.nodeId, text: 'Change button text' }],
        });
        const proposal = { v: 1, target: proposedTarget, operations };
        if (refusalKind === 'invalid-edit') {
            expect(frame.layerTree.nodes[target.nodeId]?.kind).toBe('element');
            // Passing control: this same layer accepts a valid edit, so the failing proposal is not locked.
            expect(() => editDesignWorkLayers(work, frameId, [{ op: 'set_styles', nodeId: target.nodeId,
                styles: { color: '#000000' } }], frame.frameRevision + 1)).not.toThrow();
        }
        const reply = message('reply', 2, { v: 1, parts: [{ t: 'text', text: 'Agreed.' }] });
        const sticker = message('sticker', 7, { v: 1, parts: [{ t: 'expression', attachment: {
            v: 1, instanceId: 'wave', attachment: { pluginId: 'happier.core', localId: 'expression' }, key: 'wave',
            value: { kind: 'pack_asset', packId: 'private-pack', assetId: 'wave', version: '1', label: 'wave' },
            presentation: { label: 'wave', typeLabel: 'Sticker' },
        } }] });
        const open = { ...message('open', 4, { kind: 'canvas_edit_proposal', proposal: { ...proposal, rationale: 'Increase contrast' } }), docEditProposalDispositionV1: { state: 'open' } };
        const declined = { ...message('declined', 3, { kind: 'canvas_edit_proposal', proposal }),
            docEditProposalDispositionV1: { state: 'declined', decidedBy: { accountId: 'designer', atMs: 1 } } };
        const remoteOpen = { ...declined, docEditProposalDispositionV1: { state: 'open' } };
        const remote = message('remote', 6, { v: 1, parts: [{ t: 'text', text: 'An answer from the thread.' }] });
        let archiveRequiresApproval = true;
        let archivedAt: number | null = null;
        let restoreRequiresApproval = true;
        const showStatus = vi.fn<Parameters<typeof mountDesignEditor>[0]['onStatus']>();
        let pushDiscussion: ((sequences?: readonly number[]) => void) | undefined;
        const disposeDiscussion = vi.fn();
        const watchDiscussion = vi.fn<NonNullable<Parameters<typeof mountDesignEditor>[0]['watchDiscussion']>>(async (_id, listener) => {
            pushDiscussion = listener;
            return { dispose: disposeDiscussion };
        });
        const executeAction = vi.fn(async (id: string, input: unknown) => {
            if (id === 'discussion.list' && input && typeof input === 'object' && 'cursor' in input) {
                return emptyDiscussions;
            }
            if (id === 'discussion.list') return {
                v: 1, serverId: 'home', nextCursor: 'later-page', incomplete: false, discussions: [{
                    firstMessage: root, id: discussionId, ownerAccountId: 'designer', encryptionMode: 'plain', title: 'Design comments',
                    anchor: { kind: 'canvas', canvas: { ref, revision } }, access: 'owner', keyReadiness: true, dataEncryptionKey: null,
                    creationLocalId: null, messageSeq: 4, lastReadSeq: null, unreadCount: 0, unreadMentionCount: 0,
                    recentAuthorAccountIds: [], archivedAt: null, capabilities: { postMessages: true, rename: true, archive: true,
                        restore: true, askAgent: true, sendToSession: true, manageAccess: true, leave: false },
                    latestMessage: { id: 'open', seq: 4, localId: null, authorAccountId: 'designer', accountActor: null, producerV1: null, createdAt: 1 },
                }],
            };
            if (id === 'discussion.get') {
                return { v: 1, serverId: 'home', discussion: {
                    id: discussionId, ownerAccountId: 'designer', encryptionMode: 'plain', title: 'Design comments',
                    anchor: { kind: 'canvas', canvas: { ref, revision } }, access: 'owner', keyReadiness: true, dataEncryptionKey: null,
                    creationLocalId: null, archivedAt, messageSeq: 7, lastReadSeq: null, unreadCount: 0,
                    unreadMentionCount: 0, recentAuthorAccountIds: [],
                    latestMessage: { id: 'sticker', seq: 7, localId: null, authorAccountId: 'designer',
                        accountActor: null, producerV1: null, createdAt: 1 },
                    capabilities: { postMessages: archivedAt === null, rename: true, archive: archivedAt === null,
                        restore: archivedAt !== null, askAgent: true, sendToSession: true, manageAccess: true, leave: false },
                } };
            }
            if (id === 'discussion.read') {
                if (input && typeof input === 'object' && 'afterSeq' in input) {
                    const messages = input.afterSeq === 2 ? [declined, open, remote, sticker] : input.afterSeq === 5 ? [remote, sticker] : [];
                    return { v: 1, serverId: 'home', discussionId, messages,
                        hasMoreOlder: true, messageSeq: 7, incomplete: false };
                }
                const older = input && typeof input === 'object' && 'beforeSeq' in input;
                return { v: 1, serverId: 'home', discussionId, messages: older ? [root, reply] : [remoteOpen, open],
                    hasMoreOlder: !older, messageSeq: 4, incomplete: false };
            }
            if (id === DESIGN_ACTION_IDS.proposalsDecide) return { proposalRef: open.messageRef,
                docEditProposalDispositionV1: declined.docEditProposalDispositionV1 };
            if (id === 'discussion.reply') return { v: 1, serverId: 'home', messageSeq: 5,
                message: message('latest-reply', 5, { v: 1, parts: [{ t: 'text', text: 'Looks clearer now.' }] }) };
            if (id === 'discussion.archive') return archiveRequiresApproval
                ? { kind: 'approval_request_created', artifactId: 'archive-approval', actionId: id }
                : { discussion: { id: discussionId, archivedAt: 20 } };
            if (id === 'discussion.restore') return restoreRequiresApproval
                ? { kind: 'approval_request_created', artifactId: 'restore-approval', actionId: id }
                : { discussion: { id: discussionId, archivedAt: null } };
            throw new Error(id);
        });
        let detach: (() => void) | undefined;
        onTestFinished(async () => {
            await act(async () => detach?.());
            lifetime.abort();
            host.remove();
            vi.unstubAllGlobals();
        });
        await act(async () => { detach = mountDesignEditor({
            element: host, executeAction, signal: lifetime.signal, serverId: 'home', chrome: 'studio',
            opened: { artifactId: 'work', revision, title: 'Pricing', work }, canEdit: true,
            watchDiscussion,
            onStatus: showStatus,
        }); });
        expect(executeAction.mock.calls.map(([id]) => id)).toEqual(['discussion.list']);
        // More discussions and any guests' comments are still unread, so Comments names no number yet.
        expect([...host.querySelectorAll('.dce-railhead [role=tab]')].map(tab => tab.textContent)).toEqual(['Layers', 'Comments']);
        const pin = host.querySelector<HTMLButtonElement>('.dce-pin');
        expect(pin, host.dataset.status).not.toBeNull();
        await act(async () => pin!.click());
        expect(host.querySelector('.dce-thread')?.textContent).toContain('Agreed.');
        const historyReads = () => executeAction.mock.calls.filter(([id]) => id === 'discussion.read').length;
        expect(historyReads()).toBe(2);
        // Message times format through the cached Intl formatter (designIntlCache); each format reads the prototype's `format`.
        const formatMessageTime = vi.spyOn(Intl.DateTimeFormat.prototype, 'format', 'get');
        onTestFinished(() => { formatMessageTime.mockRestore(); });
        const composer = host.querySelector<HTMLTextAreaElement>('.dce-thread textarea')!;
        await act(async () => {
            Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')!.set!.call(composer, 'Looks clearer now.');
            composer.dispatchEvent(new Event('input', { bubbles: true }));
        });
        await act(async () => host.querySelector<HTMLButtonElement>('.dce-thread [aria-label="Send"]')!.click());
        expect(executeAction).toHaveBeenCalledWith('discussion.reply', expect.objectContaining({
            discussionId, replyTarget: { kind: 'message', messageId: root.id },
        }), expect.anything());
        expect(historyReads()).toBe(2);
        expect(formatMessageTime).toHaveBeenCalledTimes(1);
        expect(host.querySelector('.dce-thread')?.textContent).toContain('Looks clearer now.');
        expect(watchDiscussion).toHaveBeenCalledTimes(1);
        await act(async () => pushDiscussion?.([6, 7]));
        expect(executeAction.mock.calls.some(([id]) => id === 'discussion.get')).toBe(false);
        expect(executeAction).toHaveBeenLastCalledWith('discussion.read', { discussionId, afterSeq: 2 }, expect.anything());
        expect(historyReads()).toBe(3);
        expect(host.querySelector('.dce-thread')?.textContent).toContain('An answer from the thread.');
        expect(host.querySelector('.dce-thread')?.textContent).toContain(':wave:');
        await act(async () => host.querySelector<HTMLButtonElement>('.dce-thread [aria-label="Close"]')!.click());
        expect(disposeDiscussion).toHaveBeenCalledTimes(1);
        expect(watchDiscussion.mock.calls[0]?.[2].signal.aborted).toBe(true);
        await act(async () => pushDiscussion?.());
        expect(historyReads()).toBe(3);
        await act(async () => [...host.querySelectorAll('button')].find(button => (button.getAttribute('aria-label') ?? button.textContent)?.includes('Comments'))!.click());
        expect(host.querySelector('.dce-cms')?.textContent).toContain('Raise contrast here.');
        await act(async () => host.querySelector<HTMLButtonElement>('.dce-propchip')!.click());
        const proposalReview = host.querySelector('[aria-label="Proposal"]');
        expect(proposalReview?.textContent).toContain('Increase contrast');
        // The real edit owner produces the refusal; no error is supplied by the Action boundary fixture.
        let refusal: unknown;
        try {
            editDesignWorkLayers(work, frame.frameId, DesignLayerEditBatchV1Schema.parse(proposal.operations), frame.frameRevision + 1);
        } catch (error) { refusal = error; }
        expect(refusal).toMatchObject(refusalKind === 'locked'
            ? { code: 'design_layer_locked', details: { nodeId: target.nodeId } }
            : { code: 'design_invalid_edit' });
        if (!(refusal instanceof PluginError)) throw new Error('The scene owner must produce the canonical PluginError.');
        const refusalMessage = refusal.message;
        const expectKnownRefusal = () => {
            const alert = host.querySelector('.dce-propview [role="alert"]');
            if (refusalKind === 'locked') {
                expect(alert?.textContent).toContain('Start a Team is locked.');
            } else {
                expect(alert?.textContent).toContain(refusalMessage);
            }
            expect(host.querySelector('.dce-propview [aria-label="Compare"]')).toBeNull();
            expect(host.querySelectorAll('.dce-propview .dpc-preview')).toHaveLength(1);
            const accept = [...host.querySelectorAll('button')].find(button => button.textContent?.trim() === 'Accept');
            expect(accept?.disabled).toBe(true);
            accept!.click();
            expect(host.querySelector('[aria-label="Proposal"]')).not.toBeNull();
            expect(executeAction.mock.calls.some(([id]) => id === DESIGN_ACTION_IDS.proposalsDecide)).toBe(false);
            expect([...host.querySelectorAll('button')].find(button => button.textContent?.trim() === 'Decline')?.disabled).toBe(false);
            expect([...host.querySelectorAll('button')].find(button => button.textContent?.trim() === 'Request tweak')?.disabled).toBe(false);
        };
        expectKnownRefusal();
        expect(host.querySelector('.dce-propview [role="slider"]')).toBeNull();
        const accept = [...host.querySelectorAll('button')].find(button => button.textContent?.trim() === 'Accept');
        expect(accept?.disabled).toBe(true);
        accept!.click();
        expect(host.querySelector('[aria-label="Proposal"]')).not.toBeNull();
        expect(executeAction.mock.calls.some(([id]) => id === DESIGN_ACTION_IDS.proposalsDecide)).toBe(false);
        const requestTweak = [...host.querySelectorAll('button')].find(button => button.textContent?.trim() === 'Request tweak');
        await act(async () => requestTweak!.click());
        expect(host.querySelector('[aria-label="Proposal"]')).toBeNull();
        expect(host.querySelector('.dce-thread textarea')).not.toBeNull();
        expect(host.querySelector('.dce-thread')?.textContent).toContain('Raise contrast here.');
        expect(watchDiscussion).toHaveBeenLastCalledWith(discussionId, expect.any(Function), expect.anything());
        await act(async () => host.querySelector<HTMLButtonElement>('.dce-thread [aria-label="Close"]')!.click());
        await act(async () => host.querySelector<HTMLButtonElement>('.dce-propchip')!.click());
        const readsBeforeDecline = historyReads();
        const declineProposal = [...host.querySelectorAll('button')].find(button => button.textContent?.trim() === 'Decline');
        expect(declineProposal).toBeDefined();
        await act(async () => declineProposal!.click());
        expect(executeAction).toHaveBeenCalledWith(DESIGN_ACTION_IDS.proposalsDecide, { decision: 'decline', proposalRef: open.messageRef }, expect.anything());
        expect(historyReads()).toBe(readsBeforeDecline);
        expect(host.querySelector('.dce-propchip')).toBeNull();
        await act(async () => host.querySelector<HTMLButtonElement>('.dce-pin')!.click());
        expect(watchDiscussion).toHaveBeenCalledTimes(3);
        expect(executeAction).toHaveBeenLastCalledWith('discussion.read', { discussionId, afterSeq: 7 }, expect.anything());
        await act(async () => host.querySelector<HTMLButtonElement>('.dce-thread [aria-label="Resolve"]')!.click());
        expect(executeAction).toHaveBeenCalledWith('discussion.archive', { discussionId }, expect.anything());
        expect(host.querySelector('.dce-thread')?.textContent).toContain('Raise contrast here.');
        expect(host.querySelector('.dce-pin')).not.toBeNull();

        archiveRequiresApproval = false;
        await act(async () => host.querySelector<HTMLButtonElement>('.dce-thread [aria-label="Resolve"]')!.click());
        expect(host.querySelector('.dce-thread')).toBeNull();
        expect(host.querySelector('.dce-pin')).toBeNull();
        expect(disposeDiscussion).toHaveBeenCalledTimes(3);
        const undo = showStatus.mock.lastCall?.[1];
        expect(undo?.label).toBe('Undo');
        await act(async () => undo!.run());
        expect(host.querySelector('.dce-pin')).toBeNull();

        restoreRequiresApproval = false;
        await act(async () => undo!.run());
        expect(executeAction).toHaveBeenLastCalledWith('discussion.restore', { discussionId }, expect.anything());
        expect(host.querySelector('.dce-pin')).not.toBeNull();

        await act(async () => host.querySelector<HTMLButtonElement>('.dce-pin')!.click());
        archiveRequiresApproval = true;
        await act(async () => host.querySelector<HTMLButtonElement>('.dce-thread [aria-label="Resolve"]')!.click());
        expect(host.querySelector('.dce-thread')).not.toBeNull();
        const unfinishedReply = 'Keep this unfinished reply.';
        const typeReply = async () => {
            const field = host.querySelector<HTMLTextAreaElement>('.dce-thread textarea')!;
            await act(async () => {
                Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')!.set!.call(field, unfinishedReply);
                field.dispatchEvent(new Event('input', { bubbles: true }));
            });
        };
        await typeReply();
        archivedAt = 50;
        await act(async () => pushDiscussion?.());
        expect(host.querySelector('.dce-thread')).not.toBeNull();
        expect(host.querySelector('.dce-thread textarea')).toBeNull();
        expect(host.querySelector('.dce-pin')).toBeNull();
        const undoRemoteResolution = showStatus.mock.lastCall?.[1];
        expect(undoRemoteResolution?.label).toBe('Undo');
        await act(async () => undoRemoteResolution!.run());
        expect(host.querySelector<HTMLTextAreaElement>('.dce-thread textarea')?.value).toBe(unfinishedReply);

        // A teammate can resolve and reopen without adding a message; the summary push must redraw both transitions.
        archivedAt = 60;
        await act(async () => pushDiscussion?.());
        expect(host.querySelector('.dce-thread textarea')).toBeNull();
        const readsBeforeReopen = historyReads();
        archivedAt = null;
        await act(async () => pushDiscussion?.());
        expect(executeAction).toHaveBeenLastCalledWith('discussion.read', { discussionId, afterSeq: 7 }, expect.anything());
        expect(historyReads()).toBe(readsBeforeReopen + 1);
        expect(host.querySelector<HTMLTextAreaElement>('.dce-thread textarea')?.value).toBe(unfinishedReply);
        expect(host.querySelector('.dce-pin')).not.toBeNull();
    });

    it('takes an accepted proposal back with Undo', async () => {
        vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
        const host = document.createElement('div');
        document.body.append(host);
        const lifetime = new AbortController();
        const work = createPricingWork();
        const frame = work.frames['pricing-page']!;
        const nodeId = layerIdByName(work, frame.frameId, 'Start a Team');
        const revision = { headerVersion: 1, bodyVersion: frame.frameRevision };
        const saved = { headerVersion: 1, bodyVersion: revision.bodyVersion + 1 };
        const ref = { serverId: 'home', artifactId: 'work' };
        const discussionId = 'proposal-thread';
        const messageRef = { kind: 'discussion', discussion: { serverId: 'home', discussionId }, messageId: 'proposal' };
        const operations = DesignLayerEditBatchV1Schema.parse([{ op: 'set_styles', nodeId, styles: { color: '#8b0000' } }]);
        const accepted = editDesignWorkLayers(work, frame.frameId, operations, saved.bodyVersion);
        const proposal = { id: 'proposal', seq: 1, discussionId, createdAt: 1, localId: null, authorAccountId: 'designer', accountActor: null,
            producerV1: null, mentionedAccountIds: [], messageRef, docEditProposalDispositionV1: { state: 'open' },
            content: { kind: 'canvas_edit_proposal', proposal: { v: 1, operations, target: { v: 1, ref, baseRevision: revision,
                frameId: frame.frameId, frameRevision: frame.frameRevision, nodeId } } } };
        const executeAction = vi.fn(async (id: string, _input: unknown): Promise<unknown> => {
            if (id === 'discussion.list') return { ...emptyDiscussions, discussions: [{
                firstMessage: proposal, id: discussionId, ownerAccountId: 'designer', encryptionMode: 'plain', title: 'Proposal',
                anchor: { kind: 'canvas', canvas: { ref, revision } }, access: 'owner', keyReadiness: true, dataEncryptionKey: null,
                creationLocalId: null, messageSeq: 1, lastReadSeq: null, unreadCount: 0, unreadMentionCount: 0,
                recentAuthorAccountIds: [], archivedAt: null, capabilities: { postMessages: true, rename: true, archive: true,
                    restore: true, askAgent: true, sendToSession: true, manageAccess: true, leave: false },
                latestMessage: { id: 'proposal', seq: 1, localId: null, authorAccountId: 'designer', accountActor: null, producerV1: null, createdAt: 1 },
            }] };
            if (id === 'discussion.read') return { v: 1, serverId: 'home', discussionId, messages: [proposal],
                hasMoreOlder: false, messageSeq: 1, incomplete: false };
            if (id === DESIGN_ACTION_IDS.proposalsDecide) return { proposalRef: messageRef,
                docEditProposalDispositionV1: { state: 'accepted', decidedBy: { accountId: 'designer', atMs: 1 }, acceptedRevision: saved } };
            return new Promise(() => {});
        });
        let detach: (() => void) | undefined;
        onTestFinished(async () => { await act(async () => detach?.()); lifetime.abort(); host.remove(); vi.unstubAllGlobals(); });
        await act(async () => { detach = mountDesignEditor({ element: host, executeAction, signal: lifetime.signal,
            serverId: 'home', chrome: 'studio', opened: { artifactId: 'work', revision, title: 'Pricing', work }, canEdit: true,
            initialProposalRef: messageRef as never,
            reopen: async () => ({ artifactId: 'work', revision: saved, title: 'Pricing', work: accepted.work }),
            onStatus() {},
        }); });
        const button = (name: string) => [...host.querySelectorAll('button')]
            .find(item => (item.getAttribute('aria-label') ?? item.textContent)?.trim() === name);
        expect(button('Undo')?.disabled).toBe(true);
        await act(async () => button('Accept')!.click());
        expect(button('Undo')?.disabled).toBe(false);
        await act(async () => button('Undo')!.click());
        expect(executeAction).toHaveBeenLastCalledWith(DESIGN_ACTION_IDS.edit,
            expect.objectContaining({ frameId: frame.frameId, operations: accepted.inverse }), expect.anything());
    });

    it('lets a person with view access reply on a Work comment as themselves (signed-in link joiners)', async () => {
        vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
        const host = document.createElement('div');
        document.body.append(host);
        const lifetime = new AbortController();
        const work = createPricingWork();
        const frame = work.frames['pricing-page']!;
        const revision = { headerVersion: 1, bodyVersion: frame.frameRevision };
        const ref = { serverId: 'home', artifactId: 'work' };
        const discussionId = 'owner-thread';
        const firstMessage = {
            id: 'comment', seq: 1, discussionId, createdAt: 1, localId: null, authorAccountId: 'designer',
            accountActor: null, producerV1: null, mentionedAccountIds: [],
            messageRef: { kind: 'discussion', discussion: { serverId: 'home', discussionId }, messageId: 'comment' },
            content: { kind: 'canvas_node_comment', node: { v: 1, ref, baseRevision: revision, frameId: frame.frameId,
                frameRevision: frame.frameRevision, nodeId: layerIdByName(work, frame.frameId, 'Start a Team') },
                content: { v: 1, parts: [{ t: 'text', text: 'Is the contrast enough?' }] } },
        };
        const executeAction = vi.fn(async (id: string) => {
            if (id === 'discussion.list') return { ...emptyDiscussions, discussions: [{
                firstMessage, id: discussionId, ownerAccountId: 'designer', encryptionMode: 'plain', title: 'Design comments',
                anchor: { kind: 'canvas', canvas: { ref, revision } }, access: 'view', keyReadiness: true, dataEncryptionKey: null,
                creationLocalId: null, messageSeq: 1, lastReadSeq: null, unreadCount: 0, unreadMentionCount: 0,
                recentAuthorAccountIds: [], archivedAt: null, capabilities: { postMessages: true, rename: false, archive: false,
                    restore: false, askAgent: false, sendToSession: false, manageAccess: false, leave: true },
                latestMessage: { id: 'comment', seq: 1, localId: null, authorAccountId: 'designer', accountActor: null, producerV1: null, createdAt: 1 },
            }] };
            if (id === 'discussion.read') return { v: 1, serverId: 'home', discussionId, messages: [firstMessage],
                hasMoreOlder: false, messageSeq: 1, incomplete: false };
            if (id === 'discussion.reply') return { v: 1, serverId: 'home', messageSeq: 2, message: { ...firstMessage, id: 'viewer-reply', seq: 2,
                authorAccountId: 'viewer', content: { v: 1, parts: [{ t: 'text', text: 'Reads fine to me.' }] },
                messageRef: { ...firstMessage.messageRef, messageId: 'viewer-reply' } } };
            throw new Error(id);
        });
        let detach: (() => void) | undefined;
        onTestFinished(async () => { await act(async () => detach?.()); lifetime.abort(); host.remove(); vi.unstubAllGlobals(); });
        const mutateDiscussionReaction = vi.fn(async () => ({ ok: true as const, reactions: [] }));
        // A signed-in link joiner holds a view grant: the Work opens without edit tools, and comments stay open.
        await act(async () => { detach = mountDesignEditor({ element: host, executeAction, signal: lifetime.signal,
            serverId: 'home', chrome: 'studio', opened: { artifactId: 'work', revision, title: 'Pricing', work, canEdit: false }, canEdit: false,
            readOnly: true, selfAccountId: 'joiner', expressionHost: { mutateDiscussionReaction },
            onStatus() {},
        }); });
        const pin = host.querySelector<HTMLButtonElement>('.dce-pin');
        expect(pin, host.dataset.status).not.toBeNull();
        await act(async () => pin!.click());
        const composer = host.querySelector<HTMLTextAreaElement>('.dce-thread textarea');
        expect(composer).not.toBeNull();
        await act(async () => {
            Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')!.set!.call(composer, 'Reads fine to me.');
            composer!.dispatchEvent(new Event('input', { bubbles: true }));
        });
        await act(async () => host.querySelector<HTMLButtonElement>('.dce-thread [aria-label="Send"]')!.click());
        expect(executeAction).toHaveBeenCalledWith('discussion.reply',
            expect.objectContaining({ discussionId, replyTarget: { kind: 'message', messageId: firstMessage.id } }), expect.anything());
        expect(host.querySelector('.dce-thread')?.textContent).toContain('Reads fine to me.');
        await act(async () => host.querySelector<HTMLButtonElement>('.dce-thread [aria-label="Add reaction"]')!.click());
        await act(async () => document.querySelector<HTMLButtonElement>('.dce-react [aria-label="👍"]')!.click());
        expect(mutateDiscussionReaction).toHaveBeenCalledWith({ discussionId, messageId: firstMessage.id,
            change: { operation: 'add', reaction: { kind: 'unicode', emoji: '👍' } } }, expect.anything());
    });

    it('offers quick reactions and the full picker on a Design comment, and names who reacted', async () => {
        vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
        const host = document.createElement('div');
        document.body.append(host);
        const lifetime = new AbortController();
        const work = createPricingWork();
        const frame = work.frames['pricing-page']!;
        const revision = { headerVersion: 1, bodyVersion: frame.frameRevision };
        const ref = { serverId: 'home', artifactId: 'work' };
        const discussionId = 'design-thread';
        const message = {
            id: 'comment', seq: 1, discussionId, createdAt: 1, localId: null, authorAccountId: 'designer', accountActor: null,
            producerV1: null, mentionedAccountIds: [],
            messageRef: { kind: 'discussion', discussion: { serverId: 'home', discussionId }, messageId: 'comment' },
            content: { kind: 'canvas_node_comment', node: { v: 1, ref, baseRevision: revision, frameId: frame.frameId,
                frameRevision: frame.frameRevision, nodeId: layerIdByName(work, frame.frameId, 'Start a Team') },
                content: { v: 1, parts: [{ t: 'text', text: 'Raise contrast here.' }] } },
        };
        const reaction = { kind: 'unicode', emoji: '👍' } as const;
        const equalityToken = 'A'.repeat(43);
        const pickerReaction = { kind: 'unicode', emoji: '🔥' } as const;
        const pickExpression = vi.fn(async () => pickerReaction);
        type MutateReaction = NonNullable<import('@happier-dev/plugin-sdk/ui').PluginUiHostApi['mutateDiscussionReaction']>;
        let selfReactions: Extract<Awaited<ReturnType<MutateReaction>>, { ok: true }>['reactions'] = [];
        const mutateDiscussionReaction = vi.fn<MutateReaction>(async ({ change }) => {
            if (change.operation === 'add') {
                const token = selfReactions.length === 0 ? equalityToken : 'C'.repeat(43);
                selfReactions = [...selfReactions, { reaction: change.reaction, equalityToken: token, actorId: 'designer' }];
            } else if (change.operation === 'remove') {
                selfReactions = selfReactions.filter(entry => entry.equalityToken !== change.equalityToken);
            } else {
                throw new Error('Unexpected discussion reaction replacement in the toggle fixture');
            }
            return { ok: true, reactions: selfReactions };
        });
        const packReaction = { kind: 'pack_asset', packId: 'emoji', assetId: 'celebrate', version: 'rev-1', label: 'celebrate' } as const;
        const resolvePackAsset = vi.fn(async () => ({ mediaType: 'image/png', dataUrl: 'data:image/png;base64,AA==' }));
        let pushChange: ((sequences: readonly number[]) => void) | undefined;
        const executeAction = vi.fn(async (id: string, input: unknown) => {
            if (id === 'discussion.list') return {
                v: 1, serverId: 'home', nextCursor: null, incomplete: false, discussions: [{
                    firstMessage: message, id: discussionId, ownerAccountId: 'designer', encryptionMode: 'plain', title: 'Design comments',
                    anchor: { kind: 'canvas', canvas: { ref, revision } }, access: 'owner', keyReadiness: true, dataEncryptionKey: null,
                    creationLocalId: null, messageSeq: 1, lastReadSeq: null, unreadCount: 0, unreadMentionCount: 0,
                    recentAuthorAccountIds: [], archivedAt: null, capabilities: { postMessages: true, rename: true, archive: true,
                        restore: true, askAgent: true, sendToSession: true, manageAccess: true, leave: false },
                    latestMessage: { id: 'comment', seq: 1, localId: null, authorAccountId: 'designer', accountActor: null, producerV1: null, createdAt: 1 },
                }],
            };
            if (id === 'discussion.read') return {
                v: 1, serverId: 'home', discussionId, messages: [(input as { throughSeq?: number }).throughSeq === 1
                    ? { ...message, reactions: [{ actorId: 'reviewer', equalityToken, reaction },
                        { actorId: 'reviewer', equalityToken: 'B'.repeat(42) + 'A', reaction: packReaction }] } : message],
                hasMoreOlder: false, messageSeq: 1, incomplete: false,
            };
            if (id === 'discussion.participants.list') return {
                discussionId, ownerAccountId: 'designer', access: 'owner', grants: [], participants: [],
                accountActors: [{ v: 1, accountId: 'reviewer', accessibility: 'current',
                    profile: { name: 'Mika Tanaka', firstName: null, lastName: null, username: 'mika', avatarUrl: null } }],
            };
            throw new Error(id);
        });
        let detach: (() => void) | undefined;
        onTestFinished(async () => {
            await act(async () => detach?.());
            lifetime.abort();
            host.remove();
            vi.unstubAllGlobals();
        });
        await act(async () => { detach = mountDesignEditor({
            element: host, executeAction, signal: lifetime.signal, serverId: 'home', chrome: 'studio', selfAccountId: 'designer',
            opened: { artifactId: 'work', revision, title: 'Pricing', work }, canEdit: true,
            expressionHost: { openExpressionPicker: pickExpression, resolvePackAsset, mutateDiscussionReaction },
            watchDiscussion: async (id, listener) => {
                expect(id).toBe(discussionId);
                pushChange = listener;
                return { dispose() {} };
            },
            onStatus: message => { host.dataset.status = message; },
        }); });
        await act(async () => host.querySelector<HTMLButtonElement>('.dce-pin')!.click());
        expect(host.querySelector('.dce-thread')?.textContent).toContain('Raise contrast here.');
        const add = host.querySelector<HTMLButtonElement>('[aria-label="Add reaction"]');
        expect(add).not.toBeNull();
        await act(async () => add!.click());
        const quick = () => [...host.querySelectorAll<HTMLButtonElement>('[aria-label="Quick reactions"] button')];
        expect(quick().map(button => button.getAttribute('aria-label'))).toEqual(['👍', '❤️', '😂', '🎉', '👀', '🚀', 'More reactions']);
        await act(async () => quick()[0]!.click());
        expect(mutateDiscussionReaction).toHaveBeenLastCalledWith({
            discussionId, messageId: 'comment', change: { operation: 'add', reaction },
        }, expect.anything());
        expect(pickExpression).not.toHaveBeenCalled();
        expect(quick()).toEqual([]);
        await act(async () => host.querySelector<HTMLButtonElement>('[aria-label="Add reaction"]')!.click());
        await act(async () => quick().at(-1)!.click());
        expect(pickExpression).toHaveBeenCalledWith(expect.any(AbortSignal), 'react');
        expect(mutateDiscussionReaction).toHaveBeenLastCalledWith({
            discussionId, messageId: 'comment', change: { operation: 'add', reaction: pickerReaction },
        }, expect.anything());
        const remove = host.querySelector<HTMLButtonElement>('[aria-label="Remove reaction 👍, 1"]');
        expect(remove?.textContent).toBe('👍');
        expect(remove?.title).toBe('You');
        await act(async () => remove!.click());
        expect(mutateDiscussionReaction).toHaveBeenLastCalledWith({
            discussionId, messageId: 'comment', change: { operation: 'remove', equalityToken },
        }, expect.anything());
        expect(host.querySelector('[aria-label="Remove reaction 👍, 1"]')).toBeNull();
        expect(host.querySelector('[aria-label="Remove reaction 🔥, 1"]')).not.toBeNull();
        expect(executeAction.mock.calls.filter(([id]) => id === 'discussion.read')).toHaveLength(1);
        await act(async () => pushChange?.([1]));
        expect(executeAction).toHaveBeenCalledWith('discussion.read', { discussionId, afterSeq: 0, throughSeq: 1 }, expect.anything());
        expect(host.querySelector('[aria-label="Add reaction 👍, 1"]')?.textContent).toBe('👍');
        expect(host.querySelector<HTMLButtonElement>('[aria-label="Add reaction 👍, 1"]')?.title).toBe('Mika Tanaka');
        await act(async () => host.querySelector<HTMLButtonElement>('[aria-label="Add reaction"]')!.click());
        expect(host.querySelector('[aria-label="Who reacted"] li')?.textContent).toBe('👍Mika Tanaka');
        expect(resolvePackAsset).toHaveBeenCalledWith(packReaction);
        expect(host.querySelector('[aria-label="Add reaction :celebrate:, 1"] img')?.getAttribute('alt')).toBe(':celebrate:');
    });

    it('reads guest comments on the Work’s preview link when Comments opens, replies as the owner and moderates through the link Actions', async () => {
        vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
        const host = document.createElement('div');
        document.body.append(host);
        const lifetime = new AbortController();
        const work = createPricingWork();
        const cta = layerIdByName(work, 'pricing-page', 'Start a Team');
        const share = { id: 'share-1', subject: { kind: 'artifact', id: 'preview-1' }, expiresAt: null, maxUses: null, useCount: 3,
            isConsentRequired: false, networkOff: false, createdAt: 1, updatedAt: 1, keyDerivation: 'fragment_v1', commentMode: 'open' };
        const approval = { kind: 'unicode', emoji: '👍' } as const;
        const guest = { id: 'c1', createdAt: 1, hidden: false, author: 'guest', email: 'jules@example.test', content: { v: 1,
            parts: [{ t: 'text', text: 'Show the yearly price?' }], publicReview: { name: 'Jules Roche', pin: { frameId: 'pricing-page', nodeId: cta, x: 0.5, y: 0.5 } } },
            reactions: [
                { actorId: 'guest:jules', equalityToken: 'A'.repeat(43), reaction: approval, mine: false },
                { actorId: 'mika', equalityToken: 'B'.repeat(42) + 'A', reaction: approval, mine: true },
            ] };
        const otherGuest = { ...guest, id: 'c2', createdAt: 2, content: { ...guest.content,
            publicReview: { ...guest.content.publicReview, name: 'Another guest' } } };
        let comments: unknown[] = [guest, otherGuest];
        const sticker = { kind: 'pack_asset' as const, packId: 'party', assetId: 'ship', version: '1', label: 'Ship it' };
        const refused = new PluginError({ code: 'plugin_operation_aborted', message: 'Not posted.' });
        let replyOutcome: 'refused' | 'approval' | 'lost' | 'posted' = 'refused';
        let acknowledgeReply: (() => void) | undefined;
        const presentFailure = vi.fn(async () => 'Please try posting again.');
        const openSideChat = vi.fn(async () => { throw refused; });
        let pushReviewChange: ((messageSeqs?: readonly number[]) => void) | undefined;
        const mutateDiscussionReaction = vi.fn(async () => ({ ok: true as const, reactions: [] }));
        const executeAction = vi.fn(async (id: string, input: unknown) => {
            if (id === 'discussion.list') return emptyDiscussions;
            if (id === DESIGN_ACTION_IDS.previewList) return { previews: [{ artifactId: 'preview-1', frozenAt: 2 }, { artifactId: 'older-preview', frozenAt: 1 }] };
            if (id === 'artifact.public_link.list') return {
                publicShares: (input as { artifactId: string }).artifactId === 'preview-1' ? [share] : [],
                unsplashPhotoDelivery: 'embedded',
            };
            if (id === 'artifact.public_link.comments.list') return { discussionId: 'review', nextBeforeSeq: null,
                comments: (input as { messageSeq?: number }).messageSeq === 1
                    ? [{ ...guest, reactions: guest.reactions.slice(0, 1) }]
                    : comments };
            if (id === 'account.profile.get') return { id: 'self', name: 'Mika Tanaka' };
            if (id === 'artifact.public_link.comments.reply') {
                if (replyOutcome === 'refused') throw refused;
                if (replyOutcome === 'approval') return { kind: 'approval_request_created', artifactId: 'pending-reply', actionId: id };
                if (replyOutcome === 'lost') {
                    comments = [guest, { id: 'r1', replyTo: 'c1', createdAt: 2, hidden: false, author: 'owner',
                        content: { v: 1, parts: [{ t: 'text', text: 'Adding a toggle.' }], publicReview: { name: 'Mika Tanaka' } } }];
                    throw new PluginError({ code: 'network_error', message: 'The posted reply response was lost.' });
                }
                await new Promise<void>(resolve => { acknowledgeReply = resolve; });
                comments = [guest, { id: 'r1', replyTo: 'c1', createdAt: 2, hidden: false, author: 'owner',
                    content: { v: 1, parts: [{ t: 'text', text: 'Adding a toggle.' }], publicReview: { name: 'Mika Tanaka' } } }];
                return { comment: { id: 'r1' } };
            }
            if (id === 'artifact.public_link.comments.set_hidden') {
                comments = comments.map(comment => ({ ...(comment as object), hidden: (input as { hidden: boolean }).hidden }));
                return { success: true };
            }
            if (id === 'artifact.public_link.comments.delete') return {
                kind: 'approval_request_created', artifactId: 'delete-guest-review', actionId: id,
            };
            throw new Error(id);
        });
        let detach: (() => void) | undefined;
        onTestFinished(async () => {
            await act(async () => detach?.());
            lifetime.abort();
            host.remove();
            vi.unstubAllGlobals();
        });
        await act(async () => { detach = mountDesignEditor({
            element: host, executeAction, signal: lifetime.signal, serverId: 'home', chrome: 'studio',
            opened: { artifactId: 'work', revision: { headerVersion: 1, bodyVersion: 1 }, title: 'Pricing', work }, canEdit: true,
            selfAccountId: 'mika', expressionHost: { mutateDiscussionReaction, openExpressionPicker: async () => sticker },
            presentFailure, hostApi: { openSideChat, publishCurrentUiContext() {} },
            watchDiscussion: async (discussionId, listener) => {
                expect(discussionId).toBe('review');
                pushReviewChange = listener;
                return { dispose() {} };
            },
            onStatus: message => { host.dataset.status = message; },
        }); });
        // Mounting reads only the Work's Discussions; the link review is read when the person opens Comments.
        expect(executeAction.mock.calls.map(([id]) => id)).toEqual(['discussion.list']);
        await act(async () => [...host.querySelectorAll('button')].find(button => (button.getAttribute('aria-label') ?? button.textContent)?.includes('Comments'))!.click());
        expect(host.dataset.status ?? '').toBe('');
        expect(executeAction).toHaveBeenCalledWith(DESIGN_ACTION_IDS.previewList, { ref: { serverId: 'home', artifactId: 'work' } }, expect.anything());
        expect(executeAction).toHaveBeenCalledWith('artifact.public_link.comments.list', { artifactId: 'preview-1', shareId: 'share-1' }, expect.anything());
        // Every preview of the Work is read, so a rotated link's comments still reach the list as the earlier version's.
        expect(executeAction.mock.calls.filter(([id]) => id === 'artifact.public_link.list')).toEqual([
            ['artifact.public_link.list', { artifactId: 'preview-1' }, expect.anything()],
            ['artifact.public_link.list', { artifactId: 'older-preview' }, expect.anything()],
        ]);
        expect(host.querySelector('.dce-cms')?.textContent).toContain('Guest (unverified)');
        // Guests' comments follow the order of everybody's: the newest thread first.
        expect([...host.querySelectorAll('.dce-cms .dce-cm b')].map(name => name.textContent)).toEqual(['Another guest', 'Jules Roche']);
        expect(host.querySelector('.dce-railhead [role=tab][aria-selected=true]')?.textContent).toBe('Comments 2');
        const chosenState = () => [...host.querySelectorAll('.dce-cms [aria-label="Discussion state"] button.on')].map(button => button.textContent);
        expect(chosenState()).toEqual(['Open']);
        const pin = [...host.querySelectorAll<HTMLButtonElement>('.dce-pin')].find(button => button.getAttribute('aria-label')?.includes('Jules Roche'));
        expect(pin).toBeDefined();
        await act(async () => pin!.click());
        expect(host.querySelector('.dce-thread')?.textContent).toContain('jules@example.test');
        await chooseAudience(host, 'comment');
        const firstComposer = host.querySelector<HTMLTextAreaElement>('.dce-thread textarea')!;
        await act(async () => {
            Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')!.set!.call(firstComposer, 'Only for Jules.');
            firstComposer.dispatchEvent(new Event('input', { bubbles: true }));
        });
        await act(async () => host.querySelector<HTMLButtonElement>('.dce-thread [aria-label="Add expression"]')!.click());
        const otherPin = [...host.querySelectorAll<HTMLButtonElement>('.dce-pin')].find(button => button.getAttribute('aria-label')?.includes('Another guest'))!;
        await act(async () => otherPin.click());
        expect(host.querySelector<HTMLTextAreaElement>('.dce-thread textarea')!.value).toBe('');
        expect(host.querySelector('[aria-label="Attached expressions"]')).toBeNull();
        await act(async () => pin!.click());
        const reactionGroups = host.querySelectorAll('.dce-thread [aria-label="Reactions"] [role="listitem"][aria-label]');
        expect(reactionGroups).toHaveLength(1);
        expect(reactionGroups[0]?.getAttribute('aria-label')).toBe('👍, 2 reactions, including yours');
        const removeGuestCommentReaction = host.querySelector<HTMLButtonElement>('.dce-thread [aria-label="Remove reaction 👍, 2"]');
        expect(removeGuestCommentReaction).toBeInstanceOf(HTMLButtonElement);
        expect(removeGuestCommentReaction?.getAttribute('aria-pressed')).toBe('true');
        await act(async () => removeGuestCommentReaction?.click());
        expect(mutateDiscussionReaction).toHaveBeenCalledWith({ discussionId: 'review', messageId: 'c1', change: {
            operation: 'remove', equalityToken: 'B'.repeat(42) + 'A',
        } }, expect.anything());
        expect(host.querySelector('.dce-thread [aria-label="Add reaction 👍, 1"]')).not.toBeNull();
        await act(async () => pushReviewChange?.([1]));
        expect(executeAction).toHaveBeenLastCalledWith('artifact.public_link.comments.list', {
            artifactId: 'preview-1', shareId: 'share-1', messageSeq: 1,
        }, expect.anything());
        expect(host.querySelector('.dce-thread [aria-label="Add reaction 👍, 1"]')).not.toBeNull();
        await chooseAudience(host, 'comment');
        const composer = host.querySelector<HTMLTextAreaElement>('.dce-thread textarea')!;
        await act(async () => {
            Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')!.set!.call(composer, 'Adding a toggle.');
            composer.dispatchEvent(new Event('input', { bubbles: true }));
        });
        await act(async () => host.querySelector<HTMLButtonElement>('.dce-thread [aria-label="Add expression"]')!.click());
        const assertDraft = () => {
            expect(composer.value).toBe('Adding a toggle.');
            expect(host.querySelector('[aria-label="Attached expressions"]')?.textContent).toContain('Ship it');
        };
        await act(async () => host.querySelector<HTMLButtonElement>('.dce-thread [aria-label="Send"]')!.click());
        assertDraft();
        expect(presentFailure).toHaveBeenLastCalledWith(refused, lifetime.signal);
        expect(host.dataset.status).toBe('Please try posting again.');
        const firstReply = executeAction.mock.calls.filter(([id]) => id === 'artifact.public_link.comments.reply')[0]![1];
        replyOutcome = 'approval';
        await act(async () => host.querySelector<HTMLButtonElement>('.dce-thread [aria-label="Send"]')!.click());
        assertDraft();
        expect(executeAction.mock.calls.filter(([id]) => id === 'artifact.public_link.comments.reply')[1]![1]).toEqual(firstReply);
        await chooseAudience(host, 'agent');
        await act(async () => host.querySelector<HTMLButtonElement>('.dce-thread [aria-label="Send"]')!.click());
        await chooseAudience(host, 'comment');
        assertDraft();
        expect(openSideChat).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ kind: 'seed', seed: expect.objectContaining({
            prompt: 'Adding a toggle.', currentUiContext: expect.objectContaining({ detail: expect.objectContaining({
                untrustedLinkReview: expect.objectContaining({ artifactId: 'preview-1', shareId: 'share-1', commentId: 'c1' }),
            }) }),
        }) }));
        expect(executeAction.mock.calls.filter(([id]) => id === SESSION_INPUT_HANDOFF_ACTION_ID_V1)).toHaveLength(0);
        expect(presentFailure).toHaveBeenLastCalledWith(refused, lifetime.signal);
        replyOutcome = 'lost';
        await act(async () => host.querySelector<HTMLButtonElement>('.dce-thread [aria-label="Send"]')!.click());
        assertDraft();
        expect(executeAction.mock.calls.filter(([id]) => id === 'artifact.public_link.comments.reply')[2]![1]).toEqual(firstReply);
        await act(async () => host.querySelector<HTMLButtonElement>('.dce-thread [aria-label="Send"]')!.click());
        assertDraft();
        expect(executeAction.mock.calls.filter(([id]) => id === 'artifact.public_link.comments.reply')[3]![1]).toEqual(firstReply);
        await act(async () => {
            Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')!.set!.call(composer, 'Adding a toggle. ');
            composer.dispatchEvent(new Event('input', { bubbles: true }));
        });
        replyOutcome = 'posted';
        await act(async () => host.querySelector<HTMLButtonElement>('.dce-thread [aria-label="Send"]')!.click());
        const changedReply = executeAction.mock.calls.filter(([id]) => id === 'artifact.public_link.comments.reply')[4]![1];
        // Hosted Action operands are unknown at this transport boundary.
        const originalReply = firstReply as { comment: { localId: string } };
        expect(changedReply).not.toMatchObject({ comment: { localId: originalReply.comment.localId } });
        expect(composer.value).toBe('Adding a toggle. ');
        expect(host.querySelector('[aria-label="Attached expressions"]')?.textContent).toContain('Ship it');
        expect(composer.readOnly).toBe(true);
        const callsBeforeReplySettled = executeAction.mock.calls.length;
        await act(async () => acknowledgeReply!());
        expect(executeAction).toHaveBeenCalledWith('artifact.public_link.comments.reply', {
            artifactId: 'preview-1', shareId: 'share-1', comment: { localId: expect.any(String), replyTo: 'c1',
                content: { t: 'plain', v: { v: 1, parts: [{ t: 'text', text: 'Adding a toggle. ' }, expect.objectContaining({ t: 'expression', attachment: expect.objectContaining({ value: sticker }) })], publicReview: { name: 'Mika Tanaka' } } } },
        }, expect.anything());
        expect(composer.value).toBe('');
        expect(host.querySelector('[aria-label="Attached expressions"]')).toBeNull();
        expect(executeAction.mock.calls.some(([id]) => id === DESIGN_ACTION_IDS.commentsReply)).toBe(false);
        expect(host.querySelector('.dce-thread')?.textContent).toContain('Adding a toggle.');
        expect(executeAction.mock.calls.slice(callsBeforeReplySettled).map(([id]) => id)).toEqual([
            'artifact.public_link.comments.list',
        ]);
        const callsBeforeModeration = executeAction.mock.calls.length;
        await act(async () => host.querySelector<HTMLButtonElement>('.dce-thread [aria-label="Hide from guests"]')!.click());
        expect(executeAction).toHaveBeenCalledWith('artifact.public_link.comments.set_hidden',
            { artifactId: 'preview-1', shareId: 'share-1', commentId: 'c1', hidden: true }, expect.anything());
        expect(host.querySelector('.dce-thread')?.textContent).toContain('Hidden from guests');
        expect(executeAction.mock.calls.slice(callsBeforeModeration).map(([id]) => id)).toEqual([
            'artifact.public_link.comments.set_hidden', 'artifact.public_link.comments.list',
        ]);
        await act(async () => host.querySelector<HTMLButtonElement>('.dce-thread [aria-label="Delete comment"]')!.click());
        expect(host.querySelector('.dce-thread')?.textContent).toContain('Show the yearly price?');
        const callsBeforeApproval = executeAction.mock.calls.length;
        await act(async () => {
            comments = comments.filter(comment => comment !== guest && (comment as { id: string }).id !== guest.id);
            pushReviewChange?.();
        });
        expect(host.querySelector('.dce-thread')?.textContent ?? '').not.toContain('Show the yearly price?');
        expect(executeAction.mock.calls.slice(callsBeforeApproval)).toEqual([
            ['artifact.public_link.comments.list', { artifactId: 'preview-1', shareId: 'share-1' }, expect.anything()],
        ]);
    });

    it('shows Home and Cloud guest reviews and addresses replies and moderation to the same Cloud publication', async () => {
        vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
        const host = document.createElement('div');
        document.body.append(host);
        const lifetime = new AbortController();
        const work = createPricingWork();
        const cloudDestination = { endpoint: 'https://cloud.example.test', serverIdentityId: 'srv_4luMRDbZRe1sLam081BDhxUa5LuzbXf3', accountId: 'cloud-account' };
        const cloudPreview = { artifactId: 'cloud-preview', cloudDestination };
        const cloudComment = { artifactId: cloudPreview.artifactId, shareId: 'cloud-link', cloudDestination };
        const scopeChanged = new PluginError({ code: 'action_account_scope_changed' });
        const signInNotice = 'Sign in to the linked Happier Cloud Account.';
        const presentFailure = vi.fn(async () => signInNotice);
        const watchedDiscussionIds: string[] = [];
        let cloudSignedIn = false;
        let hidden = false;
        let reply: string | undefined;
        const notices: string[] = [];
        const executeAction = vi.fn(async (id: string, value: JsonValue) => {
            if (id === 'discussion.list') return emptyDiscussions;
            if (id === DESIGN_ACTION_IDS.previewList) return { previews: [{ artifactId: 'home-preview', frozenAt: 1 }], cloudPreviews: [cloudPreview] };
            if (id === 'account.profile.get') return { id: 'mika', name: 'Mika' };
            const cloud = (value as { cloudDestination?: unknown }).cloudDestination !== undefined;
            const artifactId = (value as { artifactId: string }).artifactId;
            const content = (name: string, text: string) => ({ v: 1, parts: [{ t: 'text', text }], publicReview: { name } });
            if (id === 'artifact.public_link.list') {
                if (artifactId === cloudPreview.artifactId) {
                    expect(value).toEqual({ artifactId: cloudPreview.artifactId, cloudDestination });
                    if (!cloudSignedIn) throw scopeChanged;
                }
                return { publicShares: [{ id: cloud ? 'cloud-link' : 'home-link', subject: { kind: 'artifact', id: artifactId },
                    expiresAt: null, maxUses: null, useCount: 1, commentMode: 'open', isConsentRequired: false, networkOff: false,
                    createdAt: 1, updatedAt: 1, keyDerivation: 'fragment_v1' }] };
            }
            if (id === 'artifact.public_link.comments.list') {
                if (cloud) expect(value).toEqual(cloudComment);
                return { discussionId: cloud ? 'cloud-discussion' : 'home-discussion', nextBeforeSeq: null, comments: [
                    { id: 'guest-comment', createdAt: 1, hidden: cloud && hidden, author: 'guest',
                        content: content(cloud ? 'Cloud guest' : 'Home guest', cloud ? 'Review the Cloud preview.' : 'Review the Home preview.') },
                    ...(cloud && reply ? [{ id: 'reply', replyTo: 'guest-comment', createdAt: 2, hidden: false, author: 'owner', content: content('Mika', reply) }] : []),
                ] };
            }
            if (id === 'artifact.public_link.comments.reply') {
                expect(value).toMatchObject({ ...cloudComment, comment: { replyTo: 'guest-comment' } });
                reply = 'Cloud review reply.';
                return { comment: { id: 'reply' } };
            }
            if (id === 'artifact.public_link.comments.set_hidden') {
                expect(value).toEqual({ ...cloudComment, commentId: 'guest-comment', hidden: true });
                hidden = true;
                return { success: true };
            }
            throw new Error(id);
        });
        let detach: (() => void) | undefined;
        onTestFinished(async () => {
            await act(async () => detach?.());
            lifetime.abort();
            host.remove();
            vi.unstubAllGlobals();
        });
        await act(async () => { detach = mountDesignEditor({ element: host, executeAction, signal: lifetime.signal, serverId: 'home', chrome: 'studio',
            opened: { artifactId: 'work', revision: { headerVersion: 1, bodyVersion: 1 }, title: 'Pricing', work }, canEdit: true,
            onStatus: message => notices.push(message), presentFailure,
            watchDiscussion: async discussionId => {
                watchedDiscussionIds.push(discussionId);
                return { dispose() {} };
            },
        }); });
        expect(executeAction.mock.calls.map(([id]) => id)).toEqual(['discussion.list']);
        const open = async (label: string) => act(async () => [...host.querySelectorAll<HTMLButtonElement>('[role="tab"]')]
            .find(button => button.textContent?.includes(label))!.click());
        await open('Comments');
        expect(host.querySelector('.dce-cms')?.textContent).toContain('Review the Home preview.');
        expect(presentFailure).toHaveBeenCalledWith(scopeChanged, expect.any(AbortSignal));
        expect(notices).toContain(signInNotice);
        await open('Layers');
        cloudSignedIn = true;
        await open('Comments');
        const cloudRow = [...host.querySelectorAll<HTMLButtonElement>('.dce-cms [role="listitem"]')]
            .find(row => row.textContent?.includes('Review the Cloud preview.'));
        expect(cloudRow).toBeDefined();
        expect(watchedDiscussionIds).toEqual(['home-discussion']);
        await act(async () => cloudRow!.click());
        const input = host.querySelector<HTMLTextAreaElement>('.dce-thread textarea')!;
        await act(async () => {
            Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')!.set!.call(input, 'Cloud review reply.');
            input.dispatchEvent(new Event('input', { bubbles: true }));
        });
        await act(async () => host.querySelector<HTMLButtonElement>('.dce-thread [aria-label="Send"]')!.click());
        expect(host.querySelector('.dce-thread')?.textContent).toContain('Cloud review reply.');
        await act(async () => host.querySelector<HTMLButtonElement>('.dce-thread [aria-label="Hide from guests"]')!.click());
        expect(host.querySelector('.dce-thread')?.textContent).toContain('Hidden from guests');
    });

    it('a fresh Work gets its first page and frame, then a viewport, through the scene Actions', async () => {
        vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
        const host = document.createElement('div');
        document.body.append(host);
        const lifetime = new AbortController();
        const pricing = createPricingWork();
        const fresh = { ...pricing, roots: [], nodes: {}, frames: {} };
        let head = { revision: { headerVersion: 1, bodyVersion: 1 }, work: fresh as typeof pricing };
        const calls: Array<[string, Record<string, unknown>]> = [];
        const executeAction = vi.fn(async (id: string, input: Record<string, unknown>) => {
            if (id === 'discussion.list') return emptyDiscussions;
            if (id === DESIGN_ACTION_IDS.read) return { artifactId: 'work', revision: head.revision, work: head.work };
            calls.push([id, input]);
            const bodyVersion = head.revision.bodyVersion + 1;
            if (id === DESIGN_ACTION_IDS.pages) head = { revision: { headerVersion: 1, bodyVersion },
                work: { ...head.work, roots: input.roots as string[], nodes: input.nodes as typeof pricing.nodes } };
            if (id === DESIGN_ACTION_IDS.frame) {
                const frame = input.frame as typeof pricing.frames[string];
                const parent = head.work.nodes[input.parentId as string]!;
                head = { revision: { headerVersion: 1, bodyVersion }, work: { ...head.work,
                    nodes: { ...head.work.nodes, [input.parentId as string]: { ...parent, children: [...parent.children, frame.frameId] },
                        [frame.frameId]: { kind: 'frame', title: input.title as string, children: [] } },
                    frames: { ...head.work.frames, [frame.frameId]: { ...frame, frameRevision: bodyVersion } } } };
            }
            if (id === DESIGN_ACTION_IDS.viewports) head = { revision: { headerVersion: 1, bodyVersion },
                work: { ...head.work, viewports: input.viewports as typeof pricing.viewports } };
            return { revision: head.revision };
        });
        let detach: (() => void) | undefined;
        onTestFinished(async () => {
            await act(async () => detach?.());
            lifetime.abort();
            host.remove();
            vi.unstubAllGlobals();
        });
        await act(async () => { detach = mountDesignEditor({
            element: host, executeAction: executeAction as never, signal: lifetime.signal, serverId: 'home', chrome: 'studio',
            opened: { artifactId: 'work', revision: head.revision, title: 'Untitled', work: fresh as typeof pricing }, canEdit: true,
            onStatus: message => { host.dataset.status = message; },
        }); });
        await act(async () => host.querySelector<HTMLButtonElement>('.dce-canvas-empty button')!.click());
        await act(async () => { await new Promise(resolve => setTimeout(resolve, 0)); });
        expect(calls.map(([id]) => id), host.dataset.status).toEqual([DESIGN_ACTION_IDS.pages, DESIGN_ACTION_IDS.frame]);
        const page = (calls[0]![1].roots as string[])[0]!;
        expect(calls[0]![1]).toMatchObject({ ref: { serverId: 'home', artifactId: 'work' }, expectedRevision: { bodyVersion: 1 } });
        expect(calls[1]![1]).toMatchObject({ parentId: page, expectedRevision: { bodyVersion: 2 }, title: 'Frame 1' });
        expect(host.querySelectorAll('[data-dce-placement]').length).toBeGreaterThan(0);
        await act(async () => host.querySelector<HTMLButtonElement>('.dce-addvp')!.click());
        await act(async () => { await new Promise(resolve => setTimeout(resolve, 0)); });
        expect(calls.at(-1)![0]).toBe(DESIGN_ACTION_IDS.viewports);
        expect((calls.at(-1)![1].viewports as Array<{ width: number }>).map(viewport => viewport.width)).toEqual([1440, 390, 768]);
    });

    it('uses opened image and font bytes for mounted styles and parameter binding checks, and refuses an incomplete Work', async () => {
        vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
        vi.stubGlobal('CSS', { supports: () => true });
        const userAgent = vi.spyOn(window.navigator, 'userAgent', 'get').mockReturnValue('AppleWebKit/617.1');
        const faces = Object.assign(new Set<{ family: string; status: string }>(), { status: 'loaded' });
        Object.defineProperty(document, 'fonts', { configurable: true, value: faces });
        vi.stubGlobal('FontFace', class {
            readonly status = 'loaded';
            constructor(readonly family: string) {}
            async load() { return this; }
        });
        const createUrl = vi.fn(() => 'blob:https://design.test/retained-image');
        const revokeUrl = vi.fn();
        vi.stubGlobal('URL', Object.assign(class extends URL {}, { createObjectURL: createUrl, revokeObjectURL: revokeUrl }));
        Object.defineProperty(HTMLImageElement.prototype, 'decode', { configurable: true, value: async () => {} });
        const host = document.createElement('div');
        document.body.append(host);
        const lifetime = new AbortController();
        let detach: (() => void) | undefined;
        const computed = window.getComputedStyle;
        let observed: { source: string | null; fonts: string[] } | undefined;
        const loadedSheets = vi.spyOn(HTMLLinkElement.prototype, 'sheet', 'get').mockReturnValue({} as CSSStyleSheet);
        const inspector = vi.spyOn(window, 'getComputedStyle').mockImplementation(element => {
            if (element.localName === 'img' && !host.contains((element.getRootNode() as ShadowRoot).host)) {
                observed = { source: element.getAttribute('src'), fonts: [...faces].map(face => face.family) };
            }
            return computed(element);
        });
        onTestFinished(async () => {
            await act(async () => detach?.());
            lifetime.abort();
            host.remove();
            Reflect.deleteProperty(document, 'fonts');
            Reflect.deleteProperty(HTMLImageElement.prototype, 'decode');
            userAgent.mockRestore();
            inspector.mockRestore();
            loadedSheets.mockRestore();
            vi.unstubAllGlobals();
        });
        let deliver: ((message: unknown) => void) | undefined;
        const messages: HostedMountedRenderGuestMessageV1[] = [];
        let reply = Promise.withResolvers<HostedMountedRenderGuestMessageV1>();
        let hostBridge: ReturnType<typeof createHostedMountedRenderBridge> | undefined;
        const transport: MountedRenderGuestTransport = {
            send(message) {
                messages.push(message);
                if (message.kind === 'result') reply.resolve(message);
                hostBridge?.handle(message);
            },
            subscribe(listener) { deliver = listener; return () => { deliver = undefined; }; },
        };
        const mountedRender = connectMountedDesignRender({ context: { [PLUGIN_UI_MOUNTED_RENDER_TRANSPORT_KEY]: transport },
            document, requesterAccountId: 'designer', signal: lifetime.signal });
        const image = createDesignPackageAssetV1('image/png', Uint8Array.of(1));
        const font = createDesignPackageAssetV1('font/woff2', Uint8Array.of(119, 79, 70, 50));
        const work = createPricingWork();
        work.assets = [image.assetId, font.assetId];
        work.parameters = [{ key: 'headline', label: 'Headline', kind: 'text' }];
        const frame = work.frames['pricing-page']!;
        frame.layerTree = importDesignHtml('<img alt="Retained fixture" style="font-family: FixtureSerif" data-design-param="headline">');
        const nodeId = frame.layerTree.roots[0]!;
        const layer = frame.layerTree.nodes[nodeId];
        if (layer?.kind !== 'element') throw new Error('Expected the imported image layer');
        layer.assetId = image.assetId;
        const media = decodeDesignPackageV1(encodeDesignPackageV1({ snapshot: JSON.stringify(work), assets: [image, font],
            fontFaces: [{ assetId: font.assetId, family: 'FixtureSerif' }] }));
        const executeAction = vi.fn(async (id: string) => id === 'discussion.list' ? emptyDiscussions : undefined);
        async function mountAndObserve(openedMedia?: typeof media) {
            await act(async () => {
                detach?.();
                detach = mountDesignEditor({ element: host, executeAction, signal: lifetime.signal, serverId: 'home', chrome: 'studio',
                    opened: { artifactId: 'work', revision: { headerVersion: 1, bodyVersion: 2 }, title: 'Pricing', work,
                        ...(openedMedia ? { media: openedMedia } : {}) },
                    ...(mountedRender ? { mountedRender } : {}), canEdit: true, onStatus() {},
                });
            });
            const ready = messages.at(-1);
            if (ready?.kind !== 'ready') throw new Error('Editor did not publish its committed scene.');
            const target = ready.targets.find(value => value.frameId === frame.frameId && value.viewportId === 'mobile');
            reply = Promise.withResolvers();
            deliver?.({ kind: 'capture', requestId: 'styles', request: { v: 1, requesterAccountId: 'designer', target,
                operation: { kind: 'styles', nodeIds: [nodeId], properties: ['font-family'] } } });
            return reply.promise;
        }
        await expect(mountAndObserve(media)).resolves.toMatchObject({ kind: 'result', response: { status: 'rendered', observation: {
            kind: 'styles', observation: { nodes: [{ nodeId, properties: { 'font-family': 'FixtureSerif' } }] },
        } } });
        expect(observed).toMatchObject({ source: 'data:image/png;base64,AQ==', fonts: expect.arrayContaining(['FixtureSerif']) });
        expect(createUrl).not.toHaveBeenCalled();
        expect(faces.size).toBe(1);
        const ready = messages.find(message => message.kind === 'ready');
        const target = ready?.targets.find(value => value.frameId === frame.frameId && value.viewportId === 'mobile');
        if (!ready || !target) throw new Error('Editor did not publish its committed scene.');
        const handlers = new Map<string, Parameters<HostedMountedRenderScope['register']>[1]>();
        hostBridge = createHostedMountedRenderBridge({
            serverId: 'home',
            scope: {
                accountId: 'designer', machineId: 'machine', serverId: 'home',
                onRetire(cancel) {
                    lifetime.signal.addEventListener('abort', cancel, { once: true });
                    return { dispose: () => lifetime.signal.removeEventListener('abort', cancel) };
                },
                register(method, handler) {
                    handlers.set(method, handler);
                    return () => { handlers.delete(method); };
                },
                watchArtifactAccess(_artifactId, changed) {
                    changed(true);
                    return () => {};
                },
            },
            push(message) { deliver?.(message); },
        });
        expect(hostBridge.handle(ready)).toBe(true);
        const unavailableEffect = async () => { throw new Error('A mounted check uses only the opened Work'); };
        await expect(runDesignRenderAction(DESIGN_ACTION_IDS.lint, target, {
            requesterAccountId: 'designer', signal: lifetime.signal,
            open: unavailableEffect, openRepo: unavailableEffect, render: unavailableEffect, persist: unavailableEffect,
            async reverse(request) {
                const handler = handlers.get(mountedRenderMethodV1(request));
                if (!handler) throw new Error('Missing mounted lint receiver');
                return handler(request, lifetime.signal);
            },
        })).resolves.toMatchObject({ placement: 'mounted', issues: expect.arrayContaining([
            expect.objectContaining({ code: 'invalid_parameter_binding', severity: 'warning', frameId: frame.frameId, nodeId }),
        ]) });
        const oldFrameHosts = [...host.querySelectorAll('[data-dce-placement]')];
        await expect(mountAndObserve()).resolves.toMatchObject({ kind: 'result', response: { status: 'unavailable', reason: 'capture_unavailable' } });
        expect(revokeUrl).not.toHaveBeenCalled();
        expect(faces.size).toBe(0);
        expect(oldFrameHosts.every(frameHost => frameHost.shadowRoot?.childElementCount === 0)).toBe(true);
        expect(executeAction.mock.calls.filter(([id]) => id !== 'discussion.list')).toEqual([]);
    });

    it('observes only the committed Design scene through mode changes and edits, and reports screenshots unavailable', async () => {
        vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
        vi.stubGlobal('CSS', { supports: (name: string) => name === 'color' });
        const userAgent = vi.spyOn(window.navigator, 'userAgent', 'get').mockReturnValue('AppleWebKit/617.1');
        const originalFonts = Object.getOwnPropertyDescriptor(document, 'fonts');
        Object.defineProperty(document, 'fonts', { configurable: true, value: Object.assign(new Set(), { status: 'loaded' }) });
        const host = document.createElement('div');
        document.body.append(host);
        let detach: (() => void) | undefined;
        const lifetime = new AbortController();
        onTestFinished(async () => {
            await act(async () => detach?.());
            lifetime.abort();
            host.remove();
            if (originalFonts) Object.defineProperty(document, 'fonts', originalFonts);
            else Reflect.deleteProperty(document, 'fonts');
            userAgent.mockRestore();
            vi.unstubAllGlobals();
        });
        const sent: HostedMountedRenderGuestMessageV1[] = [];
        let deliver: ((message: unknown) => void) | undefined;
        const transport: MountedRenderGuestTransport = {
            send: message => { sent.push(message); },
            subscribe(listener) {
                deliver = listener;
                return () => { deliver = undefined; };
            },
        };
        const mountedRender = connectMountedDesignRender({
            context: { [PLUGIN_UI_MOUNTED_RENDER_TRANSPORT_KEY]: transport },
            document, requesterAccountId: 'designer', signal: lifetime.signal,
        });
        const work = createPricingWork();
        const frame = work.frames['pricing-page']!;
        frame.layerTree = importDesignHtml('<div style="color: rgb(1, 2, 3)">Hello</div>');
        const saved = Promise.withResolvers<unknown>();
        const executeAction = vi.fn(async (id: string) => id === 'discussion.list' ? emptyDiscussions : saved.promise);
        await act(async () => { detach = mountDesignEditor({
            element: host, executeAction, signal: lifetime.signal, serverId: 'home', chrome: 'studio',
            opened: { artifactId: 'work', revision: { headerVersion: 5, bodyVersion: 7 }, title: 'Pricing', work },
            ...(mountedRender ? { mountedRender } : {}), canEdit: true, onStatus() {},
        }); });
        const ready = sent.at(-1);
        expect(ready?.kind).toBe('ready');
        if (ready?.kind !== 'ready') throw new Error('Editor did not publish its committed scene.');
        const light = ready.targets.find(target => target.frameId === frame.frameId && target.viewportId === 'mobile')!;
        expect(light).toMatchObject({ revision: { headerVersion: 5, bodyVersion: 7 }, frameRevision: frame.frameRevision, modeId: 'light' });
        const request = { v: 1, requesterAccountId: 'designer', target: light,
            operation: { kind: 'styles', nodeIds: frame.layerTree.roots, properties: ['color', 'unknown-property'] } };
        deliver?.({ kind: 'capture', requestId: 'styles-light', request });
        await Promise.resolve();
        await Promise.resolve();
        expect(sent.at(-1)).toEqual(ready);
        const observer = document.body.lastElementChild?.firstElementChild?.shadowRoot;
        expect(observer?.querySelectorAll('link')).toHaveLength(2);
        for (const link of observer?.querySelectorAll('link') ?? []) link.dispatchEvent(new Event('load'));
        await vi.waitFor(() => expect(sent.at(-1)).toMatchObject({ kind: 'result', requestId: 'styles-light', response: {
            status: 'rendered', target: light, engine: 'webkit', viewport: { width: 390, height: 844 },
            observation: { kind: 'styles', observation: {
                nodes: [{ nodeId: frame.layerTree.roots[0], properties: { color: 'rgb(1, 2, 3)' } }],
                missingNodeIds: [], unsupportedProperties: ['unknown-property'],
            } },
        } }));
        const beforeModeChange = sent.length;
        await act(async () => host.querySelector<HTMLButtonElement>('[role="radio"][aria-label="Dark"]')!.click());
        expect(sent.slice(beforeModeChange)).toEqual([{ kind: 'ready', targets: ready.targets.map(target => ({ ...target, modeId: 'dark' })) }]);
        deliver?.({ kind: 'capture', requestId: 'stale-light', request });
        expect(sent.at(-1)).toMatchObject({ kind: 'result', requestId: 'stale-light', response: { status: 'unavailable', reason: 'stale_renderer' } });
        deliver?.({ kind: 'capture', requestId: 'image-dark', request: { ...request, target: { ...light, modeId: 'dark' }, operation: { kind: 'screenshot' } } });
        await vi.waitFor(() => expect(sent.at(-1)).toMatchObject({ kind: 'result', requestId: 'image-dark',
            response: { status: 'unavailable', reason: 'capture_unavailable' } }));
        expect(executeAction.mock.calls.filter(([id]) => id !== 'discussion.list')).toEqual([]);
        const canvas = host.querySelector(`[data-dce-placement="${frame.frameId}:mobile"]`)!;
        const layer = canvas.shadowRoot!.querySelector<HTMLElement>('[data-sc-layer]')!;
        await act(async () => {
            layer.dispatchEvent(new MouseEvent('dblclick', { bubbles: true, composed: true }));
            expect(layer.getAttribute('contenteditable')).toBe('plaintext-only');
            layer.textContent = 'Edited';
            layer.dispatchEvent(new FocusEvent('blur'));
        });
        expect(sent.at(-1)).toEqual({ kind: 'retired' });
        await act(async () => saved.resolve({ revision: { headerVersion: 5, bodyVersion: 8 }, rebased: false, frameRevision: 8 }));
        expect(sent.at(-1)).toMatchObject({ kind: 'ready', targets: expect.arrayContaining([{
            ...light, modeId: 'dark', revision: { headerVersion: 5, bodyVersion: 8 }, frameRevision: 8,
        }]) });
        expect(executeAction.mock.calls.filter(([id]) => id !== 'discussion.list')).toHaveLength(1);
        await act(async () => { detach?.(); detach = undefined; });
        expect(sent.at(-1)).toEqual({ kind: 'retired' });
    });

    it('opens a frozen public preview read-only and outside the live room: no presence, no comments, no edit tools', async () => {
        vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
        const host = document.createElement('div');
        document.body.append(host);
        const lifetime = new AbortController();
        const executeAction = vi.fn(async () => emptyDiscussions);
        const watchPresence = vi.fn(async () => ({ dispose() {} }));
        let detach: (() => void) | undefined;
        onTestFinished(async () => {
            await act(async () => detach?.());
            lifetime.abort();
            host.remove();
            vi.unstubAllGlobals();
        });
        await act(async () => { detach = mountDesignEditor({
            element: host, executeAction, signal: lifetime.signal, serverId: 'home', chrome: 'studio', readOnly: true, frozenPreview: true,
            opened: { artifactId: 'preview', revision: { headerVersion: 1, bodyVersion: 12 }, title: 'Pricing', work: createPricingWork() },
            watchPresence, onStatus() {},
        }); });
        expect(host.querySelector('.dce-frozen')?.textContent).toBe('Public preview · version 12');
        expect([...host.querySelectorAll('button')].map(button => button.textContent?.trim())).not.toContain('Export / Code');
        expect([...host.querySelectorAll('[role="tab"]')].map(tab => tab.textContent?.trim())).not.toContain('Code');
        expect(watchPresence).not.toHaveBeenCalled();
        expect(executeAction).not.toHaveBeenCalled();
        expect([...host.querySelectorAll('.dce-tools .tb')].map(tool => tool.getAttribute('aria-label'))).toEqual(['Select', 'Hand']);
        expect(host.querySelector('.dce-addvp')).toBeNull();
    });
});

describe('hosted Studio parity', () => {
    it('recomposes for a phone when the open page narrows, and back when it widens', async () => {
        vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
        const host = document.createElement('div');
        const lifetime = new AbortController();
        const work = createPricingWork();
        let appearance = { phone: false, mode: 'light' as const, sideChatDocked: false };
        const listeners = new Set<() => void>();
        const resize = async (phone: boolean) => {
            appearance = { ...appearance, phone };
            await act(async () => { for (const listener of listeners) listener(); });
        };
        let detach: (() => void) | undefined;
        onTestFinished(async () => { await act(async () => detach?.()); lifetime.abort(); vi.unstubAllGlobals(); });
        await act(async () => { detach = mountDesignEditor({
            element: host, signal: lifetime.signal, serverId: 'home', chrome: 'studio', onStatus() {},
            opened: { artifactId: 'work', revision: { headerVersion: 1, bodyVersion: 1 }, title: 'Pricing', work, canEdit: true },
            reopen: async () => undefined as never,
            appearanceSource: { current: () => appearance, subscribe: (listener) => { listeners.add(listener); return () => listeners.delete(listener); } },
            executeAction: async () => emptyDiscussions,
        }); });
        expect(host.querySelector('.dce-touch')).toBeNull();
        await resize(true);
        expect(host.querySelector('.dce-touch')).not.toBeNull();
        await resize(false);
        expect(host.querySelector('.dce-touch')).toBeNull();
    });

    it.each([['a mouse', false, null], ['a finger', true, '.dce-touch']] as const)('draws a narrow Session Details pane for %s', async (_pointer, coarse, touch) => {
        vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
        // System boundary: the browser reports the pane's width and its primary pointer.
        vi.stubGlobal('matchMedia', (media: string) => ({ media, matches: coarse && media.includes('coarse'), addEventListener() {}, removeEventListener() {} }));
        vi.stubGlobal('innerWidth', 584);
        const host = document.createElement('div');
        const lifetime = new AbortController();
        const appearanceSource = watchDesignAppearance({
            hostApi: { watchContext: async () => ({ dispose() {} }) }, surface: { colorScheme: 'light', theme: {} }, signal: lifetime.signal,
        } as unknown as Parameters<typeof watchDesignAppearance>[0]);
        let detach: (() => void) | undefined;
        onTestFinished(async () => { await act(async () => detach?.()); lifetime.abort(); vi.unstubAllGlobals(); });
        await act(async () => { detach = mountDesignEditor({
            element: host, signal: lifetime.signal, serverId: 'home', chrome: 'details', onStatus() {},
            opened: { artifactId: 'work', revision: { headerVersion: 1, bodyVersion: 1 }, title: 'Pricing', work: createPricingWork(), canEdit: true },
            reopen: async () => undefined as never, appearanceSource, executeAction: async () => emptyDiscussions,
        }); });
        expect(host.querySelector('.dce-touch') !== null).toBe(touch !== null);
        expect(host.querySelector('.dce-dhead') !== null).toBe(touch === null);
    });

    it('takes the host\u2019s Back from the phone pill and presents the host\u2019s typed refusal when its Machine picker cannot open', async () => {
        vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
        const host = document.createElement('div');
        const lifetime = new AbortController();
        const appearance = { phone: true, mode: 'light' as const, sideChatDocked: false, back: true, machine: { label: 'Studio Mac' }, headerEndInsetPx: 52 };
        const listeners = new Set<() => void>();
        const pageBack = vi.fn(async () => undefined);
        const goHome = vi.fn();
        const refusal = new PluginError({ code: 'unavailable', message: 'The Machine picker is not available.' });
        const openPageMachinePicker = vi.fn(async () => { throw refusal; });
        const presentFailure = vi.fn(async () => 'Choose a Machine from Settings.');
        const onStatus = vi.fn();
        let detach: (() => void) | undefined;
        onTestFinished(async () => { await act(async () => detach?.()); lifetime.abort(); vi.unstubAllGlobals(); });
        await act(async () => { detach = mountDesignEditor({
            element: host, signal: lifetime.signal, serverId: 'home', chrome: 'studio', onStatus, presentFailure,
            opened: { artifactId: 'work', revision: { headerVersion: 1, bodyVersion: 1 }, title: 'Pricing', work: createPricingWork(), canEdit: true },
            reopen: async () => undefined as never,
            appearanceSource: { current: () => appearance, subscribe: (listener) => { listeners.add(listener); return () => listeners.delete(listener); } },
            executeAction: async () => emptyDiscussions,
            hostApi: { openSideChat: async () => undefined, publishCurrentUiContext: async () => undefined,
              watchCurrentUiAction: async () => ({ dispose: async () => undefined }), pageBack, openPageMachinePicker } as never,
            editorOptions: { onBack: goHome },
        }); });
        // The pill header keeps its trailing end clear of the host's phone Side Chat launcher by the room the host asks.
        expect(host.querySelector<HTMLElement>('.dce-touch')!.style.getPropertyValue('--dce-ttop-end')).toBe('52px');
        await act(async () => host.querySelector<HTMLButtonElement>('.dce-ttop button[aria-label="Back"]')!.click());
        expect(pageBack).toHaveBeenCalledOnce();
        expect(goHome).not.toHaveBeenCalled();

        await act(async () => host.querySelector<HTMLButtonElement>('.dce-ttop button[aria-label="More"]')!.click());
        const row = [...host.querySelectorAll<HTMLButtonElement>('button.dce-machine'), ...document.querySelectorAll<HTMLButtonElement>('button.dce-machine')].find(b => b.textContent?.includes('Runs on Studio Mac'));
        await act(async () => { row!.click(); });
        await vi.waitFor(() => expect(onStatus).toHaveBeenCalledWith('Choose a Machine from Settings.'));
        expect(presentFailure).toHaveBeenCalledWith(refusal, expect.anything());
    });

    it.each(['studio', 'touch'] as const)('opens and restores a retained Work revision from %s', async chrome => {
        vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
        const host = document.createElement('div');
        const lifetime = new AbortController();
        const work = createPricingWork();
        const revision = { headerVersion: 2, bodyVersion: 3 };
        const ref = { serverId: 'home', artifactId: 'work' };
        const prior = { headerVersion: 2, bodyVersion: 1 };
        let refuseRestore = chrome === 'studio';
        const executeAction = vi.fn(async (id: string) => {
            if (id === 'artifact.revisions.list') return { artifactId: 'work', retentionCount: 10,
                revisions: [{ bodyVersion: 3, createdAt: 3, sizeBytes: 123 }, { bodyVersion: 1, createdAt: Date.UTC(2026, 11, 24, 12, 5), sizeBytes: 100 }] };
            if (id === DESIGN_ACTION_IDS.read) return { artifactId: 'work', revision: prior, header: { title: 'Original pricing' }, work };
            if (id === DESIGN_ACTION_IDS.restore) {
                if (refuseRestore) throw new PluginError({
                    code: 'version_mismatch',
                    message: 'The Work has changed.',
                    details: { expectedRevision: revision, actualRevision: { ...revision, bodyVersion: 4 } },
                });
                return { revision: { headerVersion: 2, bodyVersion: 4 } };
            }
            if (id === DESIGN_ACTION_IDS.exportCode) return { code: '<main>Pricing</main>' };
            return emptyDiscussions;
        });
        const opened = { artifactId: 'work', revision, title: 'Pricing', work, canEdit: true };
        const reopen = vi.fn(async () => ({ ...opened, revision: { headerVersion: 2, bodyVersion: 4 } }));
        const openWorkShare = vi.fn(async () => undefined);
        const onStatus = vi.fn();
        let detach: (() => void) | undefined;
        onTestFinished(async () => { await act(async () => detach?.()); lifetime.abort(); vi.unstubAllGlobals(); });
        await act(async () => { detach = mountDesignEditor({
            element: host, executeAction, signal: lifetime.signal, serverId: 'home', chrome, opened, reopen,
            openWorkShare, onStatus, editorOptions: { initialSelection: { frameId: 'pricing-page',
                layerId: layerIdByName(work, 'pricing-page', 'Start a Team') } },
        }); });
        const button = (label: string, parent: ParentNode = host) => [...parent.querySelectorAll('button')]
            .find(item => (item.getAttribute('aria-label') ?? item.textContent?.trim()) === label)!;
        if (chrome === 'touch') {
            const more = () => button('More', host.querySelector('[aria-label=Selection]')!);
            await act(async () => more().click());
            const menu = () => host.querySelector('[role=dialog][aria-label=More]')!;
            await act(async () => button('Share', menu()).click());
            expect(openWorkShare).toHaveBeenCalledOnce();
            await act(async () => more().click());
            await act(async () => button('Export / Code', menu()).click());
            expect(executeAction).toHaveBeenCalledWith(DESIGN_ACTION_IDS.exportCode, expect.objectContaining({ ref }), expect.anything());
            await act(async () => button('Close', host.querySelector('[role=dialog][aria-label=Export]')!).click());
            await act(async () => more().click());
            await act(async () => button('History', menu()).click());
        } else {
            await act(async () => button('More', host.querySelector('.dce-band')!).click());
            await act(async () => button('History', host.querySelector('[role=menu][aria-label=More]')!).click());
        }
        expect(executeAction).toHaveBeenCalledWith('artifact.revisions.list', { artifactId: 'work', projection: 'headers' }, expect.anything());
        const history = host.querySelector('[role=dialog][aria-label=History]')!;
        const version1 = () => [...history.querySelectorAll('button')].find(item => item.textContent?.startsWith('Version 1'))!;
        expect(version1().querySelector('time')?.dateTime).toBe('2026-12-24T12:05:00.000Z');
        expect(version1().querySelector('time')?.textContent).toContain('Dec 24, 2026');
        await act(async () => version1().click());
        expect(history.textContent).toContain('Original pricing');
        expect(executeAction).toHaveBeenCalledWith(DESIGN_ACTION_IDS.read, { ref, revision: prior }, expect.anything());
        const canvas = host.querySelector('[aria-label="Design canvas"]')!;
        const retainedCanvas = () => canvas.querySelector('[aria-label="Historical version 1"]');
        expect(retainedCanvas()?.querySelector('.dpc-host')?.shadowRoot?.textContent).toContain('Start a Team');
        expect(history.querySelector('.dpc-preview')).toBeNull();
        await act(async () => button('Back to current', history).click());
        expect(retainedCanvas()).toBeNull();
        expect(host.querySelector('[data-dce-placement]')?.shadowRoot?.textContent).toContain('Start a Team');
        await act(async () => version1().click());
        await act(async () => button('Restore version 1', history).click());
        expect(executeAction).toHaveBeenCalledWith(DESIGN_ACTION_IDS.restore,
            { ref, expectedRevision: revision, bodyVersion: 1 }, expect.anything());
        if (refuseRestore) {
            expect(host.querySelector('[role=dialog][aria-label=History]')).toBe(history);
            expect(history.querySelector('[role=alert]')?.textContent).toBe('The Work has changed.');
            expect(history.textContent).toContain('Original pricing');
            expect(executeAction.mock.calls.filter(([id]) => id === DESIGN_ACTION_IDS.restore)).toHaveLength(1);
            refuseRestore = false;
            await act(async () => button('Retry restore', history).click());
            expect(executeAction).toHaveBeenLastCalledWith(DESIGN_ACTION_IDS.restore,
                { ref, expectedRevision: { ...revision, bodyVersion: 4 }, bodyVersion: 1 }, expect.anything());
        }
        expect(reopen).toHaveBeenCalledTimes(chrome === 'studio' ? 2 : 1);
        expect(host.querySelector('[role=dialog][aria-label=History]')).toBeNull();
    });

    it('opens a private Session draft for anchored feedback outside a Session', async () => {
        vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
        const host = document.createElement('div');
        document.body.append(host);
        const lifetime = new AbortController();
        const work = createPricingWork();
        const frameId = 'pricing-page';
        const layerId = layerIdByName(work, frameId, 'Start a Team');
        const receivedDrafts: string[] = [];
        let detach: (() => void) | undefined;
        onTestFinished(async () => {
            await act(async () => detach?.());
            lifetime.abort();
            host.remove();
            vi.unstubAllGlobals();
        });
        const { runSessionInputHandoffV1, SessionInputHandoffInputV1Schema } = await import('@happier-dev/plugin-sdk/sessions');
        await act(async () => {
            detach = mountDesignEditor({
                element: host, signal: lifetime.signal, serverId: 'home', chrome: 'touch',
                opened: { artifactId: 'work', revision: { headerVersion: 1, bodyVersion: 2 }, title: 'Pricing', work },
                hostApi: {
                    openSideChat: async () => {},
                    publishCurrentUiContext() {},
                    watchCurrentUiAction: async () => ({ dispose() {} }),
                },
                editorOptions: { initialSelection: { frameId, layerId } },
                async executeAction(id, value) {
                    if (id === 'discussion.list') return emptyDiscussions;
                    if (id !== SESSION_INPUT_HANDOFF_ACTION_ID_V1) throw new Error(`Unexpected action: ${id}`);
                    return runSessionInputHandoffV1(SessionInputHandoffInputV1Schema.parse(value), {
                        async send() { throw new Error('Standalone feedback opens an editable draft.'); },
                        async author(_seed, input) {
                            receivedDrafts.push(input.text ?? '');
                            return { ok: true, result: { kind: 'opened', draftId: 'feedback-draft', destination: 'newSession' } };
                        },
                    });
                },
            });
        });
        const ask = [...host.querySelectorAll<HTMLButtonElement>('[aria-label=Selection] button')]
            .find(item => item.textContent?.trim() === 'Ask agent')!;
        await act(async () => ask.click());
        const thread = host.querySelector('[aria-label="Comment thread"]')!;
        const input = thread.querySelector('textarea')!;
        await act(async () => {
            Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')!.set!.call(input, 'Raise contrast.');
            input.dispatchEvent(new Event('input', { bubbles: true }));
        });
        await act(async () => thread.querySelector<HTMLButtonElement>('[aria-label="Send"]')!.click());
        expect(receivedDrafts).toEqual([expect.stringContaining('Feedback on "Pricing", Start a Team: Raise contrast.')]);
    });

    it.each(['shared', 'private'] as const)('handles mounted phone feedback (%s)', async flow => {
        const hasThread = flow !== 'private';
        vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
        const host = document.createElement('div');
        document.body.append(host);
        const lifetime = new AbortController();
        const work = createPricingWork();
        // The native Artifact opener supplies the linked Project from its header.
        const projectKey = 'session-design-project';
        const frameId = 'pricing-page';
        const nodeId = layerIdByName(work, frameId, 'Start a Team');
        const revision = { headerVersion: 1, bodyVersion: 2 };
        const ref = { serverId: 'home', artifactId: 'work' };
        const discussionId = 'thread';
        const publishCurrentUiContext = vi.fn<NonNullable<import('@happier-dev/plugin-sdk/ui').PluginUiHostApi['publishCurrentUiContext']>>();
        const sticker = { kind: 'pack_asset' as const, packId: 'party', assetId: 'ship', version: '1', label: 'Ship it' };
        let replyAttempt = 0;
        const sideChatFailure = new PluginError({ code: 'plugin_operation_aborted', message: 'Side Chat was canceled.' });
        let handoffAttempts = 0;
        const receivingSession = { serverId: 'home', sessionId: 'design-session' };
        const privateNotes: string[] = [];
        const sharedComments: unknown[] = [];
        const openSideChat = vi.fn(async () => {});
        const parentMessageRef = { kind: 'discussion', discussion: { serverId: 'home', discussionId }, messageId: 'root' };
        const target = { v: 1, ref, baseRevision: revision, frameId, nodeId, frameRevision: work.frames[frameId]!.frameRevision };
        const firstMessage = {
            id: 'root', seq: 1, discussionId, createdAt: 1, localId: null, authorAccountId: 'designer', accountActor: null,
            producerV1: null, mentionedAccountIds: [], messageRef: parentMessageRef,
            content: { kind: 'canvas_node_comment', node: target, content: { v: 1, parts: [{ t: 'text', text: 'Raise contrast.' }] } },
        };
        const discussion = {
            id: discussionId, ownerAccountId: 'designer', encryptionMode: 'plain', title: 'Design comments',
            anchor: { kind: 'canvas', canvas: { ref, revision } }, access: 'owner', keyReadiness: true, dataEncryptionKey: null,
            creationLocalId: null, messageSeq: 1, lastReadSeq: null, unreadCount: 0, unreadMentionCount: 0,
            recentAuthorAccountIds: [], archivedAt: null, capabilities: { postMessages: true, rename: true, archive: true,
                restore: true, askAgent: true, sendToSession: true, manageAccess: true, leave: false },
            latestMessage: { id: 'root', seq: 1, localId: null, authorAccountId: 'designer', accountActor: null, producerV1: null, createdAt: 1 },
        };
        const secondDiscussionId = 'another-design-thread';
        const secondTarget = { ...target, nodeId: layerIdByName(work, frameId, 'Hero') };
        const secondMessage = { ...firstMessage, id: 'another-root', discussionId: secondDiscussionId,
            messageRef: { kind: 'discussion', discussion: { serverId: 'home', discussionId: secondDiscussionId }, messageId: 'another-root' },
            content: { ...firstMessage.content, node: secondTarget, content: { v: 1, parts: [{ t: 'text', text: 'A different layer decision.' }] } } };
        const executeAction = vi.fn(async (id: string, _input: unknown) => {
            if (id === SESSION_INPUT_HANDOFF_ACTION_ID_V1) {
                if (handoffAttempts++ === 0) return { kind: 'cancelled' };
                const { runSessionInputHandoffV1, SessionInputHandoffInputV1Schema } = await import('@happier-dev/plugin-sdk/sessions');
                return runSessionInputHandoffV1(SessionInputHandoffInputV1Schema.parse(_input), { async send({ input }) {
                    privateNotes.push(input.text ?? '');
                    return { ok: true, result: { status: 'accepted', localId: 'feedback-local' } };
                } }, { resolvedSession: receivingSession });
            }
            if (id === 'discussion.create') {
                const { DISCUSSION_ACTION_INPUT_SCHEMAS_V1 } = await import('@happier-dev/protocol/discussions/actions');
                const written = DISCUSSION_ACTION_INPUT_SCHEMAS_V1['discussion.create'].parse(_input);
                sharedComments.push(written.firstMessage.content);
                return { v: 1, serverId: 'home', discussion: { ...discussion, anchor: written.anchor },
                    firstMessage: { ...firstMessage, content: written.firstMessage.content } };
            }
            if (id === 'discussion.list') return hasThread
                ? { ...emptyDiscussions, discussions: [{ ...discussion, firstMessage }, { ...discussion, id: secondDiscussionId,
                    firstMessage: secondMessage, latestMessage: { ...discussion.latestMessage, id: secondMessage.id } }] } : emptyDiscussions;
            if (id === 'discussion.read' && _input && typeof _input === 'object' && 'discussionId' in _input && _input.discussionId === secondDiscussionId)
                return { v: 1, serverId: 'home', discussionId: secondDiscussionId, messages: [secondMessage], hasMoreOlder: false, messageSeq: 1, incomplete: false };
            if (id === 'discussion.read') return { v: 1, serverId: 'home', discussionId, messages: [firstMessage],
                hasMoreOlder: false, messageSeq: 1, incomplete: false };
            if (id === 'discussion.reply') {
                replyAttempt++;
                if (replyAttempt === 2) return { kind: 'approval_request_created', artifactId: 'pending-native-reply', actionId: id };
                if (replyAttempt === 3) throw new PluginError({ code: 'network_error', message: 'The posted reply response was lost.' });
                throw sideChatFailure;
            }
            throw new Error(id);
        });
        let detach: (() => void) | undefined;
        onTestFinished(async () => { await act(async () => detach?.()); lifetime.abort(); host.remove(); vi.unstubAllGlobals(); });
        await act(async () => { detach = mountDesignEditor({ element: host, executeAction, signal: lifetime.signal,
            serverId: 'home', sessionId: 'design-session', chrome: 'touch', opened: { artifactId: 'work', revision, title: 'Pricing', work, projectKey },
            hostApi: { openSideChat, publishCurrentUiContext },
            expressionHost: { openExpressionPicker: async () => sticker },
            editorOptions: { initialSelection: { frameId, layerId: nodeId } }, onStatus() {},
        }); });
        expect(publishCurrentUiContext.mock.lastCall?.[0]?.detail?.projectKey).toBe(projectKey);
        const ask = (parent: Element) => [...parent.querySelectorAll('button')].find(item => item.textContent?.trim() === 'Ask agent')!;
        await act(async () => ask(host.querySelector('[aria-label=Selection]')!).click());
        const thread = host.querySelector('[aria-label="Comment thread"]')!;
        const postComment = (parent: Element) => act(async () => {
            [...parent.querySelectorAll('button')].find(item => item.textContent?.trim() === 'Post comment')!.click();
        });
        if (hasThread) expect(thread?.textContent).toContain('Raise contrast.');
        {
            const field = thread.querySelector<HTMLTextAreaElement>('textarea')!;
            await act(async () => {
                Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')!.set!.call(field, 'Raise contrast.');
                field.dispatchEvent(new Event('input', { bubbles: true }));
            });
        }
        if (hasThread) {
            await chooseAudience(thread, 'comment');
            await act(async () => thread.querySelector<HTMLButtonElement>('[aria-label="Add expression"]')!.click());
            await postComment(thread);
            expect(executeAction).toHaveBeenCalledWith('discussion.reply', expect.objectContaining({ discussionId,
                replyTarget: { kind: 'message', messageId: 'root' } }), expect.anything());
            expect(thread.querySelector<HTMLTextAreaElement>('textarea')!.value).toBe('Raise contrast.');
            await postComment(thread);
            await postComment(thread);
            await postComment(thread);
            const retries = executeAction.mock.calls.filter(([id]) => id === 'discussion.reply');
            expect(retries).toHaveLength(4);
            const firstPrepared = DiscussionReplyInputV1Schema.parse(retries[0]![1]);
            expect(firstPrepared.mentionedSessionIds ?? []).toEqual([]);
            expect(firstPrepared.content).toMatchObject({ kind: 'canvas_node_comment', content: { v: 1, parts: [
                { t: 'text', text: 'Raise contrast. ' }, { t: 'expression', attachment: { value: sticker } },
            ] } });
            for (const [, request] of retries) expect(DiscussionReplyInputV1Schema.parse(request)).toEqual(firstPrepared);
            const field = thread.querySelector<HTMLTextAreaElement>('textarea')!;
            for (const text of ['Raise contrast. ', 'Raise contrast.']) await act(async () => {
                Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')!.set!.call(field, text);
                field.dispatchEvent(new Event('input', { bubbles: true }));
            });
            await postComment(thread);
            const edited = executeAction.mock.calls.filter(([id]) => id === 'discussion.reply')[4]![1];
            expect(DiscussionReplyInputV1Schema.parse(edited).localId).not.toBe(DiscussionReplyInputV1Schema.parse(retries[0]![1]).localId);
        }
        await chooseAudience(thread, 'agent');
        const field = thread.querySelector<HTMLTextAreaElement>('textarea')!;
        const typeFeedback = async (value: string) => {
            await act(async () => {
                Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')!.set!.call(field, value);
                field.dispatchEvent(new Event('input', { bubbles: true }));
            });
        };
        const attempts = (id: string) => executeAction.mock.calls.filter(([actionId]) => actionId === id);
        if (hasThread) {
            await act(async () => thread.querySelector<HTMLButtonElement>('[aria-label="Send"]')!.click());
            expect(field.value).toBe('Raise contrast.');
            expect(openSideChat).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({
                kind: 'seed', seed: expect.objectContaining({ prompt: 'Raise contrast.', currentUiContext: expect.objectContaining({
                    entity: expect.objectContaining({ reference: ref }),
                    detail: expect.objectContaining({ parentMessageRef, projectKey }),
                }) }),
            }));
            expect(attempts(SESSION_INPUT_HANDOFF_ACTION_ID_V1)).toHaveLength(0);
            expect(attempts('discussion.create')).toHaveLength(0);
            expect(attempts('discussion.reply')).toHaveLength(5);
        } else {
        await act(async () => thread.querySelector<HTMLButtonElement>('[aria-label="Send"]')!.click());
        expect(field.value).toBe('Raise contrast.');
        expect(executeAction).toHaveBeenLastCalledWith(SESSION_INPUT_HANDOFF_ACTION_ID_V1, expect.objectContaining({
            sessionChoice: { kind: 'existing', session: { selector: 'sessions', addresses: [{ serverId: 'home', sessionId: 'design-session' }] } },
            delivery: 'send',
            input: expect.objectContaining({ text: expect.stringMatching(/^Feedback on .+Raise contrast\.$/u) }),
        }), expect.anything());
        await act(async () => thread.querySelector<HTMLButtonElement>('[aria-label="Send"]')!.click());
        expect(field.value).toBe('Raise contrast.');
        expect(attempts(SESSION_INPUT_HANDOFF_ACTION_ID_V1)).toHaveLength(2);
        expect(attempts('discussion.create')).toHaveLength(0);
        expect(privateNotes).toEqual([expect.stringContaining('Raise contrast.')]);
        expect(sharedComments).toEqual([]);

        expect(attempts('discussion.reply')).toHaveLength(hasThread ? 5 : 0);
        expect(openSideChat).not.toHaveBeenCalled();
            await chooseAudience(thread, 'comment');
            await typeFeedback('This can be shared.');
            await postComment(thread);
            expect(attempts('discussion.create')).toHaveLength(1);
            expect(sharedComments).toEqual([expect.objectContaining({ kind: 'canvas_node_comment', node: expect.objectContaining(target),
                content: { v: 1, parts: [{ t: 'text', text: 'This can be shared.' }] } })]);
            expect(privateNotes).toEqual([expect.stringContaining('Raise contrast.')]);
            expect(attempts(SESSION_INPUT_HANDOFF_ACTION_ID_V1)).toHaveLength(2);
        }
        if (hasThread) {
            // Retry next on another real layer/thread, so a stale target or parent cannot pass.
            const typeDraft = async (container: Element) => {
                const field = container.querySelector<HTMLTextAreaElement>('textarea')!;
                await act(async () => {
                    Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')!.set!.call(field, 'Raise contrast.');
                    field.dispatchEvent(new Event('input', { bubbles: true }));
                });
            };
            const current = host.querySelector('[aria-label="Comment thread"]')!;
            await chooseAudience(current, 'comment');
            await typeDraft(current);
            await postComment(current);
            const previous = DiscussionReplyInputV1Schema.parse(executeAction.mock.calls.filter(([id]) => id === 'discussion.reply').at(-1)![1]);
            await act(async () => current.querySelector<HTMLButtonElement>('[aria-label="Close"]')!.click());
            const nextPin = [...host.querySelectorAll<HTMLButtonElement>('.dce-pin')]
                .find(button => button.getAttribute('aria-label')?.endsWith(' › Hero'));
            expect(nextPin, 'The other layer has its own comment pin').toBeDefined();
            await act(async () => nextPin!.click());
            const next = host.querySelector('[aria-label="Comment thread"]')!;
            expect(next.textContent).toContain('A different layer decision.');
            await chooseAudience(next, 'comment');
            await typeDraft(next);
            await postComment(next);
            const changed = DiscussionReplyInputV1Schema.parse(executeAction.mock.calls.filter(([id]) => id === 'discussion.reply').at(-1)![1]);
            expect(changed).toMatchObject({ discussionId: secondDiscussionId, replyTarget: { kind: 'message', messageId: secondMessage.id },
                content: { kind: 'canvas_node_comment', node: { nodeId: secondTarget.nodeId } } });
            expect(changed.localId).not.toBe(previous.localId);
        }

    });
});

describe('Studio tools on a brand-new Work', () => {
    /** A blank `Untitled design` (no pages, frames or viewports) behind scene Actions that write a head the editor reopens. */
    async function mountBlank(extra: Partial<Parameters<typeof mountDesignEditor>[0]> = {}) {
        vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
        const host = document.createElement('div');
        document.body.append(host);
        const lifetime = new AbortController();
        const pricing = createPricingWork();
        const blank = { ...pricing, roots: [], nodes: {}, frames: {}, viewports: [], themeModes: [] } as typeof pricing;
        let head = { revision: { headerVersion: 1, bodyVersion: 1 }, work: extra.opened?.work ?? blank };
        const calls: Array<[string, Record<string, unknown>]> = [];
        const executeAction = vi.fn(async (id: string, input: Record<string, unknown>) => {
            if (id === 'discussion.list') return emptyDiscussions;
            if (id === DESIGN_ACTION_IDS.read) return { artifactId: 'work', revision: head.revision, header: { title: 'Untitled design' }, work: head.work };
            calls.push([id, input]);
            const bodyVersion = head.revision.bodyVersion + 1;
            if (id === DESIGN_ACTION_IDS.viewports) head = { revision: { headerVersion: 1, bodyVersion },
                work: { ...head.work, viewports: input.viewports as typeof pricing.viewports } };
            if (id === DESIGN_ACTION_IDS.modes) head = { revision: { headerVersion: 1, bodyVersion },
                work: { ...head.work, themeModes: input.themeModes as typeof pricing.themeModes } };
            if (id === DESIGN_ACTION_IDS.pages) head = { revision: { headerVersion: 1, bodyVersion },
                work: { ...head.work, roots: input.roots as string[], nodes: input.nodes as typeof pricing.nodes } };
            if (id === DESIGN_ACTION_IDS.frame) {
                const frame = input.frame as typeof pricing.frames[string];
                const parent = head.work.nodes[input.parentId as string]!;
                head = { revision: { headerVersion: 1, bodyVersion }, work: { ...head.work,
                    nodes: { ...head.work.nodes, [input.parentId as string]: { ...parent, children: [...parent.children, frame.frameId] },
                        [frame.frameId]: { kind: 'frame', title: input.title as string, children: [] } },
                    frames: { ...head.work.frames, [frame.frameId]: { ...frame, frameRevision: bodyVersion } } } };
            }
            return { revision: head.revision };
        });
        const opened = { artifactId: 'work', revision: head.revision, title: 'Untitled design', work: blank, canEdit: true };
        const reopen = vi.fn(async () => ({ ...opened, revision: head.revision, work: head.work }));
        let detach: (() => void) | undefined;
        onTestFinished(async () => { await act(async () => detach?.()); lifetime.abort(); host.remove(); vi.unstubAllGlobals(); });
        await act(async () => { detach = mountDesignEditor({
            element: host, executeAction: executeAction as never, signal: lifetime.signal, serverId: 'home', chrome: 'studio',
            opened, reopen, onStatus: message => { host.dataset.status = message; }, ...extra,
        }); });
        const settle = () => act(async () => { for (let turn = 0; turn < 5; turn++) await new Promise(resolve => setTimeout(resolve, 0)); });
        const button = (label: string) => [...host.querySelectorAll('button')]
            .find(item => (item.getAttribute('aria-label') ?? item.textContent?.trim()) === label)!;
        const pressCanvas = () => {
            const canvas = host.querySelector('.dce-canvas')!;
            for (const type of ['pointerdown', 'pointerup'] as const) {
                const event = new MouseEvent(type, { bubbles: true, composed: true, cancelable: true, clientX: 300, clientY: 300, button: 0 });
                Object.defineProperty(event, 'pointerId', { value: 1 });
                canvas.dispatchEvent(event);
            }
        };
        const tool = () => host.querySelector('.dce-tools .tb[aria-pressed=true]')?.getAttribute('aria-label');
        return { host, calls, executeAction, reopen, settle, button, pressCanvas, tool, head: () => head };
    }

    it('seeds the observed Work revision without inventing a Project for an unlinked Work', async () => {
        const openSideChat = vi.fn(async (_input: unknown) => {});
        const studio = await mountBlank({ hostApi: { openSideChat, publishCurrentUiContext() {} } });
        await act(async () => studio.button('Edit with an agent').click());
        expect(openSideChat).toHaveBeenCalledOnce();
        expect(openSideChat.mock.calls[0]?.[0]).toMatchObject({ kind: 'seed', seed: {
            currentUiContext: { entity: { kind: 'design-work' } },
        } });
        expect(openSideChat.mock.calls[0]?.[0]).toHaveProperty('seed.currentUiContext.detail.expectedRevision', studio.head().revision);
        expect(openSideChat.mock.calls[0]?.[0]).not.toHaveProperty('seed.currentUiContext.detail.projectKey');
        // Without the Action's name an Agent made a second design and left the open one empty.
        expect(openSideChat.mock.calls[0]?.[0]).toHaveProperty('seed.currentUiContext.detail.guidance',
            expect.stringContaining(designActionName(DESIGN_ACTION_IDS.edit)));
    });

    it('shows a change somebody else saved while the Work is open, and reads nothing again for its own', async () => {
        let publish: ((revision: { headerVersion: number; bodyVersion: number }) => void) | undefined;
        const studio = await mountBlank({ watchRevision: async (_artifactId, listener) => { publish = listener; return { dispose() {} }; } });
        const opened = studio.reopen.mock.calls.length;
        // An Agent, another device or a co-worker saves a page through the Action, not through this editor.
        await studio.executeAction(DESIGN_ACTION_IDS.pages, { roots: ['page'], nodes: { page: { kind: 'screen', title: 'Autumn sale', children: [] } } });
        expect(studio.host.textContent).not.toContain('Autumn sale');
        await act(async () => publish?.(studio.head().revision));
        await studio.settle();
        expect(studio.host.textContent).toContain('Autumn sale');
        expect(studio.reopen).toHaveBeenCalledTimes(opened + 1);
        await act(async () => publish?.(studio.head().revision));
        await studio.settle();
        expect(studio.reopen).toHaveBeenCalledTimes(opened + 1);
    });

    it.each(['artifact', 'repo'] as const)('seeds an exact %s selection attachment when Studio reopens Side Chat', async kind => {
        const work = createPricingWork();
        const frameId = 'pricing-page';
        const layerId = layerIdByName(work, frameId, 'Start a Team');
        const revision = { headerVersion: 3, bodyVersion: 7 };
        const ref = { kind: 'repo', machineId: 'desk', workspaceId: 'website', path: '.happier/designs/pricing/work.json' } as const;
        const repoSaveBasis = { manifestHash: 'a'.repeat(64), files: { 'frames/pricing.html': 'b'.repeat(64) } };
        const openSideChat = vi.fn(async (_input: OpenSideChatRequest) => {});
        const studio = await mountBlank({
            opened: kind === 'repo'
                ? { ref, repoSaveBasis, title: 'Pricing', work, canEdit: true, diagnostics: [],
                    breakpointProjection: { breakpoints: [1440, 390], personalBreakpoints: [] } }
                : { artifactId: 'selected-work', revision, title: 'Pricing', work, canEdit: true },
            editorOptions: { initialSelection: { frameId, layerId } },
            hostApi: { openSideChat, publishCurrentUiContext() {} },
        });
        const fixture = await createDesignMixFixture();
        onTestFinished(() => fixture.dispose());
        async function selectionFromOpen(index: number, selected: string) {
            const opened = openSideChat.mock.calls[index]?.[0];
            if (opened?.kind !== 'seed') throw new Error('Studio must seed the ordinary Side Chat composer.');
            const seed = opened.seed;
            const expectedBasis = kind === 'repo' ? { ref, repoSaveBasis }
                : { ref: { serverId: 'home', artifactId: 'selected-work' }, expectedRevision: revision };
            expect(seed.currentUiContext?.detail).toMatchObject(expectedBasis);
            expect(seed.currentUiContext?.navigation.title).toContain(kind === 'repo' ? repoSaveBasis.manifestHash : 'version 7');
            expect(seed.currentUiContext?.detail).not.toHaveProperty('selection');
            const attachment = seed.attachments?.[0];
            expect(attachment).toMatchObject({ attachmentLocalId: 'mix-selection', value: { value: {
                ...expectedBasis, frameId, expectedFrameRevision: work.frames[frameId]!.frameRevision, nodeIds: [selected],
            } } });
            if (!attachment) throw new Error('The selected layers need a removable attachment.');
            expect(DESIGN_MIX_ATTACHMENT.value.parse(attachment.value.value)).toEqual(attachment.value.value);
            const delivered = await fixture.resolveAttachment(attachment);
            const outcome = delivered.attachments[0];
            if (outcome?.status !== 'ready') throw new Error('The selected layers must reach Agent dispatch.');
            expect(JSON.parse(outcome.context!)).toMatchObject({ ...expectedBasis, frameId, nodeIds: [selected] });
        }
        await act(async () => studio.button('Edit with an agent').click());
        await selectionFromOpen(0, layerId);
        const nextId = layerIdByName(work, frameId, 'Nav');
        const row = [...studio.host.querySelectorAll<HTMLElement>('[role="treeitem"]')].find(item => item.textContent?.includes('Nav'));
        expect(row).toBeDefined();
        await act(async () => row!.click());
        await act(async () => studio.button('Edit with an agent').click());
        await selectionFromOpen(1, nextId);
    });

    it.each(['artifact', 'repo'] as const)('settles the %s save before seeding the acknowledged selection', async kind => {
        await savedSelectionHandoff(kind, 'saved');
    });

    it.each(['artifact', 'repo'] as const)('does not seed a refused %s save', async kind => {
        await savedSelectionHandoff(kind, 'refused');
    });

    it.each(['artifact', 'repo'] as const)('does not seed a retired %s editor after its held save settles', async kind => {
        await savedSelectionHandoff(kind, 'retired');
    });

    async function savedSelectionHandoff(kind: 'artifact' | 'repo', outcome: 'saved' | 'refused' | 'retired') {
        const work = createPricingWork();
        const frameId = 'pricing-page';
        const layerId = layerIdByName(work, frameId, 'Start a Team');
        const revision = { headerVersion: 3, bodyVersion: 7 };
        const nextRevision = { ...revision, bodyVersion: 8 };
        const ref = { kind: 'repo', machineId: 'desk', workspaceId: 'website', path: '.happier/designs/pricing/work.json' } as const;
        const repoSaveBasis = { manifestHash: 'a'.repeat(64), files: { 'frames/pricing.html': 'b'.repeat(64) } };
        const nextBasis = { manifestHash: 'c'.repeat(64), files: { 'frames/pricing.html': 'd'.repeat(64) } };
        const opened = { artifactId: 'selected-work', revision, title: 'Pricing', work, canEdit: true };
        let head = opened;
        let release!: () => void;
        const held = new Promise<void>(resolve => { release = resolve; });
        onTestFinished(() => release());
        const refusal = new PluginError({ code: 'version_mismatch', message: 'The saved Work changed.' });
        const openSideChat = vi.fn(async (_input: OpenSideChatRequest) => {});
        const presentFailure = vi.fn(async () => undefined);
        const onStatus = vi.fn();
        const lifetime = new AbortController();
        const executeAction = vi.fn(async (id: string, value: JsonValue) => {
            if (id === 'discussion.list') return emptyDiscussions;
            if (id !== DESIGN_ACTION_IDS.edit) throw new Error(id);
            if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('Expected the edit Action input.');
            const operations = DesignLayerEditBatchV1Schema.parse(value.operations);
            expect(value).toMatchObject({ frameId, expectedFrameRevision: work.frames[frameId]!.frameRevision });
            // Action transport boundary: hold the response while the real editor renders its optimistic edit.
            await held;
            if (outcome === 'refused') throw refusal;
            const applied = editDesignWorkLayers(work, frameId, operations,
                kind === 'artifact' ? nextRevision.bodyVersion : work.frames[frameId]!.frameRevision + 1);
            head = { ...opened, revision: nextRevision, work: applied.work };
            return { revision: nextRevision, rebased: false, frameRevision: applied.work.frames[frameId]!.frameRevision,
                ...(kind === 'repo' ? { repoSaveBasis: nextBasis } : {}), result: { inverse: applied.inverse } };
        });
        const studio = await mountBlank({
            signal: lifetime.signal,
            opened: kind === 'repo' ? { ref, repoSaveBasis, title: 'Pricing', work, canEdit: true, diagnostics: [],
                breakpointProjection: { breakpoints: [1440, 390], personalBreakpoints: [] } } : opened,
            reopen: async () => head, executeAction, presentFailure, onStatus,
            editorOptions: { initialSelection: { frameId, layerId } },
            hostApi: { openSideChat, publishCurrentUiContext() {} },
        });
        await act(async () => { studio.host.querySelector('.dce')!.dispatchEvent(
            new KeyboardEvent('keydown', { key: 'h', ctrlKey: true, shiftKey: true, bubbles: true, composed: true, cancelable: true })); });
        expect(executeAction.mock.calls.filter(([id]) => id === DESIGN_ACTION_IDS.edit)).toHaveLength(1);
        await act(async () => studio.button('Edit with an agent').click());
        expect.soft(openSideChat, 'An unacknowledged frame must never leave the editor as an agent seed.').not.toHaveBeenCalled();
        if (outcome === 'retired') await act(async () => lifetime.abort());
        await act(async () => release());
        if (outcome !== 'saved') {
            expect(openSideChat).not.toHaveBeenCalled();
            if (outcome === 'refused') {
                expect(onStatus).toHaveBeenCalledWith(refusal.message);
                if (kind === 'repo') expect(presentFailure).toHaveBeenCalledWith(refusal, lifetime.signal);
            }
            return;
        }
        expect(openSideChat).toHaveBeenCalledOnce();
        const request = openSideChat.mock.calls[0]![0];
        if (request.kind !== 'seed') throw new Error('Expected the ordinary Side Chat seed.');
        const basis = kind === 'repo' ? { ref, repoSaveBasis: nextBasis }
            : { ref: { serverId: 'home', artifactId: 'selected-work' }, expectedRevision: nextRevision };
        const selection = { frameId, expectedFrameRevision: head.work.frames[frameId]!.frameRevision };
        expect(request.seed.currentUiContext?.detail).toMatchObject({ ...basis, ...selection });
        expect(request.seed.attachments?.[0]).toMatchObject({ attachmentLocalId: 'mix-selection', value: { value: {
            ...basis, ...selection, nodeIds: [layerId],
        } } });
        expect(DESIGN_MIX_ATTACHMENT.value.parse(request.seed.attachments![0]!.value.value)).toMatchObject(basis);
    }

    it('the Work menu duplicates the Work once and opens the copy', async () => {
        const openWork = vi.fn(async () => undefined);
        const studio = await mountBlank({ openWork });
        studio.executeAction.mockImplementation(async (id: string, input: Record<string, unknown>) => {
            if (id === 'discussion.list') return emptyDiscussions;
            studio.calls.push([id, input]);
            return { artifactId: 'copy', revision: { headerVersion: 1, bodyVersion: 1 } };
        });
        await act(async () => studio.button('Untitled design: rename or link to a Project').click());
        await act(async () => studio.button('Copy to').click());
        await studio.settle();
        expect(studio.calls.filter(([id]) => id !== 'projects.list')).toEqual([[DESIGN_ACTION_IDS.duplicate, { ref: { serverId: 'home', artifactId: 'work' }, title: 'Untitled design copy', destination: 'personal' }]]);
        expect(openWork).toHaveBeenCalledExactlyOnceWith('copy');
    });

    it('the Work menu adds Dark mode through one modes/update', async () => {
        const studio = await mountBlank();
        await act(async () => studio.button('Untitled design: rename or link to a Project').click());
        await act(async () => studio.button('Add Dark mode').click());
        await studio.settle();
        expect(studio.calls.filter(([id]) => id !== 'projects.list')).toEqual([[DESIGN_ACTION_IDS.modes, expect.objectContaining({
            ref: { serverId: 'home', artifactId: 'work' }, themeModes: [{ id: 'dark', name: 'Dark', kind: 'dark', tokens: {} }],
        })]]);
    });

    const type = (field: Element | null | undefined, value: string) => {
        const input = field as HTMLInputElement | HTMLTextAreaElement;
        Object.getOwnPropertyDescriptor(Object.getPrototypeOf(input), 'value')!.set!.call(input, value);
        input.dispatchEvent(new Event('input', { bubbles: true }));
    };

    it('the Work menu\'s Viewports page turns a social preset on through one viewports/update', async () => {
        const studio = await mountBlank();
        await act(async () => studio.button('Untitled design: rename or link to a Project').click());
        await act(async () => studio.button('Viewports…').click());
        const presets = [...studio.host.querySelectorAll('[role=menu][aria-label=Presets] [role=menuitemcheckbox]')];
        expect(presets.map(item => item.getAttribute('aria-label'))).toEqual([
            'Open Graph · 1200 × 630', 'X and LinkedIn · 1600 × 900', 'Instagram portrait · 1080 × 1350',
            'Story and Reel · 1080 × 1920', 'Square carousel · 1080 × 1080', 'YouTube thumbnail · 1280 × 720']);
        expect(presets.every(item => item.getAttribute('aria-checked') === 'false')).toBe(true);
        await act(async () => (presets[2] as HTMLButtonElement).click());
        await studio.settle();
        expect(studio.calls.filter(([id]) => id !== 'projects.list')).toEqual([[DESIGN_ACTION_IDS.viewports, expect.objectContaining({
            viewports: [{ id: 'social-instagram-portrait', name: 'Instagram portrait', width: 1080, height: 1350 }],
        })]]);
    });

    const socialWork = () => {
        const pricing = createPricingWork();
        const story = { id: 'social-story-reel', name: 'Story and Reel', width: 1080, height: 1920 };
        const portrait = { id: 'social-instagram-portrait', name: 'Instagram portrait', width: 1080, height: 1350 };
        return { ...pricing, viewports: [portrait, story], frames: Object.fromEntries(Object.entries(pricing.frames)
            .map(([id, { viewportId: _pinned, ...frame }]) => [id, frame])) } as typeof pricing;
    };
    const openedAs = (work: ReturnType<typeof createPricingWork>) => ({ opened: { artifactId: 'work',
        revision: { headerVersion: 1, bodyVersion: 1 }, title: 'Launch', work, canEdit: true } });

    it('the canvas counts a social Work\'s formats and changes them in place, keeping the last one', async () => {
        const studio = await mountBlank(openedAs(socialWork()));
        const bar = () => studio.host.querySelector('[role=group][aria-label=Formats]');
        expect(bar()?.textContent).toContain('2 formats');
        await act(async () => studio.button('Social formats').click());
        await act(async () => studio.button('Story and Reel · 1080 × 1920').click());
        await studio.settle();
        expect(bar()?.textContent).toContain('1 format');
        await act(async () => studio.button('Instagram portrait · 1080 × 1350').click());
        await studio.settle();
        expect(studio.calls.filter(([id]) => id === DESIGN_ACTION_IDS.viewports)).toHaveLength(1);
        expect([...studio.host.querySelectorAll('[role=status]')].map(item => item.textContent)).toContain('Keep at least one format.');
    });

    it('keeps the formats bar off a Work without social sizes, and off frames that don\'t follow them', async () => {
        const web = await mountBlank(openedAs(createPricingWork()));
        expect(web.host.querySelector('[role=group][aria-label=Formats]')).toBeNull();
        const social = socialWork();
        const pinned = { ...social, frames: Object.fromEntries(Object.entries(social.frames)
            .map(([id, frame]) => [id, { ...frame, viewportId: 'social-story-reel' }])) };
        const studio = await mountBlank(openedAs(pinned));
        expect(studio.host.querySelector('[role=group][aria-label=Formats]')).toBeNull();
    });

    it('a phone opens the formats in a sheet from the Work menu, with the designs still mounted above it', async () => {
        const studio = await mountBlank({ ...openedAs(socialWork()), chrome: 'touch' });
        await act(async () => studio.button('Launch: rename or link to a Project').click());
        await act(async () => studio.button('Viewports…').click());
        const sheet = studio.host.querySelector('.dce-sheet[role=dialog][aria-label=Viewports]');
        expect(sheet?.textContent).toContain('2 formats');
        await act(async () => studio.button('Open Graph · 1200 × 630').click());
        await studio.settle();
        expect(studio.calls.filter(([id]) => id === DESIGN_ACTION_IDS.viewports)).toHaveLength(1);
        await act(async () => sheet!.querySelector<HTMLButtonElement>('button[aria-label=Close]')!.click());
        expect(studio.host.querySelector('.dce-sheet')).toBeNull();
    });

    it.each([undefined, 'session-1'])('Start a Design panel uses the pinned frame and selected models with Session %s', async sessionId => {
        const pricing = createPricingWork();
        const project = { machineId: 'runner', directory: '/project', workspaceRefId: 'workspace' };
        const selectActionInput = vi.fn(async () => ({ kind: 'workflowPlacement' as const, project }));
        const openNewSession = vi.fn(async (_seed: unknown) => {});
        const studio = await mountBlank({ ...(sessionId ? { sessionId } : { hostApi: {
            selectActionInput, openNewSession, openSideChat: async () => {}, publishCurrentUiContext() {},
        } }), opened: { artifactId: 'work', revision: { headerVersion: 1, bodyVersion: 4 },
            title: 'Untitled design', work: pricing, canEdit: true } });
        studio.executeAction.mockImplementation(async (id: string, input: Record<string, unknown>) => {
            if (id === 'discussion.list') return emptyDiscussions;
            studio.calls.push([id, input]);
            if (id === 'action.options.resolve') return { actionId: null, fieldPath: null, optionsSourceId: 'execution.backends.enabled', options: [
                { value: 'agent:happier.agent.claude/claude', label: 'Claude' }, { value: 'agent:happier.agent.codex/codex', label: 'Codex' },
                { value: 'agent:happier.agent.pi/pi', label: 'Pi', description: 'Needs sign-in on this Machine' },
                { value: 'agent:happier.agent.gemini/gemini', label: 'Gemini', disabled: true, description: 'Not installed on this Machine' }] };
            return { runId: 'run' };
        });
        await act(async () => studio.button('Untitled design: rename or link to a Project').click());
        await act(async () => studio.button('Start a Design panel…').click());
        await studio.settle();
        const sheet = studio.host.querySelector('[role=dialog][aria-modal=true]')!;
        if (!sessionId) {
            expect(studio.calls.filter(([id]) => id === 'action.options.resolve')).toEqual([]);
            await act(async () => studio.button('Choose where it runs').click());
            expect(selectActionInput).toHaveBeenCalledWith(
                { hostAction: { action: WORKFLOW_RUN_START_ACTION_ID_V1, projection: 'workflowPlacement' } },
                { signal: expect.any(AbortSignal) },
            );
            await studio.settle();
        }
        expect([...sheet.querySelectorAll('[role=group][aria-label=Models] [role=checkbox]')].map(item => item.getAttribute('aria-checked')))
            .toEqual(['true', 'true', 'false', 'false']);
        // An Agent that isn't ready says why, and is never picked for the person.
        expect(sheet.textContent).toContain('Needs sign-in on this Machine');
        await act(async () => type(sheet.querySelector('textarea'), 'A bolder hero'));
        await act(async () => sheet.querySelector<HTMLButtonElement>('button[type=submit]')!.click());
        await studio.settle();
        const frameId = Object.keys(pricing.frames)[0]!;
        const target = { ref: { serverId: 'home', artifactId: 'work' }, revision: { headerVersion: 1, bodyVersion: 4 },
            frames: [{ frameId, frameRevision: pricing.frames[frameId]!.frameRevision }] };
        if (!sessionId) {
            expect(studio.calls.filter(([id]) => id === DESIGN_ACTION_IDS.panelStart)).toEqual([]);
            expect(openNewSession).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({
                placement: expect.objectContaining({ serverId: 'home', machineId: project.machineId, directory: project.directory }),
                // New Session can't be sent empty, so it opens with the brief. The brief comes first: it names the Session.
                prompt: expect.stringMatching(/^A bolder hero/u),
                postCreateAction: { action: { pluginId: 'happier.design', localId: DESIGN_ACTION_IDS.panelStart },
                    // What the person sends is the brief, also when they rewrote it in New Session.
                    sessionIdPath: 'sessionId', promptPath: 'brief', input: expect.objectContaining({
                        runId: expect.any(String), brief: 'A bolder hero', target,
                        engines: ['agent:happier.agent.claude/claude', 'agent:happier.agent.codex/codex'],
                    }) },
            }), expect.objectContaining({ signal: expect.any(AbortSignal) }));
            return;
        }
        expect(studio.calls.filter(([id]) => id !== 'projects.list')).toEqual([
            ['action.options.resolve', { optionsSourceId: 'execution.backends.enabled', sessionCreateOnly: true, ...(sessionId ? { sessionId } : { machineId: project.machineId }) }],
            [DESIGN_ACTION_IDS.panelStart, { runId: expect.stringMatching(/^[0-9a-f-]{36}$/u), ...(sessionId ? { sessionId } : {}), brief: 'A bolder hero', mode: 'approaches',
                target: { ref: { serverId: 'home', artifactId: 'work' }, revision: { headerVersion: 1, bodyVersion: 4 },
                    frames: [{ frameId, frameRevision: pricing.frames[frameId]!.frameRevision }] },
                engines: ['agent:happier.agent.claude/claude', 'agent:happier.agent.codex/codex'] }],
        ]);
        expect(studio.host.querySelector('[role=dialog][aria-modal=true]')).toBeNull();
        expect(studio.host.dataset.status).toBe('Started a Design panel · 2 variants.');
    });

    it('refreshes the open Design panel models on a machine reconnect', async () => {
        const work = createPricingWork();
        const opened = { artifactId: 'work', revision: { headerVersion: 1, bodyVersion: 4 }, title: 'Untitled design', work, canEdit: true };
        let reportConnection: ((ready: boolean) => void) | undefined;
        const studio = await mountBlank({
            sessionId: 'session-1', opened,
            hostApi: {
                openSideChat: vi.fn(async () => {}),
                publishCurrentUiContext() {},
                watchContext: async listener => {
                    reportConnection = ready => listener(createSurfaceContextFixture({ machineExecutionReady: ready }));
                    return { dispose() {} };
                },
            },
        });
        let available = 'claude';
        studio.executeAction.mockImplementation(async (id: string, input: Record<string, unknown>) => {
            if (id === 'discussion.list') return emptyDiscussions;
            studio.calls.push([id, input]);
            if (id === 'action.options.resolve') return { actionId: null, fieldPath: null, optionsSourceId: 'execution.backends.enabled', options: [
                { value: `agent:happier.agent.${available}/${available}`, label: available }] };
            return { runId: 'run' };
        });
        await act(async () => studio.button('Untitled design: rename or link to a Project').click());
        await act(async () => studio.button('Start a Design panel…').click());
        await studio.settle();
        const sheet = studio.host.querySelector('[role=dialog][aria-modal=true]')!;
        expect(sheet.textContent).toContain('claude');
        await act(async () => reportConnection?.(false));
        available = 'codex';
        await act(async () => reportConnection?.(true));
        await studio.settle();
        expect(sheet.textContent).not.toContain('claude');
        expect(sheet.textContent).toContain('codex');
        const model = [...sheet.querySelectorAll<HTMLButtonElement>('[role=checkbox]')].find(item => item.textContent?.includes('codex'))!;
        await act(async () => model.click());
        await act(async () => type(sheet.querySelector('textarea'), 'A bolder hero'));
        await act(async () => sheet.querySelector<HTMLButtonElement>('button[type=submit]')!.click());
        expect(studio.calls.find(([id]) => id === DESIGN_ACTION_IDS.panelStart)?.[1]).toMatchObject({
            engines: ['agent:happier.agent.codex/codex'],
        });
    });

    it.each([
        ['a rename', 'Approve the request to finish updating the design.'],
        ['Dark mode', 'Approve the request to finish adding the mode.'],
    ])('Start a Design panel says when %s still waits for approval, and starts nothing', async (edit, reason) => {
        const work = { ...createPricingWork(), themeModes: [] };
        let answer!: () => void;
        const answered = new Promise<void>(resolve => { answer = resolve; });
        const opened = { artifactId: 'work', revision: { headerVersion: 1, bodyVersion: 4 }, title: 'Untitled design', work, canEdit: true };
        const studio = await mountBlank({ sessionId: 'session-1', opened, reopen: async () => opened });
        studio.executeAction.mockImplementation(async (id: string, input: Record<string, unknown>) => {
            if (id === 'discussion.list') return emptyDiscussions;
            studio.calls.push([id, input]);
            if (id === 'action.options.resolve') return { actionId: null, fieldPath: null, optionsSourceId: 'execution.backends.enabled', options: [
                { value: 'agent:happier.agent.claude/claude', label: 'Claude' }] };
            if (id === DESIGN_ACTION_IDS.update || id === DESIGN_ACTION_IDS.modes) {
                await answered;
                return { kind: 'approval_request_created', artifactId: 'edit-approval', actionId: id };
            }
            return { runId: 'run' };
        });
        const openWorkMenu = async () => {
            const trigger = studio.host.querySelector<HTMLButtonElement>('button[aria-label$=": rename or link to a Project"]');
            expect(trigger, 'Work menu trigger').not.toBeNull();
            await act(async () => trigger!.click());
        };
        const press = async (label: string) => {
            const button = studio.button(label);
            expect(button, label).toBeDefined();
            await act(async () => button.click());
        };
        await openWorkMenu();
        if (edit === 'a rename') {
            const name = studio.host.querySelector<HTMLInputElement>('input[name=title]');
            expect(name, 'Work name field').not.toBeNull();
            await act(async () => {
                type(name, 'Pricing 2');
                name!.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }));
            });
        } else {
            await press('Add Dark mode');
        }
        expect(studio.calls.map(([id]) => id)).toContain(edit === 'a rename' ? DESIGN_ACTION_IDS.update : DESIGN_ACTION_IDS.modes);
        await openWorkMenu();
        await press('Start a Design panel…');
        await studio.settle();
        const sheet = studio.host.querySelector('[role=dialog][aria-modal=true]')!;
        await act(async () => type(sheet.querySelector('textarea'), 'A bolder hero'));
        await act(async () => sheet.querySelector<HTMLButtonElement>('button[type=submit]')!.click());
        await act(async () => answer());
        await studio.settle();
        expect(studio.calls.map(([id]) => id)).not.toContain(DESIGN_ACTION_IDS.panelStart);
        expect(sheet.querySelector('[role=alert]')?.textContent).toContain(reason);
    });

    it('the Typography font field adds a Google Fonts family through fonts/add and sets it on the layer', async () => {
        const pricing = createPricingWork();
        const layerId = layerIdByName(pricing, 'pricing-page', 'Start a Team');
        const layer = pricing.frames['pricing-page']!.layerTree.nodes[layerId]!;
        if (layer.kind !== 'element') throw new Error('Expected element');
        layer.styles = { ...layer.styles, 'font-family': 'system-ui, sans-serif' };
        const studio = await mountBlank({ opened: { artifactId: 'work', revision: { headerVersion: 1, bodyVersion: 4 },
            title: 'Untitled design', work: pricing, canEdit: true }, editorOptions: { initialSelection: { frameId: 'pricing-page', layerId } } });
        studio.executeAction.mockImplementation(async (id: string, input: Record<string, unknown>) => {
            if (id === 'discussion.list') return emptyDiscussions;
            studio.calls.push([id, input]);
            return { revision: { headerVersion: 1, bodyVersion: 5 }, rebased: false, frameRevision: 2, result: { inverse: [] } };
        });
        await act(async () => studio.button('Font: system-ui').click());
        const picker = studio.host.querySelector('[role=dialog][aria-label=Font]')!;
        expect([...picker.querySelectorAll('.h')].map(heading => heading.textContent)).toEqual(['Google Fonts']);
        await act(async () => type(picker.querySelector('[aria-label="Search fonts"]'), 'playfair'));
        const rows = [...picker.querySelectorAll<HTMLButtonElement>('[role=option]')];
        expect(rows.map(row => row.querySelector('.t')?.textContent)).toEqual(['Playfair Display']);
        expect(rows[0]!.querySelector<HTMLElement>('.t')!.style.fontFamily).toContain('Playfair Display');
        await act(async () => rows[0]!.click());
        await studio.settle();
        const calls = studio.calls.filter(([id]) => id !== 'projects.list');
        expect(calls.find(([id]) => id === DESIGN_ACTION_IDS.edit)?.[1]).toMatchObject({
            operations: [{ op: 'set_styles', nodeId: layerId, styles: { 'font-family': '"Playfair Display", serif' } }] });
        expect(calls.find(([id]) => id === DESIGN_ACTION_IDS.fontsAdd)?.[1]).toEqual({ artifactId: 'work',
            expectedRevision: expect.objectContaining({ headerVersion: 1 }), family: 'Playfair Display' });
    });

    it('+ adds a page through pages/update, lists it and opens it', async () => {
        const studio = await mountBlank();
        await act(async () => studio.button('New page').click());
        await studio.settle();
        expect(studio.calls.map(([id]) => id), studio.host.dataset.status).toEqual([DESIGN_ACTION_IDS.pages]);
        expect([...studio.host.querySelectorAll('.dce-pg .t')].map(page => page.textContent)).toEqual(['Page 1']);
        await act(async () => studio.button('New page').click());
        await studio.settle();
        expect([...studio.host.querySelectorAll('.dce-pg .t')].map(page => page.textContent)).toEqual(['Page 1', 'Page 2']);
        expect(studio.host.querySelector('.dce-pg.on .t')?.textContent).toBe('Page 2');
    });

    it('Frame tool + a canvas press makes the first page and a visible frame, then hands back Select', async () => {
        const studio = await mountBlank();
        await act(async () => studio.button('Frame').click());
        await act(async () => studio.pressCanvas());
        await studio.settle();
        expect(studio.calls.map(([id]) => id), studio.host.dataset.status).toEqual([DESIGN_ACTION_IDS.pages, DESIGN_ACTION_IDS.frame]);
        expect(studio.host.querySelectorAll('[data-dce-placement]').length).toBeGreaterThan(0);
        expect(studio.host.querySelector('.dce-canvas-empty')).toBeNull();
        expect(studio.tool()).toBe('Select');
    });

    it('Text tool + a canvas press makes the first frame with a text layer, selects it and opens it for typing', async () => {
        const studio = await mountBlank();
        await act(async () => studio.button('Text').click());
        await act(async () => studio.pressCanvas());
        await studio.settle();
        expect(studio.calls.map(([id]) => id), studio.host.dataset.status).toEqual([DESIGN_ACTION_IDS.pages, DESIGN_ACTION_IDS.frame]);
        const frame = studio.calls[1]![1].frame as { layerTree: { roots: string[]; nodes: Record<string, { kind: string; text?: string }> } };
        expect(Object.values(frame.layerTree.nodes).some(node => node.kind === 'text' && node.text === 'Text')).toBe(true);
        const layerId = frame.layerTree.roots[0]!;
        const drawn = [...studio.host.querySelectorAll('[data-dce-placement]')]
            .map(placement => placement.shadowRoot?.querySelector(`[data-sc-layer="${layerId}"]`)).find(Boolean);
        expect(drawn?.textContent).toBe('Text');
        expect(drawn?.getAttribute('contenteditable')).toBe('plaintext-only');
        expect(studio.host.querySelector('[role=treeitem][aria-selected=true]')?.textContent).toContain('Text');
        expect(studio.tool()).toBe('Select');
    });
});

describe('Studio editing commands', () => {
    const png = Uint8Array.from(atob('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aezQAAAAASUVORK5CYII='), char => char.charCodeAt(0));
    const imageFile = (bytes: Uint8Array<ArrayBuffer>) => {
        const image = new File([bytes], 'image.png', { type: 'image/png' });
        Object.defineProperty(image, 'arrayBuffer', { value: async () => bytes.buffer });
        return image;
    };

    async function studio({ image, locked = false, browseMedia, viewportId, infer }: { image?: ReturnType<typeof createDesignPackageAssetV1>;
        locked?: boolean; viewportId?: string; infer?: import('@happier-dev/plugin-sdk').LocalInferenceService['run'];
        browseMedia?: NonNullable<import('@happier-dev/plugin-sdk/ui').PluginUiHostApi['browseMedia']> } = {}) {
        vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
        const host = document.createElement('div');
        document.body.append(host);
        const frameId = 'pricing-page';
        const work = createPricingWork();
        const frame = work.frames[frameId]!;
        if (viewportId) frame.viewportId = viewportId;
        const tree = frame.layerTree;
        const layerId = image ? 'hero-image' : layerIdByName(work, frameId, 'Start a Team');
        if (image) {
            tree.nodes[layerId] = {
                kind: 'element', namespace: 'html', tag: 'img', children: [], assetId: image.assetId,
                attributes: { alt: 'Dunes', 'data-name': 'Hero image', 'data-design-lock': 'content' },
                styles: { width: '296px', height: '240px', 'object-fit': 'cover', 'object-position': '100% 50%' },
            };
            tree.roots.splice(1, 0, layerId);
            work.assets.push(image.assetId);
        } else {
            const layer = tree.nodes[layerId]!;
            if (layer.kind !== 'element') throw new Error('Expected element');
            layer.styles = { ...layer.styles, translate: '12px 3px', transform: 'rotate(15deg) scale(1.2)' };
            if (locked) layer.attributes['data-design-lock'] = 'full';
        }
        let packageBytes = image ? encodeDesignPackageV1({ snapshot: JSON.stringify(work), assets: [image] }) : undefined;
        const opened: DesignArtifactEditorOpened = {
            artifactId: 'work', revision: { headerVersion: 1, bodyVersion: 1 }, title: 'Pricing', work, canEdit: true,
            ...(packageBytes ? { media: decodeDesignPackageV1(packageBytes) } : {}),
        };
        let head = opened;
        let rejectEdit: Error | undefined;
        const status = vi.fn();
        const confirm = vi.fn(async () => true);
        const persist = vi.fn();
        // The registered own-Account Action, run against the Artifact boundary: what the mounted press reaches.
        const artifactBoundary = { signal: new AbortController().signal, accountScope: { serverId: 'home', accountId: 'owner' },
            services: { actions: { async execute(id: string, value: unknown, options?: { artifactBinaryTransfer?: NonNullable<
                import('@happier-dev/plugin-sdk/actions').ActionExecutionOptions['artifactBinaryTransfer']> }) {
                if (id === 'artifact.get') {
                    if (packageBytes) options?.artifactBinaryTransfer?.opened?.('work', packageBytes);
                    return { artifact: { artifactId: 'work', header: { kind: work.kind, title: 'Pricing' }, access: 'owner',
                        body: packageBytes ? { mime: DESIGN_PACKAGE_MIME_V1 } : JSON.stringify(head.work), revision: head.revision } };
                }
                if (id !== 'artifact.update') throw new Error(id);
                const destination = value as { uploadHandle?: string; expectedRevision: typeof head.revision; body: string };
                expect(destination.expectedRevision).toEqual(head.revision);
                packageBytes = destination.uploadHandle
                    ? options!.artifactBinaryTransfer!.consume!({ artifactId: 'work', expectedRevision: destination.expectedRevision,
                        uploadHandle: destination.uploadHandle })!.bytes : undefined;
                const media = packageBytes && decodeDesignPackageV1(packageBytes);
                const revision = { ...head.revision, bodyVersion: head.revision.bodyVersion + 1 };
                head = { ...head, work: JSON.parse(media?.snapshot ?? destination.body), media, revision };
                persist();
                return { artifactId: 'work', revision };
            } } } } as unknown as PluginAccountActionContext;
        const executeAction = vi.fn(async (id: string, value: JsonValue, options?: { signal?: AbortSignal }) => {
            if (id === 'discussion.list') return emptyDiscussions;
            if (id === DESIGN_ACTION_IDS.assetsRemoveBackground && infer) {
                return designBackgroundRemovalActions[id].run(value, {
                    ...artifactBoundary, signal: options?.signal ?? artifactBoundary.signal,
                    services: { ...artifactBoundary.services, localInference: { run: infer, async status() { throw new Error('Unexpected status request'); } } },
                } as Parameters<typeof designBackgroundRemovalActions[typeof id]['run']>[1]);
            }
            if (id === DESIGN_ACTION_IDS.viewports) return designActions[id].run(value, artifactBoundary);
            if (id !== DESIGN_ACTION_IDS.edit) throw new Error(id);
            if (rejectEdit) throw rejectEdit;
            const action = designActions[DESIGN_ACTION_IDS.edit];
            if (pluginActionRequiresPresentUserIntent(action, 'ui', value, 'present_user') && !await confirm()) {
                throw new PluginError({ code: PLUGIN_ACTION_CURRENT_INTENT_REJECTED_CODE, message: 'Declined.' });
            }
            return action.run(value, artifactBoundary);
        });
        let detach: (() => void) | undefined;
        onTestFinished(async () => {
            await act(async () => detach?.());
            host.remove();
            vi.unstubAllGlobals();
        });
        const reopen = vi.fn(async () => head);
        await act(async () => { detach = mountDesignEditor({
            element: host, executeAction, signal: new AbortController().signal, serverId: 'home', chrome: 'studio',
            opened, reopen, editorOptions: { initialSelection: { frameId, layerId } }, onStatus: status,
            presentFailure: async error => error.code === 'action_failed' ? 'Your Home cannot be reached.' : undefined,
            ...(browseMedia ? { hostApi: { browseMedia, version: () => ({ apiVersion: '1.9.0', wireVersion: 1, methods: ['browseMedia'] }),
                publishCurrentUiContext: async () => {} } as unknown as NonNullable<Parameters<typeof mountDesignEditor>[0]['hostApi']> } : {}),
        }); });
        const key = (key: string, modifiers: KeyboardEventInit = {}, target: EventTarget = host.querySelector('.dce')!) => {
            const event = new KeyboardEvent('keydown', { key, bubbles: true, composed: true, cancelable: true, ...modifiers });
            target.dispatchEvent(event);
            return event.defaultPrevented;
        };
        const clipboard = (type: 'copy' | 'paste', data: Map<string, string>, files: File[] = [], target: EventTarget = host.querySelector('.dce')!) => {
            const event = new Event(type, { bubbles: true, composed: true, cancelable: true });
            Object.defineProperty(event, 'clipboardData', { value: {
                files, getData: (format: string) => data.get(format) ?? '',
                setData: (format: string, text: string) => data.set(format, text),
            } });
            target.dispatchEvent(event);
            return event.defaultPrevented;
        };
        return { host, executeAction, frameId, layerId, key, clipboard, status, confirm, persist, reopen, nodes: () => head.work.frames[frameId]!.layerTree.nodes,
            editFromAnotherStudio: async (operations: unknown) => designActions[DESIGN_ACTION_IDS.edit].run({
                ref: { serverId: 'home', artifactId: 'work' }, frameId, expectedRevision: head.revision,
                expectedFrameRevision: head.work.frames[frameId]!.frameRevision, mutationId: 'other-studio', operations,
            }, artifactBoundary),
            media: () => head.media, scene: () => head.work, called: () => executeAction.mock.calls.map(([id]) => id),
            conflict: (error?: Error) => { rejectEdit = error ?? new Error('The Design work changed.'); }, recover: () => { rejectEdit = undefined; }, writes: () => executeAction.mock.calls.filter(([id]) => id === DESIGN_ACTION_IDS.edit) };
    }

    it('uses the saved viewport revision for the next layer edit without reopening the Work', async () => {
        const f = await studio({ viewportId: 'mobile' });
        const button = (label: string) => [...f.host.querySelectorAll('button')]
            .find(item => (item.getAttribute('aria-label') ?? item.textContent?.trim()) === label)!;
        await act(async () => button('Pricing: rename or link to a Project').click());
        await act(async () => button('Viewports…').click());
        const type = (input: HTMLInputElement, value: string) => {
            Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(input, value);
            input.dispatchEvent(new Event('input', { bubbles: true }));
        };
        const add = f.host.querySelector<HTMLFormElement>('form[aria-label="Add a size"]')!;
        await act(async () => {
            type(add.querySelector<HTMLInputElement>('[aria-label="Viewport name"]')!, 'Poster');
            type(add.querySelector<HTMLInputElement>('[aria-label=Width]')!, '1000');
            type(add.querySelector<HTMLInputElement>('[aria-label=Height]')!, '1500');
        });
        await act(async () => add.querySelector<HTMLButtonElement>('button[type=submit]')!.click());
        for (const width of ['420', '440']) {
            await act(async () => button('Edit Mobile').click());
            const edit = f.host.querySelector<HTMLFormElement>('form[aria-label="Edit Mobile"]')!;
            const input = edit.querySelector<HTMLInputElement>('[aria-label=Width]')!;
            await act(async () => type(input, width));
            await act(async () => input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true })));
        }
        await act(async () => button('Delete Poster').click());
        expect(f.persist).toHaveBeenCalledTimes(4);
        expect(f.scene().viewports).toEqual([
            { id: 'desktop', name: 'Desktop', width: 1440, height: 900 },
            { id: 'mobile', name: 'Mobile', width: 440, height: 844 },
        ]);
        expect(f.scene().frames[f.frameId]!.frameRevision).toBe(4);
        expect(f.scene().frames.welcome!.frameRevision).toBe(1);
        expect(button('Edit Poster')).toBeUndefined();
        await act(async () => button('Pricing: rename or link to a Project').click());
        await act(async () => { expect(f.key('d', { metaKey: true })).toBe(true); });
        expect(f.writes()).toHaveLength(1);
        expect(f.writes()[0]![1]).toMatchObject({ expectedRevision: { headerVersion: 1, bodyVersion: 5 }, expectedFrameRevision: 4 });
        expect(f.persist).toHaveBeenCalledTimes(5);
        expect(f.scene().frames[f.frameId]!.frameRevision).toBe(6);
        expect(f.reopen, 'confirmed edits must not fetch the Work package again').not.toHaveBeenCalled();
    });

    it('duplicates a subtree with stable IDs, deletes that selection, and replays acknowledged undo and redo', async () => {
        const f = await studio();
        const original = Object.keys(f.nodes());
        await act(async () => { expect(f.key('d', { metaKey: true })).toBe(true); });
        const duplicated = Object.keys(f.nodes());
        expect(duplicated.length).toBeGreaterThan(original.length);
        await act(async () => { f.key('Backspace'); });
        expect(Object.keys(f.nodes())).toEqual(original);
        await act(async () => { f.key('z', { ctrlKey: true }); });
        expect(Object.keys(f.nodes()).sort()).toEqual(duplicated.sort());
        await act(async () => { f.key('z', { ctrlKey: true, shiftKey: true }); });
        expect(Object.keys(f.nodes())).toEqual(original);
        expect(f.writes()).toHaveLength(4);
    });

    it('keeps flow offsets cumulative and undoes and redoes the resulting style batch', async () => {
        const f = await studio();
        const layer = () => [...f.host.querySelectorAll<HTMLElement>('[data-dce-placement]')]
            .map(host => host.shadowRoot?.querySelector(`[data-sc-layer="${f.layerId}"]`))
            .find(Boolean)!;
        const drag = () => {
            const node = layer();
            for (const [type, x, y] of [['pointerdown', 20, 20], ['pointermove', 30, 25], ['pointerup', 30, 25]] as const) {
                node.dispatchEvent(new MouseEvent(type, { bubbles: true, composed: true, clientX: x, clientY: y, altKey: true }));
            }
        };
        await act(async () => drag());
        const afterFirst = f.nodes()[f.layerId]!;
        await act(async () => drag());
        const afterSecond = f.nodes()[f.layerId]!;
        expect(afterSecond).toMatchObject({ styles: { transform: 'rotate(15deg) scale(1.2)' } });
        expect(afterSecond).not.toEqual(afterFirst);
        const firstStyles = (afterFirst.kind === 'element' ? afterFirst.styles.translate : '')!.split(' ').map(value => parseFloat(value));
        const secondStyles = (afterSecond.kind === 'element' ? afterSecond.styles.translate : '')!.split(' ').map(value => parseFloat(value));
        expect(secondStyles[0]! - firstStyles[0]!).toBeCloseTo(firstStyles[0]! - 12);
        expect(secondStyles[1]! - firstStyles[1]!).toBeCloseTo(firstStyles[1]! - 3);
        await act(async () => { f.key('z', { ctrlKey: true }); });
        expect(f.nodes()[f.layerId]).toEqual(afterFirst);
        await act(async () => { f.key('y', { ctrlKey: true }); });
        expect(f.nodes()[f.layerId]).toEqual(afterSecond);
    });

    it('invalidates history on conflict and clears redo after a fresh edit', async () => {
        const f = await studio();
        await act(async () => { f.key('d', { ctrlKey: true }); });
        await act(async () => { f.key('z', { ctrlKey: true }); });
        await act(async () => { f.key('Delete'); });
        await act(async () => { f.key('y', { ctrlKey: true }); });
        expect(f.writes()).toHaveLength(3);
        f.conflict();
        await act(async () => { f.key('z', { ctrlKey: true }); });
        expect(f.status).toHaveBeenLastCalledWith('The Design work changed.');
        await act(async () => { f.key('z', { ctrlKey: true }); });
        expect(f.writes()).toHaveLength(4);
    });

    it('copies and pastes layers, imports HTML/SVG/plain text, and refuses an unsafe fragment', async () => {
        const f = await studio();
        const copied = new Map<string, string>();
        expect(f.clipboard('copy', copied)).toBe(true);
        expect(copied.get('text/html')).toContain('Start a Team');
        const original = Object.keys(f.nodes()).length;
        await act(async () => { f.clipboard('paste', copied); });
        expect(Object.keys(f.nodes()).length).toBeGreaterThan(original);
        for (const [format, value] of [
            ['text/html', '<html><body><!--StartFragment--><section><p>Imported</p></section><!--EndFragment--></body></html>'],
            ['text/plain', '<svg viewBox="0 0 10 10"><path d="M0 0L10 10"/></svg>'],
            ['text/plain', '2 < 3'],
        ] as const) {
            await act(async () => { f.clipboard('paste', new Map([[format, value]])); });
        }
        expect(Object.values(f.nodes())).toEqual(expect.arrayContaining([
            expect.objectContaining({ tag: 'section' }), expect.objectContaining({ namespace: 'svg', tag: 'path' }),
            expect.objectContaining({ kind: 'text', text: '2 < 3' }),
        ]));
        await act(async () => { f.clipboard('paste', new Map([['text/html', '<svg><path d="M0 0" onload="alert(1)"/></svg>']])); });
        expect(f.writes()).toHaveLength(4);
        expect(f.status).toHaveBeenLastCalledWith(expect.stringMatching(/paste/i));
    });

    it('saves another layer during background removal and keeps it through cutout Undo', async () => {
        const gif = Uint8Array.from(atob('R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7'), char => char.charCodeAt(0));
        const source = createDesignPackageAssetV1('image/gif', gif);
        const cutout = createDesignPackageAssetV1('image/png', png);
        const inference = Promise.withResolvers<void>();
        const started = vi.fn();
        const f = await studio({ image: source, infer: async () => {
            started();
            await inference.promise;
            return { image: { mimeType: 'image/png', bytes: png } };
        } });
        const otherLayerId = layerIdByName(f.scene(), f.frameId, 'Start a Team');
        await act(async () => [...f.host.querySelectorAll<HTMLButtonElement>('.dce-itabs button')]
            .find(tab => tab.textContent === 'Style')!.click());
        const remove = [...f.host.querySelectorAll('button')].find(button => button.textContent?.trim() === 'Remove background')!;
        try {
            await act(async () => remove.click());
            expect(started).toHaveBeenCalledOnce();
            const otherLayer = [...f.host.querySelectorAll('[data-dce-placement]')]
                .map(placement => placement.shadowRoot?.querySelector(`[data-sc-layer="${otherLayerId}"]`)).find(Boolean)!;
            await act(async () => otherLayer.dispatchEvent(new MouseEvent('pointerdown', { bubbles: true, composed: true, buttons: 1 })));
            await act(async () => { expect(f.key('Delete')).toBe(true); });
            expect(f.nodes()[otherLayerId]).toBeUndefined();
            expect(f.nodes()[f.layerId]).toMatchObject({ assetId: source.assetId });
            await act(async () => inference.resolve());
            expect(f.nodes()[otherLayerId]).toBeUndefined();
            expect(f.nodes()[f.layerId]).toMatchObject({ assetId: cutout.assetId });
            expect(f.status).toHaveBeenLastCalledWith('Background removed.', { label: 'Undo', run: expect.any(Function) });
            const undo = f.status.mock.lastCall![1] as { run(): Promise<void> };
            await act(async () => undo.run());
            expect(f.nodes()[f.layerId]).toMatchObject({ assetId: source.assetId });
            expect(f.nodes()[otherLayerId]).toBeUndefined();
        } finally {
            await act(async () => inference.resolve());
        }
    });

    it('reapplies a refused layer edit onto the saved changes from another Studio', async () => {
        const f = await studio();
        const otherLayerId = Object.entries(f.nodes()).find(([id, node]) => id !== f.layerId && node.kind === 'element'
            && !node.children.includes(f.layerId))![0];
        await f.editFromAnotherStudio([{ op: 'set_styles', nodeId: otherLayerId, styles: { color: '#243b53' } }]);
        await act(async () => { expect(f.key('Delete')).toBe(true); });
        expect(f.nodes()[f.layerId]).toBeDefined();
        expect(f.status).toHaveBeenLastCalledWith(expect.any(String), { label: 'Retry', run: expect.any(Function) });

        const retry = f.status.mock.lastCall![1] as { run(): Promise<void> };
        await act(async () => retry.run());
        expect(f.nodes()[f.layerId]).toBeUndefined();
        expect(f.nodes()[otherLayerId]).toMatchObject({ styles: { color: '#243b53' } });
        expect(f.status).toHaveBeenLastCalledWith('');
    });

    it('says why an edit failed and Retry saves the same edit', async () => {
        const f = await studio();
        const before = Object.keys(f.nodes()).length;
        f.conflict(new PluginError({ code: 'action_failed' }));
        await act(async () => { f.clipboard('paste', new Map([['text/html', '<section><p>Imported</p></section>']])); });
        expect(Object.keys(f.nodes())).toHaveLength(before);
        expect(f.status).toHaveBeenLastCalledWith('Your Home cannot be reached.', { label: 'Retry', run: expect.any(Function) });
        const retry = f.status.mock.lastCall![1] as { run(): Promise<void> };
        f.recover();
        await act(async () => retry.run());
        expect(Object.values(f.nodes())).toContainEqual(expect.objectContaining({ tag: 'section' }));
        expect(f.status).toHaveBeenLastCalledWith('');
    });

    it('commits two selected editable SVGs in one Work edit', async () => {
        const f = await studio();
        const panel = await openInsertPanel(f.host, 'uploads');
        await act(async () => insertChoice(panel, 'Import assets').click());

        const chooser = f.host.querySelector<HTMLInputElement>('input[aria-label="Import assets"]')!;
        const images = [
            ['mark.svg', '<svg viewBox="0 0 10 10"><circle cx="5" cy="5" r="4"/></svg>'],
            ['badge.svg', '<svg viewBox="0 0 10 10"><ellipse cx="5" cy="5" rx="4" ry="3"/></svg>'],
        ] as const;
        const files = images.map(([name, svg]) => {
            const file = new File([svg], name, { type: 'image/svg+xml' });
            Object.defineProperty(file, 'arrayBuffer', { value: async () => new TextEncoder().encode(svg).buffer });
            return file;
        });
        Object.defineProperty(chooser, 'files', { configurable: true, value: files });
        await act(async () => { chooser.dispatchEvent(new Event('change', { bubbles: true })); });
        const preview = f.host.querySelector<HTMLElement>('[aria-label="Import preview"]')!;
        await act(async () => f.host.querySelector<HTMLInputElement>('input[type=radio][value=editable]')!.click());
        const submit = [...preview.querySelectorAll('button')].find(button => button.textContent === 'Import into design')!;
        await act(async () => submit.click());

        expect(Object.values(f.nodes())).toEqual(expect.arrayContaining([
            expect.objectContaining({ kind: 'element', namespace: 'svg', tag: 'circle' }),
            expect.objectContaining({ kind: 'element', namespace: 'svg', tag: 'ellipse' }),
        ]));
        expect(f.persist).toHaveBeenCalledTimes(1);
        expect(f.writes()).toHaveLength(1);
    });

    it('commits a raster image and its following editable SVG in one Work edit', async () => {
        const f = await studio();
        const panel = await openInsertPanel(f.host, 'uploads');
        await act(async () => insertChoice(panel, 'Import assets').click());

        const chooser = f.host.querySelector<HTMLInputElement>('input[aria-label="Import assets"]')!;
        const svg = '<svg viewBox="0 0 10 10"><circle cx="5" cy="5" r="4"/></svg>';
        const editable = new File([svg], 'mark.svg', { type: 'image/svg+xml' });
        Object.defineProperty(editable, 'arrayBuffer', { value: async () => new TextEncoder().encode(svg).buffer });
        Object.defineProperty(chooser, 'files', { configurable: true, value: [imageFile(png), editable] });
        await act(async () => { chooser.dispatchEvent(new Event('change', { bubbles: true })); });
        const preview = f.host.querySelector<HTMLElement>('[aria-label="Import preview"]')!;
        await act(async () => f.host.querySelector<HTMLInputElement>('input[type=radio][value=editable]')!.click());
        const submit = [...preview.querySelectorAll('button')].find(button => button.textContent === 'Import into design')!;
        await act(async () => submit.click());

        expect(Object.values(f.nodes())).toEqual(expect.arrayContaining([
            expect.objectContaining({ kind: 'element', namespace: 'html', tag: 'img', assetId: expect.any(String) }),
            expect.objectContaining({ kind: 'element', namespace: 'svg', tag: 'circle' }),
        ]));
        expect([...f.media()!.assets.values()].map(asset => asset.bytes)).toEqual([png]);
        expect(f.persist).toHaveBeenCalledTimes(1);
        expect(f.writes()).toHaveLength(1);
    });

    it('leaves shortcuts and clipboard native inside a shadow-root editable control', async () => {
        const f = await studio();
        const host = f.host.querySelector('.dce')!.appendChild(document.createElement('div'));
        const input = host.attachShadow({ mode: 'open' }).appendChild(document.createElement('textarea'));
        expect(f.key('d', { ctrlKey: true }, input)).toBe(false);
        expect(f.key('Backspace', {}, input)).toBe(false);
        expect(f.clipboard('copy', new Map(), [], input)).toBe(false);
        expect(f.clipboard('paste', new Map([['text/plain', 'Native']]), [], input)).toBe(false);
        expect(f.writes()).toHaveLength(0);
    });

    it('drives Undo and Redo from the band buttons as acknowledged history allows', async () => {
        const f = await studio();
        const band = (name: string) => f.host.querySelector<HTMLButtonElement>(`.dce-band button[aria-label="${name}"]`)!;
        expect(band('Undo').disabled).toBe(true);
        expect(band('Redo').disabled).toBe(true);
        const original = Object.keys(f.nodes());
        await act(async () => { f.key('d', { ctrlKey: true }); });
        const duplicated = Object.keys(f.nodes());
        expect(band('Undo').disabled).toBe(false);
        await act(async () => band('Undo').click());
        expect(Object.keys(f.nodes())).toEqual(original);
        expect(band('Undo').disabled).toBe(true);
        expect(band('Redo').disabled).toBe(false);
        await act(async () => band('Redo').click());
        expect(Object.keys(f.nodes()).sort()).toEqual(duplicated.sort());
        expect(f.writes()).toHaveLength(3);
    });

    it('inserts a shape and a chosen image from the Insert panel through the layer edit Action', async () => {
        const f = await studio();
        const insert = async (name: string) => {
            const panel = await openInsertPanel(f.host, 'icons');
            await act(async () => insertChoice(panel, name).click());
        };
        await act(async () => { f.key('Escape'); });
        await insert('Rectangle');
        expect(Object.values(f.nodes())).toContainEqual(expect.objectContaining({
            tag: 'div', attributes: { 'data-name': 'Rectangle' }, styles: expect.objectContaining({ width: '160px', height: '100px' }),
        }));
        const chooser = (await openInsertPanel(f.host, 'uploads')).querySelector<HTMLInputElement>('input[type="file"][aria-label="Insert image"]')!;
        const svg = '<svg viewBox="0 0 10 10"><rect width="4" height="4"/></svg>';
        const file = new File([svg], 'shape.svg', { type: 'image/svg+xml' });
        Object.defineProperty(file, 'arrayBuffer', { value: async () => new TextEncoder().encode(svg).buffer });
        Object.defineProperty(chooser, 'files', { configurable: true, value: [file] });
        await act(async () => { chooser.dispatchEvent(new Event('change', { bubbles: true })); });
        expect(Object.values(f.nodes()).some(node => node.kind === 'element' && node.namespace === 'svg' && node.tag === 'rect')).toBe(true);
        expect(f.writes()).toHaveLength(2);
    });

    it('inserts a chosen SVG File through the sanitizer and the layer edit Action', async () => {
        const f = await studio();
        const svg = '<svg viewBox="0 0 10 10"><circle r="4"/></svg>';
        const file = new File([svg], 'shape.svg', { type: 'image/svg+xml' });
        Object.defineProperty(file, 'arrayBuffer', { value: async () => new TextEncoder().encode(svg).buffer });
        await act(async () => { f.clipboard('paste', new Map(), [file]); });
        expect(Object.values(f.nodes()).some(node => node.kind === 'element' && node.namespace === 'svg' && node.tag === 'circle')).toBe(true);
        expect(f.writes()).toHaveLength(1);
    });
    it('H-R4-1 saves raster bytes and the img layer in one own-Account Design edit', async () => {
        const f = await studio();
        vi.stubGlobal('URL', Object.assign(class extends URL {}, {
            createObjectURL: () => 'blob:design-test-image',
            revokeObjectURL: () => {},
        }));
        await act(async () => { f.clipboard('paste', new Map(), [imageFile(png)]); });
        const asset = [...f.media()!.assets.values()][0]!;
        expect(asset.bytes).toEqual(png);
        expect(f.scene().assets).toContain(asset.assetId);
        expect(Object.values(f.nodes())).toContainEqual(expect.objectContaining({ tag: 'img', assetId: asset.assetId }));
        // The guest never writes the Artifact itself: that host write is the one that asked for approval.
        expect(f.called().filter(id => id.startsWith('artifact.'))).toEqual([]);
        expect(f.writes()).toHaveLength(1);
        await act(async () => { f.clipboard('paste', new Map(), [imageFile(Uint8Array.of(1, 2, 3))]); });
        expect(f.writes()).toHaveLength(1);
        expect(f.status).toHaveBeenLastCalledWith('The image does not match its file type.');
    });

    it('replaces image bytes and layer in one Work write and replays the acknowledged swap', async () => {
        const gif = Uint8Array.from(atob('R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7'), char => char.charCodeAt(0));
        const previous = createDesignPackageAssetV1('image/gif', gif);
        vi.stubGlobal('URL', Object.assign(class extends URL {}, {
            createObjectURL: () => 'blob:design-test-image',
            revokeObjectURL: () => {},
        }));
        const f = await studio({ image: previous });
        const before = f.scene().frames[f.frameId]!.layerTree;
        await act(async () => [...f.host.querySelectorAll<HTMLButtonElement>('.dce-itabs button')]
            .find(tab => tab.textContent === 'Style')!.click());
        const select = async (bytes: Uint8Array<ArrayBuffer>) => {
            await act(async () => f.host.querySelector<HTMLButtonElement>('button[aria-label="Replace image"]')!.click());
            const picker = f.host.querySelector<HTMLInputElement>('.dci input[aria-label="Replace image file"]')!;
            Object.defineProperty(picker, 'files', { configurable: true, value: [imageFile(bytes)] });
            await act(async () => { picker.dispatchEvent(new Event('change', { bubbles: true })); });
        };
        await select(png);
        const added = createDesignPackageAssetV1('image/png', png);
        expect(f.writes().map(([, value]) => value)).toEqual([expect.objectContaining({
            operations: [{ op: 'set_asset', nodeId: f.layerId, assetId: added.assetId }],
            image: { mime: 'image/png', data: expect.any(String) },
        })]);
        expect(f.persist).toHaveBeenCalledTimes(1);
        const replaced = f.scene().frames[f.frameId]!.layerTree;
        expect(replaced).toEqual({ ...before, nodes: { ...before.nodes, [f.layerId]: { ...before.nodes[f.layerId], assetId: added.assetId } } });
        expect(f.media()!.assets.get(added.assetId)?.bytes).toEqual(png);
        expect(f.confirm).not.toHaveBeenCalled();
        const drawnImage = () => [...f.host.querySelectorAll('[data-dce-placement]')]
            .map(placement => placement.shadowRoot?.querySelector<HTMLImageElement>(`[data-sc-layer="${f.layerId}"]`))
            .find(Boolean);
        expect(drawnImage()?.src).toMatch(/^data:image\/png;base64,/u);
        await act(async () => { f.key('z', { ctrlKey: true }); });
        expect(f.scene().frames[f.frameId]!.layerTree).toEqual(before);
        expect(f.media()!.assets.get(previous.assetId)?.bytes).toEqual(gif);
        expect(drawnImage()?.src).toMatch(/^data:image\/gif;base64,/u);
        await act(async () => { f.key('y', { ctrlKey: true }); });
        expect(f.scene().frames[f.frameId]!.layerTree).toEqual(replaced);
        await select(Uint8Array.of(1, 2, 3));
        expect(f.persist).toHaveBeenCalledTimes(3);
        expect(f.scene().frames[f.frameId]!.layerTree).toEqual(replaced);
    });

    it('replaces a content-only image from a source in one Undo step, swapping its credit and keeping everything else', async () => {
        const previous = createDesignPackageAssetV1('image/gif', Uint8Array.from(atob('R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7'), char => char.charCodeAt(0)));
        const browseMedia = (async (request: { op: string; kinds?: string[]; kind?: string }) => {
            if (request.op === 'sources') return { kind: 'sources', sources: [{ sourceId: 'happier.pexels', kind: 'photo', name: 'Pexels', delivery: 'copied' },
                { sourceId: 'packs', kind: 'sticker', name: 'Stickers', delivery: 'copied', offline: true }].filter(source => request.kinds!.includes(source.kind)) };
            if (request.op === 'search') return { kind: 'results', items: [{ itemRef: 'one', label: request.kind === 'photo' ? 'City at night' : 'Red ship' }] };
            return request.kind === 'photo'
                ? { kind: 'bytes', mediaType: 'image/png', contentBase64: btoa(String.fromCharCode(...png)),
                    rights: { label: 'Pexels License', termsUrl: 'https://www.pexels.com/license/' },
                    credit: { text: 'Marco Silva on Pexels', url: 'https://www.pexels.com/@marco/' } }
                : { kind: 'bytes', mediaType: 'image/svg+xml', contentBase64: btoa('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 2 2"><path d="M0 0h2v2z"/></svg>'),
                    rights: { label: 'CC0' }, credit: null };
        }) as unknown as NonNullable<NonNullable<Parameters<typeof studio>[0]>['browseMedia']>;
        const f = await studio({ image: previous, browseMedia });
        const before = f.nodes()[f.layerId]!;
        await act(async () => [...f.host.querySelectorAll<HTMLButtonElement>('.dce-itabs button')].find(tab => tab.textContent === 'Style')!.click());
        const replaceWith = async (category: 'photos' | 'stickers', name: string) => {
            await act(async () => f.host.querySelector<HTMLButtonElement>('button[aria-label="Replace image"]')!.click());
            const panel = await openInsertPanel(f.host, category);
            const choice = await vi.waitFor(() => insertChoice(panel, name));
            await act(async () => choice.click());
            await vi.waitFor(() => expect(f.host.querySelector('.dci')).toBeNull());
        };
        await replaceWith('photos', 'City at night');
        const photo = f.nodes()[f.layerId]!;
        if (before.kind !== 'element' || photo.kind !== 'element') throw new Error('Expected the image');
        const photoAssetId = createDesignPackageAssetV1('image/png', png).assetId;
        expect(photo).toEqual({ ...before, assetId: photoAssetId,
            attributes: { ...before.attributes, 'data-design-credit': 'Marco Silva on Pexels', 'data-design-media-provider': 'happier.pexels',
                'data-design-credit-url': 'https://www.pexels.com/@marco/', 'data-design-rights': 'Pexels License',
                'data-design-rights-url': 'https://www.pexels.com/license/', 'data-design-credit-asset': photoAssetId } });
        const attributionLinks = () => [...f.host.querySelectorAll('[data-dce-placement]')]
            .flatMap(placement => [...placement.shadowRoot?.querySelectorAll('figcaption a') ?? []])
            .map(link => [link.textContent, link.getAttribute('href')]);
        expect(attributionLinks()).toContainEqual(['Marco Silva on Pexels', 'https://www.pexels.com/@marco/']);
        expect(attributionLinks()).toContainEqual(['Pexels License', 'https://www.pexels.com/license/']);
        expect(f.persist).toHaveBeenCalledTimes(1);
        // A sticker with no credit leaves none of the photo's behind.
        await replaceWith('stickers', 'Red ship');
        const sticker = f.nodes()[f.layerId]!;
        if (sticker.kind !== 'element') throw new Error('Expected the image');
        expect(sticker.styles).toEqual(before.styles);
        expect(sticker.attributes).toMatchObject({ alt: 'Dunes', 'data-name': 'Hero image', 'data-design-lock': 'content' });
        expect(sticker.attributes).not.toHaveProperty('data-design-credit');
        expect(sticker.attributes).not.toHaveProperty('data-design-credit-url');
        expect(sticker.attributes).not.toHaveProperty('data-design-rights-url');
        expect(sticker.attributes).toHaveProperty('data-design-rights', 'CC0');
        expect(attributionLinks()).not.toContainEqual(['Marco Silva on Pexels', 'https://www.pexels.com/@marco/']);
        expect(f.persist).toHaveBeenCalledTimes(2);
        await act(async () => { f.key('z', { ctrlKey: true }); });
        expect(f.nodes()[f.layerId]).toEqual(photo);
        await act(async () => { f.key('z', { ctrlKey: true }); });
        expect(f.nodes()[f.layerId]).toEqual(before);
        expect(f.confirm).not.toHaveBeenCalled();
    });

    it('unlocks on the person\'s press, and undoes and redoes it, without a second question', async () => {
        const f = await studio({ locked: true });
        const before = f.nodes()[f.layerId];
        await act(async () => [...f.host.querySelectorAll<HTMLButtonElement>('button')].find(button => button.textContent === 'Unlock')!.click());
        const unlocked = f.nodes()[f.layerId];
        expect(unlocked).not.toEqual(before);
        await act(async () => { f.key('z', { ctrlKey: true }); });
        expect(f.nodes()[f.layerId]).toEqual(before);
        await act(async () => { f.key('y', { ctrlKey: true }); });
        expect(f.nodes()[f.layerId]).toEqual(unlocked);
        expect(f.confirm).not.toHaveBeenCalled();
    });

    it('waits for an edit that is still being saved before it checks the frame for export', async () => {
        const f = await studio({ locked: true });
        const run = f.executeAction.getMockImplementation()!;
        let save!: () => void;
        const saving = new Promise<void>(resolve => { save = resolve; });
        const checked: JsonValue[] = [];
        f.executeAction.mockImplementation(async (id, value) => {
            if (id === DESIGN_ACTION_IDS.lint) {
                checked.push(value);
                return { issues: [], summary: { errors: 0, warnings: 0 } };
            }
            if (id === DESIGN_ACTION_IDS.edit) await saving;
            return run(id, value);
        });
        const press = (label: string) => act(async () => [...f.host.querySelectorAll<HTMLButtonElement>('button')]
            .find(button => button.textContent?.trim() === label || button.getAttribute('aria-label') === label)!.click());
        await press('Unlock');
        await press('Export / Code');
        await press('Image');
        await press('Run checks');
        expect(checked).toHaveLength(0);
        await act(async () => { save(); await saving; });
        await vi.waitFor(() => expect(checked).toEqual([expect.objectContaining({ revision: { headerVersion: 1, bodyVersion: 2 } })]));
        expect(f.host.textContent).not.toContain('Save the current Design changes');
    });

    it('submits a parameterized repository Work from Studio Fill using the template Action contract', async () => {
        vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
        const host = document.createElement('div');
        document.body.appendChild(host);
        const lifetime = new AbortController();
        const ref = { kind: 'repo' as const, workspaceId: 'site', machineId: 'laptop', path: '.happier/designs/launch/work.json' };
        const work = DesignWorkV1Schema.parse({
            v: 1,
            kind: 'design_work.v1',
            roots: ['pricing-page'],
            nodes: { 'pricing-page': { kind: 'frame', title: 'Pricing', children: [] } },
            frames: {
                'pricing-page': {
                    frameId: 'pricing-page', frameRevision: 1, styles: {}, stylesheet: '',
                    layerTree: importDesignHtml('<h1 data-design-param="headline">Before</h1>'),
                },
            },
            viewports: [],
            assets: [],
            themeModes: [],
            parameters: [{ key: 'headline', label: 'Headline', kind: 'text', defaultValue: 'Launch' }],
        });
        const repoSaveBasis = {
            manifestHash: 'a'.repeat(64),
            files: { 'frames/pricing.html': '1'.repeat(64) },
        };
        const updatedBasis = {
            manifestHash: 'b'.repeat(64),
            files: { 'frames/pricing.html': '2'.repeat(64) },
        };
        const repoTokenModes = [
            { id: 'light', name: 'Light', kind: 'light' as const, tokens: { '--bg': '#ffffff' } },
            { id: 'dark', name: 'Dark', kind: 'dark' as const, tokens: { '--bg': '#111111' } },
        ];
        const statuses: string[] = [];
        const save = vi.fn(async () => ({ repoSaveBasis: updatedBasis, frameRevisions: {} }));
        const actionContext = {
            accountScope: { serverId: 'home', accountId: 'designer' },
            signal: lifetime.signal,
            services: { actions: { async execute(action: { localId: string }, value: unknown) {
                if (action.localId === DESIGN_ACTION_IDS.repoRead) {
                    return { ref, title: 'Pricing', work, repoSaveBasis, diagnostics: [] };
                }
                expect(action.localId).toBe(DESIGN_ACTION_IDS.repoSave);
                expect(value).toMatchObject({ ref, repoSaveBasis, title: 'Launch' });
                return save();
            } } },
        } as unknown as PluginAccountActionContext;
        const executeAction = vi.fn(async (id: string, value: JsonValue) => {
            if (id === DESIGN_ACTION_IDS.templateApply) {
                return designActions[DESIGN_ACTION_IDS.templateApply].run(value, actionContext);
            }
            return {};
        });
        let detach: (() => void) | undefined;
        onTestFinished(async () => {
            await act(async () => detach?.());
            lifetime.abort();
            host.remove();
            vi.unstubAllGlobals();
        });
        await act(async () => {
            detach = mountDesignEditor({
                element: host,
                executeAction,
                signal: lifetime.signal,
                serverId: 'home',
                chrome: 'studio',
                onStatus(message) { statuses.push(message); },
                opened: {
                    ref,
                    repoSaveBasis,
                    work,
                    title: 'Pricing',
                    canEdit: true,
                    diagnostics: [],
                    repoTokenModes,
                    breakpointProjection: { breakpoints: [1440, 390], personalBreakpoints: [] },
                },
            });
        });

        // Linked repo Light/Dark modes appear in the Studio ModeSwitch even when local work.themeModes is empty.
        const modeGroup = host.querySelector('[role="radiogroup"][aria-label="Mode"]');
        expect(modeGroup).not.toBeNull();
        expect(modeGroup?.querySelector('button[aria-label="Light"]')).not.toBeNull();
        expect(modeGroup?.querySelector('button[aria-label="Dark"]')).not.toBeNull();

        // Fill button is available for parameterized repo-backed Works (not Artifact-only).
        const fillButton = [...host.querySelectorAll<HTMLButtonElement>('button')].find(
            button => button.textContent?.trim() === 'Fill',
        );
        expect(fillButton).toBeDefined();
        await act(async () => fillButton!.click());
        const create = [...host.querySelectorAll<HTMLButtonElement>('button')].find(
            button => button.textContent?.trim() === 'Create design',
        );
        expect(create?.disabled, host.querySelector('[role=alert]')?.textContent ?? '').toBe(false);
        await act(async () => create!.click());
        expect(executeAction).toHaveBeenCalledWith(
            DESIGN_ACTION_IDS.templateApply, expect.objectContaining({ ref, repoSaveBasis }), expect.anything(),
        );
        expect(statuses.at(-1)).toBe('Updated Launch.');
        expect(save).toHaveBeenCalledOnce();
    });

});
