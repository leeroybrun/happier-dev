import { phrase } from './approvalPhrase.js';
import type { ApprovalPresentationContext } from '../actionSpecs.js';
import { BROWSER_RECORDING_ACTION_IDS_V1 } from '../recordingActionIds.js';
import { BROWSER_BRIDGE_ACTION_IDS } from '../actionIdsBrowser.js';
import { createRecordingActionSpecFamily } from './recording.js';
import { lazyZodSchema } from '../../lazyZodSchema.js';
import { BROWSER_EXTENSION_ACTION_INPUT_SCHEMAS, BROWSER_EXTENSION_ACTION_OUTPUT_SCHEMAS } from '../browserExtensionActions.js';
import { BROWSER_BRIDGE_ACTION_INPUT_SCHEMAS, BROWSER_BRIDGE_ACTION_OUTPUT_SCHEMAS } from '../browserBridgeActions.js';
import { BrowserProfileLoginsImportV1Schema, BrowserProfileLoginsImportResultV1Schema } from '../../browser/profile/loginsV1.js';
import { z } from '../../zodRuntimePolicy.js';
import { BrowserProfileV1Schema } from '../../browser/profile/v1.js';
import { isPortableRelativePath } from '../../filesystem/portablePathSegment.js';

import type { RuntimeActionIdV1 } from '../actionIds.js';
import type { ActionInputFieldHint } from '../actionInputHints.js';
import { SecretFillSettlementV1Schema } from '../../computer/v1.js';
import {
  BrowserAutomationActionRequestV1Schema,
  BrowserAutomationSecretFillRequestV1Schema,
  BrowserAutomationActionResultV1Schema as BrowserAutomationEngineActionResultV1Schema,
  BrowserAutomationCancelActiveInputV1Schema,
  BrowserAutomationCancelActiveResultV1Schema as BrowserAutomationEngineCancelActiveResultV1Schema,
  BrowserAutomationInterruptedResultV1Schema,
  BrowserAutomationTimelineV1Schema,
} from '../../browser/automation/v1.js';
import type { BrowserAutomationActionKindV1 } from '../../browser/automation/v1.js';
import {
  BrowserCloseViewCommandV1Schema,
  BrowserCommandDispatchResultV1Schema,
  BrowserWorkspaceOpenResultV1Schema,
  BrowserFocusViewCommandV1Schema,
  BrowserGoBackCommandV1Schema,
  BrowserGoForwardCommandV1Schema,
  BrowserNavigateCommandV1Schema,
  BrowserOpenViewCommandV1Schema,
  BrowserOpenViewInProgressV1Schema,
  BrowserReloadCommandV1Schema,
  BrowserSetTargetCommandV1Schema,
  BrowserStopCommandV1Schema,
  BrowserTakeControlCommandV1Schema,
  BrowserHandBackCommandV1Schema,
  BrowserSetViewportCommandV1Schema,
  DaemonBrowserViewListRequestV1Schema,
  DaemonBrowserViewListResponseV1Schema,
} from '../../browser/control/v1.js';
import {
  BrowserContextAttachmentV1Schema,
  BrowserContextCommandV1Schema,
  BrowserContextRouteResultV1Schema,
} from '../../browser/context/v1.js';
import {
  BrowserDiagnosticsElementPickerRequestV1Schema,
  BrowserDiagnosticsElementPickerResultV1Schema,
  BrowserDiagnosticsEvalRequestV1Schema,
  BrowserDiagnosticsEvalResultV1Schema,
  BrowserDiagnosticsGetPropertiesRequestV1Schema,
  BrowserDiagnosticsGetPropertiesResultV1Schema,
  BrowserDiagnosticsReleaseObjectGroupRequestV1Schema,
  BrowserDiagnosticsReleaseObjectGroupResultV1Schema,
  BrowserDiagnosticsSnapshotV1Schema,
} from '../../browser/diagnostics/v1.js';
import {
  BrowserRecordingSessionV1Schema,
  DaemonBrowserRecordingCancelInputV1Schema,
  DaemonBrowserRecordingCleanupInputV1Schema,
  DaemonBrowserRecordingListInputV1Schema,
  DaemonBrowserRecordingStartInputV1Schema,
  DaemonBrowserRecordingStatusInputV1Schema,
  DaemonBrowserRecordingStopInputV1Schema,
} from '../../browser/recording/v1.js';
import type { RuntimeActionSpecFamily } from './common.js';
import { BrowserViewTargetV1Schema } from '../../browser/target/v1.js';

const BrowserAutomationActionResultV1Schema = lazyZodSchema(() => z.union([
  BrowserAutomationEngineActionResultV1Schema, BrowserAutomationInterruptedResultV1Schema,
]));
const BrowserAutomationCancelActiveResultV1Schema = lazyZodSchema(() => z.union([
  BrowserAutomationEngineCancelActiveResultV1Schema, BrowserAutomationInterruptedResultV1Schema,
]));

const BrowserDiagnosticsClearResultV1Schema = lazyZodSchema(() => z.strictObject({
  ok: z.literal(true),
}));

const BrowserDiagnosticsPauseResultV1Schema = lazyZodSchema(() => z.strictObject({
  ok: z.literal(true),
  status: z.literal('paused'),
  viewId: z.string().check(z.trim(), z.minLength(1), z.maxLength(256)),
}));

const BrowserDiagnosticsResumeResultV1Schema = lazyZodSchema(() => z.strictObject({
  ok: z.literal(true),
  status: z.literal('resumed'),
  viewId: z.string().check(z.trim(), z.minLength(1), z.maxLength(256)),
}));

const BrowserSandboxInstallInputV1Schema = lazyZodSchema(() => z.strictObject({ machineId: z.string().check(z.trim(), z.minLength(1)) }));
const BrowserSandboxInstallResultV1Schema = lazyZodSchema(() => z.discriminatedUnion('status', [
  z.strictObject({ status: z.literal('installed') }),
  z.strictObject({ status: z.literal('failed'), code: z.enum([
    'platform_unsupported', 'managed_browser_unavailable', 'managed_browser_install_failed',
    'os_authorization_required', 'sandbox_install_failed', 'cancelled',
  ]) }),
]));

type BrowserRuntimeActionId = Extract<RuntimeActionIdV1, `browser.${string}`>;

const BrowserProfileMachineInputSchema = lazyZodSchema(() => z.strictObject({
  machineId: z.string().check(z.trim(), z.minLength(1)),
}));
const BrowserProfileTargetInputSchema = lazyZodSchema(() => z.extend(BrowserProfileMachineInputSchema, {
  profileId: BrowserProfileV1Schema.shape.profileId.check(z.refine(value => isPortableRelativePath(value) && !value.includes('/'))),
}));
const BrowserProfileCreateInputSchema = lazyZodSchema(() => z.extend(BrowserProfileTargetInputSchema, {
  displayName: BrowserProfileV1Schema.shape.displayName,
}));
const BrowserProfileUnavailableSchema = lazyZodSchema(() => z.strictObject({
  status: z.literal('unavailable'),
  code: z.enum(['managed_browser_required', 'profile_not_found', 'profile_exists', 'profile_unavailable', 'profile_purge_failed']),
}));
const BrowserProfileListResultSchema = lazyZodSchema(() => z.union([
  z.strictObject({ status: z.literal('ready'), profiles: z.array(BrowserProfileV1Schema) }), BrowserProfileUnavailableSchema,
]));
const BrowserProfileCreateResultSchema = lazyZodSchema(() => z.union([
  z.strictObject({ status: z.literal('created'), profile: BrowserProfileV1Schema }), BrowserProfileUnavailableSchema,
]));
const BrowserProfileDeleteResultSchema = lazyZodSchema(() => z.union([
  z.strictObject({ status: z.literal('deleted'), profileId: BrowserProfileV1Schema.shape.profileId }), BrowserProfileUnavailableSchema,
]));
const BrowserProfileSelectInputSchema = lazyZodSchema(() => z.extend(BrowserOpenViewCommandV1Schema, {
  machineId: BrowserProfileMachineInputSchema.shape.machineId,
  profileId: BrowserProfileTargetInputSchema.shape.profileId,
}));
const BrowserProfileSelectResultSchema = lazyZodSchema(() => z.union([
  BrowserCommandDispatchResultV1Schema, BrowserProfileUnavailableSchema,
]));

function createBrowserAutomationActionInputSchema<
  const TActionKind extends BrowserAutomationActionKindV1,
>(actionKind: TActionKind) {
  return lazyZodSchema(() => z.intersection(
    BrowserAutomationActionRequestV1Schema,
    z.looseObject({ actionKind: z.literal(actionKind) }),
  ));
}

const RuntimeBrowserViewInputSchema = lazyZodSchema(() => z.looseObject({
    browserSessionId: z.string().check(z.trim(), z.minLength(1), z.maxLength(256)),
    viewId: z.string().check(z.trim(), z.minLength(1), z.maxLength(256)),
  }));

const RuntimeBrowserViewEffectInputSchema = lazyZodSchema(() => z.strictObject({
  commandId: BrowserOpenViewCommandV1Schema.shape.commandId,
  ...RuntimeBrowserViewInputSchema.shape,
}));

const RuntimeBrowserContextActionInputSchema = lazyZodSchema(() => (<T extends z.ZodMiniObject>(schema: T) => z.core.clone(schema, { ...schema._zod.def, catchall: z.unknown() }) as z.ZodMiniObject<T['shape'], z.core.$loose>)(z.extend(RuntimeBrowserViewInputSchema, {
  navigationGeneration: z.optional(z.number().check(z.int(), z.nonnegative())),
  contextId: z.optional(z.string().check(z.trim(), z.minLength(1), z.maxLength(256))),
  annotationId: z.optional(z.string().check(z.trim(), z.minLength(1), z.maxLength(256))),
  command: z.optional(BrowserContextCommandV1Schema),
})));

const RuntimeBrowserRecordingAttachInputSchema = lazyZodSchema(() => z.looseObject({
    recordingId: z.string().check(z.trim(), z.minLength(1), z.maxLength(256)),
    sessionId: z.optional(z.string().check(z.trim(), z.minLength(1), z.maxLength(256))),
  }));

const RuntimeMountedBrowserContextInputSchema = lazyZodSchema(() => z.strictObject({
  ...RuntimeBrowserViewInputSchema.shape,
  navigationGeneration: z.number().check(z.int(), z.nonnegative()),
}));

const RuntimeBrowserContextAttachInputSchema = lazyZodSchema(() => z.union([
  z.strictObject({ ...RuntimeMountedBrowserContextInputSchema.shape, source: z.literal('activePage') }),
  z.looseObject({ ...RuntimeBrowserContextActionInputSchema.shape, source: z.optional(z.never()) }),
]));

const BrowserAnnotationDraftCommitResultSchema = lazyZodSchema(() => z.strictObject({
  v: z.literal(1),
  actionId: z.literal('browser.context.annotation.attachDraft'),
  status: z.literal('committed'),
  annotationId: RuntimeBrowserViewInputSchema.shape.viewId,
  itemIds: z.array(RuntimeBrowserViewInputSchema.shape.viewId),
}));

export const BROWSER_ANNOTATION_HOST_ACTION_IDS = [
  'browser.context.annotation.start',
  'browser.context.annotation.cancel',
  'browser.context.annotation.attachDraft',
  'browser.context.annotation.setDraftComment',
] as const satisfies readonly RuntimeActionIdV1[];

const BrowserAnnotationDraftCommentResultSchema = lazyZodSchema(() => z.strictObject({
  v: z.literal(1), actionId: z.literal('browser.context.annotation.setDraftComment'), status: z.literal('draftUpdated'),
}));

const BrowserAnnotationStartResultSchema = lazyZodSchema(() => z.strictObject({
  v: z.literal(1), actionId: z.literal('browser.context.annotation.start'), status: z.literal('started'),
}));

const BrowserAnnotationCancelResultSchema = lazyZodSchema(() => z.strictObject({
  v: z.literal(1), actionId: z.literal('browser.context.annotation.cancel'), status: z.literal('cancelled'),
}));

function draftHintFields(field: ActionInputFieldHint): readonly ActionInputFieldHint[] {
  return [
    { path: 'browserSessionId', title: 'Browser session', widget: 'text', required: true },
    { path: 'viewId', title: 'Browser view', widget: 'text', required: true },
    { path: 'navigationGeneration', title: 'Observed navigation', widget: 'number', required: true },
    field,
  ];
}

/** A saved browser profile lives on one Machine; install can also start a newly named profile. */
const BROWSER_EXTENSION_PROFILE_HINT_FIELDS: readonly ActionInputFieldHint[] = [
  { path: 'machineId', title: 'Machine', widget: 'select', required: true, optionsSourceId: 'sessions.spawn.machines.available' },
  { path: 'profileId', title: 'Browser profile', widget: 'select', required: true, optionsSourceId: 'browser.profiles.available' },
];

export const BROWSER_RUNTIME_ACTION_INPUT_HINT_FIELDS: Readonly<Partial<Record<RuntimeActionIdV1, readonly ActionInputFieldHint[]>>> = {
  'browser.extensions.list': [BROWSER_EXTENSION_PROFILE_HINT_FIELDS[0]!, { ...BROWSER_EXTENSION_PROFILE_HINT_FIELDS[1]!, required: false }],
  'browser.extensions.install': [BROWSER_EXTENSION_PROFILE_HINT_FIELDS[0]!, { ...BROWSER_EXTENSION_PROFILE_HINT_FIELDS[1]!, allowCustomValue: true }],
  'browser.extensions.update': BROWSER_EXTENSION_PROFILE_HINT_FIELDS,
  'browser.extensions.enable': BROWSER_EXTENSION_PROFILE_HINT_FIELDS,
  'browser.extensions.disable': BROWSER_EXTENSION_PROFILE_HINT_FIELDS,
  'browser.extensions.remove': BROWSER_EXTENSION_PROFILE_HINT_FIELDS,
  'browser.view.openDevtools': [
    { path: 'browserSessionId', title: 'Browser session', widget: 'text', required: true },
    { path: 'viewId', title: 'Browser view', widget: 'text', required: true },
    { path: 'commandId', title: 'Command', widget: 'text', required: true },
  ],
  'browser.context.annotation.setDraftComment': draftHintFields({ path: 'comment', title: 'Comment (null clears)', widget: 'text', required: true }),
};

const browserRecording = createRecordingActionSpecFamily({ ids: BROWSER_RECORDING_ACTION_IDS_V1, subject: 'browser', session: BrowserRecordingSessionV1Schema,
  inputs: { start: DaemonBrowserRecordingStartInputV1Schema, stop: DaemonBrowserRecordingStopInputV1Schema,
    cancel: DaemonBrowserRecordingCancelInputV1Schema, status: DaemonBrowserRecordingStatusInputV1Schema,
    list: DaemonBrowserRecordingListInputV1Schema, discard: DaemonBrowserRecordingCancelInputV1Schema,
    cleanupExpired: DaemonBrowserRecordingCleanupInputV1Schema, attachToComposer: RuntimeBrowserRecordingAttachInputSchema },
});

export const BROWSER_RUNTIME_ACTION_TITLES: Readonly<Partial<Record<RuntimeActionIdV1, string>>> = Object.freeze({
  'browser.profile.list': 'List browser profiles',
  'browser.profile.create': 'Create browser profile',
  'browser.profile.select': 'Select browser profile',
  'browser.profile.delete': 'Delete browser profile',
  'browser.extensions.list': 'List browser extensions',
  'browser.extensions.install': 'Install browser extension',
  'browser.extensions.update': 'Update browser extension',
  'browser.extensions.enable': 'Enable browser extension',
  'browser.extensions.disable': 'Disable browser extension',
  'browser.extensions.remove': 'Remove browser extension',
  'browser.extensions.openActionPopup': 'Open extension popup',
  'browser.extensions.openOptions': 'Open extension options',
  'browser.bridge.status': 'Get browser extension bridge status',
  'browser.bridge.installHost': 'Install browser extension native host',
  'browser.bridge.removeHost': 'Remove browser extension native host',
  'browser.bridge.attachTab': 'Attach existing browser tab to Session group',
  'browser.bridge.detachAll': 'Detach all browser extension tabs',
  'browser.bridge.captureToTarget': 'Capture active browser tab to Session or Side Chat',
  'browser.profile.logins.import': 'Import browser logins',
  'browser.sandbox.install': 'Install managed browser sandbox permission',
  'browser.control.takeControl': 'Yield browser control to the human',
  'browser.control.handBack': 'Return browser control to the Session',
  'browser.workspace.open': 'Open a page in the Browser',
  'browser.view.open': 'Open a page in the Browser',
  'browser.view.list': 'List browser views',
  'browser.view.openExternal': 'Open browser page in the system browser',
  'browser.view.openDevtools': 'Open native browser developer tools',
  'browser.view.close': 'Close browser view',
  'browser.view.focus': 'Focus browser view',
  'browser.view.setViewport': 'Set browser device emulation',
  'browser.target.set': 'Set browser target',
  'browser.navigate': 'Go to a page in the Browser',
  'browser.reload': 'Reload browser',
  'browser.goBack': 'Go back in browser',
  'browser.goForward': 'Go forward in browser',
  'browser.stop': 'Stop browser load',
  'browser.diagnostics.snapshot': 'Get browser diagnostics snapshot',
  'browser.diagnostics.clear': 'Clear browser diagnostics',
  'browser.diagnostics.pause': 'Pause browser diagnostics',
  'browser.diagnostics.resume': 'Resume browser diagnostics',
  'browser.diagnostics.eval': 'Evaluate browser diagnostics expression',
  'browser.diagnostics.getProperties': 'Get browser remote object properties',
  'browser.diagnostics.releaseObjectGroup': 'Release browser remote object group',
  'browser.diagnostics.elementPicker.start': 'Start browser element picker',
  'browser.diagnostics.elementPicker.cancel': 'Cancel browser element picker',
  'browser.context.capturePage': 'Capture browser page context',
  'browser.context.captureScreenshot': 'Capture browser screenshot context',
  'browser.context.captureSelectedElement': 'Capture selected browser element',
  'browser.context.captureNetworkSummary': 'Capture browser network summary',
  'browser.context.captureConsoleSummary': 'Capture browser console summary',
  'browser.context.annotation.start': 'Start browser annotation',
  'browser.context.annotation.cancel': 'Cancel browser annotation',
  'browser.context.annotation.attachDraft': 'Attach browser annotation draft',
  'browser.context.annotation.setDraftComment': 'Set the annotation draft comment',
  'browser.context.attachToComposer': 'Attach browser context to composer',
  'browser.context.attachToAgentTurn': 'Attach browser context to agent turn',
  'browser.context.clear': 'Clear browser context',
  'browser.automation.status': 'Get browser automation status',
  'browser.automation.snapshot': 'Capture browser automation snapshot',
  'browser.automation.semanticSnapshot': 'Capture browser semantic snapshot',
  'browser.automation.queryElements': 'Query browser elements',
  'browser.automation.waitFor': 'Wait for browser condition',
  'browser.automation.timeline.get': 'Get browser automation timeline',
  'browser.automation.cancelActive': 'Cancel active browser automation',
  'browser.automation.navigate': 'Automate browser navigation',
  'browser.automation.reload': 'Automate browser reload',
  'browser.automation.goBack': 'Automate browser back navigation',
  'browser.automation.goForward': 'Automate browser forward navigation',
  'browser.automation.click': 'Click browser element',
  'browser.automation.tap': 'Tap browser surface',
  'browser.automation.type': 'Type into browser',
  'browser.automation.press': 'Press browser key',
  'browser.automation.scroll': 'Scroll browser surface',
  'browser.automation.hover': 'Hover browser element',
  'browser.automation.focus': 'Focus browser element',
  'browser.automation.select': 'Select browser option',
  'browser.automation.setValue': 'Set browser field value',
  'browser.automation.secret.fill': 'Enter a credential in the browser',
  'browser.automation.upload': 'Upload files to browser input',
  'browser.automation.clipboardRead': 'Copy browser selection',
  'browser.automation.clipboardWrite': 'Paste into browser',
  'browser.automation.answerDialog': 'Answer browser dialog',
  'browser.automation.download': 'Read browser download',
  'browser.automation.getInteractionState': 'Get browser interaction state',
  'browser.automation.drag': 'Drag between browser elements',
  ...browserRecording.titles,
});

const BROWSER_POINTED_TARGET_GUIDANCE = 'When the person says "this" or "that", use the control they showed you. If what they showed does not identify a control, ask which one they mean before acting.';

/** How an agent calls these Actions; people read only the descriptions above in Settings and forms. */
export const BROWSER_RUNTIME_ACTION_AGENT_GUIDANCE: Readonly<Partial<Record<RuntimeActionIdV1, string>>> = Object.freeze({
  'browser.view.open': 'Set browserSessionId to this Session’s own ID and make up a new viewId for each page. Follow the person’s browser choice. Otherwise, when the task needs an existing sign-in, choose Your Chrome tab group with engineOverride="userBrowser". For other tasks choose Managed browser with engineOverride="managed". Say which browser you chose in the Session transcript. If the selected browser is unavailable, report the reason.',
  'browser.context.attachToComposer': 'source="activePage" captures and attaches the exact mounted page, qualified by browserSessionId, viewId and navigationGeneration.',
  'browser.automation.semanticSnapshot': 'Read the page before acting on it. Each entry in elements has a role, the name a person reads, and a selector. Address it in payload.locator by role and name, as in role=textbox[name="To"], or by its selector when it has no name of its own. Read again after the page changes.',
  'browser.automation.setValue': 'Fill one field per call: payload is {locator, value}. For a list to choose from, use browser.automation.select.',
  'browser.automation.click': `To send a form, fill its fields first, then put the send button and one filled field in payload.reviewedClick. For any other button or link, use browser.automation.tap. ${BROWSER_POINTED_TARGET_GUIDANCE}`,
  'browser.automation.tap': BROWSER_POINTED_TARGET_GUIDANCE,
});

export const BROWSER_RUNTIME_ACTION_DESCRIPTIONS: Readonly<Partial<Record<RuntimeActionIdV1, string>>> = Object.freeze({
  'browser.extensions.list': 'List installed extensions in a managed persistent browser profile, or all persistent profiles on this Machine.',
  'browser.extensions.install': 'Install or update an extension in a managed persistent browser profile after reviewing added permissions. Changes apply when the profile restarts.',
  'browser.extensions.update': 'Apply the extension version selected by Store update discovery, reviewing added permissions before the managed browser profile restarts.',
  'browser.extensions.enable': 'Enable an installed extension when the managed browser profile restarts.',
  'browser.extensions.disable': 'Disable an installed extension when the managed browser profile restarts.',
  'browser.extensions.remove': 'Remove an installed extension from its managed browser profile. Changes apply when the profile restarts.',
  'browser.extensions.openActionPopup': 'Open an installed extension popup as a normal managed browser view.',
  'browser.extensions.openOptions': 'Open an installed extension options page as a normal managed browser view.',
  'browser.bridge.status': 'Read the connection status and active tab-group summary for the companion browser extension bridge.',
  'browser.bridge.installHost': 'Write the OS-native messaging host manifest for the companion browser extension bridge.',
  'browser.bridge.removeHost': 'Remove the native messaging host that the companion browser extension bridge installed for every browser on this Machine. The extension itself stays in the browser.',
  'browser.bridge.attachTab': 'Move an existing browser tab into the session tab group and attach debugger control (Ask by default; configurable to Allow; custodian-only).',
  'browser.bridge.detachAll': 'Detach debugger control from all tabs managed by the companion browser extension bridge without closing user-owned tabs.',
  'browser.bridge.captureToTarget': 'Send a user-triggered activeTab capture (tab, picked element, or console error) through daemon redaction to an Active Session or Side Chat.',
  'browser.profile.logins.import': 'Copy selected logins into a managed browser profile. The Session agent and anyone who can drive this browser can use these logins.',
  'browser.sandbox.install': 'Install an executable-scoped AppArmor userns profile for this machine’s managed Chromium. Approval is required by default; the human must separately authorize sudo on that machine.',
  'browser.control.takeControl': 'Interrupt browser automation and yield control to the human through the existing controller owner.',
  'browser.control.handBack': 'Return browser control to the Session after accepted input settles. The agent must observe again before its next mutation.',
  'browser.workspace.open': 'Open a target in the exact answering-client workspace, before a Browser view exists. Requires the current Home and mounted workspace owner.',
  'browser.view.open': 'Open a browser view inside an existing browser session.',
  'browser.view.list': 'List the live browser views in the selected browser session, including page-created tabs.',
  'browser.view.openExternal': 'Open the exact mounted page in the answering client\'s system browser without replacing its view.',
  'browser.view.openDevtools': 'Open native developer tools for the exact mounted desktop browser view when its engine supports them.',
  'browser.view.close': 'Close a browser view and detach it from its session.',
  'browser.view.focus': 'Bring a browser view to the foreground of its session.',
  'browser.target.set': 'Point a browser view at a launch target or URL.',
  'browser.navigate': 'Navigate a browser view to a URL.',
  'browser.reload': 'Reload the current page in a browser view.',
  'browser.goBack': 'Navigate back in a browser view history.',
  'browser.goForward': 'Navigate forward in a browser view history.',
  'browser.stop': 'Stop the in-progress page load in a browser view.',
  'browser.context.capturePage': 'Capture the current browser page as shareable context.',
  'browser.context.captureScreenshot': 'Capture a screenshot of the browser view as context.',
  'browser.context.captureSelectedElement': 'Capture the selected browser element as context.',
  'browser.context.captureNetworkSummary': 'Capture a redacted summary of recent browser network activity.',
  'browser.context.captureConsoleSummary': 'Capture a redacted summary of recent browser console output.',
  'browser.context.annotation.start': 'Start an in-page browser annotation session.',
  'browser.context.annotation.cancel': 'Cancel the active browser annotation session.',
  'browser.context.annotation.attachDraft': 'Capture and attach the exact mounted view\'s annotation draft to its Session composer.',
  'browser.context.annotation.setDraftComment': 'Set the current annotation draft comment; null or an empty string clears it.',
  'browser.automation.status': 'Read the current browser automation status.',
  'browser.automation.snapshot': 'Capture an automation snapshot of the browser view.',
  'browser.automation.semanticSnapshot': 'Capture a semantic accessibility snapshot of the browser view.',
  'browser.automation.queryElements': 'Query elements in the browser view by selector or role.',
  'browser.automation.waitFor': 'Wait for a browser condition before continuing automation.',
  'browser.automation.timeline.get': 'Read the recorded browser automation action timeline.',
  'browser.automation.cancelActive': 'Cancel the active browser automation operation.',
  'browser.automation.navigate': 'Automate navigation of the browser view to a URL.',
  'browser.automation.reload': 'Automate reloading the current browser page.',
  'browser.automation.goBack': 'Automate navigating back in the browser view.',
  'browser.automation.goForward': 'Automate navigating forward in the browser view.',
  'browser.automation.click': 'Automate clicking a browser element.',
  'browser.automation.tap': 'Automate tapping the browser surface.',
  'browser.automation.type': 'Automate typing text into the browser view.',
  'browser.automation.press': 'Automate pressing a key in the browser view.',
  'browser.automation.scroll': 'Automate scrolling the browser surface.',
  'browser.automation.hover': 'Automate hovering over a browser element.',
  'browser.automation.focus': 'Automate focusing a browser element.',
  'browser.automation.select': 'Automate selecting an option in the browser view.',
  'browser.automation.setValue': 'Automate setting the value of a browser field.',
  'browser.automation.secret.fill': 'Request a human credential choice for the exact observed browser field and origin. Confidential entry never accepts a value in Action arguments or returns a browser result bag.',
  'browser.automation.upload': 'Attach one or more files to a browser file input.',
  'browser.automation.clipboardRead': 'Read the current browser selection, excluding password fields. Requires approval by default.',
  'browser.automation.clipboardWrite': 'Insert the supplied text into the focused browser field.',
  'browser.automation.answerDialog': 'Accept or dismiss the observed browser dialog, optionally answering a prompt.',
  'browser.automation.download': 'Read the requested byte range of a completed browser download. Requires approval by default.',
  'browser.automation.getInteractionState': 'Read pending browser dialogs, file choosers and download progress.',
  'browser.automation.drag': 'Drag a browser element onto a drop target.',
  'browser.recording.attachToComposer': 'Attach a captured browser recording to the message composer.',
  'browser.diagnostics.snapshot': 'Read what the browser view has logged so far: console messages, errors and network requests.',
  'browser.diagnostics.clear': 'Empty the collected console and network log of a browser view.',
  'browser.diagnostics.pause': 'Stop collecting console and network activity for a browser view for now.',
  'browser.diagnostics.resume': 'Start collecting console and network activity for a browser view again.',
  'browser.diagnostics.eval': 'Run a piece of JavaScript in the page and read the result.',
  'browser.diagnostics.getProperties': 'Look inside a value the page returned, such as an object\'s fields.',
  'browser.diagnostics.releaseObjectGroup': 'Let go of page values that were kept for inspection.',
  'browser.diagnostics.elementPicker.start': 'Start picking an element by pointing at it in the page.',
  'browser.diagnostics.elementPicker.cancel': 'Stop picking an element without choosing one.',
  'browser.context.attachToComposer': 'Add captured browser context to the message you are writing.',
  'browser.context.attachToAgentTurn': 'Give what you captured from the browser to the agent with its next turn.',
  'browser.context.clear': 'Throw away what was captured from the browser and not yet sent.',
  'browser.recording.start': 'Start recording a video of a browser view.',
  'browser.recording.stop': 'Finish a browser recording and keep it.',
  'browser.recording.cancel': 'Stop a browser recording and throw it away.',
  'browser.recording.status': 'See whether a browser view is being recorded.',
  'browser.recording.listForView': 'See the recordings made of a browser view.',
  'browser.recording.discard': 'Delete a browser recording.',
  'browser.recording.cleanupExpired': 'Delete browser recordings that are past the time they are kept for.',
});

/**
 * One concrete schema row per backed browser Action. This is deliberately a
 * data projection rather than a prefix switch so a newly public Action keeps
 * its exact Zod input/output carrier in generated API and Plugin maps.
 */
export const BROWSER_RUNTIME_ACTION_INPUT_SCHEMAS = Object.freeze({
  'browser.profile.list': BrowserProfileMachineInputSchema,
  'browser.profile.create': BrowserProfileCreateInputSchema,
  'browser.profile.select': BrowserProfileSelectInputSchema,
  'browser.profile.delete': BrowserProfileTargetInputSchema,
  ...browserRecording.inputSchemas,
  ...BROWSER_EXTENSION_ACTION_INPUT_SCHEMAS,
  ...BROWSER_BRIDGE_ACTION_INPUT_SCHEMAS,
  'browser.profile.logins.import': BrowserProfileLoginsImportV1Schema,
  'browser.sandbox.install': BrowserSandboxInstallInputV1Schema,
  'browser.control.takeControl': BrowserTakeControlCommandV1Schema,
  'browser.control.handBack': BrowserHandBackCommandV1Schema,
  'browser.workspace.open': lazyZodSchema(() => z.strictObject({
    scopeId: z.string().check(z.trim(), z.minLength(1)),
    commandId: BrowserOpenViewCommandV1Schema.shape.commandId,
    target: BrowserViewTargetV1Schema,
    engineOverride: BrowserOpenViewCommandV1Schema.shape.engineOverride,
  })),
  'browser.view.open': BrowserOpenViewCommandV1Schema,
  'browser.view.list': DaemonBrowserViewListRequestV1Schema,
  'browser.view.openExternal': RuntimeBrowserViewEffectInputSchema,
  'browser.view.openDevtools': RuntimeBrowserViewEffectInputSchema,
  'browser.view.close': BrowserCloseViewCommandV1Schema,
  'browser.view.focus': BrowserFocusViewCommandV1Schema,
  'browser.view.setViewport': BrowserSetViewportCommandV1Schema,
  'browser.target.set': BrowserSetTargetCommandV1Schema,
  'browser.navigate': BrowserNavigateCommandV1Schema,
  'browser.reload': BrowserReloadCommandV1Schema,
  'browser.goBack': BrowserGoBackCommandV1Schema,
  'browser.goForward': BrowserGoForwardCommandV1Schema,
  'browser.stop': BrowserStopCommandV1Schema,
  'browser.diagnostics.snapshot': RuntimeBrowserViewInputSchema,
  'browser.diagnostics.clear': RuntimeBrowserViewInputSchema,
  'browser.diagnostics.pause': RuntimeBrowserViewInputSchema,
  'browser.diagnostics.resume': RuntimeBrowserViewInputSchema,
  'browser.diagnostics.eval': lazyZodSchema(() => z.strictObject({ ...BrowserDiagnosticsEvalRequestV1Schema.shape, browserSessionId: RuntimeBrowserViewInputSchema.shape.browserSessionId })),
  'browser.diagnostics.getProperties': lazyZodSchema(() => z.strictObject({ ...BrowserDiagnosticsGetPropertiesRequestV1Schema.shape, browserSessionId: RuntimeBrowserViewInputSchema.shape.browserSessionId })),
  'browser.diagnostics.releaseObjectGroup': lazyZodSchema(() => z.strictObject({ ...BrowserDiagnosticsReleaseObjectGroupRequestV1Schema.shape, browserSessionId: RuntimeBrowserViewInputSchema.shape.browserSessionId })),
  'browser.diagnostics.elementPicker.start': lazyZodSchema(() => z.strictObject({ ...BrowserDiagnosticsElementPickerRequestV1Schema.shape, browserSessionId: RuntimeBrowserViewInputSchema.shape.browserSessionId, action: z.literal('start') })),
  'browser.diagnostics.elementPicker.cancel': lazyZodSchema(() => z.strictObject({ ...BrowserDiagnosticsElementPickerRequestV1Schema.shape, browserSessionId: RuntimeBrowserViewInputSchema.shape.browserSessionId, action: z.literal('cancel') })),
  'browser.context.capturePage': RuntimeBrowserContextActionInputSchema,
  'browser.context.captureScreenshot': lazyZodSchema(() => z.looseObject({ ...RuntimeBrowserContextActionInputSchema.shape,
    includeDesignStyles: z.optional(z.boolean()),
  })),
  'browser.context.captureSelectedElement': lazyZodSchema(() => z.looseObject({ ...RuntimeBrowserContextActionInputSchema.shape,
    pickerResult: z.optional(BrowserDiagnosticsElementPickerResultV1Schema),
  })),
  'browser.context.captureNetworkSummary': RuntimeBrowserContextActionInputSchema,
  'browser.context.captureConsoleSummary': RuntimeBrowserContextActionInputSchema,
  'browser.context.annotation.start': RuntimeBrowserContextActionInputSchema,
  'browser.context.annotation.cancel': RuntimeBrowserContextActionInputSchema,
  'browser.context.annotation.attachDraft': RuntimeMountedBrowserContextInputSchema,
  'browser.context.annotation.setDraftComment': lazyZodSchema(() => z.strictObject({ ...RuntimeMountedBrowserContextInputSchema.shape, comment: z.nullable(z.string()) })),
  'browser.context.attachToComposer': RuntimeBrowserContextAttachInputSchema,
  'browser.context.attachToAgentTurn': RuntimeBrowserContextActionInputSchema,
  'browser.context.clear': RuntimeBrowserContextActionInputSchema,
  'browser.automation.status': createBrowserAutomationActionInputSchema('getStatus'),
  'browser.automation.snapshot': createBrowserAutomationActionInputSchema('snapshot'),
  'browser.automation.semanticSnapshot': createBrowserAutomationActionInputSchema('semanticSnapshot'),
  'browser.automation.queryElements': createBrowserAutomationActionInputSchema('queryElements'),
  'browser.automation.waitFor': createBrowserAutomationActionInputSchema('waitFor'),
  'browser.automation.timeline.get': createBrowserAutomationActionInputSchema('getActionTimeline'),
  'browser.automation.cancelActive': BrowserAutomationCancelActiveInputV1Schema,
  'browser.automation.navigate': createBrowserAutomationActionInputSchema('navigate'),
  'browser.automation.reload': createBrowserAutomationActionInputSchema('reload'),
  'browser.automation.goBack': createBrowserAutomationActionInputSchema('goBack'),
  'browser.automation.goForward': createBrowserAutomationActionInputSchema('goForward'),
  'browser.automation.click': createBrowserAutomationActionInputSchema('click'),
  'browser.automation.tap': createBrowserAutomationActionInputSchema('tap'),
  'browser.automation.type': createBrowserAutomationActionInputSchema('type'),
  'browser.automation.press': createBrowserAutomationActionInputSchema('press'),
  'browser.automation.scroll': createBrowserAutomationActionInputSchema('scroll'),
  'browser.automation.hover': createBrowserAutomationActionInputSchema('hover'),
  'browser.automation.focus': createBrowserAutomationActionInputSchema('focus'),
  'browser.automation.select': createBrowserAutomationActionInputSchema('select'),
  'browser.automation.setValue': createBrowserAutomationActionInputSchema('setValue'),
  'browser.automation.secret.fill': BrowserAutomationSecretFillRequestV1Schema,
  'browser.automation.upload': createBrowserAutomationActionInputSchema('upload'),
  'browser.automation.clipboardRead': createBrowserAutomationActionInputSchema('clipboardRead'),
  'browser.automation.clipboardWrite': createBrowserAutomationActionInputSchema('clipboardWrite'),
  'browser.automation.answerDialog': createBrowserAutomationActionInputSchema('answerDialog'),
  'browser.automation.download': createBrowserAutomationActionInputSchema('download'),
  'browser.automation.getInteractionState': createBrowserAutomationActionInputSchema('getInteractionState'),
  'browser.automation.drag': createBrowserAutomationActionInputSchema('drag'),
} as const satisfies Readonly<Record<BrowserRuntimeActionId, z.ZodMiniType>>);

// Keep declaration emission tied to the named schemas rather than expanding
// every nested Browser context/diagnostic schema into this lookup's declaration.
const browserRuntimeOutputGeneralSchemas: Readonly<typeof BROWSER_EXTENSION_ACTION_OUTPUT_SCHEMAS & typeof BROWSER_BRIDGE_ACTION_OUTPUT_SCHEMAS & {
  'browser.profile.list': typeof BrowserProfileListResultSchema;
  'browser.profile.create': typeof BrowserProfileCreateResultSchema;
  'browser.profile.select': typeof BrowserProfileSelectResultSchema;
  'browser.profile.delete': typeof BrowserProfileDeleteResultSchema;
  'browser.profile.logins.import': typeof BrowserProfileLoginsImportResultV1Schema;
  'browser.sandbox.install': typeof BrowserSandboxInstallResultV1Schema;
  'browser.control.takeControl': z.ZodMiniUnion<readonly [typeof BrowserCommandDispatchResultV1Schema, typeof BrowserAutomationInterruptedResultV1Schema]>;
  'browser.control.handBack': z.ZodMiniUnion<readonly [typeof BrowserCommandDispatchResultV1Schema, typeof BrowserAutomationInterruptedResultV1Schema]>;
  'browser.workspace.open': typeof BrowserWorkspaceOpenResultV1Schema;
  'browser.view.open': z.ZodMiniUnion<readonly [typeof BrowserCommandDispatchResultV1Schema, typeof BrowserOpenViewInProgressV1Schema]>;
  'browser.view.list': typeof DaemonBrowserViewListResponseV1Schema;
  'browser.view.openExternal': typeof BrowserCommandDispatchResultV1Schema;
  'browser.view.openDevtools': typeof BrowserCommandDispatchResultV1Schema;
  'browser.view.close': typeof BrowserCommandDispatchResultV1Schema;
  'browser.view.focus': typeof BrowserCommandDispatchResultV1Schema;
  'browser.view.setViewport': typeof BrowserCommandDispatchResultV1Schema;
  'browser.target.set': typeof BrowserCommandDispatchResultV1Schema;
  'browser.navigate': typeof BrowserCommandDispatchResultV1Schema;
  'browser.reload': typeof BrowserCommandDispatchResultV1Schema;
  'browser.goBack': typeof BrowserCommandDispatchResultV1Schema;
  'browser.goForward': typeof BrowserCommandDispatchResultV1Schema;
  'browser.stop': typeof BrowserCommandDispatchResultV1Schema;
  'browser.diagnostics.snapshot': typeof BrowserDiagnosticsSnapshotV1Schema;
  'browser.diagnostics.clear': typeof BrowserDiagnosticsClearResultV1Schema;
  'browser.diagnostics.pause': typeof BrowserDiagnosticsPauseResultV1Schema;
  'browser.diagnostics.resume': typeof BrowserDiagnosticsResumeResultV1Schema;
  'browser.diagnostics.eval': typeof BrowserDiagnosticsEvalResultV1Schema;
  'browser.diagnostics.getProperties': typeof BrowserDiagnosticsGetPropertiesResultV1Schema;
  'browser.diagnostics.releaseObjectGroup': typeof BrowserDiagnosticsReleaseObjectGroupResultV1Schema;
  'browser.diagnostics.elementPicker.start': typeof BrowserDiagnosticsElementPickerResultV1Schema;
  'browser.diagnostics.elementPicker.cancel': typeof BrowserDiagnosticsElementPickerResultV1Schema;
  'browser.context.capturePage': typeof BrowserContextRouteResultV1Schema;
  'browser.context.captureScreenshot': typeof BrowserContextRouteResultV1Schema;
  'browser.context.captureSelectedElement': typeof BrowserContextRouteResultV1Schema;
  'browser.context.captureNetworkSummary': typeof BrowserContextRouteResultV1Schema;
  'browser.context.captureConsoleSummary': typeof BrowserContextRouteResultV1Schema;
  'browser.context.annotation.start': typeof BrowserAnnotationStartResultSchema;
  'browser.context.annotation.cancel': typeof BrowserAnnotationCancelResultSchema;
  'browser.context.annotation.attachDraft': typeof BrowserAnnotationDraftCommitResultSchema;
  'browser.context.annotation.setDraftComment': typeof BrowserAnnotationDraftCommentResultSchema;
  'browser.context.attachToComposer': typeof BrowserContextAttachmentV1Schema;
  'browser.context.attachToAgentTurn': typeof BrowserContextAttachmentV1Schema;
  'browser.context.clear': typeof BrowserContextRouteResultV1Schema;
}> = {
  'browser.profile.list': BrowserProfileListResultSchema,
  'browser.profile.create': BrowserProfileCreateResultSchema,
  'browser.profile.select': BrowserProfileSelectResultSchema,
  'browser.profile.delete': BrowserProfileDeleteResultSchema,
  ...BROWSER_EXTENSION_ACTION_OUTPUT_SCHEMAS,
  ...BROWSER_BRIDGE_ACTION_OUTPUT_SCHEMAS,
  'browser.profile.logins.import': BrowserProfileLoginsImportResultV1Schema,
  'browser.sandbox.install': BrowserSandboxInstallResultV1Schema,
  'browser.control.takeControl': z.union([BrowserCommandDispatchResultV1Schema, BrowserAutomationInterruptedResultV1Schema]),
  'browser.control.handBack': z.union([BrowserCommandDispatchResultV1Schema, BrowserAutomationInterruptedResultV1Schema]),
  'browser.workspace.open': BrowserWorkspaceOpenResultV1Schema,
  'browser.view.open': z.union([BrowserCommandDispatchResultV1Schema, BrowserOpenViewInProgressV1Schema]),
  'browser.view.list': DaemonBrowserViewListResponseV1Schema,
  'browser.view.openExternal': BrowserCommandDispatchResultV1Schema,
  'browser.view.openDevtools': BrowserCommandDispatchResultV1Schema,
  'browser.view.close': BrowserCommandDispatchResultV1Schema,
  'browser.view.focus': BrowserCommandDispatchResultV1Schema,
  'browser.view.setViewport': BrowserCommandDispatchResultV1Schema,
  'browser.target.set': BrowserCommandDispatchResultV1Schema,
  'browser.navigate': BrowserCommandDispatchResultV1Schema,
  'browser.reload': BrowserCommandDispatchResultV1Schema,
  'browser.goBack': BrowserCommandDispatchResultV1Schema,
  'browser.goForward': BrowserCommandDispatchResultV1Schema,
  'browser.stop': BrowserCommandDispatchResultV1Schema,
  'browser.diagnostics.snapshot': BrowserDiagnosticsSnapshotV1Schema,
  'browser.diagnostics.clear': BrowserDiagnosticsClearResultV1Schema,
  'browser.diagnostics.pause': BrowserDiagnosticsPauseResultV1Schema,
  'browser.diagnostics.resume': BrowserDiagnosticsResumeResultV1Schema,
  'browser.diagnostics.eval': BrowserDiagnosticsEvalResultV1Schema,
  'browser.diagnostics.getProperties': BrowserDiagnosticsGetPropertiesResultV1Schema,
  'browser.diagnostics.releaseObjectGroup': BrowserDiagnosticsReleaseObjectGroupResultV1Schema,
  'browser.diagnostics.elementPicker.start': BrowserDiagnosticsElementPickerResultV1Schema,
  'browser.diagnostics.elementPicker.cancel': BrowserDiagnosticsElementPickerResultV1Schema,
  'browser.context.capturePage': BrowserContextRouteResultV1Schema,
  'browser.context.captureScreenshot': BrowserContextRouteResultV1Schema,
  'browser.context.captureSelectedElement': BrowserContextRouteResultV1Schema,
  'browser.context.captureNetworkSummary': BrowserContextRouteResultV1Schema,
  'browser.context.captureConsoleSummary': BrowserContextRouteResultV1Schema,
  'browser.context.annotation.start': BrowserAnnotationStartResultSchema,
  'browser.context.annotation.cancel': BrowserAnnotationCancelResultSchema,
  'browser.context.annotation.attachDraft': BrowserAnnotationDraftCommitResultSchema,
  'browser.context.annotation.setDraftComment': BrowserAnnotationDraftCommentResultSchema,
  'browser.context.attachToComposer': BrowserContextAttachmentV1Schema,
  'browser.context.attachToAgentTurn': BrowserContextAttachmentV1Schema,
  'browser.context.clear': BrowserContextRouteResultV1Schema,
} as const;

const browserRuntimeOutputAutomationSchemas = {
  'browser.automation.status': BrowserAutomationActionResultV1Schema,
  'browser.automation.snapshot': BrowserAutomationActionResultV1Schema,
  'browser.automation.semanticSnapshot': BrowserAutomationActionResultV1Schema,
  'browser.automation.queryElements': BrowserAutomationActionResultV1Schema,
  'browser.automation.waitFor': BrowserAutomationActionResultV1Schema,
  'browser.automation.timeline.get': BrowserAutomationTimelineV1Schema,
  'browser.automation.cancelActive': BrowserAutomationCancelActiveResultV1Schema,
  'browser.automation.navigate': BrowserAutomationActionResultV1Schema,
  'browser.automation.reload': BrowserAutomationActionResultV1Schema,
  'browser.automation.goBack': BrowserAutomationActionResultV1Schema,
  'browser.automation.goForward': BrowserAutomationActionResultV1Schema,
  'browser.automation.click': BrowserAutomationActionResultV1Schema,
  'browser.automation.tap': BrowserAutomationActionResultV1Schema,
  'browser.automation.type': BrowserAutomationActionResultV1Schema,
  'browser.automation.press': BrowserAutomationActionResultV1Schema,
  'browser.automation.scroll': BrowserAutomationActionResultV1Schema,
  'browser.automation.hover': BrowserAutomationActionResultV1Schema,
  'browser.automation.focus': BrowserAutomationActionResultV1Schema,
  'browser.automation.select': BrowserAutomationActionResultV1Schema,
  'browser.automation.setValue': BrowserAutomationActionResultV1Schema,
  'browser.automation.secret.fill': SecretFillSettlementV1Schema,
  'browser.automation.upload': BrowserAutomationActionResultV1Schema,
  'browser.automation.clipboardRead': BrowserAutomationActionResultV1Schema,
  'browser.automation.clipboardWrite': BrowserAutomationActionResultV1Schema,
  'browser.automation.answerDialog': BrowserAutomationActionResultV1Schema,
  'browser.automation.download': BrowserAutomationActionResultV1Schema,
  'browser.automation.getInteractionState': BrowserAutomationActionResultV1Schema,
  'browser.automation.drag': BrowserAutomationActionResultV1Schema,
} as const;

export const BROWSER_RUNTIME_ACTION_OUTPUT_SCHEMAS: Readonly<
  typeof browserRecording.outputSchemas & typeof browserRuntimeOutputGeneralSchemas & typeof browserRuntimeOutputAutomationSchemas
> = Object.freeze({
  ...browserRecording.outputSchemas,
  ...browserRuntimeOutputGeneralSchemas,
  ...browserRuntimeOutputAutomationSchemas,
} as const satisfies Readonly<Record<BrowserRuntimeActionId, z.ZodMiniType>>);

/**
 * A view command is read by what it opens or does, never by the ids that route it: correlation and
 * discriminator operands, and the opening client's own plumbing, belong to Technical details.
 */
/**
 * The deciding fact of a Browser open or navigate, as the approval record stores it: the address's host (with a
 * non-default port) only. The path, query and fragment can carry tokens, so they never reach the summary.
 */
function readBrowserAddressHost(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  try {
    const url = new URL(value);
    return url.protocol === 'http:' || url.protocol === 'https:' ? url.host || null : null;
  } catch {
    return null;
  }
}

function readBrowserTargetHost(input: unknown): string | null {
  if (!input || typeof input !== 'object') return null;
  const target = (input as { target?: unknown }).target;
  if (!target || typeof target !== 'object' || (target as { kind?: unknown }).kind !== 'externalUrl') return null;
  return readBrowserAddressHost((target as { url?: unknown }).url);
}

const summarizeBrowserOpen = (input: unknown, context?: ApprovalPresentationContext): string | null => {
  const host = readBrowserTargetHost(input);
  return host ? phrase(context, 'Open {host} in the Browser.', { host }) : null;
};

const BROWSER_ROUTING_TECHNICAL_INPUT_PATHS = ['commandId', 'browserSessionId', 'viewId'] as const;
/** The request envelope the App fills in and the address of the element, which the title names. The Action's other operands stay in the review. */
const BROWSER_AUTOMATION_TECHNICAL_INPUT_PATHS = [...BROWSER_ROUTING_TECHNICAL_INPUT_PATHS,
  'v', 'automationRequestId', 'navigationGeneration', 'requestedBy', 'requesterRef', 'actionKind', 'timeoutMs',
  'payload.locator', 'payload.selector'] as const;
const BROWSER_VIEW_COMMAND_TECHNICAL_INPUT_PATHS = [...BROWSER_ROUTING_TECHNICAL_INPUT_PATHS, 'kind'] as const;
const BROWSER_TARGETED_COMMAND_TECHNICAL_INPUT_PATHS = [...BROWSER_VIEW_COMMAND_TECHNICAL_INPUT_PATHS, 'target.targetId'] as const;
const BROWSER_APPROVAL_TECHNICAL_INPUT_PATHS = {
  ...Object.fromEntries(Object.keys(BROWSER_RUNTIME_ACTION_INPUT_SCHEMAS).map((id) =>
    [id, id.startsWith('browser.automation.') ? BROWSER_AUTOMATION_TECHNICAL_INPUT_PATHS : BROWSER_ROUTING_TECHNICAL_INPUT_PATHS])),
  'browser.view.openDevtools': ['commandId', 'browserSessionId', 'viewId'],
  'browser.view.open': [...BROWSER_TARGETED_COMMAND_TECHNICAL_INPUT_PATHS, 'platform', 'focus', 'openerViewId', 'currentUrlExpiresAt'],
  'browser.target.set': BROWSER_TARGETED_COMMAND_TECHNICAL_INPUT_PATHS,
  'browser.workspace.open': ['scopeId', 'commandId', 'target.targetId'],
  'browser.view.close': BROWSER_VIEW_COMMAND_TECHNICAL_INPUT_PATHS,
  'browser.view.focus': BROWSER_VIEW_COMMAND_TECHNICAL_INPUT_PATHS,
  'browser.view.setViewport': BROWSER_VIEW_COMMAND_TECHNICAL_INPUT_PATHS,
  'browser.navigate': BROWSER_VIEW_COMMAND_TECHNICAL_INPUT_PATHS,
  'browser.reload': BROWSER_VIEW_COMMAND_TECHNICAL_INPUT_PATHS,
  'browser.goBack': BROWSER_VIEW_COMMAND_TECHNICAL_INPUT_PATHS,
  'browser.goForward': BROWSER_VIEW_COMMAND_TECHNICAL_INPUT_PATHS,
  'browser.stop': BROWSER_VIEW_COMMAND_TECHNICAL_INPUT_PATHS,
  'browser.control.takeControl': BROWSER_VIEW_COMMAND_TECHNICAL_INPUT_PATHS,
  'browser.control.handBack': BROWSER_VIEW_COMMAND_TECHNICAL_INPUT_PATHS,
} as const satisfies Readonly<Partial<Record<BrowserRuntimeActionId, readonly string[]>>>;

export const BROWSER_RUNTIME_ACTION_SPEC_FAMILY: Readonly<{
  originalExecution: NonNullable<RuntimeActionSpecFamily['originalExecution']>;
  confirmationFacts: NonNullable<RuntimeActionSpecFamily['confirmationFacts']>;
  approvalPolicies: NonNullable<RuntimeActionSpecFamily['approvalPolicies']>;
  approvalTechnicalInputPaths: typeof BROWSER_APPROVAL_TECHNICAL_INPUT_PATHS;
  approvalSummaries: NonNullable<RuntimeActionSpecFamily['approvalSummaries']>;
  agentMachineReach: NonNullable<RuntimeActionSpecFamily['agentMachineReach']>;
  titles: typeof BROWSER_RUNTIME_ACTION_TITLES;
  descriptions: typeof BROWSER_RUNTIME_ACTION_DESCRIPTIONS;
  agentGuidance: typeof BROWSER_RUNTIME_ACTION_AGENT_GUIDANCE;
  inputSchemas: typeof BROWSER_RUNTIME_ACTION_INPUT_SCHEMAS;
  outputSchemas: typeof BROWSER_RUNTIME_ACTION_OUTPUT_SCHEMAS;
  returnsContent: NonNullable<RuntimeActionSpecFamily['returnsContent']>;
}> = Object.freeze({
  returnsContent: {
    'browser.extensions.list': 'none',
    'browser.view.list': 'none',
    'browser.diagnostics.snapshot': 'screen_capture',
    'browser.diagnostics.getProperties': 'screen_capture',
    'browser.automation.status': 'none',
    'browser.automation.snapshot': 'screen_capture',
    'browser.automation.queryElements': 'screen_capture',
    'browser.automation.waitFor': 'none',
    'browser.automation.timeline.get': 'none',
    'browser.automation.clipboardRead': 'clipboard',
    'browser.automation.download': 'download',
    'browser.automation.getInteractionState': 'screen_capture',
  },
  originalExecution: Object.fromEntries(BROWSER_BRIDGE_ACTION_IDS.map(actionId => [actionId, {
    daemonIngressSurfaces: ['cli'] as const,
  }])),
  confirmationFacts: {
    ...browserRecording.confirmationFacts,
  },
  approvalPolicies: {
    'browser.profile.create': { agentDefault: 'authority', uiConfirmation: 'direct' },
    'browser.profile.select': { agentDefault: 'authority', uiConfirmation: 'direct' },
    'browser.profile.delete': { agentDefault: 'authority', uiConfirmation: 'direct' },
    ...browserRecording.approvalPolicies,
    'browser.extensions.install': { agentDefault: 'authority' },
    'browser.extensions.update': { agentDefault: 'authority' },
    'browser.extensions.enable': { agentDefault: 'authority' },
    'browser.extensions.disable': { agentDefault: 'authority' },
    'browser.extensions.remove': { agentDefault: 'authority' },
    'browser.bridge.installHost': { agentDefault: 'authority' },
    'browser.bridge.removeHost': { agentDefault: 'authority' },
    'browser.bridge.attachTab': { agentDefault: 'authority' },
    'browser.bridge.captureToTarget': { agentDefault: 'egress' },
    'browser.profile.logins.import': { agentDefault: 'authority' },
    'browser.view.openDevtools': { agentDefault: 'authority', directSurfaces: ['mcp'] },
    // Every step in the shared tab. A tap or key that would send a form is stopped before it and gets the form's review
    // (`payload.reviewForm`); the click is that review's own send. Another tab is not part of the share.
    'browser.automation.navigate': { shareConsent: true },
    'browser.automation.tap': { shareConsent: true },
    'browser.automation.type': { shareConsent: true },
    'browser.automation.press': { shareConsent: true },
    'browser.automation.drag': { shareConsent: true },
    'browser.automation.setValue': { shareConsent: true },
    'browser.automation.select': { shareConsent: true },
    'browser.automation.focus': { shareConsent: true },
    'browser.automation.hover': { shareConsent: true },
    'browser.automation.scroll': { shareConsent: true },
    'browser.workspace.open': { uiConfirmation: 'direct' },
    'browser.view.open': { uiConfirmation: 'direct' },
    'browser.view.setViewport': { uiConfirmation: 'direct', agentDefault: 'authority', directSurfaces: ['mcp'] },
    'browser.automation.cancelActive': { agentDefault: 'authority', requiredSurfaces: ['agent', 'plugin', 'api', 'voice'], directSurfaces: ['mcp'] },
    'browser.control.takeControl': { agentDefault: 'authority' },
    'browser.control.handBack': { agentDefault: 'authority' },
    'browser.context.capturePage': { agentDefault: 'egress' },
    'browser.context.captureScreenshot': { agentDefault: 'egress' },
    'browser.context.captureSelectedElement': { agentDefault: 'egress' },
    'browser.context.captureNetworkSummary': { agentDefault: 'egress' },
    'browser.context.captureConsoleSummary': { agentDefault: 'egress' },
    'browser.context.annotation.attachDraft': { agentDefault: 'egress', directSurfaces: ['mcp'] },
    'browser.context.attachToComposer': { agentDefault: 'egress', directSurfaces: ['mcp'] },
    'browser.context.attachToAgentTurn': { agentDefault: 'egress' },
  },
  approvalTechnicalInputPaths: BROWSER_APPROVAL_TECHNICAL_INPUT_PATHS,
  // Only the Actions an address decides; every other Browser Action keeps its title as its summary.
  approvalSummaries: {
    'browser.workspace.open': summarizeBrowserOpen,
    'browser.view.open': summarizeBrowserOpen,
    'browser.navigate': (input: unknown, context?: ApprovalPresentationContext) => {
      const host = readBrowserAddressHost(input && typeof input === 'object' ? (input as { url?: unknown }).url : null);
      return host ? phrase(context, 'Go to {host} in the Browser.', { host }) : null;
    },
  },
  // A browser on another Machine shows that Machine's pages; ending a recording is a Stop.
  agentMachineReach: { readsShowMachine: true, exceptions: {
    [BROWSER_RECORDING_ACTION_IDS_V1.stop]: 'outside', [BROWSER_RECORDING_ACTION_IDS_V1.cancel]: 'outside' } },
  titles: BROWSER_RUNTIME_ACTION_TITLES,
  descriptions: BROWSER_RUNTIME_ACTION_DESCRIPTIONS,
  agentGuidance: BROWSER_RUNTIME_ACTION_AGENT_GUIDANCE,
  inputSchemas: BROWSER_RUNTIME_ACTION_INPUT_SCHEMAS,
  outputSchemas: BROWSER_RUNTIME_ACTION_OUTPUT_SCHEMAS,
} satisfies RuntimeActionSpecFamily);
