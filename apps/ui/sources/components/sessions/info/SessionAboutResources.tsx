import * as React from 'react';

import { useCurrentUiContextLocalCommands } from '@/components/appShell/currentUiContext/CurrentUiContextCommands';
import { useRouter } from '@/components/appShell/workspace/destinationRoute';
import { formatProcessCpu, formatProcessMemory } from '@/components/machines/processes/processesCollectionAnatomy';
import { Item } from '@/components/ui/lists/Item';
import { buildScopedSessionRouteHref } from '@/hooks/session/sessionRouteServerScope';
import { useMachineSessionSummary } from '@/sync/domains/machines/processes/useMachineProcesses';
import { sessionAddressKey } from '@/sync/domains/session/sessionAddress';
import { t } from '@/text';
import { formatAsOfTime } from '@/utils/time/formatAsOfTime';

import { useSessionMachineControlTargetState, useSessionWorkspaceNotShared } from '../model/useSessionMachineTarget';

type AboutResourcesProps = Readonly<{ serverId: string; sessionId: string; onOpen?: (() => void) | undefined }>;

export function SessionAboutResources(props: AboutResourcesProps) {
    const target = useSessionMachineControlTargetState(props.sessionId, props.serverId);
    const notShared = useSessionWorkspaceNotShared(props.sessionId, props.serverId);
    if (target.status === 'ready') {
        return <MachineSessionAboutResources {...props} machineId={target.machineId} />;
    }
    // While the Machine is still being worked out there is no answer yet: the row waits without a value.
    // A guest is never told the Machine, so for them there is nothing to wait for.
    const hostless = notShared || target.status === 'unavailable';
    return <Item testID="session-info-resources" title={t('session.rightPanel.tabs.resources')}
        {...(hostless ? { detail: t('session.rightPanel.resources.notApplicable') } : {})} showChevron={false} />;
}

function MachineSessionAboutResources({ serverId, sessionId, machineId, onOpen }: AboutResourcesProps &
    Readonly<{ machineId: string }>) {
    const router = useRouter();
    const resources = useMachineSessionSummary({ serverId, sessionId, machineId });
    const machineName = resources.machineName ?? t('common.unknown');
    const open = React.useCallback(() => {
        if (onOpen) onOpen();
        else router.push(buildScopedSessionRouteHref({ serverId, sessionId, suffix: '/resources' }) as never);
    }, [onOpen, router, serverId, sessionId]);
    const title = t('session.rightPanel.tabs.resources');
    useCurrentUiContextLocalCommands(
        React.useMemo(() => [{ key: 'session.info.resources', title, invoke: open }], [open, title]),
        { contextKey: sessionAddressKey({ serverId, sessionId }) },
    );

    return <SessionAboutResourcesItem resources={resources} machineName={machineName} onPress={open} />;
}

/** What About says from one Session summary (lab r3b `info-states`): the value, its qualifier and the reason under it. */
export type SessionAboutResourcesReading = Pick<ReturnType<typeof useMachineSessionSummary>,
    'reading' | 'held' | 'offline' | 'failure' | 'refused'>;

/**
 * One Session summary in words, for every place that shows it (About, the Sessions table): each figure, its qualifier
 * ("Partial", "As of 10:42"), and the reason a figure is missing.
 */
export function readSessionResourceFigures(resources: SessionAboutResourcesReading, machineName: string) {
    const reading = resources.reading;
    const total = reading?.state === 'live' ? reading.total : null;
    const memory = total?.memoryBytes;
    const cpu = total?.cpuPercent;
    const partial = t('session.rightPanel.resources.partial');
    const warming = cpu?.state === 'unknown' && cpu.reason === 'warming';
    const cpuValue = resources.held ? '—' : warming ? t('session.rightPanel.resources.measuring')
        : cpu?.state === 'known' ? formatProcessCpu(cpu.value) : '—';
    const memoryValue = memory?.state === 'known' ? formatProcessMemory(memory.value) : '—';
    const memoryQualifier = reading?.state === 'live' && reading.observedAtMs !== undefined && resources.held && memory?.state === 'known'
        ? t('surfaceState.asOf', { time: formatAsOfTime(reading.observedAtMs) })
        : memory?.state === 'known' && memory.missingCount > 0 ? partial : null;
    const cpuQualifier = !resources.held && cpu?.state === 'known' && (cpu.missingCount > 0 || cpu.warmingCount > 0) ? partial : null;
    const missingMemory = memory?.state === 'known' ? memory.missingCount : 0;
    const missingCpu = cpu?.state === 'known' ? cpu.missingCount : 0;
    const missingCount = missingMemory || missingCpu;
    // A refused read gives no reason: the person may not be able to see this Machine at all.
    const reason = resources.refused ? undefined
        : resources.offline ? t('session.rightPanel.resources.offlineTitle', { machine: machineName })
        : resources.failure?.reason === 'older_happier' ? t('session.rightPanel.resources.olderTitle', { machine: machineName })
        : reading?.state === 'unavailable' && reading.reason === 'monitoring_off' ? t('session.rightPanel.resources.monitoringOffTitle', { machine: machineName })
        // A Session in the shared process can be running with no attributable measurements.
        : resources.failure || reading?.state === 'empty' || reading?.state === 'unavailable' || memory?.state === 'unknown' || cpu?.state === 'unknown' && !warming
            ? t('session.rightPanel.resources.couldntBeMeasured')
        : missingCount > 0 ? t('session.rightPanel.resources.notMeasured', { count: missingCount })
        : cpuQualifier && cpu?.state === 'known' && cpu.warmingCount > 0 ? t('session.rightPanel.resources.measuring') : undefined;
    return {
        cpu: { text: cpuValue, qualifier: cpuQualifier, unavailableReason: !resources.held && warming ? cpuValue : undefined },
        memory: { text: memoryValue, qualifier: memoryQualifier },
        detail: total ? [cpuValue, cpuQualifier, memoryValue, memoryQualifier].filter(Boolean).join(' · ') : '—',
        reason,
    };
}

export function SessionAboutResourcesItem({ resources, machineName, onPress }: Readonly<{
    resources: SessionAboutResourcesReading; machineName: string; onPress: () => void;
}>) {
    const figures = readSessionResourceFigures(resources, machineName);
    // With no figure the reason is the answer (lab r3b `info-states` "No reading"): one message, not a "—" beside it.
    const noFigure = figures.detail === '—' && figures.reason !== undefined;
    // Nothing explains a missing reading yet: the first one is still on its way (lab r3b `info-states` "Measuring…").
    const firstReadingPending = resources.reading === undefined && !resources.held && !resources.offline
        && !resources.failure && !resources.refused;
    const detail = firstReadingPending ? t('session.rightPanel.resources.measuring') : figures.detail;
    return <Item testID="session-info-resources" title={t('session.rightPanel.tabs.resources')}
        {...(noFigure ? {} : { detail })} subtitle={figures.reason} onPress={onPress} />;
}
