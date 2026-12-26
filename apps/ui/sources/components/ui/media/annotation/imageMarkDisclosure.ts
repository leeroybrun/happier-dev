import type { ImageMarksDocumentV1, ImageMarkV1, ImageRectV1 } from '@happier-dev/protocol/sessions/media/imageMarksV1';

import { boundsOfPoints, getMarkGeometry } from './markGeometry';
import { measureMarkText } from './markTextFont';

/** The raster includes every pixel touched by the crop or cover. */
export function clipImageRect(rect: ImageRectV1, image: Readonly<{ width: number; height: number }>): ImageRectV1 {
    const x = Math.max(0, Math.floor(rect.x));
    const y = Math.max(0, Math.floor(rect.y));
    return {
        x, y,
        width: Math.max(0, Math.min(image.width, Math.ceil(rect.x + rect.width)) - x),
        height: Math.max(0, Math.min(image.height, Math.ceil(rect.y + rect.height)) - y),
    };
}

type WordedMark = Extract<ImageMarkV1, { kind: 'text' | 'step' | 'element' }>;

/** Every pixel a mark is drawn on, its name tag included. */
function drawnRects(mark: ImageMarkV1, image: ImageMarksDocumentV1['image']): ImageRectV1[] {
    const { bounds, labelBounds, paths } = getMarkGeometry(mark, image.scale, 1, measureMarkText, image.height);
    const stroke = Math.max(0, ...paths.map(path => path.strokeWidth ?? 0)) / 2;
    return [{ x: bounds.x - stroke, y: bounds.y - stroke, width: bounds.width + 2 * stroke, height: bounds.height + 2 * stroke },
        ...(labelBounds ? [labelBounds] : [])];
}

/** Keep the surroundings of the marks. A person's crop sets the frame when present. */
export function focusMarkedImage(document: ImageMarksDocumentV1): ImageMarksDocumentV1 {
    if (document.crop || !document.marks.length) return document;
    const { image } = document;
    const points = document.marks.flatMap(mark => drawnRects(mark, image).flatMap(rect => [
        { x: rect.x, y: rect.y },
        { x: rect.x + rect.width, y: rect.y + rect.height },
    ]));
    const bounds = clipImageRect(boundsOfPoints(points), image);
    const width = Math.max(bounds.width, Math.ceil(image.width / 2));
    const height = Math.max(bounds.height, Math.ceil(image.height / 2));
    // Keep the whole view when the frame would save less than half its area.
    if (width * height > image.width * image.height / 2) return document;
    const x = Math.min(image.width - width, Math.max(0, bounds.x + Math.round((bounds.width - width) / 2)));
    const y = Math.min(image.height - height, Math.max(0, bounds.y + Math.round((bounds.height - height) / 2)));
    return { ...document, crop: { x, y, width, height } };
}

/** Marks beside a picture without the words a cover touches. A box or arrow says nothing about what is covered, so it stays. */
export function omitCoveredWords(document: ImageMarksDocumentV1, kinds: readonly WordedMark['kind'][] = ['text', 'step', 'element']): ImageMarksDocumentV1 {
    const covers = document.marks.flatMap(mark => mark.kind === 'blur' ? [clipImageRect(mark.rect, document.image)] : [])
        .filter(rect => rect.width > 0 && rect.height > 0);
    if (!covers.length) return document;
    const covered = (mark: ImageMarkV1) => drawnRects(mark, document.image).some(rect => covers.some(cover =>
        rect.x <= cover.x + cover.width && rect.x + rect.width >= cover.x
        && rect.y <= cover.y + cover.height && rect.y + rect.height >= cover.y));
    return { ...document, marks: document.marks.filter(mark => !kinds.some(kind => kind === mark.kind) || !covered(mark)) };
}
