import * as React from 'react';

import { useFeatureEnabled } from '@/hooks/server/useFeatureEnabled';
import { useKeyboardShortcutHandlers } from '@/keyboard/KeyboardShortcutProvider';
import { resolveDesktopWindowContext } from '@/desktop/window/isDesktopAuxiliaryWindowContext';
import { getDesktopHostWindowLabel, isDesktopHost } from '@/utils/platform/desktopHost';
import { DESKTOP_VOICE_HOLD, DESKTOP_VOICE_TOGGLE, emitDesktopWindowActionResult, executeDesktopWindowActionWithResult, listenDesktopWindowAction } from '@/utils/platform/desktopWindowActionBridge';
import { fireAndForget } from '@/utils/system/fireAndForget';
import type { VoiceHeldInput } from '@/voice/runtime/controller/VoiceConversationController';
import { useVoiceSessionSnapshot } from '@/voice/session/voiceSession';
import {
    useVoiceAttemptControl,
    VOICE_ATTEMPT_IDLE_TARGET_DEFAULT,
} from './useVoiceAttemptControl';

/** One app-level registration; composers never register or retarget the active command. */
export const VoiceKeyboardRuntime = React.memo(function VoiceKeyboardRuntime() {
    return resolveDesktopWindowContext().role === 'primary' ? <PrimaryVoiceKeyboardRuntime /> : <SecondaryVoiceKeyboardRuntime />;
});

function PrimaryVoiceKeyboardRuntime() {
    const enabled = useFeatureEnabled('voice');
    const snap = useVoiceSessionSnapshot();
    // An admitted attempt keeps its End command after the feature preference changes.
    if (!enabled && snap.status === 'disconnected') return null;
    return <PrimaryVoiceKeyboardControls enabled={enabled} />;
}

function PrimaryVoiceKeyboardControls({ enabled }: Readonly<{ enabled: boolean }>) {
    const control = useVoiceAttemptControl(VOICE_ATTEMPT_IDLE_TARGET_DEFAULT);
    const current = React.useRef({ enabled, control });
    current.current = { enabled, control };
    React.useEffect(() => {
        if (!isDesktopHost()) return;
        let disposed = false;
        let stop: (() => void) | undefined;
        let held: VoiceHeldInput | null = null;
        const finishHold = (phase: 'release' | 'cancel') => {
            const gesture = held;
            held = null;
            if (gesture) fireAndForget(gesture[phase](), { tag: 'VoiceKeyboardRuntime.hold' });
        };
        fireAndForget(listenDesktopWindowAction(request => {
            if (disposed) return;
            const { enabled: available, control: latest } = current.current;
            if (!request.requestId && request.windowLabel === 'main') {
                if (request.actionIdentifier === DESKTOP_VOICE_HOLD) {
                    const phase = request.data?.phase;
                    if (phase === 'press' && !held && (available || latest.canStop)) held = latest.beginHoldToTalk();
                    else if (phase === 'release' || phase === 'cancel') finishHold(phase);
                } else if (request.actionIdentifier === DESKTOP_VOICE_TOGGLE && (available || latest.canStop)) {
                    fireAndForget(Promise.resolve(latest.onToggle()), { tag: 'VoiceKeyboardRuntime.toggle' });
                }
                return;
            }
            if (request.actionIdentifier !== DESKTOP_VOICE_TOGGLE || !request.requestId) return;
            const requestId = request.requestId;
            fireAndForget((async () => {
                const ok = (available || latest.canStop) && await latest.onToggle();
                await emitDesktopWindowActionResult({ windowLabel: request.windowLabel, requestId,
                    phase: 'settled', ok: ok === true, ...(ok ? {} : { errorCode: 'target_unavailable', error: 'target_unavailable' }) });
            })(), { tag: 'VoiceKeyboardRuntime.toggle' });
        }).then(release => { if (disposed) release(); else stop = release; }), { tag: 'VoiceKeyboardRuntime.listen' });
        return () => { disposed = true; stop?.(); finishHold('cancel'); };
    }, []);
    // A gate changing during an admitted attempt must not remove the way to End it.
    useKeyboardShortcutHandlers(enabled || control.canStop ? { 'voice.toggle': control.onToggle } : {});
    return null;
}

function SecondaryVoiceKeyboardRuntime() {
    const enabled = useFeatureEnabled('voice');
    const lifetime = React.useMemo(() => new AbortController(), []);
    React.useEffect(() => () => lifetime.abort(), [lifetime]);
    const toggle = React.useCallback(() => {
        const label = getDesktopHostWindowLabel();
        if (!label?.startsWith('destination_')) return;
        fireAndForget(executeDesktopWindowActionWithResult({ windowLabel: label as `destination_${string}`,
            actionIdentifier: DESKTOP_VOICE_TOGGLE, data: {} }, { signal: lifetime.signal }), { tag: 'VoiceKeyboardRuntime.forward' });
    }, [lifetime]);
    useKeyboardShortcutHandlers(enabled ? { 'voice.toggle': toggle } : {});
    return null;
}
