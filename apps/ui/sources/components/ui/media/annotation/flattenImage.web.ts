import { stepNumbers, type ImageMarksDocumentV1, type ImageRectV1, type ImageMarkSizeV1 } from '@happier-dev/protocol/sessions/media/imageMarksV1';
import { releaseCanvasBackingStore } from '../releaseCanvasBackingStore';
import type { ImageAnnotationSource } from './types';
import type { FlattenImageOptions, FlattenImageResult } from './flattenImage.types';
import { getMarkGeometry } from './markGeometry';
import { clipImageRect } from './imageMarkDisclosure';
import { markTextFont } from './markTextFont';
import { blurBlockEdge, pixelateSourcePixels } from './pixelate';

type Raster = OffscreenCanvas | HTMLCanvasElement;
export function createRaster(width: number, height: number): Raster | null {
  if (typeof OffscreenCanvas !== 'undefined') return new OffscreenCanvas(width, height);
  if (typeof document === 'undefined') return null;
  const canvas = document.createElement('canvas');
  canvas.width = width; canvas.height = height;
  return canvas;
}
export function context2d(canvas: Raster) {
  return canvas.getContext('2d') as CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D | null;
}
async function decodeSource(source: ImageAnnotationSource): Promise<HTMLImageElement> {
  const image = new Image();
  await new Promise<void>((resolve, reject) => {
    image.onload = () => resolve(); image.onerror = () => reject(new Error('decodeFailed'));
    image.src = source.uri;
  });
  return image;
}
export async function encodeRaster(canvas: Raster, type: string, quality?: number): Promise<Blob | null> {
  return 'convertToBlob' in canvas
    ? await canvas.convertToBlob({ type, quality })
    : await new Promise<Blob | null>(resolve => canvas.toBlob(resolve, type, quality));
}
async function encodePng(canvas: Raster): Promise<Uint8Array | null> {
  const blob = await encodeRaster(canvas, 'image/png');
  return blob ? new Uint8Array(await blob.arrayBuffer()) : null;
}
function rectsIntersect(left: ImageRectV1, right: ImageRectV1): boolean {
  return left.x < right.x + right.width && left.x + left.width > right.x
    && left.y < right.y + right.height && left.y + left.height > right.y;
}

function burnBlur(
  image: HTMLImageElement,
  output: CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D,
  rect: ImageRectV1,
  size: ImageMarkSizeV1,
  source: ImageAnnotationSource,
  crop: ImageRectV1,
  reuseUntouchedOutput: boolean,
): boolean {
  const region = clipImageRect(rect, source);
  if (!region.width || !region.height || !rectsIntersect(region, crop)) return true;
  if (
    reuseUntouchedOutput
    && region.x === crop.x
    && region.y === crop.y
    && region.width === crop.width
    && region.height === crop.height
  ) {
    const pixels = output.getImageData(0, 0, region.width, region.height);
    pixels.data.set(pixelateSourcePixels(pixels.data, region.width, region.height, blurBlockEdge(size, source.scale)));
    output.putImageData(pixels, 0, 0);
    return true;
  }
  const scratch = createRaster(region.width, region.height);
  if (!scratch) return false;
  try {
    const untouched = context2d(scratch);
    if (!untouched) return false;
    untouched.drawImage(image, -region.x, -region.y, source.width, source.height);
    const pixels = untouched.getImageData(0, 0, region.width, region.height);
    pixels.data.set(pixelateSourcePixels(pixels.data, region.width, region.height, blurBlockEdge(size, source.scale)));
    // putImageData ignores transforms, and the canvas clips to the cropped output.
    output.putImageData(pixels, region.x - crop.x, region.y - crop.y);
    return true;
  } finally {
    releaseCanvasBackingStore(scratch);
  }
}

/** Blur reads only the untouched raster; every vector is drawn afterwards in document order. */
export async function flattenAnnotatedImage(source: ImageAnnotationSource, document: ImageMarksDocumentV1, options?: FlattenImageOptions): Promise<FlattenImageResult> {
  let image: HTMLImageElement;
  try { image = await decodeSource(source); }
  catch { return { ok: false, reason: 'decodeFailed' }; }
  let output: Raster | null = null;
  try {
    const crop = clipImageRect(document.crop ?? { x: 0, y: 0, width: source.width, height: source.height }, source);
    if (!crop.width || !crop.height) return { ok: false, reason: 'canvasUnavailable' };
    output = createRaster(crop.width, crop.height);
    if (!output) return { ok: false, reason: 'canvasUnavailable' };
    const context = context2d(output);
    if (!context) return { ok: false, reason: 'canvasUnavailable' };
    context.drawImage(image, -crop.x, -crop.y, source.width, source.height);
    let outputUntouched = true;
    for (const mark of document.marks) {
      if (options?.opaqueRedaction || mark.kind !== 'blur') continue;
      if (!burnBlur(image, context, mark.rect, mark.size, source, crop, outputUntouched)) {
        return { ok: false, reason: 'canvasUnavailable' };
      }
      outputUntouched = false;
    }
    context.translate(-crop.x, -crop.y);
    const numbers = stepNumbers(document);
    for (const mark of document.marks) {
      if (mark.kind === 'blur') continue;
      const geometry = getMarkGeometry(mark, source.scale, numbers[mark.id], (text, fontSize) => {
        context.font = markTextFont(fontSize);
        return context.measureText(text).width;
      }, source.height);
      for (const path of geometry.paths) {
        context.save();
        context.globalAlpha = path.opacity ?? 1;
        context.globalCompositeOperation = path.blendMode ?? 'source-over';
        const shape = new Path2D(path.d);
        if (path.fill) { context.fillStyle = path.fill; context.fill(shape); }
        if (path.stroke) {
          context.strokeStyle = path.stroke; context.lineWidth = path.strokeWidth ?? 1;
          context.lineCap = 'round'; context.lineJoin = 'round'; context.stroke(shape);
        }
        context.restore();
      }
      for (const text of geometry.texts) {
        context.font = markTextFont(text.fontSize);
        context.fillStyle = text.color; context.textAlign = text.align; context.textBaseline = 'alphabetic';
        context.fillText(text.text, text.x, text.y);
      }
    }
    if (options?.opaqueRedaction) {
      context.fillStyle = '#000000';
      for (const mark of document.marks) {
        if (mark.kind !== 'blur') continue;
        const { x, y, width, height } = clipImageRect(mark.rect, source);
        context.fillRect(x, y, width, height);
      }
    }
    const png = await encodePng(output);
    return png ? { ok: true, png, width: crop.width, height: crop.height } : { ok: false, reason: 'canvasUnavailable' };
  } catch { return { ok: false, reason: 'canvasUnavailable' }; }
  finally {
    releaseCanvasBackingStore(output);
  }
}

export async function rasterizeBlurPreview(source: ImageAnnotationSource, rect: ImageRectV1, size: ImageMarkSizeV1): Promise<FlattenImageResult> {
  return flattenAnnotatedImage(source, { v: 1, image: { width: source.width, height: source.height, scale: source.scale }, crop: rect, marks: [{ kind: 'blur', id: 'preview', rect, size }] });
}
export type { FlattenImageResult } from './flattenImage.types';
