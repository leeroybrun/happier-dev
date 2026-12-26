import { existsSync } from 'node:fs';
import { describe, expect, it, vi } from 'vitest';
import type { ActionExecuteResult } from '@happier-dev/protocol/actions/actionExecutionResult';
import { BrowserContextItemV1Schema } from '@happier-dev/protocol/browser/context/v1';
import { registerVoiceVisualFeature } from './registerVoiceVisualFeature';

const { machineRpc, download } = vi.hoisted(() => ({ machineRpc: vi.fn(), download: vi.fn() }));
vi.mock('@/sync/domains/transfers/runtime/transferRuntime', async (importOriginal) => ({
    ...await importOriginal<typeof import('@/sync/domains/transfers/runtime/transferRuntime')>(),
    downloadDaemonWorkspaceFileToDestination: download,
}));
vi.mock('@/sync/runtime/orchestration/serverScopedRpc/serverScopedMachineRpc', async (importOriginal) => ({
    ...await importOriginal<typeof import('@/sync/runtime/orchestration/serverScopedRpc/serverScopedMachineRpc')>(),
    machineRpcWithServerScope: machineRpc,
}));

const machineRefusal = { ok: false, errorCode: 'permission_denied', error: 'permission_denied' } as const;
const scope = { serverId: 'home', accountId: 'requester' };

async function mountedBrowser(access: 'see' | 'use') {
    const attempt = new AbortController();
    const surface = new AbortController();
    const feature = await registerVoiceVisualFeature({
        attemptId: 'attempt', signal: attempt.signal, readAccountScope: () => scope,
    });
    if (!feature.available) throw new Error('Expected the installed visual feature');
    const rows = ['other', 'draft'].map(viewId => ({
        key: viewId, browserSessionId: 'browser', viewId, navigationGeneration: 3, url: null, title: viewId, platform: 'web' as const,
    }));
    const picker = feature.mountVoiceBrowserPicker({
        machineId: 'remote', accountLifetime: { scope, isCurrent: () => true, onRetire: () => ({ dispose() {} }) },
        processingDestination: 'Local conversation', listViews: () => rows, readView: key => rows.find(row => row.key === key) ?? null,
    }, surface.signal);
    expect(picker?.disclose({ key: 'draft', access })?.share()).toBe(true);
    const selection = feature.readVoiceVisualSelection('attempt')!;
    return { feature, attempt, surface, selection };
}

async function mountBrowserControl(selection: Awaited<ReturnType<typeof mountedBrowser>>['selection']) {
    const { browserSessionId, viewId, navigationGeneration } = selection.target;
    const { applyBrowserControlEvent, createBrowserControlState } = await import('@/sync/domains/browser/control');
    const { buildBrowserAdapterCapabilities } = await import('@/sync/domains/browser/adapters/capabilities');
    const { registerBrowserRuntimeControlAdapter } = await import('@/sync/domains/browser/actions/runtimeControlRegistry');
    const created = applyBrowserControlEvent(createBrowserControlState(), {
        kind: 'sessionCreated', eventId: 'session-created', browserSessionId, profileId: 'profile', occurredAt: 1,
    });
    let state = applyBrowserControlEvent(created, {
        kind: 'viewOpened', eventId: 'view-opened', browserSessionId, viewId, navigationGeneration, occurredAt: 2,
        target: { kind: 'externalUrl', targetId: 'test-page', url: 'https://example.test/' }, platform: 'web',
        adapterKind: 'chromiumSidecar', engineKind: 'streamedSurface', adapterCapabilities: buildBrowserAdapterCapabilities({
            adapterKind: 'chromiumSidecar', supportedTargetKinds: ['externalUrl'], supportedRenderEngines: ['streamedSurface'],
        }),
    });
    const stopControl = registerBrowserRuntimeControlAdapter({ browserSessionId, managedAutomationMachineId: selection.machineId,
        control: { readState: () => state, applyDispatchResult: () => {},
            accountLifetime: { scope, isCurrent: () => true, onRetire: () => ({ dispose() {} }) } },
    });
    return {
        stopControl,
        readView: () => state.viewsById[viewId],
        navigate() {
            state = applyBrowserControlEvent(state, {
                kind: 'navigationCommitted', browserSessionId, viewId, eventId: 'navigated', occurredAt: 4,
                currentUrl: 'https://example.test/next', navigationGeneration: navigationGeneration + 1,
            });
        },
    };
}

async function mountBrowserDraft(
    selection: Awaited<ReturnType<typeof mountedBrowser>>['selection'],
    readView: Awaited<ReturnType<typeof mountBrowserControl>>['readView'],
    source = { uri: 'data:image/png;base64,CQ==', width: 1, height: 1, scale: 1 },
) {
    const { browserSessionId, viewId, navigationGeneration } = selection.target;
    const { createBrowserContextAnnotationAdapter } = await import('@/sync/domains/browser/context/annotationAdapter');
    const { registerBrowserContextAnnotationAdapter } = await import('@/sync/domains/browser/context/runtimeAnnotationRegistry');
    const { startBrowserAnnotationDraft, updateBrowserAnnotationDocument } = await import('@/sync/domains/browser/context/annotationDraft');
    const { createBrowserContextState } = await import('@/sync/domains/browser/context/state');
    const captured = BrowserContextItemV1Schema.parse({ v: 1, kind: 'browserScreenshot', contextId: 'screenshot',
        sourceViewId: viewId, sourceAdapterKind: 'chromiumSidecar', fidelity: 'cdp', navigationGeneration,
        lifecycleState: 'available', redactionLevel: 'none', capturedAtMs: 3,
        media: { mediaId: 'image', mediaKind: 'image', width: source.width, height: source.height, sizeBytes: 1 },
        viewport: { width: source.width / source.scale, height: source.height / source.scale },
    });
    if (captured.kind !== 'browserScreenshot') throw new Error('Expected screenshot fixture');
    let context = startBrowserAnnotationDraft(createBrowserContextState(), { browserSessionId, viewId, navigationGeneration,
        source, capture: captured.media, nowMs: 3,
    });
    const adapter = createBrowserContextAnnotationAdapter({
        resolveBinding: () => ({ state: context, view: readView(), browserContextEnabled: true,
            contextCapabilities: { enabled: true, available: true, supportedContextKinds: ['browserAnnotation'],
                supportedAdapterKinds: ['chromiumSidecar'], screenshot: { supported: true, requiresAttachmentUploads: true },
                text: { maxSelectionChars: 20, maxSummaryChars: 20 }, disabledReasons: [], policyDeniedReasons: [] } }),
        onStateChange: next => { context = next; },
    });
    const stopAnnotation = registerBrowserContextAnnotationAdapter({ browserSessionId, viewId, scope, adapter });
    return {
        adapter, stopAnnotation,
        onDocumentChange(document: Parameters<typeof updateBrowserAnnotationDocument>[1]['document']) {
            context = updateBrowserAnnotationDocument(context, { viewId, document });
        },
    };
}

describe.runIf(existsSync(new URL('../../../../../packages/voice-visual', import.meta.url)))('mounted Browser Voice', () => {
    it('retires a prepared picture when the same shared tab changes page', async () => {
        const { feature, selection, attempt } = await mountedBrowser('see');
        const { viewId, navigationGeneration } = selection.target;
        const { stopControl, navigate, readView } = await mountBrowserControl(selection);
        const { storage } = await import('@/sync/domains/state/storage');
        const { createMachineFixture } = await import('@/dev/testkit/fixtures/machineFixtures');
        const previous = storage.getState();
        const machine = createMachineFixture({ id: selection.machineId });
        storage.setState({ machineRecordsByServerId: { ...previous.machineRecordsByServerId,
            [scope.serverId]: { [machine.id]: { ...machine, metadata: { ...machine.metadata!, happyHomeDir: '/machine-home' } } },
        } });
        const bytes = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVQIHWP4z8DwHwAFgAI/ScLttAAAAABJRU5ErkJggg==', 'base64');
        machineRpc.mockResolvedValueOnce({ protocolVersion: 1, result: BrowserContextItemV1Schema.parse({
            v: 1, kind: 'browserScreenshot', contextId: 'screenshot', sourceViewId: viewId, sourceAdapterKind: 'chromiumSidecar',
            fidelity: 'cdp', navigationGeneration, lifecycleState: 'available', redactionLevel: 'none', capturedAtMs: 3,
            media: { mediaId: 'image', mediaKind: 'image', width: 1, height: 1, sizeBytes: bytes.length,
                file: { sessionId: 'browser', storage: 'daemon', path: '/captures/page.png', mimeType: 'image/png', sha256: 'a'.repeat(64) } },
            viewport: { width: 1, height: 1 },
        }) });
        download.mockImplementationOnce(async ({ destination }) => {
            await destination.writeBytes(bytes);
            await destination.close();
            return { ok: true };
        });
        try {
            const observation = await feature.prepareSharedSpokenTurn('what-is-on-this-page', 'Happier Voice', attempt.signal);
            if (observation?.status !== 'sent') throw new Error(`Expected the picture, got ${JSON.stringify(observation)}`);
            expect(observation.result.images).toEqual([{ kind: 'image', mimeType: 'image/png', bytes: new Uint8Array(bytes) }]);
            expect(observation.result.source.isCurrent?.()).toBe(true);
            navigate();
            expect(readView()?.navigationGeneration).toBe(navigationGeneration + 1);
            expect(observation.result.source.isCurrent?.()).toBe(false);
            expect(machineRpc).toHaveBeenCalledOnce();
            expect(download).toHaveBeenCalledOnce();
        } finally {
            stopControl();
            attempt.abort();
            storage.setState({ machineRecordsByServerId: previous.machineRecordsByServerId });
            machineRpc.mockReset();
            download.mockReset();
        }
    });

    it('sends the open Browser drawing with a spoken turn and retires it when the drawing changes', async () => {
        const { feature, selection, attempt } = await mountedBrowser('see');
        const { stopControl, readView } = await mountBrowserControl(selection);
        const { adapter, stopAnnotation } = await mountBrowserDraft(selection, readView);
        const pngWithMark = Uint8Array.of(1, 2, 3);
        const stroke = vi.fn();
        vi.stubGlobal('Path2D', class {});
        vi.stubGlobal('Image', class {
            onload?: () => void;
            set src(_uri: string) { this.onload?.(); }
        });
        vi.stubGlobal('OffscreenCanvas', class {
            getContext() {
                return { drawImage() {}, translate() {}, save() {}, restore() {}, stroke };
            }
            async convertToBlob() {
                return new Blob([stroke.mock.calls.length ? pngWithMark : Uint8Array.of(9)], { type: 'image/png' });
            }
        });
        try {
            await adapter.applyOperations?.({ operations: [{ kind: 'mark.add', mark: {
                id: 'target', kind: 'ellipse', rect: { x: 0, y: 0, width: 1, height: 1 }, color: 'blue', size: 'm',
            } }] });
            const observation = await feature.prepareSharedSpokenTurn('press-this', 'Happier Voice', attempt.signal);
            expect(observation).toMatchObject({
                status: 'sent', result: { images: [{ kind: 'image', mimeType: 'image/png', bytes: pngWithMark }] },
            });
            if (observation?.status !== 'sent') throw new Error('Expected the marked Browser picture');
            expect(machineRpc).not.toHaveBeenCalled();
            expect(observation.result.source.isCurrent?.()).toBe(true);
            // Preparation alone does not disclose anything. The next words can still carry the picture.
            const submitted = await feature.prepareSharedSpokenTurn('first-sent', 'Happier Voice', attempt.signal);
            expect(submitted).toMatchObject({ status: 'sent', result: { images: [{ bytes: pngWithMark }] } });
            if (submitted?.status !== 'sent') throw new Error('Expected the marked Browser picture');
            submitted.result.source.didSendImage?.();
            stroke.mockClear();

            machineRpc.mockResolvedValue(machineRefusal);
            const next = await feature.prepareSharedSpokenTurn('unchanged', 'Happier Voice', attempt.signal);
            expect(next).toEqual({ status: 'refused', code: 'observation_unavailable' });
            expect(stroke).not.toHaveBeenCalled();

            await adapter.applyOperations?.({ operations: [{ kind: 'mark.add', mark: {
                id: 'target-2', kind: 'ellipse', rect: { x: 0, y: 0, width: 1, height: 1 }, color: 'blue', size: 'm',
            } }] });
            await expect(feature.prepareSharedSpokenTurn('edited', 'Happier Voice', attempt.signal))
                .resolves.toMatchObject({ status: 'sent', result: { images: [{ bytes: pngWithMark }] } });
            expect(observation.result.source.isCurrent?.()).toBe(false);
        } finally {
            vi.unstubAllGlobals();
            stopAnnotation();
            stopControl();
            attempt.abort();
            machineRpc.mockReset();
        }
    });

    it.each(['crop', 'element', 'arrow', 'large', 'wide'] as const)('sends one framed Browser picture from the %s tool', async (tool) => {
        const { feature, selection, attempt } = await mountedBrowser('see');
        const { stopControl, readView } = await mountBrowserControl(selection);
        const source = { uri: 'data:image/png;base64,CQ==', width: 1920, height: 1080, scale: 2 };
        const { onDocumentChange, stopAnnotation } = await mountBrowserDraft(selection, readView, source);
        const [{ createImageAnnotator }, { createBrowserAnnotatorElementTool }, { createBrowserAnnotationElementPicker }] = await Promise.all([
            import('@/components/ui/media/annotation/annotatorStore'),
            import('@/components/browser/annotation/browserAnnotatorElementTool'),
            import('@/sync/domains/browser/context/elementPickerAnnotationBridge'),
        ]);
        // The arrow points toward a button beyond its tip, close to the right edge.
        const subject = tool === 'arrow' ? { x: 1880, y: 302, width: 32, height: 18 }
            : tool === 'large' ? { x: 220, y: 140, width: 1520, height: 820 }
            : tool === 'wide' ? { x: 110, y: 220, width: 1250, height: 100 }
            : { x: 1440, y: 740, width: 64, height: 32 };
        const element = createBrowserAnnotatorElementTool({
            source,
            createPicker: onHover => createBrowserAnnotationElementPicker({
                onHover, scale: source.scale,
                query: async () => ({
                    v: 1, pickerRequestId: 'picked-button', viewId: selection.target.viewId,
                    navigationGeneration: selection.target.navigationGeneration, tier: 'injectedPage', audited: true,
                    status: 'selected', selectorPath: '#save', accessibleName: 'Save',
                    rect: { x: 720, y: 370, width: 32, height: 16 },
                }),
            }),
            recordElement: () => {},
        });
        const annotator = createImageAnnotator({ source, onDocumentChange, tools: { element } });
        const crop = { x: 1400, y: 700, width: 170, height: 120 };
        const outputPng = Uint8Array.of(7, 9);
        const drawImage = vi.fn<(image: unknown, x: number, y: number, width: number, height: number) => void>();
        const fillText = vi.fn();
        const canvases: { width: number; height: number }[] = [];
        vi.stubGlobal('Path2D', class {});
        vi.stubGlobal('Image', class {
            onload?: () => void;
            set src(_uri: string) { this.onload?.(); }
        });
        vi.stubGlobal('OffscreenCanvas', class {
            constructor(width: number, height: number) { canvases.push({ width, height }); }
            getContext() {
                return {
                    drawImage, fillText, measureText: () => ({ width: 30 }),
                    translate() {}, save() {}, restore() {}, stroke() {}, fill() {},
                };
            }
            async convertToBlob() { return new Blob([outputPng], { type: 'image/png' }); }
        });
        machineRpc.mockResolvedValue(machineRefusal);
        try {
            if (tool === 'crop') {
                annotator.setTool('crop');
                annotator.previewCrop(crop);
                annotator.commitCrop();
            } else if (tool === 'element') {
                const deactivate = element.activate(() => {});
                try {
                    await annotator.pickElement({ x: subject.x + 10, y: subject.y + 10 });
                } finally {
                    deactivate();
                }
            } else {
                annotator.apply([{ kind: 'mark.add', mark: tool === 'arrow' ? {
                    id: 'arrow', kind: 'arrow', from: { x: 1650, y: 165 }, to: { x: 1820, y: 260 },
                    color: 'blue', size: 'm',
                } : {
                    id: 'circled', kind: 'ellipse', rect: subject, color: 'blue', size: 'm',
                } }]);
            }
            const result = await feature.prepareSharedSpokenTurn('what-is-this', 'Happier Voice', attempt.signal);
            expect(result).toMatchObject({
                status: 'sent', result: { images: [{ kind: 'image', mimeType: 'image/png', bytes: outputPng }] },
            });
            expect(machineRpc).not.toHaveBeenCalled();
            expect(canvases).toHaveLength(1);
            const [{ width, height }] = canvases;
            const [[, dx, dy]] = drawImage.mock.calls;
            if (tool === 'crop') {
                expect({ x: -dx, y: -dy, width, height }).toEqual(crop);
                if (result?.status !== 'sent') throw new Error('Expected the cropped Browser picture');
                result.result.source.didSendImage?.();
                const repeated = await feature.prepareSharedSpokenTurn('next-words', 'Happier Voice', attempt.signal);
                expect(repeated?.status).not.toBe('sent');
                expect(machineRpc).not.toHaveBeenCalled();
            } else {
                expect(-dx).toBeLessThanOrEqual(subject.x);
                expect(-dy).toBeLessThanOrEqual(subject.y);
                expect(width - dx).toBeGreaterThanOrEqual(subject.x + subject.width);
                expect(height - dy).toBeGreaterThanOrEqual(subject.y + subject.height);
                expect(-dx).toBeGreaterThanOrEqual(0);
                expect(-dy).toBeGreaterThanOrEqual(0);
                expect(width - dx).toBeLessThanOrEqual(source.width);
                expect(height - dy).toBeLessThanOrEqual(source.height);
                if (tool === 'large') {
                    expect({ width, height }).toEqual({ width: source.width, height: source.height });
                } else {
                    expect(width * height).toBeLessThanOrEqual(source.width * source.height / 2);
                    expect(width).toBeGreaterThanOrEqual(source.width / 2);
                    expect(height).toBeGreaterThanOrEqual(source.height / 2);
                }
                if (tool === 'arrow') {
                    expect(-dx).toBeLessThanOrEqual(1650);
                    expect(-dy).toBeLessThanOrEqual(165);
                }
                if (tool === 'element') expect(fillText).toHaveBeenCalledWith('Save', expect.any(Number), expect.any(Number));
            }
        } finally {
            vi.unstubAllGlobals();
            stopAnnotation();
            stopControl();
            attempt.abort();
            machineRpc.mockReset();
        }
    });

    it('takes the covered Browser view for a Session attachment', async () => {
        const { feature, selection, attempt } = await mountedBrowser('see');
        const { stopControl, readView } = await mountBrowserControl(selection);
        const { adapter, stopAnnotation } = await mountBrowserDraft(selection, readView);
        const { installImageAnnotationCanvasBoundary } = await import('@/dev/testkit/mocks/imageAnnotationCanvas');
        const canvas = installImageAnnotationCanvasBoundary();
        try {
            await adapter.applyOperations?.({ operations: [
                { kind: 'crop.set', rect: { x: 0, y: 0, width: 1, height: 1 } },
                { kind: 'mark.add', mark: { id: 'hidden', kind: 'blur', rect: { x: 0, y: 0, width: 1, height: 1 }, size: 's' } },
            ] });
            const attachment = feature.readSharedObservation('Browser', 'session_attachment');
            expect(await attachment?.readImage(attempt.signal)).toEqual({
                kind: 'image', mimeType: 'image/png', bytes: new Uint8Array([9, 8, 7]),
            });
            expect(canvas.outputs[0]).toHaveLength(4);
            expect(canvas.events).toContain('opaqueFill');
            expect(machineRpc).not.toHaveBeenCalled();
        } finally {
            vi.unstubAllGlobals();
            stopAnnotation();
            stopControl();
            attempt.abort();
            machineRpc.mockReset();
        }
    });

    it('never requests fresh Browser pixels while the shared view has a concealed draft', async () => {
        const { feature, selection, attempt } = await mountedBrowser('see');
        const { stopControl, readView } = await mountBrowserControl(selection);
        const { adapter, stopAnnotation } = await mountBrowserDraft(selection, readView);
        machineRpc.mockResolvedValue(machineRefusal);
        try {
            const source = feature.readSharedObservation('Browser');
            if (!source) throw new Error('Expected shared Browser observation');
            await source.readImage(attempt.signal);
            expect(machineRpc).toHaveBeenCalledOnce();
            machineRpc.mockClear();
            await adapter.applyOperations?.({ operations: [{ kind: 'mark.add', mark: {
                id: 'secret', kind: 'blur', rect: { x: 0, y: 0, width: 1, height: 1 }, size: 's',
            } }] });
            const dispatch = vi.fn(async () => machineRefusal);
            const execute = feature.bindMountedBrowserTools(selection, dispatch);
            await expect(execute('browser.automation.snapshot', { timeoutMs: 1000 }, 'locked-read'))
                .resolves.toMatchObject({ ok: false, errorCode: 'access_denied' });
            expect(dispatch).not.toHaveBeenCalled();
            await expect(source.readImage(attempt.signal)).resolves.toBeNull();
            expect(machineRpc).not.toHaveBeenCalled();
        } finally {
            stopAnnotation();
            stopControl();
            attempt.abort();
            machineRpc.mockReset();
        }
    });
    it('binds view commands to the managed share and keeps sibling tabs out of tool results', async () => {
        const see = await mountedBrowser('see');
        const use = await mountedBrowser('use');
        const views = ['draft', 'other'].map(viewId => ({
            browserSessionId: 'browser', viewId, sourceId: viewId, platform: 'web',
            target: { kind: 'externalUrl', targetId: viewId, url: 'https://example.test/' }, adapterKind: 'streamedBrowserSurface', events: [],
        }));
        const dispatch = vi.fn<Parameters<typeof use.feature.bindMountedBrowserTools>[1]>()
            .mockResolvedValueOnce({ ok: true, result: { protocolVersion: 1, views } })
            .mockResolvedValue(machineRefusal);
        // The tab has gone on to another page since it was shared.
        const { registerBrowserRuntimeControlAdapter } = await import('@/sync/domains/browser/actions/runtimeControlRegistry');
        const { applyBrowserControlEvent, createBrowserControlState } = await import('@/sync/domains/browser/control');
        const { buildBrowserAdapterCapabilities } = await import('@/sync/domains/browser/adapters/capabilities');
        const state = applyBrowserControlEvent(createBrowserControlState(), {
            kind: 'viewOpened', eventId: 'opened', browserSessionId: 'browser', viewId: 'draft', navigationGeneration: 4, occurredAt: 1,
            target: { kind: 'externalUrl', targetId: 'draft', url: 'https://example.test/now' }, currentUrl: 'https://example.test/now', platform: 'web',
            adapterKind: 'chromiumSidecar', engineKind: 'streamedSurface', adapterCapabilities: buildBrowserAdapterCapabilities({
                adapterKind: 'chromiumSidecar', supportedTargetKinds: ['externalUrl'], supportedRenderEngines: ['streamedSurface'],
            }),
        });
        const unmount = registerBrowserRuntimeControlAdapter({ browserSessionId: 'browser', managedAutomationMachineId: 'remote',
            control: { readState: () => state, applyDispatchResult: () => {},
                accountLifetime: { scope, isCurrent: () => true, onRetire: () => ({ dispose() {} }) } } });
        const read = see.feature.bindMountedBrowserTools(see.selection, dispatch);
        const control = use.feature.bindMountedBrowserTools(use.selection, dispatch);
        try {
            await expect(read('browser.view.list', {}, 'list')).resolves.toMatchObject({
                ok: true, result: { views: [{ viewId: 'draft', url: 'https://example.test/now', title: null }] },
            });
            await expect(control('browser.view.focus', { viewId: 'other' }, 'inject')).resolves.toMatchObject({ errorCode: 'invalid_parameters' });
            await expect(control('browser.view.focus', {}, 'focus')).resolves.toBe(machineRefusal);
            await expect(control('browser.view.open', { url: 'https://example.test/' }, 'other')).resolves.toBe(machineRefusal);
            const openRequest = dispatch.mock.calls[2]?.[1];
            expect(openRequest).toHaveProperty('viewId', expect.any(String));
            const newViewId = openRequest && 'viewId' in openRequest ? openRequest.viewId : undefined;
            expect(['draft', 'other']).not.toContain(newViewId);
            expect(dispatch.mock.calls.map(([id, input, context]) => [id, input, context.externalActionTarget])).toEqual([
                ['browser.view.list', { browserSessionId: 'browser' }, { kind: 'machine', machineId: 'remote' }],
                ['browser.view.focus', { kind: 'focusView', commandId: 'focus', browserSessionId: 'browser', viewId: 'draft' }, { kind: 'machine', machineId: 'remote' }],
                ['browser.view.open', expect.objectContaining({ kind: 'openView', engineOverride: 'managed',
                    browserSessionId: 'browser', commandId: 'other', openerViewId: 'draft',
                    target: { kind: 'externalUrl', targetId: newViewId, url: 'https://example.test/' } }),
                    { kind: 'machine', machineId: 'remote' }],
            ]);
        } finally {
            unmount();
            see.attempt.abort();
            use.attempt.abort();
        }
    });

    it('sends a See read and a step to the shared tab as automation, the step without consent', async () => {
        const { feature, selection, attempt } = await mountedBrowser('see');
        const dispatch = vi.fn(async () => machineRefusal);
        expect(feature.bindMountedBrowserTools).toBeTypeOf('function');
        const execute = feature.bindMountedBrowserTools(selection, dispatch);
        await expect(execute('browser.automation.setValue', { payload: { locator: '#field', value: 'draft' }, timeoutMs: 1000 }, 'edit'))
            .resolves.toMatchObject(machineRefusal);
        expect(dispatch).toHaveBeenCalledExactlyOnceWith('browser.automation.setValue', expect.objectContaining({ viewId: 'draft' }),
            expect.not.objectContaining({ shareConsentGranted: true }));
        dispatch.mockClear();
        await expect(execute('browser.automation.snapshot', { timeoutMs: 1000 }, 'read')).resolves.toBe(machineRefusal);
        expect(dispatch).toHaveBeenCalledExactlyOnceWith('browser.automation.snapshot', expect.objectContaining({
            viewId: 'draft', requesterRef: { kind: 'account', id: 'requester' },
        }), expect.objectContaining({ authority: 'account_automation', defaultSessionId: null,
            externalActionTarget: { kind: 'machine', machineId: 'remote' } }));
        attempt.abort();
    });

    it('never clicks when the Machine cannot say what the form would send', async () => {
        const { feature, selection, surface } = await mountedBrowser('use');
        const readNothing = { ok: true, result: { v: 1, status: 'succeeded' } } as const;
        const dispatch = vi.fn<Parameters<typeof feature.bindMountedBrowserTools>[1]>()
            .mockResolvedValueOnce(machineRefusal).mockResolvedValueOnce(readNothing);
        const execute = feature.bindMountedBrowserTools(selection, dispatch);
        const input = { payload: { reviewedClick: { locator: '#send', field: { locator: '#to', value: 'draft@example.test' } } }, timeoutMs: 1000 };
        try {
            await expect(execute('browser.automation.click', input, 'refused', surface.signal)).resolves.toBe(machineRefusal);
            await expect(execute('browser.automation.click', input, 'older-machine', surface.signal)).resolves.toMatchObject({ ok: false });
            expect(dispatch.mock.calls.map(([id, request]) => [id, 'payload' in request && request.payload])).toEqual([
                ['browser.automation.queryElements', { locator: '#send', form: true }],
                ['browser.automation.queryElements', { locator: '#send', form: true }],
            ]);
            // No form was read, so the card has no draft to call "not sent".
            expect(feature.browserWork.read()).toMatchObject({ phase: 'working', review: null });
        } finally {
            surface.abort();
        }
    });

    it('retains the Browser Watch across Glance mounts and cancels on Watch Stop, source retirement or End', async () => {
        const { feature, selection, attempt, surface } = await mountedBrowser('see');
        const watch = feature.browserWatch;
        expect(watch).toBeDefined();
        const signalList: AbortSignal[] = [];
        const dispatch = vi.fn<Parameters<typeof feature.bindMountedBrowserTools>[1]>()
            .mockResolvedValueOnce(machineRefusal)
            .mockImplementation(async (_id, _request, context) => {
                signalList.push(context.signal);
                return new Promise<ActionExecuteResult>(() => {});
            });
        const start = () => watch.start(selection, { payload: { locator: '#ready' }, timeoutMs: 1000 }, 'watch', dispatch);

        start();
        await vi.waitFor(() => expect(watch.read(selection)).toEqual({
            kind: 'browser', status: 'unavailable', code: 'permission_denied', cause: machineRefusal,
        }));
        const popover = vi.fn();
        const unsubscribe = watch.subscribe(popover);
        start();
        unsubscribe();
        surface.abort();
        expect(watch.read(selection)).toMatchObject({ status: 'watching' });
        expect(signalList[0]?.aborted).toBe(false);
        feature.stopWatching(selection);
        expect(signalList[0]?.aborted).toBe(true);
        expect(watch.read(selection)).toMatchObject({ status: 'stopped' });

        start();
        feature.clearVoiceVisualTarget(selection);
        expect(signalList[1]?.aborted).toBe(true);
        expect(watch.read(selection)).toMatchObject({ status: 'unavailable', code: 'target_unavailable' });

        const next = await mountedBrowser('see');
        next.feature.browserWatch.start(next.selection, { payload: { locator: '#ready' }, timeoutMs: 1000 }, 'end', dispatch);
        next.attempt.abort();
        expect(signalList[2]?.aborted).toBe(true);
        attempt.abort();
    });
});
