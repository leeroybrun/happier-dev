import type { JsonValue } from '@happier-dev/plugin-sdk';
import type {
    AgentCliSessionCommandBuildOptionsResultV1,
    AgentCliSessionCommandDeclarationV1,
    AgentCliSessionCommandOptionsV1,
    AgentCliSessionCommandPluginSettingsV1,
} from '@happier-dev/plugin-sdk/agents/runtime';
import { StrictJsonValueSchema } from '@happier-dev/protocol/json/strictJsonValue';
import type { CatalogAgentId } from '@/agent/catalog/types';

import type { ResolvedCatalogEntry } from './types';

type CatalogCliCommandHandler = Awaited<ReturnType<NonNullable<ResolvedCatalogEntry['getCliCommandHandler']>>>;
type SessionRuntimePreferencesInput = Parameters<
    NonNullable<ResolvedCatalogEntry['resolveSessionRuntimePreferences']>
>[0];
type RunBackendSessionCliCommand = typeof import('@/cli/runBackendSessionCliCommand')['runBackendSessionCliCommand'];
type ResolveSessionCommandResumeDelegation =
    typeof import('@/cli/sessionCommandResumeDelegation')['resolveSessionCommandResumeDelegation'];
type HandleResumeCommand = typeof import('@/cli/commands/resume')['handleResumeCommand'];
type CliSessionCommandHandlerDeps = Readonly<{
    runBackendSessionCliCommand?: RunBackendSessionCliCommand;
    resolveSessionCommandResumeDelegation?: ResolveSessionCommandResumeDelegation;
    handleResumeCommand?: HandleResumeCommand;
}>;

function isRecord(value: unknown): value is Record<string, unknown> {
    return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

function readString(value: unknown): string | null {
    return typeof value === 'string' && value.trim().length > 0 ? value.trim() : null;
}

type ResolvedAgentCliSessionCommandDeclaration = Readonly<{
    sessionRuntimeId: string;
    deprecatedAliasAgentId?: string;
    accountSettingsAgentId: string;
    implicitResumeDelegation?: Readonly<{ resumeFlags: readonly string[] }>;
    directoryFlags?: readonly string[];
    forwardModelFlag?: boolean;
    forwardResumeFlag?: boolean;
    yoloAgentArgs?: readonly string[];
    versionFlags?: readonly string[];
    infoCommandPrefixes?: readonly (readonly string[])[];
    buildSessionOptions?: AgentCliSessionCommandDeclarationV1['buildSessionOptions'];
}>;

function resolveAgentCliSessionCommandDeclaration(
    declaration: AgentCliSessionCommandDeclarationV1 | undefined,
    agentId: CatalogAgentId,
): ResolvedAgentCliSessionCommandDeclaration {
    return Object.freeze({
        sessionRuntimeId: declaration?.sessionRuntimeId ?? agentId,
        ...(declaration?.deprecatedAliasAgentId
            ? { deprecatedAliasAgentId: declaration.deprecatedAliasAgentId }
            : {}),
        accountSettingsAgentId: declaration?.accountSettingsAgentId ?? agentId,
        ...(declaration?.implicitResumeDelegation
            ? { implicitResumeDelegation: declaration.implicitResumeDelegation }
            : {}),
        ...(declaration?.directoryFlags ? { directoryFlags: declaration.directoryFlags } : {}),
        ...(declaration?.forwardModelFlag !== undefined
            ? { forwardModelFlag: declaration.forwardModelFlag }
            : {}),
        ...(declaration?.forwardResumeFlag !== undefined
            ? { forwardResumeFlag: declaration.forwardResumeFlag }
            : {}),
        ...(declaration?.yoloAgentArgs ? { yoloAgentArgs: declaration.yoloAgentArgs } : {}),
        ...(declaration?.versionFlags ? { versionFlags: declaration.versionFlags } : {}),
        ...(declaration?.infoCommandPrefixes
            ? { infoCommandPrefixes: declaration.infoCommandPrefixes }
            : {}),
        ...(declaration?.buildSessionOptions
            ? { buildSessionOptions: declaration.buildSessionOptions }
            : {}),
    });
}

export function normalizeAgentCliSessionCommandOptions(
    value: AgentCliSessionCommandBuildOptionsResultV1,
): AgentCliSessionCommandOptionsV1 {
    if (!isRecord(value)) {
        throw new Error('Agent CLI session command returned an invalid result.');
    }
    if (value.ok === false) {
        const errorMessage = readString(value.errorMessage) ?? 'Agent CLI session command rejected the request.';
        throw new Error(errorMessage);
    }
    if (value.ok !== true || !isRecord(value.options)) {
        throw new Error('Agent CLI session command returned an invalid result.');
    }
    const options: Record<string, JsonValue> = {};
    for (const [key, option] of Object.entries(value.options)) {
        if (option === undefined) continue;
        if (!StrictJsonValueSchema.safeParse(option).success) {
            throw new Error(`Agent CLI session command returned a non-JSON Session option '${key}'.`);
        }
        options[key] = option;
    }
    return options;
}

/**
 * Projects a focused Agent command declaration through the one host-owned
 * parser and dispatcher. Omission intentionally creates the generic command
 * handler, not a second fallback path.
 */
export function projectAgentCliSessionCommandCatalogEntry(params: Readonly<{
    agentId: CatalogAgentId;
    cliSubcommand?: string;
    cliSessionCommand?: AgentCliSessionCommandDeclarationV1;
    /** The manifest's own list; the terminal has no Agent runtime to ask. */
    sessionFlags?: readonly string[];
    isCurrent?: () => boolean;
    /** Exact Agent Settings projection supplied by the runtime owner. */
    resolvePluginSettings?: () => Promise<AgentCliSessionCommandPluginSettingsV1 | null>;
}>): Pick<ResolvedCatalogEntry, 'getCliCommandHandler' | 'resolveSessionRuntimePreferences'> {
    const cliSessionCommand = resolveAgentCliSessionCommandDeclaration(
        params.cliSessionCommand,
        params.agentId,
    );
    const isCurrent = params.isCurrent ?? (() => true);
    const resolveSessionRuntimePreferences: NonNullable<ResolvedCatalogEntry['resolveSessionRuntimePreferences']> | null = cliSessionCommand.buildSessionOptions
        ? async (input: SessionRuntimePreferencesInput) => {
            if (!isCurrent()) return {};
            if (!params.resolvePluginSettings) {
                const result = normalizeAgentCliSessionCommandOptions(
                    await cliSessionCommand.buildSessionOptions!({
                        ...input,
                        pluginSettings: Object.freeze({}),
                    }),
                );
                return isCurrent() ? result : {};
            }
            const result = normalizeAgentCliSessionCommandOptions(
                await cliSessionCommand.buildSessionOptions!({
                    ...input,
                    pluginSettings: await params.resolvePluginSettings() ?? Object.freeze({}),
                }),
            );
            return isCurrent() ? result : {};
        }
        : null;
    return Object.freeze({
        getCliCommandHandler: createCliSessionCommandHandler(
            cliSessionCommand,
            {
                cliSubcommand: params.cliSubcommand ?? params.agentId,
                runtimeAuthorityAgentId: params.agentId,
            },
            resolveSessionRuntimePreferences,
            {},
            isCurrent,
            params.sessionFlags,
        ),
        ...(resolveSessionRuntimePreferences ? { resolveSessionRuntimePreferences } : {}),
    });
}

export function createCliSessionCommandHandler(
    cliSessionCommand: ResolvedAgentCliSessionCommandDeclaration,
    identity: Readonly<{
        cliSubcommand: string;
        runtimeAuthorityAgentId: string;
    }>,
    resolveSessionRuntimePreferences: NonNullable<ResolvedCatalogEntry['resolveSessionRuntimePreferences']> | null,
    deps: CliSessionCommandHandlerDeps = {},
    isCurrent: () => boolean = () => true,
    sessionFlags?: readonly string[],
) {
    return async () => {
        if (!isCurrent()) return async () => undefined;
        const runBackendSessionCliCommand = deps.runBackendSessionCliCommand
            ?? (await import('@/cli/runBackendSessionCliCommand')).runBackendSessionCliCommand;
        if (!isCurrent()) return async () => undefined;
        return async (context: Parameters<CatalogCliCommandHandler>[0]) => {
            if (!isCurrent()) return;
            if (cliSessionCommand.implicitResumeDelegation) {
                const resolveSessionCommandResumeDelegation = deps.resolveSessionCommandResumeDelegation
                    ?? (await import('@/cli/sessionCommandResumeDelegation')).resolveSessionCommandResumeDelegation;
                const decision = await resolveSessionCommandResumeDelegation({
                    args: context.args,
                    explicitProviderSubcommand:
                        context.args[0] === identity.cliSubcommand,
                    resumeFlags: cliSessionCommand.implicitResumeDelegation.resumeFlags,
                });
                if (!isCurrent()) return;
                if (decision.kind === 'delegate') {
                    const handleResumeCommand = deps.handleResumeCommand
                        ?? (await import('@/cli/commands/resume')).handleResumeCommand;
                    await handleResumeCommand([decision.sessionId], {
                        terminalRuntime: context.terminalRuntime,
                        rawArgv: context.rawArgv,
                    });
                    if (!isCurrent()) return;
                    return;
                }
            }

            if (!isCurrent()) return;
            await runBackendSessionCliCommand({
                context,
                resolveSessionRuntimePreferences,
                ...(sessionFlags ? { agentSessionFlags: sessionFlags } : {}),
                backendIdForSessionRuntime: cliSessionCommand.sessionRuntimeId,
                runtimeAuthorityAgentId: identity.runtimeAuthorityAgentId,
                isExplicitCliSubcommand: context.args[0] === identity.cliSubcommand,
                ...(cliSessionCommand.deprecatedAliasAgentId
                    ? {
                        agentIdForDeprecatedAliases: cliSessionCommand.deprecatedAliasAgentId as Parameters<typeof runBackendSessionCliCommand>[0]['agentIdForDeprecatedAliases'],
                    }
                    : {}),
                ...(cliSessionCommand.accountSettingsAgentId
                    ? {
                        agentIdForAccountSettings: cliSessionCommand.accountSettingsAgentId as Parameters<typeof runBackendSessionCliCommand>[0]['agentIdForAccountSettings'],
                    }
                    : {}),
                ...(cliSessionCommand.directoryFlags ? { directoryFlags: cliSessionCommand.directoryFlags } : {}),
                ...(cliSessionCommand.forwardModelFlag !== undefined
                    ? { forwardModelFlag: cliSessionCommand.forwardModelFlag }
                    : {}),
                ...(cliSessionCommand.forwardResumeFlag !== undefined
                    ? { forwardResumeFlag: cliSessionCommand.forwardResumeFlag }
                    : {}),
                ...(cliSessionCommand.yoloAgentArgs ? { yoloProviderArgs: cliSessionCommand.yoloAgentArgs } : {}),
                ...(cliSessionCommand.versionFlags ? { versionFlags: cliSessionCommand.versionFlags } : {}),
                ...(cliSessionCommand.infoCommandPrefixes
                    ? { providerInfoCommandPrefixes: cliSessionCommand.infoCommandPrefixes }
                    : {}),
            });
            if (!isCurrent()) return;
        };
    };
}
