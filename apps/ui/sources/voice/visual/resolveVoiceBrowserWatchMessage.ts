import type { VoiceVisualWatchState } from '@happier-dev/protocol/voice/voiceVisualFeatureContract';

import { resolveActionExecutionFailureMessage } from '@/sync/ops/actions/resolveActionExecutionFailureMessage';
import { t } from '@/text';

export function resolveVoiceBrowserWatchMessage(state: VoiceVisualWatchState | null): string {
    if (state?.status === 'matched') return t('voicePresence.browser.matched');
    if (state?.status === 'changed' && 'text' in state) {
        return t('voicePresence.browser.textChanged', { text: state.text || t('voicePresence.browserWork.empty') });
    }
    if (state?.status === 'unavailable') {
        const fallback = t('voicePresence.browser.watchUnavailable');
        return resolveActionExecutionFailureMessage(state.cause ?? { ok: false, errorCode: state.code }, fallback) ?? fallback;
    }
    return '';
}
