# Agent runtime ownership

The host owns the executable Session and turn lifecycle. An Agent plugin supplies its native protocol, correlation and evidence through the public SDK; the host admits input, coordinates work, publishes lifecycle and writes the canonical transcript. Session interaction and finite Execution Runs use that same ownership boundary.

Hosted runner startup failures retain the existing typed `failureCause` in that
Session's scope and local end response. The daemon forwards it through the ordinary
spawn failure projection; it never attributes the shared host's stderr to an
individual Session. Older local end responses without a cause retain their exit
code. A missing admitted runner source names
`RUNNER_AGENT_SESSION_RUNTIME_SOURCE_MISSING` at `client_start`.

In 0.3 development, Pi RPC uses an explicit directory under the existing Pi
`sessions` root on Linux when its default working-directory encoding exceeds the
filesystem's 255-byte component limit. The directory name is derived from the
checkout path. RPC launch and cwd-based file lookup share that naming rule so
the same checkout reopens the same native storage. Explicit Pi storage
configuration keeps precedence for launch. Pi's structured startup-exit record uses
the existing plugin invocation log. For a daemon-hosted launch, look in the
daemon log for `Pi RPC exited during Session startup` near the failed launch.
The record uses the invocation correlation ID and carries the redacted stderr
tail. The Action and stored Session carry the typed exit code.

Pi allocates a native ID at startup. A fresh runtime publishes a resumable
identity once Pi reports conversation history or finishes a native turn. If
someone stops before sending anything, the next Send starts a new Pi runtime
under the existing Happier Session ID. A saved native resume target still uses
Pi's exact session selector.

In 0.3 development, the Machine Session-start binding for Automation preserves
the Action's content-free `failureCause` in the existing Session creation
result. A credential-store read exception returns `spawn_failed` with its
sanitized cause. Missing or mismatched Machine credentials still return
`permission_denied`.

Before daemon dispatch, Session Actions carry a refused Home encryption-currentness
check in the existing Action failure envelope. Authentication failures retain
`not_authenticated`, the Home HTTP status and the `session_transport.account_currentness`
stage. The transport owner records the stage and code once with the Action request ID.

Hosted Sessions bind physical Stop to the runtime's ordinary Stop callback before native construction. A native-open refusal can therefore keep serving Pending input and still stop through its existing cleanup owner. Caller-owned child runtimes retain their caller's Stop binding; ending one Session never signals the shared host.

Restart eligibility and runtime status read a hosted Session's own launch mode,
captured from its runner arguments and retained in its daemon marker across
reports and daemon reattachment. The shared host's OS command has no per-Session
launch mode. Direct runners retain command-based mode discovery. Earlier hosted
markers without the captured mode remain unknown and require a fresh resume
before a mode-dependent restart can be admitted.

This page describes **0.3 development source**, not a shipped release or a completed live-validation gate. It is the standing architecture reference; approved plans remain the execution contract for their assigned work.

Native Agent adapters read their inherited configuration selectors through
`context.services.exec.readEnvironment(keys)`. The Exec invocation captures
the Session's existing environment reference and retains it when process
ownership is rebound. Agent-owned selectors remain separate from the narrow
child launch environment; the Agent applies explicit launch values and unsets
over the inherited values. A host lacking this operation reports the existing
`plugin_service_unavailable` error rather than reading another Session's
physical process baseline.

Daemon Session launch and background Run launch use
[`prepareAgentLaunchEnvironment`](../apps/cli/src/agent/runtime/launchEnvironment.ts)
to remove competing Provider credentials and withhold the computer's private
environment from another person's work. Run admission supplies its launch
authority. Only a Run known to belong to the installed Account can inherit
that Account's environment and stored default sign-in. A guest's defaults
come from the admitted requester Account operation, and its Agent opens the
native home prepared for that requester. A named default absent from the
requester's Account refuses launch.

In 0.3 development, native Review tools pass the admitted values and unset keys
through `PluginExecSpawnRequest.env` and `unsetEnvKeys`. Explicit launch values
and selected Provider material survive by their exact keys. An unset
still removes differently cased inherited spellings of that key. The private
runner/daemon request preserves that distinction when the runner has already
composed its environment. Direct Exec applies the unsets after composing the
child environment. For requester RunAs, the matching
launcher receives them and applies them after adding its native defaults.

In 0.3 development, the host Exec owner defaults `HOME` on Unix or
`USERPROFILE` on Windows to the Machine OS user's home for daemon-owned
Provider children without a Project environment or requester identity. Explicit
launch values and unsets still take precedence. Launches with a Project
environment or requester identity use their admitted environment.

In 0.3 development, Codex Cloud uses a native Exec observer on the selected
Session controller. Fresh launches carry an opaque `providerEnvironment`
selection through Session configuration. The selected Agent plugin validates it
at admission and records the admitted environment in its runtime descriptor.
Exact continuation uses `providerSessionResume` and keeps the existing thread
environment. Cloud can use an enrolled Machine, an admitted preset that enrolls
a controller, or a supported sandbox. The ordinary launch owns acquisition and
the controller's private runtime directory. Cloud placement requires no Project
file transfer, including when a preset would otherwise copy Project files.
Without a saved ID, Codex qualifies
the selected checkout's GitHub.com origin and starts in its default hosted
environment. A plain local folder is unsupported. Later sends address the exact
thread ID and inherit that thread's environment. The normal Session event writer
records thread identity, correlated input custody and the observed transcript.
Controller loss ends live observation. The vendor owns remote execution and
approval state.

Kilo Cloud takes an explicit GitHub repository and branch or the retained
Cloud task ID. Where uses the selected controller’s targeted Agent readiness
read to show personal or organization billing from its effective Kilo CLI profile.
The controller reports the payer kind and keeps account identifiers private.

The shared Cloud Send guard accepts an admitted Default input when the Session
creation record names Default, whoever sends the input: the owner, an editor,
an API token or an automation. A Start on a
Machine that names no permission records Default after the owner's saved and managed
defaults were read and none applies; when they can't be read it records nothing. A Start that
Home runs itself uses the named permission, else the one saved for the Agent in Settings that
Home can read. It is refused before the Session exists when the guard would refuse its first
message; nothing named and nothing readable counts as that, never as Default. A repeated Home Start
returns the Session it already made before any of these checks. The guard returns
the existing typed refusal before vendor dispatch for a stricter ceiling,
mediated approval requirements, or a Machine policy that excludes YOLO.

Native skill changes use the strict `catalog-changed` Session runtime event with
`catalog: 'skills'`. The host publishes a content-free observation token in
`agentState.nativeCatalogChangesV1.skills`. The existing Session catalog reader
records the observed token with its snapshot; an open skill query refreshes when
that token changes. Closed queries do no catalog work. Finite Execution Runs have
no Session catalog consumer and do not publish this event.

Native permission requests use the existing Session permission occurrence. A runtime
publishes `nativeChoices` with its requirement identity, readable offered labels,
scopes and canonical response payloads. Clients answer with `nativeChoice`
(`requirementId`, `choiceId`, optional permitted feedback); they do not choose the
effective decision or grant payload. The permission response owner resolves the
stored offer, refuses missing or stale native answers, and applies the native
decision before reporting success. Application failure leaves the occurrence pending.

In 0.3 development, `denied` refuses one tool call and leaves the turn to the
Agent; only `abort` ends the turn. This also holds for refusals by policy, such as
Read only. ACP sends the Agent's offered `reject_once` option, or `cancelled` when
it offers none, and cancels the prompt only for `abort`. OpenCode ends its turn on
a refusal without a message, so its plugin always sends one with a denial and none
with a Stop. OpenCode 1 also refuses the conversation's other waiting requests and
then ends the turn itself.

In 0.3 development, the host can include a fixed policy code in a declined
native approval result. Claude includes it in the denial message and OpenCode
sends it as the native rejection message. The transient result carries the
code separately from rationale text and human feedback. Use matching 0.3
development hosts and plugins for the closed approval result shape.

In 0.3 development, Muse shell and network approvals use the native approval
ID and requirement index as the host request identity. A compound shell command
can offer a separate approval for each command stage, and a network grant can
arrive for the same tool call. The approval card and Session status Action read
the same native choice labels and scope from the permission occurrence.

In 0.3 development, Sessions and Runs use the same immediate tool permission
policy. The policy combines the admitted caller mode, the workspace and tool
ceilings, and the managed MCP decision. A listed MCP tool set to Ask is eligible
to run, and its request still needs an answer or a qualifying existing grant.
A Run without a responder declines the request. The existing Session or Run
occurrence owns the answer and any exact choice the native runtime offered.
The native approval adapter keeps the validated operands in the host while the
bounded transient envelope carries the approval lifecycle. The permission owner
receives the complete operands for policy and publishes them with the pending
request. The App card renders a shortened preview for large inputs. In Sessions
and Runs, **Open full input** reveals the complete stored arguments in the card.
Edit previews and transcript diffs compare both complete versions and show all
changes, with line counts for collapsed unchanged regions.

In 0.3 development, native Review runs can ask structured clarification questions
through their existing execution-run response target, including detached runs.
The interaction policy distinguishes questions from tool permission requests:
read-only tools keep deterministic decisions, and a missing or unsupported answer
target reports interaction unavailable. Answers and cancellation retain the exact
run and controller occurrence; final-result Review questions remain follow-up content.

Application uses each transport's existing decision boundary: MSP awaits its
separate `approval/decide` command result; ACP returns the chosen permission option
from its handler; Codex app-server sends its existing approval response. Response
transports record that decision through their existing return/response path and
do not add an early-response API or wait for a second acknowledgement.

The same response owner requires the attributed Account owner for durable grant
carriers, including rule, mode and execution-policy changes. Shared approvers may
answer once or Session choices that carry no such grant. Caller-specific pending
availability is a projection of this authority, never a globally stored native
fact. Old occurrences without `nativeChoices` retain their frozen reader; current
plugin producers own offered choices. Ask captures the selected occurrence's safe
label and scope through the existing Session status read, without retaining its
executable response payload as presentation data.

An offered choice may include one producer-owned `followUp: { actionId, input }`
for an existing Action. The choice submitter captures it from the stored offer
and executes it only after the native decision succeeds. A catalog save failure
uses the existing `save_failed` recovery; retry applies only that Action and never
repeats the native decision. Claude MCP catalog-saving choices use this carrier,
and all live permission producers publish offered choices; the frozen reader
serves old stored occurrences only.

Session sends, Session runtime events and finite Run events preserve complete
valid text and strict JSON without an aggregate candidate byte ceiling. Their
schemas retain the closed event grammar and identity bounds; transport,
persistence and native-provider limits belong to those boundary owners. Run
markers retain the result's byte size as a nonnegative safe integer independently
of its content size.

In 0.3 development, a native finite Run or conversation send that throws a
typed `PluginError` publishes its code, message, details, cause and remediation
through the existing terminal diagnostic. The finite Run's fallback mapper
supplies diagnostics for untyped failures. The host applies its existing
diagnostic sanitization before delivery.

ACP tool calls remain Running until native terminal evidence or an explicit host
lifecycle action settles them. Elapsed time alone does not manufacture a failed
tool result. The development transport and plugin declarations have no tool-call
watchdog budget; initialization, idle and prompt-completion waits retain their
existing owners and cancellation behavior.

ACP `session/prompt` provider errors, including JSON-RPC internal errors (`-32603`)
and Gemini's HTTP-shaped codes (`400`, `429`), settle a failed turn even when
generation produced no assistant output. JSON-RPC invalid-request, method-not-found
and invalid-params refusals (`-32600`, `-32601`, `-32602`) remain input rejections.
The host's existing runtime-issue classifier and failure
transcript projector preserve provider messages and typed usage limits for
Session, UI, Voice and finite Run consumers. Nonterminal provider retry activity
does not establish turn completion.

An ACP Agent may project an exact native error emitted as assistant text through
`sessionUpdates.projectOutputDiagnostic`. The host applies that Agent-owned codec
once to the final assistant segment at terminal completion, validates its existing
diagnostic carrier and publishes a failed Session turn or finite Run while retaining
the original text. Copilot uses this for native HTTP errors returned with `end_turn`;
Antigravity uses it for the exact Gemini invalid-API-key response returned the same way.
Ordinary prose, quoted errors and code examples remain assistant content. This
executable development-source contract requires matching SDK, host and plugin
source; older hosts do not consume the optional codec.

The same ACP output projector supplies the normalized stop reason and the whole
turn's assistant text to Cursor. An `end_turn` with no assistant text fails the
Session or Run with `cursor_empty_provider_response`. A length stop with no
assistant text keeps its length-stop failure reason.

Native configuration refusals retain their typed diagnostic through Role policy
preparation. The host's runtime-issue classifier supplies the same sanitized
cause to the Session issue and Pending input settlement. Preparing input before
dispatch does not turn an identified native configuration refusal into a
document or Home dependency failure.

A turn failure an Agent marks `details.turnFailureContinuation: true` (from
`projectOutputDiagnostic`, which also receives the whole turn's output as
`turnText`, or `projectTerminalEvidence`) is transient after the model had
already answered. `createPublicAcpSession` registers
`AcpBackend.setFailedTurnContinuation` for Agents that project their own failures;
the backend keeps an answered turn open while the Session waits for the prompt
submission and drains the answer's output, classifies it once through the same
path as turn completion, and asks the shared
`resolveRecoverableTurnFailureRetryDecision` (`@happier-dev/agents`, budget one
per turn, prompt `GENERIC_CONTINUATION_RESUME_PROMPT`). A continuation publishes
`turn-progress` with `retry: { attempt, reason: 'server_error' }` (the UI's
localized retry state), logs, and is sent through the in-flight steer path; the
continuation's answer settles the turn, so a second failure or any other
failure fails it as usual, and a continuation the Agent refuses settles the turn
on the original failure.

Unclassified typed native turn errors retain `failureCause.phase: turn`,
`failureReason: unclassified_provider_error` and their diagnostic code through
the shared Session classifier. An explicit native cause or known startup phase
takes precedence; the classifier does not infer a transport or authentication
cause from a generic termination message.

Launch and turn wrappers use `projectSessionRuntimeFailureCause` at that existing
Protocol owner. It retains an admitted native Session cause first, then projects
an unstructured exception through the canonical Action diagnostic. The optional
`failureCause.actionCause` keeps that original sanitized Action class, code,
status and phase through Session wrappers and subsequent Action boundaries.
Agent-specific RPC and authentication normalizers still supply their native
facts before the generic fallback; raw exception context is not retained.

Native startup failures retain a redacted native code and the first message line
through the shared startup diagnostic projection. The classifier publishes these
as `failureCause.providerErrorCode` and `providerErrorMessage`; the construction
file log uses that same cause. Native exception data and stacks are excluded
from this projection, which reuses the Session issue preview budget.

An observed failed startup process can supply a bounded, redacted stderr tail
in the existing `providerErrorMessage` diagnostic. Detached launches use the
tracked runner's own stream. Hosted launches use the owning Agent's typed
failure record. The Start failure retains the diagnostic and the shared
provider classifier can use the tail to recognize an explicit authentication
failure. The published turn uses the existing content-free projection of the
classified cause.

Native startup authentication reasons and safe recovery text are projected by
the Agent plugin before host classification. The host consumes their typed source
and sanitized failure cause. The shared unstructured-output classifier recognizes
explicit HTTP/authentication failures; mentioning a vendor environment variable
alone does not establish an authentication failure.
In 0.3 development, Pi and OpenCode decode vendor error facts through
`readProviderErrorDiagnosticFacts` and classify turn refusals through Protocol's
`projectProviderSessionFailureCause`. Google `ErrorInfo.reason=API_KEY_INVALID`
remains an authentication refusal even with HTTP 400. Known typed refusals take
precedence; provider prose is never copied into this typed cause. The host consumes
the projected reason when choosing the public issue source.

For Cursor Cloud creation refusals in 0.3 development, transcript history and
the App show the usage limit when the adapter supplies a structured
`usage_limit_exceeded` code. The transcript keeps the code and any decoded
request ID, and the App shows both under Technical details. The transcript
uses host-authored wording and omits the provider response text.

Native Codex user messages share one ingress parser for attached-client events and
external history. Text annotations, skill/file references, and image/audio URL,
file-id or local-path parts survive as opaque `nativeContent` on user-only
`transcript-message-committed` events. The host stores that value explicitly in
`raw.meta.nativeContent`, including external terminal replay; native bytes do not
supply provenance, permissions, routing or rendered markup. Display text names
references and marks media previews unavailable; local media files are not copied.
Native subagent activities, collaboration and dynamic tools use the existing shared
tool projector. An activity occurrence never establishes child-thread completion.
Unknown history records use the shared unsupported-content row and safe diagnostic;
attached-client user messages use the same SDK-owned fixed text and a payload-free
warning. Source ordering, paging identity and the actual reply-byte allowance remain intact.

## Idle compaction (unreleased 0.3)

Idle compaction belongs to the Session host. One compaction descriptor, authored
with the Agent definition and resolved for the opened runtime, declares manual
control and native- or host-owned idle support. The host resolves three deliberate
per-Agent Account preferences once at Session start: enabled, minimum conversation
size, and an optional cache-window override. These use the existing settings
Actions; plugins do not add their own settings or watch the preference store.
Changes apply to newly started Sessions.

In 0.3 development, manual `session.compact` Action requests and materialized
composer `/compact` text converge at the host's compact queue insertion. The
host checks manual support, isolates the item from ordinary input, and deduplicates
queued or running compaction. While a compaction between turns is the last
transcript row, the composer offers Stop. It aborts the signal the host passed to
the Agent's `compact`, and the Agent ends its native operation and reports it as
cancelled. Pi supports that since 1.8.0; older versions finish the compaction.
The typed command counts as handled once the host has answered it, also when the
Agent refuses it: the transcript says why, and the messages behind it are delivered.
The loop's existing compaction lifecycle tracks
running work; native execution and lifecycle projection remain plugin-owned.
Action admission reports queueing rather than completion. Unlike composer Pending
text, a queued Action request is held in host memory and can be retried after a
host restart. Manual admission has no minimum context-size floor and does not
change idle scheduling.

For host mode, the latest attributed `usage-observed.promptCache` supplies
`lastUseAtMs` and optional `ttlMs`. A clock without a lifetime is useful when the
person chooses a cache window; an override replaces the detected lifetime.
Missing clock remains ineligible even with an override. The host owns the single
Session timer, its fire-time idle decision and `compact({ trigger: 'idle' })`
admission; plugins own only the native operation and its lifecycle evidence.
There is no plugin timer, polling, restart re-arm or retry.

Codex App Server, Pi RPC and OpenCode server map live turn start and non-model
item completion into the public SDK's `resolvePromptCacheLastUseAtMs` helper.
It selects the last non-model item's completion, otherwise turn start; model
completion, usage receipt and historical accounting recovery are not request
clocks. Claude uses its observed native request-start clock directly. Lifetimes
come from the canonical vendor facts only when the route/request evidence makes
them applicable. Codex's GPT-5.6+ lifetime additionally requires a positive live
probe for the route in use. The 2026-11-01 installed-native probe retained the
measured prefix after about 25 minutes on `chatgpt` authentication, native
`modelProvider: openai`, and effective model `gpt-6.1-sol`; API and compatible
routes were not exercised. The recipe and sanitized evidence pointers are in
[the approved research](../.project/plans/2026-11-01-idle-compaction/research/PLUGINS.md#11-codex-actual-route-cache-probe-recipe).

Claude SDK controls resume the existing native Session through the same launch
options as a turn. Their owned query publishes compaction evidence, without
acquiring foreground turn ownership. A matching main-chain `message_start`
supplies its usage clock; replay, sidechains and result totals cannot refresh it.
Claude unified terminal instead delegates idle scheduling to Claude Code and
retains its existing large-session resume choice. Both selected modes default
to enabled at 200,000 tokens; only SDK host mode honors a cache-window override.

These three host integrations are default-off. Codex's default minimum is
180,000 tokens; Pi/OpenCode's proposed minimum is 100,000. OpenCode ACP and the
other surveyed ACP Agents gain no idle capability merely by sharing usage or
transcript readers. Finite Execution Runs have no persistent Session idle flow.

The canonical compaction event projector folds lifecycle events into one row.
The shared attention classifier makes only idle-origin compaction quiet across
plain and encrypted Sessions: no unread, meaningful list activity, foreground
turn or ready/push notification. Measured before/after counts remain optional;
Codex, Pi and OpenCode currently have no characterized measured pair. Coach
cache-expiry diagnosis and remedies are deferred. This section describes the
unreleased development contract, not loaded-runtime or release certification.

## ACP model-selection intent (0.3 development source)

The host projects qualified user/Action model intent as
`configuration.model.selectionSource: 'explicit'`; inherited or unqualified
state remains `inherited`, including omitted historical provenance. The generic
ACP configuration owner applies standalone route controls before model selection.
An inherited unlisted startup choice clears to the native default; an
already-current custom model remains selected. A custom Agent definition can set
`allowExplicitUnlistedModels: true` to forward explicit unlisted choices for native
acceptance or visible refusal. FX uses this policy; the host does not duplicate
its route-specific model validation. Interactive Sessions and Execution Runs use
the same ACP owner. See the [ACP author guide](../apps/docs/content/docs/plugins/agent-runtimes/acp.mdx#configuration-catalogs).

## Shared-Machine runner and payload custody

The daemon and trusted Session runner retain transport, encryption and lifecycle
authority. Agent payloads, requester-selected commands and third-party stdio MCP
servers are untrusted execution; separating their OS identity does not move the
trusted runner. The existing host Exec identity finalizer owns that decision.
Session birth attribution survives resume/recovery; a viewer, editor or approver
does not rebind the Session's execution identity. Missing historical attribution
requires explicit recovery rather than adoption as the custodian or latest actor.

In the unreleased 0.3 MI-1 work, non-owner terminal/raw execution/MCP and
filesystem deputies must consume the same verified requester authority or refuse
before effects. Only the authenticated present Machine custodian may use the
host-issued custodian-terminal recovery path. Agent context, including copied
owner Session MCP context, cannot establish present-person authority. Filesystem
and transfer effects retain their existing path/byte owners rather than gaining
authority from a Session-selected root.

MI-1's shared `happier-agent` user includes the owner's isolated Agent. Peers can
copy selected credentials, Direct-delivered keys and readable Session context;
socket ACLs plus a bearer do not distinguish Accounts sharing that user. This
step separates daemon-private source custody, not all Account material. The
Machine owner can inspect material delivered there even after MI-2 introduces
separate requester users/private checkouts. Native readiness, physical process
custody and the composed Linux journey are not established by registration,
desired enablement or a typed refusal. See [CLI architecture](cli-architecture.md#shared-machine-execution-and-filesystem-custody-unreleased-03).

MI-2 development preserves that host/Agent split and consumes the same admitted
requester through member provisioning, materialization and native launch. Its
ensure-on-use is pre-payload, not a new Session admission or automatic retry.
Session birth identity survives continuation; open-ended access closes on
revocation, while admitted finite work reaches its natural boundary. Native
retirement must not mistake an idle hosted Session or an empty PID map for
confirmed private-resource cleanup. These are development contracts, not a
claim that the pending composed native/security gates have passed.

A new Session start admits the requester's Machine authority once; preparation
and nested readers do not re-admit that start. Machine revocation refuses the
next start, while Home still authorizes each server call against its own Account
and authentication facts. Protected credential custody retains its post-binding
verification until runner exit on the first refused Home call is established;
the existing access-loss cleanup remains responsible for live-work retirement.

## Session input and inline references

In a Direct Session, the native Agent transcript is authoritative on the
computer. Home holds new inputs in Pending until delivery and keeps Session
metadata. The native transcript and attached Run messages stay on the
computer. An attached Run keeps its own result, separate from the Session
transcript.

In 0.3 development, native Action schema and options discovery use the native
executor; contributed Action metadata uses the plugin placement owner. Session
send preserves an explicit Session-input rejection code as a `rejected` domain
result, including a schema refusal before dispatch. An unanswered transport call
can still settle `outcomeUnknown`. Triage links the created Session before its
one idempotent input admission; it does not put the receipt in spawn initial input.

The 0.3 development `session.input.handoff` Action uses Protocol's shared Session
destination and input runner. Native hosts and the SDK consume that owner for
existing destinations, configured creation and send; an explicit New choice
enters ordinary Session authoring. A configured Start takes its authored content
from the handoff input and rejects `spawn.initialInput` before creating a Session.
Source adapters retain their content, saved configuration and source
relationships, including linking before delivery.
Native child Action failures and approval results remain visible. Composer
effects require a mounted client port; editable evidence preview remains under
implementation and composed validation.

Image admission is a concrete dispatcher fact, published in owner metadata at
`agentRuntimeCapabilitiesV1.backend.session.media.acceptsImageInput.supported`.
ACP publishes its negotiated image-prompt support. Claude publishes support for
the SDK transport and refusal for its terminal text transport; Codex's native
app-server declares support. Catalog defaults do not supply this fact. The UI's
`sessionImageInputAvailability` owner serves both compact Session chooser rows
and composer image attachment options. An absent publication keeps those options
available; the dispatcher's typed refusal remains authoritative at Send.

The composer persists token-bearing text. Protocol's
[`inlineReferenceTokenV1.ts`](../packages/protocol/src/runtime/input/inlineReferenceTokenV1.ts)
owns `[label](happier-ref:<scheme>:<opaque>)`: the destination is the existing
percent-encoded MentionRef identity, and the nonempty label folds line breaks
to spaces and escapes `\`, `[` and `]`. The prefix is exported once as
`INLINE_REFERENCE_HREF_PREFIX_V1`. Labels are advisory presentation; tokens
do not create identity. A draft chip requires a matching typed reference range;
a message chip requires a matching envelope mention or attachment record.
Unbound tokens project to their label as plain text.

[`renderSessionInputContextPromptV1`](../packages/protocol/src/sessions/messages/sessionInputPromptContextV1.ts)
owns prompt composition. Its `references` input feeds
[`projectSessionInputReferencesV1`](../packages/protocol/src/sessions/messages/sessionInputReferenceProjectionV1.ts),
which rewrites tokens in place and renders one `<happier_references v="1">`
block for the distinct selected references. Ordinary input places that block
before the user text; `userTextPlacement: 'beforeContext'` preserves a native
command's first-line grammar while applying the same projection. Provenance,
browser and Discussion context retain their separate meanings and blocks.

| Bound reference | Readable marker |
| --- | --- |
| Dispatched image | `[Image #N]` |
| Other uploaded file or composer attachment | `[File: name]` |
| Uploaded directory | `[Folder: name]` |
| Workspace file or folder | `@path` or `@path/`, quoted when needed |
| Session | `@Session "label"` |
| Skill or vendor plugin | `$name` or `@name` |
| Workflow or widget | `@Workflow "label"` or `@Widget "label"` |
| Contributed reference | Its trigger and resolved label |

The CLI's
[`resolveStructuredInputProviderContext`](../apps/cli/src/agent/runtime/turns/resolveStructuredInputProviderContext.ts)
builds reference facts after finalizing dispatched image order. Image numbers
are derived by id from that order and never persisted. Upload descriptors in
`attachments.v1` and structured image inputs carry the tray id; contributed
attachments use their existing `instanceId`. An attachment retained after its
chip is deleted remains in the block without an in-text marker.

In 0.3 development, the Plugin SDK's
[`verifiedInputImages`](../packages/plugin-sdk/src/agentRuntime/verifiedInputImages.ts)
admits image references and resolves the full batch through the host's
Session-scoped verifier. ACP uses that result for both new turns and steers,
and refuses images when the Agent has no image support.
Codex App Server verifies the file again at dispatch even when the Message
already admitted the upload. A verified upload retains the native
`localImage` path. Browser screenshots use the verified data URL.
These paths return the non-retryable `browser_media_unavailable` diagnostic
before sending the prompt when an image reference fails verification.

Session entries carry an id and read-with-a-tool guidance, never pasted
transcripts. Workflow and widget entries use current send-time identity/title
resolution and a read Action when one exists; unavailable references are data,
not a failed send. Contributed context is escaped as data. Existing resolved
context budgets remain in force; replay reservation measures the bounded
reference portion in UTF-16 units. Upload listings remain outside that budget.

New writes use this single projection rather than appending an upload listing
to message text. The [legacy reader](compatibility.md#composer-inline-references-03-development)
preserves 0.2-created messages and normalizes positioned legacy drafts.
[`messageStructuredReferences.ts`](../apps/ui/sources/components/sessions/transcript/references/messageStructuredReferences.ts)
owns inline bindings, legacy row entries and image numbers; its path scan
excludes inline-token ranges. Human readers share
[`messageDisplayText.ts`](../apps/ui/sources/components/sessions/transcript/messageDisplayText.ts),
while only the bound Markdown renderer consumes token-bearing source.

In 0.3 development source, transcript passage **Quote** appends ordinary fenced
text through the mounted Composer transaction Action. **Annotate** instead adds
the first-party `happier.app-context/transcript-annotation` attachment, containing
the exact quote, note and committed `SessionMessageRefV1`. Both target the current
Session draft independently of the source message's identity; neither submits.
Several notes can reference the same message. The contribution's preview edits
the note through the same revision-bound attachment transaction owner, and normal
submission snapshot/accepted-input custody owns sending and clearing it.

The app-context dispatch resolver supplies the quote as escaped data and the note
as the user's comment in the existing `happier_references` block. Only quote and
note reach the model; source identity stays in attachment/navigation metadata.
Sent-message presentation reads
only the admitted quote excerpt, note excerpt and optional typed source link in
attachment presentation facts; it never resolves historical plugin values.
Web uses the transcript selection control; native prose exposes OS selection-menu
actions through Markdown. Uncommitted, streaming, thinking, discarded and
read-only sources are excluded. While a queued message is being edited, the
ordinary Session draft stays available to its background document owner but is
not a mounted presentation target for Quote or Annotate.

## Discussion input and answer lifecycle

In 0.3 development, a committed Discussion question enters the existing Follow
and Pending owners, not a separate Agent runner or delivery queue. Its exact
question, participant and `throughSeq` cutoff travel with protected input
custody into the host turn witness. Injected context and bounded Discussion
reads use that cutoff; this does not erase a native continuation's prior history.

Attachment hydration consumes that same protected source, not a new queue or Agent
plugin API. `readDiscussionInputMessages` supplies the exact original and admitted
ancestors; `materializeDiscussionInputAttachments` opens only their qualified Home
leaves with the Discussion key. The target-neutral `materializeSessionAttachments`
uses the receiving Session's existing encrypted upload/folder-finalization owner
and real issued handles before ordinary structured-file/native-image projection.
No path string supplied by Discussion content becomes local filesystem authority.
Final normal and steer dispatch share this preparation and the incumbent Pending
readmission before/after its asynchronous work. Missing sources, keys or issuance
produce `discussion_attachment_preparation_unavailable`; no attachment-bearing
original is silently downgraded to text. Source tests and loaded Home/runtime
validation remain separate evidence.

The existing Session reply owner arbitrates an explicit reply against the exact
turn's final-result fallback. The Discussion append transaction commits the
publication and settles that original together; a committed explicit reply
suppresses later fallback, including after a lost acknowledgement. Watch-policy
final outcomes are released without automatic Discussion publication. A private
draft instead hands off to the existing person-only Action review: publication
rechecks the approved body and current access; Decline settles the original
without posting. See [Discussion provenance and answer custody](session-collaboration.md#discussion-provenance)
for those owners, policy/review details and current integration limits, and
[Pending delivery](pending-delivery.md#live-runner-wake-up-recovery-development)
for receipt readmission and withdrawal. These are development-source contracts,
not a claim that every native or loaded-runtime journey is verified.

## Session and turn lifecycle

In 0.3 development source, native `runtime-ended` evidence is admitted even when
a turn or accepted delivery remains pending. The host turn lifecycle settles its
exact active turn as failed through the existing failure publication path,
preserving the native diagnostic or using `provider_runtime_ended` when absent.
An idle runtime end does not manufacture a turn, and post-end events stay fenced.
The host's existing completion owner also rejects unfinished turn waiters on
runtime end, preserving the native failure without another deadline.

The host checks the first reported provider Session identity against an explicit
resume target. After that match, a provider-reported rekey within the same Happier
Session replaces the retained resume identity and reaches the existing runtime
subscribers. Claude `/clear` uses this path; Claude's durable transcript evidence
still owns when its new native identity is resumable. Run recovery applies the
same first-identity rule separately to each replacement runtime.

In 0.3 development source, Claude transcript identity readers prefer the native
JSONL `sessionId` over an embedded SDK `session_id`, which can retain the prior
conversation after `/clear`; SDK-only records still use `session_id`.

In 0.3 development source, the native host ingress validates canonical runtime
events once before Session consumers receive the typed event. The Session loop,
stateful transcript projector, turn lifecycle, terminal adapter and checkpoint
observer consume that admitted value. Independent raw transcript replay and ACP
publication retain their own ingress admission. Strict event grammar and the
containing event/send byte envelopes remain; input text, committed transcript
text and file-edit content have no smaller candidate-only quota.

In 0.3 development source, native silence does not schedule diagnostics or
establish a stalled, failed or completed turn. The host consumes actual native
progress, waiting and terminal facts; computer presence remains a separate
authority. Interactive Sessions and finite or detached Runs have no native
silence watcher.

A failed historical Turn remains terminal when a later begin or completion
repeats its native Agent and turn identity. Matching identifiers and a newer
timestamp do not establish recovery. A newly admitted Turn can progress and
complete normally; exact late transcript annotations retain their existing
terminal-state rules.

In 0.3 development source, standard ACP `session_info_update` notifications
reach the host independently of an active prompt turn, including during Session
opening. A nonblank native title seeds an untitled Session through the canonical
`display.title` metadata binding. The host skips echoed Happier title
instructions, including truncated previews of framed prompts. A stored echo
leaves the Session eligible for its first usable title from an Agent or native
session info. A valid native `updatedAt` is retained as the title timestamp. The existing
`preserveExistingValue` policy keeps any established
title, including a person's rename, and repeated native info does not publish
timestamp-only title changes. Explicit Rename and `session.title.set` continue
to replace the title through the same binding. Execution Runs have no interactive
Session title target.

In 0.3 development source, a correlated JSON-RPC application-error response to
Codex's first `thread/start` or `turn/start`, before provider effects or acceptance, settles input custody
as a nonretryable refusal. The SDK's `exec/protocol-clients` outcome owner keeps
the numeric provider code, request method and message class without publishing
provider prose or payloads. Codex retains model-entitlement refusal semantics;
its structured `input_too_large` response becomes `provider_input_too_large`
with provider-stated character counts. Happier mirrors Codex's native Unicode-scalar
text bound for preflight without adding another input cap or truncation; native
refusal remains authoritative.
Other application refusals use `provider_request_rejected`. Transport loss,
timeouts and errors after observed provider effects retain unknown custody.
Structured image/skill invalid-parameter refusals retain their existing
unsupported-input diagnostic and the same safe provider response identity;
for a new turn, provider-stated size evidence takes precedence. Neither refusal retries as text.
New-turn lifecycle reaches the host only after input acceptance, including when
an attempted send fails. Steers target an already accepted turn, whose output
continues even if the steer input is refused or its custody is unknown.
A refused turn joins its existing quota-evidence
settlement before admission releases that buffer or the host disposes the
runtime. The host turn invariant remains the admission authority.

In 0.3 development source, Claude accepts an SDK prompt from the exact native
`command_lifecycle` started receipt for its submitted UUID. For a brokered Team
credential, the host exposes `activeInput.awaitTurnPublication` from the admitted
credential delivery mode. Both Claude SDK and Unified Terminal await that port
at native `UserPromptSubmit`, before generation. The existing durable outbox
supplies the exact Home acknowledgement: an applied begin releases the effect;
a settled refusal or failed publication explicitly stops that input. Local
journal custody still releases ordinary lifecycle work. Direct credentials do
not install this broker publication barrier.

Claude's failure projection retains an existing typed `failureCause` through the
Protocol runtime-issue reader, shared with host and Codex consumers. Public
runtime diagnostics retain closed cause fields and omit provider error prose;
the existing diagnostic sanitizer remains responsible for sensitive previews.

Codex's native failure reader recognizes an upstream JSON `model_not_found`
code even when app-server flattens the envelope into its error message. The
existing `provider_model_not_found` diagnostic asks the person to choose another
model without forwarding upstream prose. This development behavior does not
infer account entitlement or a later HTTP 503's cause from that earlier refusal.

A structured Codex app-server HTTP 401 without a Connected Account selection
uses the existing `provider_endpoint_auth_required` code in the Session issue
and Execution Run error. The native failure asks the person to sign in to Codex
or choose a Codex account. Connected selections retain account-auth recovery;
specific refresh and workspace-routing evidence keeps its classification.
Protocol's `readSessionRuntimeIssueNativeAuthAgentId` owns the native-auth
discriminator shared by the CLI issue classifier, failure transcript formatter
and UI presenter. Stored previews and message text retain the sign-in guidance
for text-only readers; real Provider credential failures keep Provider guidance.
The host writes one visible diagnostic per failed turn beside its non-rendering
lifecycle marker, whose receipt still anchors the failed turn's history.
This is development-source behavior. It adds no launch-time credential-file
gate: native environment keys and custom Provider configurations still launch.

In 0.3 development, finite Codex Execution Runs disable native
`features.unbounded_connection_retries` when starting or resuming a thread.
Session-owned Runs carry their existing Run id in the host-created
`context.session.executionRunId`, including retained conversations; their
native events keep the Session identity. Detached Runs supply the Run id
directly. Both reach the same thread-config owner. Interactive Session
contexts omit the Run id. The existing runtime debug log records only the
thread request method, whether it belongs to a Run, and the presence and boolean
value of this retry override, including permission-fallback requests.
Codex owns the configured stream retry count, transport fallback and server
retry advice; Happier adds no turn deadline. Interactive Sessions retain their
native connection retry policy. An app-server `error`, including one with
`willRetry: false`, remains diagnostic: only the matching terminal turn event
or proven process loss releases ownership and publishes the typed failure.

In 0.3 development, an Agent's correlated retry notification adds bounded
`retry` evidence to `turn-progress`: a positive attempt count and a closed reason,
never native error prose. The host turn lifecycle alone projects the current
`retrying` phase through registered `runtime.turnProgress` into shared-only
`sessionTurnProgressV1` metadata, so owners and shared editors read the same fact.
Repeated evidence does not republish unchanged phase state. Matching foreground
output or ordinary progress clears it, as do terminal evidence and Stop; a native
turn-id observation alone is not recovery. This is visibility, not a retry budget
or a new turn-settlement authority. Agents without a concrete retry signal do not
manufacture one. The existing activity/phase presenter owns visible copy: “Can’t
reach” with the Agent's name for `connection_failed` and `server_error`, “Trying
again” for the rest.

ACP Agents can supply retry evidence through a Session update or the current
turn's extension context. FX reports live recovery through
`session_info_update`. When its codec recognizes retry evidence on the opened
native Session while the current prompt is in flight, the ACP host accepts
that input and publishes the Turn with retry progress even before
`session/prompt` replies. Recovery clears and replayed updates cannot establish
prompt custody. The native response or explicit Stop settles the Turn. The ACP
host matches extension evidence to the active native Session and buffers it
until the turn is admitted. Oh My Pi
19.4.10 supplies the attempt through `_omp/retry/start` and clears it with
`_omp/retry/end`. Its extension adapter reads the native notification fields and
passes only the normalized retry fact.

Startup model-intent reconciliation preserves a recognized closed refusal code
through runner diagnostics and the Session issue. Other failed transition results
use `agent_startup_model_reconciliation_failed`; their phase is recorded as failed.
Unrecognized transition prose is not copied into the startup failure.

In 0.3 development, ACP startup Errors retain the numeric request code and a
strict diagnostic carrying the sanitized provider message. The generic Session
construction failure path feeds its accepted failure through the same
[`runtimeFailureTranscript`](../apps/cli/src/agent/runtime/session/transcripts/runtimeFailureTranscript.ts)
writer used for turn failures, so the existing transcript failure row receives
the reason even when no assistant output was produced. Typed native refusals
that precede input admission retain their existing no-synthetic-turn path.
Successful recovery from a named MCP startup failure publishes a normal Session
capability notice through the existing durable transcript service. Neither path
adds a rendering primitive or a second lifecycle owner.

After the native Session factory confirms open, the host publishes `session_opened`
through the existing durable turn-mutation owner before entering the Session loop.
Home clears an older closed startup issue from `Session.lastRuntimeIssue` without
allocating a new turn or changing the failed historical `SessionTurn`. The existing
`latestTurnStatusObservedAt` frontier advances with that resolution, so a late
heartbeat cannot restore the old issue. Non-startup issues and newer failures remain
unresolved. Failed local publication custody preserves the opened runtime, following
the existing lifecycle publication contract; accepted mutations use the durable
outbox's retry owner. This is an unreleased 0.3 contract under the all-component direct cut;
the strict V1 mutation envelope is unchanged and gains this host lifecycle arm.

In 0.3 development, Session heartbeats record liveness only. Canonical turn
mutations commit the turn and its Session projection together; a heartbeat does
not reread historical turns or repair that projection.

Codex app-server can finish a native turn while an already-started tool is still running. The
host records the missing result truthfully. A later result for that exact native
thread, turn and known tool call corrects the same transcript row through the
existing source-timestamp and Message revision owner. It does not reopen the
completed turn or admit another input. Unknown calls, foreign threads and
duplicate completions cannot introduce another tool effect.

Session awareness keeps a completed foreground Turn separate from continuing background work.
`projectSessionAwarenessOperationalV1` suppresses operational readiness while the Session has
runtime jobs, working managed Sessions or a provider-reported scheduled wake before its deadline.
The runtime activity revision carries the scheduled wake with the same tuple on Session detail,
list and live updates. `readSessionAwarenessWorkStatusV1` maps held work to Working.

Home uses the same operational verdict to settle Follow-once and to let the owner runtime publish
the Finished marker for the exact successful Turn. A failed Turn follows the failure path even
while managed Sessions continue. A scheduled wake that silently expires stops counting toward
Working when the status is read. Delivery waits for a lifecycle observation. A confirmed provider
exit records the wake outcome in the same Activity revision. Exit code zero without a signal
settles the wake as Stopped. A non-zero exit or signal settles it as Failed. Home uses the existing
failure delivery policy and places the interruption in Inbox attention while keeping the completed
foreground Turn in history. Explicit publisher close also settles a retained wake as Stopped.
The Session-list presentation owner composes these facts with the Account's
`sessionListBackgroundWorkAttentionModeV1`: show a blue center dot on the working indicator for unread replies
(default), show unread status within Working, or temporarily move unread replies to Needs
attention. Reading returns the latter two to working presentation while work continues.
This preference never changes the Protocol-owned personal attention, read cursor, Follow or
access facts. Legacy owner rows translate their existing completion/read evidence before
using the same presentation policy.

Session capability edits converge through the host's
[`capabilitySelectionSynchronizer`](../apps/cli/src/agent/runtime/capabilitySelectionSynchronizer.ts).
It observes the canonical desired selection and applied metadata baselines plus
skill and MCP rules published through the host's captured Account subscription. MCP
observation retains the launch resolver's realpath, Project, Agent and plugin-item
context and its resolved server-selection baseline; it does not substitute a later
catalog for the launch decision. The
Session client's content-free `account-change` ingress and change-feed recovery
refresh the MCP and prompt-library catalogs for the admitted Home and captured
Account lifetime. The foreground Session's demanded Active Account MCP catalog
and an invocation-only Execution Run's captured MCP catalog retain their own
existing hydration owners; refreshing the Run holder does not refresh the
foreground Session's rules. They join the existing in-flight hydration and re-observe rows
after an invalidation. Refreshed rules reach the same synchronizer as Session
selection edits. The Protocol resolver compares effective selections after
Session overrides, so unrelated and overridden rule changes do not apply. The startup rule observation
remains the baseline until native acknowledgement or restart; an unavailable
rules read never becomes an empty rule set. Skills admission demands an absent or loading prompt-library catalog
through the existing captured Account hydrator. An in-flight observation is
not a completed unavailable read: admission must retain the resolved rule
context so later Account wakes can compare Machine and Project rule changes.
Completed unavailable reads retain their typed failure and do not become retries.
Skill delivery resolves referenced candidates from Reach rules and Session
overrides, then opens only selected Artifact bodies through the shared skill-plan
preparer. Startup, Session-owned Runs and live reapply do not enumerate unrelated
Account Artifacts. Machine previews still supply a complete choice inventory to
that same preparer; library listing and cache collection retain their inventory owners.
In 0.3 development, daemon folder materialization correlates the supplied Session
id with its host process through the shared Session correlation owner. Several
Sessions may share a PID; the PID alone cannot select their skill delivery.
Built-in skills use this same delivery path. Their content is bundled, but a
delivery failure still makes them unavailable. The daemon returns a closed
materialization cause, which the client preserves in the Session capability
notice rather than replacing it with the generic `skills_unavailable` code.
An exact Artifact read confirming absence makes retained skill rules and Session
includes inert: the deleted skill is not delivered and emits no load warning.
Read failures and malformed existing content remain unavailable; a readable
Artifact title supplies the warning's name when its skill content cannot be read.
The synchronizer waits for a settled turn and uses P3's `reapplySessionSkills` for declared library-skill
live reload. Native-skill overlay changes and MCP changes use the daemon's existing
restart-with-resume owner with reason `capability_selection_change` and
`force_current_cli`; they never create a fresh conversation as a fallback.
Turn/approval busy refusals wait for the next settled turn.
Capability replacement, runtime refresh and planned Connected Service switches
share the daemon's final replacement gate. It closes Run Start, Ensure and
Ensure-or-Start admission, including aliases declared by their canonical Actions,
at the receiving Session RPC owner and joins requests
already received, including authorization and cleanup before a public Run exists.
The same gate then rechecks child and foreground activity, captures the departing
process tree and verifies process identity before signalling. Creation cannot
enter during those asynchronous checks. Unrelated long-lived readers do not hold
the drain. A creation received during the hold waits under its own cancellation
lifetime without joining the already-received creation drain. Cancellation
retains typed `noRunCreated` evidence through local and transported dispatch.
Initial work admitted by Start remains active while Pending prepares its first
native input, even after the runtime address exists; that preparation cannot look
like an idle retained conversation to the replacement gate.
Before Start reaches the runner, a Session-targeted Machine Action can still be
preparing evidence or awaiting its acknowledgement. The receiving Action adapter
adds its Session and Action ids to the RPC owner's existing active execution
record. The daemon's same replacement activity projection consumes those records
through request cleanup. Read Actions and effects targeting another Session do
not block replacement; the refresh Action itself is excluded from its own check.
Native turn completion also remains active while the host publishes its result.
A profile-authored next part, including review narration, retains that activity
through preparation and Pending admission until the native Agent accepts it or
the host receives a definite refusal. Completed idle results remain replaceable.
The admission hold remains an in-flight private RPC
request after a separate readiness response. Existing request cancellation and
transport retirement reopen admission, without a release-message dependency or
an expiry timer. A clustered room broadcast can lose cancellation without
disconnecting the receiver. When creation encounters a closed gate, or a new
restart attempt encounters an older hold, the receiver checks that exact PID
and attempt through the existing authenticated local daemon control channel.
Only a definite retired result releases the hold; an unreadable daemon leaves
admission closed. The waiting creation registers its cancellation and existing
deadline before this read. Each read follows both that caller and the hold's
lifetime; a cancelled or disconnected creation settles as `noRunCreated`
without entering its handler or releasing an independently live hold. The daemon
retains the attempt's existing request signal on its tracked runner, without
persistence, polling or an expiry timer.
A signalled runner keeps the hold through retirement; normal
completion of the Connected Service deferral callback does not release it. The daemon
refuses to signal if that live request is lost during its final checks. The exact
runner PID and attempt pair readiness with its own hold; a delayed older request
cannot release or authorize another attempt.
An older runner without this operation returns `restart_admission_unsupported`
with the existing Stop-and-Resume recovery, rather than indefinite activity deferral;
security-driven request-auth source cutover retains its interrupting path.
Missing resume evidence
or a launch mode requiring a person's restart leaves the selection pending, with
an apply-status projection rather than a queue or timer. Effective skill- and MCP-rule
changes publish that same projection with `source: 'rules'` before waiting for
settlement or native acknowledgement, so unchanged Session overrides cannot hide
the pending change. The one composer notice reads this status as well as explicit
selection markers, using the admitted Agent timing even before the sheet is opened.
Actual startup
or native acknowledgement clears it, and restoring the effective baseline
withdraws the refusal without reload. Attach preserves the applied baseline;
actual startup application or live-reload acknowledgement
clears the corresponding pending marker, as does restoring the known applied
selection through Undo. Positive skill or MCP launch resolution takes precedence
over an earlier runner's retained rule-pending notice, preventing repeated
replacement before the first input. An attach's current-rule read alone cannot
acknowledge that notice. Explicit current terminal/Windows-hosted launch facts
take precedence over a retained daemon projection when deciding manual restart.
Host publication records the admitted
Agent's resume/live-reload facts in `agentRuntimeCapabilitiesV1.capabilitySelection`
so clients can decide timing without a live Machine round trip. Initial facts use
the descriptor returned by the admitted native factory, retained through host
identity decoration; launch options can predate that concrete runtime choice.
Daemon-started runners resolve these facts from their admitted retained Agent
catalog entry after native-source preparation. The retained leaf projects the
same experimental-resume predicate as the ordinary executable catalog, and
retires it on disposal; a process-global catalog cannot supply a different
generation's resume decision. Codex app-server therefore keeps its declared
experimental resume support for capability changes, while unsupported native
runtime choices continue to fail closed.
These source paths
still require the program's composed live journey before certification.

In 0.3 development source, Session input routing uses Pending's committed
`runtimeMachineTarget` through `readCurrentCommittedSessionInputMachineTargetInTx`.
Input can therefore reach its existing custody while a planned replacement has
no live publisher socket. Archive, Account access and current Machine installation
checks still apply. Runtime effects continue to require a current publisher.
If an admitted Session runtime effect has no current publisher, the existing
RPC classifier returns `target_unavailable`; a current publisher lacking the
method still returns `RPC_METHOD_NOT_AVAILABLE`. A submitted mutation whose
publisher disappears retains `RPC_OUTCOME_UNKNOWN`, not a retryable absence.
When the send requests Resume, the daemon consults the existing intended-respawn
state and signaled-restart PID set for that exact Session, after requester
validation. A pending replacement retains launch ownership; the replacement
consumes the canonical Pending row under its existing local-id deduplication.
This adds no input queue, retry, timer or restart state.

For app Resume in this development source, an issued Machine RPC whose outcome
cannot be confirmed retains `RPC_OUTCOME_UNKNOWN` through the existing Resume
result and `session.open` Action. The shared alert presents **Outcome unknown**
with check-before-retrying guidance and optional technical details. It neither
retries automatically nor claims success from a Ready projection or a completed
native turn; those facts do not establish that the outer RPC reply arrived.

The foreground Pending consumer honours the materialization owner's retry delay
for the same retained claim until settlement or caller cancellation. Repeated
uncertain acknowledgements do not exhaust a separate consumer retry allowance
or require a new Pending event. Results without a retry hint still wait for the
existing queue, metadata or connection wake; input is never enqueued again to
recover a lost settlement receipt. This is 0.3 development-source behavior.

Protected Session inputs re-enter that same Pending admission owner after host
prompt preparation and checkpoint scheduling (or capture for runtimes without
pre-effect tool interception), immediately before a new turn or in-flight
steer reaches the native Agent. A local queue copy or committed user transcript
row does not authorize dispatch after the Pending input is discarded. The host
refuses native delivery when admission is rejected, held or unavailable.
Protected originals retain independent
queue entries so one cancellation cannot reject a valid peer. This applies to
bundled and installed Agents; context-only host inputs retain their existing
separate admission owner.

In 0.3 development, a definitive attachment refusal during foreground prompt
preparation settles the exact Pending input as `attachment_unavailable` before
native dispatch. The input remains visible as undelivered, and the next queued
input can advance. A retryable preparation failure keeps its recovery path.

The host's native foreground assistant projection waits for Home acknowledgement
before publishing terminal Turn anchors. The lifecycle joins the exact input's
existing Pending settlement attempt before reading acknowledged user sequences,
and retains the transcript writer's acknowledged assistant sequence in the
ordered per-turn projection. The bounded notification-preview snapshot is not
terminal-anchor authority; clearing it cannot discard a committed reply. A
foreground turn that emitted text but has no acknowledged reply sequence fails
transcript custody instead of publishing a successful empty result. Workflow
readers keep missing text in result-unavailable attention; an explicit pass
retains its distinct no-answer outcome. Recovery publishes that same attention
on the original invocation without advancing the Workflow or settling its input
custody; an outstanding Stop remains pending until its own outcome is known.
A settled attempt alone is not commit
evidence. The Session client keeps the existing
outbox and close/cancellation lifetimes; sidechain output retains its own path.
The [Session result reader](pending-delivery.md#correlated-session-answers-03-development)
owns observation of retained turns with incomplete anchors.

In 0.3 development, the Claude Agent SDK Session keeps the accepted foreground
Turn open when a native success arrives with an unsettled background Agent
launched by that Turn. The progress reply stays in the transcript. The SDK
consumes the task notification and the final response on the same query so Home
can anchor the accepted input to that response. Process exit before that final
response follows the existing typed turn-failure path.

A host-proven native-mode startup refusal uses that same exact-input outcome
owner in 0.3 development source. Session creation can be acknowledged before its
caller offers the first input, so the failed host keeps its existing Pending
consumer available until ordinary Stop. Later originals receive the terminal
pre-effect refusal; no native prompt, Ready event or successful startup hook runs.
The Session startup observation budget counts webhook and native preparation
time, excluding time awaiting the original Action's human Project setup review.
That same review continuation retains the operation and worker reservation;
resuming it continues native open and initial input without replaying startup.
Cancellation still terminates that original operation and releases preparation.
The native-open owner records a refused outcome through its existing runner
attestation before entering that resident refusal path. The daemon observes it
under the same exact runner and Agent-source custody as a committed open; it
never projects refusal as a successful native open. A cold Session startup
refusal does not allocate a synthetic Turn: no input has been admitted, and
the startup operation and exact Pending outcome retain its typed failure.
Other construction failures that publish a diagnostic Turn serialize its begin
and terminal mutations through the same lifecycle owner, including before
daemon turn-marker callbacks exist. A cold Session startup
operation retires the runner it spawned through the daemon's normal Stop owner
before reporting that original failure; it does not wait for a person to Stop.
The observation retains that exact tracked runner and its copied birth identity
for Stop's existing exact-runner selection. A replacement of the same Session
does not inherit the refused runner's cleanup or Stop mark. Failed or incomplete
retirement still reports the original typed startup refusal.
Workflow consumes the failed operation before offering its first input. Native
fork retains its existing child-retirement scope. A refused host without an
observed startup operation retains the late-input consumer described above.
Mode availability is checked before committing successful native-open attestation,
including when the plugin returns a Session before the host refuses its mode.
Plugins that apply configuration during native open publish their observed mode
inventory first. During open, the host checks that publication through its
canonical mode assertion without interrupting construction. A completed open
uses the final inventory and accepted current mode; a mode-specific failed open
uses the latest observed availability evidence from that attempt, retained across
producer cleanup. Later valid current-mode facts clear earlier refusal evidence.
A public error code without matching evidence retains ordinary cleanup.

A runner that cannot write its Session's owner metadata sends its active model
and Provider binding through the owner runtime facts channel. The daemon seals
them with the admitted Account material, through the same model-facts owner an
ordinary runner uses. The model transition waits for that publication and keeps
its typed reconciliation outcome if it fails.

A changed Role or Session note takes the same channel. When nobody on that Machine
can open the owner's record, as for an encrypted person's Session on somebody
else's Machine, the runner follows the Role and answers
`session_role_saved_by_requester`. The person's own App or CLI then saves the edit
in the owner's record and only then reports success. A caller that can't save it
gets `session_role_not_saved`.

The model works the same way there: the runner applies the choice, holds it for
its own process and returns it as `unsavedIntent` in the transition result. The
person's App or CLI saves it with that time and removes the field from its answer.

An Agent changes its own Session through its daemon. Where the daemon has no key to
that Session, it admits the Action and answers `session_field_saved_by_own_process`;
the Session's process then saves the field with the Session key. Without the person's
sign-in the daemon only applies the Off and Ask choices their start brought, which it
forgets when it restarts. The process then applies its own Action rules to its own
Session. The title and the Bot face are in the shared part, which this key can write.
The status note and progress go into Agent state (`sessionAgentStatusV1`), which the
Home gives only to the Session's owner. Every other field gets `session_field_not_saved`,
also the Bot mark, which keeps the person's private memory choice.

In 0.3 development, an Agent can declare `sessions.forkWorkspace: 'source'`
when its native fork retains the source workspace. Auto selects Replay for
that Agent when a managed child needs its own workspace. Native-only requests
return a typed refusal that points to Replay. Explicit path and in-place
workspaces can still take the native path when the Agent supports the cutoff.
The daemon applies the requester's Account Replay preference before creating a
Replay child, including when Auto has exhausted the native routes. The app's
fork acknowledgement uses the normal Session spawn RPC deadline. If the
acknowledgement is lost, the chooser uses the recorded fork request identity and
child lineage to reconcile the result.
Native forks observe the same attestation inside their fork owner's child
cleanup scope. The shared Project startup wrapper returns the physical child
identity to that owner, which attempts the existing Stop and archival cleanup
for a refused or exited child before reporting fork failure.
For a historical native fork, the shared Session fork Action resolves the
requested transcript sequence to a completed turn and its persisted native
checkpoint. Selecting the final assistant reply selects the entire turn. The
native SDK open receives that checkpoint, and the Action checks the exact open
receipt before publishing the turn-end cutoff in child lineage.
An ACP Agent can project its live assistant message ID into that checkpoint.
Droid CLI 1.33.0 or newer consumes the checkpoint as target metadata on its
standard ACP fork and opens the child on the same connection.
Kilo CLI 7.8.40 or newer uses its managed HTTP process only for selected forks.
The ACP composer loads the returned child over ACP. It passes only the
declared store selectors from the finalized direct launch to the managed process.
A RunAs wrapper that owns the native environment inside its launch frame does
not advertise this selected operation. Latest uses standard ACP fork.
When the caller selects a later committed user message, the shared Fork Action
cuts history immediately before that message and stores its text and source
message ID as an unsent draft in the child's owner metadata. Replay stores the
draft at child creation. A native fork saves it with the attested child lineage.

Some Agents, Claude among them, give a native fork its own file with a copy of the parent's
conversation under new row ids. The child shows those rows from its parent, so reading that file
stores only what was said since the fork: since the native open completed for the first start, and
since `forkV1.createdAtMs` afterwards. Finishing the same fork again keeps that time.
The draft is available when the child first opens, including after a headless fork.
An attested refusal carries its captured runner witness into that same cleanup
scope. Cleanup uses local exact-runner Stop even when the child has a Machine;
incomplete or throwing Stop preserves the refusal without Session-wide fallback.
The existing retained-settlement owner reoffers a failed terminal-block write on
its normal connection/materialization wakes, without redelivering input. Generic
plugin errors, generation retirement and native-resume failures retain their
normal cleanup behavior. No Pending format or public plugin error contract changes.

In 0.3 development source, Role, prompt Artifact and Session Project association
preparation classify Home read failures through the shared endpoint policy.
Network, timeout and retryable HTTP failures publish the existing
`preparation_pending` issue. During startup,
the runner exits with failure after publishing that issue and releasing its
construction resources, so the daemon's existing respawn budget can retry with
the retained initial input. Definitive Home refusals publish terminal attachment
failure instead. File diagnostics retain only endpoint classification and status;
they do not include response bodies or request credentials. Loaded-daemon
recovery still requires the program's composed live replay.

Session metadata tuple publication uses the same Home endpoint failure policy.
A retryable HTTP failure may follow a committed write: the existing tuple
coordinator accepts an exact observed result or retries an unchanged source,
within its existing attempt budget and publisher-currentness checks. If the
result remains ambiguous during construction, the host publishes
`preparation_pending` before cleanup and exits with failure so the daemon can
retry startup with the retained initial input. This applies to bundled and
external Agent plugins without a provider-specific retry path.

Bootstrap HTTP 5xx failures from Account-mode/currentness reads, Machine and
Session admission, and Session/Machine access-key lookup or binding retain their
Home evidence through the same canonical issue classifier and command reporter.
Access-key preparation also retains timeout and network failures. During runner
creation it reuses Session creation's existing retry budget and backoff. Every
attempt rejoins the same creation tag and Session/Machine tuple;
a lost binding receipt never overwrites an established key. Exhaustion preserves
the preparation failure rather than reporting that no durable Session exists.
After Session custody exists, construction publishes `preparation_pending` before
cleanup; the runner preserves a nonzero exit for existing daemon recovery.
Account-mode bootstrap does not reinterpret Home unavailability as missing keys.
Authentication and definitive client refusals retain their existing disposition;
native Provider HTTP failures are not classified as Home preparation failures.
This is 0.3 development source; loaded-runtime recovery requires a separate replay.

Account catalog hydration also distinguishes a retryable Home-currentness read
failure from missing or mismatched E2EE material. The former retains the existing
`unreachable` catalog result; no private row is opened without successful
currentness admission. Optional MCP preparation may omit that unavailable catalog
with its existing notice. Strict MCP preparation instead publishes
`preparation_pending` and exits with failure so the daemon's existing respawn
owner can retry the retained input. Actual missing material remains closed and
does not acquire this transient recovery disposition.

Metadata PATCH transport uses that mutation's caller lifetime and cancellation,
including explicit Stop intent and terminal-control retirement. The generic
Session HTTP read timeout does not shorten a metadata mutation. CLI and UI Stop
both reach the owning daemon's physical Stop owner. In development source, their
Action adapter uses the incumbent exact-Machine dispatcher, preserving admitted
requester custody for local execution and authenticated RPC for other targets.
For a paired CLI stopping its own Session on a shared Machine, the signed
requester Action relay carries the original requester and exact Session to the
installed daemon for physical Stop. The CLI owns the explicit hold.
The Stop service reads either the physical daemon receipt or a requester
executor's canonical public Stop result for that exact Session; a confirmed
public receipt is not reparsed as an unavailable daemon, and an unconfirmed
receipt remains unconfirmed. Their
Account front doors classify `session.stop` once: an omitted public `stopIntent`
means `explicit_stop`; resource surfaces declare `lifecycle_control`. Internal
Stop ports require that intent. Info and CLI Stop attempt to persist the explicit hold before
the physical operation. The explicit Stop policy gives the menu, browser and CLI
the same typed refusal for observation-only Cloud Sessions. The browser resolves
an unopened Session through its scoped Home read before writing a hold or sending
Stop. Reviewed Delete selects the observer cleanup intent for Cloud placement
and preserves the explicit Stop hold for local Sessions when deletion remains
incomplete. Runner retirement passes a host shutdown or Session disposal reason
through the SDK so an observation-only Cloud runtime can close its local stream.
The explicit Abort path sends user cancellation to the admitted turn.
When a person ends a working Session, from its own page or from Processes, the
daemon tells the Session host so (`stoppedByPerson`), next to an optional
`lifecycleStateReason`. The host records that turn's cancellation with the cause
`user`, also for an Agent that reports only that its turn was cancelled, and the
transcript shows "Stopped" to everyone who reads it. Guard, cleanup and restarts
don't say it, so their turns keep the Agent's own cause. A Run follows the same
rule (`nameTurnStoppedByPerson`) when somebody stops its turn or replaces it with
"Stop and send".
Processes, widgets, Guard, Storage holder cleanup and
Machine Runs Stop release the runner without creating or clearing a hold, so the
next ordinary message remains eligible for automatic wake under the existing
resume policy. A pre-existing hold still applies. Both Account writers use the
Protocol `buildSessionStopHoldV1` record builder. UI uses the scoped Sync metadata
tuple writer and preserves the admitted Action context; automation cannot acquire
a person's hold. A failed hold write does not prevent the existing physical Stop
owner or runner-RPC fallback from receiving the request. A confirmed Stop with a
failed hold write returns `stopped:true, holdRecorded:false, holdFailure:<code>`;
the code comes from the metadata writer's closed, payload-free failure vocabulary.
The explicit Stop operation reports failure even when physical Stop succeeds:
UI returns `success:false` with the metadata failure code and a localized retry
message; CLI and Agent Actions return that code in the failure envelope. The
physical receipt remains available alongside the hold facts, including in the
CLI failure details. When the Stop itself did not succeed (refused, requested, control unavailable,
not found, or an unconfirmed physical Stop), the Stop's own code, message and
recovery come back unchanged with `holdRecorded:false` and `holdFailure` beside
them; the hold code never replaces another Stop's typed cause. Physical-stop confirmation and hold persistence remain
separate facts. The UI's existing Stop error presenter shows the
failure instead of announcing success or advancing to Archive.
The metadata writer retains its existing retry policy; Stop adds no retry loop or
later hold scheduler. Without a recorded hold, later input may wake the Session.
Account/caller retirement and cancellation still fence physical dispatch. This adds no Account credential to restricted Session runners and no
second Follow admission guard. A lost receipt
or cancellation after emission remains uncertain and does not prove retirement.
The daemon uses the admitted runner's matching Account credentials for its own
Stop metadata and retirement, without rebuilding requester execution services.
Foreign Account custody retains its existing requester authority checks. Local
control binds preparation and metadata writes to the request connection; an
unsettled explicit Stop returns `incomplete / explicit_stop_failed` rather than
claiming that its runner retired.

In 0.3 development, Stop and archive inactivity observation follow the caller's
cancellation lifetime without a separate ten-second cutoff. They wait for the
existing Session event source, with no idle reads or repeated archive writes.
The transactional archive owner publishes only real archive-state changes:
repeating archive preserves the first timestamp, and repeating unarchive leaves
the Session and Account cursors unchanged. Tag rejoin still records its genuine
activity transition. Each new archive request retains its normal access admission.

In unreleased 0.3 source, Home's Archive transaction cancels the Session's waiting
Turns through the canonical Turn mutation writer, including when no runner is
attached. Archive retains Agent State bytes and its version in both plain and
E2EE Sessions; admin Archive authority never grants content-write authority. The
shared pending-request projection shows a structured question only while it
remains in Agent State, the Session is unarchived, and its named Turn is not
cancelled. Completion or failure of the raising Turn does not close continue-mode
or lasting questions. Unarchive therefore does not reopen Turn-bound cancelled
questions. Questions without a Turn are hidden while archived and reappear after
Unarchive. Archive settlement does not fire cancellation Automations, personal
cancelled events, or remote activity alerts. The owner's keyed runner closes cancelled-Turn
requests at its next attach or resume through the existing cancellation store,
recording `canceled` / `abort`. Observed Archive continues through the live
runner's existing cleanup.

Without a held Agent State ledger, attention flags retain Home's projected
question counts, which are zero for archived or non-running Sessions. This
summary does not fabricate answerable question details.

Admitted Follow originals retain their server-validated input admission receipt
through canonical and legacy message projections. A required original's transient
Home source-read failure uses the same pre-turn preparation wait, retaining the
exact input until recovery. Definitive Home refusals remain terminal. Optional
Follow context still omits unavailable content without turning it into required
input or a runner restart. These are 0.3 development-source contracts; loaded
original acceptance remains a separate live check.

Development question offers bind the original request's existing `currentHandler`
to the admitted Follow input. Pass-up uses the request notifier again; the source
dispatcher reads that assignment from its already-authorized AgentState snapshot
and merges the exact handler with ordinary and rule routes. An ancestor needs no
permanent Follow of the worker. An assignment-bound offer remains distinct from
an earlier generic notice of the same question, while retries of that assignment
reuse its existing input identity. Source disclosure, keys, mute, Stop and native
acceptance retain their existing owners. Hydration rechecks the exact live request
and handler before presenting its form; BasePermissionHandler alone decides answer
eligibility. No second question, queue, handler writer or escalation timer is added.

In 0.3 development source, the daemon's planned-restart activity gate also reads
child work from the Session's live Execution Run manager. A retained idle Run
does not prevent replacement; an active child turn defers the signal. The execution
registry's existing change notifications wake that wait. The daemon lifetime or
Connected Account deferral owner cancels it before a late signal can escape.
Only accepted exact foreground-turn custody updates the restart deferral queue;
legacy transcript notifications without a turn identity retain their downstream
recovery role but cannot mark the foreground busy or clear a live turn. Busy
restart results identify the activity source in their existing diagnostics.
An unavailable child-activity observation refuses replacement with a partial
failure, rather than claiming that a turn is in progress.
Ordinary runner refresh also reads native Agent work through the existing
requester-qualified Session input live-work RPC. The host Runtime Activity owner
exposes its Agent slot separately from its Execution Run slot; an active child
therefore keeps the existing drain behavior rather than becoming a native busy
refusal. Active native work returns busy. A successful unknown or absent native
report permits refresh, preserving compatibility with non-reporting runners;
an actual read failure refuses replacement with the existing activity-observation
failure. The same native decision governs previews and signaling, and is checked
again after a child drain and process-tree capture. Session-wide Runtime Activity remains the aggregate presentation
and settlement projection, not a second native-work authority.

A manual app restart confirms possible interruption of background work. The
confirmed operation uses the unchanged ordinary V1 or process-attested recovery
V2 request through one dedicated authenticated machine/local-control route and
sets only the existing restart owner's internal native-interruption permission.
It never bypasses foreground-turn refusal, child draining, process identity or
Provider binding validation. A request reason is descriptive and cannot provide
this permission. On an older daemon that lacks the dedicated method, the app
sends the matching unchanged V1/V2 operation only after consent. Authentication,
cancellation and other failures do not trigger that fallback. Connected Service
switches and private request-auth source cutover retain their existing policies.
Refresh completion follows the canonical respawn operation through retirement,
preparation and its existing spawn budget; a separate handoff timer cannot expire
a healthy replacement. Equivalent refresh requests keep joining the reserved
attempt while it waits. The adopted-runner physical exit observer retains its
existing observation budget. Refresh eligibility
reflects explicit replacement support; unattested generation freshness remains
unknown and cannot authorize an automatic `if_stale` refresh.
Foreground-turn refusals keep their existing retry behavior. Credential retirement,
request-auth source cutover and other security retirement paths retain their
interrupting behavior. Refresh and respawn diagnostics retain the caller's reason
rather than labeling every planned replacement as a Connected Account switch.
The development `session.runtime.refresh` Action reads the hosting Machine's
current runner status and defaults to the banner's guarded `if_stale` request.
Its explicit `mode: 'force_current_cli'` uses the existing V2 exact-process
restart for same-Session model changes and reviewed Provider binding recovery.
The UI dispatches that same Action with the exact previous/next binding security
confirmation when needed; spawn-time continuity remains its authority. The UI
retains background-work confirmation, while a headless caller receives the
daemon's typed busy refusal rather than silently consenting. All callers wait
under their lifetime while the daemon defers replacement; they do not impose a
shorter client completion deadline. The extended closed Action input requires
matching 0.3 development Action hosts; existing stale-refresh inputs and V1/V2
daemon requests are unchanged.
Status reads preserve typed transport failures and reject mismatched Session or
Machine identities as `partial_failure` with `invalid_response`. Only a missing
daemon RPC method (or the daemon's explicit unsupported-version response) produces
`unsupported_daemon_version`. Before a runner starts, the existing identity guard
returns `runner_not_active` with `no_tracked_process`; a missing V2 process witness
on an active runner is `version_unknown`, not proof of an old daemon. The UI
offers startup recovery, daemon update, or connection/status checks accordingly.
Explicit V2 Provider binding recovery can complete an incomplete tracked process
witness from a fresh OS observation when the existing launcher/runner identity
and the person's expected runner still match. It then uses the ordinary guarded
stop-and-resume path, preserving the conversation and passing the exact binding
change confirmation only to the replacement attempt. Passive status reads and
automatic refresh do not change the binding or repair these witnesses. Machine
Provider consent and spawn-time binding continuity remain the authorities.
Loaded-daemon replay requires the orchestrator's next authorized reload.

## Present-person custody of a Session Start's first input

At signed Account Action admission, Home carries an original present person's
identity into the first input of `session.spawn_new`. The signed Start binds
the opaque Session creation tag. Home derives it from the plain input or reads
it from the digested sealed envelope. The daemon checks the tag against the
opened input and passes the Start authorization to the existing signed Pending
input transport.

Home admits that proof only for the committed Session with the matching tag
and Account, the original Machine installation, and the Pending local ID
derived from the creation tag. The Pending transaction decides the sender's
ownership. Retrying the same Start rejoins the same input. A later Send uses
its own admission. Mediated and managed continuation Starts do not acquire a
present-person proof. Cloud Session dispatch continues to consume the Pending
sender decision and its existing permission policy.

## Home-hosted Cloud Sessions

In 0.3 development, the ordinary Session Start Action can place Cursor, Devin
and Droid Cloud Sessions on the addressed Home. The person selects a saved
vendor environment or workspace and a Connected Account. Home admits the
original requester and commits the Session, its placement and its first
Pending input. The retained placement is a Home arm of `runtimeMachineTarget`.
The vendor services own execution in the selected workspace.

The Home publisher and CLI host use the portable lifecycle in
`packages/agent-session-host` with their own host and publication ports.
Home's publisher registers a generation in the existing Session presence
owner and writes through the existing Session transcript, Turn and Pending
owners. Reopen admits the current requester and restores the retained vendor
Session and workspace. Stop retires the publisher. A Turn is marked cancelled
when the vendor reports cancellation.

For plaintext Accounts, Home can materialize the Session owner's saved vendor
credential when its use grant permits this Cloud Session. Actual execution
uses the admitted requester context, including a signed agent Session
requester. Persisted reads follow Session reader access. On-demand vendor
refresh also requires `submitAgentInput` and an active publisher. Viewers and
link recipients read committed transcript updates through their available
Session read surfaces. This Home placement refuses E2EE before starting a
Session or executing an effect.

## Native Agent seam

In 0.3 development, the Codex app-server contribution enables the native
checklist on Start and Resume when it publishes Session Plan updates. The
existing native `turn/plan/updated` notification supplies Session work-state
for both native-account and custom-Provider threads.

In 0.3 development source, required Codex continuation verification carries
its existing `codex_continuation_unreachable` refusal into the Session runtime
issue at `client_start`. The nested `failureCause.actionCause` identifies
app-server setup and spawn (`codex.app_server_spawn`), app-server initialization
(`codex.app_server_initialize`), or retained thread lookup
(`codex.thread_read`). It carries allowlisted error classes and codes with an
HTTP status when available. An initialization refusal also carries a stderr
category and SHA-256 identities
of the selected Codex home and requested SQLite override relative to the runtime
user's home. An unavailable identity is null. These identities describe the
launch request before native configuration is read. The native error message
goes through redaction to the file logger. Session history carries the typed
cause without the native message or response data. Use matching 0.3 development
readers for this closed cause shape.

The local warning for a failed thread lookup includes the UUID-shaped native
thread ID, the resolved executable path, the version and Codex home reported
at initialization, and any SQLite root Happier supplied as a launch override.
A null `requestedSqliteHome` means Happier supplied no SQLite override. Codex
configuration owns the effective root. These launch facts stay in the local log.

In 0.3 development, ACP prompt usage projection may complete asynchronously at
the existing prompt-response boundary. The host supplies the native Session id,
effective process environment and cancellation signal to the
Agent's optional completion context. CodeBuddy reads its existing native journal
only when the ACP result has no usage, correlating the result's user message and
conversation request with immutable native message identities. The ordinary
Session usage publisher remains the accounting owner. Missing native facts remain
unavailable; this adds no collector, background reader, polling or synthesized
counters. Matching SDK, Agent and host development readers reload together.

Native skill changes use the strict `catalog-changed` runtime event with
`catalog: 'skills'`. The existing native Session publication owner records one
content-free `agentState.nativeCatalogChangesV1.skills` token from its runtime
incarnation and admitted event sequence, within that publisher's current lifetime.
The UI's existing skill catalog owner compares this opaque token with the local
snapshot observation when skills are demanded; an open skill query refreshes on
change, while a closed composer performs no catalog read. This unreleased 0.3
contract moves Protocol, SDK, host and UI readers together in the current epoch;
absent observations preserve existing snapshots. It adds no background reader,
second catalog store, timer or retry.

In 0.3 development source, the terminal host owns native exit observations.
Borrowed foreground launches keep their qualified IPC producer. Independently
created Herdr hosts with a direct native invocation capture a positive PID and
exact argv observation, then use the existing process fingerprint custody check
to prove exit. Foreground absence, a different foreground command and failed
discovery remain unknown; an alive retained shell is a separate pane-liveness
fact. Herdr has no native lifetime push for these panes, so the private host
observer checks custody on the established 30-second cadence while exit
subscribers exist and stops on unsubscribe, retirement or replacement. Adopted
hosts without their original native invocation remain unqualified. Existing
Agent consumers own turn failure and recovery from the qualified exit event.

In 0.3 development, foreground Stop aborts the prompt-loop lifetime and starts
native turn cancellation alongside permission withdrawal. A pending Home write
for withdrawn permission requests must not delay the native interrupt. The Stop
operation joins both outcomes before acknowledging success. A rejected native
interrupt returns `runtime_cancel_failed` to the foreground cancellation caller.
Session AgentState publishes whether the opened runtime installed turn cancellation.
The composer uses the published boolean and the active-turn status to show Stop.
If an older runner omits the boolean, the active-turn status governs local Sessions
and the composer hides Stop for Cloud Sessions. The receiving runtime owns whether
turn cancellation can run.
Physical runner retirement still proceeds through runtime disposal. Once the
native runtime reports cancellation, the host publishes its cancellation marker
and cancelled turn independently of pending transcript finalization. It still
drains every durable text/tool write and
then appends acknowledged reply anchors to that same turn. Successful completion
continues to require transcript custody before publishing completion. Independent
Runs keep their own permission and cancellation lifetimes. A late acknowledged
partial can enrich the same unreturned cancelled reply; an already returned reply
is never replayed.

While OpenCode's exact-turn cancellation request is in flight, its native abort
result can arrive through terminal history before the HTTP response. The adapter
publishes that result through the existing host cancellation event. Other
provider errors still publish a failure, even while Stop is in progress.

[`AgentRuntime`](../packages/plugin-sdk/src/agentRuntime/runtime.ts) has two mutually exclusive forms. Session-primary Agents use `sessions.open` for Sessions and Runs. The host gives Session-owned work its parent Session context. For a detached Run, the selected Agent declares `executionRunContext: { versions: [1] }` and receives the Run overload's scoped context. The shared turn operations own input admission, cancellation and correlated completion. Execution-primary Agents such as native Review use `executionRuns.open`.

In 0.3 development, the finite SDK adapter exposes `waitForSettlement()` for
execution and its native cleanup. The host requests Stop, then retains the open
Run's invocation signal, services and credentials until that promise settles.
This lets cleanup commands finish after the work signal is cancelled. Run terminal
publication and controller retirement remain independent of cleanup, including
noncooperative execution. Runtimes that do not expose this optional operation
retain best-effort disposal; the host does not wait for an unopened runtime.

In 0.3 development, a detached native Run with host-owned MCP placement receives
Happier Action discovery and execution through its own bound invocation services.
The existing Action owner supplies the Run identity and admitted permission ceiling;
the bridge supplies no Session identity. Native admission selects authenticated
loopback or the invocation's prepared transport, and the Run's native launch
qualifier retains that selection. Disposing the Run retires its exact MCP
registration. Runner-delegated native launches retain their existing admission
path without claiming local host endpoint custody.

The engine registry's [`runtimeCore.ts`](../apps/cli/src/agent/runtime/registry/engineRegistry/runtimeCore.ts) resolves the admitted Agent runtime and composes host services. Agent code receives the scoped public context, not raw host lifecycle controls. Agent-native configuration in `RuntimeDescriptorV1.agent` is interpreted by its Agent; generic host code must not infer its meaning from an Agent id.

In 0.3 development source, an Agent declares equivalent permission-request coverage
through `requestCoverage` on its contribution, derived from the same Protocol shape
as `AgentDefinition.requestCoverage`. The admitted host uses that exact declaration;
the UI uses the selected Machine's existing Agent projection. The shared Session
core consumes the supplied options. The live SDK and remote CLI Follow/awareness
readers have no producing Machine contribution input and use the selected bundled
declaration available to them; dynamic coverage is unavailable on those paths.
Local CLI runtime readers use their selected installed declaration. Source names and
completion reasons belong to the Agent declaration. The existing completion window
and same-request comparison remain shared runtime behavior.
Permission producers may provide a structural `traceSummary` through
`session.services.permissions.requestDecision`. Generic permission traces retain
the redacted marker and that safe summary, and never fall back to request input.
Dialog text and choices remain private to the permission flow.

In 0.3 development source, an Agent's accepted native mode completion uses the
optional `session.services.modes.complete({ modeId })` operation. The host clears
only a matching saved mode selection through the canonical Session intent writer,
under the current runtime and publisher authority. `modes.bind` continues to
publish observed inventory and current-mode facts. Claude invokes completion for
Plan after an approved SDK permission or exact main-session native ExitPlanMode
acceptance; denial, feedback and failed native hooks do not clear Plan. The native
follow-up permission choice keeps its existing owner. A failed completion emits
a warning without changing the accepted tool result.

In 0.3 development source, daemon engine resolution carries the executable catalog
entry already acquired from its runtime lease into native-home and authentication
service composition. A declaration-only projection cannot supply those executable
hooks. A retained Session runner keeps its exact admitted contribution and catalog
entry, so its services remain bound to that generation.

Gemini Sessions and resumable Runs use the native home named by the Agent's
Session launch preference or an explicit credential placement. The Run launcher
uses the process's home only for the installed Account. Gemini's ephemeral Run
facet keeps the selected settings source and leaves the conversation in the
private launch directory, which the opener removes on disposal.

Long-lived Runs retain their native interaction until host settlement under both
ephemeral and resumable retention. Retention determines recovery after settlement,
not whether a running conversation accepts another turn. Session-owned Runs
forward their foreground native tool calls and results through the existing
Run transcript publisher, which owns sidechain identity and publication custody.

An ephemeral Run's isolation has one owner: the plugin-engine isolation bundle in
the execution-run bridge (`runtime/create.ts`) plus the Agent's optional
`sessions.ephemeralRunIsolation` facet, which the engine runtime core applies to
every Run it creates (`withAgentEphemeralRunIsolation` in
`bridges/executionRun/runtime/isolation.ts`). The facet sees the Run's launch
environment before it opens and may refuse it (the Run fails with the diagnostic
code), add launch environment, or return a `discard` that receives the native
session ids the Run opened (from `provider_session_id` messages and
`readProviderSessionId`) after disposal. Antigravity deletes the helper
conversation; the helper runs with the profile's global hooks and MCP servers,
like every Antigravity session of that account. Runs with other retention never
reach the facet.

In 0.3 development source, Pending-target reconciliation uses that live interaction
for both request/response and streaming Runs, including before the first input.
Without a controller, the canonical Run lifecycle decides whether queued input can
recover the retained conversation. Transcript I/O and retention do not independently
mark a live target unavailable. Loaded-runtime replay remains separate evidence.
Bounded execution retains its own turn queue rather than consuming target Pending.
An exact Run-input wait observes that Run's Pending delivery status before waiting
for its transcript anchor: a proven block returns its typed refusal, not an
outcome-unknown timeout. Missing evidence still means unknown; observing a refusal
does not resend the input or implicitly recover its native occurrence.

Detached Session-primary Runs use `sessions.open(request, context)` with Run
scope. Opening never submits the initial input. Bounded and long-lived Runs
keep that conversation through Run settlement. Bounded Runs can admit an
interrupt replacement or an output repair turn on the same conversation. A
provider length stop fails the bounded Run. The host checks the Agent's
declared turn and Run-context capabilities before opening. Reopening retains
canonical credential preparation and exact native checkpoint admission.

Native Session and Run openings project the admitted configuration through the
same model applicability rules. Global controls stay in scope. Model-specific
controls use the selected Agent and Provider connection's model facts. The
projector leaves retained intent intact so a later open can apply it when the
matching model is selected. Explicit Automatic retains its timestamp, and Run
permission, workspace and tool ceilings remain in force.

Detached input admission uses the Run's permission-policy owner for both public
Actions and Agent input. Public input receives a fresh ceiling from the admitted
Run mode. Agent input preserves its original causal ceiling while its private
current caller mode bounds that turn; the host carries that mode through direct
IPC and input metadata into permission and nested Action admission. It never
passes the private mode in Agent SDK send options. An idle conversation has no
active input authority, and lost private authority refuses rather than inheriting
the opener's ceiling.

In 0.3 development source, host Exec executable resolution and launch preparation mark a typed
`PluginError` with `execLaunch: 'notStarted'` only when it refuses before starting
the requested process. The SDK's canonical `isPluginError` reader recognizes the
typed error across bundled SDK copies. A native send adapter must
also establish that its input was not dispatched: the launch marker alone does
not settle an earlier input's custody. Codex preserves a known prelaunch refusal
as `input-rejected` with its original code, which the shared Execution Run adapter
projects as `run-failed`; errors after native input dispatch remain outcome unknown.
This contract applies to host Exec services for bundled and installed Agents.

In 0.3 development source, Claude's SDK query correlates initial and in-flight
user input with native UUID acknowledgments requested through
[`--replay-user-messages`](https://code.claude.com/docs/en/cli-reference).
A successful stdin write alone leaves acceptance pending. A submitted record
without its matching nonsynthetic main-chain user acknowledgment at exit,
abort or disposal remains outcome unknown, preserving the existing Pending and
replay-seed custody without automatically resending it. The host's correlated
acceptance outcome retires the seed; native transcript resume proof remains
separate.

Primary Session input admission projects its immutable causal permission ceiling
into the effective queue mode once, through `modeFromUserMessage.ts`. Ordinary
messages and host-only Workflow steps use that owner. New turns, queued inputs,
resume and replacement consume the admitted mode. In-flight steering requires
that mode to be effective already, or an applied native configuration change;
a scheduled change is insufficient and leaves the input queued for a new turn.
The Session's owner-selected baseline is unchanged. ACP and App Server use their
existing configuration and approval-policy owners to enforce the admitted mode,
or refuse before provider effect when enforcement is unavailable.

Managed ACP steering uses the opened runtime's delivery declaration and, when
the vendor provides one, its initialize capability. An Agent may opt in to an
extension codec or declare that its native `session/prompt` accepts input into
an active turn. The ACP composer refuses undeclared or unavailable steering
before it writes to the vendor. Happier's existing input queue delivers ordinary
follow-ups at the next turn boundary.

GitHub Copilot CLI advertises native steering in initialize
`_meta.steering.supported`. The Copilot plugin sends `_session/steering` on
the existing ACP connection with `idleBehavior: 'promptRequired'`. The
`injected` reply confirms acceptance into the incumbent prompt. The
`promptRequired` reply leaves the input with Happier and surfaces as a
retryable refusal. [Copilot ACP steering release](https://github.com/github/copilot-cli/releases/tag/v1.0.125).

The OpenCode V2 server adapter declares no active-turn steering because its
prompt endpoint admits input to the Session inbox, which can run after the
incumbent execution ends. Sessions use the existing queue and conditional-Steer
refusal. The retained Execution Run host also omits Steer from its interaction
capabilities and Pending admission when the opened runtime reports it unavailable.
Conditional input can then proceed as an ordinary turn after the incumbent ends.

When an ACP extension acknowledges a queue, the composer waits for the receipt
that matches the submitted input within the active turn. The Agent supplies the
vendor update mapping. A matching discard refuses the steer, and a turn ending
without matching evidence leaves custody unknown. A Run's steer that fails before
it is handed to the Agent is refused too; unless it was sent for this very turn,
it then waits for its own.

The new conversation operation also enforces each input's resolved public
`permissionIntent` before native input effects. The host derives it through the
same Run authority owner from the Run mode, original causal ceiling and current
caller mode; the original causal witness is not rewritten. Claude, Codex and ACP
use their existing native configuration owners to apply it, or refuse the input
when enforcement is unsupported. Host approval callbacks alone do not constrain
native tools running under an unrestricted opener policy. Finite V1 sends do not
receive this new option.

Claude's canonical `read-only` intent maps to native `plan`, not `dontAsk`:
allowed native writer rules must still reach the host's read-only decision.
Native Plan ends by asking for a plan approval. When the person chose Read only and
not Plan, the host permission policy answers that request itself: there is no plan to
approve, so Claude finishes and reports. The mode doesn't change.
When the SDK query has a host `canCallTool` callback, stdio retains prompt
ownership; an advanced custom prompt tool cannot redirect those approvals.
Standalone queries without that callback retain their custom prompt tool.
Claude's terminal controls consume that same mapping. Configured ACP requires a
concrete native permission-mode mapping from the existing Account catalog's
`runtime.permissionModeMapping` and refuses an unenforceable intent.
Kilo's launch-only policy can admit only an intent proven to match its canonical
launch environment; it refuses narrowing or unproven native overrides instead
of pretending to update the retained conversation.

#### Launch environment

In 0.3 development source, every native Session and Run launch, including background
Runs, Workflow steps and reopened Sessions, uses
[`launchEnvironment.ts`](../apps/cli/src/agent/runtime/launchEnvironment.ts):

- A person's own Session or Run on their own Machine gets everything they exported
  there, except Happier's own controls and values prepared for another launch. With no
  account, key or Provider picked, that includes an exported provider key, and the Agent
  itself decides between the key and its saved login, as when it is started by hand.
- With an account, pool, key or Provider picked, the names the Agent declares for its
  sign-in, endpoint and cloud selection are unset unless the picked one supplies them. An
  exported key is not a fallback when the picked one fails or is used up.
- A Session or Run that anybody else starts on the Machine never gets the owner's
  exported values (`withheldHostEnvironment.ts`). `allowsNativeAccountCredentials`
  decides whose Session it is, for a start, a Session continued from a terminal and
  the controls of a stopped one; that terminal removes its own exports as well.
  Somebody who may steer the owner's own Session directs an Agent that has them.

Explicit overrides and unsets survive the existing platform-aware environment composer.
A terminal host starts a launch that brings its whole environment (`isolatedEnv`) with
that and nothing else. A tmux server was started from some shell and keeps what that
shell exported, so names read elsewhere can't cover it: the window of such a launch
starts empty. That holds for an Agent's own screen and for a Session somebody else
starts on the Machine; the owner's own Session in tmux also gets what the tmux server
holds.
Windows machine paths, including `ProgramFiles` for Docker CLI plugin discovery,
share the `utils/processEnv/environmentKeys.ts` owner with standalone Runner
filtering and environment-key validation. Inherited values and spelling are
preserved, including `ProgramFiles(x86)`. Explicit overrides and unsets still win;
isolated Runner Homes and credential filtering retain their existing owners.

Runner-hosted plugin Exec requests also inherit this captured Session or Run
environment before daemon launch authorization, using the same platform-aware
composer. Explicit request values take precedence. Reused Session services read
the final scope after late profile or Provider materialization; Run services keep
their own scope. This applies to bundled and installed Agents.
Codex's live app-server Goal and usage checks use the opened runtime's retained
native client. The host selects `AgentSessionRuntime.goals` and
`AgentSessionRuntime.usageLimitRecovery` ahead of their factory facets;
factory controls remain the default for Agents without a per-open control.
The existing manifest declaration, native support signal, turn serialization,
publication and disposal fences still apply. This public SDK seam is shared by
bundled and installed plugins and introduces no native-client registry.
Codex's factory Goal facet serves inactive Sessions; a live call through that
facet refuses without spawning when the runtime-bound control is unavailable.
Codex ACP opens explicitly suppress native Goal controls because the ACP
transport has no native Goal port; the existing host Goal fallback applies.
Explicit app-server usage checks read fresh quota on the retained connection,
without launching a control process or disposing the Session's client. Inactive
checks retain their short-lived admitted control client. ACP has no retained
app-server quota connection and retains the factory quota probe.
Other runner-hosted control clients inherit the Session's scoped `CODEX_HOME`.
Fully resolved native launch tuples retain their already-composed environment.

Inactive native Goal, catalog and usage controls obtain their scope from the
daemon's admitted Session launch composition. The persisted Session snapshot
selects its Launch Profile and Connected Account; the existing spawn Profile,
Provider, Connected Account materializer and child-environment owners resolve
the native scope. The control retains those resources through acknowledgement
and cleanup. Missing admission, an unreadable binding or a different Account
returns `inactive_agent_launch_scope_unavailable` before native execution;
there is no fallback to the daemon's native account home. Bundled and installed
Agents consume the same host boundary. The control context carries this
admitted target `launchEnvironment`, so Codex passes its values to the native
client before startup-lock and SQLite argument
selection. `CODEX_SQLITE_HOME` selects that client's existing `sqlite_home`
override; inheriting the variable only at Exec authorization is too late for
that selection. Missing scope refuses before native execution. A caller
addressing another Session uses the target's live runtime or admitted inactive
scope, never the caller's native home.
This is development-source behavior; loaded-daemon replay remains separate
verification. A managed Provider whose final endpoint scope requires a running
Session is refused until that scope can
be admitted; inactive controls never substitute native-account defaults.

Session-owned bounded Runs whose Agent declares new-turn delivery keep the native
Session available until the host's bounded loop settles. A first native turn can
require the profile's structured-output repair turn; it does not complete the
host Run. The existing conversation adapter serves those turns, and host
settlement disposes the Session, including for ephemeral Runs.

In 0.3 development source, a Run's structured result uses the last assistant
message of the turn, including corrections to that message. Plain-text results
retain earlier message artifacts, and the sidechain transcript keeps all messages.
The execution Run message handler selects the result using the admitted turn's
prepared contract; strict decoders receive no commentary
prefix. This covers bounded, direct and retained-input completion paths.

In 0.3 development source, Session-owned Run output enters the Session's durable
transcript journal with sidechain provenance, including final results rendered
on the parent's tool call. Journal admission releases the Run's publication
wait without awaiting Home acknowledgement; the same outbox retains delivery
and recovery custody after native cleanup. An explicit `requireDelivery`
admission still waits for Home, preserving ordered foreground observations.
The host exposes the final Run state after its result is admitted. If local
admission fails, a Run that finished its work stays succeeded with its answer,
and its state and its parent's report keep that answer; the custody failure is
recorded beside it as the Run's `error`. A Run that did not succeed
reports the custody failure. The Session's next host writes the missing result
row under the same row id, so the Run's call in the conversation ends too.
The same holds for an answer to a message, a one-task Run's last line and a
review's record: a refused write stands beside the finished answer, which still
reaches the conversation. No such failure ends the parent Session.
Previously observed provider output remains eligible for journal recovery. Retained child-completion cards use the same local custody boundary
and release the child while their delivery to Home continues. Stop joins a
finalization already acquiring custody and observes its settled result.
Stop and the daemon's end wait for a finished turn's answer only until it is in
that journal: the admission's `localCustodySuffices` signal ends the wait for
Home, and the journal sends the row later, also after a daemon crash, under the
same local id. Home cannot link a reply to an answer it does not have yet, so the
turn's terminal row then carries an `unavailable` reply refusal for each waiting
sender. The same holds for a reply call that Home has not answered when the Run
ends: the call goes on, but the Run does not wait for it.
This correction requires a fresh runner for loaded-runtime replay.

Voice Run stop and Session disposal release acquired native runtimes before
joining their active turn or lifecycle work. The existing Voice instance owns
its chat, isolated commit, and provisionally opening chat replacement; retirement
releases each through the same runtime disposer. A late cancellation cannot
acquire a replacement after that instance has retired. This is development
source behavior, not a change to retention or the existing idle-lifetime policy.

In 0.3 development source, Voice chat, isolated commit, and replacement runtimes
use the selected ordinary permission intent without a Voice-only native tool
ceiling. Canonical Action effect approval remains owned by the Action executor;
an explicitly selected read-only intent still applies. Existing daemons need a
reload to consume this change.

Codex host function delivery is independent of that native permission policy.
Unrestricted recipes advertise flat host functions directly to code-mode-only
models, so OpenAI-compatible providers do not have to preserve a custom function
namespace. Explicitly restricted recipes retain the isolated `happier_host`
namespace: exposing native `functions` there would also expose excluded native
tools. Local Voice uses Protocol's Action catalog and the shared UI Action
executor. A requested new coding Session receives its task through Session
creation; spoken Brief requests use the Inbox Action rather than shell discovery.

The Voice settings schema owns the idle lifetime default for both clients and
the CLI. A confirmed primary Run Stop remains successful if the optional sweep
for other matching Runs cannot load its inventory; that failure emits a cleanup
warning. A refused or unreachable primary Stop still reconciles against the
execution owner's exact Run state. Continuation on another client retires only
the departing client's local custody.

Session-owned child Runs retain their own transcript sidechain and interaction scope. They cannot publish the parent Session's work-state or active-input readiness; those projections belong to the main Session context. Finite and retained child contexts use the same Run-scoped work-state service, which reports Session projection as unavailable.

In 0.3 development source, child contexts compose the same ordered transcript
follow service and source projector as the main native Session. The retained
external-session source feeds the child's own native observer; display and user
source facts use the Run's sidechain writer and its current controller custody.
The parent supplies the committed-id baseline, not its active follow binding.
Run disposal releases only that child's source-follow resources.

In 0.3 development source, the host hook service admits the child's exact native
transcript location before forwarding an authenticated SessionStart or statusline
observation. Statusline can arrive first. Admission settles once per native
binding in that runtime's scoped file-follow registry; it does not grant a
directory or authorize a different Run's transcript. Transcript rows and readiness
wakes do not re-admit that binding. A refused Claude terminal source-follow
acquisition retains its typed failure, keeps observation unknown, and stops
automatic readiness wakes. An explicit new native binding can acquire its own
source; the failed binding is not automatically retried.

In 0.3 development source, required terminal transcript follow binds before
launch when the native Session identity is already known. A fresh terminal
launches without a fabricated identity; the host observes the provider's existing
identity publication and binds required follow once that evidence arrives.
A terminal that ends before publication, because the person quit or continued in
the app before the first message, has no conversation to follow and keeps its own
result. Session retirement before publication fails admission closed. A refused
follow binding stops the launched terminal through its existing cancellation
signal; waiting for identity adds no timer. The follow of a hosted Session starts
once the Home has stored that identity, because the daemon admits it by the stored
Session.

If the Home is away when a fresh terminal's follow binds, the terminal stays open.
The committed-rows read waits for the Session's next connection
(`fetchCommittedTranscriptLocalIdBaseline`, `waitForHome`) and then the follow
binds from the start of the native transcript, so earlier messages are imported
once. The native identity write is repeated on the same connection signal. Until
then the next Claude hook reply shows one waiting line in the terminal. An answer
from the Home that refuses access still stops the terminal. If the terminal ends
before the Home is back, it keeps its own exit result and prints the native
conversation ID, because that conversation is not in the Session.

Claude terminal replies enter the same correlated committed-text channel as SDK
replies before the host settles a child turn. The codec publishes only current
primary reply facts admitted by ordered source follow, with their native fact
identity. If a Stop hook names a reply not yet observed there, its completion
evidence waits for that reply; it does not start structured-output repair with an
empty Run buffer. Historical replay and native sidechains do not close that turn.
If the required source fails before the Turn settles, Claude ends the active Turn
with the source failure and releases the completion waiters. The native process
and Session controls stay available, with Activity observation unknown.
Runner-owned transcript pages and advancing reads carry the provider's
canonical diagnostics through the private daemon bridge.

For main Sessions and Session-owned Runs, the canonical ordered transcript writer
uses that shared durable baseline for historical replay and fresh initial
admission. The follow producer does not filter display rows or own another
deduplication decision. Actual Home acknowledgements update the same Session
identity set, including direct SDK commits. Native display facts already committed
through the SDK are not rewritten with a different native-source timestamp.
Source-observation receipts still reach the current native observer, new display
facts are published, and later live updates retain their normal publication path.
Semantic custody does not prove media custody: a failed media publication is
retried through its existing owner before the source frontier is acknowledged.
Home's same-identity timestamp and provenance checks are unchanged.
The committed local-ID reader pages all Session scopes to completion under the
containing follow admission's cancellation and deadline, retaining identities
rather than message bodies. Total committed-history length does not make a
baseline incomplete; failed reads or a non-progressing cursor still refuse follow.

In 0.3 development source, both Session-derived Run adapters bind hook-server
and hook-plugin-directory creation to the child invocation lifetime. The child
retains its genuine parent Session identity but cannot reclaim that Session's
persisted hook port or overwrite its retained hook files. The existing hook
resource owner allocates and disposes the invocation resources. This correction
requires a fresh runner after the CLI reload for loaded-runtime validation.

In 0.3 development source, Session-owned Runs execute in the Session runner.
The runner-local registrar retains Session controls, sidechain/transcript delivery,
Pending and WorkerUpdate. Before admission it acquires a pinned executable snapshot
over the existing tracked-runner daemon service at
`/agent-runtime/session/services/v1`. The daemon's
[`snapshot producer`](../apps/cli/src/rpc/handlers/executionRuns/acquireExecutionRunRuntimeSnapshot.ts)
leases its canonical executable registry and derives admitted profiles and the
selected child Agent's retained source binding from that same lease. The runner
loads the child factory through the existing retained-source loader; it does not
discover another catalog or populate a daemon singleton. Native child tool services
resolve the verified child's CLI metadata through the canonical Agent CLI resolver;
they do not inherit a different Agent's captured launcher. An exact captured launch
keeps its existing binding. Native offered-model evidence is read through that
snapshot's daemon service, using its admitted Agent catalog and the owning
Session's Account context. Unknown models still refuse structured-output admission;
Provider and Team selections cannot borrow a native model's capabilities.
Attached Run admission sends the admitted requester's Agent execution identity
through the authenticated runner channel. The daemon uses it for native launch,
and resumable Runs keep it in their sealed Run state. A withheld requester remains unavailable
for that Run. An attribution-only local Session call reuses the Session's native
qualification when the attribution matches its authenticated requester. Provider
preparation keeps its owning Account through native authorization. A requester
from a different Account receives `credential_scope_denied` before that launch
can include any Provider material. Signed Side Question starts that can replay the transcript request
the asking Account's content context through the existing Action authorization.
Continued Review narration uses the controller's retained reader and Agent
projection; recovered Runs reacquire them through the same snapshot owner.
Admission prepares profile
prompt text through the existing daemon contribution service using that lease;
the Run retains the prepared instructions. Ordinary later resource reads still
obey publication fences. The existing controller occurrence retains its admitted
profile catalog for Pending, send, Actions, public projection and terminal hooks,
so another acquisition cannot replace a live Run's profile decisions.
Review scope, commit-message repository evidence and the fresh working-tree
comparison's commit-target witness are prepared over the same
runner-to-daemon services channel with the retained Run snapshot. The daemon
selects SCM through that snapshot's executable registry; the runner retains
profile lifecycle and does not construct an SCM registry. Commit-message
preparation preserves the requested path scope and the profile's existing
evidence budgets. The witness uses the existing SCM capture owner rather than
falling back to an absent runner-local registry. Missing, retired or foreign snapshot custody refuses
preparation before Run creation.
Inherited Provider admission and personal-Provider launch preparation also use
that retained executable registry over the same service. The tracked Session's
Account reader supplies settings and source currentness; the runner receives the
existing scoped environment, binding and exact redaction values. The retained
snapshot owns in-flight preparation and cleanup, including abandoned runner
exit. Typed incompatible/unverified child-choice details survive the service
boundary. Existing Team credential preparation keeps its separate authority.
In development, an attached managed Run binding admits its exact occurrence,
Agent, model and Provider selection once when opened. Later sends and private
binding reads consume that proof and the existing binding cancellation, tracked
PID ownership and Account-scope lifetime; they do not repeat the Run-authority
RPC. End/close releases the binding. Recovering a released binding is a new
admission and never replays a model request.
New grant caller references read the daemon's current registry through the
authenticated tracked-runner service. The native Review materializer publishes
findings at bounded completion and as retained turns finish. It signs each
finding for the admitted Account and exact effect body. Home verifies that proof
and the originating Machine installation.
Session and Run bridge lifecycle notifications likewise dispatch through the
existing daemon contribution service, selecting the current registry for each
event. Child-event metadata does not replace the issuing parent Session's
transport authority; no runner-local catalog is populated.
These service consumers require the runner's canonical authority-file
environment. The daemon launch producer supplies it for daemon children;
the foreground CLI owns it for its Session lifetime and restores the previous
values at cleanup. Accepted Profile-secret re-admission refreshes both paths.
Deferred native preparation reads the accepted claim's current authority path
while retaining the original bootstrap identity and exact-source checks.
Loaded-runtime validation still requires a fresh runner after the CLI reload.
Runner-to-daemon service preparation belongs to the containing invocation,
including native launch preparation and Project setup or approval. The pending
working-tree correction binds its service proxy to that invocation's cancellation
and removes the implicit five-minute transport deadline. This correction is not
yet committed: the committed service client still defaults to 300,000 ms when no
timeout is supplied. Do not infer the correction from a fresh runner alone; it
requires the changed client and invocation binding to land and be loaded together.
Explicit caller deadlines remain effective. Response loss after dispatch retains
its unknown effect outcome rather than authorizing replay.
The bridge binds snapshot release to Run runtime
cleanup, and the daemon's existing tracked-runner exit cleanup releases abandoned
leases. New acquisition refuses unavailable or replaced authority with a typed
result; unknown operations on an older daemon cannot become an empty snapshot.
Omitted child selection consumes the parent's applied model/auth reader, while
explicit `agentDefault` and incompatible-Agent choice retain the canonical
child-selection rules. Inheritance joins the Session's internal controls-installation
notification, then the existing applied-selection registration promise. Complete
explicit selections for every requested role do not read or wait for the parent.
In 0.3 development source, ordinary Review Start with no model, credential route,
role or profile choice requests that existing `agentDefault` selection: the Account's per-Agent target
model takes precedence, then the Agent's own default. Explicit Review choices
retain their normal custody. `resolveExecutionRunAgentDefaultSelection` owns the
Account lookup for launch and for the daemon's `review.engines.list` inventory.
The inventory's optional `launchModelId` reports a concrete Account-configured
model; omission leaves the Start engine subline empty for the bare Agent default.
An explicit Team model suppresses that reviewer's default subline; the existing
Team picker names the chosen model.
The UI reads these daemon facts rather than choosing a model itself. This source
change still needs the composed live Review replay after the updated runtime loads.
Cancellation, controls withdrawal or replacement,
and fenced applied authority still refuse with
`execution_run_parent_selection_unavailable` and `noRunCreated`. Local file
diagnostics identify the unavailable reader or authority predicate. There is no
separate public readiness probe or startup deadline; each attempt rechecks applied
custody. A first parent turn alone does not certify the parallel daemon registration.
The daemon's applied-parent reader and Run credential
materialization resolve the accepted runner through canonical tracked Session
identity, including wrapper launchers. The reader uses that Session's existing
runtime-registry target; Session exit retires Run credential authority using its
tracked runner PID.

The runtime registry distinguishes an unavailable applied selection caused by
direct Team custody (`direct_custody`), no matching target (`not_registered`),
or failed validation (`validation_failed`). The daemon and Session runner
carry that reason without credential identifiers, credential material, or
parser errors. A reasonless response remains a generic unavailable result.

The Session model coordinator confirms the same applied selection for owner
metadata and inherited Run and Workflow starts. An admitted binding can be
published while model readback is pending. A Codex turn identity confirms
turn acceptance. Exact model proof requires a model-bearing observation.

When a Provider refused to confirm the parent's model, the unavailable result
also carries an optional `failureCause`. This is the Provider's closed Action
cause, for example `provider_model_not_found`, and has no message, key or
connection id. The Session model coordinator records it when it refuses one of
these:

- a runtime readback of a different model id;
- re-authorization of a matching model id;
- re-authorization of a model that was already confirmed.

The coordinator clears the cause when readback confirms the model or the
runtime reports no model. The runner's daemon client keeps the Provider code of
a daemon refusal that arrives without a cause. A Side Conversation start,
a delegate start and an Agent's start refusal pass the cause through unchanged.
The cause is diagnostic only: it never fences prompts.
In 0.3 development source, an attached, Role-free Run that would inherit a
known direct Team credential returns `execution_run_child_choice_required`
with `noRunCreated`. Missing registrations and failed validation still return
the generic start-context refusal through Actions.

A Run another person starts in the owner's Session without naming an account
inherits neither the Session's accounts nor a model that needs an account, a
Provider connection or a Team. It keeps a model that needs none of them and
starts on the Agent's default model otherwise. An account they name themselves is refused with
`connected_account_not_lent`, because none travels with such a Run.

Attached SCM summary Runs inherit the applied parent when available; otherwise
they use the configured summary model with the child Account's default route.
If that default belongs to another Agent, SCM submits it through canonical
Action admission only after the parent attempt proves that no Run was created;
profile input never changes an already admitted Agent target.
The bridge resolves this selection before preparing the summary profile so its
saved generator describes the admitted model. These are development-source
contracts pending loaded daemon/runner validation.
The generated RPC adapter retains schema-approved
`childChoice` details and discards unknown data. Target equality compares complete
Protocol Agent keys without treating the runner's global catalog as executable
admission; the daemon snapshot producer still proves the selected factory.
These source contracts require daemon and runner reload
together for loaded-runtime verification; they do not certify an already-running
Session or a released artifact.

In 0.3 development source, the daemon owns diagnostic refusal of runner
`plugin_services.prepare_v1`. Its preparation owner stamps the failing stage;
the control response carries a closed, bounded `{ code, stage }` cause and the
runner preserves it in `PluginError.details.cause`. The daemon writes the same
cause in one `runner_plugin_services_prepare_refused` local file-log line.
Raw exception messages, stacks, paths, credentials and arbitrary error details
are excluded. Refusals without a cause remain readable. This diagnostic changes
neither authority nor retry behavior; loaded QA replay remains a separate check.

The daemon starter's readiness timeout bounds the starter's observation, not
plugin execution. The existing daemon plugin runtime owner awaits source
preparation, module loading and required startup activation before publishing
the serving registry. Configured startup activates registered contributions
without reading dynamic Resource bytes. The Resource owner reads them when a
consumer requests the Resource, so its producer can call an Action that waits
for restoration.
A
plugin that was installed or changed is started once while its new version is
prepared, so a version that can't start is reported at once. After a cold start,
demand-only plugins stay dormant until their first use. Primary
Agent runtimes are constructed on demand, not as a publication readiness probe.
A valid update adopts the new version; if its Agent constructor fails on first
use, that request reports the new version's error without restoring the prior
version. Slow work remains
pending under its real occurrence lifetime and can settle without restarting
the daemon. Elapsed startup time is not a participant failure; real failures
retain their diagnosed unavailable result.
In 0.3 development source, the daemon's existing cancellation signal also owns
pending source preparation during initial and later registry resolution. Abort
joins the preparation process tree's retirement, prevents targeted fallback and
initial serving publication, and follows the existing startup cleanup path.
It does not add a startup deadline or shorten the helper's existing budgets.
Required synchronous consumers do not receive an incomplete registry merely
because the starter stopped waiting. See [plugin preparation](plugin-platform.md#generated-ownership).

Session MCP bootstrap reads the same daemon plugin catalog through the existing
control client. `/plugins/catalog/read` has no implicit generic control timeout:
a loaded daemon's delayed response is not a catalog-unavailable fact. An explicit
caller deadline or cancellation still ends that caller's wait; actual transport
or catalog failures retain their existing unavailable result. This changes no
catalog authority, retry loop or Session lifecycle owner.

Applied Connected Account parent selection and Execution Run generation
currentness reads likewise follow their containing Session or Run operation,
without the generic control HTTP cutoff. Explicit caller deadlines and
cancellation remain effective; delayed reads do not prove retired authority.
Only a credential change that was read stops a message to a Run. When the daemon
or the Home can't be asked, the message goes to the Agent, which reports a dead
sign-in itself.

Execution Run Connected Account materialization also waits for the canonical
root writer and credential preparation without a default HTTP deadline.
`HAPPIER_EXECUTION_RUN_CS_MATERIALIZE_TIMEOUT_MS`, when explicitly configured,
sets the caller's deadline; the control client does not clamp it to ten minutes.
Elapsed queue or preparation time alone does not establish a failed child Run.

The lazy Run runtime supplies its existing disposal signal to Connected Account
materialization. The runner control client and daemon HTTP request lifetime carry
that cancellation into the canonical spawn-auth resolver. The daemon retains
this request lifetime through response delivery, and the materialization owner
keeps cancellation bound to the exact returned activation. Cancellation after
target registration or during delivery releases that activation through the
existing retained cleanup owner; a queued cancellation cannot release its
successor. HTTP write completion ends this connection observation; it does not
prove that the runner received the activation. The runner allocates the existing
activation identity before dispatch and retains the issuing daemon target. A
lost, invalid, mismatched or locally cancelled response releases that exact
activation on that daemon before it can become launch input. Release distinguishes
an already absent activation from retained cleanup failure; failure is not
reported as completed cleanup. This describes the 0.3 development-source
contract, not availability in an already loaded daemon or runner.

The established Connected Account owner admits one materialization snapshot
under a requester verification at entry and verifies the requester again before
returning the result. Nested field reads share only that invocation's custody;
they do not perform another Home/Machine/Session admission. Credential and
configuration revisions remain checked around the runtime callback, and field
reads retain cancellation, occurrence and observed configuration-revocation
checks. Completed materializations cannot lend authority to retained readers.
Refresh, revoke and other established operations keep their existing fences.

Executable Connected Account launch snapshots use the Agent catalog acquired
from their existing runtime-registry lease. Cold contribution declarations do
not contain every request-auth, file or environment launch fact. Reading them
alone can suppress capability production before the plugin opens; acquiring the
catalog later in materialization cannot repair that earlier snapshot. The
daemon's explicit spawn-environment handoff carries the materialized capability
into native launch without inheriting ambient host authority.
Retained runners reconstruct those static launch facts from their attested
source, not the daemon's newer global Agent, and release the activation with the
retained catalog lease. Hard revocation still refuses acquisition.

Ordinary Connected Account request-auth lookup and quota reporting inherit the
containing request's cancellation signal in 0.3 development source. Neither the
host service nor the SDK's generated private transport imposes a default phase
deadline: valid requester and credential verification can outlive the former
20-second host and 30-second transport cutoffs. Explicit caller-supplied budgets
still apply. Authentication recovery keeps its separate provider-recovery budget,
and capability, purpose, credential revision and currentness checks still run
before any bearer is disclosed.

Request-auth subjects retain the exact issuing purpose lease's in-memory
binding and materialization ports. Recovering a Session's requester Account
runtime can create another purpose owner; that recovery verifies current
requester custody but cannot replace the issuer's process-local lease map.
Capability authentication preserves these host-only ports without serializing
them. In development source, lookup refusal file logs preserve owner-issued
causes for malformed Home projections, missing or unfenced credential snapshots,
identity/revision mismatches, unavailable content or encryption material, and
purpose authorization failures. Binding and bearer callbacks share the same
cause projection. Unclassified failures add only the canonical content-free
error class and recognized exception code to the existing single lookup refusal
record; exception messages, payloads and arbitrary name/code fields are excluded.
Public request-auth errors retain their existing redacted envelope.

Plugin-declared MCP servers in 0.3 development source enter
[`resolveSessionCapabilitiesV1`](../packages/protocol/src/reach/resolveSessionCapabilitiesV1.ts)
as `plugin:<pluginId>/<localId>` items. Catalog rules and Session selection
decide their inclusion together with Account-managed servers. Rules choose
defaults; an explicit Session include admits an existing item even
with no rules or rules only for another Machine or Agent. Agent support remains
an admission constraint, and the machine materializer retains its typed failures
and notices. Preview and runner preparation realpath both MCP and skill workspace
rule roots through the same machine path owner before Protocol containment;
stored and displayed root spellings remain unchanged.
The existing hosted loopback attaches selected dynamic registrations; it does not choose
servers independently. Forwarded MCP peer tools retain their original names
under the MCP SDK tool schema; host-authored hosted tools retain their existing
namespace validation. Static declarations use the existing executable owner
or remote bridge. Wire-name assignment reserves only enabled native servers
whose discovery source declares `loadedInHappierSessions: true`.

Daemon-launched runners request plugin MCP preparation through the existing
authenticated runner service bridge. The daemon retains the executable registry
lease across declaration projection and selected-server attachment; the runner
keeps directory selection, wire-name assignment, private native configuration and
tool-policy projection at their existing owners. Native-server discovery uses
that same lease so the wire-name owner can reserve names already loaded by the
Agent. Recorded Stop refuses new preparations. An applied MCP profile retires
its exact preparation when replaced or stopped. The daemon's tracked-process
cleanup also joins pending attachment work and disposes it on runner exit. HTTP
response completion does not end the Session-owned hosted endpoint. This private
development contract requires the daemon and runner to be reloaded together;
it adds no runner executable registry or public SDK operation.

In 0.3 development source, native Session checkpoint commands use that existing
runner services channel's private `host_scm.run_v1` operation. The daemon invokes
the canonical host SCM runner with the invocation's retained isolation context,
authorization and cancellation lifetime. This context also exists when Machine
isolation is disabled or no Machine isolation port is installed: the Session
invocation owner retains requester custody independently of OS isolation. Git
then runs as the daemon/Session runner OS user through the same Exec owner;
enabled isolation retains its selected execution identity. Isolation is not
projected into the runner, and the Agent plugin's Exec resolver still rejects
undeclared Git.
Ordinary Git commands carry text stdin and the existing output/time budgets.
Checkpoint materialization carries `ls-tree` output into an exclusively created
host-owned file; binary `cat-file --batch` output uses a temporary shared-host
spool, with the byte consumer/parser and cleanup retained in the runner. The
daemon's existing command owner still enforces the batch's output budget.
Interactive stdin and early-settling stream consumers are not supported by this
private checkpoint port; no general plugin process authority is added.

A repository checkpoint phase crosses that channel once: `host_scm.checkpoint_v1`
carries the message-start capture, or the turn-final capture plus its diff against
the turn-start base, and the daemon runs the phase's Git commands locally through
the same per-launch Exec authorization, returning the capture and diff results the
Session's change card is built from. The turn-start alias stays one
`host_scm.run_v1`. A target-placed workspace runs the phase in the Session host
through its workspace source, with no daemon round trip. The turn still completes
after its checkpoint card, and a refused card write still fails the turn.

In 0.3 development source, daemon-started Session runners acquire their own
Home carrier before command startup and retain it until the command ends.
`runWithRunnerHomeTransport` reuses the Account-client carrier acquisition policy
and native Home identity verification; it does not register the daemon's persisted
Machine EndpointId. Spawn passes the configured URL-only route, never the daemon's
process-local listener. Carrier acquisition failures retain their typed cause.
Existing runners launched with an older daemon-local route need replacement
through their normal lifecycle before they consume this correction.

Native Home and Machine tunnel listeners share authenticated connection custody.
After QUIC closes, the next local TCP connection reacquires the same descriptor
EndpointId through that owner and retains the published listener origin. Healthy
connections remain shared across local streams. A failed acquisition ends that
local request and leaves the listener available for the next request; there is
no idle reconnect timer or backoff loop. Normal lease release closes the current
connection and joins its local socket pumps. Native UI adapters project a retained
disconnected lease as `degraded`, continue their existing observation, and report
terminal `closed` only when native status confirms the lease no longer exists.

Session runners can survive daemon restart. A Session host retires when its
installed Account's existing authenticated reconnect probe returns a terminal
401. It stops Sessions on that credential, lets Sessions admitted under a
different credential settle, and exits with `account_access_revoked`. An idle
host with no live Session connection has no contact to trigger retirement.
The incumbent services proxy may
reprepare an invocation only after a proven pre-effect refusal, and does not
replay an ambiguous in-flight command across authority replacement. Missing
invocation custody context, unsupported daemon operations and unavailable
authority fail as `scm_exec_unavailable`, retained as unavailable checkpoint evidence rather than
`not_repo` or an empty successful comparison. Existing service operations remain
compatible for an older runner on a newer daemon, but an older runner retains
its old checkpoint binding: validating this correction needs both daemon and
Session runner reload, not a UI reload alone. Missing historical checkpoint
objects cannot be reconstructed from the present worktree.

The public `services.mcp.resolveServers` signature is unchanged. Its host
implementation projects the applied runner set and never repeats a catalog or
rules resolution. Session-owned Runs receive their own applied projection;
detached Runs retain execution-run scope and cannot attach a declaration that
requires a Session. These source paths are not a claim of completed live QA.

The shared ACP cancellation owner releases the cancelled prompt's raw request
custody before publishing terminal turn state. This includes host-denied MCP
calls: the next admitted input must not race that cancellation and be refused
as a still-settling predecessor. Permission denial continues to cancel the
current prompt through the same owner; plugins do not own host turn state.

In 0.3 development source, known third-party MCP wire names resolve through the
runner's canonical item-identity map and Protocol's tool decision owner. The
launch-name owner assigns portable server keys before handing them to Agents,
reserving both native names and their normalized spellings and suffixing
collisions. Catalog ids remain unchanged in that map. Protocol's
`formatMcpToolWireNameV1` / `parseMcpToolWireNameV1` own wire encoding and
decoding; approvals resolve only against recorded launch keys, never by guessing
which catalog name a native Agent normalized. Existing Sessions keep their
captured mapping until a fresh launch. Off
remains denied under full access and existing grants, including when a pending
permission answer is rechecked. Read classification requires both the server's
read-only opt-in and the tool's annotation. The built-in Happier server retains
its Actions policy. For an admitted native Session declaration, MCP entity-row
publication wakes the existing captured Account snapshot subscription and sends
the current projection through the ordinary configuration-update carrier;
Settings need not change. Invocation-only foreign-Account reads retain the
existing Saved Secret operation holder: MCP admission publishes the row into
that captured holder, and the owning Session or Machine's existing AccountChange
and reconnect wakes re-read demanded rows through it. A captured catalog failure
withdraws that holder's tool authority; credential retirement clears its readers
and subscriptions. A failed demanded MCP read does not prevent the Machine's
unrelated notification, Pending, or cursor convergence; cancellation or captured
Account retirement encountered during that demanded read still refuses the
catch-up. An already-retired holder has no catalog demand. These reads never
retarget the process's Active Account.
Ordinary foreground Sessions retain their captured Active Account scope and
lifetime; Session-derived Runs reuse the existing Session configuration carrier,
not a new detached-Run control method.

The 0.3 development approval logic preserves the host's validated `mcpTool`
identity through Session-core's stored request, transcript and pending-request
projections. Its Always-allow controller answers through the existing Session
permission owner, then writes `mcp.servers.tools.set` as the present user. A
failed catalog save retries that write only. Capability enablement uses the
existing `session.capabilities.set` approval and its review-only `reason`;
Always retains the deciding rule's Agent qualifier and writes through the rules
Action. The shared apply-notice producer reads the current desired/applied
metadata, so a stale preview cannot retain a cleared notice or claim a live
reload was acknowledged. Card rendering and composer placement remain separate
capabilities-program integration work.

MCP Action observations and public approval reads retain the validated tool
default/overrides and non-content operation controls (reach, removal, step-up and
preview choices). Private replay operands and executable or credential values
remain separate; a public approval read is not replay authority. This is current
0.3 development behavior.

In 0.3 development source, the shared runner MCP resolver publishes skipped
non-strict servers in one committed Session `message` when their failure facts
change. It retains the last set in private Session runtime metadata
(`mcpCapabilityNoticeV1`), so unchanged turns and resumed preparations add no
notice. Server ordering does not count as a change. Successful preparation
clears the failure set silently; a later failure is a new transcript entry.
The resolver retains its debug diagnostics. The typed
[`capabilityNoticeV1` sidecar](../packages/protocol/src/sessions/messages/sessionCapabilityNoticeV1.ts)
contains the server name, reason and optional library item id. Its canonical
reader validates the notice independently of the message; malformed or future
sidecars leave the fallback text readable. Explicit Saved Secret catalog failures
retain their existing fail-closed error path.

The Host's selected-server MCP notice publisher, shared Skill-failure publisher
and optional prompt-library warning await the transcript journal's local admission, not the Home
delivery ACK. Successful admission persists the stable notice identity before
preparation returns; the same journal retries delivery and Home deduplicates it.
MCP journal-admission failure still throws to startup; Skill and prompt-library
notice failures retain their existing logged best-effort handling. Required
context, credential and post-admission currentness checks are unchanged.

Pi's development MCP extension discovers optional servers independently of native
Session readiness and one another. A peer that has not answered initialize or
tool-list does not hold Pi's RPC reader or ordinary turns. Completed catalogs
register through Pi's native tool refresh and become available to subsequent
model requests. Session shutdown closes pending peers and joins their discovery;
it cannot register late tools. Spawn, initialize and tool-list failures close
only that optional connection and keep healthy tools callable. The existing JSON
stream carries the canonical notice through the public transcript publisher,
without raw peer error text that could
contain secrets. The runner's existing strict-mode fact travels with
`mcpServers` as `mcpServersStrictMode` on Session and Run requests; strict startup
failure closes all connections and refuses startup instead of continuing.

Pi's development input observer also uses the existing Happier tools extension.
Every conversation launch prepares that extension, including Sessions and Runs
without configured tools. The extension observes extension-origin text at Pi's
public `input` hook and sends it through the native RPC notification stream. The
Pi runtime consumes that observation before diagnostic logging and publishes one
session-scoped user transcript fact per submission through the existing host
projection. Host input keeps its existing recording owner; raw user-message
echoes do not create additional rows. A recorded submission may be transformed,
handled or cancelled later and does not prove final model delivery. Provider-started
turns continue through the existing Pi runtime and host turn invariant.
The same event-publication owner retains startup events until the first host
consumer attaches, then delivers them in order. Internal observers do not consume
that startup history; later observers retain the existing metadata catch-up.

In 0.3 development source, the shared Session loop captures a completed host
turn's nullable assistant preview in the ordered terminal transcript projection.
Ready notification dispatch consumes that captured result, preserving an empty
answer even if a provider successor has already produced text. Working state
continues to follow the canonical Session turn lifecycle, so host-loop cleanup
cannot mark an active provider successor idle.

In 0.3 development source, the [Session lifecycle](../apps/cli/src/agent/runtime/session/loop/lifecycle.ts)
activates the decorated runtime event stream for transcript projection. Delivery
outcome and typed identity registration are passive. The same lifecycle event
fanout supplies Runtime Activity and provider-session identity metadata, preserving
provider startup output until the transcript reader attaches. Native runtime
hooks continue to own prompt delivery, cancellation and turn completion.

In 0.3 development source, prompt Artifact preparation uses the admitted Session
HTTP route for the active Home; a saved descriptor supplies Home identity rather
than overriding that route with its HTTPS endpoint. An unavailable prompt-entry
transport keeps preparation pending, including for optional entries; definitive
absence can omit an optional entry with typed unavailable admission facts.
Optional plugin augmentation can report `prompt_library_unavailable` through
the committed capability notice, with no document or Account identifiers.
Required inputs, invalid or locked content, and cancellation retain their
fail-closed preparation path. Recovery is checked on the next preparation.

Independent daemon prompt augmentation and Account/Project source preparation
overlap before composition. The shared Protocol prompt-stack owner likewise
reads selected document addresses concurrently, then interprets their results
and failures in authored Account → Profile → Project → Session order. Duplicate
addresses share reads only within that preparation. Memory-off still admits
headers before deciding whether to read bodies; it never opens omitted Memory
bodies. Every document read settles before the stack returns or refuses, and
the Session plan's final Account and Profile fences still run before publication.

The Session host also prepares skills and MCP concurrently, joining both before
native open and retaining each owner's captured Account checks and cleanup.
Each selected OAuth MCP server opens its own capability concurrently; a strict
refusal waits for all issued siblings before retiring their capabilities.
Startup phase durations for skills and MCP therefore overlap and are not additive.

An explicit native refusal of startup instructions withdraws that capability for
the opened runtime incarnation. The replaceable host runtime forwards this fact
to the prompt loop, which uses its existing complete-plan prefix delivery instead
of reopening the same unsupported native path. A genuine runtime replacement
observes support again; no installed-binary capability cache or plugin-id special
case is involved.

An admitted prompt plan retains its prompt-library snapshot for the current
dispatch. A same-Account catalog refresh or row revision during preparation
does not withdraw that plan or prevent startup; the next preparation reads the
new snapshot, and skill changes use the existing synchronizer at settlement.
Account lifetime retirement, Settings changes and Profile authority changes
still withdraw prepared instructions and policy. Currentness compares those
authority facts and Account decryption material; independent MCP/catalog
maintenance, observation timestamps and equal-content Settings refreshes do
not withdraw a prepared prompt. The Account snapshot owner retains unchanged
preference and key identities when accepting a newer revision. Withdrawal
errors retain `context_source_unavailable` and identify the failed active or
captured Account, Settings, lifetime or Profile check in their typed `reason`.
Optional plugin augmentation retains the notice above; an unavailable selected
document remains pending. These source contracts require a rebuilt CLI
closure and fresh runner for loaded-runtime verification.

In current 0.3 development source, `template.instantiate` has Account placement:
the requester's host runs one admitted parent Action and can commit birth while
the selected Machine's daemon is asleep. Ordinary Session creation commits or
rejoins the creation key before its host-local `beforeLaunch` continuation
composes the recipient's instructions, Memory, Session-only skills and private
template instance. The continuation remains invocation-local and never crosses
the UI-to-daemon transport; the signed immutable recipe carries deferred setup.
Only after it settles does the ordinary Session launcher admit the first input.
That input has the strict host-owned `hostOnboarding` producer: the transcript
renders a Happier event, and the first turn uses read-only permission without
changing the Session's chosen permission mode. Its prompt introduces the Bot
and offers the optional first task; it does not execute that task. A content
failure retains the committed Session and known resource IDs and prevents launch.
The browser birth adapter retains ordinary initial access, manager, primary Team,
Team credential bindings and organization placement. Browser birth uses the same
projection and merge as CLI creation to send the reviewed Team model as a Session
binding intent. Home checks the recipient's entitlement and the reviewed resource
revision at creation. The runner uses the binding accepted by Home. Direct-recipient E2EE
envelopes use the actual new Session key during creation; collective envelope
preparation uses the existing served Session key before the content continuation
and first Pending input.

Full-credential template Actions admit the review once, then use the host's
ordinary Account credential. Approved agent Copy/Apply runs on the person's own
daemon using generic original-Session approval custody. The same executor runs
reviewed children; Artifact grants, Session ownership, envelope audiences and
MCP envelopes retain their domain owners. The template format, preview and consent
confine foreign content. Restricted PATs retain their token-only template-purpose
grammar; requester authorship is not an authority input.

Recipient setup is prepared by the shared template operation before birth:
software selections become one ordinary Machine setup input, Connected Account
choices remain recipient references, and MCP entries use the existing catalog
and Session-capability owners. The private template instance carries lineage and
local item mappings, not setup jobs or credentials. A Pending input acceptance is a birth/admission result,
not proof that setup or the runner has completed.

Copy invokes ordinary setup Apply and terminal observation from the existing
`beforeLaunch` creation continuation, after Session birth/content and before
accepted-instance settlement or Agent launch. Updates use the same ordinary
`machines.setup.plan` / `machines.setup.apply` Actions through the host's private
reviewed-child port. The Machine owner decides Manage and the exact target.
The UI binds its reviewed child through the existing present-user confirmation
owner; the daemon executes the child on the originating host with the person's
ordinary credential. The UI's exact reviewed child reuses the
person's consent rather than creating another setup card. Standalone UI Machine
approvals retain the existing mounted top-level continuation owner.

Scoped tokens use their own credential throughout. Template software uses the
ordinary setup Action approval path and requires the token's own setup grants;
template grants alone do not install software. No-software Copy and Update remain
available through their token-only transport. Template setup does not define a
separate credential or approval transport. A failed
installer preserves its typed cause and leaves the accepted base unchanged; a
fresh reviewed retry can reuse a born Session without starting its Agent early.

Software-only setup Runs retain Session scope and Account work-depth policy
without requiring an applied Agent launch baseline. Concrete Agent steps still
consume full launch admission and the same ambient Role/inventory observation.
The native operation waits for its child through the combined Run owner, bound
to the accepted operation's exact parent. This uses the existing change feed,
cancellation and Session self-dependency checks; public unbounded Agent waits
retain their existing restriction.

Updates use the same Action-operation and resource owners. The demanded review
loads the accepted upstream base and bound local content; the shared three-way
comparison supplies text/file choices. Selected writes settle before the private
instance CAS advances the accepted base/version. Partial results retain their
applied and remaining resources for deliberate recovery. They do not perform
Memory merges or implicit Agent restarts. Direct-source accepted-version reports
are best effort after settlement. Deferred starts use the already loaded private
instance and admitted requester credentials only after runner success, without
another Session read, background retry or polling loop.

In current 0.3 development source, the daemon's [admission drain](../apps/cli/src/daemon/lifecycle/admissionDrain.ts) owns fresh-work quiescence. Temporary drain preserves accepted custody, native request-auth and daemon publications; reopening wakes the incumbent Automation claim loop and parked Workflow admission. Fresh turn and managed-process authorization remain closed during drain. An authorized opening or opened Session's fresh-work daemon-service request waits on that same drain under its request cancellation lifetime, then rechecks runner authority before dispatch. A reversible managed activity probe therefore cannot turn its overlap with a first turn into a terminal input refusal. No service effect enters before admission reopens. Plugin handoff retains its own exclusion and publication custody: fresh-work service requests wait for reopening, while refused publication ingress reports `daemon_draining`. Final shutdown uses `daemon_shutting_down`, including for a parked request. Final shutdown closes admission irreversibly and awaits the existing finite-operation owner's actual settlement before disposing native plugin leases, terminals or roots. Unconfirmed Stop retains that custody and keeps observation and explicit repeated Stop reachable; it does not prove settlement. Session-hosted Execution Runs ask that current daemon owner over the scoped control transport before creating a Run; an unavailable admission reply refuses the new start. Retained Run state stays with the [execution registry](../apps/cli/src/daemon/executionRunRegistry.ts), rather than becoming another drain decision or start registry. These source contracts are distinct from loaded-daemon certification.

Each temporary drain returns its own idempotent release function. An incomplete
daemon Stop releases only that Stop's contribution; another temporary drain,
unused-Stop probe, plugin handoff or final shutdown continues to close admission.

In 0.3 development source, authenticated local daemon `/stop` with
`stopSessions: true` returns `sessionResults`, one `{ sessionId, result }` per
attempted Session. Each result uses the existing Session Stop contract, including
`incomplete` with `runner_exit_timeout`. Both the `stopping` and
`session_cleanup_incomplete` acknowledgements retain these outcomes so Stack can
report the blocking Session without reconstructing a reason. Daemon-only Stop
keeps its status-only reply; older daemons may omit `sessionResults`.

The private Session-service request lifetime begins before its initial authority lookup and remains active through drain waiting, authority revalidation, dispatch and durable admission. Cancellation retires the waiter, withholds any unaccepted admission and clears its exact marker when cancellation occurs before acceptance is confirmed. The existing request-lifetime and admission owners retain that custody; no separate cancellation timer is added.

New Session spawn and replay wait for reversible drains at the daemon admission owner. A read-only unused-Stop probe releases only its own drain. A successful native-effect idle confirmation retains the Stop gate and refuses new spawns with `daemon_draining` until the current Stop owner reopens it or the daemon shuts down. Final shutdown reports `daemon_shutting_down`, including to parked spawns. Foreground admission/claim/options/release, runner restart, Connected Account switching and local-service actions keep their immediate-refusal policy and existing typed codes.

The plugin-change service retains its own handoff exclusion custody and uses the same refusal codes in its existing `{ kind: 'unavailable', code }` envelope. Requests refused before preparation or after prepared-candidate cleanup report `daemon_draining` while reversible handoff holders remain; only the service's final stopped state reports `daemon_shutting_down`. Resuming every handoff holder reopens change admission unless the service has stopped. The authenticated change route, CLI diagnostic and development Actions preserve that cause.

Finite Windows PTY work now consumes the existing [native process-custody owner](../apps/cli/src/subprocess/supervision/processCustody.ts), not ConPTY's root-exit notification as a descendant-settlement fact. Its finite helper mode assigns the actual target to the same Job before execution, retains the Job until positive kernel membership absence, and returns the recorded root exit code. Ordinary managed-service helper semantics remain separate and unchanged. Completion-port notifications may be lost; explicit Stop queries/terminates that same established Job and a positive zero-membership result wakes the retained helper. A Get/Wait or output EOF alone is not this recovery. Consumer, native-platform and loaded-runtime validation remain open in development source.

POSIX natural-root uncertainty preserves the original exit waiter, cancellation subscription, output custody and finite reservation until a positive owned-group settlement or explicit recovery. That group witness does not itself prove that a non-disowned descendant in another process group exited; the job-control process-tree validation remains open. Native preparation's host-private Exec custody similarly must retain its actual supervisor resource through unconfirmed cleanup, rather than treating callback completion as process settlement.

### Session process custody (0.3 development)

The daemon's Session launch timing records separate `runner_process_start`
from `runner_wait_for_webhook`. The process-start record identifies detached
launches and whether a shared host was ready when the attempt began. Its
tracking key identifies the attempt across phases, including when several
Sessions use the same host process. The duration ends on completed, refused,
failed or cancelled process startup.

When a cold host exits before readiness, the callers waiting on that host
receive its startup failure. A retained Start continues through client
disconnect. Cancellation of an individual Start ends its own wait and retires
its Session if the host admits it late.

Exec startup refusals name the working folder if it cannot be resolved during preparation or disappears before the process starts. The existing refusal carries the typed preparation or spawn cause. The folder is shown in the refusal to the caller.

The Exec supervisor exposes two native facts on one `PluginProcessHandle`:
`waitForExit()` returns root termination at Node's `exit` (or spawn failure),
while `wait()` returns captured stdout and stderr only after Node's `close`.
Finite commands, SCM comparisons and feature probes consume completed output;
native startup and disconnect detection consume root exit even when inherited
pipes remain open. Neither fact substitutes for the existing custody owner's
descendant-settlement proof. Exit observation does not seal output or request
cleanup of an otherwise completed finite command.

The existing owner-metadata `lifecycleState: 'stopped'` and
`lifecycleStateSince` record a confirmed clean process end. The host Session loop
publishes them after native disposal for a clean Stop, graceful termination or
observed terminal exit with code zero, before semantic Session end. The daemon's
confirmed physical Stop publishes the same fact through its authenticated,
runner/attachment-fenced metadata retirement path. Startup and Resume restore
`running`. This is a process fact, separate from archive intent and the durable
explicit-Stop hold.

Heartbeat expiry, native crashes and lost observation do not publish `stopped`.
A confirmed unexpected runner exit clears that runner's `hostPid` and birth
witness, and removes its stale `running` lifecycle through daemon child-exit
tracking, before releasing the requester. The metadata CAS compares both PID
and birth time; an older exit cannot retire a replacement. A failed readiness
report may not have given the daemon a Session id, so startup retains its
failure-path CAS using the same tuple-guarded projection. Explicit Stop keeps its attachment-fenced
retirement and `stopped` publication described above.
An ordinary daemon Stop that proves the exact plain runner has exited can
retain its PID, birth and recorded native transcript address in the same
owner-metadata retirement record. In 0.3 development, linked Takeover Resume
uses that observation for the same retained Session and source when a complete
local marker census finds no current writer. It still checks local process
liveness. Older retirements without that observation leave quiescence unknown.
For a confirmed absent plain runner with no terminal-host descriptor, daemon
exit tracking retains the existing plain `controlServiceabilityV1.retired`
projection while removing the PID tuple. A later Stop consumes that proof through
the same recovery and retirement writer, rechecking its observation, absent
runner tuple and descriptor before publishing `stopped`. Startup clears the old
plain-retirement projection when it publishes a new runner. A readiness failure
before physical exit, an unreadable descriptor, or historical metadata with no
PID and no retirement proof cannot supply this fact; Stop continues to refuse
unproven topology. This does not classify an unexpected exit as a clean Stop.
A generic `runtime-ended` event is insufficient: it can report unexpected native
exit even when host cleanup exits zero. Disconnected status wording uses Stopped
only when the viewer can read the exact terminal lifecycle value; absent,
unrecognized or unreadable owner metadata stays Offline (list surfaces may keep
their Last seen wording). The string field remains tolerant of unknown values;
historical inactive Sessions are not backfilled from presence.

Several tracked runner generations can coexist while predecessor cleanup settles.
Private daemon-service ingress selects the generation matching both presented
capabilities, then performs the existing exact authority and currentness checks.
A mismatched predecessor is not a veto on its authorized successor and does not
lend that successor its authority.

The daemon's confirmed runner-exit path, both requested Stop and unexpected exit,
consumes [`endOwnerRemainder`](../apps/cli/src/daemon/processes/endOwnerRemainder.ts):
fresh census and the one ownership owner identify the Session's remaining proven
members for the one tree terminator. Unreadable evidence, replaced generations
and a resumed owner cannot authorize an older exit's sweep. Likely survivors feed
the same two-pass Left-behind owner; daemon startup also observes ended-owner
leftovers. These physical observations use retained requester attribution: they
never recover unrelated Account contexts or await Home admission/settings reads.
Native evidence stays fresh, including the final signal authorization; missing
attribution is not replaced with the custodian's identity. Interactive process
reads retain the existing requester-recovery path.
Tree capture retains observed identities, including UID/SID-isolated descendants;
it grants no permission to signal them. An unavailable capture does not veto the
exact tracked runner's existing graceful Stop authority. Capture and ownership
observation failures retain their native code and phase in `processFailure` on
the incomplete Stop result. Confirmed runner exit still releases its tracked
Session after the normal exit settlement; uncertain remainder cleanup is reported
as `process_owner_observation_unavailable`, never as confirmed cleanup. Retry the
archive after exit settlement; remaining processes use the existing Left-behind
inspection and termination flow.
A deliberate process Action stamps the existing Session stop intent
before the first signal, so exit retirement records a person's kill rather than
restarting it as a crash. Explicit Stop of an already-dead tracked runner records
the same intent and awaits the existing exit lifecycle, final presence and inventory
settlement; physical absence alone is not a successful Stop receipt. An incomplete
settlement retains custody for an explicit retry. Once the terminal-host descriptor
is positively absent, historical launch metadata does not retain host custody or
block final-exit inventory retirement. Unreadable or replaced attachment evidence
still refuses retirement; Home finality, control-serviceability publication and
Session remainder cleanup retain their existing obligations.

In development source, Archive can leave an active publisher in place. Stop
capture and final runner-exit capture can still select that publisher. The
existing fenced close clears activity while preserving the archive timestamp.
Final runner-exit and startup-orphan settlement share the classification of
`archived`, `not_found` and a peer's explicit `unsupported` refusal as permanent
terminal unavailability. They release dead-runner custody without claiming
terminal authority or repeatedly requesting it; independent terminal-host custody
still follows its physical evidence. Missing Machine transport, internal errors
and inconclusive authorization refusals retain recovery evidence. In particular,
a disconnected socket is a transport failure, not proof of an unsupported peer.

Development-source durable resume admission has a separate
[Protocol-owned Stop record](../packages/protocol/src/sessions/metadata/sessionExplicitStopV1.ts).
Its shared reader distinguishes an absent record from malformed authority and
returns `eligible`, `held_by_person`, `archived`, `machine_unavailable` or
`authority_unavailable`; archive takes precedence over a hold. The hold includes
an admitted Agent stopping another Session of its requester, with `managerSessionId`
recording that Stop's admitted creator. A person may resume either kind of hold.
An Account-backed Agent may address any Session its requester owns with
`session.stop`, `session.archive` and `session.unarchive`; a host-declared corpus
or a Workflow an Agent started stays in its led subtree. Headless `session.open`
Resume of another Session is admitted only for the caller's direct managed child
(the led-subtree row's manager is the caller); `session.open` otherwise remains
current-Session-only. The existing `requestInactiveSessionResume` owner retains
its separate current-manager check and person-only handling of older holds
without creator evidence; it cannot widen that Action boundary.
Native launch rechecks the current manager, requester, Home and Machine; Action
enablement and approval policy still apply. Only successful exact native Resume
clears the observed hold; a transport acknowledgement cannot clear it.
Signed Stop metadata phases retain their original Action root for the exact
Session read and owner tuple. Home admits a Session caller's Stop through its
requester's ordinary access to that Session, not through the caller's led subtree.
Signed Open metadata phases remain bound to the original caller's own Session.
Ordinary Account access and current publisher admission still apply.
Clearing compares the observed request identity, so completing an older Resume
cannot erase a newer Stop. This metadata
contract does not replace physical Stop settlement or authorize a launch from
`active: false` alone.

In development source, automatic launch refusal retains that same closed reason
through the private launch-admission hook and the existing `launch_error` detail
on `SPAWN_VALIDATION_FAILED`. It is not a daemon-connectivity failure. Pending
activation preserves its retryable disposition and leaves the message queued
(the composer never marks it Blocked); the client submit result retains the detail.
The daemon's automatic respawn treats a `held_by_person` or `archived` refusal as
terminal: it logs one "Respawn suppressed" warning and stops, since only a
person's Resume or message send, a managing Session's Resume of its own Stop, or unarchive can change that admission. The composer reads the canonical
persisted admission to show “Stopped by you” with the existing Resume action when a stopped Session
still has queued input, instead of a generic queued message or a retained Guard wake promise. None of
these presentation facts can clear a hold or admit a launch. A loaded-daemon
replay remains separate from source validation.

Only a person's explicit message send resumes a held Session (see
[Pending delivery](pending-delivery.md)). The two send owners,
`submitSessionUserMessage` and `sendSessionMessage` (with `explicitMessageSend`
and `present_user` authority), apply that one rule from the Protocol admission
reader and attach the existing `user_request` Resume authority for that send only.
A send from an agent or manager Session, an Action, automation or a workflow stays
held. Its result is `held` with the cause `held_by_person`, or `held_by_manager`
when a managing Session authored the Stop. When the sender is that manager, the
result also names its recovery: a headless `session.open` with `intent: 'resume'`,
which `resolveSessionResumeControlIntent` admits for any Agent of the Session's owner,
and for another person's Agent only as the current direct manager.
The one hold writer, `recordSessionStopIntent`, never lets a manager's Stop replace a
person's hold; a person's Stop still replaces a manager's. Readers present the held
cause through `readSessionInputHeldCauseV1` (`SESSION_INPUT_HELD_CAUSES_V1`).
Everything that is not a new send stays held:
daemon restart and respawn, machine reconnect, unattended pending activation,
connected-service continuations, Session Follow occurrences, returned answers and
Runs started by automation. The memory worker's hint Runs never target a Session
at all: `runMemoryHintsExecutionRun` starts them in the daemon-owned detached
scope (`execution.run.start` with `sessionId: null`), so a hint never resumes an
inactive Session or spawns its runner. The prompt carries the transcript text and
`commitHint` writes the result to the Session; the hint cursor advances only on a
committed shard, and a failed Run uses the per-Session hint failure backoff. The
runner comes from `hints.summarizerRunner` through the background task runner
owner (below). An unroutable legacy explicit choice pauses hint generation
until the person picks a runner in Memory settings. Nothing ready throws
`LlmTaskRunnerUnavailableError` before any Run starts, and the hint pass backs off
as for any failed Run. The indexer reads the Session's own Agent from the same
Session fetch that opens its transcript and passes it with the hint; that Agent
wins Auto's cost ties. The Resume owner
treats a request that names no authority as automatic, so only a named person's
Resume, or a new send, crosses a hold. Stop keeps the opposite default on purpose:
a Stop with no authority still records the hold.
Sends do not delegate to unattended daemon activation, which stays automatic. The
daemon's fresh explicit launch admission waits for the physical Stop and clears
the observed hold only after an exact successful launch; an archive still refuses.
A failed resume (machine unreachable, spawn failure) leaves the row queued and the
hold in place and shows the true reason, not a raw code; the next send or Resume delivers
queued input in its existing order.

Processes and widget Session Stop use the existing `lifecycle_control` intent
through the same exact-runner Stop owner as Guard: they free resources and let
the next ordinary message request wake. `recordSessionStopIntent` owns whether
an admitted Stop writes the durable hold. These resource controls neither write
nor clear a person/manager hold; Info → Stop session retains its `explicit_stop`
hold and still requires an admitted Resume or a new message send. A Session's Start again/Undo result
remains `already_wakes_on_next_message`, without changing Stop metadata.
The physical Stop barrier, requester custody and later-Stop launch fencing
apply to both intents. This describes development source; loaded-daemon replay
is a separate validation step.

In development source, the hosting daemon can observe pending Session follows
without a receiver host. The existing exact-Session Account-change callback and
startup/reconnect visitor pass the strict inactive observation to
`sessionFollowOccurrenceDispatcher`. Original-backed events enter Pending there;
an unavailable dispatcher or source range cannot fall through to another wake.
Only a fully traversed source may offer a manager's waiting Turn or an
ordinary/manager/rule route's selected stalled Turn without an original input,
using the same `shouldWakeForSessionFollowWorkerUpdate` selector as live intake.
Transcript Goal changes and human messages cannot select that Turn-only wake.
The probe checks
the committed Home, Account, Machine and installation, opens the source under
the captured requester's Home, and delegates eligible launches to
`requestInactiveSessionResume`. An unrelated Session change does not start an
Account rescan. Selection and launch neither clear a Stop hold nor advance source
progress; the resumed host retains native admission and acceptance ACK ownership.
Private rule selection and Turn-only accepted progress retain the
[Follow boundary](session-collaboration.md#read-state-follow-and-awareness);
neither the source hydrator nor the receiving Session runner becomes another
private-rule reader.
Loaded-runtime validation remains separate from these source mechanics.

Fresh positive zombie observations count as exited even if native ownership
enrichment has disappeared before reaping. Live and unknown members still require
the same current ownership proof before any signal.
Runner-bound control retirement may clear that runner's historical hosted
projection only while the descriptor remains absent and Home metadata still
matches the departed runner; a retained host or replacement runner refuses it.
Windows runner-held Jobs survive daemon restart without
kill-on-close; after holder death, the owner tag and captured tree supply fallback
evidence. See [machine processes](cli-architecture.md#machine-processes-03-development).

The daemon stages a confirmed unexpected host loss as an exact Turn failure with
the `session_host_lost` runtime issue. Follow can deliver that failed outcome from
the retained Turn. The Home gives that Turn the prompts it had accepted, because the
host could not record them; where the answer ended stays unknown. The App transcript
and `happier session history` say below the answer that it was cut off. A deliberate Stop settles an active Turn as cancelled through
the existing Stop path. Outstanding questions retain their own lifecycle.

Startup reattaches live runners through the existing Session markers. Dead-runner
markers instead enter [orphan settlement](../apps/cli/src/daemon/sessions/publishOrphanedStartupSessionEnds.ts)
on the machine transport's connected edge, not when asynchronous connection is
requested. The same serialized publication path retries retained evidence on
reconnect or publication resume. Marker cleanup follows durable exact-turn staging
and authoritative terminal capture/finalization. Obsolete evidence for a recovered
live Session is staged without ending that successor. Every retry also checks the
existing live-runner owner before capture and again before finalization, since a
Session can resume after the startup scan or while capture/staging is in flight.
Failed or quiesced settlement retains the evidence. This recovery does not signal
a surviving runner.

Generic native-IO roots without Run/service identity belong to Happier itself;
their spawner's existing abort/timeout owns cleanup, not a shared-tag sweep. An
instant-exit bare Exec with no observed native subtree settles its lease as
`ended` with `remainder: 'unobserved'`: nothing known to clean, not proof that no
descendant exists. A detached daemon-tagged child whose spawner's end is unproven
remains Proven Happier's, not Left behind. Captured subtrees and explicit Run or
service custody retain their existing confirmed-settlement requirements.

In development source, long-lived Agent processes run under the per-Session
holder ([CLI architecture](cli-architecture.md#per-session-agent-holder-03-development-source)).
A placed Session also routes managed services, MCP subprocesses, readiness probes
and native terminal Agents through that placement owner. Host process custody
and output wrappers cannot override the target. The target launch mapping owns
executable paths, workspace paths and delivered credentials; an unmapped executable
refuses with `agent_cli_target_unavailable`, without falling back to this Machine.
Workspace commands (including Git, language servers and terminal shells) use the
same target holder through the admitted workspace source. Machine control-plane
processes and the provider's transport carrier remain on their owning Machine.
Unplaced Session helpers retain their local launch behavior.
A runner crash therefore leaves the Agent and its in-flight turn running; the
holder keeps unacknowledged output for the next runner that attaches. Stop is
unchanged: the supervisor ends the Agent's process group through the canonical
tree terminator, and the holder reports the exit and leaves once that exit is
acknowledged. The daemon's runner-exit path (`onChildExited` → `endOwnerRemainder`)
still ends a dead runner's remaining Session members, including a held Agent, until
respawn adopts holders.

### Project finite worker execution (0.3 development)

The existing [worker admission owner](../apps/cli/src/workspaces/execution/projectWorkerAdmission.ts)
owns process-local FIFO admission and finite reservations, not a second Session
queue. The [finite Project Action owner](../apps/cli/src/workspaces/projectSetup/projectFiniteAction.ts)
captures the SOURCE declaration and exact target, reserves before clean Workspace
Sync preparation, then reviews copied TARGET definitions, setup and environment
before final PTY admission. Queue acceptance is not execution or setup completion;
copying, setup and running are observations of the same retained Action operation.
Queued work uses the authenticated Machine socket's opened finite policy.
A vitals sample rechecks a memory-blocked head when its observed capacity
changes. Slot release, cancellation and finite policy changes wake the FIFO
through their existing owners.
Cancellation while queued can prove no launch. After preparation/process custody
begins, uncertain cleanup retains that operation, output and reservation until the
canonical owner proves settlement. Inspect and explicit Stop observe/control the
same occurrence rather than replaying it or releasing capacity from elapsed time.
When Monitoring is Off, a memory-blocked FIFO head stays accepted and reports
the cause through Action progress. Monitoring changes reach the queue through
the sampler's existing subscription. The worker can reserve once a fresh
sample shows sufficient memory.

Native Project preparation's existing failed-phase diagnostic includes the
pending sub-operation and, on cancellation, the aborted launch, ingress or
operation signals plus a fixed abort-reason category. Runner-authority refusals
name the failed snapshot, Session, source-custody, process or turn-witness
predicate. These diagnostics contain no exception text, paths or credential
values and do not change cancellation, retries or preparation deadlines.

Worker-copy retirement uses the existing [Project worker Action](../apps/cli/src/workspaces/execution/projectWorkerAction.ts)
and Workspace Sync relationship owner. Active queue/preparation/process/Service/Sync
dependencies can refuse retirement. Removing a relationship definition and removing
copy bytes are distinct outcomes: confirmed definition retirement followed by
uncertain byte removal remains `outcomeUnknown`, requiring inspection, not automatic
retry. Long-lived Services use their managed-process/native custody owner and do
not consume the finite FIFO lifetime reservation. A confirmed Stop during Service
Move is retained before cancellable copying; unconfirmed Stop is not settlement.

These are development-source ownership contracts. New-machine acquisition, cold
wake, foreign-requester Source/Sync authority, compound placement-save + Move and
their composed live journeys remain separate integration obligations; this page
does not claim those paths are available or release-certified.

### Managed activity inventory

The daemon's [managed activity inventory](../apps/cli/src/daemon/lifecycle/managedActivity.ts) reads the incumbent Session/input, execution budget and marker, Action operation, PTY, Workflow, Service, transfer, Sync and installation owners. It is a private projection, not another work registry. Missing or failed applicable coverage remains unknown. The transfer bootstrap can prove absence when its canonical configuration explicitly disables direct transfer; an unavailable enabled owner cannot make that claim. The requester summary projector takes this same inventory input; its authenticated reader and authorized requester identities remain a separate Machine-access seam. Retention-only custody is not reduced to the summary's three public count columns.

In 0.3 development source, passive publications refresh only the owner that
invalidated its facts, retaining the other owners' latest projections within the
inventory lifetime. An Automation claim observation therefore does not demand a
fresh read of every settled Session. Within the Session owner the same rule is
row-level: a runner's `/session-activity-changed` names its Session, so the
passive refresh rereads only that runner's live work and keeps the others'
latest successful observations; unattributed edges (process set, transport,
startup webhook, exit) reread every runner. Explicit inventory and decision reads still
query every live owner; concurrent full reads share only an in-flight observation
at the same invalidation edge, never a completed or partial passive result.
New owner edges capture immediately, and superseded observations cannot publish
late or confirm idle. Disposal releases the retained projections.

In 0.3 development source, the daemon's Workspace Sync runtime compares Project
scope, WorkspaceRefs and relationships with its successful reconciliation input.
When no relationship belongs to the local controller and its activity coverage
is complete and empty, equal refreshes advance Project graph settlement without
enqueueing material Sync work or resetting the Machine's idle interval. Installed
local relationships retain native bootstrap and custody reconciliation, including
while their desired inputs are unchanged. Changed inputs retain normal busy
admission. Project withdrawal, failed or partial recovery, and supervised sidecar
replacement require reconciliation even when desired inputs are equal.

Publisher reconnect reads this same inventory through the reserved server-origin
Machine access-loss receiver. Only attribution matching the current Home, Machine
and installation supplies requester subjects. The Home combines them with
Session AccessKey subjects and revalidates current effective access. In current
0.3 development source, withdrawal refuses the next admission and closes
open-ended interactive access, including terminals and preview streams. It does
not stop already-admitted finite Session, Action or Service work. Those owners
retain settlement and explicit Stop; a surviving grant preserves access. Missing
attribution or coverage remains incomplete rather than a claim that all requester
work was recovered.

Session absence requires exact committed runtime activity and a current Pending projection: the runner reads the authoritative Session snapshot once per Session socket connection (and whenever its projection is unknown), after which live `pending-changed` updates keep it current, so idle activity reads issue no Session read. Absence also requires no accepted, returned-batch, preparing or dispatched input custody. Content-free host notifications invalidate observations; they do not authorize idle. A foreign requester's unavailable Session transport remains unknown. External execution markers are observed on demand through the existing registry's native directory watcher; uncovered or failed observation cannot prove idle.

In 0.3 development source, that same Session live-work read also includes live
host subagents, Agent activity headlines, and pending permission/question requests.
A settled turn cannot prove absence while any of those remain active or unknown.
The runner retains the per-Session `settledAt` anchor; reconstructing the daemon
inventory does not restart it. Retained PTYs expose their own last-activity time.
Inventory subscribers receive owner invalidations even when another owner keeps
the aggregate busy, through the existing change-or-deadline wait primitive.
Healthy-process heartbeat checks retain process and terminal supervision, but
do not invalidate Session work: process presence proves no work-state change.
Actual host activity and lifecycle notifications still invalidate the inventory;
explicit reads, including final eligibility checks, query fresh live Session
work. Unavailable coverage remains unknown until a real notification or read
recovers it; a healthy process alone cannot authorize idle. Passive daemon-state
publication is not fresh decision authority: Guard, idle confirmation and storage
eligibility retain their explicit live reads.

Guard eligibility reads drafts through the Session's current requester-qualified
Home credentials, scanning the canonical V2 Account draft listing for all of that
Session's address kinds without decrypting draft content. Unavailable or expired
authority, unsupported listings and incomplete reads cannot prove draft absence.
Eligibility also uses the canonical inactive-Session resume builder with fresh
owner metadata from that admitted transport; this read alone does not stop,
resume or discard a Session. The daemon's development-source memory ladder
consumes this predicate and the process-ownership owner's verdicts. The same
planner supplies its preview and execution choice; unknown ownership, activity,
visitor counts or recovery support cannot authorize a stop. Only a later minute
after exact process absence and the cooldown can establish measured relief.
The service rung targets only Project services with their captured Stop and
existing Start again. Every listener must have a known connection-free sustain
window, and the same live-work inventory must prove no working Session in that
Project workspace. Active subagents and waiting questions count as work; unknown
workspace or listener facts remain busy. Session-linked plugin services are not
service-rung targets: their Session is the stop and next-message wake unit.
Guard reads the existing LocalServices refresh's native observation before HTTP
presentation enrichment. The same single flight still owns the full published
inventory; a later Guard reader waits for its fresh successor rather than treating
an earlier completed socket observation as current.
Guard lifetime and watch cancellation retire only their awaiting reader, including
pending ownership and Session activity reads; the shared native/inventory producer
and its normal publisher remain live. This reuses the existing change-or-deadline
primitive without adding a timer or cancelling another consumer's work.
The Guard's planning tick reads the live-work inventory with the `changed` scope:
runners push an invalidation after every live-work change, so each owner rereads
only what its pushes changed and an idle tick makes no runner RPC. That read is
never an action confirmation: a Session stop's SessionStop admission and a
browser or service fire still read fresh facts.
This does not certify the composed loaded daemon or the visual Guard tab.

The development CLI's [process census](../apps/cli/src/processes/census/processCensus.ts)
owns native observations for Guard, Processes, inventory and custody. Linux
consumers request their needed fields; inventory retains machine-wide ownership
evidence and enriches listener command ancestry. Its procfs adapter reads to EOF
without a 64 KiB allocation for each small file. Only successful process-local
page-size evidence is reused across captures; mutable ownership/command evidence
stays fresh. The census has no timer. Inventory ticks follow its existing watch
or summary demand, and Processes releases sampling when its last viewer leaves.

The current Session input-admission owner also receives `session.guard.notice`.
Its exact-current publisher writes the content-free shared `sessionGuardStateV1`
countdown or clears it, and a new runner clears the previous presentation on
startup while retaining the optional Session ceiling override. An explicit
`ceilingBytes: null` disables that Session's cap; absence inherits Machine policy.
The live publisher and authenticated inactive-Session metadata CAS share the
same override mutation. A stop receipt first records requested intent at
`activity/session_stop.v1` and commits that reference on the existing informational
transcript message. The exact runner's exit owner settles the same record to
stopped before retiring its requester resources; rejected eligibility and native
stop failures settle it to cancelled or failed. Publication uses that runner's
admitted requester Session record port, bound to its Home and current authority.
On a shared computer, idle-stop eligibility uses the running Session's retained
access. For a Session-only sign-in, Home checks its existing signed Session
admission and returns only whether the Session has a draft. The local runner
publishes stop intent, and the exit owner settles the same receipt through that
admitted access. A plain Session can use its retained owner sign-in. These paths
use the Session's admitted content mode and require no guest Account key.
Failed exit publication retains the existing exit custody for retry. The mounted
transcript marker observes the current record through the Session record repository;
pre-stop intent never proves exit or freed memory. Stored record reads tolerate
unknown fields. The daemon remains the guard policy and stop owner and must not
stop on a failed receipt. Warning
delivery uses the existing Activity dispatcher, the current requester Account's
catalog and the shared Machines channel. These development-source seams do not
certify loaded-daemon behavior or the visual countdown/action consumers.

The Linux process launch composer delegates systemd argument construction to
the user resource governor. It can prepare an ordinary scope when a user
manager is available without memory-controller delegation. An explicit Session
memory ceiling requires usable scope preparation.

Linux scoped Session launches use the existing native support helper's
`scope-exec` operation to retain scope membership until the runner exits. It
reads that scope's `memory.events` OOM counters once before returning, including
when no Session soft ceiling is configured. The exact launch unit qualifies its
private exit capture; the existing ceiling/Activity owner consumes it before
remainder retirement and records positively witnessed kernel OOM kills. A signal
alone supplies no OOM attribution. The existing accepted-runner marker retains
the launch unit across daemon reattachment. This adds one small native wrapper
per scoped Session and no polling or collection change. On systemd v253 and later,
the user resource governor sets `OOMPolicy=continue` for jobs-slice Session scopes.
A kernel OOM kill of a tool process can then leave the runner and Agent running.
The exit capture records the witnessed kill when the runner exits. Earlier systemd
versions retain their manager's default scope policy. macOS and Windows retain
their existing behavior without Linux OOM attribution. These are
development-source contracts, not certification of the composed loaded daemon.

Retained terminal warnings project `terminalGuardStateV1` through the existing
terminal list owner, without manufacturing a Session id. Machines warning data
carries the exact Session or terminal Action targets and a stable occurrence id.
Notification consumers bind its URL routing to an admitted Home before producing
complete Action inputs, rather than substituting the active Home.
The shared current-state predicate lets notification consumers dismiss a cleared,
replaced or completed warning. Session-custodied terminal warnings and ceiling
attention use the same requester runner's notice/dispatcher path without replacing
Session presentation. The terminal and guard owners retain cancellation and stop
authority; this data seam adds neither a clock nor a second notifier.

Memory-guard episodes use that same Machines notification channel once the
daemon reports calm or no remaining steps. The episode projection carries only
the Machine/episode identifiers, action counts, freed bytes and whether a look
is needed; private activity subjects, notes and requester attribution stay in
the activity owner. Session stop warnings remain separate occurrences in the
same channel, not a notification for every completed step.

In 0.3 development source, semantic withdrawal uses the existing [Pending mutation owner](../apps/server/sources/app/session/pending/pendingMessageService.ts) through `POST /v2/sessions/:sessionId/pending/:localId/withdraw` and its Run-scoped sibling. Its result distinguishes confirmed removal from consumed custody or uncertainty. Only confirmed removal can restore the captured structured composer document, and only while its Account/Home and document revision remain current. Legacy Pending `DELETE` remains a separate primitive: predecessor success without that semantic result is not proof that input was withdrawn. An older server's unsupported semantic POST must not fall back to a mutating DELETE. These wire semantics do not certify the still-unverified composed cold-wake or UI integration paths.

Aggregate idle begins only after all applicable owners prove settlement. Real owner invalidations reset that interval, and an asynchronous snapshot invalidated during its read cannot confirm idle. The authenticated guest bridge rechecks the exact retained row, revision and controller around a fresh closed-admission read. Its unused-stop cause can reopen independently of temporary drain, plugin handoff and irreversible shutdown. Only the safe activity decision is published through existing Machine daemon-state updates; references, attribution and content stay private. A committed idle bridge reply can additionally carry the current guest installation's signed evidence, binding that exact row and guest-measured interval. These are development-source contracts, not loaded-runtime certification.

Activity reads own short guest-local probes: the guest releases the probe before
replying with signed idle evidence, including when delivery or the controller's
operation later fails. The selected unused interval and approval wait retain no
probe drain and do not depend on a second resume RPC. The native-effect guard
confirms idle again and retains admission closure immediately before Stop/Delete;
once native IO may have started, an uncertain result does not reopen admission.

An external after-idle Stop/Suspend/Delete uses the original accepted Action root and
controller installation signature through the existing Machine transport. Home
derives the private activity/drain destination from that same current control
request's admitted intent and exact retained guest, while rechecking the original requester's
Manage admission. The guest consumes Home's exact Machine admission and returns
its typed activity/drain decision. The controller's Action credential stays at Home
for this relay. The requester needs Manage on the controller, without a separate
guest grant or access to guest Account key material.
This narrow retained-control bridge does not grant ordinary guest access; loss of
controller Manage or retirement of the retained control closes it.
Reopening releases only an actually retained drain target and does not authorize
fresh activity reads or drain admission after retirement.

For controller-free Account rows, the same root issuer qualifies the signed
guest or private Account daemon through
`resolveSignedManagedAccountExecutorInTx`. Its existing signed binding carries
the exact power/delete input in `managedAdmission` and the retained guest in
`managedAccountExecutor`. Activity/drain spends that owner fact against the
active row, control request and intent; it does not repeat executor eligibility.
Plain and encrypted HTTP roots carry the same control projection. Native
controller roots retain their existing Manage admission and guest transport.
This is an unreleased 0.3 contract; it adds no signer or stored authority.

The daemon's managed-policy runtime sends one installation-signed census for the managed IDs selected by each processed change batch. Home reads those rows and their current wake targets under the existing controller scope. A single selected ID uses the existing exact request. Requester admission and native credential reads use their existing single-row selectors. The daemon maps an enrolled guest change to the corresponding managed row it already tracks and requests that row without refreshing native credential bindings. Controller currentness, reconnect/recovery edges and hints without a known managed identity use the complete controller census when reconciliation is required. Targeted accepted Pending/Run work and Team admission changes use the same invalidation owner. The existing Account-feed reader classifies these wakes; unrelated Account, Pending and Run traffic does not schedule a census. Changes to an origin already held by a driver still reconcile that work. Managed controller replacement also invalidates the former Machine, so coalescing the managed Account row cannot hide retirement from its old controller. Daemon startup mounts that single subscription owner with the current Machine transport and retires it on replacement or shutdown. Replacing the retained native resource or enrollment retires the old held policy lifetime; the driver's own intent/submission progress does not. Selected idle/deadline waits remain with the native driver, not a polling loop. Automatic policy effects still pass through current Actions policy and its existing approval Artifact lifetime; installation signatures do not substitute for human Ask approval. Approval retains the same host operation and approved execution context. These development-source paths still require composed and loaded-runtime validation.

Within an Account, automatic Start or Resume uses one pending Ask for the
managed Machine and reviewed revision. Sends that wait for that Start keep
their own operation receipts. After a recorded refusal or a failure before
the native effect, a fresh attempt can open one successor Ask for that
revision. The earlier Ask retains its decision.
For a finite CLI Send, Home's signed wake target identifies the shared Ask in
the requester's Account. The CLI shows the pending Power approval while its
original Send waits. Approving Send does not approve the separate Power action.

For unattended native credential reconciliation, the signed census selects
the row by its retained controller Machine and installation and returns its
qualified bindings. The daemon applies that result directly. The approved
credential-install Action continues to use its signed operation context.

Policy preparation reviews the native effect without admitting a new desired
intent. The approved callback rechecks the retained row and then commits that
intent before native submission. A finite external Action also rechecks its
original Session publisher through the final guarded wake transport boundary;
retiring that publisher cannot leave a valid wake authority behind.

The installation-signed census also rediscovers canceled creations awaiting
immediate cleanup before resource/Machine binding. The same policy driver can
delete a declared, retained native-operation handle; unknown handles remain
recovery work and cannot supply a native target. No new cleanup queue is added.

## Background-service process custody (unreleased 0.3)

The plugin background-service lifecycle owner also runs host-owned background
services. It owns demand, coalesced follow-up runs, settlement and retirement;
`placement: 'process'` selects its child-process adapter rather than a second
runtime or managed-service registry. Launch uses the binary-safe Happier CLI
launcher and the shared
[`process custody`](../apps/cli/src/subprocess/supervision/processCustody.ts)
and supervision owners, including process-tree termination and Windows Job
custody. The ordinary process census observes that child independently of the
daemon.

The daemon retains admitted source custody, currentness and invocation authority.
The child runs the selected runner and consumed reader surfaces from that admitted
source. It cannot publish a catalog, admit Actions, start sibling contributions or
migrate public daemon databases independently. Its service bridge delegates those
operations to the existing bound daemon owners; public database callbacks and
transaction handles retain their original ownership.

A finite demand runner returns when its work is complete. The lifecycle joins
child termination before reporting successful demand settlement; the next demand creates a
new child.
Plugin retirement and daemon shutdown send abort and join that same path. A crash
is a visible background-service failure, not successful completion. Host placement
adds no idle timer: work settlement decides when a demand child ends. The
[plugin platform contract](plugin-platform.md#background-service-placement-unreleased-03)
owns declaration defaults, caller cancellation and process-service availability.

## Managed service custody (0.3 development)

Daemon stop and self-restart retire daemon-owned Provider gateways through the
managed-service owner. Shutdown joins gateway retirement within its existing
budget even when independent Project or plugin cleanup fails. The successor
starts its own Provider gateway when an admitted caller needs one.

The managed CLIProxyAPI companion uses the managed process supervisor's stdin
pipe as its starter lifeline. When the starter exits, the pipe closes and the
companion uses its signal shutdown path to close the HTTP listener and exit
cleanly.

The daemon's existing heartbeat recovery also discovers Linux service scopes
from the native process census when their endpoint projections are gone. Scope
names must identify the current Happier home, and every surviving member must
have the existing ownership resolver's ended-service proof before the process-tree
terminator acts. Live and unknown owners remain untouched. This adds no recovery
timer or store; Windows and macOS retain their existing projection-based recovery.

Non-Session ACP readiness probes use the host's existing process-tree terminator
on every platform. Cleanup retains launcher ancestry until that owner captures
and settles the tree, then closes the ACP connection and pipes. A launcher exit
alone cannot prove descendant cleanup. This is development-source behavior;
source, compiled-module and loaded-daemon validation remain distinct evidence.

Declared Agent catalog preflight combines the daemon lifetime with the exact
plugin consumer and runtime retirement signals at the host catalog projection.
Daemon shutdown therefore cancels native preflight execution before RPC draining
can postpone registry disposal. The existing Exec and managed-service owners join
process cleanup; admitted mutations retain their own drain lifetime.

The incumbent [managed-services owner](../apps/cli/src/plugins/runtime/invocation/services/managedServicesOwner.ts)
and [process supervisor](../apps/cli/src/plugins/runtime/invocation/services/managedProcessSupervisor.ts)
own both plugin-scoped services and host-admitted Project services. Project
admission carries the accepted Workspace, source-qualified declaration, cwd,
reviewed effect and authenticated requester attribution into the same semantic
entries. Built-in Project services do not fabricate plugin identities. Their
actual supervisor-issued instance id, not the stable declaration id, identifies
current controls; feed and preview consumers project the same handle and snapshot.

Machine Services observes the installed Caddy recipe through the same
supervisor. The recipe owner confirms the exact container declaration and the
existing Docker engine event stream updates its process state. The Machine
custodian sees the read-only infrastructure row and its C1 notice after an
observed stop. A running process recovers that notice. Domain observations own
endpoint readiness. Detaching the observation leaves the native service running.

In unreleased 0.3, the managed-service runtime assigns closed reasons to its
`plugin_managed_service_unavailable` failures. Service Start carries the reason
in the existing Action cause's `nativeErrorReason`. The Services row uses the
same cause for immediate and retained failures. The runtime error includes
known service and plugin IDs in its details. Reasons describe the condition
without secret names, values, or paths.

Workload-consuming Domain reads join the installed Machine's existing
Environment-service recovery before selecting the managed Compose service.
Domain verification and removal do not require workload recovery. An unavailable
service retains its typed failure step, cause and recovery remedy.

Machine Service catalogs and reboot facts share one disclosure selector. A
Workspace Service remains visible to its requester or to the Machine custodian
through the receiver's admitted Account custody, including after the requester's
grant is removed. A Manage grant alone does not disclose another Account's
Workspace Services. Environment Services retain their Environment read policy.

In 0.3 development source, `services.managedServices.observeWorkload({ serviceId })`
exposes a host-admitted retained generation through that same disclosure selector.
The opaque handle reads and subscribes to the incumbent Machine Service row
(health, endpoint and projected ports), and delegates native controls and logs
to the existing Project handle. The host captures the admitted resource, Machine,
control operation and invocation lifetime; plugin code cannot supply authority
or source custody. Disposal removes this observation and log subscriptions without
stopping the native workload. Missing admission and recovery failures settle as
typed unavailable results. Deployment-role invocations join the Machine's existing
Environment recovery before attachment; there is no additional native inventory,
supervisor, persistent handle or recovery loop. Observe/link roles do not acquire
native mutation authority.

Environment deployments extend that same Project-service witness with an
`environment` arm. It carries the admitted source-materialization custody handle,
Environment instance, Deployment evidence and Compose service, with no Workspace
or requester. P41 activates the Compose project once; per-service observations
attach to that existing generation with stable ids
`<environmentInstanceId>/<composeService>`. The strict Local Services projection
retains those ids and deployment purpose. Requester access-loss reconciliation
selects only Workspace services. Environment retirement detaches observation;
explicit native controls and deployment teardown own stopping effects. Start and
Restart address the admitted existing generation rather than running Workspace
preparation or Compose `up`. These are 0.3 development-source contracts; composed
and loaded-runtime validation are separate evidence.

An adopted Compose project's protected Target link origin supplies its existing
physical project and Docker engine identity to the same P41 executor. The link's
installation membership selects the imported member; additional members use
their ordinary Environment project identity. Deployment review captures the
current native container generation in its existing input basis. Execution
compares that reviewed basis, then checks the same generation under the existing
native-effect admission before any native effect. This is a fresh review of the
current generation, not a permanent pin to the containers observed at import.
The retained receipt preserves the physical identity for ordinary recovery.

The existing Machine Service list/detail row projects retained native
`configuration.ports` alongside the canonical health freshness. It derives the
port shape from the native facts schema and excludes mount paths; detail reads
retain the complete native facts under their existing disclosure policy.
The own-server launch host resolves declared private service references through
this projection and P21's ready private-network observations. It selects the
active Deployment and exact installation, declared container port, TCP mapping
and bind address on the declared shared network. Missing, stale, stopped or
ambiguous facts refuse with `reference_unavailable`. Same-Environment automatic
references use Compose service DNS and the container port. Cross-Environment
reads retain the original requester; an access refusal never borrows the
installed daemon's Account authority. These are development-source contracts;
loaded-runtime and physical-platform verification remain separate.

After a daemon restart, the managed-services owner joins retained Environment
recovery on the first Services or deployment health/drift read. The installed
Account's existing receipt history and member-version projection select the
deployed version; retained source custody supplies its definition authority.
The cold native discovery shared with logs supplies surviving container IDs
and effective published port bindings from the same native inspection. Recovery
passes that structural configuration through the existing native facts and
Machine Service projection, including an empty ports list for an unpublished
service. It does not reopen runtime secrets or retain raw container environment,
commands or mount paths. The existing per-service observation producer adopts
that generation and owns observation freshness.
The native working directory identifies the retained source receipt; the
serving receipt identifies the active deployment. Those receipts can differ
when Compose reuses a container, so recovery resolves the native source's exact
custody instead of requiring its receipt to equal the serving receipt.
A stopped container remains observable; a removed generation remains absent.
Startup does not scan or restore services, and recovery adds no persisted
inventory or native activation.

Native control settlement is separate from current observation authority. The
supervisor preserves Stop's stopped, accepted, unsupported and
termination-incomplete results. If read authority retires after an admitted
effect, its Action retains the operation receipt but discloses no old service
state or generation. Accepted dispatch is not an observation that the service
stopped; unconfirmed settlement keeps the existing operation uncertain.

In 0.3 development, an adopted Compose watch controls its existing containers
through the same admitted service control and Exec custody as other native
services. Stop, Start and Restart use the watched resource's discovered container
IDs and observe the resulting native state; they never launch or recreate a
Compose project. The Machine row consumes the supervisor's control support
facts, independently of the resource's current running or stopped phase.

The same admitted built-in Compose lifecycle exposes its already-observed native
container identities and PIDs to the daemon's canonical process-root projector.
Only a matching full-ID Linux cgroup-v2 fence in that same census establishes host
process attribution; remote/Desktop PIDs and missing or unsupported containment do
not. The resulting strict `container` Process owner retains the actual Home,
Machine and service, without manufacturing an Environment requester. Processes
requires current Machine admission and current Account read of the exact
Home/Environment before disclosure, including for the custodian. Native ancestry
stays inside the proven fence. This projection adds no engine read or second census
and does not establish activated-resolved-configuration attribution/freshness.

Host health consumers subscribe through the Project handle's `observeHealth`
projection, produced by the same supervisor snapshot writer. It emits state,
native phase and readiness only when those facts change. A separately retained
failure diagnostic still updates full snapshot readers without publishing a
second unhealthy transition. Service identity and C1 tuple encoding live at
Protocol's Local Services owner; receipt and actor changes are evidence rather
than new service identities.

The target daemon's `machineNativeEffectAdmission.ts` owns finite native-effect
exclusion. Callers admit the complete rendered project, native-volume, host-bind,
engine and setup key set once, then retain the same host-only context through
nested stages and native settlement. Equal canonical bind sources conflict even
across engine endpoints; ancestry alone does not. Engine effects exclude all
workloads on that engine, while unrelated projects remain concurrent. Receipt
publication does not release this custody. Unconfirmed native termination keeps
the keys unknown until their provenance owner re-observes settlement; old,
foreign and retired contexts cannot dispatch or replay work.

In 0.3 development, setup consumes `resolveMachineSetupNativeEffects` before
admission or credential delivery. The existing setup impact classifier distinguishes
local Docker/containerd service or Docker-configuration effects from authored
scripts targeting their execution environment's selected engine. Local effects
use exact engine keys when native-service/process/socket evidence proves the
binding; an ambient Docker context ID or caller-provided configuration path is
not that authority. Without exact binding, local system Docker/containerd and
configuration effects conservatively cover the union of observed Docker engines
on this Machine. The inventory comes from the existing engine observation and
native-effect custody owners, including unsettled effects. If neither retains
an identity, the existing native engine reader must obtain one; this is an
observation, not physical-binding or complete-inventory authority. Unobservable
inventory uses the [Machine-wide admission scope](#machine-native-effect-admission).

The same admission owner holds that Docker-only union as one static scope: it
checks incumbent effects and any later effect carrying actual observed Docker
coordinates, so an engine first observed during setup cannot escape exclusion.
There is
no new registry, guessed socket or second selector. Exact bindings remain exact
and unrelated engines remain concurrent with those exact effects. The producer
rechecks recipe coverage before the root setup stage; a change outside the
retained scope returns `plan_changed`, never expands custody. Setup scripts
retain the execution-environment check. Omitting `setupScriptAffects` leaves
downtime unknown in review and keeps the ordinary approval path. Only an
explicit Docker engine effect contributes a Docker probe and engine-wide custody.

The setup interpreter owns which steps can still have effects. Admission uses
that same decision: an already-satisfied prefix before the first effect requires
no native effect keys, while later steps and programs remain covered because
earlier work can invalidate their original observations. Setup callers do not
independently filter satisfied steps or weaken the full-set admission.

Native process metadata may be unavailable to the non-root daemon even when it
can use a Docker socket: Linux separately applies
[ptrace access checks to process descriptor links](https://man7.org/linux/man-pages/man5/proc_pid_fd.5.html).
This uses the conservative union rather than excluding ordinary non-root
rootful-Docker setup or requesting elevation. Configured systemd `Listen` or
`ExecStart` values are not substituted for live physical evidence: systemd can
retain a running socket state after a configuration reload without matching
open descriptors ([systemd v255 socket coldplug](https://github.com/systemd/systemd/blob/v255/src/core/socket.c#L1733)).
The current strict recipe `serviceUnit` contract addresses the system manager;
it does not infer authority over another user's rootless unit.

Native liveness inspection continues under the service watchdog. The supervisor
publishes lifecycle observations only when state, native phase, readiness or the
admitted endpoint changes. Successful ready samples still refresh
`lastHealthyAtMs` for direct snapshot reads; timestamp-only samples do not wake
lifecycle subscribers. Inspection failure withdraws running evidence once, and
recovery publishes the newly observed facts through the same owner.

Managed-spawn and attached services retain successful HTTP/command probe freshness
the same way. An already healthy watchdog sample or repeated readiness request
updates `lastHealthyAtMs` for direct reads without notifying snapshot observers;
a health-state transition still publishes through the supervisor. Probe cadence,
failure thresholds and endpoint-change publication remain unchanged.

Native output is collected only for a failure transition or one explicit failed
health inspection. Healthy and unchanged watchdog observations perform no log IO.
The optional public `ManagedServiceNativeLifecycleV1.logs` callback receives the
existing diagnostic byte budget and admitted invocation context; an adapter
without it retains the failure diagnostic without output. Built-in Compose
uses its already-admitted container IDs and a bounded Docker tail. The supervisor
sanitizes and retains this output as `native_service_output`; it is a bounded
failure diagnostic, not a long-lived Service output reader. Observed resource
death withdraws its endpoint before awaiting output, then publishes terminal
custody after collection so automatic cleanup cannot retire the output read.
The optional `serviceExec` callback is the same kind of additive role for an
adopted Machine watch. It validates an optional Compose-member selection against
the exact retained resource and returns a literal launch. The host authorizes
that launch through the invocation's Exec and runs it through the existing
admitted service command/shell owners. Built-in Compose execs into the selected
running member's container. The Machine row consumes the admitted handle's
optional `capabilities.exec`; it never infers exec support from an adapter id.
Compose publishes sorted, unique `composeServices` in project-level native
observations using the same member-list owner as `serviceExec`. The supervisor
retains it as `nativeComposeServices`, and the row presents it under `native`.

While a managed lifetime is failed or unhealthy, the development Local Services
launcher feed carries diagnostic code, severity, sanitized output and any typed
establishment failure the supervisor recorded. The Services row reads an exit
code or signal here even if Start already returned. Recovery omits earlier
diagnostics from the feed. Private diagnostic details and remediation stay on the
computer. The optional cause uses the existing V1 establishment failure schema;
the daemon, Protocol and App load together for this unpublished 0.3 change.
Optional launch integration warnings use the same diagnostic fields on the
running Service. Project launch preparation produces those warnings independently
of required environment validation and native Service health.

An unexpected Project Service process exit is a failed lifetime, including an
endpoint-free command that exits immediately. The supervisor projects sanitized
output from that process's existing bounded terminal result; it adds no output
subscription or retention policy. After confirmed cleanup, the same semantic
entry retains the failed attempt and its supervisor-issued occurrence for review.
Failed native starters and native resources already stopped at initial inspection
use this same failure presentation. Explicit Stop clears the attempt; a freshly
reviewed retry replaces it through the incumbent owner, and a recovered running
target omits failure diagnostics. Unconfirmed cleanup retains actual custody and
cannot become a settled failed attempt or permission to start a replacement.

Complete Project binding reads join an in-flight establishment at this owner and
re-read its published handle before returning. A pending Start or Move therefore
keeps its native read pending rather than publishing a Machine-unavailable
failure. A failed establishment with confirmed cleanup returns its retained failed
attempt in complete reads, while its Start operation still rejects. Unsettled
establishment, retired custody and lost currentness refuse the complete read;
an incomplete snapshot never establishes absence or Start
permission. Ordinary diagnostic lists remain synchronous views of published
handles. The existing native establishment lifetime governs the wait.

The reload controller retains that one Project custody owner across registry
replacement. Generation-scoped plugin bindings still retire normally. A native
adapter lifecycle is captured for one exact instance while its selected
occurrence is current. Inspection and new effects require current authority,
but retained Stop remains callable after definition or serving retirement.
Starter exit is not proof that the native resource stopped. Endpoint-free
processes report `running` without a URL; HTTP capability and native readiness
are observed separately from process lifetime.

For host-admitted Project services, the same supervisor retains the authorized
launch's selected native invocation capture after successful spawn. Launcher-root
exit or output closure cannot release it while an owned descendant may remain.
The existing cleanup owner releases it only after process-tree disposal and
observed terminal settlement succeed; an unconfirmed Stop retains the same
capture and cleanup for an exact retry. A native resource may truthfully report
its phase as stopped while its owned starter tree remains unproved: whole-service
custody stays unhealthy, not stopped, so the existing Stop policy keeps that retry
reachable. No-launch failures release normally, and ordinary Exec keeps its
existing output/root-wait lifetime. These are source-level contracts, not loaded
daemon or physical-device certification.

The authenticated final-effective Machine-access-loss receiver cancels preparing
Project services and stops entries matching the exact Home, requester Account,
Machine and installation. It rechecks the bound signed Home proof around awaited
cleanup. Serving authority retires immediately; unsupported or incomplete Stop
retains actual custody without retaining preview access. `cancelled_preparation`
requires definitively settled cleanup with no acquired instance, and `stopped`
requires definitive process/native termination. Ordinary shutdown retires this
same owner; no separate service census or registry supplies lifetime authority.

Shared subscription-backed Provider gateways use these same semantic entries in
unreleased 0.3 source. The admitted Home/Account, connection and execution
machine identify physical custody. Separate consumer claims retain exact
request-auth authority; final release joins that consumer's in-flight request
settlement before the owner can stop an idle process. An explicit Start retains
its own claim, with no invented idle timer. The Session runner retains its Agent
and a stable local delivery endpoint, not gateway process custody. New requests
re-admit private daemon access after replacement without replaying transport
failures. A saved remote placement reaches the same custody owner through the
existing machine broker/carrier; it cannot select another hub or local fallback.
See [Providers](providers.md#managed-subscription-backed-gateways) for source
authority and the remaining composed-validation boundary.

## Session path and owners

In 0.3 development source, Session awareness carries task progress from the
compact work-state display. The work-state owner counts completed task and
todo items against the total task and todo items. The count is private Session
content and is omitted for locked or unavailable work state. Awareness also
projects the running work count from fresh Runtime Activity and authorized
managed Sessions. A foreground turn in the Session does not count as one of
its running work items.

In 0.3 development source, `session.status.set_reason {reason}` edits the current
Session's explanatory annotation through the registered `display.statusReason`
field. Its binding writes `work.statusReason` and records when the note changes
through the metadata CAS. Passing `null` clears the note and keeps the time of the
clear in `work.statusReasonSetAt`. Progress has its own time, `work.statusProgressSetAt`.
Host-stamped Session caller context fixes the source Session for this Action.
`session.status.set_progress` writes an authored `{done,total,label?}` count to
the same owner. `session.status.clear` clears both the note and authored count
in one metadata update. Both Actions take an exact `sessionId` from a user or
plugin, or use the host's current Session for an Agent.

Where the Agent's computer has no key to the private part, these values are in Agent
state instead, each with its time. `readSessionAuthoredDisplayV1` reads both places and
shows the newer value; the App and the CLI use only that reader. The compact list answer
has no Agent state. In a browser and on the desktop the visible rows load their Sessions
anyway and show the Agent's note. A phone's row shows it once the Session was opened, and
leaves it out again when Agent state changes afterwards.
The times come from two computers, so a clock that is far off can pick the older value.

Readable awareness chooses the now line from the note, active task, or current
goal, in that order. Progress comes from the authored count, task list, or
managed Sessions, in that order. It retains a completed count while the viewer
has unread Session activity. The note persists through turn end and projects
its own timestamp when it predates that turn end. Archived rows and rows whose
content cannot be opened omit these status details.

In 0.3 development source, a confirmed Home
`session-content-root-upgrade-pending` refusal reaches foreground launch and
daemon Start with the same code. A later launch can proceed once the Machine
has its Account content root. When the original birth reply was lost, its
outcome remains uncertain and reconciliation uses the same creation key.

An acknowledged Session birth can survive a failed
first native open without a published Agent runtime identity. Inactive recovery
uses the canonical qualified-target reader to recover that birth's admitted
creation target, keeping its existing Session, workspace and Pending custody.
Initial model and permission choices feed the ordinary snapshot arbitration;
newer saved intent still wins. An existing Agent identity takes precedence over
the birth recipe after a cutover. Explicit `session.open` resume and a newly
authorized Pending activation share this recovery owner.

In 0.3 development source, the Session host's open context retains the admitted
Session transport's Home id and HTTP endpoint, Account credentials and Account
lifetime. Prompt, skills, MCP and role preparation consume that context rather
than selecting a saved Home profile or another endpoint. Each finite read may
capture newer material from the same Account lifetime; retirement still refuses
private reads and provider effects. Manual startup reads Machine policy after
the real Session supplies its binding, including deferred attachment. This
does not add another credential or routing authority.

Before admitting requester MCP, a daemon-backed Session runner reads its
admitted Home through the existing authenticated runner services channel.
The daemon checks the exact tracked Session and current Machine/Home binding.
The runner matches the admitted Home identity and its own HTTP origin against
retained Session custody before any credentialed MCP admission read. The daemon
and runner can use separate HTTP carriers for that Home. Admission requires the
Home fact even when another local profile owns the Home descriptor.

The shared MCP startup reader admits an unavailable non-strict catalog as a
typed capability notice without removing the built-in Happier tools. Strict
MCP policy and Account custody/encryption failures retain their typed refusals.
Selected-server operations and execution-only detached Run admission continue
to require their catalog; detached Runs have a different output contract from
Session capability notices. Optional daemon plugin-tool catalog loss likewise
publishes a startup notice and permits bridge construction; it does not admit
an empty executable catalog. HTTP POST and native tool execution still demand
fresh daemon authority and refuse until recovery, through the existing inventory
owner. Required prompt, Role and admitted-context failures use the host's typed
`preparation_pending` publication before construction cleanup, without exposing
private Account or document facts. Loaded-runtime verification remains a
separate boundary from these source contracts.

Detached native Runs resolve managed MCP through the same reach and
materialization owners as Sessions. The admitted Project can supply default
services when the start omits an MCP override. The existing managed Off and
exclusion rules still apply. The private Run launch record supplies the qualified
Project on reopen. An attached Run keeps its chosen Project the same way. When
none was chosen, its first open records the Project it inherits from its Session,
so moving the Session later does not change the Run. Each open prepares resources
in the starter's admitted Account scope. A contributor's Run in someone else's
Session receives no managed servers from that Session. Where Code Mode is
available, a managed On-demand server is opened by its first discovery or tool
operation. The pool uses the environment and material prepared for the starter.
Follow-up input reuses that preparation while the relay applies the live tool
policy and the current turn's admission. Disposal releases the pool and its
acquired material.

OAuth capability issuance refuses an unavailable Connected Account credential
snapshot without fabricating material or borrowing another Account or Home.
That per-server `initial_admission` failure is not itself a Session startup
failure. `materializeMcpServerConfigRecord` owns strict refusal versus optional
server omission for ordinary, Agent-spawned and recovered Session startup;
the runner passes safe request-auth failure codes to that owner. Non-strict
startup skips the server and publishes the existing capability notice. Strict
MCP policy still validates the launch configuration and refuses startup when
eager authorization fails. Authorization for an On-demand server is acquired
on first use. Explicitly selected Saved Secrets retain their typed refusal even
under non-strict policy.

In 0.3 development, these selected-server startup notices await durable local
transcript admission, not the Home delivery ACK. The existing mutation journal
retains and retries the same notice; captured Account scope is still rechecked
before prepared MCP configuration returns. Other Session events keep their
existing delivery waits, and an explicit required-delivery admission cannot be
overridden by an optional diagnostic wait preference.

Coding prompt preparation may omit unavailable optional Account library,
Artifact and automatic plugin-asset augmentation, publishing one private-safe
Prompt Library notice from the full-plan producer. A remembered required
selection prevents silent omission until a ready selection confirms deletion;
its old body is never read as a fallback. Selected Profile, Project and required
attachment admission remain strict. Ready captured coding records avoid repeating
catalog reads through the same hydration owner. The memory corpus rejects an
incomplete inventory before replacement or pruning; confirmed absence still
withdraws the corresponding indexed document.

Notes and live worker boundaries without a selected or inherited Role do not
demand unused Account Role inventory. Selected Role policy retains its own
required source admission. Prepared-plan freshness likewise belongs to the
full-plan producer: its currentness assertion is consumed again at native open
and provider dispatch after asynchronous preparation. Withdrawn facts cannot be
reconstructed from earlier returned text. A valid empty plan remains distinct
from withdrawal; string-only callers without that producer authority retain
their existing fallback contract.

In 0.3 development source, skill delivery consumes the canonical reach and
Session selection owners before the runner opens an Agent. The daemon alone
writes `<happierHome>/skills`: immutable digest-addressed bundles feed absolute
POSIX session links or Windows copies, with `session.json` retaining the digest
roots for both Sessions and their Runs. Runner exit releases the folder after
the existing replacement check; daemon re-adoption removes abandoned folders
only with a reliable live inventory. GC runs at those lifecycle boundaries,
marking the complete Artifact-library inventory, first-party content and every
live Session/Run digest. Unknown Artifact-library inventory or an unreadable
session manifest blocks sweeping. Unpinned plugin delivery caches are evictable
without complete plugin-skill coverage from every Account Machine: each new
delivery rereads the plugin's canonical content before materialization.
Supporting files retain executable bits; native skill roots remain read-only inputs.
Remote library marks are read before entering the store mutation queue; the
current Session/Run roots and sweep remain serialized, so a slow GC read does
not prevent another Session's content from being materialized.
Foreground identity registration and marker persistence reuse the ordinary
daemon report owner before materialization, without admitting runtime readiness.
The existing heartbeat and exit owner retire those folders after a crash; a
Session-owned Run carries that parent's captured metadata/PID, not the resolver
process. Native registration enters the existing exit custody before awaiting
OS evidence; an unavailable, departed or mismatched recorded process cannot
republish a folder after retirement. A live foreground parent is registered
even when its own skill delivery uses only an index.

One pure skill-plan owner decides native masking, duplicate names and the
index fallback. An unreadable native root withholds every otherwise unmasked
selected skill, while keeping known masking evidence visible. Failure to read
content or reach the daemon never prevents the Session from starting; the host
publishes its existing capability notice. The same resolver prepares a Run's
selected skills with the starter's admitted Account. A contributor's Run in
someone else's Session receives no selected skills. A detached Run refuses
when it cannot load an explicitly selected skill. It reports other native
delivery failures through its startup diagnostic and continues. An indexed
read or accepted native usage event
records use for the Account that supplied the skill for that Run occurrence.

In current development source, stack skill migration is additive. The Prompt
Library load owner adds deterministic Everywhere rules, the Profile owner adds
seeds, and the Project owner adds rules in each viewer's Account. Shared Project
attachments remain intact. Session startup classifies its own and inherited
bundle references through the Artifact reader before its metadata CAS: enabled
own entries become includes, and disabled inherited entry ids become excludes.
Profile seed and Session include migration mark consumed enabled entries with
`skillMigrationV1: true` on their existing stack entries in the same row CAS.
Subsequent loads skip those positive projections, so removing a seed or include
without Off remains effective. The retained marker never suppresses inherited
exclusion identity.
Account and Project migration use `consumedLegacyEntryIds` on the viewer's
existing `skill-rules` row instead: the scoped deterministic entry ids and rules
are written in one destination CAS. Rules Actions preserve consumption when a
rule is removed, and the migration skips consumed positives before reading
Artifacts. Shared Source attachments remain unchanged, with independent
consumption in each viewer's Account. The strict server row schema and tolerant
stored reader share the Protocol schema owner for this optional field.
The kept Account, Profile and Project rows retain entry-to-skill identity even
after a rule is removed or recreated. Disabled Profiles remain readable for this
retained identity purpose without becoming active context or adding new Session
seeds. Deferred native attach forwards its existing credentials to that same
preparation owner. Required inherited exclusions are classified independently
of positive Session attachments: an unreadable own bundle cannot erase a proven
exclude. If required inherited custody cannot be read or classified, the runner
uses its existing skill-unavailable result without preventing Session startup.
Privately captured Runs reuse the same row reader and selection calculation,
without publishing their Account snapshot into active process state.
Coding entries remain inert stored data; the stack resolver never pastes
skill-schema content. Generic bundles continue
to contribute their existing text. The same Prompt Library load owner drops
Voice skill entries through its existing row CAS (D32), without enabling them.
Malformed or unavailable source/target data cannot authorize migration writes.
The program's composed live journey remains a separate verification boundary.

Before capturing skill rules, the runner prepares the Session's selected Project
through that same context owner, including when no project rule exists yet.
It re-reads the captured Account's rules after migration. A failed Project
migration uses the existing skill-unavailable result and capability notice;
it does not refuse Session startup. Private invocation contexts keep their
captured Account/Home and never publish into the daemon's active Account.
The shared Artifact reader binds both ordinary Account credentials and
requester-scoped credentials to that invocation's captured Home transport.
Qualified references must resolve to the same bound Home through the existing
profile identity owner; saved profiles never supply another Account's material.
Invocation currentness is checked even when the reader reuses a cached store.

Memory-write and approval-request exposure admission uses the Account Artifact
store's read-only grants and public-share census, without opening Doc content or
preparing recipient keys. Both requests retain the original requester's signed
authority at the captured Home. Home admits only these exact reads under that
root; exposure inspection grants no content, key-repair or sharing mutation
authority.

The host's [skills reapply operation](../apps/cli/src/prompts/skills/runtime/reapplySessionSkills.ts)
reuses that resolver and folder owner. A declared live-reload Agent acknowledges
the new delivery before the host publishes its applied plan; a native-root scan
or library inventory/content failure preserves the retained folder. Account
currentness is checked again after native acknowledgment before publication.
Unsupported launch
paths return a next-turn result, and reload errors return a failed result for
the capability-selection synchronizer's restart-with-resume path. Native-skill
disables remain launch-owned and require that restart rather than library reload.
The synchronizer and its composed Session journey are a separate integration
boundary from this operation's source contract.

The development Session Skills pane, Info Skills row and saved-skill result
consume these same capability-selection and application owners. The pane is one
builtin rail destination, defaulting to More. A successful `skills.create`
returns its acknowledged identity and bounded name/description/creator summary;
the saved card renders that result without reopening the bundle. Inclusion
failure retains the saved identity for an explicit attach retry. Desired
selection never establishes Live now: the shared apply-notice presenter consumes
the runtime acknowledgment and keeps pending, restart, offline and unsupported
launch explanations.

UI Settings, skill detail and Reach navigation still bind to the active Home.
For a Session on another Home, the shared availability result presents
Unavailable in the pane and disables saved-card View and All skills navigation.
It does not substitute an active-Home route for the Session's captured Home.
The complete cross-Home workflow remains blocked pending an owner-approved
navigation amendment; this unavailable state is a mitigation, not completion.

The skills library's content-derived `SkillListSummaryV1` is rebuilt by the
existing Artifact header preparation on writes and restores. `skills.list`
projects summarized rows from headers and optional selected `skillIds` through
the existing selected-header reader. Only legacy rows without summaries need
the same owner's body fallback. Creator facts remain in private provenance,
outside the content summary. Runtime eligibility/materialization still reads
content through its existing planner; metadata availability is not executable
readiness. The pane reuses that demanded preview rather than preparing another
plan. Maker filters operate on the held list and accessible Session identities,
with no per-row Session fetch or persisted filter preference.

The Session skill catalog reads the current acknowledged delivery at demand.
The host's [delivered-skill identity owner](../apps/cli/src/prompts/skills/runtime/resolveHappierSkillIdentity.ts)
recognizes both session paths and the immutable digest-cache paths Agents may
report, then publishes `origin: 'happier'` with the library `projectionRef`.
Containment and home-prefix spellings use the existing CLI path owner.
A reported native path retains its native identity even when its name matches.
A per-open refusal hides only that refused delivery; a later acknowledged reload
can publish its fresh delivery without restarting the host catalog reader.

Detached Agent Runs consume the same skill resolver as Sessions and attached
Runs. The admitted Run owns its native folder or index for the open conversation.
`skills.read` resolves an index lookup within that Run's selected plan. Warm
input reuses the plan. Run disposal retires the folder, and the existing store
reconciliation clears folders left by an interrupted host.

Skill use in 0.3 development source is an Account fact separate from the skill's
Artifact revision. Declaring native plugins emit the strict `skill-usage` event;
the transcript projection resolves it through that same delivered-skill identity
owner and posts `/skills/usage` without committing a transcript message. A
successful `skills.read` inside a current Session plan uses the same daemon
recorder; reads without a Session do not record use. Native-only paths, stale
plans and failed content reads cannot authorize a usage write.
The request retains its source Account id and captured Home endpoint; the daemon
refuses observations for another Account or Home before reading its catalog.
Session-owned finite and retained Runs forward the native evidence through their
own resolved delivery and captured Account binding, without adding a Run event
or a second token-usage observation.

The daemon's `createSkillUsageRecorder` reads the captured Account's hydrated
`skill-usage` catalog and writes through the existing Prompt Library row CAS.
`planSkillUsageWriteV1` updates a skill only when its timestamp is absent or at
least one day old. The recorder reserves only concurrent in-flight attempts and
releases that reservation when the attempt ends. A refused write consumes no
daily interval; a later genuine use may re-plan from the stored timestamp.
Unavailable rows and conflicts drop the observation without replay; the existing
catalog refresh withdraws stale rows after a mutation receipt. A lost receipt
cannot bypass the same expected-revision CAS on a later use. This
network work stays outside the filesystem store queue. The row retains one
timestamp per skill, including historical ids, for the Skills read/list consumers.
`skills.list` and Session-less library `skills.read` join this row without
recording a use.
The list also projects its oldest timestamp as `usageObservedSince`; deleted
skill ids remain part of that observation bound. An empty or unreadable row
leaves the bound unknown, and an unreadable row supplies no last-used facts.
The shared `deriveSkillAccountStatusesV1` owner marks a skill unused only after
more than 30 days since its recorded use. Without a recorded use, both the
observation bound and the skill's creation must predate that boundary. UI
consumers suppress this status while the usage row is unavailable, including
when other library facts are retained for continuity. These are development
source contracts and do not claim complete native Agent observation.
Source tests do not certify the program's loaded vendor/daemon journey.

Machine skill installation in 0.3 development source is a separate, opt-in
custodian operation. The existing daemon Action executor copies a library bundle
to the selected Agents' declared user roots and preserves supporting-file modes.
It does not write plugin caches or overwrite an unmanaged skill. The existing
Account `external-links` CAS row retains machine/Home-scoped receipts with the
library digest and actual installed digest; new receipt writes omit the retired
sync-mode field, and the canonical reader folds legacy modes to manual. Account
artifact changes
and reconnect demand use those receipts to refresh matching unchanged copies.
Locally edited copies are refused; uninstall removes only a receipted matching
copy unless the custodian explicitly forces it. Account or Home retirement
refuses further effects, and receipt-write failures preserve the reported native
outcome without a retry queue.

Found in 0.3 development source uses the same declared-root scanner as masking,
including plugin roots for discovery only. `skills.found.list` reports directory
paths and plugin provenance. The existing download transfer accepts one of those
paths, re-scans it, and reads the bundle with its actual file modes; it does not
resolve prompt-asset adapter ids. Both hosts supply that reader to the single
`skills.found.read` / `skills.found.adopt` operation. Adoption creates library
content, then acknowledges its reach rules and optional Session include in order;
it keeps any acknowledged identity when a later step fails. A plugin-owned skill
is copied into the library without writing its plugin cache. UI reads retain the
exact selected Machine Home independently of the captured library Account.
Loaded daemon and browser verification is separate from these source contracts.

| Responsibility | Canonical host owner |
| --- | --- |
| Session construction, runtime/context binding and startup | [`runHostSessionRuntime.ts`](../apps/cli/src/agent/runtime/session/loop/runHostSessionRuntime.ts) |
| Runtime event subscription, effective thinking, keepalive, mode orchestration and cleanup | [`session/loop/lifecycle.ts`](../apps/cli/src/agent/runtime/session/loop/lifecycle.ts) |
| Input pumping, permission-mode application, prompt admission and turn execution | [`runPermissionModePromptLoop.ts`](../apps/cli/src/agent/runtime/runPermissionModePromptLoop.ts) |
| Accepted turn facts and lifecycle publication | [`session/turn/lifecycle.ts`](../apps/cli/src/agent/runtime/session/turn/lifecycle.ts) |
| Runtime event validation and stream publication | [`agentSessionRuntimeEventStream.ts`](../apps/cli/src/agent/runtime/session/events/agentSessionRuntimeEventStream.ts) |
| Transcript event projection | [`projectRuntimeTranscriptEvent.ts`](../apps/cli/src/agent/runtime/session/transcripts/projectRuntimeTranscriptEvent.ts) |

Transport liveness, Machine reachability, host-owned Session work and viewer demand
are separate facts. In 0.3 development source, `machine-alive` renews the Machine
reachability lease without rereading or publishing peer endpoint content. The
loopback endpoint owner publishes listener changes and renews its advert at the
existing half-life deadline; startup, reconnect and publication resume reconcile
through the same Machine publisher. Session keepalive schedules the next configured
idle or thinking renewal, while host thinking and mode changes publish immediately.
Neither a live socket nor a renewed lease proves active work or service health.

In 0.3 development source, a confirmed managed guest Stop withdraws Machine
reachability and closes Session publishers placed on that exact installation in
one Home commit. The Session publisher owner preserves the Session and its
placement for an ordinary Send to resume after wake. The person-issued Session
Stop owns the explicit Session hold.

Pure Machine heartbeat persistence uses the shared
[`persistMachinePresence`](../apps/server/sources/app/presence/persistMachinePresence.ts)
writer. Its atomic update advances the admitted observation without touching
the content `updatedAt` clock or creating Account changes; it never reads and
restores a content timestamp across a concurrent writer. PostgreSQL-compatible
backends explicitly bind the UTC observation as a timezone-free timestamp for both
assignment and the monotonic fence, preserving its epoch in non-UTC database
sessions. MySQL and SQLite retain their native Date bindings. Machine observations
persist synchronously under the existing Machine row lock in all server modes.
Current authenticated socket beats use server receipt time independently of the
daemon clock. Delayed Redis observations retain their original observation time.
The API/Redis enqueue throttle and local database batch have been removed. The
retained Redis reader admits observations from supported released API producers
through that same writer. Its pending flush parks when drained and acknowledges
only the captured, successfully applied batch. Released API batching can produce
40-second observation spacing; the remaining Machine deadline budget is divided
between pending idle age, reclaim sweep, blocking read and SQL completion (five
seconds each at the default 60-second deadline). Flush, block and reclaim tuning
cannot exceed that derived slice, and reclaimed batches flush immediately instead
of waiting for another batch interval. Delayed observations
cannot reactivate expired presence. Machine validity caching remains separate.
Machine timeout persistence uses the same presence owner for an exact-observation
inactive compare-and-set, also preserving the content clock. Its recipients are
resolved from current Machine access in that transaction. The existing deadline
owner now serves every server role, restores active observations on startup and
rechecks the current locked row at expiry; an old timer or delayed startup census
cannot replace that authority. The competing Machine timeout scan is removed.
Protocol's server configuration registry supplies the default 60-second Machine
and 120-second Session deadlines. Session expiry keeps its exact-publisher fence,
broker, Follow, Pending and badge effects, with one next-due wake instead of a
periodic scan. Pure Session touches and expiry retain the content `updatedAt`.
Recovery enrolls peer deadlines through the existing Socket.IO adapter and Redis
presence stream. Every headless worker follows that stream with its own broadcast
cursor, independently of the consumer group distributing legacy SQL writes;
another consumer's acknowledgement cannot remove its enrollment. The cursor is
captured before the startup census, so activations on either side are covered
without making a worker a Socket.IO peer. Renewals extend the persisted observation
without broadcasting another enrollment. Peers reread that current observation at their next deadline,
and restarted owners seed from persisted active rows. Startup seeds only after
the realtime publication transport is ready. The timeout-tick setting remains
the existing database-failure retry cadence, not an extra grace interval.
Machine activity delivery is ephemeral: process loss after an inactive commit can
lose its push. Reconnecting readers obtain current committed presence; connected
peer-node viewers can remain stale until their next Machine event or reconnect.
These development-source changes do not certify the loaded 60/120-second replay.
Incumbent heartbeat fanout and client grace clocks remain until their separate
transition-recovery gates pass; a client's own transport loss still withdraws
retained presence to unknown.

AppShell plugin membership consumes the existing semantic Machine presence owner
and its next grace-expiry wake. Heartbeats can extend that deadline without
republishing unchanged membership; expiry and fresh-heartbeat recovery change
the physical lease. UI request admission uses
[`isMachineReachable`](../apps/ui/sources/sync/domains/machines/reachability/machineReachability.ts)
under the authenticated Home and Account. A reachability failure remains recorded
across heartbeats until a later successful request or an authenticated socket
reconnect clears that exact scope. An admitted Machine reconnect clears only that
Machine; re-establishing an Account socket clears only its captured Home and
Account. Missing optional RPC methods remain capability gaps, and a timeout is
not Machine-offline evidence; only an explicit target-unavailable response
records that failure. If this client's Account transport drops, retained Machine
presence becomes unknown until an authenticated presence update or admitted
Machine-presence census re-observes that Machine in the same Home and Account. Reconnecting
alone does not renew a retained heartbeat. The shared presence projection keeps
the Machine's identity, while execution admission remains closed for unknown
presence. A fresh observation restores the ordinary verdict, including offline;
the heartbeat grace is unchanged. Explicit Retry and refresh still issue the request that can establish
recovery, while retaining identity, credential-currentness and content-access
guards. Registry changes retain their existing currentness notifications.
These development-source contracts do not certify loaded-runtime performance.

File-backed JSONL observation retains the existing follower/controller and native
file-watcher owners. Healthy native observation wakes the follower on change;
bounded backlog and failed delivery still use its existing drain/recovery policy.
Watcher loss or unavailable parent directories enable fallback reads until native
observation recovers. File replacement, directory consumers and symlink targets
remain part of that same watcher lifecycle, rather than separate polling owners.

The lifecycle owner consumes validated `AgentSessionRuntimeEvent` evidence, projects turn/transcript facts and supplies the prompt loop's thinking setter. The strict event union is owned by [`runtime/agentSessionV1.ts`](../packages/protocol/src/runtime/agentSessionV1.ts); [`plugins/events/hostV1.ts`](../packages/protocol/src/plugins/events/hostV1.ts) validates Host Event payloads through that same schema. Native callbacks do not become a second host state machine. Historical replay/follow and external-session discovery remain distinct from live input and transcript publication; they must not start another prompt loop or durable transcript writer.

In 0.3 development source, a runtime with a live continuation observer publishes
`runtimeCapabilities.providerContinuations: { supported: true }`. The shared
turn invariant receives this capability from live Session and Run conversations
and retains the host context of admitted main-agent tool calls.
`provider-continuation-registered` associates a continuation id with that
parent turn and tool; it carries correlation facts, never permission authority.
A provider-started turn consumes that registration using `continuationId` and
the original `causedByTurnId`. Its operations use the retained original input
context, even after another foreground input has completed. Unknown, released,
sidechain, and unadvertised origins cannot acquire that context. Ordinary
provider starts keep their existing admission path.

Nobody typed such a turn, so the retained person is only its upper limit. The host
asks the Session's turn requester (`setSelfStartedTurnLimit`) when the turn starts:
it never has more rights than the last person who typed in the Session. When that
can't be told, the turn runs, but its Happier Actions are refused with
`turn_witness_absent`. The host asks the daemon to admit the turn through the same
`turn.admission.authorize` as a message. The daemon holds one admission per Session, so
a message accepted meanwhile is admitted again when that turn ends and keeps its own
authority for its own later turn. This capability is a fact between an Agent and its host; it is not
published with the Session's other runtime capabilities.

The Claude SDK runtime keeps its process while background work runs. When a command
ends, Claude answers by itself in that process, and the runtime reports the answer as
a turn that names the turn which started the command. A message sent meanwhile goes to
the same process, and its turn begins when Claude reaches it. A message written into a
turn that ends before Claude reads it keeps its receipt open until Claude reads it or
Stop drops it, and the host accepts that receipt after the turn. Commands of different
turns that Claude answers together, commands started by a Claude subagent, and
commands from before a runner restart have no named cause. A changed launch setting
still replaces the process; the old one closes after its work ends, without an answer.

In terminal mode the runtime reads the same facts from Claude's hooks: a command starts
with the hook of its returned tool call, and its end is the prompt Claude gives itself.
The terminal publishes no tool calls, so the registration itself retains the context,
which only the running turn can give. When a command of another turn ends while Claude's
turn still waits for its own background work, that turn ends and the answer opens one of
its own. A notice without an end, such as a command that asks for input, gives its answer
no named cause and keeps the command's cause for its end.

`provider-continuation-released` retires a registration;
`provider-tool-contexts-released` retires parent tool contexts after the native
observer has crossed their registration boundary. Session disposal retires
both. Historical replay never creates continuation authority. The shared ACP
composer translates provider-owned evidence into this same host lifecycle;
transcript, plan, activity, approval, and terminal publication keep their
existing owners. The source callback receives a frozen copy of the composed launch
settings before runner-private credential substitution. It retains the selected
home, explicit overrides and removals; a host-finalized launch does not inherit
ambient environment values. Managed credential slots remain markers in that
copy, while only the native child receives their substituted values. The ACP
launch owner clears the retained source settings when its connection retires.
For an isolated member observer, the ACP host supplies a journal reader for
the admitted native home. Bootstrap reads and the live follower use the native
member filesystem effect. The observer retains its existing continuation
admission and lifecycle.

A pending ACP approval survives a completed turn when the provider retains its
tool call. Later successful turns preserve that approval until the provider
closes the call or the user answers. Session retirement cancels pending requests.

See the [compatibility ruling](compatibility.md#provider-continuation-authority-03-development-source)
for the coordinated host/SDK update.

In 0.3 development source, assistant deltas and authoritative committed snapshots
share an exact message identity and host turn. The Session-owned Run adapter
projects those snapshots into the strict Run event union; foreground Run results
exclude history and child-sidechain commits. The execution controller replaces
the current message's draft, including an empty final snapshot, while retaining
earlier assistant messages. Its streamed transcript uses the existing writer's
replacement operation on that same active row. Agent producers publish a final
correction before beginning a later assistant message.

A settled cancelled turn can publish its real native rollback checkpoint through
the same host boundary as a completed turn. Exact provider identity and duplicate
checks remain enforced. A delayed committed user-message sequence can join that
retained checkpoint after cancellation; reset or disposal retires the join. A
turn without native checkpoint evidence remains unavailable for rollback.

A native prompt checkpoint carries its originating `inputId` in the Agent
runtime event. The Session host matches it to the admitted opening input and
removes the correlation before publishing the established rollback-boundary
event. A provider-turn boundary can omit `inputId`. Persistence keeps the
existing transcript anchor and vendor checkpoint.

In 0.3 development, the shared ACP history owner keeps a failed rewind
lookup distinct from an absent checkpoint. It carries the typed diagnostic
or the sanitized ACP error code before any rewind request can run. When the
Agent reports method not found, the history owner tries the next declared
alias. Grok uses the execute method paired with the points method that
answered. The in-process history request option that reports the selected
method is optional. Bundled Grok requires that report before sending a rewind.

Repository code rollback has a separate host owner in 0.3 development source.
The Session runner binds `session.checkpoint_code_rollback` beside the repository
checkpoint lifecycle, using its Git context and the existing SCM rollback
executor. The host checks the Session, worktree and checkpoint scope before
applying the reverse patch and retains a backup checkpoint. Agent runtime facets
continue to supply native conversation rollback; they do not supply this Git
effect. The composed source test covers Action execution through the registered
Session RPC and real Git. Loaded-runner approval and file-state verification
remain separate evidence.

Claude native task completions use the plugin's existing task-notification
projector across SDK, terminal and transcript readers. Historical 0.2 metadata
results are accepted only as one tool result matching the origin's tool-use id;
their recorded failed/stopped status corrects the released false error bit.
Ordinary metadata retains its visibility filtering. These are development-source
contracts, not claims of released availability or loaded-provider validation.

The [input consumer](../apps/cli/src/agent/runtime/session/input/sessionProviderInputConsumer.ts) owns provider-input dispatch custody and admission quiescence. Ordinary dispatch and model-transition admission transfer use the same async custody scope. A runtime replacement initiated within an active dispatch retains that custody and drains other dispatches plus pending materialization; it does not wait for itself. External replacements drain all dispatches. Settled dispatch scopes cannot lend custody to later asynchronous continuations. This is a 0.3 development-source contract; native reply verification is separate evidence.

For unified Claude, the lifecycle subscribes before native presentation can start a resumed turn. The prompt loop consumes the ordered follow's terminal event, settles the lifecycle boundary and wakes that same input consumer. Home selects the eligible Pending row and its requested action, including Send now; a model-transition admission fence still blocks materialization. Claude's statusline applier owns current-model evidence: once a native statusline model is observed, assistant inference ids are usage evidence rather than selection changes. Transcript model evidence remains the fallback before statusline arrives, and verified native controls can still change the observed selection. This avoids false drift between a native selector and its resolved inference id without guessing alias equivalence or weakening provider admission. Loaded replay of this development-source behavior requires the updated runner.

In 0.3 development source, OpenCode V1 input acceptance consumes its unique committed
native user message independently of the long V1 message HTTP response. Live
message/status events wake an authoritative inventory read; the native Session,
nonblank user identity, submitted prompt and creation time must bind to the current
host turn. Missing, foreign or ambiguous native identity leaves delivery unproven.
A later HTTP response failure cannot erase proven native acceptance or establish
native finality. Busy, compaction, tools and permissions retain their existing
native lifecycle; an assistant `finish:stop` alone does not settle the turn while
the native operation remains active. The plugin supplies this evidence through
the existing Session SDK input receipt; the host retains custody and turn ownership.

In 0.3 development source, OpenCode idle reconciliation carries a completed
assistant error tied to the current native prompt through the existing Session
and Execution Run failure projection. OpenCode V2 places its HTTP response
body under `error.response.body`. The plugin extracts the provider code and HTTP
status and excludes the response body from the published diagnostic.

In 0.3 development, a missing launchable Agent CLI carries `agent_cli_missing` from both the command/terminal launch owner and the native plugin system-tool binding. Startup sanitization preserves that code; the primary Session issue classifier projects `dependency_failure` with static installation/path remediation. It does not expose raw startup error text or infer acceptance from a failed prerequisite.

The same closed startup-diagnostic owner preserves
`plugin_services_managed_provider_authority_unavailable` in the existing primary
Session issue and public status. Its fixed preview directs the reader to check
the Gateway and its Machine connection before retrying; private authority or
lease details never become the public error message.

In 0.3 development source, a rejected native Session construction before its
factory returns records its classified failure code, construction phase and optional existing
`failureCause` through the runner-open attestation. For a native Fork, the runner also preserves exact adapter evidence
that the vendor fork effect was never attempted. The lifecycle applies that
evidence only to the same parent Session, native identity and checkpoint.
Auto can use Replay after a typed unavailable refusal with that evidence.
Explicit Native returns the typed refusal. An older attestation without the
evidence leaves the outcome uncertain. The new proof uses matching 0.3 runner
and daemon source on the same Machine. The original startup operation
settles as failed even while its controller stays available for recovery. Generic
construction errors remain `agent_session_error`; this evidence does not establish
a quota or authentication cause. Native error bodies are excluded. Generation
cancellation, an unknown effect outcome and a failed diagnostic acknowledgement
retain their existing uncertain/recovery behavior. A successful native factory return is
not replaced by a later generic host setup or commit-acknowledgement failure.

In 0.3 development source, the runner diagnostic and primary Session issue also
retain the host's closed MCP preparation, runner-generation, daemon-authority,
unknown-outcome and shared skill-delivery refusal codes. Arbitrary plugin codes,
messages and details remain excluded. If the runner exits before native open,
the exit owner retains its validated stderr failure cause in the tracked
runner's existing startup-failure envelope, including after webhook acceptance.
The original launch operation carries that cause and its code into the Workflow
result even when Home diagnostics are unavailable. Without a local cause, the
same requester-aware Home failure reader as startup recovery supplies only a
known primary Session failure observed at or after that runner's birth; stale,
unknown or unreadable evidence retains `SPAWN_FAILED`. This diagnostic projection
does not change admission, Stop, retry policy or native-open authority.

The same mapping retains `team_credential_provider_selection_not_current` from
Team binding preparation through runner exit, the primary Session issue and
the original launch result. Its fixed preview asks the requester to review the
Team model selection before retrying; raw Home responses remain private.

System-tool grants pin the selected absolute executable and captured arguments;
they do not clear the inherited host `PATH` used by an Agent's descendants.
The Agent binding's empty lookup `PATH` prevents a second executable selection,
not descendant command resolution. The grant producer owns that launch contract.

Codex Session and execution-run startup use one sanitizer for closed failure
codes and static messages, retaining bounded authentication and missing-state
facts without copying native error prose, payloads or causes. The host's primary
Session issue projector retains those Protocol-owned codes through publication.
The Session failure publisher keeps the typed cause code, phase, classified
reason, recognized native code and HTTP status. It also retains request ID and
retryability when the producer reports them. The host builds recovery text
from those facts, including the native Agent sign-in guidance.

The same projection serves transcript rows, Session status (including socket
delivery, HTTP fallback and replay), and publication of Run and Workflow
failure history. These writes omit native messages and previews in both
encrypted and Plain content. Session Follow applies it when republishing a
retained outcome. Provider prose can contain paths and other private context
even after secret redaction. Workstation diagnostics can use it for
classification before publication. Local Voice carries its diagnostic through
the authenticated turn error stream to the requesting client.

A recognized native OS error retains its closed errno beneath the public
startup category, including after repeated sanitization. Version and feature discovery preserve typed
failures independently of SDK class identity. Realtime launch diagnostics keep
their initiating exception internally, so startup sanitization can retain its
typed cause while Voice retains its existing unavailable result. Failed startup
cleanup cannot replace the initiating rejection. Preparation
failures proven to precede `turn/start` reject the input without publishing an
accepted turn; a lost response after dispatch remains outcome-unknown. The
failure owner logs one redacted cause record for each settlement or refused
preparation. These facts describe 0.3 development source; they do not establish
the cause of a historical failure whose underlying evidence was not recorded.
When a Session replays a model option supplied at launch, the native host
accepts it as already applied if the running model publishes that same value.
This preserves the person's stored choice for Agents without live configuration.
Live ACP configuration refusals retain their request diagnostic at the native
adapter. The model transition coordinator uses the primary Session issue
projector to carry its closed `failureCause`, with `turn_start` as the fallback
phase, through failed or reconciliation-required results. Prompt errors,
metadata overrides, and public Action failure details preserve this same cause;
they do not infer HTTP errors from ordinary assistant text or introduce retry
decisions. A native JSON-RPC integer request code stays a `providerErrorCode`.
An unavailable model-transition RPC owner retains the known `turn_start` phase
with an unknown cause; absence of an owner does not establish a native refusal.
Shared Codex control obtains its per-Session socket directory from the host
Exec owner using the held native launch identity. Cross-UID Linux placement
reuses the Session MCP directory/verified exact-UID ACL owner under `/tmp`;
daemon-private ancestors stay private. The existing first-party native-launch
shim creates the native-owned alias child and grants the daemon UID traversal
only. Readiness observes alias publication without following the private socket.
Codex 0.162.1 keeps its physical socket under its own UID-only daemon directory.
For a separated executing UID, shared-socket startup and stdio continuation
both use the SQLite environment selected by the native launch shim. Neither
synthesizes a `sqlite_home` argument from the custodian's `CODEX_SQLITE_HOME`.
The existing OS-user startup lock covers this unresolved native root without
opening the member's home from the custodian.
Happier connects through Codex's existing
`app-server proxy --sock <Session alias>` under that same executing UID,
so it preserves Codex's native directory/socket permissions and targets the exact
Session server. The existing supervisor owns readiness and cancellation; the
plugin supplies no UID and has no owner-identity fallback. Session MCP retains
its separate per-Session bearer authentication. The short Unix runtime root is
independent of an overlong `TMPDIR`, including same-UID launches. For a Session
placed in another execution target, Exec reports `plugin_exec_native_socket_unavailable`
instead of allocating a host-only endpoint. Codex then uses its existing stdio
transport through the Session target relay. Windows stdio retains its existing
contract. These are development-source contracts, not
certification of a loaded runner.

In 0.3 development source, a placed managed-purpose Provider consumer uses the
existing workspace holder channel's `loopback-listen` operation. Its OS-assigned
listener binds only `127.0.0.1`; accepted sockets reuse numbered `O/I/C/X`
streams. The host connects those bytes only to the canonical consumer endpoint
selected at launch, and the admitted Session/target lifetime closes both sides.
There is no guest Machine enrollment or additional Provider authority. An older
holder refuses the unknown operation; the canonical native supplier rebuilds the
holder from current Rust and target bootstrap replaces mismatched digests before
launch. Source tests do not certify a loaded guest helper or successful Agent turn.

In 0.3 development source, `codex_refresh_free_auth_unsupported` retains its
closed `details.reason` through the plugin error boundary and the host failure
publication into `Session.lastRuntimeIssue.failureCause.reason`. Runner file
diagnostics retain that same closed reason without upstream text. Identity,
workspace, credential-family and native auth-apply refusals use Agent sign-in
or account selection recovery; a missing refresh bridge asks for Machine
reconnection or a Happier update, while an unavailable native sign-in API asks
for an Agent update. These permanent refusals do not offer Retry. Existing
transient startup failures retain their normal Retry action. UI presentation
consumes the existing runtime-issue and Agent sign-in owners.

Codex app-server transcript projection also has one owner for native tool
identity. Typed commands and their raw echoes share that identity; code-mode
`exec` envelopes are suppressed only when a newly observed native tool has one
eligible same-turn invocation. Yielded cells remain eligible after returning their
initial result. When several invocations could own the tool, their envelopes stay
visible, preserving independent failure evidence. A raw or typed echo of an
already observed native call cannot be attributed to another invocation.
Native approval subjects carry the tool call identity to the host permission
owner, while transient interaction custody remains host-stamped. Plain native
Sessions bind app-server model discovery to the host model publication service;
the host remains the writer of `sessionModelsV1`. External Provider catalogs
retain their authorized publication path. Native model display names pass through
the shared display-name resolver, and unobserved discovery preserves retained
facts rather than inventing a catalog or a friendly name.

Session-native catalog controls also accept a `models` request through
`AgentSessionCatalogControl.list`. Successful replies carry the existing
`AgentSessionModel` rows and optional current/default model identities;
unsupported catalogs retain the shared typed control failure. Before a Session
exists, model discovery uses the declared `probeModels` preflight callback and
its host-scoped JSON-RPC client, with the already-prepared account environment,
working directory, cancellation and process cleanup.

In 0.3 development, declared JSON-RPC probes close stdin and await process exit
within the supervisor's existing grace period. The process owner reports
incomplete termination, including observed survivors. A completed model catalog
remains available to the picker and execution admission, with a separate local
cleanup diagnostic. Failed model reads follow the existing refresh failure path.
Native Resume preserves the inspection's result when termination of the probe's
own process is unconfirmed. The local log records cleanup separately and retains
typed inspection errors without the native response content.

Current development source retains content-free failure diagnostics at the
existing owners. External Session follow identity admission returns a private
typed sub-reason and logs one local file record, including closed provider
failure codes and source-refusal codes where available. It never records source
paths, transcript rows or credentials. Outer source materialization failures
retain their closed registry/materialization cause before the bounded operation
owner discards the thrown error; retained-source validation failures keep their
own sub-reason even when the provider throws. Codex's terminal turn-failure owner logs
the classified failure reason, an admitted native error code when recognized,
and whether provider start was acknowledged. Unclassified failures remain
explicitly unclassified; these observations do not authorize input replay or
change Activity from unknown to idle.

In 0.3 development source, the host's ordered terminal transcript importer waits
for durable Home publication under the containing follow lifetime. Author listeners
and physical cleanup have no separate phase deadline; cancellation and source
retirement still release delivery waiters, while cleanup settles only when the
owned resource has actually closed. Post-admission loss travels through the
existing source-follow handle's failure observation to the Agent's evidence
ledger. Claude terminal and SDK paths retain unknown observation while the host
keeps its Activity publisher and Session or Run controls alive. A source failure
alone neither proves native process exit nor retires Home publisher authority.
These source contracts require a fresh runner after reload for live validation.

Fresh Claude SDK SessionStart hooks can precede creation of the native transcript.
In 0.3 development source, ordered history acquisition waits for the existing
authenticated accepted-prompt transcript proof; its pending observation scope
keeps Activity unknown. Successful source admission retires only that pending
scope, preserving real observation loss and outstanding native tasks. Refused
acquisition leaves the baseline pending rather than marking the native stream
lost, so later admission of the same binding can settle it. When the turn ends,
a source that couldn't be followed, or that stopped, no longer keeps Activity
unknown: known native tasks still count, and otherwise the Session is idle, so
its Machine can sleep. The next prompt tries the source again. SDK history acquisition
failure settles at that observation owner: it does not invalidate accepted-prompt
resume proof or change a successful live SDK result into a failed turn. A later
authenticated SessionStart can retry the pending binding. Physical terminal
launch retains its separate required-follow admission barrier. Authenticated native
restart receipts remain pending for the existing identity-filtered reconciliation
after actual history admission. Resumed
histories still acquire their historical baseline at SessionStart. This source
correction requires a fresh loaded-runtime replay; it does not clear a running
Session's retained observation loss.

The Claude SDK publishes live tool calls and results with the foreground runtime
turn. Its ordered source binding continues to import historical tools and
observe native rows. Physical terminal mode can publish live tools from the
same source follow while its binding is active.

The host follow owner classifies admission refusals as deterministic or retryable,
carrying that fact through the private daemon/runner result and terminal bind error.
Claude's SDK history binding settles either refusal class without invalidating
accepted-prompt proof. Actual transcript-proof read failures retain their existing
error handling and JSONL redelivery. The follow lease owner deduplicates only acknowledged
metadata writes, retaining failed updates for retry at the existing source recovery
boundary without a new timer.
Private replay diagnostics distinguish page reads from listener delivery and
initial from continuation cursors without recording cursor bytes or content.

Hosted `SessionStart` and `UserPromptSubmit` forwarders wait for the host hook
handler's acknowledgement under the native synchronous hook's timeout and process
lifetime, without a shorter local delivery deadline. Normal native progression
therefore waits for authenticated transcript grant and follower acquisition.
Other observational hooks, including qualified external Session hooks, retain
their non-controlling 500ms attempt. Failed HTTP delivery, transport error codes,
and unreadable secret-file error codes are reported on stderr without secrets, paths,
hook payloads, or response bodies. Transport rejection or disconnection still exits
without a native policy decision; missing transcript proof keeps Activity unknown.
The [native hook owner](https://code.claude.com/docs/en/hooks#timeouts) retains
cancellation and timeout behavior. This is a 0.3 development-source contract.

A final successful Claude SDK result retires its still-observed query inventory
when no background task remains. Intentional query disposal then preserves the
completed observation. A new prompt dispatched through the retained Claude
process reopens that query's observation so native task starts and completions
update Session Activity on later turns. Lost observations, pending source
baselines and unfinished native tasks retain their existing conservative state.
This is a development-source correction pending fresh loaded replay.

In 0.3 development source, Claude's native Runtime Activity snapshot can also
carry `scheduledWake` while the Session is waiting for a provider-scheduled
prompt. The activity ledger observes successful `ScheduleWakeup` calls and
reconciles them with the scheduler inventory in Claude's `Stop` hook when
available. A new turn, a native cancellation, or the end of observation clears
the fact. Monitor watches still follow the background-task lifecycle. The
runner retains the wake on the native activity slot for local consumers.

Machine and Session RPC dispatch in 0.3 development source uses the existing
[`RpcHandlerManager`](../apps/cli/src/api/rpc/RpcHandlerManager.ts) for one
content-free completion record. It measures dispatch through reply encoding and
cleanup with a monotonic clock, reuses the relay correlation or the encrypted
codec's existing call id, and generates a local id when neither exists. Opaque
transport ids are logged as digests; registered method names omit Machine/Session
scope. Known RPC error codes, admitted caller classes and private failed-admission
predicate labels replace raw error prose and stacks. Unclassified errors stay
explicitly unclassified. Completion uses the existing file info level, so ordinary
Session logging retains it; acknowledgement-projection failures join that same
record without changing the response. Resource handlers report predicates from their existing
admission checks; the diagnostic callback grants no authority and adds no wire field.
The existing daemon control timing owner suppresses successful `/ping` records,
keeps unmatched probes at debug and sends actual route failures to the file warning
logger. These source diagnostics require the next authorized loaded-runtime replay.

Signed direct Machine RPC in 0.3 development source reaches the same
`authorizeMachineRpcRequest` boundary as socket RPC. The peer adapter combines
the verified Home-signed Account with its installed Machine identity and content
mode, then supplies live admission checks to the handler. Public RPC parameters
cannot supply that authority. Handler exceptions remain typed RPC results in the
existing direct response envelope; `handler_unavailable` identifies a missing
handler. The client retains its conservative outcome disposition for that reply.
Loaded-daemon validation remains a separate check.

Prompt preparation failures during construction use the same canonical turn
lifecycle before Session cleanup releases durable delivery. The issue classifier
preserves `preparation_pending` or `attachment_unavailable` as `dependency_failure`.
A final refusal that isn't about a file keeps its own code instead, for example
`session_input_rejected`.
Typed attachment refusals retain their code-only preparation cause through the
daemon boundary, loop diagnostic and Session failure presentation. A definitive
Plugin refusal retains its retryability instead of becoming a transient failure.
When a resolver reports a blocked attachment by instance, the host retains the
resolution code and retryability in the turn failure. The Session transcript
carries the selected attachment's display name and the resolver's explanation.
Home's turn metadata carries the code and retryability without the attachment
name or source label.
Typed Home-resolution failures retain their specific code (such as `profile_missing`)
through preparation and lifecycle publication. Public previews use
static document/Home remediation without publishing private references or
raw error text. Required context remains fail-closed. The issue does not imply
that an Agent accepted the initial input. This is a development-source contract;
loaded-runtime failure visibility and explicit recovery need separate validation.

After the live prompt loop has taken input custody, retryable
`preparation_pending` failures retain that exact input before native dispatch.
They do not publish a failed Turn or write a provider-rejection block. The existing
recovery wait observes Session metadata/reconnect or new queue growth. Retained
preparation also retries using the offline reconnection owner's jittered backoff,
without an attempt cap, so silent Home recovery can resume the original input.
Event wakes can retry sooner; each attempt re-runs full preparation and its
currentness checks. Replay-seed retirement keeps its event-driven wait.
Required Follow originals preserve classified Home source-read failures through
the hydrator and reconciler into this same recovery wait. Definitive refusals
still block the input; optional Follow context retains its omission behavior.
This recovery adds no Pending row or provider acceptance and changes no HTTP
timeout.
Cancellation ends the wait without native delivery, leaving
durable input recovery with the existing Pending owner. Required context is
never omitted to make the retry succeed. Permanent preparation refusals retain
their existing typed rejection and failed-Turn path. This is 0.3 development
source; the loaded-daemon outage/recovery journey remains a separate check.

The daemon's existing runner-respawn owner reads this retained failed-turn issue
before automatic recovery. A deterministic primary Session dependency failure
observed after the exited runner's process start stops that
respawn cycle; the host's issue remains the user-visible authority. An issue from
an earlier runner cannot veto a fresh explicit Resume. This uses the existing
exit-custody process witness and restart scheduler, not another retry policy.
Transient `preparation_pending` and `daemon_plugin_catalog_unavailable` failures
keep the existing automatic recovery path. Fixing configuration followed by
explicit Resume admits a new runner; it does not silently resubmit uncertain input.

The Session MCP owner refuses an unavailable daemon plugin catalog with
`daemon_plugin_catalog_unavailable`, rather than interpreting it as an empty
catalog. Before the live loop takes ownership, the construction owner projects
this prerequisite failure through the canonical turn lifecycle and drains its
durable mutation admission before releasing Session custody. The issue uses
`dependency_failure` and static daemon-connection remediation; it does not imply
missing Agent credentials. Once startup is admitted, the standalone GET
notification stream uses the startup registrations without a fresh catalog read:
the MCP transport cannot dispatch tools from GET. The admitted Session client
shares one raw daemon tool projection across its MCP bootstrap, POST requests,
native tool RPCs, and attached Run bridges. Each consumer applies its own surface
and turn policy. The [plugin projection signal](plugin-platform.md) or a changed
Session connection epoch requires a fresh read. Requests share that read and an
unavailable refresh fails closed. A cancelled request ends its own wait, and
Session shutdown cancels the shared read. Replies without an acknowledged signal
contract retain per-request freshness. Daemonless runtimes retain their explicit
registry lease. Effects still require the current contributor occurrence.
Codex app-server uses direct Streamable HTTP when the existing Session MCP
registration has an authenticated loopback listener. This includes Windows
Sessions and direct-placement Runs. Its thread RPC supplies the registration's
bearer. Unix-socket registrations, placed Agents, and relay-only servers use the
native holder relay. The same registration owner retires either transport.
These are 0.3 development-source contracts.

Accepted spawn nonce observation uses the daemon Session startup budget by default. Explicit finite observation durations are not reduced by phase-local caps; detached abandoned-spawn stop/archive observation retains its separate ten-minute default. The CLI nonce observer, daemon nonce endpoint, target RPC handler and shared acknowledgement race re-arm long deadlines in Node-supported timer chunks. Relay forwarding retains Socket.IO's native signed-timer boundary (about 24.8 days), so these local owners do not establish unbounded end-to-end relay observation.

Creation, inactive resume, tracked handoff and detached cleanup reattach the same accepted spawn nonce through the existing RPC connection supervisor after transport loss. Reconnection resubmits the remaining observation budget; it never sends another spawn. The original deadline and cancellation span reconnect, and settlement retires the underlying observation. Late acknowledgements from a disconnected connection cannot settle the resumed waiter. This describes current development source, not loaded-daemon certification.

In 0.3 development source, Session socket ACK writes wait under the existing
connection supervisor while startup is offline. The transport's connect timeout
bounds an individual attempt; it does not also terminate the waiting Activity
publication or publisher claim. Online connection resumes the write, while
authentication failure or Session disposal rejects it. Session close starts the
existing write cancellation before draining pending lifecycle writes, so offline
Activity delivery cannot hold close open; the undelivered snapshot retains its
durable outbox custody for recovery. Connected shutdown still drains writes and
closes the Activity publisher before disconnecting. The transport retains its
per-attempt timeout and reconnect policy. This source recovery contract is
distinct from a successfully loaded native Agent turn.

Accepted Pending settlement and exact publisher-authority reads also follow
the containing server operation's lifetime in 0.3 development source. The
server's receive/publisher admission queues and transaction retries can outlast
the generic control ACK deadline, so these waits use transport failure or
Session disposal rather than that shorter timer. The existing Session client
retains witnessed acceptance by local input identity and reoffers the same
idempotent settlement on reconnect and before its queue's next materialization
round. Main and Execution Run custody remain separate; reconciliation never
redelivers an accepted input to the Agent or treats Pending absence as proof of
acceptance. Exact server acknowledgement and current publisher/binding checks
still govern retirement. Loaded-runtime recovery requires separate validation.

The same operation-owned ACK lifetime now covers ordinary Session metadata,
Agent-state and Activity writes, transcript/message commits, Pending
materialization/admission and Follow/Discussion publication in development
source. Socket connect convergence and credential admission occur before a
handler's own deadline, so a bounded transaction phase does not bound the full
ACK wait. The trusted Discussion post/create handler likewise does not impose
a shorter timer on the publisher's serialized admission queue; current-publisher
checks and the transaction owner's resource budgets still apply after admission.
Connected shutdown retains the ordinary write lifetime while draining;
offline shutdown cancels it, and accepted-input settlement keeps its separate
early retirement. Durable transcript delivery follows the selected Session
handle and its existing outbox custody. Released `session-end` handlers that
never acknowledge retain their bounded advisory probe and authoritative inactive
read rather than an indefinite ACK wait. This describes partial development-source
ownership, not completed certification: terminal credential-admission failure
currently can omit an ACK without retiring the Session transport, and retrying
metadata/state after supervisor socket replacement still needs current-transport
reacquisition. Integrated package and loaded-runtime validation remain separate
evidence. The outstanding correction and evidence are recorded in the
[ACK deadline audit](../.project/plans/2026-10-03-find-search-prompts/lanes/audit-r30-ack-deadlines.md).

In 0.3 development source, the shared Session mutation outbox preserves its
captured server destination through delivery composition. Non-lossy turn
mutations refused with HTTP 400 or 422 settle as
`session_turn_mutation_rejected` in the existing durable dead-letter journal;
an exact turn end with a matching, committed non-positive receipt settles through
that same rejection path, preserving its decision and original mutation. Home
replays that decision by mutation id, so timer, reconnect and restart recovery
do not redeliver the deterministic refusal or report positive delivery. Unrelated queued
mutations can continue, while explicit failed prerequisites retain the existing
dependency-failure behavior. Authentication recovery, transient transport
failures and unmatched receipts keep their existing custody. This does not
relax the server's completion-anchor validation: the ordered host lifecycle
publishes acknowledged user, range and final assistant anchors together.
Loaded native completion and next-prompt recovery require a separate replay.

An exact daemon turn marker is local runner/admission authority, not proof that
Home has a `SessionTurn`. Input admission can record its host turn id before the
native Agent starts. For an accepted native start, the daemon captures the exact
turn in its existing tracked runner before awaiting marker persistence. The
shared atomic writer owns transient filesystem recovery. A persistent write
failure is logged while the live daemon retains that turn for its existing exit
outbox; it does not trigger a host retry timer. The host then admits `begin` to
runtime custody; a runner can exit between those operations
with no start row to deliver. Observed exit uses that same host id,
not the separate provider `agentTurnId`. A matching committed `missing-turn`
receipt is therefore a legitimate final refusal for conservative exit evidence.
It must settle through the rejection path above. Marker presence alone cannot
justify synthesizing a begin for an Agent turn that never started, and moving
marker publication after delivery would leave admitted local work without its
existing runner authority. This describes the 0.3 development lifecycle, not
historical attribution of every retained exit journal.

Tracked handoff accepts cancellation during preparation, then closes cancellation immediately before target launch begins publishing canonical Session metadata. Confirmation, commit and source cleanup use the completion signal after that point; a late cancel request cannot abandon the accepted target launch.

In 0.3 development, a Claude handoff source-export refusal keeps the existing
`source_export_failed` code and `session_handoff.source_export` phase. The
failure's `details.diagnostics` entries report the native lookup cause and a
path kind. `transcript_missing` means the lookup could not find an expected
entry, `root_mismatch` means the location failed Claude's physical source
checks, and `permission_denied` means the filesystem refused access. A path kind
identifies the linked source root, Claude projects directory, Session directory,
or transcript file. These diagnostics contain fixed codes and omit paths,
Session identifiers, and transcript content. The direct Action reply, current
operation read, and exact request replay retain the same typed diagnostic.
The current operation read exposes confirmed source-stop recovery on
`error.handoffRecovery`. Exact replay adds that coordinator-confirmed marker
to its failure details. Operation settlement retains only the projected diagnostics
from the executor's details.
The older V1 operation RPC returns only the failure code and message. Earlier
stored failures without diagnostics keep reading without them.
A linked source remains exclusive. For a Session without a linked source, Claude export uses the admitted native
Session ID, the Session working directory, and the config root recorded at
runtime launch. The runner's published descriptor for the source Machine takes
precedence over its daemon's startup snapshot. This lookup works independently
of transcript follow. Older metadata without a recorded Claude root uses the
configured root in the export process.
Codex export likewise reads only the Codex home its runtime recorded at launch
(`homePath` in the runtime descriptor). On a shared Machine a guest's Session
records its own materialized home, so export never falls back to the daemon's
home; a recorded home that is gone or unreadable is a source-export refusal
that says so for the Session's Codex thread id. Older metadata without a
recorded home uses the configured home in the export process.

On a Separate-users Machine, the source handoff prepares the admitted
requester's member execution before stopping the Session. Agent export then
runs in the existing Workspace effect child with that member's HOME. The
bundle writer reads regular files owned by that member beneath the member's
home, opening them through confined directory handles that refuse symlinks.
The child streams the existing bundle format in bounded, offset-addressed
chunks over the private pipe. The daemon stages those bytes at mode `0600`
and publishes the bundle after successful settlement.

For requester Sessions exported by the daemon, the requester runtime roots
constrain file references. Requester-facing Agent refusals carry a fixed
`Session handoff export failed: <code>` message and any projected diagnostics.

Claude native target import reports filesystem identity conflicts through the
existing handoff diagnostic field. The diagnostic identifies the directory or
transcript check that failed and distinguishes an unreadable location, a wrong
entry type, different transcript bytes, and a transcript that changed during
comparison. It carries only a cause code and path kind. A clean target accepts
the import, and a byte-identical existing transcript can be reused. The CLI
retains the typed refusal through member execution and the durable target job.
`prepareTargetResult.get` returns its `failureCause` with phase
`session_handoff.target_import`, the typed refusal code and, when supplied by the
Agent, `nativeErrorCode`. The Action failure-details contract can carry the same
closed diagnostics on `target_identity_conflict` through the direct reply, V2
operation read and exact replay. This requires the target-job producer to attach
the diagnostics to the Action failure. The current result-get carrier supplies
the native code alone.

In 0.3 development, the Target handoff capture carries private-checkout
refusals in the existing Project Open shape. Its failure cause retains the
checkout owner's reason. The direct reply and current operation reads and
replays preserve the destination review when supplied. Handoff Details
shows the requester's proposed folder on the selected Home and Machine.
Reading the extended refusal requires matching 0.3 development daemons.
Updated Source daemons also accept earlier bare refusal replies.

`SessionHandle.watch` follows committed retained transcript rows through the shared socket source and delivers complete text before advancing its reconnect frontier. Provisional stream deltas do not become retained message events. Cancellation ends the watcher; credential and plugin-occurrence checks prevent further delivery after retirement.

In 0.3 development, bounded server transcript pages, exact-message/action-reference
lookups and reply projections use the existing `captureReadSnapshot` owner: admit
the request once, capture publication and content facts in that snapshot, then
finish from the captured result. They do not repeat permission evaluation after
capture or re-read a reply in a second snapshot. Revocation applies to the next
request. Each live socket recipient disclosure remains its own current read
admission, independent of the original writer's retained custody.

For cold native history catch-up, a Session factory may declare `transcriptIdentity`, its pure provider-owned identity codec. The bound `transcripts.reconcileSourceIdentities` operation uses the canonical paginated transcript reader and encryption/semantic decoder, filters conversation rows to the selected Agent, and supplies only the codec's declared correlation fields. It checks the current Session, plugin occurrence and native Session identity before and after the read. Unsupported, failed or malformed reads reject rather than becoming empty coverage. OpenCode hydrates its existing authored-ID tracker from exact committed identities, including witnessed 0.2 predecessor mappings and import IDs. Prompts it sent itself are matched through its own authored-prompt record. That record stays on its computer when a Session moves, so an unknown prompt before an already saved answer also counts as a saved one. An answer row its host left unfinished counts as a known gap, not as missing coverage. Its current percent-encoded import IDs preserve opaque identity tuples; the predecessor codec compares complete constructed legacy or JSON-tuple IDs only after checking a separate exact native-session witness, never by splitting opaque IDs. Unprovable legacy coverage is reported through the existing informational Session-event and default log owners; only that historical snapshot is suppressed, so subsequent settled native turns can still sync. No new identity registry or transcript writer is introduced. These current-source contracts are distinct from full authenticated live validation of the composed 0.3 runtime.

Normal input and in-flight steer use the shared [host dispatch preparation](../apps/cli/src/agent/runtime/turns/prepareSessionInputForProviderDispatch.ts). It delegates selected skills, plugin references, attachments and media to the canonical structured-input resolver immediately before provider effect. The resolved envelope reaches the Agent through the same typed turn metadata, and its JSON projection counts toward required context before optional Follow context is fitted. Native slash commands retain their leading grammar with resolved context after it. Resolution failure is rejected before provider effect with its existing diagnostic and retryability; an undispatched replay-seed association is released. Steering rechecks Session binding, turn availability and admission after asynchronous preparation. This describes 0.3 development source, not completed loaded-runtime validation.

The [Session prompt-plan producer](../apps/cli/src/agent/prompting/coding/sessionPromptPlan.ts) prepares coding policy through the canonical Launch Profile reader, including authorized published-profile Artifacts. Prompt rendering, title-tool advertisement and permission admission consume that same prepared fact. Session-owned retained Runs read it through the existing internal runtime-control binding; their Run intent id is not a Launch Profile id. A missing or retired producer, or failed preparation, withholds title-tool advertisement and admission until the policy is available again. An unresolved profile retains the canonical Account-default policy. No new policy wire field or persisted policy copy is introduced.

The host fits retained WorkerUpdates against the current optional context allowance before dispatch. A still-deliverable wake that cannot fit stays with the input consumer until context/source, metadata, admission or user input changes; parking neither commits a transcript event nor acknowledges provider acceptance. Source admission is rechecked before parking, so a withdrawn wake releases custody even if it still cannot fit. User input keeps priority, and the retained wake is reconsidered afterward without selecting its producer again.

In 0.3 development source, every represented WorkerUpdate enters durable transcript custody under its completion identity before provider dispatch, including updates attached to ordinary input or in-flight steering. Context-only wakes use the same event publisher. Failed transcript admission withholds provider dispatch and leaves the producer's existing custody pending; exact provider acceptance retires that custody only after successful admission. Several worker cards may share one native input.

### Usage-limit reset continuation (0.3 development)

The shared Session usage-limit controller owns ordinary waits, including
foreground CLI sessions without a daemon. It uses the common recovery scheduler
and control router. At a scheduled reset the router uses a native quota probe
when available. A reported reset can drive continuation for a provider without
a probe. Codex readiness and Claude wait timing use the latest reset across
exhausted windows. If an exhausted window has no known reset, the wait uses
the existing recovery backoff. Transient probe failures retain the authorized wait. Inactive waits are
restored after machine-control registration and wake through fresh session
resolution. Native quota and credential failures without a Connected Account selection do not enter
Connected Account authentication recovery.

Home projects an owner-only wait marker when an owner metadata write arms or clears ordinary recovery. It holds the Session ID, intent revision, state and due time. Reconnect recovers armed markers, and the existing scheduler wakes at the due time and verifies the exact current revision, access and locality before opening owner metadata. A change to an unrelated Session does not drive wait discovery.

A daemon's own idle or resource stop keeps the wait; a person's Stop ends it. A sleeping computer that Home runs has no scheduler of its own: [`readHomeUsageLimitResetsInTx`](../apps/server/sources/app/machines/managed/managedWake.ts) gives the hosted preset worker the armed markers of such computers. The worker's lifecycle deadline includes the next due time, and it starts the computer once per reset; its daemon then restores the wait from the marker. Home doesn't start computers whose power another device controls.

The relation transaction publishes an owner-only manager notice for the child Session. A Session created under its manager already holds that manager in its birth metadata, so the daemon acknowledges this notice without a message. For a later change, Pending admission and the child metadata update precede acknowledgement of the exact relation revision. Reconnect or a proven receiver-feed gap reads the pending notices. A detached child remains discoverable until it acknowledges the notice.

For older Sessions without these projections, one checkpointed Account migration seeds missing notices and waits at the observed metadata revision. It uses authenticated owner reads and runs in the background. The same migration identifies legacy external Sessions and adds claims through the existing protected identity index using current Machine source proof. Follow gets only its legacy opted-in candidates. The migration yields when foreground launch has work.

The daemon's [runtime-auth recovery scheduler](../apps/cli/src/daemon/connectedServices/runtimeAuth/RuntimeAuthRecoveryScheduler.ts)
owns a wait for the exact failed turn and selected Connected Account. A reported
reset or an early check that confirms provider headroom can admit the configured
continuation through the existing [continuation dispatcher](../apps/cli/src/daemon/connectedServices/continuation/createConnectedServiceContinuationMessageDispatcher.ts)
and [Pending delivery owner](pending-delivery.md). Pending activation owns any
required runtime attachment; restarting an idle runner alone is not continuation.
Queue admission and Agent acceptance are intermediate outcomes, not recovery
proof. The account is checked before the continuation is queued, not again after it
is accepted: from then on the saved wait stays until that outcome arrives.
The existing credential-qualified outcome owner must observe successful
execution. An Agent with its own outcome check decides that itself. For every other
Agent a finished turn settles the wait when the launch selected exactly one account
and the provider reported output tokens for that turn (`usage-observed` with scope
`turn_delta`). A local command also finishes a turn, without asking the provider, so its
end settles nothing. A pool or several selected accounts still need a quota reading,
because the turn does not say which account served it. That is about limits only: after a
renewed or replaced sign-in, any finished turn the provider answered shows that the Session
works again and settles that recovery, also in a pool. The process keeps reporting the
accounts it was launched with. An in-place sign-in refresh moves only the credential
revision, so that revision is not compared, and the proof carries the refreshed one.

The Session card shows `resetAtMs` of the recovery record when one belongs to the
current issue, and the issue's own reset otherwise. Account meters show `resetAtMs`
of the latest accepted quota reading. A used-up limit without either says that no
reset time was given.

Claude's native account-usage delivery does not hold primary failure reporting or
terminal readiness behind a quota transport acknowledgement. A primary failure
records its quota snapshot with the existing evidence-only disposition; its
runtime-auth recovery remains the switch owner. Sidechain and passive quota
observations retain their normal quota policy and do not fail the parent turn.
Delivery failures remain visible through the existing host logger and retry owner.

A Codex Run with a selected Connected Account group keeps the provider's
account-scoped usage-limit evidence through diagnostic redaction. When the
group can select another account and automatic continuation is enabled, the Run
reopens its native conversation on the replacement and continues the
interrupted turn with its admitted requester and launch configuration. When no
account is available, the runtime-auth scheduler owns the wait.

The runtime-auth scheduler treats typed pool-switch lease contention as a local
retry without spending normal provider attempts. Runtime-auth and usage-limit
recovery have no attempt ceiling or age-based terminal-record expiry. Real
provider reset and Retry-After timing still govern when work can resume, and
temporary capacity failures reuse the shared recovery scheduler's backoff rather
than a separate capacity ladder. A scheduled Session resume uses the Session
spawn owner's retry decision and retains its failure code. A permanent refusal
ends automatic retries. After a local switch or credential repair,
recovery waits passively for credential-qualified provider evidence; it does not
schedule repeated repair attempts to seek proof. Explicit checks and user Stop
remain available. A newly failing token starts with its own source evidence
rather than inheriting another token's pending proof target.

Coalesced switches share their committed account and
credential generation while preserving each waiting Session's own trigger reason.
Claude's existing shared-generation application path applies credential revisions
through its native auth surface, including when the selected member is unchanged;
it retains the existing currentness and credential-qualified outcome checks.

Active Session RPC checks and CLI/MCP checks use the same exact daemon-owned
attempt and resume-prompt mode. A failed daemon check cannot fall through to a
competing provider-local recovery path; ordinary live attempts use the shared
Session controller. Explicit ordinary user input goes through Pending
rather than waking an automatic continuation during pre-admission revalidation;
the dispatcher suppresses obsolete continuation when newer input is queued.
Automatic continuation revalidates the current issue and recovery intent before
admission. Cancellation, a replaced issue, newer user input
and disabled automatic resume take precedence; the original interrupted input is
never replayed. Readiness, account-switch and runtime-launch acknowledgements
alone do not dismiss a usage-limit warning. Accepted Pending admission hands
continuation custody to the existing queue and activation presentation; it does
not prove provider quota recovery. Explicit cancellation or subsequent Agent
activity can also end the wait presentation. A failed reset request releases its
checking state for retry. This development-source integration
still requires composed loaded-runtime validation.

Protocol's `buildUsageLimitIssueFingerprint` owns issue identity across reporting,
controls, and presentation. Runtime-auth classification captures the accepted
failure's identity and projects it separately from `runtimeAuthRecoveryAttemptId`.
Recovery timing, cancellation, and action targets apply to the current issue only
when their fingerprints match. Older opaque attempt fingerprints remain readable
but cannot establish that association. Live Check Now reads the public issue
through the Session's existing authenticated Home transport when needed; an
unavailable read returns an error, while a different issue uses its current local
controls. Explicit new input still supersedes prior automatic waits independently
of their issue identity.

### Goals without native controls (0.3 development source)

The Session Goal router retains native Goal controls when available. When no
native Goal adapter exists, `happierSessionGoalControlAdapter` stores the
objective as a Happier-origin item in the existing Session work-state field.
Writes use the target daemon's durable work-state custody; a missing writer
cannot acknowledge success. Other work-state sources retain their items.
The Goal control uses that daemon capability for Agents without a native Goal
declaration, including configured ACP and installed plugin Agents. Keep going
owns continuation for those Sessions; the host objective adds no native Goal
capability or second continuation loop.

In 0.3 development source, the Goal capabilities read can also request the
selected Agent's detached Role workspace-policy decision. It uses the same
adapter-selection and denial-support decision as Run start, from the opened
Session runtime. This read returns immediately without opening or waiting for
a runtime. An absent or retired runtime is undecidable; a selected surface
that cannot deny writes returns `role_policy_unenforceable`. Ordinary Goal
reads retain their existing readiness behavior. The result is computed for
that request and is not stored across runtime replacement.

The Session-bound `session.tasks.set` Action and its `session_tasks_set` MCP
tool publish a complete ordered Happier checklist through the same work-state
owner. An empty list clears that checklist. Provider task and plan sources keep
their own published items in the Session list.

`session.goal.clear` owns clearing the Goal and removing its Session-scoped
Keep going triggers through the existing trigger owner. UI and agent callers
consume that same Action result; the Goal control has no separate removal step.
After confirmation, the UI lets this finite Action finish independently of
Goal-panel or Session-view dismissal. Native Goal removal can retire that panel
before trigger removal completes; presentation cancellation must not interrupt
the compound mutation. Account authority remains owned by the Action front door.
Other Session Habits remain attached. Native Goal adapters continue to own only
the native Goal mutation. A prerequisite-read or native-clear refusal retains
the attachment; a detach refusal is returned after the Goal clear, and an
explicit Clear retry can finish detaching it. The open Goal control reads Keep going from the
Automation trigger projection and refreshes through its existing change signal;
only unsaved field edits and pending writes belong to the control.

Within one Workflow condition or stop evaluation, the existing Session value
resolver lazily reads each demanded source (Session and usage) once. Short-circuited
fields do not read their sources. The scope ends with that evaluation; the next
evaluation reads new Goal and usage facts, without a TTL or shared cache.

In unreleased 0.3 source, attaching Keep going to an opened Session checks its
native Goal owner through the existing Goal Action. A native owner refuses the
attachment with `native_goal_owner`; unavailable ownership returns
`target_unavailable` rather than starting a competing continuation. Claude's
native runtime wires `createClaudeNativeGoalWorkStatePublisher` to the host's
`goals` work-state publisher. Native Goal snapshots therefore reach the same
Session projection; Keep going does not manufacture those native items.

Inactive Goal Set, Get and Clear from an Action host without work-state custody
route to the target Machine's registered daemon Goal handler, including when the
caller runs on that same Machine. Native Get can refresh the persisted work-state
projection, so it uses that custody too. The daemon invokes the declared inactive
facet and commits its projection through the existing mutation outbox. These
controls do not resume the Session unless the caller requests the existing
Set-with-resume operation.

For an opened native-Goal Agent, the host's native Session input dispatcher
serializes Set and Clear with new prompt dispatch. A mutation received during
an active turn waits for that turn's existing completion and publication boundary;
later queued input follows the mutation. The Goal receipt still waits for the
Agent's native acknowledgement, and Get reads the canonical work-state projection.
If that acknowledgement precedes release of the native transport, ordinary
input remains in the host dispatcher while the Agent's optional passive
`activeInput.waitForInputReady` observation settles. The host then rechecks
input custody and Session retirement before authorization and send; the Agent
does not own another prompt queue.
Queueing does not publish a synthetic Goal. Session retirement refuses queued
mutations before they reach the Agent. Loaded-runtime replay remains required
before this development-source correction is certified.

Native controls demand the existing Session event subscription before reading
the admitted native identity. Get immediately after Resume can therefore use a
replayed startup identity even before a transcript subscriber opens.
The host retains that accepted identity snapshot for the later subscriber;
observing it does not admit another turn or Goal transition.

Codex's App Server path opens and persists its zero-turn native thread during Session startup,
including when no startup instructions are supplied. The existing native
attachment owner makes that thread readable by later attachment and inactive
control clients. Live Goals use the client already holding the thread and
start no additional native process. This does not submit an ordinary prompt.
Pre-input Set and immediate Get use the same native Goal codec and host
work-state publisher as later controls; no pending-objective store is added.
A missing native thread retains the unavailable result and names the
`native_effect` failure phase.

While a native Codex start waits for another start on the same Machine, its
existing Session Agent-state publication carries the optional, content-free
`workStatus: 'waiting_for_startup_lock'`. Protocol's awareness presenter maps it
to working and the Session line explains the wait beside the queued-input count.
Acquiring the lock or failing/cancelling the start clears the detail. Older
Agent-state readers ignore the optional detail and retain their generic status;
the startup lock's scope, cancellation and readiness boundary are unchanged.
This is 0.3 development-source behavior, not loaded-runtime certification.

On native Codex resume, the Goal source reads `thread/goal/get` before accepting
empty-state notifications. The resume response has no Goal field, and initial
absence before that read cannot clear a retained Goal. An explicit `goal: null`
read or a subsequent native clear publishes an empty source snapshot through
the same SDK work-state publisher. Missing or malformed Goal payloads leave the
retained projection intact. This is development-source behavior; the composed
Stop/Resume replay remains required on the loaded runner.

A live Codex Goal can give self-started turns the usual Agent Action rights
of the Account that set it. Home forwards the admitted Account for App and
CLI writes. An Agent write uses its current turn's requester. The Session
host uses the setter only while its latest locally admitted input is also
from that Account. A Goal Codex creates or replaces itself has no setter.
A clear or edit by a different Account withdraws the previous setter.
The host keeps the setter and latest input in memory. After a restart a
fresh Happier Goal write and input establish them again. While the Goal
that was active at Session open is still active, the host can use the
Session Account for a turn with no known cause. It does so only when the
stored messages show no other writer and the owner's complete Home grant
list shows nobody else can write through a direct, Team or Group grant.
The host reuses a confirmed roster decision for that process and Session.
If Home cannot confirm the roster, the turn has no Happier Action witness
and the next eligible self-started turn asks for the roster again.

A known owner Goal write in this process disables that fallback. A Goal
write by a guest or an unknown setter counts as another writer. If a
guest only set the Goal and their write grant was removed before the
restart, the new process sees neither evidence and may run the resumed
Goal as the Session Account.

Codex does not tag the turns it starts for a Goal. Any self-started primary
turn while the Goal and input match uses those same Agent rights, until the
next input changes the attribution. Person-only Actions and approval
requirements still apply.

In 0.3 development source, the Session metadata publication owner and the
inactive daemon's work-state delivery compare the effective Goal before and after
the successful work-state commit, including a clear. Both use the same effective-Goal
comparison. A change appends one content-free `goal-changed` transcript original;
equal snapshots, usage/progress-only updates and refused writes append none.
Native reopen/readback compares the final updater's before-and-after Goal, not
the client's possibly stale or independently refreshed metadata snapshot.
Follow hydrates that original as a source-linked notice under the shared event
policy. The daemon uses its existing transcript custody and the same Goal event
local-ID codec. Its Account-authenticated HTTP append does not supply a live
publisher's authority; the current server personal-notification path requires that
authority, so the daemon append alone does not deliver a personal alert. Inactive
Goal changes remain available to Follow/Voice readers on their next read; no
separate off-source personal-alert authority is added (R-ORC-3).
The existing transcript append retries while the process lives. A crash
between the Goal commit and append may lose that follower notice; the committed
Goal remains durable and visible. No separate notice receipt or delivery ledger
is created.

In 0.3 development source, Claude SDK Sessions retain `SessionStart` on the
existing authenticated command hook: native startup precedes SDK initialization
and cannot be observed by callbacks registered in that request. The same host
hook owner grants transcript access and admits the resume candidate used by Goal
following. Later lifecycle hooks use the SDK control channel; `SessionStart` is
not also registered there. Fresh loaded-runtime replay is required for this fix.

Claude can persist an active Goal sentinel before its native command echo. The
Goal source joins that sentinel to the exact SDK command UUID through the echo's
`parentUuid`, then awaits the host publication acknowledgement. Set can settle
while native work continues; it does not wait for another active attachment or
provider completion. An unrelated sentinel or echo cannot acknowledge the command.
When an authenticated SessionStart changes the native Session id, the source
discards the preceding transcript's learned id before processing the new file.
The new sentinel can then join its exact command echo even when that idle query
starts a fresh native conversation.
Native settlement failures may carry the closed, content-free
`goalControlFailure.phase` receipt through the SDK, host router, Action result
and UI Goal operation reader. CLI JSON failure envelopes retain the same facet
under `error.goalControlFailure` in generic `actions invoke` and the shared
friendly-command presenter. The standalone CLI's daemon HTTP reader uses the
canonical Action failure projection to preserve the same strict facets while
excluding daemon-private top-level fields. The daemon's inactive native-control
adapter retains the same receipt when a live Session method is unavailable,
including before a native thread exists. Each projection validates the same closed facet
and drops malformed diagnostics without discarding the refusal. The runner's
existing RPC completion record logs that phase once; vendor error text, objective
content and local paths are excluded from this diagnostic facet.

In 0.3 development source, Codex Goal Get/Set/Clear failures also retain a
content-free stage, exception class and recognized error code in the existing
diagnostic/result `details`. This distinguishes client creation, initialization,
the exact native Goal RPC and host publication. Active and inactive adapters and
Session RPC projection share the Action-result diagnostic projector; arbitrary
plugin details, vendor messages, Goal text and paths are dropped. Unknown error
codes remain null. These fields diagnose a refusal without adding a retry or
changing its settlement phase.

The Codex control owner also records a closed local refusal condition rather than
native error prose. Codex 0.162.1 uses `-32600` for several distinct refusals;
that code alone does not prove disabled Goals or a missing thread. Only its exact
disabled-Goals refusal from a Goal RPC returns `unsupported` with
`codex_goals_disabled`. It does not override native configuration or resume a
thread. Missing-thread, ephemeral-thread and identity-mismatch conditions remain
content-free diagnostics under the existing unavailable result. Bundled and
installed Codex plugins share this control owner. Loaded QA acceptance remains
separate from the isolated native contract test.

An active origin Session receives Workflow continuation through its existing
context-only `workflow_step` queue. Preparing that input authorizes the exact
Session and workspace but does not resume or reconfigure a live runner.
Inactive origins still use canonical Session resume before the offer.

### Roles and managed work (0.3 development source)

Protocol's [role resolver](../packages/protocol/src/prompts/roles/resolveRoleSelectionV1.ts)
owns effective role fields; its
[renderer](../packages/protocol/src/prompts/roles/renderSessionRoleBlockV1.ts)
supplies the host prompt-plan role block. Plugins contribute source instructions
and preferences through the declarative catalog, not another prompt or Session
lifecycle owner. A Session's complete role snapshot and notes are owned by
`work.sessionRolesV1`. Worker starts copy the effective set; explicit same-Account
bulk application is separate from selecting a role or editing the lead later.
Context documents remain in the Session Context stack, not a role-memory field.
Native delegation remains the default where it satisfies the request; explicit
Happier-managed delegation uses the existing Session/Run start owners.

An authored `configuration.workspaceWrites` ceiling is committed before native
Session admission in the existing owner metadata's `runtime.workspaceWrites`
field. Attach retains it. The same Protocol workspace-policy reader combines
it with the selected Role: either denial wins, and removing or relaxing a Role
cannot relax an authored denial. An authored `allow` adds no ceiling. Native
admission refuses an Agent that does not declare enforcement of denial. Claude
enforces denial through its native launch
settings; an unchanged ceiling is not a live TUI directive. Happier Actions
that do not write the workspace keep their ordinary Action approval policy.

Finite Run admission consumes the existing adapter selection: Session-derived
Runs use `capabilities.sessions.workspaceWrites`, and native execution-only Runs
use `capabilities.executionRuns.workspaceWrites`. Either surface declares `deny`
only when its native runtime enforces `configuration.workspaceWrites: 'deny'`.
An undeclared surface retains `role_policy_unenforceable`; an admitted ceiling
reaches the selected native factory in its existing open configuration.

In a Review Workflow, materializing a fresh model Session records the
workspace-write denial in its launch configuration. The ordinary Session
creation and native admission path enforce it. An existing Session reviewer
continues with its current runtime policy.

OpenCode server mode applies the same ceiling through its native permission
config and Session rules. OpenCode uses the last matching rule, so the rules
start by denying every tool and then reopen only those known not to change
files; a shell, child Agent or later tool stays denied under any name. This
also hides MCP servers known only to OpenCode's own config. Happier's own tools
keep the mode's answer, and the host decides each call to another registered
server. Session rules also apply on resume and external attach. A live ceiling change requires provider restart; ACP
keeps the typed `role_policy_unenforceable` refusal. This is 0.3 development
source behavior; an already-running daemon needs its owner to reload it.

Pi uses its launch-time read-only tool selection for a workspace-write denial
on Sessions and Session-derived Execution Runs. This takes precedence over
permission intent. A configuration update that would change the native tool
selection requires a restart.

Session Role Actions read Account overrides and retained role sources through
the Session runtime's existing private owner-Account context. The shared prompt
library loader and Protocol parser serve that context and ordinary CLI Account
reads; private catalog preparation never publishes Settings or catalogs into the
focused Account. Credential retirement withdraws the private context rather than
borrowing the focused Account's Role policy. This is a development-source contract,
not certification of an already-loaded daemon or exported UI.

Public Session-owned Run starts with an explicit role, including Second opinion,
prepare that same private Account context before the shared agent-start policy
resolves and stamps the role. The request carries role identity only; installed
Agents use the same host preparation. A live Session supplies freshly resolved
roles from its retained role owner; its runner's cold built-in Agent inventory
cannot replace that installed-source observation. Standalone callers retain
their Account-backed inventory and the same Protocol role resolver. A detached
host start does not invent a Session or Workflow caller: Machine admission
resolves its selected Role from the admitted requester's private Account context.
The existing policy owner assigns present-user starts depth zero and applies
ordinary depth, permission and allow-list restrictions to Account automation.
A matching explicit Team model retains its resource identity when the Role is
stamped; a Role selecting a different model follows the existing model override
rule. An unavailable
context returns `target_unavailable`; typed role-owner refusals retain their
error code. Both carry `details.executionRunStart.runCreation: 'noRunCreated'`
and a closed `refusal: { code, phase: 'agent_start_context' }`. The refusal code reuses
the existing availability reasons. A missing caller Agent is
`caller_agent_unavailable`. A known caller whose required applied engine or
Role engine cannot be established returns `engine_unavailable`. If Agent
inventory cannot be read, Start returns `agent_probe_failed`. Role source
and override reads retain `role_source_incomplete` and
`role_overrides_unavailable`. The diagnostic carries reason codes and phase only,
and the start-failure projection retains it through RPC normalization.

A Run, Role, Crew row or new Session that the Agent of a background Run starts
inherits from that calling Run: its Agent, model, accounts and
effort as the Run's launch record names them, never the Session's. A Session
start executes in the daemon, which asks the calling Session's host for that Run
over the private start-selection RPC; a host that no longer holds the Run
refuses with `caller_run_unavailable`. The caller's requester and work depth
stay in force, and a child cannot inherit a Team credential the Run holds
directly: every one of these starts refuses with
`execution_run_child_choice_required`. A Run kept off this computer's own sign-in,
such as one a guest started in the App, passes its own requester identity on to
the Runs its Agent starts in the same Session, unless the owner asked for the
turn; then they run on the owner's sign-in. A side question still reads the Session, whose conversation it
continues.

The start is also held to the calling Run's limits: denied workspace writes stay
denied, and a Run confined to its listed tools passes on at most those. A request
for more is narrowed, not refused. A Workflow started by a Run's Agent keeps
these limits as `callerLimits` in its accepted authorization. The Workflow action
context hands them to the same start owner for Session, Run and Action steps, and
a new conversation's first input names them. A Session that already exists keeps
its own rules.
A message that continues a finished Run is not a start: the Run keeps the write
access it was started with, held to the permission ceiling of whoever asks for
the turn.

A fresh Session Start with no selected Role can proceed while the caller's
applied engine is unconfirmed when the input selects a different Agent or
supplies its own model for the same Agent. The CLI uses the
resolved caller Agent and the effective Agent inventory to prepare Role defaults
without an applied model. The target uses its authored launch selection and
the existing Start policy. Requests that inherit the caller's launch or select
a Role still require their applicable launch baseline and custody.

Creation origin, current turn initiator and causal work depth are separate host
facts. The [turn stamper](../apps/cli/src/agent/runtime/session/turn/stampTurnFacts.ts)
distinguishes user, agent-session, workflow and host input; a user turn has depth
zero, while the start-policy witness retains the Session's starter depth as well.
An approved Workflow message keeps the depth of its step. A stored message without a
depth runs at its Session's own depth; the missing fact does not stop the turn.

For accepted protected originals, root ownership comes from the admission receipt:
an Account receipt must name that Account; a Machine receipt must bind the exact
Account and source Session in `admittedTarget`. Follow and Discussion carriers
do not become direct originals merely because they have a user role. Inherited
roots retain their existing lineage, and exact Execution Run inputs remain outside
this Session-root selection. Reporting membership can change without rewriting
these facts. The shared start
policy enforces role engines, permission ceilings and the Account work-depth
limit; consumers do not infer authority from a tree row or worker result.

Autonomous conversation check-in is separate from that structural start policy.
The [exchange reducer](../packages/protocol/src/sessions/messages/autonomousExchangeV1.ts)
counts actual agent-caused new turns, including a `followUp` that starts a turn,
through the original input's host admission and accepted-turn facts. Selection,
enqueue, true same-turn steering, quiet context and returned answers do not count.
The Account setting `coordination.autonomousCheckIn` defaults to five starts;
`afterTurns: null` means Never pause. Continue, ten more and Stop control held
continuation through the same original-input owner. They do not reset causal
work depth, raise a permission ceiling or change an individual Run's turn budget.
Unavailable authority holds unstarted work; it does not create a host-local
counter. Cross-Account and exact-Run start integration remain separate validation
obligations, not guarantees supplied by this reducer.

The [Session reply path](pending-delivery.md#correlated-session-answers-03-development)
uses that original input's custody for one exact answer or typed terminal outcome.
An informational return adds no check-in count even when admitted to wake an idle
asker. The shared
[receiver decision](../packages/protocol/src/sessions/follow/sessionReceiverDeliveryV1.ts)
distinguishes wake intent, next-turn context, hold and drop; enqueue or resume
success alone is not proof of an accepted new turn. Follow and Discussion delivery
consume these owners rather than maintaining their own conversation caps.

In 0.3 development, the shared Role block describes send, inline/later ask,
exact answer/pass and selector inspection through the existing Actions. It is
guidance, not a second admission owner. The input prompt context supplies an
actual request's reply identity; the host result owner still arbitrates explicit
fulfillment against turn-final fallback. Voice Role blocks retain their existing
conversational projection, and frozen Workflow steps retain their own Role
delivery boundary.

In unreleased 0.3 source, successful file-review Discard and Restore Actions
emit one `file_review_note.v1` transcript item per receiving Session, covering
all affected paths; successful Undo emits the same item kind after its guarded
write. Keep emits none. Delivery uses the existing receiver's `next_turn`
intent and never resumes or steers the Agent. Authenticated Pending admission
stamps the closed, content-free `nextTurnNote: 'file_review_note.v1'` operand
into its existing receipt. The runtime validates the note and receipt, retains
it as structured facts in the existing mode queue, and renders an agent-facing
`<happier_review_note>` block at final provider preparation for the next actual
input. The shared Protocol formatter preserves person-facing transcript copy
while attributing Discard, Restore and Undo to the person for the Agent and
explaining how to respect the resulting file state. Blocks use JSON text with
escaped angle brackets, like Run Follow notices. This leaves primary command grammar untouched,
without adopting the note's permission or primary-input identity.
Host-local and provider-native control commands leave notes retained; native
command bytes and represented input identities exclude them. The next ordinary
provider prompt carries and settles the retained facts. The same
receipt authorizes retained-context materialization; ordinary inputs cannot
claim that status through display metadata. Provider dispatch settles the
represented note through existing Pending custody. A note-delivery failure
remains separate from a successful file mutation and must not replay that
mutation. Publication requires advertised Pending revision 5 at the existing
sender/wire negotiation owners; unsupported or unknown Homes receive no note POST.
HEAD discard uses the existing backend's pre-mutation status inventory
to omit unchanged paths; unavailable status evidence reports note failure without
blocking the discard itself. Requeued inputs retain note identities without
rendering already-represented note text again. Composed runtime and presentation
validation remain program gates.

In 0.3 development, the content-free
[request attribution projection](../packages/protocol/src/actions/actionRequestAttributionV1.ts)
also remains separate from Session/process ownership and execution credentials.
Human input derives its requester from the authenticated Session admission receipt,
not authored labels. Protected machine input can retain that original admitted
cause; its immediate sender remains the separate protected source Session.
Queue batches and private native-turn/Action custody retain a copied cause rather
than a Session-global latest requester. Accepted Workflows retain it inside their
existing accepted origin. This observational value grants neither execution nor
approval authority; missing human identity never becomes the Bot owner's identity.
Deferred approval-result inputs retain the originating approval's admitted cause
through protected host input admission, so a resumed Agent turn keeps its original
requester. The deciding person's current input, focus and permission level do not
replace that cause or grant permission to the resumed turn.
For new deferred Session approvals, the deciding App or standalone CLI sends
the terminal result to the recorded asking Session host. The effect retains its
own placement. The receiving daemon uses the original Account's existing custody
and the stable input identity `approval-result:<artifactId>`. An unavailable
publication route records a typed delivery refusal, unless the Home can keep the
answer for an away computer ([Pending delivery](pending-delivery.md)). Replaying the same decision
can deliver after the host returns, and subsequent replays return the saved receipt
unless a person presses **Send again**. Built-in and plugin Actions use this one
publication: done, failed with its reason, or refused.
Spawn first-input handoffs preserve the invoking Action's admitted cause, including
for plugin and automation callers. Original UI, voice and CLI inputs requiring
Machine admission retain the authenticated Account requester before content
sealing, including Session-creation first input and paired-terminal bindings. An
API-token root does not establish a human requester; terminal attribution does
not elevate its automation authority to present-person approval authority.
Raw-RPC Session creation retains authenticated present-person host authority
through its first-input handoff to the same sender; automatic host creation
does not infer a human requester from the host credential.
Local Agent/MCP tool execution copies the cause
from the same active-turn witness as its permission and input facts; the daemon
Action channel carries that witness through its existing projection. Neither path
derives the requester from the executing Account or the child Session's ownership.
Signed Session Action origins retain the same protected cause through both socket
RPC and external Action receivers. A receiver uses that admitted value when it
creates an approval and its continuation; transport authentication identifies the
immediate sender and does not replace the original requester.
The private Account invocation carrier retains a host/MCP cause only when its
qualified requester matches the genuine admitted Account and Home. Unknown
requesters stay null; mismatching people or Homes and terminal, API-token,
Session, Workflow or Plugin callers are refused by the shared invocation
classifier. This preserves an own-Account approval continuation without letting
its sender name another person. Mixed-person requester approvals keep their
existing original-Session decision route and signed cause.
Credentialed CLI hosts stamp the separate execution Account in their shared Action
context; Session-only transport credentials do not supply Account authority.

The strict [WorkerUpdate](../packages/protocol/src/sessions/relations/workerUpdateV1.ts)
envelope carries actual engine facts when available, owner outcome, source
pointer and optional deliverables. Truncated results require a source pointer.
In 0.3 development, source hydration preserves the complete original result.
The shared worker-context fitter applies the receiving runtime's allowance from
matching Provider context evidence, including to an admitted Follow original; an unknown model window
adds no local trim. Prior sends containing the same text do not suppress a
distinct source outcome. Fitted output retains its source pointer and settles
only the exact admitted original after native acceptance.
It is host context, never a fabricated user message. A Session worker's pending
turn-end review postpones settled delivery to its lead: Home alone decides this when it
admits the finished turn, and the end of the review Run offers that turn again. Follow policy selects quiet context
or a wake from the source outcome. The receiving machine's daemon can request
Resume for an eligible inactive lead through the existing input/resume owner;
an explicit Stop holds automatic delivery, archive drops new delivery, and an
unavailable machine leaves it pending. Busy receivers take context at an input boundary
without steering. In 0.3 development, source, permission and Follow policy are
decided when a new original is admitted. Its bounded Pending materialization
and settlement retain that admission while checking the original's active
custody and exact Account, Session, Home, Machine installation and publisher
identity. Policy withdrawal applies to the next admission; explicit Stop and
replacement of that identity still prevent continuation. An exact settled
original reuses its retained exchange state without requiring a current
check-in preference. Enqueue or Resume alone does not prove native acceptance.
Work/Inbox are projections of these owners, not a second turn scheduler or
permission ledger.

In 0.3 development source, Session Follow progress ACKs use the publisher owner's
Serializable snapshot path. They bind the exact current publisher, accepted
input and existing route frontier without joining the socket's heartbeat queue.
An already accepted original retains its admission: source grants, Follow policy
and mute preferences are not re-evaluated during its ACK. Cursor locking rereads
custody and route state, not permission. Fresh source reads and source-key
acquisitions still admit current access at their own natural boundaries.
Settlement never regresses a Turn frontier. The same Turn follows its typed
lifecycle; a different Turn advances only when it is producer-selected as current
or has strictly later transcript coverage. Unknown historical order preserves
the stored Turn while numeric coverage can advance independently.
Only actual manager or explicit Follow progress publishes the destination's
content-free Account change, as rule progress already does. Repeated settled
ACKs publish no new wake; legacy no-original frontier ACKs allocate no Account
change cursor. An admission
deadline or unavailable transaction returns the typed `retryable` refusal. The
existing reconciler retains the accepted request and retries its ACK at the next
preparation boundary, suppressing another delivery of that accepted context while
the refusal persists. Successful or terminally refused requests retire this local
custody. For admitted originals, the provider-outcome normalizer passes its existing
Pending acceptance promise to the correlated Follow effect. Native replay custody
retires immediately; the reconciler joins that write before ACKing. The
reconciler re-observes the exact admitted receipt for the current publisher
generation after reconnect or Resume; it keeps the accepted original's represented
prefix rather than replacing it with newer source progress. A stale generation,
unverified acceptance or transport loss retains that original's request for the
next preparation boundary, without another native send. No-original context-only
wakes retain their existing at-least-once transport recovery behavior. Typed
semantic refusals and exceptions share the server's structured ACK phase/cause
diagnostic, without input content.
This adds no timer or durable delivery history across a host restart.

In 0.3 development source, content-free Account changes reach context-only input
through the Session client's existing changes-feed recovery owner. It wakes the
consumer for changes to that destination Session or its access, including Follow
destination invalidation and workflow origin delivery. Unrelated Account writes
leave the context consumer parked when the feed identifies the changed entities.
An unavailable feed, pruned cursor, full page or disabled changes sync retains
conservative re-observation. Exact destination broadcasts, reconnects and Execution
Run worker waiters retain their existing wake paths.

Quiet originals represented in a natural input retain their own Pending identities.
The host's exact-input acceptance binding records only the originals selected by
final Follow preparation, plus required returned-answer context. One primary
input remains the native Turn and permission witness. Its actual native acceptance
settles the represented originals through the same Pending writer before the
primary's write; each Follow ACK joins its own settlement. Neither transport
completion nor an omitted original earns acceptance.

Follow intake keeps an ordered prefix per source: a partially represented or
deferred original also defers its later originals, without blocking unrelated
sources. Source notifications reuse the receiver's existing prefix-admission
traversal, so a failed admission cannot be bypassed by a later notification.
After accepted progress, the destination invalidation re-enters that same
ordered range from its acknowledged cursor. The requester Account's own receiver
changes and reconnect/gap observations re-observe all configured sources,
including manager and explicit Follow without private rules. Private-rule
discovery filters unrelated source changes; currentness and binding lifetime
still govern every recovery.
A manager's optional terminal context likewise cannot consume a selected
transcript original that still belongs to admitted-input delivery. Both Account
reads and restricted Runner projections retain the original's stable local id;
an explicitly null id still permits legacy no-original context. Account Voice
keeps its independent original-reader lifetime. These are 0.3 development
contracts, not new queues, cursors or restart-durable delivery history.

In 0.3 development source, daemon-hosted plugins reach the live Session permission
owner through the existing Account-authenticated Session RPC for
`session.permission.remote.pending.list`, `session.permission.remote.respond`
and `session.user_action.remote.answer`. The invoking host copies `pluginId`
and `contributionLocalId` from its admitted invocation into the existing
[targeted Action envelope](../packages/protocol/src/actions/actionRpcTransport.ts),
outside the semantic Action input. Home requires `sessionOwner` admission,
including for pending reads: another Account's collaborator grant is insufficient.
The generic receiving adapter requires Home's `session.write` authorization and
binds the envelope target and Action input to that exact Session.

This route trusts installed code authenticated to the same Account to supply
plugin attribution. It provides no plugin sandbox or independent cryptographic
plugin attestation and adds no credential, signing path or plugin-currentness
service. The Session's existing permission handler remains the settlement owner:
it checks the exact mediator, source revision, turn and request, preserves
first-answer and retry semantics, and records the external human as
`pluginAsserted`. Transport attribution never turns that person into an
authenticated Happier Account user. Unsupported receivers refuse the operation;
the sender does not remove the stamp or use an ordinary Account-user answer.

Channels treats an `ownerMachineUnavailable` pending read as an incomplete
projection, retaining any requests already read. An unavailable owner does not
prove that a pending request is gone: unattempted notifications retain custody,
and incoming approval or question-answer commands remain retryable. Regular
Session observations drive later notification reads without availability polling
or a separate re-admission trigger. Pending state and settlement remain in the
Session.

For chat `/allow` and `/deny` commands, that same Session permission owner
translates the requested decision and scope to a native choice only when the
current offer has exactly one matching choice. Durable local choices and policy
amendments are not inferred. Ambiguous offers remain pending for an explicit
selection. The selected native identity is stored in the existing mediation
record; an exact command retry consumes that record rather than selecting again.
This is unreleased 0.3 behavior; ordinary native responses still require an
explicit current native answer.

The approval reviewer is a request-scoped client of the existing permission
owner. That owner rejects ineligible effects before starting a no-tools review
with a redacted request, then rechecks current request/policy before an allow-once
claim. Human notification and human answers are not held behind review. Escalation
or failure leaves the human request pending; a successful automatic answer records
the reviewer actor and creates no reusable grant or permission-mode change.

In 0.3 development source, Session Run admission prepares that reviewer's Role
from the authenticated Session/Home Account. When terminal policy disallows
present-user authority, it retains `account_automation`, the Session permission
ceiling and normal Agent-start policy/depth checks; it receives no human exemption.
The host captures the causing Turn witness before asynchronous Role preparation
and rechecks that exact witness afterwards. Its depth participates in the normal
causal-depth rule; Session birth depth cannot replace an unavailable or retired
Turn, and a successor Turn cannot supply the earlier review's authority.
The Run Action input preserves `no_tools` rather than expanding it to read-only tools.

Native interaction lifetime is separate from causal turn identity. Ordinary requests default to turn lifetime and retire with the matching terminal turn (including ordinary requests without a turn witness); native Codex asynchronous questions explicitly use occurrence lifetime. Those questions keep their causal turn id after completion and retire when their Session/plugin occurrence retires. The permission coordinator owns this distinction; terminal callbacks do not cancel every request owned by the plugin.

In 0.3 development source, an authored wait-mode question ends its exact host
turn as `waiting`. The host captures that intent before native cancellation or
completion and flushes transcript output without publishing a successful or
cancelled work outcome. Follow consumes the typed waiting turn through its
existing frontier and acceptance ACK, so later state echoes cannot wake the
manager again for that same turn. The answer uses the existing correlated
information-return path and the next admitted turn clears waiting. Explicit
Stop withdraws the question and settles the exact waiting turn; incidental
process exit keeps it available for recovery. Loaded-runtime verification
remains with the coordination program's composed journey.

In 0.3 development source, host-bound occurrence questions can ask for human input
before an admitted turn exists. The host stamps that question origin; it never
converts missing causal authority into permission to execute a tool. Claude's native
terminal dialogs use the existing rich Session permission bridge so their source,
exact choices, cancellation and terminal-application acknowledgement survive.
Workspace trust still needs the configured explicit trust policy or a person's answer.

In 0.3 development source, spawn and recipe `allowedTools` seed the existing
Session permission allowlist. `unlistedTools` defaults to `ask`; `deny` refuses
unlisted tools and ordinary native tool questions without publishing an approval request.
The existing permission matcher owns exact tool names, trailing MCP wildcards
(`mcp__server__*`), shell rules, and absolute scoped Read rules
(`Read(/attachments/**)`). Scoped reads require realpath containment, so a
symlink cannot grant access outside the selected directory. Tool policy travels
with private Session metadata and native configuration, not shared presentation.
An entry can also be an Action's id (`workflow.run.start`). It allows that Action through its own
Happier tool or `action_execute`. `agent/permissions/toolListActions.ts` owns this: a closed list
reaches the Agent with those two tool names, and the Happier Action ingress refuses any other
Action with `unlisted_tool_denied`. A new Session or Run whose list names an Action Happier
doesn't have is refused with that name.
The birth seed also preapproves listed external MCP calls for admitted Channels
inputs without producing a reusable remote grant. Later interactive approvals
remain source-bound; causal, workspace-role and Happier Action ceilings still
apply. A listed builtin writer does not bypass a read-only ceiling.

In 0.3 development source, Claude's SDK permission adapter returns a tool denial
with a message for mode and policy refusals and for the approval card's Deny
choice. Claude can use that result to answer in the same turn. The card's Stop
choice requests an interrupt. This mapping applies to Claude's direct and
gateway-backed SDK Sessions.

Codex's [permission mapper](../packages/plugins/codex/src/agent/runtime/terminal/permissionPolicy.ts)
resolves the admitted intent before the app-server
[serializer](../packages/plugins/codex/src/agent/runtime/appServer/permissionProfile.ts)
encodes it for thread creation/resume and every turn. Full access (`yolo`) uses
`danger-full-access` on threads and `dangerFullAccess` on turns; workspace-write
uses the corresponding `workspaceWrite` turn policy. A retained thread must receive
the turn override when the intent changes, since omission preserves its earlier
sandbox. A Role's Hands-off ceiling independently forces read-only even under
`yolo`; the Role popover and injected Role notice expose that restriction.
Host-mediated MCP approvals can use Codex's MCP-only granular approval policy
without permitting native sandbox escalation. This is current 0.3 development
behavior, not a claim that an existing runner has loaded the correction.

Agent adapters enforce that same policy at native bypass boundaries. Claude
removes unlisted built-ins and uses the existing fail-closed PreToolUse hook for
every remaining call; native `dontAsk` alone does not confine scoped reads.
Codex's supported native configuration removes shell and other ambient execution
tools, selects only matcher-approved MCP tools from the real server catalog, and
excludes the native `functions` code-mode namespace so MCP resource built-ins
cannot bypass the list. Its own WebSearch stays disabled unless listed.
OpenCode server mode ends its Session rules with the list alone: a denied
catch-all, the listed native tools and the host-selected MCP tools. A listed
shell does not open its program runner, any listed file-changing tool opens all
of them because OpenCode has one permission for them, and a scoped rule asks the
host for each call. A V1 child Agent inherits only denials, so under a list it
has no tools. Where OpenCode asks under another name, its question carries the
listed one; a directory outside the working folder is asked for as the listed call
that needs it.
ACP has no message that limits an Agent's own tools. The host keeps an exclusive
list by refusing each unlisted tool the Agent asks for, so the list holds only
while the Agent asks. The shared ACP host refuses a nonempty list with
`agent_tool_list_unsupported` in full access, and in the automatic edit mode
when the Agent declares its own mode for it. It refuses a later switch to such a
mode too. In the other modes the Session starts and resumes; tools the Agent uses
without asking, such as Kilo's read tools, stay available. A closed list without
any tool starts in every mode, because Happier's own text tasks and Workflow
decisions run that way. `projectNativeAgentProviderBindingConfiguration` gives
the Agent `read-only` there, at the open and at every later change, so it asks and
the host refuses; a Run is recorded as `read_only`. What an Agent does without
asking in Read only stays open, such as FX's page fetches,
and a tool the person set to always allow in Goose. Kilo and Auggie
deny every tool by name.
Pi never asks the host, so it refuses every exclusive list. OpenCode over ACP refuses a nonempty
one. All use that code; `AGENT_STARTUP_FAILURE_PREVIEWS` holds its sentence, and the one for a
permission mode an Agent does not offer (`acp_permission_intent_unsupported`).
OpenCode over ACP gets the same mode rules as a server Session, but as config at
its start, once for all Agents and once for the default Agent `build`, whose own
rules OpenCode reads later. In server mode the Session rules come after all of
the person's rules. Over ACP another primary Agent with rules of its own keeps
them, and OpenCode 1 keeps the position of the person's rules for `build`: if
those start with `*`, tools they allow and Happier does not name stay open.
OpenCode over ACP therefore refuses a nonempty list in every mode.
Unsupported native surfaces refuse a confined launch rather than silently
ignoring policy. These are source contracts, not a claim that an already-running
daemon has loaded them; native runtime/model support must be verified at launch.
For a nonempty exclusive recipe, the shared host reads MCP tool catalogs before
calling the Agent's native open. A failed probe refuses startup with
`mcp_tool_catalog_unavailable` through the runner attestation and `session.spawn_new`
launch error; it does not establish that the Agent runtime lacks confinement support.
The current Codex MCP proof covers native app-server 0.162.1 and a model whose
actual native catalog declares `code_mode_only`. The native catalog probe uses
the Session's launch environment, configuration overrides and `CODEX_HOME`,
including a Connected Account's materialized auth. Before applying external auth,
the adapter requires catalog evidence for that same materialized Account; token
refresh and auth apply retain that Account boundary. Missing or mismatched Account
evidence refuses the operation instead of borrowing a default login's catalog.
Provider bindings without native tool-mode evidence remain unsupported. Direct-tool
models can bypass the namespace exclusion, so MCP-connected launches reject them
before a turn; unknown runtimes are also rejected. ACP, daemon-proxy and direct-terminal
variants without equivalent enforcement do not claim confinement.

An empty tool allowlist with `unlistedTools: 'deny'` suppresses injected MCP
servers through Codex's config owner. Native admission validates that same
effective server set, so an inherited MCP map does not prevent a no-tools Run
from using a Connected Account or Provider binding. Runtime-version and native
configuration checks still apply; an unexpectedly enabled server refuses startup.

The managed Codex installer pins that same qualified release. Its manifest tag,
native admission check and sanitized repair guidance share the plugin's
`agent/cli/supportedRuntime.ts` owner. Unqualified newer system/native installs
remain usable for ordinary sessions, but confined launches refuse them and name
the supported version and `machines.agents.install` reinstall Action. Executable
source preference still applies after installation; verify the selected runtime
rather than assuming a managed reinstall displaced a system override.

Whole-Session permission reset reaches the existing Session request store even when the current coordinator has no local waiters, including after handler replacement. The store cancels pending requests and delivers their response targets. Cancellation waits for in-flight coordinator completion persistence before writing the terminal result; plugin-scoped cancellation retains its owner filter and performs no write when neither local nor persisted requests match. The store returns the exact occurrences selected by its committed write, so the coordinator also rejects matching provider waiters published while an older completion was draining, without retiring a replacement occurrence.

Cancellation removes only the cached decisions it captured before persistence, so a newer decision created while an older scope stops remains available. A cancellation that starts before a queued native decision applies prevents that new application; recovery of an already-applied native choice retains its existing receipt boundary.

ACP Stop cancels the provider independently of permission-state persistence. A failed permission cancellation retains the request for retry and emits the default file-log event `permission_request_cancellation_persistence_failed` with the error type, without request content or the error payload. At the generic Session Stop entry point, `reset({ scope: 'foreground' })` withdraws foreground prompts, including saved prompts without local waiters, while preserving independently scoped execution-Run prompts and cached decisions. Selection uses the canonical Run request identity at the committed store write; the shared permission store and Session/Run allowlists remain alive. A rejected foreground reset leaves native turn cancellation reachable and records `permission_reset_failed`; a rejected native cancellation records `runtime_cancel_failed` in the default file log. Other reset callers retain the acknowledged-write contract.

Session rebinding republishes the coordinator's admitted request context, including its original creation time, source, turn and native MCP identity. An offline client without a readable snapshot keeps that identity. MCP catalog preparation has not yet admitted a permission request and stays unpublished across rebinding until preparation finishes.

The native permission-hook HTTP owner aborts its callback signal before sending its finite timeout response, and also aborts on a disconnected response. Claude's SDK and unified terminal callbacks forward that signal through the existing permission engine. The final unclaimed waiter withdraws response admission synchronously; the existing observed-retirement path then persists the exact cancellation asynchronously. The HTTP deadline does not await an arbitrary callback or journal write. A failed write retains the exact request for lifecycle retry and keeps it unavailable to late answers. The default file log records `permission_request_cancellation_persistence_failed` with the error type, without request content or the error payload.

When a native terminal dialog has already applied a selected choice, the running Session's request store retains that finalized completion if its acknowledged Agent-state write fails. Reconnection or a later Agent-state write reoffers only the same pending identity; a replacement request, newer claim, cancellation or terminal result wins. The original waiter settles after the completion is acknowledged. A repeated matching answer rejoins that completion, and a competing answer cannot apply another native choice. This recovery does not replay the application callback, ordinary automatic policy decisions, or survive process exit.

Metadata and Agent-state retries use the current managed socket on every attempt. Reconnection can therefore finish the same operation within its existing retry budget.

Terminal Agent-state update failures report `session_agent_state_update_failed` in the normal file log, including when a best-effort caller absorbs the error. This record contains operation context only; it excludes request contents and server error payloads. It does not distinguish transport from local preparation failures and does not imply a replay guarantee.

In development source, a `message-delta` can supply the same stable `messageId` as its
`transcript-message-committed` event. The host stream bridge uses that identity for live and
durable rows and separates distinct messages within a turn. When an unnamed foreground
stream receives its native committed fact, the writer finalizes that channel's existing
row under its generated localId, including an already durable checkpoint, with the
authoritative text and `happierStreamSegmentV1.sourceMessageId`. Assistant and reasoning
segments remain independent; later outputs in the turn start new segments. Cancellation
retains the interrupted checkpoint. When the Agent then commits the cut-off text outside the turn, that
row takes its source identity, so a later replay of the native record adds no second copy. Named streams use the same finalizer under their
native localId, including Session-scoped and sidechain output. A final snapshot replaces
the text even when empty, publishes terminal segment metadata, drains live publication
before durable admission, and retains unresolved custody for retry. Durable admission
preserves the caller's cancellation and deadline. A matching named writer takes precedence
over the unnamed foreground handoff; Session-scoped output does not acquire that unnamed handoff. Loaded native retry
recovery still requires a fresh runner after the CLI host reload.
Named message identity is shared across foreground and Session-scoped observations of
the same channel and sidechain. An authoritative final therefore uses the existing
writer's source timestamp instead of starting a second write under the same localId.
Live runtime events and terminal file-follow facts enter the same ordered Session
projector and share its active writer and acknowledged native-identity receipts.
If file-follow observes the final first, a delayed delta for that same native
message, channel and sidechain reuses the final receipt instead of reopening a
partial write. Only an explicitly foreground-scoped event can attach that receipt
to a turn.
An already foreground-owned segment retains its acknowledged final receipt until that
turn's next flush consumes it; the Session-scoped observation itself gains no turn scope.
The host's metadata reader recognizes the recorded source identity for both follow/replay
and cold reconciliation. Follow opens metadata through the existing Session-mode decoder
and retains both row and source identities in its paged baseline; plugins receive the
native identity in their existing reconciliation baseline, without a second dedupe owner.
The projector retains completed native source identities for its Session lifetime:
a repeated committed fact cannot finalize a later unnamed segment or duplicate a
Session-scoped row. Stored metadata is read through the canonical tolerant reader.
OpenCode derives its stable ID through the same
provider-session/message helper used by history import, so cold reconciliation recognizes
streamed rows without a second persisted format or native-ID parser.

In current 0.3 development source, transcript output (`message-delta`, tools, file edits and
committed text) may omit the host `turnId`. Such output is Session scoped; output with a
`sidechainId` is also Session scoped, even when it records an originating host turn.
The shared [scope owner](../apps/cli/src/agent/runtime/session/events/runtimeTranscriptScope.ts)
keeps foreground lifecycle, token hooks, change tracking, tool execution and required
foreground transcript custody separate from this output. Foreground output with a turn
and no sidechain still requires the active host turn. All output retains strict schema,
Session identity, sequence and runtime-lifetime admission. Foreground boundaries flush
only foreground streams; a successful authoritative text commit retires only its matching
channel through the named identity or unnamed-segment handoff above. Native child turn identifiers stay
in provider-owned evidence rather than claiming a host foreground turn.

Both the host and public SDK Session-to-Run projections admit assistant/reasoning
deltas and committed text only with proven foreground scope. An omitted turn id
does not authorize Run output. Claude captures the admitted turn with each SDK
query; output arriving after that query is cancelled or its foreground work
completes remains Session scoped even while a newer query runs. OpenCode carries
the provider owner's proven turn and child scope into its detached Run adapter,
preserving committed-message identity rather than relabelling snapshots.

Agent-specific protocol leaves live in `packages/plugins/<agentId>/src/agent/**`. Shared ACP composition, process/terminal transport and host lifecycle stay generic in the CLI. Detection, installation and process launch follow [binary runtime](binary-runtime.md); model-source selection and materialization follow [Providers](providers.md).

### Session Account-action authority (0.3 development)

Daemon-bound Agent tools route Machine-placed contributed Actions through the
existing Session capability. A qualified Action ID and an explicit
`action.invoke` envelope both reach the daemon's contributed Action owner.
The live turn witness supplies the Session caller. Home admits the Session's
installed Machine under the existing `action.invoke` policy, and the daemon
passes that admission to the plugin as the requester Account and chosen Machine.
Plugin input can select a domain resource within that admission.

The native turn retains its original daemon admission identity and Session caller
throughout steering. Provider acceptance selects the steer as the current
causal input for Action provenance. The runner compares its permission ceiling
with the admitted ceiling and refuses requester changes or broader authority
before provider delivery. A rejected steer leaves the previous source active.
A steer without causal authority inherits the admitted turn's authority.
The native owner identifies the input that supplied the enforced profile. An
unprofiled owner steer retains the admitted Channel input; a profiled steer
supplies its own input, and a provider continuation restores its retained input.
The Turn lifecycle publishes that input on begin and when accepted steering
changes it. This projection is separate from the immutable starting input used
by exchange reconciliation. Its observation time lets a newer authority survive
a slower same-Turn read; steering does not restart the Turn status clock.
The Session banner follows the authority input through the existing transcript
owner. Once the transcript is loaded, it reads the one missing message on
another device without paging the transcript or changing its window.
The private runner and daemon load together in 0.3 development. Stored Session
data and Home transport are unaffected.

The internal Task result Action matches the active claim in the Task revision
write. It uses the host-authenticated Session caller and its optional Run
identity, or the Workflow Run and its accepted origin Session. The Action
executor preserves that claimant when the deciding app replays an approved
request. A different attempt receives `task_claim_lost`, even when it presents
the Task's current revision.

An Account runtime that holds its own stored credentials and has no local
Machine admission socket relays plugin Session Send through Home's existing
Action ingress to the Session's Machine. The relay preserves the plugin caller,
automation authority and idempotency key. The destination daemon admits the
input through its Machine socket. A refusal before dispatch is a rejected input.
A lost acknowledgement leaves the outcome unknown and a retry retains the same
input id.

Runner admission refusals retain `target_unavailable` and carry the refusing
owner's code-only reason in `details: { code: 'target_unavailable', diagnostic:
{ reason } }`. The Session Account executor distinguishes absent authority path
or turn witness, invalid Run binding or workspace, invalid witness projection,
and refused runner authority; the MCP realtime caller guard uses the same result
owner. These reasons contain no paths, identities, credentials or input content.
The shared constructor and closed reason vocabulary live in Protocol's
`actions/actionRefusalDiagnostic.ts`, re-exported by
`actions/actionExecutionResult.ts`; the Session executor retains its existing
export as an alias. UI Account placement uses the same result for absent own
reachable Machines versus absent eligible plugin Action/options declarations.
The CLI Channels binding distinguishes missing Session transport/Machine,
unsupported caller fallback, malformed results and mismatched Sessions; the SCM
receipt retains that diagnostic alongside its already-committed PR fact.
Session-trigger list availability retains the same diagnostic. Session capability
writes distinguish `session_absent` from `capability_identity_unresolved` under
their existing `not_found` code. Both closed output schemas accept the optional
shared diagnostic under the unpublished 0.3 matching-source reload contract.

Installed Workflow Session leaves continue definition/trigger child Actions through
the existing signed Workflow-origin admission. FIN passes its captured
`InstalledWorkflowSessionLeafAdmission` to
`prepareInstalledWorkflowActionAuthorizationWithEnvelope`, with the original
Session caller and a fresh child request id. The issuer matches the captured
Account, Run and leaf Session, retains accepted authorization and requester
attribution, and signs the exact child envelope with the installed source key.
Home verifies that proof and the admitted Run; later calls read only that Run's
active custody. The receiving daemon restores the Session caller, automation
authority, permission/workspace ceiling and requester attribution. FIN owns
capturing and forwarding these admission facts; ordinary host/plugin requester
invocations cannot manufacture them. This matching-development contract needs
the server, daemon and FIN relay loaded together.

A Workflow definition/trigger child that the App produces while serving a
client Action (for example a mounted draft Save) does not use the App's Account
relay when the parent's caller is a Session. The daemon that admitted that
parent keeps it as the still-active fact for as long as it awaits the App's
answer. The App returns each child to that daemon over
`RPC_METHODS.UI_ACTION_CHILD_EXECUTE`, naming only the parent request id, its
Session and the child operands (`UiActionChildExecuteRequestV1`). The daemon
refuses an unknown or settled parent, a different Session and a server-stamped
actor Account other than the parent's. It then runs the child through ordinary
admission under the parent's own admitted caller, including Session-leaf and Run
facts and requester attribution. It never inherits the parent's approval bypass,
confirmation or request id. `isWorkflowHostAdmittedChildActionIdV1` is the one
predicate for this family. The App never stamps Session provenance.

Experimental native Realtime Start is Session-owner-only in 0.3 development;
it runs on that owner's Agent account. The canonical Protocol RPC classification
requires `sessionOwner`, while shared editors retain ordinary input and question
answers. The server issues `authority: 'sessionOwner'` in the closed,
exact-Session `session.write` context only after verifying owner-classified Start.
The host requires that literal proof plus `present_user` before native Start or
input admission. Ordinary `session.write` and human authentication alone are not
owner proof; older relays without the proof fail only native Start closed.

The host attempt owner creates one private native-input fact, bound to that
Session incarnation and attempt. The native Session projects it into the existing
active-turn witness with the provider's real turn id and a host admission id;
it does not fabricate Pending/Queue records, message sequences, or starting-input
transcript custody. Provider-started lifecycle events alone remain non-authorizing.

The existing daemon Session capability owner retains this fact only in memory,
under the exact runner process and retained Agent source custody. It checks the
fact on native Action currentness rather than retaining a one-time admission
after End. End withdraws the local witness and cancels admitted tool calls before
waiting for native cleanup; disconnect terminal events and Session retirement
withdraw the same fact. Normal Agent/MCP discovery and Session/Account Action
policy still apply. Native origin carries an explicit approval-decision exclusion
through the shared Action authority owner, including nested contributed calls;
waivers and approval bypasses do not grant native decision authority. Run runtime
operations keep their existing closed operation set, not a general nested
approval dispatcher.

This is matching-development daemon/runner behavior. The private IPC operations
and nested admission/witness objects are closed; unsupported readers refuse them
instead of falling back to Queue authority. There is no new public Agent SDK
capability or persisted admission. The server's owner-classified Start proof is
required as well as matching daemon/runner private IPC. Reload Home/server,
daemon and Session runner before validating this source change.

The daemon's existing
[`createDaemonSessionAccountActionExecutor`](../apps/cli/src/daemon/agentRuntime/createDaemonSessionAccountActionExecutor.ts)
does not treat process/Session custody as permission to use its Account
credentials. Once, when it admits an Account Action, it reads the exact Session
through its authenticated Home and requires the canonical owner projection plus
current runtime custody. Later steps of that admitted Action (Home preparation,
the mint, the effect) check only runtime custody and cancellation; a changed
owner or share applies at the next Action admission. Recipient, missing,
malformed or retired callers refuse; they never borrow the Machine custodian's
Account. Shared requester execution uses its own admitted
per-Session requester Home and protected credential custody. This owner-only
guard is not that shared execution channel or loaded-runtime certification.

Native MCP discovery and Account Actions use the admitted operation's existing
Account currentness check. Requester credentials come from protected Session
custody and are not compared with the Machine profile's `access.key`. The
bridge carries this same check into its Account, Follow and plugin Action
owners; retirement still refuses subsequent calls. Callers without captured
Account custody retain the profile credential check. This is development-source
behavior and requires a freshly loaded runner for live validation.

Retained requester Settings use the existing Account/Home user socket for both
Session and finite custody. The Settings publication owner applies envelopes to
the captured snapshot, fetches on version hints or reconnect, and withholds
Action admission while convergence is pending or unavailable. Action cancellation
ends only that reader's wait. Explicit demand rejoins this same owner and can
recover a failed hint. Unchanged policy requires no per-Action Settings,
Profile or Connected Account catalog refresh; explicit catalog demand retains
its existing owner. Custody retirement releases its subscription and private
snapshot. This development-source path still requires loaded-runtime replay.

Explicit requester Settings refresh shares one requester observation across its
Profile and Connected Account catalog readers and private snapshot commits.
It uses the existing preparation checkpoint owner, then checks fresh authority
outside that checkpoint before notifying consumers. A later refresh starts
fresh; revocation during a catalog read prevents successful publication.
Failed Settings observations preserve their transport error rather than becoming
a negative authority decision. Session startup retries these preparation reads
through the existing requester Home backoff under its original accepted startup
operation's cancellation lifetime. It retains the same operation and creation
identity; the retry does not include native launch. A caller without that
operation lifetime receives the existing typed retryable Home failure.

Within one requester credential binding, the first Machine proof discovers the
authenticated Account identity and Machine-access context. The middle read group
and the second Machine proof reuse that exact discovery only for this binding;
both Machine proofs still perform fresh signed Home verification. Discovery is
matched to the exact Home, credential, attribution and Session and ends with the
binding. Later invocations discover again.

Action preparation's Role overrides, built-in Role sources, captured Settings,
Agent inventory, Prompt Library, ACP and Profile readers consume the admitted
requester custody directly. There is no AsyncLocalStorage requester-checkpoint
cache. Custody retirement, encryption-identity changes and cancellation still
withhold prepared context or catalog disclosure. Independent requests and secret
acquisition retain their own admission owners; Home authorizes its own reads,
writes and signed authorization minting.

The established Connected Account owner also admits read-only status through the
same bounded snapshot scope as materialization. Nested field reads share its
Account admission; fresh entry and result-publication checks retain requester
revocation and cancellation. Credential and configuration revision checks remain
at the runtime callback boundaries. Later public operations start fresh, and
refresh, revoke and other effect operations retain their independent admission.

The development requester projection attaches private Account ports to the
existing `ExternalActionExecutionAuthorizationV1` carrier. Its non-enumerable
host-local facet contains the requester Project-row cipher and qualified Artifact
reader, not serialized keys. The strict wire authorization schema is unchanged.
The admitted bootstrap produces this facet; consumers check its currentness at
their Account effect. An arbitrary Machine request without that private producer
cannot select another Session's custody or borrow custodian Account material.
At the signed source installation, approval replay recovers the original
Session's protected custody and retains its private facet when enriching that root.

An Agent proposal for a revision-checked Session metadata Action captures the
registered field's write basis when the proposal opens. For a signed proposal,
the source installation signs the input together with that basis. The replay
executor verifies the signed subject before the Session metadata owner compares
the retained basis with the field in its current write candidate. A title change
can coexist with a reviewed Approval Profile change.
A changed Profile produces a `conflict` with `effectAttempted: false` before
applying the write. Previously opened proposals that carry only a tuple revision
keep that precondition. Delivery to the requesting Session has its own receipt.

Same-account Machine starts stamp nonsecret Home, requester Account, Machine and
installation attribution from the verified Machine admission context. The
existing accepted-spawn marker writer and exact-process adoption carry these
facts across recovery; an old marker without them stays unknown. Attribution is
not authorization, and server metadata cannot manufacture it. The transient
admission-currentness callback stays with the live launch and is never persisted
as respawn state. In current 0.3 development, an original Account Action for a
shared Machine start carries installation-sealed requester custody. The existing
daemon `prepareRequesterSessionBootstrap` wrapper accepts that admitted Account
context as well as existing per-Session custody; attribution and currentness come
from the verified binding, never caller-authored spawn fields. Failed launch
cleans the prepared custody through the same owner. UI and CLI requester starts
use this Action path; raw custodian-only spawn methods remain refused. Existing
requester resume restores the original Session's protected custody through
`session.open`, without substituting the Machine custodian's Account. Other
foreign Session/run/workflow starts still refuse until their own requester
bootstrap is available. This is source behavior, not released availability or
loaded-runtime certification.

The admitted requester bootstrap also owns native Account credential eligibility.
Only verified requester and Machine-custodian identity equality permits the
Machine's native Agent login and configuration; UI, CLI and agent origin do not
change that decision. Workflow startup supplies its accepted Machine binding,
and recovery reconstructs the binding through the existing authenticated access
reader and signed Machine verifier. Foreign or missing bindings still require
an isolated requester home and cannot inherit custodian credentials. Spawn and
Connected Account refresh consume the same bootstrap decision.

Cold requester recovery preserves the original private Home/Account/Machine/
installation tuple and verifies it against current authority; attribution alone
grants no custody. A missing protected file can be reconstructed only from
complete matching retained private birth. Foreign, malformed, revoked or
incomplete historical custody remains a refusal, never adoption of today's Home.

A genuinely ordinary owner Session with no requester attribution or private
scope still checks its exact protected custody file through the same owner as
MCP. Only genuine absence or complete original tuple/Home and same-credential
agreement permits independent current Account/Machine/Session qualification;
unreadable, malformed, missing-Home or foreign custody cannot become absence.
A different unrecovered bearer refuses; successful canonical scoped recovery
keeps its existing credential path. Both consumers use the original held profile
and Home and verify ownership of the exact Session. Native invocation demands
this owner-Agent identity lazily after recovery and before preparation effects;
it does not infer person presence or manufacture requester birth. Local
credential/installation withdrawal and tracked-Session/Home currentness are
rechecked at use. These development-source paths do not establish native member
support or loaded replay.

In 0.3 development, retiring a stopped runner's terminal-control metadata uses
the daemon's authenticated Account writer when the retained Account, Home and
Machine all match. Home authorizes the write and the existing metadata tuple
writer checks Account encryption currentness. This retirement does not recreate
the departed runner's Settings, secret or Connected Account execution runtime.
Other requester identities retain their exact requester-custody recovery path.

The durable Session-deletion subscriber calls the existing daemon Stop owner
before removing managed directories, including when no managed directory was
allocated. Home inactivity does not prove a respawned runner has exited. Stop
fences pending automatic launches and retires tracked successors; an incomplete
Stop leaves the deletion change unacknowledged for the existing cursor retry.
These source paths require loaded-daemon replay before live certification.

### Triggers at Session birth (0.3 development)

The strict [`session.spawn_new` input](../packages/protocol/src/sessions/creation/sessionSpawnNewInputV2.ts) accepts `initialTriggers` through the same Session trigger vocabulary as `session.trigger.*`. A birth draft supplies neither a source Session id nor a current-turn identity. The existing [Workflow trigger Action owner](../packages/protocol/src/actions/executor/workflowTriggerActions.ts) validates target and agent-start policy and seals the intent; UI, Agent and MCP callers do not write triggers after spawning.

The [layout-1 Session row writer](../apps/server/sources/app/session/create/layout1SessionRowWrite.ts) binds each intent to the newborn Session and invokes the canonical Automation creation and lifecycle-occurrence owners in the same transaction. Session, triggers and an eligible `sessionStarted` occurrence commit together, or a typed `initial_trigger_admission_failed` refusal rolls back the birth. Ordinary Session trigger CRUD still refuses retrospective `sessionStarted` registration. PR/CI and plugin-event sources cannot be admitted by this birth path until their source prerequisites are available. This describes current source wiring, not completed loaded-runtime validation or released availability.

For signed Session archives, the [archive route](../apps/server/sources/app/api/routes/session/registerSessionArchiveRoutes.ts) authenticates the claimed originating Run against its publisher, Account access and assigned Machine before passing it into the transactional lifecycle occurrence. The [Run cause codec](../apps/server/sources/app/automations/automationRunCauseCodec.ts) retains this optional archive-origin fact in the nullable `AutomationRun.causeOriginRunId` column, separate from private Account evidence and Session creation origin. The existing [trigger cause-chain owner](../apps/server/sources/app/automations/automationTriggerCauseChain.ts) follows that retained ancestry to suppress a trigger already responsible for the archive before admitting another Run. An unsigned archive does not infer archive ancestry from Session birth. This is an unreleased 0.3 source contract.

Session-start matching uses the authorized launch Machine on the current Home. The [create transport](../apps/cli/src/session/transport/http/sessionCreation.ts) carries the launch profile digest as optional non-content input, separately from the owner metadata envelope. The Session birth stores the digest for the lifecycle matcher to use at turn settlement, needs-you and archive. Publisher registration still owns the active runtime Machine target. Unplaced births, such as a local replay before any Machine takes placement, emit their single Session-start occurrence without a Machine or profile context.

## Prepared native input budget (0.3 development)

An Agent's preflight contribution owns its runtime input-text limit independently
of model capabilities. Codex app-server supplies its upstream turn-input limit
for native, Provider-bound and Team model routes; Codex ACP does not borrow that
limit. Provider and Team selections still withhold native offered-model evidence.

The native host prepares the Run's actual context once, before sizing the first
input. `prepareInputBudget` subtracts the Unicode-scalar length of the exact
skill-index prefix, including its two newline separators, from the runtime
limit. Preparing this budget does not open the provider or submit input. The
same prepared context supplies the prefix at dispatch and follows the existing
Run disposal lifecycle. A replaced context does not establish that a stored
budget still predicts its prefix.

For retained Session Run input, the Bridge also subtracts the exact first-input
provenance and Session Run context envelope. Reservation and dispatch share the
retained-input renderer. Host-generated analysis parts use the existing trusted
host input admission; ordinary participant input keeps its own admission. The
fixed same-Run multipart plan reserves the first envelope; subsequent parts omit
the first-only Session context rather than adding another allowance.
Review's initial findings input also has profile scaffolding; it is not a
walkthrough part sized by this budget. Later narration parts omit that first-only
scaffolding. Initial findings still rely on native admission for overflow.

Profile `prepareStartParams` retains evidence capture and launch-policy selection.
The optional `finalizeStartParams` input phase receives an asynchronous
`resolveMaxInputUnicodeCharacters` getter for the effective budget. Only demand
prepares the runtime, so cached readings and findings-only reviews can finish
without creating one for sizing. Finalization can update instructions and retained
intent input before initial profile publication and dispatch. It cannot change the
already prepared cwd, permissions or lifecycle. Prompt guidance and rendered
reference/attachment descriptions count when they enter the submitted Text;
separate native skill, mention, image and audio items do not. Separate developer
startup instructions and app-server additional context are outside this Text
limit. The provider's typed `provider_input_too_large` refusal remains the
backstop; the host adds no retry or automatic splitting.

The counting contract comes from Codex
[`rust-v0.163.0` Text counting](https://github.com/openai/codex/blob/83086188ae0614bd882818ff1aa23f3194962012/codex-rs/app-server-protocol/src/protocol/v2/turn.rs#L535-L545)
and its
[turn admission](https://github.com/openai/codex/blob/83086188ae0614bd882818ff1aa23f3194962012/codex-rs/app-server/src/request_processors/turn_processor.rs#L554-L598).

## Execution Run launch selection

In 0.3 development source, a Session-attached Run snapshots the selected
Agent's factory binding from the admitted Plugin runtime lease. For an
execution-only Agent, the binding names its registration in that Plugin
source. The runner resolves the factory through the retained activation
owner, using the same Agent registration as detached execution. Session
bootstrap uses its existing Session runner binding.

An engine with an explicit runner Agent retains both declarations and factory
bindings from that same admitted runtime lease. The attached runner registry
resolves both retained sources; model reads use the selected runner, and Provider
preparation consumes the same lease. An omitted runner keeps the engine as its
own runner. No live catalog lookup substitutes for a missing retained runner.
The host-private snapshot request and response reload together in development;
older strict daemons refuse the new selector rather than ignore it.

In 0.3 development source, native review adapters resolve an explicitly selected
runner through the host's Agent CLI launch owner, using the prepared member
identity for member Runs. RoboRev writes the executable
to the run-local command configuration. Clawpatch passes an explicit executable
to Claude and puts the selected Codex directory first on the reviewer child's
PATH. The daemon keeps its own PATH. A missing executable or a launch that needs
leading arguments, such as a JavaScript entry point or a Windows shell shim,
produces `agent_cli_missing` before the review starts. The failure cause
identifies when the executable requires launch arguments.

In unreleased 0.3 source, engine Runs receive the materializer's selected runner
Connected Account purposes alongside the runner Agent owner's translated launch
material. Machine login is used only without a selected runner account. An
engine that cannot consume a selected purpose returns a typed
`*_runner_account_unsupported` refusal instead of falling back to the Machine's
credentials. Engine runner declarations own supported-purpose restrictions;
the shared picker consumes those restrictions.

In 0.3 development source, an explicit Connected Services binding for a service
the selected backend does not declare is refused before credential materialization.
The `connected_service_binding_unsupported` error identifies the service and
backend. Remove the binding or choose a compatible backend before starting again.

In 0.3 development source, Connected Service pool selection for a Run uses the
existing qualified Account-scoped coordinator and shared group lease. The Run
materializes the committed generation into its own activation independently of
the parent Session's native generation application. The parent Session retains
its own turn and application owner. Requester currentness, purpose authority and
Run generation admission continue through their existing checks.

In 0.3 development source, [`ExecutionRunHostBridge`](../apps/cli/src/agent/runtime/bridges/executionRun/ExecutionRunHostBridge.ts)
supplies attachment context to [`startExecutionRun`](../apps/cli/src/agent/runtime/bridges/executionRun/startExecutionRun.ts).
Its [child-selection owner](../apps/cli/src/agent/runtime/bridges/executionRun/runtime/openInputs.ts)
completes omitted model and credential-route choices before materialization.
Explicit native, Provider, role and Workflow choices keep precedence. Detached
work retains its independent Account-default contract.

Session-owned child Runs inherit the original host-private
`AccountSettingsSnapshotResolver`, including its `readAgentExecutionContext`
reader and Account lifetime, through the existing Run controls. SCM and delegate
starts do not reconstruct an execution source from authored Run input or ambient
Account settings. This is a general Account reader: disabling managed MCP does
not disable configured Provider preparation or selected-secret overlays. Only an
explicit MCP-catalog demand acquires MCP source/catalog material; general reads
and secret demands retain the same original Account operation and currentness.
Restricted Session authority still exposes no Account settings.
The Machine reader's `forInvocation` binds the admitted private
requester Account context and its existing Saved Secret operation; a separate
physical-host qualification supplies actual Home/installation custody and the
host's isolation policy. Neither path upgrades an Agent to person authority or
persists execution custody in Account preferences. Cold retained-Run Home/actor
recovery and full composed/live coverage remain unverified.

Detached Project launch separately requires admitted requester custody: a
requester Session bootstrap or signed caller input authorization. A token-only
installed-CLI start supplies neither and refuses with
`project_requester_credentials_unavailable` before creating a Run. Account
defaults select the Agent configuration; they do not supply that launch authority.
Original authenticated CLI Run starts and cold Ensure/Send operations use the
existing Home Action admission even for an own local Machine. They reach the
same captured requester preparation port as app calls; raw token-only RPC stays
unprivileged.

Cold Project preparation carries admitted requester context through the existing
Run backend parameters. In 0.3 development source, nested preparation readers use
that admitted custody without a requester-checkpoint cache or repeated Machine
admission. Local custody retirement and observed Account encryption changes still
refuse reads. Independent requests, credential acquisition and recovery retain
their own authority boundaries; an admitted start is not re-admitted per phase.
The Run controller retains setup review with the shared
Action-operation review continuation; its existing Run id identifies the projected
operation. Review state is controller-lifetime state, not a second Run registry or
a persisted credential source. The Machine Action-operation runtime composes this
domain projection with its incumbent owners, and routes inspection, cancellation
and consent back to the original producer. For a Session-hosted Run, the daemon
projects the existing pending native-launch invocation under that same Run id.
Its lifecycle projection reads the Session Run controller through the existing
requester-scoped Session transport, and operation cancellation calls that
controller's Stop. Denying setup therefore settles the original Run rather than
leaving an independently running daemon projection. Terminal controller facts
cannot carry setup review, and a late Account decision cannot restart a stopped
or refused invocation.
The runner carries the Run's own cwd into snapshot-backed invocation preparation;
the accepted Account workspace rows decide Project membership for that cwd.
The parent Session's cwd cannot substitute, and missing Run cwd refuses preparation.
The Account Action `projects.prepare` with `heldOperationId` authenticates the
approving Account and resumes that retained invocation and reservation. The
runner's controller remains the Run lifecycle owner; native authorization does
not establish Run completion. Run Stop closes the invocation, aborts its review
and withdraws the projection. The Session-write RPC supplies no human setup
decision or Account identity. This development-source path requires daemon and
runner reload for loaded-runtime validation.
See [Project native toolchain preparation](cli-architecture.md#project-native-toolchain-preparation-03-development)
for the development-source launch contract and its remaining qualification limits.

The host-private Session reader combines the model-transition coordinator's
admitted applied target with the scoped daemon's existing applied Connected
Services registry. Pending intent alone neither supplies nor invalidates an
otherwise readable applied choice; an actual unresolved effect or unavailable
owner refuses inheritance. A configured next-prompt route admits its confirming
prompt but remains unavailable to this applied-selection reader until compatible
runtime evidence arrives; it does not lend pending intent to a child Run.
Pool references retain the pool, not its selected member, credential or activation. Cross-Agent Provider choices use the existing
Provider authorization and Agent adapter owners, rather than another selector.

When the accepted native open proves no applied Connected Services, the runner
starts its initial absence registration with that daemon registry in the
background. Ordinary prompt admission does not await it. Child inheritance and
subsequent auth application join the same registration before using or changing
that authority; inheritance still reads the current applied registry and refuses
unavailable facts. Required launch authorization, credential preparation, Session
custody and prompt preparation retain their existing admission owners. These
are 0.3 development-source contracts; the startup phase records in the runner
and daemon support the next loaded-runtime latency probe.

Resolved safe choices stay in the existing retained Run launch record. Resume
does not consult a changed parent or Account default. The backend reuses the
admitted model-selection policy independently of the Run launch scope. The additive
`resolvedSelection` summary is a projection of that record, not another persisted
route or an authorization input. Start, activity, finish and host-loss markers
retain this same projection, and Run rows consume it with the Run's exact Home.
Older markers without a summary can use the matching transcript's summary;
absence is not permission to infer a route from current defaults.
Voice chat and commit resolve their choices
separately; unsupported Team custody refuses before a Voice Run is published.
These source contracts do not certify the composed loaded-runtime journey.

Managed Provider preparation for a Run consumes its actual admitted controller
occurrence and cancellation lifetime. The host-private source adapter supplies
the issued Account snapshot and qualified-purpose resolver to the incumbent
Provider catalog/source owners; it does not borrow another active Session's
Account or create a second scheduler. Direct Provider materialization revalidates
that source before commit/backend creation. Attached source operations use the
existing private runner-to-daemon transport and authenticated Session Run RPC;
the actual Run record must attest the accepted Provider connection/model and
Agent target as well as the current occurrence. A cleanup handle never supplies
that authority. After daemon replacement, a fresh read carries the original
proof and re-admits that same target; it does not replay an existing stream.
The composed loaded-runtime journey remains part of unreleased Providers
integration validation.

The Run Provider-preparation owner requires the pinned daemon service for an
Account Provider choice in a Session runner. A missing service refuses with
`execution_run_contribution_snapshot_unavailable` before reading Account state
or attempting a runner-local registry; it is not a request for new experimental
consent. Daemon-owned detached Runs prepare against their applied local registry,
while native selections and Team credentials retain their respective owners.
Native selections with connected Account bindings also prepare through that pinned
daemon service, including `modelId` inputs without a Provider selection. The
host-private request preserves that absence, and the native response can omit a
Provider binding; the existing connected-service materialization owner still
resolves the selected credentials against the daemon's applied runtime.
These placement paths share the existing Provider authorization and materialization
policy; the local adapter is not a fallback for a Session runner's missing service.
Each runtime authorizes its exact inherited or explicit Provider choice once at
launch. There is no separate inherited-choice or reasoning-effort preflight.
Unsupported choices settle the existing Run as failed before endpoint or Agent
creation. The older host-private `execution_run.provider.admit_v1` request remains
an acknowledgement for surviving Session runners; it performs no authorization
or catalog hydration. Their later launch still uses the one preparation owner.

Voice Runs use the same controller-occurrence registry during native MCP
provisioning. The Voice manager supplies custody only after an actual nested
runtime exists and while its lifetime is live; accepted startup alone supplies
no proof. Its ready-state authority remains unpublished until startup settles.
Chat and isolated-commit runtimes share their controller occurrence, while a
resumed controller receives a new identity. Stop, replacement and settlement
retire the proof. OAuth request-auth issuance still requires the exact current
Run occurrence and parent Session through the existing broker check.

### Background task runner selection (0.3 development)

Memory hints, deploy suggestions, the commit message, the diff summary and the replay summary each
store one runner choice: **Auto**, or an explicit runner
(`LlmTaskRunnerChoiceV1` in
[`llmTaskRunnerConfigV1.ts`](../packages/protocol/src/llm/tasks/llmTaskRunnerConfigV1.ts)).
An explicit runner names the Agent and model (`ProviderBoundModelRef`, native or
through a Provider connection), the connected-service route, config options such
as effort, and the permission level.

One owner decides what runs:
[`resolveLlmTaskRunnerV1`](../packages/protocol/src/llm/tasks/llmTaskRunnerSelection.ts).
Tasks only declare their needs in `LLM_TASK_DECLARATIONS_V1`: structured output,
allowed permission levels (the first is the default), whether the prompt carries
Session text, and the cost tiers Auto may use.

- An explicit choice keeps the selected Agent and model when accepted. The
  resolver limits its permission to the task's allowed levels. The commit
  message and deploy suggestions always use `no_tools`.
- Auto reads what is ready on the executing machine: enabled Agents that are
  signed in or connected through a service, with their offered models. Task
  runs and the pickers' "Auto — currently" read use the same reader
  ([`llmTaskRunner.ts`](../apps/cli/src/agent/executionRuns/tasks/llmTaskRunner.ts)).
- Auto follows the task's declared cost policy among enabled Agents that are ready:
  deploy suggestions prefer `standard`, then `premium`, then `low`; other tasks take the
  lowest tagged cost tier across all candidates (the diff summary needs `low`),
  skipping models the task can't use. The Session's own Agent wins a tie, then
  catalog order; there is no provider list. An untagged model is never assumed
  cheap: only when no candidate is tagged does Auto take one Agent (the
  Session's, else the first in catalog order) and its catalog `default`, else its
  first model. Auto asks for the picked model's lowest declared effort (the first
  value of its own `reasoning_effort` select) unless the person set an effort for
  that task. Memory hints read the Session's Agent from the same Session fetch
  that opens its transcript. All candidates are the person's own enabled
  accounts.
- Cost tiers are provider facts on the model descriptor (`costTier`). A
  provider's low tier is its cheap, fast tier. Codex tags its live model list by
  model family in its own plugin.
- Nothing fits: a typed `LLM_TASK_RUNNER_UNAVAILABLE` failure with
  `no_ready_agent` or `no_matching_model` and the unavailable Agents. It goes to
  the task's existing failure path; nothing else is tried.

Pickers show what Auto would pick through `agents.models.list` with purpose
`llm_task_runner`, which runs the same owner on the executing machine.
For a `no_tools` task, Auto and the picker require the Agent's positive
`capabilities.tools.noTools` declaration on that Machine. Explicit no-tools
resolution uses the same Machine candidate reader and returns `no_matching_model`
when the chosen Agent is a known candidate without that support. Explicit
choices whose effective permission allows tools skip the candidate read. Native
launch still enforces the chosen policy. Replay reports an unsupported summary runner
through the existing failure result so the person can choose a compatible
runner or replay recent messages. Pi declares no-tools support as false and
refuses an exclusive empty tool allowlist before native launch.
A Run for a session title, dictation cleanup or memory hint has no Action
operation of its own unless its Project needs preparing, so its failure stays
with the task and never asks for attention. Any other Run started outside a
Session is an operation of the person who started it, so its failure reaches
their Inbox. A Run inside a Session is shown by that Session, whose Agent is
told how it ended.

The commit message stores its choice in the Account setting
`scmCommitMessageGeneratorRunnerV1` (null is Auto). The 0.2 Agent id
`scmCommitMessageGeneratorBackendId` is imported by the Account Settings owner.
An empty value or the old `claude` default stays Auto. A valid non-default Agent
becomes an explicit runner on its default model. The next Settings write
persists the runner choice and retires the old key. The UI generator
([`commitMessageGenerator.ts`](../apps/ui/sources/scm/operations/commitMessageGenerator.ts))
uses the shared UI lifecycle owner
[`runLlmTaskInWorkspace.ts`](../apps/ui/sources/execution/llmTasks/runLlmTaskInWorkspace.ts).
It resolves the no-tools runner on the executing Machine (the workspace's, or the Session's),
then starts the existing `execution.run.start` with that runner.

Deploy suggestions store the same runner choice in `deploySuggestionRunnerV1`
(null is Auto), through the Deployments Settings picker. The suggestion controller
reads one catalog snapshot and runs the existing `task` intent in a Machine
workspace without creating a Session. Its typed result passes through
`validateDeploySuggestionV1`, which checks catalog identities and delegates target
fit to `resolvePublishTargetRecommendation`. Starter and scratch choices create
through `projects.starters.create` on the selected publishing forge and open its
ordinary Session handoff. Scratch creates an empty repository and an unborn
local checkout; the agent builds and commits in that Session. Catalog apps continue to
target selection without opening a Session. The shared task lifecycle reports the
accepted run before waiting, so Stop reaches that run through `execution.run.stop`.

A retained native Send reports a refusal when the provider rejected the input
before accepting it. When delivery may have occurred and the response is lost,
the Run keeps the existing input in custody until its observer can settle it.
Workflow History carries the available sanitized cause and the originating
Action request identity. An uncertain Send is never replayed automatically.

Some Agents end their turn at the first refused tool and report it as complete.
The Run permission scope keeps the tool it refused last; a tool allowed later in
the turn clears it. When the turn completes on that refusal without any assistant
text, `refusedToolTurnEnd.ts` fails it with `execution_run_tool_refused`, and the
Run error's `refusedTool` carries the tool's name and whether the Run is
read-only. A one-time Run fails; a kept Run fails that turn and takes the next
message. An empty answer without a refusal stays a success. The Session socket
carries only the code, never the tool's name. The conversation of a kept Run gets
one row that names the refused tool; its `runtimeRefusedToolV1` lets the App word
it in the reader's language, and the Run's page then leaves out its own line.

## Execution Run recovery and observation

The Run persistence owner publishes a local terminal transcript mapping in
`transcript-map-v1` under the profile's release-ring Run directory. The protected
JSON contains `parentSessionId`, `runId`, `backend`, `vendorSessionId`,
`completedAt` (epoch milliseconds), and `retained`. It outlives the short-lived
Run state and markers. The writer uses the native Run's own vendor identity and
omits rows for borrowed or unproven conversations. Resumable Runs and promotable
Side Questions are protected. Cleanup requires positive ownership, a terminal
non-retained Run past the retention window, and the independent main Session
exclusion.


Execution Run capability preflight in 0.3 development treats
`RPC_METHOD_NOT_AVAILABLE` as target unavailability, whether returned or thrown.
It does not establish that the target lacks the Run protocol. The shared
`readExecutionRunProtocolV2Support` owner reserves protocol-unsupported results
for a positive missing-method response or an incompatible capability descriptor.
Session RPC handlers are republished on the existing socket-connect path; no
additional retry or polling is introduced by this classification.

Session-owned Run RPC handlers live in the invoking SessionClient process; the
daemon separately owns Machine-scoped Runs. Connection retirement clears RPC
registration state synchronously, before compatibility invalidation can yield.
Both disconnect and authentication failure use that same retirement path, so
an older cleanup cannot clear registrations acknowledged by a newer connection.

Run services classify an unavailable or unregistered target as
`execution_run_target_unavailable`. Only affirmative method absence
(`RPC_METHOD_NOT_FOUND`, or its legacy untyped message) means
`execution_run_protocol_unsupported`. Start failures retain their existing
input-delivery certainty; an unavailable response does not authorize automatic
replay or imply that a Run was never created. Controls do not infer Run absence
from local history when their host is unavailable. Transport loss alone does
not prove that a host died or authorize settling its active Runs.

Finite Run startup can recover an explicit Connected Account model rejection
before accepting the initial input. The Agent supplies sanitized rejection
evidence; the native host withholds terminal projection only while opening a
fresh Run with no observed progress or output. The existing lazy Run owner asks
the scoped daemon materialization bridge to validate that exact activation and
member, then disposes/releases it, rematerializes the next eligible pool member,
and replays the same unaccepted input. The pool coordinator owns the model
cooldown and selection. A rejected start is exempt from turn/hour switch limits;
accepted turns, partial output, unknown custody and native resume failures do
not authorize replay. Pool exhaustion names the requested model in a typed
error. The canonical detached Run host supplies descriptor-bounded native-home
reads and Run-scoped authentication refresh. Session and Run adapters share the
host refresh core and daemon refresh authority; the Run control channel retains
the exact runner and materialization activation, without inventing a Session id.
Session-owned Runs keep their genuine parent Session projections while binding
authentication refresh to the Run's own materialized account.
Refresh distribution notifies only current genuine Session targets; a Run's
shared runner PID or retained parent Session id does not authorize a Session update.
Refresh and acknowledgment continuation require exact member/generation and
persisted revision proof. Only the same live occurrence can accept its own
settled credential-revision transition; process replacement or reselection
invalidates that authority.
This is an unreleased source corridor, not a claim of loaded-daemon validation
or released availability. The corridor does not restart the parent Session.

In current 0.3 development source, a failed exact Run input turn retains the
existing `ExecutionRunErrorSchema` as optional `inputTurns.last.error`, including
its sanitized `runtimeIssueV1`. Native errors retain the classifier's
retryability, reported reset time and vendor request identity when supplied.
If a long-lived turn returns output that fails its result contract, the exact
input carries `invalid_output` and the decoder's reason. The Workflow reads
the matching turn's error first and falls back to the Run error for older
turn records. The exact-input error does not include the agent's raw output.
An idle retained Run can remain `running` while its last input failed; Run details
present that turn's issue and recovery through `presentSessionRuntimeIssue`.
The server-readable Session socket carries only the input-turn witness, excluding
both its result and error. These additive development fields require matching
0.3 producers and consumers; older turn records may omit them.

In current 0.3 development source, accepted-turn failures in finite, retained
and detached Runs enter the existing Connected Account recovery pipeline before
terminal Run projection. Session and Run scope share classification, policy,
result disposition, temporary-throttle waiting and continuation admission;
scope adapters supply the exact target, account materialization and cancellation.
Provider-native failure facts without a member identity are qualified against
the current registered binding, never an invented account selection. A Run
disposes its failed native runtime before rematerializing, resumes the same native
conversation/checkpoint and sends only the configured continuation with a fresh
input identity. Partial output is retained; the accepted input is not replayed.
Stopping a Run's wait does not cancel or fence its parent Session. Refused
recovery or native resume failure follows the ordinary terminal failure path.
Pre-admission rejection and unknown input custody remain authoritative and do
not authorize automatic continuation, even when their diagnostics retain
provider health evidence. Successful native completion records the same
scope's outcome before completion waiters settle, clearing its capacity streak.
Account replacement preserves the Run's existing lifetime switch budget.
This is source behavior; the loaded-daemon journey still needs validation.

Native authentication is carried by `context.session.services.auth` for a
Session runtime and the existing `context.executionRun.services.auth` for a
detached Run. Both use the same daemon refresh owner, bound to their actual
scope and lifetime. A Session-owned Run refreshes its own materialization;
this capability neither requires nor grants general `services.sessions`
access. Action consumers with declared Session access retain their genuine
Session-handle auth API.

The execution host bridge retains private Run control state through the existing
device-local execution registry, sealed separately from disposable visibility
markers. Admission and checkpoints retain re-resolvable launch selections,
exact input observations and native resume identity; they do not retain active
turn authority or materialized credentials. Scoped reads and resume admission
recover this state at the bridge owner. A live foreign host's record does not
authorize another bridge to recreate its controller.

In 0.3 development, terminal detached history is removable through the existing
[`session.delete` Action](actions.md). The bridge owns Account scope and terminal
admission; the registry's existing per-Run writer joins pending checkpoints and
removes the retained state and visibility marker, including predecessor filenames.
Deletion leaves the native conversation at the Agent untouched.

Current development readers also recover the registry's former identity-encoded
sealed basenames. After checking the payload identity, the existing per-Run
writer publishes the current basename without replacing an existing current
copy, verifies that copy, then retires the former name. The same ingress handles
pending WorkerUpdates, so acceptance checkpoints and terminal delivery keep one
owner. Acceptance retires both validated names under that same per-Run writer;
an overlapping older scan cannot republish accepted delivery. Unreadable entries
remain retained and make observation incomplete; the
registry reports each unavailable entry once and reopens it when its observed
file, device key or protection state changes. This is retained development-data
recovery, not a second writer or a released format guarantee.

Existing process supervision records proven host death or PID reuse as
`execution_run_host_lost`, not transport disconnection or inconclusive process
recognition. The interrupted input
fails, the native handle determines recoverability, and the retained failure
points to the partial transcript. A long-lived Run that had finished its last
turn with a result and only waited lost nothing: whether its host ended cleanly,
handed over at an update or died, it is `succeeded`, keeps that result, and the
next ordinary message opens it again if its Agent can be reopened. A one-task Run stores its finished answer in
its retained record before it asks Home whether another message waits, so the
Run ends with that answer when Stop, the end of the host or host death comes
while Home does not answer. A review is the exception: it is finished only once
its comments are written, which needs Home. The same fact feeds reads, waits and the
existing acceptance-ACKed WorkerUpdate path. After an attached Session reopens
inactive, its signed Get and one-shot terminal Wait can read the retained Run
from the exact Machine for the admitted requester. An unreachable Machine gives
no evidence that the Run ended. Neither an unpaired transcript
call nor a historical `running` result proves current liveness. Resumable control
state survives marker collection; ephemeral terminal state follows the existing
terminal visibility lifetime once pending parent delivery is settled.
The daemon also checks for expired ephemeral records through its existing retirement queue at intervals of the visibility lifetime, even when a Session host keeps running. The sweep preserves pending delivery, cleanup receipts and records with incomplete custody. Startup and runner exit still reconcile process loss.

In 0.3 development source, a successful detached Run Stop confirms exit of the
Agent processes owned by that Run. On Windows, process supervision terminates
and verifies the auxiliary holder's Job. If process exit cannot be confirmed,
Stop returns `execution_run_stop_unavailable`. The caller can retry cleanup
while the owning host still retains the Run controller. A detached Voice Run
shares that custody across its chat, commit and replacement Agents.

Native child termination also reaches the Run terminal owner through the existing
`runtime-ended` event, including between turns of a retained conversation. The
owner joins prior output publication, fails only the current controller occurrence
and retires its input attachment. A completed input stays completed; an interrupted
input fails without replay. The existing retention policy and native resume handle
determine recovery, and ordinary input to a failed or stopped Run receives the existing
typed refusal until explicit recovery. Pending reconciliation uses the lifecycle owner's
input admission and cannot turn that input into permission to resume or materialize
Connected Services. The explicit `scm.diffSummary.refine` and `scm.diffSummary.discuss`
Actions instead await the existing Ensure/resume Action before enqueueing input to a
recoverable Session-owned generator. Lazy runtime creation retains this event observation
before native opening. Session-owned and detached conversations share this owner;
the daemon's host-PID reconciliation remains a separate host-loss observation.
These are development-source contracts requiring a fresh loaded-runtime replay.

Session-owned Refine spends its root grant on one bounded `session.message.send`
child, not on a general send permission. After protected saved-result scope
admission, the SCM host signs that result's Session on the original authorization
carrier. Protocol's `scmRefineInputPurpose` owns the declaration consumed by both
CLI child credential admission and Home's native verifier: the saved Session,
bound Machine, Run recipient, `send_now`, and `localId === binding.requestId`.
Home also verifies the saved-scope signature independently of the packet signature
and requires the V2 Run Pending carrier. Identical retries use Pending's existing
Session/localId deduplication; another input identity or a direct send cannot spend
the Refine grant. Requester provenance and currentness remain required. The generic
Machine socket has no SCM policy branch. Loaded terminal/composer verification is
separate from these development-source guarantees.

An explicit recovery launch failure settles through the bridge's incumbent
`finishRun` owner. It preserves the typed Provider reason and any runtime issue,
publishes a new failed Run observation and retains a second parent WorkerUpdate;
it does not silently restore the previous failure. A superseded attempt cannot
settle its replacement. Missing native conversation state keeps its existing
permanent refusal and unavailable-checkpoint handling.

During explicit resume of a detached Run, the sealed terminal checkpoint remains
terminal until native loading succeeds. Connected Services materialization carries
the new controller's existing occurrence id and borrows the canonical resume owner's
in-flight preparation through the installed Machine runtime. That proof admits only
the exact active resume under the retained Run's matching host process generation
and Account lineage. A terminal record alone cannot materialize credentials; Stop,
replacement and runtime retirement invalidate the captured authority. Successful
native loading closes new preparation captures while the issued binding follows
that same controller lifetime. Runtime recreation also retains the Run's call and
sidechain ids, so the new detached context receives its native-home and runtime-auth
services through the same composition as first start. Startup redaction retains
only the startup code's closed reason; explicit Ensure and Ensure-or-start carry
that diagnostic in the existing Action failure `details`, without native exception
payloads or credential material. This is development source pending loaded-daemon QA.

Development WorkerUpdates classify Session, Execution Run and Workflow outcomes
through Protocol's `classifyWorkerUpdateEventV1`, using the shared Follow event
vocabulary. A failed or stopped source cannot become a successful completion
because its retained scheduling field says `finished`. Workflow attention is
eligible for intake while current and is withdrawn by the existing revision and
attention recheck after resolution. Authored Workflow input retains priority.

In 0.3 development, the Run registry exposes a terminal Follow occurrence after
any selected direct parent report is published. If direct delivery already
settled, the parent withdraws its matching Follow input. Home retires that
Pending claim and advances the same Follow edge without creating a provider
turn or transcript message for the withdrawal.

In 0.3 development, the Session intake publishes an Execution Run completion card
as its own transcript event as soon as the terminal attempt's WorkerUpdate is
sealed, including while the parent turn is active. Publication uses that retained
attempt's existing local id and the ordered transcript writer. Reconnect and
retained-host recovery keep that identity; later intake does not add another card.
The card does not accept or consume the pending parent input. Its context and
wake remain deferred until the parent turn settles, including when a person
steers the active turn. Failed and recovered attempts each retain their own typed
outcome and card. This source contract still needs the loaded Providers QA replay.

The development Execution Run and Workflow-origin inboxes ask the shared
`resolveWorkerUpdateFollowDeliveryV1` policy adapter whether an update may wake.
New Workflow Runs capture `follow.preferences`'s `runReportPolicy` in the accepted
snapshot's `resultDelivery` when origin reporting is requested. Direct and trigger
creation read that choice once; reports and resumed Runs use the frozen policy.
The origin input port applies its event selection during ordinary preparation and
its interrupt choice when taking a wake. Custom-off events supply neither input;
Quiet events remain available for the next natural turn. Historical snapshots
without a captured policy retain Important: successful results are quiet, while
failed/stopped results and current attention may wake. Delivery retains its existing
acceptance ACK; selecting a wake never consumes a different pending result.
This source implementation is not loaded-runtime certification.

The terminal error carrier reuses `SessionRuntimeIssueV1`: Run errors retain it
in `error.runtimeIssueV1`, Workflow leaf failures in `progress.reason.runtimeIssueV1`,
and receiver updates in `WorkerUpdateV1.runtimeIssueV1`. Retention, recovery and
prompt/card projections preserve source-reported usage-limit recovery details;
an absent reset time stays absent. Source Session hydration binds the issue to
the observed failed turn. This adds no error classifier or process-loss detector;
loaded-runtime validation remains a separate gate.

A Run launched by its owning Session wakes that Session once per terminal
occurrence through the retained WorkerUpdate turn intake. The notice carries
the Run identity, terminal status, the answer (for a delegated Run its summary
and every deliverable, cut at the completion result bound and then marked as
truncated), the exact Action call that reads the whole result, available resume
handle, and typed failure code with its safe message. Vendor diagnostics stay on the
original Run. Follow preferences still control reports for other launch
origins. Use matching 0.3 readers for this optional outcome. Current readers
also accept earlier stored WorkerUpdates without it.

In current development source, a failed Session input or detached Run input with
a typed usage-limit issue projects the Workflow leaf as `needs_attention` and
interrupts the Run. The existing Run detail and Needs you projections retain the
provider's reset time and recovery details; they do not schedule an automatic
retry. The person continues from that step, in the same conversation or with a
fresh Agent: after the reset the provider named, or at once when it named none.
Reattach is offered only when the step's own answer is no longer the usage limit.
Failed original-reply custody retains the exact Session turn's typed issue in
that same projection. The Agent producer owns quota classification and reset
parsing; Workflow observers do not reinterpret older bare diagnostic previews.

In current development source, the existing connected-service home reclamation
scheduler also sweeps execution-run isolation homes. It reads live Run markers
and retained Run records through the execution registry, and uses the canonical
Run lifecycle projection to retain homes with a native resume handle. Unknown
custody prevents reclamation. The same sweep preserves non-symlink local
transcripts and manifest-declared resume state. Materialization persists the
Agent descriptor's native-state inventory separately from managed shared entries;
predecessor homes without that inventory retain their known native-state paths.
Unreadable or malformed inventory refuses reclamation, and shared native-home links alone
do not retain an orphan. Server Session references include active, inactive
and archived Sessions, and incomplete metadata or pagination refuses reclamation.
Materialization exit defers Session `csm_` homes to that server-aware sweep.
Exit, adopted-root and direct isolation cleanup preserve local resume state;
private declared native state survives credential rematerialization without
following shared-state links. Import, promotion and cleanup refuse redirected
child homes, including an aliased attempts directory, rather than following them
within or outside the configured base. Runtime and credential leases still retire at exit. The
existing orphan age and cleanup tick govern later reclamation, without another
timer or registry. These source contracts are not loaded-daemon certification.

Reopened retained Run records, control state, public markers and pending WorkerUpdates use the protocol's canonical stored-read projection: additive fields are dropped recursively, while malformed known facts still refuse. Custody comparison and acceptance ACK use that same projection. Device-local sealing, Run identity checks and new writes remain strict; stored-read tolerance does not authorize a new input or a different Run.

In current 0.3 development source, the execution registry names retained state,
WorkerUpdates and visibility markers with fixed-length identity digests. Exact
identities remain in their payloads, leaving native filename space for atomic
publication. WorkerUpdate conflict and acceptance checks still use sealed payload
identity; unreadable delivery custody prevents garbage collection. The Session
RPC registration owns one child-Run disposal promise, including idle retained
Runs. Physical runner retirement starts that disposal alongside foreground native
cleanup, before a suspended native disposal or Session close can strand children
from the departing generation. Session close joins the same promise before
releasing its Account snapshot and handler resources. Mode handoff and runtime
recovery keep the Session's independent child work; a planned replacement does
not adopt the retired generation's native children.
Before an admitted planned signal, the daemon's existing remainder owner captures
the exact runner process tree, including children tagged to logical Run owners.
Exit cleanup consumes those native PID/start witnesses before respawn. A live
replacement does not erase the departing generation's capture or become one of
its targets. Definitive Stop consumes this same remainder owner and reports its
physical cleanup outcome. Native cleanup therefore remains possible after the
old runner's graceful-disposal window ends; it does not depend on plugin disposal
or terminal publication finishing in that window.
Stop preserves each retiring generation's captured tree and checks every distinct
capture's result, reusing an already completed cleanup rather than repeating it.
These corrections require a fresh runner for loaded-runtime replay.

Current development source projects current execution-run work from the existing public `status`, `runClass` and optional `turnInFlight` through Protocol's `isExecutionRunActive`. A running long-lived handle with an observed `turnInFlight: false` remains available for follow-up without contributing background work. Bounded runs remain active through outcome settlement, while provisioning and older producers without a turn observation remain conservatively active. The bridge publishes work changes through its existing public-state source; the Session observer and roster consume the same classification. Voice work follows its existing setup, turn and lifecycle promises together with the current runtime turn witness. Reachability, retained lifetime and current work remain separate facts.

The mounted Session running-Run roster applies usable state from an admitted
`execution-run-updated` publication after its baseline List has settled.
Incomplete hints, reconnects and frames received during a List read trigger
catch-up. Finite recipients continue to observe their admitted content pages.
Run Details and lean reviewer/header reads apply the same validated public state
without another Get after loading. Terminal, incomplete and unknown-Run hints
still read the Run endpoint. Review surfaces consuming findings keep their
authorized result reads: a retained reviewer can publish findings while its Run
remains running.

For an attached Run, the Session host builds its executable engine adapter
registry. The daemon snapshot service serves profile declarations from the
current plugin registry and reuses their validated projection while source
custody matches. It checks custody on every acquisition, including withdrawal
inside a serving registry. Each Run still holds and releases its own registry
lease and provider preparation. Each retained Agent source checks the acquiring
daemon endpoint through its own authority read. The snapshot is released if
that authority changed before the registry is ready.

A retained provider-session handle proves which native session to resume, not that its state still exists. A definitive native resume rejection is classified by the Agent plugin; Codex's `thread/resume` application rejection for missing rollout state carries `AGENT_RESUME_PROVIDER_STATE_MISSING` through startup sanitization. The host resume owner records `execution_run_provider_state_missing`, and the lifecycle owner projects that retained Run as unavailable. Transient or unclassified failures remain indeterminate. Recovery never substitutes a fresh native thread for the requested identity. Codex binds a thread to its model source: when a Session changed its source, the Codex plugin forks the thread, which keeps the whole conversation. Its `provider-session-id` event names the resumed id in `replacesProviderSessionId`; without that field the host refuses a different id on resume.

Execution Run Ensure requesting resume without coupled input refuses `recoverable_with_input` with `execution_run_input_required`. In 0.3 development, `execution.run.send` recovers a Run in `recoverable_with_input` with its exact `runId`, `resume=true`, a fresh `localInputId` and a message. Pass the owning Session ID for an attached Run or `sessionId=null` for a detached Run. The Session composer recovers a failed bounded Run through `session.message.send` with its exact Run recipient, a fresh `localId`, a message and `requestedAction: { v: 2, kind: 'recover_execution_run' }`. Missing native state and reused input identities retain the sender's typed refusals.

In 0.3 development, the asking person can use the Run's `side_question.promote` action to publish its `SubAgentRun` marker in the Session. The promoted side chat accepts `execution.run.send` with the exact Session id, Run id, a fresh local input id and `resume: true`. A settled turn resumes the original provider conversation. An active turn uses the Run's existing input delivery.

For composer recovery, the exact Pending row retains the explicit recovery intent. Admission requires the target Machine's input-admission epoch 3; older daemons receive `session_input_target_update_required` before a row is created. The bridge's Pending reconciliation binds only the explicit failed-bounded recovery input to the existing claim/settlement consumer, and delegates native resume and dispatch to `ExecutionRunHostBridge.send`. Native acceptance must commit the exact user anchor before recovered output can publish. Recovery never rearms an old blocked input. The existing requester-bound exact-input waiter settles only after the recovered input's completed turn is observed. Loaded runtime replay remains distinct from this development-source contract.

CLI `execution.run.wait` observations reattach to the original Run through the existing connection supervisor after transport loss. Reattachment invokes the same daemon event-backed wait, without launching work, replaying input or polling `execution.run.get`. A disconnected occurrence cannot settle the observation with a late acknowledgement. Caller cancellation retires only that waiter. The service's original finite observation deadline spans connection, reconnect and snapshot output backpressure. Requests resubmit the remaining budget with the wire's existing one-second quantum, while the caller signal enforces the precise deadline. Expiration ends observation and returns `ok:false, code:'observation_timeout'` when no completed owner reply is available; it supplies no invented Run status and does not reconnect after expiration. Unbounded observations remain unbounded.

Bounded recovery keeps its one exact explicit Pending consumer while the native
checkpoint resumes. The bridge's retained-input attachment cannot supersede
that current binding. Reviewer narration may still establish its ordinary
retained conversation when no explicit recovery consumer owns the target.
Existing native acceptance, not command admission, releases the recovered
reply's user-anchor barrier.

Input admission is not turn completion. The execution bridge's send acknowledgement
settles when the input is admitted, including bounded recovery; later output and
outcome settlement remain with the same retained Run. The existing
`execution.run.get({ waitForInputId })` request observes an exact current/last input
turn when its caller has that identity. It does not create input or await every
future turn of a long-lived Run. Run-terminal observation uses `execution.run.wait`
and the completion barrier below, rather than interpreting send success as output.

Terminal and combined terminal matches, including an initially terminal public snapshot, cross the host's completion barrier and then re-read the settled result. The terminal Run result has local transcript custody before it becomes visible. Retained completion and controller settlement can still be in progress. The same observation deadline and cancellation cover the first snapshot, change reads, completion barrier and settled snapshot. Expiration uses the most recent completed snapshot without starting another read, and a terminal snapshot observed before expiry does not certify completion. Passive state snapshots remain immediate projections, and an attention-only observation does not treat terminal state as an attention match.

In 0.3 development, Home reissues `execution.run.wait` after its target socket
disconnects, waiting on the existing method-registration push. The replacement
observation reads the host's retained state, including completion during the
gap. The original caller deadline includes discovery and offline time; a target
that remains offline settles with the existing timeout result. An unbounded
caller parks without a reconnect timer, and caller cancellation releases the
wait. Effectful RPCs retain their disconnect/unknown result and are never replayed.

The same observer accepts terminal, permission-attention, or combined conditions.
Attention is a projection of outstanding requests for the live controller
occurrence in the existing permission store, not a second permission ledger.
Passive observation returns an initial snapshot and then parks on the bridge's
existing state-change source with the last snapshot. Reconnect recovers current
state rather than missed event history, and snapshot delivery backpressure
survives reconnect. A deadline ends observation only; an unmatched attention
condition preserves the actual terminal snapshot in its timeout result. The
daemon re-arms long deadlines in Node-supported timer chunks without capping
the requested duration. Generic `wait`/`watch` consumers must explicitly adopt
these owner APIs; this source seam does not itself certify their integration.

## Retained SCM output publication

In 0.3 development source, a proven input refusal before any provider effect
settles an idle retained Run through the execution bridge's existing terminal
owner. The profile's terminal hook publishes failed saved outputs while retaining
usable earlier content. Pending keeps the refused input blocked; recovery admits
a separate input rather than replaying that refused row. A refused intervention cannot end
another active turn, and uncertain provider effects retain their existing custody.
Host pre-effect checks do not replace an incumbent turn's accepted input anchor.
Native dispatch installs its custody fence before effects are possible; only a
positive durable refusal can retain the active incumbent anchor. An unknown
native outcome continues to hold publication until its exact input is classified.
Loaded daemon/runner replay remains a separate validation boundary.

SCM explanation Runs use the existing `resumable` retention policy and
`long_lived` class within Session-owned or detached retained interaction. The host's
per-turn completion seam invokes `ScmDiffSummaryProfile`, validates structured
output against captured occurrences and publishes through the revisioned machine
result owner. A settled output does not imply that the native Run terminated;
ordinary chat does not write the result. Review narration consumes the same
publisher after findings settle. Detached narration retains null Session
association and uses the same Run sender, captured repository and protected
requester scope; Session narration keeps its Session Pending admission.
Run Actions recover their admitted Run by ID. The host also recovers related
retained Runs for review narration and follow-up preparation. Structured Get
and Wait recover follow-ups when the requested Run has original review findings.
Input admission, cancellation, recovery and
generator replacement stay at their existing host owners. See
[SCM comparisons and walkthroughs](scm-diff-summary.md) for output, revision,
discussion and currently unverified integration contracts.

## Machine native effect admission

In 0.3 development, `machineSetupNativeEffects.ts` resolves setup's native scope
before effects or credential delivery. The existing engine reader observes the
selected execution profile once and unions its identity with retained engine
observations. Retaining engine A does not skip reading selected engine B.
When the selected Docker identity cannot be read,
including missing executables, permission failures and unreachable engines, it
reserves `allNative` in `machineNativeEffectAdmission.ts`. This serializes setup
against all native work on the Machine, including effects with empty keys.
A broad effect waits for running effects; later native work waits until it
settles. Waiting honors cancellation. Unknown native settlement still requires
the incumbent producer's proof. Docker installers and repairs can therefore run
before Docker is readable and report their own execution failures. Known engine
coordinates retain the existing conflict behavior.

Agent isolation policy changes acquire the same Machine Setup slot before
publishing the desired policy. A conflicting narrow scope returns
`effect_in_progress` before the daemon publishes policy or applies native steps.

Setup releases native admission when the interpreter and its owned native work
have stopped, including failed and unknown effect outcomes. Partial package facts
remain on the operation; they do not retain a Machine-wide lock without a live
process. Deployment admission failures retain the incumbent Action operation ID.

Combined Setup retains its accepted Workflow Run as the recovery owner when
the wait observer fails. The parent Action requires settled Run custody before
projecting a terminal outcome. The Run host resolves reviewed App blocks from
the accepted snapshot and sends their addresses in the installation-sealed
native Setup invocation. The target publishes those addresses on native
settlement. The requester's Account continues to own reading App outcomes.
Recovery locates pre-acceptance native work by
its original Home, Account, Machine and Action request identity; cancellation
uses that operation's existing abort path. Confirmed cancellation stops the
interpreter's owned subprocess tree. An unverified stop retains native admission
and a nonterminal uncertain operation observation. Cancellation leaves already
created vendor Docker resources in place.

### Native ACP terminal diagnostics (0.3 development)

An ACP runtime definition can supply `sessionUpdates.projectTerminalEvidence`.
The host calls it on request errors before stripping native error data and on
every completed or refused prompt response, with its stop reason and `_meta`
(null when absent), so a stop reason alone can be evidence (Antigravity's quota
`refusal`). Both this hook and `projectOutputDiagnostic` receive the turn's native
session id (`turn.providerSessionId`) for an Agent whose own store records the
failure. The Agent interprets its own
native fields, and the host validates and publishes the resulting diagnostic
through the existing startup or turn outcome. Returning null keeps the default
host diagnosis. This optional in-process SDK hook adds no wire field or stored
format.

CodeBuddy distinguishes authentication, network failure and an empty model reply
using the numeric ACP code and its native category. Its quota projector uses
the native business code, quota subject and an explicit reset time when present.
These diagnostics go through the existing failure path for Sessions and
Execution Runs.

## Rules for changes

- Extend the owning host path and migrate its callers together. Do not add another Agent registry, lifecycle loop, prompt queue, permission owner, thinking flag or whole-metadata state writer.
- Use the canonical `AgentSessionRuntimeEvent` schema at ingress and its public SDK projection. Host lifecycle/session/runtime event namespaces are host-emitted; a plugin emits native evidence through the admitted Agent seam.
- The optional `startingInputId` on host `@happier/runtime/turn-start` is the accepted Queue input's exact `localId`, stamped by the host only after a real accepted native start. Plugin-supplied attribution is stripped; absence does not prove an input cause. This fact alone does not classify a turn as fixing work.
- In 0.3 development, `session.input.result.get({sessionId, localId})` reads that exact input's existing accepted-turn/start witness and canonical result. A waiting turn stays pending. Plugin callers must match their original admitted input authority and receipt; missing proof from an older server is unavailable, not completion. The read adds no queue, lifecycle or counter.
- The development Channels PR Watch consumer keeps one incumbent obligation/input pointer in its existing binding progress. An Address or Auto-fix batch charges that PR's allowance only when the exact accepted input has a host start witness, including a turn that diagnoses or asks a question. Notify and Analyse do not charge. Queued, uncertain or still-pending inputs hold later fixing delivery; completion clears the pointer, not the consumed count. Own/unknown pushes and passing checks do not clear unresolved feedback. A retained other-writer push ends its sequence once, after accounting for any outstanding input. The existing ingress retention owner preserves a referenced active input even after its first reply projects. Under approved AM-QC1, exhaustion continuation is a direct Watch Action with current binding-revision CAS and the effective finite Account allowance, not a C1 question or answer consequence. Existing retained-link polling schedules only original known-no-effect exhaustion blocks through the incumbent retry/due-work owner when current fixing policy and allowance permit; unrelated blocked causes and Stop/Off do not resume. Triage alone presents its Inbox/detail controls through the host's declarative contributed-Action path and normal viewer policy. Configured PR Fix sends delegated to a fixing Watch enter this same custody with their reviewed expected SHA and original attachments. Sequence resolution consumes only the existing Channels observation's current-head `pullRequestState.fixResolution` fact when `resolved && !incomplete` and no input is outstanding; absent, incomplete and older observations do not establish resolution. The host input-result fact alone does not establish native PR resolution.
- Auto-fix preparation reads the bound PR through the existing Session-targeted SCM Action and verifies its current native head against the accepted checkout after the ff-only pull. The frozen update remains historical evidence, including after an own push. Preparation checks the allowance without claiming the active input, then claims through the same binding CAS only after preparation succeeds; a known-no-start approval/preparation hold stays on the original ingress retry path. A failed claim retains no preparation proof, while uncertain sends reuse their existing proof and input identity. Retained old blocked preparation reservations are recovered only with the same explicit Auto-fix authority epoch and no preparation/accepted-input witness; changed policy and uncertain Address work are not inferred safe.
- `session.pending.retry` uses the mounted Session client placement. The originating device requests a retry of its exact retained outbox operation and runs the existing delivery path. An answering client without that local operation reports `client_unavailable`. A retry acknowledgement does not certify final delivery.
- Keep terminal/remote mode orchestration and cleanup at the host. An Agent declares its surfaces and native operations rather than choosing host policy.
- Keep UI activity and transcript views as projections of canonical facts. Retained UI data during refresh is not authority to admit new work.
- Retired public surfaces such as `RuntimeCoreV1`, `AcpSessionRuntimeV1`, `RuntimeControlContribution` and `RuntimeEventV1` must not regain consumers. [`agentRuntimeSurfaceContract.ts`](../packages/plugin-sdk/src/agentRuntimeSurfaceContract.ts) records the negative public contracts. Preserve a necessary released compatibility translator only at its seam, under [compatibility](compatibility.md#sdk-protocol-evolution).

## Related

[Plugin platform and SDK](plugin-platform.md), [Agent catalog](agents-catalog.md), [CLI architecture](cli-architecture.md), [Actions](actions.md), [encryption](encryption.md), [testing](testing.md).
