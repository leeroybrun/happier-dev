import * as React from 'react';
import { readSessionCrewRowTitleV1 } from '@happier-dev/protocol/prompts/roles/sessionRolesSnapshot';

import { createSessionActionTarget } from '@/components/sessions/actions/sessionActionContext';
import { executeSessionLifecycleAction } from '@/components/sessions/actions/sessionActionExecution';
import { executeSessionBulkAction, SESSION_BULK_ACTION_IDS } from '@/components/sessions/actions/sessionBulkActionExecution';
import { selectSessionViewShellSessionForRouteState } from '@/components/sessions/shell/sessionViewStableSession';
import { TextLinkButton } from '@/components/ui/buttons/TextLinkButton';
import { useEventCallback } from '@/hooks/ui/useEventCallback';
import { Modal } from '@/modal';
import { useStorage } from '@/sync/domains/state/storage';
import { t } from '@/text';
import { joinList } from '@/utils/text/joinList';
import { fireAndForget } from '@/utils/system/fireAndForget';

import type { SessionCrewTreeRow } from './projectSessionCrewTree';
import type { WorkItem, WorkStateGroups } from './workProjection';

/**
 * What goes on under the lead: the Sessions that work or wait for someone, with every Session between them and the
 * lead (a quiet one starts again when its own agents report), and the Subagents that run inside the lead.
 */
function readWorkUnderLead(groups: WorkStateGroups): Readonly<{ sessions: readonly WorkItem[]; runCount: number }> {
    const live = [...groups.needsYou, ...groups.working];
    const byKey = new Map([...live, ...groups.recent].map(item => [item.key, item]));
    const sessions = new Set<WorkItem>();
    const add = (item: WorkItem | undefined): void => {
        if (item?.kind !== 'session' || sessions.has(item)) return;
        if (item.parentKey !== null) add(byKey.get(item.parentKey));
        sessions.add(item);
    };
    live.forEach(add);
    return { sessions: [...sessions], runCount: live.filter(item => item.kind === 'background_run').length };
}

/** What the list calls a Session: its row's title, or its own when no row started it. */
function readNameInTree(branches: readonly SessionCrewTreeRow[], item: WorkItem): string | null {
    for (const { row, starts, children } of branches) {
        const name = starts.some(start => start.item.key === item.key) ? readSessionCrewRowTitleV1(row) : readNameInTree(children, item);
        if (name) return name;
    }
    return null;
}

/**
 * "Stop all 3 agents" beside the Crew's heading: the lead and everyone who works under it, through the same stop as
 * several selected Sessions. Offered while it stops more than one agent; only what this person may stop is counted.
 */
export function SessionCrewStopAll(props: Readonly<{
    sessionId: string;
    serverId: string;
    title: string;
    /** False in a member's own list, which starts at that member. */
    leadsCrew: boolean;
    inner: readonly SessionCrewTreeRow[];
    groups: WorkStateGroups;
}>) {
    const { serverId, sessionId, groups } = props;
    const { sessions, runCount } = React.useMemo(() => readWorkUnderLead(groups), [groups]);
    const ids = React.useMemo(() => [sessionId, ...sessions.flatMap(item => item.open.kind === 'session' ? [item.open.sessionId] : [])],
        [sessionId, sessions]);
    const states = useStorage(state => ids.map(id => {
        const session = selectSessionViewShellSessionForRouteState(state, id, serverId);
        if (!session?.active) return 'off';
        return createSessionActionTarget({ session, serverId }).canStop ? 'stop' : 'keep';
    }).join(' '), { sessions: ids }).split(' ');
    // Its words stay while it stops, although the count falls with each Session that ends.
    const [stopping, setStopping] = React.useState<string | null>(null);

    const targets = ids.filter((_, index) => states[index] === 'stop');
    const keeps = ids.filter((_, index) => states[index] === 'keep');
    const withLead = states[0] === 'stop';
    // The lead's Subagents run in its Session and end with it.
    const count = targets.length + (withLead ? runCount : 0);
    const label = stopping ?? t(keeps.length > 0 ? 'crews.stopSome' : 'crews.stopAll', { count });

    const stop = useEventCallback(async () => {
        const names = new Map(ids.map((id, index) => {
            const item = sessions[index - 1];
            return [id, item ? readNameInTree(props.inner, item) ?? item.title : props.title];
        }));
        const under = { count: count - 1 };
        const message = [
            !withLead ? t('crews.stopAllOthers', { count })
                : props.leadsCrew ? t('crews.stopAllWithLead', under) : t('crews.stopAllWithMember', { name: props.title, ...under }),
            ...(keeps.length > 0 ? [t('crews.stopAllKeeps', { names: joinList(keeps.map(id => names.get(id)!)) })] : []),
        ].join('\n\n');
        if (!await Modal.confirm(label, message, { confirmText: t('localServices.actions.stopConfirmCta'), destructive: true })) return;
        setStopping(label);
        try {
            const result = await executeSessionBulkAction({
                action: { id: SESSION_BULK_ACTION_IDS.stop },
                targets: targets.map(id => ({ key: id, sessionId: id, serverId, active: true, canStop: true })),
                context: {
                    stopSession: target => executeSessionLifecycleAction('session.stop', target.sessionId, { serverId }),
                    stopErrorMessage: t('sessionInfo.failedToStopSession'),
                },
            });
            if (result.failed.length > 0) Modal.alert(t('crews.stopFailed'),
                result.failed.map(entry => `${names.get(entry.target.sessionId)}: ${entry.reason}`).join('\n'));
        } finally {
            setStopping(null);
        }
    });

    if (stopping === null && count < 2) return null;
    return <TextLinkButton testID="session-crew-stop-all" label={label} disabled={stopping !== null}
        onPress={() => fireAndForget(stop(), { tag: 'SessionCrewStopAll' })} />;
}
