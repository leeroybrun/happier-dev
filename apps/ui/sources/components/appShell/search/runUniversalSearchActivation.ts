import { subscribeCommittedAppShellPluginUiExecutionOriginCandidates } from '@/components/appShell/plugins/committedPluginUiProjection';
import type { PluginSearchActivationOutcome } from './pluginSearchProviderSections';
import type { SearchPreparationFailure } from './prepareUniversalSearchResult';

type SearchActivationFailure = Extract<PluginSearchActivationOutcome, { ok: false }>;

/**
 * The single surface-level activation order: commit happens in the option
 * callback, this helper validates that committed identity, then dismisses the
 * host before awaiting the exact owner action. Keeping it explicit makes
 * currentness, focus restoration and error custody order testable without
 * mounting either platform host.
 */
export async function runUniversalSearchActivation(input: Readonly<{
    /** Query, close and workspace changes cancel preparation before custody passes to the destination. */
    isCurrent?(): boolean;
    prepare?(): boolean | Promise<boolean | SearchPreparationFailure>;
    dismiss(): void;
    /** Null is a declined navigation, not a failed search. */
    activate(): Promise<boolean | null | SearchActivationFailure>;
    /** A committed result can still need its lazy client executable after Search closes. */
    machineClientPluginId?: string;
    /** Contributed commands borrow their current presentation across dismissal. */
    openWithDismissal?(dismiss: () => void): Promise<void>;
    presentFailure(failure?: SearchPreparationFailure | SearchActivationFailure): void;
}>): Promise<void> {
    if (input.isCurrent?.() === false) return;
    try {
        const prepared = input.prepare ? await input.prepare() : true;
        if (input.isCurrent?.() === false) return;
        if (prepared !== true) {
            input.presentFailure(prepared || undefined);
            return;
        }
    } catch {
        if (input.isCurrent?.() === false) return;
        input.presentFailure();
        return;
    }
    let outcome: boolean | null | SearchActivationFailure = false;
    try {
        if (input.openWithDismissal) {
            await input.openWithDismissal(input.dismiss);
            return;
        }
        const releaseOrigin = input.machineClientPluginId
            ? subscribeCommittedAppShellPluginUiExecutionOriginCandidates(input.machineClientPluginId, () => {})
            : undefined;
        try {
            input.dismiss();
            outcome = await input.activate();
        } finally {
            releaseOrigin?.();
        }
    } catch {
        outcome = false;
    }
    if (outcome === false) input.presentFailure();
    else if (outcome && typeof outcome === 'object') input.presentFailure(outcome);
}
