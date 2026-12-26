import * as React from 'react';
import { AgentInput } from '@/components/sessions/agentInput';
import {
    useSessionComposerStructuredInputMentions,
    type SessionAgentInputComposerPersistence,
} from '@/hooks/session/useSessionAgentInputComposerPersistence';
import { useSessionComposerColumn } from './SessionComposerColumn';

/** The live text is subscribed by the composer's text leaf, outside the Session screen's and the chrome's render graph. */
export function SessionComposerAgentInput({
    structuredInputPersistence,
    ...props
}: Omit<React.ComponentPropsWithoutRef<typeof AgentInput>, 'maxPanelHeight' | 'inputMaxHeight' | 'inputExpansion' | 'sessionKeyboardHeight'> & Readonly<{
    structuredInputPersistence: SessionAgentInputComposerPersistence['structuredInputPersistence'];
}>) {
    const mentions = useSessionComposerStructuredInputMentions(structuredInputPersistence);
    // The column owner (under the keyboard scaffold) decides the caps; the input reports what it holds to it.
    const column = useSessionComposerColumn();
    const caps = column?.caps;
    return <AgentInput {...props}
        maxPanelHeight={caps?.maxPanelHeight}
        sessionKeyboardHeight={caps?.keyboardHeight}
        inputMaxHeight={caps?.inputMaxHeight}
        inputExpansion={caps?.inputExpansion}
        onTextlessHeightChange={column?.reportTextlessHeight}
        onTextHeightChange={column?.reportTextHeight}
        structuredInputMentions={props.structuredInputMentions ?? mentions} />;
}
