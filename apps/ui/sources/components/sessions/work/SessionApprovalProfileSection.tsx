import * as React from 'react';
import { View } from 'react-native';

import { ApprovalProfileSelect, approvalProfileChoiceTitle } from '@/components/approvals/ApprovalProfileSelect';
import { ApprovalProfileAction, type ApprovalProfileActionRequest } from '@/components/approvals/ApprovalProfileAction';
import { isStaleSessionIntent, SessionIntentConflictLine } from '@/components/sessions/work/SessionIntentConflictLine';
import { resolveSessionInstructionsAccess } from '@/components/sessions/work/instructions/SessionInstructionsSection';
import { SurfaceFreshnessLine } from '@/components/ui/surfaces/SurfaceFreshnessLine';
import { Icon } from '@/components/ui/icons/Icon';
import { resolveApprovalProfileMachineDefault, useApprovalProfiles } from '@/hooks/approvals/useApprovalProfiles';
import { readSessionOwnerMetadataView } from '@/sync/domains/session/readSessionOwnerMetadataView';
import type { Session } from '@/sync/domains/state/storageTypes';
import { resolveActionExecutionErrorMessage } from '@/sync/ops/actions/resolveActionExecutionFailureMessage';
import { t } from '@/text';

export function SessionApprovalProfileSection(props: Readonly<{ session: Session; serverId: string }>) {
    if (resolveSessionInstructionsAccess(props.session) !== 'readable') return null;
    return <SessionApprovalProfileBody key={JSON.stringify([props.serverId, props.session.id])} {...props} />;
}

function SessionApprovalProfileBody({ session, serverId }: Readonly<{ session: Session; serverId: string }>) {
    const metadata = readSessionOwnerMetadataView(session);
    const value = metadata?.approvalProfileId ?? null;
    const machineId = metadata?.machineId ?? null;
    const source = useApprovalProfiles(value, serverId, { demand: false, machineId });
    const machineDefault = React.useMemo(() => resolveApprovalProfileMachineDefault(source, machineId),
        [source.displayProfiles, source.machineApprovalProfiles, machineId]); // eslint-disable-line react-hooks/exhaustive-deps
    const [pending, setPending] = React.useState<ApprovalProfileActionRequest | null>(null);
    const [held, setHeld] = React.useState<Readonly<{ value: string | null }> | null>(null);
    const [refusalReason, setRefusalReason] = React.useState<string | null>(null);
    const change = (next: string | null) => {
        if (pending !== null || !source.binding) return;
        setHeld(null);
        setRefusalReason(null);
        const showRefusal = (failure: unknown) => {
            const profileUnavailable = failure !== null && typeof failure === 'object'
                && 'errorCode' in failure && failure.errorCode === 'approval_context_unavailable';
            setRefusalReason(resolveActionExecutionErrorMessage(
                failure, t('common.requestFailed'), { closedCodesOnly: !profileUnavailable },
            ));
        };
        setPending({ binding: source.binding, run: async execute => {
            try {
                const result = await execute('session.approval_profile.set', {
                    sessionId: session.id, serverId, expectedMetadataRevision: session.metadataVersion, approvalProfileId: next,
                });
                if (isStaleSessionIntent(result)) setHeld({ value: next });
                else if (!result.ok) showRefusal(result);
            } catch (error) {
                showRefusal(error);
            } finally {
                setPending(null);
            }
        } });
    };
    return <View>
        {/* One value row like Role, Instructions and Memory beside it (owner 11-15 C4). */}
        <ApprovalProfileSelect mode="session" testID="session-approval-profile" value={value}
            source={source} machineDefault={machineDefault} onChange={change} disabled={pending !== null}
            presentation="row" icon={<Icon name="shield-check" />} />
        {pending && <ApprovalProfileAction request={pending} />}
        {held ? <SessionIntentConflictLine testID="session-approval-profile-conflict"
            subject={t('workflows.triggers.guided.profile.title')}
            current={approvalProfileChoiceTitle('session', value, source.profiles, machineDefault)}
            onApply={() => change(held.value)} onKeep={() => setHeld(null)} /> : refusalReason !== null
            ? <SurfaceFreshnessLine testID="session-approval-profile-refused" tone="warning" reason={refusalReason} /> : null}
    </View>;
}
