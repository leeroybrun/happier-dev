import type { LocalServiceLaunchTarget, LocalServiceLauncherState } from './launch';
import { hasUncertainLocalServiceNativeCustodyV1, isLocalServiceStateRunningV1, LOCAL_SERVICE_LAUNCH_LISTENERS_LOST_CODE_V1, LocalServiceEstablishmentFailureV1Schema, type LocalServiceEstablishmentFailureV1 } from '@happier-dev/protocol/local/services/launcher/v1';
import { buildQualifiedPluginContributionKey } from '@happier-dev/protocol/plugins/contribution-identity';
import { t } from '@/text';

export type LocalServiceOutputRecovery = Readonly<{
    kind: 'reviewOutput';
    label: string;
    lines: readonly string[];
}>;

export function formatLocalServiceDiagnostic(diagnostic: NonNullable<LocalServiceLaunchTarget['diagnostics']>[number]): string | undefined {
    if (diagnostic.code === LOCAL_SERVICE_LAUNCH_LISTENERS_LOST_CODE_V1) return t('localServices.row.listenersLostBody');
    return diagnostic.integration
        ? t('localServices.row.integrationUnavailable', { integration: buildQualifiedPluginContributionKey(diagnostic.integration) })
        : diagnostic.message?.trim();
}

/** The cause the supervisor recorded on the failed service, readable by everybody who sees it and after any reload. */
function readRecordedEstablishmentFailure(target: Pick<LocalServiceLaunchTarget, 'diagnostics'> | null): LocalServiceEstablishmentFailureV1 | null {
    for (const { code, establishmentFailure } of target?.diagnostics ?? []) {
        if (establishmentFailure) return establishmentFailure;
        const failure = LocalServiceEstablishmentFailureV1Schema.safeParse({ cause: code });
        if (failure.success) return failure.data;
    }
    return null;
}

/** The launcher feed owns sanitization and removes diagnostics on recovery. */
export function resolveLocalServiceOutput(
    target: Pick<LocalServiceLaunchTarget, 'diagnostics'> | null,
    establishmentFailure?: LocalServiceEstablishmentFailureV1,
): LocalServiceOutputRecovery | null {
    // A diagnostic can carry a whole stderr chunk; the output reads one printed line per line, each once.
    // A recorded cause is said in words by the failure itself, so bare codes add nothing beside it.
    const recorded = readRecordedEstablishmentFailure(target) !== null;
    const lines = [...new Set([
        ...(target?.diagnostics ?? []).map(diagnostic => formatLocalServiceDiagnostic(diagnostic) || (recorded ? '' : diagnostic.code)),
        ...(establishmentFailure?.lastStderrLine ? [establishmentFailure.lastStderrLine] : []),
    ].flatMap(text => text.split(/\r?\n/)).map(line => line.trimEnd()).filter(line => line.trim().length > 0))];
    return lines.length > 0 ? { kind: 'reviewOutput', label: t('localServices.row.reviewOutput'), lines } : null;
}

/**
 * One managed occurrence's own supervisor fault (`failed`, or running but `unhealthy`), never inferred from an
 * absent endpoint, a preview refusal or a sibling Service. The launcher feed attaches the sanitized
 * diagnostics to the occurrence that carries them, so they read here exactly as that occurrence reports them.
 */
export type LocalServiceOccurrenceFault = Readonly<{
    /** `listenersLost`: running, but launched through capture listeners an earlier daemon held, so captured calls may fail. */
    state: 'failed' | 'unhealthy' | 'listenersLost';
    serviceName: string;
    /** The lead diagnostic's machine code: a Details fact, never spoken. */
    diagnosticCode: string | null;
    recovery: LocalServiceOutputRecovery | null;
}>;

export function resolveLocalServiceOccurrenceFault(target: LocalServiceLaunchTarget | null | undefined): LocalServiceOccurrenceFault | null {
    if (!target || target.source !== 'managed_service' || target.state === 'stale'
        || hasUncertainLocalServiceNativeCustodyV1(target)) return null;
    if (target.serviceState !== 'failed' && target.serviceState !== 'unhealthy') {
        return isLocalServiceStateRunningV1(target.serviceState)
            && target.diagnostics?.some(diagnostic => diagnostic.code === LOCAL_SERVICE_LAUNCH_LISTENERS_LOST_CODE_V1)
            ? { state: 'listenersLost', serviceName: target.title, diagnosticCode: LOCAL_SERVICE_LAUNCH_LISTENERS_LOST_CODE_V1, recovery: null }
            : null;
    }
    return {
        state: target.serviceState,
        serviceName: target.title,
        diagnosticCode: target.diagnostics?.[0]?.code ?? null,
        recovery: resolveLocalServiceOutput(target),
    };
}

/** The first service in the checkout whose capture needs a restart: the project-wide Logs tab names it (and offers its Restart) instead of claiming "Capture on". */
export function resolveListenersLostService(state: Pick<LocalServiceLauncherState, 'targetsById'> | null | undefined):
    Readonly<{ fault: LocalServiceOccurrenceFault; target: LocalServiceLaunchTarget }> | null {
    for (const target of state?.targetsById.values() ?? []) {
        const fault = resolveLocalServiceOccurrenceFault(target);
        if (fault?.state === 'listenersLost') return { fault, target };
    }
    return null;
}

/** A current supervisor failure, never inferred from an absent endpoint or a preview refusal. */
export type LocalServiceStartFailure = Readonly<{
    reasonCode: 'plugin_managed_service_establishment_failed';
    serviceName: string;
    recovery: LocalServiceOutputRecovery | null;
    /** Present only when the supervisor recorded why. */
    establishmentFailure?: LocalServiceEstablishmentFailureV1;
}>;

export function resolveLocalServiceStartFailure(target: LocalServiceLaunchTarget): LocalServiceStartFailure | null {
    const fault = resolveLocalServiceOccurrenceFault(target);
    if (fault?.state !== 'failed') return null;
    const establishmentFailure = readRecordedEstablishmentFailure(target);
    return { reasonCode: 'plugin_managed_service_establishment_failed', serviceName: fault.serviceName, recovery: fault.recovery,
        ...(establishmentFailure ? { establishmentFailure } : {}) };
}
