import * as React from 'react';

import { RoundButton } from '@/components/ui/buttons/RoundButton';
import { Item } from '@/components/ui/lists/Item';
import { ItemGroup } from '@/components/ui/lists/ItemGroup';
import { t } from '@/text';

/**
 * A computer that works for an encrypted Account without its key. Its member gives it the key here, with the
 * consequence beside the button; a computer the Home provides says that this isn't possible there yet.
 */
export function ManagedMachineFullAccessSection(props: Readonly<{
    /** Absent where the Home provides the computer. */
    give?: Readonly<{
        onPress: () => void;
        loading: boolean;
        disabled: boolean;
        /** The computer that signs it in is away: says which one has to come online. */
        waitsFor?: string;
    }>;
}>) {
    const { give } = props;
    return <ItemGroup title={t('machineDetailPage.security.accessClassTitle')} testID="managed-machine.full-access">
        <Item title={t('machineDetailPage.security.accessClassRestricted')} mode="info" showChevron={false} subtitleLines={0}
            subtitle={give ? [t('machineSignIn.fullAccessConsequence'), t('machineSignIn.fullAccessInterrupts'), give.waitsFor].filter(Boolean).join(' ')
                : t('machineSignIn.fullAccessNotHere')}
            accessoryLayout="adaptive" testID="managed-machine.full-access.row"
            rightElement={give ? <RoundButton title={t('machineSignIn.giveFullAccess')} display="secondary" size="small"
                testID="managed-machine.full-access.give" onPress={give.onPress} loading={give.loading} disabled={give.disabled} /> : undefined} />
    </ItemGroup>;
}
