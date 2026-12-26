import * as React from 'react';
import { prepareUserTextMessageBody } from '@/components/sessions/transcript/messageDisplayText';
import { pendingMessageAsUserText } from './pendingMessageUserText';
import { View } from 'react-native';
import { useSharedValue } from 'react-native-reanimated';
import type { PendingReorderInputV1 } from '@happier-dev/protocol/actions/listReorderAction';
import { entityDragScopesEqualV1, type EntityDragScopeV1 } from '@happier-dev/protocol/plugins/ui';

import type { PendingMessage } from '@/sync/domains/state/storageTypes';
import { resolvePendingReorderIds } from '@/sync/domains/pending/pendingReorder';
import { resolvePendingMessagesPresentation, type PendingMessagePresentation } from './pendingMessageVisualState';
import { t } from '@/text';
import { VirtualizedList, type VirtualizedListProps, type VirtualizedListRef } from '@/components/ui/lists/virtualized';
import {
    EntityFlatReorderList, EntityFlatReorderRow, entityReorderPreview, entityReorderRefused,
    useEntityReorderAction, type EntityFlatReorderBinding,
} from '@/components/ui/treeDragDrop/ui/EntityFlatReorder';

export type PendingMessagesDragReorderListProps = Readonly<{
    scope: EntityDragScopeV1 | null;
    sessionId: string;
    recipient: PendingReorderInputV1['recipient'];
    messages: ReadonlyArray<PendingMessage>;
    presentation?: ReturnType<typeof resolvePendingMessagesPresentation>;
    scroll: Pick<VirtualizedListProps<PendingMessagePresentation>, 'style' | 'contentContainerStyle' | 'drawDistance'
        | 'estimatedItemSize' | 'onLayout' | 'onScroll' | 'onContentSizeChange' | 'showsVerticalScrollIndicator'>;
    footer?: React.ReactElement;
    renderItem: (args: {
        message: PendingMessage;
        index: number;
        isDragging: boolean;
        renderDragHandle: (args: Readonly<{ children: React.ReactNode; testID?: string; accessibilityLabel?: string }>) => React.ReactNode;
    }) => React.ReactNode;
}>;

function durableId(message: PendingMessage): string { return message.localId ?? message.id; }
const pendingRowKey = (row: PendingMessagePresentation) => row.message.id;
const ORGANIZE_CONTROL_STYLE = Object.freeze({ alignSelf: 'flex-end' } as const);

const PendingMessagesVirtualizedBody = React.memo(function PendingMessagesVirtualizedBody(props: Readonly<{
    listRef: React.RefObject<VirtualizedListRef | null>;
    scroll: PendingMessagesDragReorderListProps['scroll'];
    rows: readonly PendingMessagePresentation[];
    rowsByDurableId: ReadonlyMap<string, PendingMessagePresentation>;
    order: readonly string[];
    retainedItemKeys: readonly string[];
    organizeControl: React.ReactNode;
    footer?: React.ReactElement;
    onScroll: NonNullable<PendingMessagesDragReorderListProps['scroll']['onScroll']>;
    onContentSizeChange: (width: number, height: number) => void;
    renderListItem: (info: { item: PendingMessagePresentation }) => React.ReactElement;
}>) {
    const { rows, rowsByDurableId, order, organizeControl, footer } = props;
    // A semantic reorder applies only when each displayed row has a distinct durable input.
    const data = React.useMemo(
        () => (order.length === rows.length && rowsByDurableId.size === rows.length
            && order.some((id, index) => id !== durableId(rows[index]!.message))
            ? order.map(id => rowsByDurableId.get(id)!) : rows),
        [rowsByDurableId, order, rows],
    );
    const retainedRowKeys = React.useMemo(() =>
        props.retainedItemKeys.flatMap(id => {
            const row = rowsByDurableId.get(id);
            return row ? [pendingRowKey(row)] : [];
        }), [props.retainedItemKeys, rowsByDurableId]);
    const listFooter = React.useMemo(
        () => (organizeControl || footer
            ? <>{organizeControl && <View style={ORGANIZE_CONTROL_STYLE}>{organizeControl}</View>}{footer}</>
            : null),
        [footer, organizeControl],
    );
    return (
        <VirtualizedList
            {...props.scroll}
            ref={props.listRef}
            testID="pendingMessages.scroll"
            nestedScrollEnabled
            scrollEventThrottle={16}
            data={data}
            keyExtractor={pendingRowKey}
            retainedItemKeys={retainedRowKeys}
            recycleItems={false}
            onScroll={props.onScroll}
            onContentSizeChange={props.onContentSizeChange}
            ListFooterComponent={listFooter}
            renderItem={props.renderListItem}
            extraData={props.renderListItem}
        />
    );
});

/** The queue's recycler owns row geometry; the reorder realm retains the full eligible inventory. */
export const PendingMessagesDragReorderList = React.memo<PendingMessagesDragReorderListProps>((props) => {
    const executeReorder = useEntityReorderAction(props.scope);
    const presentation = React.useMemo(() => props.presentation ?? resolvePendingMessagesPresentation(props.messages),
        [props.presentation, props.messages]);
    const binding: EntityFlatReorderBinding = React.useMemo(() => {
        const { scope, sessionId, recipient, messages } = props;
        const reorderableIds = presentation.reorderableIds;
        const items = presentation.shownRows.filter(row => row.canReorder).map(({ message }) => ({ id: durableId(message), title: prepareUserTextMessageBody(pendingMessageAsUserText(message)).text ?? '' }));
        return {
            scope, kind: 'pending-input', items,
            getItem: id => scope && reorderableIds.has(id)
                ? { kind: 'pending-input', scope, address: { serverId: scope.serverId, sessionId }, localId: id } : null,
            getSourceId: item => item.kind === 'pending-input' && scope
                && entityDragScopesEqualV1(item.scope, scope)
                && item.address.serverId === scope.serverId && item.address.sessionId === sessionId
                && reorderableIds.has(item.localId)
                ? item.localId : null,
            resolve: (sourceId, position) => {
                if (!scope) return entityReorderRefused('pending_reorder_unavailable');
                if (!reorderableIds.has(sourceId) || (position.anchorId !== null && !reorderableIds.has(position.anchorId))) {
                    return entityReorderRefused('pending_reorder_unavailable');
                }
                const input = { scope, sessionId, recipient, sourceId, position };
                const order = resolvePendingReorderIds(messages, input);
                if (!order) return entityReorderRefused('pending_reorder_stale');
                const eligibleIds = new Set(order);
                const current = messages.filter(message => eligibleIds.has(durableId(message)));
                if (order.every((id, index) => current[index] && durableId(current[index]!) === id)) return entityReorderRefused('same-position');
                return { status: 'allowed', effect: { actionId: 'session.pending.reorder', input,
                    preview: entityReorderPreview(position, items) } };
            },
            execute: effect => scope ? executeReorder(effect)
                : Promise.resolve({ status: 'refused', reason: { code: 'pending_reorder_unavailable', message: t('entityDragDrop.reasons.gone') } }),
        };
    }, [props.scope, props.sessionId, props.recipient, props.messages, presentation, executeReorder]);
    const listRef = React.useRef<VirtualizedListRef | null>(null);
    const offsetY = useSharedValue(0);
    const contentHeight = useSharedValue(0);
    const scrollMetrics = React.useMemo(() => ({ offsetY, contentHeight }), [offsetY, contentHeight]);
    const scrollToOffset = React.useCallback((offset: number) => {
        void listRef.current?.scrollToOffset({ offset, animated: false });
    }, []);
    const { onScroll: notifyScroll, onContentSizeChange: notifyContentSize } = props.scroll;
    const onScroll = React.useCallback<NonNullable<typeof notifyScroll>>(event => {
        offsetY.value = event.nativeEvent.contentOffset.y;
        notifyScroll?.(event);
    }, [offsetY, notifyScroll]);
    const onContentSizeChange = React.useCallback((width: number, height: number) => {
        contentHeight.value = height;
        notifyContentSize?.(width, height);
    }, [contentHeight, notifyContentSize]);
    const rowsByDurableId = React.useMemo(() => new Map(presentation.shownRows.map(row => [durableId(row.message), row])), [presentation]);
    // Rows redraw exactly when their drawing changes, so the caller keeps `renderItem` stable otherwise.
    const { renderItem } = props;
    const renderListItem = React.useCallback(({ item: { message, index, canReorder } }: { item: PendingMessagePresentation }) => (
        <EntityFlatReorderRow id={durableId(message)} reorderable={canReorder}>
            {({ renderHandle, isDragging }) => renderItem({ message, index, isDragging,
                renderDragHandle: args => renderHandle(args.testID) })}
        </EntityFlatReorderRow>
    ), [renderItem]);

    return (
        <EntityFlatReorderList binding={binding} testID="pendingMessages.reorder"
            scrollRef={listRef} scrollMetrics={scrollMetrics} onScrollToOffset={scrollToOffset}>
            {({ order, retainedItemKeys, organizeControl }) => (
                <PendingMessagesVirtualizedBody
                    listRef={listRef}
                    scroll={props.scroll}
                    rows={presentation.shownRows}
                    rowsByDurableId={rowsByDurableId}
                    order={order}
                    retainedItemKeys={retainedItemKeys}
                    organizeControl={organizeControl}
                    footer={props.footer}
                    onScroll={onScroll}
                    onContentSizeChange={onContentSizeChange}
                    renderListItem={renderListItem}
                />
            )}
        </EntityFlatReorderList>
    );
});
