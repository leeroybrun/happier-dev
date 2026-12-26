import type { MarkdownBlock, MarkdownSpan, MarkdownTableAlignment } from './parseMarkdown';
import * as React from 'react';
import { themeSurfaceDataSet } from '@happier-dev/plugin-ui';
import { resolveTranscriptPaint } from '@/components/sessions/transcript/transcriptPaint';
import { themeSurfaceStyles } from '@/theme/css/themeSurfaceStyles';
import type { StyleProp, TextStyle } from 'react-native';
import { Pressable, View, Platform } from 'react-native';
import { StyleSheet } from 'react-native-unistyles';
import { Text } from '../ui/text/Text';
import { Typography } from '@/constants/Typography';
import { MermaidRenderer } from './MermaidRenderer';
import { t } from '@/text';
import { MarkdownSpansView } from './MarkdownSpansView';
import { parseMarkdownSpans } from './parseMarkdownSpans';
import { MarkdownCodeBlock } from './MarkdownCodeBlock';
import type { StreamingTextRevealPreset } from './streaming/streamingTextRevealConfig';
import { CopiedPill } from '@/components/ui/copy/CopiedPill';
import { useHappierCopyFeedback } from '@happier-dev/plugin-ui/presentation';
import { EnrichedMarkdownTextAdapter } from './enriched/EnrichedMarkdownTextAdapter';
import type { MarkdownRenderingProfile } from './rendering/MarkdownRenderingProfile';
import { motionTokens } from '@/components/ui/motion/motionTokens';
import type { FindTextRange } from '@happier-dev/plugin-ui/presentation';
import { FindHighlightedText } from '@/components/ui/text/FindHighlightedText';
import { MarkdownFindDecorationContext, projectLeafRanges } from './rendering/MarkdownFindDecorationContext';
import { projectMarkdownFindSpans, projectMarkdownTableCellSpans, projectPlainFindText, projectReadableInlineReferenceFindText } from '@/components/markdown/rendering/markdownFindProjection';
import type { MarkdownImageResolver, MarkdownImageDocument } from './markdownImages';
import type { WorkspaceScopeBase } from '@/sync/domains/workspaces/workspaceScope';
import { MarkdownWorkspaceFileLinksContext } from './rendering/MarkdownLinkPolicyContext';
import { MarkdownImageBlock } from './MarkdownImageBlock';
import { MarkdownTableBlock } from './table/MarkdownTableBlock';
import type { RenderMarkdownTableCell } from './table/MarkdownTableRows';
import { projectInlineReferenceLabelsV1 } from '@happier-dev/protocol/sessions/messages/sessionInputReferenceProjectionV1';

// Option type for callback
export type Option = {
    title: string;
};

export type OptionLongPressHandler = (option: Option) => boolean | void | Promise<boolean | void>;

/**
 * Lets the host frame a message's interactive option buttons, for example to collapse them once the
 * user has answered. Read-only option lists (no `onOptionPress`) are never framed.
 */
export type MarkdownInteractiveOptionsFrame = (options: React.ReactNode) => React.ReactNode;
export const MarkdownInteractiveOptionsFrameContext = React.createContext<MarkdownInteractiveOptionsFrame | null>(null);

type MarkdownBlockViewProps = {
    block: MarkdownBlock;
    first: boolean;
    last: boolean;
    selectable: boolean;
    onOptionPress?: (option: Option) => void;
    onOptionLongPress?: OptionLongPressHandler;
    onLinkPress?: (url: string) => boolean | void;
    textStyle?: StyleProp<TextStyle>;
    variant: 'default' | 'thinking';
    profile: MarkdownRenderingProfile;
    streamingReveal: boolean;
    streamingRevealPreset?: StreamingTextRevealPreset;
    agentTexMath: boolean;
    findRanges?: readonly FindTextRange[];
    findOptionRanges?: readonly (readonly FindTextRange[])[];
    findTableRanges?: Readonly<{ headers: readonly (readonly FindTextRange[])[]; rows: readonly (readonly (readonly FindTextRange[])[])[] }>;
    images?: MarkdownImageResolver;
    imageScope?: WorkspaceScopeBase;
    imageDocument?: MarkdownImageDocument;
    imageSourceStart?: number;
};

type MarkdownSpanStyleId = MarkdownSpan['styles'][number];
type MarkdownHeaderLevel = Extract<MarkdownBlock, { type: 'header' }>['level'];

function areMarkdownBlockViewPropsEqual(prev: MarkdownBlockViewProps, next: MarkdownBlockViewProps): boolean {
    return prev.block === next.block
        && prev.first === next.first
        && prev.last === next.last
        && prev.selectable === next.selectable
        && prev.onOptionPress === next.onOptionPress
        && prev.onOptionLongPress === next.onOptionLongPress
        && prev.onLinkPress === next.onLinkPress
        && prev.textStyle === next.textStyle
        && prev.variant === next.variant
        && prev.profile === next.profile
        && prev.streamingReveal === next.streamingReveal
        && prev.streamingRevealPreset === next.streamingRevealPreset
        && prev.agentTexMath === next.agentTexMath
        && prev.findRanges === next.findRanges
        && prev.findOptionRanges === next.findOptionRanges
        && prev.findTableRanges === next.findTableRanges
        && prev.images === next.images
        && prev.imageScope === next.imageScope
        && prev.imageDocument === next.imageDocument
        && prev.imageSourceStart === next.imageSourceStart;
}

export const MarkdownBlockView = React.memo((props: MarkdownBlockViewProps) => {
    const block = props.block;
    if (block.type === 'text') {
        return <RenderTextBlock profile={props.profile} spans={block.content} first={props.first} last={props.last} selectable={props.selectable} onLinkPress={props.onLinkPress} textStyle={props.textStyle} variant={props.variant} streamingReveal={props.streamingReveal} streamingRevealPreset={props.streamingRevealPreset} />;
    } else if (block.type === 'header') {
        return <RenderHeaderBlock profile={props.profile} level={block.level} spans={block.content} first={props.first} last={props.last} selectable={props.selectable} onLinkPress={props.onLinkPress} textStyle={props.textStyle} variant={props.variant} streamingReveal={props.streamingReveal} streamingRevealPreset={props.streamingRevealPreset} />;
    } else if (block.type === 'horizontal-rule') {
        return <View style={style.horizontalRule} />;
    } else if (block.type === 'list') {
        return <RenderListBlock profile={props.profile} items={block.items} first={props.first} last={props.last} selectable={props.selectable} onLinkPress={props.onLinkPress} textStyle={props.textStyle} variant={props.variant} streamingReveal={props.streamingReveal} streamingRevealPreset={props.streamingRevealPreset} />;
    } else if (block.type === 'numbered-list') {
        return <RenderNumberedListBlock profile={props.profile} items={block.items} first={props.first} last={props.last} selectable={props.selectable} onLinkPress={props.onLinkPress} textStyle={props.textStyle} variant={props.variant} streamingReveal={props.streamingReveal} streamingRevealPreset={props.streamingRevealPreset} />;
    } else if (block.type === 'code-block') {
        const content = projectInlineReferenceLabelsV1(block.content);
        const findRanges = content !== block.content && props.findRanges
            ? projectLeafRanges(projectReadableInlineReferenceFindText(projectPlainFindText(block.content)), 0, props.findRanges)
            : props.findRanges;
        if (props.variant === 'thinking') {
            return <RenderThinkingCodeBlock content={content} language={block.language} first={props.first} last={props.last} selectable={props.selectable} textStyle={props.textStyle} findRanges={findRanges} />;
        }
        return <RenderCodeBlock content={content} language={block.language} unclosed={block.unclosed} first={props.first} last={props.last} selectable={props.selectable} findRanges={findRanges} />;
    } else if (block.type === 'mermaid') {
        return <MermaidRenderer content={block.content} />;
    } else if (block.type === 'options') {
        return <RenderOptionsBlock items={block.items} first={props.first} last={props.last} selectable={props.selectable} onOptionPress={props.onOptionPress} onOptionLongPress={props.onOptionLongPress} textStyle={props.textStyle} findRanges={props.findOptionRanges} />;
    } else if (block.type === 'image') {
        if (!props.images || !props.imageDocument || props.imageSourceStart === undefined) return null;
        return <MarkdownImageBlock sourceStart={props.imageSourceStart} destination={block.destination} document={props.imageDocument} images={props.images} scope={props.imageScope} />;
    } else if (block.type === 'table') {
        return <RenderTableBlock headers={block.headers} rows={block.rows} alignments={block.alignments} first={props.first} last={props.last} selectable={props.selectable} onLinkPress={props.onLinkPress} textStyle={props.textStyle} variant={props.variant} profile={props.profile} streamingReveal={props.streamingReveal} streamingRevealPreset={props.streamingRevealPreset} agentTexMath={props.agentTexMath} findRanges={props.findTableRanges} />;
    }
    return null;
}, areMarkdownBlockViewPropsEqual);

function RenderTextBlock(props: { spans: MarkdownSpan[], first: boolean, last: boolean, selectable: boolean, onLinkPress?: (url: string) => boolean | void, textStyle?: StyleProp<TextStyle>, variant: 'default' | 'thinking', profile: MarkdownRenderingProfile, streamingReveal: boolean, streamingRevealPreset?: StreamingTextRevealPreset }) {
    const userText = props.profile === 'user' ? themeSurfaceDataSet('user-bubble', 'text', 'default') : undefined;
    const userTextStyle = userText ? themeSurfaceStyles.surface({ surface: 'user-bubble', part: 'text', state: 'default' }) : undefined;
    const baseStyle = [style.text, props.textStyle, userTextStyle];
    return (
        <Text {...{ dataSet: userText }} selectable={props.selectable} style={[...baseStyle, props.first && style.first, props.last && style.last]}>
            <MarkdownSpansView
                spans={props.spans}
                baseStyle={baseStyle}
                linkStyle={style.link}
                onLinkPress={props.onLinkPress}
                resolveSpanStyle={(styleId) => resolveMarkdownSpanStyle(styleId, props.variant)}
                inlineTextSelectable={false}
                streamingReveal={props.streamingReveal}
                streamingRevealPreset={props.streamingRevealPreset}
            />
        </Text>
    );
}

function RenderHeaderBlock(props: { level: 1 | 2 | 3 | 4 | 5 | 6, spans: MarkdownSpan[], first: boolean, last: boolean, selectable: boolean, onLinkPress?: (url: string) => boolean | void, textStyle?: StyleProp<TextStyle>, variant: 'default' | 'thinking', profile: MarkdownRenderingProfile, streamingReveal: boolean, streamingRevealPreset?: StreamingTextRevealPreset }) {
    const userText = props.profile === 'user' ? themeSurfaceDataSet('user-bubble', 'text', 'default') : undefined;
    const userTextStyle = userText ? themeSurfaceStyles.surface({ surface: 'user-bubble', part: 'text', state: 'default' }) : undefined;
    const s = resolveMarkdownHeaderStyle(props.level);
    const headerStyle = [style.header, s, props.textStyle, props.first && style.first, props.last && style.last, userTextStyle];
    return (
        <Text {...{ dataSet: userText }} selectable={props.selectable} style={headerStyle}>
            <MarkdownSpansView
                spans={props.spans}
                baseStyle={headerStyle}
                linkStyle={style.link}
                onLinkPress={props.onLinkPress}
                resolveSpanStyle={(styleId) => resolveMarkdownSpanStyle(styleId, props.variant)}
                inlineTextSelectable={false}
                streamingReveal={props.streamingReveal}
                streamingRevealPreset={props.streamingRevealPreset}
            />
        </Text>
    );
}

function RenderListBlock(props: { items: { depth: number, spans: MarkdownSpan[] }[], first: boolean, last: boolean, selectable: boolean, onLinkPress?: (url: string) => boolean | void, textStyle?: StyleProp<TextStyle>, variant: 'default' | 'thinking', profile: MarkdownRenderingProfile, streamingReveal: boolean, streamingRevealPreset?: StreamingTextRevealPreset }) {
    const userText = props.profile === 'user' ? themeSurfaceDataSet('user-bubble', 'text', 'default') : undefined;
    const userTextStyle = userText ? themeSurfaceStyles.surface({ surface: 'user-bubble', part: 'text', state: 'default' }) : undefined;
    const listStyle = [style.text, style.listText, props.textStyle, userTextStyle];
    return (
        <View style={[style.listContainer, props.first && style.first, props.last && style.last]}>
            {props.items.map((item, index) => (
                <View testID="markdown-list-item-row" style={[style.listRow, { paddingLeft: item.depth * 20 }]} key={index}>
                    <Text selectable={props.selectable} testID="markdown-list-item-marker" style={style.listMarker}>•</Text>
                    <View style={style.listContent}>
                        <Text {...{ dataSet: userText }} selectable={props.selectable} style={listStyle}>
                            <MarkdownSpansView
                                spans={item.spans}
                                baseStyle={listStyle}
                                linkStyle={style.link}
                                onLinkPress={props.onLinkPress}
                                resolveSpanStyle={(styleId) => resolveMarkdownSpanStyle(styleId, props.variant)}
                                inlineTextSelectable={false}
                                streamingReveal={props.streamingReveal}
                                streamingRevealPreset={props.streamingRevealPreset}
                            />
                        </Text>
                    </View>
                </View>
            ))}
        </View>
    );
}

function RenderNumberedListBlock(props: { items: { depth: number, number: number, spans: MarkdownSpan[] }[], first: boolean, last: boolean, selectable: boolean, onLinkPress?: (url: string) => boolean | void, textStyle?: StyleProp<TextStyle>, variant: 'default' | 'thinking', profile: MarkdownRenderingProfile, streamingReveal: boolean, streamingRevealPreset?: StreamingTextRevealPreset }) {
    const userText = props.profile === 'user' ? themeSurfaceDataSet('user-bubble', 'text', 'default') : undefined;
    const userTextStyle = userText ? themeSurfaceStyles.surface({ surface: 'user-bubble', part: 'text', state: 'default' }) : undefined;
    const listStyle = [style.text, style.listText, props.textStyle, userTextStyle];
    return (
        <View style={[style.listContainer, props.first && style.first, props.last && style.last]}>
            {props.items.map((item, index) => (
                <View testID="markdown-list-item-row" style={[style.listRow, { paddingLeft: item.depth * 20 }]} key={index}>
                    <Text selectable={props.selectable} testID="markdown-list-item-marker" style={style.numberedListMarker}>{item.number.toString()}.</Text>
                    <View style={style.listContent}>
                        <Text {...{ dataSet: userText }} selectable={props.selectable} style={listStyle}>
                            <MarkdownSpansView
                                spans={item.spans}
                                baseStyle={listStyle}
                                linkStyle={style.link}
                                onLinkPress={props.onLinkPress}
                                resolveSpanStyle={(styleId) => resolveMarkdownSpanStyle(styleId, props.variant)}
                                inlineTextSelectable={false}
                                streamingReveal={props.streamingReveal}
                                streamingRevealPreset={props.streamingRevealPreset}
                            />
                        </Text>
                    </View>
                </View>
            ))}
        </View>
    );
}

function RenderCodeBlock(props: { content: string, language: string | null, unclosed?: boolean, first: boolean, last: boolean, selectable: boolean, findRanges?: readonly FindTextRange[] }) {
    return (
        <View style={[style.codeBlock, props.first && style.first, props.last && style.last]}>
            <MarkdownCodeBlock
                content={props.content}
                language={props.language}
                unclosed={props.unclosed}
                selectable={props.selectable}
                findRanges={props.findRanges}
            />
        </View>
    );
}

function RenderThinkingCodeBlock(props: { content: string, language: string | null, first: boolean, last: boolean, selectable: boolean, textStyle?: StyleProp<TextStyle>, findRanges?: readonly FindTextRange[] }) {
    return (
        <View style={[style.thinkingCodeBlockContainer, props.first && style.first, props.last && style.last]}>
            <Text selectable={props.selectable} style={[style.text, props.textStyle, style.thinkingCodeBlockText]}>
                <FindHighlightedText text={props.content} ranges={props.findRanges} />
            </Text>
        </View>
    );
}

function RenderOptionsBlock(props: {
    items: string[],
    first: boolean,
    last: boolean,
    selectable: boolean,
    onOptionPress?: (option: Option) => void,
    onOptionLongPress?: OptionLongPressHandler,
    textStyle?: StyleProp<TextStyle>,
    findRanges?: readonly (readonly FindTextRange[])[],
}) {
    const frame = React.useContext(MarkdownInteractiveOptionsFrameContext);
    const optionTextStyle = [style.optionText, props.textStyle];
    const options = (
        <View style={[style.optionsContainer, props.first && style.first, props.last && style.last]}>
            {props.items.map((item, index) => {
                if (props.onOptionPress) {
                    return (
                        <MarkdownOptionButton
                            key={index}
                            item={item}
                            index={index}
                            selectable={props.selectable}
                            textStyle={optionTextStyle}
                            onOptionPress={props.onOptionPress}
                            onOptionLongPress={props.onOptionLongPress}
                            findRanges={props.findRanges?.[index]}
                        />
                    );
                } else {
                    return (
                        <View key={index} style={style.optionItem}>
                            <Text selectable={props.selectable} style={optionTextStyle}><FindHighlightedText text={item} ranges={props.findRanges?.[index]} /></Text>
                        </View>
                    );
                }
            })}
        </View>
    );
    return props.onOptionPress && frame ? frame(options) : options;
}

function MarkdownOptionButton(props: {
    item: string,
    index: number,
    selectable: boolean,
    textStyle: StyleProp<TextStyle>,
    onOptionPress: (option: Option) => void,
    onOptionLongPress?: OptionLongPressHandler,
    findRanges?: readonly FindTextRange[],
}) {
    const feedback = useHappierCopyFeedback();
    const feedbackKey = String(props.index);
    const longPressConsumedRef = React.useRef(false);
    const option = React.useMemo<Option>(() => ({ title: props.item }), [props.item]);
    const handlePress = React.useCallback(() => {
        if (longPressConsumedRef.current) {
            longPressConsumedRef.current = false;
            return;
        }

        props.onOptionPress(option);
    }, [option, props.onOptionPress]);
    const handleLongPress = React.useCallback(() => {
        if (!props.onOptionLongPress) return;

        longPressConsumedRef.current = true;
        void Promise.resolve(props.onOptionLongPress(option)).then((copied) => {
            if (copied === true) {
                feedback.markCopied(feedbackKey);
            }
        });
    }, [feedback, feedbackKey, option, props.onOptionLongPress]);

    return (
        <Pressable
            style={(state) => [
                style.optionItem,
                style.optionItemPressable,
                'hovered' in state && state.hovered === true && style.optionItemHovered,
                state.pressed && style.optionItemPressed,
            ]}
            onPress={handlePress}
            onLongPress={props.onOptionLongPress ? handleLongPress : undefined}
        >
            <Text selectable={props.selectable && !props.onOptionLongPress} style={props.textStyle}><FindHighlightedText text={props.item} ranges={props.findRanges} /></Text>
            <CopiedPill
                visible={feedback.isCopied(feedbackKey)}
                testID={`markdown-option-copy-feedback:${props.index}`}
                style={style.optionCopyFeedback}
            />
        </Pressable>
    );
}

// NOTE: span rendering extracted into MarkdownSpansView for unit-testable link hardening.

// Tables render through `MarkdownTableBlock`; this block keeps ownership of cell inline rendering
// (span styles, links, math, find decorations) and hands it over as a cell renderer.
function RenderTableBlock(props: {
    headers: string[],
    rows: string[][],
    alignments: MarkdownTableAlignment[],
    first: boolean,
    last: boolean,
    selectable: boolean,
    onLinkPress?: (url: string) => boolean | void,
    textStyle?: StyleProp<TextStyle>,
    variant: 'default' | 'thinking',
    profile: MarkdownRenderingProfile,
    streamingReveal: boolean,
    streamingRevealPreset?: StreamingTextRevealPreset,
    agentTexMath: boolean,
    findRanges?: MarkdownBlockViewProps['findTableRanges'],
}) {
  const { selectable, onLinkPress, variant, profile, streamingReveal, streamingRevealPreset, agentTexMath, findRanges } = props;
  const renderCell = React.useCallback<RenderMarkdownTableCell>((cell) => (
      <RenderTableCellContent
          markdown={cell.markdown}
          findSourceRanges={cell.header ? findRanges?.headers[cell.columnIndex] : findRanges?.rows[cell.rowIndex]?.[cell.columnIndex]}
          selectable={selectable}
          onLinkPress={onLinkPress}
          textStyle={cell.textStyle}
          variant={variant}
          profile={profile}
          streamingReveal={streamingReveal}
          streamingRevealPreset={streamingRevealPreset}
          agentTexMath={agentTexMath}
      />
  ), [agentTexMath, findRanges, onLinkPress, profile, selectable, streamingReveal, streamingRevealPreset, variant]);
  const renderViewerCell = React.useCallback<RenderMarkdownTableCell>((cell) => (
      <RenderTableCellContent
          markdown={cell.markdown}
          selectable={selectable}
          onLinkPress={onLinkPress}
          textStyle={cell.textStyle}
          variant={variant}
          profile={profile}
          streamingReveal={false}
          agentTexMath={agentTexMath}
      />
  ), [agentTexMath, onLinkPress, profile, selectable, variant]);

  return (
      <MarkdownTableBlock
          headers={props.headers}
          rows={props.rows}
          alignments={props.alignments}
          first={props.first}
          last={props.last}
          selectable={selectable}
          textStyle={props.textStyle}
          renderCell={renderCell}
          renderViewerCell={renderViewerCell}
      />
  );
}

function RenderTableCellContent(props: Readonly<{
    markdown: string;
    selectable: boolean;
    onLinkPress?: (url: string) => boolean | void;
    textStyle?: StyleProp<TextStyle>;
    variant: 'default' | 'thinking';
    profile: MarkdownRenderingProfile;
    streamingReveal: boolean;
    streamingRevealPreset?: StreamingTextRevealPreset;
    agentTexMath: boolean;
    findSourceRanges?: readonly FindTextRange[];
}>) {
    const workspaceFileLinks = React.useContext(MarkdownWorkspaceFileLinksContext);
    const findSpans = React.useMemo(() => {
        if (!props.findSourceRanges?.length) return null;
        const decorations = new Map<MarkdownSpan, readonly FindTextRange[]>();
        const leaves = containsPotentialEnrichedMath(props.markdown, props.agentTexMath)
            ? projectMarkdownFindSpans(props.markdown, { workspaceFileLinks })
            : projectMarkdownTableCellSpans(props.markdown, { workspaceFileLinks });
        const spans = leaves.map((leaf) => {
            const span: MarkdownSpan = { text: leaf.text, styles: leaf.styles, url: leaf.url };
            decorations.set(span, projectLeafRanges(leaf, 0, props.findSourceRanges!));
            return span;
        });
        return { spans, decorations };
    }, [props.agentTexMath, props.findSourceRanges, props.markdown, workspaceFileLinks]);
    const spans = React.useMemo(
        () => findSpans || containsPotentialEnrichedMath(props.markdown, props.agentTexMath)
            ? null
            : parseMarkdownSpans(props.markdown, false, { workspaceFileLinks }),
        [findSpans, props.markdown, props.agentTexMath, workspaceFileLinks],
    );
    if (findSpans) return <MarkdownFindDecorationContext.Provider value={findSpans.decorations}>
        <Text selectable={props.selectable} style={props.textStyle}><MarkdownSpansView spans={findSpans.spans}
            baseStyle={props.textStyle} linkStyle={style.link} onLinkPress={props.onLinkPress}
            resolveSpanStyle={(styleId) => resolveMarkdownSpanStyle(styleId, props.variant)} inlineTextSelectable={false} /></Text>
    </MarkdownFindDecorationContext.Provider>;
    if (spans && (spans.length === 0 || (
        spans.length === 1
        && spans[0].text === props.markdown
        && spans[0].styles.length === 0
        && spans[0].url === null
    ))) {
        return <Text selectable={props.selectable} style={props.textStyle}>{props.markdown}</Text>;
    }

    if (spans) {
        return (
            <Text selectable={props.selectable} style={props.textStyle}>
                <MarkdownSpansView
                    spans={spans}
                    baseStyle={props.textStyle}
                    linkStyle={style.link}
                    onLinkPress={props.onLinkPress}
                    resolveSpanStyle={(styleId) => resolveMarkdownSpanStyle(styleId, props.variant)}
                    inlineTextSelectable={false}
                    streamingReveal={props.streamingReveal}
                    streamingRevealPreset={props.streamingRevealPreset}
                />
            </Text>
        );
    }

    return (
        <EnrichedMarkdownTextAdapter
            markdown={props.markdown}
            profile={props.profile}
            selectable={props.selectable}
            onLinkPress={props.onLinkPress}
            textStyle={props.textStyle}
            streamingAnimated={props.streamingReveal}
            streamingRevealPreset={props.streamingRevealPreset}
            testID="markdown-table-cell-enriched"
            suppressLeadingTopMargin
            fillContainer={false}
            agentTexMath={props.agentTexMath}
        />
    );
}

function containsPotentialEnrichedMath(markdown: string, agentTexMath: boolean): boolean {
    return markdown.includes('$')
        || (agentTexMath && (markdown.includes('\\(') || markdown.includes('\\[')));
}


const style = StyleSheet.create((theme) => ({

    // Plain text

    text: {
        ...Typography.default(),
        fontSize: 16,
        lineHeight: 24, // Reduced from 28 to 24
        marginTop: 8,
        marginBottom: 8,
        color: resolveTranscriptPaint(theme, 'user-bubble', 'text').foreground.color,
        fontWeight: '400',
    },

    italic: {
        ...Typography.default('italic'),
    },
    bold: {
        ...Typography.default('semiBold'),
    },
    semibold: {
        ...Typography.default('semiBold'),
    },
    strikethrough: {
        textDecorationLine: 'line-through',
    },
    code: {
        ...Typography.mono(),
        fontSize: 14,
        lineHeight: 20,
        backgroundColor: theme.colors.surface.selected,
        // A long path or identifier has no break opportunity; without this it runs past the bubble or column it sits in.
        ...(Platform.OS === 'web' ? ({ overflowWrap: 'anywhere' } as const) : {}),
    },
    thinkingInlineCode: {
        ...Typography.mono(),
        backgroundColor: 'transparent',
    },
    link: {
        ...Typography.default(),
        color: theme.colors.text.link,
        fontWeight: '400',
    },

    // Headers

    header: {
        ...Typography.default('semiBold'),
        color: theme.colors.text.primary,
    },
    header1: {
        fontSize: 16,
        lineHeight: 24,  // Reduced from 36 to 24
        fontWeight: '900',
        marginTop: 16,
        marginBottom: 8
    },
    header2: {
        fontSize: 20,
        lineHeight: 24,  // Reduced from 36 to 32
        fontWeight: '600',
        marginTop: 16,
        marginBottom: 8
    },
    header3: {
        fontSize: 16,
        lineHeight: 28,  // Reduced from 32 to 28
        fontWeight: '600',
        marginTop: 16,
        marginBottom: 8,
    },
    header4: {
        fontSize: 16,
        lineHeight: 24,
        fontWeight: '600',
        marginTop: 8,
        marginBottom: 8,
    },
    header5: {
        fontSize: 16,
        lineHeight: 24,  // Reduced from 28 to 24
        fontWeight: '600'
    },
    header6: {
        fontSize: 16,
        lineHeight: 24, // Reduced from 28 to 24
        fontWeight: '600'
    },

    //
    // List
    //

    listContainer: {
        flexDirection: 'column',
        marginBottom: 14,
        gap: 2,
    },
    listRow: {
        flexDirection: 'row',
        alignItems: 'flex-start',
        width: '100%',
    },
    listContent: {
        flexShrink: 1,
        minWidth: 0,
        maxWidth: '100%',
    },
    listText: {
        ...Typography.default(),
        color: theme.colors.text.primary,
        marginTop: 0,
        marginBottom: 0,
    },
    listMarker: {
        ...Typography.default(),
        color: theme.colors.text.primary,
        width: 20,
        flexShrink: 0,
        textAlign: 'center',
        marginTop: 0,
        marginBottom: 0,
    },
    numberedListMarker: {
        ...Typography.default(),
        color: theme.colors.text.primary,
        minWidth: 28,
        paddingRight: 4,
        flexShrink: 0,
        textAlign: 'right',
        marginTop: 0,
        marginBottom: 0,
    },

    //
    // Common
    //

    first: {
        marginTop: 0
    },
    last: {
        marginBottom: 0
    },

    //
    // Code Block
    //

    // The code frame (`CodeBlockViewFrame`) owns the block's one fill and edge: a fill here showed through its
    // translucent glass fill as a grey slab (owner 11-16: a faint tint like 0.2).
    codeBlock: {
        marginVertical: 8,
        width: '100%',
        alignSelf: 'stretch',
        position: 'relative',
        zIndex: 1,
    },
    copyButtonWrapper: {
        position: 'absolute',
        top: 8,
        right: 8,
        opacity: 0,
        zIndex: 10,
        elevation: 10,
        pointerEvents: 'none',
    },
    copyButtonWrapperVisible: {
        opacity: 1,
        pointerEvents: 'auto',
    },
    codeLanguage: {
        ...Typography.mono(),
        color: theme.colors.text.secondary,
        fontSize: 12,
        marginTop: 8,
        paddingHorizontal: 16,
        marginBottom: 0,
    },
    codeText: {
        ...Typography.mono(),
        color: theme.colors.text.primary,
        fontSize: 14,
        lineHeight: 20,
    },
    thinkingCodeBlockContainer: {
        marginVertical: 8,
        width: '100%',
        alignSelf: 'stretch',
    },
    thinkingCodeBlockText: {
        ...Typography.mono(),
        backgroundColor: 'transparent',
    },
    horizontalRule: {
        height: 1,
        backgroundColor: theme.colors.border.default,
        marginTop: 8,
        marginBottom: 8,
    },
    copyButtonContainer: {
        position: 'absolute',
        top: 8,
        right: 8,
        zIndex: 10,
        elevation: 10,
        opacity: 1,
    },
    copyButtonContainerHidden: {
        opacity: 0,
    },
    copyButton: {
        backgroundColor: theme.colors.surface.elevated,
        paddingHorizontal: 8,
        paddingVertical: 4,
        borderRadius: 4,
        borderWidth: 1,
        borderColor: theme.colors.border.default,
        cursor: 'pointer',
    },
    copyButtonHidden: {
        display: 'none',
    },
    copyButtonCopied: {
        backgroundColor: theme.colors.state.success.foreground,
        borderColor: theme.colors.state.success.foreground,
        opacity: 1,
    },
    copyButtonText: {
        ...Typography.default(),
        color: theme.colors.text.primary,
        fontSize: 12,
        lineHeight: 16,
    },

    //
    // Options Block
    //

    optionsContainer: {
        flexDirection: 'column',
        gap: 8,
        marginVertical: 8,
    },
    optionItem: {
        backgroundColor: theme.colors.surface.elevated,
        borderRadius: 8,
        paddingHorizontal: 16,
        paddingVertical: 12,
        borderWidth: 1,
        borderColor: theme.colors.border.default,
        position: 'relative',
    },
    // A choice stands on the page's own surface, like every other button with an edge; a grey fill reads as off.
    optionItemPressable: {
        backgroundColor: theme.colors.surface.base,
    },
    optionItemHovered: {
        backgroundColor: theme.colors.surface.elevated,
    },
    optionItemPressed: {
        opacity: motionTokens.press.opacity,
        backgroundColor: theme.colors.surface.inset,
    },
    optionText: {
        ...Typography.default(),
        fontSize: 16,
        lineHeight: 24,
        color: theme.colors.text.primary,
    },
    optionCopyFeedback: {
        position: 'absolute',
        right: 8,
        top: 9,
        backgroundColor: theme.colors.surface.elevated,
    },

    // Add global style for Web platform (Unistyles supports this via compiler plugin)
    ...(Platform.OS === 'web' ? {
        // Web-only CSS styles
        _____web_global_styles: {}
    } : {}),
}));

const markdownSpanStylesById = {
    italic: style.italic,
    bold: style.bold,
    semibold: style.semibold,
    strikethrough: style.strikethrough,
    code: style.code,
} satisfies Record<MarkdownSpanStyleId, StyleProp<TextStyle>>;

const markdownHeaderStylesByLevel = {
    1: style.header1,
    2: style.header2,
    3: style.header3,
    4: style.header4,
    5: style.header5,
    6: style.header6,
} satisfies Record<MarkdownHeaderLevel, StyleProp<TextStyle>>;

function resolveMarkdownSpanStyle(
    styleId: MarkdownSpanStyleId,
    variant: MarkdownBlockViewProps['variant']
): StyleProp<TextStyle> {
    if (variant === 'thinking' && styleId === 'code') {
        return style.thinkingInlineCode;
    }

    return markdownSpanStylesById[styleId];
}

function resolveMarkdownHeaderStyle(level: MarkdownHeaderLevel): StyleProp<TextStyle> {
    return markdownHeaderStylesByLevel[level];
}
