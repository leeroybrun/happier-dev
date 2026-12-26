import type { SessionEnvOverlayV1 } from '@happier-dev/protocol';
import { readProviderNamesOfPickedLaunch } from '@/agent/runtime/launchEnvironment';
import type { ResolvedAgentContribution } from '@/plugins/projection/registry/types';
import type { ProviderBindingLaunchHandoffV1 } from '@/plugins/runtime/providerBindings/handoff';
import type { PluginSessionBindingInput } from '@/plugins/runtime/runtimeCore/plugin/sessionLaunch';
import { projectProviderLaunchEnvironment } from '@/providers/lifecycle/projectLaunchEnvironment';
import { normalizeUnsetEnvKeys, stripUnsetEnvironmentVariables } from '@/utils/processEnv/buildScopedProcessEnv';

export function projectNativeProviderReplacementEnvironment(
    bootstrap: PluginSessionBindingInput['bootstrap'],
    previousBinding: ProviderBindingLaunchHandoffV1 | undefined,
    agent: ResolvedAgentContribution,
    overlay: SessionEnvOverlayV1,
    /** Names the person's own process still holds: the next open decides on them anew. */
    ownNames: readonly string[] = [],
): PluginSessionBindingInput['bootstrap'] {
    const previousKeys = previousBinding?.selection ? readProviderNamesOfPickedLaunch([agent], {})
        : previousBinding?.sessionBindingMetadata?.runtimeBindingBasis?.agentSupport.authIsolation.ownedEnvKeys ?? [];
    const previousHome = previousBinding?.materialization.kind === 'configFile' ? previousBinding.materialization.nativeHome : undefined;
    // The previous Provider's own home goes with it. The conversation is in the ordinary one.
    const next = projectProviderLaunchEnvironment([
        ...(previousHome ? [{ name: previousHome.environmentKey, value: previousHome.ordinaryRoot, source: 'provider' as const }] : []), ...overlay]);
    const newKeys = Object.keys(next.environment);
    const assigned = new Set(newKeys.map(name => name.toUpperCase()));
    const own = new Set(ownNames.map(name => name.toUpperCase()));
    return {
        ...bootstrap,
        environmentVariables: {
            ...stripUnsetEnvironmentVariables(bootstrap.environmentVariables ?? {}, [...previousKeys, ...next.unsetEnvKeys, ...newKeys]),
            ...next.environment,
        },
        unsetEnvironmentVariables: normalizeUnsetEnvKeys([
            ...[...(bootstrap.unsetEnvironmentVariables ?? []), ...previousKeys].filter(name => !own.has(name.toUpperCase())),
            ...next.unsetEnvKeys,
        ].filter(name => !assigned.has(name.toUpperCase()))),
    };
}
