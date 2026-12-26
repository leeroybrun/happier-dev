import * as React from 'react';
import { PluginError } from '@happier-dev/plugin-sdk';
import { readContributedActionMachineAdmissionV1 } from '@happier-dev/protocol/actions/contributedActionMachineAdmissionV1';
import { projectDeploymentReadAdmissionV1, isEnvironmentDatabaseAdmissionV1 } from '@happier-dev/protocol/deployments/deploymentReadAdmissionV1';
import { DATABASE_CAPTURE_RESOURCE_REF_V1, DATABASE_PLUGIN_ID_V1 } from '@happier-dev/database-protocol';
import { projectTelemetryCaptureTrendDemandV1, readAllRetainedWorkbenchQueriesTarget } from '@happier-dev/protocol/daemon/machineServiceLogsResource';
import { readDeploymentEnvironmentTelemetryRoute } from '@/components/projects/deployments/deploymentReadTransport';
import { createMachineServiceResourceEntry } from '@/components/machines/resources/useMachineServiceResource';
import { ACTION_INVOKE_ACTION_ID_V1 } from '@happier-dev/protocol/actions/actionIds';
import type { PopoverAnchor } from '@/components/ui/popover';

import { useUiSurfaceOwnerLifetime } from '@/components/plugins/hostApi/useUiSurfaceOwnerLifetime';
import { bindEnvironmentDatabaseSurfaceResource } from './environmentDatabaseSurfaceCarrier';
import { createPluginSurfaceActionControls, type PluginSurfaceActionControls } from './pluginSurfaceActionControls';
import { randomUUID } from '@/platform/randomUUID';
import { PluginUiWatchPresenceRequestV1Schema } from '@happier-dev/protocol/plugins/ui';
import { watchArtifactHumanPresence } from '@/sync/domains/session/humanPresence/sessionHumanPresenceRuntime';
import { t } from '@/text';
import { MACHINES_ADD_ROUTE } from '@/components/settings/machines/collection/machineCollectionModel';
import { createPluginWidgetAreaHostHandler } from './pluginWidgetAreaHost';
import { createPluginOpenAutomationEventHostApiHandler } from './pluginOpenAutomationEventHostApi';
import { createPluginWorkspaceFilePicker } from './pluginWorkspaceFilePicker';
import { createPluginRevealSessionInputHostApiHandler } from './pluginRevealSessionInput';
import { createPluginSurfaceDownloadOwner } from './pluginSurfaceDownload';
import { createPluginSurfaceMachineDisplayNameHandler } from './pluginSurfaceMachineDisplayName';
import { createPluginUiResourceStore, type PluginUiResourceStore } from '@happier-dev/plugin-ui/advanced';
import { createPluginDeclaredResourceStore, resolveMountedPluginResourceContext } from './PluginContextualResourceStoreProvider';
import { createPluginSurfaceHostReadStore } from './pluginSurfaceHostReadStore';
import { getAccountPluginHostReadEntry, awaitAccountPluginOperationRequestSnapshot } from './accountPluginHostReadResources';
import { createPluginSurfaceApprovalResultStore } from './pluginSurfaceApprovalResultStore';
import { captureLazyActionAccountContext } from '@/sync/ops/actions/actionAccountContext';
import { resolvePluginUiHostReadActionIdV1 } from '@happier-dev/protocol/plugins/ui/subscriptions';
import { ACTION_OPERATION_LIST_ACTION_ID_V1 } from '@happier-dev/protocol/actions/operations/actionIdsV1';
import { ActionOperationListV2RequestSchema } from '@happier-dev/protocol/actions/operations/v1';
import type { PluginUiAccountExecutableOrigin } from '@/components/plugins/reactNative/executableModuleHost';
import { isPluginPageFromOwnComputer, type PluginSurfacePageOrigin } from '@/sync/domains/plugins/availability/pluginCodeOrigin';
import { readCurrentPluginUiRendererProjection } from '@/sync/domains/plugins/availability/bundledPluginUiRendererArtifact';
import { readPluginAccountAvailability } from '@/sync/domains/plugins/availability/projection';
import { readPluginUiContributionOrigin } from '@/sync/domains/plugins/ui/projectionOrigins';
import { getInstalledPluginUiClientExecutableComposition } from '@/components/plugins/reactNative/clientExecutableContributions';
import { isPluginUiClientActionPending, isPluginUiClientExecutableAccountCurrent, type PluginUiClientActionAdmission } from '@/components/plugins/reactNative/clientActionAdmission';
import { pluginSourceCustodyV1Equal } from '@happier-dev/protocol/plugins/runtime/sourceCustody';

import type {
    ActionExecutorContext} from '@happier-dev/protocol/actions/executor/types';
import type {
    ComposerRefV1} from '@happier-dev/protocol/plugins/ui/composerRef';
import type {
    ComposerTransactionV1} from '@happier-dev/protocol/plugins/ui/composer';
import {
    arePluginMachineExecutionOriginsEqual,
    type PluginMachineExecutionOriginV1,
} from '@happier-dev/protocol/machines/administration/pluginMachineExecutionOriginV1';
import { parseQualifiedPluginContributionKey, type PluginContributionIdentityV1 } from '@happier-dev/protocol/plugins/contribution-identity';
import type {
    PluginResourceContextV1} from '@happier-dev/protocol/plugins/contributions/v2';
import type {
    PluginUiResourceBindingCapabilityV1,
} from '@happier-dev/protocol/daemon/contributionRegistryProjection';
import { PluginInvocableActionIdSchema } from '@happier-dev/protocol/actions/actionSpecs';
import { formatQualifiedPluginActionId } from '@happier-dev/protocol/plugins/actions/qualifiedActionId';
import {
    PLUGIN_UI_HOST_METHODS_V1,
    PluginUiExecuteActionRequestV1Schema,
    PluginUiApplyComposerRequestV1Schema,
    PluginUiHostMethodV1Schema,
    PluginUiJsonValueV1Schema,
    PluginUiPublishCurrentUiContextRequestV1Schema,
    normalizePluginUiSemanticCommandV1,
    normalizePluginUiMountedContributedActionReferenceV1,
    reconstructPluginUiSelectedActionInput,
    type PluginUiChannelV1,
    type PluginUiContextEnrichmentV1,
    type PluginUiApplyComposerRequestV1,
    type PluginUiHostMethodV1,
    type PluginUiHostApiRequestEnvelopeV1,
    type PluginUiHostApiErrorPayloadV1,
    type PluginUiInstanceKeyV1,
    type PluginUiExecuteActionRequestV1,
    type PluginUiJsonValueV1,
    type PluginUiMountedActionReferenceV1,
    type PluginUiResourceSubscriptionEventV1,
    type PluginUiSurfaceContextV1,
    type PluginUiTargetedContributionsV1,
    type PluginUiWidgetAreaRequestV1,
    type CurrentUiContextSnapshotV1,
} from '@happier-dev/protocol/plugins/ui';

import { createFrontDoorActionExecute } from '@/sync/ops/actions/frontDoorRuntimeActionExecutor';
import { scopedHomeActionExecutor } from '@/sync/ops/actions/scopedHomeActionExecutor';
import {
    useEndpointOnlineVerdict,
    useServerScopedMachine,
} from '@/sync/domains/state/storage';
import { useMachinePresenceSummary, type MachinePresenceSummary } from '@/sync/domains/machines/reachability/useMachinePresenceSummary';
import { storage } from '@/sync/domains/state/storageStore';
import { canManageMachine } from '@/sync/domains/machines/canManageMachine';
import { resolveServerScopedMachine } from '@/sync/domains/machines/resolveServerScopedMachine';
import type { PluginMachineExecutionOriginStateV1, PluginMachineOriginRejectionReasonV1 } from '@/sync/domains/machines/administration/pluginExecutionOrigin';
import { describePluginCollectionWriterRefusal, describePluginExecutionOriginRefusal, resolveReasonCopy } from '@/sync/domains/surfaces/copy/resolveReasonCopy';
import type { HomeMachineAvailability, HomeMachineOutage } from '@/sync/domains/machines/reachability/useHomeMachineReachability';
import { getActiveServerAccountScope, type ActiveServerAccountScopeLifetime } from '@/sync/domains/scope/activeServerAccountScope';
import type { ActionApprovalRegistration } from '@/components/approvals/actionApprovalContinuation';
import { areServerAccountScopesEqual, type ServerAccountScopeLifetime } from '@/sync/domains/scope/serverAccountScope';
import { areServerProfileIdentifiersEquivalent } from '@/sync/domains/server/serverProfiles';
import type { PluginProjectionEntry } from '@/agents/backendCatalog/daemonContributionRegistryProjectionAdapters';
import { EMPTY_PLUGIN_UI_PROJECTION, isPluginProjectedActionExecutable, readCompletePluginUiResourceDeclarations, readPluginUiResourceProjection, type PluginUiProjectionModel } from '@/sync/domains/plugins/ui/projection';
import { stableJsonStringify } from '@/utils/json/stableJsonStringify';
import { createPluginSurfaceActionFailurePayload, readPluginSurfaceActionFailure } from './actionFailure';

import {
    createPluginSurfaceHostApiError,
    createPluginSurfaceHostApi,
    type PluginSurfaceHostApiRequestOptions,
    type PluginSurfaceHostApiHandlers,
    type PluginSurfaceHostApiMethodHandler,
    type PluginSurfaceHostApiV1,
} from './createPluginSurfaceHostApi';
import type { CurrentUiContextAgentEdit, CurrentUiContextAgentEditOutcome, CurrentUiContextMountedEnrichment } from '@/components/appShell/currentUiContext/currentUiContextModel';
import { ActionApprovalRequestCreatedResultSchema } from '@happier-dev/protocol/actions/actionExecutionResult';
import { sameStrictJsonValue } from '@happier-dev/protocol/json/strictJsonValue';
import {
    createPluginSurfaceActionHostApi,
    dispatchPluginSurfaceAction,
    isOwnAccountWork,
    preparePluginSurfaceHostRead,
    readForeignPluginPage,
    type PluginSurfaceActionMountedBinding,
    type PluginSurfaceContributedActionDescriptorResolver,
    type PluginSurfaceContributedActionTransport,
    type PluginSurfaceHostActionExecute,
    type PluginSurfaceMachineHostApiBindings,
} from './pluginSurfaceActionDispatch';
import {
    createPluginSurfaceOpenSurfaceHandler,
    type PluginSurfaceOpenHandler,
} from './openPluginSurface';
import {
    createPluginOpenConnectedAccountsHostApiHandler,
    type PluginOpenConnectedAccountsHandler,
} from './openPluginConnectedAccounts';
import { createPluginContextualResourceReadClient, type PluginSurfaceResourceReadTransport } from './pluginSurfaceResourceRead';
import { createPluginContextualResourceWatchClient, type PluginSurfaceResourceWatchTransport } from './pluginSurfaceResourceWatch';
import { readMountedDatabaseWorkbenchOpenableTarget, type PluginSurfaceOpenableContentBinding, type PluginSurfaceOpenableWorkspaceFile } from './pluginSurfaceOpenableContent';
import {
    createPluginActionInputSelectionHostApiHandler,
} from './pluginActionInputSelectionHostApi';
import type { PluginActionInputSelectionSnapshot } from './pluginActionInputSelectionFacts';
import { createPluginOpenNewSessionHostApiHandler, createPluginOpenSideChatHostApiHandler } from './pluginOpenNewSessionHostApi';
import { useSideChat } from '@/components/sessions/sideChat/SideChatProvider';
import type { MachineDeclarationReadFailure } from '@/sync/ops/machineContributionRegistryProjection';
import { createPluginContributedActionController } from '@/components/plugins/actions/pluginContributedActionController';
import { presentActionInputForm } from '@/components/plugins/actions/presentActionInputForm';
import { createPluginSurfaceSessionHandlers } from './pluginSurfaceSessionState';
import { createPluginSurfaceStoredImageOwner, type PluginStoredImageReadTransport } from './pluginSurfaceStoredImage';
import { createPluginSurfaceLiveStreamOwner } from './pluginSurfaceLiveStream';
import { WidgetFrameBodyNoticeContext, type WidgetFrameBodyNotice, type WidgetFrameBodyNoticeSource } from '@/components/widgets/frame/widgetFrameBodyCaption';

/**
 * The bound surface controller (§3.1).
 *
 * One owner holds the host-API semantics of a mounted plugin surface. Before it
 * existed, every placement re-derived the same behavior for itself: the app-scope
 * right sidebar and the browser panel each built a `PluginUiSurfaceContextV1`
 * literal, each mapped `machineId` + projection generation onto the contributed-
 * action and resource bindings, and each resolved its own default host-ActionSpec
 * executor (one of them a private re-implementation of the canonical lazy front
 * door) — while every other placement supplied nothing at all and therefore
 * mounted a handler-less API that could serve no method but `context`.
 *
 * A placement now supplies only the facts it owns. The controller decides what is
 * installable from them, and the installed set stays factual (UI-D02): a mount
 * that cannot address a machine and an exact occurrence installs no
 * `readResource`, and a mount whose placement owns no destination catalog installs
 * no `openSurface`, so both fail with a typed `unsupported_method` rather than
 * resolving after doing nothing.
 *
 * It is not a registry and it holds no state beyond its own disposal: `isCurrent`
 * is the mount lifetime the placement already had, made observable to the action
 * and resource handlers so an in-flight request cannot settle into a retired
 * surface.
 */

const sameDaemonReachability = (left: MachinePresenceSummary, right: MachinePresenceSummary): boolean =>
    (left.reachability === 'reachable') === (right.reachability === 'reachable');

/** Transport readiness for the exact daemon, independent of declaration admission. */
export function usePluginSurfaceDaemonInteraction(input: Readonly<{
    machineId?: string | null;
    serverId?: string | null;
    accountLifetime?: ServerAccountScopeLifetime | null;
}>): Readonly<{
    endpointOnline: boolean;
    hasAddressedMachine: boolean;
    daemonReachable: boolean;
}> {
    const endpointOnline = useEndpointOnlineVerdict();
    const machineId = typeof input.machineId === 'string' && input.machineId.trim().length > 0
        ? input.machineId
        : null;
    const presence = useMachinePresenceSummary(input.serverId, machineId, input.accountLifetime, sameDaemonReachability);
    const hasAddressedMachine = machineId !== null;
    return {
        endpointOnline,
        hasAddressedMachine,
        daemonReachable: endpointOnline && presence.reachability === 'reachable',
    };
}

/** The identity and environment facts a placement owns about its mount. */
export type BoundPluginSurfaceFacts = Readonly<{
    pluginId: string;
    /** The contribution declaring the surface (its `descriptorId`), not its renderer. */
    contributionId: string;
    surfaceId: string;
    /**
     * The session this mount is scoped to, when its placement owns one. It is part
     * of the surface's identity — the hosted-web bridge matches an incoming envelope
     * against it — so a placement that knows its session must supply it here rather
     * than re-deriving a second identity at its transport.
     */
    sessionId?: string | null;
    /**
     * The exact public target's private lifecycle identity. The controller does
     * not publish this host-private key; it uses it only to retire handlers when
     * a placement moves to a different target under the same mount instance.
     */
    targetAuthorityKey?: string | null;
    surfaceTarget?: import('@happier-dev/protocol/plugins/ui').PluginUiHostApiSurfaceTargetV1;
    placement: PluginUiSurfaceContextV1['placement'];
    platform: PluginUiSurfaceContextV1['platform'];
    channel?: PluginUiChannelV1;
    resourceScope?: readonly PluginUiSurfaceContextV1['resourceScope'][number][];
    /** Daemon addressing. Absent → the daemon-served methods are not installed. */
    machineId?: string | null;
    /** Presentation-only label from the existing machine display projection. */
    machineDisplayName?: string | null;
    /** Machine/Your Home reachability owner, for presentation only. */
    homeMachineAvailability?: HomeMachineAvailability;
    homeMachineOutage?: HomeMachineOutage | null;
    /** The plugin's display name, for sentences that name it. */
    pluginDisplayName?: string | null;
    /** Presentation consumes Administration's decision; absence of a pin is not a decision. */
    executionOriginSelectionKind?: PluginMachineExecutionOriginStateV1['kind'];
    /**
     * Why Administration found no runnable Machine, when it has candidates. `machineDisplayName` names the
     * one Machine that refused (`null` while its name loads); absent when several did.
     */
    executionOriginRefusal?: Readonly<{
        reasons: readonly (PluginMachineOriginRejectionReasonV1 | 'no_materialization')[];
        machineDisplayName?: string | null;
        machineShared?: boolean;
    }>;
    /** The target-read owner's classified failure; it does not establish Machine incapability. */
    daemonConnectionFailure?: Readonly<{
        code: PluginUiHostApiErrorPayloadV1['code'];
        reasonCode: string;
    }> & Pick<PluginUiHostApiErrorPayloadV1, 'layer' | 'phase' | 'retryable'>;
    serverId?: string | null;
    /** Exact occurrence of the plugin that owns this mounted surface. */
    occurrenceId?: string | null;
    /** Admitted Machine supplier lease for transport; never Account caller custody. */
    daemonOccurrenceId?: string | null;
    /** Current Account-rendered surface custody from the Availability projection. */
    accountExecutionOrigin?: PluginUiAccountExecutableOrigin;
    /** The Machines that declare this same page, while none of them is chosen. */
    supplyMachineIds?: readonly string[];
    /** How the host draws this page; inline HTML and declarative pages carry no artifact of their own. */
    rendererKind?: 'reactNative' | 'hostedWeb';
    /**
     * The one CurrentUiContextProvider reader, borrowed at action-dispatch
     * time. A mounted surface never snapshots, stores, or resolves context on
     * its own.
     */
    readCurrentUiContext?: () => CurrentUiContextSnapshotV1 | null | undefined;
    /**
     * Exact producer-stamped materialization for this mounted contribution.
     * The controller carries it only to the daemon action ingress; it never
     * exposes it to renderer input or lets a placement reconstruct it.
     */
    executionOrigin?: PluginMachineExecutionOriginV1 | null;
    /** The same Machine source's retained presentation identity during transport revalidation. */
    machinePresentationOrigin?: PluginMachineExecutionOriginV1 | null;
    /**
     * The selected surface member's canonical Resource admission fact. It is
     * deliberately only a method-shape capability: exact resource identity,
     * static-versus-dynamic membership, and cross-plugin refusal remain with
     * the daemon Resource owner.
     */
    resourceCapability?: PluginUiResourceBindingCapabilityV1;
    /**
     * The exact already-validated context the host owns for this Resource
     * consumer. Instance-bearing mounts use the closed Protocol surface arm;
     * a Composer Session uses its exact Session arm. Singleton mounts omit it.
     */
    resourceContext?: PluginResourceContextV1;
    /** Exact normalized daemon projection for the selected target/generation. */
    pluginProjectionById?: Readonly<Record<string, PluginProjectionEntry>> | null;
    /**
     * Exact normalized projection used only by the Action presentation resolver.
     * It carries no target selection, execution, or mount currentness authority.
     */
    pluginUiProjection?: PluginUiProjectionModel | null;
    /**
     * Exact current raw V2 Action lookup from the mounted UI projection. It is
     * deliberately opaque here: this controller owns no Action catalog or
     * target normalization.
     */
    resolveContributedAction?: PluginSurfaceContributedActionDescriptorResolver;
    /**
     * The one cold-admitted targeted-contribution snapshot for this mounted
     * target. It is a target fact, not an Action catalog: selection stays
     * unavailable when this surface has no exact snapshot.
     */
    targetedContributions?: PluginUiTargetedContributionsV1 | null;
    /** The target read's Machine whose declarations answer was unreadable; selection refuses its Actions with that cause. */
    machineDeclarationReadFailure?: MachineDeclarationReadFailure | null;
    /** Undefined is unknown; a present empty set is producer-complete. */
    resourceDeclarations?: PluginUiProjectionModel['resourcesById'];
    /** Current mounted facts; catalog-only readers may override a subset of the captured facts. */
    readActionInputFacts?: () => Partial<BoundPluginSurfaceFacts>;
    /** Source-owned caller custody, including targets with no selectable Actions. */
    targetSourceCustody?: PluginUiTargetedContributionsV1['target']['sourceCustody'] | null;
    /**
     * The incumbent active Account lifetime captured by the mount. The
     * controller consumes its currentness but never creates or retires it.
     */
    accountLifetime: ActiveServerAccountScopeLifetime | null;
    /**
     * An outer physical mount can lend its existing retirement observation to
     * an embedded child, together with its already-admitted Machine binding
     * when the child has none. This carries no new Account scope, renderer
     * selection, admission, or lifecycle owner.
     */
    parentLifetime?: BoundPluginSurfaceMountLifetime | null;
    /** Live admission of a containing host document; this is not another mount lifetime. */
    isHostCurrent?: () => boolean;
    /**
     * The resolver-stamped ephemeral instance identity. It is intentionally
     * separate from the artifact-qualified durable crash-disable key.
     */
    mountInstanceKey?: PluginUiInstanceKeyV1;
    /**
     * Whether locally served surface semantics are presently admitted. An
     * active Account can still expose placement-local navigation when this is
     * false; a missing Account is the stronger fully inert, fail-closed case.
     */
    interactionEnabled: boolean;
    /**
     * Whether this mount can currently use its exact daemon binding. This is
     * intentionally narrower than local facade admission: a missing machine
     * removes contributed Action/Resource methods without suppressing context,
     * feedback, or host-Action presentation from an otherwise current mount.
     */
    daemonInteractionEnabled: boolean;
    /** Transport fact from usePluginSurfaceDaemonInteraction, independent of mounted Action eligibility. */
    daemonReachable?: boolean;
    /**
     * Told, on this mount's first Machine-owned refusal, how to word it from then on (`undefined` once
     * the Machine answers); a widget frame says it once above the body.
     */
    onMachineUnavailable?: (describe: WidgetFrameBodyNoticeSource) => void;
    /**
     * The hook-owned live form of daemon interaction eligibility. It narrows the already
     * bound daemon handlers during connectivity/projection refresh without
     * becoming a controller identity or lifecycle owner.
     */
    isDaemonInteractionEnabled?: () => boolean;
    /** Positive loading fact from the physical host, distinct from settled unavailability. */
    isDaemonConnectionPending?: () => boolean;
    /** Existing complete-set activation observation, scoped by its incumbent Account owner. */
    readClientExecutableAdmission?: () => PluginUiClientActionAdmission | null;
    subscribeClientExecutableAdmission?: (listener: () => void) => () => void;
    /** Live projection admission narrows interaction without retiring this physical mount. */
    isInteractionEnabled?: () => boolean;
}>;

/** Host-private currentness observation supplied by an incumbent physical mount. */
export type BoundPluginSurfaceMountLifetime = Readonly<{
    isCurrent(): boolean;
    onRetire(cancel: () => void): Readonly<{ dispose(): void }>;
    readAdmittedMachineBinding?: () => ReturnType<typeof resolveDaemonBinding>;
}>;

/**
 * A physical mount may derive one exact semantic handler bundle only after the
 * controller has established its single currentness predicate. The controller
 * still owns Host API assembly, installed-method negotiation, and retirement;
 * this factory never creates another facade, lifecycle, or transport.
 */
export type BoundPluginSurfaceMountedHostApiHandlersFactory = (input: Readonly<{
    isCurrent: () => boolean;
}>) => Readonly<{
    handlers: PluginSurfaceHostApiHandlers;
    /**
     * Exact controller-bound publication data. The controller parses and
     * qualifies the public request before it reaches this private capability.
     */
    currentUiContext?: BoundPluginSurfaceCurrentUiContextPublication;
    /**
     * Runs only from the controller hook's committed-effect lifecycle. A
     * factory executes while React renders, so external registration here
     * would leak an abandoned render into a host-owned store.
     */
    activate?: () => void;
    /**
     * Host-private current-UI focus fact for this exact mounted bundle. It is
     * data pushed after commit, never an author callback or store predicate.
     */
    setCurrentUiContextEligibility?: (eligible: boolean) => void;
    dispose?: () => void;
}>;

/**
 * The provider-local mount record capability. It carries no callback or
 * executable dispatcher: semantic commands remain opaque to the snapshot.
 */
export type BoundPluginSurfaceCurrentUiContextPublication = Readonly<{
    publish: (enrichment: CurrentUiContextMountedEnrichment | null) => boolean;
    clear: () => void;
    restore: () => boolean;
    dispose: () => void;
}>;

/**
 * The extras a placement — and only a placement — can supply. Everything here is
 * a fact about the host around the surface, never a pre-composed API.
 */
export type BoundPluginSurfaceBinding = Readonly<{
    /** The page-location owner's classification of its rendered route echo. */
    isCurrentUiContextLocationOwned?: () => boolean;
    /** Names the one thing the surface says it shows (its published entity), or `null` when it names none. */
    onCurrentEntityLabel?: (label: string | null) => void;
    /** Read synchronously at invocation, before asynchronous form admission. */
    readActionInputAnchor?: () => PopoverAnchor | undefined;
    /** Revalidation is read-only unless an actual operation records the existing last-use hint. */
    isExecutionOriginCurrent?: (options?: Readonly<{ recordUse?: boolean }>) => boolean;
    /**
     * The host-ActionSpec front door. Defaults to the canonical lazily-resolved
     * `ActionExecutor.execute`, so ActionsSettings enablement and approval routing
     * always apply.
     */
    executeHostAction?: PluginSurfaceHostActionExecute;
    /** The message box this surface is shown in, stamped by that message box. */
    mountedComposer?: ComposerRefV1;
    /** Page controls retain their own column while an embedded detail borrows shell chrome. */
    scopeActionOwner?: import('@/sync/ops/actions/scopeActionFamily').MountedScopeActionOwner;
    /** EU-5a: the placement's own destination selector. Absent → uninstalled. */
    openSurface?: PluginSurfaceOpenHandler;
    resourceNavigation?: import('@/utils/url/openResource').OpenResourceContext['navigation'];
    /** Happier-owned semantic navigation to Connected Accounts. */
    openConnectedAccounts?: PluginOpenConnectedAccountsHandler;
    /** Transport overrides for the daemon boundary (tests). */
    executeContributedAction?: PluginSurfaceContributedActionTransport;
    /** Existing mounted approval presentation, independent of the parent result. */
    onApprovalPending?: (registration: ActionApprovalRegistration) => void;
    readResource?: PluginSurfaceResourceReadTransport;
    readStoredImage?: PluginStoredImageReadTransport;
    watchResource?: Partial<PluginSurfaceResourceWatchTransport>;
    /** The selected workspace-file viewer's exact opaque host binding. */
    openableContent?: PluginSurfaceOpenableContentBinding;
    /** The selected path viewer's private file handoff for Action-backed editing. */
    openableWorkspaceFile?: PluginSurfaceOpenableWorkspaceFile;
    /** Exact semantic handlers supplied by this physical mount's canonical owner. */
    mountedHostApiHandlers?: PluginSurfaceHostApiHandlers;
    /** Retires the mounted semantic handlers with this controller's lifecycle. */
    disposeMountedHostApiHandlers?: () => void;
    /**
     * Derives mounted semantic handlers from this controller's one lifecycle.
     * Opaque file viewers deliberately never invoke it because their selected
     * content binding is the complete factual host-method ceiling.
     */
    createMountedHostApiHandlers?: BoundPluginSurfaceMountedHostApiHandlersFactory;
}>;

export type BoundPluginSurfaceController = Readonly<{
    openableSqliteTarget?: ReturnType<typeof readMountedDatabaseWorkbenchOpenableTarget>;
    readAdmittedMachineBinding?: BoundPluginSurfaceMountLifetime['readAdmittedMachineBinding'];
    /** Published Machine access narrows Actions while Resources stay readable. */
    actionsReadOnly?: boolean;
    /** The one exact surface context for this mount. */
    surfaceContext: PluginUiSurfaceContextV1;
    hostApi: PluginSurfaceHostApiV1;
    /** Private declaration-aware facade over the shared Resource owner. */
    resourceStore?: PluginUiResourceStore;
    /** Host-only physical controls; public requests can never invoke their press entry. */
    actionControls?: PluginSurfaceActionControls;
    /** Reconcile representation updates under this physical caller's authority. */
    updateMountedBindings?: (input: Readonly<{
        createMountedHostApiHandlers?: BoundPluginSurfaceMountedHostApiHandlersFactory;
        openConnectedAccounts?: PluginOpenConnectedAccountsHandler;
    }>) => boolean;
    /** Private approved descriptor; it never enters the public subscription result. */
    readLiveStreamViewing: (subscriptionId: string) => import('@happier-dev/protocol/daemon/pluginCaptureSources').DaemonPluginUiCaptureSourceDescriptorV1 | null;
    /**
     * The host API method snapshot consumed by existing host-local controls.
     * Renderer admission uses `admissionMethods` so temporary daemon
     * availability changes cannot de-admit an established same-target surface.
     */
    installedMethods: readonly PluginUiHostMethodV1[];
    /**
     * The canonical host API's structural admission set. It excludes transient
     * availability narrowing but still clears when this mount retires.
     */
    admissionMethods: readonly PluginUiHostMethodV1[];
    /**
     * True when the canonical facade can be delivered, including a factual
     * context-only method set. Renderer offline presentation remains a separate
     * transport/admission decision at the mounted host.
     */
    interactive: boolean;
    /** The same current daemon admission used by contributed Action dispatch, without recording use. */
    canInteractWithDaemon: () => boolean;
    /** The widget-frame sentence for a Machine that cannot answer; undefined while it can, or is still connecting. */
    describeUnreachableMachine?: () => WidgetFrameBodyNotice | undefined;
    /** The exact caller binding consumed by dispatch, independent of daemon reachability. */
    isRequesterAdmitted: () => boolean;
    /**
     * EU-4b: observe the live resource invalidations this mount's
     * `watchResource` handler produces. The transport publishes here; the
     * surface's own transport adapter republishes into the ONE subscription
     * registry it already owns, so no second registry exists.
     */
    subscribeResourceInvalidations: (
        listener: (event: PluginUiResourceSubscriptionEventV1) => void,
    ) => () => void;
    /**
     * Host-side declarative renderers use the same mounted facade as every
     * transported author request. This is deliberately an adapter over
     * `hostApi.handleRequest`, not another action dispatcher or currentness
     * owner.
     */
    dispatchAction: (
        action: PluginUiMountedActionReferenceV1,
        input?: PluginUiJsonValueV1,
    ) => Promise<PluginUiJsonValueV1>;
    /**
     * Declarative Composer effects use the same mounted Host API facade as
     * SDK clients. The caller supplies only an already-host-stamped Composer
     * ref and canonical transaction; this adapter creates no Composer owner.
     */
    applyComposer: (
        ref: ComposerRefV1,
        transaction: ComposerTransactionV1,
    ) => Promise<PluginUiJsonValueV1>;
    /**
     * Declarative collection commands use the same mounted facade for a
     * qualified surface destination. The Protocol handler remains the one
     * parser/currentness owner; this only constructs its canonical envelope.
     */
    openSurface: (
        destination: PluginContributionIdentityV1,
    ) => Promise<PluginUiJsonValueV1>;
    /**
     * Host-owned native/declarative widget-area controls. Public plugin code uses
     * hostApi instead; both paths share declared-area admission and mount lifetime.
     */
    widgetArea?: (
        request: PluginUiWidgetAreaRequestV1,
        options?: Readonly<{ signal?: AbortSignal }>,
    ) => Promise<PluginUiJsonValueV1>;
    /**
     * Host-internal mount predicate for an adapter that must avoid delivering a
     * late response. It is not exposed through the public plugin Host API.
     */
    isCurrent: () => boolean;
    /**
     * Lets an embedded physical child observe this controller's existing
     * lifetime. It is intentionally host-private and emits only retirement;
     * the parent remains the sole lifecycle owner.
     */
    onRetire: BoundPluginSurfaceMountLifetime['onRetire'];
    /**
     * Synchronously fences this exact mount without invoking teardown that can
     * schedule React state. The owner performs full disposal in a safe phase.
     */
    retire: () => void;
    /** Idempotent. Retires what the mount put in front of the user and fences in-flight work. */
    dispose: () => void;
    /**
     * Host-private post-commit activation for a mounted semantic bundle. It is
     * absent unless the exact controller factory provided one.
     */
    activateMountedHostApiHandlers?: () => void;
    /**
     * Host-private current-UI focus update for this exact controller. A
     * retired controller ignores it; no plugin payload crosses this seam.
     */
    setCurrentUiContextEligibility?: (eligible: boolean) => void;
    /** Hides only this exact current mount's enrichment; retirement disposes it. */
    clearCurrentUiContext: () => void;
}>;

const EMPTY_RESOURCE_SCOPE: readonly PluginUiSurfaceContextV1['resourceScope'][number][] = Object.freeze([]);
const NOOP_MOUNT_RETIREMENT = Object.freeze({ dispose(): void {} });

function isDaemonOwnedPluginSurfaceMethod(method: PluginUiHostMethodV1): boolean {
    // Openable stat/read use the File opener's concrete host binding, whose own
    // target/transport reports availability independently of the plugin daemon.
    return method === 'watchLiveStream' || method === 'readStoredImage' || method === 'readResource' || method === 'watchResource'
        || method === 'downloadFile';
}

export function resolveBoundPluginSurfaceContext(
    facts: BoundPluginSurfaceFacts,
): PluginUiSurfaceContextV1 {
    return {
        pluginId: facts.pluginId,
        contributionId: facts.contributionId,
        surfaceId: facts.surfaceId,
        ...(typeof facts.sessionId === 'string' && facts.sessionId.trim().length > 0
            ? { sessionId: facts.sessionId }
            : {}),
        placement: facts.placement,
        platform: facts.platform,
        channel: facts.channel ?? 'internal',
        resourceScope: [...(facts.resourceScope ?? EMPTY_RESOURCE_SCOPE)],
        diagnostics: [],
    };
}

/**
 * Resource snapshots require the supplying Machine's exact occurrence. Action
 * transport is selected independently; its dispatcher resolves the contributor.
 *
 * Caller provenance is deliberately not part of this transport binding. A local
 * host Action remains locally executable while the daemon is unavailable, but a
 * mounted plugin caller separately retains the source that made the surface
 * current. Account custody never substitutes for the supplying Machine's lease.
 */
function resolveDaemonBinding(facts: BoundPluginSurfaceFacts): Readonly<{
    machineId: string;
    serverId: string | null;
    expectedOccurrenceId: string;
}> | null {
    const machineId = typeof facts.machineId === 'string' && facts.machineId.trim().length > 0
        ? facts.machineId
        : null;
    const occurrenceId = (facts.daemonOccurrenceId ?? (facts.accountExecutionOrigin ? undefined : facts.occurrenceId))?.trim();
    if (!machineId) {
        return facts.parentLifetime?.readAdmittedMachineBinding?.() ?? null;
    }
    if (!occurrenceId) {
        return null;
    }
    return {
        machineId,
        serverId: facts.serverId ?? null,
        expectedOccurrenceId: occurrenceId,
    };
}

/**
 * One exact mounted-caller gate, independent from daemon reachability. This is
 * provenance for an actual plugin surface, not transport state: consumers must
 * not fabricate it from a plugin id or downgrade a mounted request to host
 * presentation when the daemon disappears.
 */
function resolvePluginSurfaceCallerBinding(
    facts: BoundPluginSurfaceFacts,
): PluginSurfaceActionMountedBinding | null {
    if (facts.accountExecutionOrigin) {
        const selected = readCurrentAccountSurfaceSelection(facts);
        return selected ? Object.freeze({
            pluginId: facts.pluginId, pluginVersion: selected.manifest.version,
            contributionLocalId: facts.contributionId, occurrenceId: selected.custodyId,
            sourceCustody: selected.sourceCustody,
        }) : null;
    }
    const machineId = typeof facts.machineId === 'string' && facts.machineId.trim().length > 0
        ? facts.machineId
        : null;
    const occurrenceId = facts.occurrenceId?.trim();
    const materializationRef = facts.executionOrigin && 'materializationRef' in facts.executionOrigin
        ? facts.executionOrigin.materializationRef : undefined;
    const sourceRef = facts.executionOrigin && 'sourceRef' in facts.executionOrigin ? facts.executionOrigin.sourceRef : undefined;
    if (
        !machineId
        || !occurrenceId
        || (materializationRef !== undefined && (
            materializationRef.pluginId !== facts.pluginId
            || materializationRef.machineId !== machineId
        ))
        || (sourceRef !== undefined && (sourceRef.pluginId !== facts.pluginId || sourceRef.machineId !== machineId))
    ) {
        return null;
    }
    return Object.freeze({
        pluginId: facts.pluginId,
        contributionLocalId: facts.contributionId,
        occurrenceId,
        ...(materializationRef === undefined ? {} : { materializationRef }),
        ...(sourceRef === undefined ? {} : { sourceCustody: sourceRef.sourceCustody }),
    });
}

type PluginPageOriginFacts = Pick<BoundPluginSurfaceFacts, 'accountExecutionOrigin' | 'machineId' | 'supplyMachineIds' | 'rendererKind' | 'pluginId' | 'accountLifetime'>;

/** Whether another person's computer supplied the code of the page these facts mount. */
export function isMountedPluginPageForeign(facts: PluginPageOriginFacts): boolean {
    return readForeignPluginPage(resolvePluginSurfacePageOrigin(facts), facts.accountLifetime?.scope) !== undefined;
}

/** Whose computer this mount's page comes from: the Account's own plugin selection, or the Machine that supplies it. */
function resolvePluginSurfacePageOrigin(facts: PluginPageOriginFacts): PluginSurfacePageOrigin {
    if (facts.accountExecutionOrigin) return { kind: 'account' };
    return { kind: 'machine', machineId: facts.machineId ?? null,
        get supplyMachineIds() { return facts.supplyMachineIds; }, hasOwnCode: () => mountsOwnPageCode(facts) };
}

/** A page placed on a computer still runs the App's or the Account's own version when that is what the host mounts. */
function mountsOwnPageCode(facts: PluginPageOriginFacts): boolean {
    // Native code runs only when it is the person's own (`awaitOwnPluginCode`).
    if (facts.rendererKind === 'reactNative') return true;
    if (facts.rendererKind !== 'hostedWeb' || !facts.accountLifetime) return false;
    const { accountProjection, selectedProjection } = readCurrentPluginUiRendererProjection(facts.accountLifetime.scope);
    const pages = Object.values(selectedProjection?.hostedWebById ?? {}).filter(entry => entry.pluginId === facts.pluginId);
    // An older page without its own artifact is served by the computer itself.
    return Boolean(accountProjection?.installedPackagesById[facts.pluginId]) && pages.length > 0
        && pages.every(entry => entry.generatedV2 === true && readPluginUiContributionOrigin(entry) === null);
}

function readCurrentAccountSurfaceSelection(facts: BoundPluginSurfaceFacts) {
    const origin = facts.accountExecutionOrigin;
    const lifetime = facts.accountLifetime;
    if (!origin || !lifetime?.isCurrent() || origin.accountId !== lifetime.scope.accountId
        || !areServerProfileIdentifiersEquivalent(origin.serverId, lifetime.scope.serverId)
        || origin.custodyId !== facts.occurrenceId) return null;
    const selected = readPluginAccountAvailability(lifetime.scope).readCurrentAccountExecution(facts.pluginId);
    return selected.kind === 'available' && selected.custodyId === origin.custodyId
        && pluginSourceCustodyV1Equal(selected.sourceCustody, origin.sourceCustody) ? selected : null;
}

function readMachineAuthorityKey(facts: BoundPluginSurfaceFacts): string {
    return stableJsonStringify([facts.machineId ?? null, facts.daemonOccurrenceId ?? null, facts.executionOrigin ?? null]);
}

function readMachineResourceBindingIdentity(facts: BoundPluginSurfaceFacts) {
    return [readMachineAuthorityKey(facts), !facts.machineId ? resolveDaemonBinding(facts) : null,
        serializeBoundPluginSurfaceResourceContext(facts.resourceContext)];
}

function readMachineBindingsKey(facts: BoundPluginSurfaceFacts, identity = readMachineResourceBindingIdentity(facts)): string {
    return stableJsonStringify([...identity, facts.resourceCapability?.readable === true, facts.resourceCapability?.dynamic === true,
        // A page that turns out to be the person's own also reads their Account Resources.
        isMountedPluginPageForeign(facts)]);
}

/** The mount still belongs to the Machine that supplied `origin`, whether that Machine is in reach or not. */
function isSameMachineSupply(facts: BoundPluginSurfaceFacts, origin: BoundPluginSurfaceFacts['executionOrigin']): boolean {
    const current = facts.executionOrigin ?? facts.machinePresentationOrigin;
    return Boolean(current && origin && arePluginMachineExecutionOriginsEqual(current, origin));
}

/** The Machine that supplied `origin` is out of reach, not replaced: the page it supplied is still the one on screen. */
function isMachineSupplyOutOfReach(facts: BoundPluginSurfaceFacts, origin: BoundPluginSurfaceFacts['executionOrigin']): boolean {
    return !facts.executionOrigin && !facts.daemonOccurrenceId && isSameMachineSupply(facts, origin);
}

function createBoundPluginSurfaceActionDispatcher(input: Readonly<{
    surfaceContext: PluginUiSurfaceContextV1;
    hostApi: PluginSurfaceHostApiV1;
}>): (...args: [...Parameters<BoundPluginSurfaceController['dispatchAction']>, options?: PluginSurfaceHostApiRequestOptions])
    => ReturnType<BoundPluginSurfaceController['dispatchAction']> {
    let requestSequence = 0;
    return (action, actionInput, options) => {
        requestSequence += 1;
        const payload: PluginUiExecuteActionRequestV1 = {
            action,
            ...(actionInput === undefined ? {} : { input: actionInput }),
        };
        const request: PluginUiHostApiRequestEnvelopeV1 = {
            version: 1,
            requestId: `bound-surface-action:${requestSequence}`,
            surface: input.surfaceContext,
            method: 'executeAction',
            payload,
        };
        return Promise.resolve(input.hostApi.handleRequest(request, options));
    };
}

function createBoundPluginSurfaceComposerApplyDispatcher(input: Readonly<{
    surfaceContext: PluginUiSurfaceContextV1;
    hostApi: PluginSurfaceHostApiV1;
}>): BoundPluginSurfaceController['applyComposer'] {
    let requestSequence = 0;
    return (ref, transaction) => {
        requestSequence += 1;
        const payload: PluginUiApplyComposerRequestV1 = PluginUiApplyComposerRequestV1Schema.parse({
            ref,
            transaction,
        });
        const request: PluginUiHostApiRequestEnvelopeV1 = {
            version: 1,
            requestId: `bound-surface-composer-apply:${requestSequence}`,
            surface: input.surfaceContext,
            method: 'applyComposer',
            payload: PluginUiJsonValueV1Schema.parse(payload),
        };
        return Promise.resolve(input.hostApi.handleRequest(request));
    };
}

function createBoundPluginSurfaceOpenDispatcher(input: Readonly<{
    surfaceContext: PluginUiSurfaceContextV1;
    hostApi: PluginSurfaceHostApiV1;
}>): BoundPluginSurfaceController['openSurface'] {
    let requestSequence = 0;
    return (destination) => {
        requestSequence += 1;
        const request: PluginUiHostApiRequestEnvelopeV1 = {
            version: 1,
            requestId: `bound-surface-open:${requestSequence}`,
            surface: input.surfaceContext,
            method: 'openSurface',
            // Keep the row command envelope fixed. Context, Account data and
            // author-provided row JSON belong to their canonical owners.
            payload: {
                destination: {
                    pluginId: destination.pluginId,
                    localId: destination.localId,
                },
            },
        };
        return Promise.resolve(input.hostApi.handleRequest(request));
    };
}

function createBoundPluginSurfaceWidgetAreaDispatcher(input: Readonly<{
    surfaceContext: PluginUiSurfaceContextV1;
    hostApi: Pick<PluginSurfaceHostApiV1, 'handleRequest'>;
}>): NonNullable<BoundPluginSurfaceController['widgetArea']> {
    let requestSequence = 0;
    return (payload, options) => {
        requestSequence += 1;
        const request: PluginUiHostApiRequestEnvelopeV1 = {
            version: 1,
            requestId: `bound-surface-widget-area:${requestSequence}`,
            surface: input.surfaceContext,
            method: 'widgetArea',
            payload,
        };
        return Promise.resolve(input.hostApi.handleRequest(request, options?.signal ? { signal: options.signal } : undefined));
    };
}

type PublishedAgentEdit = NonNullable<PluginUiContextEnrichmentV1['agentEdit']>;

type NormalizeCurrentUiContextPublicationResult =
    | Readonly<{ ok: true; enrichment: CurrentUiContextMountedEnrichment | null; agentEdit?: PublishedAgentEdit }>
    | Readonly<{ ok: false }>;

/**
 * The protocol request is the only author-input parser. This controller then
 * qualifies local semantic references once, while deliberately leaving Action
 * execution and destination navigation with their existing semantic owners.
 */
function normalizeCurrentUiContextPublication(input: Readonly<{
    pluginId: string;
    payload: unknown;
}>): NormalizeCurrentUiContextPublicationResult {
    const parsed = PluginUiPublishCurrentUiContextRequestV1Schema.safeParse(input.payload);
    if (!parsed.success) return { ok: false };
    const enrichment = parsed.data.enrichment;
    if (enrichment === null) return { ok: true, enrichment: null };

    const commands: Array<NonNullable<CurrentUiContextMountedEnrichment['commands']>[number]> = [];
    for (const declaration of enrichment.commands ?? []) {
        const command = normalizePluginUiSemanticCommandV1({
            pluginId: input.pluginId,
            command: declaration.command,
        });
        if (command === null) return { ok: false };
        commands.push(Object.freeze({
            title: declaration.title,
            ...(declaration.description === undefined ? {} : { description: declaration.description }),
            ...(declaration.actionInputKeys === undefined ? {} : { actionInputKeys: declaration.actionInputKeys }),
            command,
        }));
    }
    return Object.freeze({
        ok: true as const,
        enrichment: Object.freeze({
            ...(enrichment.recordRef ? { recordRef: {
                kind: `${input.pluginId}/${enrichment.recordRef.kind}`, id: enrichment.recordRef.id,
            } } : {}),
            ...(enrichment.entity === undefined ? {} : { entity: enrichment.entity }),
            ...(enrichment.detail === undefined ? {} : { detail: enrichment.detail }),
            ...(enrichment.commands === undefined ? {} : { commands: Object.freeze(commands) }),
        }),
        ...(enrichment.agentEdit === undefined ? {} : { agentEdit: enrichment.agentEdit }),
    });
}

/** The controller owns this Host API method; mounted bundles cannot bypass it. */
function omitControllerOwnedHostApiHandlers(
    handlers: PluginSurfaceHostApiHandlers | undefined,
): PluginSurfaceHostApiHandlers | undefined {
    if (!handlers) return handlers;
    const {
        publishCurrentUiContext: _ignoredCurrentUiContext,
        watchCurrentUiAction: _ignoredCurrentUiAction,
        openSideChat: _ignoredOpenSideChat,
        openConnectedAccounts: _ignoredConnectedAccounts,
        watchLiveStream: _ignoredLiveStream,
        watchPresence: _ignoredPresence,
        actionControl: _ignoredActionControl,
        ...retained
    } = handlers;
    return retained;
}

export function createBoundPluginSurfaceController(input: Readonly<{
    facts: BoundPluginSurfaceFacts;
    binding?: BoundPluginSurfaceBinding;
    sideChat?: ReturnType<typeof useSideChat>;
}>): BoundPluginSurfaceController {
    const surfaceContext = resolveBoundPluginSurfaceContext(input.facts);
    const interactionOccurrenceId = input.facts.occurrenceId?.trim() || null;
    // The mounted contribution owns the only exact requester provenance for
    // app-scope confirmation. A context-only surface with no exact occurrence
    // cannot mint one, so confirmation remains unavailable there.
    const interactionRequester = interactionOccurrenceId
        ? Object.freeze({
            pluginId: input.facts.pluginId,
            contributionId: input.facts.contributionId,
            occurrenceId: interactionOccurrenceId,
            invocationId: input.facts.surfaceId,
        })
        : null;
    // The controller is the one mount-lifetime owner for every renderer. Even a
    // context-only/inert mount must retire its facade before a replacement
    // Account, generation, or instance can receive requests.
    let retired = false;
    const retirementListeners = new Set<() => void>();
    const onRetire: BoundPluginSurfaceMountLifetime['onRetire'] = (cancel) => {
        if (typeof cancel !== 'function') return NOOP_MOUNT_RETIREMENT;
        if (retired) {
            try {
                cancel();
            } catch {
                // A child observer cannot prevent its already-retired parent
                // from completing teardown.
            }
            return NOOP_MOUNT_RETIREMENT;
        }
        let removed = false;
        retirementListeners.add(cancel);
        return Object.freeze({
            dispose(): void {
                if (removed) return;
                removed = true;
                retirementListeners.delete(cancel);
            },
        });
    };
    const notifyRetirement = (): void => {
        const listeners = [...retirementListeners];
        retirementListeners.clear();
        for (const cancel of listeners) {
            try {
                cancel();
            } catch {
                // Parent retirement is best-effort per observer; it must not
                // leave later observers or the new mount blocked.
            }
        }
    };
    // The shared active Account lifetime is the sole Account-currentness
    // authority. A mount without one is not an implicit process-wide lifetime:
    // it cannot advertise handlers or accept a request until a real Account
    // scope mounts it.
    const accountLifetime = input.facts.accountLifetime;
    const parentLifetime = input.facts.parentLifetime ?? null;
    const accountActiveAtConstruction = accountLifetime?.isCurrent() === true;
    const parentActiveAtConstruction = parentLifetime?.isCurrent() !== false && input.facts.isHostCurrent?.() !== false;
    const isCurrent = (): boolean => !retired
        && accountLifetime?.isCurrent() === true
        && parentLifetime?.isCurrent() !== false
        && input.facts.isHostCurrent?.() !== false
        && (!input.facts.accountExecutionOrigin || readCurrentAccountSurfaceSelection(input.facts) !== null);
    const isInteractionCurrent = (): boolean => isCurrent()
        && (input.facts.isInteractionEnabled?.() ?? input.facts.interactionEnabled);
    const binding = input.binding;
    let mountedOpenConnectedAccounts = binding?.openConnectedAccounts;
    let openConnectedAccounts = mountedOpenConnectedAccounts
        ? createPluginOpenConnectedAccountsHostApiHandler(
            mountedOpenConnectedAccounts,
            isCurrent,
        )
        : undefined;
    const openableSqliteTarget = readMountedDatabaseWorkbenchOpenableTarget({
        pluginId: surfaceContext.pluginId, target: input.facts.surfaceTarget,
        account: accountLifetime?.scope, binding: binding?.openableContent,
    });
    const opaqueOpenableContent = openableSqliteTarget ? undefined : binding?.openableContent;
    const isOpenableContentViewer = opaqueOpenableContent !== undefined;
    if (!accountActiveAtConstruction || !parentActiveAtConstruction) {
        const hostApi = createPluginSurfaceHostApi({
            surfaceContext,
            // Missing/retired Account scope is a stronger refusal than a
            // disconnected daemon: it cannot expose even placement-local
            // navigation because there is no mounted Account authority to
            // retire the facade with.
            isCurrent,
            handlers: {},
        });
        const dispatchAction = createBoundPluginSurfaceActionDispatcher({ surfaceContext, hostApi });
        const applyComposer = createBoundPluginSurfaceComposerApplyDispatcher({ surfaceContext, hostApi });
        const openSurface = createBoundPluginSurfaceOpenDispatcher({ surfaceContext, hostApi });
        const widgetArea = createBoundPluginSurfaceWidgetAreaDispatcher({ surfaceContext, hostApi });
        let accountRetirement: Readonly<{ dispose(): void }> | undefined;
        let parentRetirement: Readonly<{ dispose(): void }> | undefined;
        let disposed = false;
        const retire = (): void => {
            if (retired) return;
            retired = true;
        };
        const dispose = (): void => {
            if (disposed) return;
            disposed = true;
            retire();
            notifyRetirement();
            accountRetirement?.dispose();
            parentRetirement?.dispose();
            hostApi.dispose?.();
        };
        accountRetirement = accountLifetime?.onRetire(dispose);
        if (retired) accountRetirement?.dispose();
        parentRetirement = parentLifetime?.onRetire(dispose);
        if (retired) parentRetirement?.dispose();
        return Object.freeze({
            surfaceContext,
            hostApi,
            installedMethods: hostApi.installedMethods,
            get admissionMethods(): readonly PluginUiHostMethodV1[] {
                return hostApi.admissionMethods;
            },
            // `interactive` controls delivery of the canonical facade. A
            // context-only set remains useful because it preserves the exact
            // public context and typed refusal for omitted methods; the mounted
            // host separately keeps an offline exact target presentation-inert.
            interactive: hostApi.installedMethods.length > 0,
            canInteractWithDaemon: () => false,
            isRequesterAdmitted: () => false,
            // This context-only facade never admits capture viewings.
            readLiveStreamViewing: () => null,
            subscribeResourceInvalidations: () => () => {},
            dispatchAction,
            applyComposer,
            openSurface,
            widgetArea,
            isCurrent,
            onRetire,
            retire,
            dispose,
            clearCurrentUiContext: () => {},
        });
    }

    // Semantic mount handlers are derived only after this controller owns the
    // exact Account/parent/retirement predicate. The selected workspace-file
    // viewer bypasses this path entirely; its opaque binding remains its full
    // method ceiling rather than acquiring a generic semantic capability.
    let mountedHandlerFactory = binding?.createMountedHostApiHandlers;
    let mountedHandlerBundle = isOpenableContentViewer
        ? undefined
        : mountedHandlerFactory?.({ isCurrent: isInteractionCurrent });
    let currentUiContextEnrichment: CurrentUiContextMountedEnrichment | null = null;
    let currentUiContextEligible = false;
    const mountLifetime = new AbortController();
    let mountedHandlersActivated = false;
    let currentUiActionSubscription: PluginSurfaceHostApiRequestOptions['currentUiActionSubscription'];
    const watchCurrentUiAction: PluginSurfaceHostApiMethodHandler = (_request, options) => {
        const subscription = options?.currentUiActionSubscription;
        if (!subscription || !isInteractionCurrent()) return createPluginSurfaceHostApiError('unavailable', [
            'plugin_current_ui_action_subscription_unavailable',
        ]);
        currentUiActionSubscription = subscription;
        subscription.retain(() => {
            if (currentUiActionSubscription === subscription) currentUiActionSubscription = undefined;
        });
        return null;
    };
    // Whose turn last ran each Action here. An edit keeps its Session when another Action settles before the surface publishes it.
    const lastCallerByAction = new Map<string, string | null>();
    let agentEdit: Readonly<{ published: PublishedAgentEdit; offer: CurrentUiContextAgentEdit }> | undefined;
    // The surface's own Action reverses its edit, run as this person; the Action's revision check is the
    // only judge of a newer change. Its settlement returns the way the agent's own edit did.
    const runAgentEdit = async (direction: 'undo' | 'redo'): Promise<CurrentUiContextAgentEditOutcome> => {
        const deliver = currentUiContextEnrichment?.onActionResult;
        if (!agentEdit || !deliver || agentEdit.published.state !== (direction === 'undo' ? 'applied' : 'undone')) return 'unavailable';
        const { published, offer: { sessionId } } = agentEdit;
        const result = await dispatchStructuredAction({ pluginId: surfaceContext.pluginId, localId: published.action }, published.input);
        const failure = readPluginSurfaceActionFailure(result);
        if (failure?.errorCode === 'version_mismatch') return 'stale';
        if (failure) {
            const { presentActionExecutionFailure } = await import('@/sync/ops/actions/resolveActionExecutionFailureMessage');
            return { refused: presentActionExecutionFailure(failure,
                t('artifacts.browser.proposal.actionFailed'), { pluginId: surfaceContext.pluginId }).reason };
        }
        if (ActionApprovalRequestCreatedResultSchema.safeParse(result).success) return 'approvalRequested';
        deliver({ action: published.action, input: published.input, result }, sessionId);
        return 'done';
    };
    const offerAgentEdit = (published: PublishedAgentEdit | undefined): CurrentUiContextAgentEdit | undefined => {
        // Selection and tool changes republish the same edit; it keeps its offer and its Session.
        if (published && agentEdit && sameStrictJsonValue(agentEdit.published, published)) return agentEdit.offer;
        const sessionId = published ? lastCallerByAction.get(published.action) ?? null : null;
        agentEdit = published && sessionId !== null ? { published, offer: Object.freeze({
            sessionId, state: published.state, title: published.title,
            ...(published.detail === undefined ? {} : { detail: published.detail }),
            undo: () => runAgentEdit('undo'), redo: () => runAgentEdit('redo'),
        }) } : undefined;
        return agentEdit?.offer;
    };
    const publishCurrentUiContext = (request: PluginUiHostApiRequestEnvelopeV1): PluginUiJsonValueV1 => {
        const normalized = normalizeCurrentUiContextPublication({
            pluginId: surfaceContext.pluginId,
            payload: request.payload,
        });
        if (!normalized.ok) {
            return createPluginSurfaceHostApiError('invalid_payload', [
                'plugin_current_ui_context_payload_invalid',
            ]);
        }
        const record = normalized.enrichment?.recordRef;
        const subscription = currentUiActionSubscription;
        const offeredEdit = record && subscription ? offerAgentEdit(normalized.agentEdit) : undefined;
        const enrichment = normalized.enrichment && record && subscription ? {
            ...normalized.enrichment,
            ...(offeredEdit ? { agentEdit: offeredEdit } : {}),
            onActionResult: (event: Parameters<typeof subscription.publish>[0], sessionId: string | null) => {
                const mountedRecord = currentUiContextEnrichment?.recordRef;
                if (!isInteractionCurrent() || currentUiActionSubscription !== subscription
                    || mountedRecord?.kind !== record.kind || mountedRecord.id !== record.id) return;
                lastCallerByAction.set(event.action, sessionId);
                subscription.publish(event);
            },
        } : normalized.enrichment;
        if (!mountedHandlerBundle?.currentUiContext?.publish(enrichment)) {
            return createPluginSurfaceHostApiError('unavailable', [
                'plugin_current_ui_context_unavailable',
            ]);
        }
        currentUiContextEnrichment = enrichment;
        return null;
    };
    // A mounted bundle may contribute other semantic handlers, but only this
    // controller parses/qualifies `publishCurrentUiContext`. Dropping a legacy
    // supplied handler closes the otherwise competing publication path.
    const bindingMountedHostApiHandlers = omitControllerOwnedHostApiHandlers(
        binding?.mountedHostApiHandlers,
    );
    const openSideChat = input.sideChat && accountLifetime && !isOpenableContentViewer
        ? createPluginOpenSideChatHostApiHandler({
            sideChat: input.sideChat, accountLifetime, pluginId: surfaceContext.pluginId,
            contributionLocalId: input.facts.contributionId, lifetimeSignal: mountLifetime.signal,
            isCurrent: isInteractionCurrent,
            readRecordRef: () => currentUiContextEligible ? currentUiContextEnrichment?.recordRef : undefined,
        }) : undefined;
    const readMountedHostApiHandlers = (): PluginSurfaceHostApiHandlers => ({
        ...bindingMountedHostApiHandlers,
        ...omitControllerOwnedHostApiHandlers(mountedHandlerBundle?.handlers),
        ...(mountedHandlerBundle?.currentUiContext ? { publishCurrentUiContext, watchCurrentUiAction } : {}),
        ...(openSideChat ? { openSideChat } : {}),
        ...(openConnectedAccounts ? { openConnectedAccounts } : {}),
    });
    const disposeMountedBundle = () => {
        // Retire the exact current-UI record before arbitrary mounted
        // presentation cleanup. This is the controller's synchronous
        // currentness boundary, not a provider-side watcher.
        mountedHandlerBundle?.currentUiContext?.dispose();
        mountedHandlerBundle?.dispose?.();
    };
    const disposeMountedHostApiHandlers = () => {
        disposeMountedBundle();
        binding?.disposeMountedHostApiHandlers?.();
    };
    // Factories run while React renders. Keep their optional activation and
    // focus updates attached to this controller, then let the hook below call
    // them only after commit. This avoids a second lifetime side channel and
    // prevents an abandoned render from registering semantic context.
    const activateMountedHostApiHandlers = () => {
        if (!isInteractionCurrent()) return;
        mountedHandlersActivated = true;
        mountedHandlerBundle?.activate?.();
    };
    const setCurrentUiContextEligibility = (eligible: boolean) => {
        currentUiContextEligible = eligible;
        if (isInteractionCurrent()) mountedHandlerBundle?.setCurrentUiContextEligibility?.(eligible);
    };
    const clearCurrentUiContext = (): void => {
        currentUiContextEnrichment = null;
        if (isCurrent()) mountedHandlerBundle?.currentUiContext?.clear();
    };

    const callerBinding = resolvePluginSurfaceCallerBinding(input.facts);
    const callerPageOrigin = resolvePluginSurfacePageOrigin(input.facts);
    const readForeignPage = () => readForeignPluginPage(callerPageOrigin, accountLifetime?.scope);
    // Addressing/occurrence are mount identity facts. Reachability is not: a
    // reconnect must make the existing facade capable again without replacing
    // its adapter or aborting an author-held signal.
    const readActionInputFacts = (): BoundPluginSurfaceFacts => input.facts.readActionInputFacts
        ? { ...input.facts, ...input.facts.readActionInputFacts() } : input.facts;
    const resolveCurrentContributedAction: PluginSurfaceContributedActionDescriptorResolver =
        identity => readActionInputFacts().resolveContributedAction?.(identity) ?? null;
    let machineBindingFacts = readActionInputFacts();
    let machineAuthorityKey = readMachineAuthorityKey(machineBindingFacts);
    const initialMachineResourceIdentity = readMachineResourceBindingIdentity(machineBindingFacts);
    let machineResourceIdentityKey = stableJsonStringify(initialMachineResourceIdentity);
    let machineBindingsKey = readMachineBindingsKey(machineBindingFacts, initialMachineResourceIdentity);
    /** The Machine binding the mounted Resource stores were built for. It outlives a Machine that is out of reach. */
    let resourceBinding: { key: string; origin: BoundPluginSurfaceFacts['executionOrigin'];
        declarations?: BoundPluginSurfaceFacts['resourceDeclarations'] } = { key: machineBindingsKey, origin: machineBindingFacts.executionOrigin };
    let daemon = resolveDaemonBinding(machineBindingFacts);
    // The generic executable index resolves client targets by exact occurrence,
    // executable target and execution origin without aggregate admission.
    const clientAction = {
            ...(surfaceContext.sessionId ? { sessionId: surfaceContext.sessionId } : {}),
            ...(input.facts.readCurrentUiContext
                ? { currentUiContext: input.facts.readCurrentUiContext }
                : {}),
        };
    const isDaemonInteractionEnabled = (recordUse = true) => !machineBindingFacts.machineId
        && machineBindingFacts.parentLifetime?.readAdmittedMachineBinding
        ? machineBindingFacts.parentLifetime.readAdmittedMachineBinding() !== null
        : (input.facts.isDaemonInteractionEnabled?.() ?? input.facts.daemonInteractionEnabled)
            && binding?.isExecutionOriginCurrent?.({ recordUse }) !== false;
    const readAdmittedMachineBinding = (): ReturnType<typeof resolveDaemonBinding> => {
        if (!isInteractionCurrent()) return null;
        return !machineBindingFacts.machineId && machineBindingFacts.parentLifetime?.readAdmittedMachineBinding
            ? machineBindingFacts.parentLifetime.readAdmittedMachineBinding()
            : isDaemonInteractionEnabled(false) ? daemon : null;
    };
    // Home-family Actions and borrowed Resources share the exact same target scope.
    const homeFamilyScope = accountLifetime
        && (!input.facts.serverId || areServerProfileIdentifiersEquivalent(input.facts.serverId, accountLifetime.scope.serverId))
        ? accountLifetime.scope
        : null;
    const canAdmitHostReads = Boolean(homeFamilyScope && callerBinding && !isOpenableContentViewer
        && (binding?.executeHostAction ? binding.executeHostAction.prepare : true));
    const environmentDatabaseTarget = homeFamilyScope && input.facts.pluginId === DATABASE_PLUGIN_ID_V1
        && input.facts.accountExecutionOrigin?.sourceCustody.kind === 'bundled_first_party'
        && input.facts.surfaceTarget?.kind === 'deploymentEnvironment'
        ? input.facts.surfaceTarget : undefined;
    const environmentDatabaseResource = environmentDatabaseTarget && homeFamilyScope && callerBinding && canAdmitHostReads
        ? {
            machineId: environmentDatabaseTarget.controllerMachineId,
            serverId: homeFamilyScope.serverId,
            accountId: homeFamilyScope.accountId,
            expectedCallerOccurrenceId: callerBinding.occurrenceId,
            usesHomeAdmission: true,
            resolveContext: (localId: string, input: PluginUiJsonValueV1 | undefined) => bindEnvironmentDatabaseSurfaceResource(
                environmentDatabaseTarget, surfaceContext.surfaceId, localId, input),
            ...(binding?.readResource ? { read: binding.readResource } : {}),
        }
        : undefined;
    // Retained projection data still describes the installed structural host
    // contract. Narrow live effects through the existing Host API availability
    // seam instead of constructing a reduced facade that de-admits the page.
    // Navigation/context remain useful without lending retained data authority.
    const canManageActions = (): boolean => {
        const facts = readActionInputFacts();
        const target = facts.machineId ? facts : resolveDaemonBinding(facts);
        return !target?.machineId || canManageMachine(resolveServerScopedMachine(storage.getState(), target.serverId, target.machineId));
    };
    // Home carries a database Action on an Environment database (P3 M7) and each Action whose owner declares
    // Machine Use. The mount reads those same two decisions; other Actions on that Machine keep the Manage affordance.
    // Work in the person's own Account never runs there, so the Machine's role says nothing about it. A page that
    // another person's computer supplied gets none of that.
    const isAdmittedWithoutManage = (method: PluginUiHostMethodV1, payload: unknown): boolean => {
        if (method !== 'executeAction') return false;
        const parsed = PluginUiExecuteActionRequestV1Schema.safeParse(payload);
        if (!parsed.success) return false;
        const foreign = readForeignPage() !== undefined;
        const hostActionId = PluginInvocableActionIdSchema.safeParse(parsed.data.action);
        if (hostActionId.success) return !foreign && isOwnAccountWork(hostActionId.data, parsed.data.input);
        const action = typeof parsed.data.action === 'string'
            ? { pluginId: input.facts.pluginId, localId: parsed.data.action } : parsed.data.action;
        if (!foreign && isOwnAccountWork(action, parsed.data.input, () => resolveCurrentContributedAction(action))) return true;
        return readContributedActionMachineAdmissionV1(action) === 'use'
            || isEnvironmentDatabaseAdmissionV1(projectDeploymentReadAdmissionV1(ACTION_INVOKE_ACTION_ID_V1,
                { action, input: parsed.data.input }));
    };
    const isMethodAvailable = (method: PluginUiHostMethodV1, payload?: unknown): boolean => {
        // Control registration carries presentation only. The control owner checks the prepared invocation.
        if ((method === 'executeAction' || method === 'admitAction')
            && !canManageActions() && !isAdmittedWithoutManage(method, payload)) return false;
        return method === 'context' || method === 'openSurface' || method === 'openConnectedAccounts'
            || (isInteractionCurrent() && (((canAdmitHostReads || hasAccountResources()) && (method === 'readResource' || method === 'watchResource'))
                || !isDaemonOwnedPluginSurfaceMethod(method) || isDaemonInteractionEnabled(false)));
    };
    const readCompleteResourceDeclarations = () => {
        const facts = readActionInputFacts();
        // Account Resources keep their own custody even in a daemon-origin mount.
        // A complete Account namespace retains custody, including known-empty.
        // Unknown Account coverage must not hide the selected Machine's census.
        // The person's own installation of the same plugin keeps its Account Resources to its own pages.
        const foreignPage = readForeignPage();
        if (accountLifetime && !foreignPage) {
            const accountProjection = readPluginAccountAvailability(accountLifetime.scope).readAccountUiProjection();
            const accountDeclarations = readCompletePluginUiResourceDeclarations(
                accountProjection,
                input.facts.pluginId,
                accountProjection?.installedPackagesById[input.facts.pluginId]?.occurrenceId,
            );
            if (accountDeclarations !== undefined) return accountDeclarations;
        }
        const declarations = facts.resourceDeclarations ?? readCompletePluginUiResourceDeclarations(facts.pluginUiProjection,
            input.facts.pluginId, daemon?.expectedOccurrenceId ?? facts.accountExecutionOrigin?.custodyId);
        // A Machine that is out of reach, or just back, has not answered yet. That withdraws nothing it declared before.
        if (declarations === undefined && isSameMachineSupply(facts, resourceBinding.origin)) return resourceBinding.declarations;
        resourceBinding.declarations = declarations && foreignPage ? Object.fromEntries(Object.entries(declarations)
            .filter(([, resource]) => resource.execution?.target !== 'account')) : declarations;
        return resourceBinding.declarations;
    };
    const hasAccountResources = () => Object.values(readCompleteResourceDeclarations() ?? {})
        .some(resource => resource.pluginId === input.facts.pluginId && resource.execution?.target === 'account');
    let canReadResource = machineBindingFacts.resourceCapability?.readable === true || hasAccountResources();
    // A dynamic capability without a readable snapshot is not a usable
    // subscription contract. The daemon owns exact-resource admission once
    // this selected-member gate has installed the transport.
    let canWatchResource = (canReadResource && machineBindingFacts.resourceCapability?.dynamic === true) || hasAccountResources();
    const readResourceMountContext = () => {
        const context = machineBindingFacts.resourceContext;
        return {
            sessionId: surfaceContext.sessionId,
            target: context?.kind === 'global' ? undefined : context?.target,
            surfaceContext: context?.kind === 'surface' ? context : undefined,
        };
    };
    const resolveOrdinaryResourceContext = (localId: string): PluginResourceContextV1 | undefined => {
        const identity = { pluginId: input.facts.pluginId, localId };
        const facts = readActionInputFacts();
        const declaration = readPluginUiResourceProjection(
            facts.resourceDeclarations ?? facts.pluginUiProjection?.resourcesById, identity,
        );
        // A partial selected-Machine publication supplies scope for the exact
        // caller. The daemon still admits the read against its own declaration.
        if (!daemon || declaration?.occurrenceId !== daemon.expectedOccurrenceId) return machineBindingFacts.resourceContext;
        const context = resolveMountedPluginResourceContext(declaration, readResourceMountContext());
        if (!context) throw new PluginError({ code: 'plugin_resource_context_unavailable' });
        return context;
    };
    const createOrdinaryResourceStore = () => {
        const admittedDaemon = daemon;
        const readable = canReadResource;
        const watchable = canWatchResource;
        const bindingsKey = machineBindingsKey;
        const current = () => bindingsKey === machineBindingsKey
            && isInteractionCurrent() && isDaemonInteractionEnabled();
        return createPluginUiResourceStore({
        pluginId: input.facts.pluginId,
        ...(accountLifetime ? { accountLifetime } : {}),
        client: {
            async readResource(resource, options) {
                if (!readable || !admittedDaemon || !current()) {
                    throw Object.assign(new Error('Resource transport is unavailable'), { code: 'plugin_resource_transport_unavailable' });
                }
                return createPluginContextualResourceReadClient({
                    pluginId: input.facts.pluginId,
                    resource: { machineId: admittedDaemon.machineId, serverId: admittedDaemon.serverId,
                        expectedCallerOccurrenceId: admittedDaemon.expectedOccurrenceId,
                        resolveContext: resolveOrdinaryResourceContext,
                        ...(binding?.readResource ? { read: binding.readResource } : {}) },
                    isCurrent: current,
                }).readResource(resource, options);
            },
            ...(watchable && admittedDaemon ? createPluginContextualResourceWatchClient({
                pluginId: input.facts.pluginId,
                resource: { machineId: admittedDaemon.machineId, serverId: admittedDaemon.serverId,
                    expectedCallerOccurrenceId: admittedDaemon.expectedOccurrenceId,
                    resolveContext: resolveOrdinaryResourceContext },
                subscriptionIdPrefix: `surface-resource:${randomUUID()}`,
                isCurrent: current,
                ...(binding?.watchResource ? { transport: binding.watchResource } : {}),
            }) : {}),
        },
        });
    };
    const createDeclaredResourceStore = () => canReadResource && (daemon || hasAccountResources()) && accountLifetime
        ? createPluginDeclaredResourceStore({ accountLifetime, pluginId: input.facts.pluginId,
            machineId: daemon?.machineId ?? null, serverId: daemon?.serverId ?? accountLifetime.scope.serverId,
            ...(machineBindingFacts.machineId ? { actionExecutionTarget: { machineId: machineBindingFacts.machineId,
                serverId: machineBindingFacts.serverId ?? accountLifetime.scope.serverId } }
                : daemon ? { actionExecutionTarget: { machineId: daemon.machineId,
                    serverId: daemon.serverId ?? accountLifetime.scope.serverId } } : {}),
            expectedCallerOccurrenceId: daemon?.expectedOccurrenceId ?? input.facts.occurrenceId ?? '',
            createFallbackStore: createOrdinaryResourceStore,
            get resourceDeclarationsComplete() { return readCompleteResourceDeclarations() !== undefined; },
            get resourcesById() {
                return readCompleteResourceDeclarations() ?? EMPTY_PLUGIN_UI_PROJECTION.resourcesById;
            },
            ...readResourceMountContext() })
        : null;
    let declaredResourceStore = createDeclaredResourceStore();
    let ordinaryResourceStore: PluginUiResourceStore | null = null;
    // The mount lifetime, observable to the handlers: an action or resource read
    // that settles after disposal must not reach a retired surface (§3.1).
    const readHostActionContext = (): ActionExecutorContext | undefined => {
        // Admission is live, just like Resource transport and public readiness.
        // Initial projection delivery and later withdrawal must both reach the
        // existing facade without replacing the physical mount.
        const admittedDaemon = readAdmittedMachineBinding();
        return input.facts.serverId || admittedDaemon ? {
            ...(input.facts.serverId ? { serverId: input.facts.serverId } : {}),
            ...(surfaceContext.sessionId ? { defaultSessionId: surfaceContext.sessionId } : {}),
            // Only the admitted daemon binding can stamp a detached target.
            // It is never Action input and V2 preflight still selects the final
            // exact machine used by the execution.run transport.
            ...(admittedDaemon
                ? { executionRunTargetMachineId: admittedDaemon.machineId }
                : {}),
        }
        : undefined;
    };
    // The mount-scoped invalidation sink. It is a fan-out, not a registry: it
    // holds no subscription state, no queue and no currentness of its own — the
    // daemon owns admission and bounds, and the transport adapter owns the
    // subscription registry it publishes into.
    const resourceInvalidationListeners = new Set<(event: PluginUiResourceSubscriptionEventV1) => void>();
    const deliverResourceInvalidation = (event: PluginUiResourceSubscriptionEventV1): void => {
        for (const listener of [...resourceInvalidationListeners]) {
            try {
                listener(event);
            } catch {
                // One surface's delivery failure never stops another's.
            }
        }
    };
    // Linked-Session state and permission answers are client-realm host
    // capabilities of this Account (r0.42). They share the mount's one
    // invalidation fan-out and its disposal, so they add no second channel.
    const watchPresence: PluginSurfaceHostApiMethodHandler | undefined = accountLifetime && !isOpenableContentViewer
        ? (request, options) => {
            const parsed = PluginUiWatchPresenceRequestV1Schema.safeParse(request.payload);
            if (!parsed.success || !options?.presenceSubscription) {
                throw new PluginError({ code: 'invalid_payload', message: 'Presence subscription is invalid.' });
            }
            if (!isCurrent() || !accountLifetime.isCurrent() || options.signal?.aborted || mountLifetime.signal.aborted) {
                throw new PluginError({ code: 'unavailable', message: 'Presence is unavailable for this mount.' });
            }
            const off = watchArtifactHumanPresence(parsed.data.location, accountLifetime, options.presenceSubscription.publish);
            const release = () => {
                mountLifetime.signal.removeEventListener('abort', release);
                off();
            };
            mountLifetime.signal.addEventListener('abort', release, { once: true });
            options.presenceSubscription.retain(release);
            return { subscriptionId: parsed.data.subscriptionId };
        } : undefined;
    const createLiveStreams = () => {
        const target = daemon;
        const authorityKey = readMachineAuthorityKey(readActionInputFacts());
        return target && accountLifetime && !isOpenableContentViewer ? createPluginSurfaceLiveStreamOwner({
            pluginId: surfaceContext.pluginId, occurrenceId: target.expectedOccurrenceId, machineId: target.machineId,
            serverId: target.serverId ?? accountLifetime.scope.serverId, lifetimeSignal: mountLifetime.signal,
            isCurrent: () => isCurrent() && authorityKey === readMachineAuthorityKey(readActionInputFacts()),
            executeAction: (request, options) => hostApi.handleRequest(request, options),
            scope: accountLifetime.scope,
            fetchArtifact: async (artifactId, signal) => (await captureLazyActionAccountContext(accountLifetime.scope.serverId, signal)).fetchArtifact(artifactId, { signal }),
        }) : null;
    };
    let liveStreams = createLiveStreams();
    const createDownloads = () => {
        const target = daemon;
        const authorityKey = readMachineAuthorityKey(readActionInputFacts());
        return target && accountLifetime && !isOpenableContentViewer ? createPluginSurfaceDownloadOwner({
            machineId: target.machineId, serverId: target.serverId ?? accountLifetime.scope.serverId,
            lifetimeSignal: mountLifetime.signal,
            resolveContributedAction: resolveCurrentContributedAction,
            isCurrent: () => isInteractionCurrent() && isDaemonInteractionEnabled(false)
                && authorityKey === readMachineAuthorityKey(readActionInputFacts()),
            executeAction: (request, options) => hostApi.handleRequest(request, options),
        }) : null;
    };
    let downloads = createDownloads();
    const sessionHandlers = accountLifetime && !isOpenableContentViewer
        ? createPluginSurfaceSessionHandlers({
            accountScope: accountLifetime.scope,
            accountLifetime,
            isCurrent,
            deliver: deliverResourceInvalidation,
        })
        : null;
    const revealSessionInput = accountLifetime && !isOpenableContentViewer
        ? createPluginRevealSessionInputHostApiHandler({ accountLifetime, lifetimeSignal: mountLifetime.signal, isCurrent })
        : null;
    const mountedDisposeHostResource: PluginSurfaceHostApiMethodHandler = (request, options) =>
        readMountedHostApiHandlers().disposeHostResource?.(request, options) ?? null;
    const readMachineDisplayName = accountLifetime && !isOpenableContentViewer
        ? createPluginSurfaceMachineDisplayNameHandler({ accountLifetime, isCurrent })
        : null;
    const createStoredImages = () => {
        const target = daemon;
        const authorityKey = readMachineAuthorityKey(readActionInputFacts());
        return target && accountLifetime && !isOpenableContentViewer ? createPluginSurfaceStoredImageOwner({
            pluginId: surfaceContext.pluginId, occurrenceId: target.expectedOccurrenceId, machineId: target.machineId,
            serverId: target.serverId ?? accountLifetime.scope.serverId,
            isCurrent: () => isCurrent() && authorityKey === readMachineAuthorityKey(readActionInputFacts()),
            lifetimeSignal: mountLifetime.signal,
            ...(binding?.readStoredImage ? { read: binding.readStoredImage } : {}),
        }) : null;
    };
    let storedImages = createStoredImages();
    const pickWorkspaceFile = accountLifetime && !isOpenableContentViewer
        ? createPluginWorkspaceFilePicker({
            readTarget: () => readActionInputFacts().surfaceTarget,
            lifetimeSignal: mountLifetime.signal,
        })
        : null;
    const readHostApiMountedHandlers = (): PluginSurfaceHostApiHandlers => sessionHandlers
        ? {
            ...readMountedHostApiHandlers(),
            readSession: sessionHandlers.handlers.readSession,
            ...(readMachineDisplayName ? { readMachineDisplayName } : {}),
            ...(revealSessionInput ? { revealSessionInput } : {}),
            watchSession: sessionHandlers.handlers.watchSession,
            respondToSessionPermission: sessionHandlers.handlers.respondToSessionPermission,
            ...(liveStreams ? { watchLiveStream: liveStreams.watchLiveStream } : {}),
            ...(watchPresence ? { watchPresence } : {}),
            disposeHostResource: async (request, options) => {
                liveStreams?.disposeHostResource(request);
                sessionHandlers.handlers.disposeHostResource(request);
                return mountedDisposeHostResource
                    ? await mountedDisposeHostResource(request, options)
                    : null;
            },
        }
        : readMountedHostApiHandlers();
    const disposeHostApiMountedHandlers = sessionHandlers
        ? () => {
            storedImages?.dispose();
            liveStreams?.dispose();
            downloads?.dispose();
            sessionHandlers.dispose();
            disposeMountedHostApiHandlers?.();
        }
        : disposeMountedHostApiHandlers;
    // One controller-owned lifetime fences target selection and all
    // daemon-backed Resource work. Replacements abort obsolete work rather than
    // merely withholding its eventual delivery.
    const targetedContributions = input.facts.targetedContributions;
    const createActionInputHost = () => ({
        machineId: daemon?.machineId,
        machineDisplayName: input.facts.machineDisplayName ?? null,
        serverId: daemon?.serverId ?? accountLifetime?.scope.serverId ?? null,
        targetPluginId: input.facts.pluginId,
        ...(surfaceContext.sessionId ? { sessionId: surfaceContext.sessionId } : {}),
        accountLifetime,
        signal: mountLifetime.signal,
        isCurrent,
    });
    let actionInputHost = createActionInputHost();
    const createSelectActionInput = (): PluginSurfaceHostApiMethodHandler => (payload, options) => {
        const current = readActionInputFacts();
        return createPluginActionInputSelectionHostApiHandler({
            ...(current.pluginProjectionById
                ? { pluginProjectionById: current.pluginProjectionById }
                : {}),
            ...(current.pluginUiProjection
                ? { pluginUiProjection: current.pluginUiProjection }
                : {}),
            targetedContributions: current.targetedContributions,
            ...(current.machineDeclarationReadFailure
                ? { machineDeclarationReadFailure: current.machineDeclarationReadFailure } : {}),
            // Reuse the mounted raw V2 resolver for execution-realm admission.
            ...(current.resolveContributedAction
                ? { resolveContributedAction: current.resolveContributedAction }
                : {}),
            host: { ...actionInputHost },
            anchor: input.binding?.readActionInputAnchor?.(),
            isCurrent,
        })(payload, options);
    };
    const createOpenNewSessionBinding = () => accountLifetime
        ? (executeSelectedOperation: PluginSurfaceHostApiMethodHandler) => (
            createPluginOpenNewSessionHostApiHandler({
                pluginId: input.facts.pluginId,
                contributionLocalId: input.facts.contributionId,
                accountLifetime,
                lifetimeSignal: mountLifetime.signal,
                isCurrent,
                executeSelectedOperation,
                ...(daemon
                    ? {
                        executionTarget: {
                            serverId: daemon.serverId ?? accountLifetime.scope.serverId,
                            machineId: daemon.machineId,
                        },
                    }
                    : {}),
            })
        )
        : null;
    const hostAction = {
        execute: binding?.executeHostAction ?? (homeFamilyScope
            ? scopedHomeActionExecutor(homeFamilyScope, binding?.scopeActionOwner ? { scopeActionOwner: binding.scopeActionOwner } : undefined)
            : createFrontDoorActionExecute(undefined, binding?.scopeActionOwner ? { scopeActionOwner: binding.scopeActionOwner } : undefined)),
        get context() { return readHostActionContext(); },
    };
    const actionControls = callerBinding && homeFamilyScope && !isOpenableContentViewer
        ? createPluginSurfaceActionControls({
            pluginId: surfaceContext.pluginId, surfaceId: surfaceContext.surfaceId, hostAction,
            resolveContributedAction: resolveCurrentContributedAction,
            environmentDatabaseTarget, accountLifetime: accountLifetime ?? undefined,
            // AppShell discovery can lag a targeted mount. Carry the mount's
            // exact source into the existing Machine Action acquisition.
            readMountedActionMachineId: occurrenceId => {
                // An Account renderer can borrow a Machine transport without a
                // daemon Resource occurrence. Action acquisition binds its own occurrence.
                const admitted = occurrenceId === undefined ? undefined : readAdmittedMachineBinding();
                const target = occurrenceId === undefined && isInteractionCurrent() && isDaemonInteractionEnabled(false)
                    ? machineApiBindings.executionTarget
                    : admitted?.expectedOccurrenceId === occurrenceId ? admitted : undefined;
                return target && areServerProfileIdentifiersEquivalent(target.serverId ?? homeFamilyScope.serverId, homeFamilyScope.serverId)
                    ? target.machineId : undefined;
            },
            ...(areServerAccountScopesEqual(homeFamilyScope, getActiveServerAccountScope()) ? { projectionScope: homeFamilyScope } : {}),
            signal: mountLifetime.signal, isCurrent: isInteractionCurrent,
            isPageFromOwnComputer: () => isPluginPageFromOwnComputer(callerPageOrigin, accountLifetime?.scope),
            readForeignPage,
            canManageActions,
            captureCurrentBinding: () => {
                const authorityKey = readMachineAuthorityKey(readActionInputFacts());
                return () => isInteractionCurrent() && authorityKey === readMachineAuthorityKey(readActionInputFacts());
            },
        }) : undefined;
    let approvalResultStore: ReturnType<typeof createPluginSurfaceApprovalResultStore> | undefined;
    const hostReadResourceStore = accountLifetime && homeFamilyScope && callerBinding && hostAction.execute.prepare && !isOpenableContentViewer
        ? createPluginSurfaceHostReadStore({
            isCurrent: isInteractionCurrent,
            lifetimeSignal: mountLifetime.signal,
            // Borrowed Account reads must not replace the ordinary Resource
            // path when an admitted projection has no shareable declarations.
            // Account host-read entries stay incumbent while the optional
            // Machine-backed declaration facade is admitted in place.
            get declaredStore() { return declaredResourceStore ?? (ordinaryResourceStore ??= createOrdinaryResourceStore()); },
            nativeEntry(reference, signal) {
                if (reference.hostRead === 'approval.result') {
                    approvalResultStore ??= createPluginSurfaceApprovalResultStore(accountLifetime, surfaceContext.pluginId);
                    return approvalResultStore.getEntry(reference);
                }
                if (reference.hostRead !== 'telemetry.capture') return;
                const readFrom = (targetMachineId: string) => {
                    const foreignPage = readForeignPage();
                    if (foreignPage && foreignPage.machineId !== targetMachineId) throw new PluginError({ code: 'permission_denied' });
                    return createMachineServiceResourceEntry({ accountLifetime, reference, targetMachineId }).entry;
                };
                if (surfaceContext.pluginId === DATABASE_CAPTURE_RESOURCE_REF_V1.pluginId) {
                    const trend = projectTelemetryCaptureTrendDemandV1(reference);
                    if (!trend) return;
                    const { environmentId, serverId } = trend.input;
                    if (!areServerProfileIdentifiersEquivalent(homeFamilyScope.serverId, serverId)) {
                        throw new PluginError({ code: 'plugin_resource_request_invalid' });
                    }
                    return readDeploymentEnvironmentTelemetryRoute({ lifetime: accountLifetime, environmentId, signal }).then(route => {
                        if (!route.ok) throw new PluginError({ code: route.failure.code });
                        if (!route.value) throw new PluginError({ code: 'deployment_target_role_unavailable' });
                        return readFrom(route.value.collectorMachineId);
                    });
                }
                if (surfaceContext.pluginId !== DATABASE_PLUGIN_ID_V1) return;
                const target = readAllRetainedWorkbenchQueriesTarget(reference);
                if (!target) return;
                const { workspace } = target;
                if (!areServerProfileIdentifiersEquivalent(homeFamilyScope.serverId, workspace.serverId)) {
                    throw new PluginError({ code: 'plugin_resource_request_invalid' });
                }
                return readFrom(workspace.kind === 'managed' ? workspace.controller.machineId : workspace.machineId);
            },
            async admit(reference, signal) {
                const account = await captureLazyActionAccountContext(accountLifetime.scope.serverId, signal);
                try {
                    if (!isInteractionCurrent() || account.accountId !== accountLifetime.scope.accountId) {
                        throw Object.assign(new Error('Plugin Account authority retired'), { code: 'plugin_surface_retired' });
                    }
                    // API-token prepare defers server grant admission until invocation.run.
                    // A shared subscription cannot borrow bytes under that deferred proof.
                    if (account.credentialAuthorityKind === 'api_token') {
                        throw Object.assign(new Error('Host Resource admission is unavailable for this credential'), { code: 'action_prepare_unavailable' });
                    }
                    let admittedReference = reference;
                    let actionId = resolvePluginUiHostReadActionIdV1(reference.hostRead);
                    if (reference.hostRead === 'action.operations.get' && reference.input && typeof reference.input === 'object'
                        && 'requestIdentity' in reference.input) {
                        const { requestIdentity } = ActionOperationListV2RequestSchema.parse(reference.input);
                        if (!requestIdentity || parseQualifiedPluginContributionKey(requestIdentity.actionId)?.pluginId !== surfaceContext.pluginId) {
                            throw new PluginError({ code: 'plugin_action_caller_forbidden' });
                        }
                        // First publication supplies the admitted target; an offline mount must not replace it.
                        const operation = await awaitAccountPluginOperationRequestSnapshot(accountLifetime, requestIdentity, signal);
                        const machineId = operation.scope.machineId;
                        if (!machineId) throw new PluginError({ code: 'plugin_resource_unavailable' });
                        actionId = ACTION_OPERATION_LIST_ACTION_ID_V1;
                        admittedReference = { hostRead: 'action.operations.get',
                            input: { requestIdentity, serverId: accountLifetime.scope.serverId, machineId } };
                    }
                    // Round and walkthrough demand select the projection inside an admitted Review.
                    let actionInput = admittedReference.input;
                    if (admittedReference.hostRead === 'review.get') {
                        const { roundOrdinal: _roundOrdinal, includeWalkthrough: _includeWalkthrough, ...reviewActionInput } = admittedReference.input;
                        actionInput = reviewActionInput;
                    }
                    const admission = await preparePluginSurfaceHostRead({
                        action: actionId, input: actionInput,
                        callerPluginId: surfaceContext.pluginId,
                        callerContributionLocalId: surfaceContext.contributionId,
                        callerBinding, callerPageOrigin,
                        ...(accountLifetime ? { actionAccountLifetime: accountLifetime } : {}),
                        ...(targetedContributions ? { callerSourceCustody: targetedContributions.target.sourceCustody } : {}),
                        hostAction, signal, isCurrent: isInteractionCurrent,
                    }, actionId);
                    if (!admission.ok) throw Object.assign(new Error(admission.reason), { code: admission.reason });
                    // Logs have no plugin caller policy: only the native Machine host can admit them.
                    if (reference.hostRead === 'machines.services.logs') {
                        throw Object.assign(new Error('Host Resource caller is unavailable'), { code: 'plugin_action_caller_forbidden' });
                    }
                    const entry = getAccountPluginHostReadEntry(accountLifetime, admittedReference)
                        ?? (await import('@/sync/api/account/usageQueryResource')).getUsageQueryResourceStore(account).getEntry(reference);
                    return reference.hostRead === 'action.operations.get' && reference.input && typeof reference.input === 'object'
                        && 'requestIdentity' in reference.input ? { entry, admission: 'operation' as const } : entry;
                } finally { account.dispose(); }
            },
        }) : null;
    let resourceStore: PluginUiResourceStore | null = hostReadResourceStore ?? declaredResourceStore;
    // The one sentence for a Machine-owned part that cannot run now: it names this mount's Run-on
    // Machine and the next step. Every host method that refuses for that reason reuses it.
    const isMachineUnavailable = (diagnostics: readonly string[], request?: PluginUiHostApiRequestEnvelopeV1): boolean => {
        if (isDaemonInteractionEnabled(false)) return false;
        if (request?.method === 'executeAction') {
            // Account/local host Actions share caller custody, but Machine
            // readiness is not their lifecycle.
            const payload = PluginUiExecuteActionRequestV1Schema.safeParse(request.payload);
            if (payload.success && PluginInvocableActionIdSchema.safeParse(payload.data.action).success) return false;
            // The page's own Action is not executable while its Machine cannot answer: unprojected, or a daemon Action
            // projected unavailable. A client Action's projected refusal is its own, not the Machine's.
            const identity = diagnostics.includes('plugin_surface_action_projection_unavailable') ? readRequestedAction(request) : null;
            if (identity && input.facts.resolveContributedAction?.(identity)?.execution.target !== 'client') return true;
        }
        return diagnostics.includes('plugin_mounted_caller_unavailable')
            || diagnostics.includes('plugin_surface_contributed_action_unavailable')
            || diagnostics.includes('plugin_resource_transport_unavailable')
            || diagnostics.some((diagnostic) => {
                const prefix = 'host_api_method_unavailable:';
                if (!diagnostic.startsWith(prefix)) return false;
                const method = PluginUiHostMethodV1Schema.safeParse(diagnostic.slice(prefix.length));
                return method.success && isDaemonOwnedPluginSurfaceMethod(method.data);
            });
    };
    const readRequestedAction = (request?: PluginUiHostApiRequestEnvelopeV1) => {
        if (request?.method !== 'executeAction') return null;
        const payload = PluginUiExecuteActionRequestV1Schema.safeParse(request.payload);
        return payload.success ? normalizePluginUiMountedContributedActionReferenceV1({
            callerPluginId: surfaceContext.pluginId, action: payload.data.action,
        }) : null;
    };
    const isRequestedActionProjected = (request?: PluginUiHostApiRequestEnvelopeV1): boolean => {
        const identity = readRequestedAction(request);
        return !!identity && isPluginProjectedActionExecutable(input.facts.resolveContributedAction?.(identity));
    };
    const isClientExecutablePending = (diagnostics: readonly string[], request?: PluginUiHostApiRequestEnvelopeV1,
        options?: PluginSurfaceHostApiRequestOptions): boolean => {
        if (!diagnostics.includes('plugin_surface_client_action_unavailable')) return false;
        const identity = readRequestedAction(request);
        if (!identity) return false;
        const admission = input.facts.readClientExecutableAdmission?.();
        const currentAction = input.facts.resolveContributedAction?.(identity);
        const action = options?.expectedContributedAction ?? currentAction;
        return isPluginUiClientActionPending({ admission, accountLifetime, action, currentAction });
    };
    const isConnectionPending = (diagnostics: readonly string[], request?: PluginUiHostApiRequestEnvelopeV1,
        options?: PluginSurfaceHostApiRequestOptions) =>
        isClientExecutablePending(diagnostics, request, options)
        || (input.facts.isDaemonConnectionPending?.() === true
            && (isMachineUnavailable(diagnostics, request)
                // The Account renderer may precede its exact mounted Action
                // projection even while its selected Machine is online. That
                // refusal holds only until the projection executes the Action;
                // its arrival releases the call, not the Machine settling.
                || (request?.method === 'executeAction' && diagnostics.includes('plugin_surface_action_projection_unavailable')
                    && !isRequestedActionProjected(request))));
    let machineNoticeLent = false;
    const describeMachineNotice = (diagnostics: readonly string[], request?: PluginUiHostApiRequestEnvelopeV1): WidgetFrameBodyNotice | undefined => {
        // This mount's own Action ran on its Run-on Machine, so that is where its plugin is behind.
        const writerPlugin = input.facts.pluginDisplayName?.trim();
        const action = request?.method === 'executeAction' ? PluginUiExecuteActionRequestV1Schema.safeParse(request.payload) : undefined;
        if (writerPlugin && action?.success
            && (typeof action.data.action === 'string' || action.data.action.pluginId === input.facts.pluginId)) {
            const writer = describePluginCollectionWriterRefusal({ diagnostics, plugin: writerPlugin,
                machine: input.facts.machineDisplayName?.trim() || t('machine.thisMachineInSentence') });
            if (writer) return { sentence: writer.sentence, managePluginId: input.facts.pluginId };
        }
        if (!isMachineUnavailable(diagnostics, request)) return undefined;
        return describeUnreachableMachine();
    };
    /**
     * What to say when this mount's Machine cannot answer: the daemon is not interactive and not still connecting.
     * A refused call words it through `describeMachineNotice`; a widget whose execution has settled with no Machine
     * to run on lends it to its frame without waiting for a call (`useBoundPluginSurfaceController`).
     */
    const describeUnreachableMachine = (): WidgetFrameBodyNotice | undefined => {
        if (isDaemonInteractionEnabled(false) || input.facts.isDaemonConnectionPending?.() === true) return undefined;
        if (input.facts.daemonConnectionFailure) {
            return { sentence: resolveReasonCopy({ kind: 'pluginRuntime', reasonCode: input.facts.daemonConnectionFailure.reasonCode }).body };
        }
        const { daemonReachable, homeMachineAvailability, homeMachineOutage } = readActionInputFacts();
        // The plugin is installed somewhere but Administration refused it: say why, never "install it".
        const refusal = input.facts.executionOriginRefusal;
        const refusedPlugin = input.facts.pluginDisplayName?.trim();
        if (refusal && refusedPlugin && input.facts.executionOriginSelectionKind === 'unavailable') {
            const machine = refusal.machineDisplayName === undefined ? undefined
                : refusal.machineDisplayName?.trim() || input.facts.machineDisplayName?.trim() || t('machine.thisMachineInSentence');
            const explained = describePluginExecutionOriginRefusal({ reasons: refusal.reasons, plugin: refusedPlugin, machine,
                machineShared: refusal.machineShared, machineUnavailableSentence: homeMachineOutage?.sentence });
            if (explained) return explained.manage
                ? { sentence: explained.sentence, managePluginId: input.facts.pluginId }
                : { sentence: explained.sentence };
        }
        // A reachable daemon can still refuse declaration admission. Its
        // transport is not the cause of that refusal.
        if (daemonReachable === true) return undefined;
        if (homeMachineOutage) return { sentence: homeMachineOutage.sentence };
        const machineId = machineBindingFacts.machineId?.trim();
        if (!machineId) {
            const kind = input.facts.executionOriginSelectionKind;
            if (kind === 'selectionRequired' || kind === 'conflict') return { sentence: t('settingsPlugins.targetSelection.selectionRequired') };
            // Machines exist but none runs this plugin: name that and lead to the plugin, not to adding a machine.
            const plugin = input.facts.pluginDisplayName?.trim();
            if (kind === 'unavailable' && homeMachineAvailability?.kind === 'present' && plugin) {
                return { sentence: t('settingsPlugins.surfaces.noMachineRunsPlugin', { plugin }), managePluginId: input.facts.pluginId };
            }
            if (homeMachineAvailability?.kind === 'loading') return undefined;
            if (homeMachineAvailability?.kind === 'unavailable') return { sentence: t('common.unavailable') };
            // No Machine can run it at all: say what to do, and lead to doing it, not "this machine" cannot.
            if (kind === 'unavailable') return { sentence: t('settingsPlugins.targetSelection.noMachine'), addMachine: true };
        }
        // A Machine whose name has not loaded yet is "this machine" in a sentence, never its raw id.
        const machine = input.facts.machineDisplayName?.trim() || t('machine.thisMachineInSentence');
        return { sentence: t('settingsPlugins.surfaces.machineCapabilityUnavailable', { machine }) };
    };
    const describeMachineUnavailable = (diagnostics: readonly string[], request?: PluginUiHostApiRequestEnvelopeV1): string | undefined =>
        describeMachineNotice(diagnostics, request)?.sentence;
    const widgetArea = createPluginWidgetAreaHostHandler({ facts: input.facts, isCurrent, lifetimeSignal: mountLifetime.signal, hostAction, callerBinding, callerPageOrigin,
        isConnectionPending: reason => isConnectionPending([reason]),
        describeUnavailable: (reason) => describeMachineUnavailable([reason]) });
    const hostWidgetArea = createPluginWidgetAreaHostHandler({ facts: input.facts, isCurrent: isInteractionCurrent,
        hostControl: true,
        lifetimeSignal: mountLifetime.signal, callerBinding,
        isConnectionPending: reason => isConnectionPending([reason]),
        describeUnavailable: reason => describeMachineUnavailable([reason]),
        hostAction,
    });
    const createMachineApiBindings = (): PluginSurfaceMachineHostApiBindings => {
        const target = daemon;
        const declaredStore = declaredResourceStore;
        const resourceContext = machineBindingFacts.resourceContext;
        const executionTarget = machineBindingFacts.machineId ? {
            machineId: machineBindingFacts.machineId, serverId: machineBindingFacts.serverId ?? null,
        } : target;
        return Object.freeze({
            ...(executionTarget ? { executionTarget } : {}),
            admissionMethods: isOpenableContentViewer ? [] : PLUGIN_UI_HOST_METHODS_V1.filter(method => {
                if (!isDaemonOwnedPluginSurfaceMethod(method)) return false;
                if (method === 'readResource') return canReadResource || Boolean(environmentDatabaseResource);
                if (method === 'watchResource') return canWatchResource || target !== null || Boolean(environmentDatabaseResource);
                return true;
            }),
            allowPluginResources: canWatchResource || Boolean(environmentDatabaseResource),
            ...(executionTarget ? { contributedAction: {
                ...executionTarget,
                ...(accountLifetime ? { accountLifetime } : {}),
                ...(binding?.onApprovalPending ? { onApprovalPending: binding.onApprovalPending } : {}),
                ...(surfaceContext.sessionId ? { sessionId: surfaceContext.sessionId } : {}),
                ...(binding?.executeContributedAction ? { execute: binding.executeContributedAction } : {}),
            } } : {}),
            ...(environmentDatabaseResource ? { resource: environmentDatabaseResource }
                : (target || declaredStore) && (canReadResource || target !== null) ? { resource: {
                machineId: target?.machineId ?? null, serverId: target?.serverId ?? accountLifetime?.scope.serverId,
                expectedCallerOccurrenceId: target?.expectedOccurrenceId ?? input.facts.occurrenceId ?? '',
                ...(resourceContext === undefined ? {} : { context: resourceContext }),
                resolveContext: resolveOrdinaryResourceContext,
                ...(binding?.readResource ? { read: binding.readResource } : {}),
                get store() { return declaredStore?.hasDeclaredNamespace() ? declaredStore : undefined; },
                get contextualFallbackStore() {
                    // Contextual reads belong to the existing Resource store
                    // even before scoped declarations arrive, so replacing
                    // their full input cancels them without retiring Actions.
                    // Legacy watches keep their direct subscription owner.
                    return resourceContext?.kind === 'surface' && !declaredStore?.hasDeclaredNamespace()
                        ? declaredStore ?? (ordinaryResourceStore ??= createOrdinaryResourceStore()) : undefined;
                },
                get refreshOnRead() { return resourceContext?.kind === 'surface' && !declaredStore?.hasDeclaredNamespace(); },
                ...(declaredStore ? { onDeclaredNamespaceAdmission: declaredStore.onDeclaredNamespaceAdmission } : {}),
            } } : {}),
            selectActionInput: createSelectActionInput(),
            createOpenNewSession: createOpenNewSessionBinding() ?? undefined,
            ...(accountLifetime ? { openAutomationEvent: createPluginOpenAutomationEventHostApiHandler({
                accountLifetime, lifetimeSignal: mountLifetime.signal, isCurrent,
            }) } : {}),
        });
    };
    let machineApiBindings = createMachineApiBindings();
    const hostApi = createPluginSurfaceActionHostApi({
        ...(accountLifetime ? { accountLifetime } : {}),
        ...(homeFamilyScope && accountLifetime ? { actionAccountLifetime: accountLifetime } : {}),
        pluginUiProjection: input.facts.pluginUiProjection,
        surfaceContext,
        // The generic host owns these methods even before an execution target
        // exists. Resource declarations retain their own capability ceiling;
        // opaque viewers retain only their concrete file binding's methods.
        readMachineBindings: () => machineApiBindings,
        get targetSourceCustody() { return readActionInputFacts().targetedContributions?.target.sourceCustody; },
        ...(callerBinding?.sourceCustody ? { callerSourceCustody: callerBinding.sourceCustody } : targetedContributions
            ? { callerSourceCustody: targetedContributions.target.sourceCustody }
            : {}),
        ...(interactionRequester ? { interactionRequester } : {}),
        isMethodAvailable,
        resolveUnavailableError: (error, request) => {
            const notice = describeMachineNotice(error.diagnostics, request);
            const sentence = notice?.sentence;
            if (sentence && !machineNoticeLent) {
                machineNoticeLent = true;
                input.facts.onMachineUnavailable?.(() => describeMachineNotice(error.diagnostics, request));
            }
            const settledMachineRefusal = !isConnectionPending(error.diagnostics, request)
                && isMachineUnavailable(error.diagnostics, request);
            const failure = settledMachineRefusal ? input.facts.daemonConnectionFailure : undefined;
            if (failure) return { code: failure.reasonCode,
                diagnostics: [...error.diagnostics, failure.reasonCode],
                ...(failure.layer === undefined ? {} : { layer: failure.layer }),
                ...(failure.phase === undefined ? {} : { phase: failure.phase }),
                ...(failure.retryable === undefined ? {} : { retryable: failure.retryable }),
                ...(sentence ? { message: sentence } : {}) };
            if (settledMachineRefusal && request.method === 'executeAction' && error.code === 'unavailable') {
                const { machineId, daemonReachable, homeMachineOutage } = readActionInputFacts();
                if (machineId && daemonReachable !== true && homeMachineOutage) {
                    return { ...error, code: homeMachineOutage.kind === 'offline' ? 'machine_offline' : 'machine_unreachable',
                        message: error.message ?? sentence ?? homeMachineOutage.sentence };
                }
            }
            if (request.method === 'executeAction' && notice?.addMachine && error.remediation === undefined) {
                return { ...error, message: error.message ?? notice.sentence, remediation: { kind: 'openSettings', path: MACHINES_ADD_ROUTE } };
            }
            // The Machine answers; the person's role on it is what refused the call.
            const reason = sentence ?? (request.method === 'executeAction' && !canManageActions()
                && error.diagnostics.includes('host_api_method_unavailable:executeAction')
                ? t('toolView.actionOutcome.cause.machineManageRequired') : undefined);
            return error.message || !reason ? undefined : { ...error, message: reason };
        },
        isConnectionPending: (error, request, options) => isConnectionPending(error.diagnostics, request, options),
        isMachineAvailable: () => readActionInputFacts().daemonReachable !== false,
        isContributedActionAvailable: isDaemonInteractionEnabled,
        isCurrent,
        resourceLifetimeSignal: mountLifetime.signal,
        hostAction,
        environmentDatabaseTarget,
        ...(hostReadResourceStore ? { hostResourceStore: hostReadResourceStore } : {}),
        ...(!isOpenableContentViewer
            ? { resourceInvalidation: { deliver: deliverResourceInvalidation,
                ...(binding?.watchResource ? { transport: binding.watchResource } : {}) } } : {}),
        ...(callerBinding ? { callerBinding } : {}),
        callerPageOrigin,
        ...(binding?.mountedComposer ? { mountedComposer: binding.mountedComposer } : {}),
        ...(input.facts.resolveContributedAction
            ? { resolveContributedAction: input.facts.resolveContributedAction }
            : {}),
        ...(clientAction ? { clientAction } : {}),
        ...(daemon && opaqueOpenableContent ? { openableContent: opaqueOpenableContent } : {}),
        ...(binding?.openSurface ? { openSurface: binding.openSurface } : {}),
        ...(binding?.resourceNavigation ? { resourceNavigation: binding.resourceNavigation } : {}),
        readMountedHostApiHandlers: () => ({ ...readHostApiMountedHandlers(),
            ...(pickWorkspaceFile ? { pickWorkspaceFile } : {}), ...(storedImages ? { readStoredImage: storedImages.readStoredImage } : {}),
            ...(downloads ? { downloadFile: downloads.downloadFile } : {}), ...(widgetArea ? { widgetArea } : {}),
            ...(actionControls ? { actionControl: actionControls.handleRequest } : {}) }),
        ...(disposeHostApiMountedHandlers
            ? { disposeMountedHostApiHandlers: disposeHostApiMountedHandlers }
            : {}),
    });
    const dispatchStructuredAction = createBoundPluginSurfaceActionDispatcher({ surfaceContext, hostApi });
    const createActionInputController = () => createPluginContributedActionController({
        resolveCurrent: () => {
            const current = readActionInputFacts();
            return current.pluginProjectionById ? {
                pluginProjectionById: current.pluginProjectionById,
                pluginUiProjection: current.pluginUiProjection,
                resolveContributedAction: current.resolveContributedAction,
                host: actionInputHost,
            } : null;
        },
    });
    let actionInputController = createActionInputController();
    // Declarative controls have no author-owned form. Omitted input borrows
    // the declared Action's existing no-invoke form owner; explicit input and
    // SDK executeAction requests keep their structured execution semantics.
    // The host draws these controls in this mounted page and calls here only for
    // the person's press, as the native renderer's own facade marks its requests.
    const dispatchAction: BoundPluginSurfaceController['dispatchAction'] = async (action, actionInput) => {
        const anchor = input.binding?.readActionInputAnchor?.();
        const { pluginProjectionById } = readActionInputFacts();
        const declared = typeof action === 'string' ? undefined
            : pluginProjectionById?.[action.pluginId]?.actions.find(candidate => candidate.id === action.localId);
        if (actionInput !== undefined || typeof action === 'string'
            || !declared?.inputHints?.fields.length) {
            return await dispatchStructuredAction(action, actionInput, { activeMountedUi: true });
        }
        const projectedAction = readActionInputFacts().resolveContributedAction?.(action);
        if (!isInteractionCurrent() || !projectedAction
            || (projectedAction.execution.target === 'daemon' && !isDaemonInteractionEnabled())) {
            return createPluginSurfaceHostApiError('unavailable', ['plugin_mounted_caller_unavailable']);
        }
        if (!declared.occurrenceId) {
            return createPluginSurfaceHostApiError('unavailable', ['action_retired']);
        }
        const selected = await actionInputController.selectExactBoundActionInput({
            action,
            expectedOccurrenceId: declared.occurrenceId,
            invocationSurface: 'ui',
        });
        if (selected.kind === 'unavailable') {
            return selected.failure ? createPluginSurfaceActionFailurePayload(selected.failure)
                : createPluginSurfaceHostApiError('unavailable', [selected.reason]);
        }
        if (selected.kind === 'form') {
            presentActionInputForm({ form: selected.form, signal: mountLifetime.signal, anchor,
                actionId: formatQualifiedPluginActionId(action),
                pickerContext: { machineId: actionInputHost.machineId, serverId: actionInputHost.serverId,
                    sessionId: actionInputHost.sessionId, ...(accountLifetime ? { accountLifetime } : {}),
                    fieldCreationProjection: readActionInputFacts().pluginUiProjection } });
        }
        const result = selected.kind === 'form' ? await selected.result : selected.result;
        if (result.kind === 'cancelled') return null;
        if (result.kind === 'unavailable') {
            return result.failure ? createPluginSurfaceActionFailurePayload(result.failure)
                : createPluginSurfaceHostApiError('unavailable', [result.reason]);
        }
        const structured = reconstructPluginUiSelectedActionInput(result);
        if (!structured) return createPluginSurfaceHostApiError('invalid_payload', ['select_action_input_result_invalid']);
        return await dispatchStructuredAction(action, structured, { activeMountedUi: true });
    };
    const applyComposer = createBoundPluginSurfaceComposerApplyDispatcher({ surfaceContext, hostApi });
    const openSurface = createBoundPluginSurfaceOpenDispatcher({ surfaceContext, hostApi });
    const widgetAreaDispatch = createBoundPluginSurfaceWidgetAreaDispatcher({ surfaceContext, hostApi: {
        handleRequest: (request, options) => hostWidgetArea && isInteractionCurrent()
            ? hostWidgetArea(request, options) : hostApi.handleRequest(request, options),
    } });
    let accountRetirement: Readonly<{ dispose(): void }> | undefined;
    let parentRetirement: Readonly<{ dispose(): void }> | undefined;
    let disposed = false;
    const retire = (): void => {
        if (retired) return;
        retired = true;
    };
    const dispose = (): void => {
        if (disposed) return;
        disposed = true;
        retire();
        // Insertion cleanup only fences admission; cancellation can notify mounted React observers.
        mountLifetime.abort();
        notifyRetirement();
        accountRetirement?.dispose();
        parentRetirement?.dispose();
        hostApi.dispose?.();
        resourceStore?.dispose();
        approvalResultStore?.dispose();
        resourceInvalidationListeners.clear();
    };
    accountRetirement = accountLifetime?.onRetire(dispose);
    if (retired) accountRetirement?.dispose();
    parentRetirement = parentLifetime?.onRetire(dispose);
    if (retired) parentRetirement?.dispose();

    let publishedResourceNamespaceKey: string | undefined;
    let publishedResourceBindingsKey: string | undefined;
    let publishedDeclaredResourceStore: typeof declaredResourceStore;
    let publishedResourceStore: PluginUiResourceStore | undefined;
    return Object.freeze({
        surfaceContext,
        ...(openableSqliteTarget ? { openableSqliteTarget } : {}),
        readAdmittedMachineBinding,
        get actionsReadOnly() { return !canManageActions(); },
        hostApi,
        get resourceStore() {
            const currentStore = resourceStore;
            if (!currentStore || !declaredResourceStore) return currentStore ?? undefined;
            const namespaceKey = declaredResourceStore.readNamespaceKey();
            if (!publishedResourceStore || publishedResourceNamespaceKey !== namespaceKey
                || publishedDeclaredResourceStore !== declaredResourceStore
                || publishedResourceBindingsKey !== machineBindingsKey) {
                publishedResourceNamespaceKey = namespaceKey;
                publishedResourceBindingsKey = machineBindingsKey;
                publishedDeclaredResourceStore = declaredResourceStore;
                // Native hooks reacquire declaration-bound entries when their
                // namespace changes. Bytes, admission and disposal remain with
                // the incumbent store and this physical controller.
                publishedResourceStore = Object.freeze({
                    getEntry: resource => currentStore.getEntry(resource),
                    requiresMachine: resource => currentStore.requiresMachine?.(resource) ?? true,
                    dispose: () => currentStore.dispose(),
                } satisfies PluginUiResourceStore);
            }
            return publishedResourceStore;
        },
        readLiveStreamViewing: (subscriptionId) => liveStreams?.readViewing(subscriptionId) ?? null,
        get installedMethods() { return hostApi.installedMethods; },
        get admissionMethods(): readonly PluginUiHostMethodV1[] {
            return hostApi.admissionMethods;
        },
        interactive: hostApi.installedMethods.length > 0,
        canInteractWithDaemon: () => isInteractionCurrent() && isDaemonInteractionEnabled(false),
        describeUnreachableMachine,
        isRequesterAdmitted: () => callerBinding !== null && isInteractionCurrent(),
        subscribeResourceInvalidations: (listener) => {
            resourceInvalidationListeners.add(listener);
            return () => { resourceInvalidationListeners.delete(listener); };
        },
        dispatchAction,
        applyComposer,
        openSurface,
        widgetArea: widgetAreaDispatch,
        actionControls,
        isCurrent,
        onRetire,
        retire,
        dispose,
        clearCurrentUiContext,
        updateMountedBindings: next => {
            if (!isCurrent()) return false;
            let changed = false;
            const currentFacts = readActionInputFacts();
            const nextMachineResourceIdentity = readMachineResourceBindingIdentity(currentFacts);
            const nextMachineBindingsKey = readMachineBindingsKey(currentFacts, nextMachineResourceIdentity);
            let machineBindingsChanged = false;
            if (!isOpenableContentViewer && machineBindingsKey !== nextMachineBindingsKey) {
                const nextAuthorityKey = readMachineAuthorityKey(currentFacts);
                const nextResourceIdentityKey = stableJsonStringify(nextMachineResourceIdentity);
                const authorityChanged = machineAuthorityKey !== nextAuthorityKey;
                // What the page already read stays while its Machine is out of reach, and that Machine's return continues it.
                const keepsResources = nextMachineBindingsKey === resourceBinding.key
                    || isMachineSupplyOutOfReach(currentFacts, resourceBinding.origin);
                if (!keepsResources) {
                    ordinaryResourceStore?.dispose();
                    ordinaryResourceStore = null;
                    resourceBinding = { key: nextMachineBindingsKey, origin: currentFacts.executionOrigin };
                }
                machineBindingFacts = currentFacts;
                machineAuthorityKey = nextAuthorityKey;
                machineBindingsKey = nextMachineBindingsKey;
                daemon = resolveDaemonBinding(currentFacts);
                const accountResources = hasAccountResources();
                canReadResource = currentFacts.resourceCapability?.readable === true || accountResources;
                canWatchResource = (canReadResource && currentFacts.resourceCapability?.dynamic === true) || accountResources;
                // Capability delivery changes the Machine transport. Account
                // demand keeps its lease while the address and context stay exact.
                if (!keepsResources) {
                    machineBindingsChanged = declaredResourceStore !== null && accountResources
                        && machineResourceIdentityKey === nextResourceIdentityKey;
                    machineResourceIdentityKey = nextResourceIdentityKey;
                    if (!machineBindingsChanged) {
                        declaredResourceStore?.dispose();
                        declaredResourceStore = createDeclaredResourceStore();
                    }
                }
                resourceStore = hostReadResourceStore ?? declaredResourceStore;
                if (authorityChanged) {
                    actionControls?.invalidatePreparations();
                    liveStreams?.dispose();
                    storedImages?.dispose();
                    downloads?.dispose();
                    liveStreams = createLiveStreams();
                    storedImages = createStoredImages();
                    downloads = createDownloads();
                    actionInputHost = createActionInputHost();
                    actionInputController = createActionInputController();
                }
                machineApiBindings = createMachineApiBindings();
                // Commit the canonical handler map here, before the existing
                // single refresh lets presentation read its new method set.
                void hostApi.installedMethods;
                changed = true;
            }
            if (mountedOpenConnectedAccounts !== next.openConnectedAccounts) {
                mountedOpenConnectedAccounts = next.openConnectedAccounts;
                openConnectedAccounts = mountedOpenConnectedAccounts
                    ? createPluginOpenConnectedAccountsHostApiHandler(mountedOpenConnectedAccounts, isCurrent) : undefined;
                changed = true;
            }
            declaredResourceStore?.reconcile({ machineBindingsChanged });
            if (isOpenableContentViewer || mountedHandlerFactory === next.createMountedHostApiHandlers) return changed;
            disposeMountedBundle();
            mountedHandlerFactory = next.createMountedHostApiHandlers;
            mountedHandlerBundle = mountedHandlerFactory?.({ isCurrent: isInteractionCurrent });
            if (mountedHandlersActivated) mountedHandlerBundle?.activate?.();
            mountedHandlerBundle?.setCurrentUiContextEligibility?.(currentUiContextEligible);
            if (currentUiContextEnrichment) mountedHandlerBundle?.currentUiContext?.publish(currentUiContextEnrichment);
            return true;
        },
        activateMountedHostApiHandlers,
        setCurrentUiContextEligibility,
    });
}

/**
 * Mount-scoped controller. Rebuilt only when a fact that changes what is
 * installable changes — never on an environment refresh — and disposed when the
 * mount retires it, so a `notify` it published or a `confirm` it opened retires
 * with the surface (§3.4) and in-flight daemon work is fenced.
 */
export function useBoundPluginSurfaceController(input: Readonly<{
    facts: BoundPluginSurfaceFacts & Readonly<{ actionInputSelectionFactsKey: PluginActionInputSelectionSnapshot }>;
    binding?: BoundPluginSurfaceBinding;
}>): BoundPluginSurfaceController {
    const sideChat = useSideChat();
    const facts = input.facts;
    useServerScopedMachine(facts.serverId, facts.machineId, canManageMachine);
    const binding = input.binding;
    // Admission of the exact Account caller changes execution authority. Keep
    // incidental Availability delivery out of the physical lifetime, but do not
    // retain a controller whose captured dispatch binding was still absent.
    const accountCallerAdmitted = facts.accountExecutionOrigin
        ? resolvePluginSurfaceCallerBinding(facts) !== null : null;
    const currentMachineAuthority = readMachineAuthorityKey(facts);
    const machineAuthorityLifetime = React.useRef({
        current: currentMachineAuthority, origin: facts.executionOrigin, admitted: false, key: { authority: currentMachineAuthority },
    });
    const committedMachineAuthority = machineAuthorityLifetime.current;
    // The Account renderer can keep its document while Administration
    // revalidates the same Machine source. Live transport still consumes the
    // current facts in updateMountedBindings.
    const retainsMachinePresentation = facts.accountExecutionOrigin && committedMachineAuthority.admitted
        && isMachineSupplyOutOfReach(facts, committedMachineAuthority.origin);
    // Initial binding delivery keeps the same controller. A changed or
    // removed admitted source retires it only when that render commits.
    const renderedMachineAuthority = committedMachineAuthority.current === currentMachineAuthority || retainsMachinePresentation
        ? committedMachineAuthority
        : { current: currentMachineAuthority, origin: facts.executionOrigin, admitted: false,
            key: committedMachineAuthority.admitted ? { authority: currentMachineAuthority } : committedMachineAuthority.key };
    const machineDisplayNameRef = React.useRef(facts.machineDisplayName);
    machineDisplayNameRef.current = facts.machineDisplayName;
    const executionOriginSelectionKindRef = React.useRef(facts.executionOriginSelectionKind);
    executionOriginSelectionKindRef.current = facts.executionOriginSelectionKind;
    const executionOriginRefusalRef = React.useRef(facts.executionOriginRefusal);
    executionOriginRefusalRef.current = facts.executionOriginRefusal;
    const daemonConnectionFailureRef = React.useRef(facts.daemonConnectionFailure);
    daemonConnectionFailureRef.current = facts.daemonConnectionFailure;
    const interactionEnabledRef = React.useRef(facts.interactionEnabled);
    interactionEnabledRef.current = facts.interactionEnabled;
    const isInteractionEnabled = React.useCallback(() => interactionEnabledRef.current, []);
    const contributedActionResolverRef = React.useRef(facts.resolveContributedAction);
    React.useLayoutEffect(() => { contributedActionResolverRef.current = facts.resolveContributedAction; }, [facts.resolveContributedAction]);
    const hasContributedActionResolver = facts.resolveContributedAction !== undefined;
    const resolveContributedAction = React.useCallback<NonNullable<BoundPluginSurfaceFacts['resolveContributedAction']>>(
        identity => contributedActionResolverRef.current?.(identity) ?? null,
        [],
    );
    const executionOriginCurrentRef = React.useRef(binding?.isExecutionOriginCurrent);
    executionOriginCurrentRef.current = binding?.isExecutionOriginCurrent;
    const isExecutionOriginCurrent = React.useCallback<NonNullable<BoundPluginSurfaceBinding['isExecutionOriginCurrent']>>(
        options => executionOriginCurrentRef.current?.(options) !== false, []);
    // A widget mount's frame says the Machine sentence once; any other mount has no frame to lend it to.
    const lendMachineNotice = React.useContext(WidgetFrameBodyNoticeContext);
    const lendMachineNoticeRef = React.useRef(lendMachineNotice);
    lendMachineNoticeRef.current = lendMachineNotice;
    const onMachineUnavailable = React.useCallback(
        (describe: WidgetFrameBodyNoticeSource) => lendMachineNoticeRef.current?.(describe), [],
    );
    const daemonInteractionEnabledRef = React.useRef(facts.daemonInteractionEnabled);
    daemonInteractionEnabledRef.current = facts.daemonInteractionEnabled;
    const isDaemonInteractionEnabled = React.useCallback(
        () => daemonInteractionEnabledRef.current,
        [],
    );
    const daemonConnectionPendingRef = React.useRef(input.facts.isDaemonConnectionPending);
    daemonConnectionPendingRef.current = input.facts.isDaemonConnectionPending;
    const isDaemonConnectionPending = React.useCallback(() => daemonConnectionPendingRef.current?.() === true, []);
    const clientExecutableAdmissionRef = React.useRef(facts.readClientExecutableAdmission);
    React.useLayoutEffect(() => { clientExecutableAdmissionRef.current = facts.readClientExecutableAdmission; }, [facts.readClientExecutableAdmission]);
    const readClientExecutableAdmission = React.useCallback(() => clientExecutableAdmissionRef.current?.() ?? null, []);
    // The mounted source publishes the current selected dependency snapshot;
    // unrelated catalog delivery is not work or a lifetime at this reader.
    const actionInputFactsRef = React.useRef(facts);
    actionInputFactsRef.current = facts;
    const readActionInputFacts = React.useCallback(() => actionInputFactsRef.current, []);
    // Initial admission fills this mount's selector; it does not replace the
    // physical mount or cancel Account reads started before delivery. Once a
    // selectable contract exists, replacement/withdrawal still retires it.
    const selectedActionInputs = facts.actionInputSelectionFactsKey.selected.length === 0
        ? null : facts.actionInputSelectionFactsKey;
    const selectionLifetime = React.useRef({ selection: selectedActionInputs, key: selectedActionInputs });
    // A Machine that is out of reach, or just back, has not answered yet: that withdraws no choice it offered before.
    const selectionUnanswered = Boolean(facts.accountExecutionOrigin) && !facts.actionInputSelectionFactsKey.hasPluginProjection
        && isSameMachineSupply(facts, committedMachineAuthority.origin);
    if (selectionLifetime.current.selection !== selectedActionInputs && !selectionUnanswered) {
        const { selection, key } = selectionLifetime.current;
        const continues = selection === null || (selectedActionInputs !== null && sameStrictJsonValue(selection, selectedActionInputs));
        selectionLifetime.current = { selection: selectedActionInputs, key: continues ? key : facts.actionInputSelectionFactsKey };
    }
    const actionInputSelectionFactsKey = selectionLifetime.current.key;
    const controller = React.useMemo(
        () => createBoundPluginSurfaceController({
            sideChat,
            facts: { ...facts, get machineDisplayName() { return machineDisplayNameRef.current; },
                get supplyMachineIds() { return actionInputFactsRef.current.supplyMachineIds; },
                get executionOriginSelectionKind() { return executionOriginSelectionKindRef.current; },
                get executionOriginRefusal() { return executionOriginRefusalRef.current; },
                get daemonConnectionFailure() { return daemonConnectionFailureRef.current; },
                isDaemonInteractionEnabled, isDaemonConnectionPending, readClientExecutableAdmission, isInteractionEnabled, onMachineUnavailable,
                readActionInputFacts,
                resolveContributedAction: hasContributedActionResolver ? resolveContributedAction : undefined },
            binding: { ...binding, isExecutionOriginCurrent },
        }),
        // eslint-disable-next-line react-hooks/exhaustive-deps -- the memo is keyed
        // on the facts themselves; `facts`/`binding` are caller-built objects whose
        // identity would otherwise churn the controller on every parent render and
        // retire every subscription the mounted surface holds (UI-D03).
        [
            sideChat,
            facts.pluginId,
            facts.contributionId,
            facts.rendererKind,
            facts.surfaceId,
            facts.placement,
            facts.platform,
            facts.channel,
            facts.accountExecutionOrigin ? null : facts.machineId,
            facts.serverId,
            facts.sessionId,
            facts.targetAuthorityKey,
            // Validation may reconstruct equal custody on a new descriptor.
            // Custody facts, not that allocation, identify the controller.
            // An Account caller is owned by its captured Account origin below.
            // Late Machine target-selection facts fence selected operations,
            // not the unchanged Account renderer or an already-entered read.
            facts.accountExecutionOrigin ? null : stableJsonStringify(facts.targetSourceCustody ?? null),
            facts.occurrenceId,
            facts.accountExecutionOrigin ? renderedMachineAuthority.key : facts.daemonOccurrenceId,
            stableJsonStringify(facts.accountExecutionOrigin ?? null),
            accountCallerAdmitted,
            facts.readCurrentUiContext,
            facts.accountExecutionOrigin ? null : stableJsonStringify(facts.executionOrigin ?? null),
            facts.accountExecutionOrigin ? null : facts.resourceCapability?.readable,
            facts.accountExecutionOrigin ? null : facts.resourceCapability?.dynamic,
            facts.accountLifetime,
            facts.parentLifetime,
            facts.isHostCurrent,
            facts.mountInstanceKey,
            actionInputSelectionFactsKey,
            readActionInputFacts,
            hasContributedActionResolver,
            resolveContributedAction,
            joinResourceScope(facts.resourceScope),
            binding?.executeHostAction,
            binding?.scopeActionOwner,
            binding?.openSurface,
            binding?.resourceNavigation?.targetKind,
            binding?.resourceNavigation?.openSurface,
            binding?.executeContributedAction,
            binding?.onApprovalPending,
            binding?.readResource,
            binding?.watchResource,
            binding?.openableContent,
            binding?.mountedHostApiHandlers,
            binding?.disposeMountedHostApiHandlers,
        ],
    );
    React.useEffect(() => () => lendMachineNoticeRef.current?.(null), [controller]);
    useUiSurfaceOwnerLifetime(controller);
    const [, refreshMountedBindings] = React.useReducer((revision: number) => revision + 1, 0);
    const machineInteractionReady = facts.accountExecutionOrigin !== undefined && facts.accountExecutionOrigin !== null
        && controller.canInteractWithDaemon();
    React.useLayoutEffect(() => {
        const changed = controller.updateMountedBindings?.({ createMountedHostApiHandlers: binding?.createMountedHostApiHandlers,
            openConnectedAccounts: binding?.openConnectedAccounts });
        machineAuthorityLifetime.current = renderedMachineAuthority;
        // A cached lease is not interaction admission. Remember the canonical
        // controller's positive committed fact, and retain it through later
        // readiness loss until the authority key itself changes.
        if (facts.accountExecutionOrigin && controller.canInteractWithDaemon()) renderedMachineAuthority.admitted = true;
        if (changed) {
            // The physical Host captured the previous presentation binding
            // during render. Read the new committed bundle once; the unchanged
            // factory on that render makes this update settle immediately.
            refreshMountedBindings();
        }
    }, [controller, binding?.createMountedHostApiHandlers, binding?.openConnectedAccounts,
        facts.pluginUiProjection?.resourcesById, facts.resourceDeclarations,
        readMachineBindingsKey(facts), renderedMachineAuthority, machineInteractionReady]);
    React.useLayoutEffect(() => {
        // A mounted-handler factory runs during render to contribute its
        // methods, but external registration remains a committed layout
        // effect. The exact mounted bundle makes replayed activation idempotent.
        controller.activateMountedHostApiHandlers?.();
    }, [controller]);
    const connectionPending = facts.isDaemonConnectionPending?.() === true;
    const readAdmission = facts.readClientExecutableAdmission;
    const subscribeAdmission = facts.subscribeClientExecutableAdmission;
    const currentAccountLifetime = facts.accountLifetime;
    // No Machine can run this mount and it is not connecting: nothing it asks will answer, so a glance that asks
    // nothing still has its frame say what to do (add a machine, or open the plugin), as a refused call would.
    const machineSettledUnavailable = (facts.executionOriginSelectionKind === 'unavailable' || Boolean(facts.homeMachineOutage))
        && !connectionPending && !facts.daemonInteractionEnabled;
    // It leaves when that stops holding (connecting again, or the mount can interact): the frame re-reads the wording
    // only on store changes, never on this mount's own facts.
    React.useEffect(() => {
        const describe = controller.describeUnreachableMachine;
        if (!machineSettledUnavailable || !describe) return;
        lendMachineNoticeRef.current?.(describe);
        return () => lendMachineNoticeRef.current?.(null);
    }, [controller, facts.homeMachineAvailability, facts.homeMachineOutage, machineSettledUnavailable]);
    React.useLayoutEffect(() => {
        let compositionUnsubscribe: (() => void) | null = null;
        const syncCompositionObserver = (
            admission: ReturnType<NonNullable<typeof readAdmission>> | undefined,
        ) => {
            const shouldObserve = admission?.activation.status === 'establishing'
                && isPluginUiClientExecutableAccountCurrent(admission.accountLifetime, currentAccountLifetime);
            if (shouldObserve && !compositionUnsubscribe) {
                compositionUnsubscribe = getInstalledPluginUiClientExecutableComposition().subscribe(
                    () => controller.hostApi.notifyConnectionSettled?.(),
                );
            } else if (!shouldObserve && compositionUnsubscribe) {
                compositionUnsubscribe();
                compositionUnsubscribe = null;
            }
        };
        let lastAdmission = readAdmission?.();
        controller.hostApi.notifyConnectionSettled?.();
        syncCompositionObserver(lastAdmission);
        const unsubscribeProjection = subscribeAdmission?.(() => {
            const nextAdmission = readAdmission?.();
            if (
                nextAdmission?.activation === lastAdmission?.activation
                && nextAdmission?.projection === lastAdmission?.projection
                && nextAdmission?.mountedActionProjections === lastAdmission?.mountedActionProjections
                && nextAdmission?.accountLifetime === lastAdmission?.accountLifetime
            ) {
                return;
            }
            lastAdmission = nextAdmission;
            controller.hostApi.notifyConnectionSettled?.();
            syncCompositionObserver(nextAdmission);
        });
        return () => {
            unsubscribeProjection?.();
            compositionUnsubscribe?.();
        };
    }, [
        controller,
        connectionPending,
        facts.daemonInteractionEnabled,
        facts.resolveContributedAction,
        readAdmission,
        subscribeAdmission,
        currentAccountLifetime,
    ]);
    return controller;
}

function joinResourceScope(
    scope: readonly PluginUiSurfaceContextV1['resourceScope'][number][] | undefined,
): string {
    return (scope ?? EMPTY_RESOURCE_SCOPE).map((entry) => JSON.stringify(entry)).join('|');
}

function serializeBoundPluginSurfaceResourceContext(
    context: PluginResourceContextV1 | undefined,
): string {
    return context === undefined ? '' : stableJsonStringify(context);
}

/**
 * A contribution's declared `requiredHostMethods` — a renderer ADMISSION
 * requirement (§3.4), never an availability claim. An unparseable declaration
 * fails closed as an unsatisfiable requirement rather than as "requires nothing".
 */
export function readRequiredPluginSurfaceHostMethods(
    value: unknown,
): readonly PluginUiHostMethodV1[] | null {
    if (value === undefined) return Object.freeze([]);
    if (!Array.isArray(value)) return null;
    const methods: PluginUiHostMethodV1[] = [];
    for (const method of value) {
        const parsed = PluginUiHostMethodV1Schema.safeParse(method);
        if (!parsed.success) return null;
        methods.push(parsed.data);
    }
    return Object.freeze(methods);
}

/**
 * Renderer admission: every declared required method must be in the mount's
 * factually installed set.
 */
export function areRequiredPluginSurfaceHostMethodsInstalled(
    required: readonly PluginUiHostMethodV1[] | null,
    installed: readonly PluginUiHostMethodV1[],
): boolean {
    return required !== null && required.every((method) => installed.includes(method));
}
