import { SCM_WORKTREE_CREATE_ACTION_ID_V1, SCM_WORKTREE_REMOVE_ACTION_ID_V1 } from './scmActionIdsV1.js';
import { PLUGIN_COLLECTION_SHARING_ACTION_IDS_V1 } from '../plugins/data/collectionSharingActionIdsV1.js';
import { PROJECT_STARTER_ACTION_IDS_V1 } from './specs/projectStartersActionIdsV1.js';
import { ORGANIZATION_POLICY_ACTION_IDS } from './specs/organizationPolicyActionIdsV1.js';
export * from './specs/organizationPolicyActionIdsV1.js';
import { PROJECT_SETUP_SET_ACTION_ID_V1 } from './projectActionIdsV1.js';
import { SIMULATOR_DEVICE_OPERATION_ACTION_IDS_V1 } from './actionIdsSimulatorV1.js';
export * from './actionIdsSimulatorV1.js';
import { BROWSER_RECORDING_ACTION_IDS_V1, COMPUTER_RECORDING_ACTION_IDS_V1 } from './recordingActionIds.js';
export { BROWSER_RECORDING_ACTION_IDS_V1, COMPUTER_RECORDING_ACTION_IDS_V1, isComputerRecordingActionIdV1, type ComputerRecordingActionIdV1 } from './recordingActionIds.js';
import { REGISTRY_ACTION_IDS_V1 } from '../registries/registryActionIdsV1.js';
export { REGISTRY_SOURCE_DELETE_ACTION_ID_V1 } from '../registries/registryActionIdsV1.js';
import { BOT_TEMPLATE_ACTION_IDS_V1 } from '../bots/templates/botTemplateActionIdsV1.js';
import { INTERNAL_TASK_ACTION_IDS } from './internalTaskActionIdsV1.js';
import { SESSION_SPAWN_NEW_ACTION_ID_V1 } from './sessionSpawnNewActionIdV1.js';
export { SESSION_SPAWN_NEW_ACTION_ID_V1 };
import { RPC_METHODS } from '../rpc/methods.js';
import { PET_ACTION_IDS_V1 } from './actionIdsPetsV1.js';
export { PET_IMPORT_ACTION_ID_V1, PET_DELETE_ACTION_ID_V1, PET_ACTION_IDS_V1, isPetActionIdV1 } from './actionIdsPetsV1.js';
export { isProjectCheckoutRemovalActionIdV1 } from './projectActionIdsV1.js';
export const SESSION_HANDOFF_ACTION_ID_V1 = 'session.handoff' as const;
export const EXECUTION_RUN_START_ACTION_ID_V1 = 'execution.run.start' as const;
export const EXECUTION_RUN_SEND_ACTION_ID_V1 = 'execution.run.send' as const;
export const EXECUTION_RUN_GET_ACTION_ID_V1 = 'execution.run.get' as const;
export const EXECUTION_RUN_PERMISSION_RESPOND_ACTION_ID_V1 = 'execution.run.permission.respond' as const;
export const EXECUTION_RUN_WAIT_ACTION_ID_V1 = 'execution.run.wait' as const;
export const EXECUTION_RUN_LIST_ACTION_ID_V1 = 'execution.run.list' as const;
export const COMPUTER_TARGETS_LIST_ACTION_ID_V1 = 'computer.targets.list' as const;
export const SESSION_FOLDERS_REORDER_ACTION_ID_V1 = 'session.folders.reorder' as const;

export function isExecutionRunObservationActionIdV1(actionId: string): boolean {
  return actionId === EXECUTION_RUN_GET_ACTION_ID_V1 || actionId === EXECUTION_RUN_WAIT_ACTION_ID_V1
    || actionId === EXECUTION_RUN_LIST_ACTION_ID_V1;
}
export const EXECUTION_RUN_ENSURE_OR_START_ACTION_ID_V1 = 'execution.run.ensure_or_start' as const;
export const REPORTS_BOARD_DIGEST_ACTION_ID_V1 = 'reports.board.digest' as const;
export const PLUGIN_SESSION_HOOK_INSTALL_ACTION_ID_V1 = 'plugins.sessionHooks.install' as const;
export const MANAGED_SESSION_HOOKS_ACTION_ID_V1 = 'session.hooks.manage' as const;
export const SESSION_RECENT_MESSAGES_GET_ACTION_ID_V1 = 'session.messages.recent.get' as const;
export const SESSION_HANDOFF_PREPARE_TARGET_ACTION_ID_V1 = 'session.handoff.prepare_target' as const;
export const AUTOMATION_PREFERRED_SLOT_ACTION_ID_V1 = 'automation.schedule.preferred_slot' as const;
export const SESSION_SPAWN_CONNECTED_SERVICES_LIST_ACTION_ID_V1 = 'sessions.spawn.connected_services.list' as const;
export const SECRET_REQUEST_ACTION_ID_V1 = 'secrets.request' as const;
export const GITHUB_STAR_STATUS_ACTION_ID_V1 = 'github.star.status' as const;
export const GITHUB_STAR_ACTION_ID_V1 = 'github.star' as const;
export const CONVERSATION_SEARCH_ACTION_ID_V1 = 'search.conversations' as const;
export const APP_ICON_LIST_ACTION_ID_V1 = 'app.icon.list' as const;
export const APP_ICON_SET_ACTION_ID_V1 = 'app.icon.set' as const;
export const SESSION_RETENTION_LEAVING_DISMISS_ACTION_ID_V1 = 'session.retention.leaving.dismiss' as const;
export const SESSION_RETENTION_LEAVING_KEEP_ACTION_ID_V1 = 'session.retention.leaving.keep' as const;
export const SESSION_RETENTION_COPY_DELETE_ACTION_ID_V1 = 'session.retention.copy.delete' as const;
export const SESSION_RETENTION_SUMMARY_GET_ACTION_ID_V1 = 'session.retention.summary.get' as const;
import {
  ACCOUNT_MACHINE_DRIVE_REACH_GET_ACTION_ID_V1,
  ACCOUNT_MACHINE_DRIVE_REACH_SET_ACTION_ID_V1,
  MACHINE_DRIVE_REACH_GET_ACTION_ID_V1,
  MACHINE_DRIVE_REACH_SET_ACTION_ID_V1,
} from '../account/settings/sessionAgentSpawnPolicyV1.js';
export {
  ACCOUNT_MACHINE_DRIVE_REACH_GET_ACTION_ID_V1,
  ACCOUNT_MACHINE_DRIVE_REACH_SET_ACTION_ID_V1,
  MACHINE_DRIVE_REACH_GET_ACTION_ID_V1,
  MACHINE_DRIVE_REACH_SET_ACTION_ID_V1,
} from '../account/settings/sessionAgentSpawnPolicyV1.js';
import {
  MACHINE_MAINTENANCE_GET_ACTION_ID_V1,
  MACHINE_MAINTENANCE_SET_ACTION_ID_V1,
} from '../machines/maintenanceWindowV1.js';
export {
  MACHINE_MAINTENANCE_GET_ACTION_ID_V1,
  MACHINE_MAINTENANCE_SET_ACTION_ID_V1,
} from '../machines/maintenanceWindowV1.js';
export const BILLING_CHECKOUT_OPEN_ACTION_ID_V1 = 'billing.checkout.open' as const;
export const BILLING_PLAN_CHANGE_ACTION_ID_V1 = 'billing.plan.change' as const;
export const BILLING_PLAN_CANCEL_ACTION_ID_V1 = 'billing.plan.cancel' as const;
export const BILLING_MANAGE_OPEN_ACTION_ID_V1 = 'billing.manage.open' as const;
export const BILLING_RESTORE_ACTION_ID_V1 = 'billing.restore' as const;
export const BILLING_REFRESH_ACTION_ID_V1 = 'billing.refresh' as const;
export const SUPPORTER_CODE_APPLY_ACTION_ID_V1 = 'supporter.code.apply' as const;
export const SUPPORTER_GITHUB_LINK_ACTION_ID_V1 = 'supporter.github.link' as const;
export const SUPPORTER_ASK_CLOSE_ACTION_ID_V1 = 'supporter.ask.close' as const;
export const SUPPORTER_RING_SET_ACTION_ID_V1 = 'supporter.ring.set' as const;
export const ALWAYS_ON_ADD_ON_SET_ACTION_ID_V1 = 'billing.alwaysOn.addOns.set' as const;
export const ALWAYS_ON_SERVER_ENROLLMENT_SET_ACTION_ID_V1 = 'machines.alwaysOn.enrollment.set' as const;
export const HOME_MONITOR_PLACEMENT_SET_ACTION_ID_V1 = 'deployments.health.monitorPlacement.set' as const;
export const SERVERS_LIST_ACTION_ID_V1 = 'servers.list' as const;
export const STORE_ADOPT_ACTION_ID_V1 = 'store.adopt' as const;

export const COMMUNITY_INDEX_ACTION_IDS_V1 = {
  publish: 'store.publish',
  publishVersion: 'store.listing.publish_version',
  updateMetadata: 'store.listing.update_metadata',
  withdraw: 'store.withdraw',
  use: 'store.use',
  like: 'store.listing.like',
  engagementRead: 'store.listing.engagement.read',
  mine: 'store.listing.mine',
  publisherPreview: 'store.listing.publisher_preview',
  follow: 'store.creator.follow',
  following: 'community.following.list',
  report: 'store.listing.report',
  appeal: 'store.listing.appeal',
  reports: 'operator.community_index.reports.list',
  restrict: 'operator.community_index.listing.restrict',
  restore: 'operator.community_index.listing.restore',
  verificationGrant: 'operator.community_index.listing.verification.grant',
  verificationRevoke: 'operator.community_index.listing.verification.revoke',
  purge: 'operator.community_index.listing.purge',
  dismiss: 'operator.community_index.report.dismiss',
} as const;
export type CommunityIndexOperatorActionIdV1 = Extract<
  (typeof COMMUNITY_INDEX_ACTION_IDS_V1)[keyof typeof COMMUNITY_INDEX_ACTION_IDS_V1],
  `operator.community_index.${string}`
>;

export const COMMUNITY_INDEX_PUBLISHER_ACTION_IDS_V1 = [
  COMMUNITY_INDEX_ACTION_IDS_V1.publish, COMMUNITY_INDEX_ACTION_IDS_V1.publishVersion,
  COMMUNITY_INDEX_ACTION_IDS_V1.updateMetadata, COMMUNITY_INDEX_ACTION_IDS_V1.withdraw,
  COMMUNITY_INDEX_ACTION_IDS_V1.appeal, COMMUNITY_INDEX_ACTION_IDS_V1.mine,
  COMMUNITY_INDEX_ACTION_IDS_V1.publisherPreview,
] as const;
const communityIndexPublisherActionIds: ReadonlySet<string> = new Set(COMMUNITY_INDEX_PUBLISHER_ACTION_IDS_V1);
export function isCommunityIndexPublisherActionIdV1(actionId: string): actionId is typeof COMMUNITY_INDEX_PUBLISHER_ACTION_IDS_V1[number] {
  return communityIndexPublisherActionIds.has(actionId);
}
export const SESSION_TOOLS_SEARCH_ACTION_ID_V1 = 'tools.search' as const;
export const SESSION_TOOLS_DESCRIBE_ACTION_ID_V1 = 'tools.describe' as const;
export const SESSION_TOOLS_CALL_ACTION_ID_V1 = 'tools.call' as const;
export const MCP_APP_RESOURCE_READ_ACTION_ID_V1 = 'mcp.apps.resource.read' as const;
export const MCP_APP_TOOL_CALL_ACTION_ID_V1 = 'mcp.apps.tool.call' as const;
export const MCP_APP_ACTION_IDS_V1 = [MCP_APP_RESOURCE_READ_ACTION_ID_V1, MCP_APP_TOOL_CALL_ACTION_ID_V1] as const;
export const SESSION_TOOLS_ACTION_IDS_V1 = [
  SESSION_TOOLS_SEARCH_ACTION_ID_V1, SESSION_TOOLS_DESCRIBE_ACTION_ID_V1, SESSION_TOOLS_CALL_ACTION_ID_V1,
] as const;
export const ACTION_INVOKE_ACTION_ID_V1 = 'action.invoke' as const;
export const WORKFLOW_ANOMALY_BACKTEST_ACTION_ID_V1 = 'workflow.anomaly.backtest' as const;
export const WORKFLOW_METRIC_SERIES_PLUGIN_ACTION_V1 = { pluginId: 'happier.analytics-views', localId: 'read-series' } as const;
export const PROJECT_SERVICE_RELOCATE_ACTION_ID_V1 = 'projects.service.relocate' as const;
export const LOCAL_SERVICE_PUBLIC_PREVIEW_REVOKE_ACTION_ID_V1 = 'localServices.publicPreview.revoke' as const;
export const SESSION_SUBAGENTS_LIST_ACTION_ID = 'sessions.subagents.list' as const;
export const ACCOUNT_PLAN_GET_ACTION_ID = 'account.plan.get' as const;
export const PLANS_RESET_REDEEM_ACTION_ID = 'plans.reset.redeem' as const;
export const CUSTOMER_REFERRAL_LINK_ACTION_ID = 'plans.referral.link' as const;
export const CUSTOMER_REFERRAL_CLAIM_ACTION_ID = 'plans.referral.claim' as const;
export function isCustomerReferralActionId(actionId: string): boolean {
  return actionId === CUSTOMER_REFERRAL_LINK_ACTION_ID || actionId === CUSTOMER_REFERRAL_CLAIM_ACTION_ID;
}
export const SIDE_QUESTION_PROMOTE_ACTION_ID = 'side_question.promote' as const;
export const SIDE_QUESTION_START_ACTION_ID = 'subagents.side_question.start' as const;
export const SESSION_SUBAGENTS_GET_ACTION_ID = 'sessions.subagents.get' as const;
export const SESSION_SUBAGENTS_CONTROL_ACTION_ID = 'sessions.subagents.control' as const;
export const REVIEW_CREATION_AUDIENCE_PREVIEW_ACTION_ID_V1 = 'review.creation_audience.preview' as const;
export const REVIEW_PUBLICATION_PREVIEW_ACTION_ID_V1 = 'review.publication.preview' as const;
/** Review reads that a Home route answers. Publication Preview is composed by the executor and has no route. */
export const HOME_REVIEW_READ_ACTION_IDS_V1 = ['reviews.list', 'review.get', 'review.history.list',
  REVIEW_CREATION_AUDIENCE_PREVIEW_ACTION_ID_V1] as const;
export const REVIEW_ENGINES_LIST_ACTION_ID_V1 = 'review.engines.list' as const;
export const REVIEW_START_ACTION_ID_V1 = 'review.start' as const;
export const REVIEW_IMPORT_ACTION_ID_V1 = 'review.import' as const;
export const REVIEW_PREPARE_ROUND_ACTION_ID_V1 = 'review.prepare_round' as const;
export const REVIEW_SETTLE_ROUND_ACTION_ID_V1 = 'review.settle_round' as const;
/** Public generic Run calls for this effect enter the canonical Review Action. */
export function isReviewNewRoundRunActionV1(actionId: string, runActionId: unknown): boolean {
  return actionId === 'execution.run.action' && runActionId === REVIEW_NEW_ROUND_ACTION_ID_V1;
}
/** These requests can start or continue work in a background Run. */
export function isBackgroundRunRequestV1(actionId: string): boolean {
  return actionId === EXECUTION_RUN_START_ACTION_ID_V1 || actionId === REVIEW_NEW_ROUND_ACTION_ID_V1
    || actionId === EXECUTION_RUN_SEND_ACTION_ID_V1;
}
/** Generic Run triage moves named Review comments through the hosting Account's comment port. */
export function isReviewTriageRunActionV1(actionId: string, runActionId: unknown): boolean {
  return actionId === 'execution.run.action' && runActionId === 'review.triage';
}
export const REVIEW_NEW_ROUND_ACTION_ID_V1 = 'review.new_round' as const;
/** Initial Review roots that start a native Review or decode a saved result. */
export function isReviewInitialRunActionIdV1(actionId: string): boolean {
  return actionId === REVIEW_START_ACTION_ID_V1 || actionId === REVIEW_IMPORT_ACTION_ID_V1;
}
/** Review comparison preparation spends only its native capture and source-facts children. */
export function isReviewScmPreparationEffectV1(rootActionId: string, effectActionId: string): boolean {
  return effectActionId === 'scm.diffSummary.capture'
      && (rootActionId === REVIEW_START_ACTION_ID_V1 || rootActionId === REVIEW_PREPARE_ROUND_ACTION_ID_V1
        || rootActionId === REVIEW_NEW_ROUND_ACTION_ID_V1)
    || (rootActionId === REVIEW_START_ACTION_ID_V1 || rootActionId === REVIEW_NEW_ROUND_ACTION_ID_V1)
      && effectActionId === 'scm.status.snapshot';
}
/** These steps only open, read or close a Review's record; no Agent runs in them. */
export function isReviewRecordStepActionIdV1(actionId: string): boolean {
  return actionId === REVIEW_PREPARE_ROUND_ACTION_ID_V1 || actionId === REVIEW_SETTLE_ROUND_ACTION_ID_V1 || actionId === 'review.get';
}
/** These roots persist Review round records through the existing Artifact writer. */
export function isReviewRecordWriteActionIdV1(actionId: string): actionId is typeof REVIEW_START_ACTION_ID_V1 | typeof REVIEW_IMPORT_ACTION_ID_V1
  | typeof REVIEW_NEW_ROUND_ACTION_ID_V1 | typeof REVIEW_PREPARE_ROUND_ACTION_ID_V1 | typeof REVIEW_SETTLE_ROUND_ACTION_ID_V1 {
  return actionId === REVIEW_START_ACTION_ID_V1 || actionId === REVIEW_IMPORT_ACTION_ID_V1 || actionId === REVIEW_NEW_ROUND_ACTION_ID_V1
    || actionId === REVIEW_PREPARE_ROUND_ACTION_ID_V1 || actionId === REVIEW_SETTLE_ROUND_ACTION_ID_V1;
}
/** Both actions admit a child reviewer Run from a retained occurrence. */
export function isReviewRunStartActionIdV1(actionId: string): boolean {
  return actionId === REVIEW_NEW_ROUND_ACTION_ID_V1 || actionId === 'review.follow_up';
}
/** Review roots that admit or continue an Agent Run using the requester's preparation reads. */
export function isReviewAgentRunActionIdV1(actionId: string): boolean {
  return actionId === REVIEW_START_ACTION_ID_V1 || actionId === REVIEW_IMPORT_ACTION_ID_V1 || isReviewRunStartActionIdV1(actionId)
    || actionId === 'review.walkthrough' || actionId === 'review.explain_findings';
}
/** Inventory roots that observe the selected Machine's Agent prerequisites. */
export function isMachineAgentInventoryReadActionIdV1(actionId: string): boolean {
  return actionId === 'machines.agents.list' || actionId === REVIEW_ENGINES_LIST_ACTION_ID_V1;
}
export const MACHINE_AGENT_INSTALL_LIST_ACTION_ID_V1 = 'machines.agents.install.list' as const;
export const ACTION_SPEC_SEARCH_ACTION_ID_V1 = 'action.spec.search' as const;
export const ACTION_SPEC_GET_ACTION_ID_V1 = 'action.spec.get' as const;
export const AGENT_BACKENDS_LIST_ACTION_ID_V1 = 'agents.backends.list' as const;
export const AGENT_MODELS_LIST_ACTION_ID_V1 = 'agents.models.list' as const;
export const PATHS_LIST_RECENT_ACTION_ID_V1 = 'paths.list_recent' as const;
export const SESSION_LIST_ACTION_ID_V1 = 'session.list' as const;
export const SESSION_TARGET_TRACKED_SET_ACTION_ID_V1 = 'session.target.tracked.set' as const;
export const SESSION_NEEDS_YOU_RAISE_ACTION_ID_V1 = 'session.needs_you.raise' as const;
export const SESSION_USER_ACTION_ANSWER_ACTION_ID_V1 = 'session.user_action.answer' as const;

const LIVE_AGENT_INVENTORY_ACTION_IDS_V1 = [AGENT_MODELS_LIST_ACTION_ID_V1, 'agents.config_options.list'] as const;
export function isLiveAgentInventoryActionIdV1(actionId: string): boolean {
  return LIVE_AGENT_INVENTORY_ACTION_IDS_V1.some(id => id === actionId);
}
/** These start surfaces only offer read-only execution. */
export function isReadOnlyExecutionRunStartActionIdV1(actionId: string): boolean {
  return actionId === REVIEW_START_ACTION_ID_V1 || actionId === REVIEW_IMPORT_ACTION_ID_V1 || actionId === 'subagents.plan.start';
}
import { REVIEW_HUMAN_ACTION_IDS_V1 } from './actionIdsReviewHumanV1.js';
export { REVIEW_HUMAN_ACTION_IDS_V1, isReviewHumanActionIdV1, type ReviewHumanActionIdV1 } from './actionIdsReviewHumanV1.js';

export const PROJECT_SESSION_DEFAULTS_GET_ACTION_ID_V1 = 'projects.sessionDefaults.get' as const;
/** Public defaults layers read while preparing one admitted creation selection. */
export function isProjectSessionDefaultsPreparationReadActionIdV1(actionId: string): boolean {
  return actionId === 'projects.sources.read' || actionId === 'teams.get' || actionId === 'home.governance.get';
}
/** The Account spawn preparation may read only Home's public defaults projection. */
export function isSessionSpawnHomeDefaultsReadEffectV1(rootActionId: string, effectActionId: string): boolean {
  return rootActionId === SESSION_SPAWN_NEW_ACTION_ID_V1 && effectActionId === 'home.governance.get';
}
export const SESSION_PERMISSION_RESPOND_ACTION_ID_V1 = 'session.permission.respond' as const;
export const SESSION_PERMISSION_MODE_SET_ACTION_ID_V1 = 'session.permission_mode.set' as const;
export function isAgentCurrentSessionPermissionActionIdV1(actionId: string): boolean {
  return actionId === SESSION_PERMISSION_RESPOND_ACTION_ID_V1
    || actionId === SESSION_PERMISSION_MODE_SET_ACTION_ID_V1
    || actionId === 'session.approval_reviewer.set';
}
export const SESSION_STATUS_GET_ACTION_ID_V1 = 'session.status.get' as const;
/** These Session reads return private request or conversation content. */
export function isWorkflowSessionContentReadActionIdV1(actionId: string): boolean {
  return actionId === SESSION_STATUS_GET_ACTION_ID_V1 || actionId === SESSION_TRANSCRIPT_GET_ACTION_ID_V1
    || actionId === SESSION_RECENT_MESSAGES_GET_ACTION_ID_V1;
}
/** These send to the notification channels in the person's Account settings. */
export function isAccountNotificationSendActionIdV1(actionId: string): boolean {
  return actionId === NOTIFICATION_NOTIFY_ME_ACTION_ID || actionId === REPORTS_BOARD_DIGEST_ACTION_ID_V1;
}
export const SESSION_STATUS_CLEAR_ACTION_ID_V1 = 'session.status.clear' as const;
export const SESSION_STATUS_SET_PROGRESS_ACTION_ID_V1 = 'session.status.set_progress' as const;
export const SESSION_WAKE_ACTION_IDS_V1 = ['session.wake.schedule', 'session.wake.list', 'session.wake.cancel'] as const;
export type SessionWakeActionIdV1 = typeof SESSION_WAKE_ACTION_IDS_V1[number];

export const SESSION_TASKS_SET_ACTION_ID_V1 = 'session.tasks.set' as const;
export const EXTERNAL_SESSION_CANDIDATES_LIST_ACTION_ID_V1 = 'sessions.external.candidates.list' as const;
export const EXTERNAL_SESSION_LINK_ENSURE_ACTION_ID_V1 = 'sessions.external.link.ensure' as const;
export const EXTERNAL_SESSION_CANDIDATE_DELETE_ACTION_ID_V1 = 'sessions.external.candidate.delete' as const;
export const SCM_REMOTE_PUSH_ACTION_ID_V1 = 'scm.remote.push' as const;
export const SCM_PULL_REQUEST_OPEN_OR_REUSE_ACTION_ID_V1 = 'scm.pullRequest.openOrReuse' as const;
/** Native publication results whose reported facts can be read by Prepare. */
export function isScmPublicationActionIdV1(actionId: string): actionId is
  typeof SCM_REMOTE_PUSH_ACTION_ID_V1 | typeof SCM_PULL_REQUEST_OPEN_OR_REUSE_ACTION_ID_V1 {
  return actionId === SCM_REMOTE_PUSH_ACTION_ID_V1 || actionId === SCM_PULL_REQUEST_OPEN_OR_REUSE_ACTION_ID_V1;
}
export const APPROVAL_REQUEST_LIST_ACTION_ID_V1 = 'approval.request.list' as const;
export const APPROVAL_REQUEST_GET_ACTION_ID_V1 = 'approval.request.get' as const;
export const APPROVAL_REQUEST_DECIDE_ACTION_ID_V1 = 'approval.request.decide' as const;
export function isApprovalRequestObservationActionIdV1(actionId: string): actionId is
  typeof APPROVAL_REQUEST_LIST_ACTION_ID_V1 | typeof APPROVAL_REQUEST_GET_ACTION_ID_V1 {
  return actionId === APPROVAL_REQUEST_LIST_ACTION_ID_V1 || actionId === APPROVAL_REQUEST_GET_ACTION_ID_V1;
}
export { INBOX_GET_ACTION_ID_V1 } from './appShellActionIdsV1.js';

export const SESSION_RUNTIME_REFRESH_ACTION_ID_V1 = 'session.runtime.refresh' as const;
export const SESSION_CONNECTED_SERVICE_AUTH_SET_ACTION_ID_V1 = 'session.connected_services_auth.set' as const;
export const SESSION_CONFIG_OPTION_SET_ACTION_ID_V1 = 'session.config_option.set' as const;
export const SESSION_TARGET_PRIMARY_SET_ACTION_ID_V1 = 'session.target.primary.set' as const;
export const ACTION_OPTIONS_RESOLVE_ACTION_ID_V1 = 'action.options.resolve' as const;

/** Workspace preparation must finish before its containing finite Action can transform its result. */
export function isScmReviewWorkspaceMaterializationActionIdV1(actionId: string): actionId is 'scm.reviewWorkspace.materializePrepared' {
  return actionId === 'scm.reviewWorkspace.materializePrepared';
}

/** Native Actions whose input stays with the plugin invocation through approval and settlement. */
export function isPluginRetainedInputActionIdV1(actionId: string): boolean {
  return actionId === 'automation.event.source.status.report'
    || actionId === 'discussion.post' || actionId === 'discussion.reply'
    || actionId === 'automation.event.admit';
}

export const MACHINE_ADD_LOCAL_CANCEL_ACTION_ID_V1 = 'machines.add.local.cancel' as const;
export const MACHINE_LIST_ACTION_ID_V1 = 'machines.list' as const;
export const MACHINE_DETAIL_ACTION_ID_V1 = 'machines.detail' as const;
export const SUBAGENTS_DELEGATE_START_ACTION_ID_V1 = 'subagents.delegate.start';
/** A verified new-Session invocation is accepted input before the Session exists. */
export function isSessionSpawnNewActionIdV1(actionId: string): actionId is typeof SESSION_SPAWN_NEW_ACTION_ID_V1 {
  return actionId === SESSION_SPAWN_NEW_ACTION_ID_V1;
}
/** A person's own new Session or Review start, which can travel sealed to a shared installation as a scoped start. */
export function isScopedSessionStartActionIdV1(actionId: string | undefined): boolean {
  return actionId === SESSION_SPAWN_NEW_ACTION_ID_V1 || actionId === REVIEW_START_ACTION_ID_V1;
}
export const SESSION_OPEN_ACTION_ID_V1 = 'session.open' as const;
export const SESSION_STOP_ACTION_ID_V1 = 'session.stop' as const;
export const SESSION_MODEL_SET_ACTION_ID_V1 = 'session.model.set' as const;
export const SESSION_ROLLBACK_ACTION_ID_V1 = 'session.rollback' as const;
export const SESSION_PENDING_EDIT_ACTION_ID_V1 = 'session.pending.edit' as const;
export const SESSION_PENDING_SEND_NOW_ACTION_ID_V1 = 'session.pending.sendNow' as const;
export const SESSION_PENDING_RESET_START_CANCEL_ACTION_ID_V1 = 'session.pending.resetStart.cancel' as const;
export const SESSION_PENDING_WITHDRAW_ACTION_ID_V1 = 'session.pending.withdraw' as const;
export const SESSION_MESSAGE_SEND_ACTION_ID_V1 = 'session.message.send' as const;
export const SESSION_INPUT_RESULT_GET_ACTION_ID_V1 = 'session.input.result.get' as const;
export const SESSION_MESSAGE_REACTION_MUTATE_ACTION_ID_V1 = 'session.message.reaction.mutate' as const;
export const SESSION_TRANSCRIPT_GET_ACTION_ID_V1 = 'session.transcript.get' as const;
/**
 * An Agent's reads of a Session's stored conversation. They are Machine-placed because the reader's computer opens
 * what Home stored, so the Session's own runner may be offline.
 */
export const SESSION_STORED_CONVERSATION_READ_ACTION_IDS_V1 = [
  SESSION_TRANSCRIPT_GET_ACTION_ID_V1, 'session.events.get', 'session.history.get', SESSION_RECENT_MESSAGES_GET_ACTION_ID_V1,
] as const;
export const SESSION_INPUT_HANDOFF_ACTION_ID_V1 = 'session.input.handoff' as const;
export const SESSION_ACCESS_CONTEXT_SET_ACTION_ID_V1 = 'session.access.context.set' as const;
export const SESSION_PUBLIC_LINK_CREATE_ACTION_ID_V1 = 'session.public_link.create' as const;
export function isWorkflowReviewSessionScopeAction(actionId: ActionId): boolean {
  return actionId === 'review.start' || actionId === 'review.apply' || actionId.startsWith('reviews.comments.');
}

/** Apply delivers the selected findings through the ordinary Session message owner. */
export function isReviewApplySessionMessageEffectV1(rootActionId: string, effectActionId: string): boolean {
  return rootActionId === 'review.apply' && effectActionId === SESSION_MESSAGE_SEND_ACTION_ID_V1;
}
/** An Action whose approval ends in a Session message, sent by whoever asked: directly, or through Apply. */
export function isSessionMessageApprovalActionV1(actionId: string): boolean {
  return actionId === SESSION_MESSAGE_SEND_ACTION_ID_V1
    || isReviewApplySessionMessageEffectV1(actionId, SESSION_MESSAGE_SEND_ACTION_ID_V1);
}
export const SESSION_COMPACT_ACTION_ID_V1 = 'session.compact' as const;
export const SESSION_TURN_CANCEL_ACTION_ID_V1 = 'session.turn.cancel' as const;

/** A person's own Stop or control switch is signed for the one Session it names. */
export function isPersonSignedSessionControlActionIdV1(actionId: string): boolean {
  return actionId === SESSION_TURN_CANCEL_ACTION_ID_V1 || actionId === 'session.control.switch';
}
import { SESSION_WORKSPACE_RETURN_ACTION_IDS_V1, SESSION_WORKSPACE_RETURN_PREPARE_ACTION_ID_V1 } from './sessionWorkspaceReturnActionIdsV1.js';
export { SESSION_WORKSPACE_RETURN_ACTION_IDS_V1, isSessionWorkspaceReturnActionIdV1 } from './sessionWorkspaceReturnActionIdsV1.js';

/** Native Service Stop consumes only its exact handle; Ask stays with the original Account. */
export function isLocalServiceStopActionIdV1(actionId: unknown): actionId is 'localServices.actions.stopManaged' {
  return actionId === 'localServices.actions.stopManaged';
}

/** Preserve private host invocation facts on same-Account delivery. */
export function requiresOriginalAccountInvocationMachineProofV1(actionId: string): boolean {
  return actionId === SESSION_SPAWN_NEW_ACTION_ID_V1 || actionId === APPROVAL_REQUEST_DECIDE_ACTION_ID_V1
    || actionId === SESSION_MESSAGE_SEND_ACTION_ID_V1 || actionId === MACHINE_ACCESS_GRANT_SET_ACTION_ID_V1;
}

/** Exact controller lifecycle effects that retain their original requester through Ask. */
export const WORKSPACE_SYNC_RELATIONSHIP_CONTROL_ACTION_RPC_METHODS = {
  'workspace.sync.relationship.disable': RPC_METHODS.DAEMON_WORKSPACE_SYNC_PAUSE,
  'workspace.sync.relationship.enable': RPC_METHODS.DAEMON_WORKSPACE_SYNC_RESUME,
  'workspace.sync.relationship.flush': RPC_METHODS.DAEMON_WORKSPACE_SYNC_FLUSH,
  'workspace.sync.relationship.terminate': RPC_METHODS.DAEMON_WORKSPACE_SYNC_TERMINATE,
  'projects.worker.copy.retire': 'projects.worker.copy.retire',
} as const;
export function isWorkspaceSyncRelationshipControlActionId(actionId: string): actionId is keyof typeof WORKSPACE_SYNC_RELATIONSHIP_CONTROL_ACTION_RPC_METHODS {
  return Object.hasOwn(WORKSPACE_SYNC_RELATIONSHIP_CONTROL_ACTION_RPC_METHODS, actionId);
}


/** Actions that exercise the separately granted approval-decision authority. */
/**
 * Project Actions that run at the Account over its private Project rows (list, read, mutate). One list for every
 * consumer that binds such an Action to the Project row transport (the server's external-execution admission).
 */
export const PROJECT_ACCOUNT_ROW_ACTION_IDS_V1 = ['projects.list', 'projects.workspace.update', 'projects.workspace.forget',
    'projects.context.update', 'projects.organization.update', PROJECT_SETUP_SET_ACTION_ID_V1, 'projects.visibility.set', 'projects.services.pin', PROJECT_SESSION_DEFAULTS_GET_ACTION_ID_V1] as const;
export function isProjectAccountRowActionIdV1(actionId: string): actionId is (typeof PROJECT_ACCOUNT_ROW_ACTION_IDS_V1)[number] {
    return (PROJECT_ACCOUNT_ROW_ACTION_IDS_V1 as readonly string[]).includes(actionId);
}
export const DECISION_ACTION_IDS = ['approval.request.decide', SESSION_PERMISSION_RESPOND_ACTION_ID_V1] as const;
export const PROMPT_DOC_CREATE_ACTION_ID_V1 = 'prompt_doc.create';

/** Actions that answer a question, plan or setup prompt waiting for a person. */
export const PERSON_PROMPT_ANSWER_ACTION_IDS = [SESSION_USER_ACTION_ANSWER_ACTION_ID_V1, 'action.operations.task.respond',
  'machines.add.ssh.respond', 'machines.managed.bootstrap.respond'] as const;
import {
  BROWSER_BRIDGE_ACTION_IDS,
  BROWSER_BRIDGE_CONTEXT_ACTION_IDS,
  BROWSER_BRIDGE_CONTROL_ACTION_IDS,
  BROWSER_EXTENSION_ACTION_IDS,
  BROWSER_PROFILE_ACTION_IDS,
  BROWSER_DIAGNOSTICS_INTERACTION_ACTION_IDS,
  BROWSER_NAVIGATION_ACTION_IDS,
} from './actionIdsBrowser.js';
export {
  BROWSER_BRIDGE_ACTION_IDS, BROWSER_BRIDGE_CONTROL_ACTION_IDS, BROWSER_BRIDGE_CONTEXT_ACTION_IDS,
  isBrowserBridgeActionIdV1, type BrowserBridgeActionIdV1,
  BROWSER_EXTENSION_ACTION_IDS, BROWSER_EXTENSION_MUTATION_ACTION_IDS,
  isBrowserExtensionActionIdV1, isBrowserExtensionMutationActionIdV1, type BrowserExtensionActionIdV1,
  BROWSER_PROFILE_ACTION_IDS, BROWSER_PROFILE_MUTATION_ACTION_IDS, isBrowserProfileActionIdV1,
  BROWSER_DIAGNOSTICS_INTERACTION_ACTION_IDS, isBrowserDiagnosticsInteractionActionIdV1, isBrowserStepActionIdV1, allowsBrowserStepsV1,
} from './actionIdsBrowser.js';
import { lazyZodSchema } from '../lazyZodSchema.js';
import { DEPLOYMENT_ACTION_IDS_V1, DEPLOYMENT_BROKER_CREDENTIAL_ACTION_IDS_V1, DEPLOYMENT_ENVIRONMENT_ANALYTICS_ACTION_IDS_V1, DEPLOYMENT_SUGGESTION_ACTION_IDS_V1 } from '../deployments/deploymentActionIdsV1.js';
import { CODE_INTELLIGENCE_ACTION_IDS } from './codeIntelligenceActionIdsV1.js';
import { z } from '../zodRuntimePolicy.js';
import { isProjectWorkspaceSyncOpenActionV1 } from './projectActionIdsV1.js';
import { HOME_CLIENT_SELECTION_ACTION_IDS, HOME_DEVICE_CERTIFICATE_ACTIONS, MACHINE_ADD_SSH_ACTION_IDS, MACHINE_PAGE_ACTION_IDS, MACHINE_ACTIVITY_LIST_ACTION_ID, MACHINE_MANAGED_INSTALLATION_ACTION_IDS, MACHINE_PAIRING_CANCEL_ACTION_ID_V1, PERSONAL_HOME_CREATE_ACTION_ID_V1 } from './specs/machineConnectionActionIdsV1.js';
import { LOCAL_DAEMON_SERVICE_ACTION_IDS } from './specs/localDaemonServiceActionIdsV1.js';
import { USAGE_ACTION_IDS, USAGE_COACH_ACTION_IDS, USAGE_NATIVE_IMPORT_COVERAGE_ACTION_ID_V1 } from '../usage/usageActionIdsV1.js';
import { COPIED_STOCK_MEDIA_ACTION_ID_LIST_V1 } from './copiedStockMediaActionIdsV1.js';
export { COPIED_STOCK_MEDIA_ACTION_IDS_V1 } from './copiedStockMediaActionIdsV1.js';
import { UNSPLASH_MEDIA_ACTION_ID_LIST_V1 } from './actionIdsUnsplash.js';
export { UNSPLASH_MEDIA_ACTION_IDS_V1 } from './actionIdsUnsplash.js';
import { MACHINE_ACCESS_ACTION_IDS, MACHINE_ACCESS_GRANT_SET_ACTION_ID_V1, MACHINE_WORK_SUMMARY_ACTION_IDS } from './specs/machine/accessActionIdsV1.js';
import { MACHINE_VITALS_ACTION_IDS } from './specs/machineVitalsActionIdsV1.js';
import { MACHINE_SCHEDULED_ACTION_IDS } from '../machines/scheduled/actionIdsV1.js';
import { MACHINE_PROCESSES_ACTION_IDS } from './specs/machineProcessesActionIdsV1.js';
import { MACHINE_STORAGE_ACTION_IDS } from './specs/storageActionIdsV1.js';
import { MACHINE_RESOURCES_ACTION_IDS } from './specs/machineResourcesActionIdsV1.js';
import { MACHINE_ROLES_ACTION_IDS } from './specs/machineRolesActionIdsV1.js';
import { MACHINE_ISOLATION_ACTION_IDS } from './specs/machineIsolationActionIdsV1.js';
import { MACHINE_SERVICE_ACTION_IDS } from '../local/services/actionIdsV1.js';
import { MACHINE_REBOOT_ACTION_IDS } from '../machines/rebootActionIdsV1.js';
import { MACHINE_AGENT_ISOLATION_ACTION_IDS } from './specs/machine/agentIsolationActionIdsV1.js';
import { MACHINE_ADMIN_ACCESS_ACTION_IDS } from '../machines/adminAccessActionIdsV1.js';
import { MACHINE_REACHABILITY_ACTION_IDS_V1 } from '../machines/reachability/actionIdsV1.js';
import { MACHINE_GUARD_ACTION_IDS } from '../machines/guard/actionIdsV1.js';
import { MACHINE_TERMINAL_ACTION_IDS } from './specs/machineTerminalActionIdsV1.js';
import { SCOPE_ACTION_IDS } from './scopeActionIdsV1.js';
import { DIAGNOSTICS_ACTION_IDS } from './diagnosticsActionIdsV1.js';
import { CREW_ACTION_IDS_V1 } from '../sessions/crews/crewActionIdsV1.js';
import { ROLE_ACTION_IDS_V1 } from '../prompts/roles/roleActionIdsV1.js';
import { WORK_BOARD_ACTION_IDS_V1 } from '../boards/actionIdsV1.js';
import { VOICE_CONVERSATION_ACTION_IDS } from './voiceConversationActionIdsV1.js';
import { PROJECT_SOURCE_ACTION_IDS_V1 } from './specs/projectSourcesActionIdsV1.js';
export { PROJECT_SOURCE_MOVE_TO_TEAM_ACTION_ID_V1 } from './specs/projectSourcesActionIdsV1.js';

import { HOME_GOVERNANCE_ACTION_IDS_V1 } from '../home/governance/actionIdsV1.js';
import { HOME_IDENTITY_ACTION_IDS_V1 } from '../teams/identity/actionIds.js';
import { PLUGIN_SETTINGS_ADMINISTRATION_ACTION_IDS_V1 } from '../plugins/settingsAdministrationActionIdsV1.js';
import { PLUGIN_WEBHOOK_ACTION_IDS_V1, PLUGIN_WEBHOOK_PRIVATE_CREDENTIAL_WRITE_ACTION_ID_V1, PLUGIN_WEBHOOK_STATUS_READ_ACTION_ID_V1 } from '../plugins/webhooks/endpointActionIdsV1.js';
import { PLUGIN_EXECUTION_ORIGIN_ACTION_IDS } from './pluginExecutionOriginActionIdsV1.js';
import { NPM_REGISTRY_PROFILE_ACTION_IDS_V1 } from './npmRegistryProfileIdsV1.js';
import { PLUGIN_ACCOUNT_ADMINISTRATION_ACTION_IDS, PLUGIN_AVAILABILITY_INTENT_READ_ACTION_ID } from './pluginAccountAdministrationActionIds.js';
import { SESSION_BOARD_ACTION_IDS_V1 } from '../sessions/board/idsV1.js';
import { DISCUSSION_ACTION_IDS_V1 } from '../discussions/idsV1.js';
import { SESSION_READ_STATE_ACTION_IDS_V1 } from '../sessions/readState/idsV1.js';
import { SESSION_ATTENTION_SET_ACTION_ID } from '../sessions/organization/attentionActionIdsV1.js';
import { MACHINE_POOL_ACTION_IDS_V1 } from '../machines/pools/actionIdsV1.js';
import { MANAGED_MACHINE_ACTION_IDS_V1, MANAGED_BOUND_SETUP_REPORT_ACTION_IDS_V1 } from '../machines/managed/actionIdsV1.js';

/** Cross-domain Setup continuation; the managed leaf never imports the Action catalog. */
export function getManagedBoundSetupReportActionIdsV1() {
  return [...MANAGED_BOUND_SETUP_REPORT_ACTION_IDS_V1, SESSION_SPAWN_NEW_ACTION_ID_V1] as const;
}
import { MACHINE_PRESET_ACTION_IDS_V1 } from '../machines/managed/machinePresetActionIdsV1.js';
import { PROJECT_WORKER_ACTION_IDS_V1 } from './specs/projectWorkersActionIdsV1.js';
import { ACTION_OPERATION_ACTION_IDS_V1 } from './operations/actionIdsV1.js';
import { TEAM_ACTION_IDS_V1 } from '../teams/actionIdsV1.js';
import { MANAGED_GITHUB_APP_ACTION_IDS_V1 } from '../identity/githubAppsActionIdsV1.js';
import { MANAGED_IDENTITY_PROVIDER_ACTION_IDS_V1 } from '../identity/providersActionIdsV1.js';
import { EPHEMERAL_RUNNER_ACTION_IDS_V1 } from '../ephemeralRunner/idsV1.js';
import { SHARED_SAVED_SECRET_ACTION_IDS_V1 } from '../account/settings/savedSecretResourceActionIdsV1.js';
import { HOSTED_DATA_VIEW_ACTION_IDS_V1 } from '../dataViews/hostedDataViewActionIdsV1.js';
import { PERSONAL_SAVED_SECRET_ACTION_IDS_V1 } from '../account/settings/personalSavedSecretActionIdsV1.js';
import { ARTIFACT_ACCESS_ACTION_IDS_V1 } from '../artifacts/artifactAccessActionIdsV1.js';
import { ARTIFACT_ACTION_IDS_V1 } from '../artifacts/artifactActionIdsV1.js';
import { SOCIAL_SCHEDULED_POST_ACTION_IDS_V1 } from '../growth/actionIdsSocialPostsV1.js';
export { SOCIAL_SCHEDULED_POST_ACTION_IDS_V1, isSocialScheduledPostActionIdV1 } from '../growth/actionIdsSocialPostsV1.js';
import { DOC_COLLABORATION_ACTION_IDS_V1 } from '../artifacts/artifactCollaborationActionIdsV1.js';
import { WORKSPACE_ACTION_IDS } from './workspaceActionIdsV1.js';
import { PROJECT_ACTION_IDS_V1 } from './projectActionIdsV1.js';
import { PROJECT_READINESS_ACTION_IDS_V1 } from './projectReadinessActionIdsV1.js';
import { PROJECT_DEFINITION_ACTION_IDS } from './projectDefinitionActionIdsV1.js';
import { CONNECTED_SERVICE_CONFIGURATION_ACTION_IDS_V1 } from '../connect/configurationActionIdsV1.js';
import { SETTINGS_DECLARATION_ACTION_IDS_V1 } from './settingsDeclarationActionIdsV1.js';
import { ACTION_POLICY_ACTION_IDS } from './actionPolicyActionIds.js';
import { APP_SHELL_ACTION_IDS } from './appShellActionIdsV1.js';
import { SESSION_TERMINAL_ACTION_IDS } from './sessionTerminalActionIdsV1.js';
import { SESSION_AGENT_TRANSITION_ACTION_IDS } from './sessionAgentTransitionActionIdsV1.js';
import { NOTIFICATION_CONFIGURATION_ACTION_IDS, NOTIFICATION_NOTIFY_ME_ACTION_ID } from './notificationConfigurationActionIds.js';
import { APP_UPDATE_ACTION_IDS } from './appUpdateActionIdsV1.js';
import { BUG_REPORT_SUBMISSION_ACTION_IDS } from './specs/bugReportActionIdsV1.js';
import { UPDATES_ACTION_IDS } from './updatesActionIdsV1.js';
import { THEME_ACTION_ID_LIST } from './themeActionIdsV1.js';
import { CLIPBOARD_ACTION_IDS } from './clipboardActionIdsV1.js';
import { SCREEN_CAPTURE_ACTION_IDS } from './screenCaptureActionIds.js';
import { EXTERNAL_LINK_ACTION_IDS } from './externalLinkActionIdsV1.js';
import { WIDGET_CATALOG_LIST_ACTION_ID_V1, WIDGET_INSTANCE_ACTION_IDS_V1, WIDGET_ITEM_LIST_ACTION_ID_V1, WIDGET_SNAPSHOT_POST_ACTION_ID_V1 } from '../widgets/instanceIdsV1.js';
import { WIDGET_DEFINITION_ACTION_IDS_V1 } from '../widgets/definitionIdsV1.js';
import { WIDGET_LAYOUT_FRAGMENT_ACTION_IDS_V1 } from '../widgets/fragmentIdsV1.js';
import { WORKFLOW_EFFECT_ACTION_IDS_V1 } from '../workflows/workflowEffectActionIdsV1.js';
import { FILESYSTEM_ACTION_IDS } from './filesystemActionIdsV1.js';
import { PROFILE_ACTION_IDS_V1 } from '../profiles/profileActionIdsV1.js';
import { MCP_SERVER_ACTION_IDS_V1 } from '../mcp/servers/serverActionIdsV1.js';
import { CAPABILITY_RULES_ACTION_IDS_V1 } from './capabilityRulesActionIdsV1.js';
import { SESSION_CAPABILITIES_ACTION_IDS_V1 } from './sessionCapabilitiesActionIdsV1.js';
import { SKILL_ACTION_IDS_V1 } from '../prompts/library/skills/skillActionIdsV1.js';
import { PROVIDER_ACTION_IDS_V1 } from '../providers/providerActionIdsV1.js';
import { REMOTE_HOST_ACTION_IDS_V1 } from '../remoteHosts/remoteHostActionIdsV1.js';
import { HOME_RUNTIME_ACTION_IDS_V1 } from '../home/runtime/actionIdsV1.js';
import { ACCOUNT_LIFECYCLE_ACTION_IDS } from './accountLifecycleActionIdsV1.js';
export { ACCOUNT_SIGN_OUT_ACTION_ID_V1 } from './accountLifecycleActionIdsV1.js';
import { ARTIFACT_FOLDER_ACTION_IDS_V1, SHARED_ARTIFACT_FOLDER_ACTION_IDS_V1 } from '../prompts/library/artifactFolderActionIdsV1.js';
import { USAGE_SOURCE_ACTION_IDS } from '../usage/usageSourcesActionIdsV1.js';
import { WORKFLOW_AUTHORING_ACTION_IDS } from './workflowAuthoringActionIds.js';
import { PROMPT_INVOCATION_ACTION_IDS } from './promptInvocationActionIds.js';
import { PUBLIC_PROFILE_ACTION_IDS_V1 } from '../account/publicProfileActionIds.js';
import { AUTOMATION_OCCURRENCE_ACTION_IDS } from '../automations/occurrenceActionIds.js';

export const WORKFLOW_RUN_START_ACTION_ID_V1 = 'workflow.run.start';
export const WORKFLOW_RUN_GET_ACTION_ID_V1 = 'workflow.run.get';
export const WORKFLOW_RUN_RESUME_ACTION_ID_V1 = 'workflow.run.resume';
export const WORKFLOW_RUN_INVOCATIONS_RETRY_ACTION_ID_V1 = 'workflow.run.invocations.retry';
export const EXTERNAL_SESSION_STATUS_GET_ACTION_ID = 'sessions.external.status.get';
export const EXTERNAL_SESSION_MATERIALIZE_START_ACTION_ID = 'sessions.external.materialize.start';
export const EXTERNAL_SESSION_TAKEOVER_START_ACTION_ID = 'sessions.external.takeover.start';
export const EXTERNAL_SESSION_BACKGROUND_FOLLOW_SET_ACTION_ID = 'sessions.external.backgroundFollow.set';
export const EXTERNAL_SESSION_TRANSCRIPT_PAGE_ACTION_ID = 'sessions.external.transcript.page';
export const EXTERNAL_SESSION_TRANSCRIPT_READ_AFTER_ACTION_ID = 'sessions.external.transcript.readAfter';

/** The signed source-scoped path only supports inventory, Link and linked transcript reads. */
export function isExternalSessionCloudReadActionIdV1(actionId: string): boolean {
  return actionId === EXTERNAL_SESSION_CANDIDATES_LIST_ACTION_ID_V1
    || actionId === EXTERNAL_SESSION_LINK_ENSURE_ACTION_ID_V1
    || actionId === EXTERNAL_SESSION_TRANSCRIPT_PAGE_ACTION_ID
    || actionId === EXTERNAL_SESSION_TRANSCRIPT_READ_AFTER_ACTION_ID;
}

export const WORKFLOW_ACTIVITY_LIST_ACTION_ID_V1 = 'workflow.activity.list';

export const WORKFLOW_SUBJECTS_LIST_ACTION_ID_V1 = 'workflow.subjects.list';
export const WORKFLOW_VALIDATE_ACTION_ID_V1 = 'workflow.validate' as const;
export const WORKFLOW_RUN_SUMMARY_ACTION_ID_V1 = 'workflow.run.summaries';
export const WORKFLOW_RUN_CANCEL_ACTION_ID_V1 = 'workflow.run.cancel' as const;
export const WORKFLOW_DEFINITION_LIST_ACTION_ID_V1 = 'workflow.definition.list' as const;
export const WORKFLOW_DEFINITION_GET_ACTION_ID_V1 = 'workflow.definition.get' as const;
export const WORKFLOW_DEFINITION_CREATE_ACTION_ID_V1 = 'workflow.definition.create' as const;
export const WORKFLOW_DEFINITION_UPDATE_ACTION_ID_V1 = 'workflow.definition.update' as const;
export const WORKFLOW_DEFINITION_DELETE_ACTION_ID_V1 = 'workflow.definition.delete' as const;
export const WORKFLOW_STORE_ACTION_IDS_V1 = { adopt: 'workflow.store.adopt', version: 'workflow.store.version',
  check: 'workflow.store.updates.check', apply: 'workflow.store.updates.apply' } as const;
export const WORKFLOW_ACTION_IDS_V1 = [
  ...Object.values(WORKFLOW_STORE_ACTION_IDS_V1),
  WORKFLOW_SUBJECTS_LIST_ACTION_ID_V1,
  WORKFLOW_VALIDATE_ACTION_ID_V1, WORKFLOW_RUN_START_ACTION_ID_V1, WORKFLOW_ACTIVITY_LIST_ACTION_ID_V1, 'workflow.run.list', WORKFLOW_RUN_SUMMARY_ACTION_ID_V1, WORKFLOW_RUN_GET_ACTION_ID_V1, 'workflow.run.wait',
  'workflow.run.read_state.set',
  'workflow.run.pause', WORKFLOW_RUN_RESUME_ACTION_ID_V1, WORKFLOW_RUN_CANCEL_ACTION_ID_V1, 'workflow.run.invocations.list',
  'workflow.run.invocations.get', WORKFLOW_RUN_INVOCATIONS_RETRY_ACTION_ID_V1, 'workflow.run.delete',
  'workflow.run.invocations.publish_draft', 'workflow.run.invocations.complete_review',
  WORKFLOW_DEFINITION_LIST_ACTION_ID_V1, WORKFLOW_DEFINITION_GET_ACTION_ID_V1, WORKFLOW_DEFINITION_CREATE_ACTION_ID_V1,
  WORKFLOW_DEFINITION_UPDATE_ACTION_ID_V1, 'workflow.definition.edit', WORKFLOW_DEFINITION_DELETE_ACTION_ID_V1,
  'workflow.definition.import', 'workflow.definition.export', 'workflow.definition.capture',
  'workflow.trigger.list', 'workflow.trigger.add', 'workflow.trigger.update', 'workflow.trigger.remove',
  'workflow.trigger.run_now',
] as const;
export type WorkflowActionIdV1 = typeof WORKFLOW_ACTION_IDS_V1[number];
/** Effect classifications shared by Workflow specs and catalog consumers. */
export const WORKFLOW_DANGER_ACTION_IDS: ReadonlySet<WorkflowActionIdV1> = new Set([
  WORKFLOW_STORE_ACTION_IDS_V1.apply,
  'workflow.run.delete', 'workflow.definition.delete', WORKFLOW_RUN_INVOCATIONS_RETRY_ACTION_ID_V1,
  'workflow.trigger.add', 'workflow.trigger.update', 'workflow.trigger.remove',
  'workflow.trigger.run_now',
]);
export const WORKFLOW_READ_ACTION_IDS: ReadonlySet<WorkflowActionIdV1> = new Set([
  WORKFLOW_STORE_ACTION_IDS_V1.version, WORKFLOW_STORE_ACTION_IDS_V1.check,
  'workflow.validate', WORKFLOW_ACTIVITY_LIST_ACTION_ID_V1, 'workflow.run.list', WORKFLOW_RUN_SUMMARY_ACTION_ID_V1, WORKFLOW_RUN_GET_ACTION_ID_V1, 'workflow.run.wait',
  'workflow.run.invocations.list', 'workflow.run.invocations.get',
  WORKFLOW_DEFINITION_LIST_ACTION_ID_V1, WORKFLOW_DEFINITION_GET_ACTION_ID_V1, 'workflow.definition.import', 'workflow.definition.export', 'workflow.definition.capture',
  WORKFLOW_SUBJECTS_LIST_ACTION_ID_V1, 'workflow.trigger.list',
]);
export function isWorkflowProjectTrustReadActionIdV1(actionId: string): boolean {
  return actionId === WORKFLOW_RUN_START_ACTION_ID_V1 || actionId === WORKFLOW_VALIDATE_ACTION_ID_V1
    || actionId === WORKFLOW_DEFINITION_LIST_ACTION_ID_V1 || actionId === WORKFLOW_DEFINITION_GET_ACTION_ID_V1
    || actionId === WORKFLOW_DEFINITION_UPDATE_ACTION_ID_V1;
}
/** Run-family classification; the Action catalog separately owns availability. */
export function isWorkflowRunActionIdV1(actionId: string): boolean {
  return actionId.startsWith('workflow.run.');
}
/** The Home can perform this Account read without Machine placement or opening private Run content. */
export function isWorkflowRunSummaryActionIdV1(actionId: string): actionId is typeof WORKFLOW_RUN_SUMMARY_ACTION_ID_V1 {
  return actionId === WORKFLOW_RUN_SUMMARY_ACTION_ID_V1;
}
export const WorkflowActionIdV1Schema = lazyZodSchema(() => z.enum(WORKFLOW_ACTION_IDS_V1));

/**
 * The closed host Action vocabulary for the public plugin-authoring journey.
 * These operations project existing CLI/daemon owners; they do not make
 * plugin authoring a second command dispatcher.
 */
export const PLUGIN_DEV_LOOP_ACTION_IDS_V1 = [
  'plugins.scaffold',
  'plugins.install',
  'plugins.git.preview',
  'plugins.uninstall',
  'plugins.enable',
  'plugins.disable',
  'plugins.rollback',
  'plugins.trust.forget',
  'plugins.update_policy.set',
  'plugins.dev.submit',
  'plugins.dev.unregister',
  'plugins.dev.install',
  'plugins.dev.typecheck',
  'plugins.dev.build',
  'plugins.dev.test',
  'plugins.dev.publication.inspect',
  'plugins.dev.publication.prepare',
  'plugins.dev.publish',
  'plugins.dev.publication.status',
  'plugins.doctor',
  'plugins.pack',
  'plugins.reload',
  'plugins.list',
  'plugins.change.status',
  'plugins.change.decline',
  'plugins.logs.read',
] as const;
export type PluginDevLoopActionIdV1 = typeof PLUGIN_DEV_LOOP_ACTION_IDS_V1[number];

export function isPluginDevLoopActionIdV1(value: string): value is PluginDevLoopActionIdV1 {
  return (PLUGIN_DEV_LOOP_ACTION_IDS_V1 as readonly string[]).includes(value);
}

// B8 closure note:
// Action ids remain protocol-owned and closed in this wave.
// Plugin/runtime unification must not imply plugin-defined action-id authoring parity yet.
export const SESSION_ORGANIZATION_PIN_SET_ACTION_ID_V1 = 'session.organization.pin.set' as const;
export const SESSION_ORGANIZATION_APPEARANCE_ACTION_IDS = ['session.organization.appearance.set', 'projects.organization.color.set'] as const;
export type SessionOrganizationAppearanceActionId = typeof SESSION_ORGANIZATION_APPEARANCE_ACTION_IDS[number];
export function isSessionOrganizationAppearanceActionId(value: string): value is SessionOrganizationAppearanceActionId {
  return (SESSION_ORGANIZATION_APPEARANCE_ACTION_IDS as readonly string[]).includes(value);
}
export const ACCOUNT_DEVICES_APPROVE_ACTION_ID_V1 = 'account.devices.approve' as const;
export const ACCOUNT_HOSTED_WORKFLOWS_SET_ACTION_ID_V1 = 'account.encryption.hostedWorkflows.set' as const;
export const ACCOUNT_TERMINALS_APPROVE_ACTION_ID_V1 = 'account.terminals.approve' as const;
export const ACCOUNT_API_TOKENS_CREATE_ACTION_ID_V1 = 'account.apiTokens.create' as const;
export const ACCOUNT_API_TOKENS_UPDATE_ACTION_ID_V1 = 'account.apiTokens.update' as const;
export const ACCOUNT_API_TOKENS_APPROVAL_PROFILE_BIND_ACTION_ID_V1 = 'account.apiTokens.approvalProfile.bind' as const;
export const ACCOUNT_API_TOKENS_APPROVAL_PROFILE_RETRY_ACTION_ID_V1 = 'account.apiTokens.approvalProfile.retry' as const;
export function isAccountApiTokenApprovalProfileActionIdV1(actionId: string): boolean {
  return actionId === ACCOUNT_API_TOKENS_APPROVAL_PROFILE_BIND_ACTION_ID_V1
    || actionId === ACCOUNT_API_TOKENS_APPROVAL_PROFILE_RETRY_ACTION_ID_V1;
}
export function isAccountApiTokenLabelActionIdV1(actionId: string): boolean {
  return actionId === ACCOUNT_API_TOKENS_CREATE_ACTION_ID_V1 || actionId === ACCOUNT_API_TOKENS_UPDATE_ACTION_ID_V1;
}
export const ACCOUNT_PASSWORD_REQUEST_ACTION_ID_V1 = 'account.password.request' as const;
export const ACCOUNT_IDENTITY_CONNECT_ACTION_ID_V1 = 'account.identity.connect' as const;
export const ACCOUNT_IDENTITY_DISCONNECT_ACTION_ID_V1 = 'account.identity.disconnect' as const;
export const ACCOUNT_SIGN_INS_LIST_ACTION_ID_V1 = 'account.signIns.list' as const;
export const ACCOUNT_SIGN_INS_REVOKE_ACTION_ID_V1 = 'account.signIns.revoke' as const;
export const ACCOUNT_SIGN_INS_REVOKE_LEGACY_ACTION_ID_V1 = 'account.signIns.revokeLegacy' as const;
export const ACCOUNT_API_TOKENS_LIST_ACTION_ID_V1 = 'account.apiTokens.list' as const;
export const ACCOUNT_API_TOKENS_REVOKE_ACTION_ID_V1 = 'account.apiTokens.revoke' as const;

/** Explicit Session controls use the Account App, without a mounted Session view. */
export function isSessionClientControlActionId(value: string): boolean {
  return value === SESSION_TARGET_PRIMARY_SET_ACTION_ID_V1 || value === SESSION_TARGET_TRACKED_SET_ACTION_ID_V1;
}

/** What a Workflow's own steps work through beside its Action steps: an Agent step starts or writes to an Agent, a Code step is a command. */
export const WORKFLOW_STEP_ACTION_IDS_V1 = {
  step: [SESSION_SPAWN_NEW_ACTION_ID_V1, SESSION_MESSAGE_SEND_ACTION_ID_V1, EXECUTION_RUN_START_ACTION_ID_V1, EXECUTION_RUN_SEND_ACTION_ID_V1],
  code: ['machines.command.run'],
} as const satisfies Readonly<Record<string, readonly ActionId[]>>;

/** Ordered host Actions promoted in the Workflow step picker. */
export const WORKFLOW_STEP_PROMOTED_ACTION_IDS_V1: readonly string[] = [NOTIFICATION_NOTIFY_ME_ACTION_ID, 'review.start'];

/** Comment mutations that persist a Review comment event. */
export const REVIEW_COMMENT_CREATE_ACTION_ID_V1 = 'reviews.comments.create' as const;
const REVIEW_COMMENT_TRANSITION_ACTION_ID_V1 = 'reviews.comments.transition';
export const REVIEW_COMMENT_SET_DISPOSITION_ACTION_ID_V1 = 'reviews.comments.setDisposition';
export const REVIEW_COMMENT_VERIFICATION_ACTION_IDS_V1: ReadonlySet<string> = new Set([
  REVIEW_COMMENT_TRANSITION_ACTION_ID_V1,
  REVIEW_COMMENT_SET_DISPOSITION_ACTION_ID_V1,
]);
export const REVIEW_COMMENT_MUTATION_ACTION_IDS_V1 = Object.freeze([
  REVIEW_COMMENT_CREATE_ACTION_ID_V1,
  REVIEW_COMMENT_TRANSITION_ACTION_ID_V1,
  'reviews.comments.edit',
  'reviews.comments.reply',
  'reviews.comments.redact',
  REVIEW_COMMENT_SET_DISPOSITION_ACTION_ID_V1,
  'reviews.comments.attachEvidence',
  'reviews.comments.bulkTransition',
] as const);
const otherReviewCommentMutationActionIds = REVIEW_COMMENT_MUTATION_ACTION_IDS_V1.filter(id => id !== REVIEW_COMMENT_CREATE_ACTION_ID_V1);

export const CURRENT_UI_CONTEXT_READ_ACTION_ID = 'ui.current_context.read' as const;
export const CURRENT_UI_CONTEXT_COMMAND_INVOKE_ACTION_ID = 'ui.current_context.command.invoke' as const;
export const CURRENT_UI_CONTEXT_REVEAL_ACTION_ID = 'ui.current_context.reveal' as const;
export type CurrentUiContextActionId = typeof CURRENT_UI_CONTEXT_READ_ACTION_ID
  | typeof CURRENT_UI_CONTEXT_COMMAND_INVOKE_ACTION_ID | typeof CURRENT_UI_CONTEXT_REVEAL_ACTION_ID;

const CLIENT_COMMAND_AND_FILE_ACTION_IDS: readonly string[] = [
  ...SESSION_TERMINAL_ACTION_IDS,
  'files.save', 'file.editor.save', 'file.editor.resolve',
  'projects.execution.output.open',
];

/** Command and file Actions the open app performs: they act on a computer and never answer with Account content. */
export function isClientCommandOrFileActionId(actionId: string): boolean {
  return CLIENT_COMMAND_AND_FILE_ACTION_IDS.includes(actionId);
}

export function isCurrentUiContextActionId(actionId: string): actionId is CurrentUiContextActionId {
  return actionId === CURRENT_UI_CONTEXT_READ_ACTION_ID || actionId === CURRENT_UI_CONTEXT_COMMAND_INVOKE_ACTION_ID
    || actionId === CURRENT_UI_CONTEXT_REVEAL_ACTION_ID;
}

export const SESSION_GOAL_ACTION_IDS_V1 = Object.freeze({
  get: 'session.goal.get',
  set: 'session.goal.set',
  clear: 'session.goal.clear',
} as const);

const SESSION_USAGE_LIMIT_DAEMON_CONTROL_ACTION_IDS_V1 = {
  waitResumeEnable: 'session.usageLimit.waitResume.enable',
  waitResumeCancel: 'session.usageLimit.waitResume.cancel',
  checkNow: 'session.usageLimit.checkNow',
} as const;

const sessionUsageLimitDaemonControlActionIds = new Set<string>(Object.values(SESSION_USAGE_LIMIT_DAEMON_CONTROL_ACTION_IDS_V1));

export function isSessionUsageLimitDaemonControlActionIdV1(actionId: string): boolean {
  return sessionUsageLimitDaemonControlActionIds.has(actionId);
}

export const SESSION_USAGE_LIMIT_RECOVERY_ACTION_IDS_V1 = Object.freeze({
  ...SESSION_USAGE_LIMIT_DAEMON_CONTROL_ACTION_IDS_V1,
  consumeResetCredit: 'session.usageLimit.consumeResetCredit',
} as const);

export function readSessionActionOriginalTargetFramingV1(actionId: string): 'caller' | 'addressedSession' | undefined {
  if (actionId === 'session.board.item.upsert') return 'caller';
  if (actionId === SESSION_MODEL_SET_ACTION_ID_V1
    || isSessionUsageLimitDaemonControlActionIdV1(actionId)
    || actionId === SESSION_USAGE_LIMIT_RECOVERY_ACTION_IDS_V1.consumeResetCredit) return 'addressedSession';
  return undefined;
}

/** Tag Actions that consume the shared Session Organization display codec. */
export function isSessionOrganizationTagDisplayActionIdV1(actionId: string): boolean {
    return actionId === 'session.tags.list' || actionId === 'session.tags.create' || actionId === 'session.tags.rename';
}

export const ACTION_ID_FAMILIES_V1 = Object.freeze({
  plugin_collection_sharing: PLUGIN_COLLECTION_SHARING_ACTION_IDS_V1,
  deployments: [...DEPLOYMENT_ACTION_IDS_V1, ...DEPLOYMENT_ENVIRONMENT_ANALYTICS_ACTION_IDS_V1, ...DEPLOYMENT_BROKER_CREDENTIAL_ACTION_IDS_V1],
  deployment_suggestions: DEPLOYMENT_SUGGESTION_ACTION_IDS_V1,
  registries: REGISTRY_ACTION_IDS_V1,
  personal_saved_secrets: PERSONAL_SAVED_SECRET_ACTION_IDS_V1,
  secret_requests: [SECRET_REQUEST_ACTION_ID_V1],
  plugin_execution_origin: PLUGIN_EXECUTION_ORIGIN_ACTION_IDS,
  npm_registry_profiles: NPM_REGISTRY_PROFILE_ACTION_IDS_V1,
  plugin_account_administration: [...PLUGIN_ACCOUNT_ADMINISTRATION_ACTION_IDS, PLUGIN_AVAILABILITY_INTENT_READ_ACTION_ID],
  usage: [...USAGE_ACTION_IDS, ...USAGE_COACH_ACTION_IDS, USAGE_NATIVE_IMPORT_COVERAGE_ACTION_ID_V1],
  project_sources: [...PROJECT_SOURCE_ACTION_IDS_V1, ...PROJECT_STARTER_ACTION_IDS_V1],
  project_execution: PROJECT_ACTION_IDS_V1,
  project_readiness: PROJECT_READINESS_ACTION_IDS_V1,
  project_definitions: PROJECT_DEFINITION_ACTION_IDS,
  observation: ['wait'],
  account_profile: ['account.profile.get', 'account.name.set', 'account.avatar.set', 'account.avatar.remove', 'account.username.set', 'account.username.check', 'account.username.release', ...PUBLIC_PROFILE_ACTION_IDS_V1],
  friends: ['friends.add', 'friends.remove'],
  project_workers: PROJECT_WORKER_ACTION_IDS_V1,
  operation_output: ACTION_OPERATION_ACTION_IDS_V1,
  capture_viewing: ['capture.view'],
  session_terminals: SESSION_TERMINAL_ACTION_IDS,
  session_agent_transition: SESSION_AGENT_TRANSITION_ACTION_IDS,
  workspace_layout: WORKSPACE_ACTION_IDS,
  plans: [
    ACCOUNT_PLAN_GET_ACTION_ID,
    PLANS_RESET_REDEEM_ACTION_ID,
    CUSTOMER_REFERRAL_LINK_ACTION_ID,
    CUSTOMER_REFERRAL_CLAIM_ACTION_ID,
    ALWAYS_ON_ADD_ON_SET_ACTION_ID_V1,
    ALWAYS_ON_SERVER_ENROLLMENT_SET_ACTION_ID_V1,
    MACHINE_MAINTENANCE_GET_ACTION_ID_V1,
    MACHINE_MAINTENANCE_SET_ACTION_ID_V1,
    MACHINE_DRIVE_REACH_GET_ACTION_ID_V1,
    MACHINE_DRIVE_REACH_SET_ACTION_ID_V1,
    ACCOUNT_MACHINE_DRIVE_REACH_GET_ACTION_ID_V1,
    ACCOUNT_MACHINE_DRIVE_REACH_SET_ACTION_ID_V1,
    HOME_MONITOR_PLACEMENT_SET_ACTION_ID_V1,
    BILLING_CHECKOUT_OPEN_ACTION_ID_V1,
    BILLING_PLAN_CHANGE_ACTION_ID_V1,
    BILLING_PLAN_CANCEL_ACTION_ID_V1,
    BILLING_MANAGE_OPEN_ACTION_ID_V1,
    BILLING_RESTORE_ACTION_ID_V1,
    BILLING_REFRESH_ACTION_ID_V1,
    SUPPORTER_CODE_APPLY_ACTION_ID_V1,
    'supporter.profile.get',
    'supporter.profile.update',
    'supporter.credits.list',
    SUPPORTER_RING_SET_ACTION_ID_V1,
    SUPPORTER_GITHUB_LINK_ACTION_ID_V1,
    SUPPORTER_ASK_CLOSE_ACTION_ID_V1,
    GITHUB_STAR_STATUS_ACTION_ID_V1,
    GITHUB_STAR_ACTION_ID_V1,
    APP_ICON_LIST_ACTION_ID_V1,
    APP_ICON_SET_ACTION_ID_V1,
    'session.retention.leaving.list',
    SESSION_RETENTION_LEAVING_DISMISS_ACTION_ID_V1,
    SESSION_RETENTION_LEAVING_KEEP_ACTION_ID_V1,
    SESSION_RETENTION_COPY_DELETE_ACTION_ID_V1,
    SESSION_RETENTION_SUMMARY_GET_ACTION_ID_V1,
    'session.export',
  ],
  session_organization_move: ['session.organization.move', SESSION_ORGANIZATION_PIN_SET_ACTION_ID_V1, ...SESSION_ORGANIZATION_APPEARANCE_ACTION_IDS],
  composer_ingress: ['composer.transaction.apply', 'composer.attachments.pick', 'repository.upload.pick'],
  media_annotation: ['media.annotation.read', 'media.annotation.apply'],
  copied_stock_media: COPIED_STOCK_MEDIA_ACTION_ID_LIST_V1,
  unsplash_media: UNSPLASH_MEDIA_ACTION_ID_LIST_V1,
  list_reorder: ['session.pending.reorder', 'tasks.internal.reorder'],
  todo_session_link: ['tasks.internal.session.link'],
  internal_tasks: INTERNAL_TASK_ACTION_IDS,
  workspace_file_search: ['workspace.files.exec', 'workspace.files.search', 'workspace.files.replace.preview', 'workspace.files.replace'],
  code_intelligence: CODE_INTELLIGENCE_ACTION_IDS,
  workflow_event_catalog: ['workflow.events.list'],
  filesystem: FILESYSTEM_ACTION_IDS,
  scope: SCOPE_ACTION_IDS,
  diagnostics: DIAGNOSTICS_ACTION_IDS,
  connected_services_configuration: CONNECTED_SERVICE_CONFIGURATION_ACTION_IDS_V1,
  usage_sources: USAGE_SOURCE_ACTION_IDS,
  boards: WORK_BOARD_ACTION_IDS_V1,
  widgets: [...WIDGET_INSTANCE_ACTION_IDS_V1, ...WIDGET_DEFINITION_ACTION_IDS_V1, ...WIDGET_LAYOUT_FRAGMENT_ACTION_IDS_V1, WIDGET_SNAPSHOT_POST_ACTION_ID_V1],
  roles: ROLE_ACTION_IDS_V1,
  crews: CREW_ACTION_IDS_V1,
  launch_profiles: ['launch_profiles.publish', ...PROFILE_ACTION_IDS_V1],
  mcp_servers: MCP_SERVER_ACTION_IDS_V1,
  mcp_apps: MCP_APP_ACTION_IDS_V1,
  capability_rules: CAPABILITY_RULES_ACTION_IDS_V1,
  session_capabilities: SESSION_CAPABILITIES_ACTION_IDS_V1,
  session_tools: SESSION_TOOLS_ACTION_IDS_V1,
  skills: SKILL_ACTION_IDS_V1,
  providers: PROVIDER_ACTION_IDS_V1,
  model_preferences: ['models.favorite.set'],
  remote_hosts: REMOTE_HOST_ACTION_IDS_V1,
  home_runtime: HOME_RUNTIME_ACTION_IDS_V1,
  account_lifecycle: ACCOUNT_LIFECYCLE_ACTION_IDS,
  artifact_folders: [...ARTIFACT_FOLDER_ACTION_IDS_V1, ...Object.values(SHARED_ARTIFACT_FOLDER_ACTION_IDS_V1)] as const,
  discovery: [
    ACTION_SPEC_SEARCH_ACTION_ID_V1,
    ACTION_SPEC_GET_ACTION_ID_V1,
    'action.options.resolve',
    ACTION_INVOKE_ACTION_ID_V1,
  ],
  workflows: WORKFLOW_ACTION_IDS_V1,
  workflow_effects: WORKFLOW_EFFECT_ACTION_IDS_V1,
  workflow_authoring: WORKFLOW_AUTHORING_ACTION_IDS,
  workflow_diagnostics: ['workflow.trigger.test', 'workflow.starters.list', 'workflow.starters.resolve', WORKFLOW_ANOMALY_BACKTEST_ACTION_ID_V1],
  session_authoring: ['session.authoring.open', SESSION_INPUT_HANDOFF_ACTION_ID_V1],
  artifact_access: ARTIFACT_ACCESS_ACTION_IDS_V1,
  artifacts: ARTIFACT_ACTION_IDS_V1,
  growth_social_posts: SOCIAL_SCHEDULED_POST_ACTION_IDS_V1,
  bot_templates: BOT_TEMPLATE_ACTION_IDS_V1,
  doc_collaboration: DOC_COLLABORATION_ACTION_IDS_V1,
  settings_declarations: [...SETTINGS_DECLARATION_ACTION_IDS_V1, ...ACTION_POLICY_ACTION_IDS],
  app_shell: APP_SHELL_ACTION_IDS,
  notifications: [NOTIFICATION_NOTIFY_ME_ACTION_ID],
  reports: [REPORTS_BOARD_DIGEST_ACTION_ID_V1],
  notification_configuration: NOTIFICATION_CONFIGURATION_ACTION_IDS,
  app_updates: APP_UPDATE_ACTION_IDS,
  updates: UPDATES_ACTION_IDS,
  themes: THEME_ACTION_ID_LIST,
  clipboard: CLIPBOARD_ACTION_IDS,
  client_files: ['files.save'],
  desktop_windows: ['desktop.windows.open'],
  desktop_shell: ['desktop.displays.list', 'desktop.notch.set'],
  screen_capture_delivery: SCREEN_CAPTURE_ACTION_IDS,
  external_links: EXTERNAL_LINK_ACTION_IDS,
  home_hub_layout: ['home.hub.layout.get', 'home.hub.layout.update', 'home.reachNudge.dismiss'],
  machine_agent_install: [
    'machines.agents.install',
    'machines.agents.uninstall',
    'machines.agents.install.status',
    MACHINE_AGENT_INSTALL_LIST_ACTION_ID_V1,
    'machines.agents.install.cancel',
  ],
  machine_agent_sign_in: ['machines.agents.signIn.start', 'machines.agents.signIn.status', 'machines.agents.signIn.cancel', 'machines.agents.signIn.restart'],
  machine_connection: ['homes.connect', 'homes.reconnect', ...Object.values(HOME_DEVICE_CERTIFICATE_ACTIONS.ids), ...HOME_CLIENT_SELECTION_ACTION_IDS, PERSONAL_HOME_CREATE_ACTION_ID_V1, 'machines.add.command', 'machines.add.local.start', MACHINE_ADD_LOCAL_CANCEL_ACTION_ID_V1, 'machines.pairing.create', MACHINE_PAIRING_CANCEL_ACTION_ID_V1, ...MACHINE_PAGE_ACTION_IDS, MACHINE_ACTIVITY_LIST_ACTION_ID, ...MACHINE_TERMINAL_ACTION_IDS, ...MACHINE_ADD_SSH_ACTION_IDS, ...MACHINE_MANAGED_INSTALLATION_ACTION_IDS],
  local_daemon_services: [...LOCAL_DAEMON_SERVICE_ACTION_IDS, ...MACHINE_SERVICE_ACTION_IDS],
  machine_access: MACHINE_ACCESS_ACTION_IDS,
  machine_work_summary: MACHINE_WORK_SUMMARY_ACTION_IDS,
  machine_vitals: MACHINE_VITALS_ACTION_IDS,
  machine_processes: MACHINE_PROCESSES_ACTION_IDS,
  machine_storage: MACHINE_STORAGE_ACTION_IDS,
  machine_resources: MACHINE_RESOURCES_ACTION_IDS,
  machine_roles: MACHINE_ROLES_ACTION_IDS,
  machine_isolation: MACHINE_ISOLATION_ACTION_IDS,
  machine_agent_isolation: MACHINE_AGENT_ISOLATION_ACTION_IDS,
  machine_admin_access: MACHINE_ADMIN_ACCESS_ACTION_IDS,
  machine_reachability: MACHINE_REACHABILITY_ACTION_IDS_V1,
  machine_scheduled: MACHINE_SCHEDULED_ACTION_IDS,
  machine_reboot: MACHINE_REBOOT_ACTION_IDS,
  machine_guard: MACHINE_GUARD_ACTION_IDS,
  organization_policy: ORGANIZATION_POLICY_ACTION_IDS,
  session_access: [
    'session.access.candidates.inspect',
    'session.access.principals.resolve',
    'session.access.accounts.search',
    'session.access.grants.list',
    'session.access.grant.set',
    'session.access.grant.remove',
    SESSION_ACCESS_CONTEXT_SET_ACTION_ID_V1,
    'session.access.encryption.prepare',
    'session.access.encryption.reprepare',
    'session.access.layout.update',
    'session.responsibility.set',
    'session.responsibility.candidates.list',
    'session.public_link.get',
    SESSION_PUBLIC_LINK_CREATE_ACTION_ID_V1,
    'session.public_link.remove',
  ],
  session_lifecycle: [
    ...SESSION_WORKSPACE_RETURN_ACTION_IDS_V1,
    SESSION_OPEN_ACTION_ID_V1,
    'session.fork',
    'session.continue_with_replay',
    SESSION_ROLLBACK_ACTION_ID_V1,
    'session.checkpoint_code_rollback',
    'session.handoff',
    SESSION_HANDOFF_PREPARE_TARGET_ACTION_ID_V1,
    'session.handoff.prepare_target.resume',
    'session.handoff.prepare_target_result.get',
    'session.handoff.commit',
    'session.handoff.abort',
    'session.handoff.status.get',
    'workspace.sync.conflict.resolve',
    'workspace.sync.relationship.create',
    'workspace.sync.relationship.replace',
    'workspace.sync.relationship.disable',
    'workspace.sync.relationship.enable',
    'workspace.sync.relationship.flush',
    'workspace.sync.relationship.terminate',
    'workspace.sync.relationships.list',
    'workspace.sync.conflicts.list',
    'workspace.sync.conflict.inspect',
    SESSION_SPAWN_NEW_ACTION_ID_V1,
  ],
  inventory: [
    'machines.agents.list',
    PATHS_LIST_RECENT_ACTION_ID_V1,
    'projects.list',
    'projects.open',
    'projects.context.update',
    'projects.organization.update',
    PROJECT_SETUP_SET_ACTION_ID_V1,
    PROJECT_SESSION_DEFAULTS_GET_ACTION_ID_V1,
    'projects.visibility.set',
    'projects.workspace.update',
    'projects.workspace.forget',
    'projects.services.pin',
    'prompts.invocations.list',
    'prompts.invocation.resolve',
    MACHINE_LIST_ACTION_ID_V1,
    MACHINE_DETAIL_ACTION_ID_V1,
  'machines.presence.read',
    SERVERS_LIST_ACTION_ID_V1,
    REVIEW_ENGINES_LIST_ACTION_ID_V1,
    AGENT_BACKENDS_LIST_ACTION_ID_V1,
    ...LIVE_AGENT_INVENTORY_ACTION_IDS_V1,
    'agents.session_modes.list',
    'sessions.spawn.profiles.list',
    SESSION_SPAWN_CONNECTED_SERVICES_LIST_ACTION_ID_V1,
    'sessions.spawn.mcp_servers.preview',
  ],
  messaging: [
    SESSION_MESSAGE_SEND_ACTION_ID_V1,
    'session.message.reply',
    SESSION_MESSAGE_REACTION_MUTATE_ACTION_ID_V1,
    'session.update.post',
  ],
  session_control: [
    SESSION_PENDING_EDIT_ACTION_ID_V1,
    'session.pending.retry',
    SESSION_PENDING_SEND_NOW_ACTION_ID_V1,
    'session.pending.requeue',
    'session.pending.action.set',
    'session.pending.resetStart.set',
    SESSION_PENDING_RESET_START_CANCEL_ACTION_ID_V1,
    'session.pending.next',
    SESSION_PENDING_WITHDRAW_ACTION_ID_V1,
    'session.pending.markHandled',
    'session.pending.dismiss',
    'session.pending.sendAsNew',
    SESSION_TURN_CANCEL_ACTION_ID_V1,
    'session.compact',
    SESSION_STOP_ACTION_ID_V1,
    'session.exchange.control',
    'session.runtime.refresh',
    'session.delete',
    'session.folder.set',
    'session.tags.set',
    'session.space_membership.set',
    'session.title.set',
    'session.status.set_reason',
    SESSION_STATUS_SET_PROGRESS_ACTION_ID_V1,
    SESSION_STATUS_CLEAR_ACTION_ID_V1,
    'session.coordinator.enable',
    'session.bot.set',
  'session.bot.face.set',
    'session.memory.set',
    'session.approval_profile.set',
    'session.voice.preference.set',
    'session.context.update',
    'session.instructions.set',
    'session.view.toolCalls.set',
    'session.manager.set',
    SESSION_MODEL_SET_ACTION_ID_V1,
    'session.model.unarm',
    SESSION_CONFIG_OPTION_SET_ACTION_ID_V1,
    'session.connected_services_auth.set',
    SESSION_PERMISSION_MODE_SET_ACTION_ID_V1,
    'session.archive',
    'session.unarchive',
    SESSION_STATUS_GET_ACTION_ID_V1,
    'session.work_state.get',
    'session.goal.get',
    'session.goal.set',
    'session.goal.clear',
    SESSION_TASKS_SET_ACTION_ID_V1,
    ...Object.values(SESSION_USAGE_LIMIT_RECOVERY_ACTION_IDS_V1),
    'session.terminalComposer.clear',
    'session.pendingInput.interruptAndRun',
    'session.vendor_plugin_catalog.list',
    'session.skill_catalog.list',
    'session.history.get',
    'session.wait.idle',
    ...SESSION_WAKE_ACTION_IDS_V1,
    'session.presentation.apply',
  ],
  session_organization_resources: [
    'session.folders.list', 'session.folders.create', 'session.folders.update', SESSION_FOLDERS_REORDER_ACTION_ID_V1, 'session.folders.delete', 'session.folders.archive',
    'session.tags.list', 'session.tags.create', 'session.tags.rename', 'session.tags.delete',
  ],
  collection_space_membership: ['collection.space.membership.set'],
  intent_start: [
    'review.start',
    REVIEW_IMPORT_ACTION_ID_V1,
    REVIEW_PREPARE_ROUND_ACTION_ID_V1,
    REVIEW_SETTLE_ROUND_ACTION_ID_V1,
    REVIEW_NEW_ROUND_ACTION_ID_V1,
    ...Object.values(REVIEW_HUMAN_ACTION_IDS_V1),
    'review.apply',
    'review.walkthrough',
    'review.explain_findings',
    'subagents.plan.start',
    SUBAGENTS_DELEGATE_START_ACTION_ID_V1,
    SIDE_QUESTION_START_ACTION_ID,
    'voice_agent.start',
  ],
  review_reads: [...HOME_REVIEW_READ_ACTION_IDS_V1, REVIEW_PUBLICATION_PREVIEW_ACTION_ID_V1],
  review_comments: [
    REVIEW_COMMENT_CREATE_ACTION_ID_V1,
    'reviews.comments.list',
    'reviews.comments.get',
    ...otherReviewCommentMutationActionIds,
    'reviews.comments.claimPublicationDispatch',
  ],
  subagent_registry: [
    SESSION_SUBAGENTS_LIST_ACTION_ID,
    SESSION_SUBAGENTS_GET_ACTION_ID,
    SESSION_SUBAGENTS_CONTROL_ACTION_ID,
    'sessions.subagents.watch',
    'sessions.subagents.upsert',
    'sessions.subagents.updateStatus',
    'sessions.subagents.complete',
  ],
  execution_run_control: [
    EXECUTION_RUN_START_ACTION_ID_V1,
    'execution.run.list',
    EXECUTION_RUN_GET_ACTION_ID_V1,
    EXECUTION_RUN_SEND_ACTION_ID_V1,
    'execution.run.ensure',
    EXECUTION_RUN_ENSURE_OR_START_ACTION_ID_V1,
    'execution.run.stream.start',
    'execution.run.stream.read',
    'execution.run.stream.cancel',
    'execution.run.stop',
    'execution.run.cancel_turn',
    'execution.run.action',
    EXECUTION_RUN_PERMISSION_RESPOND_ACTION_ID_V1,
    EXECUTION_RUN_WAIT_ACTION_ID_V1,
  ],
  session_targeting: [
    'session.targets.resolve',
    'session.target.primary.set',
    SESSION_TARGET_TRACKED_SET_ACTION_ID_V1,
    SESSION_LIST_ACTION_ID_V1,
    'session.activity.get',
    SESSION_RECENT_MESSAGES_GET_ACTION_ID_V1,
  ],
  /**
   * Durable Session-to-Session Follow authoring. `set` and `remove` create or
   * remove durable cross-Session context flow, so they are classified `danger`
   * in the Action safety source of truth and inherit the shared approval
   * default and user override; this family adds no approval policy of its own.
   */
  session_follow: [
    'follow.get',
    'follow.set',
    'follow.remove',
    'follow.list',
    'follow.preview',
    'follow.preferences.get',
    'follow.preferences.set',
    'session.delivery.mute.set',
    'session.delivery.mute.remove',
    'session.delivery.mute.list',
  ],
  session_transcripts: [
    SESSION_INPUT_RESULT_GET_ACTION_ID_V1,
    SESSION_TRANSCRIPT_GET_ACTION_ID_V1,
    'session.events.get',
    'session.log.tail',
    'transcript.page',
    'transcript.readAfter',
    'transcript.follow',
    'transcript.unfollow',
    'transcript.import',
    'transcript.search',
  ],
  /**
   * The one explicit-human Session read-state intent. UI and CLI reach the
   * same durable viewer frontier through this id; automatic viewport sync
   * stays an internal owner operation with no id here, so an Agent reading
   * context can never acknowledge what the human saw.
   */
  session_read_state: SESSION_READ_STATE_ACTION_IDS_V1,
  /**
   * The present-user Inbox attention intent over the existing standing route (ORC R-10):
   * Settle writes `standing: false`, snooze writes `remindAt`.
   */
  session_attention: [SESSION_ATTENTION_SET_ACTION_ID],
  /** The shared human and Agent Board intents; the Board schemas own their ids. */
  session_board: SESSION_BOARD_ACTION_IDS_V1,
  /**
   * The Home-owned Discussion intents. UI, CLI, Agents and supported
   * SDK callers reach one family; the discussion schemas own their ids.
   */
  discussion: DISCUSSION_ACTION_IDS_V1,
  session_permissions: [
    'session.approval_reviewer.set',
    'session.permission.respond',
    'session.permission.remote.pending.list',
    'session.permission.remote.respond',
    'session.user_action.remote.answer',
    'session.permission.remote.grants.list',
    'session.permission.remote.grants.revoke',
    SESSION_USER_ACTION_ANSWER_ACTION_ID_V1,
    SESSION_NEEDS_YOU_RAISE_ACTION_ID_V1,
    'session.control.switch',
    'session.mode.set',
  ],
  external_sessions: [
    EXTERNAL_SESSION_CANDIDATES_LIST_ACTION_ID_V1,
    EXTERNAL_SESSION_CANDIDATE_DELETE_ACTION_ID_V1,
    'sessions.external.link.ensure',
    'sessions.external.follow',
    'sessions.external.unfollow',
    EXTERNAL_SESSION_BACKGROUND_FOLLOW_SET_ACTION_ID,
    EXTERNAL_SESSION_STATUS_GET_ACTION_ID,
    EXTERNAL_SESSION_TRANSCRIPT_PAGE_ACTION_ID,
    EXTERNAL_SESSION_TRANSCRIPT_READ_AFTER_ACTION_ID,
    'sessions.external.takeover',
    EXTERNAL_SESSION_MATERIALIZE_START_ACTION_ID,
    EXTERNAL_SESSION_TAKEOVER_START_ACTION_ID,
    'sessions.external.operation.status.get',
    'sessions.external.operation.cancel',
    'sessions.external.operation.resume',
    'sessions.external.operation.retry',
    'sessions.external.operation.discard',
  ],
  voice_controls: [
    ...VOICE_CONVERSATION_ACTION_IDS,
    'ui.voice_global.reset',
    'ui.voice_agent.teleport',
  ],
  current_ui_context: [
    CURRENT_UI_CONTEXT_READ_ACTION_ID,
    CURRENT_UI_CONTEXT_COMMAND_INVOKE_ACTION_ID,
    CURRENT_UI_CONTEXT_REVEAL_ACTION_ID,
  ],
  account_home_continuation: ['account.home_continuation.invoke'],
  command_palette: ['ui.command_palette.list', 'ui.command_palette.invoke'],
  find: ['ui.find'],
  prompt_picker: ['ui.prompts.picker.open', 'ui.prompts.picker.select', 'ui.prompts.picker.apply', 'ui.prompts.history'],
  session_message_pins: ['session.messages.pins'],
  companion_controls: [
    'ui.pet.choose',
    ...PET_ACTION_IDS_V1,
  ],
  memory: [
    'memory.remember', 'memory.decision.save', 'memory.update', 'memory.forget', 'memory.read', 'memory.list',
    'memory.search',
    'search.settings.get',
    'search.settings.set',
    CONVERSATION_SEARCH_ACTION_ID_V1,
    'memory.status',
    'memory.clear_index',
    'memory.get_window',
    'memory.ensure_up_to_date',
  ],
  agent_acp_catalog: [
    'agents.acp.backends.get',
    'agents.acp.backends.upsert',
    'agents.acp.backends.delete',
    'agents.acp.backends.installFromRegistry',
  ],
  prompt_library: [
    ...PROMPT_INVOCATION_ACTION_IDS,
    'prompts.stack.update',
    'prompt_doc.get',
    PROMPT_DOC_CREATE_ACTION_ID_V1,
    'prompt_doc.favorite.set',
    'prompts.library.list',
    'prompt_doc.update',
    'prompt_bundle.update',
    'prompt_registry.install',
  ],
  bug_report_submission: BUG_REPORT_SUBMISSION_ACTION_IDS,
  daemon_admin: [
    'bugreport.collectDiagnostics',
    'bugreport.getLogTail',
    'bugreport.uploadArtifact',
  ],
  browser_control: [
    ...BROWSER_PROFILE_ACTION_IDS,
    ...BROWSER_EXTENSION_ACTION_IDS,
    ...BROWSER_BRIDGE_CONTROL_ACTION_IDS,
    'browser.profile.logins.import',
    'browser.view.list',
    'browser.workspace.open',
    'browser.sandbox.install',
    'browser.control.takeControl',
    'browser.control.handBack',
    'browser.view.open',
    'browser.view.openExternal',
    'browser.view.openDevtools',
    'browser.view.close',
    'browser.view.focus',
    'browser.view.setViewport',
    'browser.target.set',
    ...BROWSER_NAVIGATION_ACTION_IDS,
  ],
  browser_diagnostics: [
    'browser.diagnostics.snapshot',
    'browser.diagnostics.clear',
    ...BROWSER_DIAGNOSTICS_INTERACTION_ACTION_IDS,
  ],
  browser_context: [
    'browser.context.capturePage',
    'browser.context.captureScreenshot',
    'browser.context.captureSelectedElement',
    'browser.context.captureNetworkSummary',
    'browser.context.captureConsoleSummary',
    'browser.context.annotation.start',
    'browser.context.annotation.cancel',
    'browser.context.annotation.attachDraft',
    'browser.context.annotation.setDraftComment',
    'browser.context.attachToComposer',
    'browser.context.attachToAgentTurn',
    'browser.context.clear',
    ...BROWSER_BRIDGE_CONTEXT_ACTION_IDS,
  ],
  browser_automation: [
    'browser.automation.status',
    'browser.automation.snapshot',
    'browser.automation.semanticSnapshot',
    'browser.automation.queryElements',
    'browser.automation.waitFor',
    'browser.automation.timeline.get',
    'browser.automation.cancelActive',
    'browser.automation.navigate',
    'browser.automation.reload',
    'browser.automation.goBack',
    'browser.automation.goForward',
    'browser.automation.click',
    'browser.automation.tap',
    'browser.automation.type',
    'browser.automation.press',
    'browser.automation.scroll',
    'browser.automation.hover',
    'browser.automation.focus',
    'browser.automation.select',
    'browser.automation.setValue',
    'browser.automation.secret.fill',
    'browser.automation.upload',
    'browser.automation.clipboardRead',
    'browser.automation.clipboardWrite',
    'browser.automation.answerDialog',
    'browser.automation.download',
    'browser.automation.getInteractionState',
    'browser.automation.drag',
  ],
  computer: [
    COMPUTER_TARGETS_LIST_ACTION_ID_V1,
    'computer.target.get',
    'computer.target.select',
    'computer.permissions.openSettings',
    'computer.capture',
    'computer.query',
    'computer.input',
    'computer.clipboard.read',
    'computer.clipboard.write',
    'computer.secret.fill',
    'computer.control.status',
    'computer.control.interrupt',
    'computer.control.handBack',
    'computer.target.close',
    ...Object.values(COMPUTER_RECORDING_ACTION_IDS_V1),
  ],
  browser_recording: Object.values(BROWSER_RECORDING_ACTION_IDS_V1),
  local_services_inventory: [
    'localServices.inventory.list',
    'localServices.inventory.refresh',
  ],
  local_services_launcher: [
    'localServices.launcher.snapshot',
    'localServices.launcher.start',
    'localServices.launcher.openPreview',
    'localServices.launcher.registerPreview',
    'localServices.launcher.history.clear',
  ],
  local_services_preview: [
    'localServices.preview.openOrCreate',
    'localServices.preview.status',
    'localServices.preview.revoke',
  ],
  local_services_public_preview: [
    'localServices.publicPreview.create',
    'localServices.publicPreview.status',
    LOCAL_SERVICE_PUBLIC_PREVIEW_REVOKE_ACTION_ID_V1,
    'localServices.publicPreview.copyUrl',
  ],
  local_services_actions: [
    PROJECT_SERVICE_RELOCATE_ACTION_ID_V1,
    'localServices.actions.copyUrl',
    'localServices.actions.openPreview',
    'localServices.actions.forget',
    'localServices.actions.stopManaged',
    'localServices.actions.restartManaged',
    'localServices.actions.terminateDetected',
  ],
  peer_mediation_observability: [
    'peerMediation.observability.snapshot',
    'peerMediation.observability.subscribe',
    'peerMediation.observability.unsubscribe',
  ],
  devices_simulator: [
    ...Object.values(SIMULATOR_DEVICE_OPERATION_ACTION_IDS_V1),
    'devices.simulator.list',
    'devices.simulator.stream.keyframe',
    'devices.simulator.stream.snapshot',
    'devices.simulator.stream.quality.set',
    'devices.simulator.stream.fps.set',
    'devices.simulator.stream.scale.set',
    'devices.simulator.lease.acquire',
    'devices.simulator.lease.renew',
    'devices.simulator.lease.release',
    'devices.simulator.input.tap',
    'devices.simulator.input.swipe',
    'devices.simulator.input.text',
    'devices.simulator.input.key',
    'devices.simulator.input.button',
    'devices.simulator.input.orientation',
    'devices.simulator.input.pinch',
    'devices.simulator.input.rotate',
    'devices.simulator.sideband.request',
  ],
  approvals: [
    APPROVAL_REQUEST_LIST_ACTION_ID_V1,
    APPROVAL_REQUEST_GET_ACTION_ID_V1,
    'approval.request.create',
    APPROVAL_REQUEST_DECIDE_ACTION_ID_V1,
  ],
  plugin_dev_loop: [
    ...PLUGIN_DEV_LOOP_ACTION_IDS_V1,
    MANAGED_SESSION_HOOKS_ACTION_ID_V1,
    'plugins.sessionHooks.status.get',
    PLUGIN_SESSION_HOOK_INSTALL_ACTION_ID_V1,
    'plugins.sessionHooks.disable',
    'plugins.sessionHooks.enable',
    'plugins.sessionHooks.uninstall',
  ],
  plugin_settings_administration: PLUGIN_SETTINGS_ADMINISTRATION_ACTION_IDS_V1,
  plugin_permission_grants: [
    'plugins.permissions.grants.list',
    'plugins.permissions.grants.request',
    'plugins.permissions.grants.grant',
    'plugins.permissions.grants.revoke',
    'plugins.permissions.grants.dismissRequest',
  ],
  plugin_webhooks: [...PLUGIN_WEBHOOK_ACTION_IDS_V1, PLUGIN_WEBHOOK_STATUS_READ_ACTION_ID_V1, PLUGIN_WEBHOOK_PRIVATE_CREDENTIAL_WRITE_ACTION_ID_V1],
  account_plugin_data: [
    'account.plugins.data.erase',
  ],
  account_sessions: [
    'account.sessions.signOutEverywhere',
    ACCOUNT_SIGN_INS_LIST_ACTION_ID_V1,
    ACCOUNT_SIGN_INS_REVOKE_ACTION_ID_V1,
    ACCOUNT_SIGN_INS_REVOKE_LEGACY_ACTION_ID_V1,
  ],
  account_security: [
    ACCOUNT_TERMINALS_APPROVE_ACTION_ID_V1,
    ACCOUNT_DEVICES_APPROVE_ACTION_ID_V1,
    'account.encryption.historicalKey.forget',
    'account.encryption.automationTemplates.recover',
    ACCOUNT_HOSTED_WORKFLOWS_SET_ACTION_ID_V1,
    'account.security.get',
    ACCOUNT_IDENTITY_CONNECT_ACTION_ID_V1,
    ACCOUNT_IDENTITY_DISCONNECT_ACTION_ID_V1,
    ACCOUNT_PASSWORD_REQUEST_ACTION_ID_V1,
    'account.password.enroll',
    'account.password.change',
    'account.password.remove',
    'account.email.change.request',
  ],
  account_api_tokens: [
    ACCOUNT_API_TOKENS_CREATE_ACTION_ID_V1,
    ACCOUNT_API_TOKENS_LIST_ACTION_ID_V1,
    ACCOUNT_API_TOKENS_UPDATE_ACTION_ID_V1,
    ACCOUNT_API_TOKENS_APPROVAL_PROFILE_BIND_ACTION_ID_V1,
    ACCOUNT_API_TOKENS_APPROVAL_PROFILE_RETRY_ACTION_ID_V1,
    ACCOUNT_API_TOKENS_REVOKE_ACTION_ID_V1,
    'account.apiTokens.revokeAll',
  ],
  identity_github_apps: MANAGED_GITHUB_APP_ACTION_IDS_V1,
  identity_providers: MANAGED_IDENTITY_PROVIDER_ACTION_IDS_V1,
  machine_pools: MACHINE_POOL_ACTION_IDS_V1,
  managed_machines: MANAGED_MACHINE_ACTION_IDS_V1,
  machine_presets: MACHINE_PRESET_ACTION_IDS_V1,
  ephemeral_runner: EPHEMERAL_RUNNER_ACTION_IDS_V1,
  automation_occurrences: AUTOMATION_OCCURRENCE_ACTION_IDS,
  automation_events: [
    'automation.event.sources.list',
    'automation.event.admit',
    'automation.event.source.status.report',
  ],
  automation_conversation: [
    'automation.conversation.targets.list',
    'automation.conversation.target.verify',
    'automation.conversation.admit',
  ],
  automation_schedule: [AUTOMATION_PREFERRED_SLOT_ACTION_ID_V1],
  scm_git: [
    'scm.file.read',
    'scm.backend.describe',
    'scm.status.snapshot',
    'scm.worktrees.enrichment',
    'scm.diff.file',
    'scm.blame.get',
    'scm.diff.commit',
    'scm.change.include',
    'scm.change.exclude',
    'scm.change.discard',
    'scm.suggestion.apply',
    'scm.commit.create',
    'scm.commit.backout',
    'scm.commit.undoLast',
    'scm.log.list',
    'scm.history.entries',
    'scm.branch.list',
    'scm.branch.create',
    'scm.branch.checkout',
    'scm.branch.merge',
    'scm.branch.rebase',
    'scm.branch.operation.continue',
    'scm.branch.operation.skip',
    'scm.branch.operation.abort',
    'scm.conflict.acceptSide',
    'scm.conflict.markResolved',
    SCM_WORKTREE_CREATE_ACTION_ID_V1,
    SCM_WORKTREE_REMOVE_ACTION_ID_V1,
    'scm.worktree.prune',
    'scm.remote.add',
    'scm.remote.setUrl',
    'scm.remote.remove',
    'scm.remote.fetch',
    'scm.remote.pull',
    SCM_REMOTE_PUSH_ACTION_ID_V1,
    'scm.remote.publish',
    'scm.stash.list',
    'scm.stash.show',
    'scm.stash.create',
    'scm.stash.apply',
    'scm.stash.pop',
    'scm.stash.drop',
  ],
  scm_pull_request: [
    'scm.pullRequest.list',
    'scm.pullRequest.get',
    SCM_PULL_REQUEST_OPEN_OR_REUSE_ACTION_ID_V1,
    'scm.pullRequest.openCompose',
    'scm.pullRequest.checkout',
    'scm.pullRequest.prepareWorktree',
    'scm.reviewWorkspace.materializePrepared',
    'scm.pullRequest.runStacked',
  ],
  scm_repository: [
    'scm.repository.discover',
    'scm.repository.clone',
    'scm.repository.init',
    'scm.repository.removeIndexLock',
    'scm.hostingRepository.describePublishTargets',
    'scm.hostingRepository.resolveAddress',
    'scm.hostingRepository.get',
    'scm.hostingRepository.publish',
  ],
  scm_diff_summary: [
    'scm.diffSummary.result.list',
    'scm.diffSummary.result.clear',
    'scm.diffSummary.capture',
    'scm.diffSummary.generate',
    'scm.diffSummary.draftPullRequest',
    'scm.diffSummary.result.read',
    'scm.diffSummary.result.edit',
    'scm.diffSummary.result.undo',
    'scm.diffSummary.result.delete',
    'scm.diffSummary.refine',
    'scm.diffSummary.addOutputs',
    'scm.diffSummary.discuss',
    'scm.diffSummary.commitPlan.accept',
    'scm.diffSummary.commitPlan.stop',
    'scm.diffSummary.commitPlan.includeHookChanges',
    'scm.diffSummary.commitPlan.cancel',
    'scm.diffSummary.commitPlan.recover',
    'scm.commit.resolveOutcome',
    'scm.diffSummary.reviewed.mark',
    'scm.diffSummary.reviewed.unmark',
  ],
  /**
   * Home governance and Teams are carried to one exact Home by the same
   * transport family. The ids stay in their domain owners so neither family
   * becomes the other's registry.
   */
  home_governance: HOME_GOVERNANCE_ACTION_IDS_V1,
  community_index: [...Object.values(COMMUNITY_INDEX_ACTION_IDS_V1), STORE_ADOPT_ACTION_ID_V1],
  home_identity: HOME_IDENTITY_ACTION_IDS_V1,
  teams: TEAM_ACTION_IDS_V1,
  saved_secret_sharing: SHARED_SAVED_SECRET_ACTION_IDS_V1,
  hosted_data_views: HOSTED_DATA_VIEW_ACTION_IDS_V1,
} as const);

/**
 * Starting or controlling a Run first asks its computer what it supports. Reading one, answering its permission
 * request and its intent's own actions don't.
 */
export function isExecutionRunPreflightActionIdV1(actionId: string): boolean {
  return (ACTION_ID_FAMILIES_V1.execution_run_control as readonly string[]).includes(actionId)
    && !isExecutionRunObservationActionIdV1(actionId)
    && actionId !== EXECUTION_RUN_PERMISSION_RESPOND_ACTION_ID_V1 && actionId !== 'execution.run.action';
}

type ActionFamilyId = (typeof ACTION_ID_FAMILIES_V1)[keyof typeof ACTION_ID_FAMILIES_V1][number];

const FILE_CONTENT_ACTION_IDS: ReadonlySet<string> = new Set([
  ...ACTION_ID_FAMILIES_V1.filesystem,
  ...ACTION_ID_FAMILIES_V1.workspace_file_search,
  ...ACTION_ID_FAMILIES_V1.code_intelligence,
]);

export function actionFamilyReturnsFileContentV1(id: string): boolean {
  return FILE_CONTENT_ACTION_IDS.has(id);
}

const SCM_ACTION_IDS: ReadonlySet<string> = new Set([
  ...ACTION_ID_FAMILIES_V1.scm_git,
  ...ACTION_ID_FAMILIES_V1.scm_pull_request,
  ...ACTION_ID_FAMILIES_V1.scm_repository,
  ...ACTION_ID_FAMILIES_V1.scm_diff_summary,
]);

/** Source control Actions; each one's Machine method carries the Action's own id. */
export function isScmActionIdV1(id: string): boolean {
  return SCM_ACTION_IDS.has(id);
}

const SCM_PERSON_NAMING_ACTION_IDS: ReadonlySet<string> = new Set<ActionFamilyId>([
  'scm.commit.create', 'scm.commit.backout', 'scm.branch.merge', 'scm.branch.rebase', 'scm.branch.operation.continue',
  'scm.branch.operation.skip', 'scm.stash.create', 'scm.diffSummary.commitPlan.accept', 'scm.diffSummary.commitPlan.includeHookChanges',
]);

/** Source control Actions that leave a commit or stash behind, which Git signs with a person's name. */
export function writesScmPersonNameV1(id: string, input: unknown): boolean {
  return SCM_PERSON_NAMING_ACTION_IDS.has(id) || (id === 'scm.branch.checkout'
    && typeof input === 'object' && input !== null && Reflect.get(input, 'strategy') === 'stash_on_current_branch');
}

/** Those whose input carries that name; accepting a commit plan doesn't. */
export function takesScmPersonNameV1(id: string, input: unknown): boolean {
  return writesScmPersonNameV1(id, input) && !(ACTION_ID_FAMILIES_V1.scm_diff_summary as readonly string[]).includes(id);
}

export const ACTION_IDS: readonly ActionFamilyId[] = Object.freeze(Object.values(ACTION_ID_FAMILIES_V1).flat());

/** Only these Machine roots prepare their existing deployment Environment access. */
const MACHINE_DEPLOYMENT_ENVIRONMENT_ACCESS_ACTION_IDS_V1: readonly string[] = [
  'machines.services.list', 'machines.services.detail', 'machines.services.logs.read', 'machines.services.control',
  'machines.services.exec', 'machines.reboot', 'machines.processes.list', 'machines.processes.get', 'machines.processes.check',
] as const satisfies readonly ActionFamilyId[];

export function isMachineDeploymentEnvironmentAccessActionIdV1(value: string): boolean {
  return MACHINE_DEPLOYMENT_ENVIRONMENT_ACCESS_ACTION_IDS_V1.includes(value);
}

/** Roots that prepare Session facts without declaring a selector operand. */
const SESSION_PREPARATION_ROOT_ACTION_IDS_V1: readonly string[] = [
  'session.targets.resolve', 'action.invoke', EXECUTION_RUN_START_ACTION_ID_V1, 'execution.run.ensure',
] as const satisfies readonly ActionFamilyId[];

export function isSessionPreparationRootActionIdV1(value: string): boolean {
  return SESSION_PREPARATION_ROOT_ACTION_IDS_V1.includes(value);
}

export const RUNTIME_ACTION_IDS_V1 = [
  ...ACTION_ID_FAMILIES_V1.computer,
  ...ACTION_ID_FAMILIES_V1.browser_control,
  ...ACTION_ID_FAMILIES_V1.browser_diagnostics,
  ...ACTION_ID_FAMILIES_V1.browser_context,
  ...ACTION_ID_FAMILIES_V1.browser_automation,
  ...ACTION_ID_FAMILIES_V1.browser_recording,
  ...ACTION_ID_FAMILIES_V1.local_services_inventory,
  ...ACTION_ID_FAMILIES_V1.local_services_launcher,
  ...ACTION_ID_FAMILIES_V1.local_services_preview,
  ...ACTION_ID_FAMILIES_V1.local_services_public_preview,
  ...ACTION_ID_FAMILIES_V1.local_services_actions,
  ...ACTION_ID_FAMILIES_V1.peer_mediation_observability,
  ...ACTION_ID_FAMILIES_V1.devices_simulator,
] as const;

export type ActionId = typeof ACTION_IDS[number];
export const ActionIdSchema: z.ZodMiniEnum<{ [Id in ActionId]: Id }> = lazyZodSchema(() => {
  const schema = z.enum(ACTION_IDS);
  // Declarations carry an id-shaped reference, not a snapshot of host membership.
  // Keep the enum parser as the admission authority for executable host ids.
  const projection = z.string().check(z.regex(/^[a-z][A-Za-z0-9_]*(?:\.[A-Za-z0-9_]+)*$/u));
  schema._zod.processJSONSchema = (context, _json, params) => {
    z.core.process(projection, context, params);
    context.seen.get(schema)!.ref = projection;
  };
  return schema;
});
export type ActionIdFamilyV1 = keyof typeof ACTION_ID_FAMILIES_V1;
export const ActionIdFamilyV1Schema = lazyZodSchema(() => z.enum(
  Object.keys(ACTION_ID_FAMILIES_V1) as [ActionIdFamilyV1, ...ActionIdFamilyV1[]],
));

export const RuntimeActionIdV1Schema = lazyZodSchema(() => z.enum(RUNTIME_ACTION_IDS_V1));
export type RuntimeActionIdV1 = z.infer<typeof RuntimeActionIdV1Schema>;

const RUNTIME_ACTION_ID_V1_SET: ReadonlySet<string> = new Set(RUNTIME_ACTION_IDS_V1);

export function isActionSpecReadActionIdV1(value: string): boolean {
  return value === ACTION_SPEC_SEARCH_ACTION_ID_V1 || value === ACTION_SPEC_GET_ACTION_ID_V1;
}

/** Run starts that carry a Crew row through admission and approval. */
export function isCrewRowRunActionV1(actionId: string): actionId is 'execution.run.start' | typeof SUBAGENTS_DELEGATE_START_ACTION_ID_V1 {
  return actionId === 'execution.run.start' || actionId === SUBAGENTS_DELEGATE_START_ACTION_ID_V1;
}

/** Starts named after what they are for: each opens its Runs through a nested `execution.run.start`. */
export function isIntentRunStartActionIdV1(value: string): boolean {
  return value === SUBAGENTS_DELEGATE_START_ACTION_ID_V1 || value === 'subagents.plan.start' || value === 'voice_agent.start';
}

/** Run creation/recovery Actions that perform passive protocol preflight. */
export function isExecutionRunStartActionIdV1(value: string): boolean {
  return value === EXECUTION_RUN_START_ACTION_ID_V1 || value === 'execution.run.ensure' || value === EXECUTION_RUN_ENSURE_OR_START_ACTION_ID_V1;
}

/** Native sign-in lifecycle roots retain only their declared terminal phases. */
export function readMachineAgentSignInOperationV1(value: string): 'start' | 'cancel' | 'restart' | null {
  const [start, , cancel, restart] = ACTION_ID_FAMILIES_V1.machine_agent_sign_in;
  return value === start ? 'start' : value === cancel ? 'cancel' : value === restart ? 'restart' : null;
}

export function isRuntimeActionIdV1(value: string): value is RuntimeActionIdV1 {
  return RUNTIME_ACTION_ID_V1_SET.has(value);
}

const LEGACY_ACTION_ID_ALIASES: Readonly<Record<string, ActionId>> = Object.freeze({
  'plan.start': 'subagents.plan.start',
  'delegate.start': 'subagents.delegate.start',
});

export function normalizeLegacyActionId(value: string): string {
  return LEGACY_ACTION_ID_ALIASES[value] ?? value;
}

export type SessionAccessActionId = typeof ACTION_ID_FAMILIES_V1.session_access[number];
export function isSessionAccessActionId(value: string): value is SessionAccessActionId {
  return (ACTION_ID_FAMILIES_V1.session_access as readonly string[]).includes(value);
}

export function isSessionListActionId(value: unknown): value is 'session.list' {
  return value === SESSION_LIST_ACTION_ID_V1;
}

/** Session-surface read roots that may read non-transcript Session metadata/widget routes. */
export function isSessionSurfaceReadRootActionIdV1(
  value: unknown,
): value is 'session.list' | typeof WIDGET_CATALOG_LIST_ACTION_ID_V1 | typeof WIDGET_ITEM_LIST_ACTION_ID_V1 {
  return isSessionListActionId(value)
    || value === WIDGET_CATALOG_LIST_ACTION_ID_V1
    || value === WIDGET_ITEM_LIST_ACTION_ID_V1;
}

/** The closed Action family sharing relationship creation and destination approval. */
export function isWorkspaceSyncRelationshipWriteActionId(value: unknown): value is 'workspace.sync.relationship.create' | 'workspace.sync.relationship.replace' {
  return value === 'workspace.sync.relationship.create' || value === 'workspace.sync.relationship.replace';
}

/** A person's look at one file of their Sync links; it reads both computers and changes neither. */
export const WORKSPACE_SYNC_CONFLICT_INSPECT_ACTION_ID_V1 = 'workspace.sync.conflict.inspect';
export function isWorkspaceSyncConflictInspectActionIdV1(value: unknown): value is typeof WORKSPACE_SYNC_CONFLICT_INSPECT_ACTION_ID_V1 {
  return value === WORKSPACE_SYNC_CONFLICT_INSPECT_ACTION_ID_V1;
}

/** A person's choice which version of one file of their Sync links stays. */
export const WORKSPACE_SYNC_CONFLICT_RESOLVE_ACTION_ID_V1 = 'workspace.sync.conflict.resolve';
export function isWorkspaceSyncConflictResolveActionIdV1(value: unknown): value is typeof WORKSPACE_SYNC_CONFLICT_RESOLVE_ACTION_ID_V1 {
  return value === WORKSPACE_SYNC_CONFLICT_RESOLVE_ACTION_ID_V1;
}

/**
 * An Ask made at a terminal, by a tool or in the App that stays with the person's Account: the App that approves it sends
 * a new request to the computer the input names. The computer that asked does not have to be on.
 */
export function isOriginalAccountAskActionIdV1(actionId: string): boolean {
  return isLocalServiceStopActionIdV1(actionId) || isWorkspaceSyncRelationshipControlActionId(actionId)
    || isWorkspaceSyncConflictResolveActionIdV1(actionId);
}

/** Seed proof shape only. The Home and SOURCE still verify the admitted operands. */
export function readWorkspaceSyncSeedProofKindV1(actionId: string | undefined): 'writer_target' | 'project_source' | undefined {
  // A settled conflict also needs the chosen version; its request, or its approval, admits that copy at the target.
  if (actionId === SESSION_HANDOFF_ACTION_ID_V1 || isWorkspaceSyncRelationshipWriteActionId(actionId)
    || isWorkspaceSyncConflictResolveActionIdV1(actionId) || actionId === APPROVAL_REQUEST_DECIDE_ACTION_ID_V1) return 'writer_target';
  if (isProjectWorkspaceSyncOpenActionV1(actionId)) return 'project_source';
  return undefined;
}

/**
 * Actions whose carried interactive review binds a proof to the invocation's request id (a Session draft's
 * sandbox acquire, a Sync destination proof's operationId, or Return's staging directory). Confirm
 * replays the reviewed request so the proof the person saw is the one that runs.
 */
export function keepsReviewedRequestOnConfirmV1(actionId: string): boolean {
  return isSessionSpawnNewActionIdV1(actionId)
    || isWorkspaceSyncRelationshipWriteActionId(actionId)
    || actionId === SESSION_WORKSPACE_RETURN_PREPARE_ACTION_ID_V1;
}

/** Inspection and retirement use the retained source even after provider removal. */
export const COMPUTER_RECOVERY_ACTION_IDS_V1 = [
  'computer.target.get', 'computer.control.status', 'computer.control.interrupt',
  'computer.control.handBack', 'computer.target.close',
] as const;
export function isComputerRecoveryActionIdV1(actionId: string): actionId is typeof COMPUTER_RECOVERY_ACTION_IDS_V1[number] {
  return (COMPUTER_RECOVERY_ACTION_IDS_V1 as readonly string[]).includes(actionId);
}

/** Effects that can use the exact Machine-person source shared with a Global Voice attempt. */
export const COMPUTER_CAPTURE_ACTION_ID = 'computer.capture';
export const COMPUTER_QUERY_ACTION_ID = 'computer.query';
export const COMPUTER_INPUT_ACTION_ID = 'computer.input';
const COMPUTER_VOICE_SHARE_ACTION_IDS = [
  COMPUTER_CAPTURE_ACTION_ID, COMPUTER_QUERY_ACTION_ID, COMPUTER_INPUT_ACTION_ID,
  COMPUTER_RECORDING_ACTION_IDS_V1.start, COMPUTER_RECORDING_ACTION_IDS_V1.stop,
] as const;
export type ComputerVoiceShareActionId = typeof COMPUTER_VOICE_SHARE_ACTION_IDS[number];
export function isComputerVoiceShareActionId(actionId: string): actionId is ComputerVoiceShareActionId {
  return (COMPUTER_VOICE_SHARE_ACTION_IDS as readonly string[]).includes(actionId);
}
