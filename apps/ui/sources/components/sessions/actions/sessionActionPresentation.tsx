import * as React from 'react';
import type { SessionAutoFollowPreferencesV1 } from '@happier-dev/protocol/sessions/follow/accountFollow';
import { readSessionDirectoryKind } from '@happier-dev/protocol/sessions/metadata/directory';
import type { TranscriptToolCalls } from '@happier-dev/protocol/sessions/metadata/transcriptToolCalls';

import type { DropdownMenuItem } from '@/components/ui/forms/dropdown/DropdownMenu';
import { t } from '@/text';

import {
    SESSION_ACTION_ARCHIVE_ID,
    SESSION_ACTION_COORDINATOR_BOARD_ID,
    SESSION_ACTION_COORDINATOR_EDIT_ID,
    SESSION_ACTION_COORDINATOR_ANSWERS_ID,
    SESSION_ACTION_COORDINATOR_MAKE_ID,
    SESSION_ACTION_COORDINATOR_STOP_ID,
    SESSION_ACTION_DELETE_ID,
    SESSION_ACTION_MAKE_BOT_ID,
    SESSION_ACTION_MAKE_REGULAR_ID,
    SESSION_ACTION_MARK_READ_ID,
    SESSION_ACTION_MARK_UNREAD_ID,
    SESSION_ACTION_STOP_ID,
    SESSION_ACTION_TOOL_CALLS_MENU_ID,
} from './sessionActionIds';
import { resolveSessionToolCallsMenuState } from './sessionToolCallsMenuState';
import { resolveSessionCoordinatorMenuControls } from './sessionActionAvailability';
import { getSessionActionMetadata, resolveSessionActionTitle } from './sessionActionMetadata';
import type { SessionActionId, SessionActionTarget } from './sessionActionTypes';
import { Icon } from '@/components/ui/icons/Icon';
import { readSessionAnswersWorkerQuestionsV1 } from '@happier-dev/protocol/prompts/roles/sessionRolesSnapshot';

/** Shared delete copy: deleting an offline managed session cannot remove its computer's folder yet. */
export function resolveSessionDeleteWarning(input: Readonly<{
    metadata: unknown;
    machineOnline: boolean | null;
    defaultWarning: string;
    offlineManagedWarning: string;
}>): string {
    return input.machineOnline === false && readSessionDirectoryKind(input.metadata) === 'managed'
        ? `${input.defaultWarning}\n\n${input.offlineManagedWarning}`
        : input.defaultWarning;
}

function isArchiveMutationPending(actionId: SessionActionId, archivePending: boolean | undefined): boolean {
    return archivePending === true && (actionId === SESSION_ACTION_ARCHIVE_ID || actionId === SESSION_ACTION_STOP_ID);
}

const MENU_SUBTITLE_ACTION_IDS: ReadonlySet<SessionActionId> = new Set([SESSION_ACTION_MAKE_BOT_ID, SESSION_ACTION_MAKE_REGULAR_ID,
    SESSION_ACTION_COORDINATOR_BOARD_ID, SESSION_ACTION_COORDINATOR_EDIT_ID, SESSION_ACTION_COORDINATOR_ANSWERS_ID,
    SESSION_ACTION_COORDINATOR_STOP_ID]);

export function createSessionActionDropdownItem(params: Readonly<{
    actionId: SessionActionId;
    iconColor: string;
    iconSize?: number;
    target?: SessionActionTarget;
    accountToolCalls?: TranscriptToolCalls;
    followDefaults?: SessionAutoFollowPreferencesV1;
    archivePending?: boolean;
}>): DropdownMenuItem | null {
    const metadata = getSessionActionMetadata(params.actionId);
    if (!metadata) return null;
    const item: DropdownMenuItem = {
        id: params.actionId,
        ...(isArchiveMutationPending(params.actionId, params.archivePending) ? { disabled: true } : {}),
        title: resolveSessionActionTitle(metadata, params.target, params.followDefaults),
        // Menus stay one line per row except where the row's consequence is the point of the choice.
        ...(metadata.subtitleKey && MENU_SUBTITLE_ACTION_IDS.has(params.actionId) ? { subtitle: t(metadata.subtitleKey) } : {}),
        icon: <Icon name={metadata.icon} size={params.iconSize ?? 16} color={params.iconColor} />,
        ...(metadata.irreversible ? { destructive: true } : {}),
    };
    if (params.target && (params.actionId === SESSION_ACTION_COORDINATOR_MAKE_ID || params.actionId === SESSION_ACTION_COORDINATOR_STOP_ID)) {
        const controls = resolveSessionCoordinatorMenuControls(params.target);
        // Greyed with the reason rather than hidden, so the menu says why (lab P3 L).
        if (params.actionId === SESSION_ACTION_COORDINATOR_MAKE_ID && controls?.make === 'disabled') {
            return { ...item, disabled: true, subtitle: t('sessionCoordinator.menu.makeAlready') };
        }
        if (params.actionId === SESSION_ACTION_COORDINATOR_STOP_ID && controls?.stop === 'disabled') {
            return { ...item, disabled: true, subtitle: t('sessionCoordinator.menu.stopOnlyManages') };
        }
    }
    if (params.target && params.actionId === SESSION_ACTION_COORDINATOR_ANSWERS_ID) {
        return { ...item, checked: readSessionAnswersWorkerQuestionsV1(params.target.session.metadata) };
    }
    if (params.target && params.actionId === SESSION_ACTION_TOOL_CALLS_MENU_ID) {
        const state = resolveSessionToolCallsMenuState({ target: params.target, accountToolCalls: params.accountToolCalls });
        return { ...item, subtitle: state.subtitle, submenu: { items: state.choices } };
    }
    return item;
}

/** Row props for a session operation on a page. Page rows carry no decorative icon. */
export function createSessionActionInfoItemProps(params: Readonly<{
    actionId: SessionActionId;
    target?: SessionActionTarget;
    archivePending?: boolean;
}>): {
    testID: string;
    disabled?: boolean;
    title: string;
    subtitle?: string;
} | null {
    const metadata = getSessionActionMetadata(params.actionId);
    if (!metadata) return null;
    const stableActionId = params.actionId.startsWith('ui.') ? params.actionId.slice(3) : params.actionId;
    const testID = params.actionId === SESSION_ACTION_MARK_READ_ID
        ? 'session-info-mark-read'
        : params.actionId === SESSION_ACTION_MARK_UNREAD_ID
            ? 'session-info-mark-unread'
            : params.actionId === SESSION_ACTION_STOP_ID
                ? 'sessionInfo.stopSession'
                : params.actionId === SESSION_ACTION_ARCHIVE_ID
                    ? 'sessionInfo.archiveSession'
            : params.actionId === SESSION_ACTION_DELETE_ID
                ? 'sessionInfo.deleteSession'
                : `session-info-${stableActionId.replaceAll('.', '-')}`;
    return {
        testID,
        ...(isArchiveMutationPending(params.actionId, params.archivePending) ? { disabled: true } : {}),
        title: resolveSessionActionTitle(metadata, params.target),
        subtitle: metadata.subtitleKey ? t(metadata.subtitleKey) : undefined,
    };
}
