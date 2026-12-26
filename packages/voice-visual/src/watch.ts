import type { ImageMarksDocumentV1, ImageMarksImageV1, ImageRectV1 } from '@happier-dev/protocol/sessions/media/imageMarksV1';
import type {
    VoiceVisualBrowserCondition as BrowserConditionResult,
    VoiceVisualComputerBinding,
    VoiceVisualComputerFrame as ComputerFrame,
    VoiceVisualRunWatchResult,
    VoiceVisualSelection,
    VoiceVisualWatchKind as WatchKind,
    VoiceVisualWatchSource as WatchSource,
    VoiceVisualWatchState as WatchState,
    VoiceWatchEvent,
} from '@happier-dev/protocol/voice/voiceVisualFeatureContract';

export type { VoiceWatchEvent, VoiceWatchSource } from '@happier-dev/protocol/voice/voiceVisualFeatureContract';

type RegionPixels = Readonly<{
    pixels: Uint8Array;
    offset: number;
    stride: number;
    rowBytes: number;
    rows: number;
}>;

type Region = Readonly<{ x: number; y: number; width: number; height: number }>;

function markBounds(mark: ImageMarksDocumentV1['marks'][number]): readonly Readonly<{ x: number; y: number }>[] {
    switch (mark.kind) {
        case 'arrow': return [mark.from, mark.to];
        case 'freehand': case 'highlighter': return mark.points;
        case 'text': case 'step': return [mark.at];
        default: return [mark.rect, { x: mark.rect.x + mark.rect.width, y: mark.rect.y + mark.rect.height }];
    }
}

/** The area a person marked on the held picture, in its image pixels: the crop, else the marks' bounds, else the whole picture. */
export function readHeldRegion(document: ImageMarksDocumentV1): Region {
    const { width, height } = document.image;
    const clamp = (rect: ImageRectV1): Region => {
        const x0 = Math.max(0, Math.floor(rect.x));
        const y0 = Math.max(0, Math.floor(rect.y));
        const x1 = Math.min(width, Math.max(x0 + 1, Math.ceil(rect.x + rect.width)));
        const y1 = Math.min(height, Math.max(y0 + 1, Math.ceil(rect.y + rect.height)));
        return x1 > x0 && y1 > y0 ? { x: x0, y: y0, width: x1 - x0, height: y1 - y0 } : { x: 0, y: 0, width, height };
    };
    if (document.crop) return clamp(document.crop);
    const points = document.marks.flatMap(markBounds);
    if (!points.length) return { x: 0, y: 0, width, height };
    const xs = points.map(point => point.x);
    const ys = points.map(point => point.y);
    const x = Math.min(...xs);
    const y = Math.min(...ys);
    // A single point or a straight line still watches the pixel row or column it covers.
    return clamp({ x, y, width: Math.max(...xs) - x, height: Math.max(...ys) - y });
}

/** Address the region in the live frame without copying its pixels; without a held picture that is the whole frame. */
function frameRegion(frame: Extract<ComputerFrame, { status: 'frame' }>, held: Readonly<{ image: ImageMarksImageV1; region: Region }> | null): RegionPixels {
    const { image, region } = held ?? { image: frame, region: { x: 0, y: 0, width: frame.width, height: frame.height } };
    const scaleX = frame.width / image.width;
    const scaleY = frame.height / image.height;
    const x0 = Math.max(0, Math.floor(region.x * scaleX));
    const y0 = Math.max(0, Math.floor(region.y * scaleY));
    const x1 = Math.min(frame.width, Math.ceil((region.x + region.width) * scaleX));
    const y1 = Math.min(frame.height, Math.ceil((region.y + region.height) * scaleY));
    return {
        pixels: frame.rgba,
        offset: (y0 * frame.width + x0) * 4,
        stride: frame.width * 4,
        rowBytes: Math.max(0, x1 - x0) * 4,
        rows: Math.max(0, y1 - y0),
    };
}

/**
 * Watch what the person marked on the held Computer picture, else the whole picture, in the share's live frames. The share's lifetime ends the
 * watch on Stop sharing, retirement or disconnect; an unavailable frame (stream ended, hidden source) ends it with its code.
 */
export function createComputerRegionWatchSource(
    binding: VoiceVisualComputerBinding,
    subscribeFrames: (receive: (frame: ComputerFrame) => void, signal: AbortSignal) => () => void,
    continueOnChange = false,
): WatchSource<'region'> | null {
    if (binding.signal.aborted) return null;
    const marked = binding.marks.read();
    const held = marked && { image: marked.picture.image, region: readHeldRegion(marked.person) };
    return {
        kind: 'region',
        signal: binding.signal,
        continueOnChange,
        subscribe(receive, operation) {
            let baseline: Uint8Array | undefined;
            let rowBytes = 0;
            let rows = 0;
            return subscribeFrames(frame => {
                if (operation.aborted) return;
                if (frame.status === 'unavailable') {
                    receive(frame);
                    return;
                }
                const sample = frameRegion(frame, held);
                const current = baseline;
                if (current && (rowBytes !== sample.rowBytes || rows !== sample.rows)) {
                    receive({ status: 'unavailable', code: 'region_geometry_changed' });
                    return;
                }
                rowBytes = sample.rowBytes;
                rows = sample.rows;
                let changed = false;
                if (current) {
                    for (let row = 0; row < rows && !changed; row += 1) {
                        const start = sample.offset + row * sample.stride;
                        const baselineStart = row * rowBytes;
                        for (let column = 0; column < rowBytes; column += 1) {
                            if (sample.pixels[start + column] !== current[baselineStart + column]) {
                                changed = true;
                                break;
                            }
                        }
                    }
                    if (!changed) return;
                }
                // Copy only the seed or the next baseline of a continuing watch.
                if (!current || continueOnChange) {
                    baseline = current ?? new Uint8Array(rowBytes * rows);
                    for (let row = 0; row < rows; row += 1) {
                        const start = sample.offset + row * sample.stride;
                        baseline.set(sample.pixels.subarray(start, start + rowBytes), row * rowBytes);
                    }
                }
                if (changed) receive({ status: 'changed' });
            }, operation);
        },
    };
}

function createConditionWatchSource<K extends 'run' | 'browser'>(
    kind: K,
    signal: AbortSignal,
    wait: (operation: AbortSignal) => Promise<VoiceWatchEvent<K>>,
    unavailableCode: string,
    continueOnChange = false,
): WatchSource<K> {
    return {
        kind,
        signal,
        continueOnChange,
        subscribe(receive, operation) {
            const observe = async () => {
                while (!operation.aborted) {
                    const event = await wait(operation);
                    receive(event);
                    if (!continueOnChange || event.status !== 'changed') return;
                }
            };
            void observe().catch(cause => {
                if (!operation.aborted) receive({ status: 'unavailable', code: unavailableCode, cause });
            });
            return undefined;
        },
    };
}

/** Use the existing terminal wait and release only this watch's demand. */
export function createRunWatchSource(
    signal: AbortSignal,
    waitForTerminal: (signal: AbortSignal) => Promise<VoiceVisualRunWatchResult>,
): WatchSource<'run'> {
    return createConditionWatchSource('run', signal, waitForTerminal, 'run_wait_unavailable');
}

/** Start the reviewed condition on the selected document using the existing Browser wait. */
export function createBrowserWatchSource(
    selection: VoiceVisualSelection,
    waitForCondition: (selection: VoiceVisualSelection, signal: AbortSignal) => Promise<BrowserConditionResult>,
    continueOnChange = false,
): WatchSource<'browser'> {
    return createConditionWatchSource('browser', selection.signal, operation => waitForCondition(selection, operation),
        'browser_condition_unavailable', continueOnChange);
}

type WatchSurface = Readonly<{
    publish(state: WatchState): void;
    reportCleanupError(error: unknown): void;
    signal?: AbortSignal;
}>;

/** Owns one event-driven watch across the mounted surfaces of a Voice attempt. */
export function createVoiceWatch(attempt: AbortSignal) {
    let active: Readonly<{ surface: WatchSurface; stop(publishStop: boolean): void }> | undefined;

    function start<K extends WatchKind>(source: WatchSource<K>, owner: WatchSurface): void {
        const { publish, reportCleanupError, signal: surface } = owner;
        if (attempt.aborted || surface?.aborted) return;
        active?.stop(active.surface !== owner);

        const { kind } = source;
        const operation = new AbortController();
        let release: (() => void) | undefined;

        function unsubscribe(dispose: () => void) {
            try {
                dispose();
            } catch (error) {
                reportCleanupError(error);
            }
        }

        function settle(result?: WatchState): void {
            if (operation.signal.aborted) return;
            active = undefined;
            attempt.removeEventListener('abort', retireAttempt);
            source.signal.removeEventListener('abort', retireSource);
            surface?.removeEventListener('abort', unmount);
            operation.abort();
            if (release) unsubscribe(release);
            if (result) publish(result);
        }

        function retire(signal: AbortSignal, fallback: string) {
            const code = typeof signal.reason === 'string' ? signal.reason : fallback;
            settle({ kind, status: 'unavailable', code });
        }
        const retireAttempt = () => retire(attempt, 'tool_cancelled');
        const retireSource = () => retire(source.signal, 'target_unavailable');
        const unmount = () => settle();
        active = { surface: owner, stop: publishStop => settle(publishStop ? { kind, status: 'stopped' } : undefined) };
        if (source.signal.aborted) {
            retireSource();
            return;
        }

        attempt.addEventListener('abort', retireAttempt, { once: true });
        source.signal.addEventListener('abort', retireSource, { once: true });
        surface?.addEventListener('abort', unmount, { once: true });
        publish({ kind, status: 'watching' });
        if (operation.signal.aborted) return;
        try {
            release = source.subscribe(event => {
                if (operation.signal.aborted || event.status === 'observing') return;
                if (event.status === 'changed' && source.continueOnChange) publish({ kind, ...event });
                else settle({ kind, ...event });
            }, operation.signal);
        } catch (cause) {
            settle({ kind, status: 'unavailable', code: 'watch_subscription_failed', cause });
        }
        // A synchronous current-state delivery can finish the watch before subscribe returns.
        if (release && operation.signal.aborted) unsubscribe(release);
    }

    return (publish: WatchSurface['publish'], reportCleanupError: WatchSurface['reportCleanupError'], signal?: AbortSignal) => {
        const surface: WatchSurface = signal ? { publish, reportCleanupError, signal } : { publish, reportCleanupError };
        return {
            start<K extends WatchKind>(source: WatchSource<K>) { start(source, surface); },
            stop() { if (active?.surface === surface) active.stop(true); },
        };
    };
}
