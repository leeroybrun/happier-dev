import type { WorkflowStepExecutionSelection } from '@happier-dev/protocol/workflows/workflowV1';
import type { TeamCredentialProviderModelSelectionV1 } from '@happier-dev/protocol/teams';
import type { AuthCredentials } from '../../auth/storage/authCredentials.js';
import type { ActionId } from '@happier-dev/protocol/actions/actionIds';
import type { AccountEncryptionModeResponse } from '@happier-dev/protocol/account/encryptionMode';
import type { DeploymentEnvironmentCreateIntentInputV1 } from '@happier-dev/protocol/deployments/deploymentActionsV1';
import type { PluginContributionIdentityV1 } from '@happier-dev/protocol/plugins/contribution-identity';
import type { MachineAdministrationTargetV1 } from '@happier-dev/protocol/account/settings/machineAdministrationSelectionsV1';
import type { DaemonLocalServiceLauncherSnapshotResponseV1, DaemonLocalServiceLauncherStartRequestV1, LocalServiceLaunchTargetV1 } from '@happier-dev/protocol/local/services/launcher/v1';
import type { createActionExecutor } from '@happier-dev/protocol/actions/actionExecutor';
import type { ActionExecutorContext } from '@happier-dev/protocol/actions/executor/types';
import type { ActionExecuteResult } from '@happier-dev/protocol/actions/actionExecutionResult';
import type { AccountNoticeArtifactHeaderV1, AccountNoticeRecoveryChoiceV1 } from '@happier-dev/protocol/activity/usageNoticeArtifactV1';
import type { AutomationSubjectV1 } from '@happier-dev/protocol/automations/automationSubjectV1';
import type { PluginAutomationSubjectKindDeclarationV1 } from '@happier-dev/protocol/automations/automationPluginSubjectV1';
import type { PluginProjectionV2 } from '@happier-dev/protocol/daemon/contributionRegistryProjection';
import type { PluginSubjectKindListInputV1 } from '@happier-dev/protocol/plugins/contributions/subjectKinds';
import type { PluginCollectionLogicalMutationV1, PluginCollectionLogicalValueV1 } from '@happier-dev/protocol/plugins/data/collectionLogicalCodecV1';
import type { PluginCollectionMutationConflictV1, PluginCollectionMutationResultEntryV1 } from '@happier-dev/protocol/plugins/data/collectionsV1';
import type { ProjectsListOutputV1 } from '@happier-dev/protocol/projects/projectListProjectionV1';
import type { AgentProviderRequirementsV1 } from '@happier-dev/protocol/providers/binding-compatibility';
import type { AutomationSubjectKind } from '@happier-dev/plugin-sdk/automations';
import type { DecryptedArtifact } from '../../sync/domains/artifacts/artifactTypes.js';
import type { BundledPluginUiAppArtifactInventory, PluginHostBundledUiDeclaration } from '../../sync/domains/plugins/availability/bundledPluginUiArtifactInventory.js';
export type { BundledPluginUiAppArtifactInventory, PluginHostBundledUiDeclaration } from '../../sync/domains/plugins/availability/bundledPluginUiArtifactInventory.js';

export function installBundledPluginUiArtifactsForTests(artifacts: BundledPluginUiAppArtifactInventory): () => void;
export function installBundledPluginUiDeclarationsForTests(declarations: readonly PluginHostBundledUiDeclaration[]): () => void;
export function installPersonTransientConfirmationBoundary(): () => void;
export function installPersonFirstUseAnswerBoundary(): () => void;
export function observeUiAccountsKeptElsewhere(): Promise<() => void>;
export function installUiNativeAlertAcknowledgementForTest(): Promise<() => void>;

export function continueUiRequesterMachineFirstFullUse<T>(
    expected: Readonly<{ serverId: string; machineId: string; memberAccountId: string; owner: string }>,
    execute: () => Promise<T>,
): Promise<T>;

export function pressUiEnvironmentDatabaseAction(params: Readonly<{
    target: Extract<import('@happier-dev/protocol/plugins/ui').PluginUiHostApiSurfaceTargetV1, { kind: 'deploymentEnvironment' }>;
    action: PluginContributionIdentityV1;
    input: unknown;
    execute(actionId: ActionId, input: unknown, context?: ActionExecutorContext): Promise<ActionExecuteResult>;
}>): Promise<import('@happier-dev/protocol/plugins/ui').PluginUiActionControlExecutionV1>;

export function buildUiServiceStartRequest(input: Readonly<{
    target: LocalServiceLaunchTargetV1;
    choice: DaemonLocalServiceLauncherStartRequestV1['choice'];
}>): Promise<DaemonLocalServiceLauncherStartRequestV1>;

export function readUiServiceStartReview(serverId: string, request: DaemonLocalServiceLauncherStartRequestV1):
    Promise<DaemonLocalServiceLauncherSnapshotResponseV1['startReview']>;
export type TriageComposeJourneyDraftProbe = Readonly<{
    seededText: string;
    pendingSeedCount: number;
    hasCheckoutCreationDraft: boolean;
    readSnapshot(): import('@happier-dev/protocol/plugins/ui/composer').ComposerSnapshotV1 | null;
    readPendingSeedCount(): number;
    close(): Promise<void>;
}>;

export type TriageComposeJourneyProbe = Readonly<{
    clearNavigation(): void;
    readNavigation(): readonly Readonly<{ pathname: string; draftId: string; serverId: string; accountId: string }>[];
    mountDraft(draftId: string): Promise<TriageComposeJourneyDraftProbe>;
    close(): Promise<void>;
}>;

export type TriageComposerAttachmentJourneyInput = Readonly<{
    machineId: string;
    text: string;
    selection: NonNullable<import('@happier-dev/protocol/plugins/ui/composer').ComposerSnapshotV1['selection']>;
    mention: Readonly<{ kind: string; ref: string; tokenText: string; start: number; end: number }>;
    unrelatedAttachment: import('@happier-dev/protocol/runtime/input/composerAttachmentV1').ComposerAttachmentDraftV1;
    executeAction(action: Readonly<{ pluginId: string; localId: string }>, input: unknown): Promise<unknown>;
    sourceSurfaces?: readonly Readonly<{ pluginId: string; renderSurface: import('@happier-dev/plugin-sdk/ui').RenderSurface }>[];
}>;

export type TriageComposerAttachmentJourneyProbe = Readonly<{
    composerRef: import('@happier-dev/protocol/plugins/ui/composerRef').ComposerRefV1;
    before: import('@happier-dev/protocol/plugins/ui/composer').ComposerSnapshotV1;
    otherBefore: import('@happier-dev/protocol/plugins/ui/composer').ComposerSnapshotV1;
    beforeDocument: Readonly<{ text: string; composerAttachments: readonly import('@happier-dev/protocol/runtime/input/composerAttachmentV1').ComposerAttachmentDraftV1[] }>;
    reads: readonly unknown[];
    transactions: readonly unknown[];
    sourceHostRequests: readonly unknown[];
    readSnapshot(): import('@happier-dev/protocol/plugins/ui/composer').ComposerSnapshotV1;
    readOtherSnapshot(): import('@happier-dev/protocol/plugins/ui/composer').ComposerSnapshotV1;
    readDocument(): Readonly<{ text: string; composerAttachments: readonly import('@happier-dev/protocol/runtime/input/composerAttachmentV1').ComposerAttachmentDraftV1[]; revision: number }>;
    pressAttach(title: string): Promise<void>;
    pressRemove(title: string): Promise<void>;
    pressViewDetails(title: string): Promise<unknown>;
    mountDestination(launchInput: unknown): Promise<void>;
    readDestinationCurrentRef(): import('@happier-dev/protocol/plugins/ui/composerRef').ComposerRefV1 | null | undefined;
    pressDetailControl(role: 'button' | 'tab' | 'option', name: string): Promise<void>;
    hasDetailControl(role: 'button' | 'tab' | 'option', name: string): Promise<boolean>;
    readDetailText(): Promise<string>;
    retireComposer(): void;
    conflictAttach(input: Readonly<{
        entryRef: import('@happier-dev/triage-protocol/v1').TriageEntryRefV1;
        sourceInstance: import('@happier-dev/triage-protocol/v1').TriageSourceInstanceRefV1;
        presentation: import('@happier-dev/plugin-sdk/ui').ComposerAttachmentAuthorPresentationV1;
        concurrentText: string;
    }>): Promise<Readonly<{
        outcome: Readonly<{ kind: 'applied' }> | Readonly<{ kind: 'settled' }> |
            Readonly<{ kind: 'refused'; refusal: Readonly<{ code: string; maximum?: number }> }>;
        reads: number;
        applies: number;
    }>>;
    close(): Promise<void>;
}>;

export function mountUiTriageComposeJourney(machineId: string): Promise<TriageComposeJourneyProbe>;
export function mountUiTriageComposerAttachmentJourney(input: TriageComposerAttachmentJourneyInput): Promise<TriageComposerAttachmentJourneyProbe>;

export function mountUiTriageDispatchComposer(input: Readonly<{
    machineId: string;
    text: string;
    selection: NonNullable<import('@happier-dev/protocol/plugins/ui/composer').ComposerSnapshotV1['selection']>;
    publishSnapshot(ref: import('@happier-dev/protocol/plugins/ui/composerRef').ComposerRefV1,
        snapshot: import('@happier-dev/protocol/plugins/ui/composer').ComposerSnapshotV1): void;
}>): Promise<Readonly<{
    ref: import('@happier-dev/protocol/plugins/ui/composerRef').ComposerRefV1;
    readSnapshot(): import('@happier-dev/protocol/plugins/ui/composer').ComposerSnapshotV1;
    readStructuredInput(): unknown;
    hostHandlers: Required<Pick<import('@happier-dev/plugin-sdk/testing').PluginUiTestkitHostHandlers, 'readComposer' | 'applyComposer' | 'watchComposer'>>;
    close(): void;
}>>;

export function mountUiManagedMachineDetail(params: Readonly<{ serverId: string; managedId: string }>): Promise<Readonly<{
    readControls(): Readonly<{ delete: boolean; stop: boolean; remove: boolean }>;
    close(): Promise<void>;
}>>;
export function mountUiRetainedProjectTerminal(workspace: import('@happier-dev/protocol/workspaces/workspaceRefV1').WorkspaceAddressV1): Promise<Readonly<{
    scopeId: string;
    accountId: string;
    text(): string;
    machineName(): string | null;
    ready(): boolean;
    open(): Promise<void>;
    setPresented(presented: boolean): Promise<void>;
    read(): Readonly<{
        tabs: readonly import('@happier-dev/protocol/terminal/workspace').SessionTerminalTabV1[];
        current: boolean;
        surface: Readonly<{ terminalId: string | null; output: string }> | null;
        summary: Readonly<{ title: string | null }> | null;
    }>;
    close(): Promise<void>;
}>>;
export function prepareAuthenticationInventory(packaged: {
    artifacts: unknown[]; declarations: unknown[]; files: Map<number, Uint8Array>; reads: number;
}, input: Readonly<{
    manifest: unknown;
    target: Readonly<{ artifactId: string; exportName: string }>;
    projectPath: string; entryPath: string; packageName: string;
    additionalArtifacts?: readonly Readonly<{ target: Readonly<{ artifactId: string; exportName: string }>; entryPath: string }>[];
    deferDeclaration?: boolean; onDeclarationLoad?: () => void;
}>): Promise<{ pluginId: string; localId: string }>;

export function readUiBundledClaudeDeclaration(): Promise<Readonly<{
    identity: PluginContributionIdentityV1;
    acceptsProtocols: AgentProviderRequirementsV1['acceptsProtocols'];
}>>;
export function mountUiWorkflowEnginePicker(params: Readonly<{
    serverId: string;
    machineId: string;
    directory: string;
    values: WorkflowStepExecutionSelection;
}>): Promise<Readonly<{
    waitForModelRow(selection: TeamCredentialProviderModelSelectionV1, expected?: Readonly<{ selected?: boolean }>): Promise<Readonly<{ disabled: boolean; selected: boolean }>>;
    chooseModel(selection: TeamCredentialProviderModelSelectionV1): Promise<WorkflowStepExecutionSelection>;
    reopen(values: WorkflowStepExecutionSelection): Promise<void>;
    close(): Promise<void>;
}>>;

type InboxJourneyNotice = Readonly<{
    artifact: DecryptedArtifact;
    header: AccountNoticeArtifactHeaderV1;
    expectedDuring?: import('@happier-dev/protocol/actions/appShellActionFamily').InboxExpectedHealthOperationV1;
}>;

export function mountUiInboxJourney(): Promise<Readonly<{
    getCurrent(): Readonly<{
        openAccountNotices: readonly InboxJourneyNotice[];
        items: readonly Pick<ReturnType<typeof import('@happier-dev/protocol/actions/appShellActionFamily').projectInboxReadItemV1>, 'focus' | 'title' | 'view'>[];
        dismissAccountNotice(entry: InboxJourneyNotice): Promise<void>;
        noticeInvestigation: Readonly<{
            readRecoveryChoices(entry: InboxJourneyNotice): readonly AccountNoticeRecoveryChoiceV1[];
            runRecoveryChoice(entry: InboxJourneyNotice, index: number,
                options?: Readonly<{ externalActionTarget?: ActionExecutorContext['externalActionTarget'] }>): Promise<ActionExecuteResult>;
        }>;
    }>;
    unmount(): Promise<void>;
}>>;
export function readUiTargetedPluginProjection(machineId: string, input: Readonly<{ pluginId: string; serverId: string }>):
    Promise<Readonly<{ supported: true; targetedContributions: import('@happier-dev/protocol/plugins/ui').PluginUiTargetedContributionsV1 }>
        | Readonly<{ supported: false; reason: string }>>;

export function captureUiActionClientChangesCursorReader(accountId: string): Promise<() => number | undefined>;

export function captureUiSavedSecretUpdate(serverId: string): Promise<Readonly<{
    scope: Readonly<{ serverId: string; accountId: string }>;
    update(input: Readonly<{ resourceId: string; expectedRevision: number; nextName: string }>,
        actionContext: ActionExecutorContext): Promise<unknown>;
    dispose(): void;
}>>;

export function createUiMachineOutputFixture(serverId: string): Readonly<{
    cases: ReadonlyMap<ActionId, () => unknown | Promise<unknown>>;
    execute(actionId: ActionId, input: unknown): Promise<ActionExecuteResult>;
    close(): void;
}>;

// Cross-app tests resolve the real UI module at runtime, without merging its
// importer-relative @/* aliases into the CLI-oriented TypeScript program.
export function mountUiWorkflowActionCatalog(params: Readonly<{
    serverId: string; machineId: string; phase: 'before' | 'after';
}>): Promise<Readonly<{
    read(): Readonly<{ phase: string; specs: readonly Readonly<{ id: string }>[] }>;
    waitForSettled(): Promise<void>;
    close(): Promise<void>;
}>>;

export function mountUiAutomationSubjectPicker(params: Readonly<{
    machineId: string;
    kind: Extract<AutomationSubjectKind, { kind: 'plugin' }>;
    page: Omit<PluginSubjectKindListInputV1, 'cursor'>;
    subjectKinds: readonly PluginAutomationSubjectKindDeclarationV1[];
}>): Promise<Readonly<{
    read(): Readonly<{
        status: string;
        items: readonly Readonly<{ label: string; subject: AutomationSubjectV1 }>[];
        hasMore: boolean;
        coverage: ProjectsListOutputV1['coverage'];
    }>;
    waitForSettled(): Promise<void>;
    close(): Promise<void>;
}>>;

type MachineProjectionRead = Readonly<{
    kind: 'ready';
    inputs: Readonly<{
        pluginProjectionV2: PluginProjectionV2 | null;
        pluginUiProjection: Readonly<{
            subjectKindsById: NonNullable<PluginProjectionV2['familiesById']['subjectKinds']>['entriesById'];
        }>;
    }>;
}> | Readonly<{ kind: 'unsupported' | 'error' }>;

export function readUiMachineProjection(params: Readonly<{
    serverId: string;
    machineId: string;
    sections: readonly string[];
}>): Promise<MachineProjectionRead | null>;

export function createUiTeamSharedSecretReference(teamId: string,
    content: Extract<import('@happier-dev/protocol/account/settings/savedSecretResourceContentSchemaV1').SavedSecretResourceContentV1, { v: 2 }>,
): Promise<Readonly<{ resourceRef: string; revision: number }>>;

type UiVoiceAgentAddress = Readonly<{ sessionId: string; voiceAgentId: string }>;
type UiVoiceAgentTurn = UiVoiceAgentAddress & Readonly<{ userText: string }>;
type UiDaemonVoiceAgent = Readonly<{
    start(params: Readonly<{
        sessionId: string;
        agentId: string;
        chatModelId: string;
        commitModelId: string;
        permissionIntent: import('@happier-dev/agents').PermissionIntent;
        retentionPolicy: 'resumable';
        idleTtlSeconds: number;
        initialContext: string;
        verbosity: 'short';
        existingRunId?: string;
    }>): Promise<Readonly<{ voiceAgentId: string }>>;
    sendTurn(params: UiVoiceAgentTurn): Promise<Readonly<{ assistantText: string }>>;
    startTurnStream(params: UiVoiceAgentTurn): Promise<Readonly<{ streamId: string }>>;
    cancelTurnStream(params: UiVoiceAgentAddress & Readonly<{ streamId: string }>): Promise<Readonly<{ ok: true }>>;
    commit(params: UiVoiceAgentAddress & Readonly<{ kind: 'session_instruction'; maxChars: number }>): Promise<Readonly<{ commitText: string }>>;
    stop(params: UiVoiceAgentAddress): Promise<Readonly<{ ok: true }>>;
}>;

type PortableActionExecutor = ReturnType<typeof createActionExecutor>;

export function connectUiActionClient(params: Readonly<{
    serverUrl: string;
    addressAnchorUrl?: string;
    publicEndpoint?: string;
    credentials: AuthCredentials;
    withAccountLifecycle?: boolean;
}>): Promise<Readonly<{
    serverId: string;
    execute(actionId: ActionId, input: unknown, context?: ActionExecutorContext): Promise<ActionExecuteResult>;
    executeConfirmed(actionId: ActionId, input: unknown, context?: ActionExecutorContext): Promise<ActionExecuteResult>;
    executePresented: PortableActionExecutor['execute'] & Pick<PortableActionExecutor, 'prepare'> & Readonly<{
        confirmed: PortableActionExecutor['execute'];
        usesDefaultExecutor?: true;
    }>;
    submitSessionMessage(sessionId: string, text: string, file?: Readonly<{ name: string; bytes: Uint8Array<ArrayBuffer> }>,
        recipient?: import('@happier-dev/protocol/messages/structured/participantMessageV1').ParticipantRecipientV1):
        Promise<Readonly<{ type: string; errorCode?: string; errorMessage?: string }>>;
    openSession(sessionId: string): Promise<Readonly<{ text(): string; close(): void; issue(): unknown; readAgain(): Promise<void>; readOlder(): Promise<void>;
        status(): Promise<Readonly<{ state: string; stop: boolean; active: boolean; presence: unknown; latestTurnStatus: unknown; followEnded: string | null }>>;
        questions(): Promise<import('@happier-dev/session-core/pending').SessionPendingRequest[]>;
        openFile(name: string): Promise<string | null>;
        ask(method: string, input: Readonly<Record<string, unknown>>): Promise<unknown> }>>;
    createPrivateSavedSecret(input: Readonly<{ name: string; kind: 'password' | 'token'; value: string }>): Promise<
        Readonly<{ kind: 'secret'; ref: string; resourceRevision: number }>>;
    readDeploymentReceipt(environmentId: string, deploymentId: string): Promise<
        import('@happier-dev/deployments').DeploymentReadResultV1<import('@happier-dev/deployments/contracts/v1').DeploymentReceiptDetailV1>>;
    executeVoiceSpawn(input: unknown, effectId: string): Promise<string>;
    openDaemonVoiceAgent(): Promise<UiDaemonVoiceAgent>;
    isAccountReady(): boolean;
    waitForConnectedAccountProfile(ref: import('@happier-dev/protocol/connect/qualified-connected-account-persistence').QualifiedConnectedAccountRef): Promise<void>;
    waitForPluginAccountAvailability(): Promise<void>;
    readSessionAgentState(sessionId: string): import('@happier-dev/session-core/state').AgentState | null;
    isMachineActive(machineId: string): boolean;
    isMachineControlReady(machineId: string): boolean;
    close(): Promise<void>;
}>>;

type UiPersonSignIn = Readonly<{
    serverUrl: string;
    addressAnchorUrl?: string;
    accountSecret: Uint8Array;
    accountEncryptionMode?: AccountEncryptionModeResponse['mode'];
}>;

export function connectUiSignedInActionClient(params: UiPersonSignIn & Readonly<{ withAccountLifecycle?: boolean }>): ReturnType<typeof connectUiActionClient>;

export function connectUiPersonActionClient(params: UiPersonSignIn & Readonly<{
    withAppShellActions?: boolean;
    withCurrentUiActionPort?: boolean;
    withClientActionReverseRuntime?: boolean;
    withRequesterMachineNoticeRuntime?: boolean;
    withAccountLifecycle?: boolean;
    presentedMachineAction?: Readonly<{ action: PluginContributionIdentityV1; target: MachineAdministrationTargetV1 }>;
}>): Promise<Awaited<ReturnType<typeof connectUiActionClient>> & Readonly<{
    isPresentedMachineActionReady(): boolean;
    readStoredApproval(artifactId: string): ReturnType<NonNullable<import('@happier-dev/protocol/actions/executor/types').ActionExecutorDeps['approvalsGet']>>;
    pressInOwnPage(pageLocalId: string, input: unknown): Promise<unknown>;
    createReviewedDeploymentEnvironment(input: DeploymentEnvironmentCreateIntentInputV1, machineId: string): Promise<unknown>;
    hasRegisteredClientActionMethod(machineId: string, method: string): boolean;
    hasActivatedClientAction(identity: PluginContributionIdentityV1): Promise<boolean>;
}>>;

type CollectionProbeFailure = Readonly<{ status: 'unavailable'; reason: string } | { status: 'rejected'; code: string }>;
type CollectionProbe = Readonly<{
    identityTag(request: Readonly<{ field: string; components: readonly string[] }>): Promise<
        Readonly<{ status: 'ready'; tag: string }> | CollectionProbeFailure>;
    get(rowId: string): Promise<Readonly<{
        status: 'ready';
        row: Readonly<{ rowId: string; revision: number; value: PluginCollectionLogicalValueV1 }> | null;
        absenceEpoch: number;
    }> | CollectionProbeFailure>;
    mutate(operations: readonly PluginCollectionLogicalMutationV1[]): Promise<
        Readonly<{ status: 'updated'; results: readonly PluginCollectionMutationResultEntryV1[]; changeCursor: number }>
        | Readonly<{ status: 'conflict'; conflicts: readonly PluginCollectionMutationConflictV1[] }>
        | CollectionProbeFailure>;
}>;

export function connectUiTriageActionClient(params: Parameters<typeof connectUiPersonActionClient>[0] & Readonly<{
    additionalPlugins?: readonly Readonly<{
        packageName: string;
        manifest: import('@happier-dev/plugin-sdk/manifest').PluginManifest;
        activate: import('@happier-dev/plugin-sdk').PluginAccountActivationModule['activate'];
    }>[];
}>): Promise<Awaited<ReturnType<typeof connectUiActionClient>> & Readonly<{
    collectionClients(contracts: readonly import('@happier-dev/protocol/plugins/data/collectionsV1').NormalizedPluginAccountCollectionContractV1[]):
        Promise<CollectionProbe[]>;
    readConnectedAccountPoolActiveMember(group: import('@happier-dev/protocol/connect/qualified-connected-account-projections').QualifiedConnectedAccountGroupRef): string | null;
    observeMachineTransport(): Promise<Readonly<{
        counts(): { active: number; scoped: number };
        reset(): void;
        dispose(): void;
    }>>;
}>>;
export function prepareUiTriageActionPluginsForTest(
    additionalPlugins?: Parameters<typeof connectUiTriageActionClient>[0]['additionalPlugins'],
): Promise<void>;


export function connectFreshVercelThroughDeploymentUi(params: Readonly<{
    serverUrl: string;
    credentials: AuthCredentials;
    teamId: string;
    token: string;
    providerFetch: typeof globalThis.fetch;
}>): Promise<import('@happier-dev/protocol/connect/qualified-connected-account-persistence').QualifiedConnectedAccountRef>;

export function submitUiSessionSpawnNew(params: Readonly<{
    serverUrl: string;
    addressAnchorUrl?: string;
    accountSecret: Uint8Array;
    input: import('@happier-dev/protocol/sessions/creation/sessionSpawnNewInputV2').SessionSpawnNewInputV2;
    machineHomeDir: string;
    userAttemptId: string;
}>): Promise<unknown>;

export function createAccountOutputFixture(params: Readonly<{
    serverId: string; homeId: string; baseUrl: string; ownerToken: string; ownerAccountId: string;
    memberToken: string; memberAccountId: string; machineId: string; replacementMachineId?: string;
    createOutputMachine(input: Readonly<{id: string; active?: boolean; accountId?: string}>): Promise<string>;
    createOutputManagedMachine(input: Readonly<{id: string; setupGuestId?: string}>): Promise<Readonly<{managedId: string; intentRevision: number}>>;
}>): Readonly<{
    cases: ReadonlyMap<ActionId, () => unknown | Promise<unknown>>;
    execute(actionId: ActionId, input: unknown): Promise<ActionExecuteResult>;
    close(): Promise<void>;
}>;

export function allowRealActionServerSocketBoundary(serverUrl: string): Readonly<{dispose(): void}>;

export function createMachineClientEnrollmentOutputFixture(options: Readonly<{
    serverId: string; homeId: string; machineId: string; baseUrl: string; publicEndpoint: string;
    credentials: AuthCredentials; prepareManagedBootstrapResponse?: () => Promise<unknown>;
}>): Promise<Readonly<{
    cases: ReadonlyMap<ActionId, () => unknown | Promise<unknown>>;
    execute(actionId: ActionId, input: unknown): Promise<ActionExecuteResult>;
    close(): Promise<void>;
}>>;

/** The mounted Project setup journey's visible UI and browser state boundary. */
export { createDeferred } from './hooks/createDeferred.js';
export const projectSetupRouter: Readonly<{
    setParams(params: { source?: string; target?: string }): void;
}>;
export { act } from 'react-test-renderer';
type ProjectSetupLinkSelection = Readonly<{ sourceId: string; homeTarget: string }>;
export function buildProjectSourceSetupUrl(input: ProjectSetupLinkSelection & Readonly<{applicationOrigin: string}>): string;
export function parseProjectSourceSetupLink(raw: string): (ProjectSetupLinkSelection & Readonly<{path: `/projects/setup?${string}`}>) | null;
export const TokenStorage: Readonly<{
    getCredentialsForServerUrl(serverUrl: string, options?: Readonly<{ serverId: string }>): Promise<AuthCredentials | null>;
}>;
type ProjectSetupScope = import('../../sync/domains/scope/serverAccountScope.js').ServerAccountScope;
type ProjectSetupScopeLifetime = import('../../sync/domains/scope/serverAccountScope.js').ServerAccountScopeLifetime;
type BoundProjectSetupScope = Readonly<{kind: 'bound'; scope: ProjectSetupScope}>;
export function resolveServerCredentialAccountScope(serverId: string): Promise<BoundProjectSetupScope | Readonly<{
    kind: 'unknown_home' | 'unavailable' | 'signed_out';
}>>;
export function captureServerCredentialAccountScopeLifetime(resolution: BoundProjectSetupScope): ProjectSetupScopeLifetime;
type ProjectSetupActionExecute = Awaited<ReturnType<typeof connectUiActionClient>>['execute'];
export function createFrontDoorActionExecute(): ProjectSetupActionExecute;
export function readProjectSourcesCatalog(lifetime: ProjectSetupScopeLifetime, execute: ProjectSetupActionExecute): Readonly<{
    read(search: string, selectedId?: string): Readonly<{load(): Promise<void>; getSnapshot(): unknown}>;
}>;
export const projectSetupStorage: Readonly<{getState(): Readonly<{
    profileScope?: ProjectSetupScope | null;
    applySessions: import('../../sync/store/domains/sessions.js').SessionsDomain['applySessions'];
    applyMachines: import('../../sync/store/domains/machines.js').MachinesDomain['applyMachines'];
}>}>;
export const ModalProvider: import('react').ComponentType<import('react').PropsWithChildren>;
export const ProjectSourcesScreen: import('react').ComponentType<Readonly<{setupLink?: boolean}>>;
export const ProjectOpenScreen: import('react').ComponentType<Readonly<{routeParams?: Readonly<Record<string, string>>}>>;
export function renderScreen(element: import('react').ReactElement): Promise<Readonly<{
    findHostByTestId(id: string): import('react-test-renderer').ReactTestInstance | null;
    findByType: import('react-test-renderer').ReactTestInstance['findByType'];
    findAllByType: import('react-test-renderer').ReactTestInstance['findAllByType'];
    getTextContent(): string;
    pressByTestIdAsync(id: string): Promise<void>;
    unmount(): Promise<void>;
}>>;
export function getSessionDraftSnapshot(scope: ProjectSetupScope,
    address: import('@happier-dev/protocol/drafts/sessionDraftsV2').SessionDraftAddressV2,
): Readonly<{document: import('@happier-dev/protocol/drafts/sessionDraftsV2').SessionDraftDocumentV2}> | null;
type SharedSetupInput = import('@happier-dev/protocol/projects/projectSetupSetV1').ProjectSetupSetInputV1;
type AcceptedSharedSetup = Extract<import('@happier-dev/protocol/projects/projectSetupSetV1').ProjectSetupSetOutputV1, {ok: true}>;
export function decideProjectSharedSetupUpdate(input: Readonly<{
    scope: ProjectSetupScope;
    workspace: import('@happier-dev/protocol/workspaces/workspaceRefV1').WorkspaceAddressV1;
    projectRef: SharedSetupInput['projectRef'];
    expectedRevision: SharedSetupInput['expectedRevision'];
    review: Extract<import('@happier-dev/protocol/projects/projectSetupChangeV1').ProjectSharedSetupChangeV1, {kind: 'changed'}>;
    decision: 'keep' | 'thisTime' | 'untilChanged';
    execute: ProjectSetupActionExecute;
}>): Promise<Readonly<{kind: 'accepted'; setup: AcceptedSharedSetup;
    preparation: import('@happier-dev/protocol/actions/projectActionFamily').ProjectPrepareResultV1}>
    | Readonly<{kind: 'kept' | 'unavailable' | 'acceptedConsentUnavailable'}>>;
