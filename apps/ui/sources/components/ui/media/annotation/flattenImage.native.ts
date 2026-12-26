import { AlphaType, ColorType, ImageFormat, Skia, type SkImage } from '@shopify/react-native-skia';
import { stepNumbers, type ImageMarksDocumentV1, type ImageMarkSizeV1, type ImageRectV1 } from '@happier-dev/protocol/sessions/media/imageMarksV1';

import { drawMarkGeometry } from './drawMarkSkia.native';
import { annotationImageDataSource, decodeAnnotationImage } from './decodeAnnotationImage.native';
import type { FlattenImageOptions, FlattenImageResult } from './flattenImage.types';
import { getMarkGeometry } from './markGeometry';
import { clipImageRect } from './imageMarkDisclosure';
import { loadMarkTypeface, measureMarkText } from './markTextFont.native';
import { blurBlockEdge, pixelateSourcePixels } from './pixelate';
import type { ImageAnnotationSource } from './types';

export type { FlattenImageResult, FlattenAnnotatedImage } from './flattenImage.types';

function disposeQuietly(resource: { dispose?: () => void } | null | undefined): void {
  try {
    resource?.dispose?.();
  } catch {
    // Cleanup never replaces a settled flatten outcome.
  }
}

async function decodeSource(source: ImageAnnotationSource): Promise<SkImage | null> {
  try {
    const input = annotationImageDataSource(source.uri);
    if (input === null) return null;
    const data = input instanceof Uint8Array ? Skia.Data.fromBytes(input) : await Skia.Data.fromURI(input);
    try {
      return decodeAnnotationImage(data, source);
    } finally {
      disposeQuietly(data);
    }
  } catch {
    return null;
  }
}

/** The same block means as the web flatten: both hand the untouched pixels to `pixelateSourcePixels`. */
function blurredRegion(untouched: SkImage, rect: ImageRectV1, size: ImageMarkSizeV1, source: ImageAnnotationSource) {
  const region = clipImageRect(rect, source);
  if (!region.width || !region.height) return null;
  const info = { width: region.width, height: region.height, colorType: ColorType.RGBA_8888, alphaType: AlphaType.Unpremul };
  const pixels = untouched.readPixels(region.x, region.y, info);
  // Null means only an empty clipped region. A nonempty blur must never fall
  // through to encoding the untouched source; the flatten owner reports failure.
  if (!(pixels instanceof Uint8Array)) throw new Error('Blur pixels unavailable');
  const raw = new Uint8ClampedArray(pixels.buffer, pixels.byteOffset, pixels.length);
  const burned = pixelateSourcePixels(raw, region.width, region.height, blurBlockEdge(size, source.scale));
  const data = Skia.Data.fromBytes(new Uint8Array(burned.buffer, burned.byteOffset, burned.length));
  try {
    const image = Skia.Image.MakeImage(info, data, region.width * 4);
    if (!image) throw new Error('Blur raster unavailable');
    return { image, region };
  } finally {
    disposeQuietly(data);
  }
}

/** Blur reads only the untouched raster; every vector is drawn afterwards in document order (D4). */
export async function flattenAnnotatedImage(source: ImageAnnotationSource, document: ImageMarksDocumentV1, options?: FlattenImageOptions): Promise<FlattenImageResult> {
  let image: SkImage | null = await decodeSource(source);
  if (!image) return { ok: false, reason: 'decodeFailed' };
  let original: ReturnType<typeof Skia.Surface.Make> = null;
  let output: ReturnType<typeof Skia.Surface.Make> = null;
  let untouched: SkImage | null = null;
  let outputSnapshot: SkImage | null = null;
  let drawPaint: ReturnType<typeof Skia.Paint> | null = null;
  try {
    await loadMarkTypeface();
    const crop = clipImageRect(document.crop ?? { x: 0, y: 0, width: source.width, height: source.height }, source);
    if (!crop.width || !crop.height) return { ok: false, reason: 'canvasUnavailable' };
    original = Skia.Surface.Make(source.width, source.height);
    if (!original) return { ok: false, reason: 'canvasUnavailable' };
    drawPaint = Skia.Paint();
    original.getCanvas().drawImageRect(
      image,
      Skia.XYWHRect(0, 0, image.width(), image.height()),
      Skia.XYWHRect(0, 0, source.width, source.height),
      drawPaint,
    );
    // Release decoded source image before allocating snapshot/output surfaces.
    disposeQuietly(image);
    image = null;
    disposeQuietly(drawPaint);
    drawPaint = null;
    untouched = original.makeImageSnapshot();
    // Release full-resolution original surface before allocating output surface.
    disposeQuietly(original);
    original = null;
    output = Skia.Surface.Make(crop.width, crop.height);
    if (!output) return { ok: false, reason: 'canvasUnavailable' };
    const canvas = output.getCanvas();
    canvas.drawImage(untouched, -crop.x, -crop.y);
    for (const mark of document.marks) {
      if (options?.opaqueRedaction || mark.kind !== 'blur') continue;
      const burned = blurredRegion(untouched, mark.rect, mark.size, source);
      if (burned) {
        try {
          canvas.drawImage(burned.image, burned.region.x - crop.x, burned.region.y - crop.y);
        } finally {
          disposeQuietly(burned.image);
        }
      }
    }
    // All blur reads are complete; release untouched snapshot before drawing vectors and encoding PNG.
    disposeQuietly(untouched);
    untouched = null;
    canvas.translate(-crop.x, -crop.y);
    const numbers = stepNumbers(document);
    for (const mark of document.marks) {
      if (mark.kind !== 'blur') drawMarkGeometry(canvas, getMarkGeometry(mark, source.scale, numbers[mark.id], measureMarkText, source.height));
    }
    if (options?.opaqueRedaction) {
      drawPaint = Skia.Paint();
      drawPaint.setColor(Skia.Color('#000000'));
      for (const mark of document.marks) {
        if (mark.kind !== 'blur') continue;
        const { x, y, width, height } = clipImageRect(mark.rect, source);
        canvas.drawRect(Skia.XYWHRect(x, y, width, height), drawPaint);
      }
    }
    output.flush();
    outputSnapshot = output.makeImageSnapshot();
    // Release output surface before PNG byte encoding allocates compressed output.
    disposeQuietly(output);
    output = null;
    return { ok: true, png: outputSnapshot.encodeToBytes(ImageFormat.PNG), width: crop.width, height: crop.height };
  } catch {
    return { ok: false, reason: 'canvasUnavailable' };
  } finally {
    disposeQuietly(outputSnapshot);
    disposeQuietly(untouched);
    disposeQuietly(drawPaint);
    disposeQuietly(output);
    disposeQuietly(original);
    disposeQuietly(image);
  }
}

function cropAndPixelateRegionFromImage(
  sourceImage: SkImage,
  source: ImageAnnotationSource,
  rect: ImageRectV1,
  size: ImageMarkSizeV1,
): Readonly<{ image: SkImage; region: ImageRectV1 }> | null {
  const region = clipImageRect(rect, source);
  if (!region.width || !region.height) return null;
  const srcWidth = sourceImage.width();
  const srcHeight = sourceImage.height();
  if (!(srcWidth > 0) || !(srcHeight > 0) || !(source.width > 0) || !(source.height > 0)) return null;

  let regionSurface: ReturnType<typeof Skia.Surface.Make> = null;
  let regionSnapshot: SkImage | null = null;
  let drawPaint: ReturnType<typeof Skia.Paint> | null = null;
  try {
    regionSurface = Skia.Surface.Make(region.width, region.height);
    if (!regionSurface) return null;
    drawPaint = Skia.Paint();
    const scaleX = srcWidth / source.width;
    const scaleY = srcHeight / source.height;
    regionSurface.getCanvas().drawImageRect(
      sourceImage,
      Skia.XYWHRect(region.x * scaleX, region.y * scaleY, region.width * scaleX, region.height * scaleY),
      Skia.XYWHRect(0, 0, region.width, region.height),
      drawPaint,
    );
    disposeQuietly(drawPaint);
    drawPaint = null;
    regionSurface.flush();
    regionSnapshot = regionSurface.makeImageSnapshot();
    disposeQuietly(regionSurface);
    regionSurface = null;

    const info = { width: region.width, height: region.height, colorType: ColorType.RGBA_8888, alphaType: AlphaType.Unpremul };
    const pixels = regionSnapshot.readPixels(0, 0, info);
    disposeQuietly(regionSnapshot);
    regionSnapshot = null;
    if (!(pixels instanceof Uint8Array)) return null;

    const raw = new Uint8ClampedArray(pixels.buffer, pixels.byteOffset, pixels.length);
    const burned = pixelateSourcePixels(raw, region.width, region.height, blurBlockEdge(size, source.scale));
    const data = Skia.Data.fromBytes(new Uint8Array(burned.buffer, burned.byteOffset, burned.length));
    try {
      const image = Skia.Image.MakeImage(info, data, region.width * 4);
      if (!image) return null;
      return { image, region };
    } finally {
      disposeQuietly(data);
    }
  } finally {
    disposeQuietly(regionSnapshot);
    disposeQuietly(drawPaint);
    disposeQuietly(regionSurface);
  }
}

/**
 * Direct blur preview from an already-decoded SkImage: allocates only the clipped blur region
 * (no full-resolution 4K surface, no disk re-decode, no typeface load, and no PNG encode/decode).
 */
export function rasterizeBlurPreviewImage(
  sourceImage: SkImage,
  source: ImageAnnotationSource,
  rect: ImageRectV1,
  size: ImageMarkSizeV1,
): Readonly<{ image: SkImage; region: ImageRectV1 }> | null {
  try {
    return cropAndPixelateRegionFromImage(sourceImage, source, rect, size);
  } catch {
    return null;
  }
}

export async function rasterizeBlurPreview(source: ImageAnnotationSource, rect: ImageRectV1, size: ImageMarkSizeV1): Promise<FlattenImageResult> {
  const region = clipImageRect(rect, source);
  if (!region.width || !region.height) return { ok: false, reason: 'canvasUnavailable' };
  let decoded: SkImage | null = await decodeSource(source);
  if (!decoded) return { ok: false, reason: 'decodeFailed' };
  let burnedImage: SkImage | null = null;
  try {
    const burned = cropAndPixelateRegionFromImage(decoded, source, rect, size);
    disposeQuietly(decoded);
    decoded = null;
    if (!burned) return { ok: false, reason: 'canvasUnavailable' };
    burnedImage = burned.image;
    return {
      ok: true,
      png: burnedImage.encodeToBytes(ImageFormat.PNG),
      width: burned.region.width,
      height: burned.region.height,
    };
  } catch {
    return { ok: false, reason: 'canvasUnavailable' };
  } finally {
    disposeQuietly(burnedImage);
    disposeQuietly(decoded);
  }
}
