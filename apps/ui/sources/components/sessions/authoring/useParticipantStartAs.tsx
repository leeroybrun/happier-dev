import * as React from 'react';
import { useUnistyles } from 'react-native-unistyles';
import type { AuthoredAgentParticipantSelectionV1, AuthoredExecutableParticipantSelectionV1 } from '@happier-dev/protocol/discussions/executableParticipants';
import { BackendTargetKeyV2Schema, buildBackendTargetKeyV2 } from '@happier-dev/protocol/backends/targets/backendTargetRefV2';
import { getProfileDefaultBackendTarget } from '@happier-dev/protocol/profiles/profileCompatibility';
import { isLaunchProfileV2 } from '@happier-dev/protocol/profiles/read';
import { DEFAULT_SESSION_PRESET_ID } from '@happier-dev/protocol/profiles/visibilityV1';
import { roleEngineModelFieldsV1, type RoleEngineV1 } from '@happier-dev/protocol/prompts/roles/roleArtifactV1';

import { resolveBackendTargetKeyV2 } from '@/agents/backendCatalog/backendTargetKeyV2';
import { resolvePreferredBackendTarget } from '@/agents/backendCatalog/resolvePreferredBackendTarget';
import { useRoleEngineCatalog, useRoleEnginePresentation } from '@/components/roles/catalog/useRoleEnginePresentation';
import { readSetupEngine, writeSetupConfiguration } from '@/components/sessions/authoring/customAgent/setupAuthoringSelection';
import { StartAsDetailsBody } from '@/components/sessions/new/startAs/StartAsDetails';
import { startAsChoiceKey, type StartAsRow, type StartAsSource } from '@/components/sessions/new/startAs/startAsPickerTypes';
import { useStartAsPresetSource } from '@/components/sessions/new/startAs/useStartAsPresetSource';
import { useStartAsRoleSource } from '@/components/sessions/new/startAs/useStartAsRoleSource';
import { useStartAsRowOption } from '@/components/sessions/new/startAs/useStartAsRowOption';
import { Icon, ICON_SIZE } from '@/components/ui/icons/Icon';
import type { SelectionListSectionDescriptor } from '@/components/ui/selectionList';
import { useProviderDefaultModelSelections } from '@/providers/hooks/useProviderSettings';
import { projectAiLaunchProfileForLegacyUi } from '@/sync/domains/profiles/aiLaunchProfileCollection';
import { readProfileEnabledById } from '@/sync/domains/profiles/profileEnablement';
import type { ServerAccountScope, ServerAccountScopeLifetime } from '@/sync/domains/scope/serverAccountScope';
import { readRememberedEngineSelectionForTargetKey } from '@/sync/domains/session/authoring/rememberedEngineSelections';
import { useScopedAccountSettingsValues } from '@/sync/store/settingsReadHooks';
import { useAuthoringMemoryField, useMachineListForServer } from '@/sync/domains/state/storage';
import { useLastUsedBackendSelectionForScope } from '@/sync/domains/state/newSessionTargetUiState';
import { useHomeAiLaunchProfiles } from '@/sync/store/useAiLaunchProfiles';
import { t } from '@/text';
import { getMachineDisplayName } from '@/utils/sessions/machineDisplayNames';

import { resolveSessionModelSelectionForAgentTarget } from './sessionModelSelectionValue';

const PROFILE_PREFERENCES = ['favoriteProfiles', 'profileEnabledById', 'rememberLastEngineSelectionsV1'] as const;
const NO_FAVORITES: string[] = [];
type Choice = AuthoredAgentParticipantSelectionV1['choice'];
type PresetEngineFallback = NonNullable<AuthoredAgentParticipantSelectionV1['presetEngineFallback']>;
type Placement = AuthoredAgentParticipantSelectionV1['placement'];

export function participantStartAsKey(choice: Choice): string {
    return startAsChoiceKey({ kind: choice.kind, id: choice.kind === 'preset' ? choice.presetId : choice.roleId });
}

/**
 * What a start brings when its setup leaves the Agent or its model open, as `prepareSessionSpawnNewInput` fills it: the
 * Agent used last, with the Account's own default model for it, else the model used last with it.
 */
function useStartedEngine(scope: ServerAccountScope, active: boolean, remembers: boolean) {
    const { serverId } = scope;
    const { entries, ready } = useRoleEngineCatalog(serverId);
    const lastUsed = useLastUsedBackendSelectionForScope(active ? scope : null);
    const defaultModels = useProviderDefaultModelSelections(active ? scope : null);
    const selectionsByScope = useAuthoringMemoryField('currentRememberedEngineSelectionsByScopeV1');
    const preferred = React.useMemo(() => ready && entries.length > 0 ? resolveBackendTargetKeyV2(resolvePreferredBackendTarget({
        ...lastUsed, availableBackendTargets: entries.map(entry => entry.backendTarget) })) : undefined, [entries, lastUsed, ready]);
    return React.useCallback((setup?: Parameters<typeof readSetupEngine>[0]): {
        engine: RoleEngineV1;
        fallback: PresetEngineFallback;
    } | null => {
        const presetTarget = setup && getProfileDefaultBackendTarget(setup);
        const candidate = presetTarget ? buildBackendTargetKeyV2(presetTarget) : preferred;
        const parsed = BackendTargetKeyV2Schema.safeParse(candidate);
        if (!parsed.success) return null;
        const targetKey = parsed.data;
        const engine = setup && readSetupEngine({ ...setup, preferredAgentTargetKey: targetKey });
        const remembered = readRememberedEngineSelectionForTargetKey({ enabled: remembers, selectionsByScope, serverId, targetKey });
        const modelSelection = engine?.modelId || setup?.preferredModelSelection === null
            ? undefined
            : resolveSessionModelSelectionForAgentTarget(defaultModels[targetKey] ?? remembered?.modelSelection, targetKey) ?? undefined;
        const configuration = remembered && !setup?.configuration ? writeSetupConfiguration(undefined, {
            acpSessionModeId: remembered.acpSessionModeId,
            sessionConfigOptionOverrides: remembered.sessionConfigOptionOverrides,
        }, remembered.updatedAt) : undefined;
        return {
            engine: { ...engine, agentTargetKey: targetKey, ...roleEngineModelFieldsV1(modelSelection?.ref) },
            fallback: {
                agentTargetKey: targetKey,
                ...(modelSelection ? { modelSelection } : {}),
                ...(configuration ? { configuration: { mode: configuration.mode, options: configuration.options } } : {}),
            },
        };
    }, [defaultModels, preferred, remembers, selectionsByScope, serverId]);
}

/** Demand this inventory once for an open participant picker, even when it edits several steps. */
export function useParticipantStartAsSources(accountLifetime: ServerAccountScopeLifetime, machineId: string | null, active = true) {
    const { scope } = accountLifetime;
    const savedProfiles = useHomeAiLaunchProfiles(active ? scope : null);
    const profiles = React.useMemo(() => savedProfiles
        .filter(profile => !('startsAs' in profile && profile.startsAs?.kind === 'crew'))
        .map(projectAiLaunchProfileForLegacyUi), [savedProfiles]);
    const { settings } = useScopedAccountSettingsValues(active ? scope : null, PROFILE_PREFERENCES);
    const enabled = React.useMemo(() => readProfileEnabledById(settings?.profileEnabledById), [settings?.profileEnabledById]);
    const { source: presets } = useStartAsPresetSource({ profiles, favoriteProfileIds: settings?.favoriteProfiles ?? NO_FAVORITES,
        profileEnabledById: enabled, defaultPresetId: DEFAULT_SESSION_PRESET_ID, machineId, serverId: scope.serverId });
    const roles = useStartAsRoleSource(scope.serverId, { runsAs: 'session', accountLifetime, active });
    const presentEngine = useRoleEnginePresentation(scope.serverId, { namesDefault: false });
    const machines = useMachineListForServer(scope.serverId, active);
    const startedEngine = useStartedEngine(scope, active, Boolean(settings && settings.rememberLastEngineSelectionsV1 !== false));
    // Who a Preset's start brings, and on which computer; null while either name is unknown, so the row keeps its own summary.
    const presetStart = React.useCallback((presetId: string, startMachineId: string) => {
        const saved = savedProfiles.find(profile => profile.id === presetId);
        const start = startedEngine(saved && isLaunchProfileV2(saved) ? saved : undefined);
        const agent = start ? presentEngine(start.engine).label : null;
        const machine = machines?.find(entry => entry.id === startMachineId);
        return start && agent && machine ? {
            label: t('workflows.start.participantModel', { agent, machine: getMachineDisplayName(machine) }),
            fallback: start.fallback,
        } : null;
    }, [machines, presentEngine, savedProfiles, startedEngine]);
    return React.useMemo(() => active ? { presets, roles, presetStart } : null, [active, presetStart, presets, roles]);
}

export type ParticipantStartAsSources = NonNullable<ReturnType<typeof useParticipantStartAsSources>>;

/**
 * The saved kinds a host takes, and where a chosen one starts: a place the person already named, or one read when
 * they choose. Without either nothing can be offered yet.
 */
export type ParticipantStartAsInput = Readonly<{
    kinds: readonly Choice['kind'][];
    sources: ParticipantStartAsSources | null;
    placement: Placement | (() => Placement | null) | null;
    /** False while that place can't start one: its rows stay to choose, and none is chosen for the person. */
    canStart?: boolean;
    /** This start asks for an answer: a Role that makes changes waits in Show all. */
    answersOnly?: true;
    /** The Agent and model the row names go with the choice, for what the Preset leaves open. */
    includePresetEngineFallback?: boolean;
}>;

/** Project the existing Start as rows into Who, attaching only the placement authored by its host. */
export function useParticipantStartAsSections(input: ParticipantStartAsInput | undefined, query: string,
    selected: readonly AuthoredExecutableParticipantSelectionV1[], onChoose: (selection: AuthoredAgentParticipantSelectionV1) => void,
): readonly Readonly<{ category: Choice['kind']; section: SelectionListSectionDescriptor }>[] {
    const present = useStartAsRowOption();
    const { theme } = useUnistyles();
    return React.useMemo(() => {
        if (!input?.sources || !input.placement) return [];
        const { sources, placement, kinds, answersOnly, canStart, includePresetEngineFallback } = input;
        const readPlacement = () => typeof placement === 'function' ? placement() : placement;
        const startMachineId = readPlacement()?.executionTarget.machineId;
        const needle = query.trim().toLocaleLowerCase();
        const matches = (row: StartAsRow) => needle.length === 0
            || [row.title, row.summary, row.searchText].filter(Boolean).join(' ').toLocaleLowerCase().includes(needle);
        const section = (category: Choice['kind'], title: string, source: StartAsSource,
            toChoice: (row: StartAsRow) => Choice): SelectionListSectionDescriptor => {
            const id = `participant-${category}s`;
            const chosen = new Map(selected.flatMap(entry => entry.kind === 'agent' && entry.choice.kind === category
                ? [[participantStartAsKey(entry.choice), entry] as const] : []));
            const rows = source.status === 'ready' ? source.rows : [];
            const listed = new Set(rows.map(startAsChoiceKey));
            // A saved choice that is gone stays in sight with its cause, so it can be taken back; Start refuses it.
            const gone = source.status !== 'ready' ? [] : [...chosen].filter(([key]) => !listed.has(key)).map(([, { choice }]): StartAsRow => ({
                kind: choice.kind, id: choice.kind === 'preset' ? choice.presetId : choice.roleId,
                title: choice.kind === 'preset' ? choice.presetName : t('roles.rail.title'), summary: '',
                mark: <Icon name={choice.kind === 'preset' ? 'sliders-horizontal' : 'user-circle'} size={ICON_SIZE.sm} color={theme.colors.text.secondary} />,
                unavailable: { reason: t('roles.rail.unavailableRole') }, details: { sections: [] },
            }));
            const options = [...gone, ...rows].filter(matches).map(row => {
                const saved = chosen.get(startAsChoiceKey(row));
                const start = row.kind === 'preset' && startMachineId ? sources.presetStart(row.id, startMachineId) : null;
                return { ...present(start ? { ...row, summary: start.label } : row), disabled: row.unavailable !== undefined && !saved, pick: row.unavailable === undefined && canStart !== false
                    && (!answersOnly || row.kind !== 'role' || row.handsOff === true),
                    detailContent: () => <StartAsDetailsBody row={row} composerFacts={[]} />,
                    onSelect: () => {
                        const place = readPlacement();
                        if (saved) onChoose(saved);
                        else if (place) onChoose({
                            kind: 'agent', choice: toChoice(row), placement: place,
                            ...(includePresetEngineFallback && start ? { presetEngineFallback: start.fallback } : {}),
                        });
                    } };
            });
            return { kind: 'static', id, title, options, ...(source.status === 'failed'
                ? { status: { kind: 'failed' as const, hint: source.message, retry: { label: t('common.retry'), onPress: source.retry } } }
                : source.status === 'loading' ? { status: { kind: 'loading' as const, skeletonRows: 2 } } : {}) };
        };
        return kinds.map(category => ({ category, section: category === 'role'
            ? section(category, t('newSession.startAs.rolesTitle'), sources.roles, row => ({ kind: 'role', roleId: row.id }))
            : section(category, t('newSession.startAs.presetsTitle'), sources.presets,
                row => ({ kind: 'preset', presetId: row.id, presetName: row.title })) }));
    }, [input?.answersOnly, input?.canStart, input?.includePresetEngineFallback, input?.kinds, input?.placement, input?.sources, onChoose, present, query, selected, theme.colors.text.secondary]);
}
