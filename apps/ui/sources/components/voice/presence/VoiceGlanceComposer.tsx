import * as React from 'react';
import { View } from 'react-native';

import { AgentInput } from '@/components/sessions/agentInput';
import type { AgentInputSendOptions } from '@/components/sessions/agentInput/agentInputSendOptions';
import { RowStatusLine } from '@/components/ui/status/RowStatusLine';
import type { VoiceAttemptControlProjection } from '@/components/voice/attempt/useVoiceAttemptControl';
import { useEventCallback } from '@/hooks/ui/useEventCallback';
import { captureActiveServerAccountScopeLifetime } from '@/sync/domains/scope/activeServerAccountScope';
import { t } from '@/text';
import { fireAndForget } from '@/utils/system/fireAndForget';
import { submitVoiceComposerText } from '@/voice/binding/submitVoiceComposerText';
import { getVoiceSessionPresentedBinding } from '@/voice/session/voiceSessionStore';

const NO_SUGGESTION_KINDS = [] as const;
const noSuggestions = async () => [];

/**
 * Typing to Voice from its card: the one composer (`AgentInput`) over the running conversation's own
 * typed turn. At rest the same Send first starts Voice with its microphone closed. The words stay in
 * the field until the conversation accepted them.
 */
export const VoiceGlanceComposer = React.memo(function VoiceGlanceComposer(props: Readonly<{
    voice: Pick<VoiceAttemptControlProjection, 'live' | 'canStart' | 'canStop' | 'onStartMuted'>;
    /** The call is open; while it still connects the field keeps its words and Send waits. */
    connected: boolean;
    testID: string;
}>): React.ReactElement | null {
    const { voice } = props;
    const [text, setText] = React.useState('');
    const [sending, setSending] = React.useState(false);
    const [refusal, setRefusal] = React.useState<string | null>(null);
    const sendingRef = React.useRef(false);

    const submit = useEventCallback(async (words: string): Promise<boolean> => {
        const account = captureActiveServerAccountScopeLifetime();
        if (!account || (!props.connected && !await voice.onStartMuted?.())) return false;
        const conversation = getVoiceSessionPresentedBinding()?.conversationSessionAddress;
        if (!conversation || !account.isCurrent()) return false;
        const result = await submitVoiceComposerText({ conversationSessionId: conversation.sessionId, text: words,
            accountScope: account.scope, isCurrent: () => account.isCurrent() });
        if (result.status === 'accepted') return true;
        if (result.message) setRefusal(result.message);
        return false;
    });
    const send = React.useCallback((options?: AgentInputSendOptions) => {
        const words = (options?.inputTextOverride ?? text).trim();
        if (!words || sendingRef.current) return;
        sendingRef.current = true;
        setSending(true);
        setRefusal(null);
        fireAndForget(submit(words).then((accepted) => {
            // Words typed while the turn was on its way stay.
            if (accepted) setText(current => current.trim() === words ? '' : current);
        }).finally(() => {
            sendingRef.current = false;
            setSending(false);
        }), { tag: 'VoiceGlanceComposer.send' });
    }, [submit, text]);
    const changeText = React.useCallback((next: string) => {
        setRefusal(null);
        setText(next);
    }, []);

    if (!voice.canStop && !voice.canStart && !sending && !text) return null;
    return (
        <View testID={props.testID}>
            <AgentInput
                value={text}
                placeholder={t('voicePresence.typeToVoice')}
                inputAccessibilityLabel={t('voicePresence.typeToVoice')}
                submitAccessibilityLabel={t('common.send')}
                onChangeText={changeText}
                onSend={send}
                isSending={sending}
                isSendDisabled={!props.connected && !voice.canStart}
                autocompleteKinds={NO_SUGGESTION_KINDS}
                autocompleteSuggestions={noSuggestions}
                // Inside the card: on its content edges, with its rhythm around it and no floating coat of its own.
                panelPresentation="document"
                contentPaddingHorizontal={0}
                maxWidthCap={null}
                voiceAffordance="none"
                engineControls="none"
                messageHistory="none"
            />
            {refusal && <View accessibilityLiveRegion="polite">
                <RowStatusLine testID={`${props.testID}-refusal`} tone="bad" text={refusal} />
            </View>}
        </View>
    );
});
