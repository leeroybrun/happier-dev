import { createHash, randomUUID } from 'node:crypto';

import type {
  JsonValue,
} from '@happier-dev/plugin-sdk';
import type { NativePermissionChoicesV1 } from '@happier-dev/plugin-sdk/sessions';
import {
  AgentRuntimeJsonValueSchema,
  type AgentSessionRuntimeContext,
} from '@happier-dev/plugin-sdk/agents/runtime';
import {
  createMcpCatalogPermissionChoiceV1,
  InteractionTransientAuthorRequestV1Schema,
  type InteractionOptions,
  type InteractionTransientAuthorQuestionV1,
  type InteractionTransientApprovalResultV1,
  type InteractionTransientQuestionAnswerV1,
  type InteractionTransientQuestionsAuthorRequestV1,
} from '@happier-dev/plugin-sdk/interactions';

import type { DisposableCodexAppServerClient } from './client.js';
import { projectCodexAppServerToolEventsFromNotification } from './projection/toolEvents.js';
import {
  buildCodexAsyncUserInputReply,
  buildCodexRequestUserInputAnswers,
  buildCodexApprovalQuestionChoices,
  looksLikeCodexApprovalRequestUserInput,
  readCodexAsyncUserInputItem,
  resolveCodexApprovalQuestionChoice,
  type CodexApprovalOutcome,
} from '../core/requestUserInputQuestions.js';
import { buildCodexPermissionChoices, readCodexFileChangeExtent, resolveCodexNativeCommandDecision } from '../core/permissionChoices.js';

type InteractionUi = Pick<AgentSessionRuntimeContext['services']['interactions'], 'requestApproval' | 'askQuestions'>;
type SessionMcp = Pick<
  NonNullable<AgentSessionRuntimeContext['services']['sessions']['current']>['mcp'],
  'elicit'
>;
type AsyncQuestionMessageSender = (request: Readonly<{
  idempotencyKey: string;
  text: string;
  toolCallId: string;
}>) => Promise<void>;
type RecordLike = Readonly<Record<string, unknown>>;

function readRecord(value: unknown): RecordLike | null {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? value as RecordLike
    : null;
}

function readString(value: unknown): string | null {
  return typeof value === 'string' && value.trim().length > 0 ? value.trim() : null;
}

function toJsonValue(value: unknown): JsonValue {
  const parsed = AgentRuntimeJsonValueSchema.safeParse(value);
  return parsed.success ? parsed.data : {};
}

function mapApprovalDecision(
  result: InteractionTransientApprovalResultV1,
  options?: Readonly<{
    allowAccept?: boolean;
    allowSessionPersistence?: boolean;
  }>,
): 'accept' | 'decline' | 'cancel' {
  switch (approvalOutcome(result)) {
    case 'approve_once': return options?.allowAccept === false ? 'decline' : 'accept';
    // The host owns the Session answer. Codex would repeat its own without asking, also in Read only and Plan.
    case 'approve_for_session': return options?.allowSessionPersistence ? 'accept' : 'decline';
    case 'deny': return 'decline';
    case 'cancel': return 'cancel';
  }
}

async function requestApproval(
  ui: InteractionUi | undefined,
  input: Readonly<{
    title: string;
    description?: string;
    toolName: string;
    toolCallId?: string | null;
    params: unknown;
    allowSessionPersistence?: boolean;
    nativeChoices?: NativePermissionChoicesV1;
  }>,
  signal?: AbortSignal,
): Promise<InteractionTransientApprovalResultV1> {
  if (!ui) {
    return {
      requestId: randomUUID(),
      kind: 'approval',
      status: 'unavailable',
    };
  }
  try {
    const nativeChoices = input.nativeChoices ?? buildCodexPermissionChoices(randomUUID());
    return await ui.requestApproval({
      kind: 'approval',
      title: input.title,
      nativeChoices,
      ...(input.description ? { description: input.description } : {}),
      subject: {
        kind: 'tool',
        ...(input.toolCallId ? { toolCallId: input.toolCallId } : {}),
        name: input.toolName,
        input: toJsonValue(input.params),
      },
      ...(input.allowSessionPersistence === undefined
        ? {}
        : { allowSessionPersistence: input.allowSessionPersistence }),
    }, { signal, buildNativeChoices: ({ mcpTool }) => {
      const grant = nativeChoices.choices.find(choice => choice.decision === 'approved_for_session');
      const catalogChoice = grant ? createMcpCatalogPermissionChoiceV1({ mcpTool, grant, existingChoices: nativeChoices.choices }) : undefined;
      return catalogChoice ? { ...nativeChoices, choices: [...nativeChoices.choices, catalogChoice] } : nativeChoices;
    } });
  } catch {
    return {
      requestId: randomUUID(),
      kind: 'approval',
      status: 'unavailable',
    };
  }
}

type CodexQuestion = Readonly<{
  id: string;
  prompt: string;
  options: readonly Readonly<{ value: string; label: string; description?: string }>[];
  allowCustom: boolean;
  required: boolean;
  multiple: boolean;
}>;

function readChoiceOptions(value: unknown): CodexQuestion['options'] {
  if (!Array.isArray(value)) return [];
  const options: Array<{
    value: string;
    label: string;
    description?: string;
  }> = [];
  for (const raw of value) {
    if (typeof raw === 'string') {
      if (raw.trim()) options.push({ value: raw, label: raw });
      continue;
    }
    const record = readRecord(raw);
    const value = readString(record?.const) ?? readString(record?.label);
    if (!value) continue;
    const label = readString(record?.title) ?? readString(record?.label) ?? value;
    const description = readString(record?.description);
    options.push({
      value,
      label,
      ...(description ? { description } : {}),
    });
  }
  return options;
}

function toPluginQuestion(question: CodexQuestion): InteractionTransientAuthorQuestionV1 {
  if (question.options.length === 0) {
    return {
      id: question.id,
      prompt: question.prompt,
      type: 'text',
      required: question.required,
    };
  }
  const choices = question.options.map((option) => ({
    id: option.value,
    label: option.label,
    ...(option.description ? { description: option.description } : {}),
  })) as [
    { id: string; label: string; description?: string },
    ...Array<{ id: string; label: string; description?: string }>,
  ];
  return {
    id: question.id,
    prompt: question.prompt,
    type: question.multiple ? 'multipleChoice' : 'singleChoice',
    required: question.required,
    choices,
    ...(question.allowCustom ? { allowCustom: true } : {}),
  };
}

function readAnswerValues(answer: InteractionTransientQuestionAnswerV1 | undefined): string[] {
  if (!answer) return [];
  if (answer.kind === 'text') return [answer.value];
  if (answer.kind === 'singleChoice') {
    return [answer.answer.kind === 'choice' ? answer.answer.choiceId : answer.answer.value];
  }
  return answer.answers.map((entry) => (
    entry.kind === 'choice' ? entry.choiceId : entry.value
  ));
}

function normalizeToolQuestions(value: unknown): CodexQuestion[] {
  if (!Array.isArray(value)) return [];
  const output: CodexQuestion[] = [];
  for (const raw of value) {
    const record = readRecord(raw);
    const id = readString(record?.id);
    const prompt = readString(record?.question) ?? readString(record?.header);
    if (!id || !prompt) continue;
    output.push({
      id,
      prompt,
      options: readChoiceOptions(record?.options),
      allowCustom: record?.isOther === true,
      required: true,
      multiple: false,
    });
  }
  return output;
}

function normalizeAsyncQuestions(
  item: NonNullable<ReturnType<typeof readCodexAsyncUserInputItem>>,
): CodexQuestion[] {
  return item.questions.map((question) => ({
    id: `async-question-${question.index}`,
    prompt: question.title,
    options: question.options.map((option) => ({ value: option, label: option })),
    allowCustom: question.options.length > 0,
    required: true,
    multiple: false,
  }));
}

function buildQuestionsRequest(
  questions: readonly CodexQuestion[],
): InteractionTransientQuestionsAuthorRequestV1 | null {
  if (questions.length === 0) return null;
  const pluginQuestions = questions.map(toPluginQuestion) as [
    InteractionTransientAuthorQuestionV1,
    ...InteractionTransientAuthorQuestionV1[],
  ];
  const parsed = InteractionTransientAuthorRequestV1Schema.safeParse({
    kind: 'questions',
    questions: pluginQuestions,
  });
  return parsed.success && parsed.data.kind === 'questions' ? parsed.data : null;
}

async function askQuestionsRequest(
  ui: InteractionUi,
  request: InteractionTransientQuestionsAuthorRequestV1,
  signal?: AbortSignal,
  lifetime?: InteractionOptions['lifetime'],
): Promise<Readonly<Record<string, InteractionTransientQuestionAnswerV1>> | null> {
  const result = await ui.askQuestions(request, { signal, ...(lifetime ? { lifetime } : {}) });
  return result.status === 'answered' ? result.answers : null;
}

async function askQuestions(
  ui: InteractionUi | undefined,
  questions: readonly CodexQuestion[],
  signal?: AbortSignal,
): Promise<Readonly<Record<string, InteractionTransientQuestionAnswerV1>> | null> {
  if (!ui) return null;
  const request = buildQuestionsRequest(questions);
  if (!request) return null;
  try {
    return await askQuestionsRequest(ui, request, signal);
  } catch {
    return null;
  }
}

function approvalOutcome(result: InteractionTransientApprovalResultV1): CodexApprovalOutcome {
  if (result.status === 'approved') {
    return result.persistence === 'session' ? 'approve_for_session' : 'approve_once';
  }
  return result.status === 'declined' || result.status === 'unavailable' ? 'deny' : 'cancel';
}

export function registerCodexAppServerInteractionHandlers(params: Readonly<{
  client: DisposableCodexAppServerClient;
  ui?: InteractionUi;
  mcp?: SessionMcp;
  sendUserMessage?: AsyncQuestionMessageSender;
  onAsyncQuestionDeliveryError?: (error: unknown) => void;
  getThreadId(): string | null;
  isChildThread?(threadId: string): boolean;
  mcpServerKeys?: ReadonlyMap<string, string>;
}>): (raw: unknown) => boolean {
  const matchesCurrentThread = (value: unknown): value is RecordLike => {
    const threadId = readString(readRecord(value)?.threadId);
    return threadId !== null && threadId === params.getThreadId();
  };
  /** Codex asks for a child on the child's own thread; its lineage owner tells a child from a foreign thread. */
  const matchesOwnThread = (value: unknown): value is RecordLike => {
    const threadId = readString(readRecord(value)?.threadId);
    return threadId !== null && (threadId === params.getThreadId() || params.isChildThread?.(threadId) === true);
  };
  type RequestMessage = Readonly<{ id?: unknown }>;
  type TrackedRequestHandler = (
    raw: RecordLike,
    signal: AbortSignal | undefined,
    message: RequestMessage,
  ) => Promise<unknown>;
  const pendingRequests = new Map<string, AbortController>();
  const handledAsyncQuestionItemIds = new Set<string>();
  const approvalSubjectsByItem = new Map<string, Readonly<{ threadId: unknown; name: string; input: unknown }>>();
  const toolItemKey = (raw: RecordLike, itemId: string | null): string | null => {
    const threadId = readString(raw.threadId);
    const turnId = readString(raw.turnId);
    return threadId && turnId && itemId ? JSON.stringify([threadId, turnId, itemId]) : null;
  };
  const rememberApprovalSubject = (
    method: 'item/started' | 'item/completed',
    raw: RecordLike,
    notificationParams: unknown = raw,
  ): void => {
    for (const event of projectCodexAppServerToolEventsFromNotification({
      method,
      notificationParams,
      mcpServerKeys: params.mcpServerKeys,
    })) {
      const key = toolItemKey(raw, event.callId);
      if (!key) continue;
      if (method === 'item/completed') {
        approvalSubjectsByItem.delete(key);
        continue;
      }
      if (event.type !== 'tool-call') continue;
      if (!event.name.startsWith('mcp__') && event.name !== 'Patch') continue;
      approvalSubjectsByItem.set(key, { threadId: raw.threadId, name: event.name, input: event.input });
    }
  };
  // Approval requests carry only item identity. Admit their preceding native
  // lifecycle facts before queued domain callbacks, using the same projector.
  const stopTrackingApprovalSubjects = params.client.onNativeEvent((method, raw) => {
    if (!matchesOwnThread(raw)) return;
    const record = readRecord(raw);
    if (method === 'item/started' || method === 'item/completed') {
      rememberApprovalSubject(method, record ?? {}, raw);
    } else if (method === 'item/fileChange/patchUpdated') {
      const itemId = readString(record?.itemId);
      if (!record || !itemId) return;
      rememberApprovalSubject('item/started', record, {
        ...record,
        item: { id: itemId, type: 'fileChange', changes: record.changes },
      });
    } else if (method === 'turn/completed') {
      for (const [key, subject] of approvalSubjectsByItem) {
        if (subject.threadId === record?.threadId) approvalSubjectsByItem.delete(key);
      }
    }
  });
  params.client.onExit(() => {
    stopTrackingApprovalSubjects();
    approvalSubjectsByItem.clear();
  });
  const requestKey = (value: unknown): string | null => (
    typeof value === 'string' || typeof value === 'number'
      ? `${typeof value}:${String(value)}`
      : null
  );
  const registerTrackedRequestHandler = (method: string, handler: TrackedRequestHandler): void => {
    params.client.registerRequestHandler(method, async (raw, message) => {
      const request = readRecord(raw) ?? {};
      const key = requestKey(message.id);
      if (!key) return await handler(request, undefined, message);
      const controller = new AbortController();
      pendingRequests.set(key, controller);
      try {
        return await handler(request, controller.signal, message);
      } finally {
        if (pendingRequests.get(key) === controller) pendingRequests.delete(key);
      }
    });
  };

  params.client.registerNotificationHandler('serverRequest/resolved', (raw) => {
    if (!matchesOwnThread(raw)) return;
    const key = requestKey(readRecord(raw)?.requestId);
    if (!key) return;
    const controller = pendingRequests.get(key);
    if (!controller) return;
    pendingRequests.delete(key);
    controller.abort();
  });

  const handleAsyncQuestionNotification = (raw: unknown): boolean => {
    const ui = params.ui;
    const sendUserMessage = params.sendUserMessage;
    if (!ui || !sendUserMessage || !matchesCurrentThread(raw)) return false;
    const item = readCodexAsyncUserInputItem(raw);
    if (!item) return false;
    const request = buildQuestionsRequest(normalizeAsyncQuestions(item));
    if (!request) return false;
    if (handledAsyncQuestionItemIds.has(item.itemId)) return true;
    handledAsyncQuestionItemIds.add(item.itemId);
    void (async () => {
      const answers = await askQuestionsRequest(ui, request, undefined, 'occurrence');
      if (!answers) return;
      const answersByKey: Record<string, readonly string[]> = Object.create(null);
      for (const [key, answer] of Object.entries(answers)) {
        answersByKey[key] = readAnswerValues(answer);
      }
      const text = buildCodexAsyncUserInputReply({ item, answersByKey });
      if (!text) return;
      const digest = createHash('sha256').update(item.itemId).digest('hex').slice(0, 32);
      await sendUserMessage({
        idempotencyKey: `codex-async-question:${digest}`,
        text,
        toolCallId: item.itemId,
      });
    })().catch((error: unknown) => {
      params.onAsyncQuestionDeliveryError?.(error);
    });
    return true;
  };

  registerTrackedRequestHandler(
    'item/commandExecution/requestApproval',
    async (raw, signal) => {
      if (!matchesOwnThread(raw)) return { decision: 'decline' };
      const nativeChoices = buildCodexPermissionChoices(randomUUID(), raw.availableDecisions);
      const allowAccept = nativeChoices.choices.some(choice => choice.decision === 'approved');
      if (nativeChoices.choices.length === 0) {
        return { decision: 'decline' };
      }
      const reason = readString(raw.reason);
      const command = readString(raw.command);
      const cwd = readString(raw.cwd);
      const network = readRecord(raw.networkApprovalContext);
      const host = readString(network?.host);
      const protocol = readString(network?.protocol);
      const networkDestination = host && protocol ? `${host} (${protocol})` : host;
      const result = await requestApproval(params.ui, {
        title: 'Allow Codex command execution?',
        nativeChoices,
        ...(reason ? { description: reason } : {}),
        toolName: 'Bash',
        toolCallId: readString(raw.itemId),
        params: {
          ...(command ? { command } : {}),
          ...(cwd ? { cwd } : {}),
          ...(reason ? { reason } : {}),
          ...(networkDestination ? { networkDestination } : {}),
        },
      }, signal);
      const selected = result.nativeChoice
        ? nativeChoices.choices.find(choice => choice.id === result.nativeChoice!.choiceId) : undefined;
      return {
        decision: selected ? resolveCodexNativeCommandDecision(selected) : mapApprovalDecision(result, { allowAccept }),
      };
    },
  );

  registerTrackedRequestHandler(
    'item/fileChange/requestApproval',
    async (raw, signal) => {
      if (!matchesOwnThread(raw)) return { decision: 'decline' };
      const reason = readString(raw.reason);
      const grantRoot = readString(raw.grantRoot);
      const itemKey = toolItemKey(raw, readString(raw.itemId));
      const subjectInput = readRecord(itemKey ? approvalSubjectsByItem.get(itemKey)?.input : null) ?? {};
      // A request for a whole folder is a different question than the files in it.
      const sessionExtent = grantRoot ? [] : readCodexFileChangeExtent(subjectInput.changes);
      const allowSessionPersistence = sessionExtent.length > 0;
      const result = await requestApproval(params.ui, {
        title: 'Allow Codex file changes?',
        nativeChoices: buildCodexPermissionChoices(randomUUID(), undefined, sessionExtent),
        ...(reason ? { description: reason } : {}),
        toolName: 'Patch',
        toolCallId: readString(raw.itemId),
        params: {
          ...subjectInput,
          ...(grantRoot ? { grantRoot } : {}),
          ...(reason ? { reason } : {}),
        },
        allowSessionPersistence,
      }, signal);
      return { decision: mapApprovalDecision(result, { allowSessionPersistence }) };
    },
  );

  registerTrackedRequestHandler(
    'item/permissions/requestApproval',
    async (raw, signal) => {
      if (!matchesOwnThread(raw)) {
        return { permissions: {}, scope: 'turn' };
      }
      const requestedPermissions = readRecord(raw.permissions);
      const permissions = {
        ...(requestedPermissions?.network ? { network: toJsonValue(requestedPermissions.network) } : {}),
        ...(requestedPermissions?.fileSystem ? { fileSystem: toJsonValue(requestedPermissions.fileSystem) } : {}),
      };
      const result = await requestApproval(params.ui, {
        title: 'Allow additional Codex permissions?',
        ...(readString(raw.reason) ? { description: readString(raw.reason)! } : {}),
        toolName: 'codex_permissions',
        params: raw,
      }, signal);
      // Codex adds permissions kept for the Session to every later command, so they end with the turn.
      return { permissions: approvalOutcome(result) === 'approve_once' ? permissions : {}, scope: 'turn' };
    },
  );

  registerTrackedRequestHandler(
    'item/tool/requestUserInput',
    async (raw, signal) => {
      if (!matchesOwnThread(raw)) return { answers: {} };
      const questions = normalizeToolQuestions(raw.questions);
      if (questions.length === 0) return { answers: {} };
      if (looksLikeCodexApprovalRequestUserInput({
        toolName: 'codex_app_server_tool',
        questions: raw.questions,
      })) {
        const itemKey = toolItemKey(raw, readString(raw.itemId));
        const subject = itemKey ? approvalSubjectsByItem.get(itemKey) : undefined;
        const replyForOutcome = (outcome: CodexApprovalOutcome) => {
          const choice = resolveCodexApprovalQuestionChoice({
            questions: raw.questions, outcome,
            // The host owns session grants; the native engine receives one tool grant.
            allowSessionPersistence: false,
          });
          return choice ? { answers: { [choice.questionId]: { answers: [choice.label] } } } : { answers: {} };
        };
        const result = await requestApproval(params.ui, {
          title: 'Codex needs your approval',
          nativeChoices: buildCodexApprovalQuestionChoices(randomUUID(), raw.questions),
          toolName: subject?.name ?? `codex_request_user_input_approval:${randomUUID()}`,
          ...(subject ? { toolCallId: readString(raw.itemId) } : {}),
          params: subject ? subject.input : raw,
          allowSessionPersistence: true,
        }, signal);
        return replyForOutcome(approvalOutcome(result));
      }
      const answers = await askQuestions(params.ui, questions, signal);
      if (!answers) return { answers: {} };
      return {
        answers: buildCodexRequestUserInputAnswers({
          questions: raw.questions,
          answersByKey: Object.fromEntries(questions.flatMap((question) => {
            const values = readAnswerValues(answers[question.id]);
            return values.length > 0
              ? [[question.id, values.join(', ')]] as const
              : [];
          })),
        }),
      };
    },
  );

  registerTrackedRequestHandler(
    'mcpServer/elicitation/request',
    async (raw, signal, message) => {
      if (!matchesOwnThread(raw)) {
        return { action: 'decline', content: null, _meta: null };
      }
      const mode = readString(raw.mode);
      const serverName = readString(raw.serverName) ?? 'MCP server';
      const isFormMode = mode === 'form' || mode === 'openai/form';
      if (isFormMode && raw.requestedSchema === undefined) {
        return { action: 'cancel', content: null, _meta: null };
      }
      if (!params.mcp) return { action: 'cancel', content: null, _meta: null };
      const requestId = typeof message.id === 'string' || typeof message.id === 'number'
        ? String(message.id)
        : undefined;
      try {
        const result = await params.mcp.elicit({
          ...(requestId ? { requestId } : {}),
          serverName,
          toolName: 'elicitation',
          input: raw,
          ...(readString(raw.message) ? { prompt: readString(raw.message)! } : {}),
          ...(isFormMode
            ? { schema: raw.requestedSchema }
            : {}),
        }, { signal });
        if (result.status === 'accepted') {
          return {
            action: 'accept',
            content: mode === 'url' ? null : result.content ?? {},
            _meta: null,
          };
        }
        if (result.status === 'declined') {
          return { action: 'decline', content: null, _meta: null };
        }
        return {
          action: 'cancel',
          content: null,
          _meta: null,
        };
      } catch {
        return { action: 'cancel', content: null, _meta: null };
      }
    },
  );

  return handleAsyncQuestionNotification;
}
