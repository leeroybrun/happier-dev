import * as React from 'react';

import { stepNumbers, type ImageMarksDocumentV1, type ImageMarkV1 } from '@happier-dev/protocol/sessions/media/imageMarksV1';

import { getMarkGeometry } from './markGeometry';
import { markTextFontFamily, measureMarkText } from './markTextFont';

/** One committed mark. Memoised on the mark object, so a commit repaints only the mark it changed (S2). */
export const MarkShape = React.memo(function MarkShape(
  props: Readonly<{
    mark: ImageMarkV1;
    scale: number;
    imageHeight: number;
    stepNumber: number;
    selectable: boolean;
  }>,
) {
  const geometry = getMarkGeometry(
    props.mark,
    props.scale,
    props.stepNumber,
    measureMarkText,
    props.imageHeight,
  );
  return (
    <g
      data-mark-id={props.mark.id}
      data-step={props.mark.kind === 'step' || props.mark.kind === 'element' ? true : undefined}
      style={{ cursor: props.selectable && props.mark.kind !== 'element' ? 'move' : undefined }}
    >
      {geometry.paths.map((path, index) => (
        <path
          key={index}
          d={path.d}
          fill={path.fill ?? 'none'}
          stroke={path.stroke}
          strokeWidth={path.strokeWidth}
          strokeLinecap="round"
          strokeLinejoin="round"
          opacity={path.opacity}
          style={path.blendMode ? { mixBlendMode: path.blendMode } : undefined}
        />
      ))}
      {geometry.texts.map((text, index) => (
        <text
          key={index}
          x={text.x}
          y={text.y}
          fill={text.color}
          fontSize={text.fontSize}
          fontFamily={markTextFontFamily()}
          textAnchor={text.align === 'center' ? 'middle' : 'start'}
        >
          {text.text}
        </text>
      ))}
    </g>
  );
});

/**
 * A document's marks with no picture and no input of their own, as the annotator draws them. A blur has
 * no pixels to burn here, so it stays with the picture's own viewer.
 */
export function ImageMarksSvg(props: Readonly<{ document: ImageMarksDocumentV1; testID?: string }>) {
  const { width, height, scale } = props.document.image;
  const numbers = React.useMemo(() => stepNumbers(props.document), [props.document]);
  return (
    <svg data-testid={props.testID} aria-hidden viewBox={`0 0 ${width} ${height}`} preserveAspectRatio="none"
      style={{ position: 'absolute', inset: 0, width: '100%', height: '100%', overflow: 'visible', pointerEvents: 'none' }}>
      {props.document.marks.map(mark => mark.kind === 'blur' ? null
        : <MarkShape key={mark.id} mark={mark} scale={scale} imageHeight={height} stepNumber={numbers[mark.id] ?? 1} selectable={false} />)}
    </svg>
  );
}
