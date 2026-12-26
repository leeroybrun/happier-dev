import { readSessionModelSelectionProviderConnectionId, type SessionModelSelection } from '@happier-dev/protocol/providers/selection/v2';
import { createProviderErrorV1, ProviderErrorV1Schema } from '@happier-dev/protocol/providers/errors';
import type { AgentProviderBindingLaunchMaterializationV1, BackendTargetRefV2Input, ConnectedServiceBindingsV2, PluginExecutionScopeV1, ProviderErrorV1, SessionProviderBindingMetadataV1 } from '@happier-dev/protocol';

import { prepareProviderLaunch, type PrepareProviderLaunchInput } from './prepareLaunch';
import {
  createProviderLaunchResourceScope,
  type ProviderLaunchCleanup,
  type ProviderLaunchResource,
} from './resourceScope';
import type { ProviderSpawnAuthorizationAttempt } from '../spawn/authorize';
import type { ComposedProviderBindingMaterialization } from '../spawn/compose';
import type { ProviderSpawnAuthorization } from '../spawn/resolve';
import { projectProviderLaunchEnvironment } from './projectLaunchEnvironment';
import { logProviderUnexpectedFailure, traceRunPreparationPhase } from '@/providers/diagnostics';
import { ProviderOperationAbandonedError } from '../operationLifetime';
import { createProviderRedactionLease } from '../spawn/redaction';
import type { ManagedPurposeLaunchContext, ManagedPurposeLaunchRefusal } from './managedPurposeLaunch';
import type { AgentSessionProviderBinding } from '@happier-dev/plugin-sdk/agents/runtime';
import type { ConnectedAccountSessionModelRefV2 } from '@happier-dev/protocol/providers/selection/v2';
import type { AcpConfigOptionOverridesV1 } from '@happier-dev/protocol/sessions/metadata/metadataOverridesV1';
import { bindBackgroundTaskBrokerRequest, bindBackgroundTaskGeneration, type BackgroundTaskBrokerRequest, type GenerateBackgroundTaskText } from '@/providers/broker/backgroundTaskRequest';
import { readProviderBrokerGenerationRouteV1 } from '@/providers/broker/requestPolicyV1';
import { renderProviderProbeCredential } from '@/providers/spawn/runtimeCredential';

type ProviderLaunchPrerequisiteContext = Readonly<{
  agentTargetKey: string;
  connectionId: string;
  modelId: string;
}>;

type CreateAuthorizationAttemptContext = Readonly<{
  selection: SessionModelSelection;
  machineId: string;
  agentTargetKey: string;
  agentId: string;
}>;

async function cleanupAfterRefusal(cleanup: ProviderLaunchCleanup | null): Promise<void> {
  try {
    await cleanup?.();
  } catch (error) {
    logProviderUnexpectedFailure('launch', error);
  }
}

/** Host-private acquisition for one already admitted exact consumer. The
 * source owner retains catalog/currentness and supplies only scoped access. */
export type DirectManagedProviderEndpointPreparer = (input: Readonly<{
  signal?: AbortSignal;
  scope: PluginExecutionScopeV1;
  authorization: Extract<ProviderSpawnAuthorization, { deployment: { kind: 'managedLocal' } }>;
  backgroundTaskDirect?: true;
  /** Retain acquired resources before any fallible endpoint preparation. */
  registerCleanup: (cleanup: ProviderLaunchCleanup) => void;
}>) => Promise<Readonly<{
  normalizedUrl: string;
  downstreamBearer: string | null;
  backgroundTaskRequest?: BackgroundTaskBrokerRequest;
  revalidateBeforeCommit(signal?: AbortSignal): Promise<Readonly<{ ok: true } | { ok: false; error: ProviderErrorV1 }>>;
  cleanup: ProviderLaunchCleanup;
}>>;

type DirectBackgroundTaskProvider = Readonly<{
  ok: true;
  kind: 'backgroundTask';
  generateBackgroundTaskText: GenerateBackgroundTaskText;
  revalidateBeforeCommit: Extract<ProviderSpawnAuthorizationAttempt, { deployment: { kind: 'external' } }>['revalidateBeforeCommit'];
  cleanupOnExit: ProviderLaunchCleanup | null;
}>;

export type DirectProviderLaunchResult<PrerequisiteFailure extends Readonly<{ ok: false }> = never> =
  | Readonly<{
      ok: true;
      kind: 'native';
      environment: Readonly<Record<string, string>>;
      unsetEnvKeys: readonly string[];
      cleanupOnExit: ProviderLaunchCleanup | null;
    }>
  | Readonly<{
      ok: true;
      kind: 'provider';
      agentTargetKey: string;
      connectedServices: ConnectedServiceBindingsV2 | null;
      suppressedConnectedServiceIds: readonly string[];
      environment: Readonly<Record<string, string>>;
      unsetEnvKeys: readonly string[];
      launchMaterialization: AgentProviderBindingLaunchMaterializationV1;
      memberNativeConfig?: ComposedProviderBindingMaterialization['memberNativeConfig'];
      bindingMetadata: SessionProviderBindingMetadataV1;
      sanitizeDiagnosticText: (value: string) => string;
      additionalRedactionValues: readonly string[];
      revalidateBeforeCommit: (signal?: AbortSignal) => Promise<Readonly<
        { ok: true } | { ok: false; error: ProviderErrorV1 }
      >>;
      transferLaunchMaterializationCleanupOwnership: () => void;
      cleanupOnExit: ProviderLaunchCleanup | null;
    }>
  | Readonly<{
      ok: true;
      kind: 'runnerManaged';
      agentTargetKey: string;
      connectedServices: ConnectedServiceBindingsV2 | null;
      environment: Readonly<Record<string, string>>;
      unsetEnvKeys: readonly string[];
      bindingMetadata: SessionProviderBindingMetadataV1;
      purposeBindings: Extract<ProviderSpawnAuthorization, { deployment: { kind: 'managedLocal' } }>['deployment']['implementation']['purposeBindings']['bindings'];
      revalidateBeforeCommit: ProviderSpawnAuthorizationAttempt['revalidateBeforeCommit'];
      cleanupOnExit: ProviderLaunchCleanup | null;
    }>
  | Readonly<{
      ok: true;
      kind: 'managedPurpose';
      agentTargetKey: string;
      selection: ConnectedAccountSessionModelRefV2;
      connectedAccountBinding: import('./managedPurposeLaunch').PreparedManagedPurposeLaunch['connectedAccountBinding'];
      retainedConnectedServices: ConnectedServiceBindingsV2;
      connectedServices: ConnectedServiceBindingsV2 | null;
      environment: Readonly<Record<string, string>>;
      unsetEnvKeys: readonly string[];
      providerBinding: AgentSessionProviderBinding;
      launchMaterialization: AgentProviderBindingLaunchMaterializationV1;
      memberNativeConfig?: ComposedProviderBindingMaterialization['memberNativeConfig'];
      sanitizeDiagnosticText: (value: string) => string;
      additionalRedactionValues: readonly string[];
      revalidateBeforeCommit(signal?: AbortSignal): Promise<Readonly<{ ok: true } | { ok: false; error: ProviderErrorV1 }>>;
      cleanupOnExit: ProviderLaunchCleanup | null;
    }>
  | ManagedPurposeLaunchRefusal
  | PrerequisiteFailure;

type DirectProviderLaunchInput = Readonly<{
  signal?: AbortSignal;
  selection?: SessionModelSelection;
  backendTarget: BackendTargetRefV2Input;
  machineId?: string;
  agentId: string | null;
  scope: PluginExecutionScopeV1;
  previousBinding: SessionProviderBindingMetadataV1 | null;
  connectedServices: ConnectedServiceBindingsV2 | null;
  featureEnabled: PrepareProviderLaunchInput['featureEnabled'];
  managedPurposeContext?: ManagedPurposeLaunchContext;
  backgroundTaskDirect?: true | 'voice_auto';
  sessionConfigOptionOverrides?: AcpConfigOptionOverridesV1;
}>;

type DirectProviderLaunchDependencies<PrerequisiteFailure extends Readonly<{ ok: false }>> = Readonly<{
  resolvePrerequisites: (
    context: ProviderLaunchPrerequisiteContext,
  ) => Promise<Readonly<
    ({ ok: true } | { ok: false; error: ProviderErrorV1 } | PrerequisiteFailure) & {
      cleanupOnFailure?: ProviderLaunchCleanup | null;
      cleanupOnExit?: ProviderLaunchCleanup | null;
    }
  >>;
  createAuthorizationAttempt: (
    context: CreateAuthorizationAttemptContext,
  ) => Promise<Readonly<
    | { ok: true; attempt: ProviderSpawnAuthorizationAttempt }
    | { ok: false; error: ProviderErrorV1 }
  >>;
  initialResources?: readonly ProviderLaunchResource[];
  prepareManagedEndpoint?: DirectManagedProviderEndpointPreparer;
  deferManagedEndpointToSessionRunner?: true;
  /** The actual runtime retains this scope even if preparation rejects. */
  retainCleanup?: (cleanup: ProviderLaunchCleanup) => void;
}>;

/** Prepare and retain the launched Provider's resources in the existing runtime scope. */
export function prepareDirectProviderLaunch<PrerequisiteFailure extends Readonly<{ ok: false }> = never>(
  input: DirectProviderLaunchInput & Readonly<{ backgroundTaskDirect?: undefined }>,
  dependencies: DirectProviderLaunchDependencies<PrerequisiteFailure> & Readonly<{ deferManagedEndpointToSessionRunner?: undefined }>,
): Promise<Exclude<DirectProviderLaunchResult<PrerequisiteFailure>, { kind: 'runnerManaged' }>>;
export function prepareDirectProviderLaunch<PrerequisiteFailure extends Readonly<{ ok: false }> = never>(
  input: DirectProviderLaunchInput,
  dependencies: DirectProviderLaunchDependencies<PrerequisiteFailure> & Readonly<{ deferManagedEndpointToSessionRunner?: undefined }>,
): Promise<Exclude<DirectProviderLaunchResult<PrerequisiteFailure>, { kind: 'runnerManaged' }> | DirectBackgroundTaskProvider>;
export function prepareDirectProviderLaunch<PrerequisiteFailure extends Readonly<{ ok: false }> = never>(
  input: DirectProviderLaunchInput & Readonly<{ backgroundTaskDirect?: undefined }>,
  dependencies: DirectProviderLaunchDependencies<PrerequisiteFailure>,
): Promise<DirectProviderLaunchResult<PrerequisiteFailure>>;
export function prepareDirectProviderLaunch<PrerequisiteFailure extends Readonly<{ ok: false }> = never>(
  input: DirectProviderLaunchInput,
  dependencies: DirectProviderLaunchDependencies<PrerequisiteFailure>,
): Promise<DirectProviderLaunchResult<PrerequisiteFailure> | DirectBackgroundTaskProvider>;
export async function prepareDirectProviderLaunch<PrerequisiteFailure extends Readonly<{ ok: false }> = never>(
  input: DirectProviderLaunchInput,
  dependencies: DirectProviderLaunchDependencies<PrerequisiteFailure>,
): Promise<DirectProviderLaunchResult<PrerequisiteFailure> | DirectBackgroundTaskProvider> {
  const scope = createProviderLaunchResourceScope();
  const trace = <T>(phase: Parameters<typeof traceRunPreparationPhase>[1], work: () => Promise<T>) =>
    traceRunPreparationPhase(input.scope.kind === 'execution_run' ? input.scope.executionRunId : undefined,
      phase, input.signal, work);
  try {
    dependencies.retainCleanup?.(scope.retire);
    for (const resource of dependencies.initialResources ?? []) scope.register(resource);
    const { scope: executionScope, ...providerLaunchInput } = input;
    const prepared = await trace('provider_authorization', () => prepareProviderLaunch<PrerequisiteFailure>({
      ...providerLaunchInput,
      resolvePrerequisites: async (context) => {
        const result = await dependencies.resolvePrerequisites(context);
        if (result.cleanupOnFailure || result.cleanupOnExit) {
          scope.register({
            onFailure: result.cleanupOnFailure ?? (() => {}),
            onExit: result.cleanupOnExit ?? (() => {}),
          });
        }
        return result.ok ? { ok: true } : result;
      },
      createAuthorizationAttempt: dependencies.createAuthorizationAttempt,
    }));
    if (!prepared.ok) {
      await cleanupAfterRefusal(() => scope.release());
      return prepared;
    }
    if (prepared.kind === 'provider') {
      scope.register({ onFailure: prepared.attempt.cleanupOnFailure, onExit: () => {} });
      if ('materializeManagedEndpoint' in prepared.attempt && !dependencies.prepareManagedEndpoint) {
        if (executionScope.kind === 'session' && dependencies.deferManagedEndpointToSessionRunner) {
          const { attempt } = prepared;
          scope.register(attempt.takeCleanupOnExit());
          return {
            ok: true, kind: 'runnerManaged', agentTargetKey: prepared.agentTargetKey,
            connectedServices: prepared.connectedServices, environment: Object.freeze({}), unsetEnvKeys: Object.freeze([]),
            bindingMetadata: attempt.authorization.sessionBindingMetadata,
            purposeBindings: attempt.authorization.deployment.implementation.purposeBindings.bindings,
            revalidateBeforeCommit: attempt.revalidateBeforeCommit, cleanupOnExit: scope.transfer(),
          };
        }
        await cleanupAfterRefusal(() => scope.release());
        return {
          ok: false,
          error: createProviderErrorV1('provider_managed_requires_daemon', {
            connectionId: (input.selection ? readSessionModelSelectionProviderConnectionId(input.selection) : null) ?? undefined,
            ...(input.machineId ? { machineId: input.machineId } : {}),
          }),
        };
      }
    }
    if (prepared.kind === 'native') {
      await scope.release();
      return {
        ...prepared,
        environment: Object.freeze({}),
        unsetEnvKeys: Object.freeze([]),
        cleanupOnExit: null,
      };
    }

    if (prepared.kind === 'managedPurpose') {
      if (executionScope.kind !== 'session' && executionScope.kind !== 'execution_run') {
        await cleanupAfterRefusal(() => scope.release());
        return { ok: false, error: createProviderErrorV1('provider_agent_runtime_unsupported') };
      }
      if (input.backgroundTaskDirect === true || (input.backgroundTaskDirect === 'voice_auto' && prepared.backgroundTaskRoute)) {
        const direct = await prepared.prepareBackgroundTask(executionScope, input.sessionConfigOptionOverrides);
        if (!direct.ok) { await cleanupAfterRefusal(() => scope.release()); return direct; }
        scope.register(direct.cleanup);
        return { ok: true, kind: 'backgroundTask', generateBackgroundTaskText: direct.generateBackgroundTaskText,
          revalidateBeforeCommit: async signal => { signal?.throwIfAborted(); return { ok: true }; },
          cleanupOnExit: scope.transfer() };
      }
      const materialized = await prepared.materialize(executionScope);
      if (!materialized.ok) { await cleanupAfterRefusal(() => scope.release()); return materialized; }
      scope.register(materialized.cleanup);
      const redaction = createProviderRedactionLease({ values: materialized.additionalRedactionValues });
      scope.register(redaction.close);
      scope.setSanitizer(redaction.redact);
      return { ok: true, kind: 'managedPurpose', agentTargetKey: prepared.agentTargetKey,
        selection: prepared.selection, connectedAccountBinding: prepared.connectedAccountBinding,
        retainedConnectedServices: prepared.connectedServices,
        connectedServices: prepared.agentConnectedServices,
        ...projectProviderLaunchEnvironment(materialized.environmentOverlay), providerBinding: materialized.providerBinding,
        launchMaterialization: materialized.providerBinding.materialization,
        memberNativeConfig: materialized.memberNativeConfig,
        sanitizeDiagnosticText: redaction.redact, additionalRedactionValues: redaction.values(),
        revalidateBeforeCommit: materialized.revalidateBeforeCommit, cleanupOnExit: scope.transfer() };
    }
    const attempt = prepared.attempt;
    const binding = attempt.authorization.binding;
    const taskRoute = input.backgroundTaskDirect ? readProviderBrokerGenerationRouteV1(binding.endpoint.protocol) : null;
    // The existing Ollama Agent binding speaks its native protocol. Other
    // explicit Provider protocols need a declared Broker generation route.
    if (input.backgroundTaskDirect === true && !taskRoute && binding.endpoint.protocol !== 'ollama-native') {
      await cleanupAfterRefusal(() => scope.release());
      return { ok: false, error: createProviderErrorV1('provider_incompatible_with_agent', {
        connectionId: attempt.authorization.ticket.connectionId, machineId: attempt.authorization.ticket.machineId,
      }) };
    }
    if (taskRoute && 'materializeAfterHooks' in attempt) {
      const request = attempt.backgroundTaskRequest;
      if (!request) {
        await cleanupAfterRefusal(() => scope.release());
        return { ok: false, error: createProviderErrorV1('provider_incompatible_with_agent') };
      }
      scope.register(attempt.takeCleanupOnExit());
      return { ok: true, kind: 'backgroundTask', revalidateBeforeCommit: attempt.revalidateBeforeCommit,
        generateBackgroundTaskText: bindBackgroundTaskGeneration({ route: taskRoute, modelId: binding.selection.model.id, request,
          imageInput: binding.selection.model.capabilities?.imageInput,
          thinkingControl: binding.selection.model.thinkingControl,
          configOptions: input.sessionConfigOptionOverrides, modelSettings: binding.modelSettings }),
        cleanupOnExit: scope.transfer() };
    }
    let revalidateManagedEndpoint: Awaited<ReturnType<DirectManagedProviderEndpointPreparer>>['revalidateBeforeCommit'] | null = null;
    let materialized;
    if ('materializeManagedEndpoint' in attempt) {
      if (!taskRoute) {
        const current = await trace('provider_before_effect', () => attempt.revalidateBeforeEffect());
        if (!current.ok) { await cleanupAfterRefusal(() => scope.release()); return current; }
      }
      let endpointCleanupRegistered = false;
      const endpoint = await trace('managed_endpoint', () => dependencies.prepareManagedEndpoint!({
        signal: input.signal,
        scope: input.scope, authorization: attempt.authorization,
        ...(taskRoute ? { backgroundTaskDirect: true } : {}),
        registerCleanup: cleanup => { scope.register(cleanup); endpointCleanupRegistered = true; },
      }));
      if (!endpointCleanupRegistered) scope.register(endpoint.cleanup);
      if (taskRoute) {
        let request = endpoint.backgroundTaskRequest;
        const credential = endpoint.downstreamBearer;
        const transport = binding.runtimeCredentialTransport;
        if (!request && credential && transport?.destination.kind === 'httpHeader') {
          request = bindBackgroundTaskBrokerRequest({ endpointUrl: endpoint.normalizedUrl,
            credentialHeader: transport.destination.name, credentialValue: renderProviderProbeCredential(credential, transport).value });
        }
        if (!request) {
          await cleanupAfterRefusal(() => scope.release());
          return { ok: false, error: createProviderErrorV1('provider_endpoint_unavailable') };
        }
        const redaction = createProviderRedactionLease({ values: credential ? [credential] : [] });
        scope.register(redaction.close);
        scope.register(attempt.takeCleanupOnExit());
        return { ok: true, kind: 'backgroundTask', revalidateBeforeCommit: async signal => {
          signal?.throwIfAborted();
          return { ok: true };
        }, generateBackgroundTaskText: bindBackgroundTaskGeneration({ route: taskRoute, modelId: binding.selection.model.id, request,
          imageInput: binding.selection.model.capabilities?.imageInput,
          thinkingControl: binding.selection.model.thinkingControl,
          configOptions: input.sessionConfigOptionOverrides, modelSettings: binding.modelSettings, redaction }),
        cleanupOnExit: scope.transfer() };
      }
      revalidateManagedEndpoint = endpoint.revalidateBeforeCommit;
      materialized = await trace('provider_materialization', () => attempt.materializeManagedEndpoint(endpoint));
    } else {
      materialized = await trace('provider_materialization', () => attempt.materializeAfterHooks());
    }
    if (!materialized.ok) {
      await cleanupAfterRefusal(() => scope.release());
      return materialized;
    }
    const sanitizeDiagnosticText = materialized.redactionLease.snapshotRedactor();
    scope.setSanitizer(sanitizeDiagnosticText);

    if (revalidateManagedEndpoint) {
      const current = await trace('endpoint_currentness', () => revalidateManagedEndpoint!(input.signal));
      if (!current.ok) { await cleanupAfterRefusal(() => scope.release()); return current; }
    }
    const commitAuthorization = await trace('provider_commit', () => attempt.revalidateBeforeCommit());
    if (!commitAuthorization.ok) {
      await cleanupAfterRefusal(() => scope.release());
      return commitAuthorization;
    }
    scope.register(attempt.takeCleanupOnExit());

    const { environment, unsetEnvKeys } = projectProviderLaunchEnvironment(materialized.materialization.providerEnvironmentOverlay);

    const cleanupOnExit = scope.transfer();
    let launchMaterializationCleanupTransferred = false;
    const transferLaunchMaterializationCleanupOwnership = () => {
      if (launchMaterializationCleanupTransferred) return;
      launchMaterializationCleanupTransferred = true;
      attempt.transferLaunchMaterializationCleanupOwnership();
    };
    const revalidateBeforeCommit = async (signal?: AbortSignal): Promise<Readonly<
      { ok: true } | { ok: false; error: ProviderErrorV1 }
    >> => {
      try {
        if (revalidateManagedEndpoint) {
          const current = await revalidateManagedEndpoint(signal ?? input.signal);
          if (!current.ok) { await cleanupAfterRefusal(cleanupOnExit); return current; }
        }
        const authorization = await attempt.revalidateBeforeCommit(signal);
        if (!authorization.ok) await cleanupAfterRefusal(cleanupOnExit);
        return authorization;
      } catch (error) {
        await cleanupAfterRefusal(cleanupOnExit);
        if (error instanceof ProviderOperationAbandonedError || error instanceof Error && error.name === 'AbortError') throw error;
        return {
          ok: false,
          error: createProviderErrorV1('provider_authorization_changed', {
            connectionId: attempt.authorization.ticket.connectionId,
            machineId: attempt.authorization.ticket.machineId,
          }, error),
        };
      }
    };

    return {
      ok: true,
      kind: 'provider',
      agentTargetKey: prepared.agentTargetKey,
      connectedServices: prepared.connectedServices,
      suppressedConnectedServiceIds: prepared.suppressedConnectedServiceIds,
      environment: Object.freeze(environment),
      unsetEnvKeys,
      launchMaterialization: materialized.materialization.launchMaterialization,
      memberNativeConfig: materialized.materialization.memberNativeConfig,
      bindingMetadata: attempt.authorization.sessionBindingMetadata,
      sanitizeDiagnosticText,
      additionalRedactionValues: materialized.redactionLease.values(),
      revalidateBeforeCommit,
      transferLaunchMaterializationCleanupOwnership,
      cleanupOnExit,
    };
  } catch (error) {
    await cleanupAfterRefusal(() => scope.release());
    if (error instanceof ProviderOperationAbandonedError || error instanceof Error && error.name === 'AbortError') throw error;
    const providerError = ProviderErrorV1Schema.safeParse(error);
    if (!providerError.success) logProviderUnexpectedFailure('launch', error);
    if (providerError.success) return { ok: false, error: providerError.data };
    const connectionId = (input.selection ? readSessionModelSelectionProviderConnectionId(input.selection) : null) ?? undefined;
    return {
      ok: false,
      error: createProviderErrorV1('agent_error', {
        ...(connectionId ? { connectionId } : {}),
        ...(input.machineId ? { machineId: input.machineId } : {}),
      }, error),
    };
  }
}
