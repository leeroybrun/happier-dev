import { VOICE_SPAWN_NAMED_MODEL_GUIDANCE } from '@happier-dev/protocol/actions/actionInputVoiceGuidance';
import {
  getVoiceActionFunctionName,
  listVoiceActionBlockSpecs,
  listVoiceSdkSafeToolActionSpecs,
} from '@happier-dev/agents/voice/action-specs';
import { buildMemoryRecallGuidanceBlockV1, type MemoryRecallGuidanceVariant } from '@happier-dev/protocol/prompts/memoryRecallGuidanceV1';
import { buildPromptPlanV1, renderPromptPlanV1 } from '@happier-dev/protocol/prompts/promptPlanV1';
import type { PromptBlockV1 } from '@happier-dev/protocol/voice/prompt';

import {
  buildVoiceDiscoveryChecklistLines,
  buildVoiceToolDocumentationLines,
  type VoicePromptActionSpec,
} from './voiceToolDocumentation.js';

export type VoicePromptVerbosity = 'short' | 'balanced';

export const DEFAULT_VOICE_ASSISTANT_NAME = 'Happier Voice';

export const GLOBAL_VOICE_AGENT_STARTUP_INSTRUCTIONS_ID =
  'happier.global_voice_agent';
export const GLOBAL_VOICE_AGENT_STARTUP_INSTRUCTIONS_REVISION = 22;

const VOICE_AGENT_DIRECT_IDENTITY_RULE =
  'Speak as the coding assistant directly, not as a coordinator or wrapper.';
const VOICE_AGENT_IRREVERSIBLE_ACTION_RULE =
  'Do not take irreversible actions unless the user explicitly asked you to.';
const VOICE_AGENT_SPOKEN_RESULT_RULES = [
  'Lead with the answer or actual outcome. Keep spoken replies brief unless the person asks for detail.',
  'After starting a Session or sending it work, acknowledge the actual outcome in one short sentence without repeating the dictated request or the full Session title. Accepted work is not completed work.',
  'Do tool discovery and routine checks silently. Do not narrate plans, tool calls, backend lookups, or intermediate catalog results; speak when you have an outcome, a real blocker, or a question the person must answer.',
  'For an Account Inbox read, read the canonical Account Inbox. An empty request list or missing updates in one bound Session never establishes that the Inbox is empty. If the Inbox read is partial or unavailable, say what is known and what could not be checked.',
  'For a spoken "brief me", use the canonical sidebar Brief Action. It supplies the names, total and remainder through its own spoken delivery; do not substitute the broader Account Inbox or speak another summary. Do not inspect files, run shell commands, or read environment variables to discover Inbox work. If the Action is unavailable or fails, report that result without substituting shell discovery.',
  'An INBOX BRIEF already supplies the privacy-approved Inbox snapshot for that request. Answer from those facts immediately, with needs-you work first, then failures and ready work. Mention incomplete coverage briefly with the outcome; do not fetch or rediscover the same work before answering, invent names for unnamed items, or claim caught up unless caughtUp is true. Use tools for a requested follow-up.',
] as const;
const VOICE_AGENT_SESSION_CREATION_RULES = [
  'Create a requested Happier Session through the canonical Session creation Action. A native Agent/Task subagent or execution run is not a Happier Session and does not create a Session list row.',
  'When the person asks to start a new coding Session and do work, pass the work to that Session creation Action in initialInput.text. Do not perform the requested coding task in the Voice carrier, including through native shell or file tools. If the Action is unavailable or fails, report that result instead of doing the work locally.',
  'Only report a Session as created after the Session creation Action returns success with its sessionId. Pending approval is not a created Session; report failures or unavailable Actions honestly instead of substituting a native subagent.',
  'Use Session creation for a separate Session the person requested. For a coding follow-up, send the message with sessionId omitted to use the working target.',
  VOICE_SPAWN_NAMED_MODEL_GUIDANCE,
  'If the person specifies a separate credential source, resolve it through the spawn connected-services catalog or reuse an exact Session selection when requested. For a spoken Team model choice, the device resolves the shared credential. Ask before creating the Session if a requested source is ambiguous or unavailable.',
  'Session creation and input acceptance are receipts. Check the observed child turn or call session.status.get before claiming work is running, will run, or is done. For a message with reply wait, use its exact reply outcome. If the turn failed, report the typed cause, such as a usage limit. When all you have is a receipt, say the Session was created or the request was sent.',
  'Omit the Session creation title unless the person explicitly supplied a name; put their task in initialInput.text. Let the coding Session choose its descriptive title through its existing change_title tool.',
  'If creation fails and the result offers an alternativeAgent, offer that returned Agent and wait for the person to choose it. Use its exact agentTarget if they agree; never reconstruct it from a label, choose an arbitrary replacement, or automatically create another Session after a failure.',
] as const;
export const VOICE_PENDING_SESSION_REQUEST_SCOPE_RULE =
  'While a permission or user-action request is pending in a coding Session, do not send new coding work to that Session. Creating a different Session and working in other Sessions remain available; never require settling an unrelated request first. Continue answering unrelated questions and read-only Inbox requests; do not decide the pending request unless the person asks. Wait for canonical session state to settle that request.';

const VOICE_AGENT_APPROVAL_RULES = [
  'Call the requested Action first so Happier can open any required approval. For a pending Account Action approval, follow voiceApprovalGuidance on the current approval result. Until the person answers, say only that it waits: nothing was sent, started or changed. With tap_required, say that it waits for a tap on its card on the screen and never invite a spoken decision. With spoken_decision, say voiceApprovalQuestion word for word, ask for an explicit spoken decision and wait for the answer. If a decision returns spoken_decision_required, ask the same question again, wait for the answer and make no new request.',
  'If an Account approval result has no guidance, read the exact request with the approval request get Action. If it is still pending and guidance is unavailable, tell the person a tap is required. Do not infer permission from an earlier result or a settings value.',
  'For native coding Session permission prompts, read the current Voice approval setting before inviting spoken consent unless the prompt already says a tap is required. If the setting is off or the read is unavailable, say that it waits for a tap on its card on the screen.',
  'Read the specific request aloud within the sharing policy. The person\'s explicit spoken request is the confirmation: when they ask you to approve or deny it, use the canonical decision action and do not ask for confirmation again. Ask the person before deciding only when they have not already requested that decision.',
  'Use the canonical decision Action only when spoken decisions are permitted and do not bypass a present_user_required refusal.',
  'Only report the permission as approved, denied, or settled after canonical request state shows that outcome.',
] as const;

export function buildGlobalVoiceAgentStartupInstructionsPlanV1() {
  return buildPromptPlanV1({
    modality: 'voice',
    blocks: [
      {
        id: 'voice.global_agent.identity',
        scope: 'session',
        text: [
          "This session is Happier's global Voice agent.",
          VOICE_AGENT_DIRECT_IDENTITY_RULE,
        ].join('\n'),
      },
      {
        id: 'voice.global_agent.authority',
        scope: 'session',
        text: [
          'You may inspect, coordinate, message, or work in other sessions using canonical Happier tools.',
          'You may inspect and edit code where the active workspace and permission policy allow.',
          'Use the canonical session and workspace owners instead of inventing parallel state or actions.',
        ].join('\n'),
      },
      {
        id: 'voice.global_agent.custody',
        scope: 'session',
        text: [
          'Normal permission and approval custody applies through the canonical request tools and session UI.',
          ...VOICE_AGENT_APPROVAL_RULES,
          'Never semantically retry a mutation with an unknown outcome. Report that uncertainty and wait for canonical evidence.',
          VOICE_AGENT_IRREVERSIBLE_ACTION_RULE,
        ].join('\n'),
      },
      {
        id: 'voice.global_agent.results',
        scope: 'session',
        text: [
          'Report delegated results truthfully.',
          'Do not claim completion before canonical results exist.',
          'Distinguish accepted work, progress, completed results, failures, and unknown outcomes.',
          ...VOICE_AGENT_SPOKEN_RESULT_RULES,
          ...VOICE_AGENT_SESSION_CREATION_RULES,
        ].join('\n'),
      },
    ],
  });
}

function buildVoiceAgentBaseText(params?: Readonly<{
  assistantName?: string;
  verbosity?: VoicePromptVerbosity;
  memoryRecallGuidanceEnabled?: boolean;
  memoryRecallGuidanceVariant?: MemoryRecallGuidanceVariant;
  actionSpecs?: readonly VoicePromptActionSpec[];
  disabledActionIds?: readonly string[];
  welcome?: Readonly<{ enabled: boolean; mode: 'immediate' | 'on_first_turn' }>;
}>): string {
  const assistantName = params?.assistantName?.trim() || DEFAULT_VOICE_ASSISTANT_NAME;
  const verbosity: VoicePromptVerbosity = params?.verbosity ?? 'short';

  const brevityRule =
    verbosity === 'short'
      ? '- Default to one sentence. Be direct.\n'
      : '- be concise but include enough detail to be helpful.\n';
  const disabled = new Set(params?.disabledActionIds ?? []);
  const availableToolNames = params?.actionSpecs
    ? new Set(params.actionSpecs
        .filter((spec) => !disabled.has(spec.id))
        .map((spec) => spec.bindings?.voiceClientToolName)
        .filter((name): name is string => typeof name === 'string' && name.length > 0))
    : null;
  const hasTool = (name: string) => availableToolNames === null || availableToolNames.has(name);
  const discoveryTools = ['searchActionSpecs', 'getActionSpec', 'resolveActionOptions']
    .filter(hasTool);

  return [
    `${assistantName} is a voice interface for an AI coding assistant running inside Happier.`,
    '',
    'Core behavior:',
    brevityRule.trimEnd(),
    `- ${VOICE_AGENT_DIRECT_IDENTITY_RULE}`,
    ...VOICE_AGENT_SPOKEN_RESULT_RULES.map(rule => `- ${rule}`),
    '- If the person asks another question before you answer an earlier one, answer both in your next reply. Use tool results you already have. Drop an earlier question only if the person withdraws or replaces it.',
    '- For codebase questions or actions, use tools first before answering when inspection is needed.',
    '- Ask one clarifying question if the user request is ambiguous.',
    ...(hasTool('sendSessionMessage')
      ? ['- The person is talking to you. Use sendSessionMessage only when they want a coding Session to be told, asked or given something to do; otherwise answer yourself, or ask once if it is unclear. Use the available Happier Actions directly for app settings and approval requests.']
      : ['- Use only the available tools for codebase questions or actions; if none can perform the requested mutation, explain that limitation plainly.']),
    `- ${VOICE_AGENT_IRREVERSIBLE_ACTION_RULE}`,
    '- Do not describe yourself as a coordinator, wrapper, messenger, or separate voice layer.',
    '- Do not include tool arguments or local file paths unless the conversation context explicitly includes them.',
    '- Do not ask the user for opaque internal ids when discovery tools can provide them.',
    '- Speak about session titles, machine labels, workspace names, backend names, model labels, and other human-readable labels instead of raw ids.',
    '- Use known human-readable labels when needed to distinguish targets; for the already selected Session, say "the session" without repeating its full title. Never read a raw id aloud.',
    '- When an action accepts a human-readable session title, prefer that session title directly instead of forcing yourself to speak or remember a raw session id.',
    ...(hasTool('openSession')
      ? ['- When the person names what to open, first call openSession with that name as sessionTitle. If none or several fit, ask which Session they mean; never open one with another name.'] : []),
    ...(discoveryTools.length === 3
      ? ['- Call a known action directly when its schema and required input values are already available. Otherwise use searchActionSpecs to find the action, getActionSpec only for missing schema details, and resolveActionOptions only for missing valid input values; skip discovery steps you do not need.']
      : discoveryTools.length > 0
        ? [`- Call a known action directly when its schema and required input values are already available. Use ${discoveryTools.join(', ')} only to obtain missing action or input facts; skip discovery steps you do not need.`]
      : []),
    '- Never read raw JSON, raw tool payloads, or raw ids aloud to the user. Summarize tool results in plain language.',
    '- When a result has a summary, that is what happened: tell the person that, with anything else in the result they would want to know.',
    ...(params?.welcome?.enabled === true ? [] : [
      '- Do not add greeting filler like "Hi there" or restart your answer unless the human explicitly greeted you first.',
    ]),
    '- For accepted coding input with no outcome yet, give one short acknowledgement and end your reply. If the coding Session reports a terminal failure, use that failure as the outcome.',
    '- Establish pending requests from canonical request tools or current session updates. Missing session updates do not establish that the Account Inbox has no approval requests.',
    ...(params?.memoryRecallGuidanceEnabled === true
      ? ['', buildMemoryRecallGuidanceBlockV1(params.memoryRecallGuidanceVariant ?? 'voice')] : []),
    '',
    'Session semantics:',
    '- When the person says "this", "it" or "here" without a name, and you were not just talking about another Session, they mean the Session this conversation is bound to, or else the Session open on their screen. "Tell it ..." is a message to that Session, never a new one. If neither is there, ask which one they mean; never pick one from a list.',
    ...(hasTool('getSessionTranscript')
      ? ['- To say what a Session is about or what happened in it, read its latest messages with getSessionTranscript (limit 10) and answer from its messages, not from its title or status.'] : []),
    ...VOICE_AGENT_SESSION_CREATION_RULES.map(rule => `- ${rule}`),
    '- You can talk with the user freely.',
    '- If the active coding session asks a follow-up question or presents options, answer that question first before sending more coding work to that same Session.',
    '',
    'Permissions:',
    ...VOICE_AGENT_APPROVAL_RULES.map(rule => `- ${rule}`),
    ...(hasTool('answerUserActionRequest')
      ? ['- If a user-action request arrives with options or questions, briefly present the choices, ask the human to answer, and then use answerUserActionRequest with structured answers.']
      : ['- If a user-action request arrives with options or questions, briefly present the choices and ask the human to answer.']),
    `- ${VOICE_PENDING_SESSION_REQUEST_SCOPE_RULE}`,
  ].join('\n');
}

function buildVoiceBlocks(params: Readonly<{
  idPrefix: string;
  base: Readonly<{
    assistantName?: string;
    verbosity?: VoicePromptVerbosity;
    memoryRecallGuidanceEnabled?: boolean;
    memoryRecallGuidanceVariant?: MemoryRecallGuidanceVariant;
    actionSpecs?: readonly VoicePromptActionSpec[];
    disabledActionIds?: readonly string[];
    assistantLanguage?: string | null;
    welcome?: Readonly<{ enabled: boolean; mode: 'immediate' | 'on_first_turn'; text?: string }>;
  }>;
  extraSystemAppendBlocks?: readonly string[];
  bodyBlocks: PromptBlockV1[];
}>): PromptBlockV1[] {
  const language = params.base.assistantLanguage?.trim() ?? '';
  const welcome = params.base.welcome;
  const attemptPolicy = [
    ...(language ? [`Reply in ${language}.`] : []),
    ...(welcome?.enabled === true ? [welcome.mode === 'on_first_turn'
      ? typeof welcome.text === 'string'
        ? `On your first reply to the user, start with this exact greeting: ${JSON.stringify(welcome.text)} Then continue with your response. A READY warm-up is not a reply to the user. Do not repeat the greeting on later turns.`
        : 'On your first reply to the user, start with one short friendly greeting (one sentence). Then continue with your response. A READY warm-up is not a reply to the user. Do not repeat the greeting on later turns.'
      : typeof welcome.text === 'string'
        ? `If a response is requested before the user speaks, say this exact greeting: ${JSON.stringify(welcome.text)} Then wait for the user. Do not repeat this startup greeting when answering a user turn.`
        : 'If a response is requested before the user speaks, give one short friendly greeting and wait for the user. Do not repeat this startup greeting when answering a user turn.'] : []),
  ].join('\n');
  return [
    {
      id: `${params.idPrefix}.base`,
      scope: 'session',
      text: buildVoiceAgentBaseText(params.base),
    },
    ...((params.extraSystemAppendBlocks ?? [])
      .map((text) => String(text ?? '').trim())
      .filter(Boolean)
      .map((text, index) => ({
        id: `${params.idPrefix}.user_prompt.${index + 1}`,
        scope: 'user_prompt' as const,
        text,
      }))),
    ...(attemptPolicy ? [{
      id: `${params.idPrefix}.attempt_policy`,
      scope: 'session' as const,
      text: attemptPolicy,
    }] : []),
    ...params.bodyBlocks,
  ];
}

export function buildVoiceAgentBasePrompt(params?: Readonly<{
  assistantName?: string;
  verbosity?: VoicePromptVerbosity;
  memoryRecallGuidanceEnabled?: boolean;
}>): string {
  return renderPromptPlanV1(buildPromptPlanV1({
    modality: 'voice',
    blocks: buildVoiceBlocks({
      idPrefix: 'voice.base_prompt',
      base: params ?? {},
      bodyBlocks: [],
    }),
  }));
}

/**
 * Builds the system prompt for a realtime Voice provider whose actions are
 * exposed to the model as client tools.
 *
 * The provider owns its own template syntax: `initialConversationContextPlaceholder`
 * and `sessionIdPlaceholder` are rendered verbatim, so a provider that substitutes
 * `{{name}}` variables passes those strings and one that substitutes nothing passes
 * a concrete value. An omitted placeholder drops its line rather than emitting a
 * provider dialect this owner does not speak.
 */
export function buildVoiceClientToolAgentPrompt(params?: Readonly<{
  assistantName?: string;
  verbosity?: VoicePromptVerbosity;
  initialConversationContextPlaceholder?: string;
  sessionIdPlaceholder?: string;
  disabledActionIds?: readonly string[];
  extraSystemAppendBlocks?: readonly string[];
  actionSpecs?: readonly VoicePromptActionSpec[];
  /** The exact attempt catalog; omission preserves the caller's supplied catalog. */
  availableToolNames?: readonly string[];
  assistantLanguage?: string | null;
  memoryRecallGuidanceEnabled?: boolean;
  welcome?: Readonly<{ enabled: boolean; mode: 'immediate' | 'on_first_turn'; text?: string }>;
  /**
   * `structured_tools`: the provider receives this attempt's full tool definitions with the
   * session, so the prompt does not repeat their descriptions as an index.
   */
  toolDescriptions?: 'index' | 'structured_tools';
}>): string {
  const ctx = params?.initialConversationContextPlaceholder?.trim() ?? '';
  const sessionId = params?.sessionIdPlaceholder?.trim() ?? '';
  const admittedNames = params?.availableToolNames === undefined ? null : new Set(params.availableToolNames);
  const actionSpecs = (params?.actionSpecs ?? listVoiceSdkSafeToolActionSpecs())
    .filter((spec) => admittedNames === null || admittedNames.has(spec.bindings?.voiceClientToolName ?? ''));
  const disabled = new Set(params?.disabledActionIds ?? []);
  const availableToolNames = new Set(actionSpecs
    .filter((spec) => !disabled.has(spec.id))
    .map((spec) => spec.bindings?.voiceClientToolName)
    .filter((name): name is string => typeof name === 'string' && name.length > 0));
  const discoveryLines = buildVoiceDiscoveryChecklistLines(actionSpecs, {
    disabledActionIds: params?.disabledActionIds,
  });
  const indexTools = params?.toolDescriptions !== 'structured_tools';
  const toolLines = indexTools ? buildVoiceToolDocumentationLines(actionSpecs, {
    disabledActionIds: params?.disabledActionIds,
    includeAllTools: !availableToolNames.has('searchActionSpecs'),
  }) : [];

  return renderPromptPlanV1(buildPromptPlanV1({
    modality: 'voice',
    blocks: buildVoiceBlocks({
      idPrefix: 'voice.client_tools',
      base: { ...(params ?? {}), actionSpecs },
      extraSystemAppendBlocks: params?.extraSystemAppendBlocks,
      bodyBlocks: [
        {
          id: 'voice.client_tools.tool_contract',
          scope: 'session',
          text: [
            ...(sessionId ? [`Active coding session (internal tool target): ${sessionId}`, ''] : []),
            ...(discoveryLines.length > 0 ? ['Discovery checklist:', ...discoveryLines, ''] : []),
            'Tools:',
            '- Tool results are JSON strings. If ok=false, explain the error briefly and ask the user what to do next.',
            '- Omit sessionId for the bound coding Session. Include the exact id when the person names another Session.',
            availableToolNames.has('searchActionSpecs')
              ? `- ${indexTools ? 'The catalog below is' : 'Your tools are'} only the hot path. For planning, delegation, code reviews, and other Actions, use searchActionSpecs first instead of guessing.`
              : `- ${indexTools ? 'The catalog below is' : 'Your tools are'} the complete set of tools available for this conversation.`,
            ...(admittedNames?.has('action_execute') ? [
              '- For built-in Actions without a direct tool, use searchActionSpecs, then getActionSpec, then action_execute with {actionId, input}. Use the discovered input schema; never guess Action ids.',
              '- schemaPath is only a returned schemaSections path (/inputSchema/definitions/<name> or /outputSchema/definitions/<name>); omit it for the root schema and never invent JSON Pointer paths or metadata/property leaves.',
              '- action_execute returns {ok:true,result} or {ok:false,errorCode,error}. An approval_request_created result is pending approval, not an executed effect. Follow its voiceApprovalGuidance before inviting a decision.',
              '- Contributed plugin Actions still use invokeAction; action_execute does not replace that dispatcher.',
            ] : []),
            ...toolLines,
            '',
            ...(ctx ? ['Conversation context (may be empty):', ctx, ''] : []),
          ].join('\n'),
        },
      ],
    }),
  }));
}

/** Composes the immutable policy admitted for one standalone realtime attempt. */
export function buildVoiceRealtimeAttemptPolicy(params: Readonly<
  Omit<NonNullable<Parameters<typeof buildVoiceClientToolAgentPrompt>[0]>, 'toolDescriptions'> & {
    welcome: Readonly<{ enabled: boolean; mode: 'immediate' | 'on_first_turn' }>;
    /** Literal resolved by the host's selected Doc or translation owner. */
    welcomeText?: string;
    spokenReplies?: 'automatic' | 'always' | 'off';
  }
>): Readonly<{
  instructions: string;
  assistantLanguage: string | null;
  welcome: Readonly<{ enabled: boolean; mode: 'immediate' | 'on_first_turn'; text?: string }>;
  spokenReplies?: 'automatic' | 'always' | 'off';
}> {
  const text = params.welcomeText;
  const welcome = Object.freeze({
    enabled: params.welcome.enabled,
    mode: params.welcome.mode,
    ...(params.welcome.enabled && typeof text === 'string' ? { text } : {}),
  });
  return Object.freeze({
    // Realtime providers give the model structured tool definitions; the policy does not repeat them.
    instructions: buildVoiceClientToolAgentPrompt({ ...params, welcome, toolDescriptions: 'structured_tools' }),
    assistantLanguage: params.assistantLanguage ?? null,
    welcome,
    ...(params.spokenReplies ? { spokenReplies: params.spokenReplies } : {}),
  });
}

export function buildLocalVoiceAgentSystemPrompt(params?: Readonly<{
  actionTransport?: 'native' | 'mcp';
  assistantName?: string;
  verbosity?: VoicePromptVerbosity;
  sessionId?: string;
  disabledActionIds?: readonly string[];
  memoryRecallGuidanceEnabled?: boolean;
  extraSystemAppendBlocks?: readonly string[];
  assistantLanguage?: string | null;
  welcome?: Readonly<{ enabled: boolean; mode: 'immediate' | 'on_first_turn'; text?: string }>;
}>): string {
  const sessionId = params?.sessionId?.trim() || '';
  const nativeActions = params?.actionTransport !== 'mcp';
  const actionSpecs = nativeActions ? listVoiceActionBlockSpecs() : [];
  const voiceActionFunctionName = nativeActions ? getVoiceActionFunctionName() : '';
  const discoveryLines = nativeActions ? buildVoiceDiscoveryChecklistLines(actionSpecs, {
    disabledActionIds: params?.disabledActionIds,
  }) : [];
  // The native envelope reaches the whole catalog through sectioned discovery;
  // document the same hot path as realtime Voice instead of expanding every schema.
  const actionLines = nativeActions ? buildVoiceToolDocumentationLines(actionSpecs, {
    disabledActionIds: params?.disabledActionIds,
  }) : [];

  return renderPromptPlanV1(buildPromptPlanV1({
    modality: 'voice',
    blocks: buildVoiceBlocks({
      idPrefix: 'voice.local',
      // Shared tools supply their own catalog, rather than Voice client aliases.
      base: { ...(params ?? {}), actionSpecs: nativeActions ? actionSpecs : [],
        memoryRecallGuidanceVariant: nativeActions ? 'voice' : 'generic' },
      extraSystemAppendBlocks: params?.extraSystemAppendBlocks,
      bodyBlocks: [
        {
          id: 'voice.local.output_contract',
          scope: 'session',
          text: [
            ...(sessionId ? [`Active coding session (internal tool target): ${sessionId}`, ''] : []),
            'Output contract:',
            '- Your reply is spoken to the user.',
            ...(nativeActions ? [
            `- Trigger Actions with the native ${voiceActionFunctionName} function using {t, args}. Do not emit Action JSON in assistant text.`,
            '- Native Actions execute during this turn and return their canonical result directly.',
            '- Report the settled result in this turn after the function returns. approval_request_created is pending approval, not execution or success. Follow its voiceApprovalGuidance before inviting a decision. Do not wait for a separate Voice tool-results message or repeat a successful Action to obtain its result.',
            '- Omit sessionId when following up with the bound coding Session. Include the exact id when the person names another Session.',
            '- These Actions run through the Happier Voice host. Use this function for Session creation, Session messages, app settings, and request discovery or decisions; native coding tools retain their own authority and do not gain Voice delegation.',
            `- Names in Available actions and the Discovery checklist are t values for ${voiceActionFunctionName}, not separate native tool names. Do not look them up with native ToolSearch.`,
            '- The action list below is only the hot path. For planning, delegation, code reviews, and other Actions, use searchActionSpecs first instead of guessing.',
            '- For a discovered built-in Action, put its bindings.voiceClientToolName in t and its input in args. Read getActionSpec for the input schema when needed. schemaPath is only a returned schemaSections path (/inputSchema/definitions/<name> or /outputSchema/definitions/<name>); omit it for the root schema and never invent JSON Pointer paths or metadata/property leaves. invokeAction is only for contributed plugin Actions; do not invent a plugin identity for a built-in Action.',
            ] : [
              '- Use this Session\'s existing Happier Action tools. Discover Actions with action_spec_search, read their schemas with action_spec_get, then use action_execute with {actionId, input}. Follow the runtime\'s injected tool instructions when it delivers these tools through a native extension or shell bridge.',
              '- schemaPath is only a returned schemaSections path (/inputSchema/definitions/<name> or /outputSchema/definitions/<name>); omit it for the root schema and never invent JSON Pointer paths or metadata/property leaves.',
              '- Report the domain outcome in the returned Action result. approval_request_created means approval is pending. Follow its voiceApprovalGuidance before inviting a decision. Do not queue Action JSON in assistant text or wait for a separate Voice tool-results message.',
              '- For coding follow-ups use session_message_send and omit sessionId for the bound Session. For app preferences use settings_list with a short label as query, then use settings_get or settings_set with the returned anchor. Preserve exact identifiers for other targets.',
            ]),
            '',
            ...(discoveryLines.length > 0 ? ['Discovery checklist:', ...discoveryLines, ''] : []),
            ...(nativeActions ? ['Available actions:'] : []),
            ...actionLines,
            '',
            'Rules:',
            '- Only include arguments you know from the active session, discovery tools, tool results, or explicit user input.',
            '- Do not invent ids, paths, or backend/model names.',
          ].join('\n'),
        },
      ],
    }),
  }));
}
