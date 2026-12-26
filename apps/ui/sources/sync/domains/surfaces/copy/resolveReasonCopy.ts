import type { BrowserSurfaceUnavailableReason } from '@/components/browser/surfaces/BrowserSurfaceFallback';
import type { BrowserAdapterUnavailableReasonCode } from '@/sync/domains/browser/adapters/availability';
import type { BrowserPreviewRefusalReasonCode } from '@/sync/domains/browser/adapters/targets/localPreview';
import { t } from '@/text';
import { describeMachineOwnerShareRequired } from '@/utils/sessions/machineDisplayNames';
import { ActionRefusalDiagnosticV1Schema } from '@happier-dev/protocol/actions/actionRefusalDiagnostic';
import type { ActionFailureCauseV1 } from '@happier-dev/protocol/actions/actionExecutionResult';
import type { PluginActionExecutionV2 } from '@happier-dev/protocol/plugins/actions/v2';
import { readRecord } from '@happier-dev/protocol/inputs/inputRecords';
import { MACHINE_OWNER_SHARE_REQUIRED, MACHINE_SHARE_SYNC_PENDING, MachineAvailabilityDiagnosticV1Schema, type MachineAccessClassV1 } from '@happier-dev/protocol/machines/machineAccessV1';
import { RPC_ERROR_CODES } from '@happier-dev/protocol/rpc';
import type { PluginMachineOriginRejectionReasonV1 } from '@/sync/domains/machines/administration/pluginExecutionOrigin';
import { KEEP_ENCRYPTION_KEYS_COMMAND } from '@/sync/domains/machines/machineDaemonRpcErrors';
import type { LocalServiceNativePrerequisiteV1, LocalServiceEstablishmentFailureV1 } from '@happier-dev/protocol/local/services/launcher/v1';
import type { LocalServicePublicPreviewCreateFailureReasonV1 } from '@happier-dev/protocol/local/services/public/v1';
import type { TranslationKey, TranslationKeyNoParams } from '@/text/i18n';
import { isDemoUnavailable } from '@/sync/runtime/demoUnavailable';
import { APPROVAL_NOT_SUPPORTED_REASONS_V1, REQUESTER_READMISSION_REQUIRED_REASON_V1, SAVED_CONTENT_AUTHORSHIP_REQUIRED } from '@happier-dev/protocol/actions/actionExecutionResult';
import { SESSION_WITHOUT_REQUESTER_SIGN_IN_REASON_V1, TEAM_PRESET_WITHOUT_OWN_COMPUTER_REASON_V1 } from '@happier-dev/protocol/auth/restrictedMachineCredentialScope';
import { CLOUD_ACCOUNT_NOT_CONNECTED } from '@happier-dev/protocol/machines/managed/managedRefusalCodeV1';
import { PAIRING_CONTENT_RELINK_REQUIRED } from '@happier-dev/protocol/crypto/pairingProvisioning';
import { RESTRICTED_MACHINE_REASON } from '@happier-dev/protocol/sessions/creation/requesterCustodyAccessV1';
import { ACCOUNT_KEY_PROOF_REQUIRED, ACCOUNT_UPGRADE_REQUIRED_REASON, OWN_MACHINE_ACCOUNT_KEYS_PHASE, PQ_ACCOUNT_FOREIGN_MACHINE, PRESET_NEEDS_MANAGING_COMPUTER_REASON, TEAM_PRESET_ENCRYPTED_ACCOUNT_REASON } from '@happier-dev/protocol/sessions/creation/sessionMachineEncryptionAdmission';

import { EXTERNAL_ACTION_ENVELOPE_ADMISSION_PHASE_V1, readExternalActionEnvelopeRefusalStepV1, type ExternalActionEnvelopeRefusalStepV1 } from '@happier-dev/protocol/actions/actionFailureCauseV1';

export function resolveMachineAccessWithdrawalCopy(code: unknown): string | null {
    return code === 'access_removed' ? t('session.accessWithdrawnBody', { machine: t('machine.thisMachineInSentence') }) : null;
}

export function resolveApprovalNotSupportedDescriptionKey(
    code: unknown,
    cause?: ActionFailureCauseV1 | null,
): TranslationKeyNoParams | null {
    if (code !== 'approvals_not_supported') return null;
    return cause && 'nativeErrorReason' in cause && cause.nativeErrorReason === APPROVAL_NOT_SUPPORTED_REASONS_V1.continuationUnavailable
        ? 'approvals.continuationNotSupported' : 'approvals.requestNotSupported';
}

/**
 * The surface family a reason code is rendered into. Each kind selects the
 * vocabulary and the generic fallback so a surface never borrows another
 * surface's copy.
 */
export type ReasonCopyKind =
    | 'browserFrame' // BrowserAdapterUnavailableReasonCode (frame content)
    | 'browserStatus' // same vocabulary, status-bar surface
    | 'browserSurface' // BrowserSurfaceUnavailableReason (surface-state tokens)
    | 'browserLaunchpad' // launchpad-card disabledReason/detail tokens
    | 'localServiceLauncher' // local-service launcher reason/state tokens
    | 'localServiceInventory' // local-service inventory scan diagnostic codes
    | 'localServiceAction' // daemon LocalServiceActionResultV1 refusal/failure reason codes
    | 'simulatorPreview' // simulator preview availability reason codes
    | 'streamPlayer' // live-stream player error/diagnostic reason codes
    | 'pluginRuntime' // plugin runtime load/fallback diagnostic codes
    | 'widget' // native/authored widget host admission, not plugin-runtime availability
    | 'browserDiagnosticsInteraction'; // why the diagnostics drawer's interactive tools are off

export type ResolvedReasonCopy = Readonly<{
    /** Localized card title for terminal-state surfaces. */
    title: string;
    /** Localized, user-facing body. Never the raw reason code. */
    body: string;
    /** Optional localized next step. */
    nextStep?: string;
    /** Back-compat alias for body while existing inline/status callers migrate. */
    message: string;
    /** The raw input code, preserved for diagnostics-only surfaces (test-ids, logs). */
    diagnosticCode: string | null;
}>;

/**
 * Factual surface state stays with its Resource, renderer, or route owner.
 * This is only the one presentation projection shared by plugin-surface
 * adapters: it decides whether a state replaces content, retains last-known
 * good content, or leaves current content alone, and localizes any shared
 * state-card chrome without ever exposing a machine reason as product copy.
 */
export type PluginSurfacePresentationState =
    | 'loading'
    | 'available'
    | 'refreshing'
    | 'stale'
    | 'offline'
    | 'unavailable'
    | 'failedRetry';

export type PluginSurfaceStatePresentation = Readonly<{
    state: PluginSurfacePresentationState;
    /** Whether the caller replaces, retains, or continues its current content. */
    disposition: 'replace' | 'retain' | 'content';
    /** Raw diagnostic remains diagnostics-only even when no card is rendered. */
    diagnosticCode: string | null;
    /** Shared card chrome for a replacement state; renderer-specific cards may retain their own title. */
    card: Readonly<{
        kind: 'loading' | 'error' | 'unavailable';
        title: string;
        reason?: string;
        accessibilitySemantics: 'status' | 'alert';
    }> | null;
    /** A bounded status notice that accompanies retained, available content. */
    contentNotice: Readonly<{
        title: string;
        reason: string;
        accessibilitySemantics: 'status';
    }> | null;
    /** Semantic next step only; the route or renderer still owns the callback. */
    recoveryAction: Readonly<{
        kind: 'retry' | 'repair' | 'updateCompatible' | 'managePlugin' | 'enable' | 'install';
        label: string;
        /** An acquisition refusal retries the Account owner before a renderer retries its mount. */
        retryTarget?: 'accountAvailability';
    }> | null;
}>;

function resolvePluginSurfacePresentationCopy(input: Readonly<{
    state: PluginSurfacePresentationState;
    title?: string;
    reason: ResolvedReasonCopy;
    hasSpecificReason: boolean;
}>): Readonly<{
    title?: string;
    reason: string;
}> {
    switch (input.state) {
        case 'loading':
            return Object.freeze({
                title: t('pluginSurfaces.state.loading.title'),
                reason: t('pluginSurfaces.state.loading.reason'),
            });
        case 'refreshing':
            return Object.freeze({
                title: t('pluginSurfaces.state.refreshing.title'),
                reason: t('pluginSurfaces.state.refreshing.reason'),
            });
        case 'stale':
            return Object.freeze({
                title: t('pluginSurfaces.state.stale.title'),
                reason: input.hasSpecificReason ? input.reason.body : t('pluginSurfaces.state.stale.reason'),
            });
        case 'offline':
            return Object.freeze({
                title: t('pluginSurfaces.state.offline.title'),
                reason: input.hasSpecificReason ? input.reason.body : t('pluginSurfaces.state.offline.reason'),
            });
        case 'available':
        case 'unavailable':
        case 'failedRetry':
            break;
    }
    return Object.freeze({
        title: input.title,
        reason: input.reason.body,
    });
}

/**
 * Known browser frame / status reason codes → a localized message key.
 *
 * The full `BrowserAdapterUnavailableReasonCode` enum is covered, plus the
 * in-frame caller codes (`browser_profile_missing`,
 * `hosted_plugin_security_policy_blocked`, `invalid_url`, `owner_disconnected`)
 * that are interpolated at the frame chokepoint but are not part of the adapter
 * enum. Adjacent desktop-webview codes that carry no user-meaningful distinction
 * share one message while keeping their raw code on `diagnosticCode`.
 */
const BROWSER_REASON_KEYS = {
    desktop_engine_unavailable: 'browserShell.unavailable.desktopEngineUnavailable',
    desktop_webview_child_view_unverified: 'browserShell.unavailable.desktopWebView',
    desktop_webview_linux_display_unavailable: 'browserShell.unavailable.desktopWebView',
    desktop_webview_native_command_unavailable: 'browserShell.unavailable.desktopWebView',
    desktop_webview_native_contract_invalid: 'browserShell.unavailable.desktopWebView',
    desktop_webview_unsupported_platform: 'browserShell.unavailable.desktopWebViewUnsupportedPlatform',
    desktop_webview_wayland_gtk_unimplemented: 'browserShell.unavailable.desktopWebView',
    desktop_webview_x11_child_unverified: 'browserShell.unavailable.desktopWebView',
    electron_engine_unavailable: 'browserShell.unavailable.desktopEngineUnavailable',
    external_url_policy_denied: 'browserShell.unavailable.externalUrlPolicyDenied',
    external_url_unavailable: 'browserShell.unavailable.externalUrlUnavailable',
    simulator_preview_unavailable: 'browserShell.unavailable.simulatorPreviewUnavailable',
    sidecar_runtime_unavailable: 'browserShell.unavailable.sidecarRuntimeUnavailable',
    streamed_browser_unavailable: 'browserShell.unavailable.streamedBrowserUnavailable',
    managed_package_missing: 'browserShell.unavailable.managedPackageMissing',
    browser_runtime_provisioning_failed: 'browserShell.unavailable.provisioningFailed',
    sandbox_unavailable: 'browserShell.unavailable.sandboxUnavailable',
    tauri_host_unavailable: 'browserShell.unavailable.hostUnavailable',
    target_kind_unavailable: 'browserShell.unavailable.targetKindUnavailable',
    browser_profile_missing: 'browserShell.unavailable.browserProfileMissing',
    hosted_plugin_security_policy_blocked: 'browserShell.unavailable.hostedPluginBlocked',
    invalid_url: 'browserShell.unavailable.invalidUrl',
    owner_disconnected: 'browserShell.unavailable.ownerDisconnected',
    browser_context_annotation_iframe_capture_unavailable: 'browserShell.unavailable.annotationIframeCaptureUnavailable',
    browser_context_annotation_capture_unavailable: 'browserShell.unavailable.annotationCaptureUnavailable',
    preview_ended: 'browserShell.unavailable.previewEnded',
    preview_transport_unavailable: 'browserShell.unavailable.previewTransportUnavailable',
    preview_private_route_unavailable: 'browserShell.unavailable.previewElsewhereNoRoute',
    destination_port_not_allowed: 'browserShell.unavailable.previewPortNotAllowed',
} as const satisfies Record<
    BrowserAdapterUnavailableReasonCode | 'managed_package_missing' | 'browser_runtime_provisioning_failed' | 'sandbox_unavailable' | 'browser_profile_missing' | 'hosted_plugin_security_policy_blocked' | 'invalid_url' | 'owner_disconnected'
    | 'browser_context_annotation_iframe_capture_unavailable' | 'browser_context_annotation_capture_unavailable'
    | BrowserPreviewRefusalReasonCode,
    BrowserMessageKey
>;

const BROWSER_DIAGNOSTICS_INTERACTION_KEYS = {
    adapter_unavailable: 'browserDiagnostics.host.interaction.unavailableReason.adapter',
    collector_unavailable: 'browserDiagnostics.host.interaction.unavailableReason.collector',
    policy_denied: 'browserDiagnostics.host.interaction.unavailableReason.policy',
} as const;

/** A relay preview's refusals name what happened to the page, not that a surface is unavailable. */
const BROWSER_FRAME_TITLE_KEYS = {
    preview_ended: 'browserShell.unavailable.previewEndedTitle',
    preview_transport_unavailable: 'browserShell.unavailable.previewTransportUnavailableTitle',
    preview_private_route_unavailable: 'browserShell.unavailable.previewPrivateRouteTitle',
    destination_port_not_allowed: 'browserShell.unavailable.previewPortNotAllowedTitle',
} as const satisfies Record<BrowserPreviewRefusalReasonCode, string>;

const BROWSER_SURFACE_KEYS = {
    disabled: 'browserShell.unavailable.surface.disabled',
    view_targets_disabled: 'browserShell.unavailable.surface.viewTargetsDisabled',
    host_lost: 'browserShell.unavailable.surface.hostLost',
    adapter_recovering: 'browserShell.unavailable.surface.adapterRecovering',
    live_state_lost: 'browserShell.unavailable.surface.liveStateLost',
    unsupported_target: 'browserShell.unavailable.surface.unsupportedTarget',
} as const satisfies Record<BrowserSurfaceUnavailableReason, BrowserSurfaceMessageKey>;

const LOCAL_SERVICE_LAUNCHER_KEYS = {
    local_services_machine_unavailable: 'localServices.launcher.unavailableReason.machineRequired',
    launch_unavailable: 'localServices.launcher.unavailableReason.launchUnavailable',
    launcher_start_declaration_unavailable: 'localServices.launcher.unavailableReason.declarationUnavailable',
    preview_registration_unavailable: 'localServices.launcher.unavailableReason.previewRegistrationUnavailable',
    browser_target_unavailable: 'localServices.launcher.unavailableReason.browserTargetUnavailable',
    starting: 'localServices.launcher.unavailableReason.starting',
    stopping: 'localServices.rowStatus.stopping',
    stopped: 'localServices.rowStatus.stopped',
    failed: 'localServices.rowStatus.failed',
    stale: 'localServices.launcher.unavailableReason.stale',
    unavailable: 'localServices.launcher.unavailableReason.unavailable',
    // Unsettled native custody (CA2-02): not Running, and Stop is the cleanup.
    managed_service_native_state_unknown: 'localServices.launcher.unavailableReason.nativeStateUnknown',
    managed_service_custody_unavailable: 'localServices.launcher.unavailableReason.custodyUnavailable',
    managed_service_native_cleanup_unconfirmed: 'localServices.launcher.unavailableReason.nativeCleanupUnconfirmed',
} as const satisfies Record<string, LocalServiceLauncherMessageKey>;

/**
 * Inventory scan diagnostic → what the scan could not do, in one sentence. Three causes on purpose:
 * the opened-projects read failed, the scan was cut short (rows may be missing), or the machine
 * could not list its processes at all. An unmapped code keeps the neutral title-only fallback.
 */
const LOCAL_SERVICE_INVENTORY_KEYS = {
    local_services_accepted_workspaces_unavailable: 'localServices.inventory.scanCause.workspacesUnavailable',
    local_services_inventory_scan_failed: 'localServices.inventory.scanCause.failed',
    linux_procfs_scan_deadline_exceeded: 'localServices.inventory.scanCause.partial',
    darwin_lsof_scan_partial: 'localServices.inventory.scanCause.partial',
    linux_procfs_scan_failed: 'localServices.inventory.scanCause.failed',
    linux_process_fact_scan_failed: 'localServices.inventory.scanCause.failed',
    darwin_lsof_scan_failed: 'localServices.inventory.scanCause.failed',
    darwin_process_fact_scan_failed: 'localServices.inventory.scanCause.failed',
    windows_netstat_scan_failed: 'localServices.inventory.scanCause.failed',
    windows_process_fact_scan_failed: 'localServices.inventory.scanCause.failed',
} as const;

/**
 * Daemon `LocalServiceActionResultV1.reasonCode` → the one sentence the user can act on.
 *
 * `DESIGN.md`'s error-copy rule asks what failed *in
 * language the user can act on* and whether the operation can be retried, needs permission, or must
 * wait. A stopped Service names that outcome and points to Services instead of offering a futile retry.
 *
 * The map stays explicit per code rather than pattern-matching a suffix, so an unmapped code added
 * by a newer daemon is visible to a grep and falls to the generic "didn't complete" sentence instead
 * of silently joining the wrong family. The raw code is never rendered; it stays on
 * `diagnosticCode` (see `noInternalCodesInPrimaryUi.test.ts`).
 */
const PUBLIC_PREVIEW_POLICY_REASON_KEYS = {
    audit_sink_unavailable: 'localServices.publicPreview.disabledReason.auditUnavailable',
    dns_tls_unavailable: 'localServices.publicPreview.disabledReason.dnsTlsUnavailable',
    invalid_policy: 'localServices.publicPreview.disabledReason.policyInvalid',
    invalid_public_base_url: 'localServices.publicPreview.disabledReason.publicBaseUrlUnavailable',
    mode_not_allowed: 'localServices.actions.failure.unavailable',
    preview_not_eligible: 'localServices.publicPreview.disabledReason.previewNotEligible',
    public_preview_disabled: 'localServices.publicPreview.disabledPolicySubtitle',
    public_token_secret_missing: 'localServices.publicPreview.disabledReason.secretLinkUnavailable',
    rate_limit_checker_unavailable: 'localServices.publicPreview.disabledReason.rateLimitUnavailable',
    rate_limit_profile_not_allowed: 'localServices.publicPreview.disabledReason.rateLimitUnavailable',
    session_not_authorized: 'localServices.publicPreview.disabledReason.sessionNotAuthorized',
    too_many_public_exposures: 'localServices.publicPreview.disabledLimitSubtitle',
    public_origin_unavailable: 'localServices.publicPreview.disabledReason.publicBaseUrlUnavailable',
    confirmation_required: 'localServices.actions.failure.refused',
    preview_binding_mismatch: 'localServices.actions.failure.unavailable',
    audience_not_eligible: 'localServices.actions.failure.unavailable',
    // A Machine's own cloudflared (a Deployments temporary Domain). A share's failures read HOME_QUICK_TUNNEL_REASON_KEYS.
    cloudflared_setup_required: 'localServices.publicPreview.temporary.cloudflareSetup',
    cloudflared_unsupported_platform: 'localServices.publicPreview.temporary.cloudflareUnsupported',
    cloudflared_install_conflict: 'localServices.publicPreview.temporary.cloudflareConflict',
    quick_tunnel_start_failed: 'localServices.publicPreview.temporary.homeQuickTunnelFailed',
    provider_not_installed: 'localServices.publicPreview.temporary.providerNotInstalled',
    tailscale_not_running: 'localServices.publicPreview.temporary.tailscaleNotRunning',
    tailscale_root_slot_conflict: 'localServices.publicPreview.temporary.tailscaleSlotOccupied',
    tailscale_serve_approval_required: 'localServices.publicPreview.temporary.tailscaleApproval',
    origin_unreachable: 'localServices.publicPreview.temporary.originUnreachable',
} as const satisfies Record<LocalServicePublicPreviewCreateFailureReasonV1, TranslationKey> & Record<string, TranslationKey>;

/**
 * A share whose Home has no public address goes out through a quick tunnel the Home opens on its own
 * computer, so the same cloudflared codes a Machine reports for its own tunnel name the Home here.
 * Only a share's create Action reaches these; Deployments Domains keep the Machine sentences above.
 */
const HOME_QUICK_TUNNEL_REASON_KEYS = {
    cloudflared_setup_required: 'localServices.publicPreview.temporary.homeCloudflareSetup',
    cloudflared_unsupported_platform: 'localServices.publicPreview.temporary.homeCloudflareUnsupported',
    cloudflared_install_conflict: 'localServices.publicPreview.temporary.homeCloudflareConflict',
    quick_tunnel_start_failed: 'localServices.publicPreview.temporary.homeQuickTunnelFailed',
} as const satisfies Partial<Record<LocalServicePublicPreviewCreateFailureReasonV1, TranslationKey>>;

/** The same server refusal has one sentence in a disabled control and an Action failure. */
export function resolveLocalServicePublicPreviewPolicyReasonText(reasonCode: string): string | null {
    if (!Object.hasOwn(PUBLIC_PREVIEW_POLICY_REASON_KEYS, reasonCode)) return null;
    return t(PUBLIC_PREVIEW_POLICY_REASON_KEYS[reasonCode as keyof typeof PUBLIC_PREVIEW_POLICY_REASON_KEYS], {});
}

const LOCAL_SERVICE_ACTION_KEYS = {
    action_outcome_unknown: 'localServices.actions.failure.outcomeUnknown',
    // Preview admission can race Stop before custody is removed. No endpoint
    // is admissible then; this is not an attempted action that needs retrying.
    preview_target_unresolved: 'localServices.actions.failure.previewNotReady',
    service_not_listening: 'localServices.actions.failure.serviceNotRunning',
    preview_service_not_listening: 'localServices.actions.failure.serviceNotRunning',
    unknown_managed_service: 'localServices.actions.failure.serviceNotRunning',
    managed_service_custody_unavailable: 'localServices.launcher.unavailableReason.custodyUnavailable',
    preview_unknown_managed_service: 'localServices.actions.failure.serviceNotRunning',
    preview_registration_failed: 'localServices.actions.failure.previewFailed',
    preview_server_unavailable: 'localServices.actions.failure.previewUnavailable',
    preview_runtime_unavailable: 'localServices.actions.failure.previewUnavailable',
    preview_token_secret_missing: 'localServices.actions.failure.previewUnavailable',
    preview_public_base_url_missing: 'localServices.actions.failure.previewUnavailable',
    preview_hostname_collision: 'localServices.actions.failure.previewFailed',
    // Refused: a policy, a permission, or a confirmation the user can go and change.
    requester_credentials_unavailable: 'localServices.actions.failure.refused',
    session_not_authorized: 'localServices.actions.failure.refused',
    non_loopback_target: 'localServices.actions.failure.refused',
    permission_denied: 'localServices.actions.failure.refused',
    forbidden: 'localServices.actions.failure.refused',
    [RPC_ERROR_CODES.FORBIDDEN]: 'localServices.actions.failure.refused',
    confirmation_nonce_invalid: 'localServices.actions.failure.refused',
    confirmation_required: 'localServices.actions.failure.refused',
    ownership_not_established: 'localServices.actions.failure.refused',
    terminate_feature_disabled: 'localServices.actions.failure.refused',
    terminate_permission_denied: 'localServices.actions.failure.refused',

    // Unavailable: this machine cannot do this to this service, and retrying will not change it.
    // Services Open refused before any tab was admitted (the target has no browser mapping).
    browser_target_unavailable: 'localServices.actions.failure.unavailable',
    browser_adapter_unavailable: 'localServices.actions.failure.unavailable',
    // The saved place and the worker chosen for the Service, in the words of the Project's own controls.
    project_service_placement_unavailable: 'projectServices.settingsUnavailable',
    workspace_sync_source_unavailable: 'projectWorkers.workspaceUnavailable',
    worker_copy_missing: 'projectWorkers.copyMissingFact',
    // The in-app browser view is what is missing, not the Service or the Machine.
    browser_view_unavailable: 'localServices.actions.failure.browserViewUnavailable',
    inventory_unavailable: 'localServices.actions.failure.unavailable',
    endpoint_scheme_unknown: 'localServices.actions.failure.unavailable',
    invalid_resource: 'localServices.actions.failure.unavailable',
    invalid_preview_resource: 'localServices.actions.failure.unavailable',
    preview_account_unavailable: 'localServices.actions.failure.unavailable',
    preview_session_mismatch: 'localServices.actions.failure.unavailable',
    action_account_scope_changed: 'localServices.actions.failure.unavailable',
    action_home_signed_out: 'localServices.actions.failure.unavailable',
    runtime_action_disabled: 'localServices.actions.failure.unavailable',
    identity_changed: 'localServices.actions.failure.unavailable',
    launcher_start_unsupported: 'localServices.actions.failure.unavailable',
    low_signal_process: 'localServices.actions.failure.unavailable',
    managed_restart_unavailable: 'localServices.actions.failure.unavailable',
    managed_stop_executor_unavailable: 'localServices.actions.failure.unavailable',
    managed_stop_unavailable: 'localServices.actions.failure.unavailable',
    process_identity_unavailable: 'localServices.actions.failure.unavailable',
    restart_not_configured: 'localServices.actions.failure.unavailable',
    terminate_detected_executor_unavailable: 'localServices.actions.failure.unavailable',
    unknown_inventory_entry: 'localServices.actions.failure.unavailable',
    unsafe_pid: 'localServices.actions.failure.unavailable',
    wrong_machine: 'localServices.actions.failure.unavailable',
    wrong_target_kind: 'localServices.actions.failure.unavailable',

    // Didn't complete: it was attempted and did not finish, or could not be confirmed. Retryable.
    forget_verification_failed: 'localServices.actions.failure.incomplete',
    listener_state_unverifiable: 'localServices.actions.failure.incomplete',
    managed_restart_executor_failed: 'localServices.actions.failure.incomplete',
    managed_restart_verification_failed: 'localServices.actions.failure.incomplete',
    managed_stop_executor_failed: 'localServices.actions.failure.incomplete',
    managed_stop_verification_failed: 'localServices.actions.failure.incomplete',
    port_not_released: 'localServices.actions.failure.incomplete',
    port_release_unverified: 'localServices.actions.failure.incomplete',
    process_tree_unresolved: 'localServices.actions.failure.incomplete',
    terminate_detected_executor_failed: 'localServices.actions.failure.incomplete',
    terminate_no_process_signaled: 'localServices.actions.failure.incomplete',
    terminate_signal_failed: 'localServices.actions.failure.incomplete',

    // Front-door refusals, from `ActionExecutor.execute`'s `{ ok:false, errorCode }` envelope.
    action_disabled: 'actionConfirmations.turnedOffUnnamedMessage',
    invalid_parameters: 'localServices.actions.failure.unavailable',
} as const satisfies Record<string, LocalServiceActionMessageKey>;

/** Derived from the translation tree, so a new unavailable reason never needs a hand-kept key list. */
type BrowserMessageKey = Extract<TranslationKeyNoParams, `browserShell.unavailable.${string}`>;

type BrowserSurfaceMessageKey =
    | 'browserShell.unavailable.surface.disabled'
    | 'browserShell.unavailable.surface.viewTargetsDisabled'
    | 'browserShell.unavailable.surface.hostLost'
    | 'browserShell.unavailable.surface.adapterRecovering'
    | 'browserShell.unavailable.surface.liveStateLost'
    | 'browserShell.unavailable.surface.unsupportedTarget';

const SIMULATOR_PREVIEW_KEYS = {
    no_simulator_devices: 'simulatorPreview.availability.noDevices',
    capture_unavailable: 'simulatorPreview.availability.captureUnavailable',
    capture_degraded: 'simulatorPreview.availability.captureDegraded',
    stream_degraded: 'simulatorPreview.availability.streamDegraded',
    stream_error: 'simulatorPreview.availability.streamUnavailable',
    // The browser's video decoder support check (one owner for the player and the viewer).
    webcodecs_unavailable: 'simulatorPreview.device.videoUnsupportedBody',
    webcodecs_decoder_unavailable: 'simulatorPreview.device.videoUnsupportedBody',
    webcodecs_chunk_unavailable: 'simulatorPreview.device.videoUnsupportedBody',
    android_emulator_exited: 'simulatorPreview.device.emulatorExited',
    android_emulator_acceleration_unavailable: 'simulatorPreview.device.emulatorAccelerationUnavailable',
} as const satisfies Record<string, SimulatorPreviewMessageKey>;

const STREAM_PLAYER_KEYS = {
    permission_expired: 'streamPlayer.status.permissionExpired',
    lease_expired: 'streamPlayer.status.leaseExpired',
    low_bandwidth: 'streamPlayer.status.lowBandwidth',
    webcodecs_decoder_unavailable: 'streamPlayer.status.decoderUnavailable',
} as const satisfies Record<string, StreamPlayerMessageKey>;

/**
 * Widget facts that are durable access states rather than start-up ones: an authored definition the
 * viewer's Account cannot read. They name the widget, never a transient wait.
 */
const WIDGET_KEYS = {
    widget_definition_unavailable: 'projects.widgets.definitionUnavailable',
    widget_definition_account_mismatch: 'projects.widgets.definitionUnavailable',
    widget_definition_owner_only: 'projects.widgets.definitionOwnerOnly',
    widget_definition_not_found: 'projects.widgets.definitionUnavailable',
} as const;

/**
 * Plugin runtime load/fallback diagnostics grouped into user-meaningful
 * families. Hosted-web terminal facts that have different recovery guidance
 * remain distinct here; the raw per-code distinction also stays on
 * `diagnosticCode` for QA channels.
 */
const PLUGIN_RUNTIME_KEYS = {
    'not-supported': 'pluginRuntime.routeUnavailable',
    'update-required': 'pluginRuntime.routeUnavailable',
    'invalid-response': 'pluginRuntime.responseInvalid',
    'projection-stale': 'pluginRuntime.viewNotCurrent',
    event_retired: 'pluginRuntime.viewNotCurrent',
    'request-failed': 'pluginRuntime.transportUnavailable',
    'transport-error': 'pluginRuntime.transportUnavailable',
    'transport-unavailable': 'pluginRuntime.transportUnavailable',
    'machine-unavailable': 'pluginSurfaces.originReason.daemon_unavailable',
    'access-denied': 'errors.permissionDenied',
    'authentication-required': 'errors.authenticationFailed',
    'authentication-unavailable': 'errors.authenticationFailed',
    'encryption-unavailable': 'pluginRuntime.responseInvalid',
    aborted: 'pluginRuntime.transportUnavailable',
    error: 'pluginRuntime.transportUnavailable',
    local_artifact_failure: 'pluginRuntime.localArtifactFailure',
    load_error: 'pluginRuntime.localArtifactLoadFailure',
    load_failed: 'pluginRuntime.localArtifactLoadFailure',
    render_error: 'pluginRuntime.localArtifactFailure',
    timeout: 'ui.pluginUi.actionNoAnswer',
    plugin_action_outcome_unknown: 'ui.pluginUi.actionNoAnswer',
    plugin_daemon_unsupported: 'pluginSurfaces.originReason.daemon_unsupported',
    plugin_daemon_invalid_response: 'pluginSurfaces.originReason.daemon_invalid_response',
    account_mode_downgrade_unverified: 'pluginSurfaces.originReason.account_mode_downgrade_unverified',
    plugin_daemon_unavailable: 'pluginSurfaces.originReason.daemon_unavailable',
    plugin_activation_failed: 'pluginSurfaces.originReason.activation_refused',
    activation_failed: 'pluginSurfaces.originReason.activation_refused',
    plugin_source_not_ready: 'pluginSurfaces.originReason.source_not_ready',
    plugin_collection_contract_conflict: 'pluginRuntime.collectionConflict',
    plugin_resource_admission_unavailable: 'pluginRuntime.resourceAdmissionUnavailable',
    invalid_parameters: 'pluginRuntime.invalidParameters',
    invalid_input: 'pluginRuntime.invalidParameters',
    invalid_draft: 'pluginRuntime.invalidParameters',
    action_ambiguous: 'pluginRuntime.actionUnavailable',
    secret_input_unsupported: 'pluginRuntime.actionUnavailable',
    connected_account_ambiguous: 'pluginRuntime.actionUnavailable',
    submission_in_flight: 'pluginRuntime.actionUnavailable',
    action_not_found: 'pluginRuntime.actionStale',
    action_retired: 'pluginRuntime.actionStale',
    host_retired: 'pluginRuntime.actionStale',
    host_unavailable: 'pluginRuntime.actionUnavailable',
    action_not_loaded: 'pluginRuntime.actionNotLoaded',
    plugin_host_access_disclosure_mismatch: 'pluginRuntime.hostAccessMismatch',
    artifact_bytes_rpc_unavailable: 'pluginRuntime.routeUnavailable',
    artifact_bytes_response_invalid: 'pluginRuntime.responseInvalid',
    artifact_bytes_fetch_failed: 'pluginRuntime.transportUnavailable',
    transport_unavailable: 'pluginRuntime.transportUnavailable',
    plugin_resource_transport_unavailable: 'pluginRuntime.transportUnavailable',
    plugin_resource_transport_not_supported: 'pluginRuntime.routeUnavailable',
    plugin_resource_transport_error: 'pluginRuntime.transportUnavailable',
    plugin_resource_transport_timeout: 'pluginRuntime.transportUnavailable',
    targeted_contributions_unsupported: 'pluginRuntime.routeUnavailable',
    targeted_contributions_invalid_response: 'pluginRuntime.responseInvalid',
    targeted_contributions_timeout: 'pluginRuntime.transportUnavailable',
    targeted_contributions_error: 'pluginRuntime.transportUnavailable',
    artifact_source_unavailable: 'pluginRuntime.sourceUnavailable',
    [SAVED_CONTENT_AUTHORSHIP_REQUIRED]: 'errors.pluginArchiveAuthorshipRequired',
    stale_surface: 'pluginRuntime.viewNotCurrent',
    artifact_not_current: 'pluginRuntime.viewNotCurrent',
    plugin_generation_stale: 'pluginRuntime.viewNotCurrent',
    plugin_occurrence_stale: 'pluginRuntime.viewNotCurrent',
    plugin_action_generation_retired: 'pluginRuntime.viewNotCurrent',
    plugin_ui_generation_retired: 'pluginRuntime.viewNotCurrent',
    artifact_lease_revoked: 'pluginRuntime.viewNotCurrent',
    source_unavailable: 'pluginRuntime.sourceUnavailable',
    plugin_ui_artifact_not_found: 'pluginRuntime.sourceUnavailable',
    plugin_account_not_found: 'pluginRuntime.sourceUnavailable',
    plugin_release_content_conflict: 'pluginRuntime.viewNotCurrent',
    plugin_ui_artifact_invalid_content: 'pluginRuntime.authorFailure',
    plugin_availability_authentication_required: 'connectionStatus.summary.signInAgain',
    plugin_availability_invalid_request: 'pluginRuntime.invalidParameters',
    response_invalid: 'pluginRuntime.responseInvalid',
    details_destination_policy_unavailable: 'pluginRuntime.disabledByPolicy',
    details_destination_platform_unavailable: 'pluginRuntime.disabledByPolicy',
    crash_threshold_reached: 'pluginRuntime.crashLoop',
    feature_disabled: 'pluginRuntime.disabledByPolicy',
    disabled: 'pluginRuntime.disabledByPolicy',
    plugin_disabled: 'pluginRuntime.disabledByPolicy',
    feature_gate_disabled: 'pluginRuntime.disabledByPolicy',
    required_feature_disabled: 'pluginRuntime.disabledByPolicy',
    channel_policy_denied: 'pluginRuntime.disabledByPolicy',
    channel_denied: 'pluginRuntime.disabledByPolicy',
    platform_denied: 'pluginRuntime.disabledByPolicy',
    compatibility_platform_unsupported: 'pluginRuntime.disabledByPolicy',
    compatibility_channel_unsupported: 'pluginRuntime.disabledByPolicy',
    compatibility_feature_disabled: 'pluginRuntime.disabledByPolicy',
    profile_mode_unsupported: 'pluginRuntime.disabledByPolicy',
    hosted_web_policy_denied: 'pluginRuntime.hostedWebPolicyDenied',
    hosted_web_sandbox_unavailable: 'pluginRuntime.hostedWebSandboxUnavailable',
    hosted_web_security_unavailable: 'pluginRuntime.hostedWebSecurityUnavailable',
    hosted_web_profile_isolation_unavailable: 'pluginRuntime.hostedWebSecurityUnavailable',
    hosted_web_frame_origin_unavailable: 'pluginRuntime.hostedWebFrameOriginUnavailable',
    hosted_web_bridge_nonce_unavailable: 'pluginRuntime.hostedWebBridgeNonceUnavailable',
    hosted_web_bridge_timeout: 'pluginRuntime.hostedWebBridgeTimeout',
    hosted_web_endpoint_policy_denied: 'pluginRuntime.hostedWebEndpointPolicyDenied',
    plugin_ui_artifact_browser_e2ee_unavailable: 'pluginRuntime.missingRequirement',
    plugin_ui_artifact_hosting_not_opted_in: 'pluginRuntime.disabledByPolicy',
    plugin_ui_artifact_hosting_unsupported: 'pluginRuntime.missingRequirement',
    hosted_web_static_artifact_missing: 'pluginRuntime.missingRequirement',
    hosted_web_frame_adapter_unavailable: 'pluginRuntime.missingRequirement',
    native_artifact_store_unavailable: 'pluginRuntime.missingRequirement',
    missing_native_capability: 'pluginRuntime.missingRequirement',
    required_permission_missing: 'pluginRuntime.missingRequirement',
    entry_missing: 'pluginRuntime.missingRequirement',
    plugin_machine_unreachable: 'pluginSurfaces.originReason.home_unreachable',
    // A Machine Action the Home could not place on any Machine; a typed availability cause says it more exactly.
    target_unavailable: 'pluginRuntime.machineTargetUnavailable',
    // The computer this page was opened on is gone from the person's list, for example no longer shared with them.
    contextual_target_unavailable: 'session.machineNoLongerAvailable',
    runtime_mismatch: 'pluginRuntime.missingRequirement',
    artifact_source_integrity_invalid: 'pluginRuntime.integrityFailed',
    artifact_graph_mismatch: 'pluginRuntime.integrityFailed',
    artifact_slot_ambiguous: 'pluginRuntime.integrityFailed',
    artifact_source_ambiguous: 'pluginRuntime.integrityFailed',
    artifact_integrity_invalid: 'pluginRuntime.integrityFailed',
    integrity_failed: 'pluginRuntime.integrityFailed',
    // The page's machines carry different plugin versions and none is chosen yet.
    installationConflict: 'pluginRuntime.installationConflict',
    artifact_incompatible: 'pluginRuntime.incompatible',
    update_required: 'pluginRuntime.incompatible',
    host_ui_api_incompatible: 'pluginRuntime.incompatible',
    module_instantiation_failed: 'pluginRuntime.authorFailure',
    unknown_host_module: 'pluginRuntime.authorFailure',
    invalid_executable_export: 'pluginRuntime.authorFailure',
    invalid_surface_module: 'pluginRuntime.authorFailure',
    artifact_graph_invalid: 'pluginRuntime.authorFailure',
    hosted_web_artifact_tier_invalid: 'pluginRuntime.authorFailure',
    native_artifact_response_table_invalid: 'pluginRuntime.authorFailure',
    // The daemon's generated-UI artifact owner: the installed plugin carries no
    // usable built view for this platform. Waiting never changes that answer.
    generated_react_native_artifact_missing: 'pluginRuntime.authorFailure',
    generated_react_native_artifact_ambiguous: 'pluginRuntime.authorFailure',
    generated_react_native_artifact_graph_invalid: 'pluginRuntime.authorFailure',
    generated_react_native_bundler_mismatch: 'pluginRuntime.authorFailure',
    generated_react_native_export_missing: 'pluginRuntime.authorFailure',
    generated_react_native_platform_undeclared: 'pluginRuntime.authorFailure',
    generated_hosted_web_artifact_missing: 'pluginRuntime.authorFailure',
    generated_hosted_web_artifact_ambiguous: 'pluginRuntime.authorFailure',
    generated_hosted_web_artifact_graph_invalid: 'pluginRuntime.authorFailure',
    generated_hosted_web_bundler_mismatch: 'pluginRuntime.authorFailure',
    generated_react_native_plugin_root_unavailable: 'pluginRuntime.sourceUnavailable',
    generated_hosted_web_plugin_root_unavailable: 'pluginRuntime.sourceUnavailable',
    plugin_revoked: 'pluginRuntime.retired',
    plugin_uninstalled: 'pluginRuntime.retired',
    revoked: 'pluginRuntime.retired',
    uninstalled: 'pluginRuntime.retired',
    plugin_code_from_other_computer: 'pluginRuntime.codeFromOtherComputer',
    // The Account's mode read failed: the Home (its server) did not answer, so nothing on the page can open yet.
    account_encryption_mode_unavailable: 'pluginRuntime.homeUnreachableReason',
} as const satisfies Record<string, PluginRuntimeMessageKey>;

/** Action failures share the surface owner's currentness recovery vocabulary. */
export function resolvePluginSurfaceStaleReasonMessage(reasonCode: string): string | null {
    const key = PLUGIN_RUNTIME_KEYS[reasonCode as keyof typeof PLUGIN_RUNTIME_KEYS];
    return key === 'pluginRuntime.viewNotCurrent' ? t(key) : null;
}

/** A cause that is not the plugin's names itself in the card's title, in place of "{plugin} can't open". */
const PLUGIN_RUNTIME_TITLE_KEYS = {
    account_encryption_mode_unavailable: 'pluginRuntime.homeUnreachableTitle',
} as const satisfies Record<string, 'pluginRuntime.homeUnreachableTitle'>;

/**
 * Whether a surface failure's cause lies outside its plugin (the Home itself did not answer). Such a cause is the
 * canonical sentence for the state: it outranks any host line about the plugin (`claimableSurfaceNotice`).
 */
export function isPluginSurfaceCauseOutsidePlugin(reasonCode: string | null | undefined): boolean {
    return !!reasonCode && Object.hasOwn(PLUGIN_RUNTIME_TITLE_KEYS, reasonCode);
}

/** A device-viewer cause that names itself in the card's title, in place of the generic stream title. */
const SIMULATOR_PREVIEW_TITLE_KEYS = {
    webcodecs_unavailable: 'simulatorPreview.device.videoUnsupported',
    webcodecs_decoder_unavailable: 'simulatorPreview.device.videoUnsupported',
    webcodecs_chunk_unavailable: 'simulatorPreview.device.videoUnsupported',
} as const satisfies Record<string, 'simulatorPreview.device.videoUnsupported'>;

type SimulatorPreviewMessageKey =
    | 'simulatorPreview.availability.noDevices'
    | 'simulatorPreview.availability.captureUnavailable'
    | 'simulatorPreview.availability.captureDegraded'
    | 'simulatorPreview.availability.streamDegraded'
    | 'simulatorPreview.availability.streamUnavailable'
    | 'simulatorPreview.device.videoUnsupportedBody'
    | 'simulatorPreview.device.emulatorExited'
    | 'simulatorPreview.device.emulatorAccelerationUnavailable';

type StreamPlayerMessageKey =
    | 'streamPlayer.status.permissionExpired'
    | 'streamPlayer.status.leaseExpired'
    | 'streamPlayer.status.lowBandwidth'
    | 'streamPlayer.status.decoderUnavailable';

type PluginRuntimeMessageKey =
    | 'errors.authenticationFailed'
    | 'errors.permissionDenied'
    | 'errors.pluginArchiveAuthorshipRequired'
    | 'pluginRuntime.localArtifactFailure'
    | 'pluginRuntime.localArtifactLoadFailure'
    | 'ui.pluginUi.actionNoAnswer'
    | 'connectionStatus.summary.signInAgain'
    | 'session.machineNoLongerAvailable'
    | `pluginSurfaces.originReason.${'home_unreachable' | 'daemon_unsupported' | 'daemon_invalid_response' | 'account_mode_downgrade_unverified' | 'daemon_unavailable' | 'activation_refused' | 'source_not_ready'}`
    | 'pluginRuntime.collectionConflict'
    | 'pluginRuntime.resourceAdmissionUnavailable'
    | 'pluginRuntime.invalidParameters'
    | 'pluginRuntime.actionStale'
    | 'pluginRuntime.actionUnavailable'
    | 'pluginRuntime.actionNotLoaded'
    | 'pluginRuntime.hostAccessMismatch'
    | 'pluginRuntime.routeUnavailable'
    | 'pluginRuntime.responseInvalid'
    | 'pluginRuntime.transportUnavailable'
    | 'pluginRuntime.sourceUnavailable'
    | 'pluginRuntime.viewNotCurrent'
    | 'pluginSurfaces.state.offline.reason'
    | 'pluginRuntime.crashLoop'
    | 'pluginRuntime.installationConflict'
    | 'pluginRuntime.disabledByPolicy'
    | 'pluginRuntime.hostedWebPolicyDenied'
    | 'pluginRuntime.hostedWebSandboxUnavailable'
    | 'pluginRuntime.hostedWebSecurityUnavailable'
    | 'pluginRuntime.hostedWebFrameOriginUnavailable'
    | 'pluginRuntime.hostedWebBridgeNonceUnavailable'
    | 'pluginRuntime.hostedWebBridgeTimeout'
    | 'pluginRuntime.hostedWebEndpointPolicyDenied'
    | 'pluginRuntime.missingRequirement'
    | 'pluginRuntime.integrityFailed'
    | 'pluginRuntime.incompatible'
    | 'pluginRuntime.authorFailure'
    | 'pluginRuntime.retired'
    | 'pluginRuntime.homeUnreachableReason'
    | 'pluginRuntime.codeFromOtherComputer'
    | 'pluginRuntime.machineTargetUnavailable'
    | 'pluginRuntime.unavailableGeneric';

/** Picker rows and the surrounding surface explain the same Administration refusal. */
export function resolvePluginExecutionOriginReasonDetail(reason: PluginMachineOriginRejectionReasonV1 | 'no_materialization' | 'different_versions'): string {
    switch (reason) {
        case 'home_unreachable':
        case 'release_unavailable':
        case 'non_portable':
        case 'source_not_ready':
        case 'daemon_unsupported':
        case 'daemon_invalid_response':
        case 'account_mode_downgrade_unverified':
        case 'daemon_unavailable':
        case 'activation_refused':
        case 'no_materialization': return t(`pluginSurfaces.originReason.${reason}`);
        case 'content_conflict': return t('settingsPlugins.executionOriginReleaseContentConflict');
        case 'disabled': return t('settingsPlugins.machineMatrix.state.disabled');
        case 'untrusted': return t('settingsPlugins.machineMatrix.state.untrusted');
        case 'incompatible': return t('settingsPlugins.machineMatrix.state.incompatible');
        case 'machine_local': return t('settingsPlugins.machineMatrix.state.localOnly');
        case 'offline': return t('settingsProviders.detail.machineOffline');
        case 'stale': return t('settingsPlugins.machineMatrix.state.staleOffline');
        case 'missing': return t('settingsPlugins.targetSelection.missing');
        case 'replaced': return t('settingsPlugins.targetSelection.replaced');
        case 'revoked': return t('settingsPlugins.targetSelection.revoked');
        case 'plugin_mismatch': return t('settingsPlugins.targetSelection.pluginMismatch');
        case 'different_versions': return t('settingsPlugins.targetSelection.differentVersions');
        case 'unknown': return t('settingsPlugins.targetSelection.unknown');
    }
}

/**
 * The sentence for an Action whose plugin Collection write the server refused because the plugin on
 * the Machine that ran it writes with a Collection contract the Account no longer admits
 * (`collection_writer_contract_unavailable`). Writes stay exact-writer; the way forward is updating
 * the plugin there, from its own page. `null` for any other refusal.
 */
export function describePluginCollectionWriterRefusal(params: Readonly<{
    diagnostics: readonly string[];
    plugin: string;
    machine: string;
}>): Readonly<{ sentence: string; manage: true }> | null {
    if (!params.diagnostics.includes('collection_writer_contract_unavailable')) return null;
    return { sentence: t('settingsPlugins.surfaces.pluginNeedsUpdate', { plugin: params.plugin, machine: params.machine }), manage: true };
}

/**
 * One honest sentence for a plugin that Administration found on a Machine but could not use, and
 * whether the way forward is the plugin's own page. `machine` is the one Machine that refused, or
 * `undefined` when several did. Returns `null` when nothing is installed (the caller leads to installing)
 * so "install it" is only ever said when it is true.
 */
export function describePluginExecutionOriginRefusal(params: Readonly<{
    reasons: readonly (PluginMachineOriginRejectionReasonV1 | 'no_materialization')[];
    plugin: string;
    machine: string | undefined;
    /** Someone else's Machine: only its owner can confirm an encryption change there. */
    machineShared?: boolean;
    machineUnavailableSentence?: string;
}>): Readonly<{ sentence: string; manage: boolean }> | null {
    const reasons = params.reasons.filter((reason): reason is PluginMachineOriginRejectionReasonV1 => reason !== 'no_materialization' && reason !== 'missing');
    if (reasons.length === 0) return null;
    const groupOf = (reason: PluginMachineOriginRejectionReasonV1) => {
        switch (reason) {
            case 'activation_refused':
            case 'daemon_unsupported':
            case 'daemon_invalid_response': return 'start';
            case 'account_mode_downgrade_unverified': return 'encryption';
            case 'offline':
            case 'stale':
            case 'home_unreachable':
            case 'daemon_unavailable': return 'unreachable';
            default: return 'notReady';
        }
    };
    // Mixed causes have no single next step: lead to the plugin's page, where each Machine's state is shown.
    const groups = new Set(reasons.map(groupOf));
    if (groups.size === 1 && groups.has('unreachable') && params.machineUnavailableSentence) {
        return { sentence: params.machineUnavailableSentence, manage: false };
    }
    if (params.machine === undefined) {
        return { sentence: t('settingsPlugins.surfaces.pluginNotReadyAnywhere', { plugin: params.plugin }), manage: true };
    }
    const values = { plugin: params.plugin, machine: params.machine };
    if (groups.size === 1 && groups.has('encryption')) {
        return { sentence: params.machineShared ? t('machineDetailPage.recovery.enrollmentMember')
            : t('settingsPlugins.surfaces.pluginNeedsEncryptionConfirmation', { ...values, command: KEEP_ENCRYPTION_KEYS_COMMAND }), manage: false };
    }
    if (groups.size === 1 && groups.has('start')) return { sentence: t('settingsPlugins.surfaces.pluginCouldNotStart', values), manage: false };
    if (groups.size === 1 && groups.has('unreachable')) return { sentence: t('settingsPlugins.surfaces.pluginMachineUnreachable', values), manage: false };
    return { sentence: t('settingsPlugins.surfaces.pluginNotReady', values), manage: true };
}

/**
 * The one reason → next-step classification for plugin surfaces.
 *
 * - `retry`: transient — asking again can change the answer (transport,
 *   timeouts, a daemon projection error). Only offered when the caller owns a
 *   real retry path for the failing phase.
 * - `repair` / `updateCompatible` / `managePlugin` / `enable`: configuration —
 *   the fix lives on the plugin's own management page.
 * - `install`: only another person has the plugin; the Store is where this one gets it.
 * - `null`: neither a retry nor plugin management can fix it (unsupported
 *   platform/channel/daemon, an invalid link, a policy denial); the card
 *   explains the situation and offers no misleading button.
 */
function resolvePluginSurfaceRecoveryAction(
    reasonCode: string | null | undefined,
): PluginSurfaceStatePresentation['recoveryAction'] {
    switch (reasonCode) {
        case 'plugin_availability_unavailable':
        case 'plugin_availability_invalid_response':
            // An explicit Retry asks for fresh bytes. Invalid bytes still do not
            // acquire an automatic retry loop in the Availability queue.
            return Object.freeze({ kind: 'retry', label: t('common.retry'), retryTarget: 'accountAvailability' });
        case 'targeted_contributions_error':
        case 'targeted_contributions_timeout':
        case 'hosted_web_bridge_timeout':
        case 'artifact_source_unavailable':
        case 'source_unavailable':
        case 'plugin_ui_artifact_not_found':
        case 'plugin_account_not_found':
        case 'generated_react_native_plugin_root_unavailable':
        case 'generated_hosted_web_plugin_root_unavailable':
        case 'artifact_unavailable':
        case 'transport_unavailable':
        case 'plugin_resource_transport_unavailable':
        case 'artifact_bytes_fetch_failed':
        case 'artifact_bytes_response_invalid':
        case 'response_invalid':
        case 'plugin_resource_transport_error':
        case 'plugin_resource_transport_timeout':
        case 'targeted_contributions_invalid_response':
        case 'artifact_bytes_rpc_unavailable':
        case 'plugin_resource_transport_not_supported':
        case 'load_timeout':
        case 'load_error':
        case 'load_failed':
        case 'local_artifact_failure':
        case 'render_error':
        case 'hosted_web_artifact_load_failed':
        case 'account_encryption_mode_unavailable':
            return Object.freeze({ kind: 'retry', label: t('common.retry') });
        case 'artifact_source_integrity_invalid':
        case 'artifact_graph_mismatch':
        case 'artifact_slot_ambiguous':
        case 'artifact_source_ambiguous':
        case 'artifact_integrity_invalid':
        case 'integrity_failed':
            return Object.freeze({ kind: 'repair', label: t('settingsPlugins.managePlugin') });
        case 'artifact_incompatible':
        case 'update_required':
        case 'host_ui_api_incompatible':
            return Object.freeze({ kind: 'updateCompatible', label: t('common.update') });
        case 'required_permission_missing':
        case 'artifact_not_current':
        case 'plugin_release_content_conflict':
        case 'plugin_ui_artifact_invalid_content':
        case 'plugin_collection_contract_conflict':
        case 'plugin_resource_admission_unavailable':
        case 'plugin_host_access_disclosure_mismatch':
        case 'plugin_app_page_unavailable':
        case 'module_instantiation_failed':
        case 'unknown_host_module':
        case 'invalid_executable_export':
        case 'invalid_surface_module':
        case 'artifact_graph_invalid':
        case 'hosted_web_artifact_tier_invalid':
        case 'native_artifact_response_table_invalid':
        case 'generated_react_native_artifact_missing':
        case 'generated_react_native_artifact_ambiguous':
        case 'generated_react_native_artifact_graph_invalid':
        case 'generated_react_native_bundler_mismatch':
        case 'generated_react_native_export_missing':
        case 'generated_react_native_platform_undeclared':
        case 'generated_hosted_web_artifact_missing':
        case 'generated_hosted_web_artifact_ambiguous':
        case 'generated_hosted_web_artifact_graph_invalid':
        case 'generated_hosted_web_bundler_mismatch':
            return Object.freeze({ kind: 'managePlugin', label: t('settingsPlugins.managePlugin') });
        case 'feature_disabled':
        case 'disabled':
        case 'plugin_disabled':
            return Object.freeze({ kind: 'enable', label: t('common.enable') });
        case 'plugin_code_from_other_computer':
            return Object.freeze({ kind: 'install', label: t('projects.deployments.settingsSections.setupOpenStore') });
        case 'plugin_revoked':
        case 'plugin_uninstalled':
        case 'revoked':
        case 'uninstalled':
        case 'artifact_lease_revoked':
            return Object.freeze({ kind: 'managePlugin', label: t('settingsPlugins.managePlugin') });
        default:
            return null;
    }
}

type LocalServiceLauncherMessageKey =
    | 'localServices.launcher.unavailableReason.machineRequired'
    | 'localServices.rowStatus.stopping'
    | 'localServices.rowStatus.stopped'
    | 'localServices.rowStatus.failed'
    | 'localServices.launcher.unavailableReason.launchUnavailable'
    | 'localServices.launcher.unavailableReason.declarationUnavailable'
    | 'localServices.launcher.unavailableReason.previewRegistrationUnavailable'
    | 'localServices.launcher.unavailableReason.browserTargetUnavailable'
    | 'localServices.launcher.unavailableReason.starting'
    | 'localServices.launcher.unavailableReason.stale'
    | 'localServices.launcher.unavailableReason.nativeStateUnknown'
    | 'localServices.launcher.unavailableReason.custodyUnavailable'
    | 'localServices.launcher.unavailableReason.nativeCleanupUnconfirmed'
    | 'localServices.launcher.unavailableReason.unavailable';

type LocalServiceActionMessageKey =
    | 'projectServices.settingsUnavailable'
    | 'projectWorkers.workspaceUnavailable'
    | 'projectWorkers.copyMissingFact'
    | 'localServices.launcher.unavailableReason.custodyUnavailable'
    | 'actionConfirmations.turnedOffUnnamedMessage'
    | 'localServices.actions.failure.outcomeUnknown'
    | 'localServices.actions.failure.serviceNotRunning'
    | 'localServices.actions.failure.previewNotReady'
    | 'localServices.actions.failure.previewFailed'
    | 'localServices.actions.failure.previewUnavailable'
    | 'localServices.actions.failure.refused'
    | 'localServices.actions.failure.unavailable'
    | 'localServices.actions.failure.browserViewUnavailable'
    | 'localServices.actions.failure.incomplete';

function resolveGenericMessage(kind: ReasonCopyKind, servicesActionOffered = false): string {
    switch (kind) {
        case 'browserLaunchpad':
            return t('browserLaunchpad.status.unavailableGeneric');
        case 'localServiceLauncher':
            return t('localServices.launcher.status.unavailableGeneric');
        case 'localServiceInventory':
            // Inventory scan diagnostics are scan-level facts, not per-service failures:
            // a neutral "scan needs attention" line, raw code kept on diagnosticCode only.
            return t('localServices.inventory.errorTitle');
        case 'localServiceAction':
            // An unmapped daemon code means the action was attempted and did not finish; the
            // retryable sentence is the honest default, never the raw code.
            return t('localServices.actions.failure.incomplete', { servicesActionOffered });
        case 'simulatorPreview':
            return t('simulatorPreview.availability.unavailableGeneric');
        case 'streamPlayer':
            return t('streamPlayer.status.errorGeneric');
        case 'pluginRuntime':
            return t('pluginRuntime.unavailableGeneric');
        case 'widget':
            return t('common.unavailable');
        case 'browserDiagnosticsInteraction':
            return t('browserDiagnostics.host.interaction.unavailableReason.generic');
        case 'browserFrame':
        case 'browserStatus':
        case 'browserSurface':
            return t('browserShell.unavailable.generic');
    }
}

function resolveTitle(kind: ReasonCopyKind): string {
    switch (kind) {
        case 'widget':
            return t('widgetAdd.areaUnavailableTitle');
        case 'localServiceInventory':
            return t('localServices.inventory.errorTitle');
        case 'localServiceAction':
            // A refused action is not an "unavailable surface": the caller supplies the specific
            // "Couldn't stop <service>" title, and this generic one only backstops a bare resolve.
            return t('localServices.actions.failure.title');
        case 'streamPlayer':
            return t('streamPlayer.status.unavailable');
        case 'simulatorPreview':
        case 'pluginRuntime':
        case 'browserFrame':
        case 'browserStatus':
        case 'browserSurface':
        case 'browserLaunchpad':
        case 'localServiceLauncher':
            return t('common.unavailable');
        case 'browserDiagnosticsInteraction':
            return t('browserDiagnostics.host.interaction.title');
    }
}

function resolveKnownMessage(kind: ReasonCopyKind, reasonCode: string, servicesActionOffered = false): string | null {
    switch (kind) {
        case 'widget': {
            const key = WIDGET_KEYS[reasonCode as keyof typeof WIDGET_KEYS];
            return key ? t(key) : null;
        }
        case 'browserDiagnosticsInteraction': {
            const key = BROWSER_DIAGNOSTICS_INTERACTION_KEYS[reasonCode as keyof typeof BROWSER_DIAGNOSTICS_INTERACTION_KEYS];
            return key ? t(key) : null;
        }
        case 'browserFrame':
        case 'browserStatus': {
            const key = BROWSER_REASON_KEYS[reasonCode as keyof typeof BROWSER_REASON_KEYS];
            return key ? t(key) : null;
        }
        case 'browserSurface': {
            const key = BROWSER_SURFACE_KEYS[reasonCode as keyof typeof BROWSER_SURFACE_KEYS];
            return key ? t(key) : null;
        }
        case 'localServiceLauncher': {
            const key = LOCAL_SERVICE_LAUNCHER_KEYS[reasonCode as keyof typeof LOCAL_SERVICE_LAUNCHER_KEYS]
                ?? LOCAL_SERVICE_ACTION_KEYS[reasonCode as keyof typeof LOCAL_SERVICE_ACTION_KEYS];
            return key ? t(key) : null;
        }
        case 'localServiceInventory': {
            const key = LOCAL_SERVICE_INVENTORY_KEYS[reasonCode as keyof typeof LOCAL_SERVICE_INVENTORY_KEYS];
            return key ? t(key) : null;
        }
        case 'localServiceAction': {
            const key = LOCAL_SERVICE_ACTION_KEYS[reasonCode as keyof typeof LOCAL_SERVICE_ACTION_KEYS];
            return key === 'localServices.actions.failure.unavailable' || key === 'localServices.actions.failure.browserViewUnavailable'
                || key === 'localServices.launcher.unavailableReason.custodyUnavailable'
                || key === 'actionConfirmations.turnedOffUnnamedMessage' ? t(key)
                : key ? t(key, { servicesActionOffered })
                : Object.hasOwn(HOME_QUICK_TUNNEL_REASON_KEYS, reasonCode)
                    ? t(HOME_QUICK_TUNNEL_REASON_KEYS[reasonCode as keyof typeof HOME_QUICK_TUNNEL_REASON_KEYS])
                    : resolveLocalServicePublicPreviewPolicyReasonText(reasonCode);
        }
        case 'simulatorPreview': {
            const key = SIMULATOR_PREVIEW_KEYS[reasonCode as keyof typeof SIMULATOR_PREVIEW_KEYS];
            return key ? t(key) : null;
        }
        case 'streamPlayer': {
            const key = STREAM_PLAYER_KEYS[reasonCode as keyof typeof STREAM_PLAYER_KEYS];
            return key ? t(key) : null;
        }
        case 'pluginRuntime': {
            const key = PLUGIN_RUNTIME_KEYS[reasonCode as keyof typeof PLUGIN_RUNTIME_KEYS];
            return key ? t(key) : null;
        }
        case 'browserLaunchpad': {
            if (reasonCode === 'local_service_preview_refresh_failed') {
                return t('browserLaunchpad.error.previewRefreshFailed');
            }
            // The launchpad consumes the Services feed's refusal unchanged, alongside browser adapter codes.
            const key = BROWSER_REASON_KEYS[reasonCode as keyof typeof BROWSER_REASON_KEYS];
            return key ? t(key) : resolveKnownMessage('localServiceLauncher', reasonCode, servicesActionOffered);
        }
    }
}

/**
 * The Home's typed Machine refusal uses the same copy wherever it reaches a surface. Stopped and suspended are the
 * provider's observed power, said as the Machine page's power row says it. `machine` is the Machine's name as the
 * viewer's own Machine list shows it; without one the sentence says "That Machine".
 */
export function resolveMachineAvailabilityReasonCopy(reason: string | null | undefined, machine?: string | null): string | null {
    switch (reason) {
        case 'machine_offline':
        case 'machine-unavailable':
            return machine ? t('errors.machineNotAnsweringNamed', { machine }) : t('errors.machineNotAnswering');
        case 'machine_stopped':
            return machine ? t('errors.machineStoppedNamed', { machine }) : t('errors.machineStopped');
        case 'machine_suspended':
            return machine ? t('errors.machineSuspendedNamed', { machine }) : t('errors.machineSuspended');
        case 'machine_operation_capability_unconfirmed':
            return machine ? t('errors.machineNotReadyNamed', { machine }) : t('errors.machineNotReady');
        case 'machine_serves_run_only':
            return t('machines.destinations.runOnly');
        default:
            return null;
    }
}

/** None of the person's own computers is on to answer. */
export function isNoOwnComputerReachable(details: unknown): boolean {
    const reported = readRecord(details).diagnostic ?? details;
    return ActionRefusalDiagnosticV1Schema.safeParse(reported).data?.reason === 'own_reachable_machine_absent';
}

export function resolveMachineTargetUnavailableReasonCopy(details: unknown, machine?: string | null): string | null {
    if (isNoOwnComputerReachable(details)) {
        return t('pluginRuntime.machineTargetUnavailable');
    }
    return resolveMachineAvailabilityReasonCopy(readMachineAvailabilityReason(details), machine);
}

/** Why the asked Machine can't take the work, from the Home's typed refusal. */
export function readMachineAvailabilityReason(details: unknown) {
    return MachineAvailabilityDiagnosticV1Schema.safeParse(readRecord(details).diagnostic ?? details).data?.reason;
}

/** Home can report Machine custody directly or as the native reason inside a transport refusal. */
export function isMachineCustodyRefusal(code: unknown, cause: ActionFailureCauseV1 | null | undefined): boolean {
    const nativeReason = cause && 'nativeErrorReason' in cause ? cause.nativeErrorReason : undefined;
    return code === 'custodian_only' || cause?.errorCode === 'custodian_only' || nativeReason === 'custodian_only';
}

export function resolveMachineCustodyRefusalCopy(code: unknown, cause: ActionFailureCauseV1 | null | undefined): string | null {
    return isMachineCustodyRefusal(code, cause) ? t('errors.custodianOnly') : null;
}

export type MachineUnsupportedOperationContext = Readonly<{
    accessClass?: MachineAccessClassV1;
    displayName?: string | null;
}>;

/** Copy for a refusal to bring the requester's own material to a Machine. */
export function resolveRequesterAccountMaterialCauseCopy(
    code: unknown, cause: ActionFailureCauseV1 | null | undefined, machine?: string | null,
): string | null {
    if (code === PQ_ACCOUNT_FOREIGN_MACHINE || cause?.errorCode === PQ_ACCOUNT_FOREIGN_MACHINE) {
        if (cause && 'nativeErrorReason' in cause && cause.nativeErrorReason === ACCOUNT_UPGRADE_REQUIRED_REASON) return t('errors.accountUpgradeRequired');
        if (cause && 'nativeErrorReason' in cause && cause.nativeErrorReason === TEAM_PRESET_ENCRYPTED_ACCOUNT_REASON) return t('errors.teamPresetEncryptedAccount');
        return t('errors.pqAccountForeignMachine');
    }
    // The person's own Machine holds no key for this Account, or an older one.
    if (code === PAIRING_CONTENT_RELINK_REQUIRED && cause?.phase === OWN_MACHINE_ACCOUNT_KEYS_PHASE) return t('errors.ownMachineKeysOutdated');
    if (code === ACCOUNT_KEY_PROOF_REQUIRED) return t('errors.accountKeyProofRequired');
    if (code === MACHINE_SHARE_SYNC_PENDING || cause?.errorCode === MACHINE_SHARE_SYNC_PENDING) return t('errors.machineShareSyncPending');
    if (code === MACHINE_OWNER_SHARE_REQUIRED || cause?.errorCode === MACHINE_OWNER_SHARE_REQUIRED) return describeMachineOwnerShareRequired();
    // The recipient is waiting for the owner to share the Machine data key.
    if (code === 'recipient_key_pending' || cause?.errorCode === 'recipient_key_pending') return t('errors.machineKeyPending');
    if (!cause || 'kind' in cause) return null;
    if (cause.nativeErrorReason === RESTRICTED_MACHINE_REASON) return t('errors.restrictedMachineOperationUnsupported');
    if (cause.nativeErrorReason === CLOUD_ACCOUNT_NOT_CONNECTED) return t('errors.presetCloudAccountMissing');
    if (cause.nativeErrorReason === PRESET_NEEDS_MANAGING_COMPUTER_REASON) return t('errors.presetNeedsManagingComputer');
    if (cause.nativeErrorReason === 'preset_not_found' || cause.nativeErrorReason === 'preset_archived') return t('session.startFailure.cause.preset_unavailable');
    if (cause.nativeErrorReason === 'team_authentication_required') return t('session.access.authenticationRequired');
    if (cause.nativeErrorReason === 'team_authentication_unavailable') return t('session.access.authenticationUnavailable');
    if (cause.nativeErrorReason === 'preset_seat_required') return t('session.startFailure.teamCredentialBinding.presetSeatRequired');
    if (code === 'requester_account_material_unavailable'
        && cause.nativeErrorReason === REQUESTER_READMISSION_REQUIRED_REASON_V1) return t('errors.requesterReadmissionRequired');
    if (cause.phase !== 'execution_authorization') return null;
    if ((code === 'requester_account_material_unavailable' || code === 'requester_session_custody_unavailable')
        && cause.nativeErrorReason === SESSION_WITHOUT_REQUESTER_SIGN_IN_REASON_V1) {
        // Only the reopen refusal concerns a stopped Session; the other also refuses work on a running one.
        return t(code === 'requester_session_custody_unavailable' ? 'errors.stoppedSessionOnOthersMachine' : 'errors.sessionOnOthersMachineUnavailable');
    }
    if (code !== 'requester_account_material_unavailable') return null;
    if (cause.nativeErrorReason === TEAM_PRESET_WITHOUT_OWN_COMPUTER_REASON_V1) return t('errors.teamPresetWithoutOwnComputer');
    // A foreign Session spawn requires Home to affirm the requester's effective Machine class.
    if (cause.nativeErrorReason !== 'effective_machine_access_class_unavailable') return null;
    return t('machines.sharing.upgradeRequired', { machine: machine?.trim() || t('machines.sharing.accessClass.thisMachine') });
}

const ENVELOPE_REFUSAL_STEP_COPY = {
    authorization: 'errors.envelopeRefusal.authorization',
    requester: 'errors.envelopeRefusal.requester',
    open: 'errors.envelopeRefusal.open',
    unsupported: 'errors.machineOperationUnsupported',
} as const satisfies Record<ExternalActionEnvelopeRefusalStepV1, TranslationKeyNoParams>;

/**
 * A Machine's daemon refused an encrypted request before opening it: the step its typed cause names. A reason
 * this app does not know keeps the shared failed-Action sentence; nothing ran either way.
 */
export function resolveExternalActionEnvelopeRefusalCopy(cause: ActionFailureCauseV1 | null | undefined): string | null {
    if (!cause || 'kind' in cause || cause.phase !== EXTERNAL_ACTION_ENVELOPE_ADMISSION_PHASE_V1) return null;
    const step = readExternalActionEnvelopeRefusalStepV1(cause);
    return t(step ? ENVELOPE_REFUSAL_STEP_COPY[step] : 'ui.pluginUi.actionFailed');
}

/** An unsupported operation can also come from a Full Machine or a linked Session. */
export function resolveMachineUnsupportedOperationReasonCopy(code: unknown,
    cause: ActionFailureCauseV1 | null | undefined, machine?: MachineUnsupportedOperationContext): string | null {
    if (code !== 'target_unavailable' || cause?.phase !== 'execution_authorization'
        || cause.errorCode !== 'unsupported_operation') return null;
    if (machine?.accessClass !== 'restricted') return t('errors.machineOperationUnsupported');
    const name = machine.displayName?.trim();
    return name ? t('errors.restrictedMachineOperationUnsupportedNamed', { machine: name })
        : t('errors.restrictedMachineOperationUnsupported');
}

export function resolvePluginEventSourceFailureCopy(failure: Readonly<{
    code: string;
    reason: string;
    details?: unknown;
}> | null): string | null {
    if (!failure) return null;
    return resolveMachineAvailabilityReasonCopy(failure.reason)
        ?? (failure.code === 'target_unavailable' ? resolveMachineTargetUnavailableReasonCopy(failure.details) : null)
        ?? (Object.hasOwn(PLUGIN_RUNTIME_KEYS, failure.reason) ? resolveKnownMessage('pluginRuntime', failure.reason) : null);
}

/**
 * The ONE reason-code → product-copy mapper. Maps a known internal reason code
 * to a localized, user-facing message. Unknown codes fall back to a generic
 * localized "unavailable" message — the raw code is NEVER returned for primary
 * UI. The raw code is preserved on `diagnosticCode` for diagnostics-only
 * surfaces (test-ids, logs).
 */
export function resolveReasonCopy(input: Readonly<{
    reasonCode: string | null | undefined;
    kind: ReasonCopyKind;
    prerequisite?: LocalServiceNativePrerequisiteV1;
    establishmentFailure?: LocalServiceEstablishmentFailureV1;
    machineName?: string;
    serviceName?: string;
    port?: number;
    /** Declaration diagnostic metadata; the root uses the source Machine's path display owner. */
    inventoryObservation?: Readonly<{ root: string | null; code: string | null }>;
    /** True only when this presentation offers a Services control. */
    servicesActionOffered?: boolean;
    /** The surrounding title already names the Service, so the body does not repeat it as a prefix. */
    serviceNamedByTitle?: boolean;
    /** A plugin Action's typed execution realm: an Account Action's refusal names no Machine. */
    executionTarget?: PluginActionExecutionV2['target'];
    /** The owner's typed failure details; a Machine refusal's availability cause is said as the Machine page says it. */
    details?: unknown;
}>): ResolvedReasonCopy {
    const rawCode = input.reasonCode ?? null;
    if (isDemoUnavailable(rawCode)) {
        const body = t('common.demo.notInDemoReason');
        return { title: t('common.demo.notInDemo'), body, message: body, diagnosticCode: rawCode };
    }
    const frameTitleKey = !rawCode ? undefined
        : input.kind === 'browserFrame' ? BROWSER_FRAME_TITLE_KEYS[rawCode as keyof typeof BROWSER_FRAME_TITLE_KEYS]
        : input.kind === 'simulatorPreview' ? SIMULATOR_PREVIEW_TITLE_KEYS[rawCode as keyof typeof SIMULATOR_PREVIEW_TITLE_KEYS]
        : undefined;
    const startFailed = input.kind === 'localServiceAction' && rawCode === 'plugin_managed_service_establishment_failed';
    const title = startFailed ? t('localServices.actions.failure.startFailedTitle') : frameTitleKey ? t(frameTitleKey) : resolveTitle(input.kind);
    const accountActivationRefused = input.kind === 'pluginRuntime' && input.executionTarget === 'account' && rawCode !== null
        && PLUGIN_RUNTIME_KEYS[rawCode as keyof typeof PLUGIN_RUNTIME_KEYS] === 'pluginSurfaces.originReason.activation_refused';
    const machineCause = input.kind === 'pluginRuntime' && rawCode === 'target_unavailable'
        ? resolveMachineTargetUnavailableReasonCopy(input.details) : null;
    const known = accountActivationRefused ? t('pluginRuntime.accountActivationRefused')
        : machineCause ?? (rawCode ? resolveKnownMessage(input.kind, rawCode, input.servicesActionOffered) : null);
    const prerequisite = input.kind === 'localServiceAction' && rawCode === 'native_tool_unavailable' ? input.prerequisite : undefined;
    const failure = input.kind === 'localServiceAction' && rawCode === 'plugin_managed_service_establishment_failed'
        ? input.establishmentFailure : undefined;
    const serviceKey = input.kind === 'localServiceAction' && rawCode
        ? LOCAL_SERVICE_ACTION_KEYS[rawCode as keyof typeof LOCAL_SERVICE_ACTION_KEYS] : undefined;
    const stoppedService = serviceKey === 'localServices.actions.failure.serviceNotRunning';
    const observation = input.kind === 'localServiceInventory' && rawCode === 'local_services_declaration_observation_unavailable'
        ? input.inventoryObservation : undefined;
    const body = observation?.root
        // The root and its cause in plain words (never a raw errno word); the rows below it are what it affects.
        ? t(observation.code === 'EACCES' || observation.code === 'EPERM' ? 'localServices.inventory.scanCause.rootDenied'
            : observation.code === 'ENOENT' ? 'localServices.inventory.scanCause.rootMissing'
            : 'localServices.inventory.scanCause.rootUnreadable', { path: observation.root })
        : failure?.cause === 'program_left_in_background' ? t('localServices.actions.failure.programLeftInBackground')
        : startFailed && input.serviceName
        ? t('localServices.actions.failure.namedStartFailed', { service: input.serviceName })
        : (input.kind === 'browserFrame' || input.kind === 'browserStatus')
        && rawCode === 'destination_port_not_allowed' && input.port !== undefined
        ? t('browserShell.unavailable.previewPortNotAllowedAtPort', { port: input.port })
        : stoppedService ? input.serviceName
        ? t('localServices.actions.failure.namedServiceNotRunning', { service: input.serviceName, servicesActionOffered: input.servicesActionOffered })
        : t('localServices.actions.failure.serviceNotRunning', { servicesActionOffered: input.servicesActionOffered })
        : input.kind === 'localServiceLauncher' && rawCode === 'project_service_binding_unavailable' && input.machineName
        ? t('localServices.launcher.unavailableReason.bindingUnavailableOnMachine', { machine: input.machineName })
        : prerequisite ? t(`localServices.actions.failure.docker.${prerequisite.cause}`, { machine: prerequisite.machineName })
        : failure?.cause === 'port_in_use' && failure.port !== undefined ? t(failure.sameProject
            ? 'localServices.actions.failure.portInUseSameProject' : 'localServices.actions.failure.portInUse', { port: failure.port })
        : failure?.exitCode !== undefined ? t('localServices.actions.failure.processExit', { code: String(failure.exitCode) })
        : failure?.cause === 'runtime_unavailable' ? t('localServices.actions.failure.portsUnavailable')
        : startFailed ? t('localServices.actions.failure.startFailed')
        : known ?? resolveGenericMessage(input.kind, input.servicesActionOffered);
    const namedBody = input.kind === 'localServiceAction' && input.serviceName && !input.serviceNamedByTitle && !stoppedService && !startFailed
        ? t('localServices.actions.failure.namedReason', { service: input.serviceName, reason: body }) : body;
    return {
        title,
        body: namedBody,
        message: namedBody,
        diagnosticCode: rawCode,
    };
}

/**
 * A local-service action refused by a policy, permission or confirmation the person can go and change:
 * the one family of failures that needs them, drawn amber. Every other failure is rose.
 */
export function isLocalServiceActionRefusedByPolicy(reasonCode: string | null | undefined): boolean {
    return Boolean(reasonCode)
        && LOCAL_SERVICE_ACTION_KEYS[reasonCode as keyof typeof LOCAL_SERVICE_ACTION_KEYS] === 'localServices.actions.failure.refused';
}

/**
 * Projects already-owned plugin-surface facts into shared state-card chrome.
 * It has no lifecycle, cache, retry, or currentness authority: callers supply
 * the factual state and whether they still hold a valid retained snapshot.
 */
export function resolvePluginSurfaceStatePresentation(input: Readonly<{
    state: PluginSurfacePresentationState;
    /** Native host admissions must not borrow plugin-runtime terminal vocabulary. */
    reasonKind?: 'pluginRuntime' | 'widget';
    reasonCode?: string | null;
    /** Typed Resource replies may carry their cause under a generic envelope code. */
    diagnostics?: readonly string[];
    /** A renderer may retain its established localized title without owning copy selection. */
    title?: string;
    /** Only the factual content owner may assert that its last-known-good content is retained. */
    hasRetainedContent?: boolean;
    /**
     * The plugin's display name. A terminal card that fills a whole page has no
     * header around it, so it names what failed instead of a bare "Unavailable".
     */
    subjectName?: string | null;
}>): PluginSurfaceStatePresentation {
    const reasonCode = input.reasonKind !== 'widget'
        && (!input.reasonCode || input.reasonCode === 'unavailable' || input.reasonCode === 'plugin_resource_unavailable')
        ? input.diagnostics?.find((code) => Object.hasOwn(PLUGIN_RUNTIME_KEYS, code)) ?? input.reasonCode
        : input.reasonCode;
    const reason = resolveReasonCopy({
        reasonCode,
        kind: input.reasonKind ?? 'pluginRuntime',
    });
    const subjectName = input.subjectName?.trim();
    const causeTitleKey = input.reasonKind !== 'widget' && reasonCode
        ? PLUGIN_RUNTIME_TITLE_KEYS[reasonCode as keyof typeof PLUGIN_RUNTIME_TITLE_KEYS] : undefined;
    const namedTitle = causeTitleKey && (input.state === 'unavailable' || input.state === 'failedRetry')
        ? t(causeTitleKey)
        : !subjectName
        ? undefined
        : input.state === 'unavailable'
            ? reasonCode === 'plugin_app_page_unavailable'
                ? t('pluginSurfaces.state.namedPageUnavailable', { name: subjectName })
                : t('pluginSurfaces.state.namedUnavailable', { name: subjectName })
            : input.state === 'failedRetry'
                ? t('pluginSurfaces.state.namedFailed', { name: subjectName })
                : undefined;
    const copy = resolvePluginSurfacePresentationCopy({
        state: input.state,
        title: namedTitle ?? input.title,
        reason,
        hasSpecificReason: !!reasonCode && resolveKnownMessage(input.reasonKind ?? 'pluginRuntime', reasonCode) !== null,
    });
    // A widget's own durable fact is one sentence: the generic "unavailable" title would only repeat it.
    const widgetFactCard = input.reasonKind === 'widget' && !!reasonCode && resolveKnownMessage('widget', reasonCode) !== null;
    // The catalog has settled, so "it may still be starting" would be untrue; the title says the whole fact.
    const titleOnly = widgetFactCard || reasonCode === 'plugin_app_page_unavailable';
    const unavailableCard = (): PluginSurfaceStatePresentation['card'] => Object.freeze({
        kind: 'unavailable',
        title: widgetFactCard ? reason.body : copy.title ?? reason.title,
        ...(titleOnly ? {} : { reason: copy.reason }),
        accessibilitySemantics: 'status',
    });
    const loadingCard = (): PluginSurfaceStatePresentation['card'] => Object.freeze({
        kind: 'loading',
        title: copy.title ?? t('common.loading'),
        reason: copy.reason,
        accessibilitySemantics: 'status',
    });
    const failedRetryCard = (): PluginSurfaceStatePresentation['card'] => Object.freeze({
        kind: 'error',
        title: copy.title ?? t('common.error'),
        reason: copy.reason,
        accessibilitySemantics: 'alert',
    });
    const contentNotice = input.state === 'available'
        ? null
        : input.hasRetainedContent
            ? Object.freeze({
                title: copy.title
                    ?? (input.state === 'failedRetry' ? t('common.error') : reason.title),
                reason: copy.reason,
                accessibilitySemantics: 'status' as const,
            })
            : null;
    // Loading is not a failure: nothing needs recovering while content is on its way.
    const recoveryAction = input.state === 'loading' || input.state === 'refreshing'
        ? null
        : resolvePluginSurfaceRecoveryAction(reasonCode);

    if (input.state !== 'available' && input.hasRetainedContent) {
        return Object.freeze({
            state: input.state,
            disposition: 'retain',
            diagnosticCode: reason.diagnosticCode,
            card: null,
            contentNotice: contentNotice!,
            recoveryAction,
        });
    }

    switch (input.state) {
        case 'available':
            return Object.freeze({
                state: input.state,
                disposition: 'content',
                diagnosticCode: reason.diagnosticCode,
                card: null,
                contentNotice,
                recoveryAction,
            });
        case 'refreshing':
            return Object.freeze({
                state: input.state,
                disposition: 'replace',
                diagnosticCode: reason.diagnosticCode,
                card: loadingCard(),
                contentNotice: null,
                recoveryAction,
            });
        case 'stale':
        case 'offline':
            return Object.freeze({
                state: input.state,
                disposition: 'replace',
                diagnosticCode: reason.diagnosticCode,
                card: unavailableCard(),
                contentNotice: null,
                recoveryAction,
            });
        case 'failedRetry':
            return Object.freeze({
                state: input.state,
                disposition: 'replace',
                diagnosticCode: reason.diagnosticCode,
                card: failedRetryCard(),
                contentNotice: null,
                recoveryAction,
            });
        case 'loading':
            return Object.freeze({
                state: input.state,
                disposition: 'replace',
                diagnosticCode: reason.diagnosticCode,
                card: loadingCard(),
                contentNotice: null,
                recoveryAction,
            });
        case 'unavailable':
            return Object.freeze({
                state: input.state,
                disposition: 'replace',
                diagnosticCode: reason.diagnosticCode,
                card: unavailableCard(),
                contentNotice: null,
                recoveryAction,
            });
    }
}
