import * as React from 'react';
import { View } from 'react-native';
import { useWindowHeight } from '@/utils/platform/useWindowHeight';
import { DiffViewer } from '@/components/ui/code/diff/DiffViewer';
import { HappierUnifiedDiffViewer } from '@/components/ui/code/diff/happier/HappierUnifiedDiffViewer';
import type { UnifiedDiffViewerProps } from '@/components/ui/code/diff/diffViewerTypes';
import { Text } from '@/components/ui/text/Text';
import { t } from '@/text';
import { useSetting, useWorkspaceReviewCommentsDrafts } from '@/sync/domains/state/storage';
import { resolveInlineDiffVirtualization } from '@/components/ui/code/diff/resolveInlineDiffVirtualization';
import { useInlineDiffVirtualizationThresholds } from '@/components/ui/code/diff/useInlineDiffVirtualizationThresholds';
import { resolveInlineDiffVirtualizedMaxHeight } from '@/components/ui/code/diff/resolveInlineDiffVirtualizedMaxHeight';
import { useInlineDiffViewportStyle } from '@/components/ui/code/diff/useInlineDiffViewportStyle';
import { useIntraLineWordDiffConfig } from '@/components/ui/code/diff/useIntraLineWordDiffConfig';
import { useFeatureEnabled } from '@/hooks/server/useFeatureEnabled';
import { useWorkspaceScopeForSession } from '@/sync/domains/session/resolveWorkspaceScopeForSession';
import { useWorkspaceReviewCommentDraftHandlers } from '@/components/workspaces/files/details/workspaceFileDetails/useWorkspaceReviewCommentDraftHandlers';
import { useCodeLinesReviewComments } from '@/components/ui/code/reviewComments/useCodeLinesReviewComments';
import { useToolFindState } from '../../renderers/core/ToolFindText';
import { buildToolFileDiffLines, toolDiffContextLines, toolDiffFindProps } from '../../renderers/fileOps/toolDiffDisplayText';

interface ToolDiffViewProps {
    sessionId?: string | null;
    serverId?: string | null;
    filePath?: string | null;
    unifiedDiff?: string | null;
    oldText: string;
    newText: string;
    style?: any;
    showLineNumbers?: boolean;
    showPlusMinusSymbols?: boolean;
    messageId?: string;
    findBlockPrefix?: string;
}

export const ToolDiffView = React.memo<ToolDiffViewProps>(({ 
    sessionId,
    serverId,
    filePath,
    unifiedDiff = null,
    oldText, 
    newText, 
    style, 
    showLineNumbers = false,
    showPlusMinusSymbols = false,
    messageId,
    findBlockPrefix,
}) => {
    const find = useToolFindState(messageId);
    const contextLines = find.active ? toolDiffContextLines(oldText, newText) : 3;
    const wrapLines = useSetting('wrapLinesInDiffs');
    const intraLineDiff = useIntraLineWordDiffConfig();
    const reviewCommentsFeatureEnabled = useFeatureEnabled('files.reviewComments');
    const reviewScope = useWorkspaceScopeForSession(sessionId, serverId);
    const normalizedFilePath = typeof filePath === 'string' && filePath.trim().length > 0 ? filePath : null;
    const { lineThreshold: virtualizationLineThreshold, byteThreshold: virtualizationByteThreshold } = useInlineDiffVirtualizationThresholds();

    const presentationStyleOverride = React.useMemo<'unified' | undefined>(() => {
        const hasOld = typeof oldText === 'string' && oldText.length > 0;
        const hasNew = typeof newText === 'string' && newText.length > 0;
        // Split diffs waste half the horizontal space (blank left/right columns) when one side is empty.
        // Force unified in those cases for a better compact UX.
        if (!hasOld || !hasNew) return 'unified';
        return undefined;
    }, [newText, oldText]);

    const virtualized = React.useMemo(() => {
        return resolveInlineDiffVirtualization({
            unifiedDiff,
            oldText: typeof oldText === 'string' ? oldText : null,
            newText: typeof newText === 'string' ? newText : null,
            lineThreshold: virtualizationLineThreshold,
            byteThreshold: virtualizationByteThreshold,
        });
    }, [newText, oldText, unifiedDiff, virtualizationByteThreshold, virtualizationLineThreshold]);
    const windowHeight = useWindowHeight(virtualized);
    const maxVirtualizedHeight = virtualized ? resolveInlineDiffVirtualizedMaxHeight(windowHeight) : 0;
    const viewport = useInlineDiffViewportStyle(virtualized, maxVirtualizedHeight);
    const containerStyle = React.useMemo(
        () => (viewport ? [style, viewport] : style),
        [style, viewport],
    );
    const reviewCommentsEnabled =
        reviewCommentsFeatureEnabled === true &&
        Boolean(reviewScope) &&
        Boolean(normalizedFilePath);
    const reviewCommentDrafts = useWorkspaceReviewCommentsDrafts(reviewScope);
    const reviewDraftHandlers = useWorkspaceReviewCommentDraftHandlers(reviewScope);
    const codeLines = React.useMemo(() => {
        if (unifiedDiff === null && !reviewCommentsEnabled && !find.active) return [];
        return buildToolFileDiffLines({ oldText, newText, unifiedDiff }, find.active, intraLineDiff);
    }, [newText, oldText, unifiedDiff, reviewCommentsEnabled, find.active, intraLineDiff]);
    const findProps = React.useMemo(() => find.active && findBlockPrefix ? toolDiffFindProps(codeLines, findBlockPrefix, find.ranges) : undefined,
        [codeLines, find.active, find.blocks, findBlockPrefix]);
    const reviewControls = useCodeLinesReviewComments({
        enabled: reviewCommentsEnabled,
        filePath: normalizedFilePath ?? '',
        source: 'diff',
        lines: codeLines,
        drafts: reviewCommentDrafts,
        onUpsertDraft: reviewDraftHandlers.onUpsertReviewCommentDraft,
        onDeleteDraft: reviewDraftHandlers.onDeleteReviewCommentDraft,
        onError: reviewDraftHandlers.onReviewCommentError,
    });

    const diffProps = {
        findActive: find.active,
        findRangesByLineId: findProps?.findRangesByLineId,
        scrollToLineId: findProps?.scrollToLineId,
        filePath,
        wrapLines,
        virtualized,
        presentationStyleOverride,
        showLineNumbers,
        showPrefix: showPlusMinusSymbols,
        onPressLine: reviewControls?.onPressAddComment,
        pressLineWhenNotSelectable: Boolean(reviewControls),
        onPressAddComment: reviewControls?.onPressAddComment,
        isCommentActive: reviewControls?.isCommentActive,
        renderAfterLine: reviewControls?.renderAfterLine,
    };

    if (unifiedDiff === null) {
        return <View style={containerStyle}><DiffViewer {...diffProps} mode="text" oldText={oldText} newText={newText} contextLines={contextLines} /></View>;
    }
    if (!codeLines.some(line => line.kind === 'add' || line.kind === 'remove')) {
        return <Text variant="meta">{t('files.noChanges')}</Text>;
    }
    const unifiedProps = {
        ...diffProps, mode: 'unified', unifiedDiff, lineInfoSeparators: true, precomputedLines: codeLines,
    } satisfies UnifiedDiffViewerProps;
    return (
        <View style={containerStyle}>
            <DiffViewer {...unifiedProps} errorFallback={<HappierUnifiedDiffViewer {...unifiedProps} />} />
        </View>
    );
});
