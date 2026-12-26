import type { IconName } from '@/components/ui/icons/Icon';
import type { SelectionListOption } from '@/components/ui/selectionList';
import { resolveServerProfileScopeIdForIdentifier } from '@/sync/domains/server/serverProfiles';
import { sameQueryMarks } from '@/components/ui/text/queryRanges';

import type { UniversalSearchResult, UniversalSearchTarget } from './universalSearchResult';

export function readUniversalSearchHomeName(
    homeNames: ReadonlyMap<string, string> | undefined,
    serverId: string | null | undefined,
): string | undefined {
    return homeNames && homeNames.size > 1 && serverId
        ? homeNames.get(serverId) ?? homeNames.get(resolveServerProfileScopeIdForIdentifier(serverId))
        : undefined;
}

export function appendUniversalSearchHome(subtitle: string | null | undefined, home: string | undefined): string | undefined {
    return subtitle && home ? `${subtitle} · ${home}` : home ?? subtitle ?? undefined;
}

const projection = Symbol('universalSearchOptionProjection');

type OptionInputs = Readonly<{
    result: UniversalSearchResult;
    iconName: IconName;
    onCommit: (result: UniversalSearchResult) => void;
    fileLine: unknown;
    titleQuery: string | undefined;
    homeName: string | undefined;
}>;
type ProjectedOption = SelectionListOption & Readonly<{ [projection]?: OptionInputs }>;

export function hasUniversalSearchOptionProjection(option: SelectionListOption): boolean {
    return (option as ProjectedOption)[projection] !== undefined;
}

function sameTarget(left: UniversalSearchTarget, right: UniversalSearchTarget): boolean {
    if (left === right) return true;
    if (left.kind !== right.kind) return false;
    switch (left.kind) {
        case 'settingsPage':
            return right.kind === 'settingsPage' && left.route === right.route;
        case 'session':
            return right.kind === 'session' && left.sessionId === right.sessionId && left.serverId === right.serverId
                && left.accountId === right.accountId && left.seq === right.seq && left.find === right.find;
        case 'project':
            return right.kind === 'project' && left.workspaceRefId === right.workspaceRefId && left.serverId === right.serverId
                && left.accountId === right.accountId && left.machineId === right.machineId && left.rootPath === right.rootPath;
        case 'workspaceFile':
            return right.kind === 'workspaceFile' && left.scope === right.scope && left.path === right.path
                && left.anchor === right.anchor && left.anchorSource === right.anchorSource && left.find === right.find
                && left.workspaceRefId === right.workspaceRefId && left.sessionId === right.sessionId
                && left.serverId === right.serverId && left.accountId === right.accountId;
        default:
            // Rich remote hits carry query-specific evidence and navigation; only their producer can retain it.
            return false;
    }
}

function sameResult(left: UniversalSearchResult, right: UniversalSearchResult): boolean {
    return left === right || (left.id === right.id && left.scopeKey === right.scopeKey && left.sourceId === right.sourceId
        && left.kind === right.kind && left.title === right.title && left.subtitle === right.subtitle
        && left.searchText === right.searchText && left.exactSearchText === right.exactSearchText
        && left.symbol === right.symbol && left.fileContent === right.fileContent
        && left.conversation === right.conversation && left.fileChange === right.fileChange && left.agentId === right.agentId
        && sameTarget(left.target, right.target));
}


/**
 * Reconcile at the option producer against its current output, before constructing any visuals or callbacks.
 * The inputs travel with that output (already retained by its activation closure); there is no second cache.
 */
export function projectUniversalSearchOption(
    previous: SelectionListOption | undefined,
    inputs: OptionInputs,
    build: () => SelectionListOption,
): SelectionListOption {
    const before = (previous as ProjectedOption | undefined)?.[projection];
    if (previous && before && before.iconName === inputs.iconName && before.onCommit === inputs.onCommit
        && before.homeName === inputs.homeName && before.fileLine === inputs.fileLine && sameResult(before.result, inputs.result)
        && sameQueryMarks(previous.label, before.titleQuery, inputs.titleQuery)) return previous;
    return Object.assign(build(), { [projection]: inputs });
}
