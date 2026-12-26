import type { RequesterAccountContentDemand } from '../auth/accountApiTokenCredentialV1.js';
import { PROJECT_STARTER_ACTION_SPECS_V1 } from './specs/projectStarters.js';
import { parseQualifiedPluginActionId } from '../plugins/actions/qualifiedActionId.js';
import { DEPLOYMENT_TELEMETRY_ENVIRONMENTS_OPTIONS_SOURCE_ID_V1, SESSION_ID_INPUT_OPTIONS_SOURCE_ID } from '../inputs/inputTypes.js';
import { lazyActionSpecArray, lazyActionSpecRecord, memoizeActionSpecValue, registerLoadedActionSpecsModule, type ActionSpecArrayConcat } from './lazyActionSpecValue.js';
import { ACTION_SPEC_DEFAULT_DIRECT_TOOL_IDS, ACTION_SPEC_FAMILY_IDS, ACTION_SPEC_FAMILY_READERS, ACTION_SPEC_MCP_TOOL_BINDINGS, ACTION_SPEC_OPTIONS_SOURCE_IDS, ACTION_SPEC_UI_PLACEMENT_IDS } from './actionSpecFamilies.generated.js';
import type { ExternalActionRequestEnvelope, ExternalActionTargetV1 } from './externalActionApi.js';


import { lazyZodSchema } from '../lazyZodSchema.js';
import type { ClientRoutedActionId } from './clientRoutedActionIds.generated.js';
import { resolveMachineRpcGovernance } from '../machines/peer/mediation/rpc/governanceV1.js';
import { CODE_INTELLIGENCE_ACTION_SPECS } from './codeIntelligenceActionFamily.js';
import { PLUGIN_EXECUTION_ORIGIN_ACTION_SPECS } from './specs/pluginExecutionOrigin.js';
import { NPM_REGISTRY_PROFILE_ACTION_SPECS_V1 } from './specs/npmRegistryProfiles.js';
import { PLUGIN_ACCOUNT_ADMINISTRATION_ACTION_SPECS } from './specs/pluginAccountAdministration.js';
import type { PLUGIN_AVAILABILITY_INTENT_READ_ACTION_ID } from './pluginAccountAdministrationActionIds.js';
import type { PluginAvailabilityIntentReadActionInputV1Schema,
  PluginAvailabilityIntentReadActionOutputV1Schema } from '../plugins/availability/actions.js';
import { PLUGIN_COLLECTION_SHARING_ACTION_SPECS_V1 } from './specs/pluginCollectionSharing.js';
import { PluginCollectionSharingActionInputSchemasV1, PluginCollectionSharingActionOutputSchemasV1 } from '../plugins/data/collectionSharingActionsV1.js';
import type { PluginCollectionSharingActionIdV1 } from '../plugins/data/collectionSharingActionIdsV1.js';
import { PluginAccountAdministrationActionInputSchemas, PluginAccountAdministrationActionOutputSchemas,
  type PluginAccountAdministrationActionId } from './pluginAccountAdministrationActionFamily.js';
import { NpmRegistryProfileActionInputSchemasV1, NpmRegistryProfileActionOutputSchemasV1,
  type NpmRegistryProfileActionIdV1 } from './npmRegistryProfileActionFamily.js';
import { PluginExecutionOriginActionInputSchemas, PluginExecutionOriginActionOutputSchemas,
  type PluginExecutionOriginActionId } from './pluginExecutionOriginActionFamily.js';
export { ActionPromptingSchema, type ActionPrompting } from './metadata.js';
export { hasDeclaredActionDaemonIngress } from './originalExecution.js';
export { isAgentStartActionV1 } from './agentStartActions.js';
export { SessionOpenDestinationSchema, type SessionOpenDestination } from './sessionOpenDestination.js';
import { MEMORY_DOCUMENT_ACTION_SPECS_V1 } from './specs/memoryDocuments.js';
import { BOT_TEMPLATE_ACTION_SPECS_V1 } from './specs/botTemplates.js';
import { BotTemplateActionInputSchemasV1, BotTemplateActionOutputSchemasV1, type BotTemplateActionIdV1 } from '../bots/templates/botTemplateActionSchemasV1.js';
import { DOC_COLLABORATION_ACTION_SPECS_V1 } from './specs/docCollaboration.js';
import { WORKFLOW_EVENT_CATALOG_ACTION_SPECS_V1 } from './specs/workflowEvents.js';
import { ORGANIZATION_POLICY_ACTION_SPECS } from './specs/organizationPolicy.js';
import { PROFILE_ACTION_SPECS_V1 } from './specs/profiles.js';
import { MCP_SERVER_ACTION_SPECS_V1 } from './specs/mcpServers.js';
import { MCP_APP_ACTION_SPECS_V1 } from './specs/mcpApps.js';
import { REGISTRY_ACTION_SPECS_V1 } from './specs/registries.js';
import { DEPLOYMENT_ACTION_SPECS_V1 } from './specs/deployments.js';
import { DEPLOYMENT_SUGGESTION_ACTION_SPECS_V1 } from './specs/deploySuggestions.js';
import { PROJECT_READINESS_ACTION_SPECS_V1 } from './specs/projectReadiness.js';
export { readRegistryAgentCliLocatorV1 } from './specs/registries.js';
import { PERSONAL_SAVED_SECRET_ACTION_SPECS_V1 } from './specs/personalSavedSecrets.js';
import { SECRET_REQUEST_ACTION_SPECS_V1 } from './specs/secretRequests.js';
export { SecretRequestPublicInputV1Schema as SecretRequestPublicInputV1Schema } from './specs/secretRequests.js';
import { CAPABILITY_RULES_ACTION_SPECS_V1 } from './specs/capabilityRules.js';
import { SESSION_CAPABILITIES_ACTION_SPECS_V1 } from './specs/sessionCapabilities.js';
import { SESSION_ACCESS_DISCOVERY_ACTION_SPECS_V1 } from './specs/session/accessDiscovery.js';
import { FRIENDS_ACTION_SPECS } from './specs/friends.js';
import { SKILL_ACTION_SPECS_V1 } from './specs/skills.js';
import { MCP_SERVER_ACTION_INPUT_SCHEMAS_V1, MCP_SERVER_ACTION_OUTPUT_SCHEMAS_V1, type McpServerActionIdV1 } from '../mcp/servers/actionSchemasV1.js';
import { PROVIDER_ACTION_SPECS_V1 } from './specs/providers.js';
import { PROVIDER_ACTION_INPUT_SCHEMAS_V1, PROVIDER_ACTION_OUTPUT_SCHEMAS_V1, type ProviderActionIdV1 } from '../providers/providerActionsV1.js';
import { REMOTE_HOST_ACTION_SPECS_V1 } from './specs/remoteHosts.js';
import { HOME_RUNTIME_ACTION_SPECS_V1 } from './specs/homeRuntime.js';
import { ACCOUNT_LIFECYCLE_ACTION_SPECS } from './specs/accountLifecycle.js';
import { HOME_RUNTIME_ACTION_INPUT_SCHEMAS_V1, HOME_RUNTIME_ACTION_OUTPUT_SCHEMAS_V1, type HomeRuntimeActionIdV1 } from '../home/runtime/actionsV1.js';
import { REMOTE_HOST_ACTION_INPUT_SCHEMAS_V1, REMOTE_HOST_ACTION_OUTPUT_SCHEMAS_V1, type RemoteHostActionIdV1 } from '../remoteHosts/remoteHostActionsV1.js';
import { ARTIFACT_FOLDER_ACTION_SPECS_V1 } from './specs/artifactFolders.js';
import { ARTIFACT_FOLDER_ACTION_INPUT_SCHEMAS_V1, ARTIFACT_FOLDER_ACTION_OUTPUT_SCHEMAS_V1 } from '../prompts/library/promptFolderActionSchemasV1.js';
import { ARTIFACT_SHARED_FOLDER_ACTION_INPUT_SCHEMAS_V1, ARTIFACT_SHARED_FOLDER_ACTION_OUTPUT_SCHEMAS_V1 } from '../artifacts/artifactSharedFolderV1.js';
import type { ArtifactFolderActionIdV1, SharedArtifactFolderActionIdV1 } from '../prompts/library/artifactFolderActionIdsV1.js';
import { PROFILE_ACTION_INPUT_SCHEMAS_V1, PROFILE_ACTION_OUTPUT_SCHEMAS_V1, type ProfileActionIdV1 } from '../profiles/profileActionsV1.js';
import { MANAGED_MACHINE_ACTION_SPECS } from './specs/managedMachines.js';
import { ManagedMachineActionInputSchemasV1, ManagedMachineActionResultSchemasV1, type ManagedMachineActionIdV1 } from '../machines/managed/actionsV1.js';
import { VOICE_CONVERSATION_ACTION_SPECS, VoiceConversationActionInputSchemas, VoiceConversationActionOutputSchemas, type VoiceConversationActionId } from './voiceConversationActionFamily.js';
import { z } from '../zodRuntimePolicy.js';
import { AccountHistoricalEncryptionKeyForgetInputV1Schema, AccountHistoricalEncryptionKeyForgetResultV1Schema,
  AccountEncryptionAutomationTemplatesRecoverInputV1Schema, AccountEncryptionAutomationTemplatesRecoverResultV1Schema } from '../auth/accountSecurity.js';
import type { AutomationV3HostedEscrowSettingSchema } from '../automations/automationApiV3.js';
import type { WorkBoardActionIdV1 } from '../boards/actionIdsV1.js';
import { WorkBoardActionInputSchemasV1, WorkBoardActionOutputSchemasV1 } from '../boards/actionsV1.js';
export type WorkspaceFilesReplaceActionOutput = z.infer<typeof WorkspaceFilesReplaceActionOutputSchema>;
import { SCM_GIT_ACTION_SPECS } from './scmGitActionSpecs.js';
import { WORKSPACE_ACTION_SPECS, WORKSPACE_ACTION_INPUT_SCHEMAS, WORKSPACE_ACTION_OUTPUT_SCHEMAS, type WorkspaceActionId } from './workspaceActionFamily.js';
import { PROJECT_DEFINITION_ACTION_SPECS, PROJECT_DEFINITION_ACTION_INPUT_SCHEMAS, PROJECT_DEFINITION_ACTION_OUTPUT_SCHEMAS, type ProjectDefinitionActionId } from './projectDefinitionActionFamily.js';
import { PROJECT_ACTION_SPECS_V1, PROJECT_ACTION_INPUT_SCHEMAS_V1, PROJECT_ACTION_OUTPUT_SCHEMAS_V1, type ProjectActionIdV1 } from './projectActionFamily.js';
import { SESSION_TERMINAL_ACTION_SPECS, SESSION_TERMINAL_ACTION_INPUT_SCHEMAS, SESSION_TERMINAL_ACTION_OUTPUT_SCHEMAS, type SessionTerminalActionId } from './sessionTerminalActionFamily.js';
import { SESSION_AGENT_TRANSITION_ACTION_SPECS, SESSION_AGENT_TRANSITION_ACTION_INPUT_SCHEMAS,
  SESSION_AGENT_TRANSITION_ACTION_OUTPUT_SCHEMAS, type SessionAgentTransitionActionId } from './sessionAgentTransitionActionFamily.js';
import { COMMAND_PALETTE_ACTION_SPECS } from './commandPaletteActionSpecs.js';
import { FIND_ACTION_SPECS } from './findActionSpecs.js';
import { PROMPT_PICKER_ACTION_SPECS } from './promptPickerActionSpecs.js';
import { SESSION_MESSAGE_PIN_ACTION_SPECS } from './sessionMessagePinActionSpecs.js';
import { PROMPT_INVOCATION_CREATE_ACTION_SPECS } from './promptInvocationCreateActionSpecs.js';
import { SESSION_PENDING_NEXT_ACTION_SPECS } from './specs/session/pendingNext.js';
import { SESSION_PENDING_EDIT_ACTION_SPECS, SessionPendingEditInputV1Schema, SessionPendingEditResultV1Schema,
  SessionPendingRetryInputV1Schema, SessionPendingRetryResultV1Schema } from './specs/session/pendingEdit.js';
export { SessionPendingEditInputV1Schema, SessionPendingEditResultV1Schema } from './specs/session/pendingEdit.js';
export type { SessionPendingEditInputV1, SessionPendingEditResultV1 } from './specs/session/pendingEdit.js';
export type { SessionPendingNextOutput } from './specs/session/pendingNext.js';
import { PROJECT_WORKER_ACTION_SPECS, ProjectWorkerActionInputSchemasV1, ProjectWorkerActionOutputSchemasV1,
  type ProjectWorkerActionIdV1 } from './specs/projectWorkers.js';
import { ACTION_OPERATION_ACTION_SPECS, ActionOperationActionInputSchemasV1, ActionOperationActionOutputSchemasV1,
  ActionOperationListActionInputV1Schema, ActionOperationListPluginInputV1Schema,
  type ActionOperationActionIdV1 } from './specs/actionOperations.js';
import { SESSION_ORGANIZATION_MOVE_ACTION_SPECS } from './sessionOrganizationMoveAction.js';
import { LIST_REORDER_ACTION_SPECS } from './listReorderAction.js';
import { TODO_SESSION_LINK_ACTION_SPECS } from './todoSessionLinkAction.js';
import { INTERNAL_TASK_ACTION_SPECS } from './internalTaskActions.js';
import { WORKFLOW_AUTHORING_ACTION_SPECS } from './workflowAuthoringAction.js';
import { WORKFLOW_DIAGNOSTIC_ACTION_SPECS } from './workflowDiagnosticActionSpecs.js';
import { COMPOSER_INGRESS_ACTION_SPECS } from './composerIngressAction.js';
import { MEDIA_ANNOTATION_ACTION_SPECS } from './mediaAnnotationAction.js';
import { SettingsDeclarationActionInputSchemasV1, SettingsDeclarationActionOutputSchemasV1, type SettingsDeclarationActionIdV1 } from './settingsDeclarationActionFamily.js';
import { ActionPolicyInputSchemas, ActionPolicyOutputSchemas, type ActionPolicyActionId } from './actionPolicyActionFamily.js';
import { APP_SHELL_ACTION_SPECS } from './appShellActionFamily.js';
import { NOTIFICATION_CONFIGURATION_ACTION_SPECS, NotificationConfigurationActionInputSchemas, NotificationConfigurationActionOutputSchemas, type NotificationConfigurationActionId } from './notificationConfigurationActionFamily.js';
import { APP_UPDATE_ACTION_SPECS, AppUpdateActionInputSchemas, AppUpdateActionOutputSchemas, type AppUpdateActionId } from './appUpdateActionFamily.js';
import { UPDATES_ACTION_SPECS, UpdatesActionInputSchemas, UpdatesActionOutputSchemas, type UpdatesActionId } from './updatesActionFamily.js';
import { THEME_ACTION_SPECS, ThemeActionInputSchemas, ThemeActionOutputSchemas, type ThemeActionId } from './themeActionFamily.js';
import { CLIPBOARD_ACTION_SPECS } from './clipboardActionFamily.js';
import { DESKTOP_WINDOWS_ACTION_SPECS } from './desktopWindowsAction.js';
import { DESKTOP_SHELL_ACTION_SPECS } from './specs/desktopShell.js';
export { DesktopDisplaysListResultSchema } from './specs/desktopShell.js';
export type { DesktopDisplaysList } from './specs/desktopShell.js';
export { DesktopWindowTargetSchema, DesktopWindowsOpenInputSchema, DesktopWindowsOpenResultSchema } from './desktopWindowsAction.js';
export type { DesktopWindowTarget, DesktopWindowsOpenInput, DesktopWindowsOpenResult } from './desktopWindowsAction.js';
import { SCREEN_CAPTURE_DELIVERY_ACTION_SPECS, SCREEN_CAPTURE_NATIVE_ACTION_SPECS } from './specs/screenCapture.js';
export { ScreenCaptureOpenInputSchema, ScreenCaptureOpenResultSchema, ScreenCaptureDeliveryInputSchema, ScreenCaptureDiscardInputSchema, ScreenCaptureCopyInputSchema } from './specs/screenCapture.js';
export { ScreenCaptureStartInputSchema, ScreenCapturePermissionRequestInputSchema, ScreenCaptureWindowTextInputSchema,
  ScreenCaptureRecordingInputSchema, ScreenCaptureRecordingEditInputSchema,
  ScreenCaptureRecordingReadInputSchema } from './specs/screenCapture.js';
import { EXTERNAL_LINK_ACTION_SPECS } from './externalLinkActionFamily.js';
import { FILE_SAVE_ACTION_SPECS } from './fileSaveActionFamily.js';
export { FileSaveInputSchema, FileSaveResultSchema } from './fileSaveActionFamily.js';
export type { FileSaveInput } from './fileSaveActionFamily.js';
import { WORKFLOW_EFFECT_ACTION_SPECS_V1, WorkflowEffectActionInputSchemasV1, WorkflowEffectActionOutputSchemasV1, type WorkflowEffectActionIdV1 } from '../workflows/stepActionsV1.js';
import type { RoleActionIdV1 } from '../prompts/roles/roleActionIdsV1.js';
import { RoleActionTargetInputSchemasV1, RoleActionOutputSchemasV1 } from '../prompts/roles/roleActionsV1.js';
import { ArtifactAccessActionInputSchemasV1, ArtifactAccessActionOutputSchemasV1, type ArtifactAccessActionIdV1 } from '../artifacts/artifactAccessV1.js';
import { ArtifactActionInputSchemasV1, ArtifactActionOutputSchemasV1, type ArtifactActionIdV1 } from '../artifacts/artifactActionsV1.js';
import {
  MachinePoolActionInputSchemasV1,
  MachinePoolActionOutputSchemasV1,
  type MachinePoolActionIdV1
} from '../machines/pools/actionsV1.js';
import { MachinePresetActionInputSchemasV1, MachinePresetActionOutputSchemasV1,
  type MachinePresetActionIdV1
} from '../machines/managed/machinePresetActionsV1.js';
import {
  EphemeralRunnerActionInputSchemasV1,
  EphemeralRunnerActionOutputSchemasV1,
  type EphemeralRunnerActionIdV1
} from '../ephemeralRunner/actionsV1.js';
import {
  WorkflowActionInputSchemasV1,
  WorkflowActionOutputSchemasV1,
  type WorkflowActionIdV1,
} from '../workflows/actionsV1.js';

export { resolveActionSdkMethodName } from './actionSdkMethodNames.js';

import {
  type ActionCliCommandBinding
} from './actionCliProjection.js';
import {
  type ActionExecutionPlacement,
  type ActionRequiredAuthority,
  type ActionSurfaces
} from './metadata.js';

import {
  ACTION_IDS,
  ActionIdSchema,
  PLUGIN_DEV_LOOP_ACTION_IDS_V1,
  EXECUTION_RUN_SEND_ACTION_ID_V1,
  type ActionId,
  type PluginDevLoopActionIdV1,
  type RuntimeActionIdV1,
  isCurrentUiContextActionId,
  isReviewAgentRunActionIdV1,
  isBackgroundRunRequestV1,
  isRuntimeActionIdV1,
  isSessionPreparationRootActionIdV1,
  isWorkflowRunActionIdV1,
  isWorkflowRunSummaryActionIdV1,
} from './actionIds.js';
import {
  HUMAN_SECRET_API_EXCLUSION_ACTION_IDS,
  HUMAN_SECRET_API_EXCLUSION_REASONS,
  INTERNAL_ACTION_IDS,
  INTERNAL_ACTION_REASONS,
  PLUGIN_INVOCABLE_ACTION_IDS,
  PLUGIN_SURFACE_EXCLUSION_ACTION_IDS,
  PLUGIN_SURFACE_EXCLUSION_REASONS,
  PluginInvocableActionIdSchema,
  isPluginSurfaceExcludedActionId,
  isWorkflowStepOnlyActionIdV1,
  type AppInvocationOnlyActionId,
  type HumanSecretApiExcludedActionId,
  type InternalActionId,
  type PluginInvocableActionId,
  type PluginSurfaceExcludedActionId,
} from './pluginActionSurface.js';

export {
  HUMAN_SECRET_API_EXCLUSION_ACTION_IDS,
  HUMAN_SECRET_API_EXCLUSION_REASONS,
  INTERNAL_ACTION_IDS,
  INTERNAL_ACTION_REASONS,
  PLUGIN_INVOCABLE_ACTION_IDS,
  PLUGIN_SURFACE_EXCLUSION_ACTION_IDS,
  PLUGIN_SURFACE_EXCLUSION_REASONS,
  PluginInvocableActionIdSchema,
  isPluginSurfaceExcludedActionId,
  type HumanSecretApiExcludedActionId,
  type InternalActionId,
  type PluginInvocableActionId,
  type PluginSurfaceExcludedActionId,
};
export { isHumanSecretApiExcludedActionId, isInternalActionId } from './pluginActionSurface.js';
import { type ActionUiPlacement } from './actionUiPlacements.js';
import {
  REVIEW_COMMENT_ACTION_IDS_V1,
  ReviewCommentActionInputSchemasV1,
  ReviewCommentActionOutputSchemasV1,
  type ReviewCommentActionIdV1,
} from '../reviews/comments/actions.js';
import {
  PLUGIN_PERMISSION_GRANT_ACTION_IDS_V1,
  PluginPermissionGrantActionInputSchemasV1,
  PluginPermissionGrantActionOutputSchemasV1,
  type PluginPermissionGrantActionIdV1,
} from '../plugins/permissions/actions.js';
import {
  PLUGIN_WEBHOOK_ACTION_IDS_V1,
  PluginWebhookActionInputSchemasV1,
  PluginWebhookActionOutputSchemasV1,
  type PluginWebhookActionIdV1,
} from '../plugins/webhooks/endpointV1.js';
import {
  PluginAccountDataEraseActionInputV1Schema,
  PluginAccountDataEraseActionOutputV1Schema,
} from '../plugins/data/accountEraseV1.js';
import {
  AccountSessionsSignOutEverywhereActionInputV1Schema,
  AccountSessionsSignOutEverywhereActionOutputV1Schema,
} from '../auth/accountSessions.js';
import {
  AccountEmailChangeRequestResponseV1Schema,
  AccountEmailChangeRequestV1Schema,
  AccountPasswordChangeRequestV1Schema,
  AccountIdentityConnectActionInputV1Schema,
  AccountIdentityConnectActionOutputV1Schema,
  AccountPasswordEnrollRequestV1Schema,
  AccountPasswordMutationResponseV1Schema,
  AccountPasswordRemoveRequestV1Schema,
  AccountIdentityDisconnectActionInputV1Schema,
  AccountIdentityDisconnectActionOutputV1Schema,
  AccountSecurityGetRequestV1Schema,
  AccountSecurityGetResponseV1Schema
} from '../auth/accountSecurity.js';
import {
  PLUGIN_SETTINGS_ADMINISTRATION_ACTION_IDS_V1,
  PluginSettingsAdministrationActionInputSchemasV1,
  PluginSettingsAdministrationActionOutputV1Schema,
  type PluginSettingsAdministrationActionIdV1
} from '../plugins/settingsAdministration.js';
import {
  AUTOMATION_CONVERSATION_ACTION_IDS_V1,
  AutomationConversationActionInputSchemasV1,
  AutomationConversationActionOutputSchemasV1,
  type AutomationConversationActionIdV1,
  AUTOMATION_EVENT_ACTION_IDS_V1,
  AutomationEventActionInputSchemasV1,
  AutomationEventActionOutputSchemasV1,
  type AutomationEventActionIdV1,
} from '../automations/automationActionSpecsV1.js';
import {
  RUNTIME_ACTION_INPUT_SCHEMAS,
  RUNTIME_ACTION_OUTPUT_SCHEMAS,
  RUNTIME_ACTION_SPECS,
} from './specs/index.js';
import { HOME_GOVERNANCE_ACTION_SPECS } from './specs/home.js';
import { COMMUNITY_INDEX_ACTION_SPECS_V1 } from './specs/communityIndex.js';
import { ACCOUNT_PROFILE_ACTION_SPECS_V1 } from './specs/accountProfile.js';
import { HOME_IDENTITY_ACTION_SPECS } from './specs/homeIdentity.js';
import { SESSION_ORGANIZATION_RESOURCE_ACTION_SPECS } from './specs/sessionOrganization.js';
import { PLANS_ACTION_SPECS } from './specs/plans.js';
export { isPlanClientActionId } from './specs/plans.js';
import { SCOPE_ACTION_SPECS } from './specs/scope.js';
import { DIAGNOSTICS_ACTION_SPECS } from './specs/diagnostics.js';
import { HOME_HUB_LAYOUT_ACTION_SPECS } from './specs/homeHub.js';
import { PROJECT_SOURCE_ACTION_SPECS_V1 } from './specs/projectSources.js';
import { WIDGET_INSTANCE_ACTION_SPECS_V1, WIDGET_DEFINITION_ACTION_SPECS_V1, WIDGET_SNAPSHOT_ACTION_SPECS_V1, WIDGET_LAYOUT_FRAGMENT_ACTION_SPECS_V1 } from './specs/widgets.js';
import type { WidgetInstanceActionIdV1, WidgetInstanceActionInputSchemasV1, WidgetInstanceActionOutputSchemasV1 } from '../widgets/actionsV1.js';
import type { WidgetDefinitionActionIdV1, WidgetDefinitionActionInputSchemasV1, WidgetDefinitionActionOutputSchemasV1 } from '../widgets/definitionActionsV1.js';
import type { WidgetLayoutFragmentActionIdV1, WidgetLayoutFragmentActionInputSchemasV1, WidgetLayoutFragmentActionOutputSchemasV1 } from '../widgets/fragmentActionsV1.js';
import { MACHINE_CONNECTION_ACTION_SPECS } from './specs/machineConnection.js';
import { LOCAL_DAEMON_SERVICE_ACTION_SPECS } from './specs/localDaemonService.js';
import { MACHINE_TERMINAL_ACTION_SPECS, MACHINE_TERMINAL_ACTION_INPUT_SCHEMAS,
  MACHINE_TERMINAL_ACTION_OUTPUT_SCHEMAS, type MachineTerminalActionId } from './specs/machineTerminal.js';
import { MACHINE_ACCESS_ACTION_SPECS } from './specs/machine/access.js';
import { MACHINE_VITALS_ACTION_SPECS } from './specs/machineVitals.js';
import { MACHINE_PROCESSES_ACTION_SPECS } from './specs/machineProcesses.js';
import { MACHINE_STORAGE_ACTION_SPECS } from './specs/storage.js';
import { MACHINE_RESOURCES_ACTION_SPECS } from './specs/machineResources.js';
import { MACHINE_ROLES_ACTION_SPECS } from './specs/machineRoles.js';
import { MACHINE_ISOLATION_ACTION_SPECS } from './specs/machineIsolation.js';
import { MACHINE_SERVICE_ACTION_SPECS } from './specs/machine/services.js';
import { MACHINE_SERVICE_ADOPTION_ACTION_SPECS } from './specs/machine/serviceAdoption.js';
import { MACHINE_SCHEDULED_ACTION_SPECS } from './specs/machineScheduled.js';
import { MACHINE_REBOOT_ACTION_SPECS } from './specs/machine/reboot.js';
import { MACHINE_AGENT_ISOLATION_ACTION_SPECS } from './specs/machine/agentIsolation.js';
import { MACHINE_ADMIN_ACCESS_ACTION_SPECS } from './specs/machine/adminAccess.js';
import { MACHINE_REACHABILITY_ACTION_SPECS_V1 } from './specs/machineReachability.js';
import { MACHINE_GUARD_ACTION_SPECS } from './specs/machineGuard.js';
import { TEAM_ACTION_SPECS } from './specs/teams.js';
import { SHARED_SAVED_SECRET_ACTION_SPECS } from './specs/sharedSavedSecrets.js';
import { HOSTED_DATA_VIEW_ACTION_SPECS } from './specs/hostedDataViews.js';
import { COPIED_STOCK_MEDIA_ACTION_SPECS_V1 } from './specs/copiedStockMedia.js';
import { UNSPLASH_MEDIA_ACTION_SPECS_V1 } from './specs/unsplashMedia.js';
import { CONNECTED_SERVICE_CONFIGURATION_ACTION_SPECS } from './specs/connectedServices.js';
import { USAGE_SOURCE_ACTION_SPECS } from './specs/usageSources.js';
import { USAGE_SOURCE_ACTION_INPUT_SCHEMAS, USAGE_SOURCE_ACTION_OUTPUT_SCHEMAS, type UsageSourceActionId } from '../usage/usageSources.js';
import { USAGE_ACTION_SPECS } from './specs/usage.js';
import { USAGE_COACH_ACTION_SPECS } from './specs/usageCoach.js';
import {
  TEAM_CREDENTIAL_ACTION_INPUT_SCHEMAS_V1,
  TEAM_CREDENTIAL_ACTION_OUTPUT_SCHEMAS_V1,
  type TeamCredentialActionIdV1,
} from '../teams/credentials/actionsV1.js';
import {
  SHARED_SAVED_SECRET_ACTION_INPUT_SCHEMAS_V1,
  SHARED_SAVED_SECRET_ACTION_OUTPUT_SCHEMAS_V1,
  type SharedSavedSecretActionIdV1,
} from '../account/settings/savedSecretResourceActionsV1.js';
import {
  MANAGED_IDENTITY_PROVIDER_ACTION_SPECS,
  type ManagedIdentityProviderRequiredAuthority,
} from './specs/identityProviders.js';
import {
  MANAGED_IDENTITY_PROVIDER_ACTION_INPUT_SCHEMAS_V1,
  MANAGED_IDENTITY_PROVIDER_ACTION_OUTPUT_SCHEMAS_V1,
  type ManagedIdentityProviderActionIdV1,
} from '../identity/providers.js';
import {
  MANAGED_GITHUB_APP_ACTION_INPUT_SCHEMAS_V1,
  MANAGED_GITHUB_APP_ACTION_OUTPUT_SCHEMAS_V1,
  type ManagedGitHubAppActionIdV1
} from '../identity/githubApps.js';
import { isSourceQualifiedLocalServicePreviewActionInput } from './specs/localServices.js';
import {
  type ActionContextualDefaults
} from './contextualDefaults.js';
import { SUBAGENT_ACTION_SPECS } from './specs/session/subagents.js';
import { SESSION_READ_ACTION_SPECS, SESSION_DISCOVERY_ACTION_SPECS } from './specs/session/reads.js';
export { SessionEventsGetInputSchema, type SessionEventsGetInput, type SessionEventsGetItem, type SessionEventsGetOutput, SessionWaitIdleResultSchema, SessionListActionInputV1Schema } from './specs/session/reads.js';
import { SESSION_INTERACTION_ACTION_SPECS } from './specs/session/interaction.js';
import { SESSION_STATE_ACTION_SPECS } from './specs/session/state.js';
export { SessionTargetsResolveInputV1Schema, SessionModelSetInputSchema } from './specs/session/state.js';
import { DISCUSSION_ACTION_SPECS_V1 } from './specs/discussions.js';
import { ARTIFACT_ACCESS_ACTION_SPECS, ARTIFACT_ACTION_SPECS } from './specs/artifacts.js';
import { SOCIAL_SCHEDULED_POST_ACTION_SPECS_V1 } from './specs/growthSocialPosts.js';
import { SocialScheduledPostActionInputSchemasV1, SocialScheduledPostActionOutputSchemasV1,
  type SocialScheduledPostActionIdV1 } from '../growth/socialScheduledPostActionsV1.js';
import { WORKFLOW_ACTION_SPECS_V1 } from './specs/workflows.js';
import { SESSION_LIFECYCLE_ACTION_SPECS } from './specs/session/lifecycle.js';
import { SESSION_WORKSPACE_RETURN_INPUT_SCHEMAS_V1, SESSION_WORKSPACE_RETURN_OUTPUT_SCHEMAS_V1,
  type SessionWorkspaceReturnActionIdV1 } from './specs/session/projectFilesReturn.js';
export { SESSION_LIFECYCLE_ACTION_SPECS };
export { projectSessionSpawnNewApiRequest } from './specs/session/lifecycle.js';
import type { PRESENT_USER_TEAM_CREDENTIAL_ACTION_ID } from './specs/teams.js';
import type { UnbackedRuntimeActionId } from './surfaces.js';
import { EXECUTION_RUN_ACTION_SPECS } from './specs/executionRuns.js';
import { createReviewCommentActionSpec } from './specs/reviewComments.js';
import { AUTOMATION_PREFERRED_SLOT_ACTION_SPECS, createAutomationEventActionSpec, createAutomationConversationActionSpec } from './specs/automation.js';
import { AUTOMATION_OCCURRENCE_ACTION_SPECS } from './specs/occurrences.js';
import { AutomationOccurrenceInputSchemas, AutomationOccurrenceOutputSchemas, type AutomationOccurrenceActionId } from '../automations/occurrenceActions.js';
import { PLUGIN_SESSION_HOOK_MANAGEMENT_ACTION_SPECS_V1 } from './specs/pluginSessionHooks.js';
import { PluginDevLoopActionInputSchemas, PluginDevLoopActionOutputSchemas, createPluginDevLoopActionSpec } from './specs/pluginDevelopment.js';
export * from './specs/pluginPublication.js';
export { PluginScaffoldActionInputSchema, PluginScaffoldUiModeSchema, type PluginScaffoldUiMode, DEFAULT_PLUGIN_SCAFFOLD_UI_MODE, PluginScaffoldTemplateSchema, type PluginScaffoldTemplate, PluginLogsReadActionInputSchema } from './specs/pluginDevelopment.js';
export { PluginGitPreviewActionInputSchema, PluginGitPreviewActionOutputSchema } from './specs/pluginDevelopment.js';
import { SessionSendMessagePluginInputV1Schema, SESSION_MESSAGE_ACTION_SPECS } from './specs/session/messages.js';
export { SessionSendMessageInputSchema, type SessionMessageSendAuthoredInput } from './specs/session/messages.js';
import { APPROVAL_REQUEST_ACTION_SPECS } from './specs/approvals.js';
import { PERSISTED_TRANSCRIPT_ACTION_SPECS } from './specs/session/persistedTranscript.js';
export { TranscriptOpenedAgentStateV1Schema, type TranscriptOpenedAgentStateV1, TranscriptOpenedSharedMetadataV1Schema, type TranscriptOpenedSharedMetadataV1, TranscriptFollowChangeV1Schema, type TranscriptFollowChangeV1, TranscriptOpenedFollowOutputV1Schema, type TranscriptOpenedFollowOutputV1 } from './specs/session/persistedTranscript.js';
import { EXTERNAL_SESSION_OPERATION_ACTION_SPECS_V1 } from './specs/session/external.js';
import { createPluginWebhookActionSpec, PLUGIN_WEBHOOK_STATUS_ACTION_SPECS } from './specs/pluginWebhooks.js';
import { createPluginSettingsAdministrationActionSpec } from './specs/pluginSettings.js';
import { PLUGIN_PERMISSION_GRANT_PLUGIN_INPUT_SCHEMAS, createPluginPermissionGrantActionSpec } from './specs/pluginPermissions.js';
import { defineActionSpecs } from './specs/definition.js';
import type { ActionSurfaceBindingContext, ActionSurfaceBindingTransform, ActionSpec, ParsedActionSpec, ActionSpecWithoutApproval, PreNormalizedActionSpec, NormalizedActionSpec } from './specs/definition.js';
export { type ApprovalPresentationContext, type ActionSurfaceBindingCaller, type ActionSurfaceBindingContext, type ActionSurfaceBindingTransform, ActionSpecSurfaceBindingsSchema, type ActionSpecSurfaceBindings, ActionPluginCallerPolicySchema, type ActionPluginCallerPolicy, ActionServerTransportSchema, type ActionServerTransport, ActionSpecSchema, type ActionSpec, isPluginActionCallerPolicySatisfied, type ActionSpecWithoutApproval, type PreNormalizedActionSurfaces, type ActionSpecDefinition, type PreNormalizedActionSpec, type ActionSpecProjectionMetadata, defineActionSpecs } from './specs/definition.js';
export { SESSION_TRANSCRIPT_GET_MAX_LIMIT, SessionTranscriptGetExternalShareableInputV1Schema, type SessionTranscriptGetExternalShareableInputV1, SessionTranscriptGetInputSchema, type SessionTranscriptGetInput, type SessionTranscriptGetItem, SessionTranscriptGetExternalShareableResultV1Schema, SessionTranscriptGetResultSchema, type SessionTranscriptGetResult, type SessionTranscriptGetExternalShareableResultV1, type SessionTranscriptGetOutput } from './specs/session/transcript.js';
import { ACCOUNT_SECURITY_ACTION_SPECS } from './specs/account/security.js';
import { WORKSPACE_SYNC_ACTION_SPECS } from './specs/workspaceSync.js';
import { SESSION_ACCESS_ACTION_SPECS } from './specs/session/access.js';
import { MEMORY_ACTION_SPECS } from './specs/memory.js';
import { FILESYSTEM_ACTION_SPECS } from './specs/filesystem.js';
import { EXTERNAL_SESSION_ACTION_SPECS } from './specs/session/external.js';
import { AGENT_CATALOG_ACTION_SPECS, AGENT_INVENTORY_ACTION_SPECS, ACP_BACKEND_ACTION_SPECS } from './specs/agentCatalog.js';
import { PROMPT_DOCUMENT_ACTION_SPECS, PROMPT_INVOCATION_ACTION_SPECS, PROMPT_LIBRARY_ACTION_SPECS } from './specs/prompts.js';
import { REVIEW_ACTION_SPECS } from './specs/reviews.js';
import { readReviewRunRequestV1 } from '../reviews/reviewRoundBindingV1.js';
import { startsSessionRunOnPersonsAccountV1 } from '../execution/runs/runPrimitives.js';
import type { MachineAccessClassV1 } from '../machines/machineAccessV1.js';
import { PROJECT_CONTEXT_ACTION_SPECS } from './specs/projects.js';
import { SESSION_FOLLOW_ACTION_SPECS, SESSION_FOLLOW_RELATION_ACTION_SPECS } from './specs/session/follow.js';
import { WORK_BOARD_ACTION_SPECS_V1, SESSION_BOARD_ACTION_SPECS } from './specs/session/boards.js';
import { SESSION_LIFETIME_CONTROL_ACTION_SPECS, SESSION_RECOVERY_ACTION_SPECS, SESSION_PENDING_ACTION_SPECS } from './specs/session/control.js';
import { ACTION_CATALOG_ACTION_SPECS, ACTION_OPTIONS_ACTION_SPECS, SESSION_TOOLS_ACTION_SPECS_V1 } from './specs/catalog.js';
import { WorkspaceFilesReplaceActionOutputSchema, WORKSPACE_FILE_ACTION_SPECS } from './specs/workspaceFiles.js';
import { UI_CONTEXT_ACTION_SPECS } from './specs/uiContext.js';
export { CurrentUiContextReadInputSchema, type CurrentUiContextReadInput, type CurrentUiContextRevealInput,
  CurrentUiContextCommandInvokeInputSchema, CurrentUiContextCommandInvokeOutputSchema,
  type CurrentUiContextCommandInvokeInput, type CurrentUiContextCommandInvokeOutput } from './specs/uiContext.js';
import { CREW_ACTION_SPECS_V1 } from './specs/crews.js';
import { ROLE_ACTION_SPECS } from './specs/roles.js';
import { ACTION_POLICY_SPECS, SETTINGS_ADMINISTRATION_ACTION_SPECS } from './specs/settings.js';
import { MACHINE_PRESET_ACTION_SPECS, EPHEMERAL_RUNNER_ACTION_SPECS, MACHINE_POOL_ACTION_SPECS } from './specs/managedMachines.js';
import { BUG_REPORT_ACTION_SPECS } from './specs/bugReport.js';
import { MANAGED_GITHUB_APP_ACTION_SPECS } from './specs/identity/githubApps.js';
import { PROFILE_PUBLICATION_ACTION_SPECS } from './specs/profiles.js';
import { CAPTURE_VIEW_ACTION_SPECS } from './specs/plugin/capture.js';
import { WAIT_ACTION_SPECS } from './specs/wait.js';
import { NOTIFICATION_DELIVERY_ACTION_SPECS } from './specs/notifications.js';
import { REPORTS_ACTION_SPECS_V1 } from './specs/reports.js';
import { SESSION_AUTHORING_ACTION_SPECS } from './specs/session/authoring.js';
import { SESSION_SPAWN_ACTION_SPECS } from './specs/session/lifecycle.js';
import { MACHINE_DISCOVERY_ACTION_SPECS } from './specs/machine/discovery.js';
import { SERVER_DISCOVERY_ACTION_SPECS } from './specs/servers.js';
import { REVIEW_ENGINE_DISCOVERY_ACTION_SPECS } from './specs/reviews.js';
import { SESSION_PRESENTATION_ACTION_SPECS } from './specs/session/presentation.js';
import { MODEL_FAVORITE_ACTION_SPECS } from './specs/modelFavorites.js';
import { SESSION_MODEL_UNARM_ACTION_SPECS } from './specs/session/state.js';


















export { WorkspaceFilesReplacePreviewActionInputSchema, WorkspaceFilesReplaceActionInputSchema, type WorkspaceFilesReplacePreviewActionInput, type WorkspaceFilesReplaceActionInput, WorkspaceFilesReplaceActionOutputSchema, WorkspaceFilesSearchActionInputSchema } from './specs/workspaceFiles.js';







export { PromptRegistryInstallInputSchema } from './specs/prompts.js';

export { AgentInventoryProbeInputSchema, projectAgentModelInventoryLimit, type AgentInventoryProbeInput } from './specs/agentCatalog.js';



export { SearchConversationsInputV1Schema, type SearchConversationsInputV1, ConversationSearchSourceFailureV1Schema, type ConversationSearchSourceFailureV1, SearchConversationsResultV1Schema } from './specs/memory.js';




export { DetachedExecutionRunSendInputSchema, ExecutionRunPermissionRespondInputSchema, type ExecutionRunPermissionRespondActionInput } from './specs/executionRuns.js';


export {
  ActionContextualDefaultsSchema,
  type ActionContextualDefaults,
} from './contextualDefaults.js';

export {
  RuntimeActionHostEffectClassSchema,
  resolveRuntimeActionHostEffectClass,
  type RuntimeActionHostEffectClass,
} from './safety.js';

export {
  ActionApprovalFlowSchema,
  ActionApprovalResultSchema,
  ActionApprovalSchema,
  resolveActionApprovalFlow,
  type ActionApproval,
  type ActionApprovalFlow,
  type ActionApprovalResult,
} from './actionApprovalMetadata.js';

export { ActionSafetySchema, type ActionSafety } from './safety.js';
export {
  ActionExecutionPlacementSchema,
  ActionInputHintsSchema,
  ActionRequiredAuthoritySchema,
  ActionSurfaceSchema,
  ActionToolExposureModeSchema,
  ActionToolExposureSchema,
  ActionToolExposureSurfaceSchema,
  type ActionExecutionPlacement,
  type ActionInputHints,
  type ActionRequiredAuthority,
  type ActionSurfaces,
  type ActionToolExposure,
  type ActionToolExposureMode,
  type ActionToolExposureSurface,
} from './metadata.js';
export {
  ActionInputFieldHintSchema,
  ActionInputOptionSchema,
  ActionInputOptionValueSchema,
  ActionInputWidgetSchema,
  readActionInputOptionValue,
  type ActionInputFieldHint,
  type ActionInputOption,
  type ActionInputOptionValue,
  type ActionInputWidget,
} from './actionInputHints.js';

type AssertNever<T extends never> = T;

// Reference family declarations so this aggregate preserves literal ids and
// schemas without serializing every Zod schema into the inline tuple type.
const ACTION_SPECS_WITHOUT_APPROVAL_FAMILIES: readonly (
  | (typeof PLUGIN_EXECUTION_ORIGIN_ACTION_SPECS)[number]
  | (typeof USAGE_ACTION_SPECS)[number]
  | (typeof USAGE_COACH_ACTION_SPECS)[number]
  | (typeof HOME_GOVERNANCE_ACTION_SPECS)[number]
  | (typeof COMMUNITY_INDEX_ACTION_SPECS_V1)[number]
  | (typeof ACCOUNT_PROFILE_ACTION_SPECS_V1)[number]
  | (typeof FRIENDS_ACTION_SPECS)[number]
  | (typeof ACCOUNT_LIFECYCLE_ACTION_SPECS)[number]
  | (typeof HOME_IDENTITY_ACTION_SPECS)[number]
  | (typeof PLANS_ACTION_SPECS)[number]
  | (typeof SESSION_ORGANIZATION_RESOURCE_ACTION_SPECS)[number]
  | (typeof MACHINE_CONNECTION_ACTION_SPECS)[number]
  | (typeof LOCAL_DAEMON_SERVICE_ACTION_SPECS)[number]
  | (typeof MACHINE_TERMINAL_ACTION_SPECS)[number]
  | (typeof MACHINE_ACCESS_ACTION_SPECS)[number]
  | (typeof MACHINE_VITALS_ACTION_SPECS)[number]
  | (typeof MACHINE_PROCESSES_ACTION_SPECS)[number]
  | (typeof MACHINE_STORAGE_ACTION_SPECS)[number]
  | (typeof MACHINE_RESOURCES_ACTION_SPECS)[number]
  | (typeof MACHINE_ROLES_ACTION_SPECS)[number]
  | (typeof MACHINE_ISOLATION_ACTION_SPECS)[number]
  | (typeof MACHINE_SERVICE_ACTION_SPECS)[number]
  | (typeof MACHINE_SERVICE_ADOPTION_ACTION_SPECS)[number]
  | (typeof MACHINE_SCHEDULED_ACTION_SPECS)[number]
  | (typeof MACHINE_REBOOT_ACTION_SPECS)[number]
  | (typeof MACHINE_AGENT_ISOLATION_ACTION_SPECS)[number]
  | (typeof MACHINE_ADMIN_ACCESS_ACTION_SPECS)[number]
  | (typeof MACHINE_REACHABILITY_ACTION_SPECS_V1)[number]
  | (typeof MACHINE_GUARD_ACTION_SPECS)[number]
  | (typeof TEAM_ACTION_SPECS)[number]
  | (typeof SHARED_SAVED_SECRET_ACTION_SPECS)[number]
  | (typeof HOSTED_DATA_VIEW_ACTION_SPECS)[number]
  | (typeof COPIED_STOCK_MEDIA_ACTION_SPECS_V1)[number]
  | (typeof UNSPLASH_MEDIA_ACTION_SPECS_V1)[number]
  | (typeof CONNECTED_SERVICE_CONFIGURATION_ACTION_SPECS)[number]
  | (typeof USAGE_SOURCE_ACTION_SPECS)[number]
  | (typeof PROFILE_ACTION_SPECS_V1)[number]
  | (typeof MCP_SERVER_ACTION_SPECS_V1)[number]
  | (typeof MCP_APP_ACTION_SPECS_V1)[number]
  | (typeof REGISTRY_ACTION_SPECS_V1)[number]
  | (typeof DEPLOYMENT_ACTION_SPECS_V1)[number]
  | (typeof DEPLOYMENT_SUGGESTION_ACTION_SPECS_V1)[number]
  | (typeof PROJECT_READINESS_ACTION_SPECS_V1)[number]
  | (typeof PERSONAL_SAVED_SECRET_ACTION_SPECS_V1)[number]
  | (typeof SECRET_REQUEST_ACTION_SPECS_V1)[number]
  | (typeof CAPABILITY_RULES_ACTION_SPECS_V1)[number]
  | (typeof SESSION_CAPABILITIES_ACTION_SPECS_V1)[number]
  | (typeof SESSION_TOOLS_ACTION_SPECS_V1)[number]
  | (typeof SESSION_ACCESS_DISCOVERY_ACTION_SPECS_V1)[number]
  | (typeof SKILL_ACTION_SPECS_V1)[number]
  | (typeof PROVIDER_ACTION_SPECS_V1)[number]
  | (typeof REMOTE_HOST_ACTION_SPECS_V1)[number]
  | (typeof HOME_RUNTIME_ACTION_SPECS_V1)[number]
  | (typeof ARTIFACT_FOLDER_ACTION_SPECS_V1)[number]
  | (typeof MANAGED_IDENTITY_PROVIDER_ACTION_SPECS)[number]
  | (typeof MANAGED_GITHUB_APP_ACTION_SPECS)[number]
  | (typeof PLUGIN_SESSION_HOOK_MANAGEMENT_ACTION_SPECS_V1)[number]
  | (typeof EXTERNAL_SESSION_OPERATION_ACTION_SPECS_V1)[number]
  | (typeof WORKFLOW_ACTION_SPECS_V1)[number]
  | (typeof WORKFLOW_EVENT_CATALOG_ACTION_SPECS_V1)[number]
  | (typeof ORGANIZATION_POLICY_ACTION_SPECS)[number]
)[] = lazyActionSpecArray(() => Object.freeze([
  ...PLUGIN_EXECUTION_ORIGIN_ACTION_SPECS,
  ...USAGE_ACTION_SPECS,
  ...USAGE_COACH_ACTION_SPECS,
  ...HOME_GOVERNANCE_ACTION_SPECS,
  ...COMMUNITY_INDEX_ACTION_SPECS_V1,
  ...ACCOUNT_PROFILE_ACTION_SPECS_V1,
  ...FRIENDS_ACTION_SPECS,
  ...ACCOUNT_LIFECYCLE_ACTION_SPECS,
  ...HOME_IDENTITY_ACTION_SPECS,
  ...SESSION_ORGANIZATION_RESOURCE_ACTION_SPECS,
  ...MACHINE_CONNECTION_ACTION_SPECS,
  ...LOCAL_DAEMON_SERVICE_ACTION_SPECS,
  ...MACHINE_TERMINAL_ACTION_SPECS,
  ...MACHINE_ACCESS_ACTION_SPECS,
  ...MACHINE_VITALS_ACTION_SPECS,
  ...MACHINE_PROCESSES_ACTION_SPECS,
  ...MACHINE_STORAGE_ACTION_SPECS,
  ...MACHINE_RESOURCES_ACTION_SPECS,
  ...MACHINE_ROLES_ACTION_SPECS,
  ...MACHINE_ISOLATION_ACTION_SPECS,
  ...MACHINE_SERVICE_ACTION_SPECS,
  ...MACHINE_SERVICE_ADOPTION_ACTION_SPECS,
  ...MACHINE_SCHEDULED_ACTION_SPECS,
  ...MACHINE_REBOOT_ACTION_SPECS,
  ...MACHINE_AGENT_ISOLATION_ACTION_SPECS,
  ...MACHINE_ADMIN_ACCESS_ACTION_SPECS,
  ...MACHINE_REACHABILITY_ACTION_SPECS_V1,
  ...MACHINE_GUARD_ACTION_SPECS,
  ...TEAM_ACTION_SPECS,
  ...SHARED_SAVED_SECRET_ACTION_SPECS,
  ...HOSTED_DATA_VIEW_ACTION_SPECS,
  ...COPIED_STOCK_MEDIA_ACTION_SPECS_V1,
  ...UNSPLASH_MEDIA_ACTION_SPECS_V1,
  ...CONNECTED_SERVICE_CONFIGURATION_ACTION_SPECS,
  ...USAGE_SOURCE_ACTION_SPECS,
  ...PROFILE_ACTION_SPECS_V1,
  ...MCP_SERVER_ACTION_SPECS_V1,
  ...MCP_APP_ACTION_SPECS_V1,
  ...REGISTRY_ACTION_SPECS_V1,
  ...DEPLOYMENT_ACTION_SPECS_V1,
  ...DEPLOYMENT_SUGGESTION_ACTION_SPECS_V1,
  ...PROJECT_READINESS_ACTION_SPECS_V1,
  ...PERSONAL_SAVED_SECRET_ACTION_SPECS_V1,
  ...SECRET_REQUEST_ACTION_SPECS_V1,
  ...CAPABILITY_RULES_ACTION_SPECS_V1,
  ...SESSION_CAPABILITIES_ACTION_SPECS_V1,
  ...SESSION_TOOLS_ACTION_SPECS_V1,
  ...SESSION_ACCESS_DISCOVERY_ACTION_SPECS_V1,
  ...SKILL_ACTION_SPECS_V1,
  ...PROVIDER_ACTION_SPECS_V1,
  ...REMOTE_HOST_ACTION_SPECS_V1,
  ...HOME_RUNTIME_ACTION_SPECS_V1,
  ...ARTIFACT_FOLDER_ACTION_SPECS_V1,
  ...MANAGED_IDENTITY_PROVIDER_ACTION_SPECS,
  ...MANAGED_GITHUB_APP_ACTION_SPECS,
  ...PLUGIN_SESSION_HOOK_MANAGEMENT_ACTION_SPECS_V1,
  ...EXTERNAL_SESSION_OPERATION_ACTION_SPECS_V1,
  ...WORKFLOW_ACTION_SPECS_V1,
  ...WORKFLOW_EVENT_CATALOG_ACTION_SPECS_V1,
  ...ORGANIZATION_POLICY_ACTION_SPECS,
]));

const ACTION_SPECS_WITHOUT_APPROVAL_PREFIX_LEAD_OPENING: ReturnType<typeof defineActionSpecs<ActionSpecArrayConcat<readonly [
  typeof MEMORY_DOCUMENT_ACTION_SPECS_V1,
  typeof DOC_COLLABORATION_ACTION_SPECS_V1,
  typeof PROJECT_ACTION_SPECS_V1,
  typeof WORKFLOW_EFFECT_ACTION_SPECS_V1,
  typeof WORKSPACE_ACTION_SPECS,
  typeof PROJECT_DEFINITION_ACTION_SPECS,
  typeof WORKFLOW_AUTHORING_ACTION_SPECS,
  typeof WORKFLOW_DIAGNOSTIC_ACTION_SPECS,
  typeof COMPOSER_INGRESS_ACTION_SPECS,
  typeof MEDIA_ANNOTATION_ACTION_SPECS,
  typeof SESSION_ORGANIZATION_MOVE_ACTION_SPECS,
  typeof LIST_REORDER_ACTION_SPECS,
  typeof TODO_SESSION_LINK_ACTION_SPECS,
  typeof INTERNAL_TASK_ACTION_SPECS,
  typeof SESSION_TERMINAL_ACTION_SPECS,
  typeof SESSION_AGENT_TRANSITION_ACTION_SPECS,
  typeof APP_SHELL_ACTION_SPECS,
  typeof NOTIFICATION_CONFIGURATION_ACTION_SPECS,
  typeof APP_UPDATE_ACTION_SPECS,
  typeof UPDATES_ACTION_SPECS,
  typeof THEME_ACTION_SPECS,
  typeof CLIPBOARD_ACTION_SPECS,
  typeof DESKTOP_WINDOWS_ACTION_SPECS,
  typeof DESKTOP_SHELL_ACTION_SPECS,
  typeof SCREEN_CAPTURE_DELIVERY_ACTION_SPECS,
  typeof SCREEN_CAPTURE_NATIVE_ACTION_SPECS,
  typeof EXTERNAL_LINK_ACTION_SPECS,
  typeof FILE_SAVE_ACTION_SPECS,
  typeof CODE_INTELLIGENCE_ACTION_SPECS,
  typeof VOICE_CONVERSATION_ACTION_SPECS,
  typeof SCOPE_ACTION_SPECS,
  typeof DIAGNOSTICS_ACTION_SPECS,
]>>> = lazyActionSpecArray(() => Object.freeze(defineActionSpecs([
  ...(MEMORY_DOCUMENT_ACTION_SPECS_V1 satisfies readonly PreNormalizedActionSpec[]),
  ...(DOC_COLLABORATION_ACTION_SPECS_V1 satisfies readonly PreNormalizedActionSpec[]),
  ...(PROJECT_ACTION_SPECS_V1 satisfies readonly PreNormalizedActionSpec[]),
  ...(WORKFLOW_EFFECT_ACTION_SPECS_V1 satisfies readonly PreNormalizedActionSpec[]),
  ...(WORKSPACE_ACTION_SPECS satisfies readonly PreNormalizedActionSpec[]),
  ...(PROJECT_DEFINITION_ACTION_SPECS satisfies readonly PreNormalizedActionSpec[]),
  ...(WORKFLOW_AUTHORING_ACTION_SPECS satisfies readonly PreNormalizedActionSpec[]),
  ...(WORKFLOW_DIAGNOSTIC_ACTION_SPECS satisfies readonly PreNormalizedActionSpec[]),
  ...(COMPOSER_INGRESS_ACTION_SPECS satisfies readonly PreNormalizedActionSpec[]),
  ...(MEDIA_ANNOTATION_ACTION_SPECS satisfies readonly PreNormalizedActionSpec[]),
  ...(SESSION_ORGANIZATION_MOVE_ACTION_SPECS satisfies readonly PreNormalizedActionSpec[]),
  ...(LIST_REORDER_ACTION_SPECS satisfies readonly PreNormalizedActionSpec[]),
  ...(TODO_SESSION_LINK_ACTION_SPECS satisfies readonly PreNormalizedActionSpec[]),
  ...(INTERNAL_TASK_ACTION_SPECS satisfies readonly PreNormalizedActionSpec[]),
  ...(SESSION_TERMINAL_ACTION_SPECS satisfies readonly PreNormalizedActionSpec[]),
  ...(SESSION_AGENT_TRANSITION_ACTION_SPECS satisfies readonly PreNormalizedActionSpec[]),
  ...(APP_SHELL_ACTION_SPECS satisfies readonly PreNormalizedActionSpec[]),
  ...(NOTIFICATION_CONFIGURATION_ACTION_SPECS satisfies readonly PreNormalizedActionSpec[]),
  ...(APP_UPDATE_ACTION_SPECS satisfies readonly PreNormalizedActionSpec[]),
  ...(UPDATES_ACTION_SPECS satisfies readonly PreNormalizedActionSpec[]),
  ...(THEME_ACTION_SPECS satisfies readonly PreNormalizedActionSpec[]),
  ...(CLIPBOARD_ACTION_SPECS satisfies readonly PreNormalizedActionSpec[]),
  ...(DESKTOP_WINDOWS_ACTION_SPECS satisfies readonly PreNormalizedActionSpec[]),
  ...(DESKTOP_SHELL_ACTION_SPECS satisfies readonly PreNormalizedActionSpec[]),
  ...(SCREEN_CAPTURE_DELIVERY_ACTION_SPECS satisfies readonly PreNormalizedActionSpec[]),
  ...(SCREEN_CAPTURE_NATIVE_ACTION_SPECS satisfies readonly PreNormalizedActionSpec[]),
  ...(EXTERNAL_LINK_ACTION_SPECS satisfies readonly PreNormalizedActionSpec[]),
  ...(FILE_SAVE_ACTION_SPECS satisfies readonly PreNormalizedActionSpec[]),
  ...(CODE_INTELLIGENCE_ACTION_SPECS satisfies readonly PreNormalizedActionSpec[]),
  ...(VOICE_CONVERSATION_ACTION_SPECS satisfies readonly PreNormalizedActionSpec[]),
  ...(SCOPE_ACTION_SPECS satisfies readonly PreNormalizedActionSpec[]),
  ...(DIAGNOSTICS_ACTION_SPECS satisfies readonly PreNormalizedActionSpec[]),
] as const)));

const ACTION_SPECS_WITHOUT_APPROVAL_PREFIX_LEAD_MIDDLE: ReturnType<typeof defineActionSpecs<ActionSpecArrayConcat<readonly [
  typeof WORK_BOARD_ACTION_SPECS_V1,
  typeof WIDGET_INSTANCE_ACTION_SPECS_V1,
  typeof WIDGET_DEFINITION_ACTION_SPECS_V1,
  typeof WIDGET_LAYOUT_FRAGMENT_ACTION_SPECS_V1,
  typeof WIDGET_SNAPSHOT_ACTION_SPECS_V1,
  typeof HOME_HUB_LAYOUT_ACTION_SPECS,
  typeof PROJECT_STARTER_ACTION_SPECS_V1,
  typeof PROJECT_SOURCE_ACTION_SPECS_V1,
  typeof ARTIFACT_ACCESS_ACTION_SPECS,
  typeof ARTIFACT_ACTION_SPECS,
  typeof SOCIAL_SCHEDULED_POST_ACTION_SPECS_V1,
  typeof BOT_TEMPLATE_ACTION_SPECS_V1,
  typeof PROFILE_PUBLICATION_ACTION_SPECS,
]>>> = lazyActionSpecArray(() => Object.freeze(defineActionSpecs([
  ...(WORK_BOARD_ACTION_SPECS_V1 satisfies readonly PreNormalizedActionSpec[]),
  ...(WIDGET_INSTANCE_ACTION_SPECS_V1 satisfies readonly PreNormalizedActionSpec[]),
  ...(WIDGET_DEFINITION_ACTION_SPECS_V1 satisfies readonly PreNormalizedActionSpec[]),
  ...(WIDGET_LAYOUT_FRAGMENT_ACTION_SPECS_V1 satisfies readonly PreNormalizedActionSpec[]),
  ...(WIDGET_SNAPSHOT_ACTION_SPECS_V1 satisfies readonly PreNormalizedActionSpec[]),
  ...(HOME_HUB_LAYOUT_ACTION_SPECS satisfies readonly PreNormalizedActionSpec[]),
  ...(PROJECT_STARTER_ACTION_SPECS_V1 satisfies readonly PreNormalizedActionSpec[]),
  ...(PROJECT_SOURCE_ACTION_SPECS_V1 satisfies readonly PreNormalizedActionSpec[]),
  ...(ARTIFACT_ACCESS_ACTION_SPECS satisfies readonly PreNormalizedActionSpec[]),
  ...(ARTIFACT_ACTION_SPECS satisfies readonly PreNormalizedActionSpec[]),
  ...(SOCIAL_SCHEDULED_POST_ACTION_SPECS_V1 satisfies readonly PreNormalizedActionSpec[]),
  ...(BOT_TEMPLATE_ACTION_SPECS_V1 satisfies readonly PreNormalizedActionSpec[]),
  ...(PROFILE_PUBLICATION_ACTION_SPECS satisfies readonly PreNormalizedActionSpec[]),
] as const)));

const ACTION_SPECS_WITHOUT_APPROVAL_PREFIX_LEAD: ReturnType<typeof defineActionSpecs<ActionSpecArrayConcat<readonly [
  typeof ACTION_SPECS_WITHOUT_APPROVAL_PREFIX_LEAD_OPENING,
  typeof ACTION_POLICY_SPECS,
  typeof SETTINGS_ADMINISTRATION_ACTION_SPECS,
  typeof ACTION_SPECS_WITHOUT_APPROVAL_PREFIX_LEAD_MIDDLE,
  typeof ROLE_ACTION_SPECS,
  typeof CREW_ACTION_SPECS_V1,
  ReturnType<typeof createPluginDevLoopActionSpec>[],
  typeof NPM_REGISTRY_PROFILE_ACTION_SPECS_V1,
  typeof PLUGIN_ACCOUNT_ADMINISTRATION_ACTION_SPECS,
  typeof PLUGIN_COLLECTION_SHARING_ACTION_SPECS_V1,
  typeof CAPTURE_VIEW_ACTION_SPECS,
  ReturnType<typeof createPluginSettingsAdministrationActionSpec>[],
  ReturnType<typeof createPluginPermissionGrantActionSpec>[],
  ReturnType<typeof createPluginWebhookActionSpec>[],
  typeof PLUGIN_WEBHOOK_STATUS_ACTION_SPECS,
  ReturnType<typeof createAutomationEventActionSpec>[],
  typeof AUTOMATION_OCCURRENCE_ACTION_SPECS,
  ReturnType<typeof createAutomationConversationActionSpec>[],
  ReturnType<typeof createReviewCommentActionSpec>[],
  readonly PreNormalizedActionSpec[],
  typeof AUTOMATION_PREFERRED_SLOT_ACTION_SPECS,
]>>> = lazyActionSpecArray(() => Object.freeze(defineActionSpecs([
  ...(ACTION_SPECS_WITHOUT_APPROVAL_PREFIX_LEAD_OPENING satisfies readonly PreNormalizedActionSpec[]),
  ...(ACTION_POLICY_SPECS satisfies readonly PreNormalizedActionSpec[]),
  ...(SETTINGS_ADMINISTRATION_ACTION_SPECS satisfies readonly PreNormalizedActionSpec[]),
  ...(ACTION_SPECS_WITHOUT_APPROVAL_PREFIX_LEAD_MIDDLE satisfies readonly PreNormalizedActionSpec[]),
  ...(ROLE_ACTION_SPECS satisfies readonly PreNormalizedActionSpec[]),
  ...(CREW_ACTION_SPECS_V1 satisfies readonly PreNormalizedActionSpec[]),
  ...(PLUGIN_DEV_LOOP_ACTION_IDS_V1.map(createPluginDevLoopActionSpec) satisfies readonly PreNormalizedActionSpec[]),
  ...(NPM_REGISTRY_PROFILE_ACTION_SPECS_V1 satisfies readonly PreNormalizedActionSpec[]),
  ...(PLUGIN_ACCOUNT_ADMINISTRATION_ACTION_SPECS satisfies readonly PreNormalizedActionSpec[]),
  ...PLUGIN_COLLECTION_SHARING_ACTION_SPECS_V1,
  ...(CAPTURE_VIEW_ACTION_SPECS satisfies readonly PreNormalizedActionSpec[]),
  ...(PLUGIN_SETTINGS_ADMINISTRATION_ACTION_IDS_V1.map(createPluginSettingsAdministrationActionSpec) satisfies readonly PreNormalizedActionSpec[]),
  ...(PLUGIN_PERMISSION_GRANT_ACTION_IDS_V1.map(createPluginPermissionGrantActionSpec) satisfies readonly PreNormalizedActionSpec[]),
  ...(PLUGIN_WEBHOOK_ACTION_IDS_V1.map(createPluginWebhookActionSpec) satisfies readonly PreNormalizedActionSpec[]),
  ...PLUGIN_WEBHOOK_STATUS_ACTION_SPECS,
  ...(AUTOMATION_EVENT_ACTION_IDS_V1.map(createAutomationEventActionSpec) satisfies readonly PreNormalizedActionSpec[]),
  ...AUTOMATION_OCCURRENCE_ACTION_SPECS,
  ...(AUTOMATION_CONVERSATION_ACTION_IDS_V1.map(createAutomationConversationActionSpec) satisfies readonly PreNormalizedActionSpec[]),
  ...(REVIEW_COMMENT_ACTION_IDS_V1.map(createReviewCommentActionSpec) satisfies readonly PreNormalizedActionSpec[]),
  // Runtime rows' exact carriers are projected from their family schema maps
  // below. Avoid serializing that complete union again inside this tuple.
  ...((RUNTIME_ACTION_SPECS as readonly PreNormalizedActionSpec[]) satisfies readonly PreNormalizedActionSpec[]),
  ...AUTOMATION_PREFERRED_SLOT_ACTION_SPECS,
] as const)));

const ACTION_SPECS_WITHOUT_APPROVAL_PREFIX_OPENING: ReturnType<typeof defineActionSpecs<ActionSpecArrayConcat<readonly [
  typeof MACHINE_PRESET_ACTION_SPECS,
  typeof MANAGED_MACHINE_ACTION_SPECS,
  typeof PROJECT_WORKER_ACTION_SPECS,
  typeof ACTION_OPERATION_ACTION_SPECS,
  typeof MACHINE_POOL_ACTION_SPECS,
  typeof EPHEMERAL_RUNNER_ACTION_SPECS,
  typeof ACCOUNT_SECURITY_ACTION_SPECS,
  typeof ACTION_CATALOG_ACTION_SPECS,
  typeof WAIT_ACTION_SPECS,
  typeof NOTIFICATION_DELIVERY_ACTION_SPECS,
  typeof REPORTS_ACTION_SPECS_V1,
  typeof ACTION_OPTIONS_ACTION_SPECS,
  typeof REVIEW_ACTION_SPECS,
  typeof SUBAGENT_ACTION_SPECS,
]>>> = lazyActionSpecArray(() => Object.freeze(defineActionSpecs([
  ...(MACHINE_PRESET_ACTION_SPECS satisfies readonly PreNormalizedActionSpec[]),
  ...(MANAGED_MACHINE_ACTION_SPECS satisfies readonly PreNormalizedActionSpec[]),
  ...(PROJECT_WORKER_ACTION_SPECS satisfies readonly PreNormalizedActionSpec[]),
  ...(ACTION_OPERATION_ACTION_SPECS satisfies readonly PreNormalizedActionSpec[]),
  ...(MACHINE_POOL_ACTION_SPECS satisfies readonly PreNormalizedActionSpec[]),
  ...(EPHEMERAL_RUNNER_ACTION_SPECS satisfies readonly PreNormalizedActionSpec[]),
  ...(ACCOUNT_SECURITY_ACTION_SPECS satisfies readonly PreNormalizedActionSpec[]),
  ...(ACTION_CATALOG_ACTION_SPECS satisfies readonly PreNormalizedActionSpec[]),
  ...(WAIT_ACTION_SPECS satisfies readonly PreNormalizedActionSpec[]),
  ...(NOTIFICATION_DELIVERY_ACTION_SPECS satisfies readonly PreNormalizedActionSpec[]),
  ...(REPORTS_ACTION_SPECS_V1 satisfies readonly PreNormalizedActionSpec[]),
  ...(ACTION_OPTIONS_ACTION_SPECS satisfies readonly PreNormalizedActionSpec[]),
  ...(REVIEW_ACTION_SPECS satisfies readonly PreNormalizedActionSpec[]),
  ...(SUBAGENT_ACTION_SPECS satisfies readonly PreNormalizedActionSpec[]),
] as const)));

const ACTION_SPECS_WITHOUT_APPROVAL_PREFIX_MIDDLE: ReturnType<typeof defineActionSpecs<ActionSpecArrayConcat<readonly [
  typeof EXECUTION_RUN_ACTION_SPECS,
  typeof SESSION_LIFECYCLE_ACTION_SPECS,
]>>> = lazyActionSpecArray(() => Object.freeze(defineActionSpecs([
  ...(EXECUTION_RUN_ACTION_SPECS satisfies readonly PreNormalizedActionSpec[]),
  ...(SESSION_LIFECYCLE_ACTION_SPECS satisfies readonly PreNormalizedActionSpec[]),
] as const)));

const ACTION_SPECS_WITHOUT_APPROVAL_PREFIX_REMAINDER: ReturnType<typeof defineActionSpecs<ActionSpecArrayConcat<readonly [
  typeof WORKSPACE_SYNC_ACTION_SPECS,
  typeof SESSION_AUTHORING_ACTION_SPECS,
  typeof SESSION_SPAWN_ACTION_SPECS,
  typeof PROJECT_CONTEXT_ACTION_SPECS,
  typeof PROMPT_INVOCATION_ACTION_SPECS,
  typeof MACHINE_DISCOVERY_ACTION_SPECS,
  typeof SERVER_DISCOVERY_ACTION_SPECS,
  typeof REVIEW_ENGINE_DISCOVERY_ACTION_SPECS,
  typeof AGENT_INVENTORY_ACTION_SPECS,
  typeof WORKSPACE_FILE_ACTION_SPECS,
  typeof AGENT_CATALOG_ACTION_SPECS,
  typeof SESSION_MESSAGE_ACTION_SPECS,
  typeof SESSION_LIFETIME_CONTROL_ACTION_SPECS,
]>>> = lazyActionSpecArray(() => Object.freeze(defineActionSpecs([
  ...(WORKSPACE_SYNC_ACTION_SPECS satisfies readonly PreNormalizedActionSpec[]),
  ...(SESSION_AUTHORING_ACTION_SPECS satisfies readonly PreNormalizedActionSpec[]),
  ...(SESSION_SPAWN_ACTION_SPECS satisfies readonly PreNormalizedActionSpec[]),
  ...(PROJECT_CONTEXT_ACTION_SPECS satisfies readonly PreNormalizedActionSpec[]),
  ...(PROMPT_INVOCATION_ACTION_SPECS satisfies readonly PreNormalizedActionSpec[]),
  ...(MACHINE_DISCOVERY_ACTION_SPECS satisfies readonly PreNormalizedActionSpec[]),
  ...(SERVER_DISCOVERY_ACTION_SPECS satisfies readonly PreNormalizedActionSpec[]),
  ...(REVIEW_ENGINE_DISCOVERY_ACTION_SPECS satisfies readonly PreNormalizedActionSpec[]),
  ...(AGENT_INVENTORY_ACTION_SPECS satisfies readonly PreNormalizedActionSpec[]),
  ...(WORKSPACE_FILE_ACTION_SPECS satisfies readonly PreNormalizedActionSpec[]),
  ...(AGENT_CATALOG_ACTION_SPECS satisfies readonly PreNormalizedActionSpec[]),
  ...(SESSION_MESSAGE_ACTION_SPECS satisfies readonly PreNormalizedActionSpec[]),
  ...(SESSION_LIFETIME_CONTROL_ACTION_SPECS satisfies readonly PreNormalizedActionSpec[]),
] as const)));

// Keep exact schema carriers in the source tuples and project them below;
// the runtime aggregate must not serialize their complete schema union again.
const ACTION_SPECS_WITHOUT_APPROVAL_PREFIX: readonly PreNormalizedActionSpec[] = lazyActionSpecArray(() => Object.freeze([
  ...ACTION_SPECS_WITHOUT_APPROVAL_PREFIX_OPENING,
  ...ACTION_SPECS_WITHOUT_APPROVAL_PREFIX_MIDDLE,
  ...ACTION_SPECS_WITHOUT_APPROVAL_PREFIX_REMAINDER,
]));

const ACTION_SPECS_WITHOUT_APPROVAL_PENDING: readonly PreNormalizedActionSpec[] = lazyActionSpecArray(() => Object.freeze(defineActionSpecs([
  ...(SESSION_PENDING_EDIT_ACTION_SPECS satisfies readonly PreNormalizedActionSpec[]),
  ...(SESSION_PENDING_ACTION_SPECS satisfies readonly PreNormalizedActionSpec[]),
] as const)));

const ACTION_SPECS_WITHOUT_APPROVAL_SESSION_SUFFIX_OPENING: ReturnType<typeof defineActionSpecs<ActionSpecArrayConcat<readonly [
  typeof SESSION_PRESENTATION_ACTION_SPECS,
  typeof SESSION_BOARD_ACTION_SPECS,
]>>> = lazyActionSpecArray(() => Object.freeze(defineActionSpecs([
  ...(SESSION_PRESENTATION_ACTION_SPECS satisfies readonly PreNormalizedActionSpec[]),
  ...(SESSION_BOARD_ACTION_SPECS satisfies readonly PreNormalizedActionSpec[]),

  // The Home-owned Discussion family. People reach these through the UI
  // and CLI executors; an Agent reaches the reads and the deliberate post through
  // the same rows under its own admitted execution principal. Discussion content
  // is sealed and opened by the executor through the existing Discussion key, so
  // these inputs carry strict semantic plaintext and never the storage envelope.
] as const)));

const ACTION_SPECS_WITHOUT_APPROVAL_SESSION_SUFFIX_CONTINUATION: ReturnType<typeof defineActionSpecs<ActionSpecArrayConcat<readonly [
  typeof SESSION_STATE_ACTION_SPECS,
  typeof SESSION_ACCESS_ACTION_SPECS,
  typeof SESSION_FOLLOW_RELATION_ACTION_SPECS,
]>>> = lazyActionSpecArray(() => Object.freeze(defineActionSpecs([
  ...(SESSION_STATE_ACTION_SPECS satisfies readonly PreNormalizedActionSpec[]),
  ...(SESSION_ACCESS_ACTION_SPECS satisfies readonly PreNormalizedActionSpec[]),
  ...(SESSION_FOLLOW_RELATION_ACTION_SPECS satisfies readonly PreNormalizedActionSpec[]),
] as const)));

const ACTION_SPECS_WITHOUT_APPROVAL_SESSION_SUFFIX: ReturnType<typeof defineActionSpecs<ActionSpecArrayConcat<readonly [
  typeof SESSION_FOLLOW_ACTION_SPECS,
  typeof SESSION_RECOVERY_ACTION_SPECS,
  typeof SESSION_READ_ACTION_SPECS,
  typeof SESSION_INTERACTION_ACTION_SPECS,
  typeof SESSION_DISCOVERY_ACTION_SPECS,
]>>> = lazyActionSpecArray(() => Object.freeze(defineActionSpecs([
  ...(SESSION_FOLLOW_ACTION_SPECS satisfies readonly PreNormalizedActionSpec[]),
  ...(SESSION_RECOVERY_ACTION_SPECS satisfies readonly PreNormalizedActionSpec[]),
  ...(SESSION_READ_ACTION_SPECS satisfies readonly PreNormalizedActionSpec[]),
  ...(SESSION_INTERACTION_ACTION_SPECS satisfies readonly PreNormalizedActionSpec[]),
  ...(SESSION_DISCOVERY_ACTION_SPECS satisfies readonly PreNormalizedActionSpec[]),
] as const)));

// Keep exact Session row/schema carriers in a separately named tuple so the
// declaration serializer does not have to inline the entire trailing catalog.
const ACTION_SPECS_WITHOUT_APPROVAL_SUFFIX_OPENING: ReturnType<typeof defineActionSpecs<ActionSpecArrayConcat<readonly [
  typeof UI_CONTEXT_ACTION_SPECS,
  typeof MEMORY_ACTION_SPECS,
  typeof ACP_BACKEND_ACTION_SPECS,
  typeof PROMPT_DOCUMENT_ACTION_SPECS,
  typeof MODEL_FAVORITE_ACTION_SPECS,
  typeof SESSION_MODEL_UNARM_ACTION_SPECS,
  typeof PROMPT_LIBRARY_ACTION_SPECS,
  typeof FILESYSTEM_ACTION_SPECS,
  typeof BUG_REPORT_ACTION_SPECS,
]>>> = lazyActionSpecArray(() => Object.freeze(defineActionSpecs([
  ...(UI_CONTEXT_ACTION_SPECS satisfies readonly PreNormalizedActionSpec[]),
  ...(MEMORY_ACTION_SPECS satisfies readonly PreNormalizedActionSpec[]),
  ...(ACP_BACKEND_ACTION_SPECS satisfies readonly PreNormalizedActionSpec[]),
  ...(PROMPT_DOCUMENT_ACTION_SPECS satisfies readonly PreNormalizedActionSpec[]),
  ...(MODEL_FAVORITE_ACTION_SPECS satisfies readonly PreNormalizedActionSpec[]),
  ...(SESSION_MODEL_UNARM_ACTION_SPECS satisfies readonly PreNormalizedActionSpec[]),
  ...(PROMPT_LIBRARY_ACTION_SPECS satisfies readonly PreNormalizedActionSpec[]),
  ...(FILESYSTEM_ACTION_SPECS satisfies readonly PreNormalizedActionSpec[]),
  ...(BUG_REPORT_ACTION_SPECS satisfies readonly PreNormalizedActionSpec[]),
] as const)));

// Name the trailing schema carriers separately so declaration emission preserves
// exact Action ids and schemas without serializing the whole suffix in one node.
const ACTION_SPECS_WITHOUT_APPROVAL_SUFFIX_APPROVAL: ReturnType<typeof defineActionSpecs<ActionSpecArrayConcat<readonly [
  typeof APPROVAL_REQUEST_ACTION_SPECS,
]>>> = lazyActionSpecArray(() => Object.freeze(defineActionSpecs([
  ...(APPROVAL_REQUEST_ACTION_SPECS satisfies readonly PreNormalizedActionSpec[]),
] as const)));

const ACTION_SPECS_WITHOUT_APPROVAL_SUFFIX_TRANSCRIPT: ReturnType<typeof defineActionSpecs<ActionSpecArrayConcat<readonly [
  typeof PERSISTED_TRANSCRIPT_ACTION_SPECS,
]>>> = lazyActionSpecArray(() => Object.freeze(defineActionSpecs([
  ...(PERSISTED_TRANSCRIPT_ACTION_SPECS satisfies readonly PreNormalizedActionSpec[]),
] as const)));

const ACTION_SPECS_WITHOUT_APPROVAL_SUFFIX_EXTERNAL: ReturnType<typeof defineActionSpecs<ActionSpecArrayConcat<readonly [
  typeof EXTERNAL_SESSION_ACTION_SPECS,
  PreNormalizedActionSpec[],
  PreNormalizedActionSpec[],
  PreNormalizedActionSpec[],
  PreNormalizedActionSpec[],
  PreNormalizedActionSpec[],
  PreNormalizedActionSpec[],
  typeof SESSION_PENDING_NEXT_ACTION_SPECS,
]>>> = lazyActionSpecArray(() => Object.freeze(defineActionSpecs([
  ...(EXTERNAL_SESSION_ACTION_SPECS satisfies readonly PreNormalizedActionSpec[]),
  // Keep this generated family out of the large suffix tuple's serialized
  // inference. Its exact schemas remain in the canonical family projection.
  ...(SCM_GIT_ACTION_SPECS.map((spec): PreNormalizedActionSpec => spec) satisfies readonly PreNormalizedActionSpec[]),
  ...(COMMAND_PALETTE_ACTION_SPECS.map((spec): PreNormalizedActionSpec => spec) satisfies readonly PreNormalizedActionSpec[]),
  ...(FIND_ACTION_SPECS.map((spec): PreNormalizedActionSpec => spec) satisfies readonly PreNormalizedActionSpec[]),
  ...(PROMPT_PICKER_ACTION_SPECS.map((spec): PreNormalizedActionSpec => spec) satisfies readonly PreNormalizedActionSpec[]),
  ...(SESSION_MESSAGE_PIN_ACTION_SPECS.map((spec): PreNormalizedActionSpec => spec) satisfies readonly PreNormalizedActionSpec[]),
  ...(PROMPT_INVOCATION_CREATE_ACTION_SPECS.map((spec): PreNormalizedActionSpec => spec) satisfies readonly PreNormalizedActionSpec[]),
  ...(SESSION_PENDING_NEXT_ACTION_SPECS satisfies readonly PreNormalizedActionSpec[]),
] as const)));

const ACTION_SPECS_WITHOUT_APPROVAL_SUFFIX: readonly (
  | (typeof ACTION_SPECS_WITHOUT_APPROVAL_SUFFIX_APPROVAL)[number]
  | (typeof ACTION_SPECS_WITHOUT_APPROVAL_SUFFIX_TRANSCRIPT)[number]
  | (typeof ACTION_SPECS_WITHOUT_APPROVAL_SUFFIX_EXTERNAL)[number]
)[] = lazyActionSpecArray(() => Object.freeze([
  ...ACTION_SPECS_WITHOUT_APPROVAL_SUFFIX_APPROVAL,
  ...ACTION_SPECS_WITHOUT_APPROVAL_SUFFIX_TRANSCRIPT,
  ...ACTION_SPECS_WITHOUT_APPROVAL_SUFFIX_EXTERNAL,
]));

const ACTION_SPECS_WITHOUT_APPROVAL: readonly (
  | (typeof ACTION_SPECS_WITHOUT_APPROVAL_PREFIX_LEAD)[number]
  | (typeof ACTION_SPECS_WITHOUT_APPROVAL_FAMILIES)[number]
  | (typeof ACTION_SPECS_WITHOUT_APPROVAL_PREFIX)[number]
  | (typeof ACTION_SPECS_WITHOUT_APPROVAL_PENDING)[number]
  | (typeof ACTION_SPECS_WITHOUT_APPROVAL_SESSION_SUFFIX_OPENING)[number]
  | (typeof DISCUSSION_ACTION_SPECS_V1)[number]
  | (typeof ACTION_SPECS_WITHOUT_APPROVAL_SESSION_SUFFIX_CONTINUATION)[number]
  | (typeof ACTION_SPECS_WITHOUT_APPROVAL_SESSION_SUFFIX)[number]
  | (typeof ACTION_SPECS_WITHOUT_APPROVAL_SUFFIX_OPENING)[number]
  | (typeof ACTION_SPECS_WITHOUT_APPROVAL_SUFFIX)[number]
)[] = lazyActionSpecArray(() => Object.freeze([
  ...PLANS_ACTION_SPECS,
  ...ACTION_SPECS_WITHOUT_APPROVAL_PREFIX_LEAD,
  ...ACTION_SPECS_WITHOUT_APPROVAL_FAMILIES,
  ...ACTION_SPECS_WITHOUT_APPROVAL_PREFIX,
  ...ACTION_SPECS_WITHOUT_APPROVAL_PENDING,
  ...ACTION_SPECS_WITHOUT_APPROVAL_SESSION_SUFFIX_OPENING,
  ...DISCUSSION_ACTION_SPECS_V1,
  ...ACTION_SPECS_WITHOUT_APPROVAL_SESSION_SUFFIX_CONTINUATION,
  ...ACTION_SPECS_WITHOUT_APPROVAL_SESSION_SUFFIX,
  ...ACTION_SPECS_WITHOUT_APPROVAL_SUFFIX_OPENING,
  ...ACTION_SPECS_WITHOUT_APPROVAL_SUFFIX,
]));

import {
  AGENT_ACTION_EXCLUSION_REASONS,
  PLUGIN_PROVENANCE_ONLY_API_EXCLUSION_ACTION_IDS,
  PLUGIN_PROVENANCE_ONLY_API_EXCLUSION_REASONS,
  cacheActionSpecDeclarations,
  getCachedActionSpecDeclaration,
  isPluginProvenanceOnlyActionId,
  isSignedRootActionSpec,
  materializeActionSpec,
  readActionSpecWithPublicExposure,
  readCachedActionSpec,
  canRouteRequesterAppReview,
  matchesRequesterAppReview,
  requiresRequesterAppReview,
  resolveActionExecutionPlacementForInput,
  resolveActionPermissionChangingV1,
  type PluginProvenanceOnlyActionId,
  type PresentUserRequiredActionId,
} from './actionSpecNormalization.js';

export {
  AGENT_ACTION_EXCLUSION_REASONS,
  PLUGIN_PROVENANCE_ONLY_API_EXCLUSION_ACTION_IDS,
  PLUGIN_PROVENANCE_ONLY_API_EXCLUSION_REASONS,
  isPluginProvenanceOnlyActionId,
  canRouteRequesterAppReview,
  matchesRequesterAppReview,
  requiresRequesterAppReview,
  resolveActionExecutionPlacementForInput,
  resolveActionPermissionChangingV1,
  type PluginProvenanceOnlyActionId,
};

export type SignedRootActionId = Exclude<
  ActionId,
  InternalActionId
    | HumanSecretApiExcludedActionId
    | AppInvocationOnlyActionId
>;

// Declarations by id, so one lookup normalizes one Action, not the catalog
// (the normalized catalog is ~9 MiB live per process; P03-CODE-COVERAGE).
// A lookup reads only the family that declares its id: under inline requires
// each family module is evaluated on first read, and indexing the whole
// catalog for one id evaluated ~270 modules before Home (P03-BOOT-CUT).
const ACTION_SPEC_FAMILY_BY_ID = memoizeActionSpecValue(() => new Map(
  ACTION_SPEC_FAMILY_IDS.flatMap((ids, family) => ids.map((id) => [id, family] as const)),
));
const READ_ACTION_SPEC_FAMILIES = new Set<number>();
const KNOWN_ACTION_IDS = memoizeActionSpecValue(() => new Set<string>(ACTION_IDS));

function readActionSpecDeclaration(id: ActionId): PreNormalizedActionSpec | undefined {
  const family = ACTION_SPEC_FAMILY_BY_ID().get(id);
  if (family !== undefined && !READ_ACTION_SPEC_FAMILIES.has(family)) {
    READ_ACTION_SPEC_FAMILIES.add(family);
    cacheActionSpecDeclarations(ACTION_SPEC_FAMILY_READERS[family]!() as readonly PreNormalizedActionSpec[]);
  }
  const declaration = getCachedActionSpecDeclaration(id);
  if (declaration || family !== undefined || !KNOWN_ACTION_IDS().has(id)) return declaration;
  // An id the generated routing does not know yet (a family added without
  // regenerating) still resolves through the whole catalog, loudly; the
  // actionSpecFamilies drift test keeps this path out of committed code.
  const stale = ACTION_SPECS_WITHOUT_APPROVAL.find((candidate) => candidate.id === id);
  if (stale) {
    console.error(`actionSpecFamilies.generated.ts does not route ${id}: run node packages/protocol/scripts/generateActionSpecFamilies.mjs`);
    cacheActionSpecDeclarations([stale]);
  }
  return stale;
}

function createActionSpecsWithPublicExposure() {
  return Object.freeze(
  ACTION_SPECS_WITHOUT_APPROVAL.map(readActionSpecWithPublicExposure),
);
}

const ACTION_SPECS_WITH_PUBLIC_EXPOSURE: ReturnType<typeof createActionSpecsWithPublicExposure> = lazyActionSpecArray(createActionSpecsWithPublicExposure);

/**
 * The generated-family builders above return a broad registry row at runtime.
 * Keep their concrete Zod carriers in this one type-only projection so the
 * public API and Plugin maps remain derived from the same Action ids instead
 * of retaining a second, surface-specific allowlist. Array map cannot retain
 * the correlation between a runtime/generated family id and its indexed schema
 * after the value registry is assembled; changing every builder to a
 * tuple-aware generic would duplicate that machinery across eight existing
 * family owners. This projection therefore reads only their existing schema
 * maps and is checked by the explicit pluginActionDtoCorrespondence gate for
 * exact registry-id and per-row runtime-schema equality. It never decides an Action's runtime behavior, exposure,
 * authority, placement, or policy.
 */
type CanonicalActionSchemaDefinition<
  TActionId extends ActionId,
  TInputSchema extends z.ZodMiniType,
  TOutputSchema extends z.ZodMiniType,
  TSurfaceBindings = never,
  TRequiredAuthority extends ActionRequiredAuthority = TActionId extends PresentUserRequiredActionId
    ? 'present_user'
    : 'account_automation',
> = Readonly<{
  id: TActionId;
  approval: ParsedActionSpec['approval'];
  inputSchema: TInputSchema;
  outputSchema: TOutputSchema;
  surfaceBindings?: TSurfaceBindings;
  requiredAuthority: TRequiredAuthority;
}>;

type SharedArtifactFolderActionSpecDefinition = {
  [Id in SharedArtifactFolderActionIdV1]: CanonicalActionSchemaDefinition<Id,
    (typeof ARTIFACT_SHARED_FOLDER_ACTION_INPUT_SCHEMAS_V1)[Id],
    (typeof ARTIFACT_SHARED_FOLDER_ACTION_OUTPUT_SCHEMAS_V1)[Id]>;
}[SharedArtifactFolderActionIdV1];

type LiteralActionSpecDefinition<TSpec> = TSpec extends Readonly<{
  id: infer TActionId;
}>
  ? ActionId extends TActionId
    ? never
    : TSpec
  : never;

// Filter each tuple row before forming its union: widened factory rows would
// otherwise absorb the concrete rows and erase their exact schema carriers.
type LiteralActionSpecTupleDefinition<TSpecs extends readonly PreNormalizedActionSpec[]> = {
  [K in keyof TSpecs]: LiteralActionSpecDefinition<TSpecs[K]>;
}[number];

type DirectActionSpecDefinition =
  | LiteralActionSpecTupleDefinition<typeof CODE_INTELLIGENCE_ACTION_SPECS>
  | LiteralActionSpecTupleDefinition<typeof CLIPBOARD_ACTION_SPECS>
  | LiteralActionSpecTupleDefinition<typeof DESKTOP_WINDOWS_ACTION_SPECS>
  | LiteralActionSpecTupleDefinition<typeof DESKTOP_SHELL_ACTION_SPECS>
  | LiteralActionSpecTupleDefinition<typeof SCREEN_CAPTURE_DELIVERY_ACTION_SPECS>
  | LiteralActionSpecTupleDefinition<typeof SCREEN_CAPTURE_NATIVE_ACTION_SPECS>
  | LiteralActionSpecTupleDefinition<typeof EXTERNAL_LINK_ACTION_SPECS>
  | LiteralActionSpecTupleDefinition<typeof FILE_SAVE_ACTION_SPECS>
  | LiteralActionSpecTupleDefinition<typeof SESSION_ORGANIZATION_MOVE_ACTION_SPECS>
  | LiteralActionSpecTupleDefinition<typeof LIST_REORDER_ACTION_SPECS>
  | LiteralActionSpecTupleDefinition<typeof TODO_SESSION_LINK_ACTION_SPECS>
  | LiteralActionSpecTupleDefinition<typeof INTERNAL_TASK_ACTION_SPECS>
  | LiteralActionSpecTupleDefinition<typeof APP_SHELL_ACTION_SPECS>
  | LiteralActionSpecTupleDefinition<typeof HOME_HUB_LAYOUT_ACTION_SPECS>
  | LiteralActionSpecTupleDefinition<typeof PROJECT_STARTER_ACTION_SPECS_V1>
  | LiteralActionSpecTupleDefinition<typeof PROJECT_SOURCE_ACTION_SPECS_V1>
  | LiteralActionSpecTupleDefinition<typeof DEPLOYMENT_ACTION_SPECS_V1>
  | LiteralActionSpecTupleDefinition<typeof DEPLOYMENT_SUGGESTION_ACTION_SPECS_V1>
  | LiteralActionSpecTupleDefinition<typeof PROJECT_READINESS_ACTION_SPECS_V1>
  | LiteralActionSpecTupleDefinition<typeof WIDGET_SNAPSHOT_ACTION_SPECS_V1>
  | LiteralActionSpecTupleDefinition<typeof ACTION_SPECS_WITHOUT_APPROVAL_PREFIX_LEAD_OPENING>
  | LiteralActionSpecTupleDefinition<typeof ACTION_SPECS_WITHOUT_APPROVAL_PREFIX_LEAD_MIDDLE>
  | LiteralActionSpecTupleDefinition<typeof CAPTURE_VIEW_ACTION_SPECS>
  | LiteralActionSpecTupleDefinition<typeof ACTION_SPECS_WITHOUT_APPROVAL_PREFIX_LEAD>
  | LiteralActionSpecDefinition<(typeof ACTION_SPECS_WITHOUT_APPROVAL_FAMILIES)[number]>
  | LiteralActionSpecTupleDefinition<typeof ACTION_SPECS_WITHOUT_APPROVAL_PREFIX_OPENING>
  | LiteralActionSpecTupleDefinition<typeof ACTION_SPECS_WITHOUT_APPROVAL_PREFIX_MIDDLE>
  | LiteralActionSpecTupleDefinition<typeof ACTION_SPECS_WITHOUT_APPROVAL_PREFIX_REMAINDER>
  | LiteralActionSpecTupleDefinition<typeof ACTION_SPECS_WITHOUT_APPROVAL_SESSION_SUFFIX_OPENING>
  | LiteralActionSpecTupleDefinition<typeof DISCUSSION_ACTION_SPECS_V1>
  | LiteralActionSpecTupleDefinition<typeof ACTION_SPECS_WITHOUT_APPROVAL_SESSION_SUFFIX_CONTINUATION>
  | LiteralActionSpecTupleDefinition<typeof ACTION_SPECS_WITHOUT_APPROVAL_SESSION_SUFFIX>
  | LiteralActionSpecTupleDefinition<typeof ACTION_SPECS_WITHOUT_APPROVAL_SUFFIX_OPENING>
  | LiteralActionSpecTupleDefinition<typeof ACTION_SPECS_WITHOUT_APPROVAL_SUFFIX>;

type SessionPendingCustodyActionSpecDefinition =
  | LiteralActionSpecTupleDefinition<typeof SESSION_PENDING_ACTION_SPECS>
  | CanonicalActionSchemaDefinition<
      'session.pending.edit',
      typeof SessionPendingEditInputV1Schema,
      typeof SessionPendingEditResultV1Schema
    >
  | CanonicalActionSchemaDefinition<
      'session.pending.retry',
      typeof SessionPendingRetryInputV1Schema,
      typeof SessionPendingRetryResultV1Schema
    >;

type NonRuntimeActionSpecDefinition<TSpec> = TSpec extends Readonly<{
  id: infer TActionId;
}>
  // These families have exact per-ID schema definitions below. Their generic
  // row factories must not reintroduce widened schema unions into the catalog.
  ? TActionId extends RuntimeActionIdV1 | SessionTerminalActionId | SessionAgentTransitionActionId | SessionWorkspaceReturnActionIdV1 | ThemeActionId | MachineTerminalActionId | WorkspaceActionId | ProjectDefinitionActionId
    | WidgetInstanceActionIdV1 | WidgetDefinitionActionIdV1 | WidgetLayoutFragmentActionIdV1 | PluginCollectionSharingActionIdV1
    | ArtifactFolderActionIdV1 | SharedArtifactFolderActionIdV1 | ProfileActionIdV1 | ProviderActionIdV1 | RemoteHostActionIdV1 | HomeRuntimeActionIdV1 | ProjectActionIdV1 | WorkflowEffectActionIdV1 | UsageSourceActionId | AutomationOccurrenceActionId
    | typeof PRESENT_USER_TEAM_CREDENTIAL_ACTION_ID
    ? never
    : TSpec
  : never;

type NonRuntimeDirectActionSpecDefinition = NonRuntimeActionSpecDefinition<
  DirectActionSpecDefinition
>;

type RuntimeActionSpecDefinition = {
  [TActionId in RuntimeActionIdV1]: CanonicalActionSchemaDefinition<
    TActionId,
    (typeof RUNTIME_ACTION_INPUT_SCHEMAS)[TActionId],
    (typeof RUNTIME_ACTION_OUTPUT_SCHEMAS)[TActionId]
  >;
}[RuntimeActionIdV1];

type PluginDevLoopActionSpecDefinition = {
  [TActionId in PluginDevLoopActionIdV1]: CanonicalActionSchemaDefinition<
    TActionId,
    (typeof PluginDevLoopActionInputSchemas)[TActionId],
    (typeof PluginDevLoopActionOutputSchemas)[TActionId]
  >;
}[PluginDevLoopActionIdV1];

type PluginSettingsAdministrationActionSpecDefinition = {
  [TActionId in PluginSettingsAdministrationActionIdV1]: CanonicalActionSchemaDefinition<
    TActionId,
    (typeof PluginSettingsAdministrationActionInputSchemasV1)[TActionId],
    typeof PluginSettingsAdministrationActionOutputV1Schema
  > & (TActionId extends `plugins.settings.secret.${'bind' | 'unbind' | 'delete'}`
    ? Readonly<{ surfaces: Readonly<{ api: false }> }> : unknown);
}[PluginSettingsAdministrationActionIdV1];

type PluginPermissionGrantPluginBoundActionId = keyof typeof PLUGIN_PERMISSION_GRANT_PLUGIN_INPUT_SCHEMAS;
type PluginPermissionGrantPluginBoundActionSpecDefinition = {
  [TActionId in PluginPermissionGrantPluginBoundActionId]: CanonicalActionSchemaDefinition<
    TActionId,
    (typeof PluginPermissionGrantActionInputSchemasV1)[TActionId],
    (typeof PluginPermissionGrantActionOutputSchemasV1)[TActionId],
    Readonly<{
      plugin: Readonly<{
        inputSchema: (typeof PLUGIN_PERMISSION_GRANT_PLUGIN_INPUT_SCHEMAS)[TActionId];
      }>;
    }>
  >;
}[PluginPermissionGrantPluginBoundActionId];
type PluginPermissionGrantUnboundActionId = Exclude<
  PluginPermissionGrantActionIdV1,
  PluginPermissionGrantPluginBoundActionId
>;
type PluginPermissionGrantUnboundActionSpecDefinition = {
  [TActionId in PluginPermissionGrantUnboundActionId]: CanonicalActionSchemaDefinition<
    TActionId,
    (typeof PluginPermissionGrantActionInputSchemasV1)[TActionId],
    (typeof PluginPermissionGrantActionOutputSchemasV1)[TActionId]
  >;
}[PluginPermissionGrantUnboundActionId];
type PluginPermissionGrantActionSpecDefinition =
  | PluginPermissionGrantPluginBoundActionSpecDefinition
  | PluginPermissionGrantUnboundActionSpecDefinition;

type PluginReviewCommentActionSpecDefinition = {
  [TActionId in ReviewCommentActionIdV1]: CanonicalActionSchemaDefinition<
    TActionId,
    (typeof ReviewCommentActionInputSchemasV1)[TActionId],
    (typeof ReviewCommentActionOutputSchemasV1)[TActionId]
  >;
}[ReviewCommentActionIdV1];

type PluginWebhookActionSpecDefinition = {
  [TActionId in PluginWebhookActionIdV1]: CanonicalActionSchemaDefinition<
    TActionId,
    (typeof PluginWebhookActionInputSchemasV1)[TActionId],
    (typeof PluginWebhookActionOutputSchemasV1)[TActionId]
  >;
}[PluginWebhookActionIdV1];

type PluginAutomationEventActionSpecDefinition = {
  [TActionId in AutomationEventActionIdV1]: CanonicalActionSchemaDefinition<
    TActionId,
    (typeof AutomationEventActionInputSchemasV1)[TActionId],
    (typeof AutomationEventActionOutputSchemasV1)[TActionId]
  >;
}[AutomationEventActionIdV1];

type AutomationOccurrenceActionSpecDefinition = {
  [Id in AutomationOccurrenceActionId]: CanonicalActionSchemaDefinition<Id,
    (typeof AutomationOccurrenceInputSchemas)[Id], (typeof AutomationOccurrenceOutputSchemas)[Id]>;
}[AutomationOccurrenceActionId];

type PluginAutomationConversationActionSpecDefinition = {
  [TActionId in AutomationConversationActionIdV1]: CanonicalActionSchemaDefinition<
    TActionId,
    (typeof AutomationConversationActionInputSchemasV1)[TActionId],
    (typeof AutomationConversationActionOutputSchemasV1)[TActionId]
  >;
}[AutomationConversationActionIdV1];

type MachinePoolActionSpecDefinition = {
  [TActionId in MachinePoolActionIdV1]: CanonicalActionSchemaDefinition<
    TActionId,
    (typeof MachinePoolActionInputSchemasV1)[TActionId],
    (typeof MachinePoolActionOutputSchemasV1)[TActionId]
  >;
}[MachinePoolActionIdV1];

type MachinePresetActionSpecDefinition = {
  [Id in MachinePresetActionIdV1]: CanonicalActionSchemaDefinition<Id,
    (typeof MachinePresetActionInputSchemasV1)[Id], (typeof MachinePresetActionOutputSchemasV1)[Id]>;
}[MachinePresetActionIdV1];

type ManagedMachineActionSpecDefinition = {
  [TActionId in ManagedMachineActionIdV1]: CanonicalActionSchemaDefinition<
    TActionId,
    (typeof ManagedMachineActionInputSchemasV1)[TActionId],
    (typeof ManagedMachineActionResultSchemasV1)[TActionId]
  >;
}[ManagedMachineActionIdV1];

type ProjectWorkerActionSpecDefinition = {
  [TActionId in ProjectWorkerActionIdV1]: CanonicalActionSchemaDefinition<
    TActionId,
    (typeof ProjectWorkerActionInputSchemasV1)[TActionId],
    (typeof ProjectWorkerActionOutputSchemasV1)[TActionId]
  >;
}[ProjectWorkerActionIdV1];

type ActionOperationActionSpecDefinition = (CanonicalActionSchemaDefinition<
  'action.operations.list', typeof ActionOperationListActionInputV1Schema,
  (typeof ActionOperationActionOutputSchemasV1)['action.operations.list'],
  Readonly<{ plugin: Readonly<{ inputSchema: typeof ActionOperationListPluginInputV1Schema }> }>
> & Readonly<{ surfaceBindings: Readonly<{ plugin: Readonly<{ inputSchema: typeof ActionOperationListPluginInputV1Schema }> }> }>) | {
  [TActionId in Exclude<ActionOperationActionIdV1, 'action.operations.list'>]: CanonicalActionSchemaDefinition<
    TActionId,
    (typeof ActionOperationActionInputSchemasV1)[TActionId],
    (typeof ActionOperationActionOutputSchemasV1)[TActionId]
  >;
}[Exclude<ActionOperationActionIdV1, 'action.operations.list'>];

type EphemeralRunnerActionSpecDefinition = {
  [TActionId in EphemeralRunnerActionIdV1]: CanonicalActionSchemaDefinition<
    TActionId,
    (typeof EphemeralRunnerActionInputSchemasV1)[TActionId],
    (typeof EphemeralRunnerActionOutputSchemasV1)[TActionId]
  >;
}[EphemeralRunnerActionIdV1];

type WorkBoardActionSpecDefinition = {
  [TActionId in WorkBoardActionIdV1]: CanonicalActionSchemaDefinition<
    TActionId,
    (typeof WorkBoardActionInputSchemasV1)[TActionId],
    (typeof WorkBoardActionOutputSchemasV1)[TActionId]
  >;
}[WorkBoardActionIdV1];

type RoleActionSpecDefinition = {
  [TActionId in RoleActionIdV1]: CanonicalActionSchemaDefinition<
    TActionId,
    (typeof RoleActionTargetInputSchemasV1)[TActionId],
    (typeof RoleActionOutputSchemasV1)[TActionId]
  >;
}[RoleActionIdV1];

type ArtifactAccessActionSpecDefinition = {
  [TActionId in ArtifactAccessActionIdV1]: CanonicalActionSchemaDefinition<
    TActionId,
    (typeof ArtifactAccessActionInputSchemasV1)[TActionId],
    (typeof ArtifactAccessActionOutputSchemasV1)[TActionId],
    never,
    (typeof ARTIFACT_ACCESS_ACTION_SPECS)[number]['requiredAuthority']
  >;
}[ArtifactAccessActionIdV1];

type ArtifactActionSpecDefinition = {
  [TActionId in ArtifactActionIdV1]: CanonicalActionSchemaDefinition<
    TActionId,
    (typeof ArtifactActionInputSchemasV1)[TActionId],
    (typeof ArtifactActionOutputSchemasV1)[TActionId],
    never,
    (typeof ARTIFACT_ACTION_SPECS)[number]['requiredAuthority']
  >;
}[ArtifactActionIdV1];

type SocialScheduledPostActionSpecDefinition = {
  [Id in SocialScheduledPostActionIdV1]: CanonicalActionSchemaDefinition<Id,
    (typeof SocialScheduledPostActionInputSchemasV1)[Id],
    (typeof SocialScheduledPostActionOutputSchemasV1)[Id], never, 'account_automation'>;
}[SocialScheduledPostActionIdV1];

type BotTemplateActionSpecDefinition = {
  [Id in BotTemplateActionIdV1]: CanonicalActionSchemaDefinition<Id,
    (typeof BotTemplateActionInputSchemasV1)[Id], (typeof BotTemplateActionOutputSchemasV1)[Id], never, 'account_automation'>;
}[BotTemplateActionIdV1];

type SettingsDeclarationActionSpecDefinition = {
  [TActionId in SettingsDeclarationActionIdV1]: CanonicalActionSchemaDefinition<
    TActionId,
    (typeof SettingsDeclarationActionInputSchemasV1)[TActionId],
    (typeof SettingsDeclarationActionOutputSchemasV1)[TActionId]
  >;
}[SettingsDeclarationActionIdV1];

type ActionPolicyActionSpecDefinition = {
  [Id in ActionPolicyActionId]: CanonicalActionSchemaDefinition<Id,
    (typeof ActionPolicyInputSchemas)[Id], (typeof ActionPolicyOutputSchemas)[Id], never,
    Id extends 'actions.policy.get' ? 'account_automation' : 'present_user'>;
}[ActionPolicyActionId];

type WorkspaceActionSpecDefinition = {
  [TActionId in WorkspaceActionId]: CanonicalActionSchemaDefinition<
    TActionId,
    (typeof WORKSPACE_ACTION_INPUT_SCHEMAS)[TActionId],
    (typeof WORKSPACE_ACTION_OUTPUT_SCHEMAS)[TActionId]
  >;
}[WorkspaceActionId];

type ProjectDefinitionActionSpecDefinition = {
  [Id in ProjectDefinitionActionId]: CanonicalActionSchemaDefinition<Id,
    (typeof PROJECT_DEFINITION_ACTION_INPUT_SCHEMAS)[Id], (typeof PROJECT_DEFINITION_ACTION_OUTPUT_SCHEMAS)[Id]>;
}[ProjectDefinitionActionId];

type WidgetInstanceActionSpecDefinition = {
  [TActionId in WidgetInstanceActionIdV1]: CanonicalActionSchemaDefinition<
    TActionId,
    (typeof WidgetInstanceActionInputSchemasV1)[TActionId],
    (typeof WidgetInstanceActionOutputSchemasV1)[TActionId],
    never,
    (typeof WIDGET_INSTANCE_ACTION_SPECS_V1)[number]['requiredAuthority']
  >;
}[WidgetInstanceActionIdV1];

type WidgetDefinitionActionSpecDefinition = {
  [TActionId in WidgetDefinitionActionIdV1]: CanonicalActionSchemaDefinition<
    TActionId,
    (typeof WidgetDefinitionActionInputSchemasV1)[TActionId],
    (typeof WidgetDefinitionActionOutputSchemasV1)[TActionId],
    never,
    (typeof WIDGET_DEFINITION_ACTION_SPECS_V1)[number]['requiredAuthority']
  >;
}[WidgetDefinitionActionIdV1];

type WidgetLayoutFragmentActionSpecDefinition = {
  [Id in WidgetLayoutFragmentActionIdV1]: CanonicalActionSchemaDefinition<Id,
    (typeof WidgetLayoutFragmentActionInputSchemasV1)[Id], (typeof WidgetLayoutFragmentActionOutputSchemasV1)[Id],
    never, (typeof WIDGET_LAYOUT_FRAGMENT_ACTION_SPECS_V1)[number]['requiredAuthority']>;
}[WidgetLayoutFragmentActionIdV1];

type SessionTerminalActionSpecDefinition = {
  [TActionId in SessionTerminalActionId]: CanonicalActionSchemaDefinition<
    TActionId,
    (typeof SESSION_TERMINAL_ACTION_INPUT_SCHEMAS)[TActionId],
    (typeof SESSION_TERMINAL_ACTION_OUTPUT_SCHEMAS)[TActionId]
  >;
}[SessionTerminalActionId];

type MachineTerminalActionSpecDefinition = {
  [TActionId in MachineTerminalActionId]: CanonicalActionSchemaDefinition<
    TActionId,
    (typeof MACHINE_TERMINAL_ACTION_INPUT_SCHEMAS)[TActionId],
    (typeof MACHINE_TERMINAL_ACTION_OUTPUT_SCHEMAS)[TActionId]
  >;
}[MachineTerminalActionId];

type ScmGitActionSpecDefinition = (typeof SCM_GIT_ACTION_SPECS)[number];

type WorkflowActionSpecDefinition = {
  [TActionId in WorkflowActionIdV1]: CanonicalActionSchemaDefinition<
    TActionId,
    (typeof WorkflowActionInputSchemasV1)[TActionId],
    (typeof WorkflowActionOutputSchemasV1)[TActionId],
    never,
    'account_automation'
  >;
}[WorkflowActionIdV1];

type TeamCredentialActionSpecDefinition = {
  [TActionId in TeamCredentialActionIdV1]: CanonicalActionSchemaDefinition<
    TActionId,
    (typeof TEAM_CREDENTIAL_ACTION_INPUT_SCHEMAS_V1)[TActionId],
    (typeof TEAM_CREDENTIAL_ACTION_OUTPUT_SCHEMAS_V1)[TActionId],
    never,
    TActionId extends typeof PRESENT_USER_TEAM_CREDENTIAL_ACTION_ID ? 'present_user' : 'account_automation'
  >;
}[TeamCredentialActionIdV1];

type SharedSavedSecretActionSpecDefinition = {
  [TActionId in SharedSavedSecretActionIdV1]: CanonicalActionSchemaDefinition<
    TActionId,
    (typeof SHARED_SAVED_SECRET_ACTION_INPUT_SCHEMAS_V1)[TActionId],
    (typeof SHARED_SAVED_SECRET_ACTION_OUTPUT_SCHEMAS_V1)[TActionId]
  >;
}[SharedSavedSecretActionIdV1];

type ManagedGitHubAppActionSpecDefinition = {
  [TActionId in ManagedGitHubAppActionIdV1]: CanonicalActionSchemaDefinition<
    TActionId,
    (typeof MANAGED_GITHUB_APP_ACTION_INPUT_SCHEMAS_V1)[TActionId],
    (typeof MANAGED_GITHUB_APP_ACTION_OUTPUT_SCHEMAS_V1)[TActionId],
    never,
    TActionId extends 'identity.githubApps.list' | 'identity.githubApps.cloneSources.list' ? 'account_automation' : 'present_user'
  >;
}[ManagedGitHubAppActionIdV1];

type ManagedIdentityProviderActionSpecDefinition = {
  [TActionId in ManagedIdentityProviderActionIdV1]: CanonicalActionSchemaDefinition<
    TActionId,
    (typeof MANAGED_IDENTITY_PROVIDER_ACTION_INPUT_SCHEMAS_V1)[TActionId],
    (typeof MANAGED_IDENTITY_PROVIDER_ACTION_OUTPUT_SCHEMAS_V1)[TActionId],
    never,
    ManagedIdentityProviderRequiredAuthority<TActionId>
  >;
}[ManagedIdentityProviderActionIdV1];

/**
 * Account Security rows are authored together above, but their shared map
 * deliberately widens to `PreNormalizedActionSpec` while it attaches the
 * common surface metadata. Keep the public/plugin author maps exact by
 * projecting their wire schemas here rather than letting that implementation
 * detail degrade their inputs and results to `unknown`.
 */
type AccountSecurityActionSpecDefinition =
  | CanonicalActionSchemaDefinition<
      'account.plugins.data.erase',
      typeof PluginAccountDataEraseActionInputV1Schema,
      typeof PluginAccountDataEraseActionOutputV1Schema
    >
  | CanonicalActionSchemaDefinition<
      'account.sessions.signOutEverywhere',
      typeof AccountSessionsSignOutEverywhereActionInputV1Schema,
      typeof AccountSessionsSignOutEverywhereActionOutputV1Schema
    >
  | CanonicalActionSchemaDefinition<
      'account.encryption.automationTemplates.recover',
      typeof AccountEncryptionAutomationTemplatesRecoverInputV1Schema,
      typeof AccountEncryptionAutomationTemplatesRecoverResultV1Schema
    >
  | CanonicalActionSchemaDefinition<
      'account.encryption.historicalKey.forget',
      typeof AccountHistoricalEncryptionKeyForgetInputV1Schema,
      typeof AccountHistoricalEncryptionKeyForgetResultV1Schema
    >
  | CanonicalActionSchemaDefinition<
      'account.encryption.hostedWorkflows.set',
      typeof AutomationV3HostedEscrowSettingSchema,
      typeof AutomationV3HostedEscrowSettingSchema
    >
  | CanonicalActionSchemaDefinition<
      'account.identity.connect',
      typeof AccountIdentityConnectActionInputV1Schema,
      typeof AccountIdentityConnectActionOutputV1Schema
    >
  | CanonicalActionSchemaDefinition<
      'account.identity.disconnect',
      typeof AccountIdentityDisconnectActionInputV1Schema,
      typeof AccountIdentityDisconnectActionOutputV1Schema
    >
  | CanonicalActionSchemaDefinition<
      'account.security.get',
      typeof AccountSecurityGetRequestV1Schema,
      typeof AccountSecurityGetResponseV1Schema
    >
  | CanonicalActionSchemaDefinition<
      'account.password.enroll',
      typeof AccountPasswordEnrollRequestV1Schema,
      typeof AccountPasswordMutationResponseV1Schema
    >
  | CanonicalActionSchemaDefinition<
      'account.password.change',
      typeof AccountPasswordChangeRequestV1Schema,
      typeof AccountPasswordMutationResponseV1Schema
    >
  | CanonicalActionSchemaDefinition<
      'account.password.remove',
      typeof AccountPasswordRemoveRequestV1Schema,
      typeof AccountPasswordMutationResponseV1Schema
    >
  | CanonicalActionSchemaDefinition<
      'account.email.change.request',
      typeof AccountEmailChangeRequestV1Schema,
      typeof AccountEmailChangeRequestResponseV1Schema
    >;

export type CanonicalActionSpecDefinition =
  | (typeof DOC_COLLABORATION_ACTION_SPECS_V1)[number]
  | (typeof CAPABILITY_RULES_ACTION_SPECS_V1)[number]
  | (typeof SESSION_CAPABILITIES_ACTION_SPECS_V1)[number]
  | (typeof SESSION_TOOLS_ACTION_SPECS_V1)[number]
  | (typeof SKILL_ACTION_SPECS_V1)[number]
  | (typeof ACCOUNT_LIFECYCLE_ACTION_SPECS)[number]
  | (typeof AUTOMATION_PREFERRED_SLOT_ACTION_SPECS)[number]
  | (typeof MEMORY_DOCUMENT_ACTION_SPECS_V1)[number]
  | { [Id in PluginExecutionOriginActionId]: CanonicalActionSchemaDefinition<Id,
      (typeof PluginExecutionOriginActionInputSchemas)[Id], (typeof PluginExecutionOriginActionOutputSchemas)[Id], never, 'account_automation'>
    }[PluginExecutionOriginActionId]
  | { [Id in NpmRegistryProfileActionIdV1]: CanonicalActionSchemaDefinition<Id,
      (typeof NpmRegistryProfileActionInputSchemasV1)[Id], (typeof NpmRegistryProfileActionOutputSchemasV1)[Id], never, 'account_automation'>
    }[NpmRegistryProfileActionIdV1]
  | { [Id in PluginCollectionSharingActionIdV1]: CanonicalActionSchemaDefinition<Id,
      (typeof PluginCollectionSharingActionInputSchemasV1)[Id], (typeof PluginCollectionSharingActionOutputSchemasV1)[Id], never, 'account_automation'>
    }[PluginCollectionSharingActionIdV1]
  | { [Id in PluginAccountAdministrationActionId]: CanonicalActionSchemaDefinition<Id,
      (typeof PluginAccountAdministrationActionInputSchemas)[Id], (typeof PluginAccountAdministrationActionOutputSchemas)[Id], never, 'account_automation'>
    }[PluginAccountAdministrationActionId]
  | CanonicalActionSchemaDefinition<typeof PLUGIN_AVAILABILITY_INTENT_READ_ACTION_ID,
      typeof PluginAvailabilityIntentReadActionInputV1Schema, typeof PluginAvailabilityIntentReadActionOutputV1Schema,
      never, 'account_automation'>
  | { [Id in HomeRuntimeActionIdV1]: CanonicalActionSchemaDefinition<Id,
      (typeof HOME_RUNTIME_ACTION_INPUT_SCHEMAS_V1)[Id], (typeof HOME_RUNTIME_ACTION_OUTPUT_SCHEMAS_V1)[Id], never, 'account_automation'>
    }[HomeRuntimeActionIdV1]
  | (typeof USAGE_ACTION_SPECS)[number]
  | (typeof USAGE_COACH_ACTION_SPECS)[number]
  | (typeof COPIED_STOCK_MEDIA_ACTION_SPECS_V1)[number]
  | (typeof UNSPLASH_MEDIA_ACTION_SPECS_V1)[number]
  | { [Id in UsageSourceActionId]: CanonicalActionSchemaDefinition<Id,
      (typeof USAGE_SOURCE_ACTION_INPUT_SCHEMAS)[Id],
      (typeof USAGE_SOURCE_ACTION_OUTPUT_SCHEMAS)[Id]> }[UsageSourceActionId]
  | { [Id in McpServerActionIdV1]: CanonicalActionSchemaDefinition<Id,
      (typeof MCP_SERVER_ACTION_INPUT_SCHEMAS_V1)[Id], (typeof MCP_SERVER_ACTION_OUTPUT_SCHEMAS_V1)[Id], never, 'account_automation'>
    }[McpServerActionIdV1]
  | { [Id in RemoteHostActionIdV1]: CanonicalActionSchemaDefinition<Id,
      (typeof REMOTE_HOST_ACTION_INPUT_SCHEMAS_V1)[Id], (typeof REMOTE_HOST_ACTION_OUTPUT_SCHEMAS_V1)[Id], never, 'account_automation'>
    }[RemoteHostActionIdV1]
  | { [Id in ArtifactFolderActionIdV1]: CanonicalActionSchemaDefinition<Id,
      (typeof ARTIFACT_FOLDER_ACTION_INPUT_SCHEMAS_V1)[Id], (typeof ARTIFACT_FOLDER_ACTION_OUTPUT_SCHEMAS_V1)[Id], never, 'account_automation'>
    }[ArtifactFolderActionIdV1]
  | SharedArtifactFolderActionSpecDefinition
  | { [Id in ProfileActionIdV1]: CanonicalActionSchemaDefinition<Id,
      (typeof PROFILE_ACTION_INPUT_SCHEMAS_V1)[Id], (typeof PROFILE_ACTION_OUTPUT_SCHEMAS_V1)[Id], never, 'account_automation'>
    }[ProfileActionIdV1]
  | { [Id in ProviderActionIdV1]: CanonicalActionSchemaDefinition<Id,
      (typeof PROVIDER_ACTION_INPUT_SCHEMAS_V1)[Id], (typeof PROVIDER_ACTION_OUTPUT_SCHEMAS_V1)[Id], never, 'account_automation'>
    }[ProviderActionIdV1]
  | { [Id in ProjectActionIdV1]: CanonicalActionSchemaDefinition<Id,
      (typeof PROJECT_ACTION_INPUT_SCHEMAS_V1)[Id], (typeof PROJECT_ACTION_OUTPUT_SCHEMAS_V1)[Id]>
    }[ProjectActionIdV1]
  | { [Id in WorkflowEffectActionIdV1]: CanonicalActionSchemaDefinition<Id,
      (typeof WorkflowEffectActionInputSchemasV1)[Id], (typeof WorkflowEffectActionOutputSchemasV1)[Id]>
    }[WorkflowEffectActionIdV1]
  | { [Id in VoiceConversationActionId]: CanonicalActionSchemaDefinition<Id,
      (typeof VoiceConversationActionInputSchemas)[Id], (typeof VoiceConversationActionOutputSchemas)[Id]>
    }[VoiceConversationActionId]
  | (typeof COMPOSER_INGRESS_ACTION_SPECS)[number]
  | (typeof MEDIA_ANNOTATION_ACTION_SPECS)[number]
  | (typeof WORKFLOW_AUTHORING_ACTION_SPECS)[number]
  | (typeof WORKFLOW_DIAGNOSTIC_ACTION_SPECS)[number]
  | { [Id in NotificationConfigurationActionId]: CanonicalActionSchemaDefinition<Id,
      (typeof NotificationConfigurationActionInputSchemas)[Id], (typeof NotificationConfigurationActionOutputSchemas)[Id]>
    }[NotificationConfigurationActionId]
  | { [Id in AppUpdateActionId]: CanonicalActionSchemaDefinition<Id,
      (typeof AppUpdateActionInputSchemas)[Id], (typeof AppUpdateActionOutputSchemas)[Id]>
    }[AppUpdateActionId]
  | { [Id in UpdatesActionId]: CanonicalActionSchemaDefinition<Id,
      (typeof UpdatesActionInputSchemas)[Id], (typeof UpdatesActionOutputSchemas)[Id]>
    }[UpdatesActionId]
  | { [Id in ThemeActionId]: CanonicalActionSchemaDefinition<Id,
      (typeof ThemeActionInputSchemas)[Id], (typeof ThemeActionOutputSchemas)[Id], never, 'account_automation'>
    }[ThemeActionId]
  | SessionTerminalActionSpecDefinition
  | { [Id in SessionWorkspaceReturnActionIdV1]: CanonicalActionSchemaDefinition<Id,
      (typeof SESSION_WORKSPACE_RETURN_INPUT_SCHEMAS_V1)[Id], (typeof SESSION_WORKSPACE_RETURN_OUTPUT_SCHEMAS_V1)[Id]>
    }[SessionWorkspaceReturnActionIdV1]
  | { [Id in SessionAgentTransitionActionId]: CanonicalActionSchemaDefinition<Id,
      (typeof SESSION_AGENT_TRANSITION_ACTION_INPUT_SCHEMAS)[Id], (typeof SESSION_AGENT_TRANSITION_ACTION_OUTPUT_SCHEMAS)[Id]>
    }[SessionAgentTransitionActionId]
  | MachineTerminalActionSpecDefinition
  | WorkspaceActionSpecDefinition
  | ProjectDefinitionActionSpecDefinition
  | WidgetInstanceActionSpecDefinition
  | WidgetDefinitionActionSpecDefinition
  | WidgetLayoutFragmentActionSpecDefinition
  | (typeof SCOPE_ACTION_SPECS)[number]
  | (typeof DIAGNOSTICS_ACTION_SPECS)[number]
  | (typeof COMMAND_PALETTE_ACTION_SPECS)[number]
  | (typeof FIND_ACTION_SPECS)[number]
  | (typeof PROMPT_PICKER_ACTION_SPECS)[number]
  | (typeof SESSION_MESSAGE_PIN_ACTION_SPECS)[number]
  | (typeof PROMPT_INVOCATION_CREATE_ACTION_SPECS)[number]
  | (typeof SESSION_PENDING_NEXT_ACTION_SPECS)[number]
  | SessionPendingCustodyActionSpecDefinition
  | SettingsDeclarationActionSpecDefinition
  | ActionPolicyActionSpecDefinition
  | WorkBoardActionSpecDefinition
  | ArtifactAccessActionSpecDefinition
  | ArtifactActionSpecDefinition
  | SocialScheduledPostActionSpecDefinition
  | BotTemplateActionSpecDefinition
  | RoleActionSpecDefinition
  | ScmGitActionSpecDefinition
  | NonRuntimeDirectActionSpecDefinition
  | RuntimeActionSpecDefinition
  | PluginDevLoopActionSpecDefinition
  | PluginSettingsAdministrationActionSpecDefinition
  | PluginPermissionGrantActionSpecDefinition
  | PluginReviewCommentActionSpecDefinition
  | PluginWebhookActionSpecDefinition
  | PluginAutomationEventActionSpecDefinition
  | AutomationOccurrenceActionSpecDefinition
  | PluginAutomationConversationActionSpecDefinition
  | MachinePoolActionSpecDefinition
  | MachinePresetActionSpecDefinition
  | ManagedMachineActionSpecDefinition
  | ProjectWorkerActionSpecDefinition
  | ActionOperationActionSpecDefinition
  | EphemeralRunnerActionSpecDefinition
  | WorkflowActionSpecDefinition
  | TeamCredentialActionSpecDefinition
  | SharedSavedSecretActionSpecDefinition
  | ManagedGitHubAppActionSpecDefinition
  | ManagedIdentityProviderActionSpecDefinition
  | AccountSecurityActionSpecDefinition;

// Index the family union once instead of distributing Extract over the whole
// catalog again for every input, result and surface projection.
type CanonicalActionSpecBucketsById = {
  [TSpec in CanonicalActionSpecDefinition as TSpec['id']]: TSpec;
};
type CanonicalActionSpecById = {
  [TActionId in keyof CanonicalActionSpecBucketsById]: Extract<
    CanonicalActionSpecBucketsById[TActionId],
    Readonly<{ id: TActionId }>
  >;
};

/** Host-private dispatch consumes parsed domain values across every Action surface. */
export type AdmittedActionInputById = Readonly<{
  [Id in keyof CanonicalActionSpecById]: z.output<CanonicalActionSpecById[Id]['inputSchema']>;
}>;

type ResultRequiredActionId = {
  // Schema-only family projections widen approval; check every potentially required result.
  [Id in keyof CanonicalActionSpecBucketsById]: 'required' extends CanonicalActionSpecBucketsById[Id]['approval']['result'] ? Id : never;
}[keyof CanonicalActionSpecBucketsById];
type ResultRequiredActionsWithoutSchema = {
  [TActionId in ResultRequiredActionId]: CanonicalActionSpecBucketsById[TActionId] extends Readonly<{
    outputSchema: z.ZodMiniType;
  }> ? never : TActionId;
}[ResultRequiredActionId];
type ResultRequiredActionsMustHaveSchema = AssertNever<ResultRequiredActionsWithoutSchema>;

type DeclaredApiExcludedActionId = {
  [Id in keyof CanonicalActionSpecBucketsById]: CanonicalActionSpecBucketsById[Id] extends Readonly<{
    surfaces: Readonly<{ api: false }>;
  }> ? Id : never;
}[keyof CanonicalActionSpecBucketsById];

export type PublicActionId = Exclude<SignedRootActionId,
  PluginProvenanceOnlyActionId | DeclaredApiExcludedActionId | UnbackedRuntimeActionId>;

export type PluginInvocableActionSpecDefinition = Extract<
  CanonicalActionSpecBucketsById[PluginInvocableActionId],
  Readonly<{ id: PluginInvocableActionId }>
>;

/**
 * Public Action descriptor shape narrowed to the exact trusted-Plugin Action
 * census. Build this from the explicit descriptor contract rather than the
 * passthrough Zod inference: the latter carries a string index signature, and
 * applying `Omit` to it erases the useful property types to `unknown`.
 * Host surface transforms, execution routing, and caller-authority policy are
 * deliberately absent: authors consume the normalized descriptor and invoke
 * Actions through the service rather than participating in host dispatch.
 */
export type PluginInvocableActionSpec = Readonly<{
  id: PluginInvocableActionId;
  title: ParsedActionSpec['title'];
  confirmVerb?: ParsedActionSpec['confirmVerb'];
  irreversible?: ParsedActionSpec['irreversible'];
  permissionChanging?: ParsedActionSpec['permissionChanging'];
  description?: ParsedActionSpec['description'];
  safety: ParsedActionSpec['safety'];
  approval: ParsedActionSpec['approval'];
  placements: ActionUiPlacement[];
  slash?: ParsedActionSpec['slash'];
  bindings?: ParsedActionSpec['bindings'];
  outputSchema?: ParsedActionSpec['outputSchema'];
  sideEffectClass?: ParsedActionSpec['sideEffectClass'];
  returnsContent?: ParsedActionSpec['returnsContent'];
  examples?: ParsedActionSpec['examples'];
  prompting?: ParsedActionSpec['prompting'];
  toolExposure?: ParsedActionSpec['toolExposure'];
  contextualDefaults?: ParsedActionSpec['contextualDefaults'];
  sessionTarget?: ParsedActionSpec['sessionTarget'];
  operation?: ParsedActionSpec['operation'];
  requiredAuthority: ActionRequiredAuthority;
  executionPlacement: ActionExecutionPlacement;
  surfaces: ParsedActionSpec['surfaces'];
  inputSchema: ParsedActionSpec['inputSchema'];
  inputHints?: ParsedActionSpec['inputHints'];
}>;

type PluginActionSpecForId<TActionId extends PluginInvocableActionId> = CanonicalActionSpecById[TActionId];

// Preserve each row's exact input/output while dynamic catalog lookups consume
// the parser interface, not a union of hundreds of Zod implementation classes.
type ActionSchemaCarriersById<TSchemas> = Readonly<{
  [TActionId in keyof TSchemas]: z.ZodMiniType<z.output<TSchemas[TActionId]>, z.input<TSchemas[TActionId]>>;
}>;

/** Canonical type projection consumed by the public DTO generator as well as schema maps. */
export type WithClientRoutingInput<Id extends ActionId, Input> = Id extends ClientRoutedActionId
  ? CanonicalActionSpecById[Id] extends Readonly<{ requireClientId: true }>
    ? Input & { clientId: string }
    : Input & { clientId?: string }
  : Input;
type WithClientRoutingSchema<Id extends ActionId, Schema extends z.ZodMiniType> =
  z.ZodMiniType<WithClientRoutingInput<Id, z.output<Schema>>, WithClientRoutingInput<Id, z.input<Schema>>>;
type PluginActionInputSchemaById = Readonly<{
  [Id in PluginInvocableActionId]: WithClientRoutingSchema<Id, PluginActionDomainInputSchemaById[Id]>;
}>;

export type PluginActionInputById = Readonly<{
  [TActionId in PluginInvocableActionId]: z.input<PluginActionInputSchemaById[TActionId]>;
}>;

export type PluginActionResultById = Readonly<{
  [TActionId in PluginInvocableActionId]: z.output<PluginActionOutputSchemaById[TActionId]>;
}>;

type PluginActionDomainInputSchemaById = Readonly<{
  [TActionId in PluginInvocableActionId]: TActionId extends TeamCredentialActionIdV1
    ? (typeof TEAM_CREDENTIAL_ACTION_INPUT_SCHEMAS_V1)[TActionId]
    : TActionId extends SharedSavedSecretActionIdV1
      ? (typeof SHARED_SAVED_SECRET_ACTION_INPUT_SCHEMAS_V1)[TActionId]
    : PluginActionSpecForId<TActionId> extends Readonly<{
    surfaceBindings: Readonly<{ plugin: Readonly<{ inputSchema: infer TInputSchema extends z.ZodMiniType }> }>;
  }>
    ? TInputSchema
    : PluginActionSpecForId<TActionId>['inputSchema'];
}>;

type PluginActionOutputSchemaById = Readonly<{
  [TActionId in PluginInvocableActionId]: TActionId extends TeamCredentialActionIdV1
    ? (typeof TEAM_CREDENTIAL_ACTION_OUTPUT_SCHEMAS_V1)[TActionId]
    : TActionId extends SharedSavedSecretActionIdV1
      ? (typeof SHARED_SAVED_SECRET_ACTION_OUTPUT_SCHEMAS_V1)[TActionId]
    : PluginActionSpecForId<TActionId> extends Readonly<{
    surfaceBindings: Readonly<{ plugin: Readonly<{ outputSchema: infer TOutputSchema extends z.ZodMiniType }> }>;
  }>
    ? TOutputSchema
    : PluginActionSpecForId<TActionId> extends Readonly<{
      outputSchema: infer TOutputSchema extends z.ZodMiniType;
    }>
      ? TOutputSchema
      : never;
}>;

// Catalog/type correspondence is checked by pluginActionDtoCorrespondence.ts,
// outside prerequisite compilation. Keep the runtime schema carriers exact here.
type AssertTrue<T extends true> = T;
type IsTypeEqual<TLeft, TRight> = (
  <T>() => T extends TLeft ? 1 : 2
) extends (
  <T>() => T extends TRight ? 1 : 2
) ? true : false;
// This single-row binding references private admission schemas and does not
// instantiate the catalog-wide maps. The full correspondence gate checks all rows.
type PluginSessionMessageInputMustRemainAdmissionOnly = AssertTrue<IsTypeEqual<
  PluginActionInputById['session.message.send'],
  z.input<typeof SessionSendMessagePluginInputV1Schema>
>>;

function createPluginInvocableActionSpecs() {
  return ACTION_SPECS_WITH_PUBLIC_EXPOSURE.filter(
  (spec): spec is NormalizedActionSpec & Readonly<{
    surfaces: NormalizedActionSpec['surfaces'] & Readonly<{ plugin: true }>;
    outputSchema: z.ZodMiniType;
  }> => (
    spec.surfaces.plugin === true && spec.outputSchema !== undefined
  ),
);
}

const PLUGIN_INVOCABLE_ACTION_SPECS: ReturnType<typeof createPluginInvocableActionSpecs> = lazyActionSpecArray(createPluginInvocableActionSpecs);

function projectPluginActionInputSchemas(
  specs: readonly ActionSpecWithoutApproval[],
): ActionSchemaCarriersById<PluginActionInputSchemaById>;
function projectPluginActionInputSchemas(
  specs: readonly ActionSpecWithoutApproval[],
): object {
  return Object.freeze(Object.fromEntries(
    specs.map((spec) => {
    const surfaceBindings = 'surfaceBindings' in spec
      ? spec.surfaceBindings
      : undefined;
    const pluginBinding = surfaceBindings && 'plugin' in surfaceBindings
      ? surfaceBindings.plugin
      : undefined;
    return [spec.id, pluginBinding?.inputSchema ?? spec.inputSchema];
    }),
  ));
}

function projectPluginActionOutputSchemas(
  specs: readonly ActionSpecWithoutApproval[],
): ActionSchemaCarriersById<PluginActionOutputSchemaById>;
function projectPluginActionOutputSchemas(
  specs: readonly ActionSpecWithoutApproval[],
): object {
  return Object.freeze(Object.fromEntries(
    specs.map((spec) => {
      const surfaceBindings = 'surfaceBindings' in spec
        ? spec.surfaceBindings
        : undefined;
      const pluginBinding = surfaceBindings && 'plugin' in surfaceBindings
        ? surfaceBindings.plugin
        : undefined;
      const pluginOutputSchema = pluginBinding && 'outputSchema' in pluginBinding
        ? pluginBinding.outputSchema
        : undefined;
      return [spec.id, pluginOutputSchema ?? spec.outputSchema];
    }),
  ));
}

export const PLUGIN_ACTION_INPUT_SCHEMAS: ActionSchemaCarriersById<PluginActionInputSchemaById> = lazyActionSpecRecord(() => projectPluginActionInputSchemas(
  PLUGIN_INVOCABLE_ACTION_SPECS,
));

export const PLUGIN_ACTION_OUTPUT_SCHEMAS: ActionSchemaCarriersById<PluginActionOutputSchemaById> = lazyActionSpecRecord(() => projectPluginActionOutputSchemas(
  PLUGIN_INVOCABLE_ACTION_SPECS,
));

/**
 * The authenticated public API is the API-surface projection of the same
 * canonical rows. It excludes host-internal and plugin-provenance-only Actions,
 * rather than maintaining a second allowlist; execution placement is resolved
 * when an admitted Action runs.
 */
export type PublicActionSpecDefinition = Extract<
  CanonicalActionSpecBucketsById[PublicActionId],
  Readonly<{ id: PublicActionId }>
>;

type PublicActionSpecForId<TActionId extends PublicActionId> = CanonicalActionSpecById[TActionId];

export type PublicActionInputById = Readonly<{
  [TActionId in PublicActionId]: z.input<PublicActionInputSchemaById[TActionId]>;
}>;

export type PublicActionResultById = Readonly<{
  [TActionId in PublicActionId]: z.output<PublicActionOutputSchemaById[TActionId]>;
}>;

type PublicActionInputSchemaById = Readonly<{
  [Id in PublicActionId]: WithClientRoutingSchema<Id, PublicActionDomainInputSchemaById[Id]>;
}>;

type PublicActionDomainInputSchemaById = Readonly<{
  [TActionId in PublicActionId]: TActionId extends TeamCredentialActionIdV1
    ? (typeof TEAM_CREDENTIAL_ACTION_INPUT_SCHEMAS_V1)[TActionId]
    : TActionId extends SharedSavedSecretActionIdV1
      ? (typeof SHARED_SAVED_SECRET_ACTION_INPUT_SCHEMAS_V1)[TActionId]
    : TActionId extends ProfileActionIdV1
      ? (typeof PROFILE_ACTION_INPUT_SCHEMAS_V1)[TActionId]
    : TActionId extends McpServerActionIdV1
      ? (typeof MCP_SERVER_ACTION_INPUT_SCHEMAS_V1)[TActionId]
    : TActionId extends ProviderActionIdV1
      ? (typeof PROVIDER_ACTION_INPUT_SCHEMAS_V1)[TActionId]
    : TActionId extends RemoteHostActionIdV1
      ? (typeof REMOTE_HOST_ACTION_INPUT_SCHEMAS_V1)[TActionId]
    : TActionId extends HomeRuntimeActionIdV1
      ? (typeof HOME_RUNTIME_ACTION_INPUT_SCHEMAS_V1)[TActionId]
    : TActionId extends ArtifactFolderActionIdV1
      ? (typeof ARTIFACT_FOLDER_ACTION_INPUT_SCHEMAS_V1)[TActionId]
    : PublicActionSpecForId<TActionId> extends Readonly<{
    surfaceBindings: Readonly<{ api: Readonly<{ inputSchema: infer TInputSchema extends z.ZodMiniType }> }>;
  }>
    ? TInputSchema
    : PublicActionSpecForId<TActionId>['inputSchema'];
}>;

type PublicActionOutputSchemaById = Readonly<{
  [TActionId in PublicActionId]: TActionId extends TeamCredentialActionIdV1
    ? (typeof TEAM_CREDENTIAL_ACTION_OUTPUT_SCHEMAS_V1)[TActionId]
    : TActionId extends SharedSavedSecretActionIdV1
      ? (typeof SHARED_SAVED_SECRET_ACTION_OUTPUT_SCHEMAS_V1)[TActionId]
    : TActionId extends ProfileActionIdV1
      ? (typeof PROFILE_ACTION_OUTPUT_SCHEMAS_V1)[TActionId]
    : TActionId extends McpServerActionIdV1
      ? (typeof MCP_SERVER_ACTION_OUTPUT_SCHEMAS_V1)[TActionId]
    : TActionId extends ProviderActionIdV1
      ? (typeof PROVIDER_ACTION_OUTPUT_SCHEMAS_V1)[TActionId]
    : TActionId extends RemoteHostActionIdV1
      ? (typeof REMOTE_HOST_ACTION_OUTPUT_SCHEMAS_V1)[TActionId]
    : TActionId extends HomeRuntimeActionIdV1
      ? (typeof HOME_RUNTIME_ACTION_OUTPUT_SCHEMAS_V1)[TActionId]
    : TActionId extends ArtifactFolderActionIdV1
      ? (typeof ARTIFACT_FOLDER_ACTION_OUTPUT_SCHEMAS_V1)[TActionId]
    : PublicActionSpecForId<TActionId> extends Readonly<{
      surfaceBindings: Readonly<{ api: Readonly<{ outputSchema: infer TOutputSchema extends z.ZodMiniType }> }>;
    }>
      ? TOutputSchema
      : PublicActionSpecForId<TActionId>['outputSchema'];
}>;

function createSignedRootActionSpecs() {
  return ACTION_SPECS_WITH_PUBLIC_EXPOSURE.filter(isSignedRootActionSpec);
}

const SIGNED_ROOT_ACTION_SPECS: ReturnType<typeof createSignedRootActionSpecs> = lazyActionSpecArray(createSignedRootActionSpecs);

/**
 * Signed Account roots retain present-user Actions and plugin-provenance-only
 * shapes. The latter require a mounted claim at ingress and daemon-derived
 * plugin policy; they remain excluded from the PAT catalog.
 */
function createSignedRootActionIds() {
  return Object.freeze(
  SIGNED_ROOT_ACTION_SPECS.map((spec) => spec.id),
) as readonly SignedRootActionId[];
}

export const SIGNED_ROOT_ACTION_IDS: ReturnType<typeof createSignedRootActionIds> = lazyActionSpecArray(createSignedRootActionIds);

function readNormalizedPublicExposureActionSpec(actionId: string): NormalizedActionSpec | undefined {
  if (!KNOWN_ACTION_IDS().has(actionId)) return undefined;
  const declaration = readActionSpecDeclaration(actionId as ActionId);
  return declaration ? readActionSpecWithPublicExposure(declaration) : undefined;
}

export const SignedRootActionIdSchema = lazyZodSchema(() => z.custom<SignedRootActionId>(
  (actionId) => {
    if (typeof actionId !== 'string') return false;
    const spec = readNormalizedPublicExposureActionSpec(actionId);
    return spec !== undefined && isSignedRootActionSpec(spec);
  },
  { message: 'Action is not available to the signed interactive root' },
));

function createPublicActionSpecs() {
  return SIGNED_ROOT_ACTION_SPECS.filter(
    (spec): spec is typeof spec & Readonly<{ surfaces: Readonly<{ api: true }> }> => spec.surfaces.api === true,
  );
}

const PUBLIC_ACTION_SPECS: ReturnType<typeof createPublicActionSpecs> = lazyActionSpecArray(createPublicActionSpecs);

/** Runtime companion generated from the same canonical rows as the API type maps. */
function createPublicActionIds() {
  return Object.freeze(
  PUBLIC_ACTION_SPECS.map((spec) => spec.id),
) as readonly PublicActionId[];
}

export const PUBLIC_ACTION_IDS: ReturnType<typeof createPublicActionIds> = lazyActionSpecArray(createPublicActionIds);

/** Runtime parser for the ActionSpec rows explicitly surfaced to authenticated API callers. */
export const PublicActionIdSchema = lazyZodSchema(() => z.custom<PublicActionId>(
  (actionId) => {
    if (typeof actionId !== 'string') return false;
    const spec = readNormalizedPublicExposureActionSpec(actionId);
    return spec !== undefined && isSignedRootActionSpec(spec) && spec.surfaces.api === true;
  },
  { message: 'Action is not available on the public API surface' },
));

function projectPublicActionInputSchemas(
  specs: readonly ActionSpecWithoutApproval[],
): ActionSchemaCarriersById<PublicActionInputSchemaById>;
function projectPublicActionInputSchemas(
  specs: readonly ActionSpecWithoutApproval[],
): object {
  return Object.freeze(Object.fromEntries(specs.map((spec) => {
    const surfaceBindings = 'surfaceBindings' in spec
      ? spec.surfaceBindings
      : undefined;
    const apiBinding = surfaceBindings && 'api' in surfaceBindings
      ? surfaceBindings.api
      : undefined;
    return [spec.id, apiBinding?.inputSchema ?? spec.inputSchema];
  })));
}

function projectPublicActionOutputSchemas(
  specs: readonly ActionSpecWithoutApproval[],
  projection: 'public',
): ActionSchemaCarriersById<PublicActionOutputSchemaById>;
function projectPublicActionOutputSchemas(
  specs: readonly ActionSpecWithoutApproval[],
  projection: 'signed-root',
): Readonly<Record<SignedRootActionId, z.ZodMiniType>>;
function projectPublicActionOutputSchemas(
  specs: readonly ActionSpecWithoutApproval[],
  _projection: 'public' | 'signed-root',
): object {
  return Object.freeze(Object.fromEntries(specs.map((spec) => {
    const surfaceBindings = 'surfaceBindings' in spec
      ? spec.surfaceBindings
      : undefined;
    const apiBinding = surfaceBindings && 'api' in surfaceBindings
      ? surfaceBindings.api
      : undefined;
    const apiOutputSchema = apiBinding && 'outputSchema' in apiBinding
      ? apiBinding.outputSchema
      : undefined;
    return [spec.id, apiOutputSchema ?? spec.outputSchema];
  })));
}

function readActionInputSchemaFromSpec(spec: ActionSpecWithoutApproval): unknown {
  const surfaceBindings = 'surfaceBindings' in spec ? spec.surfaceBindings : undefined;
  const apiBinding = surfaceBindings && 'api' in surfaceBindings ? surfaceBindings.api : undefined;
  return apiBinding?.inputSchema ?? spec.inputSchema;
}

function readActionOutputSchemaFromSpec(spec: ActionSpecWithoutApproval): unknown {
  const surfaceBindings = 'surfaceBindings' in spec ? spec.surfaceBindings : undefined;
  const apiBinding = surfaceBindings && 'api' in surfaceBindings ? surfaceBindings.api : undefined;
  const apiOutputSchema = apiBinding && 'outputSchema' in apiBinding ? apiBinding.outputSchema : undefined;
  return apiOutputSchema ?? spec.outputSchema;
}

/** Runtime result projection for signed interactive root execution. */
export const SIGNED_ROOT_ACTION_OUTPUT_SCHEMAS = lazyActionSpecRecord(
  () => projectPublicActionOutputSchemas(SIGNED_ROOT_ACTION_SPECS, 'signed-root'),
  (actionId) => {
    const spec = readNormalizedPublicExposureActionSpec(actionId);
    return spec && isSignedRootActionSpec(spec)
      ? { found: true, value: readActionOutputSchemaFromSpec(spec) }
      : { found: false };
  },
);

export const PUBLIC_ACTION_INPUT_SCHEMAS: ActionSchemaCarriersById<PublicActionInputSchemaById> = lazyActionSpecRecord(
  () => projectPublicActionInputSchemas(PUBLIC_ACTION_SPECS),
  (actionId) => {
    const spec = readNormalizedPublicExposureActionSpec(actionId);
    return spec && isSignedRootActionSpec(spec) && spec.surfaces.api === true
      ? { found: true, value: readActionInputSchemaFromSpec(spec) }
      : { found: false };
  },
);

type ExternalRequesterContentDemandInput = Readonly<{
  actionId: string;
  input: unknown;
  target?: ExternalActionTargetV1;
}>;

/** Derive Account content demand only from a valid, content-consuming public operation. */
export function readExternalActionRequesterAccountContentDemandV1(
  request: ExternalRequesterContentDemandInput,
): RequesterAccountContentDemand {
  const spec = readNormalizedPublicExposureActionSpec(request.actionId);
  if (!spec || !isSignedRootActionSpec(spec) || spec.surfaces.api !== true) return false;
  if (!spec.requesterAccountContentDemandForInput) return false;
  const surfaceBindings = 'surfaceBindings' in spec ? spec.surfaceBindings : undefined;
  const apiBinding = surfaceBindings && 'api' in surfaceBindings ? surfaceBindings.api : undefined;
  const inputSchema: z.ZodMiniType = apiBinding?.inputSchema ?? spec.inputSchema;
  const input = inputSchema.safeParse(request.input);
  if (!input.success) return false;
  return spec.requesterAccountContentDemandForInput(input.data, {
    ...(request.target ? { externalActionTarget: request.target } : {}),
    ...(request.target?.kind === 'session' ? { defaultSessionId: request.target.sessionId } : {}),
  }) ?? false;
}

export function doesExternalActionConsumeRequesterAccountContentV1(request: ExternalRequesterContentDemandInput): boolean {
  return readExternalActionRequesterAccountContentDemandV1(request) === true;
}

export const PUBLIC_ACTION_OUTPUT_SCHEMAS: ActionSchemaCarriersById<PublicActionOutputSchemaById> = lazyActionSpecRecord(
  () => projectPublicActionOutputSchemas(PUBLIC_ACTION_SPECS, 'public'),
  (actionId) => {
    const spec = readNormalizedPublicExposureActionSpec(actionId);
    return spec && isSignedRootActionSpec(spec) && spec.surfaces.api === true
      ? { found: true, value: readActionOutputSchemaFromSpec(spec) }
      : { found: false };
  },
);

function readActionSpec(id: ActionId): ActionSpec | undefined {
  const cached = readCachedActionSpec(id);
  if (cached) return cached;
  const declaration = readActionSpecDeclaration(id);
  return declaration ? materializeActionSpec(declaration) : undefined;
}

export const ACTION_SPECS: readonly ActionSpec[] = lazyActionSpecArray(() => Object.freeze(
  ACTION_SPECS_WITHOUT_APPROVAL.map((declaration) => readActionSpec(declaration.id)!),
));

export function listActionSpecs(): readonly ActionSpec[] {
  return ACTION_SPECS;
}

/** Host sources a form may name although no Action field declares them. */
const HOST_OPTIONS_SOURCE_IDS = [SESSION_ID_INPUT_OPTIONS_SOURCE_ID, DEPLOYMENT_TELEMETRY_ENVIRONMENTS_OPTIONS_SOURCE_ID_V1];
const REGISTERED_ACTION_OPTIONS_SOURCE_IDS = memoizeActionSpecValue(() => {
  if (ACTION_SPEC_OPTIONS_SOURCE_IDS.length > 0) {
    return new Set<string>([...HOST_OPTIONS_SOURCE_IDS, ...ACTION_SPEC_OPTIONS_SOURCE_IDS]);
  }
  const ids = new Set<string>(HOST_OPTIONS_SOURCE_IDS);
  for (const spec of ACTION_SPECS_WITHOUT_APPROVAL as readonly PreNormalizedActionSpec[]) {
    for (const field of spec.inputHints?.fields ?? []) {
      if (field.optionsSourceId) ids.add(field.optionsSourceId);
    }
  }
  return ids;
});

/** True when any catalog Action declares or derives this options source, without evaluating Action families. */
export function hasRegisteredActionOptionsSourceId(optionsSourceId: string): boolean {
  return REGISTERED_ACTION_OPTIONS_SOURCE_IDS().has(optionsSourceId);
}

/** UI-surfaced Actions that declare one placement, in catalog order, read through their families only. */
export function listUiActionSpecsForPlacement(placement: string): readonly ActionSpec[] {
  return (ACTION_SPEC_UI_PLACEMENT_IDS[placement] ?? []).map((id) => getActionSpec(id as ActionId));
}

/**
 * Binding facts of every Action, in catalog order, read from the declarations:
 * normalization never changes `surfaces.rpc` or `bindings`. The catalog generator
 * projects startup RPC and MCP routing from these declarations.
 */
export type ActionSpecBindingDeclaration = Readonly<{
  id: ActionId;
  surfaces: Readonly<{ rpc: boolean }>;
  bindings?: ActionSpec['bindings'];
}>;

const ACTION_SPEC_BINDING_DECLARATIONS: readonly ActionSpecBindingDeclaration[] = lazyActionSpecArray(() => Object.freeze(
  (ACTION_SPECS_WITHOUT_APPROVAL as readonly PreNormalizedActionSpec[]).map((spec): ActionSpecBindingDeclaration => Object.freeze({
    id: spec.id,
    surfaces: Object.freeze({ rpc: spec.surfaces.rpc === true }),
    ...(spec.bindings ? { bindings: spec.bindings } : {}),
  })),
));

export function listActionSpecBindingDeclarations(): readonly ActionSpecBindingDeclaration[] {
  return ACTION_SPEC_BINDING_DECLARATIONS;
}

/** Named MCP tool bindings in catalog order, independent of Action materialization. */
export function listActionSpecMcpToolBindings(): readonly (readonly [name: string, id: ActionId])[] {
  // The generator derives every id from this catalog (actionSpecFamilies.test.ts checks it); typing the
  // ~1,200 literals against the ActionId union in place exceeds TypeScript's union limit (TS2590).
  return ACTION_SPEC_MCP_TOOL_BINDINGS as readonly (readonly [name: string, id: ActionId])[];
}

/** Candidate bindings only. Admission still applies the current surface, settings and policy. */
export function listDefaultDirectMcpToolActionIds(surface: 'agent' | 'mcp'): readonly ActionId[] {
  return ACTION_SPEC_DEFAULT_DIRECT_TOOL_IDS[surface];
}

export { listActionSpecRpcRegistrations, type ActionSpecRpcRegistration } from './actionRpcRegistrations.generated.js';

/** One Action by id, normalized on first read; undefined for an unknown id. */
export function findActionSpec(id: string): ActionSpec | undefined {
  return readActionSpec(id as ActionId);
}

export function getActionSpec<TActionId extends ActionId>(id: TActionId): Readonly<{
  inputSchema: WithClientRoutingSchema<TActionId, CanonicalActionSpecById[TActionId]['inputSchema']>;
}> & ActionSpec;
export function getActionSpec(id: ActionId): ActionSpec {
  const spec = readActionSpec(id);
  if (!spec) {
    // This is a programmer error: all call sites should be type-safe and list-backed.
    throw new Error(`Unknown action spec: ${id}`);
  }
  return spec;
}

/** Public dispatch needs the declared runtime before delivery, including input not yet accepted by the guest. */
export function projectExternalActionMachineRuntimeDemandV1(actionId: string, input: unknown,
  target: ExternalActionTargetV1 | undefined): 'required' | undefined {
  const parsed = ActionIdSchema.safeParse(actionId);
  if (!parsed.success) return undefined;
  const demand = getActionSpec(parsed.data).machineRuntimeDemandForInput?.(input, {
    ...(target ? { externalActionTarget: target } : {}),
    ...(target?.kind === 'session' ? { defaultSessionId: target.sessionId } : {}),
  });
  return demand ? 'required' : undefined;
}

/** Home checks the declaration before consuming the sealed operand's authenticated projection. */
export function readExternalActionMachineRuntimeDemandV1(actionId: string,
  envelope: ExternalActionRequestEnvelope): 'required' | undefined {
  if (envelope.v !== 2) return projectExternalActionMachineRuntimeDemandV1(actionId, envelope.input, envelope.target);
  const parsed = ActionIdSchema.safeParse(actionId);
  if (!parsed.success || !getActionSpec(parsed.data).machineRuntimeDemandForInput) return undefined;
  return envelope.machineRuntimeDemand;
}

/** Invocation, inspection and Run admission prepare Sessions under their own admitted Action root. */
export function isSessionTargetPreparationAction(id: ActionId): boolean {
  // Run scope also accepts omitted/null detached Sessions, so it cannot declare
  // a selector operand merely to authorize these preparation reads.
  return isSessionPreparationRootActionIdV1(id) || Boolean(getActionSpec(id).sessionTarget);
}

/**
 * Is this request about one existing Session? Read from what the catalog already declares about placement,
 * Session target and current-Session default. Work on the Machine or Project that can merely name a Session
 * (terminal, files, previews and the browser) is not; neither is a detached Run, which names none.
 */
export function isActionAboutSessionV1(request: Readonly<{
  actionId: string; input: unknown; target?: ExternalActionTargetV1;
  caller?: Readonly<{ kind: string }>; surface?: keyof ActionSurfaces | null;
}>): boolean {
  if (isRuntimeActionIdV1(request.actionId)) return false;
  if (request.target?.kind === 'session') return true;
  const parsed = ActionIdSchema.safeParse(request.actionId);
  if (!parsed.success) return false;
  const spec = getActionSpec(parsed.data);
  if (spec.executionPlacement === 'session'
    && resolveActionExecutionPlacementForInput(spec, request.input, request.caller, request.surface ?? 'rpc') !== 'machine') return true;
  // An Account Action only reaches a Machine for the Session it names, as Delete does.
  const field = spec.sessionTarget?.field
    ?? (spec.contextualDefaults?.sessionId === 'current_session' || spec.executionPlacement === 'account' ? 'sessionId' : undefined);
  const named = field?.split('.').reduce<unknown>((value, key) =>
    value !== null && typeof value === 'object' ? Reflect.get(value, key) : undefined, request.input);
  return typeof named === 'string' || Array.isArray(named) || named !== null && typeof named === 'object';
}

/**
 * May this request bring the person's sign-in to another person's Machine that runs their Sessions without it?
 * The Home must report full access. The person may start a Review or their own Run, or resume a Run from the App.
 */
export function bringsPersonSignInToFullMachineV1(request: Readonly<{
  actionId: string; input: unknown; accessClass: MachineAccessClassV1 | undefined;
  credential: string | undefined; authority: ActionRequiredAuthority | undefined;
  caller: Readonly<{ kind: string }> | undefined; surface: keyof ActionSurfaces | null | undefined;
}>): boolean {
  return request.accessClass === 'full'
    && (request.credential === 'account' || request.credential === 'terminal') && request.authority === 'present_user'
    && (!request.caller || request.caller.kind === 'host') && (request.surface === 'ui' || request.surface === 'cli')
    && isBackgroundRunRequestV1(request.actionId)
    && (readReviewRunRequestV1(request.actionId, request.input) !== null
      || startsSessionRunOnPersonsAccountV1(request.actionId, request.input)
      || (request.actionId === EXECUTION_RUN_SEND_ACTION_ID_V1 && request.credential === 'account' && request.surface === 'ui'
        && request.input !== null && typeof request.input === 'object' && 'resume' in request.input && request.input.resume === true));
}

export function getActionContextualDefaults(
  action: ActionId | string | ActionSpec,
  input?: unknown,
): ActionContextualDefaults | null {
  const spec = typeof action === 'string'
    ? (() => {
      const parsed = ActionIdSchema.safeParse(action);
      return parsed.success ? getActionSpec(parsed.data) : null;
    })()
    : action;
  if (!spec) return null;
  const defaults = spec.contextualDefaults;
  if (defaults?.sessionId === 'current_session'
    && isReviewAgentRunActionIdV1(spec.id)
    && spec.executionPlacement === 'session'
    && spec.executionPlacementForInput?.(input, undefined, 'mcp') === 'machine') {
    // The Review's explicit detached target already selected Machine placement.
    const { sessionId: _sessionId, ...remaining } = defaults;
    return remaining;
  }
  if (isSourceQualifiedLocalServicePreviewActionInput(spec.id, input)) return null;
  // An exact registered preview already owns its scope. Defaulting the caller's
  // Session here would reinterpret a user-owned registration as Session-owned;
  // explicit Session qualifiers still reach the preview owner's binding check.
  if (spec.id === 'localServices.preview.openOrCreate' && input && typeof input === 'object' && !Array.isArray(input)
    && (('launchTargetId' in input && typeof input.launchTargetId === 'string')
      || ('managedServiceId' in input && typeof input.managedServiceId === 'string'))) return null;
  return defaults ?? null;
}

/**
 * Is `spec` reachable from `surface`? This is the enablement gate for the whole Action catalog:
 * it backs `createActionExecutor`'s `isActionEnabledBySurface` and both MCP tool bridges.
 *
 * It fails CLOSED on a nullish or unknown surface (INV-1). An unattributed caller is not a
 * wildcard — surface attribution is owned by the host that constructs the executor
 * (`createCliActionExecutor` stamps `'cli'`, `createDefaultActionExecutor` stamps `'ui'`, the
 * MCP servers stamp `'agent'`/`'mcp'`, the RPC adapter stamps `'rpc'`, external ingress stamps
 * `'api'`), so a missing surface means the host forgot, not that every surface is permitted.
 * This resolves the same direction as the consent layer, which already treats an unresolvable
 * surface as `ambiguous` and applies the agent approval floor
 * (`actionApprovalPolicy.ts#resolveApprovalSurface`).
 *
 * Callers that mean "no surface filter requested" must short-circuit before calling this
 * (see `actionCatalog.ts`, which guards every use with `params.surface && …`). That is a
 * different question from "may an unknown caller reach this Action".
 */
export function isActionSpecSurfacedOn(spec: Pick<ActionSpec, 'surfaces'>, surface: keyof ActionSurfaces | null | undefined): boolean {
  if (!surface) return false;
  return spec.surfaces[surface] === true;
}

export function listActionSpecsForSurface(surface: keyof ActionSurfaces): readonly ActionSpec[] {
  return ACTION_SPECS.filter((spec) => isActionSpecSurfacedOn(spec, surface));
}

export type ActionCliCommandDeclaration = Readonly<{
  spec: ActionSpec;
  binding: ActionCliCommandBinding;
}>;

/**
 * Every friendly CLI path the catalog declares, flattened for the one CLI
 * compiler. Ordering follows the catalog so a compiled command list is stable.
 */
export function listActionCliCommandDeclarations(): readonly ActionCliCommandDeclaration[] {
  return readActionCliCommandDeclarations();
}

/**
 * A command path has exactly one admitted Action owner. Two Actions claiming the
 * same spelling is a declaration defect, not a dispatch-time tiebreak, so the
 * first read of the declarations fails rather than silently letting the first
 * one win. It is checked there, not at module evaluation: evaluating it here
 * built the whole catalog in every process that imports this module.
 */
function assertActionCliCommandPathsAreUnique(
  declarations: readonly ActionCliCommandDeclaration[],
): void {
  const ownerByPath = new Map<string, ActionId>();
  for (const { spec, binding } of declarations) {
    const path = binding.path.join(' ');
    const existing = ownerByPath.get(path);
    if (existing) {
      throw new Error(
        `Action CLI command path "${path}" is declared by both ${existing} and ${spec.id}`,
      );
    }
    ownerByPath.set(path, spec.id);
  }
}

const readActionCliCommandDeclarations = memoizeActionSpecValue(() => {
  const declarations = Object.freeze(ACTION_SPECS.flatMap((spec) => (
    (spec.cli?.commands ?? []).map((binding) => Object.freeze({ spec, binding }))
  )));
  assertActionCliCommandPathsAreUnique(declarations);
  return declarations;
});

export function listVoiceToolActionSpecs(): readonly ActionSpec[] {
  return readNamedVoiceActionSpecs();
}

const readNamedVoiceActionSpecs = memoizeActionSpecValue(() => Object.freeze(
  listActionSpecsForSurface('voice').filter(spec => resolveVoiceActionDisposition(spec, 'mounted_client') === 'named'),
));

const readVoiceActionsByToolName = memoizeActionSpecValue(() => new Map(
  listVoiceToolActionSpecs().map(spec => [spec.bindings!.voiceClientToolName!, spec] as const),
));

export type VoiceActionTransport = 'mounted_client' | 'named_only';

/** Current UI Actions require an answering client even when they have a named tool. */
function resolveVoiceActionDisposition(
  spec: Pick<ActionSpec, 'id' | 'surfaces' | 'bindings'>,
  transport: VoiceActionTransport,
): 'named' | 'by_id' | undefined {
  if (!spec.surfaces.voice) return undefined;
  // An Action that needs the mounted client has no target without it, whatever its tool is called.
  if (transport === 'named_only' && (isCurrentUiContextActionId(spec.id) || spec.bindings?.voiceActionById)) return undefined;
  if (spec.bindings?.voiceClientToolName) return 'named';
  if (spec.bindings?.voiceActionById) return 'by_id';
  return undefined;
}

export function findVoiceExecutionActionSpec(
  actionId: string,
  transport: VoiceActionTransport = 'mounted_client',
): ActionSpec | undefined {
  const spec = findActionSpec(actionId);
  return spec && resolveVoiceActionDisposition(spec, transport) ? spec : undefined;
}

export function findVoiceExecutionActionSpecByName(
  name: string,
  transport: VoiceActionTransport = 'mounted_client',
): ActionSpec | undefined {
  const normalized = name.trim();
  const spec = readVoiceActionsByToolName().get(normalized) ?? findActionSpec(normalized);
  return spec && resolveVoiceActionDisposition(spec, transport) ? spec : undefined;
}

export { describeActionForVoiceTool } from './actionVoiceToolSummary.js';

/**
 * Canonical tool projection for provider SDK callbacks that cannot retain a
 * stable host call/result identity across reconnects. Such callbacks may
 * expose only none/read actions and must never advertise mutations.
 */
/** Undeclared effects remain hookable; safety and approval danger do not imply read-only. */
export function isActionEffectHookableV1(effectClass: ActionSpec['sideEffectClass']): boolean {
  return effectClass !== 'none' && effectClass !== 'read';
}

/** Catalog eligibility only; execution keeps the Action's ordinary authority. */
export function isWorkflowStepActionSpecV1(spec: Readonly<{
  id: string;
  surfaces: Readonly<{ agent: boolean }>;
  executionPlacement?: ActionSpec['executionPlacement'];
}>): boolean {
  if (spec.executionPlacement === 'client') return false;
  if (isWorkflowStepOnlyActionIdV1(spec.id)) return true;
  if (!spec.surfaces.agent) return false;
  return parseQualifiedPluginActionId(spec.id)
    ? spec.executionPlacement === 'machine' || spec.executionPlacement === 'account'
    : !isWorkflowRunActionIdV1(spec.id) || isWorkflowRunSummaryActionIdV1(spec.id);
}

export function isVoiceSdkSafeActionSpec(spec: Pick<ActionSpec, 'sideEffectClass'>): boolean {
  return !isActionEffectHookableV1(spec.sideEffectClass);
}

/** Effect projection only: it grants no authority and never admits a replay. */
export function isReadOnlyMachineRpcMethod(method: string): boolean {
  const governance = resolveMachineRpcGovernance(method);
  if (governance.rpcClassification === 'action_spec_bound') {
    const actionId = ActionIdSchema.safeParse(governance.actionSpecId);
    return actionId.success && isVoiceSdkSafeActionSpec(getActionSpec(actionId.data));
  }
  return governance.readOnly === true;
}

export function listVoiceSdkSafeToolActionSpecs(): readonly ActionSpec[] {
  return listVoiceToolActionSpecs().filter(isVoiceSdkSafeActionSpec);
}

export function isVoicePromptHotPathSpec(spec: Pick<ActionSpec, 'prompting'>): boolean {
  return spec.prompting?.voiceHotPath === true;
}

export function listVoicePromptHotPathSpecs(): readonly ActionSpec[] {
  return listVoiceToolActionSpecs().filter(isVoicePromptHotPathSpec);
}

const readVoiceActionBlockSpecs = memoizeActionSpecValue(() => Object.freeze(
  listActionSpecsForSurface('voice').filter(spec => resolveVoiceActionDisposition(spec, 'mounted_client') !== undefined),
));

const readNamedOnlyVoiceActionSpecs = memoizeActionSpecValue(() => Object.freeze(
  readNamedVoiceActionSpecs().filter(spec => resolveVoiceActionDisposition(spec, 'named_only') === 'named'),
));

export function listVoiceActionBlockSpecs(transport: VoiceActionTransport = 'mounted_client'): readonly ActionSpec[] {
  return transport === 'named_only' ? readNamedOnlyVoiceActionSpecs() : readVoiceActionBlockSpecs();
}

export function listVoiceClientToolNames(): readonly string[] {
  const names = listVoiceToolActionSpecs()
    .map((spec) => String(spec.bindings?.voiceClientToolName ?? '').trim())
    .filter((name) => name.length > 0);
  names.sort();
  return names;
}

export function resolveVoiceClientToolNameAlias(value: string): string | null {
  return findVoiceExecutionActionSpecByName(String(value ?? ''))?.bindings?.voiceClientToolName ?? null;
}
export { requiresExplicitScmMachineTarget, isScmDiffSummaryRunAction } from './scmGitActionSpecs.js';
export { isExecutionRunStartRpcPurpose } from './executionRunStartRpcPurpose.js';

registerLoadedActionSpecsModule({
  findActionSpec,
  getActionSpec,
  findVoiceExecutionActionSpec,
  findVoiceExecutionActionSpecByName,
  listVoiceActionBlockSpecs,
  resolveVoiceClientToolNameAlias,
});
