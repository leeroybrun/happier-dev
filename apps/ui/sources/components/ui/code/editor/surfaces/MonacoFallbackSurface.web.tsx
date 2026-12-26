import React from 'react';
import { View } from 'react-native';

import { TextInput } from '@/components/ui/text/Text';
import {
  CODE_EDITOR_TAB_SIZE,
  CODE_GUTTER_METRICS,
  resolveCodeEditorGutterMetrics,
  type CodeEditorFontMetrics,
} from '../codeEditorFontMetrics';
import { resolveCodeMonoFontFamily } from '../../codeTypography';
import type { CodeEditorTheme } from '../editorTheme';

const FILL = {
  position: 'absolute',
  top: 0,
  right: 0,
  bottom: 0,
  left: 0,
  overflow: 'hidden',
} as const;

const digitWidths = new Map<string, number>();

/** One digit's width in the number font, measured once per font (a digit of the font, never a ratio). */
function measureDigitWidth(fontFamily: string, fontSize: number): number {
  if (typeof document === 'undefined' || !document.body) return 0;
  const key = `${fontSize}px ${fontFamily}`;
  const known = digitWidths.get(key);
  if (known !== undefined) return known;
  const probe = document.createElement('span');
  probe.style.cssText = `position:absolute;visibility:hidden;white-space:pre;font-family:"${fontFamily}",monospace;font-size:${fontSize}px`;
  probe.textContent = '0000000000';
  document.body.appendChild(probe);
  const width = probe.getBoundingClientRect().width / 10;
  probe.remove();
  digitWidths.set(key, width);
  return width;
}

/**
 * The editor until Monaco mounts, and for good if it cannot boot. A cold page fetches and evaluates Monaco's bundle
 * after the editor first renders (2-4 s in a fresh headless page), so this draws the same text on Monaco's own
 * gutter, numbers and inset (`alignGutter`): when Monaco arrives nothing moves. The numbers follow the text's scroll.
 */
export function MonacoFallbackSurface(
  props: Readonly<{
    value: string;
    onChangeText: (value: string) => void;
    editable: boolean;
    accessibilityLabel?: string;
    theme: CodeEditorTheme;
    fontMetrics: CodeEditorFontMetrics;
    insetLeft: number;
    paddingVertical: number;
    showLineNumbers: boolean;
    wrapLines: boolean;
    lineNumberDigits: number;
    reviewLaneWidth: number;
    /** A canvas document with no numbers: its source starts on the page's text edge. */
    bare: boolean;
  }>,
) {
  const fontFamily = resolveCodeMonoFontFamily();
  const { fontSize, lineHeight, lineNumberFontSize } = props.fontMetrics;
  const lines = React.useMemo(() => props.value.split(/\r\n|\r|\n/), [props.value]);
  const lineCount = lines.length;
  const digits = Math.max(props.lineNumberDigits, String(lineCount).length);
  const digitWidth = React.useMemo(
    () => measureDigitWidth(fontFamily, lineNumberFontSize),
    [fontFamily, lineNumberFontSize],
  );
  const showNumbers = props.showLineNumbers && !props.bare;
  const gutter = props.bare
    ? { textOffset: 0 }
    : resolveCodeEditorGutterMetrics({
        lineNumberDigits: digits,
        digitWidth,
        showLineNumbers: props.showLineNumbers,
        reviewLaneWidth: props.reviewLaneWidth,
      });
  const textOffset = props.insetLeft + gutter.textOffset;
  const { wrapLines } = props;
  const numberWidth = textOffset - CODE_GUTTER_METRICS.numberPaddingRight;
  const textLayout = {
    fontFamily,
    fontSize,
    whiteSpace: wrapLines ? 'pre-wrap' : 'pre',
    overflowWrap: wrapLines ? 'break-word' : 'normal',
    tabSize: CODE_EDITOR_TAB_SIZE,
  } as const;
  const scrollbarGutter = showNumbers && wrapLines ? 'stable' : 'auto';
  const numbersRef = React.useRef<HTMLDivElement | null>(null);
  const followScroll = React.useCallback(
    (event: { currentTarget?: unknown }) => {
      const scrollTop =
        (event.currentTarget as { scrollTop?: number } | undefined)
          ?.scrollTop ?? 0;
      const node = numbersRef.current;
      if (node) node.style.transform = `translateY(${-scrollTop}px)`;
    },
    [],
  );

  return (
    <View style={[FILL, { backgroundColor: props.theme.backgroundColor }]}>
      {showNumbers ? (
        <div aria-hidden="true" style={{
          position: 'absolute', inset: 0, overflow: 'hidden', pointerEvents: 'none',
          scrollbarGutter,
        }}>
          <div ref={numbersRef} style={{
            paddingTop: props.paddingVertical,
            fontFamily,
            fontSize: lineNumberFontSize,
            fontVariantNumeric: 'tabular-nums',
            lineHeight: `${lineHeight}px`,
            textAlign: 'right',
            color: props.theme.lineNumberColor,
          }}>
            {wrapLines ? lines.map((line, index) => (
              <div key={index} style={{ display: 'flex' }}>
                <span style={{ flex: `0 0 ${numberWidth}px` }}>{index + 1}</span>
                {/* Browser text layout gives this row the same wrapped height as its textarea source line. */}
                <span style={{
                  ...textLayout, flex: 1, minWidth: 0, marginLeft: CODE_GUTTER_METRICS.numberPaddingRight,
                  lineHeight: `${lineHeight}px`, textAlign: 'left', visibility: 'hidden', fontVariantNumeric: 'normal',
                }}>{line}</span>
              </div>
            )) : (
              <div style={{ width: numberWidth, whiteSpace: 'pre' }}>
                {Array.from({ length: lineCount }, (_, index) => index + 1).join('\n')}
              </div>
            )}
          </div>
        </div>
      ) : null}
      <TextInput
        value={props.value}
        onChangeText={props.onChangeText}
        editable={props.editable}
        accessibilityLabel={props.accessibilityLabel}
        multiline
        disableUiFontScaling
        useDefaultTypography={false}
        onScroll={followScroll as never}
        style={{
          ...textLayout,
          ...{ scrollbarGutter },
          flex: 1,
          paddingLeft: textOffset,
          paddingRight: 0,
          paddingTop: props.paddingVertical,
          paddingBottom: props.paddingVertical,
          color: props.theme.syntax.defaultColor,
          backgroundColor: 'transparent',
          lineHeight,
        }}
      />
    </View>
  );
}
