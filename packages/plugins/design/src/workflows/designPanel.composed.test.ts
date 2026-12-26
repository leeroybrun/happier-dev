// @vitest-environment node
import { createHash, randomUUID } from 'node:crypto';
import type { z } from 'zod/v4';
import { act } from 'react';
import { ActionsSettingsV1Schema } from '@happier-dev/protocol/actions';
import { ActionApprovalRequestCreatedResultSchema } from '@happier-dev/protocol/actions/actionExecutionResult';
import { projectSessionBoardActionFailureV1 } from '@happier-dev/protocol/sessions/board/actions';
import { buildWorkflowActionContext } from '../../../../../apps/cli/src/daemon/workflows/workflowActionContext';
import { installBrowserRuntimeForTests } from '../../../../../apps/ui/sources/dev/testkit/harness/browserRuntimeHarness';
import { expect, it, onTestFinished, vi } from 'vitest';
import { readWorkflowCanvasDiscussionAdmission } from '../../../../../apps/cli/src/daemon/workflows/workflowActionAdmission';
import { ExecutionRunStartRequestSchema } from '@happier-dev/protocol/execution/runs/startRequest';
import { withExecutionRunStartFailureDetails } from '@happier-dev/protocol/execution/runs/responseSchemas';
import { MAX_AUTOMATION_MATERIALIZED_INPUT_UTF8_BYTES as workflowPromptBudget } from '@happier-dev/protocol/automations/automationStoredContentEnvelopeV1';
import { createTargetActionApprovalDecision } from '@happier-dev/protocol/actions/targetActionApprovalDecision';
import { type TargetActionApprovalRequestV1, TARGET_ACTION_APPROVAL_LIMITS_V1 } from '@happier-dev/protocol/approvals/targetActionApprovalRequestV1';
import { admitTargetActionApprovalTransition } from '@happier-dev/protocol/approvals/targetActionApprovalRequestTransition';
import {
    createActionExecutor,
    createWorkflowAccountRunActionOwner,
    admitWorkflowProjectWorkspace,
    type ActionExecutorContext,
    type ActionExecutorDeps,
    actionSpecToActionDefinitionV1,
    freezeWorkflowActionContractV1,
    ACTION_INVOKE_ACTION_ID_V1,
    ActionIdSchema,
    getActionSpec,
    StrictJsonValueSchema,
    PluginPortableReleaseManifestV1Schema,
    createSessionBoardFailureV1,
    SessionBoardItemUpsertInputV1Schema,
    applySessionBoardItemPlacementV1,
    resolveSessionBoardItemPlacementDestinationV1,
    resolveConfiguredWidgetInputs,
    WorkflowRunStartRequestV1Schema,
    decodeExecutionRunProfileResult,
    validateActionSessionAddressV1,
    normalizePluginWorkflowContributionV1,
    materializeWorkflowAcceptedSnapshotV1,
} from '../../../../../apps/cli/src/plugins/testkit/pluginHostContracts.testkit.js';
import { DiscussionCreateInputV1Schema, SESSION_BOARD_ACTION_IDS_V1, WORKFLOW_RUN_GET_ACTION_ID_V1, WORKFLOW_RUN_START_ACTION_ID_V1, type PluginAccountActionContext } from '@happier-dev/plugin-sdk/actions';
import { ArtifactActionInputSchemasV1, DESIGN_WORK_ARTIFACT_KIND_V1 } from '@happier-dev/plugin-sdk/resources';
import { buildAcpPromptContentBlocks } from '../../../../../apps/cli/src/agent/acp/runtime/publicSession/buildAcpPromptContentBlocks';
import { resolveExecutionRunRuntimeBackendTarget } from '../../../../../apps/cli/src/agent/runtime/bridges/executionRun/backendTargets';
import { projectExecutionRunPublicState } from '../../../../../apps/cli/src/agent/runtime/bridges/executionRun/publicState';
import { startExecutionRun } from '../../../../../apps/cli/src/agent/runtime/bridges/executionRun/startExecutionRun';
import { stopExecutionRun } from '../../../../../apps/cli/src/agent/runtime/bridges/executionRun/executionRunStop';
import { sendBackendLongLivedRun } from '../../../../../apps/cli/src/agent/runtime/bridges/executionRun/send/backendLongLivedPrompt';
import { createTestExecutionRunHostRuntime } from '../../../../../apps/cli/src/agent/runtime/bridges/executionRun/testkit';
import type { ExecutionRunState } from '../../../../../apps/cli/src/agent/runtime/bridges/executionRun/executionRunTypes';
import type { ExecutionRunController } from '../../../../../apps/cli/src/agent/executionRuns/controllers/types';
import { VoiceAgentManager } from '../../../../../apps/cli/src/agent/voice/agent/VoiceAgentManager';
import { createNativeAgentExecutionRunContextLeaseFactory } from '../../../../../apps/cli/src/agent/runtime/bridges/executionRun/nativeAgentExecutionRun';
import { readExecutionRunWorkflowObservationSink, type ExecutionRunWorkflowObservationSink } from '../../../../../apps/cli/src/agent/runtime/bridges/executionRun/executionRunWorkflowObservation';
import { createUnavailablePluginServices } from '../../../../../apps/cli/src/plugins/runtime/invocation/services/unavailable';
import { formatWorkflowDefinitionRefV1 } from '@happier-dev/plugin-sdk/automations';
import { prepareWorkflowRunStartV1 } from '@happier-dev/protocol/workflows/workflowStartPreparationV1';
import { openWorkflowAcceptedSnapshotStoredEnvelopeV1, parseWorkflowStoredContentEnvelopeV1 } from '@happier-dev/protocol/workflows/workflowStoredContentV1';
import { isPluginError, PluginError } from '@happier-dev/plugin-sdk/errors';
import { createInMemoryWorkflowCoordinatorStore, createTestWorkflowCoordinator } from '../../../../../apps/cli/src/daemon/workflows/workflowCoordinator.testkit';
import { WORKFLOW_CANCEL_REQUESTED_ABORT_REASON } from '../../../../../apps/cli/src/daemon/workflows/coordinator';
import { createWorkflowDetachedExecutionRunStepExecutor } from '../../../../../apps/cli/src/daemon/workflows/executionRunStepExecutor';
import { createCommittedContributedActionSchemaReader, projectDaemonContributedActionDefinition } from '../../../../../apps/cli/src/plugins/runtime/invocation/actions/createCommittedContributedActionDeps';
import { createTargetActionExecutor } from '../../../../../apps/cli/src/plugins/runtime/invocation/actionExecutor';
import { createUnavailablePluginInvocationServiceBinding } from '../../../../../apps/cli/src/plugins/runtime/invocation/services/factory';
import { createTargetActionCurrentIntentAdapter } from '../../../../../apps/cli/src/session/actions/approvals/targetActionCurrentIntent';
import { createCliWidgetInputActionDepsV1 } from '../../../../../apps/cli/src/session/actions/widgetInputActionDeps';
import { readCliWidgetCatalogProjectionV1 } from '../../../../../apps/cli/src/session/actions/widgetCatalogProjection';
import { loadBundledPluginLocatorResult } from '../../../../../apps/cli/src/plugins/projection/registry/builtIn/locators';
import { BUNDLED_FIRST_PARTY_PLUGIN_LOCATORS } from '../../../../../apps/cli/src/plugins/projection/registry/sources/generatedBundledPluginManifests';
import { projectLoadedPluginContributes } from '../../../../../apps/cli/src/plugins/projection/registry/fullProjection';
import { createResolvedContributionRegistry } from '../../../../../apps/cli/src/plugins/projection/registry/createResolvedContributionRegistry';
import { buildPluginProjectionV2 } from '../../../../../apps/cli/src/plugins/projection/registry/projection/v2';
import { createPluginRuntimeOccurrenceId } from '../../../../../apps/cli/src/plugins/runtime/runtimeSlots';

import { DESIGN_ACTION_IDS, DESIGN_PLUGIN_ID } from '../actions/designActionIds.js';
import { resolveDesignRenderScene } from '../render/resolveDesignRenderScene.js';
import { DesignWorkV1Schema } from '../artifacts/designWorkV1.js';
import { createDesignMixFixture, parentMessageRef, pinned, work } from '../../testkit/designMixFixture.js';
import { createSignedJudgeHome } from '../../testkit/signedJudgeHome.js';
import { publishedDiscussions } from '../testkit/publishedDiscussions.js';
import type { PluginUiHostApi } from '@happier-dev/plugin-sdk/ui';
import { mountDesignPageFixture } from '../testkit/mountDesignPageFixture.js';
import { designPanelStartAction } from '../actions/designPanelActions.js';
import { designActions } from '../actions/designActions.js';
import { designPanelResultActions } from '../actions/designPanelResultActions.js';
import { runDesignRenderAction } from '../actions/designRenderActions.js';
import { PLUGIN_MANIFEST } from '../manifest.js';
import { designPlacements, DESIGN_PANEL_CARD_ID } from '../ui/designPage.js';
import { mountDesignPanelWidget } from '../ui/mountDesignPanelWidget.js';
import { designPanelPublication, DESIGN_PANEL_IMPROVE_WORKFLOW, DESIGN_PANEL_WORKFLOW } from './designPanel.js';
import { DESIGN_PANEL_KEEP_BEST_ID, DESIGN_PANEL_PREPARE_DRAFT_ID, designPanelImproveEvaluationProjection, DesignPanelImproveEvaluationSchema, DesignPanelNoteSchema, DesignPanelSummarySchema, projectDesignImprovementRounds } from './designPanelResults.js';

function loadPanelWidgetCandidates() {
    const locator = BUNDLED_FIRST_PARTY_PLUGIN_LOCATORS.find(candidate => candidate.pluginId === DESIGN_PLUGIN_ID);
    if (!locator) throw new Error('Expected the bundled Design plugin');
    const loaded = loadBundledPluginLocatorResult([locator]);
    expect(loaded.pluginFailures).toEqual([]);
    const projection = buildPluginProjectionV2({ generation: 1, registry: createResolvedContributionRegistry(
        { ...projectLoadedPluginContributes({ loadResult: { loadedPlugins: loaded.loadedPlugins, diagnosticsByPluginId: {} },
            admittedGraph: loaded.admittedGraph, provenance: 'first_party' }),
        occurrenceIdsByPluginId: { [DESIGN_PLUGIN_ID]: createPluginRuntimeOccurrenceId(DESIGN_PLUGIN_ID) } },
    ) });
    return readCliWidgetCatalogProjectionV1(projection);
}

it.each([
    { judge: 'absent', allFailed: false },
    { judge: 'arriving', allFailed: false },
    { judge: 'cancelled_while_followed', allFailed: false },
    { judge: 'parts_oversize', allFailed: true },
    { judge: 'parts_near_limit', allFailed: false },
    { judge: 'large_seed', allFailed: false },
    { judge: 'failed', allFailed: false },
    { judge: 'rendered', allFailed: false },
    { judge: 'signed', allFailed: false },
    { judge: 'signed_replay', allFailed: false },
    { judge: 'signed_improve', allFailed: false },
    { judge: 'retained', allFailed: false },
    { judge: 'foreign_reference', allFailed: false },
    { judge: 'unreadable', allFailed: false },
    { judge: 'no_candidates', allFailed: true },
    { judge: 'hallucinated_reference', allFailed: false },
    { judge: 'seed_reference', allFailed: false },
    { judge: 'save_failed', allFailed: false },
    { judge: 'improve', allFailed: false },
    { judge: 'improve_stopped', allFailed: false },
    { judge: 'improve_keeps_first', allFailed: false },
    { judge: 'improve_saves_twice', allFailed: false },
    { judge: 'improve_older_version', allFailed: false },
    { judge: 'improve_structure', allFailed: false },
    { judge: 'improve_sandbox_unavailable', allFailed: false },
    { judge: 'improve_replay_refused', allFailed: false },
    { judge: 'improve_image_requester_refused', allFailed: false },
    { judge: 'improve_save_failed', allFailed: false },
    { judge: 'improve_capture_denied', allFailed: false },
] as const)('publishes the retained variants and handles the $judge judge when allFailed=$allFailed', async ({ judge, allFailed }) => {
    const runId = randomUUID();
    const signedReplay = judge === 'signed_replay';
    const signedImprovement = judge === 'signed_improve';
    const signedHome = judge === 'signed' || signedReplay || signedImprovement ? await createSignedJudgeHome(runId) : undefined;
    const browser = await installBrowserRuntimeForTests({ url: 'https://design.test' });
    onTestFinished(() => browser.restore());
    const workspace = { machineId: signedHome?.machineId ?? 'remote-machine', directory: '/repo', checkoutRootPath: '/repo' };
    const originSessionId = 'coding-session';
    const accountId = signedHome?.accountId ?? 'requester';
    const rendered = judge === 'rendered' || Boolean(signedHome);
    const session = { serverId: 'home', sessionId: originSessionId };
    const target = { ref: { serverId: 'home', artifactId: 'artifact' }, revision: { headerVersion: 1, bodyVersion: signedImprovement ? 1 : 3 },
        frames: [{ frameId: 'hero', frameRevision: 3 }] };
    const lifetime = new AbortController();
    const { signal } = lifetime;
    const revision = 'ssr1.AAAACHN5c3JlY18xAAAAAQ';
    const journal = createInMemoryWorkflowCoordinatorStore();
    async function readInvocations() {
        const opened = await Promise.all(journal.list().map(row => journal.readInvocationBindingRow(row.recordId)));
        const invocationDetails = opened.flatMap(entry => entry ? [{ ...entry, parentRevision: 1 }] : []);
        return { parentRevision: 1, invocations: invocationDetails.map(row => row.index), invocationDetails };
    }
    const discussions = publishedDiscussions(session.serverId, accountId);
    const noteThreads: string[] = [];
    let nextVariantId = 0;
    let publishInvocations: (() => Promise<void>) | undefined;
    let arrivalAssertion: unknown;
    let resumeAdmittedRun: (() => ReturnType<ReturnType<typeof createTestWorkflowCoordinator>['run']>) | undefined;
    const store = { ...journal, async commitFact(input: Parameters<typeof journal.commitFact>[0]) {
        const saved = await journal.commitFact(input);
        if (saved.blockId === 'variant' && saved.lifecycle === 'completed') await publishInvocations?.();
        return saved;
    } };
    const requests: unknown[] = [];
    const candidateReads: { id: string; input: unknown }[] = [];
    const retained = judge === 'retained';
    const refOnly = judge === 'hallucinated_reference' || judge === 'seed_reference';
    const saveFails = judge === 'save_failed';
    const largeSeed = judge === 'large_seed';
    const savedRevision = { headerVersion: signedHome || largeSeed ? 1 : 2, bodyVersion: 1 };
    const sandboxUnavailable = judge === 'improve_sandbox_unavailable';
    const structureReview = judge === 'improve_structure' || sandboxUnavailable;
    const improving = signedImprovement || judge === 'improve' || judge === 'improve_stopped' || judge === 'improve_save_failed'
        || judge === 'improve_capture_denied' || judge === 'improve_keeps_first' || judge === 'improve_saves_twice' || judge === 'improve_older_version'
        || judge === 'improve_replay_refused' || judge === 'improve_image_requester_refused' || structureReview;
    const oversizedParts = judge === 'parts_oversize';
    const nearLimit = judge === 'parts_near_limit';
    const keepParts = judge === 'absent' || oversizedParts || nearLimit;
    const cancelledWhileFollowed = judge === 'cancelled_while_followed';
    const arriving = judge === 'arriving' || cancelledWhileFollowed;
    const originalText = largeSeed ? 'Original pinned hero '.repeat(11_500) : 'Original hero';
    const seed = work(originalText, { ...pinned('artifact'), frameId: 'hero', frameRevision: 3 });
    seed.themeModes = [
        { id: 'light', name: 'Light', kind: 'light', tokens: { '--sc-brand': '#f03' } },
        { id: 'dark', name: 'Dark', kind: 'dark', tokens: { '--sc-brand': '#09f' } },
    ];
    seed.viewports = [{ id: 'phone', name: 'Phone', width: 390, height: 844 }];
    seed.frames.hero!.viewportId = 'phone';
    seed.frames.hero!.modeId = 'light';
    seed.breakpoints = [1024];
    seed.designSystem = { serverId: 'home', artifactId: 'brand-system', bodyVersion: 2 };
    if (signedImprovement) expect(await signedHome!.save(target.ref.artifactId,
        { kind: DESIGN_WORK_ARTIFACT_KIND_V1, title: 'Seed' }, seed)).toEqual(target.revision);
    if (largeSeed) expect(Buffer.byteLength(JSON.stringify(seed))).toBeGreaterThan(TARGET_ACTION_APPROVAL_LIMITS_V1.artifactJsonBytes);
    const seedReads: unknown[] = [];
    const keepReads: unknown[] = [];
    const keptFrame = pinned('earlier-variant');
    // Both selected subtrees contain this text. Each quote uses one byte here,
    // two in request JSON, and four in the framed prompt's JSON text field.
    const keptText = oversizedParts || nearLimit
        ? `Selected header ${'"'.repeat(Math.floor((oversizedParts ? workflowPromptBudget * 1.25 : workflowPromptBudget - 8 * 1024) / 8))} End of header`
        : 'A distinct selected header';
    const kept = work(keptText, keptFrame);
    const expectedRequest = {
        brief: 'Create a clearer hero',
        note: 'Calmer',
        references: [{ ...keptFrame, nodeIds: ['card', 'copy'] }],
        partLines: [
            expect.objectContaining({ designName: 'Earlier exploration' }),
            expect.objectContaining({ designName: 'Earlier exploration' }),
        ],
        content: [kept.frames.frame!.layerTree, {
            roots: ['copy'], nodes: { copy: { kind: 'text', text: keptText } },
        }],
    };
    const saved = new Map<string, { header: Record<string, unknown>; body: ReturnType<typeof work> }>();
    const candidate = (artifactId: string) => ({
        variant: { serverId: 'home', artifactId, revision: savedRevision },
        frameIds: Object.keys(saved.get(artifactId)!.body.frames), hypothesis: 'Lead with the comparison.',
    });
    const capturedFrames: { artifactId: string; frameId: string }[] = [];
    const captureBatch = { active: 0, peak: 0 };
    const publicationBatch = { active: 0, peak: 0 };
    // These in-memory transports yield once so simultaneous requests are visible without delaying the real Workflow.
    async function observeBatch(batch: typeof captureBatch) {
        batch.active += 1;
        batch.peak = Math.max(batch.peak, batch.active);
        await new Promise<void>(resolve => setImmediate(resolve));
        batch.active -= 1;
    }
    const captureWorkRevisions: typeof target.revision[] = [];
    const afterSaveRevision = { ...target.revision, bodyVersion: target.revision.bodyVersion + 1 };
    let updatedWork: typeof seed | undefined;
    const improvementWorks = new Map<number, typeof seed>([[target.revision.bodyVersion, seed]]);
    let improvementHead = target.revision;
    if (judge === 'improve_older_version') {
        improvementHead = { headerVersion: target.revision.headerVersion + 5, bodyVersion: target.revision.bodyVersion + 5 };
        const since = structuredClone(seed);
        since.nodes.hero!.title = 'Saved since';
        improvementWorks.set(improvementHead.bodyVersion, since);
    }
    const improvementHeadAtStart = improvementHead;
    const screenshots = new Map<string, Buffer>();
    const rendererFrames = [
        'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAIAAACQd1PeAAAADElEQVR4nGNQYGAAAABkACGrnxNvAAAAAElFTkSuQmCC',
        'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAIAAACQd1PeAAAADElEQVR4nGNIYGAAAAEkAGECfVgzAAAAAElFTkSuQmCC',
        'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAIAAACQd1PeAAAADElEQVR4nGNYwMAAAAHkAKFJkHpQAAAAAElFTkSuQmCC',
    ];
    const nativeJudgeInputs: unknown[] = [];
    const improvementLaunches: { engine: unknown; values: unknown[]; target: string; tools: unknown; unlisted: unknown }[] = [];
    const improvementReviews: number[] = [];
    const roundsAtJudgeAdmission: ReturnType<typeof projectDesignImprovementRounds>[] = [];
    const improvementSaves: { artifactId: string; expectedRevision: unknown }[] = [];
    const manifest = PluginPortableReleaseManifestV1Schema.parse(PLUGIN_MANIFEST);
    const panelPlacement = designPlacements.find(placement => placement.id === DESIGN_PANEL_CARD_ID);
    if (panelPlacement?.container !== 'widget') throw new Error('Expected the Design Panel widget placement');
    const { inputs, inputSchema, sizeDeclaration, sessionInputPath } = panelPlacement;
    const descriptor = { inputs, inputSchema, sizeDeclaration, sessionInputPath };
    const widgetCandidates = loadPanelWidgetCandidates();
    const panelActions = {
        ...designPanelResultActions,
        [DESIGN_ACTION_IDS.read]: designActions[DESIGN_ACTION_IDS.read],
        [DESIGN_ACTION_IDS.create]: designActions[DESIGN_ACTION_IDS.create],
        [DESIGN_ACTION_IDS.frame]: designActions[DESIGN_ACTION_IDS.frame],
    };
    const declarations = manifest.contributes.actions.filter(action =>
        Object.hasOwn(panelActions, action.id) || action.id === DESIGN_ACTION_IDS.screenshot)
        .map(action => projectDaemonContributedActionDefinition(manifest, action));
    const listDeclarations = () => declarations;
    const approvals = new Map<string, TargetActionApprovalRequestV1>();
    const unavailableReasons: string[] = [];
    // The test stores approval Artifacts in memory. Creation, consent, and
    // settlement still use the same target Action owners as the Workflow host.
    const readApproval = async (id: string) => approvals.get(id) ?? null;
    const updateApproval = async ({ artifactId, request }: { artifactId: string; request: TargetActionApprovalRequestV1 }) => {
        const previous = approvals.get(artifactId);
        if (!previous) throw new Error('Expected the published Save approval');
        const result = admitTargetActionApprovalTransition(previous, request);
        if (result.ok) approvals.set(artifactId, request);
        return result;
    };
    const decide = createTargetActionApprovalDecision({
        read: readApproval, update: updateApproval, hasLiveInvocation: id => approvals.has(id),
    });
    const requestCurrentIntent = createTargetActionCurrentIntentAdapter({
        async create(request, onReady) {
            const artifactId = `save-approval-${approvals.size + 1}`;
            approvals.set(artifactId, request);
            onReady?.({ artifactId, request });
            return { artifactId };
        },
        read: readApproval, update: updateApproval,
    });
    const existingTabs = keepParts ? [] : [{ id: 'notes', title: 'Notes', items: [{ itemId: 'original', width: 'full' as const }] }];
    async function invokeAtPluginBoundary<T>(run: () => T | Promise<T>) {
        try {
            return { ok: true as const, result: await run() };
        } catch (error) {
            if (!isPluginError(error)) throw error;
            return { ok: false as const, errorCode: error.code, error: error.message };
        }
    }
    const deps: ActionExecutorDeps = {
        listContributedActionDefinitions: listDeclarations,
        readContributedActionSchemas: createCommittedContributedActionSchemaReader(listDeclarations),
        async invokeContributedAction({ action, input, context, signal }) {
            if (action.pluginId === DESIGN_PLUGIN_ID && action.localId === DESIGN_ACTION_IDS.screenshot) {
                expect(context.expectedAccountId).toBe(accountId);
                let openedFrame: (typeof capturedFrames)[number] | undefined;
                const renderActionId = action.localId;
                return invokeAtPluginBoundary(() => runDesignRenderAction(renderActionId, StrictJsonValueSchema.parse(input), {
                    requesterAccountId: accountId,
                    signal: signal ?? context.signal ?? new AbortController().signal,
                    reverse: async () => judge === 'improve_capture_denied' ? {
                        v: 1, status: 'refused', reason: 'requester_mismatch',
                    } : { v: 1, status: 'unavailable', reason: 'mount_unavailable' },
                    async open({ ref, frameId, revision }) {
                        const artifact = saved.get(ref.artifactId);
                        if (improving && ref.artifactId === target.ref.artifactId) {
                            captureWorkRevisions.push(revision);
                            const savedWork = improvementWorks.get(revision.bodyVersion);
                            if (!savedWork) return null;
                            openedFrame = { artifactId: ref.artifactId, frameId };
                            return { artifact: { artifactId: ref.artifactId, revision,
                                header: { kind: DESIGN_WORK_ARTIFACT_KIND_V1 }, body: JSON.stringify(savedWork) } };
                        }
                        if (!artifact) return null;
                        openedFrame = { artifactId: ref.artifactId, frameId };
                        return { artifact: { artifactId: ref.artifactId, revision: savedRevision,
                            header: artifact.header, body: JSON.stringify(artifact.body) } };
                    },
                    async openRepo() { throw new Error('Expected the saved design to render'); },
                    async render(frames) {
                        expect(frames).toMatchObject([{ viewport: { width: 390, height: 844 }, operation: { kind: 'screenshot' } }]);
                        if (sandboxUnavailable) return { ok: false, errorCode: 'sandbox_unavailable' };
                        if (structureReview || judge === 'retained') {
                            return { ok: false, errorCode: 'design_renderer_unavailable' };
                        }
                        if (judge === 'rendered') await observeBatch(captureBatch);
                        const frameIndex = improving ? capturedFrames.length : [...saved.keys()].indexOf(openedFrame!.artifactId);
                        return { ok: true, observations: [{ kind: 'screenshot',
                            pngBase64: rendererFrames[frameIndex % rendererFrames.length]! }] };
                    },
                    async persist(pngBase64, ref) {
                        if (!openedFrame || !('artifactId' in ref) || openedFrame.artifactId !== ref.artifactId) {
                            throw new Error('Expected the renderer to persist the opened Design frame');
                        }
                        capturedFrames.push(openedFrame);
                        const bytes = Buffer.from(pngBase64, 'base64');
                        const artifactId = `${ref.artifactId}-screenshot-${capturedFrames.length}`;
                        screenshots.set(artifactId, bytes);
                        return { artifactRef: { serverId: 'home', artifactId, revision: savedRevision },
                            digest: createHash('sha256').update(bytes).digest('hex'), byteSize: bytes.byteLength, mime: 'image/png' };
                    },
                }));
            }
            if (action.pluginId !== DESIGN_PLUGIN_ID || !Object.hasOwn(panelActions, action.localId)) {
                throw new Error('Unexpected contributed Workflow Action');
            }
            const handler = panelActions[action.localId as keyof typeof panelActions];
            // The account executor transport is the only fixture boundary here.
            const port = {
                plugin: { id: DESIGN_PLUGIN_ID, version: PLUGIN_MANIFEST.version }, signal: signal ?? context.signal,
                accountScope: { serverId: context.serverId, accountId: context.expectedAccountId },
                services: { storage: { account: { kv: { get: async () => ({ value: { breakpoints: [390], alwaysIncludePersonalBreakpoints: true } }) } } }, actions: { async execute(id: string | { pluginId: string; localId: string }, value: unknown) {
                    expect(context.expectedAccountId).toBe(accountId);
                    if (id === 'artifact.create') {
                        const create = ArtifactActionInputSchemasV1[id].parse(value);
                        if (!('body' in create)) throw new Error('Expected the inline Design variant');
                        if (saveFails) throw new PluginError({ code: 'artifact_create_failed', message: 'Save failed' });
                        expect(create.header.kind).toBe(DESIGN_WORK_ARTIFACT_KIND_V1);
                        const artifactId = `committed-${++nextVariantId}`;
                        const body = DesignWorkV1Schema.parse(JSON.parse(create.body));
                        if (signedHome) expect(await signedHome.save(artifactId, create.header, body)).toEqual(savedRevision);
                        saved.set(artifactId, { header: create.header, body });
                        return { artifactId, revision: savedRevision };
                    }
                    if (id === 'artifact.update' && improving) {
                        const update = ArtifactActionInputSchemasV1[id].parse(value);
                        improvementSaves.push({ artifactId: update.artifactId, expectedRevision: update.expectedRevision });
                        if (judge === 'improve_save_failed') throw new PluginError({ code: 'artifact_conflict', message: 'Design revision changed' });
                        if (!('body' in update) || typeof update.body !== 'string') throw new Error('Expected the saved draft body');
                        updatedWork = DesignWorkV1Schema.parse(JSON.parse(update.body));
                        if (!update.expectedRevision) throw new Error('Expected the previous saved Work revision');
                        const revision = signedHome ? await signedHome.update(update.artifactId, update.expectedRevision, updatedWork)
                            : { ...update.expectedRevision, bodyVersion: update.expectedRevision.bodyVersion + 1 };
                        improvementWorks.set(revision.bodyVersion, updatedWork);
                        improvementHead = revision;
                        return { artifactId: update.artifactId, revision };
                    }
                    if (typeof id === 'object' && id.pluginId === DESIGN_PLUGIN_ID && id.localId === DESIGN_ACTION_IDS.frame && improving) {
                        // A nested contribution does not inherit the root Save's approval for an Artifact update.
                        const actions = port.services.actions;
                        const framePort = signedImprovement ? { ...port, services: { ...port.services, actions: {
                            async execute(...args: Parameters<typeof actions.execute>) {
                                if (args[0] === 'artifact.update') {
                                    const update = ArtifactActionInputSchemasV1['artifact.update'].parse(args[1]);
                                    return ActionApprovalRequestCreatedResultSchema.parse({
                                        kind: 'approval_request_created', actionId: args[0], artifactId: update.artifactId,
                                    });
                                }
                                return actions.execute(...args);
                            },
                        } } } : port;
                        return designActions[DESIGN_ACTION_IDS.frame].run(StrictJsonValueSchema.parse(value), framePort);
                    }
                    if (id !== 'artifact.get') throw new Error(`Unexpected Artifact read: ${id}`);
                    const read = ArtifactActionInputSchemasV1[id].parse(value);
                    if (read.artifactId === 'artifact') {
                        seedReads.push(read);
                        const revision = read.revision ?? improvementHead;
                        const work = improvementWorks.get(revision.bodyVersion);
                        return { artifact: work ? { artifactId: read.artifactId, revision,
                            header: { kind: DESIGN_WORK_ARTIFACT_KIND_V1, title: 'Seed' }, body: JSON.stringify(work) } : null };
                    }
                    candidateReads.push({ id, input: value });
                    if (judge === 'unreadable') throw new PluginError({ code: 'artifact_encryption_material_unavailable', message: 'Artifact unavailable' });
                    const artifact = saved.get(read.artifactId);
                    if (!artifact) throw new PluginError({ code: 'artifact_not_found', message: 'Artifact unavailable' });
                    expect(read.revision).toEqual(savedRevision);
                    return { artifact: {
                        artifactId: read.artifactId, revision: retained ? { ...savedRevision, headerVersion: 3 } : savedRevision,
                        header: artifact.header, body: JSON.stringify(artifact.body),
                    } };
                } } },
            } as unknown as PluginAccountActionContext;
            const payload = StrictJsonValueSchema.parse(input);
            if (!largeSeed || action.localId !== DESIGN_ACTION_IDS.panelSaveVariant) {
                return invokeAtPluginBoundary(() => handler.run(payload, port));
            }
            const save = designPanelResultActions[DESIGN_ACTION_IDS.panelSaveVariant];
            const targetExecutor = createTargetActionExecutor({
                resolve: () => ({ ...save, qualifiedId: `${DESIGN_PLUGIN_ID}/actions/${action.localId}`,
                    pluginId: DESIGN_PLUGIN_ID, localId: action.localId, occurrenceId: 'save-occurrence', input: payload,
                    hostAccess: [], accountId, sourceCustody: { kind: 'development', registeredRootId: 'design' },
                    policyFingerprint: 'b'.repeat(64) }),
                resolveAuthorizationFacts: () => ({ generation: { targetGeneration: 'save-occurrence',
                    desiredGeneration: 'save-occurrence', appliedGeneration: 'save-occurrence' },
                    resourceSelections: [], scopedGrants: [], operatingSystemAuthorization: [] }),
                resolveHostBinding: async resolved => ({ action: resolved,
                    serviceBinding: createUnavailablePluginInvocationServiceBinding('save-occurrence', 'panel-save') }),
                requestCurrentIntent: request => requestCurrentIntent({
                    ...request, approvalInputCustody: 'live_only',
                    reportUnavailable: reason => unavailableReasons.push(reason),
                    async onLiveApprovalRequested(artifactId) {
                        expect(saved.size).toBe(0);
                        // Advance the seed while Save is waiting. The Action must still read the admitted revision.
                        improvementWorks.set(afterSaveRevision.bodyVersion, work('Newer head'));
                        improvementHead = afterSaveRevision;
                        expect(await decide({ artifactId, decision: 'approve',
                            context: { surface: 'ui', authority: 'present_user', runtimeAccountId: accountId } }))
                            .toMatchObject({ ok: true });
                    },
                }),
                invoke: async resolved => ({ status: 'executed', value: await save.run(StrictJsonValueSchema.parse(resolved.input), port) }),
            });
            const outcome = await targetExecutor.execute({ pluginId: DESIGN_PLUGIN_ID, localId: action.localId,
                input: payload, surface: 'agent', invocationAuthority: 'account_automation', requireCurrentIntent: true, signal });
            return outcome.status === 'executed' ? { ok: true, result: outcome.value }
                : { ok: false, errorCode: 'code' in outcome ? outcome.code : 'approval_required', error: 'Panel Save did not execute' };
        },
        async discussionAction({ actionId, input, context }) {
            expect(actionId).toBe('discussion.create');
            expect(context.expectedAccountId ?? context.runtimeAccountId).toBe(accountId);
            if (signedHome) {
                await signedHome.retain((await readInvocations()).invocationDetails);
                const result = await signedHome.discussion({ actionId, input, context, signal: context.signal });
                if (typeof result === 'object' && result !== null && 'discussion' in result && result.discussion
                    && typeof result.discussion === 'object' && 'id' in result.discussion) noteThreads.push(String(result.discussion.id));
                return result;
            }
            const producer = readWorkflowCanvasDiscussionAdmission(context)?.creation.producer;
            if (!producer) throw new Error('Expected the admitted Workflow producer');
            if (judge === 'rendered') await observeBatch(publicationBatch);
            const created = discussions.create(DiscussionCreateInputV1Schema.parse(input), producer);
            noteThreads.push(created.discussion.id);
            return created;
        },
        ...(signedReplay ? signedHome!.approvalDeps : {}),
        widgetAccountScope: () => ({ serverId: 'home', accountId }),
        ...createCliWidgetInputActionDepsV1({
            getDeps: () => deps, serverId: session.serverId, accountId,
            readCandidates: async (_signal, owner) => owner?.sessionId === originSessionId ? widgetCandidates : [],
            validateSession: async address => address.serverId === session.serverId && address.sessionId === session.sessionId,
        }),
        sessionBoardAction: async ({ actionId, input }) => {
            if (actionId === SESSION_BOARD_ACTION_IDS_V1[0]) return {
                v: 1, serverId: session.serverId, sessionId: originSessionId,
                capabilities: { readTranscript: true, editSessionRecords: true },
                layout: existingTabs.length ? { revision, document: { v: 1, tabs: existingTabs } } : null,
                items: [], incomplete: false, page: { hasNext: false, cursor: null },
            };
            const request = SessionBoardItemUpsertInputV1Schema.parse(input);
            const placement = { itemId: request.itemId, placement: request.placement ?? {} };
            const placed = applySessionBoardItemPlacementV1({ v: 1, tabs: existingTabs }, placement);
            if (!placed.ok) return createSessionBoardFailureV1(placed.error);
            expect(placed.layout.tabs.slice(0, existingTabs.length)).toEqual(existingTabs);
            const destination = resolveSessionBoardItemPlacementDestinationV1(placed.layout, placement);
            if (!destination) throw new Error('Expected the published Board placement');
            if (!('item' in request) || request.item.source.kind !== 'widget') throw new Error('Expected a Widget');
            expect(resolveConfiguredWidgetInputs({ instance: request.item.source.instance, descriptor,
                providedContext: {}, viewerValues: {} })).toMatchObject({ status: 'ready', input: { session, panelRunId: runId } });
            requests.push(request);
            return { v: 1, serverId: 'home', sessionId: originSessionId,
                result: { operation: 'upsert_item', itemId: request.itemId, outcome: 'created',
                    itemRevision: revision, layoutRevision: revision },
                destination, itemDestination: request.destination,
                preview: { title: 'Design panel', sourceKind: 'widget' } };
        },
    };
    const executor = createActionExecutor(deps);
    if (judge === 'absent') {
        const { source } = designPanelPublication(runId, session);
        const boardInput = { sessionId: originSessionId, itemId: runId, expectedItemRevision: null, destination: 'both', placement: {},
            item: { v: 1, title: 'Design panel', frame: 'card', height: { mode: 'auto', fallback: 'regular' }, source } };
        const boardContext = { surface: 'agent', serverId: session.serverId, defaultSessionId: originSessionId,
            expectedAccountId: accountId, bypassApprovals: true } as const;
        await expect(executor.execute(SESSION_BOARD_ACTION_IDS_V1[1], { ...boardInput, item: { ...boardInput.item,
            source: { ...source, instance: { ...source.instance, definition: { kind: 'installed',
                surface: { pluginId: DESIGN_PLUGIN_ID, localId: 'missing-widget' } } } },
        } }, boardContext)).resolves.toMatchObject({ ok: false, errorCode: 'widget_inputs_invalid',
            details: { fields: [{ path: 'input', reasonCode: 'widget_type_unavailable' }] } });
    }
    const muse = { kind: 'agent', identity: { pluginId: 'happier.agent.muse', localId: 'muse' } } as const;
    const judgeAgent = { kind: 'agent', identity: { pluginId: 'happier.agent.claude', localId: 'claude' } } as const;
    const engines = ['meta/muse-spark-1.3-contributor', 'meta/muse-spark-1.2-contributor',
        ...(arriving ? ['meta/muse-spark-1.3-contributor'] : [])]
        .map(modelId => ({ agentTarget: muse, modelSelection: {
            v: 2, updatedAt: 1, ref: { source: 'team_resource', agentTargetKey: 'agent:happier.agent.muse/muse',
                modelId, teamId: 'design-team', resourceId: 'muse-share', expectedResourceRevision: 7, deliveryMode: 'brokered' },
        } }));
    const launches: unknown[] = [];
    const critiques: unknown[] = [];
    let judgeLocalInputId: string | undefined;
    const judgeProviderImages: unknown[] = [];
    const screenshotOpens: Array<{ requester: string | null | undefined; imageId: string }> = [];
    let openJudgeImages: ExecutionRunWorkflowObservationSink['openInputImages'];
    let consumedWorkflowImageCount: number | undefined;
    let providerDispatches = 0;
    const judgeHost = createNativeAgentExecutionRunContextLeaseFactory({
        lease: { pluginId: judgeAgent.identity.pluginId, pluginVersion: '1.0.0',
            agentId: `${judgeAgent.identity.pluginId}/${judgeAgent.identity.localId}`, localAgentId: judgeAgent.identity.localId,
            occurrenceId: 'native-judge-occurrence', isCurrent: () => !signal.aborted },
        runId: 'run-native-judge', controllerOccurrenceId: 'native-judge-occurrence', callId: 'call-judge', sidechainId: 'sidechain-judge',
        directory: workspace.directory, machineId: workspace.machineId, accountSettings: null, runtimeRegistry: null,
        permissionMode: 'read-only', start: {
            readWorkflowInputImages: id => id === judgeLocalInputId ? openJudgeImages : undefined,
            recordWorkflowImageConsumption(id, count) {
                expect(id).toBe(judgeLocalInputId);
                consumedWorkflowImageCount = count;
            },
        },
    });
    const judgeLease = await judgeHost({ services: createUnavailablePluginServices(), signal,
        readActiveTurnAdmissionWitness: () => judgeLocalInputId ? { inputId: judgeLocalInputId, turnId: 'turn-judge',
            userMessageSeq: null, userMessageSeqs: [], callerPermissionMode: 'read-only' } : null });
    onTestFinished(() => judgeLease.dispose());
    const judgeInputFiles = judgeLease.context.executionRun.services.inputFiles;
    if (!judgeInputFiles || !judgeHost.resolveStructuredInputForDispatch) throw new Error('Expected the detached Run image verifier');
    const resolveJudgeInput = judgeHost.resolveStructuredInputForDispatch;
    let judgeResult: { decision: string; better: boolean; reason: string; notes: z.infer<typeof DesignPanelNoteSchema>[] }
        | { reviews: { variant: ReturnType<typeof candidate>['variant']; notes: z.infer<typeof DesignPanelNoteSchema>[] }[] } | undefined;
    const runs = new Map<string, ExecutionRunState>();
    const controllers = new Map<string, ExecutionRunController>();
    const judgeInputsSettled = new Map<string, Promise<void>>();
    type StartArgs = Parameters<typeof startExecutionRun>[0];

    async function startRenderedJudge(value: unknown, sink: ExecutionRunWorkflowObservationSink | null) {
        const request = ExecutionRunStartRequestSchema.parse(value);
        const backendTarget = resolveExecutionRunRuntimeBackendTarget(request.backendTarget);
        if (!backendTarget) throw new Error('Expected the admitted Judge Agent target');
        const createRuntime: StartArgs['createRuntime'] = ({ runId, controllerOccurrenceId, callId, sidechainId, start }) => {
            if (!runId || !controllerOccurrenceId || !callId || !sidechainId || !start) {
                throw new Error('Expected the started Run’s native context');
            }
            const runtime = createTestExecutionRunHostRuntime({ onWaitForTurnCompletion: async () => {} });
            const host = createNativeAgentExecutionRunContextLeaseFactory({
                lease: { pluginId: judgeAgent.identity.pluginId, pluginVersion: '1.0.0',
                    agentId: `${judgeAgent.identity.pluginId}/${judgeAgent.identity.localId}`, localAgentId: judgeAgent.identity.localId,
                    occurrenceId: controllerOccurrenceId, isCurrent: () => !runtime.getRuntimeLifetimeSignal().aborted },
                runId, controllerOccurrenceId, callId, sidechainId, start, directory: workspace.directory,
                machineId: workspace.machineId, accountSettings: null, runtimeRegistry: null, permissionMode: 'read-only',
            });
            return { ...runtime, async deliverInput(_runtimeId, input, meta) {
                if (!meta?.localId || !host.resolveStructuredInputForDispatch) throw new Error('Expected an admitted Judge turn');
                const localId = meta.localId;
                const signal = runtime.getRuntimeLifetimeSignal();
                const lease = await host({ services: createUnavailablePluginServices(), signal,
                    readActiveTurnAdmissionWitness: () => {
                        const controller = controllers.get(runId);
                        const turn = controller?.kind === 'backend' ? controller.currentInputTurn : undefined;
                        return turn?.inputIds.includes(localId) ? { inputId: localId, turnId: turn.turnId,
                            userMessageSeq: null, userMessageSeqs: [], callerPermissionMode: 'read-only' } : null;
                    } });
                try {
                    const nativeInput = await host.resolveStructuredInputForDispatch({ input, localId, signal });
                    const inputFiles = lease.context.executionRun.services.inputFiles;
                    if (!inputFiles) throw new Error('Expected the native Run image verifier');
                    const blocks = await buildAcpPromptContentBlocks({ inputFiles, acceptsImageInput: true, ...nativeInput });
                    providerDispatches++;
                    judgeProviderImages.push(...blocks);
                    runtime.emitMessage({ type: 'model-output', fullText: JSON.stringify(judgeResult) });
                    return { status: 'admitted' };
                } finally {
                    await lease.dispose();
                }
            } };
        };
        const sendAcp: StartArgs['sendAcp'] = async () => {};
        const finishRun: StartArgs['finishRun'] = async (id, patch) => {
            const run = runs.get(id);
            if (run) runs.set(id, { ...run, ...patch });
        };
        const writeActivityMarker = async () => {};
        const parentProvider = 'claude';
        const getNowMs = Date.now;
        const inputSettled = Promise.withResolvers<void>();
        const onPublicStateUpdated = (id: string) => {
            const run = runs.get(id);
            const controller = controllers.get(id);
            if (run && (run.status !== 'running'
                || (controller?.kind === 'backend' && controller.lastInputTurn?.inputIds.includes(request.localInputId!)))) {
                inputSettled.resolve();
            }
        };
        const voiceAgentManager = new VoiceAgentManager({ createRuntime: () => { throw new Error('Judge is detached'); } });
        const started = await startExecutionRun({
            params: { sessionId: null, intent: request.intent, backendTarget,
                instructions: request.instructions, permissionMode: request.permissionMode,
                retentionPolicy: request.retentionPolicy, runClass: request.runClass, ioMode: request.ioMode,
                localInputId: request.localInputId, structuredInput: request.structuredInput, resultContract: request.resultContract,
                workflowRunId: runId, ...(sink ? { workflowObservationSink: sink } : {}),
            },
            runs, controllers, parentProvider, sendAcp, streamedTranscriptSession: null, createRuntime, getNowMs,
            budgetRegistry: null, enqueueMarkerWrite: async () => {}, writeActivityMarker, finishRun, onPublicStateUpdated,
            executeBoundedRun: async () => { throw new Error('Judge uses a request-response Run'); }, voiceAgentManager,
            send: (runId, params) => sendBackendLongLivedRun({
                runId, params, runs, controllers, parentProvider, sendAcp, streamedTranscriptSession: null,
                createRuntime, getNowMs, budgetRegistry: null, maxTurns: null, writeActivityMarker, finishRun, onPublicStateUpdated,
            }),
        });
        judgeInputsSettled.set(started.runId, inputSettled.promise);
        onTestFinished(async () => {
            await stopExecutionRun({ runId: started.runId, runs, controllers, getNowMs, finishRun, voiceAgentManager });
            await voiceAgentManager.dispose();
        });
        return started;
    }

    const detachedJudge = createWorkflowDetachedExecutionRunStepExecutor({
        workDepth: 0,
        buildActionContext: () => ({ surface: 'agent', serverId: 'home',
            runtimeAccountId: judge === 'improve_image_requester_refused' ? 'unrelated-requester' : accountId,
        }),
        resolveSharedRunConversation: async () => null,
        resolveProducerConversation: async () => null,
        actionExecutor: { async execute(id, value, context) {
            if (id === 'artifact.get') {
                const request = ArtifactActionInputSchemasV1[id].parse(value);
                screenshotOpens.push({ requester: context.runtimeAccountId, imageId: request.artifactId });
                if (context.runtimeAccountId !== accountId || context.artifactBinaryTransfer?.expectedHomeServerId !== 'home') {
                    return { ok: false, errorCode: 'artifact_not_found', error: 'Artifact unavailable' };
                }
                const bytes = screenshots.get(request.artifactId);
                if (!bytes) return { ok: false, errorCode: 'artifact_not_found', error: 'Artifact unavailable' };
                expect(request.revision).toEqual(savedRevision);
                context.artifactBinaryTransfer.opened?.(request.artifactId, bytes);
                return { ok: true, result: { artifact: { artifactId: request.artifactId, revision: savedRevision,
                    ownerAccountId: accountId, access: 'owner', publicAudience: 'none', header: { mime: 'image/png' },
                    seq: 1, createdAt: 1, updatedAt: 1, body: { blobId: '4f731b21-5045-41a6-aeaf-9b57edab0523',
                        mime: 'image/png', sizeBytes: bytes.length, sha256: createHash('sha256').update(bytes).digest('hex') },
                } } };
            }
            if (id === 'execution.run.start') {
                if (typeof value !== 'object' || value === null || !('localInputId' in value)) throw new Error('Expected native Judge input');
                judgeLocalInputId = String(value.localInputId);
                nativeJudgeInputs.push(value);
                consumedWorkflowImageCount = undefined;
                try {
                    if (judge === 'rendered') {
                        const started = await startRenderedJudge(value, readExecutionRunWorkflowObservationSink(context.executionRunWorkflowObservationSink));
                        return { ok: true, result: started };
                    }
                    // The deferred Start replay has the public input and no live binding.
                    openJudgeImages = judge === 'improve_replay_refused' ? undefined
                        : readExecutionRunWorkflowObservationSink(context.executionRunWorkflowObservationSink)?.openInputImages;
                    const input = await resolveJudgeInput({ localId: judgeLocalInputId, signal, input: { text: '',
                        ...('structuredInput' in value ? { structuredInput: StrictJsonValueSchema.parse(value.structuredInput) } : {}),
                    } });
                    const blocks = await buildAcpPromptContentBlocks({ inputFiles: judgeInputFiles, acceptsImageInput: true, ...input });
                    providerDispatches++;
                    judgeProviderImages.push(...blocks);
                } catch (error) {
                    if (!(error instanceof Error) || !('code' in error) || typeof error.code !== 'string') throw error;
                    return { ok: false, errorCode: error.code, error: error.message, details: withExecutionRunStartFailureDetails(undefined, 'noRunCreated') };
                }
                return { ok: true, result: { runId: 'run-native-judge', callId: 'call-judge', sidechainId: 'sidechain-judge' } };
            }
            if (id !== 'execution.run.get' || !judgeLocalInputId) throw new Error(`Unexpected Judge effect ${id}`);
            if (judge === 'rendered') {
                const { runId, waitForInputId } = getActionSpec('execution.run.get').inputSchema.parse(value);
                if (waitForInputId) await judgeInputsSettled.get(runId);
                const run = runs.get(runId);
                if (!run) throw new Error('Expected the started Judge Run');
                return { ok: true, result: { run: projectExecutionRunPublicState(run, controllers.get(runId) ?? null) } };
            }
            return { ok: true, result: { run: { runId: 'run-native-judge', callId: 'call-judge', sidechainId: 'sidechain-judge',
                intent: 'agent', backendTarget: { kind: 'builtInAgent', agentId: 'claude' }, permissionMode: 'read-only',
                retentionPolicy: 'resumable', runClass: 'long_lived', ioMode: 'request_response', status: 'running', startedAtMs: 1,
                inputTurns: { occurrenceId: 'occurrence-judge', last: { turnId: 'turn-judge', inputIds: [judgeLocalInputId],
                    state: 'completed', result: { kind: 'json', value: judgeResult },
                    ...(consumedWorkflowImageCount !== undefined ? { consumedWorkflowImageCount } : {}) } },
            } } };
        } },
    });
    let bothStarted!: () => void;
    const parallel = new Promise<void>(resolve => { bothStarted = resolve; });
    let releaseRemaining!: () => void;
    const remaining = new Promise<void>(resolve => { releaseRemaining = resolve; });
    const coordinator = createTestWorkflowCoordinator({
        store,
        resolveWorkspace: async () => ({ ok: true, workspace }),
        async executeStep(params) {
            if (improving) {
                const round = params.iteration!.position;
                if (params.step.id === 'improveDraft') {
                    await params.beforeInputAdmission();
                    improvementLaunches.push({ engine: params.execution.modelSelection, values: [...params.input.values],
                        target: params.executionTarget.kind, tools: params.execution.allowedTools, unlisted: params.execution.unlistedTools });
                    if (judge === 'improve_stopped' && round === 2) {
                        const parseEvaluation = vi.spyOn(designPanelImproveEvaluationProjection, 'safeParse');
                        onTestFinished(() => parseEvaluation.mockRestore());
                        const card = await openFinishedPanel(undefined, true);
                        const page = await readInvocations();
                        const revisionOfEvaluation = (contentRevision: string) => ({ ...page,
                            invocationDetails: page.invocationDetails.map(detail => detail.progress.invocationPath.blockId === DESIGN_PANEL_KEEP_BEST_ID
                                ? { ...detail, index: { ...detail.index, contentRevision } } : detail),
                        });
                        await act(async () => card.deliver(revisionOfEvaluation('9')));
                        const saved = card.tabs().find(tab => tab.getAttribute('aria-label') === 'Round 1');
                        expect(saved).toBeDefined();
                        await act(async () => saved?.click());
                        await vi.waitFor(() => expect(card.notes().map(note => note.textContent)).toEqual([
                            expect.stringContaining('Round 1 heading'), expect.stringContaining('Consider the overall flow'),
                        ]));
                        expect(card.reads).toEqual([]);
                        expect(parseEvaluation).toHaveBeenCalledTimes(1);
                        await act(async () => card.deliver(revisionOfEvaluation('10')));
                        expect(parseEvaluation).toHaveBeenCalledTimes(2);
                        await act(async () => card.deliver(revisionOfEvaluation('10')));
                        expect(parseEvaluation).toHaveBeenCalledTimes(2);
                        parseEvaluation.mockRestore();
                        await card.close();
                        lifetime.abort(WORKFLOW_CANCEL_REQUESTED_ABORT_REASON);
                        return { kind: 'cancelled', code: 'workflow_cancel_requested' };
                    }
                    return { kind: 'completed', resultEncoding: 'typed', result: {
                        title: `Round ${round}`, hypothesis: 'Lead with the most important control.', html: `<h1>Improved hero ${round}</h1>`,
                    } };
                }
                if (params.step.id !== 'improveJudge') throw new Error(`Unexpected improvement step ${params.step.id}`);
                improvementReviews.push(round);
                const { invocationDetails } = await readInvocations();
                roundsAtJudgeAdmission.push(projectDesignImprovementRounds({ runId, revision: target.revision,
                    invocations: invocationDetails }));
                const better = judge === 'improve_keeps_first' ? round === 1
                    : judge === 'improve_stopped' || judge === 'improve_save_failed' || judge === 'improve_saves_twice' || round === 2;
                const prepared = invocationDetails.find(({ progress }) => progress.invocationPath.blockId === DESIGN_PANEL_PREPARE_DRAFT_ID
                    && progress.invocationPath.scope[0]?.kind === 'iteration' && progress.invocationPath.scope[0].index === round - 1);
                const draft = DesignWorkV1Schema.parse((prepared?.progress.result as { draft?: unknown })?.draft);
                const nodeId = draft.frames.hero!.layerTree.roots[0]!;
                judgeResult = {
                    decision: round === 2 ? 'done' : 'continue', better,
                    reason: better ? 'The new hierarchy works.' : 'The original is clearer.',
                    notes: [{ text: `Round ${round} heading`, anchor: { frameId: 'hero', nodeId } },
                        { text: 'Consider the overall flow', anchor: { frameId: 'hero', nodeId: 'not-in-the-draft' } }],
                };
                return detachedJudge(params);
            }
            if (params.step.id === 'critique') {
                expect(params.execution.permissionMode).toBe('read-only');
                expect(params.input.values).toContainEqual(expect.objectContaining({ note: 'Calmer' }));
                critiques.push({ target: params.execution.agentTarget, placement: params.executionTarget.kind });
                if (judge === 'failed') return { kind: 'failed', code: 'provider_unavailable' };
                judgeResult = {
                    reviews: [...saved].map(([artifactId, { body }]) => {
                        const { variant, frameIds: [frameId] } = candidate(artifactId);
                        const nodeId = body.frames[frameId!]!.layerTree.roots[0]!;
                        return { variant: judge === 'foreign_reference' ? { ...variant, artifactId: 'unadmitted' } : variant,
                            notes: [{ text: 'Clearer contrast', anchor: { frameId, nodeId } },
                                { text: 'Consider the overall flow', anchor: { frameId, nodeId: 'not-in-the-variant' } }],
                        };
                    }),
                };
                return detachedJudge(params);
            }
            await params.beforeInputAdmission();
            expect(requests).toHaveLength(1);
            expect(params.input.values).toContainEqual(seed);
            if (keepParts) expect(params.input.values).toContainEqual(expectedRequest);
            if (nearLimit) {
                const requestLine = params.input.text.split('\n').find(line => line.includes('End of header'));
                expect(requestLine).toBeDefined();
                expect(JSON.parse(JSON.parse(requestLine!).text)).toEqual(expectedRequest);
            }
            launches.push({ target: params.execution.agentTarget, modelSelection: params.execution.modelSelection,
                placement: params.executionTarget.kind });
            if (launches.length === engines.length || oversizedParts) bothStarted();
            await parallel;
            if (arriving && params.item!.index > 0) await remaining;
            if (allFailed || (!rendered && params.item!.index > 0)) return { kind: 'failed', code: 'provider_unavailable' };
            // The provider returns a draft or an old-style reference without invoking any tools.
            const reply = refOnly ? {
                variant: { serverId: 'home', artifactId: judge === 'seed_reference' ? target.ref.artifactId : 'missing',
                    revision: target.revision },
                frameIds: ['hero'],
            } : { title: `Clearer hero ${params.item!.index}`, hypothesis: 'Lead with the comparison.', html: `<h1>Clearer hero ${params.item!.index}</h1>` };
            const decoded = decodeExecutionRunProfileResult(JSON.stringify(reply), params.step.result);
            return decoded.ok ? { kind: 'completed', result: decoded.value, resultEncoding: 'typed' }
                : { kind: 'failed', code: 'invalid_output' };
        },
        action: {
            executor,
            buildContext: async (execution): Promise<ActionExecutorContext> => ({
                ...(signedReplay || signedImprovement ? buildWorkflowActionContext(execution) : {}),
                surface: 'agent', authority: 'account_automation', serverId: 'home',
                defaultSessionId: originSessionId, expectedAccountId: accountId, signal: execution.signal,
                ...(signedReplay ? { runtimeAccountId: accountId, serverIdentityId: 'home',
                    defaultSessionMachineId: workspace.machineId, actionsSettings: ActionsSettingsV1Schema.parse({ v: 1,
                        actions: { 'discussion.create': { approvalRequiredSurfaces: ['agent'] } },
                    }) } : signedImprovement
                    // The person pressed "Keep improving" on the Design page, whose own Action starts the Run, and has set nothing for these Actions.
                    ? { runtimeAccountId: accountId, serverIdentityId: 'home', defaultSessionMachineId: workspace.machineId,
                        actionsSettings: ActionsSettingsV1Schema.parse({ v: 1 }) }
                    : { bypassApprovals: true }),
            }),
            observeRun: async () => { throw new Error('Unexpected Run observer'); },
        },
    });
    const contribution = improving ? DESIGN_PANEL_IMPROVE_WORKFLOW : DESIGN_PANEL_WORKFLOW;
    const { definition } = normalizePluginWorkflowContributionV1(contribution, DESIGN_PLUGIN_ID);
    // Fixture port from the portable Action host to the real coordinator. Other
    // portable capabilities are absent, since this Action only starts a Workflow.
    let acceptedInputs: Record<string, unknown> = {};
    const context = {
        plugin: { id: DESIGN_PLUGIN_ID, version: '0.0.0' }, signal,
        sessionTargetsV1: { targets: [session] },
        accountScope: { serverId: session.serverId, accountId },
        services: { actions: { async execute(id: string, value: unknown, options: { sessionAddress: typeof session }) {
            if (id === 'artifact.get') {
                const read = ArtifactActionInputSchemasV1[id].parse(value);
                keepReads.push(read);
                expect(read).toEqual({ artifactId: keptFrame.ref.artifactId, revision: keptFrame.revision });
                return { artifact: { artifactId: read.artifactId, revision: keptFrame.revision,
                    header: { kind: DESIGN_WORK_ARTIFACT_KIND_V1, title: 'Earlier exploration' }, body: JSON.stringify(kept) } };
            }
            expect(id).toBe(WORKFLOW_RUN_START_ACTION_ID_V1);
            expect(options.sessionAddress).toEqual(session);
            const start = WorkflowRunStartRequestV1Schema.parse(value);
            if (oversizedParts || nearLimit) {
                expect(start.inputs?.request).toEqual(expectedRequest);
                expect(Buffer.byteLength(JSON.stringify(start.inputs?.request ?? null))).toBeLessThan(workflowPromptBudget);
            }
            const route = { actionId: WORKFLOW_RUN_START_ACTION_ID_V1,
                sessionTarget: getActionSpec(WORKFLOW_RUN_START_ACTION_ID_V1).sessionTarget, input: start,
                sessionAddress: options.sessionAddress, admittedParentSessionTargets: { targets: [session] } };
            const binding = validateActionSessionAddressV1(route);
            expect(binding).toMatchObject({ ok: true, sessionAddress: session, workflowOrigin: true });
            if (judge === 'absent') {
                expect(validateActionSessionAddressV1({ ...route, sessionAddress: { ...session, sessionId: 'unadmitted' } }))
                    .toMatchObject({ ok: false, errorCode: 'session_address_unsupported' });
            }
            if (!binding.ok) throw new Error(binding.errorCode);
            const admittedOriginSessionId = binding.sessionAddress.sessionId;
            expect(start.source).toMatchObject({ kind: 'catalog', workflow: formatWorkflowDefinitionRefV1({
                kind: 'plugin', contribution: { pluginId: DESIGN_PLUGIN_ID, localId: contribution.id },
            }) });
            const accepted = await materializeWorkflowAcceptedSnapshotV1({ definition,
                context: { source: { kind: 'catalog', ref: start.source.workflow, version: 1 },
                    inputs: start.inputs ?? {}, machineId: workspace.machineId,
                    executionTarget: start.executionTarget ?? { kind: 'session' }, workspaceTarget: { project: workspace },
                    origin: { kind: 'direct', originSessionId: admittedOriginSessionId,
                        ...(signedReplay || signedImprovement ? { authenticatedStarterV1: { requestRef: start.runId, requester: { serverId: 'home', accountId } } } : {}),
                        ...(signedImprovement ? { actionPolicy: { surface: 'plugin', authority: 'account_automation' } } : {}) },
                    authorization: { principal: signedReplay ? { kind: 'session', sessionId: admittedOriginSessionId } : { kind: 'host' } } },
                admission: { kind: 'user' }, effects: {
                    resolveTargetAvailability: async () => true,
                    async readActionContract(id) {
                        const declaration = declarations.find(entry => entry.id === id);
                        if (declaration) return freezeWorkflowActionContractV1(declaration);
                        const native = ActionIdSchema.safeParse(id);
                        return native.success ? freezeWorkflowActionContractV1(actionSpecToActionDefinitionV1(getActionSpec(native.data))) : null;
                    },
                },
            });
            if (!accepted.ok) throw new Error(JSON.stringify(accepted.error));
            acceptedInputs = start.inputs ?? {};
            await signedHome?.admit(accepted.snapshot);
            if (arriving) await observeArrivals(acceptedInputs);
            resumeAdmittedRun = () => coordinator.run({ ...accepted.snapshot, runId: start.runId,
                originSessionId: admittedOriginSessionId, signal });
            return resumeAdmittedRun();
        } } },
    } as unknown as PluginAccountActionContext;
    const start = { runId, sessionId: originSessionId, brief: 'Create a clearer hero', ...(improving ? {} : { note: 'Calmer' }), target, engines };
    async function openFinishedPanel(result?: unknown, following = false, failFirstNoteRead = false,
        failFirstPreviewRevision?: number) {
        const source = result === undefined ? undefined : (await readInvocations()).invocationDetails.find(({ index, progress }) =>
            index.lifecycle === 'completed' && progress.invocationPath.blockId === 'summary');
        if (result !== undefined && !source) throw new Error('Expected the retained Panel output invocation');
        vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
        onTestFinished(() => vi.unstubAllGlobals());
        const controller = new AbortController();
        const element = document.createElement('section');
        document.body.append(element);
        async function close() { await act(async () => controller.abort()); element.remove(); }
        onTestFinished(close);
        const launch = resolveConfiguredWidgetInputs({ instance: designPanelPublication(runId, session).source.instance,
            descriptor, providedContext: {}, viewerValues: {} });
        if (launch.status !== 'ready') throw new Error('Expected a published Panel');
        const at = '2026-12-01T10:00:00Z';
        const reads: string[] = [];
        const notePages: (string | null)[] = [];
        const noteRunIds: (string | undefined)[] = [];
        const interruptedNotes = new Set<string>();
        const previewReads: typeof target.revision[] = [];
        const onOpenInDetails = vi.fn<Parameters<typeof mountDesignPanelWidget>[0]['onOpenInDetails']>();
        let receive: ((page: unknown) => void) | undefined;
        function deliver(page: unknown) {
            if (!receive) throw new Error('Expected the card to follow the Workflow');
            receive(page);
        }
        await act(async () => { mountDesignPanelWidget({
            element, signal: controller.signal, session, launchInput: launch.input, readInvocations,
            ...(following ? { async observeInvocations(_runId, callback) {
                receive = callback;
                return { dispose() {} };
            } } : {}),
            onImplement: vi.fn(), onOpenInDetails,
            async readCandidate({ artifactId, revision }) {
                if (artifactId === target.ref.artifactId) {
                    const firstRead = !previewReads.some(previous => previous.bodyVersion === revision.bodyVersion);
                    previewReads.push(revision);
                    if (firstRead && revision.bodyVersion === failFirstPreviewRevision) {
                        throw new Error('Temporary interruption opening the saved round');
                    }
                    const work = improvementWorks.get(revision.bodyVersion);
                    if (!work) throw new Error('Expected the exact saved round');
                    return { artifactId, revision, title: 'Original hero', work };
                }
                const variant = saved.get(artifactId);
                if (!variant) throw new Error('Expected a saved Panel variant');
                return { artifactId, revision, work: variant.body, title: String(variant.header.title) };
            },
            async executeAction(id, value, options) {
                if (following && id === 'workflow.run.wait') {
                    return new Promise((_resolve, reject) => {
                        options.signal.addEventListener('abort', () => reject(options.signal.reason), { once: true });
                    });
                }
                if (id === 'discussion.list') {
                    const { anchorCanvasArtifactId: artifactId, cursor, producerRunId } = value as {
                        anchorCanvasArtifactId: string; cursor?: string; producerRunId?: string;
                    };
                    // Without a Run it is the card's own read of what people wrote; the rest are the judge's notes.
                    if (producerRunId) {
                        if (!cursor) reads.push(artifactId);
                        notePages.push(cursor ?? null);
                        noteRunIds.push(producerRunId);
                    }
                    if (producerRunId && failFirstNoteRead && !cursor && !interruptedNotes.has(artifactId)) {
                        interruptedNotes.add(artifactId);
                        throw new Error(`Temporary Home interruption for ${artifactId}`);
                    }
                    if (signedHome) return signedHome.discussion({ actionId: id, input: value, context: {
                        surface: 'cli', authority: 'present_user', serverId: session.serverId, expectedAccountId: accountId,
                    }, signal });
                    const page = discussions.list(artifactId);
                    if (judge !== 'improve_saves_twice') return page;
                    // This Home has a newer note from another Run on the same Work. Only scoped reads skip it before paging.
                    const sample = page.discussions[0];
                    const root = sample?.firstMessage;
                    const producer = root?.producerV1;
                    const unrelated = sample && root && producer?.kind === 'workflow' ? { ...sample,
                        firstMessage: { ...root, producerV1: { ...producer, runId: 'unrelated-run' } } } : undefined;
                    const all = unrelated ? [unrelated, ...page.discussions] : page.discussions;
                    const matching = producerRunId ? all.filter(thread => {
                        const source = thread.firstMessage?.producerV1;
                        return source?.kind === 'workflow' && source.runId === producerRunId;
                    }) : all;
                    const offset = cursor ? Number(cursor) : 0;
                    return { ...page, discussions: matching.slice(offset, offset + 2),
                        nextCursor: offset + 2 < matching.length ? String(offset + 2) : null };
                }
                expect(id).toBe(WORKFLOW_RUN_GET_ACTION_ID_V1);
                return { run: { id: runId, sourceArtifactId: null, ownerAccountId: accountId, visibleTeamId: null,
                    origin: { kind: 'direct', originSessionId }, state: following ? 'running' : 'succeeded', revision: 1, machineId: workspace.machineId,
                    workflowCustodyState: following ? 'pending' : 'settled', originDeliveryAckRevision: null,
                    availability: { pause: false, resumeBoundary: false, restoreWorkspace: false, cancel: false,
                        inspectExecution: false, disabledReasons: [] }, attentionRequired: false, failureUnseen: false,
                    invocationAttentionRequired: false, attentionSeenFailureAt: null, createdAt: at, updatedAt: at, finishedAt: following ? null : at },
                    acceptedContext: { startedBy: 'user', source: { kind: 'catalog', ref: formatWorkflowDefinitionRefV1({
                        kind: 'plugin', contribution: { pluginId: DESIGN_PLUGIN_ID, localId: contribution.id },
                    }), version: PLUGIN_MANIFEST.version }, inputs: acceptedInputs, machineId: workspace.machineId,
                    executionTarget: { kind: 'session' }, origin: { kind: 'direct', originSessionId }, workspaceTarget: { project: workspace },
                    materializedLeaves: [], frozenChildren: {} }, callerAccess: { canEdit: true },
                    definition, authoredDefinition: definition, checkpoint: null,
                    ...(source ? { result, finalOutputInvocationId: source.index.id } : {}) };
            },
        }); });
        const review = () => element.querySelector<HTMLElement>('[role=group][aria-label="Design review"]');
        const notes = () => [...review()?.querySelectorAll<HTMLElement>('.dpc-note') ?? []];
        const tabs = () => [...element.querySelectorAll<HTMLButtonElement>('[role=tab]')];
        return { element, review, notes, tabs, reads, notePages, noteRunIds, close, deliver, previewReads, onOpenInDetails };
    }
    async function observeArrivals(acceptedInputs: Record<string, unknown>) {
        vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
        onTestFinished(() => vi.unstubAllGlobals());
        const lifetime = new AbortController();
        const element = document.createElement('section');
        document.body.append(element);
        onTestFinished(async () => { await act(async () => lifetime.abort()); element.remove(); releaseRemaining(); });
        const launch = resolveConfiguredWidgetInputs({ instance: designPanelPublication(runId, session).source.instance,
            descriptor, providedContext: {}, viewerValues: {} });
        expect(launch.status).toBe('ready');
        if (launch.status !== 'ready') return;
        const at = '2026-12-01T10:00:00Z';
        const run = { id: runId, sourceArtifactId: null, ownerAccountId: accountId, visibleTeamId: null,
            origin: { kind: 'direct', originSessionId }, state: 'running', revision: 1, machineId: workspace.machineId,
            workflowCustodyState: 'pending', originDeliveryAckRevision: null,
            availability: { pause: false, resumeBoundary: false, restoreWorkspace: false, cancel: false,
                inspectExecution: false, disabledReasons: [] }, attentionRequired: false, failureUnseen: false,
            invocationAttentionRequired: false, attentionSeenFailureAt: null, createdAt: at, updatedAt: at, finishedAt: null };
        const acceptedContext = { startedBy: 'user', source: { kind: 'catalog', ref: formatWorkflowDefinitionRefV1({
            kind: 'plugin', contribution: { pluginId: DESIGN_PLUGIN_ID, localId: DESIGN_PANEL_WORKFLOW.id },
        }), version: PLUGIN_MANIFEST.version }, inputs: acceptedInputs, machineId: workspace.machineId,
        executionTarget: { kind: 'session' }, origin: { kind: 'direct', originSessionId }, workspaceTarget: { project: workspace },
        materializedLeaves: [], frozenChildren: {} };
        let drop!: (error: Error) => void;
        let finish!: (observation: unknown) => void;
        const transport = new Promise<unknown>((resolve, reject) => { finish = resolve; drop = reject; });
        let receive: ((page: unknown) => void) | undefined;
        const readCandidate = vi.fn(async (ref: { artifactId: string; revision: typeof savedRevision }) => {
            const artifact = saved.get(ref.artifactId)!;
            return { artifactId: ref.artifactId, revision: ref.revision, work: artifact.body, title: String(artifact.header.title) };
        });
        const panel = {
            signal: lifetime.signal, session, launchInput: launch.input, readCandidate,
            onImplement: vi.fn(), onOpenInDetails: vi.fn(),
            async observeInvocations(_id: string, callback: (page: unknown) => void) {
                receive = callback;
                return { dispose() {} };
            },
            async executeAction(id: string) {
                if (id === WORKFLOW_RUN_GET_ACTION_ID_V1) return { run, acceptedContext, callerAccess: { canEdit: true },
                    definition, authoredDefinition: definition, checkpoint: null };
                if (id === 'discussion.list') return discussions.list('committed-1');
                expect(id).toBe('workflow.run.wait');
                return transport;
            },
        };
        const readRetained = vi.fn(readInvocations);
        await act(async () => { mountDesignPanelWidget({ ...panel, element, readInvocations: readRetained }); });
        const cancelled = { ...run, state: 'cancelled', finishedAt: at };
        publishInvocations = async () => {
            try {
                expect(receive).toBeTypeOf('function');
                if (cancelledWhileFollowed) {
                    // The coordinator committed the result, but the watch never delivered it.
                    expect(readRetained).not.toHaveBeenCalled();
                    expect(readCandidate).not.toHaveBeenCalled();
                    await act(async () => finish({ observation: 'terminal', matchedCondition: 'terminal', run: cancelled }));
                    expect(readRetained).toHaveBeenCalledOnce();
                    expect(readCandidate.mock.calls.map(([ref]) => ref.artifactId)).toEqual(['committed-1']);
                    expect(element.querySelector('[role=tab][aria-selected=true]')?.textContent).toContain('Clearer hero 0');
                    return;
                }
                const page = await readInvocations();
                await act(async () => { receive?.(page); });
                expect(readCandidate).toHaveBeenCalledOnce();
                await act(async () => { receive?.(page); });
                expect(readCandidate).toHaveBeenCalledOnce();
                await act(async () => drop(new Error('Connection to the run closed.')));
                expect(element.querySelector('[role=tablist]')).toBeTruthy();
                expect(element.querySelector('[role=alert]')?.textContent).toContain('Connection to the run closed.');

                const reopened = document.createElement('section');
                document.body.append(reopened);
                onTestFinished(() => reopened.remove());
                await act(async () => { mountDesignPanelWidget({ ...panel, element: reopened, readInvocations: readRetained,
                    async executeAction() { return { run: cancelled, acceptedContext,
                        callerAccess: { canEdit: true }, definition, authoredDefinition: definition, checkpoint: null }; },
                }); });
                expect(readRetained).toHaveBeenCalledOnce();
                expect(reopened.querySelector('[role=tablist]')).toBeTruthy();
                expect(readCandidate.mock.calls.map(([ref]) => ref.artifactId)).toEqual(['committed-1', 'committed-1']);
            } catch (error) {
                arrivalAssertion = error;
            } finally {
                releaseRemaining();
            }
        };
    }
    if (improving) {
        const outcome = Promise.resolve().then(() => designPanelStartAction.run({ runId, sessionId: originSessionId, brief: start.brief, engines: [engines[1]!],
            judgeEngine: { agentTarget: judgeAgent }, improve: { ref: target.ref, revision: target.revision, frameId: 'hero', rounds: 3 },
            ...(judge === 'improve' ? { engineLabels: { improve: 'Author at Start', judge: 'Judge at Start' } } : {}),
        }, context));
        if (judge === 'improve_replay_refused' || judge === 'improve_image_requester_refused') {
            const reason = judge === 'improve_replay_refused' ? 'browser_media_unavailable' : 'artifact_not_found';
            await expect(outcome).resolves.toMatchObject({ state: 'interrupted', reason });
            expect(capturedFrames).toHaveLength(2);
            expect(screenshotOpens).toEqual(judge === 'improve_replay_refused' ? []
                : [{ requester: 'unrelated-requester', imageId: [...screenshots.keys()][0] }]);
            expect(providerDispatches).toBe(0);
            expect(judgeProviderImages).toEqual([]);
            expect(improvementSaves).toEqual([]);
            const { invocationDetails } = await readInvocations();
            const projection = projectDesignImprovementRounds({ runId, revision: target.revision, invocations: invocationDetails });
            expect(projection).toMatchObject({
                bestRevision: target.revision,
                rounds: [{ round: 0, status: 'saved' },
                    { round: 1, status: 'failed', reason: { code: reason } }],
            });
            expect(projection.rounds[1]).not.toHaveProperty('review');
            return;
        }
        if (judge === 'improve_capture_denied') {
            await expect(outcome).resolves.toMatchObject({ state: 'interrupted', reason: 'requester_mismatch' });
            expect(improvementLaunches).toEqual([]);
            expect(improvementReviews).toEqual([]);
            expect(improvementSaves).toEqual([]);
            return;
        }
        if (judge === 'improve_save_failed') {
            await expect(outcome).resolves.toMatchObject({ state: 'interrupted', reason: 'artifact_conflict' });
            expect(improvementReviews).toEqual([1]);
            expect(improvementSaves).toEqual([{ artifactId: target.ref.artifactId, expectedRevision: target.revision }]);
            const { invocationDetails } = await readInvocations();
            expect(projectDesignImprovementRounds({ runId, revision: target.revision, invocations: invocationDetails }), JSON.stringify(invocationDetails.map(({ index, progress }) => ({ path: progress.invocationPath, state: index.lifecycle, reason: progress.reason })))).toMatchObject({
                bestRevision: target.revision,
                rounds: [
                    { round: 0, status: 'saved', revision: target.revision },
                    { round: 1, status: 'failed', reason: { code: 'artifact_conflict' } },
                ],
            });
            return;
        }
        if (judge === 'improve_stopped') {
            await expect(outcome).resolves.toMatchObject({ state: 'cancelled' });
            expect(improvementLaunches).toHaveLength(2);
            expect(JSON.stringify(improvementLaunches[1]?.values)).toContain('Improved hero 1');
            expect(improvementLaunches[1]?.values).toContainEqual(expect.objectContaining({ frames: {
                hero: expect.objectContaining({ frameRevision: 4 }),
            } }));
            expect(improvementReviews).toEqual([1]);
            expect(capturedFrames).toHaveLength(2);
            expect(improvementSaves).toEqual([{ artifactId: target.ref.artifactId, expectedRevision: target.revision }]);
            const { invocationDetails } = await readInvocations();
            expect(projectDesignImprovementRounds({ runId, revision: target.revision, invocations: invocationDetails })).toMatchObject({
                bestRevision: { headerVersion: 1, bodyVersion: 4 },
                rounds: [
                    { round: 0, status: 'saved', revision: target.revision },
                    { round: 1, status: 'saved', revision: { headerVersion: 1, bodyVersion: 4 } },
                ],
            });
            expect(noteThreads).toHaveLength(2);
            const stoppedCard = await openFinishedPanel();
            const savedRound = stoppedCard.tabs().find(tab => tab.getAttribute('aria-label') === 'Round 1');
            expect(savedRound).toBeDefined();
            await act(async () => savedRound?.click());
            await vi.waitFor(() => expect(stoppedCard.notes().map(note => note.textContent)).toEqual([
                expect.stringContaining('Round 1 heading'), expect.stringContaining('Consider the overall flow'),
            ]));
            await stoppedCard.close();
            return;
        }
        if (judge === 'improve_saves_twice') {
            const settled = await outcome;
            const { invocationDetails } = await readInvocations();
            expect(settled, JSON.stringify({ outcome: settled, failures: invocationDetails.filter(({ index }) => index.lifecycle === 'failed')
                .map(({ progress }) => ({ path: progress.invocationPath, cause: progress.reason })) })).toMatchObject({ state: 'succeeded' });
            expect(improvementSaves).toEqual([target.revision, afterSaveRevision].map(expectedRevision =>
                ({ artifactId: target.ref.artifactId, expectedRevision })));
            const persistedByRound = [0, 1].map(round => invocationDetails.filter(({ index, progress }) => index.runId === runId
                && progress.invocationPath.scope.some(scope => scope.kind === 'iteration'
                    && scope.blockId === 'improveRounds' && scope.index === round)).length);
            // Each completed round persists the existing authoring and nested note-loop records; folded setup stays outside the loop.
            expect(persistedByRound).toEqual([12, 12]);
            // Seed, the version the first round is saved on, an exact read of the newly saved best, and the two current-head mutation reads.
            expect(seedReads).toEqual([
                { artifactId: target.ref.artifactId, revision: target.revision },
                { artifactId: target.ref.artifactId },
                { artifactId: target.ref.artifactId },
                { artifactId: target.ref.artifactId, revision: afterSaveRevision },
                { artifactId: target.ref.artifactId },
            ]);
            const saved = invocationDetails.filter(({ index, progress }) => index.runId === runId && index.lifecycle === 'completed'
                && progress.invocationPath.blockId === DESIGN_PANEL_KEEP_BEST_ID)
                .map(({ progress }) => DesignPanelImproveEvaluationSchema.parse(progress.result).best);
            expect(saved).toMatchObject([
                { ref: target.ref, revision: afterSaveRevision },
                { ref: target.ref, revision: { ...afterSaveRevision, bodyVersion: afterSaveRevision.bodyVersion + 1 } },
            ]);
            expect(projectDesignImprovementRounds({ runId, revision: target.revision, invocations: invocationDetails }).rounds)
                .toMatchObject([{ round: 0, status: 'saved' }, { round: 1, status: 'saved', revision: afterSaveRevision },
                    { round: 2, status: 'saved', revision: { ...afterSaveRevision, bodyVersion: afterSaveRevision.bodyVersion + 1 } }]);
            expect(noteThreads).toHaveLength(4);
            const first = await openFinishedPanel(undefined, false, true);
            const showRound = async (card: typeof first, round: number) => {
                const tab = card.tabs().find(item => item.getAttribute('aria-label')?.split(',')[0] === `Round ${round}`);
                expect(tab).toBeDefined();
                await act(async () => tab?.click());
            };
            const retry = () => [...first.element.querySelectorAll<HTMLButtonElement>('button')].find(button => button.textContent === 'Load again');
            await vi.waitFor(() => expect(retry()).toBeDefined());
            expect(first.notePages).toEqual([null]);
            await act(async () => retry()?.click());
            await showRound(first, 1);
            await vi.waitFor(() => expect(first.notes().map(note => note.textContent)).toEqual([
                expect.stringContaining('Round 1 heading'), 'Consider the overall flow',
            ]));
            await showRound(first, 2);
            expect(first.notes().map(note => note.textContent)).toEqual([
                expect.stringContaining('Round 2 heading'), 'Consider the overall flow',
            ]);
            expect(first.reads).toEqual([target.ref.artifactId, target.ref.artifactId]);
            expect(first.notePages).toEqual([null, null, '2']);
            expect(first.noteRunIds).toEqual([runId, runId, runId]);
            expect(retry()).toBeUndefined();
            await first.close();

            discussions.resolve(noteThreads[1]!);
            const runCount = store.list().length;
            const reopened = await openFinishedPanel(undefined, false, false, afterSaveRevision.bodyVersion);
            const button = (label: string) => [...reopened.element.querySelectorAll('button')]
                .find(item => item.textContent?.trim() === label || item.getAttribute('aria-label') === label);
            await showRound(reopened, 2);
            expect(reopened.notes().map(note => note.textContent)).toEqual([
                expect.stringContaining('Round 2 heading'), 'Consider the overall flow',
            ]);
            await showRound(reopened, 1);
            expect(reopened.previewReads.filter(revision => revision.bodyVersion === afterSaveRevision.bodyVersion))
                .toEqual([afterSaveRevision]);
            expect(button('Open Round 1 again')).toBeDefined();
            expect(reopened.element.querySelector('[role=alert]')?.textContent)
                .toContain('Temporary interruption opening the saved round');
            await act(async () => button('Open Round 1 again')?.click());
            expect(reopened.previewReads.filter(revision => revision.bodyVersion === afterSaveRevision.bodyVersion))
                .toEqual([afterSaveRevision, afterSaveRevision]);
            await vi.waitFor(() => expect(reopened.notes().map(note => note.textContent)).toEqual([
                expect.stringContaining('Round 1 heading'),
            ]));
            expect(button('Open Round 1 again')).toBeUndefined();
            await act(async () => button('Open in Details')?.click());
            expect(reopened.onOpenInDetails).toHaveBeenCalledWith(expect.objectContaining({
                ref: { ...target.ref, revision: afterSaveRevision },
                round: { runId, round: 1 },
            }), expect.anything());
            expect(store.list()).toHaveLength(runCount);
            await showRound(reopened, 2);
            expect(reopened.notes().map(note => note.textContent)).toEqual([
                expect.stringContaining('Round 2 heading'), 'Consider the overall flow',
            ]);
            expect(reopened.reads).toEqual([target.ref.artifactId]);
            expect(reopened.notePages).toEqual([null, '2']);
            expect(reopened.noteRunIds).toEqual([runId, runId]);
            return;
        }
        // The design was saved again after this version was drawn: the round starts from the chosen version and becomes the newest one.
        if (judge === 'improve_older_version') {
            const settled = await outcome;
            expect(settled, JSON.stringify(store.list().filter(row => row.lifecycle === 'failed').map(row => ({ block: row.blockId, reason: row.reason })))).toMatchObject({ state: 'succeeded' });
            expect(improvementLaunches[0]?.values).toContainEqual(seed);
            expect(improvementSaves).toEqual([{ artifactId: target.ref.artifactId, expectedRevision: improvementHeadAtStart }]);
            return;
        }
        if (judge === 'improve_keeps_first') {
            const settled = await outcome;
            expect(settled, JSON.stringify(settled)).toMatchObject({ state: 'succeeded' });
            expect(captureWorkRevisions).toEqual([target.revision, target.revision, afterSaveRevision]);
            expect(improvementSaves).toEqual([{ artifactId: target.ref.artifactId, expectedRevision: target.revision }]);
            const { invocationDetails } = await readInvocations();
            expect(projectDesignImprovementRounds({ runId, revision: target.revision, invocations: invocationDetails })).toMatchObject({
                bestRevision: afterSaveRevision,
                rounds: [{ round: 0, status: 'saved' }, { round: 1, status: 'saved', revision: afterSaveRevision },
                    { round: 2, status: 'rejected', baseRevision: afterSaveRevision }],
            });
            return;
        }
        const completed = await outcome;
        expect(completed, JSON.stringify({ outcome: completed, invocations: store.list().map(row => ({ block: row.blockId, state: row.lifecycle, reason: row.reason })) })).toMatchObject({ state: 'succeeded' });
        expect(improvementLaunches.map(({ engine, target }) => ({ engine, target }))).toEqual([
            { engine: engines[1]!.modelSelection, target: 'detached_run' }, { engine: engines[1]!.modelSelection, target: 'detached_run' },
        ]);
        expect(improvementReviews).toEqual([1, 2]);
        expect(roundsAtJudgeAdmission[0]?.rounds.at(-1)).toMatchObject({
            round: 1, status: 'running', startedAt: expect.any(String),
        });
        expect(roundsAtJudgeAdmission[1]?.rounds.at(-1)).toMatchObject({
            round: 2, status: 'running', startedAt: expect.any(String),
        });
        expect(improvementLaunches.map(({ tools, unlisted }) => ({ tools, unlisted }))).toEqual([
            { tools: [], unlisted: 'deny' }, { tools: [], unlisted: 'deny' },
        ]);
        expect(improvementLaunches[1]?.values).toContainEqual(seed);
        expect(JSON.stringify(improvementLaunches[1]?.values)).not.toContain('Improved hero 1');
        expect(capturedFrames).toHaveLength(structureReview ? 0 : 3);
        expect(nativeJudgeInputs).toHaveLength(2);
        const expectedStructuredInput = structureReview ? undefined : { v: 1, workflowImageInputCount: 2 };
        expect(nativeJudgeInputs.map(input => (input as { structuredInput?: unknown }).structuredInput)).toEqual([
            expectedStructuredInput, expectedStructuredInput,
        ]);
        expect(judgeProviderImages).toEqual(structureReview ? []
            : [0, 1, 0, 2].map(index => ({ type: 'image', data: rendererFrames[index], mimeType: 'image/png' })));
        expect(improvementSaves).toEqual([{ artifactId: target.ref.artifactId, expectedRevision: target.revision }]);
        expect(saved.size).toBe(0);
        const { invocationDetails } = await readInvocations();
        if (sandboxUnavailable) {
            const captures = invocationDetails.filter(({ index, progress }) => index.lifecycle === 'completed'
                && (progress.invocationPath.blockId === 'captureBase' || progress.invocationPath.blockId === 'captureDraft'));
            expect(captures.map(({ progress }) => progress.result)).toEqual([
                { unavailable: 'sandbox_unavailable' },
                { unavailable: 'sandbox_unavailable' },
                { unavailable: 'sandbox_unavailable' },
            ]);
        }
        const evaluations = invocationDetails.filter(({ index, progress }) => index.lifecycle === 'completed'
            && progress.invocationPath.blockId === DESIGN_PANEL_KEEP_BEST_ID);
        expect(evaluations.map(({ progress }) => progress.result)).toEqual(expect.arrayContaining([
            expect.objectContaining({ best: expect.not.objectContaining({ scene: expect.anything() }) }),
        ]));
        const canvas = { ref: target.ref, revision: afterSaveRevision };
        const anchor = { kind: 'canvas', canvas };
        const replyTarget = { kind: 'canvas_node', canvas };
        expect(evaluations[0]?.progress.result).not.toHaveProperty('notePublications');
        expect(evaluations[1]?.progress.result).toEqual(expect.objectContaining({
            best: expect.objectContaining(canvas),
            notePublications: [
                { title: expect.any(String), anchor, firstMessage: { replyTarget, content: { kind: 'canvas_node_comment',
                    node: { v: 1, ref: canvas.ref, baseRevision: canvas.revision,
                        frameId: 'hero', frameRevision: 4, nodeId: updatedWork!.frames.hero!.layerTree.roots[0] },
                    content: { v: 1, parts: [{ t: 'text', text: 'Round 2 heading' }] } } } },
                { title: expect.any(String), anchor,
                    firstMessage: { replyTarget, content: { v: 1, parts: [{ t: 'text', text: 'Consider the overall flow' }] } } },
            ],
        }));
        const rounds = projectDesignImprovementRounds({ runId, revision: target.revision, invocations: invocationDetails });
        expect(rounds).toMatchObject({
            bestRevision: afterSaveRevision,
            rounds: [
                { round: 0, status: 'saved', revision: target.revision },
                { round: 1, status: 'rejected', baseRevision: target.revision,
                    draft: { frames: { hero: { layerTree: { roots: expect.any(Array) } } } },
                    review: { better: false, decision: 'continue', basis: structureReview ? 'structure' : 'rendered' } },
                { round: 2, status: 'saved', revision: afterSaveRevision,
                    review: { better: true, decision: 'done', reason: 'The new hierarchy works.',
                        basis: structureReview ? 'structure' : 'rendered' } },
            ],
        });
        const firstEvaluation = evaluations[0];
        if (!firstEvaluation) throw new Error('Expected the first completed improvement evaluation');
        const legacyEvaluation = DesignPanelImproveEvaluationSchema.parse(firstEvaluation.progress.result);
        const legacyInvocations = invocationDetails.map(detail => detail === firstEvaluation ? {
            ...detail,
            progress: { ...detail.progress, result: { ...legacyEvaluation, best: { ...legacyEvaluation.best, scene: seed } } },
        } : detail);
        // Earlier retained evaluations carried this authoring scene. The viewer projection consumes only common fields.
        expect(projectDesignImprovementRounds({ runId, revision: target.revision, invocations: legacyInvocations }))
            .toEqual(rounds);
        if (judge === 'improve' || signedImprovement) {
            expect(noteThreads).toHaveLength(2);
            const parseEvaluation = vi.spyOn(designPanelImproveEvaluationProjection, 'safeParse');
            onTestFinished(() => parseEvaluation.mockRestore());
            const card = await openFinishedPanel();
            if (judge === 'improve') expect(card.element.textContent).toContain('with Author at Start, reviewed by Judge at Start');
            const showSavedRound = async (result: typeof card) => {
                const tab = result.tabs().find(row => row.getAttribute('aria-label') === 'Round 2');
                expect(tab).toBeDefined();
                await act(async () => tab?.click());
            };
            await showSavedRound(card);
            await vi.waitFor(() => expect(card.notes().map(note => note.textContent)).toEqual([
                expect.stringContaining('Round 2 heading'), expect.stringContaining('Consider the overall flow'),
            ]));
            expect(card.reads).toEqual([target.ref.artifactId]);
            expect(parseEvaluation).toHaveBeenCalledTimes(2);
            parseEvaluation.mockClear();
            await card.close();
            if (signedImprovement) {
                expect(signedHome!.signedWrites).toHaveLength(2);
                return;
            }
            discussions.resolve(noteThreads[1]!);
            const reopened = await openFinishedPanel();
            await showSavedRound(reopened);
            await vi.waitFor(() => expect(reopened.notes().map(note => note.textContent)).toEqual([expect.stringContaining('Round 2 heading')]));
            await act(async () => reopened.tabs()[1]!.click());
            expect(reopened.notes().map(note => note.textContent)).toEqual([
                expect.stringContaining('Round 1 heading'), expect.stringContaining('Consider the overall flow'),
            ]);
            expect(reopened.reads).toEqual([target.ref.artifactId]);
            expect(parseEvaluation).toHaveBeenCalledTimes(2);
        }
        return;
    }
    await expect(async () => designPanelStartAction.run({ ...start, target: { ...target, ref: {
        ...target.ref, serverId: 'another-home',
    } } }, context)).rejects.toMatchObject({ code: 'session_target_unavailable' });
    expect(store.list()).toEqual([]);
    const request = { ...start,
        ...(keepParts ? { keep: [{ ...keptFrame, nodeIds: ['card', 'copy'] }] } : largeSeed ? {} : { judgeEngine: { agentTarget: judgeAgent } }),
    };
    const result = designPanelStartAction.run(request, context);
    await expect(result).resolves.toBeDefined();
    let outcome = await result;
    if (signedReplay) {
        expect(outcome).toMatchObject({ state: 'paused', reason: 'approval_required' });
        expect(signedHome!.signedWrites).toHaveLength(0);
        for (let note = 0; note < 4; note += 1) {
            expect(outcome).toMatchObject({ state: 'paused', reason: 'approval_required' });
            const { invocationDetails } = await readInvocations();
            await signedHome!.retain(invocationDetails);
            const held = invocationDetails.find(({ index }) => index.lifecycle === 'waiting_for_approval');
            const execution = held?.progress.execution;
            const approval = ActionApprovalRequestCreatedResultSchema.parse(execution?.kind === 'action' ? execution.output : undefined);
            const replayer = createActionExecutor(deps);
            const decision = { artifactId: approval.artifactId, decision: 'approve' };
            const caller = { surface: 'cli', authority: 'present_user', actionCaller: { kind: 'host' },
                serverId: 'home', serverIdentityId: 'home', runtimeAccountId: accountId } as const;
            const approved = await replayer.execute('approval.request.decide', decision, caller);
            expect(approved, JSON.stringify(approved)).toMatchObject({ ok: true, result: { status: 'executed' } });
            await replayer.execute('approval.request.decide', decision, caller);
            expect(signedHome!.signedWrites).toHaveLength(note + 1);
            outcome = await resumeAdmittedRun!();
        }
    }
    expect(arrivalAssertion).toBeUndefined();
    if (oversizedParts) {
        expect(outcome).toMatchObject({
            state: 'succeeded',
            completedWithFailures: true,
            finalOutput: { variants: engines.map((_engine, index) => ({
                status: 'failed', index, reason: 'workflow_input_too_large',
            })) },
        });
        expect(launches).toEqual([]);
        expect(saved.size).toBe(0);
        expect(keepReads).toEqual([{ artifactId: keptFrame.ref.artifactId, revision: keptFrame.revision }]);
        return;
    }
    expect(outcome, JSON.stringify({ outcome, steps: store.list()
        .map(({ blockId, lifecycle, reason, reasonMessage }) => ({ blockId, lifecycle, reason, reasonMessage })) }))
        .toMatchObject({ state: 'succeeded' });
    if (largeSeed) {
        expect([...approvals.values()], JSON.stringify({ reasons: unavailableReasons,
            steps: store.list().map(({ blockId, reason }) => ({ blockId, reason })) })).toHaveLength(1);
        const approval = [...approvals.values()][0]!;
        expect(approval).toMatchObject({ status: 'executed', execution: { ok: true }, input: { target } });
        expect(JSON.stringify(approval.input)).not.toContain('Original pinned hero');
        expect(saved.size).toBe(1);
    }
    expect(launches).toEqual(expect.arrayContaining(engines.map(({ agentTarget, modelSelection }) =>
        ({ target: agentTarget, modelSelection, placement: 'detached_run' }))));
    const candidates = [...saved.keys()].map(candidate);
    const expectedCount = allFailed || refOnly || saveFails ? 0 : rendered ? 2 : 1;
    const summary = DesignPanelSummarySchema.parse(outcome && typeof outcome === 'object' && 'finalOutput' in outcome
        ? outcome.finalOutput : undefined);
    expect(summary.variants.filter(row => row.status === 'completed').map(row => row.results.variant))
        .toEqual(candidates);
    expect(saved.size).toBe(expectedCount);
    expect(seedReads).toEqual(Array.from({ length: 1 + (saveFails ? 1 : expectedCount) }, () =>
        ({ artifactId: target.ref.artifactId, revision: target.revision })));
    expect(keepReads).toEqual(keepParts ? [{ artifactId: keptFrame.ref.artifactId, revision: keptFrame.revision }] : []);
    expect(summary.variants.filter(row => row.status === 'failed')).toEqual(expectedCount === 2 ? [] : [
        ...(expectedCount === 0 ? [{ status: 'failed', index: 0,
            reason: allFailed ? 'provider_unavailable' : refOnly ? 'invalid_output' : 'artifact_create_failed' }] : []),
        { status: 'failed', index: 1, reason: 'provider_unavailable' },
        ...(arriving ? [{ status: 'failed', index: 2, reason: 'provider_unavailable' }] : []),
    ]);
    for (const [artifactId, artifact] of saved) {
        expect(artifactId).not.toBe(target.ref.artifactId);
        const frame = artifact.body.frames[candidate(artifactId).frameIds[0]!]!;
        expect(artifact.body.themeModes).toEqual(seed.themeModes);
        expect(artifact.body.breakpoints).toEqual(seed.breakpoints);
        expect(artifact.body.designSystem).toEqual(seed.designSystem);
        expect(frame.viewportId).toBe('phone');
        expect(frame.modeId).toBe('light');
        for (const mode of seed.themeModes) {
            expect(resolveDesignRenderScene(artifact.body, { frameId: frame.frameId, frameRevision: 1, modeId: mode.id }))
                .toMatchObject({ ok: true, viewport: { width: 390, height: 844 }, tokens: mode.tokens });
        }
        expect(Object.values(frame.layerTree.nodes)).toContainEqual({ kind: 'text', text: artifact.header.title });
    }
    expect(candidateReads).toEqual(keepParts || largeSeed ? [] : candidates.map(({ variant }) =>
        ({ id: 'artifact.get', input: { artifactId: variant.artifactId, revision: variant.revision } })));
    const shouldCritique = !keepParts && !largeSeed && judge !== 'unreadable' && expectedCount > 0;
    expect(critiques).toEqual(shouldCritique ? [{ target: judgeAgent, placement: 'detached_run' }] : []);
    if (shouldCritique) {
        if (rendered || retained || arriving) {
            expect(summary.critique).toEqual({ status: 'completed', reviews: candidates.map(({ variant, frameIds: [frameId] }) => {
                const { serverId, artifactId, revision } = variant;
                const canvas = { ref: { serverId, artifactId }, revision };
                const anchor = { kind: 'canvas', canvas };
                const replyTarget = { kind: 'canvas_node', canvas };
                const variantIndex = summary.variants.find(row => row.status === 'completed'
                    && row.results.variant.variant.artifactId === artifactId)?.index;
                expect(variantIndex).toBeDefined();
                const notes = [
                    { title: expect.any(String), anchor, firstMessage: { replyTarget, content: { kind: 'canvas_node_comment',
                        node: { v: 1, ref: canvas.ref, baseRevision: revision, frameId, frameRevision: 1,
                            nodeId: saved.get(artifactId)!.body.frames[frameId!]!.layerTree.roots[0] },
                        content: { v: 1, parts: [{ t: 'text', text: 'Clearer contrast' }] } } } },
                    { title: expect.any(String), anchor,
                        firstMessage: { replyTarget, content: { v: 1, parts: [{ t: 'text', text: 'Consider the overall flow' }] } } },
                ];
                return { variant, variantIndex, basis: judge === 'retained' ? 'structure' : 'rendered',
                    notes: notes.map(note => ({ note, variantIndex })) };
            }) });
            const imagesInCandidateOrder = candidates.flatMap(({ variant }) => [...screenshots]
                .filter(([id]) => id.startsWith(`${variant.artifactId}-screenshot-`))
                .map(([, bytes]) => expect.objectContaining({ type: 'image', data: bytes.toString('base64') })));
            expect(judgeProviderImages.filter(block => (block as { type?: string }).type === 'image'))
                .toEqual(imagesInCandidateOrder);
            if (judge === 'rendered') {
                expect({ screenshots: captureBatch.peak, notePublications: publicationBatch.peak }).toEqual({
                    screenshots: candidates.length, notePublications: candidates.length,
                });
            }
        } else {
            expect(summary.critique).toEqual({ status: 'failed', reason: judge === 'failed' ? 'provider_unavailable' : 'invalid_candidate_reference' });
        }
    } else expect(summary.critique).toBeUndefined();
    if (rendered || retained) {
        expect(noteThreads).toHaveLength(rendered ? 4 : 2);
        const card = await openFinishedPanel(summary);
        await vi.waitFor(() => expect(card.notes().map(note => [note.tagName, note.textContent])).toEqual([
            ['BUTTON', expect.stringContaining('Clearer contrast')], ['SPAN', 'Consider the overall flow'],
        ]));
        expect(card.reads).toEqual([candidates[0]!.variant.artifactId]);
        if (signedHome) {
            expect(accountId).not.toBe(signedHome.custodianAccountId);
            expect(signedHome.signedWrites).toHaveLength(4);
            const foreign = await signedHome.refuseForeignWrite();
            expect(foreign.statusCode).toBe(401);
            const retried = await signedHome.retryWithDifferentIds();
            expect(retried.statusCode, retried.body).toBe(200);
            expect(retried.json()).toMatchObject({ discussion: { id: noteThreads[0] } });
        }
        if (judge === 'rendered') {
            const recovery = await openFinishedPanel(summary, false, true);
            const [firstArtifactId, secondArtifactId] = candidates.map(({ variant }) => variant.artifactId);
            const retryReview = () => [...recovery.element.querySelectorAll<HTMLButtonElement>('button')]
                .find(button => button.textContent === 'Load again');
            await vi.waitFor(() => expect(retryReview()).toBeDefined());
            await act(async () => recovery.tabs()[1]!.click());
            await vi.waitFor(() => expect(recovery.reads).toEqual([firstArtifactId, secondArtifactId]));
            await vi.waitFor(() => {
                expect(retryReview()).toBeDefined();
                expect(recovery.element.textContent).toContain(`Temporary Home interruption for ${secondArtifactId}`);
            });
            await act(async () => recovery.tabs()[0]!.click());
            expect(recovery.reads).toEqual([firstArtifactId, secondArtifactId]);
            expect(retryReview()).toBeDefined();
            await act(async () => retryReview()!.click());
            await vi.waitFor(() => expect(recovery.reads).toEqual([firstArtifactId, secondArtifactId, firstArtifactId]));
            await vi.waitFor(() => expect(recovery.notes()).toHaveLength(2));
            expect(retryReview()).toBeUndefined();
            await act(async () => recovery.tabs()[1]!.click());
            expect(recovery.notes()).toHaveLength(0);
            expect(retryReview()).toBeDefined();
            expect(recovery.reads).toEqual([firstArtifactId, secondArtifactId, firstArtifactId]);
            await recovery.close();

            vi.stubGlobal('AbortController', browser.window.AbortController);
            vi.stubGlobal('AbortSignal', browser.window.AbortSignal);
            vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
            onTestFinished(() => vi.unstubAllGlobals());
            const { variant: { revision, ...ref }, frameIds: [frameId] } = candidates[0]!;
            const note = discussions.list(ref.artifactId).discussions.find(row => row.firstMessage?.content && 'kind' in row.firstMessage.content
                && row.firstMessage.content.kind === 'canvas_node_comment');
            const first = note?.firstMessage;
            if (!first?.content || !('kind' in first.content) || first.content.kind !== 'canvas_node_comment' || !frameId) throw new Error('Expected the published anchored note');
            const candidate = saved.get(ref.artifactId)!;
            const design = await createDesignMixFixture({ team: true, firstVariant: {
                ref, revision, frameId, frameRevision: first.content.node.frameRevision,
            } });
            onTestFinished(() => design.dispose());
            design.rows.set(ref.artifactId, candidate.body);
            design.titles.set(ref.artifactId, String(candidate.header.title));
            const root = document.createElement('main');
            root.innerHTML = '<p id="status"></p><button id="retry" hidden>Retry</button><button id="more" hidden></button><ul id="works"></ul><section id="work"></section>';
            document.body.append(root);
            const lifetime = new AbortController();
            onTestFinished(async () => { await act(async () => lifetime.abort()); root.remove(); });
            const openSideChat = vi.fn<PluginUiHostApi['openSideChat']>();
            const publishCurrentUiContext = vi.fn<NonNullable<PluginUiHostApi['publishCurrentUiContext']>>();
            let receiveAction: Parameters<NonNullable<PluginUiHostApi['watchCurrentUiAction']>>[0] | undefined;
            await act(() => mountDesignPageFixture({
                surface: { mount: { kind: 'page' }, target: { kind: 'session', sessionId: originSessionId },
                    accountScope: { serverId: ref.serverId, accountId } },
                launchInput: { artifactId: ref.artifactId, frameId, revision, originalRevision: revision }, signal: lifetime.signal,
                hostApi: {
                    openSideChat, publishCurrentUiContext,
                    async watchCurrentUiAction(receive: typeof receiveAction) { receiveAction = receive; return { dispose() {} }; },
                    async watchResource() { return { dispose() {} }; },
                    async executeAction(id: string, value: unknown) {
                        if (id === 'artifact.get') return design.executeNative(id, StrictJsonValueSchema.parse(value));
                        if (id === DESIGN_ACTION_IDS.settings) return { preferences: {} };
                        if (id === 'discussion.list') return discussions.list(ref.artifactId);
                        if (id === 'discussion.read') return { v: 1, serverId: ref.serverId, discussionId: first.discussionId,
                            messages: [first], hasMoreOlder: false, messageSeq: first.seq, incomplete: false };
                        throw new Error(id);
                    },
                },
            }));
            const button = (label: string) => [...root.querySelectorAll('button')]
                .find(item => (item.getAttribute('aria-label') ?? item.textContent?.trim()) === label);
            await vi.waitFor(() => expect(root.querySelector('.dce-pin')).not.toBeNull());
            await act(async () => root.querySelector<HTMLButtonElement>('.dce-pin')?.click());
            expect(root.querySelector('.dce-thread')?.textContent).toContain('Clearer contrast');
            const { nodeId, frameRevision } = first.content.node;
            // Another view edits the same saved Work while Details stays pinned.
            const savedEdit = await design.invoke(DESIGN_ACTION_IDS.edit, { ref, expectedRevision: revision, frameId,
                expectedFrameRevision: frameRevision, mutationId: 'other-view',
                operations: [{ op: 'set_styles', nodeId, styles: { color: '#334455' } }] });
            const headRevision = design.revisions.get(ref.artifactId)!;
            const newFrame = design.rows.get(ref.artifactId)!.frames[frameId]!;
            expect(savedEdit).toMatchObject({ verdict: 'committed', revision: headRevision });
            expect(headRevision.bodyVersion).toBeGreaterThan(revision.bodyVersion);
            expect(button('Refine with this')).toBeDefined();
            await act(async () => button('Refine with this')?.click());
            expect(openSideChat).not.toHaveBeenCalled();
            expect(button('Refine latest')).toBeDefined();
            await act(async () => button('Refine latest')?.click());
            await vi.waitFor(() => expect(openSideChat).toHaveBeenCalledOnce());
            const request = openSideChat.mock.calls[0]?.[0];
            const detail = request?.kind === 'seed' ? request.seed.currentUiContext?.detail : undefined;
            expect(request).toMatchObject({ kind: 'seed', seed: { prompt: 'Clearer contrast' } });
            expect(detail).toMatchObject({ parentMessageRef: first.messageRef, target: {
                ...first.content.node, baseRevision: headRevision, frameRevision: newFrame.frameRevision,
            } });
            const published = () => publishCurrentUiContext.mock.calls.at(-1)?.[0]?.commands
                ?.find(command => command.title === 'Propose a change')?.command;
            await vi.waitFor(() => expect(published()).toMatchObject({ kind: 'executeAction',
                action: DESIGN_ACTION_IDS.proposalsCreate, input: { target: detail?.target, parentMessageRef: first.messageRef },
            }));
            const command = published();
            if (command?.kind !== 'executeAction') throw new Error('Expected the mounted proposal command');
            const proposal = { ...StrictJsonValueSchema.parse(command.input) as Record<string, unknown>,
                localId: 'refine-the-panel-note', rationale: 'Sharper contrast',
                operations: [{ op: 'set_styles', nodeId, styles: { color: '#06192c' } }] };
            const result = await design.invoke(DESIGN_ACTION_IDS.proposalsCreate, proposal);
            expect(result).toHaveProperty('message.discussionId', first.discussionId);
            await act(async () => receiveAction?.({ action: DESIGN_ACTION_IDS.proposalsCreate,
                input: StrictJsonValueSchema.parse(proposal), result: StrictJsonValueSchema.parse(result) }));
            const propose = root.querySelector<HTMLButtonElement>('.dce-propchip');
            expect(propose).not.toBeNull();
            await act(async () => propose?.click());
            expect(root.querySelector('[aria-label="Proposal"]')?.textContent).toContain('Sharper contrast');
        }
        if (retained) expect(card.review()?.textContent).toContain('structure only');
        else {
            await act(async () => card.tabs()[1]!.click());
            await vi.waitFor(() => expect(card.notes()).toHaveLength(2));
            await act(async () => card.notes()[0]!.click());
            expect(card.notes()[0]?.getAttribute('aria-pressed')).toBe('true');
            expect(card.reads).toEqual(candidates.map(({ variant }) => variant.artifactId));
        }
    }
    if (judge === 'failed') {
        await expect(designPanelStartAction.run(request, context)).resolves.toEqual(outcome);
        if (!outcome || typeof outcome !== 'object' || !('finalOutput' in outcome)) throw new Error('Expected the settled panel summary');
        const { variants } = DesignPanelSummarySchema.parse(outcome.finalOutput);
        const retained = variants.find(variant => variant.status === 'completed')?.results.variant;
        if (!retained?.frameIds[0]) throw new Error('Expected a retained panel variant to mix');
        const { revision, ...ref } = retained.variant;
        const mix = await createDesignMixFixture({ team: true,
            firstVariant: { ref, revision, frameId: retained.frameIds[0], frameRevision: 1 },
        });
        try {
            await expect(mix.invoke(DESIGN_ACTION_IDS.mixApply, { ...mix.selection,
                proposal: { parentMessageRef, localId: 'panel-mix-proposal' },
            })).resolves.toMatchObject({ kind: 'proposed' });
            expect(mix.proposals).toEqual([expect.objectContaining({ content: {
                kind: 'canvas_edit_proposal', proposal: expect.objectContaining({ target: expect.objectContaining({
                    ref: mix.selection.destination.ref, baseRevision: mix.selection.destination.revision,
                }) }),
            } })]);
            expect(mix.revisions.get(mix.selection.destination.ref.artifactId)).toEqual(mix.selection.destination.revision);
        } finally { await mix.dispose(); }
    }
    expect(requests).toEqual([expect.objectContaining({
        sessionId: originSessionId, itemId: runId, destination: 'both',
        placement: expect.objectContaining({ width: 'full' }),
        item: expect.objectContaining({ source: designPanelPublication(runId, session).source,
            height: { mode: 'auto', fallback: 'tall' } }),
    })]);
}, 180_000);

it.each([
    { target: { machineId: 'runner', directory: '/requester/project', workspaceRefId: 'requester-ref' }, refusal: null },
    { target: undefined, refusal: { code: 'target_unavailable' } },
    { target: { machineId: 'runner', directory: '/installed-owner/project', workspaceRefId: 'installed-owner-ref' },
        refusal: { code: 'target_unavailable', details: { errorCode: 'workspace_conflict' } } },
] as const)('starts a Sessionless Design panel through the requester workspace admission ($target)', async ({ target, refusal }) => {
    const runId = '1283b2cc-47fb-4324-b19a-3053514b5002';
    const accountId = 'requester';
    const { definition } = normalizePluginWorkflowContributionV1(DESIGN_PANEL_WORKFLOW, DESIGN_PLUGIN_ID);
    const workflow = formatWorkflowDefinitionRefV1({
        kind: 'plugin', contribution: { pluginId: DESIGN_PLUGIN_ID, localId: DESIGN_PANEL_WORKFLOW.id },
    });
    const admissionWrites: unknown[] = [];
    const manifest = PluginPortableReleaseManifestV1Schema.parse(PLUGIN_MANIFEST);
    const panelActions = manifest.contributes.actions.map(action => projectDaemonContributedActionDefinition(manifest, action));
    const owner = createWorkflowAccountRunActionOwner({
        resolveAccountId: async () => accountId,
        resolveEncryption: async () => ({ kind: 'available', witness: { mode: 'plain', version: 1, contentKeyFingerprint: null } }),
        normalizeAbsolutePath: path => path.startsWith('/') ? path : null,
        randomBytes: () => { throw new Error('Plain Account requires no key material'); },
        definitions: { get: async () => { throw new Error('Expected the installed Design Workflow'); } },
        readPluginWorkflows: () => [{ workflow, pluginId: DESIGN_PLUGIN_ID, version: PLUGIN_MANIFEST.version, title: 'Design panel', definition }],
        admitProjectWorkspace: async ({ projectTarget, accountId: requester, executionTargetKind, signal }) => {
            const admitted = await admitWorkflowProjectWorkspace({
                projectTarget, executionTargetKind, accountId: requester, currentServerId: 'home', signal,
                pathIsDirectory: async () => true,
                inspectLocation: async () => null,
                // The Account rows transport returns only the requesting person's rows.
                resolveWorkspaceRef: refId => {
                    const ownedRef = requester === accountId ? 'requester-ref' : 'installed-owner-ref';
                    return refId === ownedRef ? {
                        id: ownedRef, serverId: 'home', machineId: 'runner', rootPath: `/${requester}/project`, createdAtMs: 1,
                    } : null;
                },
            });
            return admitted.ok ? { ok: true, prepareWorkspace: admitted.prepare } : admitted;
        },
        resolveMaterializationContext: async () => ({ effects: {
            resolveTargetAvailability: async () => true,
            async readActionContract(id) {
                const declaration = panelActions.find(action => action.id === id);
                if (declaration) return freezeWorkflowActionContractV1(declaration);
                const native = ActionIdSchema.safeParse(id);
                return native.success ? freezeWorkflowActionContractV1(actionSpecToActionDefinitionV1(getActionSpec(native.data))) : null;
            },
        } }),
        storage: { async execute(operation) {
            if (operation.operation === 'get') throw Object.assign(new Error('Run does not exist'), { code: 'run_not_found' });
            if (operation.operation !== 'admit') throw new Error('Unexpected Run storage operation');
            admissionWrites.push(operation);
            return { kind: 'created', run: {
                id: runId, sourceArtifactId: null, ownerAccountId: accountId, visibleTeamId: null,
                origin: { kind: 'direct' }, state: 'queued', revision: 0, machineId: 'runner',
                workflowCustodyState: 'pending', originDeliveryAckRevision: null,
                finishedAt: null, attentionSeenFailureAt: null, failureUnseen: false, invocationAttentionRequired: false,
                attentionRequired: false, availability: { pause: true, resumeBoundary: false, restoreWorkspace: false,
                    cancel: true, inspectExecution: false, disabledReasons: [] },
                createdAt: '2026-01-01T00:00:00.000Z', updatedAt: '2026-01-01T00:00:00.000Z',
            } };
        } },
    });
    const signal = new AbortController().signal;
    const context = {
        plugin: { id: DESIGN_PLUGIN_ID, version: PLUGIN_MANIFEST.version }, signal,
        accountScope: { serverId: 'home', accountId },
        services: { actions: { async execute(id: string, value: unknown) {
            expect(id).toBe(WORKFLOW_RUN_START_ACTION_ID_V1);
            return owner.execute({ actionId: WORKFLOW_RUN_START_ACTION_ID_V1, input: WorkflowRunStartRequestV1Schema.parse(value),
                context: { surface: 'plugin', authority: 'account_automation', serverId: 'home', expectedAccountId: accountId,
                    callerPermissionMode: 'default',
                    externalActionTarget: target ? { kind: 'machine', machineId: target.machineId, project: target } : undefined,
                    signal } });
        } } },
    } as unknown as PluginAccountActionContext;
    const start = () => Promise.resolve().then(() => designPanelStartAction.run({
        runId, brief: 'Create a clearer hero',
        target: { ref: { serverId: 'home', artifactId: 'artifact' }, revision: { headerVersion: 1, bodyVersion: 3 },
            frames: [{ frameId: 'hero', frameRevision: 3 }] },
        engines: ['agent:happier.agent.claude/claude'],
    }, context));
    if (refusal) {
        await expect(start()).rejects.toMatchObject(refusal);
        expect(admissionWrites).toEqual([]);
    } else {
        await expect(start()).resolves.toMatchObject({ admission: 'created', run: { id: runId, ownerAccountId: accountId } });
        expect(admissionWrites).toHaveLength(1);
    }
});

it.each([DESIGN_PANEL_WORKFLOW, DESIGN_PANEL_IMPROVE_WORKFLOW])(
    'publishes a fresh Board card when repeating a $id Run',
    async contribution => {
        const accountId = 'requester';
        const session = { serverId: 'home', sessionId: 'coding-session' };
        const project = { machineId: 'runner', directory: '/repo', checkoutRootPath: '/repo' };
        const witness = { mode: 'plain', version: 1, contentKeyFingerprint: null } as const;
        const workflow = formatWorkflowDefinitionRefV1({
            kind: 'plugin', contribution: { pluginId: DESIGN_PLUGIN_ID, localId: contribution.id },
        });
        const authored = normalizePluginWorkflowContributionV1(contribution, DESIGN_PLUGIN_ID).definition;
        const publication = authored.blocks.find(block => block.id === 'publish');
        if (!publication) throw new Error('Expected the authored Board publication');
        const definition = { ...authored, inputs: authored.inputs.filter(input => input.name === 'publication'),
            blocks: [publication], finalOutput: undefined };
        const runs = new Map<string, { run: unknown; acceptedEnvelope: string }>();
        const owner = createWorkflowAccountRunActionOwner({
            resolveAccountId: async () => accountId,
            resolveEncryption: async () => ({ kind: 'available', witness }),
            normalizeAbsolutePath: path => path.startsWith('/') ? path : null,
            randomBytes: () => { throw new Error('Plain Account requires no key material'); },
            definitions: { get: async () => { throw new Error('Expected the installed Design Workflow'); } },
            readPluginWorkflows: () => [{ workflow, pluginId: DESIGN_PLUGIN_ID, version: PLUGIN_MANIFEST.version, title: 'Design panel', definition }],
            prepareWorkspace: async () => ({ ok: true, workspaceTarget: { project } }),
            resolveMaterializationContext: async () => ({ effects: {
                resolveTargetAvailability: async () => true,
                readActionContract: async actionId => freezeWorkflowActionContractV1(actionSpecToActionDefinitionV1(getActionSpec(ActionIdSchema.parse(actionId)))),
            } }),
            storage: { async execute(operation) {
                if (!('runId' in operation)) throw new Error('Expected a single Run');
                const census = { runId: operation.runId, ownerAccountId: accountId, visibleTeamId: null,
                    encryptionMode: witness.mode, access: 'owner', ownerAccountCurrentness: witness,
                    dataEncryptionKey: null, callerDataEncryptionKey: null, recipients: [] };
                if (operation.operation === 'get') {
                    const record = runs.get(operation.runId);
                    if (record) return { ...record, keyCensus: census, checkpointEnvelope: null, resultEnvelope: null };
                    if (operation.prepareAdmission) return { run: null, keyCensus: census };
                    throw Object.assign(new Error('Run does not exist'), { code: 'run_not_found' });
                }
                if (operation.operation === 'run-key.census') return census;
                if (operation.operation !== 'admit') throw new Error('Unexpected Run storage operation');
                const run = { id: operation.runId, sourceArtifactId: null, ownerAccountId: accountId, visibleTeamId: null,
                    origin: { kind: 'direct' }, state: 'failed', revision: 1, machineId: project.machineId,
                    workflowCustodyState: 'pending', originDeliveryAckRevision: null,
                    finishedAt: '2026-01-01T00:00:00.000Z', attentionSeenFailureAt: null, failureUnseen: true,
                    invocationAttentionRequired: false, attentionRequired: true,
                    availability: { pause: false, resumeBoundary: false, restoreWorkspace: false, cancel: false,
                        inspectExecution: false, disabledReasons: [] },
                    createdAt: '2026-01-01T00:00:00.000Z', updatedAt: '2026-01-01T00:00:00.000Z' };
                runs.set(operation.runId, { run, acceptedEnvelope: String(operation.acceptedEnvelope) });
                return { kind: 'created', run };
            } },
        });
        const items = new Map<string, z.output<typeof SessionBoardItemUpsertInputV1Schema>>();
        const revision = 'ssr1.AAAACHN5c3JlY18xAAAAAQ';
        const widgetCandidates = loadPanelWidgetCandidates();
        const deps: ActionExecutorDeps = {
            widgetAccountScope: () => ({ serverId: session.serverId, accountId }),
            ...createCliWidgetInputActionDepsV1({
                getDeps: () => deps, serverId: session.serverId, accountId,
                readCandidates: async (_signal, owner) => owner?.sessionId === session.sessionId ? widgetCandidates : [],
                validateSession: async address => address.serverId === session.serverId && address.sessionId === session.sessionId,
            }),
            sessionBoardAction: async ({ actionId, input }) => {
                if (actionId === SESSION_BOARD_ACTION_IDS_V1[0]) return {
                    v: 1, serverId: session.serverId, sessionId: session.sessionId,
                    capabilities: { readTranscript: true, editSessionRecords: true },
                    layout: null, items: [], incomplete: false, page: { hasNext: false, cursor: null },
                };
                const request = SessionBoardItemUpsertInputV1Schema.parse(input);
                const currentItemRevision = items.has(request.itemId) ? revision : null;
                if (currentItemRevision !== request.expectedItemRevision) {
                    return projectSessionBoardActionFailureV1({ error: 'session_board_revision_conflict', currentItemRevision });
                }
                const placement = { itemId: request.itemId, placement: request.placement ?? {} };
                const placed = applySessionBoardItemPlacementV1({ v: 1, tabs: [] }, placement);
                if (!placed.ok) return createSessionBoardFailureV1(placed.error);
                const destination = resolveSessionBoardItemPlacementDestinationV1(placed.layout, placement);
                items.set(request.itemId, request);
                return { v: 1, serverId: session.serverId, sessionId: session.sessionId,
                    result: { operation: 'upsert_item', itemId: request.itemId, outcome: 'created',
                        itemRevision: revision, layoutRevision: revision },
                    destination,
                    itemDestination: request.destination, preview: { title: 'Design panel', sourceKind: 'widget' } };
            },
        };
        const executor = createActionExecutor(deps);
        const initialRunId = randomUUID();
        const context = { surface: 'ui', authority: 'present_user', callerPermissionMode: 'default',
            serverId: session.serverId, defaultSessionId: session.sessionId,
            externalActionTarget: { kind: 'machine', machineId: project.machineId, project } } as const;
        async function startAndPublish(runId: string, request: object) {
            await expect(owner.execute({ actionId: WORKFLOW_RUN_START_ACTION_ID_V1,
                input: WorkflowRunStartRequestV1Schema.parse({ ...request, runId }), context }))
                .resolves.toMatchObject({ admission: 'created' });
            const opened = openWorkflowAcceptedSnapshotStoredEnvelopeV1({ mode: 'plain',
                envelope: parseWorkflowStoredContentEnvelopeV1(runs.get(runId)?.acceptedEnvelope),
                binding: { v: 1, purpose: 'accepted_snapshot', accountId, runId } });
            if (opened.kind !== 'available') throw new Error('Expected the admitted Run');
            const store = createInMemoryWorkflowCoordinatorStore();
            const coordinator = createTestWorkflowCoordinator({
                store, resolveWorkspace: async () => ({ ok: true, workspace: project }),
                executeStep: async () => { throw new Error('Expected only the Board publication'); },
                action: { executor, buildContext: async () => ({ ...context, bypassApprovals: true }),
                    observeRun: async () => { throw new Error('Unexpected Run observer'); } },
            });
            const outcome = await coordinator.run({ ...opened.content, runId, originSessionId: session.sessionId });
            expect(outcome, JSON.stringify(store.list().map(({ blockId, lifecycle, reason }) => ({ blockId, lifecycle, reason }))))
                .toMatchObject({ state: 'succeeded' });
            expect(items.get(runId)).toMatchObject({ expectedItemRevision: null,
                item: { source: designPanelPublication(runId, session).source } });
            return opened.content;
        }
        let runId = initialRunId;
        let accepted = await startAndPublish(runId, { source: { kind: 'catalog', workflow },
            inputs: { publication: designPanelPublication(runId, session) } });
        for (const nextRunId of [randomUUID(), randomUUID()]) {
            const repeat = prepareWorkflowRunStartV1({ definition: accepted.authoredDefinition,
                acceptedContext: accepted, replay: { runId } });
            accepted = await startAndPublish(nextRunId, { source: repeat.source, inputs: repeat.inputs });
            runId = nextRunId;
        }
        expect(items.get(initialRunId)).toMatchObject({ item: { source: designPanelPublication(initialRunId, session).source } });
        expect(items.size).toBe(3);
    },
);
