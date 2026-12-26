import type { CapabilitiesDetectRequest, CapabilityDetectResult, CapabilityId } from '@/sync/api/capabilities/capabilitiesProtocol';
import { asIconName } from '@/components/ui/icons/asIconName';
import type { TranslationKey } from '@/text';
import { t } from '@/text';
import type { PluginProjectionV2 } from '@happier-dev/protocol/daemon/contributionRegistryProjection';
import {
    GH_DEP_ID,
    INSTALLABLES_CATALOG,
    INSTALLABLE_KEYS,
    type InstallableAutoUpdateMode,
    type InstallableDefaultPolicy,
    type InstallableKey,
    type InstallableProjectionEntry,
} from '@happier-dev/protocol/installables';

export type { InstallableAutoUpdateMode, InstallableDefaultPolicy };

import { isLatestVersionCheckDue } from '@/updates/latestVersionCheckFreshness';

export type InstallableDepDataLike = {
    installed: boolean;
    installedVersion: string | null;
    sourceKind: string;
    lastInstallLogPath: string | null;
    lastBackgroundUpdateCheckAtMs: number | null;
    runtimeState?: 'downloading' | 'ready' | 'unavailable';
    latestVersionCheck?:
        | { ok: true; latestVersion: string | null; label: string | null; checkedAt?: number }
        | { ok: false; errorMessage: string; checkedAt?: number };
};

export type InstallableRegistryEntry = Readonly<{
    key: string;
    kind: 'dep';
    experimental: boolean;
    enabledWhen: () => boolean;
    capabilityId: Extract<CapabilityId, `dep.${string}`>;
    title: string;
    subtitle: string | null;
    iconName: string;
    setupUrl: string | null;
    groupTitleKey: TranslationKey;
    supportsManagedOverrideInstall: boolean;
    defaultPolicy: InstallableDefaultPolicy;
    installLabels: { install: string; update: string; reinstall: string };
    installModal: {
        installTitle: string;
        updateTitle: string;
        reinstallTitle: string;
        description: string;
    };
    getStatus: (results: Partial<Record<CapabilityId, CapabilityDetectResult>> | null | undefined) => InstallableDepDataLike | null;
    getDetectResult: (results: Partial<Record<CapabilityId, CapabilityDetectResult>> | null | undefined) => CapabilityDetectResult | null;
    shouldPrefetchLatestVersion: (params: {
        requireExistingResult?: boolean;
        result?: CapabilityDetectResult | null;
        data?: InstallableDepDataLike | null;
    }) => boolean;
    buildLatestVersionDetectRequest: () => CapabilitiesDetectRequest;
}>;

export type InstallablesRegistryProjectionInput = Readonly<{
    pluginProjection?: Pick<PluginProjectionV2, 'familiesById'>;
    projectedInstallables?: readonly InstallableProjectionEntry[];
}>;

function getInstallableDetectResult(
    capabilityId: Extract<CapabilityId, `dep.${string}`>,
    results: Partial<Record<CapabilityId, CapabilityDetectResult>> | null | undefined,
): CapabilityDetectResult | null {
    const result = results?.[capabilityId];
    return result ? result : null;
}

function getInstallableDepData(
    capabilityId: Extract<CapabilityId, `dep.${string}`>,
    results: Partial<Record<CapabilityId, CapabilityDetectResult>> | null | undefined,
): InstallableDepDataLike | null {
    const result = getInstallableDetectResult(capabilityId, results);
    if (!result || result.ok !== true) return null;
    const data = result.data;
    return data && typeof data === 'object' ? data as InstallableDepDataLike : null;
}

function getLatestVersionCheckedAt(
    result: CapabilityDetectResult | null,
    latestVersionCheck: InstallableDepDataLike['latestVersionCheck'],
): number {
    const durableCheckedAt = latestVersionCheck && typeof latestVersionCheck.checkedAt === 'number'
        ? latestVersionCheck.checkedAt
        : 0;
    if (durableCheckedAt > 0) return durableCheckedAt;
    return result && typeof result.checkedAt === 'number' ? result.checkedAt : 0;
}

function shouldPrefetchInstallableLatestVersion(params: {
    result?: CapabilityDetectResult | null;
    data?: InstallableDepDataLike | null;
    requireExistingResult?: boolean;
}): boolean {
    const result = params.result ?? null;
    const data = params.data ?? null;
    const requireExistingResult = params.requireExistingResult === true;

    if (!result || result.ok !== true) {
        return requireExistingResult ? false : true;
    }

    if (!data || data.installed !== true) {
        return requireExistingResult ? false : true;
    }

    const latestVersionCheck = data.latestVersionCheck;
    const checkedAt = getLatestVersionCheckedAt(result, latestVersionCheck);
    if (!latestVersionCheck) return true;
    if (checkedAt <= 0) return true;

    return isLatestVersionCheckDue({ checkedAt, ok: latestVersionCheck.ok === true, now: Date.now() });
}

function buildLatestVersionDetectRequest(
    capabilityId: Extract<CapabilityId, `dep.${string}`>,
): CapabilitiesDetectRequest {
    return {
        requests: [{
            id: capabilityId,
            params: { includeLatestVersion: true, onlyIfInstalled: true },
        }],
    };
}

function buildGenericInstallableUi(
    projected: InstallableProjectionEntry,
): Omit<InstallableRegistryEntry, 'key' | 'kind' | 'experimental' | 'capabilityId' | 'defaultPolicy'> {
    const capabilityId = projected.capabilityId as Extract<CapabilityId, `dep.${string}`>;
    const isPinnedFirstPartyRuntime = projected.sourceKind === 'first_party_runtime';
    return {
        enabledWhen: () => true,
        title: projected.display.name,
        subtitle: null,
        // A declared token the app ships no glyph for would draw nothing; the row keeps the generic tool mark.
        iconName: asIconName(projected.ui?.iconName) ?? 'terminal',
        setupUrl: projected.ui?.setupUrl ?? null,
        groupTitleKey: 'machine.tools.installablesTitle',
        supportsManagedOverrideInstall: false,
        installLabels: {
            install: t('common.install'),
            update: t('common.update'),
            reinstall: t('machine.installables.reinstall'),
        },
        installModal: {
            installTitle: t('machine.installables.installTitle', { title: projected.display.name }),
            updateTitle: t('machine.installables.updateTitle', { title: projected.display.name }),
            reinstallTitle: t('machine.installables.reinstallTitle', { title: projected.display.name }),
            description: projected.description
                ?? t('machine.installables.installDescription', { title: projected.display.name }),
        },
        getStatus: (results) => getInstallableDepData(capabilityId, results),
        getDetectResult: (results) => getInstallableDetectResult(capabilityId, results),
        shouldPrefetchLatestVersion: isPinnedFirstPartyRuntime
            ? () => false
            : ({ requireExistingResult, result, data }) =>
                shouldPrefetchInstallableLatestVersion({
                    requireExistingResult,
                    result,
                    data: data ?? null,
                }),
        buildLatestVersionDetectRequest: isPinnedFirstPartyRuntime
            ? () => ({ requests: [{ id: capabilityId }] })
            : () => buildLatestVersionDetectRequest(capabilityId),
    };
}

function readInstallableProjectionInputs(
    params: InstallablesRegistryProjectionInput | undefined,
): readonly InstallableProjectionEntry[] {
    const projectedInstallables = params?.projectedInstallables ?? readPluginProjectionInstallables(params?.pluginProjection);
    if (projectedInstallables) {
        return projectedInstallables;
    }
    return INSTALLABLES_CATALOG.map((entry) => ({
        id: entry.key,
        key: entry.key,
        capabilityId: entry.capabilityId,
        sourceKind: entry.sourceKind,
        display: entry.display,
        description: entry.description,
        ...(entry.ui ? { ui: entry.ui } : {}),
        defaultPolicy: entry.defaultPolicy,
        experimental: entry.experimental,
    }));
}

function readRecord(value: unknown): Readonly<Record<string, unknown>> | null {
    return value && typeof value === 'object' && !Array.isArray(value)
        ? value as Readonly<Record<string, unknown>>
        : null;
}

function readString(value: unknown): string | null {
    return typeof value === 'string' && value.trim().length > 0 ? value : null;
}

/** The only projection section `getInstallablesRegistryEntries` reads. */
export const INSTALLABLES_PROJECTION_SECTIONS = ['familiesById.managedDependencies'] as const;

function readPluginProjectionInstallables(
    pluginProjection: Pick<PluginProjectionV2, 'familiesById'> | undefined,
): readonly InstallableProjectionEntry[] | null {
    const entries = pluginProjection?.familiesById.managedDependencies?.entriesById;
    if (!entries) return null;
    return Object.values(entries).flatMap((value) => {
        const entry = readRecord(value);
        if (!entry) return [];

        const id = readString(entry.id);
        const key = readString(entry.key);
        const capabilityId = readString(entry.capabilityId);
        const sourceKind = readString(entry.sourceKind);
        const display = readRecord(entry.display);
        const name = display ? readString(display.name) : null;
        const subtitle = display ? readString(display.subtitle) : null;
        const description = readString(entry.description);
        const ui = readRecord(entry.ui);
        const setupUrl = ui ? readString(ui.setupUrl) : null;
        const iconName = ui ? readString(ui.iconName) : null;
        const defaultPolicy = readRecord(entry.defaultPolicy);
        const autoInstallWhenNeeded = defaultPolicy?.autoInstallWhenNeeded;
        const autoUpdateMode = readString(defaultPolicy?.autoUpdateMode);
        if (!id || !key || !capabilityId || !sourceKind || !name || typeof autoInstallWhenNeeded !== 'boolean' || !autoUpdateMode) {
            return [];
        }

        return [{
            id,
            ...(readString(entry.pluginId) ? { pluginId: readString(entry.pluginId)! } : {}),
            key,
            capabilityId,
            sourceKind,
            display: {
                name,
                ...(subtitle ? { subtitle } : {}),
            },
            ...(description ? { description } : {}),
            ...(setupUrl || iconName ? {
                ui: {
                    ...(setupUrl ? { setupUrl } : {}),
                    ...(iconName ? { iconName } : {}),
                },
            } : {}),
            defaultPolicy: {
                autoInstallWhenNeeded,
                autoUpdateMode,
            },
            experimental: entry.experimental === true,
        }];
    });
}

function buildPinnedRuntimeUiEntry(params: {
    capabilityId: Extract<CapabilityId, `dep.${string}`>;
    titleKey: TranslationKey;
    descriptionKey: TranslationKey;
    iconName: string;
}): Omit<InstallableRegistryEntry, 'key' | 'kind' | 'experimental' | 'capabilityId' | 'defaultPolicy'> {
    const title = t(params.titleKey);
    return {
        enabledWhen: () => true,
        title,
        subtitle: null,
        iconName: params.iconName,
        setupUrl: null,
        groupTitleKey: params.titleKey,
        supportsManagedOverrideInstall: false,
        installLabels: {
            install: t('deps.installable.install'),
            update: t('deps.installable.update'),
            reinstall: t('deps.installable.reinstall'),
        },
        installModal: {
            installTitle: title,
            updateTitle: title,
            reinstallTitle: title,
            description: t(params.descriptionKey),
        },
        getStatus: (results) => getInstallableDepData(params.capabilityId, results),
        getDetectResult: (results) => getInstallableDetectResult(params.capabilityId, results),
        // Runtime archives follow the CLI version; detection only reads local install state.
        shouldPrefetchLatestVersion: () => false,
        buildLatestVersionDetectRequest: () => ({ requests: [{ id: params.capabilityId }] }),
    };
}

export function getInstallablesRegistryEntries(
    params?: InstallablesRegistryProjectionInput,
): readonly InstallableRegistryEntry[] {
    const uiByKey: Readonly<Record<InstallableKey, Omit<InstallableRegistryEntry, 'key' | 'kind' | 'experimental' | 'capabilityId' | 'defaultPolicy'>>> = {
        [INSTALLABLE_KEYS.LOCAL_EMBEDDINGS]: buildPinnedRuntimeUiEntry({
            capabilityId: 'dep.local-embeddings',
            titleKey: 'deps.installable.localEmbeddings.title',
            descriptionKey: 'deps.installable.localEmbeddings.description',
            iconName: 'cpu',
        }),
        [INSTALLABLE_KEYS.DIFFTASTIC]: buildPinnedRuntimeUiEntry({
            capabilityId: 'dep.difftastic',
            titleKey: 'deps.installable.difftastic.title',
            descriptionKey: 'deps.installable.difftastic.description',
            iconName: 'arrows-left-right',
        }),
        [INSTALLABLE_KEYS.RIPGREP]: buildPinnedRuntimeUiEntry({
            capabilityId: `dep.${INSTALLABLE_KEYS.RIPGREP}`,
            titleKey: 'deps.installable.ripgrep.title',
            descriptionKey: 'deps.installable.ripgrep.description',
            iconName: 'magnifying-glass',
        }),
        [INSTALLABLE_KEYS.ZELLIJ]: buildPinnedRuntimeUiEntry({
            capabilityId: `dep.${INSTALLABLE_KEYS.ZELLIJ}`,
            titleKey: 'deps.installable.zellij.title',
            descriptionKey: 'deps.installable.zellij.description',
            iconName: 'terminal',
        }),
        [INSTALLABLE_KEYS.CLIPROXYAPI_MANAGED]: buildPinnedRuntimeUiEntry({
            capabilityId: `dep.${INSTALLABLE_KEYS.CLIPROXYAPI_MANAGED}`,
            titleKey: 'deps.installable.cliproxyapiManaged.title',
            descriptionKey: 'deps.installable.cliproxyapiManaged.description',
            iconName: 'plug',
        }),
        [INSTALLABLE_KEYS.IROH_NATIVE]: buildPinnedRuntimeUiEntry({
            capabilityId: `dep.${INSTALLABLE_KEYS.IROH_NATIVE}`,
            titleKey: 'deps.installable.irohNative.title',
            descriptionKey: 'deps.installable.irohNative.description',
            iconName: 'plug',
        }),
        [INSTALLABLE_KEYS.GH]: {
            enabledWhen: () => true,
            title: t('deps.installable.gh.title'),
            subtitle: null,
            iconName: 'github-logo',
            setupUrl: null,
            groupTitleKey: 'newSession.ghCliBanner.title',
            supportsManagedOverrideInstall: true,
            installLabels: {
                install: t('newSession.ghCliBanner.install'),
                update: t('newSession.ghCliBanner.update'),
                reinstall: t('newSession.ghCliBanner.reinstall'),
            },
            installModal: {
                installTitle: t('newSession.ghCliInstallModal.installTitle'),
                updateTitle: t('newSession.ghCliInstallModal.updateTitle'),
                reinstallTitle: t('newSession.ghCliInstallModal.reinstallTitle'),
                description: t('newSession.ghCliInstallModal.description'),
            },
            getStatus: (results) => getInstallableDepData(GH_DEP_ID, results),
            getDetectResult: (results) => getInstallableDetectResult(GH_DEP_ID, results),
            shouldPrefetchLatestVersion: ({ requireExistingResult, result, data }) =>
                shouldPrefetchInstallableLatestVersion({
                    requireExistingResult,
                    result,
                    data: data ?? null,
                }),
            buildLatestVersionDetectRequest: () => buildLatestVersionDetectRequest(GH_DEP_ID),
        },
    };

    const entries: InstallableRegistryEntry[] = [];
    for (const projected of readInstallableProjectionInputs(params)) {
        const ui = uiByKey[projected.key as InstallableKey] ?? buildGenericInstallableUi(projected);
        if (!ui) continue;
        entries.push({
            key: projected.key,
            kind: 'dep',
            experimental: projected.experimental,
            capabilityId: projected.capabilityId as Extract<CapabilityId, `dep.${string}`>,
            defaultPolicy: projected.defaultPolicy as InstallableDefaultPolicy,
            ...ui,
            subtitle: projected.display.subtitle ?? projected.description ?? null,
        });
    }

    return entries;
}
