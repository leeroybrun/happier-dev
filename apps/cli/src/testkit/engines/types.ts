import type { SessionProviderBindingMetadataV1 } from '@happier-dev/protocol';
import type { AgentCliSessionCommandDeclarationV1, AgentConnectedAccountLaunchContributionV1, AgentRuntime, AgentRuntimeFactory } from '@happier-dev/plugin-sdk/agents/runtime';
import type { AgentExternalSessionsManagedEndpointRead } from '@happier-dev/plugin-sdk/sessions/external';
import type { PluginServices } from '@happier-dev/plugin-sdk';
import type { AcpCatalogDefinitionV1 } from '@happier-dev/protocol/acp/catalog/catalogSchemasV1';
import type { NativeAgentSessionHostServiceOwners } from '@/agent/runtime/registry/engineRegistry/nativeAgentSession';

/** One request in which the vendor was asked to run its model, as the vendor saw it. */
export type VendorPrompt = Readonly<{
  text: string;
  model: string | null;
  /** The effort it ran with; null when nobody named one, not even the vendor. */
  effort: string | null;
  /** The vendor's own conversation it ran in. */
  conversation: string;
  /** The vendor conversation this process was told to continue; null when it started a new one. */
  resumed: string | null;
}>;

export type VendorUse = Readonly<{
  input: number;
  output: number;
  /** Claude can save an assistant record without the provider message ID. */
  withoutReplyId?: true;
  /** Older Codex sends only a running counter. */
  cumulativeOnly?: true;
}>;
export type VendorAnswer = 'allowed' | 'allowed from now on' | 'refused';
export type VendorTool = Readonly<{ name: string; input: Readonly<Record<string, unknown>> }>;

/**
 * The simulated vendor behind one real Agent plugin. It speaks the vendor's own wire format and
 * records what arrived; it never sees Happier's types, so a wrong translation in the plugin shows.
 */
export interface SimulatedVendor {
  /** Replay the Agent's ACP frames, substituting the current conversation for the recorded parent ID. */
  readonly acp?: Readonly<{
    notify(method: string, update: object, childSessionId?: string): void;
    requestPermission(params: Readonly<{ sessionId: string; toolCall: object; options: readonly object[] }>): Promise<VendorAnswer>;
  }>;
  readHistory?: AgentExternalSessionsManagedEndpointRead;
  readonly prompts: readonly VendorPrompt[];
  readonly steers: readonly string[];
  /** How often the vendor was told to stop the running turn. */
  readonly stops: number;
  /** How many of its processes are alive. */
  readonly running: number;
  /** Answer text of the running turn; `use` is what the model call behind it used, reported the vendor's way. */
  say(text: string, use?: VendorUse): Promise<void>;
  finishTurn(): Promise<void>;
  /** End the running ACP request with a recorded vendor error reply. */
  refuseTurn?(error: Readonly<{ code: number; message: string; data?: object }>): void;
  /** Ask the person for a tool; resolves with what the vendor was told. A vendor told 'allowed from now on' does not ask again by itself. */
  askForTool(tool: VendorTool, runAllowedTool?: () => Promise<void>): Promise<VendorAnswer>;
  askForFileEdit?(edit: Readonly<{ path: string; oldText: string; newText: string }>): Promise<VendorAnswer>;
  /** Play what the real CLI wrote, optionally in reply to the person's Stop. */
  replay?(frames: readonly unknown[], onStop?: true): Promise<void>;
  reportUnreadEvents?(): void;
  requestAcpExtension?(method: string, params: object): Promise<unknown>;
  /** End the running turn because the account has reached its usage limit. */
  hitUsageLimit(): Promise<void>;
  /** End the running turn because the plan lacks the model; only for an engine whose vendor reports that as a sign-in error. */
  refusePlan?(message: string): Promise<void>;
  /** From now on the vendor starts nothing and says why. */
  refuseStart(reason: string, acpCode?: number): void;
  /** Take the next message, but break the connection instead of confirming it. */
  loseNextAnswer(activityBeforeRefusal?: 'before-refusal'): void;
  /** Refuses the next message before any work, where the vendor's protocol can do so after taking it. */
  refuseNextMessage?(reason: string): void;
}

export type SimulatedEngine = Readonly<{
  /** The Agent's id in the catalog; its declaration there says which scenarios apply. */
  agentId: string;
  runtime: AgentRuntime;
  /** Only the process, transport and storage boundaries the plugin reaches; all else is unavailable. */
  services: { readonly [Service in keyof PluginServices]?: object };
  /** Outstanding relay clients when the fixture already owns a process transport. */
  readLiveRelayClients?: () => number;
  /** Host owners of a Session that the simulated vendor calls back into. */
  sessionOwners?: Partial<NativeAgentSessionHostServiceOwners>;
  /** What the plugin declares about its connected accounts; needed for a Run on one. */
  connectedAccountLaunch?: AgentConnectedAccountLaunchContributionV1;
  cliSessionCommand?: AgentCliSessionCommandDeclarationV1;
  /** The person's own definition, for an Agent they configured with their executable. */
  configuredAcp?: AcpCatalogDefinitionV1;
  cwd: string;
  env?: Readonly<Record<string, string>>;
  launchSecret?: Readonly<{ name: string; value: string }>;
  model: string;
  /** The Provider the model comes from, for a conversation that a Provider serves. */
  providerBinding?: SessionProviderBindingMetadataV1;
  /** The person's choice; null when they made none. */
  effort: string | null;
  /** The option in which this Agent offers its effort. */
  effortOption: string;
  /** The tool a person can allow for longer than once, where it matters which; null when the Agent offers none. */
  grantableTool?: VendorTool | null;
  vendor: SimulatedVendor;
}>;

export type WithSimulatedEngine = (run: (engine: SimulatedEngine) => Promise<void>) => Promise<void>;

export type CloudSituation = 'paused' | 'credit' | 'empty' | 'quiet' | 'lateStop' | 'stop' | 'quick' | 'restartRunning' | 'restartEnded';
export type CloudEnd = { text: string } | 'paused' | 'empty';

export interface CloudVendor {
  readonly services: PluginServices;
  readonly submissions: readonly string[];
  readonly reads?: readonly string[];
  readonly turnId?: string;
  readonly stops: number;
  end(outcome: CloudEnd): void;
  /** The next submit or observation returns the vendor's exhausted-account response. */
  exhaust?(): void;
  repeatPriorEnd?(): void;
  /** Release the disconnected observer while the vendor is still working. */
  quiet?(): void;
  releaseFinishedStream?(): void;
  dispose?(): void;
}

export type CloudEngine = Readonly<{
  agentId: string;
  manifest: unknown;
  factory: AgentRuntimeFactory;
  environment: { savedEnvironmentId: string } | { repository: { repo: string; branch: string } };
  retainedId: string;
  createVendor: () => CloudVendor;
  unsupported: Partial<Record<CloudSituation, string>>;
  freshSession?: true | CloudSituation;
  pause?: { failure: string } | { notice: string };
  creditRefusal?: string;
  emptyOutcome?: { failure: string } | { statusMessageId: RegExp };
  quietFailure?: string;
  lateStopRace?: true;
}>;
