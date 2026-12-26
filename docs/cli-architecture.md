# CLI Architecture

This document describes the Happier CLI (`apps/cli`) and its daemon. The CLI is both an interactive tool and a background session manager that keeps machine state in sync with the server.

## System overview

```mermaid
graph TB
    subgraph "Happier CLI"
        Entry[src/index.ts]
        API[API Client]
        Daemon[Daemon Process]
        Agents[Agent Runners]
        Persist[Persistence]
    end

    subgraph "~/.happy"
        Settings[settings.json]
        AccessKey[access.key]
        DaemonState[daemon.state.json]
        Logs[logs/]
    end

    subgraph Server
        HTTP[HTTP API]
        Socket[Socket.IO]
    end

    Entry --> API
    Entry --> Daemon
    Entry --> Agents
    Entry --> Persist

    Persist --> Settings & AccessKey & DaemonState & Logs

    API --> HTTP & Socket
    Daemon --> API
    Agents --> API
```

## High-level layout
- **Entry point:** `src/index.ts` parses subcommands and routes execution.
- **API client:** `src/api` handles HTTP + Socket.IO, encryption, and RPC.
- **Daemon:** `src/daemon` runs in the background, spawns sessions, and maintains machine state.
- **Persistence/config:** `src/persistence.ts` + `src/configuration.ts` manage local state in `~/.happy`.
- **Agents:** `src/claude`, `src/codex`, `src/gemini` provide provider-specific runners.

## CLI session dispatch (development)

CLI dispatch resolves the registered command from argv after removing the tmux
wrapper option. The same session command classification controls tmux admission,
daemon autostart, and inherited terminal detection. Interactive default-agent
sessions still accept positional prompts. A bare word in a noninteractive launch
requires an explicit session or provider operation, and dispatch checks that
before starting the tmux host. The host receives the effective argv and puts its
internal startup options before the `--` terminator.

## Session message provenance and references (development)

Session-bound Happier action and MCP tools bind their sender independently of the
selected recipient. The shared action executor passes that host origin through
`createCliActionDeps` and `sendSessionMessage` into the existing Pending admission
metadata. `sessionMessages/sessionMessageProvenance.ts` in protocol owns the
`happierProvenanceV1` session-origin shape, compatible with the corresponding 0.3
shape, and its tolerant reader. Tool input cannot override the host binding.
Unbound CLI and external MCP calls do not acquire a sender from their current target.
Deferred approvals preserve this host origin on the existing approval request;
replay uses the original origin and never the approving session's identity.

`resolveProviderPromptForDispatch` renders the origin once as
`<happier_input_context>` alongside the existing session-reference block, for both
new turns and in-flight steering. For ordinary agent messages,
`<happier_session_message>` groups this context and the exact JSON-string body;
replay and restored conversation history stay outside it. Provider-native slash
commands retain their first-line syntax with the source context appended. Claude's
local clear/checkpoint/rewind commands retain their raw grammar without model-only
context or replay seeds. Terminal compaction acceptance uses the shared special
command parser, including when attribution follows the command on a new line.
Replay context reserves the framing overhead through the existing total budget.
The short guidance allows agent requests within the user's authorized scope and
existing permissions, without treating an agent message as user approval. Replying
normally completes an existing send wait; a separate message can use
`session.message.send` with the source session ID. This guidance is included only
with attributed input, without startup instructions or a persistent received flag.
Claude, Gemini, Codex and shared ACP preserve input metadata through the shared mode queue; entries
carrying metadata stay separate so batching cannot attribute a neighbor's text to
another sender. Their adapters use the same finalizer. Queued metadata has one
carrier rather than competing mode fields or typed-message fields. Rejected
Codex steering returns raw input to queue custody for fresh dispatch, avoiding
nested attribution or repeated reference resolution. This does not introduce the
0.3 reply action or returned-answer state machine.
Delivery's existing `source`, `sentFrom`, permissions, and notice behavior retain
their separate meanings. The UI reads the same protocol shape and displays the
sender's cached title, exact ID, and transport without fetching another transcript.

Composer session mentions continue to use typed reference metadata rather than
resolving pasted titles or slugs. Editing a queued message hydrates those bindings
into the existing composer and saves replacements through the Pending writer's
canonical structured-input sanitizer. Removed bindings also remove shadowed legacy
mention aliases so they cannot become active again. Existing attachments and other
message metadata survive the edit. No referenced transcript is embedded or read
automatically.

Older messages without provenance remain readable without an inferred identity.
The `cli-v0.2.20` message-meta reader at `282a8fc3f999df1d104b78daa489317e65d395a6`
accepts additive metadata through its passthrough schema. Older receiving runtimes
and UIs retain message delivery but do not render this new attribution; displaying
it requires updated consumers. This section describes development source, not a
released-channel guarantee.

## Repository grouping evidence (development)

The shared local session-metadata preparation path records optional
`sessionRepositoryV1` evidence for automatic project headings. Its protocol-owned
reader requires the observing `machineId`, the main repository `rootPath`, and the
observed checkout `worktreePath`. Git's ordered worktree registrations establish
the main repository; a separate Git administrative directory is not assumed to be
a working checkout. Independent clones therefore retain separate local identities.

The UI uses valid evidence only for the same machine and a session path inside
the observed checkout. This changes heading identity, while execution paths and
saved folder scopes remain checkout-specific. Handoffs and machine reassignment
discard source-host evidence; the target can publish a fresh local observation.
Container paths without a proven host mapping, unsupported repository layouts,
and sessions without evidence retain directory grouping. Existing historical
sessions are not scanned speculatively.

The field is additive: released older UI metadata readers accept unknown fields,
and updated readers fall back to directory grouping when evidence is absent or
invalid. The machine binding also rejects evidence retained by an older handoff
writer after reassignment. This describes development source, not a released
channel guarantee.

## Claude unified questions and approvals (development)

`backends/claude/localPermissions/routeClaudePermissionHook` owns hook delivery
for both ordinary and fast-start runners. The shared Claude settings policy
resolves question and permission response locations independently. Classic
local and SDK delivery retains its existing bridge owner. In a unified primary
session, `app_only` (shown as **App prompts**) uses that hook bridge; terminal
delivery returns the hook immediately and gives the existing unified dialog
broker the native occurrence. Questions wait for the app in the bridge flow.
Ordinary permission controls remain Claude-owned: Claude can accept a native
terminal response while the app hook waits, so observed native results retire
the outstanding app request. This setting does not disable Claude’s terminal
controls. Background subagents still use the bridge when app delivery is enabled
because they have no primary native form.

`ClaudeUnifiedDialogChoiceBroker` correlates the hook with the actual tool-use
ID and owns the one app waiter. Native questions reuse that ID so the transcript
and request join into one question card. Permission choices use a separate
structured-question projection to preserve Claude's exact displayed scopes;
the original tool or plan remains in the transcript. Plan controls require a
live matching request, including after reconnect.

Native permission identity excludes Claude's changing unattended safety countdown.
The displayed warning remains intact; a changed command, warning or permission
scope still replaces the request and prevents answering an older prompt.
The request retains the warning captured when published; Claude owns the timeout.

The existing screen probe observes native rendering and the existing terminal
drivers navigate verified forms. App question responses are acknowledged only
after Claude's correlated structured result matches. Native tool results,
including cancellation results without a completion hook, retire the app waiter.
Native reviews match the hook-owned questions, requested answers and Submit/Cancel
controls; the optional “Ready to submit your answers?” prose is not required.
Terminal successes record the observed answer instead of a canceled request.
Unknown forms and conflicting local drafts fail closed to terminal interaction.
This is development source behavior, not a released-channel guarantee.

## Socket acknowledgment timeout recovery (development)

The shared `session/transport/shared/socketAck` boundary normalizes Socket.IO's
untyped acknowledgment timeout into the same typed, retryable error used by its
local deadline. Socket.IO registers its timer during emit, before the local
deadline with the same delay. Both CLI normalization and UI timeout handling use
the classifier in `@happier-dev/protocol/rpcErrors`. Accepted-input settlement then
uses its existing retry loop on the same local id, without replaying provider
input or waiting for a reconnect. Other errors retain their original meaning;
no timeout budget, wire format, or acceptance authority changes. This correction
is development source, not a statement of stable release availability.

In development source, `ApiSessionClient.commitSessionMessage` shares socket
acknowledgement handling across direct and persisted transcript storage. An
explicit rejection settles only that message's retry intent and is recorded in
the normal file log. Required commits reject their caller; best-effort commits
return without interrupting replay of later offline messages. Missing
acknowledgements retain each storage mode's existing confirmation and retry
behavior. This does not add retry or process-restart durability for an explicitly
rejected best-effort message.

## Direct-session JSONL read progress (development)

Claude's direct-session mapper and stored-session writer share
`backends/claude/utils/readClaudeUserMessageText` to project human prompts from
both string content and SDK text-block arrays into user text messages. Direct
history, follow and import use the same mapper. Tool/media content, peer deliveries,
sidechains and meta records retain their structured output path. This correction
is in development source; it does not establish preview or stable availability.

The shared readers in `api/directSessions/filePaging` own byte paging for native
JSONL sources. If their existing read allowance cannot complete the next record
and no source has been consumed, they throw `JsonlRecordTooLargeError` with code
`JSONL_RECORD_TOO_LARGE`. Transcript paging, follow and full import fail explicitly
rather than repeating an unchanged cursor, skipping the record or claiming complete
history. A larger caller allowance can read the record intact. Incomplete JSON at
EOF remains pending for its writer to finish.

Display-title scans are advisory: their shared title-page adapter logs allowance
exhaustion through the default logger and retains the bounded fallback. An oversized
record therefore does not hide the session from discovery. These changes are in
development source; they do not establish preview or stable availability.

## Streamed transcript recovery (development)

`api/session/streamedTranscriptWriter` owns segment text, identity, and durable
settlement. Closing a segment freezes its completion or interruption intent and
separates it from subsequent output. A rejected terminal write retains the full
snapshot for the next flush with the same local id; unresolved delivery is recorded
in the default file log. The session retries retained snapshots during connection
convergence, after the replacement socket settles its Runtime Activity publisher
registration on relays that support the publisher fence. The writer waits for
any in-flight attempt, then retries with the original local id and terminal state.
Pending input materialization becomes eligible once the replay attempt settles.

The writer batches live appends on a 100 ms default interval. Set
`HAPPIER_STREAM_LIVE_INTERVAL_MS` to tune it. Opening snapshots and terminal
publications bypass the batching window.
The subscription ends when the snapshots settle or the writer is discarded.
Retention lasts for the lifetime of the session client in the current process.

`createKeyedStreamedTranscriptBridge` keeps writers with active, in-flight, or failed
segments and releases only drained writers. Codex tool boundaries wait for admission
into the existing session commit queue, while acknowledgement settles in the writer;
turn-end flushes await settlement and return the durable delivery summaries.

Claude's live provider rows, streamed text revisions, and ordered transcript
notices use the session mutation journal. The SDK runner's existing message queue orders local
admission at tool boundaries, interruptions, and turn completion. Output keeps
its place through reconnect once journal admission succeeds, so a held relay
reply does not hold up admission of subsequent output. Live text previews
continue over the ephemeral stream. Relay acknowledgement supplies the exact
committed sequence for consumers of the transcript. The terminal transcript
scanner uses the same journal for live rows, and recovered history reuses
matching live custody by exact transcript identity.

In development source, ACP output observations enter the existing session mutation
journal with explicit external provenance. Assistant and thinking snapshots,
provider-observed input, media-only rows, and lifecycle mutations share that
owner's durable custody and replay order. Calls without observation provenance
keep their existing remote-acknowledgement contract.

Pi's existing Happier bridge observes extension-origin text through Pi's `input`
hook and forwards it using the public RPC notification channel. The Pi adapter
consumes that observation before diagnostic tracing and sends it through the
shared ACP transcript path. It records a submitted input, which later extension
handlers may transform or handle; it does not claim the model received that text.
Host input keeps its existing recording path, and raw user-message echoes do not
create another transcript row. The bridge is required for Happier-managed Pi
launches. Provider-started runs use the same ACP turn state and settlement path as
host-started runs.

The backend's conclusive response completion seals the captured host turn before
a provider-started successor can begin; transient idle signals do not seal it.
The existing flush result carries that captured turn's assistant text into ready
notifications, including an explicitly empty answer, so later output cannot
replace the host's notification. Replay suppression belongs to the backend's
existing replay-capture owner. The shared runtime preserves fresh input and
output emitted during native resume and imports captured history only when
requested.

## Interactive turn silence notices (development)

The session turn lifecycle owns an observation-only silence timer. While a turn
is active, correlated live provider messages reset it at provider ingress, before
transcript filtering or buffering. Transcript delivery, historical replay,
host-generated messages, and presence heartbeats are not provider activity.

Claude Agent SDK 0.2.123 buffers native messages before its public iterator. The
remote runner observes its supported spawn transport through a byte-preserving
stdout transform, so transcript persistence cannot delay receipt observation.
The existing primary-message classifier excludes SDK control frames, replay, and
sidechains; native init and compaction receipt extend the existing session
lineage before later messages in the same burst are classified.

After 15 minutes without such an event, the runner writes one `turn stall noticed`
entry to its file log, including session and turn identity and the observed event
age. Continued silence produces no further entry; a new provider event starts a
new episode. Terminal turn states and session shutdown stop observation.
`HAPPIER_TURN_STALL_WARN_MS` overrides the interval; `0` disables it.

This development diagnostic changes no session status and performs no abort,
restart, or other recovery. A healthy long tool call may also be silent. It does
not detect idle-process CPU spins, establish the cause of a hang, or replace
provider-specific terminal dialog recovery and task-activity tracking.

## Claude unified terminal startup dialogs (development)

The Claude terminal screen parser identifies the workspace trust chooser. The
dialog registry maps both visible choices by label and uses either a visible
shortcut or verified focus navigation. The same mapping serves in-app answers
and saved trust policies. An incomplete trust capture or a first-run security
notice uses the existing terminal action without sending terminal input.

## CLI entry flow

```mermaid
flowchart TD
    Start([happier ...]) --> Parse[Parse subcommand]

    Parse --> Doctor{doctor?}
    Parse --> Auth{auth?}
    Parse --> Connect{connect?}
    Parse --> Agent{codex/gemini?}
    Parse --> Default{default}

    Doctor --> RunDoctor[Run diagnostics]
    Auth --> RunAuth[Auth flow]
    Connect --> RunConnect[Connect machine]

    Agent --> Setup[authAndSetupMachineIfNeeded]
    Default --> Setup

    Setup --> Context{Background?}
    Context --> |Yes| StartDaemon[Start daemon]
    Context --> |No| RunAgent[Run agent directly]

    StartDaemon --> SpawnSession[Spawn session]
```

`src/index.ts` is the CLI router. It:
- Parses subcommands (`doctor`, `auth`, `connect`, `codex`, `gemini`, and default run flows).
- Ensures auth and machine setup when needed (`authAndSetupMachineIfNeeded`).
- Starts the daemon or runs an agent directly based on subcommand/context.

### Profile default backend selection (development)

The optional profile `defaultBackendTargetKey` selects a backend only when the
invocation has no explicit Agent command or backend target. Profile lookup and
target compatibility are owned by `packages/protocol/src/profiles`; CLI routing
uses the existing session argument parser and settled account-settings context.
Authentication and settings preparation precede custom-profile routing, and the
selected handler consumes that same preparation. Configured ACP defaults use the
existing catalog handler and retain their exact backend target for profile
compatibility, secrets and permission defaults.

The profile editor and runtime delegate compatibility to the protocol owner.
Exact target keys win over released transport-placeholder keys and legacy Agent
compatibility. Legacy keys are read compatibility, not a second policy. Missing
compatibility remains permissive for custom profiles and restrictive for built-ins.
Older profile readers ignore the new optional default, but an older editor can
strip it during writeback; this addition does not provide lossless old-editor
round trips. The successor line translates the preference into its native
preferred-Agent model rather than adding another default field.

### Profile environment on daemon launch (development)

`happier session create --launch-profile` resolves an ID or display name before
dispatching the spawn. The request, tracked spawn options and session metadata
carry the canonical profile ID. Renaming a profile leaves that identity intact.

The daemon runtime snapshot restores the session's persisted `profileId` when a
resume or respawn caller omits it. An explicit empty identity selects no profile.
For fresh and resumed sessions with a profile ID, the child-environment owner
uses the same profile lookup, target compatibility, template expansion and
saved-secret resolver as `--profile`. Explicit session environment values take
precedence over the profile. A selected saved-secret binding takes precedence
over ambient daemon credentials. Missing profiles, unavailable account settings,
and unavailable bound secrets fail spawn validation. This behavior requires an
updated CLI daemon and uses the existing spawn RPC and session metadata format.

## Automated session targets and permissions (development)

Action machine discovery and `happier machine list` share the authenticated
account inventory on the selected relay. Revoked and replaced rows are excluded.
Offline machines remain visible with `daemonRunning: false` in action results and
`active: false` in CLI JSON. When the inventory cannot be read, the action reports
`action_failed` and `happier machine list --json` reports `machine_inventory_unavailable`.
The action limits its options while the CLI lists the full inventory.

An explicit `machineId` in session creation dispatches and resolves its launch nonce
through exact-machine RPC. An unavailable target fails without local execution or
replacement-chain redirection. An older daemon's legacy spawn method is retried only
on the same selected machine after a method-capability refusal. Untargeted local
creation and trusted in-daemon transports retain their existing control paths.

The RPC acknowledgement boundary distinguishes typed pre-execution refusals from
uncertain submissions. A refusal clears uncertain launch recovery; transport errors
after dispatch preserve the launch nonce for recovery on the selected machine.

`--auto` is an alias for `--permission-mode auto` and uses the existing permission
intent parser. For OpenCode, this allows reads and edits while other tools can still
require approval. Happier's session permission policy takes precedence over the
native agent's defaults; `--yolo` requests full access. Permission flags retain their
command-line ordering, with the last flag taking effect.

## Desktop-driven setup

The desktop app never asks the user to open a terminal to connect the computer it is running on.

In current development source, the desktop shell registers each release channel's custom URL
scheme (`happier`, `happier-preview`, or `happier-dev`) through Tauri's deep-link plugin.
The existing single-instance plugin forwards running-app links on Windows and Linux; macOS
receives Opened events. The main-window presentation owner handles revealing or recreating the
window. `installDesktopDeepLinks` subscribes before reading the plugin's startup URL snapshot
and delegates URL interpretation to the existing system-path and terminal-connect owners.
Terminal links reach `/terminal/connect` with pairing material in the fragment, where the
terminal URL reader accepts the bundled webview's `tauri://localhost` route carrier while
server addresses remain HTTP(S)-only. Router-provided fragments are resolved against the canonical
terminal route even when browser history still shows the previous page. Existing confirmation,
sign-in recovery, and URL clearing apply. This adds no automatic pairing approval. Channel-specific schemes allow installed channels
to coexist; the CLI's default
`happier://` link targets stable. Registration and cold/running/tray-only launches require live
OS validation; macOS registration must be checked in the installed application bundle.

It drives the same CLI subcommands the human flow uses, through the bundled `hsetup` sidecar
(`apps/bootstrap`), which the Tauri shell launches (`apps/ui/src-tauri/src/system_tasks/`). `hsetup`
is bundled inside the desktop app, not a separately released component.

```mermaid
sequenceDiagram
    participant App as Desktop app
    participant Hsetup as hsetup (bundled)
    participant CLI as happier CLI
    participant Relay

    App->>Hsetup: setup.thisComputer.v1 { relay, ring, account }
    Hsetup->>CLI: acquire/install managed CLI, happier --version
    Hsetup->>CLI: daemon service install --dry-run --json
    Hsetup-->>App: prompt setup.serviceConsent (only if the CLI reports a conflict)
    App-->>Hsetup: respond { approved }
    Hsetup->>CLI: server set --json (the app's relay)
    Hsetup->>CLI: auth status --json
    Hsetup->>CLI: auth request --json
    Hsetup-->>App: prompt setup.pairThisComputer (public material only)
    App->>Relay: approve the pairing (V2 sealed response)
    App-->>Hsetup: respond { approved }
    Hsetup->>CLI: auth wait [--replace-existing]
    Hsetup->>CLI: daemon service install / start / restart
```

### The interactive-kind seam

`hsetup` has two dispatch paths and a kind belongs to exactly one of them:

- **Interactive kinds** (`createDefaultInteractiveKinds()`, `apps/bootstrap/src/bin/hsetup.ts`) run
  under `createSystemTasksRunner` and can call `ctx.prompt()`, streaming a `prompt` event and
  suspending until the app answers over stdin. `setup.thisComputer.v1` is one.
- **Registry kinds** (`createHsetupSystemTaskRegistry()`, `systemTasks/registry.ts`) run to
  completion without reading stdin; a kind that prompts from there fails `prompt_required`.

`remote.ssh.bootstrapMachine.v1` is deliberately reachable from both maps — the same kind with the
same dependency defaults, exposed interactively for streamed prompts and through the registry for
callers that supply prompt resolutions up front. No other kind appears in both.

In current development source, CLI and desktop SSH bootstrap share the command builder and
JSON-result normalization in `packages/cli-common/src/systemTasks`. Only `auth.status` may
admit exit 1 with a version-1 `auth_status` envelope whose error is `not_authenticated`;
that result continues through server selection and pairing. Transport failures, malformed
auth envelopes, and other auth errors fail closed. Released daemon/service commands may
still return raw JSON objects rather than CLI envelopes.

Registry handlers can emit live callback progress through their execution context while awaiting
work; these callbacks use the same event validation, redaction, task identity, and timestamps as
yielded events. In current development source, desktop status inspection and explicit setup share
the acquisition producers and the `cli.acquisition.progress` payload owned by
`packages/protocol/src/systemTasks/acquisitionProgress.ts`. See
[Desktop-initiated CLI acquisition](binary-runtime.md#desktop-initiated-cli-acquisition) for its
progress, retry, and cancellation boundaries.

The prompt payloads are one wire contract, not a per-side transcription:
`packages/protocol/src/systemTasks/setupThisComputerTaskContract.ts` owns the shapes, the builders
the executor constructs with, and the parsers the app reads with. Prompt event data is redacted by
the runner (`SENSITIVE_PROMPT_DATA_KEY_PATTERNS`), so the pairing prompt carries public material
only: the terminal public key, the relay URL, the comparable key the CLI is actually configured
for, the account the run is pairing this computer to, the CLI's pairing requirement, and how
`hsetup` resolved that CLI. The runner redacts by *key name*, and `relayUrl` is not one of those
names, so the builder strips any `user:pass@` userinfo before the prompt becomes an event —
identity is unaffected because the comparable key ignores userinfo on both sides.

In current development source, explicit Connect, Repair and command-line changes share the
shell's `desktopSetupCoordinator` operation. It retains the exact task, target and prompt responder
in memory while Home, Settings and popovers subscribe or reopen; navigation releases presentation,
not the responder. The Home lifecycle adopts that same run and proves readiness through a fresh
runtime inspection and machine capability RPC after success. Nothing resumes across app restarts.

In current 0.2 development source, Update all retains its supplied plan, progress and Stop intent
beside the existing `machineUpdateRuns` action owner, scoped to the initiating server/account.
Closing Updates releases its detail subscriptions, not the batch; reopening adopts the same work.
The queued local CLI action captures its initiating task and completion scope before other items
run. Detail discovery remains lazy, and no batch resumes across app restarts.

### Managed-CLI install ownership: silent vs attended approval

Approving a pairing hands the requesting CLI the account content key, so the app decides **how** to
approve from install ownership. `apps/bootstrap/src/systemTasks/localFirstPartyCommand.ts` reports
provenance `managed` when this machine's managed install layout claims the binary: the
`current.version` marker that `installVersionedPayload` writes under `~/.happier`, plus the payload
it names under `versions/<versionId>`. Everything else is `override` — an explicit env override
(`HAPPIER_BOOTSTRAP_CLI_PATH`, `HAPPIER_BOOTSTRAP_HAPPIER_PATH`), a repo-local checkout, or a binary
that merely exists at `<installRoot>/current` with no install behind it.

**`managed` is an ownership record, not verified publisher provenance.** The marker is a plain text
file in the user's own home; any process running as the user can write it and the binary beside it.
Release verification (minisign-checked checksums in
`prepareFirstPartyComponentPayloadFromGitHubRelease`) happens at download time and is not re-proved
on resolve. So the fact `managed` establishes is "this app's install path put it there", not "this
binary is official Happier".

That fact is still the right one to act on, because it selects the approval mode rather than
asserting authenticity:

- **`managed`** — `approveSetupPairingForTarget.ts` approves silently, so ordinary first-run
  onboarding is zero-interaction.
- **`override`** — the app asks the person at the keyboard once, naming the resolved binary
  (`apps/ui/sources/setup/presentUnmanagedCliConsent.ts`). Accepting approves; declining refuses
  with `cli_not_approved` and setup is deferred rather than retried. A surface with nobody to ask
  refuses with `cli_not_managed`.

The invariant this preserves is deliberately narrow: **the app must not release the account content
key UNATTENDED to a CLI its own install path did not place.** The identical key is already released,
attended, to any CLI the user pairs by QR code (`useConnectTerminal`), so a hard refusal for
developers and forks running a CLI they built themselves would buy no security — only a dead end.

Approval is also bound to the account: the executor states the `expectedAccountId` it was started
with on the prompt, and the app refuses (`account_mismatch`) when that is absent or is not the
account the app started this run for — the sealed response carries that account's content key. The
credentials read for the target must also name that original account in their token: a later
sign-in on the same profile cannot approve a retained run with another account's key. A mismatch
is refused before sealing or any relay request; an unreadable token is `credentials_unusable`. The
prompt's account, relay, CLI identity and pairing-requirement checks are **hard** refusals and are all
settled before install ownership is considered, so none of them can be talked past by a dialog.

Later same-user filesystem tampering with an already-installed managed CLI is **explicitly outside
the threat model**: there is no runtime attestation, per-launch hashing, or signed receipt, because
a process running as the user could defeat any of them. `happierCli.ts` additionally enforces one version floor
(`SETUP_CLI_VERSION_FLOOR`) so setup drives a CLI whose command contract it knows; below the floor
an installed managed CLI uses the recoverable update transaction in current development source,
and an override CLI fails immediately. The prepared target must satisfy the floor before activation.

### One default channel per Happier home

A Happier home has one default `happier` command and one default-following background service, and
both belong to the **default release channel** (`default-cli-release-channel.json`; the service runs
that channel's `~/.happier/bin/happier` shim). Two rules keep a second channel from fighting it:

- **Installing another channel never takes the default.** `installVersionedPayload` keeps the
  recorded default channel (marker and `happier` shim) whenever that channel's managed CLI is
  installed; the installed channel only gets its own shim (`hprev`, `hdev`). It becomes the default
  on a first install into an empty home, or when the user chose it explicitly — the official
  installers' `self __install-payload --channel` passes `selectAsDefaultReleaseChannel`. So a desktop
  app, a `self update` or any other acquisition of a second channel never changes which CLI the
  user's terminal and the service run.
- **An app of another channel adopts the default channel's CLI.** hsetup resolves the CLI through
  `resolveLocalHappierCliReleaseRing` (`apps/bootstrap/src/systemTasks/happierCli.ts`): while the
  default channel's managed CLI is installed, a preview app on a stable home drives status, relay,
  pairing and service commands through the stable CLI. Every ownership and version check therefore
  compares the running daemon with the CLI its service actually runs, and the install dry-run never
  proposes replacing the default channel's service. With no managed CLI of the default channel, the
  app's own channel is acquired (and, being the first install, becomes the default). An env override
  (`HAPPIER_BOOTSTRAP_CLI_PATH`) still wins over both.

`daemon.service.status.v1` reports the answering CLI's update state as `cli.update`
(`{ currentVersion, latestVersion, updateAvailable, managed }` plus the K5 facts below, from
`happier daemon status --json` → `cliUpdate` — never a network read on that path; a stale cache is
refreshed by the existing detached `self check`). A `start` issued while the service's own daemon
still runs another CLI version is promoted to `restart` on every platform (`systemctl start` on an
active unit is a no-op).

### One daemon per relay on one machine

A Happier home can run one daemon per relay profile at the same time (`happier daemon status --all`
lists them), so this computer can serve sessions from several relays at once. A daemon's lifecycle
scope is its lifecycle directory — `servers/<HAPPIER_DAEMON_LIFECYCLE_SCOPE_ID or active server id>/`,
holding its `daemon.state.json` and `daemon.state.json.lock` — and only that scope is its to manage:

- **Start-up orphan reap** (`reapCurrentLifecycleDaemonOrphansBeforeStart`, `src/daemon/multiDaemon.ts`)
  stops only live daemons that published state in the starting daemon's own lifecycle directory and
  are not its preserved owner. In practice that is a pre-canonical CLI whose ring-scoped
  `daemon.<ring>.state.json` and lock sit beside the canonical ones, which the canonical lock cannot
  exclude. A daemon without a control token is reported, never stopped. Other relays' daemons live in
  other lifecycle directories and are never touched.
- **Service install conflicts** (`src/daemon/service/daemonInstallConflict.ts`): a pinned target
  competes with a service of the same instance id, and on its own ring with a service serving the
  same relay (same profile id or same `createServerUrlComparableKey`) or whose relay is unknown. The
  default-following service serves the persisted active profile, so a pinned service for another
  relay coexists with it; one for that same relay still competes. Pinned services for different
  relays coexist.
- **A service per relay is pinned.** `daemon service install` without `--instance`/`--ring` installs
  the single default-following service (an explicit `--server` only scopes that invocation); a relay
  gets its own service with `--server <id> … --instance <id>`, or through desktop setup's `pinned`
  placement (`HAPPIER_DAEMON_SERVICE_TARGET_MODE=pinned`). For a terminal install, use
  `happier --server <profile-id> service install --instance <service-id> --autostart on-demand --json`.
  `--server` is a root prefix flag and selects the relay; `--instance` names the service and does
  not select a profile. The service id may differ from the profile id. Address later service
  status/start/stop/restart commands with the same prefix and instance. If the caller inherits a
  `HAPPIER_DAEMON_LIFECYCLE_SCOPE_ID` for another relay, clear it first: the root profile selector
  updates endpoint/profile selectors but not the inherited lifecycle scope. `daemon status --all`
  (`listDaemonStatusesForAllKnownServers`) reports for each relay the service that serves it: its
  pinned service, else — for the persisted selection only — the default-following one.
- **Background-service repair** (`buildBackgroundServiceRepairPlan`, used by `service repair`,
  `doctor repair`, the guided repair `self update` offers and the 0.2.3 migration) removes a pinned
  service only when it serves the current relay (the legacy per-server unit, or a duplicate under
  another profile id), through the same `daemonServiceRelaysMayMatch` rule. A pinned service for
  another relay is never repaired away. Every service a repair removes is listed before consent and
  before `--yes` applies (`renderPlannedServiceRemovals`). Before removing a definition, the repair
  executor captures its autostart mode, desktop-management marker and bundle attribution through
  the installer's `readDaemonServicePreservedInstallOptions`. The plan identifies the replaced
  default (or the migrated current-relay pin when no default exists); its captured settings flow
  into reinstall. Rollback restores each removed service with its own settings. In-place rewrites
  use the same installer-owned preservation logic.
- **Selecting a relay that has its own pinned service** (`server use` / `server set`, through
  `runServerSelectionBackgroundServiceFollowUp`): that relay is already served, so the
  default-following service is not restarted (it would only leave the previous relay) and says
  so; it goes idle for that relay at its next restart. `--json` reports the same outcome as
  `data.backgroundService` (`resolveServerSelectionBackgroundServiceOutcome`).
- `daemon stop` stops the current scope only; `daemon stop --all` and `auth logout --all` deliberately
  stop every relay's daemon.

### Session Stop without a live runtime (development)

The existing Protocol Session Stop owner classifies a missing runtime separately
from a missing saved Session. CLI and UI both report `already_stopped` with
`no_runtime_session_inactive` only when an authoritative Session read confirms
that the saved Session is inactive. An active Session or an unavailable read
leaves termination unconfirmed; cached UI activity and transport errors do not
prove that a process stopped.

After a daemon restart, explicit Stop and the Resume repair path can retire
a legacy plain or Windows terminal attachment using persisted runner markers
from the current daemon scope. A Windows attachment must name the same runner
PID. Stop requires positive evidence that the runner exited and removes the
captured attachment only if it still matches the record on disk.

### Confirmed daemon stop outcomes (development)

Current 0.2 development source reports `not_running` separately from a confirmed `stopped`
result. `controlClient.stopDaemon` owns single-daemon stop confirmation: startup-only lock
holders remain alive and return `daemon_stop_incomplete`; stale live owners whose process
identity cannot be read also remain incomplete, while startup/health diagnostics retain their
stale-ignore policy. Graceful stop waits for process exit, and forced stop requires daemon process classification and confirmed death after the
existing TERM/KILL waits. The shared process signal probe treats access denial and unknown
probe failures as inconclusive, preserving live ownership. Startup bypasses Stop when the
incumbent is absent and proceeds to acquire the lifecycle lock. A mismatched publication still
uses the confirmed Stop path, including when its presence is unverified. A live local PID on a
legacy lock may refer to a different process than its owner. Acquisition preserves the lock even
if the PID belongs to an unrelated process or its endpoint refuses connections. An unverified
incumbent blocks startup with a nonzero exit. If the PID is
absent, acquisition checks matching published control before reclaiming and verifies the observed
lock still owns its path. An unreachable control request leaves ownership unresolved. Forced Stop requires
local daemon identity before sending a signal. For a PID hidden by a namespace,
the existing authenticated control probe establishes publication presence. Its transport failures
remain unverified. After observing a hidden owner through authenticated ping or an accepted
authenticated stop, confirmed stop requires the matching lifecycle lock to release after control ceases, because control closes before final cleanup; without an
observed lock confirmation remains incomplete. Ordinary dead publications remain absent, and stop
reclaims their unchanged state and matching lifecycle lock through persistence's exact-owner file
primitive. Cleanup requires proven process absence and the captured lock identity. A replacement
state or lock cancels reclamation, even when the new lock contains the same PID. Live, inaccessible, unverified, and hidden owners are not
reclaimed by the stop observer. Status
projections and service-update readers share the same presence owner. Relay inventory uses
visible PID liveness without an authenticated control request. Full daemon health inspection also
validates process identity. An unverified publication remains explicit in status output and
blocks service-update planning until authenticated presence can be observed. Initial startup-only
locks outside an observable PID namespace,
with no authenticated publication, cannot establish that namespace relationship.
A matching version on an unverified publication cannot establish startup success.
Both start commands use the same incumbent verification as lifecycle-lock acquisition.

`multiDaemon.stopAllDaemonsBestEffort` attempts every durable publication under the home's
servers directory, including removed profiles, all release-ring filenames, and startup-only
locks. It attempts siblings after a failed target and returns a confirmed stopped count or
`not_running`. It re-enumerates the same inventory after shutdown to detect a live successor
publication or startup-only lock before `auth logout --all` can delete the home.
After an observed hidden owner stops, namespace uncertainty remains scoped to its exact
publication and lock path; unrelated stale release-ring siblings retain ordinary absence and may
be reclaimed with the same proven-dead ownership checks. Normal shutdown cleanup remains owned
by the daemon lifecycle holder; persistence owns narrowly scoped departed-publication reclamation.
Stop commands and authentication report the returned outcome, and logout-all preserves the
home on incomplete stop. Restart remains best effort for its stop phase, logs incomplete stop
through the default file logger, and requires its existing distinct running identity proof.

### One CLI update transaction (plan R13 f)

In development source, the post-update repair handoff also runs when the canonical doctor relay
inventory finds an installed local relay, even if background services need no repair. The newly
activated CLI owns the diagnosis: repair displays installed relay versions, checks the matching
channel against the published server release, and asks before updating. Relay update commands
preserve the installed channel and user/system scope; CLI activation itself does not update relays.

`runManagedCliUpdate` (`packages/cli-common/src/firstPartyRuntime/runManagedCliUpdate.ts`) is the
only way a managed first-party CLI is updated in place. `happier self update`, the desktop's
bootstrap `cli.update.v1` and the daemon-hosted remote `cli.update.v1` all run it, always from the
version being replaced. Current development source also uses it for desktop setup's replacement
of an installed managed CLI below the setup floor; the bootstrap adapter rejects a below-floor
target before activation and shares the explicit update's service observation/restart planner:

1. **Admission.** The transaction first takes both locks described in step 4 — before it downloads
   anything — so a concurrent update is refused at once and never downloads, and a caller learns
   the attempt was admitted (`onAdmitted`) before it waits for the download. One update per Happier
   home runs at a time; its download is the only one.
2. **One target version.** The ring's newest release (or `--to <exact version>`, tag
   `cli-v<version>`) is resolved once by the acquisition owner
   (`prepareFirstPartyComponentPayloadFromGitHubRelease`, every OS including Windows) and downloaded
   with its minisign-verified checksums; every later step is bound to that version.
3. **Smoke.** The staged executable's `--version` must equal the target, or nothing is activated
   (`cli_update_smoke_failed`).
4. **Capture, then activate without pruning,** under two locks
   (`withFirstPartyPayloadMutationLock.ts`): the install root's (`<installRoot>.mutation.lock`) and
   the home-wide activation lock (`<home>/first-party-activation.lock`), because launchers
   (`<home>/bin`) and the default-channel record are shared by every channel.
   `installVersionedPayload` takes both for any component with launchers or the default-channel
   record. A busy lock fails at once (`FIRST_PARTY_PAYLOAD_MUTATION_IN_PROGRESS`); a lock whose
   holder process died is reclaimed under `<lock>.reclaim`, so two reclaimers can never both remove
   it, and a holder only ever removes its own lock (token). A lock release that fails after the
   outcome is settled never changes it: it is reported as a diagnostic (`onWarning`, stderr by
   default), and the lock left behind names a pid that the next holder reclaims once it has exited.
   The capture
   (`restoreInstalledPayloadState.ts`) records the `current`/`previous` markers (which name the
   pointer targets) and the default-channel record, and moves every launcher the activation will
   rewrite into this transaction's own `<home>/bin/.update-rollback/<id>/` (renaming works on a
   running Windows `.exe` where deleting it does not). If moving one fails, the ones already moved
   are put back first. Nothing removes another transaction's set-aside entries.
5. **Restart and prove** every service daemon that ran before the update — this home's and ring's
   default-following service and each pinned service (one daemon per relay) — through the CLI
   service owner (`daemon service restart` run by the activated binary, addressed to that service —
   its ownership wait is the budget); then each must report the target version. Every daemon is
   attempted before a failure is reported by service label. Only the services the update owns —
   the default-following one and pinned services the desktop manages (`managedBy: desktop`) —
   decide success: their failure rolls back. A user-owned pinned service is restarted too, but a
   failure there is named (stderr for the CLI, a `cli.update.restartServices` progress event for
   the desktop) and the update is kept. `last-update.json` says `pendingReconnect` meanwhile.
6. **Commit** (drop this transaction's set-aside launchers, prune to current + previous) **or
   recover:** restore everything captured, restart the previous binary and prove it, and only then
   report. Rollback happens only when activation or that local proof failed — never because the
   relay is unreachable: a machine that is offline after a good local restart has updated.
   `rolledBack` means the previous daemon is back and proven (or none was running); a restore that
   failed, or a restored version whose service did not come back, is `failed` and says which.
7. **Record every end** in `<installRoot>/last-update.json` (`CliUpdateLastResultSchema`) through
   its one writer — failures before activation included (release, download, verification, unpack,
   smoke; `targetVersion` is `null` only when no release could be resolved). A refusal because
   another update holds the lock records nothing: the record belongs to the attempt in progress. A
   record that cannot be written never blocks recovery; it is reported on stderr (the updater's log
   for a remote update).

In current development source, admitted post-update service repair runs through the activated
managed CLI. A successful update ends the invoking guided repair walk, discarding its remaining
stale findings and pending plan and directing the user to rerun repair against the updated CLI. The service row
displays the same inventory version used by the report's findings; it does not override that value
with the independently gathered daemon snapshot.

**What recovery covers — and what it does not.** Recovery covers activation and restart failures
this process catches. It does **not** cover the updater itself being killed or the machine losing
power mid-transaction (a set-aside directory may then be the only copy of a launcher, which is why
nothing deletes other transactions' entries), it proves the previous binary's compatibility with
state a failing new daemon wrote only for the supported predecessor transition below, and it does
not supervise the service manager beyond the one restart it performs (systemd/launchd/Task
Scheduler restart policy is theirs).

Which daemons come back is one rule, `planServiceDaemonsRestartAfterCliUpdate`
(`packages/cli-common/src/firstPartyRuntime/serviceDaemonsToRestartAfterCliUpdate.ts`): the
default-following service and every pinned service of this home and ring whose own service ran its
daemon before the update — never a manual daemon or another ring's service. Only the observation
differs per caller: the CLI (`planServiceDaemonsRestartAfterUpdate`, used by `self update` and, on
Windows, `self __install-payload`) reads the installed definitions and each service's lifecycle
directory in-process; bootstrap reads `daemon status --json` through `createSelectedCliInvocation`
(inherited relay selectors cleared) plus each pinned service's status from `daemon service list
--json`.

On Linux and macOS, payload cleanup checks process arguments and files in use before removing
any version outside the current and previous slots. A running daemon or runner can keep an older
version on disk until it exits. When the check cannot establish safe cleanup, the updater retains
the older versions and reports a warning.

**Windows.** The two local paths differ. `happier self update` stops the payload's processes before
activation (`quiesceInstalledCliWindowsPayloadOwners`: `service stop`, `daemon stop --all
--kill-sessions`, `taskkill /T` — **running sessions are ended**, on every relay), as the installer
does; each service daemon observed before that stop is restarted afterwards (above), a manual
daemon is not. The
desktop's `cli.update.v1` does not pass that step: it relies on the launcher move-aside and does
not end sessions, but it is unverified on a real Windows host. Remote update is disabled on Windows
(below).

In current development source (not yet released), self-update and direct `self __install-payload` CLI promotion reject
invocations below a Happier daemon or daemon-started session before downloads, locks, launcher
capture or service shutdown. The update owner uses the daemon's Windows process inspection and
shared session-command classification to walk the calling process's ancestors. Run the update
from an independent terminal after saving work. System/service ancestors without command lines
are traversed using their parent PID; command lines are required only for potential Happier hosts.
This also applies to fresh-install payload promotion. Failure to inspect ancestry still refuses the
update without modifying the installation, with the inspection reason (no command text) in the error.
`self update --help` and `-h` print help before update
dispatch. This prevents self-termination during quiescing; the recovery limits above still apply.

**Rolling back across a migration.** The previous version must read whatever the new one wrote
before it failed. CLI self-update callers are ≥ 0.2.13; current desktop hsetup can also replace
an installed 0.2.12 CLI to satisfy its 0.2.13 setup floor. The persisted
formats a new daemon may migrate at start are forward-tolerant within 0.2 (settings
`SUPPORTED_SCHEMA_VERSION` 6 is unchanged since 0.2.12 and a newer schema only logs a warning). No
0.2 release forbids automatic rollback. An incompatible migration must wait until the activation
transaction commits or establish a rollback floor. The first borrowed-terminal descendant
checkpoint can take the existing home-wide activation lock only outside an active update,
and checks that the running managed CLI is still selected before it writes.

**K5 — per-machine update facts.** `readCliUpdateFacts` (`apps/cli/src/cli/runtime/update/cliUpdateFacts.ts`,
schema `CliUpdateFactsSchema` in `@happier-dev/protocol`) reports `currentVersion`, the ring-filtered
cached `latestVersion`, `channel`, `installSource`, `updateCommand`,
`canUpdateRemotely` and `lastUpdate`. A managed executable belongs to its ring's recorded install,
including a managed home `bin` shortcut, and the install must retain `current.version`.
`managedCliShimInstall` owns default/channel shortcut resolution, including Windows hardlinks and
copy fallbacks; npm/brew installs name their own update command. Every daemon publishes these facts in its encrypted machine metadata
as `cliUpdate` on its first connect after start and again whenever `last-update.json` changes
(the daemon watches its install root — no poller; `watchLastCliUpdateResult`), and
`daemon status --json` extends `cliUpdate` with it. The update-check cache has one writer (`self check`, `recordCliUpdateCheck`) and one
ring-filtered reader (`readCachedCliUpdateState`, `packages/cli-common/src/update`) used by the
notice, the status, doctor repair and K5; doctor never writes it or calls npm itself.

The development Updates UI labels these CLI release answers as cached, with their channel when
known, on both the local-computer and remote-machine rows. Its Check for updates action refreshes
app and machine-capability checks, not this cached CLI lookup. A cached version equal to or older
than the running CLI therefore leaves the row's latest-version status unknown; it cannot certify
that no newer release exists. A known newer cached version still offers the existing update path.
Manual-only rows retain the producer's command and warn that services and sessions may stop.
No new release lookup, cache writer, updater, or remote Windows update path is introduced.
The popover keeps unknown and unchecked rows visible instead of counting them as current.
Remote completion still follows the changed update outcome and running target version; a cached
release answer no longer doubles as the completion proof.

An explicit Updates check stays busy until the app check and every requested machine fact refresh settle. Agent/helper update runs and the local desktop CLI action keep their running state through the canonical post-update capability refresh or desktop inspection, so stale versions cannot briefly restore Update before the refreshed facts arrive. Remote CLI admission remains distinct from completion: its row stays reconnecting until daemon-owned metadata reports the result and running version.

**Remote.** The daemon's `tool.systemTasks` capability lists `cli.update.v1` only when
`canUpdateRemotely` (presence = capability; older daemons never list it). The kind starts
`self update` detached from the daemon's own binary (output to `logs/cli-update-<ms>.log`) and
answers `{ started: true, currentVersion, channel, logPath }` only once the updater reported on
its admission pipe (`updaterAdmission.ts`: fd 3, one JSON line, then closed — stdout/stderr stay on
the log) that it holds the locks; an updater refused admission (`cli_update_in_progress`, whose
outcome another attempt owns) or ending before it reports (`cli_update_start_failed`, naming the log)
fails the task instead, so a refused attempt is never shown as started. The updater outlives the
service restart because systemd uses `KillMode=process` and launchd `AbandonProcessGroup`. The
outcome is observed when the machine reconnects: its metadata carries the new (or restored)
version and `lastUpdate`; an attempt that ended without a restart (e.g. the download failed) is
republished by the still-running daemon when the updater records it. After a successful install,
`readCliUpdateFacts` publishes `restartRequiredVersion` if the ring's active install marker matches
that attempt and the daemon still runs a different version. The remote Updates row shows that
installed version and asks for a restart on the machine. A daemon started on the target version
omits the fact. Older daemon and UI versions can exchange the existing facts without this optional
field. npm/Homebrew installs are refused with their exact update command
(`cli_not_managed`). Windows reports `canUpdateRemotely: false`: its update stops the payload's
processes with `taskkill /T`, which would end the updater (a descendant of the daemon), and Task
Scheduler's treatment of a detached descendant across `/End` is unverified.

Current development UI preserves an explicit failed outcome even when its target version is the
version answering now; version equality can settle a pending reconnect, but does not prove service
recovery. The Updates row's session-restart note follows the item's machine identity, including
this computer.

### App → CLI, with no ambient fallback

The relay direction is one-way at setup: the **app** tells the CLI which relay to use. The
executor requires an explicit `activeRelayUrl`, `activeWebappUrl`, `expectedAccountId` and
release ring, and fails `invalid_params` before running anything when one is missing. The app's
own server profile id is deliberately *not* part of the spec: the CLI keeps its own profile store,
and the pairing prompt carries the comparable key of the relay the CLI actually configured rather
than an echo of an app-side id. It never reads the CLI's currently configured relay as a fallback — that fallback is
what let setup silently configure the wrong relay. The two stores stay separate on purpose: the
app persists its own server profiles and the CLI persists its own; pairing is the bridge, and
`server set` is the only direction that crosses.

Every command a setup run issues goes through one relay context built once from the target
(`createSetupCliScope`, `apps/bootstrap/src/systemTasks/localDaemonCli.ts`, plan R13 a). Both of its
invocations clear every server selector the app process inherited (`HAPPIER_SERVER_URL`,
`HAPPIER_WEBAPP_URL`, `HAPPIER_LOCAL_SERVER_URL`, `HAPPIER_PUBLIC_SERVER_URL`,
`HAPPIER_ACTIVE_SERVER_ID`, `HAPPIER_DAEMON_LIFECYCLE_SCOPE_ID` — a stack/dev launch exports them,
and the CLI prefers an env-selected profile over a URL it does not match), so a launch pinned to one
relay can never preview another and then write to its own. `target` adds the selected relay through
the CLI's env server selection for the reads made before the run may select it; `selected` answers
for this home's persisted selection — before `server set` the relay the default-following service
serves (the lifecycle observation), from `server set` on the target (pairing, service
install/start). One context rule covers reads and writes: every other command bootstrap issues
about this computer — the app's status read `daemon.service.status.v1`, service
start/stop/autostart, `cli.update.v1`'s restart and verification — runs with the same cleared
selectors (`createSelectedCliInvocation`, the default for any invocation without an explicit
environment), so the app proves ready exactly the relay setup wrote even under a stack pin. PATH
exposure keeps the process environment (it is not relay-scoped).

The install dry-run that decides consent runs **before** `server set` (no mutation before consent),
so hsetup scopes it to the relay the app selected through the CLI's env server selection
(`HAPPIER_SERVER_URL`/`HAPPIER_WEBAPP_URL`/`HAPPIER_LOCAL_SERVER_URL`, nothing persisted): ownership,
takeover and conflicts are per-relay facts, and judging them against the CLI's previous relay would
block on a pinned service that does not conflict or offer to take over a manual daemon the apply can
never reach. The same dry-run reports an installed service whose definition would switch between a
user-installed CLI (npm, Homebrew) and the managed CLI — in either direction — as an
`installConflict` with `runtimeReplacement: { current, replacement }`, so the existing service-consent prompt names both
before anything is rewritten; the consented apply rewrites it even where the definition comparator
treats launchers as equivalent (macOS). `service start` / `restart` refresh a drifted definition
(new template arguments, a moved node path) but never make that switch: the same
`describeDaemonServiceRuntimeReplacement` predicate — the launcher crossing the managed install
layout boundary (`isManagedCliDaemonServiceLauncher`: a managed shim or a payload under a channel's
install root) either way — leaves the definition as it is and starts what is installed, so the
desktop's quiet start of a stopped service (D6) runs the CLI the service already runs and any switch
goes through the install dry-run's consent and the strict install.

In development source, status and start/restart resolve their expected launcher through
`resolveDaemonServiceInstallRuntimeTarget`, the installer's canonical launcher policy, without
acquiring a JavaScript runtime. Once a managed shim is available, start/restart refresh an older
version-pinned managed bootstrap launcher to that shim. With no stable launcher available they
retain the already-resolved runtime target. The installed autostart mode and desktop attribution
are preserved; the managed/user-installed CLI consent boundary above still applies.

**One CLI per computer (plan R12).** That consent is asked at most once per decision: when the
executor has asked "Let Happier manage it / Keep my own" (prompt `setup.cliChoice`, before any write;
see [One CLI per computer](binary-runtime.md#one-cli-per-computer-plan-r12)), a recorded **manage**
answer — **manage** or **own** — is the consent for a dry-run whose only change is
`runtimeReplacement` (no competing services, nothing to remove, no takeover), and the apply runs
`--replace-existing` without a second prompt; its failure fails setup rather than being logged and
skipped (plan R13 b). Account and relay consent stay separate. After **Keep my own**,
`resolveManagedDaemonServiceShimPath` returns no managed shim for this Happier home, so the kept
CLI's `service install` targets that CLI itself, and a service that ran the managed shim is reported
as the `runtimeReplacement` toward it and switched by that install — never by a start/restart
refresh. Settings ›
This computer › Command line names the answer ("Managed by Happier" / "Your own — path"), shows the
old copy's removal command after **manage**, and its change action reruns the same setup run with
`reconsiderCli: true`.

In current development source, when the active relay is served by a user-owned pin, that action
adds `cliOnly: true` to the same bundled executor. It asks and records the home-wide CLI choice,
resolves the selected CLI and uses the existing PATH owner, then skips relay, authentication and
service convergence. The result reports `machineId: null` and `serviceAction: none`; it supplies
no readiness proof. `cliOnly` requires `reconsiderCli: true`. Managed acquisition and any required
below-floor upgrade retain their existing owners and update/restart contract.

`auth status` and the daemon status block of `happier daemon status` name the relay by host and the
signed-in account by its readable label (profile username, else display name) and a short id, and
their JSON carries `accountLabel`/`relayHost` (`auth status`) and `auth.accountLabel` (`daemon
status`), so a person can compare this computer's identity with the app's.

Readiness is never claimed from the executor's success. It is re-read afterwards from
`happier daemon status --json`, whose `runtimeConvergence` block describes the *running* daemon —
authenticated control reachable, the installed service owning that process, machine id and CLI
version matching. Host-visible PID equality is never required, so a daemon in a container whose
PID is hidden still reports ready when its authenticated control answers.

The same response's `service` block carries `targetMode` — `default-following` or `pinned`, read
from the installed service definition's own declaration (its file name is only the fallback for
definitions installed before that declaration existed). It is `null` when no readable definition
proved a mode, and absent from CLIs that predate the field; neither may be read as
`default-following`. "A service is installed" and "a service this app may repoint on its own" are
different facts, and only `targetMode` separates them.

In current development source, status attributes an installed service to this Happier home only
when its definition declares the same home. A default label, systemd unit or scheduled-task name
is global to the OS user and ring; finding that name alone does not establish ownership. Foreign
or unknown homes report no installed service or autostart mode here, and targeted lifecycle
commands fail with `foreign_home_service` before changing their definitions or OS jobs.
The desktop's aggregate controls skip an uninstalled service even when a manual daemon is running.

The same block carries `autostart` — `at-login` or `on-demand`, the CLI's own
`DaemonServiceAutostartMode` vocabulary. One reader recovers it
(`readInstalledDaemonServiceAutostartMode`), and on macOS it reads the **platform's own trigger**:
the LaunchAgent's `RunAtLoad`, which is what launchd will actually do, so a hand-edited plist
reports honestly instead of echoing a stale declaration. Linux and Windows keep the declaration the
installer recorded in the definition (`HAPPIER_DAEMON_SERVICE_AUTOSTART`), because their real
trigger is a `systemd` enable symlink / a scheduled-task trigger and reading either needs a
subprocess this synchronous reader runs on the healthy status fast path. It is `null` when nothing
proved a mode, and absent from CLIs that predate the field; as with `targetMode`, neither may be
read as a mode. The whole seam — the status field, the hsetup task param, the desktop hook and the
`--autostart` flag — uses those two words, so nothing between the switch and the service definition
translates a boolean.

Applying a mode is `install`, the CLI's idempotent convergence command. On Linux, when the mode is
the only difference from the installed unit, the plan applies the login trigger
(`systemctl --user enable|disable`) and **skips the restart**: a preference switch must not drop the
daemon the user is working through. macOS and Windows have no equivalent — their trigger lives in
the definition (`RunAtLoad`) or in the registered task, so applying it re-bootstraps
(`launchctl bootout` → `bootstrap` → `kickstart -k`) or re-creates and re-runs the task, which
restarts the daemon. In current development source, Windows user tasks are registered through
the shared service planner with the invoking user's SID, `InteractiveToken` and `LeastPrivilege`.
At-login uses a `LogonTrigger` scoped to that SID, so registration does not request an all-users
logon trigger or a password. On-demand registers no trigger and omits
`-StartWhenAvailable`, so Task Scheduler can neither schedule a start nor catch it up as a missed
start; `schtasks /Run` — the CLI's `service start` — remains the only thing that starts it. On macOS
an `on-demand` LaunchAgent also carries **no** `KeepAlive`:
launchd.plist(5) documents `SuccessfulExit` as implying `RunAtLoad`, so keeping it would re-arm the
login start the mode exists to remove — at the deliberate cost of no crash relaunch while
on-demand.

In current development source (not yet released), the same shared planner gives current-user
tasks (daemon, relay host, stack self-host and its auto-updater) a native action instead of `powershell.exe`: Task
Scheduler starts `services/<label>/launcher-<build>-<sha256 prefix>/happier-service-launcher.exe
--wrapper "<services/<label>.ps1>" --diagnostic-log "<services/<label>.launcher.log>"`. It is a
GUI-subsystem program, so no console window is created for the task; it starts the unchanged
wrapper with Windows PowerShell 5.1 (resolved from the Windows directory, not `PATH`) under
`CREATE_NO_WINDOW`, inheriting only NUL standard handles. The wrapper still owns environment,
working directory, program and log redirection. The launcher waits for the wrapper and exits with
its exit code, so Task Scheduler's retry and `IgnoreNew` policy are unchanged. The wrapper runs in
a private job with kill-on-close: if the launcher is terminated (`Stop-ScheduledTask`, `/End`)
the whole task tree ends, but after an observed wrapper exit (including a non-zero exit) the job is
disarmed first, so processes a daemon deliberately leaves running survive a normal exit or
self-restart. The diagnostic log records launcher version, stage, wrapper PID and creation time,
Win32 error and wrapper exit — never environment values.

Installs copy the packaged launcher (located as described in
[Binary-safe runtime](binary-runtime.md)) into the content-named task directory after PE
validation (x64, PE32+, GUI subsystem, provenance marker) and before any stop or registration. A
running launcher is never replaced in place, and a different build gets a new directory. Relay host
and stack self-host upgrades run the same asset preflight before they stop the current service.
Supported stop accepts only the expected native action for that task, or the exact legacy
PowerShell action, and refuses any other registered action. A task still registered with the legacy
action keeps working for start, stop and restart, and service status reports it as a launcher
upgrade (`windowsLauncherUpgradeNeeded`), which doctor and background-service repair treat as needing
a reinstall. Only `install` rewrites the action and verifies it afterwards; start/restart drift
refresh rewrites the wrapper but never the task action. CLI self-update repairs a discovered legacy
user task through that installer before its version-proven restart. It preserves the definition's
autostart and Desktop ownership, and preserves an external CLI command. A custom command prefix
that the installer cannot represent is left unchanged with a warning. SYSTEM tasks still use the
PowerShell action.

### Desktop control of the background service

Desktop settings carries **one** login-start switch (R16 b). **Stay reachable in the background** is the
*installed service* (`useDesktopBackgroundServiceAutostart.ts`), and it changes what this computer does
when nobody is signed in at it. Its subtitle says so plainly, because turning it off trades away the
capability Happier exists for: with it off, phone and browser cannot reach this computer once the app
quits. The desktop app's own login item is no longer a separate setting: it **follows** this one
(`src-tauri/src/autostart.rs`, the only writer) — on `at-login` the app starts at login in menu-bar mode
(`--menu-bar`: tray only, no window, no web UI), on `on-demand` it has no login item, and while the mode
is unknown the login item is left as it is. A login item written by an earlier version (no arguments)
is rewritten with `--menu-bar` the first time the setting is seen on. Debug builds never write it.

An app update still opens the main window after a login start. The native updater writes
`updater-relaunch.json` beside `tray-state.json` before calling the platform installer, because
the Windows updater exits inside that call. The file records `{ "fromVersion": "<app version>" }`;
startup consumes and deletes it before window registration, overriding `--menu-bar` only when
the running version differs. Failed installs clear the file and retain the downloaded package
for Retry; malformed or same-version intent never turns a normal login start into a window.

Both directions go through the CLI that owns the service definition, sequenced by two hsetup kinds
that extend the existing `daemon.service.*` family (`apps/bootstrap/src/systemTasks/kinds/daemonService.ts`):

| Kind | CLI command | Proof |
| --- | --- | --- |
| `daemon.service.autostart.set.v1` | `happier daemon service install --autostart=<at-login\|on-demand> --json` | Re-reads `service.autostart`; a CLI that cannot report it fails as `daemon_service_autostart_unsupported`. |
| `daemon.service.stop.v1` | `happier daemon service stop --json` | Re-reads status; a still-running daemon fails as `daemon_service_still_running`. |
| `daemon.service.start.v1` / `daemon.service.stop.v1` with `relayUrl` | the same command, scoped to the one service serving that relay | The tray's per-relay rows (R16 c): only that service is touched; a pinned service the user set up fails as `service_user_owned`, a relay nothing here serves as `daemon_service_not_found`. |

Neither kind restates a platform rule — the CLI owns every one of them (INV9) — and neither trusts
a command's own success.

With the service installed `on-demand`, the app stops it as it quits. The main window never closes (it hides
to the tray), so "the app closed" is the app *exiting*, which happens once and never per window.
`src-tauri/src/shutdown.rs` holds that exit exactly once and hands the decision to the webview,
which is the only place that knows what is running here.
`apps/ui/sources/setup/resolveDesktopCloseDaemonDecision.ts` decides: a service that starts at login
keeps running **and so does the tray** — the webview answers `desktop_finish_shutdown({ outcome:
'menuBar' })` and the app drops every window and the web UI (and, on macOS, its Dock icon) but keeps a
tray-only process (menu-bar mode, `src-tauri/src/menu_bar.rs`); an unknown mode quits outright and
touches nothing; otherwise active agent sessions **on this computer** turn the stop into a question,
and without them every desktop-managed service stops silently. The app sees only the sessions of the
daemon serving its own relay, so the stop is put as a question without claiming sessions whenever
that is not every service it would end: the status producer's `runningManagedServiceCount` is
unknown or counts a running managed service beyond that one (a relay's own "Connect … too" service).
The setting quit follows — like Settings' toggle and the tray's check item — is the producer's
`managedServiceAutostart` (the common mode of every managed service; unknown when they disagree),
never the default-following service's own. The tray's second Quit, **Stop
background services and quit**, carries `{ stopServices: true }` with the same one handoff and stops
them whatever the setting says (still asking when sessions run or cannot be seen). "Leave it running" on
that question keeps the tray when the services start at login. A stop that fails is never swallowed:
the webview shows the window, says so with bootstrap's reason, and answers `menuBar`, so the process
stays in the tray with the services visible and the quit can be retried. A quit before this app open
has read the setting uses the native side's last known login-start setting, which the handoff
carries as `startAtLogin` (kept in `tray-state.json` across launches; `null` only when no setting was
ever observed): on keeps the tray and touches nothing; off owes the stop, which — nothing read yet,
so no session visible — is asked about before anything stops. The asymmetry is deliberate — leaving the
daemon running costs nothing the user did not already have, while stopping it can end in-flight
agent work — so the service is only ever stopped by an answer that was actually reached. A force
quit, an OS shutdown or a logout that kills the app part-way through leaves it running, and an
update relaunch never asks at all. Nothing waits on a timer: a quit the webview cannot finish is
finished by pressing Quit again.

When a native system task is in flight, the desktop shell defers Quit until the task store is
idle, then runs the same shutdown policy with the original request. A tray status refresh can
briefly defer Quit without showing a setup error or requiring another click. An executor's final
result is insufficient to resume Quit until the child has exited.

**Which quit gestures reach the handoff.** Only `app.exit` produces `RunEvent::ExitRequested`, so a
quit reaches the handoff exactly when it goes through a menu item this app owns. Two menus do, and
both route through one global menu-event router (`src-tauri/src/menu.rs`), registered once at the app
level because muda delivers every menu's events on a single channel — registering it per menu would
call `app.exit` twice for one Quit and the second exit would find the handoff already used:

| Gesture | Platforms | Reaches the handoff |
| --- | --- | --- |
| Tray → **Quit Happier** | macOS, Windows, Linux | Yes |
| App menu → **Quit Happier** / Cmd+Q | macOS | Yes |
| Window close / Alt+F4 / titlebar X | all | No quit at all — the main window hides; the tray brings it back |
| Dock → Quit, OS logout, OS shutdown, force quit | macOS | **No** |
| Taskbar → Close window, session end | Windows | **No** |

On macOS the app builds its own menu rather than using tauri's default, because that default ends in
muda's *predefined* Quit whose action is the native `terminate:` — it emits no menu event and offers
no `prevent_exit`, so it would skip the handoff entirely. The app menu mirrors tauri's default item
for item (About, Services, Hide, Edit, View, Window, Help, keeping tauri's own Window/Help submenu ids
so macOS still gets the window list and Help search) and replaces only Quit. Windows and Linux get no
app menu from tauri at all, which is why the tray is not optional there: it is both their only Quit
and their only way to reopen a window that close merely hid. The tray itself is only the Happier
mark, with no title and no status colour: a template image on macOS, and on Windows and Linux the
full-colour mark on a light tray or a white silhouette on a dark one (Windows reads the taskbar's
system mode, Linux the settings portal's `color-scheme`, unknown meaning dark); clicking it on any
platform opens its menu, built by one native builder (`src-tauri/src/tray/model.rs`
`build_menu_entries`) from one model whatever fed it:

- the title and, while the web UI runs, its status line (`label · detail` from `buildDesktopTrayState`);
- one row per background service on this computer (every relay, `listThisComputerRelayRows` — the same
  rows, in the same words, as the connection popover and Settings › This computer: Connected /
  Offline / Needs attention, a status dot — a text mark on Linux, whose AppIndicator menus draw no item
  images — and long names shortened in the middle). A desktop-managed service's submenu offers Open in
  Happier, Start or Restart, and Stop (confirmed natively: complete session visibility is not proven); a
  service the user set up is shown read-only. Restart is the existing stop then the existing start;
  a pushed app-relay row's optional `activeSessionCount` adds the localized `labels.sessions`
  template (`Sessions: {count}`), including zero; absent/null makes no session-count claim;
- Open Happier (⌘O), the Updates item when there is one, Settings… (⌘,), the **Start at login** check
  item (the same login-start setting, through `daemon.service.autostart.set.v1`), then **Quit Happier**
  (⌘Q) and **Quit Happier (close background services)**.
  Tray Quit, service mutations and the login toggle are disabled while a native service action runs.

The web UI pushes its localized labels (U14), its rows, the setting and the status task's params
(`desktop_set_tray_state`); the native side persists labels, params, the Updates item and relay names
in `tray-state.json` under the app data dir, so menu-bar mode — including a login start that never ran a
web UI this session — speaks the app's language (English where a label is missing) and can read
`daemon.service.status.v1` through hsetup itself. It reads only while tray-only: on the pointer
reaching or pressing the icon (macOS, Windows; throttled to one read per 15 s) and on a 60 s timer on
Linux, which reports neither; an action's own re-read is never throttled. With the main webview
present, the same pointer callback emits `desktop_tray_refresh_requested` with
`{ "trigger": "tray-pointer" }` to that window, gated by the same native-owned 15 s interval and
last-refresh timestamp as pointer-triggered native reads. Native owns that admission; the matching
embedded UI must not duplicate it. The web UI answers through its existing inspection owner
(`desktopSetupCoordinator.refreshOnTrayPointer`), where an already-running inspection provides
the result. A row's
**Open in Happier** picks that relay through `selectRelayDirectly`, registering it through the
profile owner (`upsertServerProfile`) first when the app has not saved it. The rows themselves have one owner: bootstrap's
`listThisComputerServiceRows` puts them in the `daemon.service.status.v1` result (`serviceRows`: relay,
state against that relay's own account, desktop-managed or user-owned, allowed actions); the web UI
re-judges only its own relay against the app's account, and the tray renders rows as received. A failed
service-inventory list leaves readable rows visible with no actions, because an unknown pin may
own that relay. CLI `daemon status --all` uses the shared serving selector and reports named
unreadable-definition failures rather than treating read errors as absent installations. A failed
read or action is said in the menu itself (a `⚠` row, retried on the next pointer event), never only
in a log. A second launch (`tauri-plugin-single-instance`, first plugin) opens the running app's window
through the same path as macOS reopen; the login item firing again (`--menu-bar`) is ignored. A
service the desktop installs (default-following or pinned) names the app in its launchd plist
(`AssociatedBundleIdentifiers`, from `HAPPIER_DAEMON_SERVICE_BUNDLE_ID`, which bootstrap passes on
every desktop `service install`, the CLI reads only on install and keeps on every rewrite, and a
terminal install never sets) so macOS Login Items shows Happier; it does not change `managedBy`.
**Open Happier** rebuilds the main window
from its `tauri.conf.json` entry (`"create": false`: the app creates it at start unless launched with
`--menu-bar`) and restores the regular activation policy. Destroying the last window raises an
implicit exit request, which menu-bar mode holds; only an explicit Quit ends the tray process, and it
follows the one login-start setting (D11-1): **on**, it leaves every service running — they and the
tray come back at the next login; **off**, it stops every desktop-managed service first, through the
same confirmed path as **Quit Happier (close background services)**, and a stop that fails keeps the tray
alive with the failure shown so it can be retried; **unknown**, it leaves every service as it is. Once
the setting is known the item says which it will do (*Quit Happier (keep background services
running)* / *Quit Happier and stop background services*); unknown, it is the plain *Quit Happier*.

The gestures marked **No** terminate the process without an `ExitRequested`, so the background service
is left exactly where it was — the same safe direction as a crash, and the reason the handoff never
stops the service on a path it cannot confirm. An `on-demand` service left running that way is stopped
by the next in-app quit, `happier daemon service stop`, or the settings control.

### Desktop main-window chrome (development)

Current development source keeps compact integrated window controls in the left sidebar by
default on Windows and Linux; macOS keeps its native traffic lights. Windows users can opt into
**Use Windows title bar** in desktop settings to show the standard Windows frame and controls.
The native policy in `apps/ui/src-tauri/src/window_chrome.rs` owns both modes, and the UI derives
its controls and setting state from one shared policy read. If the read fails, desktop settings
offers **Retry** and shares the recovered policy with the controls and drag regions. Both modes
keep the same close-to-tray behavior: closing the main window hides it, and the tray reopens it.

The native preference owner, `window_chrome_preferences.rs`, stores the choice in the channel's
AppConfig directory at `window-state/main-window-chrome.json`. It loads before main-window
creation, and the same creation path applies the resolved decorations when the tray recreates
the window. Changing the setting applies the native frame immediately. A failed save retains the
applied runtime mode and exposes the persistence failure in settings so another change can retry.
This is unreleased development behavior; compatibility with ActualTitleButtons has not been tested.

On Windows and Linux, `window_frame.rs` owns the main window's remembered physical position,
inner size and maximized state in `window-state/main-window-frame.json`. One app-lifetime tracker
survives tray-driven window recreation, debounces changes and flushes pending state on destruction,
actual app exit and Windows updater installation. Failed writes remain pending for the next flush.
Controls and persistence share the chrome owner's native presentation-state read; Linux uses
current GDK flags so stale GTK/Tao flags cannot classify maximized geometry as normal.
Minimized and fullscreen geometry does not replace the last normal frame. Restoration rejects
frames without reachable title-bar space on a connected monitor; Linux Wayland does not support
restoring window position.
macOS continues to use its native frame autosave. This persistence is development-only.

### What may repoint this computer's daemon

Moving an already-configured background service to a different relay originates from the **direct
Relay/Home action** and nowhere else. The user's durable selection target cannot carry that
meaning — it names their *default* relay, so any navigation-, notification-, deep-link-, voice- or
focus-driven server change that lands back on it is indistinguishable from the user choosing it.
So every direct choice goes through one operation, `selectRelayDirectly`
(`apps/ui/sources/setup/directRelaySelectionIntent.ts`), which records a one-shot in-memory intent
and then switches the connection. Its callers are the connection status control's relay pick, the onboarding `/setup`
saved-relay pick and custom-relay add, and Settings › Server's profile pick, Add (including a notification-prefilled form the person submits)
and confirmed Reset. The desktop setup lifecycle spends that intent exactly once — after the sign-in
detour when the chosen relay is signed out. Nothing is persisted: an unconsumed intent is simply
forgotten when the app run ends. Deep-link auto-add, notification routing, voice and session
navigation keep the raw switch and record nothing, and so does group selection — a group names
several relays and cannot name one daemon target.

A relay change is not the only move: a daemon validated for a **different account** than the one
the app is on now loses this computer when the executor claims it with `--replace-existing`, whoever
set it up — the app's own service, a manual daemon, or a CLI signed in from a terminal with no
service at all. So an account move always asks, names both accounts, and says the other account will
no longer reach this computer; it is measured against the app's **current** account (signing out of
A and into C in one run still asks), and it is asked on an explicit "Connect this computer here" too
(`desktopSetupCoordinator.startSetup`). The executor is the enforcement point: **before any write** (before `server set` and
PATH exposure) it reads `auth status` for the target relay's saved credentials — the ones
`--replace-existing` would replace — through the same `target` invocation as the dry-run (the CLI resolves
the persisted profile matching `HAPPIER_SERVER_URL` and its credential directory), and when they are
validated for another account (`setupReplacesValidatedAccount`,
`@happier-dev/protocol`, the one rule the app's early question also uses) it asks through the
`setup.accountConsent` prompt, answered by the app's one account question, and stops with
`account_consent_declined` when kept — the terminal's relay, credentials and service are untouched.
If the credentials read after `server set` belong to yet another account (signed in meanwhile), it
stops with `account_changed_during_setup` before pairing. That covers every fact the app could not see before the run:
an ambient read the relay did not answer (the coordinator also re-reads such facts before deciding),
a terminal signed in again since, or saved credentials of another relay. When the app already asked,
the run carries `replaceAccountId` for exactly that account, so only a different account is asked
again. The relay decision (`relayReconciliationConsent.ts`) is silent
only when the current facts prove the service is the app's own **default-following** installation,
sitting where the app last put it; its question names both relay hosts. A `pinned` service, or one
whose `targetMode` is UNKNOWN, is asked about — and the device-local "always move my
default-following service" preference cannot reach past either, nor past any account move.

**One daemon per relay ("Connect to {relay} too").** A computer may serve several relays, one
background service per relay (`happier daemon service list --json` / `daemon status --all`).

- **Inspection.** The ambient `daemon.service.status.v1` read reports, beside the default-following
  service's facts, `pinnedServices: { complete, coexistence, services[], unreadable[] }`: each pinned service of
  this Happier home and ring, with `managedBy`. Each service is read through the same
  `daemon status --json` owner, scoped to that service by `HAPPIER_ACTIVE_SERVER_ID`,
  `HAPPIER_SERVER_URL`, `HAPPIER_DAEMON_SERVICE_TARGET_MODE=pinned` and
  `HAPPIER_DAEMON_SERVICE_INSTANCE_ID`.
  - Readable services are reported even without `pinnedServiceCoexistence`. `coexistence` exposes
    that capability only for offering/executing Connect too. `complete` is the single inventory
    completeness signal; a failed list returns an incomplete report, never "none".
  - One unreadable service is kept by name and marks the list incomplete; it is never erased and
    never read as "none".
  - The status owner also reports `runningManagedServiceCount` and `managedServiceAutostart`
    across the installed default-following service and every desktop-managed pin, before relay-row
    deduplication. The count includes each running target even when a pin hides the default's row;
    a known empty managed inventory is zero. The mode is known only for a nonempty inventory whose
    managed targets all declare the same mode, including stopped targets. Failed listing or an
    unreadable managed target makes both aggregates null; mixed/unknown modes make only the mode
    null. User-owned pins affect neither aggregate, even when unreadable. Per-service facts remain
    unchanged. UI consumers must use these aggregates for the global setting and quit visibility,
    treating missing fields as unknown; they must not reconstruct them from relay rows.
  - The CLI discovery owner classifies enumeration failures as `service_inventory_unavailable`,
    with a named diagnostic and the underlying OS error as its cause. Startup preflight, service
    install and self-update restart planning consume this same failure; only a missing directory
    (`ENOENT`) proves an empty inventory.
- **One selector.** `packages/cli-common/src/service/serving.ts#resolveServingThisComputerService`
  selects the eligible installed pin first, otherwise the available default-following service
  on that relay. Bootstrap's status rows and relay-targeted actions, and CLI relay-selection
  follow-up, consume it. Bootstrap supplies status/URL eligibility; CLI supplies its already
  relay-scoped installed inventory and retains its distinct multi-service conflict checks.
  `serviceRows[].serving` is the sole selected-target field.
  Row actions share the executor's installed/authentication prerequisites: a selected pin whose
  status reports no installation remains the serving pin but offers no action, and an
  unauthenticated installed service offers no Start/Restart (Stop remains possible when online).
  Rows deduplicate through the canonical comparable key using `comparableKeyOrNull`; a malformed
  relay URL is omitted rather than failing valid rows. The UI's `resolveThisComputerService`
  consumes that designation for readiness, the readiness proof, the move question, drift and
  Updates, row-first and with no filter of its own (a listed pin whose status says it is not
  installed is still that relay's service); a relay whose pin is listed as unreadable resolves to
  unknown, and the UI's list of this computer's services (quiet start, relay removal) is the rows.
  An unreadable or user-owned pinned winner never falls through to a default service.
- **One relay-state projection.** `resolveThisComputerRelayState` puts each relay row in one of
  three states: connected, set up but offline, or needs attention.
- **The question (N1).** A move that would take this computer's service off a relay it serves is
  always asked (Move / Connect … too / Keep), unless "Always move" was chosen. This holds for a
  direct pick, for a sign-in after adding a relay, and for an explicit "Connect this computer here".
  A move is silent only when nothing is taken off a served relay (a first setup, the same relay).
  An incomplete pinned list is never moved on silently, even under "Always move" (N5).
- **The offer.** **Connect to {relay} too** appears only when the capability is present, the list
  is complete, and the default-following service is installed on another relay.
- **Executor guards (N4/N5).** The executor reads its own CLI's list before the service preview.
  - A run that changes relay or installs pinned and cannot list services fails with
    `service_inventory_unavailable`; a same-relay default-following converge proceeds.
  - A pinned run on a CLI without `pinnedServiceCoexistence` fails with `cli_capability_missing`.
  - A default-following run whose target relay already has a listed pinned service here (readable
    or not) fails with `relay_has_own_service` before `server set`.
  - The status read reports any failed list as an incomplete, empty inventory, never `null`.
- **The executor.** The answer runs `setup.thisComputer.v1` with `serviceTargetMode: pinned`, which
  performs every step except `server set`.
  - After consent, the relay gets one saved CLI profile, reused or added with
    `server add … --no-use`, never selected. Every later command is pinned to that profile id, so
    `--all` paths and a later `server use` of the URL see the same identity.
  - The install stamps the definition `HAPPIER_DAEMON_SERVICE_MANAGED_BY=desktop`.
  - The persisted selection and the default-following service are untouched.
- **Only desktop-managed services are driven.** Only `managedBy: desktop` pinned services are
  started, stopped or given a login-start mode by the app. A pinned service the user set up is shown
  in "this computer" status but never driven: the move policy returns `leave_user_service` and
  no relay convergence is launched for it. An explicit Settings CLI-choice action can still change
  this home's command line through the bounded `cliOnly` intent described above.
- **One login-start setting governs every app-managed service.**
  - A pinned service is installed with the default-following service's autostart mode.
  - `daemon.service.autostart.set.v1` and `daemon.service.stop.v1` act on each managed service and
    prove the result. One bootstrap helper enumerates targets before mutation, attempts and
    re-reads each even after a failed command, then reports all unconfirmed named failures. A
    re-read proving the requested state confirms success despite a command error. Unreadable managed
    services are named with `pinned_services_unknown`; a missing default service does not block
    a pinned service's login-start setting.
  - `daemon.service.start.v1` starts each target independently and returns per-target outcomes. A
    broken default service does not block the relay's own service.
  - The task fails when the default-following service failed and this run started nothing; an
    already-running service does not count as started (N3).
  - Settings › Start shows every failed target's reason.
  - The on-demand quit stops them all with no extra question; only the pre-existing sessions
    question remains.
  - The quiet start also runs for any stopped managed service. It never runs beside a setup run the
    coordinator is launching or running (`isSetupActive`).
- **Removing a relay in Settings.**
  - If a desktop-managed service serves the relay, the confirmation says this computer disconnects,
    and names running sessions when the app can see them.
  - On desktop, `daemon.service.relay.disconnect.v1` always runs, deciding from this computer's
    own inventory (N2); when nothing serves the relay it does nothing. It uninstalls the service
    (`daemon service uninstall --instance <id>`, proven by listing again) before any credential or
    profile is removed, and the removal stops if the uninstall fails.
  - When the app could not see every service here, the confirmation says this computer *may*
    disconnect.
  - R10-1: the disconnect resolves only an already-installed CLI and never acquires one. With no
    installed CLI, or one below the setup floor, there is nothing the app set up, so the relay is
    removed. When a CLI at the floor cannot list its services, the removal asks one explicit
    "Remove anyway" question, saying this computer's service for that relay may keep running. If
    the app knows its own service serves the relay, it keeps the relay.
  - A service the user set up is left in place and the confirmation says so.
- **CLI update.** `cli.update.v1` restarts and proves every running service daemon of this home and
  ring through the shared `planServiceDaemonsRestartAfterCliUpdate`. It names any relay service it
  could not read.

"Keep it as is" is remembered on this device for the daemon it was said about — its relay and
validated account — through the same device-local settings owner as "always move". While the daemon
still has that identity, relaunches and later reconciliations neither ask again nor show the setup
panel; the drift card ("Connect this computer here") is the way back. A daemon that moves or signs
in as someone else is a new question.

Every blocked setup state also offers **Continue without this computer**: the panel steps aside
through the same decline path a "keep" answer takes, nothing claims ready, and the next launch tries
again. A stopped service that is otherwise the app's own — on-demand after the last quit, or at-login
and stopped by something else — gets the same quiet start with nothing on screen; only a service
that still does not converge afterwards reaches the executor.

### Desktop setup never blocks the app

After sign-in, and on every relaunch, the desktop app opens straight away. Setting up this computer
runs beside it and never holds accounts, other machines, sessions or settings behind it.

- **One lifecycle, at the shell.** `DesktopLocalSetupRuntime` (`apps/ui/sources/setup/`) is mounted
  once by the root layout for an authenticated desktop window (never in the pet overlay, never
  before sign-in). It drives `useDesktopLocalSetupGate` — inspection, the quiet start,
  reconciliation, the executor and the readiness proof — whichever route the app opened on, so a
  cold deep link into a session or Settings gets the same app-open work as the Home. Sign-out
  unmounts it.
- **Presentation on the Home.** `DesktopLocalSetupPanel` presents the setup surface (the setup
  mark, one status sentence, Retry or Update, Continue without this computer, Details) as a blurred
  veil over the Home content area only. The sidebar, header chrome, navigation and every other
  route stay usable, and "Continue without this computer" takes the veil away for this run. It owns
  no state: leaving the Home never pauses setup, and returning shows the same run. It never takes
  keyboard focus; its sentence is announced through a polite live region.
- **Consent** is asked by the operation that needs it, as the existing focused alerts; declining
  leaves the daemon untouched and the app usable.
- **Fails closed.** Readiness still needs converged facts and one successful read-only machine RPC.
  Until then this computer is not declared ready, and the panel says why. A failed first setup is
  never silently optional: the panel stays, and setup runs again on the next launch.
- Starting a session on this computer before it is ready uses the existing entry: with no machine,
  `/new` shows the getting-started guidance whose "Set up this computer" opens
  Settings › This computer.

## Local state and configuration

```mermaid
graph LR
    subgraph "~/.happier"
        direction TB
        settings["settings.json<br/><i>profile, onboarding</i>"]
        access["access.key<br/><i>encryption keys</i>"]
        daemon["daemon.state.json<br/><i>PID, port, version</i>"]
        logs["logs/<br/><i>CLI/daemon logs</i>"]
    end

    subgraph "Environment Overrides"
        direction TB
        E1[HAPPIER_HOME_DIR]
        E2[HAPPIER_SERVER_URL]
        E3[HAPPIER_WEBAPP_URL]
        E4[HAPPIER_VARIANT]
        E5[HAPPIER_EXPERIMENTAL]
        E6[HAPPIER_DISABLE_CAFFEINATE]
    end

    E1 -.-> settings & access & daemon & logs
```

Local state lives under `~/.happier` (or `HAPPIER_HOME_DIR`):
- `settings.json`: onboarding and profile settings (validated/migrated).
- `access.key`: local key material for encryption/auth.
- `daemon.state.json`: daemon PID + control port + version.
- `logs/`: CLI/daemon logs.

In development source, settings reads and updates share the parser, migrations,
and derived-field normalization in `persistence.ts`. Read-only `readSettings()`
callers retain a warning and defaults when loading fails. Under the settings
lock, `updateSettings()` uses that same loader without the fallback: only an
`ENOENT` from reading the file permits initialization from defaults. Other read,
parse, and migration errors reject before the updater or temporary write runs,
preserving the existing file and releasing the lock. Repair invalid JSON or retry
after a file lock clears before updating again. The persisted schema and existing
atomic-write/rename retry policy are unchanged; this is not a released guarantee.

In current development source, protected local files and MCP runtime
configuration use the shared Windows ACL boundary in
`packages/cli-common/src/fs/windowsProtectedAcl.ts`. It grants only the current
user and SYSTEM access and verifies the resulting ACL. Its PowerShell children
use the selected Windows PowerShell installation's own modules, with a
child-only `PSModulePath`; the launching shell's environment stays unchanged.
Both ACL scripts terminate on errors, and malformed inspection output retains
bounded stderr diagnostics without including stdout.

Configuration lives in `src/configuration.ts`:
- `HAPPIER_SERVER_URL` and `HAPPIER_WEBAPP_URL` override defaults.
- `HAPPIER_VARIANT`, `HAPPIER_EXPERIMENTAL`, `HAPPIER_DISABLE_CAFFEINATE` control behavior.

### Connected Agent storage (0.2 development)

The connected-services materialization owner resolves durable account or pool
homes through the existing home resolver and updates their managed files in
place. Claude and Codex use account/pool homes; Antigravity uses the selected
member's account home and retains restart-based switching. Shared state uses the
existing state-sharing descriptor; isolated state stays local to that binding.
Antigravity's isolated-state policy still refuses continuation across different
accounts, including a pool rotation; the storage change does not relax it.
Configuration inheritance remains a separate policy. Discovery probes and other
temporary materializers retain disposable roots.

For an interactive Gemini session using native authentication, each ACP launch
gets private settings and its own project registry. On an orderly stop,
Happier waits for the ACP child to close and saves the matching conversation
journal in protected local state. Before resume, the Gemini journal importer
restores that file into the new private launch home. The checkpoint is consumed
once Gemini opens the same conversation, so an abrupt stop cannot resume an
older copy. This handoff is local to the same Happier session and native profile
home. Standalone Gemini keeps its own history. Happier delivers MCP servers
through ACP and leaves native MCP OAuth grants in the source home.
Connected-service Gemini sessions and execution runs use disposable ACP homes.
For connected resume, the same importer stages the exact conversation from the
verified materialized home into the private launch. Direct ACP loads and the
interactive replay-capture path use the same journal handoff.

Direct linking recovers a connected-service runtime snapshot only from a marker
for the same Agent and native conversation. A matching working directory does
not authorize borrowing another Session's binding or materialization identity,
including when refreshing an existing link. Exact-conversation recovery remains
valid across working-directory changes. Historical identities are retained:
their stored shape does not identify a donor, so linking does not blindly remint
them or move private state.

When isolated history is imported into shared state and the same file already
exists with different bytes, the existing importer preserves the destination
and saves the incoming version under a `.happier-import-*` name. This preserves
both versions but does not merge divergent conversations or make the incoming
version authoritative at the original path. In particular, switching Antigravity
to shared state is not conflict resolution for an already-diverged conversation.

Resume preparation imports declared state from the previous root through the
existing preservation owner. Legacy per-session roots may contribute their
declared private state; moving an isolated Codex conversation between durable
account homes imports only that resumed conversation, not the other account's
history or memories. Adoption alone does not authorize deletion. Legacy
Run cleanup requires explicit ephemeral retention; resumable and unidentified
hashed roots are kept. The cleanup scheduler checks actual runtime registrations
before deleting live Run homes, including pending cleanup after release. Session
reference lookup remains current-server scoped; retaining an unidentified root
does not establish that its original Run can resume. Both ordinary and archived
Session references protect retained history; an unreadable or incomplete listing
defers deletion rather than supplying partial deletion authority.

Managed Codex app-server startup records the account whose access token was
actually applied. Connected-account reset-credit reads use the daemon's current
selection, not the launch home's credential; native sessions use their native
home's auth store without invoking the connected-account refresh bridge.
The daemon prepares managed credential projections;
live runtime application verifies that preparation without becoming another file
writer. Refresh distribution checks pool generation and credential revision
inside the existing materialization lock.

Same-account quota fan-out reads effective pool bindings from the runtime
registry for both the reporting session and its siblings. Exact application
adoption updates those bindings even when launch selections were absent or
older. A provider-observed account change alone leaves its applied generation
unknown; launch selections cannot restore that proof. Same-account candidate
proof fails closed for unknown or mismatched generations. Committed pool
convergence remains with the existing generation consumer and does not depend
on the number of same-account candidates.

Execution-run isolation no longer assigns private XDG cache, data or state
directories. User-configured locations and ordinary tool caches are preserved,
while inherited connected-service authentication is still scrubbed. Account
selection, pool cutover, refresh and recovery remain with their existing owners.

The isolation bundle (`src/runtime/isolation/resolveBackendIsolationBundle.ts`,
built in `createExecutionRunBackend`) is the one owner of helper isolation.
Every one-off helper reaches it with `retentionPolicy: 'ephemeral'`: memory
hints and replay summaries as execution runs, and commit messages
(`ephemeral.task.run`) with scope `ephemeral_task`, which keeps the session's
own connected account instead of scrubbing it. A backend contributes through
`resolveIsolation` on its execution-run registry descriptor: it may add env and
cleanup. After an ephemeral run's backend is disposed, the bundle cleanup
receives the native session ids the run opened. Antigravity deletes the helper
conversation; the helper runs with the profile's global hooks and MCP servers,
like every Antigravity session of that account. Configured custom ACP backends
return before the bundle and have no contribution.

## API client architecture

```mermaid
graph TB
    subgraph "API Clients"
        Base[ApiClient]
        Session[ApiSessionClient]
        Machine[ApiMachineClient]
        Encrypt[encryption.ts]
    end

    subgraph "Server"
        HTTP[HTTP API]
        Socket[Socket.IO]
    end

    Base --> |POST /v1/sessions| HTTP
    Base --> |POST /v1/machines| HTTP

    Session --> |session-scoped| Socket
    Machine --> |machine-scoped| Socket

    Encrypt --> Base & Session & Machine
```

### HTTP
`ApiClient` (`src/api/api.ts`) handles:
- Session creation (`POST /v1/sessions`) with encrypted metadata/state.
- Machine registration (`POST /v1/machines`) with encrypted metadata/daemon state.
- Other CRUD actions through `ApiSessionClient` and `ApiMachineClient`.

### WebSocket

```mermaid
graph LR
    subgraph "ApiSessionClient"
        S_In[Receive: update]
        S_Out[Emit: message, update-metadata,<br/>update-state, session-alive, usage-report]
    end

    subgraph "ApiMachineClient"
        M_In[Receive: machine updates]
        M_Out[Emit: machine-alive,<br/>update metadata/state]
    end

    Server((Socket.IO)) --> S_In & M_In
    S_Out & M_Out --> Server
```

`ApiSessionClient` (`src/api/apiSession.ts`) connects to Socket.IO as a **session-scoped** client:
- Receives `update` events and decrypts message content.
- Emits `message`, `update-metadata`, `update-state`, `session-alive`, and `usage-report`.

`ApiMachineClient` (`src/api/apiMachine.ts`) connects as a **machine-scoped** client:
- Sends `machine-alive` heartbeats.
- Updates machine metadata/daemon state with optimistic concurrency.
- Receives machine updates and merges them locally.

### Encryption

```mermaid
flowchart LR
    subgraph "Client-side"
        Plain[Plaintext Data]
        Encrypt[encryption.ts]
        B64[Base64 Encoded]
    end

    Plain --> |encrypt| Encrypt --> B64 --> |send| Server[(Server)]
    Server --> |receive| B64 --> |decrypt| Encrypt --> Plain

    style Plain fill:#e8f5e9
    style B64 fill:#fff3e0
```

The CLI encrypts client content before it leaves the machine using `src/api/encryption.ts`.
- Session metadata, agent state, messages, machine state, artifacts, and KV values are encrypted client-side.
- On-wire encoding is base64; see `encryption.md`.

## Terminal hosting (development)

Terminal hosting selects where an existing interactive session runs; it does not
create another Happier session registry. Happier continues to own session identity,
provider configuration, transcript ingestion, permissions, and recovery. The host
owns the terminal process and screen. `terminal/attachment` persists their association
and dispatches attach, stop, and host disposition.

Zellij command panes inherit the native server's environment. The Zellij adapter
therefore passes the same launch environment when creating the server and submitting
the command, including foreground creation where supported. Launch-only passthrough
values remain in the process environment rather than the one-shot launch-spec file.
Claude's existing spawn owner disables prompt suggestions through that environment;
the readiness parser continues to protect genuine user drafts.

Terminal-host setup failures keep the released `SPAWN_FAILED` result and attach optional,
protocol-owned `terminal_host_unavailable` detail. Missing supported Herdr/Zellij/agent-manager
installations and an unsupported running Herdr server are setup failures, not provider
errors or automatic retry instructions. agent-manager publishes no availability capability,
so the daemon checks for agent-manager 0.50.0 or newer before it starts any agent-manager
presentation and refuses it on native Windows. The creation UI explains installation/update or
host selection and retains the draft. Other startup failures keep their existing classification.

The daemon resolves presentation through provider-owned launch hooks before choosing
a terminal host. Runtimes with a real terminal surface can open in tmux, zellij,
Herdr, or agent-manager; headless ACP runtimes do not acquire a synthetic TUI.
agent-manager follows the Zellij presentation: each Happier terminal is its own
agent-manager row, and `happier attach` opens that row's tmux session on
agent-manager's private server, because agent-manager has no attach command. Codex App Server and
OpenCode server open their native TUI against the existing provider session rather
than starting another provider conversation. Hosted and ordinary runners share
daemon registration and webhook completion. The common owner binds the reported
session before waking its existing pending queue and clears stale Stop state when
an explicit resume is accepted. Automatic recovery is a new launch attempt, so it
does not reuse the original caller's already accepted request nonce.
In development source, Claude unified-terminal startup leaves attachment persistence,
terminal binding, and host-failure reporting to its runtime, including deferred startup
after a server connection failure. The shared session initializer still reports the
session to the daemon; its temporary plain/requested-tmux launch metadata is not a
terminal fallback. Ordinary daemon tmux fallbacks retain their warning.
In development source, the Claude liveness monitor can prove native exit in an
independent host after matching a positive PID/argv observation to the actual
provider invocation and retaining its process-instance fingerprint. Foreground
omission is not exit evidence: a foreground job list is not a descendant census.
The existing process-custody reader qualifies death, then the existing lifecycle
owner reconciles provider tasks before expected or unexpected exit disposition.
Owned processes retain their IPC exit authority. Adopted hosts without the launch
invocation, shell shims, and unavailable identity observations remain unqualified.
Hosted clients of supported Codex App Server and OpenCode server runtimes use the same ownership:
their shared attached-terminal supervisor persists and reports the actual presenter.
In development source, the tmux host adapter uses the requested `TMUX_TMPDIR` for
host creation and records it in the attachment for subsequent control and attach.
The shared tmux spawn owner creates a missing socket root before contacting tmux;
passing the root only into the pane's environment would create the host on the
ambient server while recording a different attachment endpoint.
On macOS, a new Happier-owned tmux host defaults to a private socket root scoped
to the Happier installation and its executable path. An update can change the
path macOS uses for protected-folder grants while the previous tmux server is
still running. New hosts use the current executable's socket. Existing
attachments continue to use their recorded sockets, and explicit socket roots
and shared tmux sessions retain their selected server.
For these shared provider-attach runtimes, the hosted native TUI is optional:
`spawnHooks.resolveDaemonTerminalPresentation` keeps the controller headless,
and `createSharedProviderLocalControl.onTerminalExit` releases the local-control
projection. Closing the presenter leaves that controller remotely usable and
does not automatically recreate a pane. Terminal supervision retires the exact
optional attachment without treating its loss as controller death. An explicit
switch or attach can request a local client again; this is not a claim that every
cold host-restoration path has completed live validation.
Tmux terminal commands retain the exact owning session together with the window
ID. Window IDs survive window renames but are reused when the tmux server restarts;
a bare ID cannot establish recovered ownership. The shared liveness probe resolves
the complete target with `has-session` before reading pane fields, because
`display-message` may succeed with a different current pane for an absent window.
Recovery, prompt/control delivery, foreground attachment, and owned-window disposal
retain that same target rather than dropping the session name.

Detached tmux creation uses the configured session `default-size` when no client
is attached to that session. The shared tmux command owner reconciles the exact
created window instead of inheriting dimensions from clients of unrelated sessions
under tmux's `latest` sizing policy. It preserves inherited or explicit window
sizing policy so attaching a client still controls its geometry. An unsuccessful
geometry reconciliation is logged and does not retry a successful creation.
Terminal creation submission is distinct from confirmed readiness. A tmux creation
reply that cannot identify the accepted window does not authorize an ordinary-runner
fallback: only proven non-creation with complete cleanup permits that fallback.
Unconfirmed terminal creation retains its private launch inputs for the potentially
live runner. Positive non-creation or confirmed stop permits exact artifact cleanup;
missing files are idempotent, while other cleanup failures are recorded in the
default file log and remain distinguishable from successful cleanup.
The standalone launch asset emits a fixed stderr diagnostic if its file-log
destination is unavailable. Its reader may leave the exact native-startup receipt
for the controller; that verified companion is not a directory-cleanup failure.
Artifact cleanup failure does not change a completed native exit or replace the
original startup failure.
The webhook waiter is armed before asynchronous accepted-marker persistence;
host binding completes only after that persistence succeeds. An accepted runner
can already have a known session ID without being ready: nonce readiness remains
pending until the common finalization owner settles success or failure. Recovered
requests with no active startup finalizer recheck the accepted runner marker,
any required exact terminal attachment, and session RPC serviceability through
their existing owners. Those checks revalidate current custody after asynchronous reads; a known
session ID alone cannot admit a recovered launch. A pending lookup can reprove
readiness immediately after publication without extending its original retention
deadline. Completed success or failure remains authoritative.
All exit sources use the canonical child-exit owner: it preserves live-runner
promotion, reports an actual early exit to the existing waiter immediately, and
waits for the existing startup finalization promise before retiring its artifacts.
The report-marker producer also joins pending writes to the correlated tracked
session. Actual exit closes and drains that work before marker retirement;
wrapper promotion keeps the live runner's custody and transfers the existing
waiter's PID key. These associations are transient tracking state, not a persisted
lifecycle or another registry. They prevent delayed writes from recreating
artifacts after exit cleanup. Nonce HTTP resolution consumes the same
readiness owner; a seeded session ID alone is never readiness evidence.

Machine CLI authentication probes describe ambient credentials, not a session's
selected connected-service credentials. The shared UI local-control eligibility
owner treats ambient logout as inconclusive when the session has a valid connected
binding for its catalog provider. It does not infer that those credentials are
valid; the existing switch RPC and provider remain responsible for authentication.
Native-auth sessions retain the ambient logout restriction.

The UI projects live local control through `sessionLocalControl.ts`: persisted
agent state is not evidence of a current attachment after the runner becomes
inactive or terminal serviceability reports retirement/unavailability. Footer
state and control-switch eligibility consume that same projection, including
the legacy `controlledByUser` shape. Preserved-host Stop and recovery continue
to use the terminal-serviceability policy; they are not removed when live
control is unavailable.

OpenCode V2 applies session-scoped model, reasoning, and agent controls before
opening its native TUI, including before the first prompt. Controller-local and
standalone attachment use the same control synchronizer. Standalone attachment
asks the running session to prepare through the encrypted session RPC; preparation
checks the native session identity before and after synchronization. The controller
does not need its own TTY for this operation. Failed preparation does not launch
the native terminal. V1 keeps its existing attachment path; ACP does not register
native-attachment preparation. The runner alone publishes managed `localControl`
attachment and detach custody: an independent `happier attach` client neither
claims `canDetach` nor clears a runner-owned terminal when it exits. Shared native
clients and Happier remain simultaneously writable; this projection is not an
inventory of every external native client.

Cold Herdr restoration is a development-source exception to independent attachment.
When the shared controller survives a server restart, attach from the restored
recorded pane can submit its current terminal and native launcher identity to the
same strict preparation owner. The controller validates its own prior placement,
positive old-host absence, current pane, exact native conversation and endpoint,
and OS process custody before binding a borrowed attachment and publishing managed
status. A retired local descriptor is not required to survive: the absent path
uses the controller's authenticated retired placement snapshot. Detach retires the
exact native launcher tree and attachment, leaving the restored shell, pane, and
shared controller alive. Unsupported or refused admission cleans up the transient
native client without changing managed association. This does not make a recorded
public pane ID an identity authority or promote the restored shell to owned custody.

For a shared native session with a recorded terminal host, the public attach
command asks the existing session switch owner to restore its managed TUI before
opening or focusing that host. The switch is idempotent when already attached;
a rejected, malformed, or failed response does not count as successful attachment.
This orchestration is shared by all host dispatches, rather than implemented in
Herdr or the native launcher. Exclusive sessions and independent native attach
clients retain their separate existing paths.

Managed OpenCode affinity records the selected ready client's existing launch fingerprint
in the provider-owned runtime handle, without publishing its local URL or credential.
Owned terminal attachment takes its URL and fingerprint together from the ready runtime,
before background metadata publication. Standalone attachment and native forks carry
recorded affinity through both target and credential resolution; a newer retained record
at the same URL cannot substitute its credential. Missing, mismatched, or invalid recorded
affinity fails rather than selecting the caller's ambient server. A native fork rejected
before dispatch uses the existing failed-attempt outcome, not unsupported-strategy fallback.
Explicit server URLs retain their separate authority. Predecessor sessions without
recorded affinity retain their local-context fallback; this does not make every historical
unbound managed session attachable from a different launch context.
Native forks resolve the parent target through the same owner and retain its recognized
affinity in the child descriptor. Child launches keep the existing connected-service
inheritance; their actual runtime selection replaces the requested tuple. This does not
pin an old server across credential/configuration changes or transfer a machine-local
pool identity through cross-machine handoff.

The shared input consumer carries the prompt loop's metadata callback through each
idle wait, including when the runner supplies an existing consumer. This lets the
existing override synchronizers apply idle model, mode, and reasoning changes
without another prompt or a separate metadata watcher. An omitted callback preserves
the consumer's construction callback; an explicit null disables it for that wait.
Metadata notifications reconcile controls without granting Pending eligibility or
starting another message-materialization pass.

In the development CLI, the standard provider runner owns the pending Stop
operation and signal replacement. Its prompt loop joins that operation before
waiting for another input, so an interrupted turn can unwind while provider
cancellation finishes without repeatedly reading an aborted signal. Gemini's
runner applies the same rule through its own Stop lifecycle. Neither path uses
a retry interval to infer cancellation completion.

OpenCode's existing options publisher also refreshes model and mode inventories on
same-directory catalog update events and connection catch-up. A successful empty
inventory withdraws its choices; a failed discovery retains the last published
choices. This accommodates V2's initially empty plugin inventory without polling
or weakening validation against the server's current model inventory.

herdr-core (`hc`, the terminal server behind the Herdr app) is a separate runtime from the
Herdr terminal multiplexer: its API has terminals, labels and documents, not sessions,
workspaces and panes. It is therefore its own explicit host, `herdr_core`, owned by
`integrations/herdrCore`, and is never selected by `auto` or as a substitute for `herdr`.
The implementation follows herdr-core's published protocol (generation 1, from `hc schema`
and its `schema/README.md`, observed on `0.1.22`):

- `endpoint.ts` resolves the client socket by herdr-core's documented endpoint order
  (`HC_SOCKET`, `HC_TERMINAL_SOCKET` inside a terminal, then the directory selected for
  `HC_SESSION` using the runtime, per-user, and state directory rules). It checks for a
  socket only in that directory. It never starts a core. A missing socket fails launch closed
  with `installation_unavailable`. A core is admitted by the protocol generation and methods
  `hello` advertises, not by parsing a version.
- `client.ts` speaks JSON-RPC over that socket, one request per plain-mode connection.
  Literal input for runtime controls has no request method (`terminal.send` always submits and
  `terminal.keys` accepts only named keys), so it uses a framed attach stream at the terminal's
  current size and tags the bytes as `AUTOMATIC_INPUT` when negotiated, leaving herdr-core's
  human quiet period and draft detection untouched. The client checks the program identity
  in the attach reply and again after Core acknowledges detach, since detach can discard a
  queued exit notification.
- `adapter.ts` launches through the shared `terminalHost/launchSpec.ts` handoff (also used by
  Herdr and Agent Manager), so launch environment never
  crosses the host API. A herdr-core terminal starts in the core's environment, so the adapter
  refuses a `preparedLaunch` (an optional native client whose spec expects its host to supply
  the environment) as `not_started`. The adapter keeps the handoff when a launch error
  could have occurred after dispatch. Liveness, adoption, input and `happier attach`
  (`terminal/attachment/herdrCoreAttach.ts`) require a live process, the session label, and
  the managed runner's command, or, for a terminal-started session's own terminal (below),
  the root program it was adopted with. Herdr Core can restart a lost kept terminal as a shell
  with the same address and labels. Happier retires the attachment and leaves that shell available.
  `dispose` and `releaseEndedHost` act only on terminals Happier launched.
  Herdr Core keeps a
  finished terminal (its last screen and exit code) until it is removed, which tmux, zellij and
  Herdr panes do not, so the shared confirmed-dead retirement in
  `terminal/attachment/terminalHostDisposition.ts` calls the optional adapter hook
  `releaseEndedHost`; the herdr-core adapter removes the record only when it is finished and
  still describes the session's managed runner. A failure there is logged and never holds
  the retirement. Placement copies `herdr.space` from the live terminal
  whose folder most closely contains the session directory, the documented way for an
  `hc`-started terminal to opt into a space; the app's layout document is not read.
- Prompt delivery is one `terminal.send` under the shared prompt-submission owner and the
  prompt write budget. A `blocked` status (a permission or question dialog) is read before
  the write is authorized and defers with `permission_blocked`. The core holds a send while a
  person has an unsent draft (up to 60 s) and cancels it when the client disconnects (observed
  on `0.1.22`), so a send that outlives the budget is not delivered late.

The daemon hosts only the provider-presentation launch on this host (the Claude unified
terminal). `isTerminalPresentationHostable` in `daemon/spawnHooks.ts` refuses runner and
optional-client presentations with a spawn error instead of running them outside the selected
host; a provider with no terminal presentation starts headless, as with every other host. The
daemon also admits the running core before spawning the runner, resolving the socket from the
runner's environment (a session or profile environment can name another core), so a missing or
unsupported core is a spawn refusal (`terminal_host_unavailable`) and not a failure inside the
runner.

`runClaude` calls `terminal/runtime/inheritedHerdrCoreRuntime.ts` for sessions started from a
terminal with the unified runtime enabled and both input and output attached to a TTY. CLI
dispatch resolves classic Herdr panes, and the Core resolver preserves an existing terminal
mode. Other agent commands use their existing startup paths. The launch-origin parser checks
the provider's option arity before treating `--started-by` as a runner flag.
Herdr Core sets `HC_TERMINAL_ID` and `HC_TERMINAL_SOCKET` in every terminal, and programs
it did not start (a tmux server, for example) can inherit them, so adoption requires the core to
report the terminal live, its root program to be an OS ancestor of the process, and the runner to
hold that controlling terminal's foreground (`terminal/runtime/processAncestry.ts`, shared with native
client custody). An inherited shell and the runner have distinct job-control process groups. A process running in an
`hc` terminal cannot outlive the core that owns it, so a core that cannot be reached or admitted
means stale inherited variables: the command warns on the console and keeps the normal host. A
terminal that is gone, finished or not an ancestor is not adopted. The adopted identity's session
name is `adopted-<address>-<root pid>-<process group>` (`adoptedHerdrCoreSessionName`). The root PID
identifies where the session is displayed, and the process group controls the foreground viewer's
suspend and resume. Claude runs in Happier's private PTY. The existing PTY host adapter owns app
prompt delivery, controls, screen capture, and liveness. `launchForegroundPtyProcess` relays the
private PTY's input and output in the current terminal. Claude keeps the `HC_*` variables used for
its own status reports. The child startup receipt identifies the native client for the borrowed
attachment, and Stop retires that process before removing the attachment. The shell can be reused
after Claude exits. Session metadata records `terminal.herdrCore = { sessionName, socketPath, terminalId }`.
`happier attach` runs `hc attach` in the invoking terminal against the recorded Core socket for a
managed session. From inside that Core or for a borrowed attachment, it names the terminal to
switch to in Herdr.

Herdr-specific transport lives in `integrations/herdr`. In current development source, the socket client maps
Windows marker endpoints to Herdr's namespaced pipe address and preserves already-qualified pipe
names regardless of prefix casing. This transport correction does not enable Windows direct terminal
attach; the terminal-host resolver still refuses that mode.
The adapter uses direct argv
launch, styled screen capture, input, process inspection, and terminal attachment.
Runtime detection requires a stable Herdr release at or after `0.9.2`, and attach
and startup also verify the running server's version before using it.
In development source, Stop and liveness checks for an existing Herdr pane use the
recorded socket and terminal ID independently of executable detection.
In the development source, standalone Claude unified uses the default Herdr server,
matching `happier herdr`; recovery of a retained attachment keeps its recorded server namespace. Daemon
requests retain their explicitly selected namespace. Generated agent names label
the panes rather than creating separate Herdr servers.
Claude unified reuses the existing composer parser and prompt-submission verifier;
successful terminal writes are not provider acceptance acknowledgements.
The development parser recognizes Claude's bordered `↑ N more` composer viewport
when a small terminal hides the prompt marker. The parser accepts labels such as the
session name or `↓ N more` in the horizontal rules. A scrolled viewport requires an
`↑ N more` label delimited by rule glyphs in its top row. Submission verifies the visible
prompt text through that same parser, without requiring a terminal attachment or
resize; an unrelated visible draft remains protected.
In development source, normal and shell prompts share one active-input selection and
wrapped-text reader. Shell input is verification-only: it cannot make the terminal
ready for an ordinary message, and only a request starting with `!` can authorize
its submission. Blocking dialogs exclude shell verification.
Native bash-input records retain exact shell-request identity for Pending settlement.
A linked native local-command caveat and bash output complete the existing local-command
lifecycle; output without that caveat retains the provider's inference lifecycle.
Shell input and output remain visible in the transcript.
In development source, Claude prompt staging and consumption wait under the existing
session cancellation signal, rather than the terminal transport's write deadline.
An overloaded TUI can display a successful paste late. The shared terminal verifier
waits for that exact prompt before sending Enter once, and re-observes its consumption
without resubmitting. Individual transport commands retain their own timeouts.
The arbiter's existing accepted/retired delivery state also ends verification, so a
manual submission or cancelled Pending row cannot leave the injection waiting forever.
The Herdr client stages large text in sequential Unicode-safe requests within
Herdr's 1 MiB serialized JSON-line limit, including escape expansion and envelope
bytes. Submission still belongs to the existing verifier: it sends Enter only
after staging completes, and a partial failed write retains the existing
ambiguous-write result rather than replaying the prompt.

The development permission-mode controller verifies the current composer footer
before cycling modes. A clipped footer is unknown, rather than evidence of default
mode; historical mode text above the composer is not authoritative. Legacy mode
labels and compact HUD labels share that parser. If the footer is hidden by a short
terminal, control waits without cycling blindly; enlarging the terminal restores
verification through the existing retry path. Pending prompts still wait for their
required runtime configuration to be verified.

The development parser distinguishes Claude's automatic usage-limit wait footer
from the interactive usage-limit chooser. An empty composer still accepts a new
prompt, as Claude permits during the wait. Clearing an owned leftover draft with
Escape waits for the provider wait to end; it must not cancel automatic continuation.
The interactive chooser is dismissed inside serialized prompt injection: a fresh
capture must show it before one Escape is sent, and closure is verified before input
is written. Exact connected-account application wakes Pending without pressing keys.
The dialog-choice broker leaves this menu to injection rather than publishing a
competing app choice.
The Rewind message selector owns keyboard input even when its only focused row is
`(current)`, so that row is never treated as a prompt draft. These keyboard semantics
follow [Claude's interactive-mode contract](https://code.claude.com/docs/en/interactive-mode).

`terminal/runtime/inheritedHerdrRuntime.ts` verifies a foreground wrapper's current
Herdr endpoint and pane, then supplies the existing attachment identity. Shared
startup persistence records user-owned shell panes as borrowed: stopping Happier
must stop the runner without closing the user's pane. Daemon-created panes remain
owned. The attachment's stable terminal identity is resolved to the current pane
when needed, so pane movement needs no separate persistent index.

After a Herdr restart, the recorded public pane ID is only a restoration hint:
the new terminal runtime ID is discovered in that exact local server namespace.
Explicit attach can start an unreachable recorded server and open that candidate
to activate its saved resume command, but opening it does not authenticate or
rebind the Happier Session. Generic resume keeps live or unproven runner admission;
positive local runner absence permits cold restoration even when relay activity
is stale. A restored foreground launch retains borrowed-shell disposition unless
the existing attachment owner independently proves owned custody.
The saved release-channel executable must be available in the restored shell.
Its automatic invocation is distinct from manually invoking the current-source
attach command inside that pane; the latter's managed cold-restoration admission
and Detach were exercised with a surviving OpenCode controller on Herdr `0.9.3`.

In the development source, daemon startup reattachment uses the same terminal
serviceability publication owner as live session reports. This retains the exact
attachment identity and borrowed lifecycle before runner exit, even if the runner
releases its local descriptor first; exit retirement cannot clear a replacement
attachment's serviceability. A borrowed terminal can outlive its runner. Stop
recovery (`daemon/sessions/recoverStrandedTerminalControlServiceability.ts`) uses
runner absence when the local borrowed descriptor matches the session's attachment metadata
or when that metadata records retirement and the local descriptor is absent. If the
exact borrowed descriptor remains, Stop retries release through the existing
terminal disposition owner and leaves the user's shell open. Release requires
confirmed exit of any recorded native client process before publishing retirement
and removing the descriptor. A cleanup failure keeps Stop available for retry
and yields an incomplete result. A failed process census or newly observed child
leaves a retained launcher running so its descendants can still be found on retry.
Before a successful census can authorize signaling, the shared process-tree owner
records its verified descendants in the exact borrowed descriptor under the existing
attachment lock. If discovery loses a descendant's ancestry mid-check, the
descriptor retains its observed birth identity as evidence. A live child with an
unreadable birth can also keep retirement pending. Stop preserves any birth
already recorded for that PID. A PID-only observation cannot authorize a signal.
If the child is reparented before Stop can prove its birth and ancestry, Stop
keeps the descriptor until the PID exits. Closing that client makes Stop retryable.
A retry in the runner or daemon rechecks the recorded birth identities
even after the launcher dies and a child is reparented. The descriptor stays in
place until every retained generation is gone. A concurrent caller with a
captured descriptor can confirm an earlier release when the file is absent and
its captured identities have exited.
The first descendant checkpoint advances the on-disk descriptor from v3 to
v4. While managed activation holds the home lock, Stop remains incomplete and can be retried.
A managed candidate left running after rollback also cannot advance the descriptor. The restored
CLI can still read the v3 attachment. If a manual downgrade encounters an already committed v4
checkpoint, the older CLI leaves it in place. Use a CLI that supports v4 to finish Stop.
Retrying an already published retirement keeps its original observation.
Runner absence requires a dead `hostPid` and a conclusive absence result from
`classifySessionRunnerLockPresence`. A resumed runner claims that lock before
it connects or rewrites `hostPid`, so metadata can still name the departed
runner. A live or suspended holder blocks recovery, and unreadable lock
evidence produces a missing-topology result. An older borrowed descriptor without
native client custody can also use a positively dead exact pane and an absent lock.
Owned runner exit also invokes the existing disconnected-host supervisor: a
positively dead pane retires its exact attachment, while an alive independent
provider host remains recoverable rather than being closed on controller loss.
For optional native clients, normal runner exit consults current attachment custody
before retaining its recovery marker. A retired presentation's historical webhook
does not retain the marker; unreadable custody retains evidence and emits a diagnostic.
Borrowed shells keep their existing release policy, and intentional restart custody
keeps its existing marker policy.
Explicit Claude continuation looks up its exact owned attachment's retained
endpoint descriptor only after Session runner-lock admission. The existing
endpoint validator and hook/MCP binding owners establish controller readiness
before terminal adoption; a public pane ID alone cannot lift the recovery fence.
Permission startup uses one shared seed-admission owner for the prompt loop and
runtime override synchronization. A saved mode is applied before eager native
startup even when its timestamp was already captured while building the queue.
Subsequent metadata changes still require a strictly newer timestamp; explicit
launch permission intent keeps its existing precedence.
Explicit Stop and normal exit share the same exact attachment-disposition owner.
CLI Stop delegates acknowledgement expiry to the relay's existing finite
forwarding deadline instead of imposing a shorter generic machine-RPC timer.
Local Stop requests follow the daemon operation by default; explicit caller
deadlines and cancellation remain available. A guarded refusal to signal never
authorizes an unsafe kill: Stop rechecks positive runner exit before deciding
that termination is incomplete. Transport timeout or disconnect still does not
prove physical termination.
A successful explicit Resume clears the Stop it observed, including when it
adopts a live runner. A newer Stop still prevents automatic respawn. If a
newer runner exit replaces an in-flight respawn, the supervisor settles the
older restart request as superseded. The local respawn descriptor retains an
explicit refusal to create a missing workspace. Older descriptors without a
directory decision keep the previous default.
When a hosted launch reports a separate runner PID, Stop and planned restart
use that runner's own process witness for signaling and exit observation. The
launcher remains the tracking key until exit or promotion, so cleanup settles
the original tracked session. On POSIX, a terminal hangup now enters the runner's
existing shutdown path, giving it a chance to close its publisher before the
terminal host forcibly terminates the process.
In current 0.2 development source, Stop actions retain the original tool caller
through approval replay and carry optional diagnostic source fields to the daemon.
The authenticated HTTP and machine-RPC receivers record their own transport;
caller-supplied source fields are diagnostic claims, never authorization. Daemon
file logs record each received request before coalescing and each physical Stop
attempt, including unknown legacy/internal callers. The existing terminal-host
kill audit includes that context on signals. Only surface, requesting session ID
and tool-call ID travel as source metadata; tool input and credentials do not.
Older daemons ignore the additive metadata. Stop still terminates active work;
per-surface action availability and approvals remain the policy owners.

After proving runner exit, Stop supplies its captured attachment to that owner:
if normal exit already removed the descriptor, the same owned-host disposal and
metadata-retirement pipeline still completes. Borrowed attachments release control
without closing the user's pane. When the descriptor retains a native launcher,
the process-tree terminator rechecks the launcher and its captured children's
process identities before each signal. The canonical descriptor reader distinguishes
absence from unreadable evidence; a replacement or unreadable descriptor never
counts as successful completion. No separate supervisor-deferral mechanism is
needed for this overlap.
After the old host is positively dead or its captured runner has exited, a newer
remote serviceability projection does not block retirement of the old local
evidence. That projection remains untouched. Remote-only recovery without captured
local custody still refuses a changed target; transport failures remain retryable.

On Linux, new daemon-spawned runners use a systemd user scope when the provisioned
`happier-jobs.slice` policy is available. Otherwise the runner launches directly
and inherits the launching process's cgroup. The scope sets `OOMPolicy=continue`:
when the kernel OOM-kills one process inside it, such as a tool command, only that
process fails and the runner and its agent keep running. With systemd's default
`stop`, one such kill stopped the whole Session. The installed daemon service uses
`KillMode=process` so direct children can survive a daemon restart. Reattachment
tracks existing sessions in their current cgroups.

The daemon strips the retired self-migration flag from child environments and masks
it in tmux windows so an older runner snapshot cannot reactivate cgroup writes.

For child-owned same-pane launches, the shared terminal runtime owns the native
process. Claude unified, runner-managed Codex/OpenCode TUIs, and standalone native
attach commands use this owner rather than spawning an unguarded child. Native
startup is acknowledged only after the actual executable spawns. Native TUIs keep
all three inherited terminal streams; Claude retains its existing stderr diagnostic
capture. The terminal launcher holds a private controller-lifetime IPC channel: controller
exit or death closes that channel, and the surviving launcher invokes the same
owned-process-tree cleanup used by forced native Detach. Detach keeps its existing
three-second graceful interrupt window before forced cleanup. This does not kill
the borrowed shell pane or an independent provider server. Borrowed attachment
release waits for positive owned-child termination; failed cleanup retains the
exact descriptor and is observable rather than reported as success.
OS process-discovery or signalling failures can leave descendants
running: the shared cleanup owner attempts known-process termination, then rejects
with an incomplete-cleanup code when those failures prevent verification. The CLI
owner records that outcome in its default file log before rethrowing; the surviving
launcher reports a fixed, sanitized stderr diagnostic. It cannot clean up if the
launcher is also killed or cannot execute.
Independent recoverable terminal hosts have no lifetime channel and retain their
existing process topology.

Herdr lifecycle reporting is a projection of Happier state. The existing session
activity summary supplies pending permission and user-action requests; they take
precedence over working/idle, including when an SDK runtime has no visible native
approval dialog. Reporting uses the existing local-presence events, not another
polling loop. Managed provider children suppress Herdr's native agent hooks, and the reported resume command uses
the current Happier release-channel executable. The generic `--runtime-context`
command prefix carries the existing resolved CLI context (home, relay profile and
endpoints, and daemon lifecycle scope), because Herdr does not restore the original
pane environment when restarting a saved command. Configuration applies this
prefix before resolving credentials, only at initial startup; later explicit
profile selection is not overwritten. The prefix accepts only the canonical
runtime-context keys rather than a general subprocess environment, does not copy
credential files, and rejects URLs with embedded user information. Encoding is
transport, not redaction.
Generic `resume` delegates to the
normal attach operation for a running attachable session; stopped sessions retain
strict provider resume. Recorded cold restoration verifies Herdr's released
standard socket and named-state layout against its native Session inventory,
then starts that exact namespace through the existing startup deadline owner.
It does not substitute an ambient same-name server. Native foreground attachment
uses the exact socket override without an explicit `--session` argument that
would supersede it. An unreachable custom socket whose saved-state root cannot
be verified requires reopening the original server; live custom sockets remain
attachable. There is no parallel Herdr session synchronization service.

## Daemon architecture

In current 0.2 development source, the daemon checks the version stamp beside the
packaged JavaScript entrypoint selected by its launcher. The CLI build stamps the
version from the compiler input, so editing the checkout's package metadata
alone does not trigger a restart. If the selected build has no readable stamp,
the daemon keeps its running version for the comparison. A replacement daemon
reports its own loaded CLI version during startup, which the incumbent verifies
before handing off.

In current 0.2 development source, Windows process inspection in
`apps/cli/src/daemon/doctor.ts` awaits PowerShell/CIM asynchronously for both
PID-specific enrichment and the full-discovery fallback. Slow queries keep the
daemon event loop available; inspection adds no query-local deadline or buffer
override. Query and JSON failures retain the existing unavailable-evidence result
and write a file warning without command lines or query output. Process
classification and PID safety continue to use the same inspection owner.

Startup reattachment and resume of an already-running session reconcile both
the daemon's session access key and the session's machine routing metadata.
The recovered-session machine-control owner uses the existing versioned
metadata update owner, and changes routing only while the recorded host PID
still matches the locally adopted runner. Matching workspace-location bindings
follow the daemon identity; provider session ids, paths and unrelated metadata
remain intact. The runner keeps its existing authenticated publisher connection.
This recovery does not retire or replace that publisher's old Machine identity;
replacement must wait until its surviving publishers have finished or migrated.
A handoff that has published another runner's PID is left untouched.

With no tracked runners remaining, daemon shutdown cleans each idle OpenCode
server in its existing managed pool, not just the ambient launch profile. The
same locked termination owner verifies daemon, relay-directory and process
custody. Active session claims and borrowed servers retain their state;
unreadable custody and unsuccessful termination retain evidence and produce
diagnostics. The tracked-runner guard
also covers accepted runners whose durable session marker is not written yet.

Development source registers every shared OpenCode runtime client at the canonical
client factory, including Session, execution-run and temporary inspection clients.
Acquisition and client registration share the existing server lock. Disposal aborts
and settles outstanding HTTP/SSE work before releasing its client record. Client
records carry the caller PID and native process-birth identity; proved-dead or
reused PIDs lose their records, while unknown identity retains custody.
The runtime shares one pending acquisition and makes reset join or cancel it,
preventing concurrent startup/catalog requests or early execution-run Stop from
losing a client. Intentional restart after reset remains supported. Standalone
native attachment retains the same client custody for its independent controller
lifetime; it releases only after the existing terminal owner proves native exit
or process-tree termination. Unknown cleanup retains custody and warns. Optional
hosted TUI continues to follow its existing destroy-on-runner-absence policy.

Last-client release and the existing serialized daemon heartbeat invoke the same
pool reclamation owner in `sharedManagedServer.ts`. It reads client and Session
claims under that lock and uses the existing process-identity verification before
termination. Auth-switch release, daemon shutdown and live-server replacement also
honor client custody. Unavailable claim, turn or identity evidence and unsuccessful
termination retain evidence and produce warnings. Open idle Sessions remain users;
this is resource cleanup, not an idle-Session timeout. Periodic retry requires a
running daemon; standalone clients still release their servers normally.

New automatic state lives in `opencode/managed-servers/clients-tracked/`. Released
CLI 0.2.17 (`a2c45c86804b24e60ac0b76146a3ef36dfcaa15b`) scans only flat JSON
files in the parent directory and cannot account for runtime clients. The separate
subdirectory prevents that released scanner from reclaiming new servers. Explicit
legacy URL/fingerprint lookup remains supported; legacy automatic reclamation is
deferred because old clients lack complete custody. No migration, negotiation or
new timer is introduced. External URLs without matching managed state confer no
termination authority.

```mermaid
graph TB
    subgraph "Daemon Process"
        Control[Control Server<br/>127.0.0.1:port]
        Sessions[Session Map]
        MachineClient[ApiMachineClient]
    end

    subgraph "Child Processes"
        S1[Session 1]
        S2[Session 2]
        S3[Session N]
    end

    CLI[CLI] --> |IPC| Control
    Control --> Sessions
    Sessions --> S1 & S2 & S3

    MachineClient --> |heartbeat| Server[(Server)]
    MachineClient --> |state sync| Server
```

The daemon is a long-lived process responsible for running sessions in the background and maintaining machine presence.

### Lifecycle

```mermaid
flowchart TD
    Start([startDaemon]) --> Validate[Validate version]
    Validate --> Lock[Acquire lock file]
    Lock --> Auth[Authenticate]
    Auth --> Register[Register machine with server]
    Register --> Control[Start control server]
    Control --> Track[Track child sessions]
    Track --> Sync[Sync daemon state to server]
    Sync --> Running([Running])

    Running --> |SIGTERM| Shutdown[Cleanup & exit]
```

1. `startDaemon()` validates the running version and acquires a lock file.
2. It authenticates and registers the machine with the server.
3. It starts a local **control server** for IPC.
4. It keeps a map of tracked child sessions and updates daemon state on the server.

In current development source, primary CLI runners own Session locks through a lexical scope in
`sessionRunnerLock.ts`. Fresh startup claims the resolved Session id before
constructing its realtime client or committing pending first input; existing
startup claims before attaching. Daemon presence and resume preflight already
read that same lock, so a runner waiting to publish its first webhook prevents
another activation from allocating a terminal host. Startup failure and normal
runner exit release the scope's locks; process-exit cleanup uses the same owner.

Before the child receives the created Session id, its server row can already trigger
Pending activation. Development source closes that remaining pre-lock window in
`resolveAcceptedExistingSessionStartup`: it reads the existing attach metadata only
when fresh daemon children await a webhook, and uses the webhook owner's shared
PID, wrapper and Windows-tab correlation. `createSessionMetadata` publishes the
optional `hostProcessInstanceFingerprint` beside `hostPid`; the daemon verifies
that runner generation, machine and home before learning the tracked Session id.
It then rejoins accepted startup rather than launching another child. Learning
identity does not complete the webhook waiter, promote markers or claim readiness.
Process uncertainty and Stop still use the normal presence/resume fencing owner.
A correlated pending child with legacy or unreadable generation evidence is
explicitly fenced until startup completes; a positively different generation is
not associated. This adds no new lock, timer or cross-process registry.
Verified runner identity also owns presence when a Windows Terminal dispatcher
has already exited. Until that identity arrives, pending Windows startup has
unknown runner presence; launcher disappearance cannot retire it. Heartbeat and
visible-console polling delegate inferred process absence to `createOnChildExited`;
the poller no longer independently fails the startup waiter. Explicit runner exit,
cancellation and the existing startup timeout retain their finalization ownership.
Wrapper promotion with a recorded generation uses that same presence classifier,
so a reused runner PID cannot be promoted into session custody.

In current development, `createOnChildExited` releases session-marker evidence only
through the tracked exit lifecycle. An exit notification for an untracked PID does
not authorize marker deletion. Failed terminal-exit staging retains tracking and
marker evidence. Visible-console startup reports the early exit immediately;
the tracked exit owner completes retirement separately and logs cleanup failure
without discarding the remaining custody evidence.

In current development, routine `writeSessionMarker` refreshes preserve the existing
marker’s `activeTurnId` for the same Session under the marker mutation lock.
`updateSessionMarkerActiveTurn` owns lifecycle changes to that field. A delayed
metadata webhook therefore cannot resurrect a completed turn or erase an active
one before daemon reattachment; the webhook does not copy volatile turn state.
The marker format and restart-admission rules are unchanged.

Development startup recovery uses `daemonProcessScopeIdentity.ts` to keep runners
within their owning Happier home and daemon lifecycle. Markerless recovery requires
recorded home and lifecycle identity; older runners without an explicit lifecycle
identity require the recorded active-server identity and a matching server URL.
An explicit lifecycle identity survives endpoint changes. Existing local markers
can supply ownership evidence when process inventory is incomplete, but cannot
override recorded foreign-home or foreign-scope facts. The child-environment
builder publishes the resolved home even when the daemon inherited no home override.

### Connected-service quota refresh outcomes (development)

Quota automation starts only after account settings are ready and Provider Account
Usage has hydrated from the current connected-service inventory. Startup activation
runs as background daemon server work, sharing its budget, connectivity gate,
transient-error classification and sampled warning logs. Transient settings,
network, timeout, inventory-conflict and server failures retry until activation or
shutdown. Delays use the existing quota failure-backoff bounds and jitter through
the daemon's backoff calculator; activation does not hold machine connection open.
Authentication and invalid-content failures leave the policy disabled and emit a
warning. Shutdown cancels retry waits and prevents late activation.

When quota support is enabled, the daemon can redeem a manually selected reset
while inventory hydration is pending or has failed. The quota coordinator checks
the selected credential and fresh provider eligibility and owns the receipt for
manual and automatic use. After hydration, the daemon uses that same coordinator
to schedule current-source refresh and start the quota loop. Connectivity pause/resume reads
the current loop handle, so a loop created after machine connection still follows
connectivity changes. Session credential hot-apply warnings include the Session,
service, available profile/group/generation, mapped failure code and sanitized
underlying error summary.

An explicit quota refresh records a request, then the daemon quota coordinator
publishes its outcome through the existing Provider Account Usage owner.
Protocol's `isProviderAccountUsageRefreshRequestSettled` is the completion rule:
either the provider observation time or a recorded failure time must reach the
request time. The server's usage-record write policy clears the request marker;
the UI consumes that lifecycle fact after opening the quota response.

A failed or deferred read uses `error_last_known_good` with a diagnostic whose
`observedAtMs` records the failure. Existing meters and their provider observation
time remain unchanged, so a failed refresh cannot make stale evidence eligible
for account selection. A first-read failure carries no meters and observation
time zero. The quota projection exposes the diagnostic as evidence, including the
retry time when known. The failure writer uses the same verified credential
identity and source-link authorization as the successful observation writer.

Force remains necessary for the fetcher's local cached-read cooldown. It never
bypasses coordinator failure backoff or provider Retry-After. An explicit request
inside that boundary records a deferred failure with the existing retry time,
without sending another provider request. Ordinary and forced acquisition have
different sharing keys because force changes the fetcher's result; equivalent
waiters still share the existing fetch owner and cancellation behavior.
Outcome-persistence failures reach the normal file log and retain the existing
persistence scheduler's retry lifecycle.

The UI has no refresh deadline. While retained polling observes a pending request,
it keeps the refresh pending until a readable server result clears the marker, a
read fails, or the consumer cancels it. The quota store has no authoritative daemon
availability fact; if no daemon serves an accepted request, that request can
remain pending. The [compatibility notes](compatibility.md#quota-refresh-outcomes-02-development)
describe the released plain/sealed wire shapes and mixed-version limits.

### Connected-service refresh failure classification (development)

A profile's credential health is shared through the server. Confirmed refresh
failures, including `invalid_grant`, `invalid_client`, a token-endpoint 401,
and a missing refresh token, can mark the profile `needs_reauth`. Provider
checks can also establish that reconnect is required, for example when a
Claude credential lacks the Claude Code scope.

A token-endpoint 403 without `invalid_grant` or `invalid_client` leaves the
grant's status uncertain. An edge or network policy can return that status.
The refresh classifier reports `unknown` and records `refresh_failed_retryable`
with the HTTP status and provider code. Other machines remain eligible to
refresh the profile. A forced reprobe preserves an existing reconnect latch
when its result is inconclusive. A successful eligible refresh or a reconnect
can clear the latch. A quota-endpoint 403 still triggers a refresh probe. The
quota coordinator can also require reconnect when the provider marks the quota
failure itself as terminal.

### Claude pool launch settings (development)

Claude connected-service pool launches set `autoContinueAtUsageLimit: false`
through `resolveClaudeLaunchSettingsOverlayArg`, the existing per-launch settings
owner used by local, unified-terminal and both remote SDK runners. This lets
Happier handle pool switching and reset recovery. The optional pool policy
`claudeCodeAutoContinueAtUsageLimit: true` restores Claude's native waiting for
new launches; absence keeps Happier-managed behavior. The Claude materializer
carries that preference in the child environment, and the launch owner applies it
only when the connected-service selection identifies a pool. Native and individual
profile launches retain their existing settings. Shared Claude home
`settings.json` files are never rewritten for this setting.

The strict V1 policy field uses the existing auth-group reader negotiation:
current readers append `happierClaudeCodeAutoContinueAtUsageLimit=1`; the server
omits it from older-reader responses and preserves its stored value across their
unrelated edits.

### Claude memory folder of a connected account (development)

A connected account's Claude home links `projects` to the machine's native Claude
home. Claude treats a memory file reached through that link as sensitive and asks
before every edit, also in Auto and despite an allow rule. `resolveClaudeLaunchSettingsOverlayArg` therefore sets `autoMemoryDirectory`
to the real path of the same folder. `resolveClaudeMemoryProjectId` names that
folder as Claude does: one per repository, shared by its subfolders and worktrees.
Happier leaves the setting out when the person or the environment already chooses
a memory folder, when `projects` is not linked, when Claude would shorten the
folder name with its own hash, or when a raw `--settings` file would have to move
to the command line.

### Usage-limit reset continuation (development)

`createSessionUsageLimitRecoveryRuntime` owns ordinary usage-limit waits in a
live session, including foreground CLI sessions without a daemon. It uses the
shared `UsageLimitRecoveryScheduler` and control router. The daemon restores
inactive waits through its registered machine control after those handlers are
available; each wake reads current session metadata. Account-owned recovery
attempts retain their `RuntimeAuthRecoveryScheduler` owner rather than starting
a second ordinary wait.

After publishing its state, the daemon restores both schedulers' persisted retry
deadlines through their shared timer owner. An initial runtime-auth attempt left
working without a deadline by the previous process also becomes immediately due,
preserving its durable attempt and continuation identity. A live in-band attempt
in the current process keeps ownership. Hydration itself performs no recovery;
each timer re-enters normal recovery and checks current session/source state,
authorization and attempt budget.
It also drains stranded runtime-auth reports in-process through the same
authorization, report-ID deduplication and durable intake used by local HTTP
reports. The session-side fast-path drain remains active.

The failed request's profile, pool generation, credential revision and provider
identity are captured at request issuance. That classification remains separate
from the recovery intent's pending or adopted target through report replay,
scheduled retries and restart hydration. A current binding cannot replace a
captured failure tuple. Existing V1/V2 recovery intents remain readable; hydration
does not invent missing historical provider evidence.

An older failure whose pool has since moved to another member does not by itself
prove that the interrupted turn resumed. A late report with a proven adopted
successor obtains durable custody through the existing scheduler, including a
provider-scoped transient failure interrupted by that switch. Intake returns a
recovering status and arms the normal backoff; it never authors a continuation
on this superseded source. A different failed-turn report can start a new
attempt after terminal recovery; replaying the settled report cannot revive it.
The failed member's attributed evidence is retained
through the coordinator's existing member-state writer; provider-scoped capacity
does not penalize an individual member. Scheduler retries that observe a different
eligible replacement use that member without replaying account selection or
spending switch budget. If the pool's current member is still the failed member, recovery
uses normal failure persistence and selection, including existing switch budgets
and restart handling.
In development source, hard usage-limit recovery prefers fresh usable quota but
can adopt an eligible replacement using last-known quota when probes are unavailable.
The canonical selector excludes known exhaustion (including weekly allowances),
credential/plan blockers and the failed member, and ranks fresh evidence before
the healthiest last-known candidate. A pool member explicitly selected by the user
can be adopted without a fresh probe, including under manual selection policy;
known blockers still apply. These decisions do not prove that this runner
adopted the account: when its authorized tuple differs, the existing generation
consumer must settle the already-committed target before continuation. If that
application redirects to newer committed truth, continuation and the recovery's
provider-proof identity follow the recipient's actual settled target. Missing or
stale quota proof for the same failed member uses the existing recovery backoff
and quota probe owner to recheck that member. Fresh exhaustion waits for that member's
reset; a different failed member's classification reset cannot govern this wait.
Equivalent concurrent quota reads share one provider fetch, bounded by the quota
owner's fetch timeout. A waiter's cancellation leaves other waiters active, and
provider failure backoff also governs observation probes. An unavailable-proof
wait preserves a later provider retry boundary instead of probing before it.
The shared fetch owner rechecks backoff before starting new provider work, so a
poll waiting for a lease or credential cannot bypass a concurrent probe's failure.
Sharing includes credential revision, provider-visible account context and the
force flag. The post-reset refresh deliberately starts a new observation so it
cannot reuse a quota read begun before the provider consumed the recovery credit.

In development source, group probes report provider-backoff deferrals per member
with their retry boundaries. These are completed admission decisions rather than
an incomplete group observation: where fresh evidence is required, the selector
excludes deferred members while using other members' evidence. A genuine
incomplete probe, including deadline
expiry, returns `quota_proof_unavailable` when fresh evidence is required. Hard
usage-limit replacement selection instead reloads the latest member state and
logs `hard_limit_last_known_quota`; soft switches retain fresh, meaningfully better
quota admission. Resuming the same failed member still requires fresh usable
proof. Interrupted turns without an eligible replacement retain durable recovery
at the existing unknown-quota backoff or a later provider boundary. New spawns retain their existing retryable launch
rejection for hard-limit uncertainty; predictive soft switching keeps the current
selection. Consumers no longer catch a separate quota-probe exception.

Permission to reconsider the failed member on scheduler replay does not gate
replacement selection. An exhausted allowance whose recorded reset has elapsed
becomes unknown for hard replacement or manual adoption, without supplying
positive same-member proof. Active longer windows and credential, model, plan or
later runtime blockers remain exclusionary. Exhaustion with no reset boundary
remains known until a new observation changes it; age alone cannot prove a reset.
When all members are exhausted, recovery wakes at the earliest member retry
boundary rather than inheriting only the failed member's later reset.

The daemon's single local-server storm owner observes completed local HTTP
attempts. Stored recovery classifications replayed by waiting intents do not add
failures. Its window expires independently of recovery traffic; local-server
success, successful quota observation or completed recovery clears it. Recovery
and quota admission read the same owner. A committed hard-limit switch fans out
through the existing generation consumer for both initial reports and scheduler
retries, so recovery after a server outage also carries reachable siblings.

Initial intake and scheduler replay use the same durable recovery identity for
Pending deduplication, even after the first continuation is consumed and the
daemon is replaced. The selected target and durable interrupted recovery determine
that identity; quota reset receipts and snapshots only establish eligibility.
A later independent recovery can continue at the same account and generation.
Recovery continuations also recheck the current failed-turn
projection and live turn at message admission. A failed projection whose issue
occurred at or before recovery arming is eligible; a failure after arming is
superseded. When the issue is absent, the turn-status observation supplies that
boundary. Provider observers can describe one rejection with different timestamps
and reset details, so report and projection fingerprints are diagnostic evidence,
not a byte-equality admission requirement. The protocol session recovery owner also
associates daemon-owned usage-limit presentation, controls and reset revalidation
with an enriched issue when its structured fingerprint identifies the same provider
and does not contradict a known turn, both observations are at or before arming, and its selected auth source
still matches. Opaque attempt ids do not associate presentation or controls with
another issue. Daemon projection may rebase its visible fingerprint through that
same rule without changing the attempt or arming boundary. The live Session observer
uses that association too, so an enriched report does not rearm a daemon-owned wait.
Local unowned recovery
continues to require the exact captured issue. The arming-time check cannot establish
the original failure across a restart or re-arming. A superseded live turn or
archived session settles the old recovery
terminally instead of waiting for provider proof after suppressing admission.
Claude's public usage-limit issue is projected through the protocol schema's own
field set without validating provider values before failure publication. Provider
observation time, account attribution, sidechain attribution and note kind remain
internal evidence. Invalid values reach the existing durable admission reduction
below rather than throwing before local turn failure and recovery reporting. At durable
mutation validation, an invalid issue on an otherwise valid terminal failure loses
only the deepest invalid fields or unknown keys first. The same owner revalidates
before dropping an affected top-level field, then falls back to the shared generic
failure issue if necessary, with a warning in the default file log. Valid reset and
account-association details survive optional-field errors. The terminal transition
remains authoritative; malformed mutation fields still fail validation. Historical
invalid-issue failures retained only as recovery evidence remain quarantined at
startup; this admission correction does not replay them. Existing recovery of other
supported dead-letter shapes is unchanged. The server may settle delayed terminal
evidence for an older turn without replacing a later-begun current turn, including
when that current turn has completed. Lists, badges, presence and socket updates
continue to consume the canonical current-turn projection.
Runtime-state revision and generation conflicts retry under the existing recovery
scheduler budget and backoff, rather than immediately cancelling recovery.
Failure reporting does not wait for its durable projection.
An unresolved in-progress projection remains retryable when there is no local
active turn, or when the local active turn matches the projection. This allows a
locally failed turn to publish its durable terminal mutation before continuation
admission. A conflicting local turn, an archived session or a failure after arming
still supersedes recovery; completed or cancelled projections settle terminally.
Projection waits consume the existing recovery attempt budget and backoff.
Completed projections omit both the failed issue and input origin; they cannot
distinguish provider task notifications from newer human work. The terminal
recovery event appears in the session transcript, but cancelled usage-limit
recovery currently hides its dedicated Retry controls. The default diagnostic
records the deciding turn ids, status, timestamps and failure fingerprints.
Once Pending admits a continuation, recovery remains pending until provider
outcome proof arrives.
Application correlation only carries that guarded context into an early exact
recipient acknowledgement; it does not decide admission or deduplication. A late
superseded in-band report cannot author a continuation before durable recovery
owns the interruption; both its first scheduled attempt and replay use normal
admission. Missing or mismatched source tuples without a proven same-pool
successor remain superseded and cannot acquire continuation authority.

Provider adapters report quota evidence and optional probe/reset-credit support.
A reported reset time can drive a continuation without a provider-specific quota
probe. Missing timing uses the existing recovery backoff, and transient probe
errors keep the authorized wait alive. Readiness admits the configured
continuation through the existing dispatcher and Pending queue instead of merely
reattaching a thread or restarting an idle runner.
Admission hands continuation custody to Pending and its existing queued,
delivering and activation-failure presentation; it does not prove quota recovery.
Connected Account recovery additionally requires its existing outcome proof to
observe successful execution under the selected credential.

Claude's provider-owned transcript mapper reads reset seconds and allowance identity
from `apiErrorParams.rate_limit_info`, with `quotaLimits` as a fallback. It converts
the reset to milliseconds for the existing runtime report, pool exclusion and
recovery wait. An explicit `usage_limit_reached` remains a usage failure even when
the accompanying meter is below 100 percent. In current development source,
standard usage-limit continuation uses the limits-lifted text after either an
account switch or a reset wait. Transient rate-limit recovery uses neutral text
unless it actually waited for a usage reset. Both paths use the existing prompt
owner and preserve custom resume prompts.

For Claude pools, the same transcript router recognizes structured `near_limit`
and `wrap_up` meta user notes (`isMeta` and `turnCompanion`), even when no 429 or
rejected rate-limit event follows. A fresh `wrap_up` enters hard usage recovery
with request-issued identity and transcript organization evidence. A `near_limit`
keeps the parent turn runnable and is file-logged with its issued account identity
(or unattributed); it publishes no quota and requests no refresh or switch.
Wrap-up supplies no numeric quota or reset. Historical
replay, sidechains, other sessions, `release` notes and non-pool sessions do not
trigger this path. Local and unified runners use their scanner's raw channel;
the SDK runner shares its existing goal-status transcript tail.
Follow-up: native near-limit notes have no session-to-daemon refresh path; switching relies on existing soft quota polling and wrap-up hard recovery.

Claude's existing transcript router also reads `credential_org` attachments. A
failure uses the latest organization observation at or before its timestamp.
The daemon resolves it through pool-member credential identity. Unknown,
ambiguous or contradictory evidence leaves the failure unattributed, logs the
discrepancy, and uses the existing quota-recovery path without exhausting a guessed
member. Fresh live observations update the session registry's recorded account;
an organization alone proves neither a credential revision nor a pool generation.
Only the existing generation reconciler applies a newer committed generation.
Historical failure evidence never updates the session's current account.
The existing session binding metadata carries optional `appliedProfileId` for
this observed account. The session label consumes that fact while `profileId`
retains its fallback meaning and the pool's active profile remains desired state.
Auth-choice writes omit the observation; exact account application replaces it.

Codex app-server 0.162.1 exposes no account or organization identity on its turn
or error events. Its request-issued identity remains the failure evidence;
current-account routing and quota observations do not attest an earlier turn.

The member-state positive-evidence owner can clear a failure-derived quota
blocker when a fresh, reliable observation shows remaining quota for the same
provider allowance. The existing policy cooldown must elapse after the failure,
and stale observations cannot clear it. This does not relax the selector's
freshness requirement for predictive soft switches.

After a primary Claude limit failure, the existing quota outbox and runtime-auth
reporter deliver their observations independently; recovery reporting does not
wait for the quota transport acknowledgement. The failure's quota snapshot uses
the existing evidence-only disposition, so recording it does not also initiate
a competing predictive switch. Sidechain quota observations retain their usual
quota policy path and do not fail or recover the parent turn.

Pool-switch lease contention remains retryable through the runtime-auth
scheduler's existing bounded local-recovery budget, without spending normal
provider attempts while waiting. Coalesced switches share the committed account
and credential generation; each Session's application retains its own trigger
reason and corresponding predictive or reactive policy. Claude applies a newer
credential revision in the proven shared group home even when the selected
member is unchanged; other continuity checks and restart restrictions remain in
their existing owners.

In development source, the canonical pool selector requires every alternative
for a `soft_threshold` switch to have fresh, usable quota above the configured
soft threshold. The quota intake precheck uses that same selector; a daemon
restart cannot make stale or exhausted targets eligible. Failure-driven
`usage_limit` and `same_provider_account_exhausted` selection retains its existing
unknown-quota allowance, and pre-turn probes can establish fresh evidence.
Predictive burn evidence uses the same `probeIfSnapshotOlderThanMs` value as its
projection horizon. The runtime snapshot store anchors its baseline to the oldest
observation in the matching generation, effective meter, provider-limit and reset
context that spans that horizon; readings captured only seconds apart therefore do
not extrapolate a multi-minute switch. A reset or context change starts a new
baseline, and non-decreasing, stale or inconsistent observations fail closed.
Selection also checks learned model exclusions against the requested and applied
models of the group's live sessions. Generic turn success has no model identity
and therefore cannot erase a model-specific rejection. This is learned evidence,
not a plan-to-model entitlement catalogue.

Automatic model-entitlement disable first records the failed member's existing
runtime state, selects and commits a replacement, and then disables the former
active member. The classifier's `plan` reason respects the pool's existing
`switchOn.authExpired` setting. Without a usable replacement, runtime state
excludes the failed member while its membership remains enabled, avoiding the server's priority-only
active-member fallback. The switch completion owner writes default-on file
records containing profile IDs, generation, reason and compact candidate evidence.
Recipient application of an externally committed generation uses the same log
owner and records an unknown source generation as `null`.

Application follows the committed service, pool, profile and selection generation.
It re-reads that profile's current credential instead of requiring the token
revision captured at commit. Pool-capable servers resolve a real revision even
for legacy credential rows. Missing read-back revisions trigger current-account
resolution; a still-revisionless observation remains retryable rather than being
acknowledged as available. Provider identity verification still applies,
and mutation-time revision checks prevent an older token from replacing a newer one.
Read-back failures emit a warning with `credential_revision_read_failed` and no
credential contents. Every successful pool application delivers the existing
revisioned available-truth notification before continuation, releasing the
runner's availability fence and Pending usage-limit block. Frozen runners retain
their released request/proof shapes; no nullable-proof negotiation is needed.

Active Session RPC checks and CLI/MCP checks route account-owned attempts to
that same scheduler; ordinary live waits use the shared session controller.
Account-switch and reset-credit controls keep their existing owners. A failed
daemon check does not fall back to a competing provider-local scheduler.
Daemon source authorization declines recovery when the tracked Session has no
Connected Account binding, so native-login waits remain Session-owned. A
provider-started Codex goal turn can lack member attribution even in a pool
Session; its accepted failure still reaches daemon intake. Intake binds it to
the tracked pool while leaving the failed member unknown, and the existing
switch pipeline probes candidates without assigning a limiter to an unproven
member. The daemon projects that pool wait even when its profile is null.
Codex app-server's accepted terminal failure owns the report; account-change and
temporary-capacity presentation retain prompt-loop handling without a second
report, and provider-owned intra-turn retries remain nonterminal.
When Codex app-server reports a retry for the active turn, the runtime publishes
its sanitized reconnect message and available details through the standard
informational transcript event. The provider owns the retry policy and terminal
turn result.

After a successful Codex continuation, the runtime re-reads a previously
usage-limited native goal and uses the existing status-only goal setter to
reactivate it if its status remains `usageLimited`. Objective, budget and counters
are preserved, as are intervening Pause and Complete actions.

Explicit user input is admitted through Pending rather
than waking an automatic continuation during pre-admission revalidation; the
existing dispatcher suppresses obsolete continuation when newer input is queued.
Cancellation, newer user input, and disabled automatic
resume take precedence, and the original interrupted input is never replayed.
The UI keeps a usage-limit issue actionable after readiness, switch or launch
acknowledgements; those replies alone do not prove provider recovery. A failed
reset-credit request leaves the action available for another attempt.

Protocol's `buildUsageLimitIssueFingerprint` owns usage-limit issue identity for
the CLI and UI. Runtime-auth reporting captures that identity from the actual
failed issue and projects it separately from `runtimeAuthRecoveryAttemptId`.
Presentation uses recovery timing, cancellation, and action identity only when
its fingerprint matches the current issue. Older opaque attempt fingerprints
remain readable, but cannot establish that association; the UI shows the current
issue's supported recovery actions without attaching historical wait state.

### Connected-service option policy (development)

Session-spawn and execution-run connected-service discovery share
`buildConnectedServiceAccountGroupOptionsByServiceId` in `@happier-dev/agents`.
Policy consumers supply authoritative V3 groups through the existing group API.
Options report `autoSwitch: true` or `false` only from that policy; a failed or
unsupported read retains projected choices with `autoSwitch: null` (unknown).
V3 membership includes only enabled members in the option projection.

The default-auth row uses the existing V3 query lifecycle for its pool-adoption
suggestion and requires known true policy. New-session binding resolution and
session auth switching do not consume this policy and need no extra group read.
The strict account-profile group projection remains unchanged.

### Model-capacity recovery (development)

`TemporaryThrottleRecoveryScheduler` owns session scheduling after a terminal capacity failure.
The Codex adapter reports that terminal failure to host recovery without an extra
immediate retry; native Codex retry-in-progress notifications remain nonterminal.
Consecutive capacity failures wait 5, 10, 20, 40, 80, 160, then 300 seconds before
jitter of ±20%. Provider retry/reset timing is a minimum, not a replacement for
the backoff. The delay is capped, not the number of attempts.

The capacity streak survives continuation handoff. Pending acceptance, a new turn
id, or reconnection is not evidence of model recovery. Only an accepted completed
turn resets the streak. A handed-off continuation has no second retry timer while
its outcome is pending; user cancellation remains authoritative. Authentication,
quota, and non-capacity transport recovery retain their own classifications and
policies.

Execution runs recover inside the parent runner process, through their own controller.
Bounded and long-lived runs consume the same recovery policy, capacity backoff and
activity-aware retry rules: a failure before meaningful output can retry its prompt,
while a turn that already produced text or tool activity receives the configured
continuation. The existing automatic-continuation setting, custom prompt and Off
choice apply. The run publishes a waiting message and typed recovery reason; Stop
cancels its wait, and a bounded run retains its existing timeout.

Account failures report through the existing daemon failure transport, addressed by
the run's registered materialization key. The daemon calls the existing pool
coordinator without entering session recovery scheduling, accounting or continuation.
An exhausted pool's shared reset disposition controls the run's wait. Pool-generation
pushes exclude run registrations so a child pool cannot fence or apply auth to its
parent Session; ordinary credential refresh still reaches run materializations.
A selected replacement member is used when the run is explicitly resumed from its
persisted pool selection. Applying another account inside a running run is not yet
implemented in this development path.

In current development source, reconnect readiness uses a fresh authenticated
feature observation and inherits that request owner's attempt deadline. A separate
health endpoint is not an admission prerequisite. Authentication rejection fails
closed; server failures remain retryable under the existing connection supervisor.
The deadline covers response-body consumption as well as HTTP headers, so a partial
feature response cannot park reconnect probing indefinitely.
Diagnostic artifact collection likewise retains its existing request deadline until
the server response body has been consumed.

The Claude session-hook forwarder reports failed HTTP delivery, transport error codes,
and unreadable secret-file error codes on stderr. It keeps secrets, paths, hook
payloads, and server response bodies out of those diagnostics. A listening hook port
alone does not prove that a hook was authenticated or processed successfully.

### Codex App Server permissions (development)

`backends/codex/utils/permissionModePolicy.ts` owns approval and sandbox policy.
Native profile selection and the legacy wire adapter derive from that same owner.
Codex 0.166 accepts `permissions` as a profile-id string. Read-only and full-access
requests use `:read-only` and `:danger-full-access`, respectively. Workspace policies
use the existing legacy adapter because the native `:workspace` defaults do not
preserve their explicit network and writable-root settings. Read-only requests keep
approval policy `never` and network access restricted for sandboxed commands; the
legacy `readOnly` turn policy also sets `networkAccess: false`. Native profile
support and the managed-policy scalar approval fallback remain independent.
These are development-source corrections, not a claim about released CLI availability.

### Control server (local IPC)

```mermaid
sequenceDiagram
    participant CLI
    participant State as daemon.state.json
    participant Control as Control Server
    participant Daemon

    CLI->>State: Read port
    State-->>CLI: port: 12345

    CLI->>Control: GET /list
    Control-->>CLI: [sessions...]

    CLI->>Control: POST /spawn-session
    Control->>Daemon: Spawn child process
    Daemon-->>Control: Session started
    Control-->>CLI: OK

    CLI->>Control: POST /stop
    Control->>Daemon: Shutdown
```

`startDaemonControlServer()` (`src/daemon/controlServer.ts`) runs an HTTP server on `127.0.0.1` and exposes:
- `/list` (list active sessions)
- `/stop-session`
- `/spawn-session`
- `/stop` (shutdown daemon)
- `/session-started` (session self-report)

The CLI talks to this server via `controlClient.ts`, using a port stored in `daemon.state.json`.

### Session spawning

```mermaid
flowchart LR
    subgraph "Session Sources"
        CLI[CLI<br/><i>foreground</i>]
        Daemon[Daemon<br/><i>background</i>]
        Remote[Mobile/Web<br/><i>via RPC</i>]
    end

    subgraph "Session Process"
        Session[Agent Session]
        Handlers[RPC Handlers]
    end

    CLI --> Session
    Daemon --> Session
    Remote --> |spawn-session| Daemon --> Session

    Session --> Handlers

    subgraph "RPC Surface"
        Handlers --> Bash[bash]
        Handlers --> Files[file read/write]
        Handlers --> Search[ripgrep]
        Handlers --> Diff[difftastic]
    end
```

Sessions can be started by:
- The CLI directly (foreground).
- The daemon (background).
- Remote requests over RPC (from mobile/web via machine connection).

Daemon session spawning uses `registerCommonHandlers` to expose a controlled RPC surface (shell commands, file operations, search/diff helpers).

In development source, the runner reuses the same Pending request body when the
daemon-carried first prompt has an ambiguous HTTP acknowledgement. The same
handoff id and content also reproduce the encrypted body on a later commit in
that session. `HAPPIER_FIRST_INPUT_ADMISSION_BUDGET_MS` sets the total retry
budget in the runner environment and defaults to 180,000 ms. Each attempt can
wait up to 60 seconds for the Pending route to complete its transaction retries
and publish the result. Online runners can report their session and register
Stop before waiting for admission. On reconnect, Codex and Gemini expose Stop
on the new session. Stopping first-input admission leaves the runner active and
lets it finish reconnect startup. A prompt already stored remains under server
custody. Runner shutdown cancels outstanding admission and skips deferred
reconnect startup. An empty legacy success response lets startup proceed with
write confirmation unavailable.
The handoff is process-local and is dropped on respawn. A re-enqueue against an
older row sealed with a random nonce can still return a conflict.

In development builds, the regular daemon runner inherits the daemon's D-Bus session address and the tmux runner carries it in its essential window environment. Claude's Agent SDK and unified-terminal launches both use `buildClaudeSubprocessEnv`, which preserves that address. `resolveSpawnChildEnvironment` takes named defaults from the daemon's `HAPPIER_SESSION_FORWARD_ENV` setting and uses the existing explicit environment handoff so the same values reach hosted runners and filtered provider launches. Profile and session values take precedence. Selected values stay in the process launch environment.

In development builds, Claude's metadata producer supplies its explicit non-secret native account-directory override to `createSessionMetadata`, which publishes it in `nativeAgentEnvironmentV1`. `resolveSessionRuntimeSnapshot` restores it before spawn environment validation, with explicit incoming overrides taking precedence. `sessionNativeEnvironment` owns the allowlist also consumed by durable respawn descriptors; arbitrary shell variables and credentials are not copied into metadata. The shared factory does not infer native directories from another Agent's ambient environment. Older session metadata without this optional field retains its existing behavior.

Before resuming a provider conversation under another Happier session id, daemon spawn admission checks matching tracked provider targets and resume ids through the existing process-presence classifier. A live or unverified sibling runner blocks the new launch; a positively absent runner does not. This prevents an old entry from starting another runner after a terminal restart creates a replacement entry.

### Machine state

```mermaid
graph TB
    subgraph "Machine Metadata (static)"
        M1[host]
        M2[platform]
        M3[CLI version]
        M4[paths]
    end

    subgraph "Daemon State (dynamic)"
        D1[pid]
        D2[httpPort]
        D3[startedAt]
        D4[shutdown info]
    end

    subgraph "Sync Targets"
        Server[(Server)]
        Local[daemon.state.json]
    end

    ApiMachine[ApiMachineClient]

    M1 & M2 & M3 & M4 --> ApiMachine
    D1 & D2 & D3 & D4 --> ApiMachine
    D1 & D2 & D3 & D4 --> Local

    ApiMachine --> Server
```

- **Machine metadata** is static info (host, platform, CLI version, paths).
- **Daemon state** is dynamic (pid, httpPort, startedAt, shutdown info).

The daemon updates these via `ApiMachineClient` and mirrors local state into `daemon.state.json` for control/diagnostics.

## RPC and tool bridge

```mermaid
sequenceDiagram
    participant Mobile
    participant Server
    participant Daemon
    participant Session

    Mobile->>Server: RPC: spawn-session
    Server->>Daemon: Forward via Socket.IO
    Daemon->>Session: Spawn process
    Session-->>Daemon: Running

    Mobile->>Server: RPC: bash "ls -la"
    Server->>Session: Forward via Socket.IO
    Session->>Session: Execute command
    Session-->>Server: Result
    Server-->>Mobile: Result

    Note over Mobile,Session: All RPC flows through Socket.IO<br/>No direct REST exposure
```

RPC is used to send commands over the Socket.IO connection:
- Sessions register RPC handlers (e.g., `bash`, file read/write, `ripgrep`, `difftastic`).
- The daemon registers a spawn-session handler so the server/mobile client can ask it to start a local session.

This mechanism allows the server and mobile clients to drive local actions without exposing a broad REST surface.

Session MCP selection in development source is owned by
`packages/protocol/src/mcpServers/sessionSelectionV1.ts`. Authoring through
`--mcp-selection-json` uses its strict input schema; stored metadata retains the
tolerant V1 reader. The daemon passes the normalized selection through
`HAPPIER_SESSION_MCP_SELECTION_JSON` into `mcpSelectionV1`, and its spawn-request
fingerprint includes the effective built-in tools policy.

The optional `happierToolsEnabled: false` omits the built-in bridge through
`createHappierMcpBridge`, including Claude's lazy bridge path. The shared runner
resolver still resolves independently selected managed servers. Pi's extension
and coding tool guidance consume the same protocol policy reader. An absent
field preserves enabled built-in tools. This is session-start tool delivery;
selection changes use the existing restart-required lifecycle. It does not add
action authorization, filesystem restrictions, or a network sandbox.

CLI stable/preview 0.2.17 at `a2c45c86804b24e60ac0b76146a3ef36dfcaa15b`
strips unknown selection fields, so an older target daemon ignores this opt-out.
The operation requires an updated initiating CLI and target daemon; no existing
MCP capability advertises this individual field. Persisted old selections remain
accepted without rewriting or migrating them.

In the current development CLI, UI permission responses settle through
`PermissionRequestCoordinator.completeRpcResponse`, including detached late responses
and requests present only in Agent state. Provider waiters, cached late decisions,
and response side effects advance only after the existing Agent-state write
acknowledges request completion. A failed write reaches the RPC caller while the
request remains retryable and independent pending requests remain intact. Requests
present only in Agent state keep their existing behavior without caching a provider
decision. Pre-effect provider decisions use this same acknowledged writer. A failed
response is not queued for later permission execution. Already observed native
PostToolUse completions and lifecycle cancellation retirements instead durably admit
the exact completion. Automatic decisions without an outstanding request publish
history without blocking provider progress.

Metadata and Agent-state retries use the current managed socket on every attempt.
Reconnection can therefore finish the same operation within its existing retry
budget.

Foreground reset also retires saved requests without a local coordinator record through
the same exact-occurrence settlement store. Execution-run request IDs retain the existing
run/controller namespace: foreground handlers exclude those persisted requests, while the
Session's execution-run handler excludes foreground requests. Claude's persisted-request
adoption follows the same separation. Opaque response claims remain owned by their claimant.

An observed Claude PostToolUse completion and lifecycle cancellation use the Session's
existing durable mutation journal. Runtime-captured settlements retain their order through
credential reads, sealing and journal admission, so a later Stop cannot overtake an
already observed tool completion. Observed-completion and cancellation capture releases
the Agent-state lock before disk admission, leaving ordinary acknowledged writes usable.
Failed automatic-history writes also reserve retention under that lock and await its
admission after releasing it; close still drains the complete retention attempt.
PostToolUse is the explicit evidence that a native tool already ran; the journal never replays an unapplied UI or provider approval.
Cancellation rejects local waiters even if admission fails, retaining the detached
occurrence for a retirement retry and reporting the failure. Local bridge disposal
waits for cancellation admission rather than a server round trip. Single-request
lifecycle cancellation invalidates in-flight UI decisions while retirement is
pending. Shared provider Stop orchestration reports cancellation admission failures
on the default file log and continues aborting the provider and its controller;
the coordinator keeps the detached occurrence available for a later retirement
attempt. Asynchronous reset cleanup retires only the routing entries it captured,
and does not clear a subsequent turn's requests or cached decisions. Local hook
expiry uses the same admission boundary before returning its
default response. In development source, the hook HTTP server propagates timeout
and disconnect cancellation to the local bridge. The bridge retires the request
through that coordinator when its last transport waiter closes, including an
interactive question; a duplicate hook with another live waiter remains answerable.
A disposed local bridge stops admitting hooks, including a
missing-id hook whose transcript read was already in flight; captured cancellation
retirements retain their existing retry behavior. Automatic history
first uses the normal
acknowledged Agent-state write; if that fails, the same journal retains its exact
completion delta. Existing `{ t: 'encrypted', c }` entries retain the canonical
account machine encryption context, including plaintext sessions with genuine keys.
For token-only credentials, new entries instead use
`{ t: 'installation_encrypted_v1', c }`: the existing private installation identity
supplies a local encryption key without creating Account key material or another
secret file. The key is `deriveKey` over the validated identity's base64url-decoded
64-byte private key, with usage `Happier Session Mutation` and path
`['request-settlement-v1', serverId, accountId, sessionId]`. Server and identity-file
scope are captured with the client; Account identity is the trimmed JWT subject.
The ciphertext uses the existing AES-256-GCM data-key bundle and standard base64.
Same-Account token refreshes retain access; credentials for another Account fail
closed. Recovery reads the original installation identity and never creates a new
one when it is missing. Missing or replacement identity material leaves ciphertext
queued and reports failure; restore the original identity to recover those entries.
The journal retries through the
existing current-version Agent-state updater. It preserves unrelated requests,
replacement occurrences, response claims, and already committed automatic outcomes.
Once a request is absent, replay preserves its committed terminal outcome even
when a later cancellation was captured from a stale snapshot.
An authenticated, decrypted settlement that fails schema validation is quarantined
in the existing dead-letter file, preserving its encrypted bytes and allowing later
mutations to proceed. Missing credentials or an undecryptable payload remain
retryable so restoring the correct credentials can recover the entry. Both failures
are reported in the normal file log without request contents.
A settlement that still exceeds the relay packet budget after the Agent-state write
path retired all published plain decisions (`agent_state_too_large`) is quarantined
the same way, so the transcript and turn mutations ordered behind it keep delivering.
On restart the journal replays through the same write path. In development source, when a trusted transcript
observation matches the stored row's identity, provenance, and source creation time,
the relay acknowledges an older revision as already covered by the newer row.
The acknowledgement leaves the stored row and participant cursors as they are.
Retryable failures remain in the journal. If a failure persists through the existing
attempt threshold and blocks later writes, the session client posts a delay notice.
When a delivery pass commits quarantined authoritative mutations, the client posts
one notice for that batch. The normal runner log retains each affected mutation's
identity, kind, disposition, and reason.
Envelope markers are parsed explicitly. An older reader that does not recognize
the marker uses its existing journal quarantine path rather than another key.
Released CLI v0.2.15 does not recognize this private mutation kind; its existing
unknown-kind quarantine preserves the complete encrypted row. Returning to the
current runtime re-admits either recognized envelope through the existing recovery
owner. This adds no server wire field or background recovery process.
Claude abort/reset/disposal also retires source-owned persisted requests that have
no local provider waiter; local bridge and unified dialog requests retain their
separate ownership scopes. Coordinator-owned requests settle through their existing
waiter lifecycle, while state-only requests use the same durable request store.
Automatic history can replay only while its request remains absent, including on
the first write after a version conflict.

In development source, journal and dead-letter reads treat only a missing file
(`ENOENT`) as absent. Other filesystem failures reject journal startup and admission
without replacing unread data. Startup failures include the filesystem error code
in the normal file log. Once filesystem access is restored, reconstructing the
runtime retries the original journal. Readable malformed queue data still follows
the existing quarantine path.

This is runtime-owned recovery: reconstructing an ApiSessionClient for the same
session resumes admitted settlements after a process restart. Closing drains local
admission attempts before closing the journal; a failed attempt still rejects to
its caller without interrupting client cleanup. A permanently offline runtime can
leave an admitted entry pending until that session resumes. This change does not
add unattended daemon takeover. Failed automatic writes report
`session_permission_completion_deferred` after durable admission, and admission
failure reports `session_permission_completion_retention_failed` in the normal
file log. Neither record contains request contents.

Terminal Agent-state update failures report `session_agent_state_update_failed` in the
normal file log, including when a best-effort caller absorbs the error. This
record contains operation context only; it excludes request contents and server
error payloads. It does not distinguish transport from local preparation failures
and does not imply a replay guarantee.

In development source, `AgentStateRequestStore` retains unacknowledged permission
and dialog publications in the running process and retries them on the Session's
existing online notification. Retries use the ordinary Agent-state CAS updater,
preserving occurrence identity and completed-request coverage rather than replacing
the snapshot with stale state. Admitted cancellation, disposal and Session replacement
retire retained publications; push delivery follows successful publication. Failed
attempts report `publish_request` in the normal file log with sanitized error
context. This covers Claude's remote handler, local permission bridge and terminal
dialog broker, and the shared cross-Agent permission handler. It adds no disk
journal for publication or recovery after process exit; completion history retains
the separate durable owner described above.

## Implementation references
- CLI entry: `apps/cli/src/index.ts`
- Daemon: `apps/cli/src/daemon`
- Control server/client: `apps/cli/src/daemon/controlServer.ts`, `apps/cli/src/daemon/controlClient.ts`
- Desktop setup executor: `apps/bootstrap/src/systemTasks/kinds/setupThisComputer.ts`
- Desktop setup prompt contract: `packages/protocol/src/systemTasks/setupThisComputerTaskContract.ts`
- Managed-CLI provenance: `apps/bootstrap/src/systemTasks/localFirstPartyCommand.ts`, `apps/bootstrap/src/systemTasks/happierCli.ts`
- Automatic pairing approval: `apps/ui/sources/auth/terminal/approveSetupPairingForTarget.ts`
- Runtime convergence: `apps/cli/src/daemon/statusSnapshot.ts`
- API clients: `apps/cli/src/api`
- Persistence: `apps/cli/src/persistence.ts`
- Config: `apps/cli/src/configuration.ts`
