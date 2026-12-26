import * as zMini from '../zodRuntimePolicy.js';
import { z } from '../zodRuntimePolicy.js';
import { lazyZodSchema } from '../lazyZodSchema.js';
import { StrictJsonValueSchema, withStrictJsonInput, type JsonValue } from '../json/strictJsonValue.js';
import { asProtocolZod } from '../plugins/actions/internalProtocolZodAdapter.js';
import { AgentSessionProviderBindingV1Schema, type AgentSessionProviderBindingV1 } from '../providers/sessions/agentSessionProviderBindingV1.js';
import { McpToolLaunchPoliciesV1Schema, type McpToolLaunchPolicyV1 } from '../mcp/servers/tools/resolveMcpToolDecisionV1.js';
import { AgentPermissionIntentV1Schema, AgentSessionToolPolicyShapeV1 } from './permissionIntentV1.js';
import { AGENT_SESSION_RUNTIME_LIMITS_CANDIDATE_V1 as LIMITS } from './agentSessionLimitsV1.js';
import { exactString, ProviderIdSchema, SafeIntegerSchema } from './agentSessionScalarsV1.js';

// Creation provenance consumes configuration without the runtime event graph.
const TimestampedAgentValueV1Schema = <ValueSchema extends z.core.SomeType>(
  value: ValueSchema,
) => z.strictObject({
  value,
  updatedAtMs: SafeIntegerSchema,
});

const AgentConfigurationScalarV1Schema = lazyZodSchema(() => z.union([
  z.string(),
  z.number(),
  z.boolean(),
  z.null(),
]));
export const AgentSessionProviderResumeV1Schema = lazyZodSchema(() => z.strictObject({
  kind: z.literal('provider_session.v1'),
  providerSessionId: ProviderIdSchema,
  source: z.optional(z.literal('cloud')),
}));
export type AgentSessionProviderResumeV1 = z.infer<typeof AgentSessionProviderResumeV1Schema>;

/** Opaque environment authored for the selected Agent plugin. An empty selection uses its default. */
export const AgentSessionProviderEnvironmentV1Schema = lazyZodSchema(() => z.strictObject({
  selection: z.optional(StrictJsonValueSchema),
}));
export type AgentSessionProviderEnvironmentV1 = z.infer<typeof AgentSessionProviderEnvironmentV1Schema>;

type AgentSessionCloudAuthoringV1 = Readonly<{
  providerSessionResume?: AgentSessionProviderResumeV1;
  providerEnvironment?: AgentSessionProviderEnvironmentV1;
}>;

export type AgentSessionCloudLaunchV1 =
  | { readonly kind: 'resume'; readonly providerSessionId: string }
  | { readonly kind: 'environment'; readonly selection?: JsonValue };

export function readAgentSessionCloudLaunchV1(configuration?: AgentSessionCloudAuthoringV1 | null): AgentSessionCloudLaunchV1 | undefined {
  const resume = configuration?.providerSessionResume;
  if (resume?.source === 'cloud') return { kind: 'resume', providerSessionId: resume.providerSessionId };
  const environment = configuration?.providerEnvironment;
  return environment ? { kind: 'environment', ...environment } : undefined;
}

export function readRetainedProviderSessionIdV1(selection?: AgentSessionProviderResumeV1): string | undefined {
  return selection?.providerSessionId;
}

function refineContinuationExcludesEnvironment(configuration: AgentSessionCloudAuthoringV1, ctx: z.core.$RefinementCtx): void {
  if (configuration.providerSessionResume && configuration.providerEnvironment) {
    ctx.addIssue({ code: 'custom', path: ['providerEnvironment'], message: 'A new provider environment cannot be selected when continuing a Session' });
  }
}

export const AgentNativeSandboxChoiceV1Schema = lazyZodSchema(() => z.enum(['on', 'off']));


export const AgentSessionModelSelectionSourceV1Schema = lazyZodSchema(() => z.enum(['explicit', 'inherited']));

const AgentSessionConfigurationSnapshotCoreV1Schema = lazyZodSchema(() => z.strictObject({
  ...AgentSessionToolPolicyShapeV1,
  mode: TimestampedAgentValueV1Schema(z.nullable(exactString(LIMITS.modelIdMaxCodeUnits))),
  model: z.strictObject({
    ...TimestampedAgentValueV1Schema(z.nullable(exactString(LIMITS.modelIdMaxCodeUnits))).shape,
    selectionSource: z.optional(AgentSessionModelSelectionSourceV1Schema),
  }),
  permissionIntent: TimestampedAgentValueV1Schema(zMini.nullable(asProtocolZod(AgentPermissionIntentV1Schema))),
  /** Host role restriction; independent of the permission intent used as delegation ceiling. */
  workspaceWrites: z.optional(z.enum(['allow', 'deny'])),
  nativeSandbox: z.optional(AgentNativeSandboxChoiceV1Schema),
  options: z.record(
    exactString(LIMITS.hostIndexedIdMaxCodeUnits),
    TimestampedAgentValueV1Schema(AgentConfigurationScalarV1Schema),
  ),
  providerSessionResume: z.optional(AgentSessionProviderResumeV1Schema),
  providerEnvironment: z.optional(AgentSessionProviderEnvironmentV1Schema),
}));

export const AgentSessionModeAndOptionsV1Schema = lazyZodSchema(() =>
  z.pick(AgentSessionConfigurationSnapshotCoreV1Schema, { mode: true, options: true }));

export const AgentSessionConfigurationSnapshotV1Schema = lazyZodSchema(() => withStrictJsonInput(AgentSessionConfigurationSnapshotCoreV1Schema.check(z.superRefine(refineContinuationExcludesEnvironment))));

export type AgentSessionConfigurationUpdateV1 = z.infer<
  typeof AgentSessionConfigurationSnapshotV1Schema
> & Readonly<{
  providerBinding?: AgentSessionProviderBindingV1;
  mcpToolPolicy?: Readonly<Record<string, McpToolLaunchPolicyV1>>;
}>;
export const AgentSessionConfigurationUpdateV1Schema =
  withStrictJsonInput(lazyZodSchema(() => (<T extends z.ZodMiniObject>(schema: T) => z.core.clone(schema, { ...schema._zod.def, catchall: z.never() }) as z.ZodMiniObject<T['shape'], z.core.$strict>)(z.extend(AgentSessionConfigurationSnapshotCoreV1Schema, {
      providerBinding: zMini.optional(AgentSessionProviderBindingV1Schema),
      mcpToolPolicy: zMini.optional(McpToolLaunchPoliciesV1Schema),
    })).check(z.superRefine(refineContinuationExcludesEnvironment)))) as z.ZodMiniType<AgentSessionConfigurationUpdateV1, AgentSessionConfigurationUpdateV1>;

export type AgentSessionConfigurationSnapshotV1 = z.infer<typeof AgentSessionConfigurationSnapshotV1Schema>;
export type AgentConfigurationScalarV1 = z.infer<typeof AgentConfigurationScalarV1Schema>;
