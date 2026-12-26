import type { ActionId} from '@happier-dev/protocol/actions/actionIds';
import type { RuntimeActionExecuteArgs } from '@happier-dev/protocol/actions/executor/types';
import { requireActionSuccess } from './actionResult';
export { requireActionSuccess, readActionApprovalRequestCreatedError } from './actionResult';

import type { createDefaultActionExecutor, UiActionExecutorContext } from './defaultActionExecutor';
import { captureActiveServerAccountScopeLifetime } from '@/sync/domains/scope/activeServerAccountScope';
import { projectNativeJsonValueForTransport } from '@happier-dev/protocol/json/strictJsonValue';
import { DEPLOYMENT_ENVIRONMENT_CREATE_ACTION_ID_V1 } from '@happier-dev/protocol/deployments/deploymentActionIdsV1';
import type { DeploymentEnvironmentCreateIntentInputV1, DeploymentEnvironmentCreatePreviewV1 } from '@happier-dev/protocol/deployments/deploymentActionsV1';
import { HappyError } from '@/utils/errors/errors';

type ActionExecutorLike = Pick<ReturnType<typeof createDefaultActionExecutor>, 'execute'> &
  Partial<Pick<ReturnType<typeof createDefaultActionExecutor>, 'prepare' | 'executeConfirmed'>>;
export type FrontDoorActionExecute = ActionExecutorLike['execute'] & Pick<ReturnType<typeof createDefaultActionExecutor>, 'prepare'> & Readonly<{
  /** This adapter has no injected executor or invocation options. */
  usesDefaultExecutor?: true;
  /** The surface's existing designed Confirm, for this exact clicked input. */
  confirmed: ActionExecutorLike['execute'];
}>;
/** The UI front door admits the full Action catalog, including setup before a runtime effect. */
export type FrontDoorRuntimeActionExecute = (
  args: Omit<RuntimeActionExecuteArgs, 'actionId'> & Readonly<{ actionId: ActionId }>,
  options?: Pick<NonNullable<Parameters<typeof createDefaultActionExecutor>[0]>,
    'presentUserActionConfirmation' | 'defaultUiConfirmationActionId' | 'reviewProjectServiceMoveSetup'>,
) => Promise<unknown>;
/** A runtime surface retains the same front door for preparation and designed confirmation. */
export type FrontDoorRuntimeActionExecutor = FrontDoorRuntimeActionExecute & Readonly<{
  actionExecute: FrontDoorActionExecute;
}>;
export type UiActionOperation = Pick<UiActionExecutorContext,
  'signal' | 'presentUserConfirmation' | 'defaultSessionId' | 'actionRequestId' | 'onTransportIssued' | 'isPluginSettingsIntentCurrent' | 'sessionMessageDisplayText'
  | 'executionRunTargetMachineId' | 'executionRunLaunchOrigin' | 'externalActionTarget' | 'openRoute' | 'voiceSpeechSource' | 'reviewPublicProfilePreparedAction' | 'capturePublicProfilePreview' | 'publicProfilePreviewAdmission'
  | 'reviewNativeSignInLaunch' | 'rollbackResponseRecovery' | 'deliverDeploymentInventoryArtifacts' | 'debounceRegistryQuery'> & Readonly<{
    confirmed?: true;
  }>;

/**
 * The canonical `ActionExecutor.execute` front door, lazily resolved.
 *
 * Unlike {@link createFrontDoorRuntimeActionExecutor} this preserves the
 * discriminated `ActionExecuteResult`, so a caller that must distinguish success
 * from failure — the plugin-surface action dispatcher, which rejects failures as
 * typed public errors — is not handed a collapsed value it would have to
 * re-inspect (UI-D08).
 */
export function createFrontDoorActionExecute(
  executor?: ActionExecutorLike,
  options?: Parameters<typeof createDefaultActionExecutor>[0],
): FrontDoorActionExecute {
  // Lazily resolve the default executor on first dispatch so that mounting a surface (which often
  // renders nothing) never eagerly builds the full executor dependency graph.
  let resolved: ActionExecutorLike | null = executor ?? null;
  const resolve = async (): Promise<ActionExecutorLike> => {
    const { createDefaultActionExecutor } = await import('./defaultActionExecutor');
    return resolved ?? (resolved = createDefaultActionExecutor(options));
  };
  const execute: ActionExecutorLike['execute'] = async (actionId, input, context) => {
    // Unscoped actions belong to the Account that received the intent, including
    // while its first executable chunk loads. Addressed callers retain their own
    // explicit Account/currentness context at the default executor boundary.
    const lifetime = !resolved && !context?.serverId ? captureActiveServerAccountScopeLifetime() : null;
    const target = resolved ?? await resolve();
    if (lifetime && !lifetime.isCurrent()) return {
      ok: false, errorCode: 'action_account_scope_changed', error: 'action_account_scope_changed',
    };
    return target.execute(actionId, input, context);
  };
  return Object.assign(execute, {
    ...(!executor && !options ? { usesDefaultExecutor: true as const } : {}),
    confirmed: async (...args: Parameters<ActionExecutorLike['execute']>) => {
      const [actionId, input, context] = args;
      // Snapshot before the lazy import or Account capture can suspend the clicked intent.
      // Use the approval-digest owner's JSON projection, including optional native members.
      let confirmedInput: unknown;
      try { confirmedInput = projectNativeJsonValueForTransport(input); }
      catch { return { ok: false as const, errorCode: 'invalid_parameters', error: 'invalid_parameters' }; }
      const lifetime = !resolved && !context?.serverId ? captureActiveServerAccountScopeLifetime() : null;
      const target = resolved ?? await resolve();
      if (lifetime && !lifetime.isCurrent()) return {
        ok: false as const, errorCode: 'action_account_scope_changed', error: 'action_account_scope_changed',
      };
      if (!target.executeConfirmed) throw new Error('The injected Action executor does not implement confirmed dispatch');
      return target.executeConfirmed(actionId, confirmedInput, context);
    },
    prepare: async (...args: Parameters<ReturnType<typeof createDefaultActionExecutor>['prepare']>) => {
      const context = args[2];
      const lifetime = !resolved && !context?.serverId ? captureActiveServerAccountScopeLifetime() : null;
      const target = resolved ?? await resolve();
      if (lifetime && !lifetime.isCurrent()) return { kind: 'settled' as const, result: {
        ok: false as const, errorCode: 'action_account_scope_changed', error: 'action_account_scope_changed',
      } };
      return target.prepare ? target.prepare(...args) : {
        kind: 'settled' as const,
        result: { ok: false as const, errorCode: 'action_prepare_unavailable', error: 'action_prepare_unavailable' },
      };
    },
  });
}

/** Prepare Create for the existing Machine owner. Only a separate Review screen needs a preview read. */
export async function prepareFrontDoorDeploymentCreate(
  execute: FrontDoorActionExecute,
  input: DeploymentEnvironmentCreateIntentInputV1,
  context: UiActionExecutorContext,
  options: Readonly<{ retainReview: boolean; confirmed?: true; assertCurrent: () => void }>,
) {
  const actionId = DEPLOYMENT_ENVIRONMENT_CREATE_ACTION_ID_V1;
  let preview: DeploymentEnvironmentCreatePreviewV1 | null = null;
  if (options.retainReview) {
    const result = await (options.confirmed ? execute.confirmed : execute)(actionId, { ...input, mode: 'preview' }, context);
    requireActionSuccess(result, actionId);
    const { DeploymentEnvironmentCreatePreviewV1Schema } = await import('@happier-dev/protocol/deployments/deploymentActionsV1');
    const parsed = DeploymentEnvironmentCreatePreviewV1Schema.safeParse(result.result);
    if (!parsed.success) throw new HappyError('invalid_action_output', false, { code: 'invalid_action_output' });
    preview = parsed.data;
  }
  options.assertCurrent();
  const actionInput = preview?.input ?? { ...input, mode: 'apply' as const };
  return { input: actionInput, review: preview?.review ?? null, prepared: await execute.prepare(actionId, actionInput, context) };
}

/**
 * Product-UI adapter for existing domain clients whose leaf contract is
 * `(actionId, input) => value`. Policy, approval, provenance and failure
 * settlement remain owned by the one Action front door; HTTP executors stay
 * below `createDefaultActionExecutor` as transport dependencies only.
 */
export function createFrontDoorUiActionExecutor(
  executor?: ActionExecutorLike,
  scopeContext?: Pick<UiActionExecutorContext, 'serverId' | 'expectedAccountId'>,
  /** An in-flow step that hosts the receiving executor's carried review (`useInStepActionConfirmation`). */
  confirmation?: Pick<NonNullable<Parameters<typeof createDefaultActionExecutor>[0]>, 'presentUserActionConfirmation'>,
): (
  actionId: ActionId,
  input: unknown,
  options?: UiActionOperation,
) => Promise<unknown> {
  const execute = createFrontDoorActionExecute(executor, confirmation);
  return async (actionId, input, options) => {
    const result = await (options?.confirmed ? execute.confirmed : execute)(actionId, input, {
      surface: 'ui',
      ...scopeContext,
      ...(options?.signal ? { signal: options.signal } : {}),
      ...(options?.presentUserConfirmation ? { presentUserConfirmation: options.presentUserConfirmation } : {}),
      ...(options?.defaultSessionId ? { defaultSessionId: options.defaultSessionId } : {}),
      ...(options?.actionRequestId ? { actionRequestId: options.actionRequestId } : {}),
      ...(options?.onTransportIssued ? { onTransportIssued: options.onTransportIssued } : {}),
      ...(options?.rollbackResponseRecovery ? { rollbackResponseRecovery: options.rollbackResponseRecovery } : {}),
      ...(options?.deliverDeploymentInventoryArtifacts
        ? { deliverDeploymentInventoryArtifacts: options.deliverDeploymentInventoryArtifacts } : {}),
      ...(options?.isPluginSettingsIntentCurrent ? { isPluginSettingsIntentCurrent: options.isPluginSettingsIntentCurrent } : {}),
      ...(options?.executionRunTargetMachineId ? { executionRunTargetMachineId: options.executionRunTargetMachineId } : {}),
      ...(options?.executionRunLaunchOrigin ? { executionRunLaunchOrigin: options.executionRunLaunchOrigin } : {}),
      ...(options?.externalActionTarget ? { externalActionTarget: options.externalActionTarget } : {}),
      ...(options?.openRoute ? { openRoute: options.openRoute } : {}),
      ...(options?.voiceSpeechSource ? { voiceSpeechSource: options.voiceSpeechSource } : {}),
      ...(options?.reviewPublicProfilePreparedAction ? { reviewPublicProfilePreparedAction: options.reviewPublicProfilePreparedAction } : {}),
      ...(options?.capturePublicProfilePreview ? { capturePublicProfilePreview: options.capturePublicProfilePreview } : {}),
      ...(options?.publicProfilePreviewAdmission ? { publicProfilePreviewAdmission: options.publicProfilePreviewAdmission } : {}),
      ...(options?.reviewNativeSignInLaunch ? { reviewNativeSignInLaunch: options.reviewNativeSignInLaunch } : {}),
    });
    requireActionSuccess(result, actionId);
    return result.result;
  };
}

/**
 * Canonical front-door bridge: adapts `ActionExecutor.execute` into the `RuntimeActionExecute`
 * shape that runtime-action consumers (local-services panes, browser-panel host API) depend on.
 *
 * This is the single, sanctioned `runtimeActionExecute` adapter (FINALIZATION-PLAN §2.3/§12.6):
 * every product runtime-action dispatch flows through `ActionExecutor.execute`, so per-surface
 * enablement (ActionsSettings) and approval routing (§4.2/§12.8 agent-approval defaults) are
 * always enforced. Product surfaces must obtain their runtime dispatcher here and never call the
 * raw `createDefaultRuntimeActionExecutor` (which is only the executor's internal dep).
 *
 * On success the raw runtime result is unwrapped so callers keep parsing the same payloads they
 * received from the legacy direct path; on failure the `{ ok: false, errorCode, error }` envelope
 * is returned verbatim, which callers treat as fail-closed (schema parse rejects it).
 */
export function createFrontDoorRuntimeActionExecutor(
  executor?: ActionExecutorLike,
): FrontDoorRuntimeActionExecutor {
  const execute = createFrontDoorActionExecute(executor);
  const runtimeExecute: FrontDoorRuntimeActionExecute = async ({ actionId, input, context }, options) => {
    // Presentation stays private to this invocation; the shared policy still decides whether to ask.
    const dispatch = options?.presentUserActionConfirmation || options?.reviewProjectServiceMoveSetup
      ? createFrontDoorActionExecute(executor, options) : execute;
    const result = await dispatch(actionId, input, context);
    return result.ok ? result.result : result;
  };
  return Object.assign(runtimeExecute, { actionExecute: execute });
}
