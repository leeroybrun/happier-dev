import * as React from 'react';
import type { WorkspaceRefV1 } from '@happier-dev/protocol/workspaces/workspaceRefV1';
import { useActiveServerAccountScope, useActiveServerAccountScopeLifetime, useSessionAcceptedWorkspaceRef, useWorkspaceScmSummarySnapshot } from '@/sync/domains/state/storage';
import { selectActiveServerAccountScopeForServer } from '@/sync/domains/scope/activeServerAccountScope';
import type { ServerAccountScopeLifetime } from '@/sync/domains/scope/serverAccountScope';
import { useServerCredentialAccountScopeBinding } from '@/sync/domains/scope/useServerCredentialAccountScopes';
import { readProjectWidgetAreaContextV1, type ProjectWidgetAreaContextV1 } from '@/sync/domains/widgets/projectWidgetAreaContext';
import { useProjectSource } from './sources/useProjectSources';
import { projectWorkspaceRefV1 } from '@happier-dev/protocol/workspaces/workspaceRefResolutionV1';
import { areServerProfileIdentifiersEquivalent } from '@/sync/domains/server/serverProfiles';
import { workspaceScopeFromProject } from '@/sync/domains/workspaces/workspaceScope';

const ProjectContext = React.createContext<ProjectWidgetAreaContextV1 | null>(null);
export const ProjectContextProvider = ProjectContext.Provider;

/** Use the applied account on the active Home and the exact credential on an addressed Home. */
export function useProjectAccountLifetime(serverId: string) {
    const activeScope = useActiveServerAccountScope();
    const activeHome = !!selectActiveServerAccountScopeForServer(activeScope, serverId);
    const activeLifetime = useActiveServerAccountScopeLifetime(activeHome);
    const addressed = useServerCredentialAccountScopeBinding(activeHome ? null : serverId);
    return { lifetime: activeHome ? activeLifetime : addressed.binding,
        resolving: !activeHome && addressed.resolution.kind === 'resolving' };
}

/** The mounted Project/Account owns its baseline; reads never probe SCM or write accepted refs. */
export function useProjectContext(input: Readonly<{
    serverId: string;
    sessionId?: string | null;
    projectRef?: WorkspaceRefV1 | null;
    activeCheckout?: WorkspaceRefV1 | null;
    authority?: Readonly<{ isCurrent(): boolean }> | null;
    accountLifetime?: ServerAccountScopeLifetime | null;
}>): ProjectWidgetAreaContextV1 {
    const inherited = React.useContext(ProjectContext);
    const activeLifetime = useActiveServerAccountScopeLifetime(input.accountLifetime === undefined);
    const scopedLifetime = input.accountLifetime === undefined
        ? activeLifetime?.isCurrent() && selectActiveServerAccountScopeForServer(activeLifetime.scope, input.serverId) ? activeLifetime : null
        : input.accountLifetime;
    const sessionRef = useSessionAcceptedWorkspaceRef(input.sessionId ?? null, scopedLifetime?.scope ?? null);
    const anchor = input.projectRef === undefined ? input.activeCheckout ?? sessionRef : input.projectRef;
    const selected = input.activeCheckout === undefined ? sessionRef : input.activeCheckout;
    const inheritedCheckout = inherited?.target?.checkout;
    const canInherit = inherited !== null && anchor != null && inherited.target !== null
        && (input.authority?.isCurrent() ?? true)
        && (inherited.scope.authority?.isCurrent() ?? true)
        && areServerProfileIdentifiersEquivalent(input.serverId, inherited.scope.serverId)
        && areServerProfileIdentifiersEquivalent(anchor.serverId, input.serverId)
        && projectWorkspaceRefV1(anchor).projectKey === inherited.target.projectKey
        && (input.authority === undefined || input.authority === inherited.scope.authority)
        && (selected ? inheritedCheckout?.id === selected.id && inheritedCheckout.machineId === selected.machineId
            && inheritedCheckout.rootPath === selected.rootPath && areServerProfileIdentifiersEquivalent(selected.serverId, inheritedCheckout.serverId)
            : inheritedCheckout === undefined);
    const authority = input.authority === undefined ? scopedLifetime : input.authority;
    const demand = React.useRef<ProjectWidgetAreaContextV1 | null>(null);
    const projectInput = { ...input, projectRef: anchor, activeCheckout: selected, authority };
    demand.current = canInherit ? inherited : readProjectWidgetAreaContextV1(projectInput, demand.current);
    const source = useProjectSource(canInherit ? null : scopedLifetime, canInherit ? null : demand.current.sourceId).source;
    const checkout = demand.current.target?.checkout;
    const workspaceScope = React.useMemo(() => checkout ? workspaceScopeFromProject(checkout, checkout.rootPath) : null, [checkout]);
    const snapshot = useWorkspaceScmSummarySnapshot(canInherit ? null : workspaceScope);
    const previous = React.useRef<ProjectWidgetAreaContextV1 | null>(null);
    if (canInherit) return inherited;
    previous.current = readProjectWidgetAreaContextV1({ ...projectInput, source, snapshot }, previous.current);
    return previous.current;
}
