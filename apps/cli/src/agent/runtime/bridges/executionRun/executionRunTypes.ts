import type { PersonalSessionModelRef } from '@happier-dev/protocol/providers/selection/v2';
import type { ProjectSessionDefaultsContextSelectionV1 } from '@happier-dev/protocol/projects/projectSessionDefaultsSelectionV1';
import type {
  AcpConfigOptionOverridesV1,
  ActionExecuteFailure,
  AgentSessionConfigurationSnapshotV1,
  BackendTargetRefV1,
  BackendTargetRefV2Input,
  ConnectedServiceBindingsV2,
  ExecutionRunDisplay,
  ExecutionRunIntent,
  ExecutionRunInitialInputV1,
  ExecutionRunLaunchOrigin,
  ExecutionRunRequestedConfiguration,
  ExecutionRunResumeHandle,
  ExecutionRunConnectedServicesLaunchV1,
  ExecutionRunResultContractV1,
  HappierStructuredInputV1,
  PortableRuntimeDescriptorV1,
  SessionInputCausalPermissionAuthorityV1,
  SessionCapabilitySelectionV1,
  SecretReferenceOverlayV1,
  TeamCredentialProviderModelSelectionV1,
  ExecutionRunError,
  ExecutionRunPublicState,
  ReviewCommentPrincipalHeaderV1,
} from '@happier-dev/protocol';
import type { PermissionIntent } from '@happier-dev/agents';
import type { ExecutionRunBackendController } from '@/agent/executionRuns/controllers/types';
import type { DurableProviderInputAcceptanceV1 } from '@happier-dev/agent-session-host/providerInputOutcome';
import type {
  ExecutionRunStructuredMeta,
  ExecutionRunStructuredOutputRecovery,
} from '@/agent/executionRuns/profiles/ExecutionRunIntentProfile';
import type { ExecutionRunPermissionRequestStoreProvider } from './executionRunPermissionResponseTarget';
import type { ExecutionRunWorkflowObservationSink } from './executionRunWorkflowObservation';
import type { AgentProbeModel } from '@happier-dev/protocol/capabilities';
import type { FollowPolicyV1 } from '@happier-dev/protocol/sessions/follow/sessionFollowPolicyV1';

export type ExecutionRunNativeOfferedModelReader = (request: Readonly<{
  backendTarget: BackendTargetRefV1 | BackendTargetRefV2Input;
  modelId: string;
  cwd: string;
  runtimeDescriptorV1?: PortableRuntimeDescriptorV1;
  connectedServices?: ConnectedServiceBindingsV2 | null;
  secretReferenceOverlay?: SecretReferenceOverlayV1;
}>, signal?: AbortSignal) => Promise<AgentProbeModel | undefined>;

export type ExecutionRunManagerStartParams = Readonly<{
  /** Scope already admitted by the Review round owner for this start only. */
  preparedReviewScmScope?: import('@happier-dev/protocol').ReviewScmScopeV1;
  reviewVerification?: import('@happier-dev/protocol/reviews/reviewRoundBindingV1').ReviewVerificationScopeV1;
  replay?: import('@happier-dev/protocol').ExecutionRunReplaySeedRequest;
  requesterExecutionAuthorization?: import('@happier-dev/protocol/actions/externalActionApi').ExternalActionExecutionAuthorizationV1;
  /** Settled requester identity for this attached native start. Never an Action input. */
  nativeRequester?: import('@/agent/runtime/session/process/executionRunSnapshotProtocol').ExecutionRunNativeRequesterIdentity | null;
  /** Host-prepared background for the bounded first turn. */
  sideQuestionReplaySeed?: string;
  /** Original nonsecret Review output choice, independent of the reviewer's own input. */
  reviewOutputSelection?: import('@happier-dev/protocol/reviews/reviewNarration').ReviewOutputSelection | null;
  /** Existing Account Voice invocation admitted by the signed Action front door; live only. */
  actionInvocation?: import('@happier-dev/protocol/sessions/creation/externalActionRequesterInvocationBaseV1').ExternalActionRequesterInvocationBaseV1;
  /** Host-only caller lifetime for pending Voice initialization; detached after start accepts. */
  signal?: AbortSignal;
  projectLaunchContext?: import('@/agent/runtime/registry/engineRegistryTypes').ExecutionRunProjectLaunchContext;
  projectContext?: ProjectSessionDefaultsContextSelectionV1;
  /** Admitted Project context copied from a retained launch by the host. */
  retainedProjectContext?: ProjectSessionDefaultsContextSelectionV1;
  projectSetupOperation?: import('@/workspaces/projectSetup/projectSetupExecution').ProjectSetupOperationContext;
  /** Nonsecret host-admitted custody identity; never accepted from authored Run input. */
  requesterWorkAttributionV1?: import('@/daemon/lifecycle/requesterWorkAttribution').RequesterWorkAttributionV1;
  /** Start admission refused this Review Run the installed Account's Review ports. */
  installedReviewCustody?: 'refused';
  /** Private ports already bound by Review admission, when a new round supplies them. */
  requesterReviewPorts?: import('@/agent/executionRuns/profiles/review/reviewComments').RequesterReviewRunPorts;
  /** Session association is explicit; `null` is a daemon-owned detached run. */
  sessionId: string | null;
  /** Absolute depth stamped by host admission; parent refs are correlation only. */
  workDepth?: number;
  /** Host-only store bound to this exact Run occurrence when it differs from the bridge default. */
  getPermissionRequestStore?: ExecutionRunPermissionRequestStoreProvider;
  /** Host-private exact Workflow invocation projection; never persisted with Run state. */
  workflowObservationSink?: ExecutionRunWorkflowObservationSink;
  /** Host-private identity from an admitted Workflow Action leaf, never authored input. */
  workflowRunId?: string;
  /** That Workflow's accepted origin Session for a detached Run; host-private, never authored input. */
  workflowOriginSessionId?: string;
  /** A step of the owner's own Workflow starts this Run, so they picked its Agent there; host-only, never authored input. */
  ownWorkflowStep?: true;
  /** Account of the person who started the Run through its own Session. */
  personStarterAccountId?: string;
  /** Account this Run was admitted for, decided once at admission. Null when the admission named none. */
  admittedAccountId?: string | null;
  /** The caller was known only through a Session receipt that names no owner. */
  admittedWithoutAccount?: 'session_receipt';
  /** Exact admitted invocation corpus; host-private and never reconstructed from Run input. */
  workflowScope?: NonNullable<ReviewCommentPrincipalHeaderV1['workflowScope']>;
  intent: ExecutionRunIntent;
  roleId?: string;
  launchProfileId?: string;
  /** Host-resolved prompt choices. An empty object means the Preset supplied no overrides. */
  admittedRunPromptBehaviorOverrides?: import('@happier-dev/protocol/prompts/codingPromptBehaviorV1').CodingPromptBehaviorOverridesV1;
  /** Assignment projected by the existing Crew start admission. */
  startedCrewRow?: import('@happier-dev/protocol/prompts/roles/sessionRolesSnapshot').StartedCrewRowV1;
  /** Host-resolved admission snapshot, never a caller-authored RPC field. */
  resolvedRole?: import('@happier-dev/protocol').ResolvedRoleV1;
  roleSessionMetadata?: unknown;
  promptCredentials?: import('@/persistence').StoredCredentials;
  /** Host-private native catalog reader bound to the admitted executable snapshot. */
  readNativeOfferedModel?: ExecutionRunNativeOfferedModelReader;
  runnerAgentTarget?: import('@happier-dev/protocol').AgentExecutionTargetV1;
  /** Host-prepared model fact reused by invocation shaping; never retained Run input. */
  nativeOfferedModel?: AgentProbeModel;
  backendTarget: BackendTargetRefV1;
  accountSettings?: Readonly<Record<string, unknown>> | null;
  childSelection?: 'agentDefault';
  instructions?: string;
  /** Explicit attached-run creation without an initial turn. */
  initialInput?: ExecutionRunInitialInputV1;
  /** Host-derived reviewer provenance; never admitted from a public Run request. */
  reviewNarration?: Readonly<{ phase: 'writing'; provenance: import('@happier-dev/protocol').ScmDiffSummaryReviewProvenance }>;
  /** Host-stamped Action identity used only to rejoin the same accepted start. */
  actionRequestId?: string;
  /** This Run's place when one request starts several; absent for the first. */
  fanoutIndex?: number;
  /**
   * Intent-scoped configuration. The execution-run substrate treats this as opaque,
   * but execution-run profiles and backends may interpret it.
   */
  intentInput?: unknown;
  /** Canonical host-owned structured input for the initial native turn. */
  structuredInput?: HappierStructuredInputV1;
  /** Stable authored identity for the initial input; never regenerated downstream. */
  localInputId?: string;
  /** Exact contract for the initial turn only; later sends carry their own. */
  resultContract?: ExecutionRunResultContractV1;
  /** Per-Run cwd selected by the workspace owner. */
  cwd?: string;
  /** Canonical managed MCP selection for this Run. */
  capabilitySelection?: SessionCapabilitySelectionV1;
  allowedTools?: import('@happier-dev/protocol/runtime/agentSessionV1').AgentSessionConfigurationSnapshotV1['allowedTools'];
  unlistedTools?: import('@happier-dev/protocol/runtime/agentSessionV1').AgentSessionConfigurationSnapshotV1['unlistedTools'];
  acpSessionModeId?: string;
  runtimeDescriptorV1?: PortableRuntimeDescriptorV1;
  display?: ExecutionRunDisplay;
  launchOrigin?: ExecutionRunLaunchOrigin;
  /**
   * Optional connected-services selection for the run backend. Omitted (undefined) means
   * "apply the session-spawn account-settings defaulting"; null means "explicitly native".
   * Connected selections fail closed at backend resolution when the daemon cannot
   * resolve + materialize the selected auth.
   */
  connectedServices?: ConnectedServiceBindingsV2 | null;
  /**
   * Bare per-service default tokens (RO-F5): serviceIds asking for their STORED account default,
   * threaded from the run-start request alongside `connectedServices`. The run-start CS owner resolves
   * each to a concrete binding and merges it UNDER any explicit pin (explicit wins); a missing stored
   * default fails closed. Empty on resume — the persisted selection is already concrete.
   */
  connectedServicesDefaultServiceIds?: readonly string[];
  /**
   * Optional model selection for the run backend, mirroring session-spawn `modelId`. Threaded to
   * the plugin backend spawn through the unified runtime; per-provider application is plugin-owned.
   */
  modelId?: string;
  /** Exact re-resolvable Agent/Provider/model tuple for this run. */
  modelSelection?: PersonalSessionModelRef | null;
  /** Exact recipient-safe Team resource/model tuple for this run. */
  teamCredentialModel?: TeamCredentialProviderModelSelectionV1;
  /**
   * Optional canonical agent config-option overrides (e.g. reasoning effort) for the run backend,
   * reusing the SAME `AcpConfigOptionOverridesV1` shape as session spawn. The `configOptions`
   * shorthand is merged into this at the action boundary before the run request is built.
   */
  sessionConfigOptionOverrides?: AcpConfigOptionOverridesV1;
  secretReferenceOverlay?: SecretReferenceOverlayV1;
  /** Preset secrets left to the starter's own Machine; checked once before the Run exists. */
  requiredMachineSecretNames?: readonly string[];
  /**
   * Host-only active-turn authority for this initial launch. It is purposely
   * absent from persisted run state, so a later resume cannot inherit a stale
   * turn's admission ceiling.
   */
  causalPermissionAuthority?: SessionInputCausalPermissionAuthorityV1;
  /** Host-private cause of this launch. */
  actionRequestAttributionV1?: import('@happier-dev/protocol/actions/actionRequestAttributionV1').ActionRequestAttributionV1;
  permissionMode: string;
  approvalProfileId?: string | null;
  /** Captured selection provenance; authored Run input cannot set this. */
  approvalProfileTeamOrGroupDerived?: boolean;
  /** Host-captured creation choice, retained independently of later defaults. */
  nativeSandbox?: AgentSessionConfigurationSnapshotV1['nativeSandbox'];
  workspaceWrites?: 'allow' | 'deny';
  retentionPolicy: 'ephemeral' | 'resumable';
  runClass: 'bounded' | 'long_lived';
  ioMode: 'request_response' | 'streaming';
  notifyParentOnCompletion?: boolean;
  /** Captured at creation by the owning Account host; never accepted from Run request input. */
  runReportPolicy?: FollowPolicyV1;
  profileId?: string | null;
  profileSourceCustody?: import('@happier-dev/protocol').PluginSourceCustodyV1 | null;
  // Internal runtime override for bounded-run timeouts. Not part of the public RPC contract.
  boundedTimeoutMs?: number;
  resumeHandle?: ExecutionRunResumeHandle | null;
  parentRunId?: string;
  /** Exact completion recipient from host admission. */
  workerUpdateParentRunId?: string;
  parentCallId?: string;
  // voice_agent-specific configuration (used when intent='voice_agent').
  chatModelId?: string;
  commitModelId?: string;
  commitIsolation?: boolean;
  idleTtlSeconds?: number;
  initialContext?: string;
  initialContextMode?: 'bootstrap' | 'first_turn';
  verbosity?: 'short' | 'balanced';
  bootstrapMode?: 'ready_handshake' | 'none';
  bootstrapTimeoutMs?: number;
  disabledActionIds?: readonly string[];
  transcript?: Readonly<{ persistenceMode?: 'ephemeral' | 'persistent'; epoch?: number }>;
  structuredOutputRecovery?: ExecutionRunStructuredOutputRecovery;
}>;

/**
 * Whose work a Run or one of its turns is. A caller always says it: the person named, the Account owner's own
 * request, or `not_named` when an older record, Home or host didn't tell.
 */
export type ExecutionRunRequestedBy =
  | import('@happier-dev/protocol/actions/actionRequestAttributionV1').ActionRequestAttributionV1
  | 'account_owner'
  | 'not_named';

export type ExecutionRunStartResult = Readonly<{
  actionInvocation?: ExecutionRunManagerStartParams['actionInvocation'];
  runId: string;
  callId: string;
  sidechainId: string;
  requestedConfiguration?: ExecutionRunRequestedConfiguration;
  resolvedSelection?: import('@happier-dev/protocol/execution/runs/requestedConfiguration').ExecutionRunResolvedSelection;
  preparedInstructionsFor?: import('@/agent/voice/agent/voiceAgentTypes').VoicePromptPreparation['preparedInstructionsFor'];
  voiceImageDestination?: string;
  voiceReady?: import('@happier-dev/protocol/execution/runs/responseSchemas').ExecutionRunStartResponse['voiceReady'];
}>;

export type ExecutionRunRuntimeSettings = Readonly<{
  accountSettings?: Readonly<Record<string, unknown>>;
}>;

export type ExecutionRunState = Readonly<{
  connectedServicesDefaultWarning?: ExecutionRunPublicState['connectedServicesDefaultWarning'];
  promoted?: boolean;
  /** Live original admission; public state excludes it and private retention stores only its token. */
  executionAuthorization?: import('@happier-dev/protocol/actions/externalActionApi').ExternalActionExecutionAuthorizationV1;
  /** Private native identity held with this live Run. */
  nativeRequester?: ExecutionRunManagerStartParams['nativeRequester'];
  /** The accepted occurrence's invocation, never reconstructed from authored input or persisted. */
  actionInvocation?: ExecutionRunManagerStartParams['actionInvocation'];
  /** Current controller's live setup facts; never persisted or exposed as public Run state. */
  projectSetup?: import('./executionRunProjectSetup').ExecutionRunProjectSetup | import('./executionRunProjectSetup').SettledExecutionRunProjectSetup;
  /** Existing repository execution port held only by this live Run occurrence. */
  scmComparisonOperations?: import('@/scm/comparisons/comparisonOperations').ScmComparisonOperations;
  /** Retained with this accepted occurrence, independently of public Run state. */
  requesterWorkAttributionV1?: import('@/daemon/lifecycle/requesterWorkAttribution').RequesterWorkAttributionV1;
  /** Start admission refused this Review Run the installed Account's Review ports. */
  installedReviewCustody?: 'refused';
  /** Live requester ports. Never persisted or included in public state. */
  requesterReviewPorts?: ExecutionRunManagerStartParams['requesterReviewPorts'];
  /** Resolved host runtime engine, rather than a requested launch preference. */
  effectiveEngine?: Readonly<{ agentId: string; modelId?: string }>;
  /** What the running Agent calls its effort option, from its own published options. */
  effortOptionId?: string;
  runId: string;
  callId: string;
  sidechainId: string;
  /** Host-admitted parent Run for completion input, retained with this occurrence. */
  parentRunId?: string;
  /** Immutable host-stamped Workflow parent; independent of a watched Session. */
  originWorkflowRunId?: string;
  /** That parent's admitted origin Session, whose SCM evidence this detached Run reads. */
  workflowOriginSessionId?: string;
  /** Account of the person who started the Run through its own Session. */
  personStarterAccountId?: string;
  /** Account this Run was admitted for, decided once at admission. Null when the admission named none. */
  admittedAccountId?: string | null;
  /** The caller was known only through a Session receipt that names no owner. */
  admittedWithoutAccount?: 'session_receipt';
  sessionId: string | null;
  depth: number;
  intent: ExecutionRunManagerStartParams['intent'];
  roleId?: string;
  launchProfileId?: string;
  profileId?: string | null;
  profileSourceCustody?: import('@happier-dev/protocol').PluginSourceCustodyV1 | null;
  backendTarget: BackendTargetRefV1;
  backendId: string;
  instructions: string;
  intentInput?: unknown;
  display?: ExecutionRunDisplay;
  permissionMode: string;
  approvalProfileId?: string | null;
  approvalProfileTeamOrGroupDerived?: boolean;
  workspaceWrites?: 'allow' | 'deny';
  retentionPolicy: ExecutionRunManagerStartParams['retentionPolicy'];
  runClass: ExecutionRunManagerStartParams['runClass'];
  ioMode: ExecutionRunManagerStartParams['ioMode'];
  notifyParentOnCompletion?: boolean;
  runReportPolicy?: FollowPolicyV1;
  /**
   * Cumulative backend turn count for long-lived runs.
   * Persisted in run state so resuming cannot reset enforcement (for example maxTurns).
   */
  turnCount?: number;
  runtimeSettings?: ExecutionRunRuntimeSettings;
  /**
   * Immutable launch record (LC-F2): the re-resolvable launch intent captured at start so every
   * backend recreation on resume rebuilds with the SAME model, config overrides, and connected-service
   * account instead of falling back to a bare backend on ambient/native auth + default model. Contains
   * only safe, re-resolvable inputs — the connected-service SELECTION, never raw credentials, resolved
   * env values, or closures. Dev materializes the selection daemon-side (fail-closed) at resume.
   */
  launch?: Readonly<{
    projectRef?: ProjectSessionDefaultsContextSelectionV1['projectRef'];
    projectSourceRef?: NonNullable<ExecutionRunManagerStartParams['projectContext']>['sourceRef'];
    reviewOutputSelection?: ExecutionRunManagerStartParams['reviewOutputSelection'];
    codingPromptBehaviorOverrides?: ExecutionRunManagerStartParams['admittedRunPromptBehaviorOverrides'];
    nativeSandbox?: AgentSessionConfigurationSnapshotV1['nativeSandbox'];
    selectionSource?: 'explicit' | 'inherited' | 'independent' | 'retained';
    modelSelectionSource?: AgentSessionConfigurationSnapshotV1['model']['selectionSource'];
    cwd?: string;
    capabilitySelection?: SessionCapabilitySelectionV1;
    allowedTools?: ExecutionRunManagerStartParams['allowedTools'];
    unlistedTools?: ExecutionRunManagerStartParams['unlistedTools'];
    acpSessionModeId?: string;
    runtimeDescriptorV1?: PortableRuntimeDescriptorV1;
    launchOrigin?: ExecutionRunLaunchOrigin;
    /** What whoever last gave this Run work may do at most. The host's own next turns and the finished update keep to it. */
    workPermissionAuthority?: SessionInputCausalPermissionAuthorityV1;
    /** Whoever last gave this Run work; its finished update returns under their name. */
    actionRequestAttributionV1?: import('@happier-dev/protocol/actions/actionRequestAttributionV1').ActionRequestAttributionV1;
    modelId?: string;
    modelSelection?: PersonalSessionModelRef;
    runnerAgentTarget?: import('@happier-dev/protocol').AgentExecutionTargetV1;
    teamCredentialModel?: TeamCredentialProviderModelSelectionV1;
    sessionConfigOptionOverrides?: AcpConfigOptionOverridesV1;
    connectedServicesSelection?: ConnectedServiceBindingsV2 | null;
    /**
     * The Run's own Agent for `connectedServicesSelection`, recorded with the
     * resolved selection before materialization. Runtime-only: it lets the Run
     * owner attest its selection while its registration does not yet exist.
     */
    connectedServicesSelectionAgent?: import('@happier-dev/protocol').PluginContributionIdentityV1;
    connectedServicesRegistration?: ExecutionRunConnectedServicesLaunchV1;
    secretReferenceOverlay?: SecretReferenceOverlayV1;
    /** The Account's receipt and the names of the variables this Run needs again. */
    startEnvironment?: Readonly<{
      receipt?: string;
      names: readonly string[];
    }>;
  }>;
  status: 'running' | 'succeeded' | 'failed' | 'cancelled' | 'timeout';
  /** Private checkpoint binding recorded by the finite Review Run owner after preparation. */
  reviewWorkPreparedCwd?: string;
  /** Host-observed native transcript identity; private and independent of a resume handle. */
  ownedVendorSessionId?: string;
  /** Original terminal fact, retained independently of optional parent-report ACK. */
  terminalOccurrenceId?: string;
  startedAtMs: number;
  finishedAtMs?: number;
  error?: ExecutionRunError;
  summary?: string;
  structuredMeta?: ExecutionRunStructuredMeta;
  latestToolResult?: unknown;
  /** The profile's verdict for the turn whose answer was published. */
  publishedTurn?: Readonly<{
    occurrenceId: string;
    turnId: string;
    status: import('@/agent/executionRuns/profiles/ExecutionRunIntentProfile').ExecutionRunProfileBoundedCompleteResult['status'];
  }>;
  /** What a Run started by a Workflow has reported using, for that Workflow's step. Never persisted. */
  workflowUsage?: import('@/usage/exactTurnUsage').ExactTurnUsageAccumulator;
  /** Canonical current/last exact input result retained beyond controller settlement. */
  inputTurns?: Readonly<{
    occurrenceId: string;
    current?: import('@happier-dev/protocol').ExecutionRunInputTurnV1;
    last?: import('@happier-dev/protocol').ExecutionRunInputTurnV1;
  }>;
  resumeHandle?: ExecutionRunResumeHandle | null;
  /** Permission-store projection for the retained content-free Follow frontier; never resume authority. */
  attention?: ExecutionRunPublicState['attention'];
  voiceAgentConfig?: Readonly<{
    profileId?: string | null;
    chatModelId: string;
    commitModelId: string;
    chatModelSelection?: PersonalSessionModelRef;
    commitModelSelection?: PersonalSessionModelRef;
    chatTeamCredentialModel?: TeamCredentialProviderModelSelectionV1;
    commitTeamCredentialModel?: TeamCredentialProviderModelSelectionV1;
    commitConnectedServices?: ConnectedServiceBindingsV2 | null;
    commitIsolation: boolean;
    permissionIntent: PermissionIntent;
    idleTtlSeconds: number;
    initialContext: string;
    voicePolicy?: import('@happier-dev/protocol').ExecutionRunVoiceAgentIntentInputV1['voicePolicy'];
    initialContextMode: 'bootstrap' | 'first_turn';
    verbosity: 'short' | 'balanced';
    bootstrapTimeoutMs?: number;
    disabledActionIds: readonly string[];
    transcript: Readonly<{ persistenceMode: 'ephemeral' | 'persistent'; epoch: number }>;
  }>;
}>;

export type PrepareBoundedExecutionRunInput = (
  input: import('@happier-dev/plugin-sdk/agents/runtime').AgentSessionInput,
  interrupted: boolean,
) => Promise<import('@happier-dev/plugin-sdk/agents/runtime').AgentSessionInput>;

export type RetainedRunSessionInputAttachment = Readonly<{
  release: () => Promise<void>;
  drain?: () => Promise<void>;
  /** Event-driven durable outcome for one exact Pending input identity. */
  awaitInputAdmission: (localId: string) => Promise<DurableProviderInputAcceptanceV1>;
}>;

/** Binds a retained Session-owned Run occurrence to the parent Session input owner. */
export type AttachRetainedRunSessionInput = (params: Readonly<{
  runId: string;
  sidechainId: string;
  controller: ExecutionRunBackendController;
  /** The input this Run starts with. Only its own turn has to answer in the form the start asked for. */
  firstInput?: Readonly<{ localId: string; resultContract?: ExecutionRunResultContractV1 }>;
}>) => RetainedRunSessionInputAttachment | null;

export type ExecutionRunActionParams = Readonly<{
  caller?: import('@/agent/executionRuns/profiles/ExecutionRunIntentProfile').ExecutionRunProfileActionCaller;
  actionId: string;
  input?: unknown;
}>;

export type ExecutionRunActionResult = Readonly<Partial<Omit<ActionExecuteFailure, 'ok'>> & {
  ok: boolean;
  updatedToolResult?: unknown;
  result?: unknown;
}>;

export type ExecutionRunReviewRoundCustody = Pick<ExecutionRunState,
  'requesterReviewPorts' | 'installedReviewCustody' | 'requesterWorkAttributionV1' | 'admittedAccountId' | 'admittedWithoutAccount'>;
