import * as React from 'react';

import { isEmptyComposerText, useComposerTextSelector, type ComposerTextSource } from '@/components/sessions/agentInput/composerTextStore';
import { useNewSessionIntent } from '@/components/sessions/new/hooks/screenModel/useNewSessionIntent';
import type { LayoutPresentationSignal } from '@/components/ui/presentation/PluginSurfaceFocusEligibility';
import type { ServerCredentialAccountScopeBinding } from '@/sync/domains/scope/useServerCredentialAccountScopes';

type Props = Readonly<{
    textStore: ComposerTextSource;
    machineId: string;
    binding: ServerCredentialAccountScopeBinding;
    onEdit: React.RefObject<((text: string) => void) | null>;
    presentation: LayoutPresentationSignal;
}>;

export const StoppedSessionStartIntent = React.memo(function StoppedSessionStartIntent(props: Props) {
    const presented = React.useSyncExternalStore(props.presentation.subscribe, props.presentation.get, props.presentation.get);
    return presented ? <PresentedStartIntent {...props} /> : null;
});

function PresentedStartIntent({ textStore, machineId, binding, onEdit }: Props) {
    const empty = useComposerTextSelector(textStore, isEmptyComposerText);
    const [edited, setEdited] = React.useState(false);
    if (empty && edited) setEdited(false);
    React.useLayoutEffect(() => {
        onEdit.current = (text) => setEdited(!isEmptyComposerText(text));
        return () => { onEdit.current = null; };
    }, [onEdit]);
    useNewSessionIntent({ machineId, binding, enabled: edited && !empty });
    return null;
}
