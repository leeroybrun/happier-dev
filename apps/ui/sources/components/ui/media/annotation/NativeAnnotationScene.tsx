import * as React from 'react';
import { Group, Picture, Skia, createPicture, type SkImage } from '@shopify/react-native-skia';
import type { ImageMarkV1, ImageRectV1 } from '@happier-dev/protocol';
import { stepNumbers, type ImageMarksDocumentV1 } from '@happier-dev/protocol/sessions/media/imageMarksV1';

import { drawMarkGeometry } from './drawMarkSkia.native';
import * as flattenImageNative from './flattenImage.native';
import { cropOverlayPaths, getMarkGeometry } from './markGeometry';
import { measureMarkText } from './markTextFont.native';
import type { ImageAnnotationSource } from './types';

type MovingTransform = React.ComponentProps<typeof Group>['transform'];
type BlurMark = Extract<ImageMarkV1, { kind: 'blur' }>;

const SourcePicture = React.memo(function SourcePicture(props: Readonly<{ image: SkImage; source: ImageAnnotationSource }>) {
  const { image, source } = props;
  const picture = React.useMemo(() => createPicture(canvas => {
    const paint = Skia.Paint();
    try {
      canvas.drawImageRect(image, Skia.XYWHRect(0, 0, image.width(), image.height()),
        Skia.XYWHRect(0, 0, source.width, source.height), paint);
    } finally {
      paint.dispose?.();
    }
  }, source), [image, source]);
  React.useEffect(() => () => { picture.dispose?.(); }, [picture]);
  return <Picture picture={picture} />;
});

/** Each mounted blur owns its raster, keyed by the document owner's stable mark/source identities. */
const BlurPicture = React.memo(function BlurPicture(props: Readonly<{
  sourceImage: SkImage; mark: BlurMark; source: ImageAnnotationSource; movingTransform?: MovingTransform;
}>) {
  const { sourceImage, mark, source } = props;
  const directImage = React.useMemo<SkImage | null>(() => {
    const directRasterizer = Object.prototype.hasOwnProperty.call(flattenImageNative, 'rasterizeBlurPreviewImage')
      ? flattenImageNative.rasterizeBlurPreviewImage
      : undefined;
    if (typeof directRasterizer !== 'function') return null;
    return directRasterizer(sourceImage, source, mark.rect, mark.size)?.image ?? null;
  }, [mark.rect, mark.size, source, sourceImage]);
  React.useEffect(() => () => { directImage?.dispose?.(); }, [directImage]);
  const [raster, setRaster] = React.useState<Readonly<{ mark: BlurMark; source: ImageAnnotationSource; image: SkImage | null }> | null>(null);
  React.useEffect(() => {
    if (directImage) return;
    let alive = true;
    void flattenImageNative.rasterizeBlurPreview(source, mark.rect, mark.size).then(result => {
      let decoded: SkImage | null = null;
      if (result.ok) {
        const data = Skia.Data.fromBytes(result.png);
        try {
          decoded = Skia.Image.MakeImageFromEncoded(data);
        } finally {
          data.dispose?.();
        }
      }
      if (!alive) {
        decoded?.dispose?.();
        return;
      }
      setRaster({ mark, source, image: decoded });
    });
    return () => { alive = false; };
  }, [directImage, mark, source]);
  const rasterImage = raster?.image ?? null;
  React.useEffect(() => () => { rasterImage?.dispose?.(); }, [rasterImage]);
  const image = directImage ?? (raster?.mark === mark && raster.source === source ? raster.image : null);
  const picture = React.useMemo(() => image ? createPicture(canvas => {
    const paint = Skia.Paint();
    try {
      canvas.drawImageRect(image, Skia.XYWHRect(0, 0, image.width(), image.height()),
        Skia.XYWHRect(mark.rect.x, mark.rect.y, mark.rect.width, mark.rect.height), paint);
    } finally {
      paint.dispose?.();
    }
  }, source) : null, [image, mark, source]);
  React.useEffect(() => () => { picture?.dispose?.(); }, [picture]);
  return picture ? <Group transform={props.movingTransform}><Picture picture={picture} /></Group> : null;
});

const VectorPicture = React.memo(function VectorPicture(props: Readonly<{
  mark: Exclude<ImageMarkV1, BlurMark>; source: ImageAnnotationSource; stepNumber?: number; movingTransform?: MovingTransform;
}>) {
  const { mark, source, stepNumber } = props;
  const picture = React.useMemo(() => createPicture(canvas => {
    drawMarkGeometry(canvas, getMarkGeometry(mark, source.scale, stepNumber, measureMarkText, source.height));
  }, source), [mark, source, stepNumber]);
  React.useEffect(() => () => { picture.dispose?.(); }, [picture]);
  return <Group transform={props.movingTransform}><Picture picture={picture} /></Group>;
});

const CropCover = React.memo(function CropCover(props: Readonly<{ crop: ImageRectV1; source: ImageAnnotationSource; color: string }>) {
  const { crop, source, color } = props;
  const picture = React.useMemo(() => createPicture(canvas => {
    const rawOutside = Skia.Path.MakeFromSVGString(cropOverlayPaths(crop, source, 0).scrim);
    if (!rawOutside) return;
    const outsideBuilder = Skia.PathBuilder.MakeFromPath(rawOutside);
    outsideBuilder.setFillType(1);
    outsideBuilder.setIsVolatile(false);
    const outside = outsideBuilder.detach();
    outsideBuilder.dispose();
    rawOutside.dispose?.();
    const paint = Skia.Paint();
    try {
      paint.setColor(Skia.Color(color));
      canvas.drawPath(outside, paint);
    } finally {
      paint.dispose?.();
      outside.dispose?.();
    }
  }, source), [color, crop, source]);
  React.useEffect(() => () => { picture.dispose?.(); }, [picture]);
  return <Picture picture={picture} />;
});

/** One native scene: source, all blur rasters (including moved ones), then document-ordered vectors. */
export const NativeAnnotationScene = React.memo(function NativeAnnotationScene(props: Readonly<{
  image: SkImage; source: ImageAnnotationSource; marks: readonly ImageMarkV1[];
  fit: number; fontReady: boolean; numbers: Readonly<Record<string, number>>;
  movingId: string | null; movingTransform: MovingTransform; textEditId?: string;
  crop: ImageRectV1 | null; guidance?: ImageMarksDocumentV1; backgroundColor: string;
}>) {
  const transform = React.useMemo(() => [{ scale: props.fit }], [props.fit]);
  const { guidance } = props;
  const guidanceNumbers = React.useMemo(() => guidance ? stepNumbers(guidance) : null, [guidance]);
  return <Group transform={transform}>
    <SourcePicture image={props.image} source={props.source} />
    {props.marks.map(mark => mark.kind === 'blur' ? <BlurPicture key={mark.id} sourceImage={props.image} mark={mark} source={props.source}
      movingTransform={mark.id === props.movingId ? props.movingTransform : undefined} /> : null)}
    {props.fontReady ? props.marks.map(mark => mark.kind !== 'blur' && mark.id !== props.textEditId
      ? <VectorPicture key={mark.id} mark={mark} source={props.source} stepNumber={props.numbers[mark.id]}
        movingTransform={mark.id === props.movingId ? props.movingTransform : undefined} /> : null) : null}
    {guidance ? <Group>
      {guidance.marks.map(mark => mark.kind === 'blur'
        ? <BlurPicture key={mark.id} sourceImage={props.image} mark={mark} source={props.source} />
        : props.fontReady ? <VectorPicture key={mark.id} mark={mark} source={props.source} stepNumber={guidanceNumbers?.[mark.id]} /> : null)}
    </Group> : null}
    {props.crop ? <CropCover crop={props.crop} source={props.source} color={props.backgroundColor} /> : null}
  </Group>;
});
