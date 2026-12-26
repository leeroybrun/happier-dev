import { lazyActionSpecArray, lazyActionSpecRecord } from './lazyActionSpecValue.js';
import { SESSION_WORK_STATUS_BUCKETS_V1, SESSION_WORK_STATUS_TONES_V1 } from '../sessions/awareness/presentationV1.js';
import { APP_SHELL_ACTION_IDS, INBOX_NOTICE_REMINDER_SET_ACTION_ID_V1 } from './appShellActionIdsV1.js';
export { APP_SHELL_ACTION_IDS } from './appShellActionIdsV1.js';
import * as zMini from '../zodRuntimePolicy.js';
import { lazyZodSchema } from '../lazyZodSchema.js';
import { z } from '../zodRuntimePolicy.js';
import { SessionDraftAddressV1Schema } from '../drafts/sessionDrafts.js';
import type { PreNormalizedActionSpec } from './actionSpecs.js';
import { ComposerRefV1Schema } from '../plugins/ui/composerRef.js';
import { asProtocolZod } from '../plugins/actions/internalProtocolZodAdapter.js';
import { SessionDirectoryIntentV1Schema } from '../sessions/creation/sessionDirectoryIntentV1.js';
import { SessionModelRefSchema, SessionModelSelectionSchema } from '../providers/selection/v2.js';
import { QualifiedConnectedAccountPurposeBindingV1Schema } from '../connect/connectedAccountPurposeBindings.js';
import { PersistedBackendTargetRefV2Schema } from '../backends/targets/backendTargetRefV2.js';
import { TeamCredentialProviderModelSelectionV1Schema } from '../teams/credentials/providerModelCatalogV1.js';
import { DiscussionMessageRefV1Schema } from '../discussions/references.js';
import { DiscussionSelectionSourceV1Schema } from '../discussions/content.js';
import { DiscussionAnchorV1Schema, DiscussionReplyTargetV1Schema } from '../discussions/replyTargets.js';
import { DocEditProposalDispositionV1Schema } from '../discussions/docEditProposalDispositionV1.js';
import { SessionQuestionContextV1Schema } from '../sessions/permissions/questionV1.js';
import type { ActionExecutorContext } from './executor/types.js';
import { AccountNoticeDismissInputV1Schema, AccountNoticeDismissResultV1Schema } from '../activity/accountNoticeRecoveryV1.js';
import { AccountNoticeReminderSetInputV1Schema, AccountNoticeReminderSetResultV1Schema } from '../activity/accountNoticeDismissalV1.js';
import { AttentionRemindAtV1Schema } from '../activity/attentionReminderV1.js';
import { AutomationV3RunListResponseSchema } from '../automations/automationApiV3.js';
import { SIDE_CHAT_ACTION_IDS } from './sideChatActionIds.js';
import {
  SessionRecordHistoryRequestV1Schema, SessionRecordHistoryResponseV1Schema,
  SessionRecordHistoryRowV1Schema, SessionRecordRefV1Schema,
} from '../sessions/listing/recordHistory.js';
import { BrowserCaptureComposerContextV1Schema } from '../browser/context/composerAttachment.js';
export { mutateAccountNoticeArtifactV1 } from '../activity/accountNoticeDismissalV1.js';

/** One host-enforced Account admission for private notices and headless Inbox reads. */
export function readNoticeInboxAccountIdV1(context: ActionExecutorContext, intent: 'acknowledge' | 'read' = 'acknowledge'): string | null {
  const accountId = context.expectedAccountId ?? context.runtimeAccountId;
  if (!accountId || context.externalActionCredential || context.rpcSessionAuthorization
    || context.runtimeAccountId && context.runtimeAccountId !== accountId) return null;
  const binding = context.externalActionExecutionAuthorization?.binding;
  // The receiving host has already verified this proof. An own-Account signed
  // CLI root is not an API credential or authority over a foreign custodian.
  if (binding && (!('authentication' in binding) || binding.accountId !== accountId
    || binding.custodianAccountId !== accountId)) return null;
  // Trusted plugins may read exact private evidence in their host-admitted
  // Account. This does not grant Inbox acknowledgement or producer writes.
  if (intent === 'read' && context.surface === 'plugin' && context.authority === 'account_automation'
    && context.actionCaller?.kind === 'plugin') return accountId;
  const host = context.actionCaller === undefined || context.actionCaller.kind === 'host';
  if (host && (context.surface === 'ui' && context.authority === 'present_user'
    || context.surface === 'voice' && (context.authority === 'account_automation'
      || context.authority === 'present_user'))) return accountId;
  return (context.surface === 'cli' || context.surface === 'agent' || context.surface === 'mcp')
    && (context.authority === 'account_automation' || context.authority === 'present_user')
    && context.runtimeAccountId === accountId && (host || context.actionCaller?.kind === 'session') ? accountId : null;
}
export type AppShellActionId = typeof APP_SHELL_ACTION_IDS[number];
export function isAppShellActionId(value: string): value is AppShellActionId {
  return (APP_SHELL_ACTION_IDS as readonly string[]).includes(value);
}

const InboxTargetSchema = lazyZodSchema(() => z.strictObject({ serverId: z.string().check(z.minLength(1)), sessionId: z.string().check(z.minLength(1)) }));
const WorkReadItemSchema = z.strictObject({
  key: z.string(), kind: z.enum(['session', 'workflow_run', 'background_run', 'agent', 'project_command']),
  title: z.string(), agentId: z.nullable(z.string()), facts: z.array(z.string()), parentKey: z.nullable(z.string()), level: z.number(),
  status: z.strictObject({ bucket: z.enum(SESSION_WORK_STATUS_BUCKETS_V1),
    tone: z.enum(SESSION_WORK_STATUS_TONES_V1), word: z.string() }),
  progress: z.nullable(z.strictObject({ completed: z.number(), total: z.number() })),
  open: z.discriminatedUnion('kind', [
    z.strictObject({ kind: z.literal('session'), sessionId: z.string() }),
    z.strictObject({ kind: z.literal('workflow_run'), runId: z.string() }),
    z.strictObject({ kind: z.literal('action_operation'), serverId: z.string(), operationId: z.string() }),
    z.strictObject({ kind: z.literal('agent_activity'), entryId: z.string(), subagentId: z.nullable(z.string()), runId: z.nullable(z.string()) }),
  ]),
});
const ReadUnavailableSchema = z.strictObject({ status: z.literal('unavailable') });
const ReadLoadingSchema = z.strictObject({ status: z.literal('loading') });
const InboxReadItemSchema = z.discriminatedUnion('kind', [
  z.strictObject({ kind: z.literal('session'), key: z.string(), serverId: z.string(), sessionId: z.string(), title: z.string(),
    attentionState: z.string(), pendingPermissionCount: z.number(), pendingQuestionCount: z.number(), foldedUnderRunId: z.nullable(z.string()) }),
  z.strictObject({ kind: z.literal('workflow_run'), key: z.string(), runId: z.string() }),
  z.strictObject({ kind: z.literal('automation_run'), key: z.string(), runId: z.string() }),
  z.strictObject({ kind: z.literal('approval'), key: z.string(), artifactId: z.string() }),
  z.strictObject({ kind: z.literal('stalled'), key: z.string(), serverId: z.string(), sessionId: z.string() }),
  z.strictObject({ kind: z.literal('landing'), key: z.string(), serverId: z.string(), sessionId: z.string(), pullRequestNumber: z.number(), pullRequestUrl: z.string().check(z.url()),
    pullRequestState: z.optional(z.enum(['open', 'merged', 'closed', 'unknown'])), pullRequestObservedAt: z.optional(z.number().check(z.int(), z.nonnegative())) }),
  z.strictObject({ kind: z.literal('snoozed'), key: z.string(), serverId: z.string(), sessionId: z.string(), remindAt: z.number() }),
]);
const InboxReadGroupSchema = z.strictObject({ key: z.string(), root: z.discriminatedUnion('kind', [
  z.strictObject({ kind: z.literal('lead'), serverId: z.string().check(z.minLength(1)), sessionId: z.string() }),
  z.strictObject({ kind: z.literal('run'), runId: z.string() }),
  z.strictObject({ kind: z.literal('automation'), automationId: z.string(), serverId: z.string(), runId: z.string() }),
  z.strictObject({ kind: z.literal('other') }),
]), items: z.array(InboxReadItemSchema) });
// The mounted Inbox owns classification and navigation. This closed read projection
// carries its admitted rows without copying source content or becoming another builder.
export const InboxExpectedHealthOperationV1Schema = lazyZodSchema(() => z.strictObject({
  kind: z.enum(['stop', 'restart', 'deploy', 'reboot', 'backup']),
  operation: z.strictObject({ serverId: z.string().check(z.minLength(1)), machineId: z.string().check(z.minLength(1)),
    operationId: z.string().check(z.minLength(1)) }),
}));
export type InboxExpectedHealthOperationV1 = z.infer<typeof InboxExpectedHealthOperationV1Schema>;
const InboxCanonicalItemSchema = lazyZodSchema(() => z.strictObject({
  key: z.string(), producer: z.enum(['live', 'notice']),
  type: z.enum(['decision', 'approval', 'blocked', 'update', 'mention']),
  view: z.enum(['needs_you', 'updates', 'mentions']),
  title: z.string(), context: z.nullable(z.string()), createdAt: z.number(), read: z.boolean(), pageRoute: z.string(),
  remindAt: z.optional(AttentionRemindAtV1Schema),
  expectedDuring: z.optional(InboxExpectedHealthOperationV1Schema),
  source: z.strictObject({ kind: z.string(), id: z.string(), serverId: z.string(), displayName: z.optional(z.nullable(z.string())) }),
  focus: z.discriminatedUnion('kind', [
    z.strictObject({ kind: z.literal('session'), serverId: z.string(), id: z.string(), jumpSeq: z.optional(z.number()) }),
    z.strictObject({ kind: z.literal('approval'), serverId: z.string(), id: z.string() }),
    z.strictObject({ kind: z.literal('notice'), serverId: z.string(), id: z.string() }),
    z.strictObject({ kind: z.literal('managed_machine'), serverId: z.string(), id: z.string() }),
    z.strictObject({ kind: z.literal('workflow_run'), serverId: z.string(), id: z.string(), invocationId: z.optional(z.string()) }),
    z.strictObject({ kind: z.literal('execution_run'), serverId: z.string(), id: z.string(),
      sessionId: z.optional(z.string()), machineId: z.optional(z.string()) })
      .check(z.refine(value => (value.sessionId !== undefined) !== (value.machineId !== undefined))),
    z.strictObject({ kind: z.literal('automation_run'), serverId: z.string(), id: z.string(), automationId: z.string() }),
    z.strictObject({ kind: z.literal('discussion'), serverId: z.string(), id: z.string(), messageId: z.string() }),
  ]),
  question: z.optional(z.safeExtend(SessionQuestionContextV1Schema, { requestId: z.string(),
    currentHandler: z.discriminatedUnion('kind', [z.strictObject({ kind: z.literal('person') }),
      z.strictObject({ kind: z.literal('session'), address: InboxTargetSchema })]) })),
  discussion: z.optional(z.strictObject({ accountId: z.string(), messageRef: DiscussionMessageRefV1Schema,
    seq: z.number().check(z.int(), z.nonnegative()), anchor: z.nullable(DiscussionAnchorV1Schema),
    replyTarget: z.optional(DiscussionReplyTargetV1Schema), proposalDisposition: z.optional(DocEditProposalDispositionV1Schema) })),
}));

/** Both mounted and headless readers serialize the same admitted transient items. */
export function projectInboxReadItemV1(item: z.infer<typeof InboxCanonicalItemSchema>): z.infer<typeof InboxCanonicalItemSchema> {
  return InboxCanonicalItemSchema.parse({ key: item.key, producer: item.producer, type: item.type, view: item.view,
    title: item.title, context: item.context, createdAt: item.createdAt, read: item.read, focus: item.focus,
    pageRoute: item.pageRoute,
    ...(item.remindAt === undefined ? {} : { remindAt: item.remindAt }),
    ...(item.expectedDuring ? { expectedDuring: item.expectedDuring } : {}),
    source: { kind: item.source.kind, id: item.source.id, serverId: item.source.serverId,
      ...(item.source.displayName === undefined ? {} : { displayName: item.source.displayName }) },
    ...(item.question ? { question: item.question } : {}),
    ...(item.discussion ? { discussion: {
      accountId: item.discussion.accountId, messageRef: item.discussion.messageRef,
      seq: item.discussion.seq, anchor: item.discussion.anchor,
      ...(item.discussion.replyTarget === undefined ? {} : { replyTarget: item.discussion.replyTarget }),
      ...(item.discussion.proposalDisposition === undefined ? {} : { proposalDisposition: item.discussion.proposalDisposition }),
    } } : {}),
  });
}
export const NewSessionDraftModelIntentSchema = lazyZodSchema(() => z.discriminatedUnion('kind', [
  z.strictObject({ kind: z.literal('mode'), modelId: z.string().check(z.trim(), z.minLength(1)) }),
  z.strictObject({ kind: z.literal('selection'), ref: z.nullable(SessionModelRefSchema),
    connectedAccountBinding: z.optional(QualifiedConnectedAccountPurposeBindingV1Schema) }),
  z.strictObject({ kind: z.literal('team'), selection: z.nullable(TeamCredentialProviderModelSelectionV1Schema) }),
]));
export type NewSessionDraftModelIntent = z.infer<typeof NewSessionDraftModelIntentSchema>;
export const SessionAgentPickerSelectionSchema = lazyZodSchema(() => z.strictObject({
    modelId: z.string().check(z.minLength(1)),
    modelSelection: z.optional(z.nullable(SessionModelSelectionSchema)),
    connectedAccountBinding: z.optional(QualifiedConnectedAccountPurposeBindingV1Schema),
    modelLabel: z.optional(z.nullable(z.string())),
    sessionModeId: z.nullable(z.string()),
    configOverrides: z.record(z.string(), z.string()),
}));
export const NewSessionDraftAgentIntentSchema = lazyZodSchema(() => z.discriminatedUnion('kind', [
  z.strictObject({ kind: z.literal('target'), backendTarget: PersistedBackendTargetRefV2Schema }),
  z.strictObject({ kind: z.literal('picker'), backendTarget: PersistedBackendTargetRefV2Schema,
    selection: SessionAgentPickerSelectionSchema }),
  z.strictObject({ kind: z.literal('mode'), sessionModeId: z.nullable(z.string()) }),
  z.strictObject({ kind: z.literal('config'), configId: z.string().check(z.trim(), z.minLength(1)), value: z.string() }),
]));
export type NewSessionDraftAgentIntent = z.infer<typeof NewSessionDraftAgentIntentSchema>;

const SideChatHomeIdSchema = lazyZodSchema(() => z.string().check(z.trim(), z.minLength(1)));
const SideChatTargetSchema = lazyZodSchema(() => z.strictObject({
  serverId: SideChatHomeIdSchema,
  sessionId: z.string().check(z.trim(), z.minLength(1)),
}));
const SideChatTargetInputSchema = lazyZodSchema(() => z.strictObject({ target: SideChatTargetSchema }));
const sideChatDraftPrompt = () => z.optional(z.string().check(z.refine(text => text.trim().length > 0)));
const SideChatRecordTargetSchema = lazyZodSchema(() => z.strictObject({
  serverId: SideChatHomeIdSchema,
  record: SessionRecordRefV1Schema,
}));
const SideChatOpenInputSchema = lazyZodSchema(() => z.union([
  z.strictObject({ target: SideChatTargetSchema, record: z.optional(SessionRecordRefV1Schema) }),
  z.strictObject({
    fresh: z.literal(true),
    prompt: sideChatDraftPrompt(),
  }),
  z.strictObject({
    fresh: z.literal(true),
    serverId: SideChatTargetSchema.shape.serverId,
    record: SessionRecordRefV1Schema,
    prompt: sideChatDraftPrompt(),
  }),
  z.strictObject({ fresh: z.literal(true), browserContext: BrowserCaptureComposerContextV1Schema }),
]));
export const SideChatPlacementSchema = lazyZodSchema(() => z.enum(['docked', 'floating']));
export type SideChatPlacement = z.infer<typeof SideChatPlacementSchema>;
const SideChatSwitchInputSchema = lazyZodSchema(() => {
  const target = z.union([SideChatTargetSchema, z.strictObject({
    serverId: SideChatTargetSchema.shape.serverId,
    draft: z.literal(true),
  })]);
  return z.union([
    z.strictObject({ target }),
    z.strictObject({ target, minimize: z.literal(true) }),
    z.strictObject({ target, placement: SideChatPlacementSchema }),
  ]);
});
const SideChatListInputSchema = lazyZodSchema(() => z.union([
  z.strictObject({}),
  z.strictObject({ ...SideChatRecordTargetSchema.shape, cursor: SessionRecordHistoryRequestV1Schema.shape.cursor }),
]));
export const SideChatListResultSchema = lazyZodSchema(() => z.union([
  ReadUnavailableSchema,
  z.strictObject({
    status: z.literal('ready'),
    chats: z.array(z.strictObject({ target: SideChatTargetSchema, collapsed: z.boolean(), bodyVisible: z.optional(z.boolean()), focused: z.boolean() })),
  }),
  z.strictObject({
    status: z.literal('ready'),
    sessions: z.array(z.strictObject({ ...SessionRecordHistoryRowV1Schema.shape, serverId: SideChatHomeIdSchema })),
    nextCursor: SessionRecordHistoryResponseV1Schema.shape.nextCursor,
  }),
]));
const SideChatMutationResultSchema = lazyZodSchema(() => z.strictObject({ status: z.enum(['applied', 'unavailable']) }));
const SideChatOpenResultSchema = lazyZodSchema(() => z.discriminatedUnion('status', [
  z.strictObject({ status: z.literal('applied') }),
  z.strictObject({ status: z.literal('unavailable'), reason: z.optional(z.string()) }),
]));

export const AppShellActionInputSchemas = lazyActionSpecRecord(() => ({
  [SIDE_CHAT_ACTION_IDS.open]: SideChatOpenInputSchema,
  [SIDE_CHAT_ACTION_IDS.close]: SideChatTargetInputSchema,
  [SIDE_CHAT_ACTION_IDS.focus]: SideChatTargetInputSchema,
  [SIDE_CHAT_ACTION_IDS.switch]: SideChatSwitchInputSchema,
  [SIDE_CHAT_ACTION_IDS.list]: SideChatListInputSchema,
  'session.work.get': z.strictObject({ sessionId: z.string().check(z.minLength(1)) }),
  'inbox.get': z.union([z.strictObject({}), z.strictObject({
    projection: z.literal('automation_attention'), cursor: z.optional(z.string().check(z.minLength(1))),
  })]),
  'inbox.mark_all_read': z.strictObject({ targets: z.array(InboxTargetSchema) }),
  'inbox.notice.dismiss': AccountNoticeDismissInputV1Schema,
  [INBOX_NOTICE_REMINDER_SET_ACTION_ID_V1]: AccountNoticeReminderSetInputV1Schema,
  'session.draft.open': z.strictObject({ draftId: SessionDraftAddressV1Schema._zod.def.options[0].shape.draftId }),
  'session.draft.delete': z.strictObject({ draftId: SessionDraftAddressV1Schema._zod.def.options[0].shape.draftId }),
  'session.draft.directory.set': z.strictObject({ ref: asProtocolZod(ComposerRefV1Schema).check(zMini.refine(ref => ref.kind === 'newSession')),
    directory: SessionDirectoryIntentV1Schema }),
  'session.draft.model.set': z.strictObject({ ref: asProtocolZod(ComposerRefV1Schema).check(zMini.refine(ref => ref.kind === 'newSession' || ref.kind === 'session')),
    model: NewSessionDraftModelIntentSchema }),
  'session.draft.agent.set': z.strictObject({ ref: asProtocolZod(ComposerRefV1Schema).check(zMini.refine(ref => ref.kind === 'newSession' || ref.kind === 'session')),
    agent: NewSessionDraftAgentIntentSchema }),
  'session.draft.append': z.union([
    z.strictObject({ sessionId: z.string().check(z.trim(), z.minLength(1)),
      text: z.string().check(z.refine(text => text.trim().length > 0)), sourceSessionId: z.optional(z.string().check(z.trim(), z.minLength(1))),
      discussionSource: z.optional(z.omit(DiscussionSelectionSourceV1Schema, { draftCorrelationId: true })) }),
    z.strictObject({ sessionId: z.string().check(z.trim(), z.minLength(1)), browserContext: BrowserCaptureComposerContextV1Schema }),
  ]),
} as const));
export const AppShellActionOutputSchemas = lazyActionSpecRecord(() => ({
  [SIDE_CHAT_ACTION_IDS.open]: SideChatOpenResultSchema,
  [SIDE_CHAT_ACTION_IDS.close]: SideChatMutationResultSchema,
  [SIDE_CHAT_ACTION_IDS.focus]: SideChatMutationResultSchema,
  [SIDE_CHAT_ACTION_IDS.switch]: SideChatOpenResultSchema,
  [SIDE_CHAT_ACTION_IDS.list]: SideChatListResultSchema,
  'session.work.get': z.discriminatedUnion('status', [ReadUnavailableSchema, ReadLoadingSchema, z.strictObject({
    status: z.literal('ready'), sessionId: z.string(),
    summary: z.strictObject({ outstanding: z.number(), needsYou: z.number(), stalled: z.number(), sessions: z.number(), runs: z.number() }),
    items: z.array(WorkReadItemSchema),
    managedRuns: z.strictObject({ phase: z.enum(['idle', 'loading', 'loaded', 'failed']), refreshFailed: z.boolean() }),
  })]),
  'inbox.get': z.discriminatedUnion('status', [ReadUnavailableSchema, ReadLoadingSchema, z.strictObject({
    status: z.enum(['ready', 'partial']), groups: z.array(InboxReadGroupSchema),
    items: z.array(InboxCanonicalItemSchema),
    coverage: z.strictObject({ discussions: z.enum(['complete', 'partial', 'unavailable']),
      sources: z.optional(z.array(z.strictObject({ source: z.enum(['notices', 'live_items', 'action_operations', 'friend_requests']),
        status: z.enum(['complete', 'partial', 'unavailable']), reason: z.optional(z.enum(['requires_app_projection', 'device_local', 'content_unavailable'])) }))) }),
    approvalIds: z.array(z.string()), usageNoticeIds: z.array(z.string()), accountNoticeIds: z.optional(z.array(z.string())), friendRequestIds: z.array(z.string()),
    automationRunIds: z.array(z.string()),
    readySessions: z.array(InboxTargetSchema),
    actionOperations: z.array(z.strictObject({ serverId: z.string(), operationId: z.string(), reason: z.string() })),
    isLoading: z.boolean(), refreshFailed: z.boolean(),
  }), z.strictObject({ status: z.literal('automation_attention'), ...AutomationV3RunListResponseSchema.shape })]),
  'inbox.mark_all_read': z.strictObject({ results: z.array(lazyZodSchema(() => z.extend(InboxTargetSchema, {
    status: z.enum(['succeeded', 'failed', 'skipped', 'cancelled']),
  }))) }),
  'session.draft.delete': z.strictObject({ status: z.enum(['deleted', 'missing', 'launch_custody', 'unavailable']) }),
  'inbox.notice.dismiss': AccountNoticeDismissResultV1Schema,
  [INBOX_NOTICE_REMINDER_SET_ACTION_ID_V1]: AccountNoticeReminderSetResultV1Schema,
  'session.draft.open': z.discriminatedUnion('status', [
    z.strictObject({ status: z.literal('opened'), draftId: SessionDraftAddressV1Schema._zod.def.options[0].shape.draftId }),
    z.strictObject({ status: z.enum(['missing', 'unavailable']) }),
  ]),
  'session.draft.directory.set': z.strictObject({ status: z.enum(['applied', 'unavailable']) }),
  'session.draft.model.set': z.strictObject({ status: z.enum(['applied', 'unavailable']) }),
  'session.draft.agent.set': z.strictObject({ status: z.enum(['applied', 'unavailable']) }),
  'session.draft.append': z.discriminatedUnion('status', [ReadUnavailableSchema, z.strictObject({
    status: z.literal('appended'), sessionId: z.string().check(z.minLength(1)), createdAtMs: z.number().check(z.int(), z.nonnegative()),
  })]),
} as const));

function sideChatActionSpec<Operation extends keyof typeof SIDE_CHAT_ACTION_IDS>(operation: Operation) {
  const copy = {
    open: ['Open a Side Chat', 'Open an existing Session or start a fresh Side Chat with an optional record pin.'],
    close: ['Close a Side Chat window', 'Close the selected Side Chat window and leave its Session available.'],
    focus: ['Bring an open Side Chat to the front', 'Bring the selected Side Chat window into focus.'],
    switch: ['Switch to an open Side Chat', 'Restore, minimize, dock or float the selected Side Chat window.'],
    list: ['List open Side Chats', 'See open Side Chat windows in order of recent focus without reading their conversations.'],
  } as const;
  const id = SIDE_CHAT_ACTION_IDS[operation];
  return {
    id, title: copy[operation][0],
    description: operation === 'list'
      ? 'List open Side Chat windows in focus order or page through a qualified record’s Side Chat history without reading transcripts.'
      : operation === 'open'
        ? 'Open an exact Session or a fresh draft in this signed-in app. A fresh draft may carry an exact Home and record pin.'
        : operation === 'switch'
          ? 'Restore, minimize, dock or float a Session or the current draft in the addressed Home.'
          : 'Change one Side Chat window for an exact Home and Session. This affects the app presentation only.',
    safety: 'safe', sideEffectClass: operation === 'list' ? 'read' : 'external',
    requiredAuthority: 'account_automation', executionPlacement: 'client',
    approval: { result: 'required' },
    placements: [], bindings: { mcpToolName: `side_chat_${operation}` },
    surfaces: { ui: true, voice: false, agent: true, mcp: true, cli: true, rpc: false },
    cli: { acceptsServerId: true, commands: [{ path: ['side-chat', operation], visibility: 'canonical' }] },
    toolExposure: { agent: 'discoverable_only', mcp: 'discoverable_only' },
    inputSchema: AppShellActionInputSchemas[id], outputSchema: AppShellActionOutputSchemas[id],
    inputHints: { description: copy[operation][1], fields: operation === 'list' ? [] : [
      { path: 'target.serverId', title: 'Home', widget: 'text', required: operation !== 'open' },
      { path: 'target.sessionId', title: 'Session', widget: 'text', required: operation !== 'open' && operation !== 'switch' },
    ] },
  } as const satisfies PreNormalizedActionSpec;
}

function createAppShellActionSpecs() {
  return [
  { ...sideChatActionSpec('open'), id: 'ui.side_chat.open' as const, inputSchema: AppShellActionInputSchemas['ui.side_chat.open'], outputSchema: AppShellActionOutputSchemas['ui.side_chat.open'] },
  { ...sideChatActionSpec('close'), id: 'ui.side_chat.close' as const, inputSchema: AppShellActionInputSchemas['ui.side_chat.close'], outputSchema: AppShellActionOutputSchemas['ui.side_chat.close'] },
  { ...sideChatActionSpec('focus'), id: 'ui.side_chat.focus' as const, inputSchema: AppShellActionInputSchemas['ui.side_chat.focus'], outputSchema: AppShellActionOutputSchemas['ui.side_chat.focus'] },
  { ...sideChatActionSpec('switch'), id: 'ui.side_chat.switch' as const, inputSchema: AppShellActionInputSchemas['ui.side_chat.switch'], outputSchema: AppShellActionOutputSchemas['ui.side_chat.switch'] },
  { ...sideChatActionSpec('list'), id: 'ui.side_chat.list' as const, inputSchema: AppShellActionInputSchemas['ui.side_chat.list'], outputSchema: AppShellActionOutputSchemas['ui.side_chat.list'] },
  {
    id: INBOX_NOTICE_REMINDER_SET_ACTION_ID_V1, approval: { result: 'required' }, approvalPolicy: { agentDefault: 'authority', directSurfaces: ['mcp'] },
    title: 'Set an Inbox reminder',
    description: 'Set or clear the reminder on a private Inbox notice in the invoking Account.',
    safety: 'safe', sideEffectClass: 'write', changesAccount: true, requiredAuthority: 'account_automation', executionPlacement: 'account',
    placements: [], bindings: { mcpToolName: 'inbox_notice_reminder_set', voiceClientToolName: 'inbox_notice_reminder_set' },
    surfaces: { ui: true, voice: true, agent: true, mcp: true, cli: true, rpc: false },
    cli: { acceptsServerId: true, commands: [{ path: ['inbox', 'notice', 'reminder', 'set'], visibility: 'canonical' }] },
    toolExposure: { agent: 'discoverable_only', mcp: 'discoverable_only' },
    inputSchema: AccountNoticeReminderSetInputV1Schema, outputSchema: AccountNoticeReminderSetResultV1Schema,
    inputHints: { description: 'Set or clear a reminder on an Inbox notice in your Account.', fields: [{ path: 'artifactId', title: 'Notice id', widget: 'text', required: true },
      { path: 'remindAt', title: 'Reminder time (epoch milliseconds) or null', widget: 'json', required: true },
      { path: 'expectedRevision', title: 'Displayed notice revision', widget: 'json' }] },
  },
  {
    id: 'inbox.notice.dismiss', approval: { result: 'required' }, title: 'Dismiss an Inbox notice',
    description: 'Dismiss one current private notice on the invoking Home and own Account. Keeps its evidence and never recovers a deployment.',
    safety: 'safe', sideEffectClass: 'write', changesAccount: true, requiredAuthority: 'account_automation', executionPlacement: 'account',
    placements: [], bindings: { mcpToolName: 'inbox_notice_dismiss' },
    surfaces: { ui: true, voice: false, agent: true, mcp: true, cli: true, rpc: false },
    cli: { acceptsServerId: true, commands: [{ path: ['inbox', 'notice', 'dismiss'], visibility: 'canonical' }] },
    toolExposure: { agent: 'discoverable_only', mcp: 'discoverable_only' },
    inputSchema: AppShellActionInputSchemas['inbox.notice.dismiss'], outputSchema: AppShellActionOutputSchemas['inbox.notice.dismiss'],
    inputHints: { description: 'Dismiss a notice from your Inbox while keeping its supporting information.', fields: [{ path: 'artifactId', title: 'Notice id', widget: 'text', required: true },
      { path: 'expectedRevision', title: 'Displayed notice revision', widget: 'json' }] },
  },
  {
    id: 'session.draft.open', approval: {result: 'required'}, title: 'Open a saved New Session draft',
    description: 'Open the exact saved New Session draft on its captured Home and Account. Preserves its content and never starts a Session.',
    safety: 'safe', sideEffectClass: 'external', requiredAuthority: 'account_automation', executionPlacement: 'client',
    placements: [], bindings: { mcpToolName: 'session_draft_open' },
    surfaces: { ui: true, voice: false, agent: true, mcp: true, cli: true, rpc: false },
    cli: { acceptsServerId: true, commands: [{ path: ['session', 'draft', 'open'], visibility: 'canonical' }] },
    toolExposure: { agent: 'discoverable_only', mcp: 'discoverable_only' },
    inputSchema: AppShellActionInputSchemas['session.draft.open'], outputSchema: AppShellActionOutputSchemas['session.draft.open'],
    inputHints: { description: 'Open the selected saved New Session draft for editing.', fields: [{ path: 'draftId', title: 'Draft id', widget: 'text', required: true }] },
  },
  {
    id: 'session.draft.append', approval: {result: 'required'}, title: 'Append to a Session draft',
    clientPresenter: 'session',
    description: 'Append to the exact Session repository draft on the invoking Home. Preserves existing draft text and never submits a message.',
    safety: 'safe', sideEffectClass: 'write', requiredAuthority: 'account_automation', executionPlacement: 'client',
    placements: [], bindings: { mcpToolName: 'session_draft_append' },
    surfaces: { ui: true, voice: false, agent: true, mcp: true, cli: true, rpc: false },
    cli: { acceptsServerId: true, commands: [{ path: ['session', 'draft', 'append'], visibility: 'canonical' }] },
    toolExposure: { agent: 'discoverable_only', mcp: 'discoverable_only' },
    inputSchema: AppShellActionInputSchemas['session.draft.append'], outputSchema: AppShellActionOutputSchemas['session.draft.append'],
    inputHints: { description: 'Add content to the selected Session draft.', fields: [{ path: 'sessionId', title: 'Destination Session', widget: 'text', required: true },
      { path: 'text', title: 'Draft text', widget: 'text', required: true },
      { path: 'sourceSessionId', title: 'Source Session', widget: 'text' }] },
  },
  {
    id: 'session.work.get', approval: {result: 'required'}, title: 'Read Session Work',
    clientPresenter: 'session',
    description: 'Read the answering client’s mounted canonical Work projection for one exact Session. Unavailable without its mounted owner; never loads a second projection.',
    safety: 'safe', sideEffectClass: 'read', requiredAuthority: 'account_automation', executionPlacement: 'client',
    placements: [], bindings: { mcpToolName: 'session_work_get', voiceClientToolName: 'session_work_get' },
    surfaces: { ui: true, voice: true, agent: true, mcp: true, cli: true, rpc: false },
    cli: { acceptsServerId: true, commands: [{ path: ['session', 'work', 'get'], visibility: 'canonical' }] },
    toolExposure: { agent: 'discoverable_only', mcp: 'discoverable_only' },
    inputSchema: AppShellActionInputSchemas['session.work.get'], outputSchema: AppShellActionOutputSchemas['session.work.get'],
    inputHints: { description: 'See work associated with this Session.', fields: [{ path: 'sessionId', title: 'Session id', prompt: 'Which session?', widget: 'text', required: true }] },
  },
  {
    id: 'inbox.get', approval: {result: 'required'}, title: 'Read Inbox',
    description: 'Read the canonical Inbox for the invoking Home and own Account. Without a mounted app, the default snapshot reads owned notices and reports unavailable sources as partial. Set projection to automation_attention to page through Automation occurrences needing attention, even without a mounted Inbox or a linked Workflow Run. Never opens Inbox.',
    safety: 'safe', sideEffectClass: 'read', requiredAuthority: 'account_automation', executionPlacement: 'client',
    placements: [], bindings: { mcpToolName: 'inbox_get', voiceClientToolName: 'inbox_get' },
    prompting: { voiceHotPath: true },
    surfaces: { ui: true, voice: true, agent: true, mcp: true, cli: true, rpc: false },
    cli: { acceptsServerId: true, commands: [{ path: ['inbox', 'get'], visibility: 'canonical' }] },
    toolExposure: { agent: 'discoverable_only', mcp: 'discoverable_only' },
    inputSchema: AppShellActionInputSchemas['inbox.get'], outputSchema: AppShellActionOutputSchemas['inbox.get'],
    inputHints: { description: 'Read your Inbox and see which notices, approvals or Automation occurrences need attention.', fields: [
      { path: 'projection', title: 'Source projection (automation_attention)', widget: 'text' },
      { path: 'cursor', title: 'Next Automation attention page cursor', widget: 'text' },
    ] },
  },
  {
    id: 'inbox.mark_all_read', approval: {result: 'required'}, title: 'Mark Inbox as read',
    description: 'Mark an exact Home-scoped Inbox snapshot read. Does not resolve approvals, mentions or human attention.',
    safety: 'safe', sideEffectClass: 'write', requiredAuthority: 'account_automation', executionPlacement: 'client',
    placements: [], bindings: { mcpToolName: 'inbox_mark_all_read', voiceClientToolName: 'inbox_mark_all_read' },
    surfaces: { ui: true, voice: true, agent: true, mcp: true, cli: true, rpc: false },
    cli: { acceptsServerId: true, commands: [{ path: ['inbox', 'mark-all-read'], visibility: 'canonical' }] },
    toolExposure: { agent: 'discoverable_only', mcp: 'discoverable_only' },
    inputSchema: AppShellActionInputSchemas['inbox.mark_all_read'], outputSchema: AppShellActionOutputSchemas['inbox.mark_all_read'],
    inputHints: { description: 'Mark the current Inbox items read. Approvals and mentions still need their own response.', fields: [{ path: 'targets', title: 'Inbox snapshot', widget: 'json', required: true }] },
  },
  {
    id: 'session.draft.delete', approval: {result: 'required'}, approvalPolicy: { uiConfirmation: 'policy' }, title: 'Delete draft',
    confirmVerb: { key: 'common.delete', fallback: 'Delete' }, irreversible: true,
    description: 'Delete an exact New Session draft on the answering client through draft tombstone and attachment cleanup. Refuses launches already in custody.',
    safety: 'danger', sideEffectClass: 'danger', requiredAuthority: 'account_automation', executionPlacement: 'client',
    placements: [], bindings: { mcpToolName: 'session_draft_delete' },
    surfaces: { ui: true, voice: false, agent: true, mcp: true, cli: true, rpc: false },
    cli: { acceptsServerId: true, commands: [{ path: ['session', 'draft', 'delete'], visibility: 'canonical' }] },
    toolExposure: { agent: 'discoverable_only', mcp: 'discoverable_only' },
    inputSchema: AppShellActionInputSchemas['session.draft.delete'], outputSchema: AppShellActionOutputSchemas['session.draft.delete'],
    approvalPresentation: { technicalInputPaths: ['draftId'] },
    inputHints: { description: 'Delete the selected draft.', fields: [{ path: 'draftId', title: 'Draft id', widget: 'text', required: true }] },
  },
  {
    id: 'session.draft.model.set', approval: {result: 'required'}, title: 'Set draft model',
    description: 'Select a model on one exact mounted editable New Session draft or armed Session continuation through its existing picker owner. Does not send input or change the running Agent.',
    safety: 'safe', sideEffectClass: 'write', requiredAuthority: 'account_automation', executionPlacement: 'client',
    placements: [], bindings: { mcpToolName: 'session_draft_model_set' },
    surfaces: { ui: true, voice: false, agent: true, mcp: true, cli: true, rpc: false },
    cli: { acceptsServerId: true, commands: [{ path: ['session', 'draft', 'model', 'set'], visibility: 'canonical' }] },
    toolExposure: { agent: 'discoverable_only', mcp: 'discoverable_only' },
    inputSchema: AppShellActionInputSchemas['session.draft.model.set'], outputSchema: AppShellActionOutputSchemas['session.draft.model.set'],
    inputHints: { description: 'Change the model selected in the New Session draft.', fields: [{ path: 'ref', title: 'Exact mounted composer', widget: 'json', required: true },
      { path: 'model', title: 'Model selection', widget: 'json', required: true }] },
  },
  {
    id: 'session.draft.agent.set', approval: {result: 'required'}, title: 'Set draft Agent',
    description: 'Select an Agent, model, mode and config on one exact mounted editable New Session draft or arm a Session continuation through its existing Agent picker owner. Does not send input or change the running Agent.',
    safety: 'safe', sideEffectClass: 'write', requiredAuthority: 'account_automation', executionPlacement: 'client',
    placements: [], bindings: { mcpToolName: 'session_draft_agent_set' },
    surfaces: { ui: true, voice: false, agent: true, mcp: true, cli: true, rpc: false },
    cli: { acceptsServerId: true, commands: [{ path: ['session', 'draft', 'agent', 'set'], visibility: 'canonical' }] },
    toolExposure: { agent: 'discoverable_only', mcp: 'discoverable_only' },
    inputSchema: AppShellActionInputSchemas['session.draft.agent.set'], outputSchema: AppShellActionOutputSchemas['session.draft.agent.set'],
    inputHints: { description: 'Change the Agent selected in the New Session draft.', fields: [{ path: 'ref', title: 'Exact mounted composer', widget: 'json', required: true },
      { path: 'agent', title: 'Agent selection', widget: 'json', required: true }] },
  },
  {
    id: 'session.draft.directory.set', approval: {result: 'required'}, title: 'Set New Session draft directory',
    description: 'Set folder or no-folder intent on one exact mounted editable New Session composer. Does not launch a Session or create a directory.',
    safety: 'safe', sideEffectClass: 'write', requiredAuthority: 'account_automation', executionPlacement: 'client',
    placements: [], bindings: { mcpToolName: 'session_draft_directory_set' },
    surfaces: { ui: true, voice: false, agent: true, mcp: true, cli: true, rpc: false },
    cli: { acceptsServerId: true, commands: [{ path: ['session', 'draft', 'directory', 'set'], visibility: 'canonical' }] },
    toolExposure: { agent: 'discoverable_only', mcp: 'discoverable_only' },
    inputSchema: AppShellActionInputSchemas['session.draft.directory.set'], outputSchema: AppShellActionOutputSchemas['session.draft.directory.set'],
    inputHints: { description: 'Change the working directory for the New Session draft.', fields: [{ path: 'ref', title: 'Exact New Session composer', widget: 'json', required: true },
      { path: 'directory', title: 'Directory intent', widget: 'json', required: true }] },
  },
] as const satisfies readonly PreNormalizedActionSpec[];
}

export const APP_SHELL_ACTION_SPECS: ReturnType<typeof createAppShellActionSpecs> = lazyActionSpecArray(createAppShellActionSpecs);
