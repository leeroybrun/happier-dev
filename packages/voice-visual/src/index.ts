import type {
    VoiceVisualBrowserActionDispatch,
    VoiceVisualBrowserPickerInput,
    VoiceVisualComputerBinding,
    VoiceVisualFeatureHost,
    VoiceVisualFeatureModule,
    VoiceVisualRefusal,
    VoiceVisualSelection,
} from '@happier-dev/protocol/voice/voiceVisualFeatureContract';

import { readBrowserVoiceActionBindingV1 } from '@happier-dev/protocol/actions/actionIdsBrowser';
import { COMPUTER_CAPTURE_ACTION_ID, COMPUTER_INPUT_ACTION_ID, COMPUTER_QUERY_ACTION_ID, COMPUTER_RECORDING_ACTION_IDS_V1 } from '@happier-dev/protocol/actions/actionIds';
import type { ActionExecuteResult } from '@happier-dev/protocol/actions/actionExecutionResult';
import { BrowserAutomationActionResultV1Schema, isBrowserAutomationPageObservationV1 } from '@happier-dev/protocol/browser/automation/v1';
import { ComputerActionResultV1Schema } from '@happier-dev/protocol/computer/v1';
import { readRecord } from '@happier-dev/protocol/inputs/inputRecords';

import { mountVoiceBrowserPicker } from './browserPicker.js';
import { computerCaptureReceipt, createComputerShareDisclosure, createVoicePictureMarks, executeComputerAnnotation, presentComputerCapture, readComputerPictureConcealment } from './computerSharing.js';
import { showDesktopGuidance } from './desktopGuidance.js';
import { createVisualHandoff } from './handoff.js';
import { prepareMountedVoiceVisualTurn } from './multimodalClient.js';
import { createBrowserWatchSource, createComputerRegionWatchSource, createRunWatchSource, createVoiceWatch } from './watch.js';

export type { VoiceVisualFeatureModule } from '@happier-dev/protocol/voice/voiceVisualFeatureContract';
export { connectDesktopGuidancePresenter, presentDesktopGuidance } from './desktopGuidancePresentation.js';
export { readComputerPictureConcealment, recordComputerPicturePoint } from './computerSharing.js';

const PAGE_DATA = ['page_text', 'page_structure', 'screenshots'] as const;

function refuse(code: VoiceVisualRefusal['errorCode']): VoiceVisualRefusal {
    return { ok: false, errorCode: code, error: code };
}

export function createVoiceVisualFeature(host: VoiceVisualFeatureHost): VoiceVisualFeatureModule {
    type Selection = Readonly<
        | { kind: 'browser'; binding: VoiceVisualSelection; platform: NonNullable<ReturnType<VoiceVisualBrowserPickerInput['readView']>>['platform']; release(): void }
        | { kind: 'computer'; binding: VoiceVisualComputerBinding; release(): void }
    > | null;
    let selected: Selection = null;
    /** The Machine refused input against this picture, so only a new one helps, whatever is marked on it. */
    let outdatedPictureId: string | null = null;
    const shareListeners = new Set<() => void>();
    const readComputerShare = () => selected?.kind === 'computer' ? selected.binding : null;
    function setSelected(next: Selection): void {
        if (selected === next) return;
        selected = next;
        for (const listener of shareListeners) listener();
    }

    function clearVoiceVisualTarget(selection: VoiceVisualSelection): void {
        if (selected?.binding === selection) selected.release();
    }

    host.signal.addEventListener('abort', () => selected?.release(), { once: true });

    function canShare(input: Pick<VoiceVisualBrowserPickerInput, 'accountLifetime'>): boolean {
        return !host.signal.aborted && input.accountLifetime.isCurrent()
            && host.accountScopesEqual(host.readAccountScope(), input.accountLifetime.scope);
    }

    function selectVoiceVisualTarget(
        input: VoiceVisualBrowserPickerInput,
        target: VoiceVisualSelection['target'],
        access: VoiceVisualSelection['access'],
        platform: NonNullable<ReturnType<VoiceVisualBrowserPickerInput['readView']>>['platform'],
    ): boolean {
        const previous = selected;
        const controller = new AbortController();
        const binding: VoiceVisualSelection = {
            attemptId: host.attemptId, accountScope: input.accountLifetime.scope,
            ...(input.imageDestination ? { imageDestination: input.imageDestination } : {}),
            target: { ...target }, machineId: input.machineId, access, signal: controller.signal,
        };
        let retirement: ReturnType<typeof input.accountLifetime.onRetire> | undefined;
        setSelected({
            kind: 'browser',
            binding,
            platform,
            release: () => {
                if (selected?.binding === binding) setSelected(null);
                retirement?.dispose();
                controller.abort();
            },
        });
        retirement = input.accountLifetime.onRetire(() => clearVoiceVisualTarget(binding));
        if (controller.signal.aborted) retirement.dispose();
        previous?.release();
        return !controller.signal.aborted;
    }

    const feature: VoiceVisualFeatureModule = {
        available: true,
        mountVoiceBrowserPicker: (input, signal) => mountVoiceBrowserPicker(feature, input, signal),
        createComputerShareDisclosure(proposal, selectionSignal, admit) {
            return createComputerShareDisclosure(proposal, selectionSignal, async (share, signal) => {
                const lifetime = host.mergeSignals([host.signal, signal]);
                try {
                    if (lifetime.signal.aborted) return refuse('tool_cancelled');
                    return await admit(share, lifetime.signal);
                } finally {
                    lifetime.dispose();
                }
            });
        },
        createVoicePictureMarks(selectionSignal) {
            return createVoicePictureMarks(host.mergeSignals([host.signal, selectionSignal]).signal);
        },
        reviewComputerShare(proposal, input) {
            return createComputerShareDisclosure(proposal, input.signal, async share => {
                if (!canShare(input) || !input.sourceId.trim()) return refuse('target_unavailable');
                const controller = new AbortController();
                const previous = selected;
                let retirement: ReturnType<typeof input.accountLifetime.onRetire> | undefined;
                const binding: VoiceVisualComputerBinding = {
                    ...share, sourceId: input.sourceId, accountScope: input.accountLifetime.scope, signal: controller.signal,
                    marks: createVoicePictureMarks(controller.signal),
                    release() {
                        if (selected?.binding === binding) setSelected(null);
                        retirement?.dispose();
                        controller.abort();
                    },
                };
                setSelected({ kind: 'computer', binding, release: binding.release });
                retirement = input.accountLifetime.onRetire(binding.release);
                if (controller.signal.aborted) retirement.dispose();
                previous?.release();
                return controller.signal.aborted ? refuse('tool_cancelled') : binding;
            });
        },
        readComputerShare,
        subscribeShare(listener) {
            shareListeners.add(listener);
            return () => { shareListeners.delete(listener); };
        },
        async executeComputerAction(actionId, operands, scope, dispatch, signal, share = readComputerShare(), refreshPicture = false) {
            if (!share || !host.accountScopesEqual(share.accountScope, scope)) return refuse('target_unavailable');
            if (actionId === COMPUTER_INPUT_ACTION_ID && share.access !== 'use') return refuse('access_denied');
            const lifetime = host.mergeSignals([share.signal, signal]);
            try {
                if (lifetime.signal.aborted) return refuse('tool_cancelled');
                const readHeldResult = (): ActionExecuteResult | undefined => {
                    const held = share.marks.read();
                    if (!held) return;
                    const concealment = readComputerPictureConcealment(held.person);
                    if (actionId === COMPUTER_QUERY_ACTION_ID && concealment) return refuse('access_denied');
                    const needsNewPicture = refreshPicture || held.picture.id === outdatedPictureId;
                    if (actionId === COMPUTER_CAPTURE_ACTION_ID && (concealment || (!needsNewPicture && (held.person.marks.length || held.voice.marks.length)))) {
                        if (needsNewPicture) return refuse('access_denied');
                        return held.picture.geometry
                            ? { ok: true, result: computerCaptureReceipt(held.picture.id, held.picture.geometry) }
                            : refuse('target_unavailable');
                    }
                };
                const heldResult = readHeldResult();
                if (heldResult) return heldResult;
                const request = actionId === COMPUTER_RECORDING_ACTION_IDS_V1.start
                    ? { durationMs: operands?.durationMs, destination: { kind: 'capture' } }
                    : operands;
                const result = await dispatch({ ...request, ...share.source, sourceId: share.sourceId }, {
                    account: share.accountScope, machineId: share.source.machineId, signal: lifetime.signal,
                });
                if (actionId === COMPUTER_INPUT_ACTION_ID) {
                    const action = result.ok ? ComputerActionResultV1Schema.safeParse(result.result).data : null;
                    const code = !result.ok ? result.errorCode : action?.status === 'failed' ? action.code : null;
                    if (code === 'observation_required' || code === 'stale_capture') outdatedPictureId = share.marks.read()?.picture.id ?? null;
                    return result;
                }
                if (lifetime.signal.aborted) return refuse('tool_cancelled');
                return readHeldResult() ?? (actionId === COMPUTER_CAPTURE_ACTION_ID ? presentComputerCapture(share, result) : result);
            } catch (error) {
                if (lifetime.signal.aborted) return refuse('tool_cancelled');
                throw error;
            } finally {
                lifetime.dispose();
            }
        },
        executeComputerAnnotation(request) {
            const binding = selected?.kind === 'computer' ? selected.binding : null;
            return executeComputerAnnotation(binding && host.accountScopesEqual(binding.accountScope, request.input.scope)
                ? binding.marks : undefined, request);
        },
        presentComputerCapture,
        createVisualHandoff: (ports, reviewSignal = host.signal) => createVisualHandoff(reviewSignal, ports),
        prepareMountedTurn: (input, ports) => prepareMountedVoiceVisualTurn(host, input, ports),
        createVoiceWatch: createVoiceWatch(host.signal),
        createRunWatchSource,
        createComputerRegionWatchSource,
        createBrowserWatchSource,
        async showDesktopGuidance(invoke, source, presentation) {
            const lifetime = host.mergeSignals([host.signal, source.signal]);
            const result = await showDesktopGuidance(invoke, { ...source, signal: lifetime.signal }, presentation)
                .catch(error => {
                    lifetime.dispose();
                    throw error;
                });
            if (result.ok) {
                void result.done.then(lifetime.dispose, lifetime.dispose);
            } else {
                lifetime.dispose();
            }
            return result;
        },
        readVoiceBrowserPicker(input) {
            if (!canShare(input) || !input.processingDestination.trim()) return null;

            // Keep the presented row and navigation together. Share only resolves that exact view.
            const views = new Map(input.listViews().map(view => [view.key, {
                row: { key: view.key, title: view.title, url: view.url },
                target: { browserSessionId: view.browserSessionId, viewId: view.viewId,
                    navigationGeneration: view.navigationGeneration },
            }]));
            return {
                rows: Array.from(views.values(), view => view.row),
                disclose({ key, access }) {
                    const view = views.get(key);
                    if (!view) return null;
                    let shared = false;
                    return {
                        disclosure: { source: view.row, processingDestination: input.processingDestination, data: PAGE_DATA, access },
                        share() {
                            if (shared || !canShare(input)) return false;

                            const current = input.readView(key);
                            const target = view.target;
                            if (!current || current.browserSessionId !== target.browserSessionId
                                || current.viewId !== target.viewId || current.navigationGeneration !== target.navigationGeneration) return false;

                            shared = true;
                            return selectVoiceVisualTarget(input, target, access, current.platform);
                        },
                    };
                },
            };
        },
        readVoiceVisualSelection(attemptId) {
            return attemptId === host.attemptId && selected?.kind === 'browser' ? selected.binding : null;
        },
        clearVoiceVisualTarget,
        async executeBrowserAction(call, execute) {
            const { selection, actionId, actionRequestId, operands } = call;
            if (!selection) return refuse('target_unavailable');
            if (selected?.kind !== 'browser' || selection !== selected.binding || call.signal?.aborted) return refuse('tool_cancelled');

            const action = readBrowserVoiceActionBindingV1(actionId);
            if (!action) return refuse('target_unavailable');
            const { kind, access } = action;
            if (kind === 'click' && !('reviewedClick' in operands)) return refuse('invalid_tool_call');
            const readIsConcealed = () => access === 'see' && host.hasConcealedBrowserDraft?.(selection);
            if (readIsConcealed()) return refuse('access_denied');

            if (!actionRequestId.trim() || 'browserSessionId' in operands || 'viewId' in operands || 'navigationGeneration' in operands) {
                return refuse('invalid_tool_call');
            }

            const { timeoutMs, ...payload } = operands;
            const { browserSessionId, viewId } = selection.target;
            let request: Parameters<VoiceVisualBrowserActionDispatch<unknown>>[1];
            switch (kind) {
                case 'listViews':
                    request = { browserSessionId };
                    break;
                case 'focusView':
                    request = { kind, commandId: actionRequestId, browserSessionId, viewId };
                    break;
                case 'openView': {
                    if (typeof payload.url !== 'string') return refuse('invalid_tool_call');
                    if (!selected.platform) return refuse('target_unavailable');
                    const newViewId = host.createBrowserViewId();
                    request = {
                        kind, commandId: actionRequestId, browserSessionId, viewId: newViewId, openerViewId: viewId,
                        target: { kind: 'externalUrl', targetId: newViewId, url: payload.url },
                        platform: selected.platform, engineOverride: 'managed', focus: true,
                    };
                    break;
                }
                case 'cancelActive':
                    request = { browserSessionId, viewId };
                    break;
                default:
                    request = {
                        v: 1, ...selection.target, actionKind: kind, payload, timeoutMs,
                        automationRequestId: actionRequestId, requestedBy: 'agent',
                        requesterRef: { kind: 'account', id: selection.accountScope.accountId },
                    };
            }
            const merged = host.mergeSignals([selection.signal, call.signal]);
            try {
                const dispatch = (sent: typeof request, requestId: string) =>
                    execute(action.id as Parameters<VoiceVisualBrowserActionDispatch<unknown>>[0], sent, {
                        surface: 'voice', authority: 'account_automation', voiceActionTransport: 'mounted_client',
                        ...(selection.access === 'use' ? { shareConsentGranted: true as const } : {}),
                        serverId: selection.accountScope.serverId, expectedAccountId: selection.accountScope.accountId,
                        externalActionTarget: { kind: 'machine', machineId: selection.machineId },
                        defaultSessionId: null, actionRequestId: requestId, signal: merged.signal,
                    });
                // The person shares the tab, so its next page is shared too, however late it opened. The target names the page
                // Voice last saw: a look moves on to the page shown now, a step on the page is refused until Voice looked.
                const readPage = (settled: unknown) => {
                    const { result: answer, details } = readRecord(settled);
                    const parsed = BrowserAutomationActionResultV1Schema.safeParse(answer ?? details);
                    return parsed.success ? parsed.data : null;
                };
                let result = await dispatch(request, actionRequestId);
                const page = readPage(result);
                let observedNavigationGeneration: number | undefined;
                if (!call.stayOnObservedPage && access === 'see' && 'automationRequestId' in request && page?.errorCode === 'stale_navigation'
                    && page.navigationGenerationBefore === page.navigationGenerationAfter && !merged.signal.aborted) {
                    const { navigationGenerationAfter: navigationGeneration } = page;
                    const requestId = `${actionRequestId}:${navigationGeneration}`;
                    result = await dispatch({ ...request, navigationGeneration, automationRequestId: requestId }, requestId);
                    if (result.ok && isBrowserAutomationPageObservationV1(request)) observedNavigationGeneration = navigationGeneration;
                }
                if (merged.signal.aborted && access === 'see' && result.ok) return refuse('tool_cancelled');
                if (readIsConcealed()) return refuse('access_denied');
                if (observedNavigationGeneration !== undefined) {
                    Object.assign(selection.target, { navigationGeneration: observedNavigationGeneration });
                }
                return result;
            } finally {
                merged.dispose();
            }
        },
    };
    return feature;
}
