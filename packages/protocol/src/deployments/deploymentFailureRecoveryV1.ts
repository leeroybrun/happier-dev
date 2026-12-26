import { DEPLOYMENT_TARGET_REQUIRES_REPOSITORY_DEFINITION } from './resolvePublishTargetRecommendation.js';
import { installationKeyRefusedMessage } from '../sessions/creation/sessionMachineEncryptionAdmission.js';
import { z } from '../zodRuntimePolicy.js';
import { isRecord } from '../common/records.js';
import { ActionRefusalDiagnosticV1Schema } from '../actions/actionRefusalDiagnostic.js';
import { PAIRING_CONTENT_RELINK_REQUIRED } from '../crypto/pairingProvisioning.js';
import { lazyZodSchema } from '../lazyZodSchema.js';
import { projectActionFailureRecoveryV1, type ActionFailureCauseV1 } from '../actions/actionExecutionResult.js';
import { OpenProjectInputV1Schema, OpenProjectRefusalV1Schema, type OpenProjectInputV1 } from '../projects/openProjectV1.js';
import { DeploymentIdentifierV1Schema } from './deploymentIdentifiersV1.js';
import { RPC_ERROR_CODES } from '../rpc/errorIdentity.js';
import { DEPLOYMENT_MACHINE_REINSTALL_ACTION_IDS_V1 } from './deploymentActionIdsV1.js';

const DeploymentMoveStorageFailureDetailsV1Schema = z.strictObject({
    service: z.string().check(z.minLength(1)),
    mount: z.string().check(z.minLength(1)),
    reason: z.enum(['writable_host_bind', 'anonymous_volume', 'unresolved_mount']),
});

export type DeploymentMoveStorageFailureDetailsV1 = z.infer<typeof DeploymentMoveStorageFailureDetailsV1Schema>;

export function readDeploymentMoveStorageFailureDetailsV1(code: unknown, details: unknown): DeploymentMoveStorageFailureDetailsV1 | null {
    if (code !== 'deployment_move_has_local_data') return null;
    return DeploymentMoveStorageFailureDetailsV1Schema.safeParse(details).data ?? null;
}
import {
    DeploymentBackupMissingServicesV1Schema,
    DeploymentImageResolutionFailureV1Schema, DeploymentFailureRecoveryV1Schema,
    DeploymentMachinePlacementDiagnosticV1Schema, DeploymentNativeActivationFailureV1Schema,
} from './deploymentFailureFactsV1.js';

export {
    DeploymentImageResolutionFailureV1Schema, DeploymentFailureRecoveryV1Schema,
    DeploymentNativeComposeFailureV1Schema, type DeploymentNativeComposeFailureV1,
    DeploymentNativeActivationFailureV1Schema, type DeploymentNativeActivationFailureV1,
} from './deploymentFailureFactsV1.js';

export function describeDeploymentImageResolutionFailureV1(failure: z.infer<typeof DeploymentImageResolutionFailureV1Schema>): string {
    const image = failure.reference ? `image ${failure.reference} for service ${failure.service}` : `the image for service ${failure.service}`;
    switch (failure.reason) {
        case 'deployment_image_not_found': return `The registry could not find ${image}.`;
        case 'deployment_image_pull_denied': return `The registry denied access to ${image}.`;
        case 'deployment_image_rate_limited': return `The registry rate limit prevented resolving ${image}.`;
        case 'deployment_network_unavailable': return `A network error prevented resolving ${image}.`;
        case 'native_compose_command_failed': return `Docker could not resolve ${image} from its registry.`;
    }
}

/** Presentation intents open existing editors/readers; they never execute or retry a mutation.
 * `source` opens the deployment's existing Source detail, including Repository and checkouts.
 * `project` opens the Project itself, where it is shared, also when its definition is stored here.
 * `deploy` is the Environment's own Deploy: a surface that already shows it draws no second button.
 * `reinstall` opens the Environment's "Reinstall on this Machine" review (DEPLOYMENT_MACHINE_REINSTALL_ACTION_IDS_V1).
 */
export type DeploymentFailureRecoveryDestinationV1 =
    | 'source' | 'project' | 'domains' | 'variables' | 'permissions' | 'settings' | 'history' | 'logs'
    | 'machines' | 'machineAdminAccess' | 'buildMachineSetup' | 'connectedAccounts' | 'registryCredentials' | 'store' | 'review' | 'deploy' | 'reinstall'
    | 'databaseRecovery' | 'previewParent' | 'backupSetup' | 'restoreInCopy';
export type DeploymentFailureRecoveryNextActionV1 = Readonly<{
    kind: 'navigate'; destination: DeploymentFailureRecoveryDestinationV1; label: string; machineId?: string;
    statefulService?: string;
}>;
export type DeploymentFailureRecoveryPresentationV1 = Readonly<{
    requiredFact: string; remedy: string; nextAction: DeploymentFailureRecoveryNextActionV1; remedyIsCause?: true;
}>;

/** Sentences that name something: the values stay beside the text, so another language can place them. */
export type DeploymentRecoveryNamedSentenceV1 =
    | Readonly<{ id: 'docker_socket_access_denied_at'; values: Readonly<{ endpoint: string }> }>
    | Readonly<{ id: 'clone_provider_unsupported'; values: Readonly<{ provider: string }> }>
    | Readonly<{ id: 'source_file_missing' | 'source_file_unreadable'; values: Readonly<{ path: string }> }>
    | Readonly<{ id: 'image_not_found' | 'image_pull_denied' | 'image_network_unavailable' | 'image_command_failed';
        values: Readonly<{ service: string; image?: string }> }>
    | Readonly<{ id: 'service_exited'; values: Readonly<{ service: string; exitStatus: number }> }>
    | Readonly<{ id: 'service_exited_variable_missing'; values: Readonly<{ service: string; exitStatus: number; variable: string }> }>
    | Readonly<{ id: 'backup_service_not_running'; values: Readonly<{ service: string }> }>
    | Readonly<{ id: 'installation_key_unbound_on'; values: Readonly<{ machine: string }> }>
    | Readonly<{ id: 'secret_recipient_review_required_of'; values: Readonly<{ person: string }> }>
    | Readonly<{ id: 'environment_repository_changed'; values: Readonly<{ repository: string }> }>
    | Readonly<{ id: 'domain_admin_access_on_machine'; values: Readonly<{ machine: string }> }>;

function recovery(remedy: string, destination: DeploymentFailureRecoveryDestinationV1, label: string, machineId?: string) {
    return { remedy, nextAction: { kind: 'navigate' as const, destination, label, ...(machineId ? { machineId } : {}) } };
}

function namedRecovery(sentence: DeploymentRecoveryNamedSentenceV1, ...args: Parameters<typeof recovery>) {
    return { ...recovery(...args), sentence };
}

// Read-only presentation, never persisted into strict receipts or approval details.
// Keep diagnostic codes out of the prose; all surfaces consume this one owner.
const dockerSocketRemedy = (endpoint: string) =>
    `Docker refused access to ${endpoint}. Grant Docker socket access to the Happier service user on the executing Machine.`;

const unreviewedRecipientRemedy = (computer: string) =>
    `This would send secrets to ${computer}. Nothing was sent. Save the variables yourself to allow it.`;

const recoveries = {
    [PAIRING_CONTENT_RELINK_REQUIRED]: recovery(
        "This Machine can't open your Account's encrypted content. If the Machine is yours, link it again. If someone else owns it, deploy from a Machine of your own for now.",
        'machines', 'Review Machine access',
    ),
    cloudflare_build_token_missing: recovery('Create a Workers Builds token in Cloudflare, then try again.', 'connectedAccounts', 'Check Cloudflare connection'),
    cloudflare_build_token_choice_required: recovery('Choose a build token in More settings.', 'settings', 'Open settings'),
    cloudflare_build_token_choice_unavailable: recovery('Choose an available build token in More settings.', 'settings', 'Open settings'),
    docker_buildx_not_installed: recovery(
        'Docker Buildx is missing on this Machine. Install the Docker Buildx plugin there, then deploy again.',
        'machines', 'Review Docker on the Machine'),
    deployment_docker_socket_access_denied: recovery(dockerSocketRemedy('its socket'), 'machines', 'Review Docker access'),
    deployment_docker_daemon_unavailable: recovery('Docker did not answer on the executing Machine. Start Docker or review the Machine’s Docker connection before trying again.', 'machines', 'Review Docker on the Machine'),
    deployment_bind_address_unavailable: recovery('Docker could not bind a published port to its configured address. Check that the address exists on the serving Machine or correct the host address in Compose.', 'source', 'Review published address'),
    deployment_build_runtime_incompatible: recovery('The build uses a runtime version outside the application’s declared requirements. Check the package manifest and the Dockerfile base image.', 'source', 'Review build runtime'),
    deployment_build_dependencies_incompatible: recovery('The build could not resolve dependencies for its current runtime. Check package requirements, the lockfile and the runtime in the Dockerfile before deploying again.', 'source', 'Review build dependencies'),
    restore_snapshot_not_confirmed: recovery('The Machine snapshot was not confirmed. Data has not been replaced. Stop here, or reopen Restore and review continuing without a confirmed snapshot. An agent can review the original restore input with snapshot disabled.', 'settings', 'Review restore'),
    restore_destination_not_running: recovery("The database isn't running, so Happier can't save its current data first.", 'logs', 'Open service logs'),
    stateful_service_multi_machine: recovery('A service keeps data on its server, so this Environment needs one server. To run the app on several servers, move its database to a separate Environment or review creating or linking a managed database. Managed setup does not import existing data.', 'databaseRecovery', 'Review database options'),
    deployment_start_first_unavailable: recovery('“Start new first” runs the new release beside the current one, so every service needs a health check and must not keep data on the server, publish a fixed host port, or set a container name or fixed address. Switch the rollout to “Restart in place” in Environment Settings, or change the service.', 'settings', 'Review rollout'),
    build_platform_unsupported: recovery('The build Machine could not execute a platform required by this build. Open its Setup and check Build emulation, or choose a capable build Machine in Environment Settings. Emulated builds are slower.', 'buildMachineSetup', 'Open build Machine Setup'),
    deployment_out_of_memory: recovery('The native process reported that it ran out of memory. Review memory use on the executing Machine, reduce the build or app memory demand, or choose a Machine with more memory before trying again.', 'machines', 'Review Machine memory'),
    deployment_disk_full: recovery('The executing Machine ran out of disk space. Review its storage and free space safely before trying the deployment again.', 'machines', 'Review Machine storage'),
    deployment_lockfile_mismatch: recovery('The dependency lockfile is missing or does not match the package manifest. Update it with the project package manager, commit the matching files, and deploy that revision.', 'source', 'Review dependency lockfile'),
    deployment_env_var_missing: recovery('The deployment needs an environment variable that is not set. Add the required variable or secret to this Environment, then review the deployment again.', 'variables', 'Set required variable'),
    deployment_health_check_failed: recovery('A container failed its health check. Read its service logs and check the health command, listening port and required dependencies before deploying again.', 'logs', 'Read health failure logs'),
    deployment_port_in_use: recovery('A host port requested by the Compose definition is already in use. Review its published ports and the service using that port, then change the definition or stop the conflicting service through its reviewed controls.', 'source', 'Review published ports'),
    deployment_image_pull_denied: recovery('The image registry refused access to a required image. Check the image name and the connected registry account used by this Environment, then review the deployment again.', 'connectedAccounts', 'Review registry access'),
    deployment_image_not_found: recovery('The registry could not find a required image manifest. Check the image name, tag or digest in the Compose definition or Dockerfile and deploy a revision with an available image.', 'source', 'Check image reference'),
    deployment_image_rate_limited: recovery('The registry is limiting image pulls. Try again later or add registry credentials.', 'registryCredentials', 'Container registries'),
    deployment_network_address_pool_exhausted: recovery('Docker has no free subnet for this deployment. Free unused Docker networks on the executing Machine, then try again.', 'machines', 'Review Machine networks'),
    deployment_network_unavailable: recovery('The executing Machine could not resolve or reach a required network destination. Check its DNS and outbound network access before trying the deployment again.', 'machines', 'Check Machine network'),
    deployment_build_script_missing: recovery('The build requested a build script that the package manifest does not declare. Add the script or correct the Dockerfile build command, commit the change, and deploy that revision.', 'source', 'Review build script'),
    deployment_build_input_missing: recovery('The Dockerfile tried to copy an input that is missing from its build context. Check the COPY path and ignored files, commit any required files, and deploy that revision.', 'source', 'Review build inputs'),
    deployment_execution_format_error: recovery('An executable could not run in the image build. Check its architecture, executable format and interpreter in the Dockerfile before deploying again.', 'source', 'Review build executable'),
    native_build_failed: recovery('The image build failed. Read its build output to fix the reported command or executable before deploying again.', 'logs', 'Open build output'),
    deployment_source_unavailable: recovery('Open Source details and check the repository address and selected branch or revision. Then review the deployment again.', 'source', 'Open Source details'),
    deployment_source_checkout_required: recovery("The Environment's Machine has no checkout of this Source yet. Open the Source's checkout on that Machine, then deploy again.", 'source', 'Open checkout'),
    deployment_source_clone_failed: recovery('Happier could not clone the repository on the selected Machine. Open Source details and check the repository address and its access, then deploy again.', 'source', 'Open Source details'),
    deployment_source_unpushed: recovery('Push the reviewed commit to the linked repository, then review the deployment again.', 'source', 'Open source'),
    deployment_source_forge_unsupported: recovery('Choose a repository on a Git host supported by this deployment target.', 'source', 'Choose repository'),
    required_fact_unavailable: recovery("Happier could not confirm the deployment's current state. Open its history to check what ran before trying again.", 'history', 'Review deployment history'),
    template_domain_route_required: recovery('This app needs a route for its address. Choose how to reach it, or leave the address out if the template makes it optional.', 'domains', 'Choose address'),
    template_domain_required: recovery('This template requires an address. Choose one in the app setup before installing.', 'domains', 'Set required address'),
    template_domain_invalid: recovery('Enter a valid hostname in Address, such as app.example.com.', 'domains', 'Correct address'),
    template_domain_unknown: recovery('A supplied address is not declared by this template. Remove it or reload the template setup.', 'domains', 'Review addresses'),
    unsupported_domain: recovery('This template describes an address that Happier cannot set up. Review its address settings or choose another template.', 'domains', 'Review address'),
    native_route_unavailable: recovery('The address could not be connected to the app. Check its service, port, and serving machines, then verify the address again.', 'domains', 'Check route'),
    port_in_use: recovery('Another service is using the address port. Stop that service or choose a tunnel for this address, then review it again.', 'domains', 'Change address route'),
    native_effect_failed: recovery('The machine could not apply the address change. Check the current route before trying the change again.', 'domains', 'Check address change'),
    private_scope_unenforceable: recovery('The selected route cannot keep this address private. Choose a route that supports private access.', 'domains', 'Choose private route'),
    deployment_preview_not_enrolled: recovery('This Environment has no active Preview enrollment. Open its Preview settings to complete enrollment.',
        'settings', 'Review Previews'),
    deployment_cancel_too_late: recovery('This deploy can no longer be stopped. Check its receipt for the outcome.', 'history', 'Open deployment history'),
    deployment_conflict: recovery('The Environment changed since this review. Open a fresh review to include the latest changes.', 'review', 'Review latest changes'),
    deployment_link_incomplete: recovery('Open the runtime target chooser and use Finish linking to connect the existing provider project.', 'settings', 'Open Environment settings'),
    deployment_access_denied: recovery('You do not have permission to change this Environment. Ask its owner for deployment access.', 'permissions', 'View permissions'),
    resource_forbidden: recovery('Access to a required Team resource was removed or denied for this deployment. Confirm access or have someone with access run the deployment again.', 'permissions', 'View permissions'),
    machine_unavailable: recovery('A required machine is unavailable. Reconnect it or choose another machine for this Environment.', 'machines', 'Check machines'),
    source_machine_access_missing: recovery("This machine is not shared with this project's owner or Team. Share the machine with the Team or choose a machine shared with them.", 'machines', 'Check machines'),
    outside_window: recovery('This machine is outside its configured maintenance window. Wait for the next maintenance window or run the deployment interactively.', 'machines', 'Check machines'),
    secret_missing: recovery('A required secret is missing. Add it to this Environment before deploying again.', 'variables', 'Add missing secret'),
    secret_scope_resource_revision_changed: recovery('A secret this environment uses has a new value. Switch to it in Variables and save, then deploy.', 'variables', 'Use the new value'),
    secret_scope_resource_unavailable: recovery('A secret this environment uses was deleted or is no longer shared with you. Choose another one in Variables, then deploy.', 'variables', 'Choose another secret'),
    secret_scope_grants_required: recovery("The computer that runs this environment can't open one of its secrets yet. Choose that secret again in Variables, then deploy.", 'variables', 'Open Variables'),
    secret_scope_requirements_unavailable: recovery("Happier couldn't check which secrets this environment needs. Try again.", 'review', 'Try again'),
    template_source_unavailable: recovery('The app template could not be loaded. Reconnect its registry or choose an available template.', 'store', 'Open app source'),
    template_changed: recovery('The template changed since you opened it. Reload the app listing and review the current version.', 'store', 'Reload app listing'),
    deployment_failed: recovery('The deployment failed. Open its build and service logs, fix the reported cause, then deploy again.', 'logs', 'Open deployment logs'),
    database_transaction_conflict_exhausted: recovery('The Home was too busy to record the result, so it is not known whether the change took effect. Check deployment history and the running app before trying again.', 'history', 'Check change outcome'),
    outcome_unknown: recovery('Happier lost confirmation of the change. Check deployment history and the running app before starting another change.', 'history', 'Check change outcome'),
    broker_operation_outcome_uncertain: recovery('The broker could not confirm the provider change. Check deployment history and the running app before trying again.', 'history', 'Check change outcome'),
    broker_signer_unavailable: recovery('Open this deployment on the installed client that enrolled this provider, then review the change again.', 'review', 'Review deployment settings'),
    broker_operation_unavailable: recovery('The deployment broker cannot run this change. Check the linked provider and its enrollment.', 'settings', 'Review target'),
    unsupported_action: recovery('This target does not support the requested change. Review the linked target and choose a supported operation.', 'settings', 'Review target'),
    unsupported: recovery('This deployment option is not supported by the selected target. Choose a compatible target or option.', 'settings', 'Change deployment option'),
    deployment_unavailable: recovery('This Environment or deployment is no longer available. Open its history to choose an available deployment.', 'history', 'Find deployment'),
    deployment_content_unavailable: recovery('The saved deployment definition could not be opened. If somebody shared this Project with you, ask them to open its settings and save who has access once. Otherwise, reconnect its source and review the definition again.', 'source', 'Open deployment source'),
    deployment_invalid: recovery('The deployment settings could not be accepted. Review the highlighted settings before submitting again.', 'review', 'Review deployment settings'),
    deployment_teardown_required: recovery('This Environment still has running resources. Review Stop and remove before deleting it.', 'settings', 'Review Stop and remove'),
    deployment_in_progress: recovery('A deployment is already running for this Environment. Wait for it to finish, or open its history and use Stop before trying again.', 'history', 'Open running deployment'),
    deployment_executor_unavailable: recovery('The deployment controller is not available. Reconnect its machine or choose another controller.', 'machines', 'Check controller'),
    deployment_target_role_unavailable: recovery('The linked target cannot perform this deployment step. Review its setup and supported operations.', 'settings', 'Check linked target'),
    deployment_generation_required: recovery('This app still needs its deployment files. Open the source and finish generating them before deploying.', 'source', 'Prepare deployment files'),
    deployment_image_unavailable: recovery('The prepared app image is unavailable. Check the build logs and build the app again.', 'logs', 'Check app build'),
    deployment_activation_not_observed: recovery('Happier could not confirm that the new app started. Check the service logs and running app before redeploying.', 'logs', 'Check app startup'),
    deployment_log_unavailable: recovery('The deployment logs could not be read. Reconnect the serving machine and open the logs again.', 'machines', 'Reconnect log source'),
    deployment_read_failed: recovery('The Environment could not be read. Reconnect its controller and reload the Environment.', 'machines', 'Reconnect controller'),
    deployment_source_data_kept: recovery('The app stopped, but its source data was kept. Review the retained data before removing it yourself.', 'settings', 'Review retained data'),
    [DEPLOYMENT_TARGET_REQUIRES_REPOSITORY_DEFINITION]: recovery(
        'This platform deploys from a repository definition. Create an Environment that deploys from a repository, or run this stored definition on your own server.',
        'source', 'Open Source details'),
    repository_required: recovery('This deployment needs a repository. Choose one for the project before deploying.', 'source', 'Choose repository'),
    deployment_build_requires_machine_owner: recovery("This machine builds only for its owner, because a build here would use the owner's credentials. Prebuilt images still deploy here, or choose one of your own machines to build.", 'machines', 'Choose machine'),
    needs_repository: recovery('The selected operation needs repository files. Link a repository source and review the operation again.', 'source', 'Link repository'),
    source_access_denied: recovery('You cannot manage the selected project source. Ask its owner for access or choose a source you can manage.', 'source', 'Review source access'),
    source_changed: recovery('The project source changed after preparation. Reload it and review the deployment from the current source.', 'source', 'Reload project source'),
    source_identity_mismatch: recovery('The source no longer matches the reviewed repository. Choose the intended repository and prepare a new review.', 'source', 'Check repository'),
    target_mismatch: recovery('The selected machine or target no longer matches this review. Choose the intended target and review again.', 'settings', 'Choose target'),
    own_reachable_machine_absent: recovery('Happier could not reach an eligible Machine to load these choices. Open Machines and bring one online.', 'machines', 'Open Machines'),
    plugin_options_declaration_absent: recovery('The connected Machine does not publish the option reader for this target. Open Machines and update Happier on the Machine with the target plugin.', 'machines', 'Open Machines'),
    target_unavailable: recovery('The selected target is unavailable. Reconnect it or link another target to this Environment.', 'settings', 'Open targets'),
    client_required: recovery('This change needs a connected Happier client. Open the Environment on a connected device to continue.', 'machines', 'Check connected machines'),
    home_unreachable: recovery('Happier cannot reach this Home. Reconnect to the Home, then reload the Environment.', 'machines', 'Check Home connection'),
    host_retired: recovery('The machine connection changed while this review was open. Reconnect it and open a fresh review.', 'machines', 'Reconnect machine'),
    action_account_scope_changed: recovery('The active Account changed. Reopen this Environment in the Account that owns the review.', 'review', 'Reopen deployment review'),
    server_scope_mismatch: recovery('This Machine is connected to a different Home than the one this request names. Open the Environment in that Home and review the change there.', 'review', 'Open matching Home'),
    notice_account_scope_mismatch: recovery('This notification belongs to another Account. Switch to that Account before opening the deployment.', 'review', 'Open deployment review'),
    action_forbidden: recovery('This change is not permitted with your current access. Ask the Environment or machine owner for the needed permission.', 'permissions', 'Check access'),
    action_not_allowed: recovery('Your approval settings do not allow this deployment action. Review the permissions with the owner before continuing.', 'permissions', 'Review action permissions'),
    credential_scope_denied: recovery('The connected account is not allowed to perform this change. Choose an account with the required access.', 'connectedAccounts', 'Choose connected account'),
    vercel_permissions_update_required: recovery('Your connected Vercel key has no access to this Team. Reconnect Vercel and include this Team.', 'connectedAccounts', 'Reconnect Vercel'),
    connected_account_required: recovery('This target needs a connected account. Connect the service account used for this deployment.', 'connectedAccounts', 'Connect service account'),
    // A Git platform integration reads the repository at its host, with this person's account there.
    plugin_connected_account_native_unavailable: recovery('Happier needs your account where this app’s code is hosted, such as GitHub. Connect it, then try again.', 'connectedAccounts', 'Connect account'),
    REMOTE_RATE_LIMITED: recovery('The service that hosts this app’s code, such as GitHub, is limiting requests right now. Connect your account there, or try again later.', 'connectedAccounts', 'Connect account'),
    unsupported_credential_role: recovery('The selected account cannot fill this deployment role. Choose an account that supports the target.', 'connectedAccounts', 'Review service account'),
    credential_unavailable: recovery('The selected connected account is unavailable or lacks the required access. Reconnect it or update its permissions before trying again.', 'connectedAccounts', 'Reconnect service account'),
    admin_access_unavailable: recovery('The machine needs administrator access for this change. Review its administrator connection before retrying.', 'machines', 'Review administrator access'),
    machine_admin_access_required: recovery('This address change needs administrator permission on the machine. Review its administrator access before adding the address.', 'machines', 'Set up administrator access'),
    machine_network_review_required: recovery('The machine network needs review before this address can be added. Review its network access and how the address reaches the app.', 'machines', 'Review machine network'),
    agent_isolation_unavailable: recovery('The machine cannot start the required isolated process. Check its agent setup before deploying.', 'machines', 'Check machine setup'),
    approval_stale: recovery('This approval no longer describes the current deployment. Open a new review before approving.', 'review', 'Create fresh review'),
    changed_since_review: recovery('The reviewed inputs have changed. Review the updated change before continuing.', 'review', 'Review updated inputs'),
    stale_input: recovery('The prepared deployment inputs are out of date. Prepare and review the deployment again.', 'review', 'Prepare fresh review'),
    action_interactive_review_required: recovery('This change needs your review. Open the deployment review and confirm the proposed changes.', 'review', 'Open required review'),
    approvals_not_supported: recovery('This entry point cannot request the approval this change needs. Open the deployment in Happier to review it.', 'review', 'Review in Happier'),
    admission_unavailable: recovery('Happier could not prepare this change for approval. Check the machine connection, then open a new review.', 'machines', 'Check review connection'),
    service_admission_unavailable: recovery('The service could not be prepared on the machine. Check its service setup before reviewing again.', 'machines', 'Check service setup'),
    authority_changed: recovery('The access used for this review changed. Review permissions and prepare the change again.', 'permissions', 'Review changed access'),
    deployment_child_binding_mismatch: recovery('A deployment step no longer matches the approved change. Start a fresh review of the complete deployment.', 'review', 'Review complete deployment'),
    deployment_child_custody_missing: recovery('The machine could not open the approved deployment files. Reconnect the source and prepare a new review.', 'source', 'Reconnect approved source'),
    filesystem_transfer_custody_required: recovery('The target cannot access the reviewed source files. Reconnect the source machine and prepare the deployment again.', 'source', 'Check source machine'),
    cancelled: recovery('The deployment was stopped. Check which steps completed before deciding whether to deploy again or roll back.', 'history', 'Review stopped deployment'),
    rollback_image_unavailable: recovery('The selected rollback image is no longer available. Choose another retained deployment or build the source again.', 'history', 'Choose rollback deployment'),
    backup_required: recovery('This change requires a backup first. Configure and run a backup before reviewing the change again.', 'settings', 'Set up backup'),
    backup_destination_changed: recovery('This backup is in an earlier backup destination, which the current settings don\'t open. Change the destination back first, or roll back the code only.', 'settings', 'Open backup settings'),
    backup_repository_reseal_required: recovery('Save your backup settings again to give the current controller access to the repository, then retry.', 'settings', 'Open backup settings'),
    backup_failed: recovery('The backup failed. Check the backup destination and credentials before running it again.', 'settings', 'Check backup settings'),
    backup_repository_missing: recovery('The backup folder or bucket has no backups any more. If it is on another disk, connect that disk and try again. Otherwise set up backups again to start new ones there.', 'backupSetup', 'Open backup settings'),
    backup_source_not_running: recovery('Nothing was backed up, because the services that hold the data aren\'t running. Get them running again, or leave them out in the backup settings.', 'settings', 'Open backup settings'),
    backup_integrity_failed: recovery('The backup could not be verified. Check its details and choose a verified backup before restoring.', 'settings', 'Review backup verification'),
    restore_prepare_required: recovery('This restore needs a fresh review of the backup and destination. Prepare the restore again.', 'settings', 'Prepare restore'),
    restore_failed: recovery('The data restore failed. Review the restore result before restarting the app or attempting another restore.', 'history', 'Review restore result'),
    active_backup_automation: recovery('A backup automation still uses this configuration. Update or pause it before removing the configuration.', 'settings', 'Review backup automation'),
    active_backup_configuration: recovery('A backup configuration still uses this destination. Update it before removing the destination.', 'settings', 'Review backup destination'),
    invalid_backup_configuration: recovery('The backup configuration is incomplete or invalid. Review its repository, destination, and credentials.', 'settings', 'Edit backup configuration'),
    repository_locked: recovery('Another backup operation is using the repository. Wait for it to finish, then run this operation again.', 'settings', 'Check backup operations'),
    repository_password_incorrect: recovery('The backup repository rejected its password. Update the saved credential before trying again.', 'settings', 'Update backup credential'),
    secret_binding_required: recovery('A deployment value needs a saved secret. Choose a secret for the value before continuing.', 'variables', 'Choose saved secret'),
    personal_secret_requires_promotion: recovery('This shared Environment needs a shared secret. Promote the personal secret or choose a shared one.', 'variables', 'Review secret sharing'),
    installation_key_unbound: recovery(installationKeyRefusedMessage('that computer'), 'machines', 'Check machine'),
    secret_recipient_review_required: recovery(unreviewedRecipientRemedy('another person’s computer'), 'variables', 'Open Variables'),
    reference_unavailable: recovery('A referenced deployment value is unavailable. Choose an available variable or secret.', 'variables', 'Repair variable reference'),
    template_variable_required: recovery('The app needs a value that has not been filled in. Complete its required variables before installing.', 'variables', 'Fill required variables'),
    template_secret_reference_required: recovery('An app secret must come from a saved secret. Choose one instead of entering a plain value.', 'variables', 'Select app secret'),
    template_binding_unknown: recovery('A supplied variable is not declared by this template. Remove that value or reload the template setup.', 'variables', 'Review template variables'),
    template_binding_conflict: recovery('The template would replace a value you already changed. Review the conflicting value and choose what to keep.', 'variables', 'Resolve variable conflict'),
    template_generator_undeclared: recovery('The template requests a secret generator it does not declare. Ask the template author to fix it or choose another template.', 'store', 'Review app template'),
    template_needs_review: recovery('This app template needs review before it can be installed. Review the reported unsupported settings or choose another app.', 'store', 'Review app requirements'),
    template_resource_conflict: recovery('The template conflicts with existing deployment files or resources. Review the differences before applying it.', 'source', 'Resolve resource conflict'),
    template_service_conflict: recovery('The template would replace an existing service. Review the service changes and choose what to keep.', 'source', 'Resolve service conflict'),
    needsGitAccess: recovery('The platform cannot read this repository yet. Give its Git app access to the repository, then check the linked target again in Environment Settings.', 'settings', 'Check repository access'),
    provider_scope_already_linked: recovery('This platform project is already linked to an Environment. Open the existing link or choose another platform project.', 'settings', 'Review platform links'),
    provider_response_invalid: recovery('The platform returned a response Happier could not read. Check the connected account and reload the platform choices.', 'connectedAccounts', 'Check platform account'),
    provider_unavailable: recovery('The deployment platform is unavailable. Check its connection before loading the target again.', 'connectedAccounts', 'Check platform connection'),
    railway_options_unavailable: recovery('Railway returned an error while loading these choices. Try again.', 'review', 'Review deployment choices'),
    plugin_exec_system_tool_unavailable: recovery('A required deployment tool is missing on the machine. Open its setup to install or repair the tool.', 'machines', 'Repair deployment tools'),
    plugin_exec_executable_denied: recovery('The machine refused to run a required deployment tool. Review its execution permissions with the machine owner.', 'machines', 'Review tool access'),
    native_service_control_unconfirmed: recovery('The machine did not confirm the service change. Check the running services before issuing another change.', 'machines', 'Check running services'),
    native_failed: recovery('A machine operation failed. Read the deployment logs for the reported error before trying again.', 'logs', 'Read deployment logs'),
    service_unavailable: recovery('A required service is unavailable on the machine. Check its status and setup before continuing.', 'machines', 'Check required service'),
    service_operation_unavailable: recovery('The machine could not find the service operation. Check its service status before starting another operation.', 'machines', 'Find service operation'),
    operation_unavailable: recovery('The deployment operation is unavailable. Open deployment history to find its recorded result.', 'history', 'Find operation result'),
    action_operation_unavailable: recovery('The tracked action could not be opened. Check deployment history before submitting the same change again.', 'history', 'Find tracked change'),
    volume_observation_unavailable: recovery('The machine could not list the app data volumes. Reconnect it and reopen Stop and remove to review the data.', 'machines', 'Check data machine'),
    volume_removal_failed: recovery('Some app data volumes could not be removed. Review the remaining data before trying removal again.', 'settings', 'Review remaining volumes'),
    // Fixed where the choices are made (the Environment's settings, or Setup itself in Deploy an app), not in a review.
    invalid_parameters: recovery('Some deployment choices could not be accepted. Check them, then try again.', 'settings', 'Check deployment choices'),
    invalid_action_output: recovery('Happier could not read the result of the deployment step. Check history and the running app before repeating it.', 'history', 'Check recorded result'),
    invalid_action_transport_output: recovery('The machine returned an unreadable deployment result. Reconnect it and check history before repeating the change.', 'history', 'Check machine result'),
    invalid_destination_config: recovery('The deployment destination is not configured correctly. Review its target settings before continuing.', 'settings', 'Edit destination'),
    destination_changed: recovery('The destination changed after this review. Choose the intended destination and review again.', 'settings', 'Review changed destination'),
    environment_mismatch: recovery('This operation refers to a different Environment. Reopen the intended Environment and review the change there.', 'review', 'Check Environment'),
    health_check_subject_unavailable: recovery('The health check cannot find the deployed service. Review its service and address selection.', 'settings', 'Review health check'),
    project_defaults_unavailable: recovery('The project deployment defaults could not be loaded. Reconnect the source and reopen setup.', 'source', 'Reload project defaults'),
    project_defaults_content_unavailable: recovery('The saved project defaults could not be opened. Check source access and load them again.', 'source', 'Open project defaults'),
    project_defaults_conflict: recovery('The project defaults changed during setup. Reload them and review your deployment choices.', 'review', 'Review project defaults'),
    project_defaults_scope_mismatch: recovery('These defaults belong to another project. Select the intended project source before continuing.', 'source', 'Choose project source'),
    account_settings_unavailable: recovery('Your deployment preferences could not be loaded. Check the Home connection and reopen setup.', 'machines', 'Check preferences connection'),
    registry_config_cleanup_failed: recovery('The temporary registry configuration could not be removed. Check the machine before starting another deployment.', 'machines', 'Check registry cleanup'),
    requester_authority_unavailable: recovery('The requester could not be confirmed. Reconnect the original session and submit the request again.', 'review', 'Review original request'),
    session_requester_unavailable: recovery('The session requester is unavailable. Reopen the original session before requesting the deployment again.', 'review', 'Open original session'),
    requester_workspace_requires_owner: recovery('This request cannot use the selected workspace. Choose a source machine you are authorized to use.', 'source', 'Choose authorized source'),
    endpoint_unavailable: recovery('The deployment connection is unavailable. Reconnect the controller machine and reload the Environment.', 'machines', 'Check deployment connection'),
    invalid_request: recovery('The deployment request is incomplete. Reopen the review and complete the required choices.', 'review', 'Complete deployment request'),
    invalid_response: recovery('The deployment returned an unreadable response. Check its recorded result before repeating the request.', 'history', 'Review deployment response'),
    invalid_value: recovery('A deployment value could not be accepted. Review the highlighted value and correct it before continuing.', 'review', 'Correct deployment value'),
    not_found: recovery('A selected deployment item is no longer available. Reload the review and choose an available item.', 'review', 'Reload deployment choices'),
    outside_root: recovery('The deployment files extend outside the selected source folder. Choose a source folder that contains the app files.', 'source', 'Check source folder'),
    unavailable: recovery('The requested deployment information is unavailable. Open history to check the last recorded result.', 'history', 'Check last result'),
    // A Link that persisted, whose follow-up failure observation could not be set up: nothing to retry.
    failure_observer_unavailable: recovery('The target is linked. Happier could not turn on automatic failure notices for it, so a failed deployment will not notify you. Check deployment history after you deploy.', 'history', 'Review deployment history'),
    request_headers_too_large: recovery('The deployment request was rejected because its HTTP headers were too large. Ask the Home owner to update Happier, then check deployment history before trying again.', 'history', 'Review request failure'),
    auth_failed: recovery('The service rejected the connected account. Reconnect that account before preparing the deployment again.', 'connectedAccounts', 'Reconnect service account'),
    // A referenced private service reached through the Happier network (NET-FWD's typed forward failures).
    private_service_forward_refused: recovery('The Machine sharing this service refused the private connection. Check that the service is still shared and that you can use that Machine, then deploy again.', 'variables', 'Check shared service reference'),
    private_service_destination_unreachable: recovery('The shared service is not accepting connections on its Machine. Check that it is running there, then deploy again.', 'machines', 'Check shared service'),
    machine_carrier_unavailable: recovery('Happier could not reach the other Machine over the Happier network. Check that both Machines are online, then deploy again.', 'machines', 'Check Machine connection'),
    private_service_container_bridge_unavailable: recovery("Happier could not connect this app's containers to the shared service. Check the container service on this Machine, then deploy again.", 'machines', 'Check container connection'),
} as const;

const missingFacts = {
    buildMachineId: recovery('Choose a build machine in the Environment settings, then review the deployment again.', 'settings', 'Choose build machine'),
    cloudflare_selection_required: recovery('Choose the Cloudflare account and tunnel for this address before adding it.', 'domains', 'Choose Cloudflare tunnel'),
    domain_ingress_required: recovery('Choose how this address reaches the app before adding it to an Environment with several machines.', 'domains', 'Choose address route'),
    activeDomainMembers: recovery('Nothing is serving this app yet. Deploy it, then add the address.', 'deploy', 'Deploy'),
    cloudflareTunnelConnectorLimit: recovery('Cloudflare limits the total connectors per tunnel. Lower the connector count per Machine or reduce the number of serving Machines, then apply again.', 'settings', 'Environment settings'),
    memberCaddyObservation: recovery('Happier could not read the address proxy on a serving machine. Reconnect the machine and check its services.', 'machines', 'Check address proxy'),
    publicCaddyObservation: recovery('Happier could not read the public address proxy. Reconnect the edge machine and check its services.', 'machines', 'Check public proxy'),
    edgeCaddyMachine: recovery('The edge machine selected for this address is unavailable. Reconnect it or choose another route.', 'domains', 'Change edge route'),
    privateCaddyListener: recovery('The app has no usable private proxy listener. Check the serving machine proxy or choose another address route.', 'domains', 'Review private route'),
    publicCaddyListener: recovery('The edge proxy has no usable public listener. Check its proxy setup or choose a tunnel for this address.', 'domains', 'Review public route'),
    sharedTunnelOrigin: recovery('The serving machines do not share a reachable tunnel origin. Review the tunnel and the machines serving this address.', 'domains', 'Review tunnel origin'),
    cloudflarePreparation: recovery('The Cloudflare tunnel could not be prepared. Check its connected account and tunnel selection.', 'domains', 'Review Cloudflare route'),
    networkExposure: recovery('Happier could not confirm how the app is reachable. Review the machine network and the address route.', 'domains', 'Review network access'),
    reachabilityPosture: recovery('The address route does not have a confirmed network setup. Review how traffic reaches the serving machines.', 'domains', 'Check address reachability'),
    domainIngress: recovery('This address has no usable route to the app. Choose its serving machine or tunnel.', 'domains', 'Set address route'),
    managedServiceDocker: recovery('The machine container service is unavailable. Repair or start it before adding the address.', 'machines', 'Check container service'),
    nativeContainerIdentity: recovery('Happier could not identify the app container. Check the running deployment before connecting the address.', 'history', 'Check app container'),
    nativeServiceReplicas: recovery('The address has no confirmed running app instances. Check the service logs and start the app first.', 'logs', 'Check app instances'),
    routeUpstreams: recovery('The address cannot find the selected service and port. Check which service the address should reach.', 'domains', 'Choose app service'),
    caddyContainer: recovery('The address proxy container is unavailable. Check its service on the machine before verifying the address.', 'machines', 'Check proxy container'),
    caddyMountedSeed: recovery('The address proxy could not load its configuration. Repair the proxy setup on the serving machine.', 'machines', 'Repair proxy setup'),
    caddyAdminSocket: recovery('Happier cannot reach the address proxy controls. Check the proxy service on the serving machine.', 'machines', 'Check proxy connection'),
    caddyAdminConfig: recovery('The address proxy could not load the requested route. Review the address and proxy service before trying again.', 'domains', 'Review proxy route'),
    caddyPublishedBindings: recovery('The address proxy could not use its public ports. Check for another service on those ports or choose a tunnel.', 'domains', 'Review address ports'),
    caddyListeners: recovery('The address proxy is not listening for app traffic. Check its service configuration before verifying the address.', 'machines', 'Check proxy listeners'),
    caddyRoutedNetworks: recovery('The address proxy cannot reach the app network. Check the app and proxy connections on the serving machine.', 'machines', 'Check app network'),
} as const;

const legacyGenericRemedy = 'Inspect the reported deployment phase and current target state. Restore the missing prerequisite or choose a supported target action, then retry the original request after confirming whether the previous change took effect.';
const fallback = recovery('Happier could not complete this change. Check deployment history and the running app before trying again.', 'history', 'Review deployment');
// This owner's earlier wordings, saved into receipts; they read as the current remedy for their code.
const supersededRemedies: ReadonlySet<string> = new Set([legacyGenericRemedy,
    'install_docker_buildx_plugin_on_machine',
    'A service keeps data on its server, so this Environment cannot run on several servers. Keep one server, or ask an agent to move the data service into a separate Environment and connect this app to it before adding servers.',
    'A machine operation failed. Open the deployment logs to find the failed step before trying again.',
    fallback.remedy,
    'Open Source details and set the Repository address and default branch or revision. Then open or accept its checkout on the selected Machine. Choose a revision containing your Compose file, then review the deployment again.',
    // Daemons before DEPLOY-REACCEPT-1113 D7 authored this beside activeDomainMembers; its one remedy is now Deploy.
    'Deploy the app so it is running on this Machine, then add the domain']);
const transactionRollbackRecovery = recovery('The Home could not record this change and rolled it back. Review the deployment and try again.', 'review', 'Review deployment');
const nativeConflictRecovery = recovery('Happier could not identify one running service generation for this change. Check the services on the serving machine before trying again.', 'machines', 'Check running services');
/**
 * Whether the chosen revision of a repository has no Compose file where the Environment looks for it, so building it
 * without one is a way on. A folder's missing file, and one that can't be read, are not this.
 */
export function isDeploymentRepositoryComposeFileMissingV1(errorCode: string, details?: unknown, cause?: ActionFailureCauseV1): boolean {
    if (errorCode !== 'deployment_source_unavailable') return false;
    const record = isRecord(details) ? details : {};
    const phase = cause?.phase ?? (isRecord(record.failureCause) ? record.failureCause.phase : undefined);
    return repositoryComposeFileAbsent(record, phase);
}
function repositoryComposeFileAbsent(details: Record<string, unknown>, phase: unknown): boolean {
    return phase === 'deployment.source.compose_file.absent'
        || (details.kind === 'deploymentSourceFileUnavailable' && details.source !== 'folder' && details.reason === 'absent');
}
// The daemon's file boundary names the Compose file the selected revision lacks; the generic Source setup would send
// the person to fix a Repository that is fine.
function sourceFileRecovery(details: Record<string, unknown>, phase: unknown) {
    const file = details.kind === 'deploymentSourceFileUnavailable';
    const composeCause = typeof phase === 'string' && phase.startsWith('deployment.source.compose_file.');
    const folder = file ? details.source === 'folder' : typeof phase === 'string' && phase.startsWith('deployment.source.folder_compose_file.');
    if (!file && !composeCause && !folder) return null;
    if (folder) return details.reason === 'absent' || phase === 'deployment.source.folder_compose_file.absent'
        ? cases.folder_compose_missing : cases.folder_compose_unreadable;
    const missing = repositoryComposeFileAbsent(details, phase);
    const remedy = (path: string) => missing
        ? `This revision is missing ${path}. Add it to the branch, or choose a revision that contains it.`
        : `Happier could not read ${path} in this revision. Check the file in the repository, or choose another revision.`;
    return file && typeof details.path === 'string'
        ? namedRecovery({ id: missing ? 'source_file_missing' : 'source_file_unreadable', values: { path: details.path } },
            remedy(details.path), 'source', 'Choose a revision')
        : recovery(remedy('the selected Compose file'), 'source', 'Choose a revision');
}

/** What the press asked for, supplied by the caller that made the request; never inferred from the refusal. */
export type DeploymentRefusalRequestV1 = Readonly<{ pullRequestHead?: boolean; restoreInCopy?: boolean }>;
export const DEPLOYMENT_PULL_REQUEST_SOURCE_ACQUISITION_PHASE_V1 = 'deployment.source.acquire.pull_request_head';
// An exact pull-request head the Source can't supply is that head's problem, not the Source's setup.
const pullRequestHeadRecovery = recovery('This pull request head could not be fetched for deploy. The pull request may be merged, closed or from a fork. Read its latest head again, or deploy its branch.', 'source', 'Open Source details');
const previewParentRecovery = recovery('Choose another linked database in Previews. Link a database first if needed.',
    'previewParent', 'Choose another');
function unsupportedCloneProviderRecovery(providerDisplayName: string | undefined) {
    const remedy = (provider: string) => `Happier could not clone the repository because ${provider} does not support the repository address. Open Source details and choose a supported provider and repository, then deploy again.`;
    return providerDisplayName
        ? namedRecovery({ id: 'clone_provider_unsupported', values: { provider: providerDisplayName } }, remedy(providerDisplayName), 'source', 'Open Source details')
        : recovery(remedy('the selected hosting provider'), 'source', 'Open Source details');
}

function recoveryDetails(details: Record<string, unknown>): Record<string, unknown> {
    // Store keeps completed steps alongside the Domain owner's failure. Its
    // retained wrapper recovery must not replace that more specific cause.
    return details.kind === 'partial' && details.phase === 'domains' && isRecord(details.failure)
        ? details.failure : details;
}

/** Secrets of an encrypted Environment met something that wasn't saved for it. */
const secretsSavedForFactsV1 = { variables: 'environmentVariablesSavedForContent', target: 'targetLinkedForEnvironment', deployment: 'deploymentPreparedForEnvironment' } as const;
export function createDeploymentSecretsSavedForRefusalV1(subject: keyof typeof secretsSavedForFactsV1) {
    return { ok: false as const, errorCode: 'client_required', error: 'client_required', effectAttempted: false as const,
        details: { requiredFact: secretsSavedForFactsV1[subject], remedy: secretsSavedForRecoveries()[subject].remedy } };
}
/** Saved variables meet another repository than the one they were saved with. The person confirms it by name. */
export function createDeploymentProjectRepositoryChangedRefusalV1(projectRepository: string) {
    return { ok: false as const, errorCode: 'client_required', error: 'client_required', effectAttempted: false as const,
        details: projectDeploymentFailureRecoveryV1({ projectRepository }, 'client_required') };
}
const secretsSavedForRecoveries = () => ({ variables: cases.environment_variables_save_again,
    target: cases.environment_target_link_again, deployment: cases.environment_deploy_once });

/** An encrypted Environment that can't be opened for this person: its owner recorded no choice of deployers for them, or they change its addresses. */
export const deploymentEnvironmentNeedsOwnerV1 = { errorCode: 'artifact_encryption_material_unavailable', requiredFact: 'environmentOpenedForDeployer' } as const;
export function createDeploymentEnvironmentOwnerDeployRefusalV1() {
    const { errorCode, requiredFact } = deploymentEnvironmentNeedsOwnerV1;
    return { ok: false as const, errorCode, error: errorCode, effectAttempted: false as const,
        details: { requiredFact, remedy: cases.environment_deploy_needs_owner.remedy } };
}
/** The person's own encrypted Environment, deployed from somebody else's computer that can't open it. */
const environmentClosedToComputerFactV1 = 'projectSharedWithComputerOwner';
export function createDeploymentOwnEnvironmentClosedToComputerRefusalV1() {
    const { errorCode } = deploymentEnvironmentNeedsOwnerV1;
    return { ok: false as const, errorCode, error: errorCode, effectAttempted: false as const,
        details: { requiredFact: environmentClosedToComputerFactV1, remedy: cases.environment_project_needs_sharing.remedy } };
}

export const DEPLOYMENT_MACHINE_INSTALLATION_REPLACED_REASON_V1 = 'machine_installation_replaced';

const [reinstallLink, reinstallBindings, reinstallDeploy] = DEPLOYMENT_MACHINE_REINSTALL_ACTION_IDS_V1;
/** The ordered existing Actions that reinstall an Environment on its Machine's current installation. */
export const DeploymentMachineReinstallActionIdsV1Schema = lazyZodSchema(() => z.tuple([
    z.literal(reinstallLink), z.literal(reinstallBindings), z.literal(reinstallDeploy)]));

/** Placement refusal details: the same Machine id now runs a different installation than the Environment recorded. */
export const DeploymentInstallationReplacementRefusalV1Schema = lazyZodSchema(() => z.strictObject({
    reason: z.literal(DEPLOYMENT_MACHINE_INSTALLATION_REPLACED_REASON_V1),
    requiredFact: z.string().check(z.minLength(1)),
    remedy: z.string().check(z.minLength(1)),
    machineId: DeploymentIdentifierV1Schema,
    actionIds: DeploymentMachineReinstallActionIdsV1Schema,
}));
export type DeploymentInstallationReplacementRefusalV1 = z.infer<typeof DeploymentInstallationReplacementRefusalV1Schema>;

/**
 * Environment read fact from the same owner as the refusal: the runtime Machines reinstalled since their
 * last deploy, whether this requester may reinstall the Environment on them, and which Saved Secrets the
 * re-save re-seals by itself or needs chosen again. Environment values always re-seal from its content.
 */
export const DeploymentRuntimeReinstallV1Schema = lazyZodSchema(() => z.strictObject({
    reason: z.literal(DEPLOYMENT_MACHINE_INSTALLATION_REPLACED_REASON_V1),
    machines: z.array(z.strictObject({ machineId: DeploymentIdentifierV1Schema,
        retiredInstallationId: DeploymentIdentifierV1Schema, currentInstallationId: DeploymentIdentifierV1Schema }))
        .check(z.minLength(1)),
    available: z.boolean(),
    actionIds: DeploymentMachineReinstallActionIdsV1Schema,
    savedSecrets: z.strictObject({ reseal: z.array(DeploymentIdentifierV1Schema), reenter: z.array(DeploymentIdentifierV1Schema) }),
}));
export type DeploymentRuntimeReinstallV1 = z.infer<typeof DeploymentRuntimeReinstallV1Schema>;

export function readDeploymentInstallationReplacementRefusalV1(errorCode: unknown, details: unknown): DeploymentInstallationReplacementRefusalV1 | null {
    if (errorCode !== 'credential_scope_denied') return null;
    return DeploymentInstallationReplacementRefusalV1Schema.safeParse(details).data ?? null;
}

export function isDeploymentDomainAdminAccessRefusalV1(
    errorCode: unknown,
): errorCode is 'machine_admin_access_required' | 'admin_access_unavailable' {
    return errorCode === 'machine_admin_access_required' || errorCode === 'admin_access_unavailable';
}

function readDomainAdminRecoveryMachineId(details: Record<string, unknown>, errorCode?: string): string | undefined {
    if (!isDeploymentDomainAdminAccessRefusalV1(errorCode) || details.step !== 'native_execution') return undefined;
    return DeploymentIdentifierV1Schema.safeParse(details.machineId).data;
}

export const DEPLOYMENT_COLLECTOR_PRIVATE_BINDING_FAILURE_PHASE_V1 = 'deployment.telemetry.collector.private_binding';

export const deploymentDomainIdInUseV1 = {
    reason: 'domain_id_in_use',
    requiredFact: 'domainId',
    remedy: 'This Domain ID is already in use. Use a new Domain ID, then review the Domain again.',
} as const;

/** The sentences a refusal's details select, beside the ones its code selects. */
const cases = {
    restore_in_copy: recovery("The database isn't running, so Happier can't save its current data first. Restoring in a copy leaves this database untouched.", 'restoreInCopy', 'Restore in a copy'),
    transaction_rolled_back: transactionRollbackRecovery,
    native_service_ambiguous: nativeConflictRecovery,
    pull_request_head_unavailable: pullRequestHeadRecovery,
    preview_parent_required: previewParentRecovery,
    domain_id_in_use: recovery(deploymentDomainIdInUseV1.remedy, 'domains', 'Open Domains'),
    environment_project_needs_sharing: recovery('This computer belongs to somebody else and can’t open your encrypted Environment. Share the Project with its owner, then deploy again.', 'project', 'Open Project'),
    environment_deploy_needs_owner: recovery('Your Team can make changes here, but the encrypted Environment can’t be opened for you yet. Ask its owner to do this. To let you deploy, they can also choose again who may deploy here.', 'permissions', 'View permissions'),
    environment_variables_save_again: recovery('Happier can’t confirm that these variables belong to this Environment. Open its variables and save them once, then try again.', 'variables', 'Open Variables'),
    environment_target_link_again: recovery('Happier can’t confirm that this target belongs to this Environment. Link it again in the Environment’s settings.', 'settings', 'Open targets'),
    environment_deploy_once: recovery('Happier can’t confirm which Environment this earlier deployment belongs to. Deploy its Environment once, then use the new deployment.', 'review', 'Review deployment'),
    compose_file_unreadable: recovery('Happier can’t read this Compose file. Check its YAML, then try again.', 'review', 'Correct Compose file'),
    folder_compose_missing: recovery('The folder has no Compose file at the chosen path. Add it there and deploy again, or deploy from a repository: Happier can build an app without a Compose file from one.', 'review', 'Review deployment'),
    folder_compose_unreadable: recovery('Happier could not read the Compose file in this folder. Check the file and its permissions, then deploy again.', 'review', 'Review deployment'),
    preparation_connection_lost: { ...recovery('Happier lost its connection to the computer during this step. You can deploy again.', 'machines', 'Check machines'), remedyIsCause: true },
    source_remote_unreadable: recovery('Happier couldn’t read this branch from its Git host. Check the internet connection and Git sign-in of the computer that deploys, then try again.', 'source', 'Open Source details'),
    private_network_interface_missing: recovery('This Machine has no ready native interface for the selected private network. Configure the network’s native interface on the Machine, then use Add address in Domains to review the private route again.', 'domains', 'Open Domains'),
    collector_private_binding_unconfirmed: recovery('The Machine could not confirm the collector’s private firewall binding. In Domains, use Add address for the telemetry collector and review the private route again.', 'domains', 'Open Domains'),
    clone_provider_unknown: unsupportedCloneProviderRecovery(undefined),
    unknown: fallback,
} as const;

type SelectedRecovery = Readonly<{ remedy: string; nextAction: DeploymentFailureRecoveryNextActionV1;
    sentence?: DeploymentRecoveryNamedSentenceV1; remedyIsCause?: true }>;

function recoveryFor(details: Record<string, unknown>, errorCode?: string, request?: DeploymentRefusalRequestV1,
    actionCause?: ActionFailureCauseV1): SelectedRecovery {
    details = recoveryDetails(details);
    const image = DeploymentImageResolutionFailureV1Schema.safeParse(details).data;
    if (image) {
        if (image.reason === 'deployment_image_rate_limited') return recoveries.deployment_image_rate_limited;
        const reason = describeDeploymentImageResolutionFailureV1(image);
        const values = { service: image.service, ...(image.reference ? { image: image.reference } : {}) };
        return image.reason === 'deployment_image_pull_denied'
            ? namedRecovery({ id: 'image_pull_denied', values }, `${reason} Check the registry credential used for this image.`, 'connectedAccounts', 'Open registry credentials')
            : namedRecovery({ id: image.reason === 'deployment_image_not_found' ? 'image_not_found'
                : image.reason === 'deployment_network_unavailable' ? 'image_network_unavailable' : 'image_command_failed', values },
            `${reason} Check the image reference in the Compose file.`, 'source', 'Open Compose source');
    }
    const replacement = readDeploymentInstallationReplacementRefusalV1(errorCode, details);
    if (replacement) return recovery(replacement.remedy, 'reinstall', 'Reinstall on this Machine', replacement.machineId);
    if (details.kind === 'refused') {
        const open = OpenProjectRefusalV1Schema.safeParse(details);
        if (open.success && open.data.remediation?.kind === 'unsupported_provider') {
            return unsupportedCloneProviderRecovery(open.data.remediation.providerDisplayName);
        }
    }
    // The transport sets this fact only after consuming Home's confirmed rollback.
    if (details.requiredFact === 'transaction_commit') return transactionRollbackRecovery;
    const failure = isRecord(details.failure) ? details.failure : undefined;
    const activation = DeploymentNativeActivationFailureV1Schema.safeParse(failure?.nativeActivation ?? details.nativeActivation).data;
    if (activation) {
        return activation.missingVariable
            ? namedRecovery({ id: 'service_exited_variable_missing', values: { service: activation.service, exitStatus: activation.exitStatus, variable: activation.missingVariable } },
                `Service ${activation.service} exited with code ${activation.exitStatus}. ${activation.missingVariable} is not set. Set it in this Environment's Variables.`, 'variables', 'Open Variables')
            : namedRecovery({ id: 'service_exited', values: { service: activation.service, exitStatus: activation.exitStatus } },
                `Service ${activation.service} stopped with code ${activation.exitStatus} right after it started. Its log shows why.`, 'logs', 'Open deployment logs');
    }
    const sourceAdmission = isRecord(details.sourceAdmission) ? details.sourceAdmission
        : isRecord(failure?.sourceAdmission) ? failure.sourceAdmission : undefined;
    // A recorded typed cause (an unconfirmed transition's Home refusal) is more specific than the outcome code it settled as.
    const failureCause = actionCause ?? (isRecord(details.failureCause) ? details.failureCause
        : isRecord(failure?.failureCause) ? failure.failureCause : undefined);
    if ((errorCode ?? details.code) === 'machine_unavailable' && details.effectAttempted === false
        && failureCause?.errorCode === RPC_ERROR_CODES.OUTCOME_UNKNOWN) return cases.preparation_connection_lost;
    if (errorCode === 'deployment_source_unavailable'
        && failureCause?.phase === DEPLOYMENT_PULL_REQUEST_SOURCE_ACQUISITION_PHASE_V1) return pullRequestHeadRecovery;
    if (failureCause?.phase === 'deployment.source.acquire') {
        if (failureCause.errorCode === 'not_found') return recoveries.deployment_source_unavailable;
        if (/^(?:REMOTE|COMMAND)_/u.test(String(failureCause.errorCode))) return cases.source_remote_unreadable;
    }
    if (errorCode === 'deployment_unavailable' && (failureCause?.phase === 'deployment.neon.branch.preview_parent'
        || failureCause?.phase === 'deployment.supabase.branch.preview_parent')) return previewParentRecovery;
    const diagnostic = ActionRefusalDiagnosticV1Schema.safeParse(details.diagnostic).data;
    const placementDiagnostic = DeploymentMachinePlacementDiagnosticV1Schema.safeParse(details.diagnostic).data;
    const codes = [sourceAdmission?.reason, failure?.reason, failureCause?.errorCode, failure?.code,
        diagnostic?.reason, placementDiagnostic?.reason, details.reason, details.code, errorCode];
    const code = codes.map(candidate => candidate === 'ENOSPC' ? 'deployment_disk_full' : candidate)
        .find((candidate): candidate is keyof typeof recoveries =>
        typeof candidate === 'string' && Object.hasOwn(recoveries, candidate));
    if (code === 'restore_destination_not_running' && request?.restoreInCopy) return cases.restore_in_copy;
    if (code === 'stateful_service_multi_machine') {
        const selected = recoveries.stateful_service_multi_machine;
        const statefulService = DeploymentFailureRecoveryV1Schema.shape.statefulService.safeParse(
            failure?.statefulService ?? details.statefulService).data;
        return statefulService ? { ...selected, nextAction: { ...selected.nextAction, statefulService } } : selected;
    }
    if (code === 'deployment_docker_socket_access_denied' && typeof details.dockerEndpoint === 'string'
        && /^(?:unix:\/\/\/[a-z0-9_./-]+\.sock|npipe:\/\/\/\/\.\/pipe\/[a-z0-9_-]+)$/iu.test(details.dockerEndpoint)) {
        return namedRecovery({ id: 'docker_socket_access_denied_at', values: { endpoint: details.dockerEndpoint } },
            dockerSocketRemedy(details.dockerEndpoint), 'machines', 'Review Docker access');
    }
    if (code === 'backup_source_not_running') {
        const missing = DeploymentBackupMissingServicesV1Schema.safeParse(details.missingServices).data;
        if (missing) return namedRecovery({ id: 'backup_service_not_running', values: { service: missing.join(', ') } },
            `Not backed up: ${missing.join(', ')} (not running, or it keeps restarting). Get it running again, or leave it out in the backup settings.`,
            'settings', recoveries[code].nextAction.label);
    }
    // A backup that failed on its Machine has no deployment log: the last deployment's says nothing about it.
    if (code && errorCode === 'backup_failed' && recoveries[code].nextAction.destination === 'logs') return recoveries.backup_failed;
    const recipient = DeploymentFailureRecoveryV1Schema.shape.secretRecipient.safeParse(details.secretRecipient).data;
    if (recipient && code === 'installation_key_unbound') return namedRecovery({ id: 'installation_key_unbound_on', values: { machine: recipient } },
        installationKeyRefusedMessage(recipient), 'machines', recoveries[code].nextAction.label);
    if (recipient && code === 'secret_recipient_review_required') return namedRecovery({ id: 'secret_recipient_review_required_of', values: { person: recipient } },
        unreviewedRecipientRemedy(`a computer of ${recipient}`), 'variables', recoveries[code].nextAction.label);
    if (isDeploymentDomainAdminAccessRefusalV1(code)) {
        const adminMachineId = readDomainAdminRecoveryMachineId(details, code);
        if (adminMachineId) return namedRecovery({ id: 'domain_admin_access_on_machine', values: { machine: adminMachineId } },
            `This address change needs administrator access on Machine ${adminMachineId}. Set up administrator access there, then review the address again.`,
            'machineAdminAccess', recoveries[code].nextAction.label, adminMachineId);
    }
    if (code === 'deployment_conflict' && details.reason === deploymentDomainIdInUseV1.reason)
        return cases.domain_id_in_use;
    if (code === 'deployment_conflict' && (details.step === 'native_execution'
        || failure?.step === 'native_execution'
        || failureCause?.phase === 'deployment.domain.native_execution')) return nativeConflictRecovery;
    // The Compose source owner's parse refusal carries its phase: name the file, not an incomplete request. Duplicate, templates and import share it, so it promises nothing about typed text.
    if (code === 'invalid_request' && failureCause?.phase === 'deployment.compose.parse')
        return cases.compose_file_unreadable;
    // A recorded build failure already passed review. Its generic request code cannot send the person back to admission.
    if (code === 'invalid_request' && (failure?.phase ?? details.phase) === 'build') return recoveries.native_build_failed;
    const sourceFile = code === 'deployment_source_unavailable' ? sourceFileRecovery(failure ?? details, failureCause?.phase) : null;
    if (sourceFile) return sourceFile;
    if (code === 'deployment_source_unavailable' && request?.pullRequestHead) return pullRequestHeadRecovery;
    const fact = failure?.requiredFact ?? details.requiredFact;
    if (code === 'private_scope_unenforceable' && fact === 'reachabilityPosture')
        return cases.private_network_interface_missing;
    if (code === 'private_scope_unenforceable' && (fact === 'collectorPrivatePlacementBinding' || fact === 'privateCaddyListener'
        || failureCause?.phase === DEPLOYMENT_COLLECTOR_PRIVATE_BINDING_FAILURE_PHASE_V1))
        return cases.collector_private_binding_unconfirmed;
    if (code === 'required_fact_unavailable' && typeof fact === 'string' && Object.hasOwn(missingFacts, fact)) {
        return missingFacts[fact as keyof typeof missingFacts];
    }
    if (errorCode === deploymentEnvironmentNeedsOwnerV1.errorCode && fact === deploymentEnvironmentNeedsOwnerV1.requiredFact)
        return cases.environment_deploy_needs_owner;
    if (errorCode === deploymentEnvironmentNeedsOwnerV1.errorCode && fact === environmentClosedToComputerFactV1)
        return cases.environment_project_needs_sharing;
    if (errorCode === 'client_required') {
        const repository = DeploymentFailureRecoveryV1Schema.shape.projectRepository.safeParse(details.projectRepository).data;
        if (repository) return namedRecovery({ id: 'environment_repository_changed', values: { repository } },
            `This Project now uses ${repository}. If that is right, save the variables once.`, 'variables', 'Open Variables');
        const subject = (['variables', 'target', 'deployment'] as const).find(value => secretsSavedForFactsV1[value] === fact);
        if (subject) return secretsSavedForRecoveries()[subject];
        if (failureCause?.phase === 'deployment.secrets.regrant') return cases.environment_variables_save_again;
    }
    return code ? recoveries[code] : fallback;
}

/** Existing storage projection stays closed: navigation belongs only to the read projection below. */
export function projectDeploymentFailureRecoveryV1(details: Record<string, never>, errorCode?: string,
    cause?: ActionFailureCauseV1): z.infer<typeof DeploymentFailureRecoveryV1Schema>;
export function projectDeploymentFailureRecoveryV1<T extends Record<string, unknown>>(details: T, errorCode?: string, cause?: ActionFailureCauseV1): T & {
    requiredFact: string; remedy: string;
};
export function projectDeploymentFailureRecoveryV1<T extends Record<string, unknown>>(details: T, errorCode?: string, cause?: ActionFailureCauseV1): T & {
    requiredFact: string; remedy: string;
} {
    const facts = recoveryDetails(details);
    const recovery = recoveryFor(facts, errorCode, undefined, cause);
    const failure = isRecord(facts.failure) ? facts.failure : undefined;
    const sourceAdmission = isRecord(facts.sourceAdmission) ? facts.sourceAdmission
        : isRecord(failure?.sourceAdmission) ? failure.sourceAdmission : undefined;
    const authoredRemedy = typeof facts.remedy === 'string' && !supersededRemedies.has(facts.remedy) ? facts.remedy
        : typeof failure?.remedy === 'string' ? failure.remedy
            : typeof sourceAdmission?.remedy === 'string' ? sourceAdmission.remedy : undefined;
    const supersededRemedy = typeof authoredRemedy === 'string' && supersededRemedies.has(authoredRemedy)
        || recovery === nativeConflictRecovery && authoredRemedy === recoveries.deployment_conflict.remedy
        || recovery === recoveries.native_build_failed && authoredRemedy === recoveries.invalid_request.remedy
        || authoredRemedy === recoveries.deployment_source_unavailable.remedy
            && recovery !== recoveries.deployment_source_unavailable && recovery !== fallback
        || recovery.nextAction.destination === 'machineAdminAccess' && authoredRemedy === recoveries.admin_access_unavailable.remedy;
    return projectActionFailureRecoveryV1({ ...details,
        requiredFact: typeof facts.requiredFact === 'string'
            && !(facts.step === 'native_execution'
                && DeploymentFailureRecoveryV1Schema.shape.requiredFact.safeParse(facts.requiredFact).success) ? facts.requiredFact
            : typeof failure?.requiredFact === 'string' ? failure.requiredFact
                : typeof sourceAdmission?.requiredFact === 'string' ? sourceAdmission.requiredFact
                    : undefined,
        remedy: supersededRemedy ? undefined : authoredRemedy,
    }, {
        requiredFact: facts.step === 'native_execution' ? 'nativeExecutionResult' : 'deploymentActionResult',
        remedy: recovery.remedy,
    });
}

/** Retain the addressed Machine and remedy in the closed Domain failure used for recovery. */
export function projectDeploymentDomainFailureStorageDetailsV1(errorCode: string, details: unknown): unknown {
    if (!isRecord(details) || !readDomainAdminRecoveryMachineId(details, errorCode)) return details;
    return projectDeploymentFailureRecoveryV1(details, errorCode);
}

/**
 * The suggested Projects Open action carries the Source and a complete clone destination.
 * Invoking it uses Projects Open's own review. The app uses the Source navigation route.
 */
export type DeploymentFailureActionReferenceV1 = Readonly<{
    kind: 'action'; actionId: 'projects.open'; input: OpenProjectInputV1;
}>;
export function projectDeploymentSourceCheckoutRequiredV1(target: OpenProjectInputV1) {
    const input = OpenProjectInputV1Schema.safeParse(target);
    const nextAction: DeploymentFailureActionReferenceV1 | undefined = input.success
        ? { kind: 'action', actionId: 'projects.open', input: input.data } : undefined;
    return projectDeploymentFailureRecoveryV1({ reason: 'deployment_source_checkout_required', ...(nextAction ? { nextAction } : {}) },
        'deployment_source_checkout_required');
}

const sentences = { ...recoveries, ...missingFacts, ...cases } as const;
/** One of this owner's sentences, by the refusal or missing fact it answers. */
export type DeploymentRecoverySentenceIdV1 = keyof typeof sentences;
export type DeploymentRecoverySentenceV1 = Readonly<{ id: DeploymentRecoverySentenceIdV1; values?: undefined }> | DeploymentRecoveryNamedSentenceV1;
export const DEPLOYMENT_RECOVERY_SENTENCES_V1: Readonly<Record<DeploymentRecoverySentenceIdV1, DeploymentFailureRecoveryTextV1>> = sentences;
type DeploymentFailureRecoveryTextV1 = Readonly<{ remedy: string; nextAction: Readonly<{ label: string }> }>;

let sentenceIds: ReadonlyMap<string, DeploymentRecoverySentenceIdV1> | undefined;
/** Receipts keep a remedy as text, so a stored sentence of this owner is recognised by that text. */
function sentenceOf(remedy: string): DeploymentRecoverySentenceV1 | undefined {
    sentenceIds ??= new Map(Object.entries(sentences).map(([id, { remedy: text }]) => [text, id as DeploymentRecoverySentenceIdV1]));
    const id = sentenceIds.get(remedy);
    return id ? { id } : undefined;
}

/**
 * The typed identity of what `readDeploymentFailureRecoveryV1` says for the same refusal, for a surface that
 * speaks another language. `remedy` is absent when the text was authored elsewhere: show that text.
 */
export function readDeploymentFailureRecoverySentencesV1(errorCode: string, details?: unknown,
    request?: DeploymentRefusalRequestV1, cause?: ActionFailureCauseV1): Readonly<{ remedy?: DeploymentRecoverySentenceV1; action?: DeploymentRecoverySentenceV1 }> {
    const selected = recoveryFor(isRecord(details) ? details : {}, errorCode, request, cause);
    const shown = readDeploymentFailureRecoveryV1(errorCode, details, request, cause).remedy;
    const action = selected.sentence ?? sentenceOf(selected.remedy);
    return { remedy: shown === selected.remedy ? action : sentenceOf(shown), action };
}

/** Receipt, review and Store render this result; callers supply their existing navigation context. */
export function readDeploymentFailureRecoveryV1(errorCode: string, details?: unknown,
    request?: DeploymentRefusalRequestV1, cause?: ActionFailureCauseV1): DeploymentFailureRecoveryPresentationV1 {
    const record = isRecord(details) ? details : {};
    const projected = projectDeploymentFailureRecoveryV1(record, errorCode, cause);
    const selected = recoveryFor(record, errorCode, request, cause);
    const authored = projected.remedy;
    return { requiredFact: projected.requiredFact,
        remedy: authored === 'retry_original_request' ? 'The requester could not be confirmed. Reconnect the original session and submit the request again.'
            : authored === 'run_from_authorized_host' ? 'This source is on a machine you cannot use for this request. Choose an authorized source machine.'
                // The Machine's missing-tool resolution names its remedy as a code; the person reads this owner's sentence.
                : authored === 'install_on_machine_and_add_to_daemon_path' ? recoveries.plugin_exec_system_tool_unavailable.remedy
                : authored === 'share_machine_with_source_owner' ? recoveries.source_machine_access_missing.remedy
                : authored === 'wait_for_maintenance_window' ? recoveries.outside_window.remedy
                // The press's own request mode outranks the generic Source sentence a refusal may have stored.
                : supersededRemedies.has(authored) || authored === fallback.remedy
                    || selected === pullRequestHeadRecovery || selected === previewParentRecovery || selected === cases.restore_in_copy
                    ? selected.remedy : authored,
        nextAction: selected.nextAction, ...(selected.remedyIsCause ? { remedyIsCause: true } : {}) };
}

/**
 * A refused press's typed recovery: the remedy and the one route to fix it (the Environment's Deploy banner, the
 * platform target sheet). Null when this owner has no recovery for the code, so the caller keeps its own sentence.
 */
export function readDeploymentRefusalRecoveryV1(errorCode: string, details?: unknown,
    request?: DeploymentRefusalRequestV1, cause?: ActionFailureCauseV1): DeploymentFailureRecoveryPresentationV1 | null {
    return recoveryFor(isRecord(details) ? details : {}, errorCode, request, cause) === fallback ? null
        : readDeploymentFailureRecoveryV1(errorCode, details, request, cause);
}
