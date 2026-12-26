# Providers

Providers are model sources such as OpenRouter, DeepSeek, Z.AI, Ollama, or LM Studio. They are separate from **Agents**, the executable coding tools such as Claude Code, Codex, OpenCode, Gemini, and Pi.

This distinction is a product and architecture invariant:

- an **Agent** owns executable behavior, session lifecycle, authentication to its native CLI, and the protocols it can consume;
- a **Provider contribution** describes a model source supplied by a plugin;
- a **Provider connection** is an account-owned configuration of that source, including endpoint overrides and credential bindings;
- a **Profile** is an optional launch preset. Profiles do not own provider endpoints, provider credentials, or provider model catalogs.

See [Agents catalog](./agents-catalog.md) for executable-agent ownership.

In 0.3 development source, the retained Provider runtime binding carries the
Agent's selected helper-model roles alongside its prepared adapter binding key.
Managed gateway creation, retained Session reopening and remote gateway placement
reconstruct the Agent binding through the shared daemon materialization owner.
Claude's default helper selection is an empty role map and remains distinct from
an absent selection: preparation pins its helpers to the selected Session model.
A preparation mismatch reports `claude_provider_binding_preparation_invalid`
through the existing sanitized failure cause.

In 0.3 development source, Provider plugins own vendor catalog decoding through
their declared `catalogParsers` and `commandParsers`. A contributed parser takes
precedence for its declared id; the host retains generic OpenAI and Anthropic
wire codecs for custom connections. Model-name interpretation and explicit
`reportsModelLoadState` facts belong to the Provider declaration and its parser.

### Connected Account connection tests (0.3 development)

`connectedServices.accounts.testConnection` is the shared explicit test for a
saved qualified account. UI and CLI use the Action executor; the established
Connected Account owner invokes the service runtime's optional `testConnection`
callback with read-only credential custody. A probe reads account, usage or
model metadata without inference, token refresh or credential mutation. Local
credential presence alone does not establish a successful remote test.

The result distinguishes `ok`, `needsReauth`, `networkUnavailable` and
`unsupported`, with secret-free reasons. A service or credential mode without a
characterized no-usage probe returns `unsupported`. ProviderConnection catalog
tests and Channel transport tests retain their distinct resource owners.

In 0.3 development, Devin Cloud validates the saved service-user key with
`GET /v3/self` and compares its organization with the saved binding. Factory
Cloud reads `GET /api/v0/environments`. An empty Factory list still confirms API
access. Cloud Start separately admits and checks the selected execution target.

Connected Account identity probes classify failures in the service runtime.
An ambiguous HTTP 403, rate limit, server error or network failure reports
unavailability; it does not establish that the credential needs reconnection.
HTTP 401 and explicit credential refusals retain their refusal behavior. Status
and refresh consume that same service-owned classification.

Testing saved credentials uses the same placement owner with a connection-test
operation: a native-import requirement applies to acquiring a login, while an
explicit browser reachability restriction still routes the test to a Machine.
Muse subscriptions with an inference key use the existing authenticated models
GET. A successful test on the Machine clears a stored Muse reconnect status
caused by unsupported refresh, using the tested credential and configuration
revisions. MSP usage/read returns cached observations and usage/refresh acquires a key,
so neither is substituted for that explicit no-usage test. Previously delivered
access-only Muse snapshots have no characterized read-only account-token probe;
their remote connection test returns unsupported. New Muse Team shares use the
brokered route only.

### Home Cloud Sessions from encrypted Accounts (0.3 development)

When Home storage policy allows plain Sessions, the Account owner can choose a
Home Cloud Session and authorize that Home to use the selected Connected
Account's static vendor key for Cloud Sessions. The Home and vendor can read
the Session. The Home stores the Session and its owner metadata in plain mode and
seals the opted-in vendor key copy at rest with the existing Saved Secret storage.
The original Connected Account key and other encrypted Account content retain
their existing protection. The App does not receive the stored copy back.
An API caller that posts a start directly sends its prompt to Home before Home
can refuse it for missing consent.

Withdrawing consent, replacing the credential or its held Saved Secret,
disconnecting the Connected Account, or switching the Account to plain mode
erases the copy in the same write. A new recovery key re-seals the original
credential at the same revision and leaves the consent in effect. Withdrawal
blocks new key acquisitions. Revoke or rotate the old key at the vendor to
invalidate it there.

### Passive managed gateway families (0.3 development)

The Muse-owned model capability projection publishes structured JSON output support for
`meta/muse-wonder-1.0` and `meta/muse-spark-1.3-contributor`. Meta documents the
capability for [Muse Wonder](https://dev.meta.ai/docs/muse-wonder). A schema-constrained
bounded Run through CLIProxyAPI v8.0.61 verified the exact Spark contributor model.
Both the native catalog and the gateway's SDK catalog generator consume that
one Muse-owned projection: reasoning support derives from offered reasoning options,
and tool round-trip support remains unknown. Source-specific membership, limits
and options still come from native model/list or the pinned gateway SDK.
The prepared Provider descriptor carries these facts to structured-analysis admission. Other Muse models remain
unknown unless their own descriptor establishes support.

The gateway chooser Action preserves matching passive declarations in
`unavailableFamilies`, including their contribution, purpose, qualified service
identity and declared `unavailableReason`. These rows explain unavailability;
they never become selectable or executable purposes. An unknown family without
a matching passive declaration retains the ordinary unavailable result.
The xAI row shares Grok's exported `xai` service identity. Workspace plugin
manifests and CLI declaration assets are published by the canonical bundled
plugin publisher from those same declarations.

### Cursor and Copilot native account sources (0.3 development)

The Cursor plugin owns user/service API keys, subscription browser sign-in and
import of the selected Machine's Cursor Agent login. Browser sign-in uses Cursor's
PKCE deep link and polling through the connected-account coordinator; it also
runs in the Account authentication artifact without a daemon. Native import
requires a connected Machine and reads the CLI's platform credential store.
Subscription credentials refresh through staged account settlement. Native launch
delivers API keys via `CURSOR_API_KEY`, or subscription access via
`CURSOR_AUTH_TOKEN` with `AGENT_CLI_CREDENTIAL_STORE=memory` to preserve the
Machine's original login. These subscription paths are development behavior;
vendor acceptance and subscription entitlement still require live QA. Pi/OpenCode
need a Cursor Connect adapter before they can use this source as a Provider.
There is no Cursor CLIProxyAPI family. The GitHub
plugin owns Copilot device/manual authentication and the existing GitHub token
record; Copilot consumes that record through its native purpose and
`COPILOT_GITHUB_TOKEN`. GitHub's public OAuth client comes from the existing
mode-scoped configuration owner; an absent client makes device login unavailable.
No entitlement probe participates in admission. Token-kind compatibility is
decided by GitHub's materializer, while native acceptance determines usability.
SCM identity and Copilot refusal remain separate outcomes. Copilot's ChatGPT and
Provider choices retain their own explicit routes. Neither source adds a gateway
family, secret store, native credential-file writer or independent quota scheduler.

In 0.3 development, machine CLIs declare authentication on their existing
`systemTools` contribution and use the shared `machines.agents.signIn.*` Actions.
GitHub CLI (`gh`) and 1Password CLI (`op`) declare their native status/login
commands there. Native sign-in opens the existing machine terminal; its command
environment excludes the tool's declared token/session overrides. GitHub native
login retains `GH_HOST` and lets `gh` choose its configured host; native status
uses `gh auth status` across its known hosts. Connected sign-in uses the existing
Connected Account coordinator.

GitHub CLI's `github.cli` purpose accepts the selected personal or directly
delivered Team GitHub account as process-scoped `GH_TOKEN`. Its Git credential
helper is scoped to github.com, resets that host's inherited helper chain, and
preserves other inherited Git configuration. No GitHub token or Git credential
file is written. Brokered Team delivery returns
`github_cli_team_brokered_unavailable`; native login is not a fallback for that
selection. With no bound account, native machine authentication remains in use.

Model and catalog probes admit only the selected Agent's declared Account
purposes. A saved GitHub or other machine CLI Account does not supply credentials
to that probe or block it when unavailable. Actual Session and setup processes
retain their explicitly selected CLI Account purposes and delivery refusals.
Associated terminals keep the Session's own selection. If its in-memory purpose
snapshot is unavailable after reattachment, retained Session selections can still
establish that no CLI Account is bound, so native authentication remains usable.
A bound or unreadable selection still refuses credential acquisition; it never
switches to current Account defaults or native authentication.

Machine CLI sign-in status exposes `credentialSource` as `connectedAccount`,
`machineLogin`, `none`, or `null` while the source cannot be resolved. The daemon
reads the requesting Account's purpose defaults through the same selection owner
as launch; a selected Connected Account takes precedence over native login.
This field describes selection, not credential availability: an unavailable bound
account does not fall back to Machine login. Native `status` remains a separate
observation. The per-Machine `useMachineCliSignIns` hook retains this source on
`items[].authentication` without reading credential material or adding polling.
Its separate nullable `installed` fact comes from the canonical runnable-executable
resolver: absent executables are false, unavailable execution scope is null, and
an installed CLI can still have unknown authentication. The hook lists only
installed CLIs; it does not infer presence from login state or credential source.
An older peer omitting this optional field leaves presence unknown.

Native credential-file presence follows the Agent's declared native home in the
final launch environment, including Muse's `XDG_CONFIG_HOME/muse/auth.json`.
A configured home never borrows credentials from the default home. An isolated
OS-user probe leaves file inspection to that user's native command.

Cursor subscription usage reads the DashboardService current-period usage RPC
with the stored OAuth access token through the existing daemon quota coordinator.
API-key mode remains unavailable. This RPC is undocumented and may change without
notice; failures use the existing typed quota-fetch errors.

### Kimi connected accounts (0.3 development)

The unreleased Kimi service owns regional device sign-in, manual Code/platform
keys and explicit import of the selected Machine's Node Kimi login. Import reads
the resolved `KIMI_CODE_HOME` config and its exact selected OAuth credential
reference; it neither scans profiles nor falls back to the retired Python home.
The daemon refresh callback retains refresh custody. Only explicit invalid-grant
evidence requires reconnect; policy refusals and inconclusive refresh outcomes
retain their provenance without declaring the grant invalid.

`KIMI_CONNECTED_ACCOUNT_LAUNCH` feeds the existing native-home engine for Session
and finite execution. The prepared launch uses the selected access token and
preserves the configured native session state. The selected credential's model response supplies the
native catalog. The host retains its context-window sizes for matching models
reported by the native probe, using the same response that configures the
native home. An unavailable selected default returns
`model_selection_required`. Resume checks use the declared session-file catalog.
For dated OAuth sign-ins in a runner-owned home, the runner installs and renews
the native access-only credential used by models, Moonshot Search, and Moonshot
Fetch. The Session keeps running after the writer acknowledges the update.
Older runners, separate OS identities and failed writes use the existing
between-turn restart. Real vendor acceptance remains a release-validation check.

Native consumers can request Code-key material and its regional Chat/Responses
or Anthropic base URL from this same service materializer. An OAuth grant or
Moonshot platform key cannot satisfy that Code-key request. The native Kimi
access-token delivery remains separate, and neither route receives refresh
credentials or starts another login.

Code OAuth and native-import consumers can also request `KIMI_CODE_BASE_URL`
alongside `HAPPIER_KIMI_ACCESS_TOKEN`. The stored account's `apiBase` selects
the endpoint; the configured region supplies it when no stored base exists.
`KIMI_API_KEY` remains restricted to Code API keys.

Demanded identity and usage retain upstream observations, including every
supplied window/reset and separate extra-usage money. Missing allowance stays
unavailable. Request auth produces selected headers, actual expiry and scalar
base/domain/device facts for the gateway adapter; it adds no executor or refresh
scheduler. Manual keys retain token kind and have no OAuth expiry or refresh.

The connected-account quota reader also reads Moonshot platform-key balances
through the stored regional API base at `/users/me/balance`. It reports the
available balance once (USD globally, CNY in China), with no inferred cap or
reset, using the existing daemon quota coordinator and typed fetch failures.

### Oh My Pi native account delivery (0.3 development)

Oh My Pi's connected-account purpose rows feed one preparation path for model
listing, Sessions and finite Runs. They consume Kimi Code key/OAuth material,
separate xAI subscription and API-key outputs, the Muse subscription bundle or
Meta key, Gemini key or file-backed Vertex service-account material, and
compatible GitHub Copilot tokens. Existing Claude/OpenAI routes and explicit
Provider bindings remain available. Mode alternatives share one service purpose.

The host prepares the private native home; the existing Oh My Pi serializer
writes environment references into `models.yml` so selected material takes
precedence over stored login. Refresh credentials stay with the service owner.
A new Session with a selected account requires an explicit model and otherwise
returns `model_selection_required`. Source composition tests use a fake ACP
child; installed vendor acceptance remains release-validation evidence.
Antigravity, Devin and Cursor delivery remain pending their native-mode proofs.

### Connected Account sign-in placement (0.3 development)

Portable authentication shares one plugin exchange and one authentication-attempt
owner across the app, daemon and CLI. The UI authentication host chooses placement
at attempt start. Expo and Tauri use their native HTTP host locally. The web
App runs portable modes directly. For a mode with a documented browser refusal,
the [Account authentication placement rule](./plugin-platform.md) uses the
person's selected online Machine, which must advertise
`connectedAccountAuthentication` V1 in its existing operation-capability
record; its installed authentication runtime owns that advertisement. Package
versions do not establish this support. Unsupported picker rows show the existing
Machine update indication. If only unsupported Machines are online, setup asks
the person to update Happier there or use the phone or desktop app before Continue.
The shared sign-in support decision also consumes the inventory's published
custodian scope: this sign-in picker offers only the person's own Machines,
omitting its “Shared with you” group, including Use and Manage grants. A retained
selection of another person's Machine explains that only its owner can sign in
on it. The shared Machine selector is unchanged by default for
other uses, and Home remains the authentication admission owner. When
Machines supporting this sign-in are online but none is selected, setup points to the existing Machine
picker before Continue. With no usable Machine online, setup explains the
requirement and offers the phone or desktop app. Home does not
proxy vendor tokens. Paste, callback and recovery remain addressed to the original
attempt's Machine, retaining that owner's state and PKCE; transport failures
surface through the existing typed results without automatic retries.

OpenAI stages its API key locally. OpenRouter verifies its inference key from
the browser or the native HTTP host. Anthropic verifies the API key with
`GET /v1/models`. The request requires the native HTTP host or a supported Machine
because the Anthropic endpoint rejects the browser preflight for the required
headers. These verification callbacks also serve the daemon.

The Antigravity and Codex native-import modes use the selected Machine's
Connected Service home resolver to offer installed Happier profiles. The initial
form returns profile titles and opaque selection values. The same authentication
attempt reads the selected profile's credential when it continues. The profile
source excludes groups and requires its own materialized credential file.

Claude OAuth declares `unreachable`. Its credential-free preflights on
2026-11-05 returned HTTP 403 and HTTP 400 without Access-Control-Allow-Origin
for the required JSON POST. The same audit observed Boat's token response
allowing a localhost origin and Railway's GraphQL preflight allowing the Railway
origin. Those observations predate the current App-side Connect placement.
Codex device OAuth's HTTP 530 and Cloudflare's rejected unregistered preflight
were inconclusive. The Cloudflare preflight did not exercise a registered
client's origin or a CORS-safelisted POST. Codex and Antigravity authorization-code
OAuth passed the tested preflight and retain their existing placement while
their actual callback journeys are measured. Passing preflight alone does not
prove the credential exchange. See the `connect-uncertain-1105` audit lane under
the amended “Portable sign-in placement” ruling. Established-credential refresh
uses its own placement.

Plugin failure diagnostics survive the shared attempt owner's non-reconcilable
outcome response. Claude's known HTTP refusals and credential identity mismatches
are conclusive results; only a lost exchange response remains outcome unknown.
For a Reconnect that rotates a held Saved Secret, the update owner uses the
revision of the exact resource it read for the update. The client seals the new
content but does not send it separately: the credential write carries it as
`savedSecretResourceUpdates`, and the Home applies it in the same transaction as
the credential revision check. If another edit wins the credential or the key,
neither changes. Other credentials that hold the same key keep their own records
and references. Only a present person's credential (app or terminal) can carry
these updates. Settlement reports
`connected_account_credential_secret_rotation_unavailable` when rotation is
unavailable. New resource promotion reports
`connected_account_credential_secret_promotion_unconfigured` when the host
provides no adapter or `connected_account_credential_secret_promotion_refused`
when the adapter returns invalid or unavailable.

Retained Sessions resume with their admitted Connected Account binding from
owner metadata. A cross-Agent transition clears the departing Agent's binding
and resolves the target through `resolveSessionSpawnConnectedServicesDefaultsPayload`,
the same Account-purpose default owner used by fresh creation. An existing
Connected Account is not selected merely because it exists. Agents with a native
sign-in launch requirement apply it when the session has no selected Account,
Provider or Team route. In 0.3 development, OpenCode's local auth listing reports
credential inventory. OpenCode opens the selected native model route, including
free models and models configured directly in OpenCode. On a shared Machine,
requester-scoped launches apply the native home and configuration environment
from the Agent declaration before starting OpenCode.
An `agent_signed_out` resume retains the shared launch diagnostic and request
identity through `session.open` and a committed `session.agentTransition` result.
The composer offers the existing Machine Agent sign-in recovery; the Action
diagnostic also explains selecting a Connected Account or configuring its default.
Neither refusal changes the committed target or discards pending input.

### Native subscription consumers (0.3 development)

Agent declarations own which Connected Account purposes appear in the shared
UI and Actions. Their declared credential kinds also determine account
availability through the shared inventory projection. Only a known kind outside
the declared set excludes an account; an unknown kind retains its health status
and can be selected without a fabricated reconnect requirement.
Authentication and refresh results may report an actual `credentialKind` fact;
the shared settlement and refresh writers persist it as credential metadata
`kind`, and the inventory producer projects that fact. The canonical legacy
authentication-mode classifier remains a fallback for recognized prior records.
Other kindless records remain selectable for Agent purposes. Pickers never infer
kinds from a service or mode.

A Provider family that declares supported kinds requires an observed matching
kind. Catalog lookup, launch and Credits carry the same refusal for a kindless
source. For an OAuth sign-in, use Refresh in Credentials. A personal token
needs reconnect because its health refresh does not replace credential metadata.
Vercel AI Gateway requires OAuth. Vercel provisioning can use a personal token
through its separate declared purpose.

Kilo uses its native OpenAI auth-loader hook with Happier's
qualified request-auth client: each Responses request obtains an access token,
and Happier retains refresh ownership. Native ACP resume remains available;
pre-switch reachability cannot be attested from Kilo's current SQLite store.

Oh My Pi's Claude purpose accepts OAuth, native-import and setup-token accounts
through `ANTHROPIC_OAUTH_TOKEN`. Its native ACP and model commands are `omp acp`
and `omp models --json`. DeepSec's finite Claude reviews use the same access-only
materialization contract, mapped to the native Claude SDK environment; an
explicit Codex or mixed harness is refused for a Claude binding. Both audit
stages share the admitted launch material. Neither integration receives refresh
tokens. These static credentials are rematerialized on a new or restarted run;
they do not renew inside an already-running native process.

In 0.3 development, Oh My Pi's purpose rows in
`packages/plugins/ohmypi/src/agent/auth/services/accountPurposes.ts` own native
account delivery. The same preparation serves model listing, Sessions and finite
Runs. Service plugins produce the credentials; OMP consumes their outputs without
copying their codecs or taking refresh ownership. Subscription and paid-key
purposes remain distinct, including xAI's separate native drivers and Muse's
subscription bundle versus Meta inference key.

The host prepares the selected native home. OMP's existing native serializer
writes credential environment references into `models.yml`, so stored native
login cannot override the selected account. Named native profile overrides are
removed for that launch. The existing home overlay preserves native YAML settings
and extensions while keeping auth databases, local environment files and selected
model configuration private. Native-default launches retain their original home.
A fresh selected-account launch requires an explicit model or returns the typed
`model_selection_required` failure. Native candidate catalogs remain unverified
until the canonical account catalog owner establishes account usability.

Antigravity, Devin and Cursor require their receiver-specific credential and
transport proofs before OMP purposes are activated. Vercel deployment credentials
remain ineligible for inference; an AI Gateway connected-account producer is
still required.

FX's Codex route has no built-in default model. A ChatGPT Connected Account
requires a resolved, nonblank model, including an inherited finite-run model.
Without one, its shared Session, terminal, finite-run and preflight preparation returns the typed `model_selection_required` startup
failure reason before acquiring credentials or launching FX. Native-unbound
launches keep their native model preferences.

FX uses the host-prepared native home and shared session state. Its released
0.0.14 parser requires an auth file containing account identity, expiry and a
nonempty refresh field, so the codec writes the access token with an unusable
refresh sentinel. Only Happier can refresh the account. FX requires restart and
rematerialization after expiry; writing a new file does not prove live adoption.
ACP, detached and terminal launches use the same preparation owner. In 0.3 development,
connected resume recognizes both the v0.0.14 session layout and the sessions-v2
layout used by FX revision `481104fdbc24`. V2 continuity retains the selected
session's log, lock and directory, including referenced blobs, through the existing
native state importer. Both `.fx/sessions` and `.fx/session-files` are materialized
as real directories: FX 0.0.16 rejects a symlinked companion directory during
ACP load, even when the v2 journal is present. The shared materializer creates
missing native state directories privately and sets real-directory destination
roots to `0700` on POSIX when importing them, including on rematerialization;
it does not recursively change existing native homes.

The FX External Sessions contribution reads the stable 0.0.19 journal from that
same native layout. It projects committed turns and resolves referenced blobs
within the session directory. The 0.0.14 conversation reader remains available
for history written in the earlier layout.

In 0.3 development, FX Provider bindings also use a private
`HOME/.fx/settings.json` to select an endpoint and model under FX's name for its
kind: `openai-chat-completions`, `openai-responses` or `anthropic-messages`.
Bearer credentials use a child-only environment key; an Anthropic `x-api-key` is
a header that names the same variable. Credential-free endpoints
remain credential-free. Native settings and shared session state follow
`FX_STATE_SHARING`, and custom routing headers are unsupported. In 0.3 development,
Session-bound Provider launches retain a real native HOME across Stop and resume.
Provider configuration is removed on launch cleanup; the native journal and blobs
remain in that Session's home. Replacement launches retain those writes and own
their configuration cleanup. Connected Account rematerialization likewise retains
writes made inside its real native state directories. The characterized native
contract is upstream source `481104f`; loaded native verification remains required.
The exact Vercel contribution, template and URL retain FX's native
Vercel gateway route.

Before a Provider-bound FX spawn, native status must confirm authentication,
credential source and the selected model. A refusal retains
`fx_provider_credential_source_mismatch` and carries a fixed verification-predicate
code in the existing `failureCause` diagnostic; native output and credential
values are excluded. Status failures distinguish a nonzero exit (with its numeric
exit code), truncated output and an invalid status response. Exec launch refusals
and cancellation retain their original cause instead of becoming authentication
verification failures.

Provider config parents remain private (0700 on POSIX), including when state
sharing created the directory before config projection. FX ignores an unsafe
profile directory and can report `UnknownConfiguredProvider`.

In unreleased 0.3 development, the Grok Provider adapter writes the selected
endpoint, model and public headers to a private native `config.toml`; Responses
and Anthropic endpoints add `api_backend` (`responses`, `messages`). Grok Build
1.0.100 reads per-model endpoints and credential references from that file.
Its `GROK_CONFIG` environment overlay drops those fields. The host supplies
the bearer in the child environment under the key referenced by the model,
so Grok can advertise `xai.api_key` during ACP initialization.
[Grok configuration reference](https://github.com/xai-org/grok-build/blob/main/crates/codegen/xai-grok-pager/docs/user-guide/05-configuration.md)

The local External Sessions source reads Grok Build 2.0.15 unified sessions
from `agent-host/sessions` under the selected Grok home. Each session's
`meta.json` points to an ordered root in its read-only SQLite blob store.
When a Connected Account imports that exact Session into a private home, the
CLI stages its metadata and a SQLite snapshot before detaching the borrowed
store. The snapshot includes committed write-ahead log records.
The SDK owns root decoding, AI-SDK message projection and byte-budgeted pages
for Grok and Cursor. Grok owns its file layout, stored query envelopes and
injected context markers. Committed root changes advance the linked transcript
and preserve the existing `grokHome` source identity and legacy JSONL cursors.
[Grok Build session management](https://docs.grok.com/build/features/sessions)

For a Provider-bound Grok Session, Happier retains the unified store in the
Session’s private native home across Stop and Resume. The host clears and
rebuilds the Provider configuration for each launch.

The admitted binding selects the advertised API-key method. Native Connected
Account authentication keeps its selected subscription or API-key method.
If the native CLI omits the selected method, the runtime returns
`grok_auth_method_unavailable` and preserves the selected billing mode.

Devin retains its vendor-managed login. Its documented
[authentication](https://docs.devin.ai/cli/enterprise/devin-auth) uses a Devin
account and vendor credential file; the current public contract supplies no
Claude or ChatGPT bearer injection seam. DeepSec's native Codex login is also
retained: managed ChatGPT home acquisition is not exposed to that delegated
execution runtime. These paths do not advertise unsupported Connected Accounts.
Account-backed turns, renewal and resume remain live validation work; native
source inspection and dummy probes do not establish billing or entitlement.

### Devin Cloud (0.3 development)

Devin's REST v3 Agent contribution uses a separate Connected Account purpose
from the native CLI. The credential runtime verifies the service-user
organization through `GET /v3/self`. The admitted Session checks the organization
on that same authorized bearer materialization before it contacts Devin. It
keeps the submitted organization and repository on the retained Cloud descriptor
and directs follow-up to the exact returned Devin Session ID.

Devin and Factory offer no stable live path. While a turn runs, whoever runs it
reads the vendor: the Home, or the person's computer where that one holds the
connection. An open page never does. Each runtime names the interval of its
vendor's own polling example in `cloudTranscriptReadingIntervalMs` (Devin 10 s,
Factory 5 s). `packages/agent-session-host/src/cloudTranscriptObservation.ts`
doubles the gap while nothing new comes, up to 60 s, which is our choice.
News, or a person opening or refreshing the Session, starts the pace anew.
Reading ends with the turn or the Session. Without a usable sign-in it waits for
a person's next look.

A stream that ends says nothing about the run. Cursor streams a run and then
asks for it (`GET` of that run). While the run hasn't ended, or Cursor gives no
answer, the same readings go on. Kilo streams only the first message of a task
and needs them for every follow-up. Neither vendor documents an interval; 10 s
is our choice. While a stream is open, a reading calls nobody.

A turn ends only with its own end:

- Devin names no turn. A status it already had when it took the message, also
  after a Home restart, doesn't end the turn until Devin shows something new.
- Every Devin `suspended` ends the turn with Devin's reason. When Devin had
  already answered and then fell asleep, the turn is complete.
- Factory can show the previous turn's `idle` right after a message. Only after
  it was seen working does `idle` without an answer end the turn as failed.

Stop reaches the vendor where it documents one: Cursor's run cancel, Devin's
`sleep` and Factory's `interrupt` (which Factory enables for some organizations
only). The turn ends when the vendor reports it. When Devin or Factory doesn't
confirm, the Session says so and names where to check, and closing the Session
still works. Kilo and Codex Cloud offer no stop: closing the Session only
disconnects Happier, and the vendor goes on. When a person closes such a Session
while its turn runs, the Session says so. `settleExplicitlyStoppedTurn` in the
CLI's `session/loop/lifecycle.ts` writes that line for every runtime that
declares `explicitTurnCancellationSupported: false`; the close doesn't wait for it.

When a vendor limits an account, `readCloudTranscript` returns `retryAfterMs`:
the vendor's `Retry-After`, or null without one. Every Session on that Connected
Account in the same process then waits, a person's look included. Without a
number the wait is the reading Session's next gap. Only where a vendor documents
requests a minute does the runtime also set `cloudTranscriptReadingSpacingMs`,
which spreads the account's readings (Factory: 100 requests a minute, three per
reading, so 1.8 s). Devin documents none.

While a reading gets no answer, `createCloudTurnRuntime` reports it once per
reason through the ordinary `turn-progress` retry, and clears it with the next
answer, also one without news. The turn stays open and Stop keeps working. The
Home publishes that state as `sessionTurnProgressV1`, like a computer does.

When a Home process ends while such a turn runs, the next one takes the turn up
(`takeUpRunningHomeCloudTurns.ts`): at start, and for a crashed process when its
Session expires. It reads with the rights of whoever sent the turn's message, as
an unattended request of theirs, and only if they may still write in the Session.
A Session somebody stopped stays stopped. The runtime needs `takeUpCloudTurn` and
the `agentTurnId` it gave at `turn-start`.

When a Home-run Session has answered and no message waits, the Home commits the
`ready` event, which also sends the notice. No computer does that for it.

The ordinary replay writer persists messages by vendor event ID, including
replies people enter in Devin. Devin marks messages sent through its API with
`origin: "api"`; the adapter omits those, because Happier already recorded what
it sent, also after a restart. Status, pull request links and cumulative ACUs
keep the Devin organization and Session as provenance.
Devin waits for input after every reply. That ends the Happier turn, so the next
message continues the same Devin Session. While Devin waits for approval, the
Session tells the person to respond in Devin and keeps the turn open. While
Devin works, its changing status and usage aren't stored as messages.

External Sessions Browse pages the hosted inventory in the organization
admitted for the selected Devin Cloud Connected Account. Link verifies the
organization and exact Devin Session ID. The linked Viewer uses forward
message cursors from that same source, where Devin remains the history owner.
[Devin REST v3 OpenAPI](https://docs.devin.ai/v3-openapi.json)

### Factory Cloud models (0.3 development)

Factory publishes model discovery through the Droid daemon. For a hosted
Factory target, the Agent's Cloud preflight declares that the Cloud API has
no published model catalog. The picker offers Factory's default and manual
model entry. The plugin declaration supplies both choices before account
materialization.

Factory accepts an explicit model ID when Execute opens an Environment or
Computer Session. Execute on a retained Session reuses its selected model.
[Factory Droid Execute API](https://docs.factory.com/droid-exec/execute-api)

### Vercel AI Gateway (0.3 development)

The development Provider plugin in `packages/plugins/vercel-ai-gateway` declares
Anthropic Messages at `/claude-code`, Responses at `/codex/v1` (shared by Codex
and OpenCode), and Chat Completions at `/coding-agent/v1`. It uses the ordinary
API-key connection/Saved Secret flow and remains hidden in the model picker by
default under the shared aggregator policy. The Provider also declares a
model-inference purpose for personal use with a Vercel OAuth Account. The Agent
receives the local broker endpoint and Session credential. The Session retains its
source selection for continuation, and the Provider alone admits and materializes
the selected source. The broker supplies
the configured team for catalog observation and sends both the `teamId` query
parameter and the `x-vercel-ai-gateway-team` header on inference requests.

Its public `/v1/models` parser is plugin-supplied through `catalogParsers`, not a
host Provider-id branch. Only language models enter the chat catalog; context
windows and explicitly advertised reasoning-effort values become canonical model
descriptors. Missing control metadata remains unknown, and budget/toggle controls
do not invent effort tiers. The SDK exposes Protocol's existing effort vocabulary
and builder for bundled and external parser authors alike. Vercel's catalog has
no structured default; the builder applies Happier's shared selection policy.
The authenticated catalog includes `vmc/<slug>` virtual models when Vercel
lists the alias's `model_slug` as a language model in the same response. The
manual-model path also accepts these IDs. The endpoint receives the ID
unchanged so that Vercel applies the routing saved for the virtual model.

For Personal managed OpenCode 2.5.1, a `vercel-responses` connection override
of `https://ai-gateway.vercel.sh/v1` uses Vercel's public Responses API. The
existing `providers.connections.update` Action accepts selected-model
`modelSettings.requestRouting` with `providerOrder`, `providerOnly` and
`fallbackModelIds`. Each request from a started or reopened Session carries
these values as `providerOptions.gateway.order`, `only` and `models`. Vercel's
saved virtual-model policy can override those defaults.
[Provider ordering](https://vercel.com/docs/ai-gateway/models-and-providers/provider-filtering-and-ordering)
[Model fallbacks](https://vercel.com/docs/ai-gateway/models-and-providers/model-fallbacks)

The connection detail and Connected Account source use the same credits parser
and Usage view. Sign-in supplies the selected team as a query parameter on
`/v1/credits`. The Enterprise and Flex plans show lifetime spend with the balance
hidden. In 0.3 development, the Vercel Connected Account quota read supplies the
selected Team's plan from the Vercel control plane with an empty meter list.
A successful Team read replaces an earlier quota failure for that Team. Gateway
credits appear in the Gateway Usage section. Team member model access carries
scope for inference only.

A Team admin can select the qualified Gateway purpose for brokered model access
from a Vercel Account connected through OAuth. A pasted access token is
ineligible for that purpose. The broker uses the purpose on the saved Team
source. The Team source owner returns `disclosure_not_allowed` for direct
sharing of the Gateway purpose.
Use a separate Gateway API key in Saved Secrets for an eligible direct share or
a Sandbox requiring native credential delivery. Supported brokered guest
placement exposes the existing local Session endpoint to the remote execution
target.

The [published development guide](../apps/docs/content/docs/agents/vercel-ai-gateway.mdx)
covers setup and limitations. Real keyed and signed-in Agent turns, renewal,
Codex model discovery, usage and Team withdrawal remain tenant-backed release
checks. The development path also requires validation on its carrying runtime.

### Kilo Gateway (0.3 development)

**Kilo Gateway** is a Provider connection in the bundled Kilo plugin. It uses
the public OpenAI-compatible catalog at `https://ai-gateway.kilo.ai/api/v1/models`,
including Kilo's automatic routing model IDs. Model entries preserve context
windows when the catalog reports a valid `context_length`. Chat Completions
uses the same origin. The optional Kilo key enables paid models, and eligible free models
can run anonymously. A connection can pass `x-kilocode-mode` for automatic
routing. Setting `x-kilocode-organizationid` uses that organization's model
list at `/api/v1/organizations/<id>/models` and bills requests to that
organization. The catalog uses the connection key and needs organization
membership. The public catalog applies when the organization header is absent.
[Gateway API](https://kilo.ai/docs/gateway/api-reference), [routing tiers](https://kilo.ai/docs/gateway/models-and-providers), [Kilo catalog client](https://github.com/Kilo-Org/kilocode/blob/v7.8.40/packages/kilo-gateway/src/api/models.ts#L191)

### Kilo Cloud (0.3 development)

The Kilo Agent declares a Cloud-only Kilo API key purpose. The selected Account
supplies both the authenticated hosted model inventory and the credential for
the Kilo Cloud CLI. The Cloud inventory uses the authenticated personal gateway
catalog and preserves only models eligible for Cloud Start. An unselected
purpose uses the paired controller's eligible native Kilo profile for Cloud
execution. Local Agent launch and sign-in use their own declared purposes.

### Cloudflare AI Gateway (0.3 development)

The development integration uses the ordinary descriptor-backed connection,
Saved Secret, Agent compatibility and Team source owners. It has no Cloudflare
runtime, router, Connected Account or usage meter. Only account Chat declares
a dynamic catalog. The remaining endpoint families keep their declared catalogs.
Local binding readiness describes local configuration. Refresh the catalog to
check whether Cloudflare accepts the account token.

The fixed Messages endpoint requires a connection address under
`https://gateway.ai.cloudflare.com/v1/<account>/<gateway>/anthropic` and an
unprefixed Anthropic model id. Under the approved pass-through contract, Claude
uses the user's real Anthropic API key in `x-api-key` and a separately bound
Cloudflare token in `cf-aig-authorization: Bearer …`; it sends no provider
Authorization header. The primary `apiKey` slot is the gateway token and the
Messages transport declares its additional `anthropicApiKey` Saved Secret.
Gateway-only, placeholder, stored-key and Unified Billing Claude modes are not
offered pending the named real-tenant release check. Cloudflare's
[Anthropic contract](https://developers.cloudflare.com/ai-gateway/usage/providers/anthropic/)
documents the distinct provider and gateway headers; native feasibility does not
establish tenant acceptance.

The contribution also declares native OpenAI Responses at
`https://gateway.ai.cloudflare.com/v1/<account>/<gateway>/openai`, using only the
gateway token and an unchanged, unprefixed OpenAI model id. Installed Codex
0.162.1 on Linux completed isolated streaming/tool continuation with this
configuration, including native model listing without a remote catalog GET and
explicit reasoning effort. This establishes native feasibility, not Cloudflare
entitlement or model quality; the pairing remains experimental. It uses the
existing Codex adapter with no OpenAI key or ambient native-auth fallback.
OpenCode's Responses declaration/materializer requires an Authorization bearer
key and refuses this gateway-only contract through the shared matcher, before
native launch. Other Agents still
need their declared credential/protocol intersection.

To use a non-default OpenAI key stored in Cloudflare, set
`cf-aig-byok-alias` in the native Responses endpoint's public headers. Enter
the public alias from Cloudflare. Leaving it blank keeps
Cloudflare's default key selection. [Cloudflare stored key aliases](https://developers.cloudflare.com/ai-gateway/configuration/bring-your-own-keys/)

For a gateway with response caching enabled, set `cf-aig-skip-cache` to `false`
and optionally set `cf-aig-cache-ttl` in seconds. The TTL follows Cloudflare's
response-cache limits. [Cloudflare response caching](https://developers.cloudflare.com/ai-gateway/features/caching/#cache-ttl-cf-aig-cache-ttl)

Account Chat is declared at
`https://api.cloudflare.com/client/v4/accounts/<account>/ai/v1`, with an explicit
`cf-aig-gateway-id` public header and Authorization bearer token. Its model id
keeps the `author/model` or `@cf/author/model` spelling. OpenCode 1.19.0/Linux
completed an isolated streaming Read/tool-result continuation using
`openai/gpt-4.1`; its native title request preserved the same policy too. This
proves that native configuration, not vendor entitlement or Workers AI model
tool capability. Other Agent/model combinations remain unmeasured, and the
unknown capability facts keep the pairing experimental. The catalog reads all pages
of `/client/v4/accounts/<account>/ai/catalog/models` using the connection's bound
Workers AI bearer. It exposes text-generation models and keeps manual IDs
available for aliases and routes. The model descriptor retains the catalog’s
`max_output_tokens` and recognized `request_formats` as `maxOutputTokens` and
`requestProtocols`. The connection's **Models** rows show those reported
formats. A row without an editable allowance also shows the regular reply
ceiling when the catalog supplies it. Endpoint templates still own the Account
and native URL, credential and protocol contracts. [Cloudflare catalog record](https://raw.githubusercontent.com/cloudflare/cloudflare-docs/production/src/content/catalog-models/openai-gpt-4.1.json) The shared Provider probe derives the catalog
path from the admitted account URL and authorizes each page on that same URL.
The [account REST contract](https://developers.cloudflare.com/ai-gateway/usage/rest-api/)
bills third-party inference through Unified Billing; it does not promise the
native endpoints' stored-BYOK behavior. These
families have distinct endpoint/auth/model contracts, so an ordinary address
override cannot switch between them. FX cannot preserve these custom routing
headers, and Gemini's protocol requirement remains. Copilot and Grok carry the account
endpoint's public headers; neither sends a key in `cf-aig-authorization`, so the
native gateway endpoints are not offered for them.

**Cloudflare AI Gateway (Account)** applies that account endpoint, routing
header and Workers AI Read bearer contract to OpenAI Responses and Anthropic
Messages. It preserves the vendor model ID and uses the existing manual
catalog. Actual protocol and tool support depend on the tenant and model.
Keep `/ai/v1` in the saved Account Messages address. Happier removes the
trailing version from Claude Code's launch base and the managed native path
projection because Claude Code adds `/v1/messages` at request time.
Use the account Chat endpoint for a published `dynamic/<route>` model. A
`custom/<alias>` model can use account Chat, Responses or Messages when the
alias has a target compatible with that protocol. Both names resolve within the
configured gateway. [Dynamic routes](https://developers.cloudflare.com/ai-gateway/features/routing/dynamic-routing/)
and [model aliases](https://developers.cloudflare.com/ai-gateway/features/routing/model-aliases/)
are configured in Cloudflare.

Account endpoint declarations expose optional vendor headers for an allowed
provider list, preferred provider order and price sort through the shared
Provider header editor. The gateway chooses eligible providers. [Multi-provider routing](https://developers.cloudflare.com/ai-gateway/features/routing/multi-provider-routing/)

**Cloudflare AI Gateway (Auto Router)** uses Chat at
`https://gateway.ai.cloudflare.com/v1/<account>/<gateway>/compat`. Its single
catalog model is `cloudflare/auto`. The chosen AI Gateway Run token goes in
`cf-aig-authorization`. The existing public-header editor accepts model and
provider allowlists and the connection-wide affinity override. The
`cf-aig-no-wholesale` default still applies. The documented request uses
Cloudflare's compatibility Chat endpoint, and the pairing remains experimental.
[Cloudflare Auto Router](https://developers.cloudflare.com/ai-gateway/features/routing/auto-router/)

The same plugin also contributes **Cloudflare AI Gateway (OpenRouter)**. Its
native Chat endpoint uses `https://gateway.ai.cloudflare.com/v1/<account>/<gateway>/openrouter`
and preserves OpenRouter model IDs such as `author/model:free`. It binds the
OpenRouter key to `Authorization: Bearer …` and the Cloudflare Run token, in
the separate `gatewayToken` Saved Secret slot, to `cf-aig-authorization: Bearer …`.
This separate connection type preserves the one-endpoint-per-protocol contract
and keeps its two credential destinations distinct from Account Chat. The
catalog is manual. Kilo and OpenCode bind both credentials and retain the
selected model ID. Each Agent has one isolated companion credential slot.
Compatibility rejects connections that require additional slots. The OpenCode
and Kilo adapters also refuse credentials whose bytes would change during
native inline config substitution. Live vendor acceptance remains unverified.

The request defaults are `cf-aig-collect-log:false`, `cf-aig-skip-cache:true` and
`cf-aig-no-wholesale:true`. These are deliberate public policy, never secret
transport. They suppress stored logs, bypass response caching and retain the
third-party prepaid-billing restriction respectively; upstream prompt caching,
Cloudflare exports and upstream retention are separate contracts. See Cloudflare's
[logging](https://developers.cloudflare.com/ai-gateway/observability/logging/),
[cache](https://developers.cloudflare.com/ai-gateway/features/caching/) and
[billing](https://developers.cloudflare.com/ai-gateway/features/unified-billing/)
contracts. An account-wide
AI Gateway Run token can reach every gateway and their stored keys in that
Cloudflare account, as documented by
[Cloudflare](https://developers.cloudflare.com/ai-gateway/configuration/authentication/).
Account Chat separately requires Workers AI Read; do not widen a token or
substitute a deployment credential. No Cloudflare balance or actual-charge API
is established by this integration.

### Connection usage and credits (0.3 development)

Foreground Connected Account materialization carries a status-read opt-in for
the selected account into the native Session open. It uses the requesting
Account's Settings and the existing status consent resolver. Antigravity uses
that decision when its native Session reports that the selected Google account
requires verification without supplying a link. The lookup uses the Session's
materialized token and publishes the verification link as a Session notice.

Optional `usageSources` on the canonical Provider contribution declare an endpoint
template, origin-relative GET path and plugin-local parser. Plugins register
`usageParsers` through the same activation/registration owner as catalog parsers;
the parser returns the existing Q1 meter shape, not a second balance model.
The runtime registry admits the declared parser once per finite probe or usage
read. That operation keeps its captured implementation through HTTP or command
completion; plugin replacement or withdrawal affects the next acquisition.
`providers.usage.refresh` uses the Account parser artifact and Account Saved
Secret binding for an Account-scoped public connection. A Machine-scoped
refresh reaches the selected Machine's admitted Provider HTTP client. Both
paths return existing Provider Account Usage snapshots per source. No
background polling, Session ledger or Account-settings observation writer is added.
Kilo's credits source declares `requiresMachineInBrowser: true` because its endpoint disallows browser reads.
The shared Action classifies this as a safe read on every surface, without default
approval. Explicit approval preferences still apply to a person's Refresh action.

In 0.3 development, a requester with Use access to a shared Machine can refresh
usage for their own saved Provider connection there. The Provider Action owner
supplies the signed Machine placement and requester Account catalog demand for
usage, saved probe, binding status, and model listing. The Machine reads usage
with the requester's admitted connection and credential bindings.

The Z.AI connection uses its saved key to read the personal Coding Plan's five-hour
and weekly quotas. The usage probe uses the authorization format published by
Z.AI's usage-query plugin. Each window preserves the vendor-reported percentage
and any reset time. Ollama Cloud reads the included balance and purchased credits
with its saved key. Legacy plans report separate session and weekly windows.
[Z.AI Usage Query Plugin](https://docs.z.ai/devpack/extension/usage-query-plugin) ·
[Ollama Cloud balance](https://docs.ollama.com/api/balance)

A source can declare an optional separate `billingCredential`, including a Saved
Secret slot and permitted transport. Account and Machine binding writers validate
that slot against the declaration. It never replaces the inference credential.
An unbound billing slot yields `not_configured` without a request or account-credit
meter; the host never falls back to the inference key. Each source captures its
credential and declaration authority at admission. Its finite read keeps those
facts through completion; later edits affect the next acquisition, while Account
identity and local cancellation still apply. Snapshots use provisional source-local
identity, not an inferred shared billing Account or a fabricated Connected Account revision.

OpenRouter's hosted connection refreshes its catalog through `/api/v1/models/user`
using the bound inference key. The returned model list reflects the user's routing
preferences and supplies the catalog's reported context windows. OpenRouter's catalog
parser reads its `canonical_slug` to identify the upstream model. The same refresh
uses the admitted key to page through `/api/v1/presets` and adds active presets as
`@preset/<slug>` IDs. If OpenRouter refuses the preset list, the refresh keeps the
inference models and a Responses binding can still use a manually entered preset ID.
The binding preserves automatic-routing IDs such as
`openrouter/auto` and `openrouter/auto-code` and the vendor's `:nitro`, `:floor`
and `:exacto` model suffixes. [Presets](https://openrouter.ai/docs/guides/features/presets#using-presets), [model variants](https://openrouter.ai/docs/guides/routing/model-variants/overview)

On a Personal OpenRouter Responses connection in 0.3 development, the existing
`providers.connections.update` Action accepts `modelSettings` for the selected
model with `requestRouting.providerOrder`, `providerOnly`, `providerIgnore`,
`allowProviderFallbacks` and `fallbackModelIds`. Managed OpenCode 2.5.1 applies
the saved defaults to each request when a Session starts or reopens. OpenRouter
receives the selected model in `model` and the backup IDs in `models`.
[Provider selection](https://openrouter.ai/docs/guides/routing/provider-selection)
[Model fallbacks](https://openrouter.ai/docs/guides/routing/model-fallbacks)

The OpenRouter v1 catalog can report a thinking default for models that offer
an On or Off choice. Managed OpenCode 2.5.1 carries a saved binary selection to
`reasoning.enabled` on Responses requests, including after the Session reopens.
Models with published effort tiers continue to display those tiers.
[OpenRouter reasoning](https://openrouter.ai/docs/guides/best-practices/reasoning-tokens)

The managed CLIProxyAPI source in 0.3 development also accepts an explicitly
bound OpenRouter API key Connected Account. The existing Provider catalog
observation supplies eligible model IDs from `/api/v1/models/user` for that
binding. The wrapper translates its Messages and Responses endpoints to OpenAI
Chat Completions upstream and uses the existing per-request credential lease
for OpenRouter. Connected Accounts verifies the inference key at `/api/v1/key`
and only materializes its Authorization header for `https://openrouter.ai`.
Team sharing uses the existing brokered and direct delivery policies.

OpenRouter's Chat Completions, Responses and Messages endpoints declare optional
`x-openrouter-cache` and `x-openrouter-cache-ttl` connection headers. OpenRouter
owns caching, cache lifetime and precedence with saved presets. Enabling it lets
OpenRouter retain matching responses for the configured lifetime. Happier leaves
both values unset by default. [Response caching](https://openrouter.ai/docs/guides/features/response-caching)

In 0.3 development, OpenRouter's catalog retains `structured_outputs` as
evidence for the model's Responses endpoint. Strict Walkthrough admission uses
the selected endpoint. The Walkthrough profile sends its output schema through
the native turn. On Messages, the catalog qualifies Claude Haiku 5.5 when the
model advertises tools. Claude Code uses its native `StructuredOutput` schema
tool with other tools disabled. A later OpenRouter refusal remains visible as
a Run failure. [OpenRouter structured outputs](https://openrouter.ai/docs/guides/features/structured-outputs)

OpenRouter's ordinary key also supplies day/week/month/lifetime spend and its optional
key allowance through `/api/v1/key`, labelled **this key**. Its separately bound
management key supplies account credits through `/api/v1/credits`. Vercel uses
its ordinary key for `/v1/credits`, producing remaining USD credits and lifetime
spend from that one response. Unknown caps stay null and reported negative
balances are preserved; neither becomes a fabricated percentage or zero.

DeepSeek discovers its current model IDs, context windows, output limits, and
advertised effort levels. The catalog descriptor retains the reported
`maxOutputTokens` for a response and `apiCapabilities.anthropic` for updates to
Messages system prompts and tools. The output limit is independent of the
context window and the inline completion budget. [DeepSeek Models API](https://api-docs.deepseek.com/api/list-models/)
The legacy Flash IDs `deepseek-v4-flash` and `deepseek-v4-flash-vision-exp` and
the legacy chat IDs resolve to the current Flash catalog entry. The static
catalog uses the vendor's exact 1,048,576-token context window for Flash and Pro.
DeepSeek uses its [stateless Responses API](https://api-docs.deepseek.com/api/create-response/)
for compatible agents. The API accepts the same scoped bearer as Chat
Completions and requires clients to send the conversation history on each turn.
The Responses reasoning control offers **Off** alongside the model’s enabled
effort levels. Codex carries the saved Session choice as `reasoning.effort`
with value `none`. [DeepSeek thinking mode](https://api-docs.deepseek.com/guides/thinking_mode/)

DeepSeek contributes `/user/balance` through the same admitted GET and
plugin-parser path. Each `balance_infos` entry produces a separate balance
meter with its reported `CNY` or `USD` currency; granted and topped-up balances
are already included in `total_balance` and are not added again. The existing
meter's optional `currency` presentation field takes precedence when formatting;
older `unit: 'usd'` meters without it still mean USD. CNY uses the existing
neutral `unknown` unit so an older reader cannot mistake it for dollars. No
conversion or cross-currency total is produced.

For Z.AI Coding Plan v4 Chat, OpenCode exposes the contributed thinking
switch for GLM-5.2 and GLM-4.7. The existing Session reasoning option saves
the choice. OpenCode maps it to `thinking.type` on the request. Models with
vendor-required thinking keep their supported effort tiers. A Team policy
that disallows the chosen value returns the existing reasoning-effort refusal.
[Z.AI thinking mode](https://docs.z.ai/guides/capabilities/thinking-mode)

A Provider model may list no effort levels. The Agent's optional
`sendsUnlistedReasoningEffort` declaration says which of these models still get
the chosen effort: `any_model` (Claude, Codex, Oh My Pi) or `reasoning_models`,
those the Provider reports as reasoning (CodeBuddy, Pi). Otherwise start
admission returns `provider_model_config_option_unsupported`. A reopened, reset
or forked Session that already carries such an effort opens without it.

`ProviderConnectionDetailScreen` mounts `ProviderConnectionUsageSection` for
connections with declared usage sources. The section groups money rows by
**This key** and **Account**, shows the observation date and Refresh, and binds
separate billing credentials through the existing Saved Secret controls. Its
resource dispatches through the real Action client and rejects stale
Account/Home/Machine/connection lifetimes. First presented demand acquires once;
overlapping settings and expanded model-source detail consumers share that
request at the existing account-usage resource owner. The key includes the
current Home, Account, Machine and the usage source, endpoint, parser and selected
credential facts consumed by acquisition. Connection renames, presentation-only
declaration edits, revision-only changes and unrelated credential slots preserve
the shared observation, including across focus changes and consumer remounts.
Hidden demand starts nothing, and the last remaining demand owns cancellation.
Ordinary refresh/failure retains dated last-known-good facts; credential or
authority retirement clears them. Automatic acquisition uses the executor's
non-interactive presentation constraint: when policy requires approval, it stops
without creating a prompt. Explicit Refresh retains the normal approval policy.

A committed usage push with captured `providerConnectionId` and `machineId`
invalidates only that connection's current authorized observation. It refreshes
while demanded; otherwise the next presentation acquires. The socket's captured
Home/Account fences the hint. Legacy/native usage without the exact source
continues to invalidate usage queries without inferring a connection from
current Session metadata. There is no timer, TTL, retry loop or background poll.
In the 0.3 development picker, the source browse pane shows one balance or allowance,
its observation date, Refresh, shared approval status and a link to the connection.
It uses the same usage resource as connection settings, without a billing read
per model or for collapsed sources.
Ordinary Agent Session cost remains owned by the existing Session usage-accounting
path, not this connection summary.

The Provider's optional `requestCost.endpointTemplateIds` and registered
`requestCostParser` extend that same contribution/activation owner for observed
terminal charges. OpenRouter declares its Chat Completions endpoint: the existing
external broker reader passes terminal JSON or final SSE usage to the plugin's
decoder, which reads `usage.cost` and ignores `cost_details.upstream_inference_cost`.
The admitted terminal DTO carries optional `reportedCostUsd` to the existing Team
usage writer with `costSource: 'provider_reported'`, USD and no stored estimate.
Its immutable request admission retains actor/resource/group attribution and
idempotency. Ordinary Session Agent observations remain their accounting owner;
the external observer does not book their requests a second time. Existing
price estimation and cost-mode projections remain authoritative for estimates
and selection between cost facts.

Reported per-request charges are supported only for OpenRouter Chat Completions
traffic through the external Team credential broker, not ordinary Agent Sessions.
Missing or aborted terminal usage stays unavailable; an explicit zero
charge remains reported. No Gateway compatibility-route `usage.cost` contract
was established in the current official Chat Completions, coding-Agent and
[generation-lookup documentation](https://vercel.com/docs/ai-gateway/observability-and-spend/usage).
The documented asynchronous generation lookup is a different operation and is
not polled here. Vercel AI Gateway requests and native Claude/Codex/OpenCode
requests have no per-request reported charge through this integration. OpenCode's
native `info.cost` remains an estimate; native API-equivalent cost is not charged
Gateway spend. Neither
this decoder nor account-balance reads expand Team cost-limit coverage.

## User experience

Users manage model sources under **Settings → Providers**. A provider connection may be a built-in plugin contribution or a custom OpenAI-/Anthropic-compatible connection.

The normal flow is:

1. Open **Settings → Providers**.
2. Enable a built-in provider or add a custom provider connection.
3. Bind an API key through Saved Secrets when the provider requires one.
4. Test the connection on the machine that will run the session.
5. Select one of the provider's models from the grouped model picker for a compatible Agent.

The DeepSeek connection's **Models** rows show reported Anthropic Messages
update capabilities. **Output allowance** may show the reported regular reply
ceiling if the model has no inline-completion or next-edit allowance. The editor
uses the corresponding vendor ceiling to check the entered value. Clear still
removes the saved allowance.

Provider setup is intentionally separate from session launch. Once configured, users choose a model rather than repeatedly choosing or re-entering a provider.

In 0.3 development, a custom OpenAI-compatible connection with **Fetch models**
enabled defaults to `/models` under its base URL. A base URL ending in
`/v1beta/openai` probes `/v1beta/openai/models`. An explicit models path is
relative to the origin and takes precedence, including on existing connections.
HTTP 401, 403, and 404 from a custom models endpoint prompt you to review the
connection settings. These statuses alone cannot identify a rejected key.

In 0.3 development, a contributed connection’s **Manage plugin** menu action opens the contributing plugin’s existing Store detail page. Its Update/review owns the current-to-proposed version and access changes; opening the link never starts an update. Providers remain plugin contributions, not a separate registry kind or revision-comparison surface. Custom connections and opaque contribution identities have no plugin destination.

In 0.3 development, saving an API-key connection, or a new keyless external
connection with enablement, with a selected Machine runs the existing Provider
probe once. Saving a keyless managed service never starts it.
The save remains committed when verification
fails, and the Action returns the probe's typed refusal on the connection.
An answered probe supplies the Machine's published health summary. Without a
Machine, or when the network cannot verify the key, the connection remains
Not verified. Enablement grants access to the configured source; it does not
attest credential health. Contributed and custom connections share one verification owner across UI,
CLI, plugin SDK and Machine RPC adapters; no additional credential validator
or retry timer participates.

In 0.3 development, saving a new connection with enablement also enables a
loopback or private address on the selected Machine, through that Machine's own
enable operation. If the Machine refuses or cannot answer, the connection stays
saved and carries the typed reason. Other Machines still need their own
enablement, and without a selected Machine no Machine is enabled.

A public-looking address can lead to a private one, for example through a
company network. The person gave that address once for all of their Machines, so
no Machine asks again. Only an address that is itself local or private is turned
on per Machine, and cloud metadata addresses are never reached.

In 0.3 development, Saved Secret readiness is decided by the materializer for
the admitted Account snapshot. Connection descriptions, model picker projections,
probes and Session launches consume that materializer; they do not infer readiness
from a matching Settings object in the daemon. An unavailable catalog retains its
typed retry recovery. A missing binding retains the add-secret recovery, and one
connection's credential failure remains local to its inventory row.

Team defaults and Session model discovery consume the same launch-readiness
owner. Its typed refusal preserves Home's resource repair, unavailability and
policy causes even when the resource projection omits choices and models.

In 0.3 development, `ProviderSettingsIndex` keeps the root as a home over
`ProviderConnectionsSettingsScreen`, rather than redirecting to a connection.
Its rail's All entry returns to the same root; explicit connection and
`newProviderRoute` authoring routes retain their existing owners. The home
consumes the same Account declarations, connections and selected-Machine facts,
including feature and foreign-Home admission. Account connection choices remain
usable without a Machine; local discovery/start and testing retain their exact
target requirements.

In 0.3 development source, header, invitation and Custom endpoint Add entries
open the same shared capability picker; Custom endpoint opens it at the custom
form. Selecting a contribution or Custom
continues through the existing authoring route; keys, probes and model setup
remain there rather than running during picker browsing. Found/local choices
share the collection's existing exact-Machine enable/start continuation.

The development Add picker groups that selected Machine's found candidates and
local installations before the declared model providers. Its detail data comes
from `providers/catalog/providerDeclarationDetail.ts`, projected from admitted
Provider and Agent declarations: API-key requirements, declared catalog strategy
and static models, source identity and provenance, and positive fits from the
shared Protocol compatibility resolver. A fit can be experimental and names the
declared model used to establish it; it does not attest installation, entitlement
or runtime readiness. Probe-only catalogs may not establish a fit until models
are known. Missing authentication facts and plugin package versions are omitted;
the declaration schema revision is not a plugin version. Browsing performs no
credential materialization or model probe. The detail section composition and
light/dark/phone acceptance remain with the Store UI integration.

Only the rail's presented filter/query controller answers column Actions while
the wide home is beside it. A Settings-search reveal uses the existing page
variant so the requested control remains reachable. Whole-page denied/empty
states retain their pane claim; a populated home preserves its column. This is
a development-source routing contract, not completed visual or release evidence.

Local providers are machine-aware. A detected Ollama or LM Studio service appears for the machine on which it is running; using its models requires that target machine to be authorized and available. Account-only browsing can show declared static and manually entered models without asserting that a local service is running. A local/private endpoint must be enabled per machine before Happier resolves its secret or sends it network traffic.

The LM Studio native catalog carries each language model's reported maximum
context window, tool-training flag, and supported reasoning-effort tiers into
the shared model catalog. A loaded instance with a custom API identifier appears
as a selectable model using that identifier and the instance's configured context
window when reported. Each Agent determines which effort values its transport can
apply. [LM Studio model list](https://lmstudio.ai/docs/developer/rest/list) ·
[Custom instance identifiers](https://lmstudio.ai/docs/cli/local-models/load)

The Machine-scoped Models inventory (`providers.models.list`) reports
`unloadInstanceId` for each exact loaded instance when local model management
supports Unload. A model can be loaded in aggregate when an instance under a
different ID is loaded. The Models page shows **Unload instance** on the exact
instance rows. The inventory carries current observations for the admitted
connection and Machine.

The Machine-scoped `providers.models.unload` Action admits an exact instance ID. It uses the existing local-model management grant and transport, sends `instance_id` to the LM Studio contribution’s unload endpoint, and refreshes the catalog after an acknowledgement names that instance. A catalog-refresh error accompanies the acknowledged unload. [LM Studio unload](https://lmstudio.ai/docs/developer/rest/unload)

Ollama Cloud is a separate connection in the Ollama plugin. It uses `https://ollama.com/api/tags` for hosted model identifiers and the connection's saved API key for inference. Its native, OpenAI and Anthropic endpoints constrain credential delivery to `ollama.com`. The vendor serves the catalog publicly, so catalog success does not establish inference access. [Ollama Cloud models](https://docs.ollama.com/cloud/models) · [Ollama API authentication](https://docs.ollama.com/api/authentication)

The CLI mirrors the same ownership:

- `happier agents ...` manages executable Agents and their runtimes;
- `happier providers ...` manages model-provider connections, probing, and catalogs.

## Identity model

### Editor inline suggestions (0.3 development)

Inline and next-edit Provider refusals retain the existing `ProviderErrorV1`
under the language-intelligence `provider_error` response. The editor retains
the Provider code and Saved Secret repair reason instead of relabelling a stale
binding as an unavailable model or a missing credential as a signed-out state.

The editor's `ai.inlineSuggest` query uses the existing Machine language-intelligence
RPC family and executes in `apps/cli/src/providers/inlineSuggestions.ts`, independently
of language servers and coding Agents. Account policy `filesEditorAiSuggestionsV1`
owns opt-in, the exact connection/model, excluded paths and disabled languages.
The Machine checks that policy before Provider preparation, credentials and dispatch,
then checks current policy and source authority again before returning a result.
The installed Provider settings are available to their Account from another
device. A guest receives `provider_authorization_changed` before the daemon
opens those settings. Workspace language-server queries retain their existing
workspace admission.
The request supplies only the active buffer's prefix/suffix, path, language, caret
and version; it cannot supply an upstream URL, header or key. It is a typing aid,
not a `code.*` Action, transcript event or automatic file write.

Provider `inlineCompletion` declarations name an admitted endpoint, origin-relative
path, wire encoding and mode: native FIM, raw FIM template or explicit chat fallback.
The exact model descriptor selects an operation and supplies tokenizer/context facts.
Chat compatibility and a model name alone do not establish support. Native Ollama
uses [`/api/generate` with `suffix`](https://docs.ollama.com/api/generate); the declared
Qwen2.5 Coder 1.5B base checkpoint supplies its three-marker FIM template and
[byte-level BPE tokenizer](https://huggingface.co/Qwen/Qwen2.5-Coder-1.5B/blob/main/tokenizer.json).
DeepSeek FIM uses a distinct declared
[`/beta/completions` endpoint](https://api-docs.deepseek.com/api/create-completion/)
and the ordinary runtime credential transport and grants. The operation's path and
encoding participate in connection security fingerprints, so changing them withdraws
the old grant. No host Provider-id branch rewrites a chat endpoint into a beta route.

`budgetInlineCompletionContext` is the shared model-owned context allocator.
For a declared byte-level tokenizer, UTF-8 byte length is a conservative token
upper bound; nearest-caret windows retain complete Unicode characters and fit
context minus prompt overhead and output allowance. The connection's explicit
per-model `maxTokens` setting supplies that allowance when the model declares
none, or overrides a declared allowance within its output/context limits. In 0.3 development, the existing
`providers.connections.update` Action accepts a `modelSettings` patch keyed by
exact model id, for example `{ "qwen2.5-coder:1.5b-base": { "maxTokens": 128 } }`.
This is an explicit preference, not a suggested default. The revision-checked
Account writer merges supplied fields, preserves other models and omitted
preferences, and removes a model's overrides when its patch is `null`. Clearing
only `maxTokens` with a null field preserves temperature and restores any catalog allowance.
Missing context, tokenizer evidence or usable output settings leaves the model
unavailable. DeepSeek's [documented FIM output boundary](https://api-docs.deepseek.com/guides/fim_completion/)
is 4096 tokens; the DeepSeek Pro contribution declares that usable allowance,
so a fresh connection needs no manual output setting. No undocumented allowance
is inferred for the Ollama base checkpoint. The picker admission owner
`getFileEditorAiSuggestionModelEligibility` returns an explicit exclusion reason
and connection/model identity, allowing the UI to link missing-allowance models
to their existing Provider Models editor. The editor's
`useProviderModelGenerationSettings` hook writes through
`useProviderConnectionMutation`, not a separate settings writer or model catalog.
The existing Settings → Providers connection Models page composes that hook in
its Generation settings / Output allowance editor; missing-allowance picker
rows link to the same editor rather than disappearing silently. Rendered/live
journey validation remains part of the 0.3 integration boundary.
Both Account-only and Machine catalog rows carry the same
descriptor with these connection settings applied, without creating a synthetic
Agent or a second model catalog. The picker and Machine inference retain the
same context/output admission checks.

External endpoints reuse canonical connection resolution, fresh DNS evidence,
Machine/Account grants, SavedSecret materialization and pinned sockets. Managed
connections borrow a current explicit Start claim through the existing service
custody owner; inference cannot establish or revive a stopped runtime or issue a
separate background warmup. The upstream server may load a model while serving
the requested completion. A cancelled query cancels its
HTTP lifetime; it does not promise that an upstream Provider will refund work.
Responses preserve insertion bytes and actual reported token usage. An absent cost
stays unknown; no pricing estimate is presented as an actual charge. Upstream error
bodies, prompts, credentials and generated text are not logged by this path.

The development `ai.nextEdit` query extends this same admission/materialization
path. A model's `nextEdit` fact selects a declared `next-edit-codec` operation;
the first supported codec is `rewrite-window-v1`. It encodes chronological
active-file changes and an explicit whole-file target as original/current/updated
sections, through the selected raw completion endpoint. It does not infer support
from a model name or fall back to chat or FIM. The connection's existing per-model
output allowance applies to this operation too. The complete encoded prompt must
fit its declared context after output allowance; history can be shortened at that
boundary, while target text cannot be silently narrowed.

The editor preference selects ghost text with `modelId` and next edit with
nullable `nextEditModelId`, on the same connection. A null next-edit choice can
use `modelId` only when that exact descriptor declares `nextEdit`; an explicit
choice is never substituted. Catalog eligibility and Machine admission check
the requested operation, not either editor capability interchangeably.
The Machine checks that operation's selected id, the separate next-edit opt-in and the shared exclusions before
credentials and dispatch. Only a natural completed response can become a rewrite;
a length stop is refused. Predicted ranges remain data for the editor's guarded
preview/apply flow and never reach a Machine file writer. This is unreleased 0.3
source, with rendered and real-model acceptance owned by the editor UI boundary.

### Provider contributions

`ProviderContributionV1` is plugin-owned, declarative, and immutable at runtime. It contains provider facts:

- stable contribution id and display metadata;
- endpoint templates and their wire protocols;
- public, non-secret headers;
- credential requirements and permitted transports;
- static and/or probed model catalog declarations;
- optional usage sources and their separate billing-credential requirements;
- optional `quotaTelemetry` declarations for provider response headers, SSE events and typed error fields that disclose quota or rate-limit information;
- compatibility capabilities and explicit overrides;
- safe local-process detection descriptors for local providers;
- optional legacy-profile migration descriptors.

In 0.3 development, the broker looks up `quotaTelemetry.errorFields` by the upstream
error type or numeric error code. Field names can identify a top-level property
or a nested path such as `metadata.headers`. OpenRouter declares the rate-limit
details in its 429 body and the credit details in its 402 body. Recipients with
hidden quota still receive the error code and `metadata.limit_source`.

The canonical schema is `packages/protocol/src/providers/contributions/v1.ts`. First-party contributions live in `packages/plugins/<providerId>/src/provider/contribution.ts` and are projected through the same plugin contribution registry used by third-party plugins. Built-in providers must not bypass this path.

### Provider connections

`ProviderConnectionV1` is user-owned account configuration. A contribution can have multiple connections—for example, personal and work OpenRouter accounts or two Azure deployments. A connection contains:

- a stable `providerConnectionId`;
- a contribution reference or a fully typed custom-provider template;
- a display name and default/named role;
- account-wide or per-machine endpoint overrides;
- optional model-id-keyed generation settings (`temperature` and `maxTokens`);
- a monotonic revision and timestamps.

Credential bindings, enablement, machine grants, visibility choices, and manual models belong alongside connections, not inside the immutable contribution. Raw credentials remain SavedSecret resources. The canonical schemas live under `packages/protocol/src/providers/connections/**` and `packages/protocol/src/providers/settings/**`.

In 0.3 development, a Plain Account's Provider catalog update declares all
Saved Secret references and supplies a revision proof for each newly added or
changed binding. Home compares the connection, scope, Machine and slot
against the exact predecessor held by the catalog write's revision check. The
same reference in a new slot still needs a proof. Initial writes, composite
Saved Secret changes and E2EE Provider writes supply all proofs. Use matching
0.3 App and Home builds for Plain updates that omit retained proofs.

In 0.3 development, Account connection descriptions distinguish a pending Machine
declaration read (`sourceStatus: 'loading'`) from a settled missing source
(`unavailable`). The Machine declaration reader supplies that lifecycle fact.
A settled Account plugin disable from Plugin Availability withdraws the
plug-in's declarations from App Account Provider descriptions. The saved
connection remains visible as Source unavailable. Account gateway
descriptions use the shared managed-purpose binding resolver to retain
`managed_purpose_bindings_missing` before a Machine is selected. Machine enable
and explicit local start preserve that same reason when a required Account or
group binding is missing. Managed connection updates reject a Team resource
reference at the purpose slot with a field issue explaining that the slot needs
a connected account or group owned by the Account configuring the Provider.
Provider failure
normalization consumes the shared Action failure carrier and keeps its typed
cause and optional request ID. A daemon cause without a Provider recovery code
remains in `failureCause`, including across a subsequent Action wrapper; raw
exception prose is excluded. Stale Account and Machine grant repairs expose
their respective scope through the Provider error presenter.
Connected Account catalog failures retain their exact qualified Account or Pool
in `ProviderErrorV1.connectedAccountTarget`; saved-connection failures retain
`connectionId`. The existing `review_connection` recovery opens that source's
settings through its route owner, never through a synthetic model-group id.
Connected Account settings currently use the active Home; cross-Home routing
is a separate existing limitation. In 0.3 development, a Connected Services Action
that loses its Home reply carries the request ID and the
`connected_services.home_request` cause. The Home request owner logs the code,
stage and ID. An unacknowledged mutation still reports `outcome_unknown`.
Launch and turn wrappers use the same Action cause projector, including causes
carried by `PluginError.data`; Provider errors retain those facts alongside their
recovery code. Broker refusals keep the existing closed reason and optional
sanitized cause. At the Session boundary, the runtime cause reader translates
Provider causes using the phase already supplied by the launch or turn owner.
The optional `actionCause` retains the full original Action diagnostic, including
its phase and uncoded error class.
Native Session causes remain in `SessionRuntimeFailureCauseV1`; neither carrier
includes arbitrary exception context.
In 0.3 development, the shared native vendor-cause projector also retains decoded
HTTP status, vendor code and an adapter's supplied retryability when the failure
has no classified refusal. Pi supplies its existing retryability decision;
OpenCode forwards native retryability when supplied. Both use the same projector.
A known typed refusal remains authoritative,
and absent gateway facts do not establish a cause.


Failed Machine endpoint observations in 0.3 development retain the optional typed
`failureCause` through runtime-state persistence and connection descriptions. The
connection presenter uses that observation for both reopening a detail and the
result of Test; the Providers rail consumes the same check through the shared
Machine-check snapshot. Endpoint access describes the configured route, not proof
of reachability. Older observations without a cause remain readable and use the
Provider error-code fallback. This additive development shape requires matching
strict-schema UI and daemon peers; it does not change the runtime-state version.

In 0.3 development, an explicit model refresh for a saved Account-scoped
public connection invokes its admitted catalog parser and returns the fresh
observation with the same model merge policy. A failed refresh returns its typed
endpoint cause. The Account binding-status Action describes the declared
compatibility of the saved connection, Agent and model. A Session binding check
continues to use the exact Machine and persisted launch binding. A placed
gateway uses its admitted probe and model reader on its hub.

In unreleased 0.3, a manual Provider model can declare its context window in
tokens through `providers.models.manual.add`. An explicit context window from
the active catalog takes precedence. Kimi requires this fact when selecting a
Provider model. The compatibility resolver returns `model_context_window_required`
when it is missing, before the launch adapter writes the native config. Existing
model entries can omit the field. Use matching 0.3 manifest, Protocol, SDK and
client builds for the new field and refusal.

In 0.3 development, draft Test admits a missing SavedSecret reference even when
the template requires a key. The Machine draft-probe owner returns the existing
`provider_secret_missing` / `add_secret` result before DNS or Provider dispatch.
The request fields and result variants are unchanged; an older strict daemon may
still reject this incomplete draft, so this guidance requires matching peers.

The 0.3 development storage contract groups connections, grants, bindings,
manual models, visibility/confirmation choices and unresolved migration conflicts
in one private Account catalog owned by `connections/connectionRowsV1.ts`.
`defaultsByAgentTargetKey` is deliberately excluded: the genuine preference is
`providerDefaultModelSelectionsByAgentTargetKeyV1`, with its typed shape owned by
`selection/v1.ts`. A missing connection does not erase selected intent or imply
native fallback. Catalog revision and Account Settings revision are separate
authority facts. Retained `providerSettingsV1` is an import source, not a second
current persistence contract. The canonical importer initializes and rereads the
destination catalog before retiring the retained source and normalizing Settings
history; incomplete cleanup remains explicit. See [private catalog encryption](encryption-account.md#private-agent-provider-and-connected-account-catalogs-03-development).

In 0.3 development, Account-scoped connection CRUD, Account endpoint and SavedSecret
bindings, manual models, visibility and confirmation persistence use the shared
`connections/accountProviderActionV1.ts` semantic owner. UI and CLI adapters capture
the Account catalog and write through its revision-checked CAS boundary; these
operations do not require a selected machine or fall back to machine-RPC writes.
Machine-scoped grants, bindings, probes and model refreshes use their Machine
authority. Local detection, model loading and execution also use that authority. A successful Account write
does not prove runtime access or endpoint health.

On another person's Machine the requester's own device brings the facts, sealed to
that installation: Describe carries the saved connections (references only; a list leaves out
model settings, and headers until the connection is on there), and every
other operation carries the one selected connection (`selectedConnectionV1.ts`).
`resolveProviderActionOwnershipV1` declares where each Action's input names that
connection; the App and the terminal both read it there. Usage of a connected
account names none and stays with the Machine's owner. A test before saving brings the
connection its form describes and the one key picked in it: pressing Test for that
Machine is the consent for that one test, and nothing is saved from it. A forced
refresh runs with the requester's own connection and accounts, as an ordinary read does. An
Account-wide enable covers the requester's own Machines, so another person's Machine
needs its own Machine grant. That Machine resolves the grant and returns it; the
requester's device saves it. Only with that grant does the device add the connection's
key, for that one request. A Session start names the key by reference and receives it as
the Session's own grant, never in its start values; that grant lasts as long as the Session.
The Machine's owner gets neither the
connection nor the key.

Provider settings read the Account projection independently before requesting
selected-machine facts. The open Machines section lists the Home's selectable
Machines and reads the connection on the selected Machine. Selecting a peer
loads that Machine's own result. A typed Machine failure stays in the section,
while the Account connection and its editor remain available. The rail, header and
Models summary show the Account static/manual catalog's shown and total counts,
independently of machine runtime model counts.
The shared Account catalog projection owns that merge and visibility policy.
In 0.3 development, Account read Actions await the existing catalog initialization
and retained-source transfer even when no catalog observer is mounted. A fresh
Account therefore stays loading until its admitted empty catalog can be described.
The Protocol error classifier preserves machine-offline, timeout and transport
causes with their typed retry recovery. Only malformed successful read responses
become `provider_rpc_response_invalid`; unknown failures, typed refusals and
mutation outcomes retain their own recovery semantics.
An unavailable Account catalog retains `provider_catalog_unavailable` with Retry,
independently of Agent or model-endpoint availability. Authoring route seeds follow
the selected machine identity while its execution target resolves; resolution
alone does not discard the draft, and actual target or Account changes still retire
machine-derived candidate defaults.
After a connection mutation, the canonical Action classification also determines
refresh scope: Account edits refresh active projections on that Home across
machine targets; machine edits refresh only the exact machine. Hidden projections
resume demand when revealed, and foreign Homes are not refreshed by that write.
In 0.3 development, enable and disable operands both require an explicit
`account`, `machine` or `connection` scope. Connection-wide disable clears all
grants; re-enabling the connection explicitly admits Account access rather than
silently choosing a scope. The shared Provider Action placement classification
distinguishes Account catalog operations, Account default settings, and machine
execution; the Account catalog adapter does not own default settings writes.
Approval review uses the existing retained-destination navigation owner, keeping the originating
draft and result custody mounted instead of treating review as a discard.
Provider approval fields come from the shared Action spec and its safe input
projection: supplied names, endpoints, protocol/auth/catalog changes, slots
and placement are visible, including explicit resets. SavedSecret references
and public-header values are excluded. Where inputs contain only an identity
and proposed values, this is a proposed-change summary, not an old/new catalog
diff or an inferred display name.
Provider Batch submit approval shows the model, inference endpoint and request
count. Request bodies are held for approved execution and removed from settled review.
In development source, a model confirmation's connection reference retains its
Agent target. Team approval readers use that target to demand the application-qualified
entitled catalog and match the existing opaque confirmation source, displaying
`Resource name · Team name` without reading the custodian's private connection.

Development approval floors distinguish a display-only connection rename from
consequential configuration. `providers.connections.update` is safe only for
validated display fields; credential, endpoint, slot, placement, helper-model,
enable/grant and delete operations retain danger and approval by default.
`session.model.set`, including a gateway route switch, stays safe.

The development friendly `happier providers` commands send reads, authoring
previews, mutations, probes and model loads through the same canonical Action
executor as generated Action leaves. Default listing and Account editing do
not request a machine describe. Standalone authoring reads admitted declarations;
it does not acquire the daemon-applied executable plugin runtime. Candidate
review and unresolved local endpoint choices still require machine observation
through the shared contribution-creation placement rule.
Reference-only writes retain its deferred approval result rather than reporting
an unapplied effect as success. Prompted SavedSecret material stays private to
the exact CLI Action and cancellation signal while the existing approval owner
waits; rejection, cancellation or retired origin cannot promote the Secret or
catalog change. Approved promotion uses the incumbent atomic writer. A genuinely
machine-scoped preparation retains its captured local machine and selected
destination; Account preparation adds no machine-placement requirement. Public
API-token relay transport refuses private preparation it cannot consume, rather
than dropping that custody or forwarding the prompted material.

Account placement describes the operation's data owner, independently of the
daemon that executes it. In 0.3 development, an Agent can target any daemon of
its Account for an Account Provider operation; that daemon uses the captured
Account catalog through `connections/accountActions.ts`, without requiring
machine-specific Provider state. UI and current-process CLI Account adapters
also use the captured private catalog. External API-token callers select a
Machine target through the existing Action relay. The server does not decrypt
E2EE Provider catalogs, and there is no machine-less external Account transport.
Older friendly diagnostic snapshots may allocate
a local machine id and read machine facts; that is not an Account placement rule
or evidence of an online daemon.

An Account-only description of an admitted vendor gateway reports process status
and peer reachability as `not_checked`. These facts are separate from endpoint
probe health; a saved placement or an online computer does not prove a running
gateway or that another computer can reach it. In 0.3 development, a
Machine-targeted description reads Running/Idle from the exact gateway
process-custody owner; unavailable observation remains `not_checked`.

The development connection update Action accepts a validated replacement
template only for an existing custom connection, with its captured connection
revision. It keeps SavedSecret bindings and manual models, retains endpoint
overrides whose template ids still exist, and advances the connection revision
through the same catalog CAS writer. Security changes withdraw affected Account
and machine grants; a name-only template edit retains them. A built-in
connection cannot be rewritten as custom through this operation, and a stale
revision refuses without committing the draft.

Agent Models can browse compatible static and manual Provider models without a
machine. `catalog/accountModelProjectionV1.ts` merges the stored Account catalog
with admitted Provider declarations and the selected Agent's actual manifest
`providerRequirements`. Without a Machine, UI declarations come from the existing
bundled-plugin generator; the CLI uses its admitted manifest registry. In 0.3
development source, Machine-targeted UI readers use that exact Machine's admitted
registry projection for installed Agent requirements and Provider declarations.
Team application discovery feeds these declarations into the same broker application
projector used by the CLI. The picker applies the shared model-capability check
to Account and Team rows, including an installed Agent's tool-roundtrip requirements.
Before a guest is enrolled, a reviewed managed Machine preset with an identified
controller uses that controller's declarations and model compatibility projection.
Team resource eligibility comes from the selected Home, which receives the
execution Machine ID once the guest is enrolled.
An absent Agent declaration or requirements remain explicitly unknown and admit no
source-backed model rows; another Machine or a matching local Agent name cannot
fill that gap. Missing
Agent requirements refuse the projection rather than assuming compatibility.
These rows are `account_unverified`, with unknown load state, unchecked health,
no probe observation and no runtime confirmation. Their declaration fingerprint
is not executable-adapter evidence and cannot prompt runtime confirmation.

Connected Account source catalogs in 0.3 development use the declared exact-account
observation for model membership. A declared observer that cannot supply a catalog
returns `provider_catalog_unavailable`; gateway compatibility declarations cannot
supply account membership. Sources without an observation declaration retain their
static models as `account_unverified` diagnostics. CLIProxyAPI's Kimi Code and xAI
families use the connected Account's existing Kimi and Grok model observations.
Kimi's native `kimi-code/` model prefix is removed for gateway selection.
Managed-purpose launch reads the
same catalog owner through the Account-scoped model projection port, so launch and
the picker admit the same models. An exact source read reuses its retained HTTP
catalog observation. If a launch has no observation for the selected Account and
purpose, it waits for the existing observer to acquire one. A failed acquisition
keeps the typed catalog refusal and its retry action. For a sandbox guest enrolled
under the controller's Account, the Home's managed Machine record identifies the
controller.
The controller observes the selected Connected Account and the guest applies its
own Agent compatibility to that catalog. A selected source model missing from its
current catalog returns `provider_model_not_found`, including during confirmation. The CLI's
`modelManagement/sourceCatalog.ts#projectCurrentProviderSourceModelCatalogs` owns
runnable source-catalog membership for Provider connections and Connected Account
or pool targets. It excludes unverified, stale, hidden and incompatible rows.
Current exact-account observations and ordinary Provider `verified_static` or
`manual` rows remain eligible under the same visibility and compatibility rules.
The confidence rule is shared through Protocol's `rpc/providers.ts`. Native
preflight pickers retain diagnostic rows but apply that rule to the selected
Connected Account's scoped observation before offering choices. Static and
provenance-less cached lists stay diagnostic until a dynamic observation answers;
unbound native lists and explicit current selections retain their existing behavior.

In 0.3 development, retained 0.2 Voice OpenAI-compatible Chat settings import
into the connection's `modelSettings`, not per-prompt Voice configuration. The
spawn resolver passes only the selected model's settings to an adapter that
declares support; otherwise it returns `provider_incompatible_with_agent` rather
than silently dropping them. OpenCode writes `maxTokens` as the native model's
`limit.output` and temperature into its `build`/`plan` Agent configurations,
enabling the model's temperature capability. `limit.context: 0` preserves
OpenCode's existing unknown-context default for these custom models; it is not
an invented context allowance. These are native configuration fields, not model
`options.temperature` or unsupported V2 per-prompt overrides. See the
[OpenCode Agent configuration](https://opencode.ai/docs/agents/#temperature)
and [native schema](https://opencode.ai/config.json).

Distinct imported Chat and commit models retain Chat temperature and the
predecessor commit temperature of 0.2, respectively. When their model ids are
identical, the one model settings entry retains the user's Chat temperature;
the native per-model binding cannot also express a different commit-only
temperature. OpenCode's native output-token ceiling still applies to
`limit.output`. This does not claim arbitrary custom native Agents inherit
the `build`/`plan` temperature setting.
Non-positive predecessor token values remain stored, but OpenCode materialization
refuses them explicitly: its native zero means “use the default”, not a zero-token
request. Unset values leave native defaults unchanged.

### Source discovery policy (0.3 development)

`modelPickerVisibilityByConnectionId` is an optional sparse map in that private
catalog. Only explicit choices are stored. The Protocol policy in
`catalog/modelPickerVisibility.ts` defaults frontier, cloud, local and custom
sources on, and aggregators off. This is presentation policy, not authorization:
it changes neither connection revision, credentials, grants nor an applied route.
Deletion clears the override; duplication carries an explicit choice without grants.

The shared Protocol picker projection in `catalog/pickerProjectionV1.ts`, consumed
by the CLI and Account projection, distinguishes ordinary discovery from explicit source browsing,
management and route consumers. An off source retains exact current, default and
favorite model refs; that exception never reveals its unrelated models or bypasses
the narrower per-model hide policy. Team/broker consumers do not inherit discovery
filtering. Ordinary picker projections also return `hiddenSources` for off
sources with withheld rows or retained exception rows. `modelCount` counts only
withheld rows and can be zero when every row is retained; source-off is the
visibility owner's fact, not an inference from that count. The UI names them
under the model grid and browses one in place through
the same projection with `sourceConnectionId`; browsing never writes a selection.
Rows carry their source as data; the picker shows "· via <source>" only where a
heading cannot (a name present under more than one source, or a Provider/Team row
in Favorites), so identical names are never merged.

Machine model projection carries the containing operation's cancellation and
any supplied deadline through DNS, managed-purpose lookup and cold catalog demand.
A `current_only` read does not launch or refresh a probe. The containing operation
and transport retain cancellation and setup lifetime ownership. Each source resolves
independently; a failed source is identified in `refreshFailures` while successful
sources keep their rows. Refresh reuses the admitted connection facts and reads
new runtime observations without repeating purpose or parser admission. Provider
Actions let this owner settle its result instead of imposing a competing RPC
acknowledgement cutoff; transport setup and caller cancellation keep their owners.

Agent Models management reads exact Account favorite refs and Agent defaults.
Its default-model control uses `providers.defaults.set`, not another Settings
writer or a running-Session transition. Agent effort/options keep their existing
configuration owner and do not add fields to the model reference.

In development source, native, Account Provider and Team model choices use the shared
picker's selected-control owner. A source-backed row supplies its own `modelOptions`;
an equal native model id does not supply or override those controls. An Agent's
optional `reasoningEffortValues` declaration narrows those source tiers to values
its native transport can apply. The shared reasoning projection preserves an
applicable source default, otherwise selecting the first retained tier; the
source catalog remains unchanged. Claude declares its native effort vocabulary,
so gateway-only tiers such as `minimal` remain available to Agents that accept
them and are omitted for Claude. Team discovery
qualifies each read using the same admitted Agent/Provider application projection as
the CLI broker path. CLIProxyAPI's pinned catalog carries explicit reasoning levels
from its SDK registry for both Account and Team projections; budget-only models do
not acquire guessed level choices. These descriptors describe source controls, not
Account entitlement or verified execution compatibility.
Managed catalog refresh attaches those family declarations to observed rows by
qualified upstream purpose and exact model id before persisting the observation.
The gateway's OpenAI model-list wire format does not supply effort options;
declarations enrich observed membership without adding unobserved models.

The development picker applies the canonical required-model-capability decision to
Account, Gateway and Team rows. Models explicitly lacking a capability the selected
Agent requires are excluded; unknown support retains experimental treatment.
CLIProxyAPI's generated catalog marks its pinned SDK image builtins as lacking tool
round trips. The pinned SDK supplies these through image constructors rather than
a modality field in `models.json`.

`providers.models.source_visibility.set` is an Account Action with no machine input.
In 0.3 development, the UI and CLI use their captured Account catalog read/CAS writer;
frontends without that writer refuse the operation before transport. A source
switch also needs the stored connection and its declared kind, never a guessed
default from runtime model counts. No machine-RPC write fallback exists.
An uncertain catalog write requires current-state review rather than automatic
replay; a catalog CAS conflict retains the existing connection-changed recovery.
The shared `resolveSessionRoutePresentation` selector accepts the exact draft or
runtime-applied selection, separately presents pending intent, and preserves Team V2
identity. In 0.3 development, when the runner has no applied-model observation, the
composer can name an Account Provider from the Session launch binding confirmed
current by the requester's binding-status Action. That result supplies presentation
evidence. Runtime selection and transition decisions continue to use the runner's
facts. `presentSessionRouteChip` supplies the route label ("Runs through <source>",
or "Next via <armed source>") when there is a known source or armed choice. A route
or model picked while the session runs is armed for
the next message exactly like an Agent switch (D15): the session's pending model
selection is the arm, `resolveArmedSubmitPresentation` names it on the send control
("Continue via <source>"), and `resolveSessionComposerSendDestination` returns
`armedRouteContinuation`. The transition owner retains live model picks as intent
without applying them, including their metadata echoes. Ordinary queued input
reads that arm from the transition owner when it has no explicit message-level
model selection. An arm also keeps ordinary mid-turn input in the queue until
the next prompt rather than steering the active turn through the previous model.
A pick counts from the press. Until the App's copy of the Session catches up,
an ordinary message carries the personal Provider model or Automatic as an
explicit V2 selection. Pending preserves that selection, and the transition
owner applies it before the prompt or reports its refusal. A pick tied to an
exact connected-account binding waits for the binding transition. The App keeps
the draft if Home is already unavailable when Send requests Action admission.
A definite native apply refusal settles the prompt that triggered the model
change with `session_model_transition_apply_failed`. The transition owner
restores the incumbent intent if it still owns the selection. Pending can then
deliver later input using the incumbent model when there is no newer selection.
An unproven native outcome remains subject to reconciliation.
Send asks that same owner to apply the selection; only a restart-required result enters the existing
provider-binding restart, then sends through the ordinary path. When an admitted
message switches a retained native Session to an external Account Provider, its
replacement opens with material prepared by the Machine daemon for that Session's
Account and the exact selected model. The daemon owns the temporary material for
the replacement lifetime. A refusal before the native turn leaves the input in
Pending and preserves any typed Provider diagnostic from the failure. A replacement
runner alone does not arm an unchanged model selection: the disposition owner
compares intent with coherent applied history while the replacement's metadata
catches up. That history does not authorize active-model or context claims;
those still require the exact current runner's proof. A
same-Agent change carries nothing over as text (`session.agentTransition` rejects a
same-Agent target); it resumes the same session. Mid-turn the send is refused like an
Agent switch, and `session.model.unarm` restores the applied route without sending. A saved custom
connection reopens in the custom editor it was added with and saves through the
`update` Action's `template` replacement; the editor is offered only when the form
can express the stored template exactly. Child Run headers read R2's `resolvedSelection`
("Inherit session · <route> · <model>"). Composed live validation is still pending.

Current 0.3 development Session creation, drafts and fork/resume transport use
`SessionModelSelection`, which accepts retained V1 selections and source-qualified
V2 selections. V2 keeps `native`, `account_provider_connection` and `team_resource`
distinct through native launch and Session metadata; Team selections retain their
resource, Team, revision and delivery choice. Creation does not project V2 into an
older carrier. The composed launcher validation for this source change is pending.

In 0.3 development, a profile-free Triage Fix composer can seed its Team model
from the selected linked Session, or from the most recently active Session
among the entry's loaded links. The New Session draft carries the qualified V2
choice and verifies it against the selected Home's current Team model catalog.
If the resource is unavailable, the composer gives the reason and waits for
another choice or for access to return. Team models remain scoped to the draft
and are excluded from remembered engine selections.


The existing `session.draft.model.set` Action accepts both retained V1 refs and
source-qualified V2 refs in its `selection` intent. The draft keeps V2 native and
Account refs in their current carrier; Team refs use the existing Team selection
coordinator without dropping revision, delivery mode or native-delivery facts.
Per-message metadata keeps the existing `modelSelectionV1` key and carries the
same canonical `SessionModelSelection` union. Its shared writer and reader retain
V1 inputs and exact V2 source facts. Only native choices mirror a legacy `model`
value; Account and Team choices remove that mirror. A present malformed selection
remains invalid rather than falling back to legacy model text, and native
`default` reset tokens remain invalid for per-message selection.

The retained V1 Account/native reference identifies a model by the exact tuple:

```text
{ agentTargetKey, providerConnectionId, modelId }
```

Native models use the same shape with `providerConnectionId: null`. Never infer a connection from a model id, concatenate provider/model ids into a wire id, or silently fall back to a native model when a connection is stale or unavailable.

In 0.3 development, the Session model-transition coordinator distinguishes an
accepted next-prompt configuration from verified execution. Its configured route
can admit the prompt needed to observe the new model without publishing an exact
Running selection. Startup intent likewise supplies no runtime-application proof.
The existing model publisher follows runtime readback, and a pending Provider
route cannot acquire proof merely because an old process reports the same model
id: confirmation must also preserve the admitted source and materialization basis.
An Agent's committed native Session selection can supersede an earlier unbound
runtime apply. The model publisher preserves the admitted route for a Session
with an Account, Team credential, or Provider binding.
Without an observed current model, the publisher leaves current-model metadata
absent rather than choosing the first catalog entry or a default placeholder.
Prompt acceptance establishes input custody only; it no longer writes a competing
applied-model projection. The UI reads the observed current model and uses the
existing exact source, binding and runner proof to distinguish Running from
Last reported. `sessionAppliedModelV1` remains a read-only compatibility carrier
for retained 0.2 Session data when a modern model catalog is absent.
A child Session can inherit an authorized observed model while a different model
is configured for a future prompt. That read revalidates the observed source and
materialization basis before taking its final current-publisher permit; an unknown
model or withdrawn authority cannot supply an inherited selection. When the Agent
moved to another model by itself, the child starts with the model the person chose;
the Session itself still waits until they accept the move or choose again.

OpenCode's server-native runtime publishes observed assistant model identity
through that existing host models service on Provider routes too. Its controller
reads exact-session native assistant evidence from the existing live/history
paths (V1 providerID/modelID; released V2 model.id/providerID), not prompt dispatch
or successful configuration. Current remains unknown until evidence arrives.
Only an exact match of both the private Provider id and upstream model id maps
back to the public bound model; other observed models retain their actual
identity. Re-reading unchanged history produces no new model publication and
Provider-bound routes do not enumerate the native Provider catalog for proof.

In 0.3 development, Usage contributions retain the applied Provider contribution
key as `providerId` and its connection identity as `providerConnectionId`, separately
from `agentId`. The Session publisher takes these facts from the validated runtime
binding only when its model matches the observation. Work consumes this accounting
projection; it does not infer a Provider from an Agent logo or model name. Historical
observations without that witness, native captures and unattributed cumulative
remainders return null identities. Custom connections can have a connection identity
without a contributed Provider key. This projection carries no endpoint or credential.

When a caller names a model id but omits the connection, the Session itself completes the tuple: an active Session from the Provider binding actually applied to its running runner, an inactive Session from its persisted canonical intent. That completion has three outcomes, not two. Absent state means native. Valid state means the connection it names. State that is **present but unreadable** means unknown, and the operation is refused with `model_selection_session_provider_state_unreadable` before any transition RPC, metadata CAS, or prompt admission — a corrupted binding or intent is never reported as an explicit native selection.

In development source, ordinary message Actions and Workflow Session sends share
`resolveSessionMessageModel` for native Automatic/reset input. An unqualified
reset resolves before ambient Provider completion and emits no per-message
model reference. An explicit V2 native Automatic selection keeps its structured
reference and omits the legacy `model` field. A Provider's literal `default`
model remains a concrete Provider selection.

## Attached child selection (0.3 development)

Attached Happier execution runs use one host-owned selection decision at launch
admission, before Provider and Connected Service materialization. An omitted
model/source choice inherits the parent Session's actually-applied selection;
pending model changes and Account defaults do not replace it. A Run started on a
Session that was just created or resumed waits until the runtime reports its model
or has done everything it does before its first prompt. If it reported none by then,
the Run uses the selection this runner was launched with, provided it is still
authorized. That selection feeds the child's start only and is never published as
observed; the proof of an earlier runner does not count. A parent launched without a
chosen model leaves a same-Agent child on the Agent's default. Explicit native,
Provider, Team, Workflow and role choices retain precedence. An explicit native
reset is distinct from omission.

A same-Agent child that inherits a brokered Team model uses the parent's
applied resource, delivery route and model. A fresh broker open uses the
current catalog revision, and Home checks the requester's current grant. To use
a different model, the caller supplies an explicit credential route. An exact Team
model replaces the Agent's competing optional model credentials. Saved additive
purposes, including GitHub CLI, still use the requester's own Account choices.
If the purpose catalog cannot be read, the exact Team route still launches and
reports the catalog warning. Explicit Connected Service selections and required
purposes keep their own admission.

Attached omissions, structured model references and explicit native resets use
the existing Provider-safe ensure/start method with no retained run id. The host
applies inheritance as part of ordinary launch admission, without a separate
inheritance capability flag. The one-way 0.3 upgrade updates all components
together; older Session processes and mixed 0.2/0.3 operation are unsupported.

Native Connected Service inheritance retains the selected account or pool
identity, including a pool rather than its currently active member. It never
copies credentials, activation handles or capabilities. The child rematerializes
that choice under current admission. A qualified Connected Account Provider
model carries its applied purpose, endpoint template and account or pool choice
into that same admission. When that model runs on a different Agent, the child
also inherits bindings for services declared by the child Agent. For Vercel AI
Gateway, the broker uses the configured
team from the account it opens for the child. A directly shared Team key
requires a child credential choice. An explicit Account-default Run starts
without reading the parent's selection.

A different Agent must admit the inherited source and model through its
compatibility adapter. Unavailable applied state or an incompatible choice
returns a typed refusal requiring a choice, without changing models or
billing sources.

An attached Review with a single native reviewer can launch from that reviewer's
saved Role when the Role names both its Provider connection and model. If the
parent selection is unavailable, admission reads that Role through the requester
and uses the Role's explicit choices. An inherited model route still requires
the applied parent selection.

Workflow admission freezes the origin Session's Connected selection when a leaf
resolves to that same Agent, whether through a Role, a literal engine or an
input-bound engine. Session and detached Run leaves consume that frozen choice;
the Session creator no longer substitutes Account defaults for a literal engine's
omission. Explicit bindings and explicit native/reset selections win. A leaf
using another Agent, or a Workflow without an origin Session, retains its own
explicit choice or that Agent's Account defaults.

Session-caller start admission freezes omitted Launch Profile and Connected
choices from the authenticated baseline for the same Agent on the same Machine.
The rule covers Session spawn, attached execution Runs, Review, planning,
delegation, Voice, Approval reviewer Roles and Workflow leaves carrying a Session
baseline. Role model stamping and an explicit native Provider model reference
(`providerConnectionId:null`) do not by themselves clear Connected authentication.
An explicit Connected selection, native reset, Provider/Team source or child
Account-default choice retains precedence. Fan-out resolves each child's choices
after selecting its Agent; it never applies one child's inherited binding to
another Agent. Inherited account/pool identities are re-admitted against current
credential authority at start; failure cannot silently select native or an
Account default. Run `launchProfileId` carries the Launch Profile separately from
the plugin execution `profileId`.

When the attached Run owner refuses preparation or revalidation with
`provider_authorization_changed`, the Provider error's
`failureCause.nativeErrorReason` identifies the failed Account or Home check,
retained runner or Agent check, or settings snapshot check. The daemon records
the same reason and the scope kind in its `[PROVIDER] Run authorization refused`
diagnostic without recording the compared identities or settings.

In 0.3 development source, an attached Run reuses the loopback binding it
received at admission. Its daemon consumer checks the active Run and source at
the HTTP boundary. After the listener connection is lost, the next request can
recover the original binding through the daemon. The interrupted inference
request settles without replay.

Root starts and different-Agent Session starts retain Account-default
resolution. Session status exposes `connectedServices` from the authorized
owner selection as a validated, content-free binding object; an unavailable or
malformed owner selection is omitted, never reported as native. Pool choices
carry the pool id without its active member. This read supplies a reusable
selection, not credentials, a grant or proof of current authentication readiness.

The refusal's `details.childChoice` names the child Agent, the parent model
reference when known, and explicit-default/model options. Choosing
`childSelection: 'agentDefault'` through `execution.run.start` resolves the
child Agent's Account default at host admission, independently of the parent.
This differs from `modelSelection: null`, which explicitly requests native
settings. A new attempt is permitted only with `noRunCreated` evidence; a missing
or ambiguous start receipt is not a chooser retry. The launcher mounts
`ExecutionRunChildChoiceCard` through `useExecutionRunChildChoice` for conversation
and bounded Run refusals, offering the child Agent's default, an exact model, or
cancel. This is implemented development source; target-specific handling of
multiple refused Review Agents and composed live acceptance remain unverified.

In 0.3 development, a retained Team model selection keeps its Team source through
prompt dispatch, turn failure, runtime model readback and startup attach. A carried
V1 model projection or a newer process-default timestamp cannot replace that
source. An ambient brokered model-only change with `next_prompt` preserves the
Team intent and reports `intent_updated`. The next ordinary prompt reopens the
same accepted resource and revision for the requested exact model through the
existing runtime replacement path. Child inheritance then reads that runtime
generation's applied model. Immediate, explicit source and vendor-native changes
retain `restart_required`. Explicit changes to native authentication still replace
the intent and clear its accepted Team binding. Resume with a Team intent
but no matching admitted binding refuses with
`team_credential_provider_binding_unavailable`; native launches without a selected
route retain the native sign-in check. A Session whose Team intent and binding
were already removed needs its Team route selected again through the product.

The running composer's explicit un-arm control uses `session.model.unarm` through
`useSessionModelUnarm`. The Session transition coordinator restores its actually
applied model/source through its existing intent writer; callers supply no model
guess. When the Agent answers with another model than the chosen one, un-arm makes
the running model the choice, also after a change that fenced the Session. A model
the source does not list cannot become the choice; un-arm then returns that refusal.
This is development source, with composed live validation still pending.

Detached and scheduled runs keep their own explicit choices or Account defaults.
Resuming a run keeps its retained selection even after the parent or defaults
change; fork keeps its separate explicit inheritance path. In 0.3 development,
Voice uses the Home Team credential model catalog and shared Session picker
sections and account rows for its selected Agent and Machine. Its existing Agent
settings retain exact chat and commit selections, including the Team resource,
revision and delivery mode. A Voice carrier following a Session reads the same
active-route disposition and preserves the Team binding intent. Voice chat and
commit runtimes consume the existing Team Provider launch admission and binding
opener, including isolated commits and retained-run recovery. Team credentials
therefore retain the Provider owner's brokered or direct delivery contract. In the
same development source, `settings.set` at `voiceConversations.chatModelId` or
`voiceConversations.commitModelId` accepts `{source, model}` through the picker’s
canonical role-model binding. `model` is `null` for automatic, a raw native model
id, a Provider-bound reference, or a Team credential selection. Chat sources are
`session`/`custom`; commit sources are `chat`/`session`/`custom`. Scalar model ids
remain accepted for existing callers. Agent changes replay the canonical Agent
selection against current settings, clearing the previous Agent’s model routing
while preserving unrelated concurrent edits.
Automatic child inheritance retains its existing refusal of direct Team custody;
the caller must make an explicit supported credential choice.
Agent-native child definitions retain their Agent's own model rules.

In 0.3 development, a Voice Start refusal retains the typed Provider error through
the runtime, host presentation and Voice Action read. Copy and recovery come from
the Provider error presenter and dispatcher. Review compatibility opens the
Provider detail. Materialization, incompatibility and credential
transport refusals retain their own Provider remedies.

The execution-run host projects `resolvedSelection` from its admitted launch
record for child summaries. Start, activity, finish and host-loss daemon markers
retain that same projection. Run rows and daemon fallbacks use it with the Run's
exact Home; a predecessor marker without it may use a matching transcript
summary, never an unrelated Session or Account default. That projection contains only source, exact
model references and account/pool binding identities; it is presentation data,
not a second persisted route or credential owner. Drafts read the applied-model
projection for an inherited-choice preview, never the pending selection as proof.
This is unreleased development behavior; composed runtime validation remains
part of the Providers integration journey.

## Protocol and capability matchmaking

In 0.3 development, Run credential materialization returns a retryable
unavailable result when the daemon cannot read retained Run state. A successful
read that fails the exact runner identity check still refuses materialization.

Review engine Runs in 0.3 development carry the admitted `runnerAgentTarget`
through the CLI execution host into the SDK request. The engine remains the Run
backend; the selected runner supplies model admission and credential
materialization through its existing Provider, connected-account or native-home
owner. The host reuses its launch and purpose custody and materializes once per
admitted runner. The adapters consume that result without acquiring an account.
An unavailable selected account refuses the Run instead of borrowing another
account or Machine login.

A daemon-bound native Session requests Review engine inventory through its
admitted daemon capability, including when the Session holds Account credentials.
Review Start uses that inventory for selection and cost checks before starting
the Run through the bound Session.
It asks for narration capabilities only when a walkthrough is requested.

The runner's launch declaration also clears competing ambient authentication
keys through the shared materializer. Claude supplies its selected subscription
token as well as its native home; Codex clears ambient API keys when a connected
subscription is selected. Explicit Machine login keeps its native environment.

clawpatch receives the native runner and model arguments, Codex's `CODEX_HOME`,
and Claude's host authentication context with its materialized home or token.
An admitted Thinking level is passed to the native map and review commands.
roborev receives a separate `ROBOREV_DATA_DIR` for each Run. Codex consumes its
native home/configuration; Claude uses native login or the native
`<model>@<base_url>` proxy route with `ROBOREV_CLAUDE_PROXY_TOKEN`. Repository
panels that share one daemon environment cannot represent independently selected
accounts; use separate members of the Review roster for those selections.

DeepSec uses the same host materialization. Its native Codex harness accepts
credentialed OpenAI Responses endpoints ending in `/v1` without a query or
fragment. DeepSec 2.3.16 builds its own Codex configuration and omits the host
header maps. Its Claude harness consumes the runner's supported Anthropic
key, token and endpoint environment, and forwards custom headers only at its
recognized Vercel Gateway base URLs. The adapter can omit Happier's own
optional attribution on both harnesses. It returns a typed refusal when it
cannot carry any other requested header.
An admitted Claude home without a supported token is refused because DeepSec's
Claude SDK cannot preserve that home; it never substitutes the Machine login.
Secrets remain in the child environment. Each Run blanks competing credential
and endpoint keys to suppress repository dotenv overrides. Native login pins the
selected harness; a supplied Gateway key retains the existing Gateway route.
These controls select the route; they do not establish credential validity or
entitlement. This does not add general DeepSec Sessions or Session resume.
Finite repository audit retries use the existing Review round and Run retention
owners. The host gives the admitted reviewer a private copy of its saved scan
work. DeepSec runs its native project processing and export in that directory.
Standalone Review and Workflow retries both use that Run owner. A standalone
retry whose saved work has been removed returns `review_work_unavailable` and
the person can request a fresh Review round.

The generic Anthropic-compatible catalog parser and Claude's static model catalog
share the Protocol-owned model-name and effort-option projection at
`packages/protocol/src/providers/catalog/anthropic.ts`. Custom compatible
connections therefore retain catalog parsing independently of Claude plugin
availability.

Providers declare the protocols their endpoints speak. Agents declare accepted protocols and a provider-binding adapter in their plugin-owned runtime. The host computes compatibility; it does not contain provider-by-agent special cases.

The additional 0.3 development adapters use that same owner: Gemini CLI accepts
Gemini wire endpoints, Kilo accepts its declared native drivers,
Copilot CLI, FX and Grok accept Chat Completions, Responses and Anthropic, and Pi and Oh My Pi accept
credentialed OpenAI Responses. Droid's native custom-model settings configure
inference after Factory authentication. Standalone Provider connections are
unavailable for Droid.
Qwen Code binds credentialed OpenAI Chat, OpenAI Responses and Anthropic endpoints through a
private `QWEN_CODE_SYSTEM_SETTINGS_PATH` file and selects the model at ACP launch.
The admitted wire protocol determines the native ACP model selector. Qwen Code
uses the `openai-responses` suffix for Responses, including brokered Team sources,
and `anthropic` for Anthropic. Qwen and Grok send an Anthropic key as a bearer,
so `x-api-key` connections are not offered for them.
The Qwen launcher replaces the binding's ambient settings-path unset with
the private path, which the host carries into the selected native process.
The credential stays in the child environment. The ACP OpenAI auth-required
reply projects to `provider_endpoint_auth_required` without carrying vendor
prose into the diagnostic.
Pi and Oh My Pi register only the selected model in a private native home;
undeclared model metadata uses the native owner's defaults. Oh My Pi refuses an
empty public-header value because its native configuration would omit it.
Choosing another model in an Oh My Pi Session reopens the conversation. Native
resume first restores the stored model, so the launch extension registers the
models named in the conversation's own record beside the selected one; the host
then sets the selected model.
A Chat-only gateway
cannot drive Gemini CLI. Protocol mismatch remains the typed
`no_compatible_protocol` refusal; capability and credential requirements apply
independently. A custom connection may declare a contributed protocol such as
`gemini` through the existing open-protocol template contract.

The standard custom-connection form still offers its existing OpenAI/Anthropic
presets. Gemini endpoints currently require a Provider contribution declaring
`gemini`, or an advanced `providers.connections.create_custom` Action using a
manual `CustomProviderTemplateV1` with that protocol and raw `x-goog-api-key`
transport. Adding the Agent adapter does not make an OpenAI preset a Gemini
endpoint or add a Gemini model-list parser.

Bindings are materialized for the selected Session or Execution Run, with
credentials in child-only environment values and only references in private
native config. They never update shared Agent authentication or model config.
Unsupported native credential/header forms are refused rather than silently
dropping routing requirements. These development adapters use restart semantics;
real Agent CLI and Provider-key acceptance is a release check. Native model
configuration support alone does not establish a generic binding for Kimi,
CodeBuddy, Grok, FX or an arbitrary Custom ACP definition. See the
[Agent catalog](agents-catalog.md#additional-provider-bindings-03-development)
and the published Agent pages for each native constraint.

The 0.3 development Grok plugin contributes a separate xAI Connected Account
service with device login, a paid API key, and explicit import of one resolved
native auth file. Subscription and paid API selections retain different upstream
bases; a subscription failure does not select a paid key. The service owns the
mode and base facts supplied to request-auth consumers. Native delivery projects
an access-only scoped record into the host-owned selected home, removes competing
auth overrides from copied configuration, and leaves the original native home
unchanged. Shared-state Resume proves the selected Grok Session's unified SQLite
database and metadata in the materialized home. Older Grok sessions use the
legacy transcript and summary. When the home detaches a borrowed store, it
preserves the files proved for admitted Sessions. The daemon retains refresh
custody. Actual Grok CLI login, turn and resume acceptance remains a release check
against the characterized native version. Weekly credit percentages and
monthly/on-demand billing amounts remain separate observations. An undeclared
amount denomination stays unknown.

The 0.3 development ChatGPT Connected Account routes are separate from generic
Provider connections. Copilot CLI, Droid and CodeBuddy declare an optional
qualified `happier.agent.codex/openai-codex` purpose. Their normal Session and
Execution Run factories acquire only bearer access and account-id headers from
the existing Connected Account owner. Select an explicit ChatGPT model; arbitrary
model IDs use the Agent's ordinary freeform model selector. The upstream remains
the authority on entitlement, and the host retains its existing known model
eligibility blockers for account groups. These routes do not discover a new
per-account model catalog.
Selected-account inventories for Copilot, CodeBuddy, Droid, Kilo and FX remain
unverified; generated overlays and native lists do not establish account membership. The shared Session publication owner withholds their
model choices and ACP model-option choices while retaining the active model and
explicit native model controls.
Copilot and FX Provider-bound native choices also remain unverified; the selected
Provider model still controls the launched process.
Copilot, CodeBuddy, Droid and Kilo reuse their launch preparation for selected-account preflight.
Without a concrete model, preparation refuses before native startup; choose a
model and retry the launch. Copilot, CodeBuddy, Droid and Kilo retain `model_selection_required`
as the typed startup failure reason through Session status and launch recovery.
Resolved saved helper pins and inherited Session models retain their concrete
model selection; their provenance does not make them a native default.
Changing a process-selected model can report `restart_required`. The shared
Session model coordinator retains that selection for the next ordinary prompt,
reopens through the existing native factory and applies the selected model before
dispatch. It combines a simultaneous permission or restart-setting change into
the same replacement. Unsupported native resume or preparation remains a visible
failure; the prompt is not dispatched through the previous model.
Kilo uses its existing OpenAI model namespace policy for both initial and later
model choices.

The Claude, Codex, Kilo, Droid, Copilot, FX and CodeBuddy plugins consume Kimi
Code keys through their existing native serializers. Kilo, Droid, Copilot, FX and
CodeBuddy also consume paid xAI keys. Codex, Kilo, Droid, Copilot, FX, CodeBuddy
and Qwen use the existing OpenAI-key service. Claude keeps its existing
Anthropic-key route, while Kilo, Droid,
Copilot and Qwen declare their own Anthropic-key purposes. Kilo and Qwen use the
Gemini-key producer, and Qwen also consumes its service-account file and project
facts for Vertex. Producer-exported service identities keep these declarations
attached to the existing account owners. Gateway Provider connections remain a
separate optional choice.

CodeBuddy 2.181.0 does not provide a proven native Anthropic Messages serializer:
its Anthropic environment and custom protocol settings still emit Chat payloads.
Its native Anthropic account purpose therefore remains undeclared. Kimi's external
Anthropic/OpenAI routes require authoritative model context metadata before native
configuration can be written. Qwen's first Connected Account route requires an
explicit model. Its static fallback contains only the native `default` sentinel,
not a vendor model inventory. Model discovery runs the native preparation hook;
the declared freeform selector accepts an explicit model ID for the selected key.
The default sentinel cannot start this route;
account preparation returns `model_selection_required` before acquiring
credentials. Native selection validation retains a non-retryable `client_start`
cause through the spawn result: `model_selection_invalid` for rejected model
selections and `session_configuration_invalid` for mode or option overrides.
Its exact native history-path proof remains unavailable, so
connected-account resume verification returns an explicit unsupported result.
Native inventories and generated single-model overlays do not establish account
entitlement. Frozen native model overlays use the same shared next-prompt
replacement path; their plugins do not own a separate restart controller.

A Provider contribution declares its Connected Account purpose,
eligible endpoint templates and the HTTP request-auth materialization it can
consume. The registry qualifies the declaration once, replacing the interim per-Agent
`managedProviderEndpoint` route. The model picker offers
a Provider-purpose selection that names the purpose, endpoint and catalog model.
The Session's qualified purpose binding supplies the selected Account or Pool.
The same catalog owns membership for browsing and launch. A required but
missing selection returns `model_selection_required`. An explicit selection
missing from that source's catalog returns `provider_model_not_found`.

The Agent's Provider adapter receives its model id, an operation-scoped local
credential and a broker endpoint. For a direct Provider source, the serving
daemon resolves request-auth material for each upstream request using the
existing request-auth owner and cache. The vendor bearer stays on the serving
daemon. The direct transport uses the admitted endpoint and DNS information
and replaces any caller-supplied values for declared query parameters with
Account materialization facts. Vercel Gateway uses the configured Team id in
both the request header and the `teamId` query. The catalog uses that same
Account fact.

Muse retains its existing managed CLIProxyAPI `meta-upstream` implementation
and carries the exact Account or resolved Pool member into managed custody.
Pi's Agent-side adapter maps the source model id into its native
`meta/` namespace. A Provider-purpose selection creates no saved Provider
connection. Continuation inspection makes an unresolved target available for
model selection, and launch reports the typed refusal when the selection is
required.

In unreleased 0.3 development, the shared Session model picker and
`agents.models.list` send selected Account or Pool bindings through
`providers.models.projection` using `connectedServices`. For native custom
sources, the Agent purpose still supplies the optional
`nativeModelIdPrefix` and the Account observer supplies the inventory.
Descriptors and compatibility confirmation scopes retain the source model id.
No saved gateway connection or second observer is required. Static source models
do not establish custom upstream membership. An account kind without an observed
catalog retains its typed native refusal; a verified empty catalog stays empty.
A missing required model returns outer `model_selection_required` from native
preflight and `agents.models.list`, rather than a successful message-only observation.
Agents without a selected source retain their existing model discovery path.

In 0.3 development, the managed-runtime and plugin Fetch transports project
headers for the decoded response body. Standard compressed responses omit their
wire `Content-Encoding` and `Content-Length` before forwarding to native Agents.
The pinned direct transport used by same-protocol Provider connections and
Provider-qualified Connected Account sources requests identity encoding. It
refuses redirects and non-identity responses before forwarding the body. Each
Connected Account turn gets the origin-bound credential lease through the
request-auth owner. Its configured query parameters replace the caller's values
for those keys, and the response stream owns the redaction lease through
completion or cancellation.

The stored native model intent retains its Agent namespace. The shared native
runtime projection configures the admitted binding's canonical model id and
maps that exact model's readback to the original intent; other observed models
remain runtime drift. Startup metadata and carried prompts retain the admitted
Connected Account source and its currentness proof. Selecting a different model
requires a fresh launch admission rather than falling back to native credentials.
A Session or message model named by id alone keeps a chosen `connected_account`
source, so that admission checks the id against the same account's catalog.
Naming `providerConnectionId: null` or choosing `default` still leaves the
account. In a terminal Session using the person's own launch environment, the
next prompt can reopen the Agent on its own sign-in. Launches that require the
daemon to stage sign-in again return `restart_required`.

Other native purposes consume producer-exported service identities and service
materializations. Kimi Code key delivery preserves the selected region, and
Vertex delivery preserves opaque service-account JSON in a private file with its
project and location. GitHub grants occupy the native Copilot OAuth slot so the
native driver owns the inference-token exchange and seat refusal. An explicitly
selected gateway Provider connection remains a separate choice.

OpenCode's native model inventory likewise does not establish ChatGPT account
entitlement. In 0.3 development, its native route decoder and shared catalog
owner withhold unproven ChatGPT rows and return the existing typed unavailable
preflight result; other usable Provider rows remain available. A running Session
retains its explicit model when only unproven inventory exists, and explicit
model selection still reaches the upstream authority. The current runtime model
snapshot has no typed catalog-reason presentation field; its existing diagnostic
warning carries that limitation without expanding the SDK contract.
An observed native inventory refusal replaces stale cached rows even when the
native account changes within the same probe scope; an unavailable transport
retains the previous usable observation through the existing failed-refresh path.
For a selected native Connected Account, OpenCode requires a concrete native
model belonging to a selected account's declared provider before acquiring
credentials. Selected-account materialization also enables the selected native
providers in the child OpenCode config, so an inherited `enabled_providers` filter
(such as an Ollama-only Machine config) cannot hide an authenticated account.
The same declaration-derived rule covers API keys, request-auth accounts and
Vertex service accounts. Resolved helper and Session model selections remain usable when
inherited. A missing native model could select another provider's saved default,
so preparation returns the typed `model_selection_required` startup reason
instead. The existing nested failure cause distinguishes
`opencode_connected_account_model_required` during account qualification from
`native_model_not_selectable` when the native catalog rejects an explicit model;
both retain the `model_selection_required` startup reason and carry no credential
or model value. Selected-account and Provider-bound Session inventories remain
`account_unverified`; the shared catalog owner withholds their choices while
preserving the active model and explicit model controls. For preflight model
listing, a withheld ChatGPT route does not mark usable models from other native
providers, including Muse, as a failed refresh. A ChatGPT-only inventory retains
its unavailable result. Unbound native launches retain OpenCode's own default
selection.

A Session that goes from a Provider's model to the Agent's own default reopens
its native conversation without the Provider. OpenCode, Kilo and Claude keep the
conversation's last model, so their owners replace it while no model is chosen:
OpenCode and Kilo recognize the private `happier_<id>` provider key and select the
model a new conversation gets, and Claude launches with the person's `model`
setting or `default` when the last answer came from a model without a Claude
name. A Claude model name offered by a Provider is kept. An Agent without any own
model refuses with `agent_own_model_unavailable`, which keeps the Session on its
Provider. Codex continues in a fork; Pi and Grok select their own model
themselves. An Agent that declares `conversationStaysWithProvider` (FX) can't open such
a conversation from its own sign-in. Choosing the own sign-in is then refused with
`agent_conversation_stays_with_provider` before anything closes, once the Session has a
message. Another Provider can be chosen, and so can a Provider after the own sign-in.
While the own default is selected, any model the Agent reports is the
chosen one and never counts as model drift.

A Provider start by the person themselves uses the Agent's ordinary native home,
as a start on their own sign-in does. The conversation therefore stays in one place
across Stop, and the own sign-in is there again once the Provider's environment is
gone. Agents whose Provider settings are files get those from a private home that is
part of the Provider's launch and linked to the same conversations. After a refused
reopen no Agent is open; the next message or model choice opens it again.

A Provider replaces the connected accounts its adapter names in
`authIsolation.suppressConnectedServiceIds`. A start and a change of a running
Session leave out the same accounts through the same rule. They stay saved with the
Session and are used again when it leaves the Provider; a Session started without
them opens anew for that. What a child Run inherits never names an account its
parent's Agent wasn't given.

Copilot writes a private temporary providers file, Droid writes private temporary
custom-model settings referencing a child-only access-token environment value,
and CodeBuddy supplies its native process configuration through environment
values plus private temporary settings that override saved account headers.
CodeBuddy's native product cache is disabled for this route because it would
otherwise persist the access token from the merged model configuration.
None receives a refresh token or adds a refresher, request proxy, or
shared authentication file. Renewed access takes effect on a new process.
Resume reachability is reported by each Agent's continuity hook; an unproven
native home produces an unavailable result rather than claiming continuity.
Real subscription acceptance and loaded-runtime account switching remain live
validation obligations; a dummy endpoint proves serialization, not entitlement.

Claude subscription accounts are contributed by Claude Code, OpenCode, Pi,
Oh My Pi and DeepSec. A custom Anthropic endpoint alone does not establish
another subscription route. Copilot's inspected preamble customization merges
the subscription identity into its native block; Droid's system override replaces
its native instructions. Neither exposes the request-body interception used by
OpenCode to preserve both blocks. Kimi's inspected prefix misses delegated
requests, and Qwen's direct Anthropic driver selects API-key authentication.
CodeBuddy 2.181.0 dispatches custom models through OpenAI Chat or Responses;
its catalogued `anthropic-messages` value does not select a Messages serializer,
and `useCustomProtocol` changes only the URL. These routes remain undeclared.

Kimi's ChatGPT route also remains undeclared:
its custom Responses model requires an authoritative context size, while the
current host launch input supplies only a selected model ID. Qwen's inspected
Responses driver appends `/v1/responses`, which does not reach the ChatGPT Codex
endpoint from its required base URL. Unsupported routes are not represented as
Connected Account choices.

Protocol intersection is necessary but not sufficient. Compatibility also accounts for the minimum behaviors an Agent needs:

- streaming;
- tool-call round trips;
- stateful Responses continuation where required;
- reasoning controls.

The compatibility result is `verified`, `experimental`, or `incompatible`:

- **verified** bindings may be used normally;
- **experimental** bindings may be used normally and carry an informational Experimental badge;
- **incompatible** bindings are not selectable.

Choosing an Experimental model is the whole decision: no confirmation is asked,
stored or checked, for a person, a typed command or an Agent. If the vendor refuses
the model, the Session shows that refusal. Confirmations that older 0.3 builds saved
in `experimentalBindingConfirmations` are accepted and dropped when settings are read.

Provider plugins may declare narrow compatibility overrides for known endpoint quirks. Generic host code must not branch on provider ids.

Compatibility and Connected Account suppression use the qualified contributed identity, not a
provider-local scalar id. Legacy built-in scalar declarations are normalized once at Protocol ingress;
they cannot suppress or authorize another plugin's same-named binding.

In 0.3 development, Agent plugins derive Provider auth suppression from their
mutually exclusive Connected Account model sources. When a ready Provider
route covers every declared purpose, New Session can Start while the purposes
catalog is unavailable. Codex's ChatGPT, OpenAI API key and Kimi Code API key
purposes are all alternate model sources.

In 0.3 development, when Provider suppression removes every selected native
Connected Account binding, launch preparation carries explicit none rather than
an empty native-auth intent. An originally empty selection retains its existing
Account-defaulting semantics; unsuppressed bindings and suppression diagnostics
are preserved.

Codex integrations use the OpenAI Responses protocol unless a separately tested adapter is introduced. Emitted Codex `model_providers` fields are allowlisted for the verified Codex version; unsupported or newly documented fields are never emitted accidentally.

## Credentials and endpoint safety

In 0.3 development, `providers/connections/effectiveEndpointV1.ts` is the
canonical owner for endpoint address and public-policy inheritance. Template,
Account and Machine headers merge in that order. A required endpoint override
has no placeholder address; the read projection retains the endpoint with a
nullable address and a setup reason. `addressConstraint` fixes HTTPS origin and
ordered literal/coordinate path segments, `requiredPublicHeaders` makes missing
routing facts unready, and `modelIdPattern` filters wire ids in the existing
compatibility matcher before protocol ranking. The model constraint also travels
in Team recipient source facts. None of these selects credentials or rewrites
model ids.

The `providers.connections.endpoint.set` Action independently patches address and
header facts. Omitted retains; `baseUrl:null` resets only the address;
`publicHeaders:null` or an empty replacement resets only that layer's headers.
A map replaces the selected layer, so removing an entry inherits the lower
layer. Empty override rows are removed. Description carries effective/default
headers, Account/Machine maps and per-header sources for authoritative review
and inherited reset. Endpoint edits retain the ordinary connection revision
check; template defaults and presentation hints do not create an additional
approval digest or stale-edit condition. Duplicate/custom-copy preserves effective policy and its
constraints. Routing, model and effective-policy facts enter the existing
security fingerprints; localized `publicHeaderHints` are presentation only.

In 0.3 development, `providers/providerActionIdsV1.ts` owns Provider Action RPC
routes and their admitted effect purpose. Machine endpoint review reads the
connection under the original `providers.connections.endpoint.set` admission.
Account connection creation similarly retains its creation admission for the
saved connection's probe and published-health read. The CLI and Machine RPC
policy consume that same projection on the exact admitted Machine installation;
these internal reads do not create another Action admission.

Authentication uses the canonical credential destinations, including arbitrary
validated custom HTTP-header names. A transport's `additionalCredentials` names
independently bound Saved Secret slots needed by that transport. Selected-slot
readiness and late materialization must include them; an absent slot never falls
back to a native login or another protocol's credential. Agent
`credentialSupport.requiredApiKeyTransports` declares alternative native API-key
destinations: at least one must match the selected protocol's primary or
additional destination. This keeps a gateway-header-only connection incompatible
with a native Agent that also requires provider authentication. Public header maps
reject secret-bearing names, case-insensitive credential collisions and controls.
`credential.authorityDescription` explains scope without carrying secret material.

GitHub forge credentials are Connected Service credentials, not model Provider
connections. In 0.3 development, GitHub consumers may use the executing machine's
GitHub CLI login through the existing native materialization path; an explicit
Connected Account selection still takes precedence. GitHub's Actions and Releases
operations read, in order, the account chosen for the operation itself, the
hosting provider's default account (`scm-hosting-account`), and only when neither
was chosen the CLI login; a chosen account that can't be used is a refusal. This does not add a
command-produced credential transport to custom model Providers. See
[machine-native GitHub credentials](plugin-platform.md#machine-native-github-credentials-03-development).

Version 1 supports unauthenticated and API-key credentials. Raw secrets remain in Saved Secrets and are resolved by the daemon only after all non-secret checks pass. Plugins receive credential descriptors/materialization inputs, not unrestricted access to the secret store.

In 0.3 development, `configFile` materialization can request `nativeHome: true`.
The host captures the same leased Agent registration's
`connectedAccountLaunch.stateSharingDescriptor`, applies its existing native-state
copy/link rules, and projects the private root into the child environment. A file's
`merge: 'jsonObject'` applies a shallow top-level overlay during the canonical copy
transform, leaving the source native file unchanged. The existing binding cleanup
and retained-run ownership govern that private root. This matching SDK, Protocol
and CLI contract requires the development participants to reload together.

An unauthenticated Provider remains credential-free through managed-runtime authorization and Agent
materialization: the host carries an explicit no-credential result and never synthesizes a bearer.
A Provider-managed runtime may use a declared `systemTool` only through the existing tool authority:
the operation, immutable Provider declaration, same-plugin tool declaration, executable, and allowed
environment must all match before the daemon resolves or launches it.

The spawn/probe order is security-sensitive:

1. resolve feature gates, the exact connection, and the target machine; reject tombstoned or missing definitions;
2. realize endpoint templates/overrides and derive locality and the endpoint/binding-security facts; configured public Account-enabled endpoints do not require daemon DNS merely to launch an Agent;
3. verify Agent/protocol/capability compatibility and select the credential transport/materialization kind;
4. admit the exact account/machine grant and capture the authorization ticket, selected model and settings once;
5. resolve the Saved Secret as late as possible, with the Home authorizing a shared-secret read against the captured Account scope;
6. materialize the credential into the scoped child environment/config;
7. commit the prepared binding and spawn or probe using the admitted capture, Account scope pin and local cancellation, without repeating catalog/revision/ticket admission.

The endpoint/security fingerprints must exist before an endpoint-bound grant can be validated. No path may authorize by connection id alone and derive the endpoint afterwards.

Daemon and foreground Session admission complete the Provider authorization decision — feature gate, Agent/target compatibility, malformed settings, the cold catalog rejection, and the `agent.resolvePrerequisites` hook — before the requested workspace is created, runner bootstrap material is written, or the Agent Session is opened. A prerequisite hook therefore receives the requested workspace path as a value and must not assume that directory already exists on disk.

In 0.3 development, a managed Session binding is materialized after canonical Session acknowledgement, through the runner's existing managed-binding producer and custody. That producer allows the host to enter Session initialization without an early materialization handoff. For a fresh daemon child, the producer also supplies the admitted binding metadata; existing metadata must still match the selected connection. The returned handoff must match the selected connection, model and materialization before the host publishes the active target. A binding without a late-admission producer retains its early handoff requirement. Later Profile or MCP environment preparation preserves an already-admitted early binding; it does not require that handoff to be produced a second time. Foreground late-environment admission keeps its own producer, and native open never substitutes native authentication when managed preparation fails.

Provider data must never mutate the daemon's global `process.env`. Agent adapters materialize provider settings into the existing scoped child-spawn environment/configuration choke point. In 0.3 development, Agent-owned names use the same uppercase grammar in declarations and in set and unset operations. Portable declarations and overlays compare names case-insensitively for duplicate diagnostics because they can run on Windows. Different overlay sources can still target the same name through their existing precedence. The native launcher applies platform limits to the final child environment.

Custom-provider forms do not support arbitrary query-parameter credentials or inline bearer tokens. Rich cloud authentication such as AWS Bedrock signing, Google Vertex credentials, Azure Entra, and command-produced tokens requires explicit typed transports and is outside the V1 custom-provider contract.

Endpoint validation rejects credentials in URLs, unsafe metadata destinations, ambiguous encodings, unsafe redirects, and oversized responses. Redirects are revalidated hop by hop, and credentials are not forwarded across an origin change. DNS is resolved on the daemon for probes, but the spawned Agent may resolve independently; endpoint-bound machine grants remain the authorization boundary for local/private endpoints.

In 0.3 development, semantic configuration admission does not dial a configured
endpoint: an Agent may use its own resolver or proxy. Configured HTTPS endpoints
admitted with Account consent, including legacy opaque Account grants, do not
require daemon DNS to launch. New destination-only grants retain their deliberate
Account or Machine scope without DNS. Legacy opaque Machine grants retain the
DNS evidence required by their existing comparison. Actual daemon fetches still assess DNS,
destination scope and redirects before disclosing a credential. A Team broker
opening a source with configuration-only evidence uses daemon dispatch
admission to obtain the addresses for its pinned HTTP transport. Connection or
declaration changes affect the next admission, not an already admitted finite
personal operation.

A catalog probe carries its containing operation's cancellation and any supplied deadline through pre-dispatch resolution, request establishment and the complete response body across redirects. A managed probe uses its service's supervised request handle. Provider code adds no separate wall, idle, or response-size policy.
In 0.3 development, agents and UI hosts can call `providers.binding.status` with
`{machineId, sessionId}`. The authenticated owner-only Session reader supplies the
persisted launch binding and model intent to the daemon pairing owner. The
Action projects Account Provider Connection selections from V2 into the daemon
request and reads V1 intent for Sessions without V2 intent. A `changed` result
means the running Session still uses the connection it started with; an explicit
`session.runtime.refresh` with `mode: 'force_current_cli'` starts it on the
changed one. A stopped Session needs neither: it starts on the connection as it
is now.
The explicit `selection`/`launchBinding` input used by the Session UI remains
available through the same pairing owner; daemon RPC admission is unchanged.
In 0.3 development, binding-status reads likewise carry the RPC caller's cancellation through Home/catalog reads, registry activation, DNS, Gateway purpose resolution and runtime catalog observation. A supplied deadline returns the existing retryable `provider_catalog_unavailable`; the Session banner offers Retry rather than asserting model incompatibility. Local cancellation retains its existing abandoned/abort result instead of being attributed to an unavailable Provider endpoint or an Agent failure. The existing daemon RPC completion log identifies the stage where a saved probe or binding-status read expires or is cancelled (`failedPhase`, `causeCode`, `phaseDurationsMs`, `phaseTimingsMs`), without logging request or credential contents.

In 0.3 development, the Session's binding-status reader rechecks a newly observed
completed turn only while binding attention is present, so a recovered Gateway
turn can retire an earlier banner without manual Retry. Healthy turns do not
repeat the binding-status RPC. Changes to the selected connection, grants,
secret bindings, model or admitted declarations arrive through
the existing catalog/projection push owners and trigger the same reader;
unrelated catalog changes do not. Selection and applied-binding changes and
explicit Retry also retain their reads. Existing attention remains while a read
is pending and clears only when the daemon's binding result permits it;
successful output alone does not override authorization or a continuing failure.

Before the handler runs, shared RPC admission verifies the caller's current Home/Machine access. This phase uses the forwarded request lifetime, including its deadline, relayed cancellation and target disconnect; cancelling a joining reader waiting on shared Account identity does not cancel the other readers. A Home verification refusal retains its typed error code, and both refusal and cancellation produce the existing `[RPC] Request completed` record with `failedPhase: authorize_request`. A missing completion alone does not establish that the daemon never received the request. These diagnostics and cancellation semantics apply to every RPC using the shared admission owner, including binding status.

In 0.3 development, native broker ingress retains the complete request bytes for policy parsing. The
managed-service carrier owns its complete-message size boundary and reports
`plugin_managed_service_request_too_large` with the resource, limit and actual
size. The broker preserves that refusal as HTTP 413 with `request_too_large`.
Relay frame limits govern individual chunks, not the complete inference body.

In 0.3 development, connection descriptions and mutations, Profile migration
admission follow their containing operation's lifetime.
No separate endpoint-probe budget expires a slow Home or registry read in those
operations. Binding-status reads and a local command catalog fallback consume
the containing operation's cancellation and any supplied deadline, without a
Provider-specific response-size limit. Transport settlement during cancellation cannot publish a
successful withdrawal as a completed operation.

The development local-installation advisory consumes the containing description's
cancellation signal, without a separate waiter timeout. A description reports
`localInstallationsStatus: incomplete` if that interest ends before the checks
settle or the advisory is unavailable. Every new inventory reads current OS
evidence; there is no persisted presence cache or advisory TTL, and a failed OS
lookup is incomplete evidence rather than absence.
On cancellation, completed rows remain available, and an uncancellable system-tool
lookup retains its single-flight custody until its real result settles. An omitted status from
an older description supplies no completeness observation.

Provider-source descriptors use the existing managed-service request-header
carrier. That carrier retains its header-value and aggregate envelope limits
and refuses overflow with `plugin_managed_service_request_too_large`, naming the
resource, actual size and limit. A valid source declaration may exceed the carrier;
neither its schema nor the final-hop wrapper adds another descriptor-size limit.

Connected Account currentness conflicts and group-generation convergence also
follow the owning operation's cancellation. Settled credential leases expire or
retire with their exact credential authority. Pending usage writes and durable
failure reports remain queued through temporary disconnection; resident key
counts, elapsed queue age and per-drain batch counts do not discard them.
The existing whole-operation retry, replay, refresh and maintenance policies
retain their typed exhausted, paused or unavailable outcomes.

In 0.3 development source, native group-auth materialization compares the selected
Account, group selection generation and credential revision at its artifact fence.
An inventory invalidation alone does not supersede that tuple. Missing groups,
unavailable group or credential reads, and actual generation or credential
supersession retain distinct closed reason codes through the daemon-to-runner
refusal and the Run failure record. Requester retirement or revocation retains its
own refusal; a group mismatch does not become requester unavailability. A refusal
does not add a retry or grant permission to publish with stale credentials.

In 0.3 development source, Session and detached Run launches share the daemon's
Home/Account-scoped usage store and qualified pre-launch group coordinator.
The pool selector retains raw meter model ids and applies model-scoped limits
only to that requested model; account-wide meters still apply to every model.
Credential-health and model-entitlement exclusions remain independently enforced.
The ordinary daemon switch pipeline combines models used by live Sessions bound
to the exact pool with the model named by a classified failure before selecting a member. A generic
successful quota probe preserves learned model-entitlement exclusions. When
policy auto-disables an ineligible member, the daemon first selects a usable
replacement, then disables the failed member; without a replacement it retains
the active member and its exclusion evidence. Manual member disabling retains
the server's priority fallback.
In that pipeline, a proactive `soft_threshold` switch requires fresh, non-exhausted
quota above the configured threshold on the replacement while the current member
remains usable. When admission excludes the current member, a replacement with
fresh positive quota can restore admission even below that threshold. The quota
precheck and switch pipeline use the same selector. Outside an incomplete probe,
failure-driven usage-limit recovery still allows unknown quota evidence.
In 0.3 development source, Claude reads request account identity from the
effective launch home. The durable Session issue carries the request's measured
quota windows so recovery can follow the exact allowance. A rejection naming an
allowance is `usage_limit`. An unclassified 429 is `rate_limit` with unknown
scope. Its retry delay does not establish an exhausted allowance or a window
reset. The shared recovery policy retries that unknown-scope failure without
excluding or switching a pool member, and the runtime issue does not offer
allowance recovery or a reset credit.
A refusal that names spent account credit or the key's own spending limit is an
account-scoped `usage_limit`: the managed runtime reports the code from a 402 body
(or a 403 naming the key limit), `classifyProviderLimitEvidence` decides its meaning,
and a pool moves to its next member. A request larger than the remaining credit can
move the pool too, because the service may send the same code for it. A 402 for requests
still in flight stays on the account. In 0.3 development source, OpenAI
`insufficient_quota` on either 403 or 429 also means spent account allowance.
The Session shows the usage limit and waits for the person to act when it
has no eligible account, known reset time, or confirmation that the allowance
is available again.
OpenRouter's daily free-model limit is a used-up allowance of that account until 00:00 UTC, so a pool
moves on and the person sees the reset time. It is recorded for the free models only
(`openrouter_free_tier_daily`): the account's paid models stay usable. The free limit per minute
stays a throttle.
Some services answer a used-up allowance and a throttle both with 429. The classifier tells them apart
only by what the service names: Z.ai's plan codes (1308, 1310, 1316 to 1321) and 1113 for an empty
balance, Google's `quotaId` for a day or its `QUOTA_EXHAUSTED` reason, and `rejected` in Anthropic's
`anthropic-ratelimit-unified-status`. Google's quota for a minute stays a throttle. A pool moves only for
those that belong to the account, so not for Google's, which belong to the model or name no owner.
Z.ai writes its reset time without a zone. `parseProviderResetAt` reads it as UTC+8, the service's clock.
A service without a usage reader has nothing to probe, so its pool moves on the refusal alone. The same
holds for an account that has no usage reading, such as a Claude setup token.
A running Session follows its pool when its Agent declares `connected_to_connected` or `same_connected_group`
in `switchContinuity`: it goes on with the new account in the same conversation. An Agent that needs
shared conversation storage for a change of account needs it here too.
Each Agent plugin names how its program says that an account is used up. Kiro sends a typed error.
Kilo and fx pass on the sentence of the service, which `classifyProviderLimitEvidence` reads. Cursor ends
as an ordinary answer whose last paragraph is its notice; Cursor shows that notice for other limits too, so
the pool moves only when the account's usage reading confirms it, and an API key, which has none, stays.
The same holds for a pool picked as the model source, directly or through a managed gateway,
and for a pool shared with a Team, in Sessions and Runs. An admitted request keeps its
account (`memberPools` names the pool it came from); the next request uses the new member. A gateway
started for a Team pool's previous account stays until its last answer ends. The same holds when a share
ends: the running answer finishes and the next request is refused. An account that was removed or turned
off ends its answers at once.
A Session whose model source is that pool shows the same account-switch notice as one that signs its
Agent in with a pool, and recovers the same way: the refused turn ends as `usage_limit`, then the
computer continues it on the new account when the person's "continue after a limit" setting allows it.
The Session's process can't name the account behind the pool, so it only reports the failed turn
(`modelSourceFailure`) and the computer completes the report from the refusal it recorded. Several
Sessions can share one managed gateway: each has its own request authority there, which names the
Session (`modelSourceSessionId`), so a refusal counts only for the Session whose request it was.
When another Session has already moved the pool, a late refusal of the previous account still counts for
its Session, which continues on the account the pool uses now. Each Session that continues says once
that it uses another account; "authentication recovered" is only said after a broken sign-in.
In 0.3 development, the broker can repeat a refused request in the same turn for an owner's direct
or CLIProxyAPI gateway pool and for a Team member's brokered Session or Run. It repeats only when
the daemon's request-auth service confirms exhausted allowance and the same pool can supply an
eligible replacement. A plain throttle, an in-flight request limit, or a provider failure is
returned to the caller. Gateway routes that do not carry the daemon's exhaustion verdict use the
new account on subsequent requests after a switch. Native Sessions follow their turn-continuation
policy. The broker tries each account at most once per request. The owner's daemon reads an
admitted replacement account's model list on demand when there is no retained observation.
The external API and resource Test refresh stale lists through the same catalog owner.
A spent Team pool uses the owner's existing idle quota recovery before serving the next turn.
If the pool remains spent, the broker refuses the turn before sending it to the provider.
When no broker offers the resource, New Session model discovery preserves a broker's usage-limit
refusal even if another broker times out. Members see the earliest confirmed pool reset when
available. Only a configured Team allowance supplies a metric or remaining count.
For the owner's own pool, the Session shows the earliest known pool reset.
That notice carries account and pool ids, never names or addresses, because everyone the Session is shared with
reads it. The owner's App names its own accounts and pool; any other reader sees "<service> account". The push goes
only to the Session's own Account and names them.
When the owner makes an account borrowed from a Team the active one, a running Session or
Run that asks the pool for its account per request keeps the account it used last. A borrowed
account runs through its Team's broker, which is entered only at a start. So each start and
reopen of the pool owner's own Session or Run looks at the pool's active account
(`poolTeamCredentialLaunch.ts`). When it is a borrowed one, the start admits it as if the person
had picked it directly and records it for the Home's checks: a Session in its `provider_model`
Team credential binding (`writeSessionPoolTeamAccount.ts`), a Run in its launch's
`teamCredentialModel`. When one of the pool's own accounts is active again, the next start clears that
record. The saved choice stays the pool, which is how a start tells this record from an account the
person picked directly; that one is never cleared here. If the record can't be written or the
share has ended, the start is refused with that reason and no other account is used. A start that
names another person as its requester neither reads the owner's pool nor changes the record. A
guest's message that wakes the owner's closed Session names nobody and counts as the owner's own
start: it records the account the owner made active.
The same start rule covers a saved managed gateway whose slot holds such a pool. The gateway itself is not
opened: the start runs through the Team's broker, and the saved choice stays the gateway. A gateway with several
slots uses the borrowed account only for models that account offers. The Machine's model list asks the
Team's catalog for the active borrowed account's models, for its owner only. The runner's restart
record keeps the Team binding, without a secret, so a restarted daemon knows that its broker address is no
longer current. When a share is gone, the Home makes the next enabled account of the pool active.
Renewal, the usage pause and the pool move belong to the Account that owns the binding, not to
the Session: a guest's account uses the guest's own runtime or none, and a shared account
stays with the Account that shares it (`resolveBindingAccountRuntime`).
In 0.3 development source, a Voice turn consumes the daemon's existing
usage-limit recovery waiting fact and retry date. The Voice stream emits a
short spoken waiting notice and its normal terminal result, allowing listening
to resume while the native Run keeps its admitted recovery. The host carries
that fact through the existing recovery control request; Voice does not retry
or cancel the Run and does not decide provider readiness.
Completed switch decisions use the daemon's default file log,
with profile ids, generations, reason and quota decision trace.
Generation observation and early divergence use those same live-model, classified
model and reason inputs, and log their completion through the same owner.
Superseded reports retain failure evidence on the original profile. They enter
the existing durable recovery scheduler; current-group continuation still passes
its dispatch admission checks. A distinct report can rearm a settled attempt,
while replaying the identical settled report does not run it again.
During recovery, provider-directed quota-probe backoff applies per member.
Selection excludes only the deferred member and can use a proven alternative.
If no alternative is usable, recovery waits until the earliest relevant provider
boundary. After an incomplete recovery probe, the selector admits only members
with fresh positive quota. An unproven sticky member cannot displace a proven
replacement. When no member has that proof, classified, pre-turn and
current-generation recovery use the existing retryable quota-proof wait.
Requester retirement does not discard shared Account usage observations.
Daemon Session preparation (including inactive Session control), foreground
admission and detached launches all pass their requested model to that launch
owner; an unborn Session is not resolved through the tracked-Session turn adapter.
A completed pre-launch probe's hard `no_eligible_member` result is authoritative
even when the probe began as an advisory soft-threshold check. Stale quota
observations use the existing freshness/probe owner before admission. In 0.3
development, an exhausted observation captured before its allowance reset is
probed at the next evaluation at or after reset, even while its age is fresh.
An observation captured at or after reset remains authoritative, including zero
remaining quota; no reconnect or repeating probe is required. An incomplete
advisory probe does not manufacture confirmed exhaustion.
At launch, an automatically switched pool keeps an eligible current account
whose usage is unreadable. If the current account is known to be spent, the
pool can move to an eligible member with available or unreadable usage. When
every other member is spent, signed out, or disabled, the launch reports the
limit and the known reset time. Manual pools and pools with automatic switching
off keep the selected account's existing limit handling.
Candidate credential preflight uses that candidate's own freshness and health.
An authentication failure on the previous active member triggers rotation without
forcing a healthy replacement to refresh its credential.
When the switch owner refuses all members, spawn preserves its per-member
exclusion reasons and retry boundaries on the typed error. The sanitized error
message includes member ids and reason codes so a bare `no_eligible_member`
does not imply that unknown quota became confirmed exhaustion.
The read-only pool selection and launch coordinator merge accepted Home quota rows
through the usage store's recency owner before using the same candidate selector.
This passive read performs no credential refresh or provider quota probe; missing
observations remain unknown, and confirmed quota exclusions carry their reset time.
On a reachable recipient Machine, the read uses the Team quota broker to rank
borrowed shares by their disclosed percentages alongside owned pool members.
The broker carries the measurement freshness for the same authorized windows
when the selector requests it. For combined windows, freshness lasts only
while every contributing measurement is fresh. A broker response without
measurement freshness leaves that member unscored. When no member has fresh
quota evidence, least-limited uses declared member order and the trace reports
`stale_or_missing`. Each Team share appears under its pool selector identity.
Fresh Session and execution-run launches (including Voice agents) allow the
healthy current active member through this same selector. Several Sessions may
share that member without changing the Pool generation. A launch's earlier quota
or authentication observation does not make its later admission a switch-away;
current credential health, quota and model blockers still apply. Classified
failure switches retain the `current_active` exclusion for the member they leave.

In 0.3 development source, Connected Account/Pool Team model catalogs use the
declared source-envelope broker application. OpenAI's API-key application is a
different implementation from the CLIProxyAPI connected-account broker. An
incompatible requested application retains `provider_incompatible_with_agent`
through source discovery and the Team catalog's `incompatible` readiness reason.
This projection does not change grants or use quota exhaustion to hide models.

In 0.3 development source, host launch reads require the canonical purpose-binding
owner to classify an absent or retired subject, unauthorized purpose or service
scope, unavailable target, or unselected binding. These refusals retain their
reason in file diagnostics; none authorizes a durable-default or native-credential
fallback. Ordinary plugin binding reads retain their nullable contract.

In 0.3 development source, Connected Account coordinators enumerate their declared
services with one request to the existing qualified-account list route. An explicit
service set is filtered in the canonical body-free database read, then partitioned
into the existing per-service observed inventories. A scoped demand still reads
only its service, and requester runtimes retain their Account/Home qualification.
These metadata inventories do not replace fresh credential, configuration or
effect-currentness checks. Payload-free caller labels use the existing HTTP
request-purpose header and completion logger.

In development source, transient Account catalog reads and an exhausted catalog
admission or managed-establishment budget return retryable
`provider_catalog_unavailable`. These failures precede an endpoint response and
do not establish an endpoint outage or invalid saved configuration.

## Account scope and machine grants

Public provider connections can be enabled account-wide. Loopback and private-network endpoints are machine-scoped by default because `localhost` and RFC1918 addresses identify different services on different machines.

There is no saved "off for one machine" beside an account-wide grant. `providers.connections.enabled.set` with scope `machine` therefore changes only that machine's own grant; where the account-wide grant is what covers the machine, it changes nothing and refuses with `provider_account_scope_required`. The command line, Agents and the app read that refusal or the machine view's `scope`; none of them decides it again.

In 0.3 development, a managed gateway that is on for the Account is on for every
one of the person's own machines: creating it was the yes, and no machine asks
again. Moving it keeps it on for them when the person does it in their own form
or approves the question about it themselves; a Session that is already running
goes on. A yes by somebody else, or by voice, leaves it off after the move. A
machine that belongs to another person never uses the Account's yes: it keeps
its own question, and a move asks there again. An encrypted Account's sign-ins
stay off such a machine, so a gateway can't run there: the resolver answers
`provider_own_machine_required` before it reads any grant, and the list, the
enable request and the start all show that reason instead of the question. A
start on a Restricted machine gets the same reason, because it has no sign-in
either.

Locality is derived by the endpoint-safety owner, not selected by the user. A machine grant binds:

- `providerConnectionId`;
- `machineId`;
- a normalized endpoint fingerprint;
- grant metadata/revision.

In 0.3 development, new grants and explicit re-consent write tagged
destination-only fingerprints: endpoint identity, credential disclosure and
Machine locality. Probe, usage and model-catalog declarations, and DNS answers,
do not change that consent identity. Actual endpoint or credential changes still
require consent; a Machine grant cannot authorize another Machine. Legacy
opaque fingerprints retain their original declaration comparison; legacy Machine
grants also retain their DNS-dependent endpoint comparison. Legacy HTTPS Account
grants follow the configured-launch no-DNS behavior above. A stale legacy grant uses the existing
re-consent flow to write the new shape; there is no migration, automatic upgrade
or dual writer. These are grant semantics, not permission to fetch an unsafe
destination: actual network requests retain destination and redirect validation.

In 0.3 development, enabling a public endpoint with Machine scope refuses with
`provider_account_scope_required` and directs the person to enable the connection
for the Account. This scope rule is independent of credentials: an unauthenticated
local endpoint can receive a Machine grant, and a public connection can be configured
before its required key is bound. Missing or unavailable keys still refuse use at
credential admission. A Saved Secret capture failure during an Account catalog
write retains `provider_secret_unavailable` through the Action result and UI,
without writing the catalog or presenting a plugin failure.

The shared Action refusal presenter uses the qualified cause when a generic
permission response wraps a stale Account grant, a Provider scope requirement, or
a Connected Account scope refusal. It uses the existing Provider and Connected
Services guidance. Technical details retain the typed cause and any request ID
provided by the Action.

In 0.3 development, Can use lets a requester describe their Provider catalog,
list models, test a saved connection, check a Session's Provider binding, and
change Machine enablement for their own Machine-scoped connection on a shared
Machine. Home admits the signed Action for the selected installation. The
receiving daemon resolves saved connections in the admitted requester’s Account
catalog and writes Machine enablement there. An enrolled managed guest needs
an available daemon to validate the grant, and administrator access may remain
set to None. The gateway switch waits for the selected Machine to become
addressable.

Changing a local endpoint invalidates the previous grant. The daemon must refuse before secret resolution with an actionable error when the grant is absent or stale. A connection definition may sync across devices; authorization to use a local endpoint does not silently transfer to another machine.

In 0.3 development, revoking a machine removes that machine's grants, endpoint overrides, and machine secret bindings from the private Provider catalog. Revocation can remove the last reachable machine, so the client captures the Home/Account before revoking it and performs cleanup through the catalog's revision-checked writer, without requiring that machine's daemon or rewriting Account Settings. Plain and E2EE Accounts use their own admitted catalog envelope. An incomplete catalog, stale revision, or unknown receipt leaves cleanup pending; retry reads the current catalog rather than blindly replaying the mutation. The recovering display projection never authorizes a rewrite, and cleanup does not erase default-model intent from its separate preference.

In 0.3 development, confirmed managed Delete uses the same cleanup for the
enrolled Machine when the executing host holds the enrolled Account's catalog
custody. An Account can also disable an exact Machine grant after that Machine
is gone. This removes the requested grant through the Account catalog and
preserves Account grants and grants for other Machines.

Health, detected processes, discovered model catalogs, and model load state are machine-local runtime observations. They are not synced as account truth.

## Local discovery and process ownership

Local discovery extends the daemon's canonical local-services inventory. A provider contribution may supply a bounded declarative detector using executable basenames and argv tokens. Plugins do not receive raw process inventories, arbitrary callbacks, or regex execution over every process.

In 0.3 development, the inventory reads process facts and listener provenance from
the [one census and ownership owner](cli-architecture.md#census-and-ownership).
Socket discovery remains with local-services; a detector match is not an independent
ownership decision or permission to terminate the matching process.

A process match creates only a **candidate**. Availability requires a provider-owned GET probe, such as Ollama `/api/tags` or LM Studio `/v1/models`/native model endpoints. Generic `HEAD /` success is not evidence that the expected provider is present.

Runtime observations are scoped to the Account and Home that admitted the probe, the Machine and exact Provider connection, and the endpoint-template or catalog identity. The authorization fingerprint includes the Account settings scope even when the probe uses no credential. The first demand refresh replaces observations cached before this scope was included. Model-load state binds to the exact `catalogObservationId`. A PID-bearing inventory id is provenance only, so a process restart cannot become connection identity or authorize stale catalog state.

Happier distinguishes:

- **adopted processes**, started by the user or another app, which Happier may observe but never stop or restart;
- **owned processes**, started through the Provider managed-runtime service, which may be supervised according to that owner’s lifecycle contract.

Installed-but-stopped detection and managed start are separate capabilities. Provider managed start is authorized by the Provider feature and connection policy; it does not depend on the Local Services UI gate or daemon inventory snapshot. Discovery alone never grants process ownership.

Explicit Start preserves the managed purpose-binding refusal. A saved target
that is no longer available reports `provider_connection_invalid` and offers
connection review. A failed Home read reports `provider_catalog_unavailable`
and offers retry.

In 0.3 development, a daemon-owned Provider process with no working directory
uses the daemon's native launch context, including on Separate-users Machines.
An explicit working directory must pass workspace admission when isolation is
enabled. Provider access still follows the admitted requester and connection.

### Managed subscription-backed gateways

In unreleased 0.3 development, a Gateway is the existing managed Provider
connection. Connected-services listing data and Providers refer to the same
connection id and detail route; there is no separate Gateway catalog. Pools
remain single-vendor. Gateway vendor slots use the connection's existing
`purposeBindingDefaults` and revision-checked update Action. Disabling a pool's
gateway use clears its slot only while that exact pool still owns it; replacing
a slot preserves other vendors. Contributions that require a source refuse
enabled Create with an empty slot map before the Account catalog writes a
connection or grant. A disabled draft can be saved empty. The app uses the same
binding decision for Create and for Save when leaving the form.

In 0.3 development, the gateway detail header is the Account's switch while the
gateway is on for the Account, and also while it is off everywhere, unless the
selected Machine belongs to somebody else. Turning it off confirms how many
Machines are affected before removing the Account grant and all Machine grants;
turning it on writes the Account grant again. A gateway that is on for single
Machines only shows the selected Machine's switch, which changes that grant
alone and stays while the page is open after it was turned off.
The individual grants remain editable under **Advanced** while the gateway is
off. **Runs on** owns runtime placement separately.

In 0.3 development, Machine descriptions and probe admission report an unbound
gateway as `provider_connection_invalid` with the closed
`reason: managed_purpose_bindings_missing`, non-retryable `review_connection`
recovery, and no endpoint request. The Protocol Provider error owner defines
this optional configuration-only reason; the CLI registry owns its projection
for description, access and probe/spawn admission. A missing or deleted
connection still reports `provider_connection_not_found`. This is an unreleased
error-envelope extension, not a new error family, grant or persisted format;
older errors without a reason remain readable.

In 0.3 development source, model rows can carry `gatewaySlots`, the qualified
purpose and configured pool/account target for each slot that serves that model.
The managed CPX model endpoint projects its consumer-admitted purposes from the
pinned SDK registry's exact model support. The existing catalog probe and merge
retain those facts; connection assembly joins them to the resolved configured
bindings before the strict model projection publishes them. A shared model can
carry several slots. Missing facts remain unclassified, including manual rows;
model names and downstream protocols never supply vendor identity. These are
grouping facts, not account entitlement or credential-selection authority.

In unreleased 0.3 development, a managed connected-account purpose may declare
`catalogObservation` with an exact qualified `provider` or `agent` contribution
reference. A Provider source uses the shared account-aware catalog observation
owner and the purpose's declared request-auth use; a native Agent source uses
that Agent's existing model capability. A native observation may declare
`modelIdPrefix` when its Agent selectors include a namespace absent from the
Provider API. The source observation decoder retains that namespace's rows and
removes the exact prefix once, before catalog publication and Agent binding.
For example, Muse's `meta/muse-spark-1.3-contributor` becomes the gateway model
`muse-spark-1.3-contributor`; Team and direct delivery consume the same source
descriptor. Browsing a service needs no Agent when it declares a Provider source. Provider-source current-only reads use metadata and cached
observations without credential acquisition. A successful observed empty catalog
stays empty; only an absent dynamic observation uses the purpose's static models.

Saved Gateway model reads consume the Gateway probe's persisted catalog.
Their top-level `catalogObserved` records that aggregate observation.
A saved model can launch on a newly selected hub before that hub has observed
inventory, subject to the existing source and binding admission. A successful
observation, including an empty one, supplies the membership evidence.
Each `sourceCatalogs` entry distinguishes a qualified purpose's exact upstream
observation (including an empty list) from Gateway rows shown as fallback.
The Gateway wrapper and the broker consume the same admitted upstream membership.
Retained snapshots without purpose observations show fallback until a successful
refresh. The private Machine projection uses matching 0.3 daemon readers.
Native Connected Account browsing retains its own observation owner and exact
Account requester context.

Before the first Gateway observation, bound families' declared model descriptors
supply catalog and compatibility facts through the shared source-facts owner.
For probe-only declarations, a successful observation then owns membership,
including an observed empty list. A fully declared managed model satisfies the
shared compatibility owner's missing-integration-evidence case. Explicit
unsupported capabilities and declared experimental overrides retain their
existing admission outcomes.

Pool gateway choices and vendor-slot writes use the captured Account catalog
without selecting a machine. Each gateway needs its own admitted declaration;
an unavailable unrelated managed source does not hide an admitted gateway.
Declaration-census completeness is diagnostic, not an all-sources admission gate.
Saved gateway identity comes from admitted declarations: bundled facts remain
available without a Machine, and exact Machine projections supply installed
contributions where that target is selected. Runtime status is a separate fact.
Missing machine runtime evidence leaves status unchecked; it does
not turn the saved gateway into an external Provider.

In 0.3 development, Connected services opens an unsaved gateway draft without a
machine from "Add gateway" in the Gateways group. Opening or discarding the
draft does not write the Account catalog. A pool's "Use in other agents" switch
opens no draft: with no gateway yet it creates Main gateway with that pool in
its vendor slot, through the same Action. **Create** submits the
existing `create_contribution` Action for the selected admitted contribution,
including the draft's vendor slots and placement, through the Account catalog
writer and existing approval policy. No gateway-specific Action or approval owner
is added. While any saved managed connection's declaration is unknown, neither
the draft nor the pool switch offers a new gateway.

A saved vendor slot can retain an unavailable account or pool. Its chooser keeps
that exact selection visible with the unavailable reason; a missing target gets
the invalid repair state. Choose an available target or clear the slot. Saving
the configuration does not establish runtime readiness or authorize fallback to
another credential.

The connection stores optional `gatewayPlacement`: omitted or
`{ kind: 'sessionMachine' }` means the Session machine, while
`{ kind: 'machine', machineId }` names an explicit hub. Saved placement does not
prove hub readiness or local/private model inference. Shared gateway execution
and hub transport are integrated by the daemon managed-services owner; this
configuration contract alone is not evidence that that live journey ran.

In development source, explicit probes and saved model lists on an enabled peer
use the selected hub through the existing Account-scoped Machine RPC transport.
The peer admits its current grant before dispatch and revalidates that admission
before returning the hub's response. The hub retains physical probe execution,
its own grant checks and catalog ownership; the peer does not start a local
Gateway or copy the hub's runtime catalog into its own cache.

Session startup uses the authenticated native broker carrier rather than the
probe's Machine RPC path. Opening its peer-local listener does not prove that
the subsequent stream reached the hub application. In 0.3 development, signed
Account-connection stream admission binds the Home, Account and exact peer/target
identities. Private catalog/purpose reads and shared Gateway acquisition run in
the subsequent HTTP application request, outside native's stream-control deadline,
matching Team source acquisition. The hub admits each endpoint-metadata or
inference request once through Home before source effects. A fresh source open
captures its exact endpoint and credential transport; later requests retain
their own Home admission and acquire the current credential in that source's
pinned slot. Rename and declaration churn do not retire that capture. A source
refusal returns typed HTTP failure. Closing the stream cancels acquisition and releases its joined access;
explicit retirement still ends only the exact signed consumer claim.
In 0.3 development, retirement first withdraws the recipient's published
listener; failure to withdraw still blocks runner stop. One private release
attempt continues under the existing native runtime's custody without delaying
runner stop or borrowing the ended consumer's cancellation signal. Native
endpoint shutdown closes its retained control transport; no Provider-local
release deadline or retry loop is imposed.
Its `[provider-broker-release]` record ends with `released` after HTTP 204,
`target_gone` when the authenticated endpoint differs from the signed target,
or `abandoned` with a closed reason when the remote attempt fails. Each outcome
settles that binding, so retained Session/daemon cleanup never redials it.
An unacknowledged cleanup is not proof of remote retirement: Home still checks
each effect. In 0.3 development, broker source acquisition captures the admitted
resource, account selection and catalog before managed startup. The resulting
operation carries that admission through later requests; neither dispatch nor
an Account-change notification re-evaluates those source facts. In particular,
a publication after startup cannot invalidate the capture that admitted it.
Home's request owner checks whether the admitted job remains active. Personal
Gateway requests consume the same Home activity lookup at each new request;
an inactive answer refuses dispatch without aborting a response already open.
If Session presence expires while the current publisher can still restore it,
Home refuses broker admission with retryable `broker_unavailable`. The person
can retry when the publisher reconnects. A confirmed inactive or archived
Session receives `session_not_active`.
Local cancellation releases the caller's join, while explicit release retires the exact
operation without an additional authorization read. A new acquisition admits
the then-current source and refuses unavailable source reads through the typed
application failure writer. Retained-currentness checks for other consumers
remain scoped to their relevant sources and Connected Services. Saved Secret and Provider
material changes reach direct delivery once through its snapshot subscription;
Team authority, service and recovery facts use the existing Account-change subscription.
Direct-material delivery and withdrawal publish `account/team-credential-material`
through the same Team audience owner. Recipient currentness and demanded credential
list/detail/catalog views consume this fact, including the custodian's other clients.
It does not change source authority and therefore starts no source census. Its
separate coalescing identity preserves any pending `account/teams` authority fact.
On the 0.3 development branch, a custom external Provider connection can publish
Direct material from a single static API-key slot under its current Account or
Machine grant. The custodian uses the same Provider resolution and Saved Secret
admission as contribution-backed sources and seals for the recipient's current
Account mode. A custom connection has no plugin definition to match to a Team
Agent application. The custodian's Direct reconciliation reports typed source
and Home refusals in its pass log.
These checks add no idle timer or release retry loop.

In 0.3 development, Home's new-Turn credential-binding refusal retains its code
and reason through socket and HTTP publication. The CLI publication owner exposes
that refusal as a typed runtime failure cause. If Home refuses Turn publication
after native acceptance because a Team grant was withdrawn, Pending records
`team_access_removed`. Native acceptance leaves the provider effect uncertain.
Sending the same input ID again returns `session_input_turn_outcome_unknown`.
Confirmed **Send as new** archives the original and enqueues a new input ID.
A committed user row proves transcript custody, and waiting Send still observes
Pending until delivery settles. The runner wakes the next input after releasing
local custody and reopens the runtime through the existing binding admission
after the typed Team refusal. Fresh input can advance after access returns.

Home checks an admitted Run through its existing daemon attestation on the next
request. It has no Run-end publication to the broker custodian: Home does not
record which custodian a Run used. Stream closure releases its join without
re-evaluating source authority. An unreleased in-memory claim can remain until
an explicit retirement or broker restart; it cannot authorize a later request
for an ended job.
Broker restart loses its in-memory claims; native runtime shutdown retains
responsibility for failed private control closers.
Team catalog admission and the first fresh Home grant finish before the native
connection is acquired. The carrier
consumes that verified grant once, rechecking its expiry after dial; subsequent
streams renew the transport proof for the same admitted job under the containing
operation's lifetime. Renewal checks job activity and carries the admitted
resource, source and application; it does not re-evaluate their currentness.
Endpoint discovery then sends the first stream without another Home read in
between: native's pre-application custody window
owns connections that have not sent any application stream. The Account and Team
adapters publish the captured binding without a post-discovery Home or catalog
read. The target checks that the admitted job remains active on each subsequent
HTTP request. Direct delivery similarly finishes from its admitted
material after disclosure; a new open requires fresh admission. Account/Home
identity, exact destination and local cancellation remain enforced.
In 0.3 development, a finite Action opens Direct material with the requester’s
signed execution proof. Home checks the Action’s declared purpose and the
member’s Direct grant before disclosing material to the requester.
Finite Project Setup, scripts and compute use that same signed request for
system-tool credentials. Home matches the requested purpose and credential
service to the tool’s launch declaration in the selected plugin version.
As for brokered Actions, Home reads that declaration from the Account that owns
the exact Machine installation running the Action. A member's own plugin
selection is not used. After the member's Team access and Direct grant are
admitted, an installation with no current declaration of the plugin returns
`plugin_declaration_not_found`; a declaration that does not cover the use
returns `access_removed`.
In 0.3 development, selected-resource revalidation passes the exact resource id
through the existing Home entitlement read and shared CLI catalog transport;
Team authorization, application compatibility and withdrawal checks still run.
Direct-material reconciliation uses that transport's authenticated-custodian
selection instead of enumerating member Teams. Its candidate-window owner is
shared with the existing exact-source administration read, whose public response
remains stripped of private source and Team details.
In development source,
`providerBrokerEndpointDiscovery.ts` owns endpoint acquisition and failure
classification for both Account connections and Team credentials. The
endpoint refusal reader consumes the broker application's canonical closed-code
schema, including the source Provider's codes. Personal connection errors retain
those Provider codes, and Team launches retain the same cause. External Resource
Test diagnostics retain the exact code in `failureDetail`; the external API's
public error vocabulary remains separate. Matching development daemon and server
readers must be reloaded to consume this diagnostic projection.
For external API clients, vendor HTTP failures without a broker refusal header
retain their HTTP status, response body and `Retry-After` value through the relay
and public route. Broker-authored refusals still use
`mapProviderBrokerApplicationFailure`; resource Test retains its closed failure
projection. Forwarding a vendor response does not classify a failed resource Test
as available or add an automatic retry.
An external client may repeat a public header with the exact value configured on
the connection. The pinned HTTP transport sends the configured value once and
refuses any different caller value before contacting the upstream.
Its file-only
`[ProviderBroker] Endpoint discovery refused` record retains a closed
`discoveryCause`, `httpStatus` only when HTTP responded, `discoveryElapsedMs`,
and the per-stream grant's `refreshOutcome` with `refreshElapsedMs` when requested.
The refresh outcome distinguishes an unanswered refresh from an accepted,
refused or failed refresh. Its elapsed time is the completed refresh duration,
or the time still pending when discovery fails.
A Team Session's initial dial uses the grant opened for that dial for its first
stream, with the existing signature, endpoint and expiry checks. A pre-opened
Session grant refreshes before dial, and later streams refresh through Home.
A refused Home grant refresh, including the first refresh before dial, is retained as
`broker_refresh_refused` before older native transport can turn it into a closed
socket or an HTTP refusal without a broker-code header. Team launch refusals
keep Home's typed admission code across both forms; only untyped transport
failures become `provider_endpoint_unavailable`. In 0.3 development source, the
private endpoint lookup can refuse a Team launch before native inference. The
launch retains `resource_unavailable` with a nested `provider_catalog_unavailable`
when the broker cannot obtain the selected catalog, or `provider_endpoint_unavailable`
when the broker cannot acquire the source runtime or read its endpoint.
Account failures also retain these closed cause/status facts in the
existing `[ProviderBroker] Account connection open refused` and runner dispatch
refusal records. The hub's `[ProviderBroker] Machine stream admission refused`
record distinguishes transport identity, binding, signature, unavailable
resolver/target, target failure and cancellation. Diagnostics contain fixed
classes rather than error messages, URLs, headers, bodies or signed authority.
A missing HTTP
status alone cannot distinguish a rejected stream from a transport failure.
In 0.3 development source, actual Team Session HTTP refusals also reach the
host's existing Session failure evidence. The native HTTP carrier pairs each
request with its response, including reused connections, and reports only the
broker's closed reason and usage-limit headers. The host captures the current
turn when the request starts; a delayed response cannot become another turn's
denial. Local fresh-authority refusals use the same header projection as target
HTTP refusals, passed through the trusted callback's optional `responseHeaders`.
Native validates header syntax and owns status and framing; it does not interpret
the Provider error body. Accepted Home refreshes do not erase an application refusal. Request
and response bodies stay native, and a vendor HTTP 403 without a recognized
broker reason remains unclassified. This path requires the matching rebuilt
Node native addon and daemon source; source changes alone do not update a
running addon. It adds no admission decision, automatic retry or polling.
Account-connection open and fresh-access refusals also retain Home's existing
closed admission reason as `admissionReasonCode` in those file records. The
daemon carries that reason in the existing runner failure cause; the runner's
broker application returns it as its typed refusal code. The outer Provider
error remains `provider_endpoint_unavailable`. An unknown or absent cause still
returns `broker_unavailable`; raw exceptions and signed authority are never
forwarded. This reports Home's decision without changing admission or extending
consumer authority across a transport failure.
On an untyped discovery transport failure, the host reads native tunnel status
once before retirement and adds `closingSide` and `closingStage` to the existing
discovery record. Native status distinguishes local HTTP-head/capability bounds,
stream decision timeout/closure, target admission refusal and pre-application
custody. An older addon or an unclassified transport outcome remains unknown;
the diagnostic never infers a closer from elapsed time. There is no idle status
poll, new log stream, retry or change to the owning control/HTTP budgets.
Compare discovery time with the containing daemon-service request duration;
that request also includes catalog, grant acquisition and binding revalidation.
Its total duration is not a native stream timeout measurement.

The development managed-runtime declaration can opt into
`sharing: 'connectionMachine'`. The daemon's existing managed-services owner
then owns one subscription gateway per admitted Home, Account, connection and
execution machine. Sessions, catalog probes and an explicit Start retain
separate consumer claims; they do not transfer the process to a Session runner.
Each consumer receives opaque access bound to its exact Connected Account
request-auth capability and qualified purposes. A physical management bearer
cannot authorize inference. Releasing one consumer withdraws only its access;
the final consumer and its in-flight requests must settle before idle stop.

A managed CLIProxyAPI child checks readiness at startup. While idle it relies
on the process exit signal. A refused or broken connection marks that exact
child unavailable. A cancelled request, from a stopped turn or an ended Run,
only asks the child whether it still answers its health check, because other
Sessions and Runs may be streaming through it. A child that doesn't answer is
marked unavailable. The next request starts a replacement
through the usual startup path and surfaces any startup failure. Inference
requests retain the caller's deadline and cancellation, and a failed request
is never replayed.

In 0.3 development, finite managed startup admits policy once at the public
runtime lifecycle owner before `runtime.start`; policy is not replayed after
service startup or endpoint projection. Explicit Start, Session-demand startup
and catalog startup share this owner. Runtime identity, local cancellation,
resource cleanup and secret-acquisition boundaries remain enforced. Retained
access and later requests keep their own admission boundaries.
Account-connection broker open prepares the actual Machine custodian and
endpoint identities for presence discovery, then authorizes in the final
transaction that signs admission. A foreign initiator's custodian remains
distinct from the requesting Account and its private hub. In development,
Execution Run consumers reuse that signed admission for later carrier streams
until the existing grant expiry; acquiring its replacement is a new admission.
Home verifies the signed Run proof and current Account credential on subsequent
admit calls without repeating Run-authority RPCs or Machine/presence discovery.
New streams retain the carrier's expiry and authenticated endpoint checks;
admitted streams keep their existing cancellation and release lifecycle.
Session consumers retain their own open and admission boundaries.

Connected Account/Pool Team sources have no Provider Connection gateway binding.
In development source, they use the same consumer-access document and process
supervisor under their exact admitted broker operation, not a fabricated
connection or connection-wide sharing scope. Operation retirement withdraws
that access and settles its process without affecting another operation.
Managed source-acquisition refusals record the closed broker reason and,
when available, the existing Provider error code in the daemon file log;
Connected Account/Pool source opens also retain the failed prerequisite
(selection, resource currentness, purpose binding or managed custody) through
the existing application-refusal diagnostic. The optional closed
`sourceOpenFailureReason` also survives the broker-open Protocol reader before
Iroh stream admission, so the shared HTTP/carrier refusal formatter retains the
same sanitized prerequisite. Refusals without this diagnostic remain valid.
Coordinator start failures retain
their closed phase code and a content-free startup cause: error class, known
code, and available child exit code or signal. These diagnostics never record
the caught message, source credentials, stderr or response body, and the public
Test readiness shape is unchanged.

In development source, private Team endpoint discovery preserves a recognized broker refusal code
through the existing Team runtime issue and Session launch-error path. An HTTP
refusal without a recognized reason reports `broker_unavailable`; it does not
infer an audience or credential problem. Account connection consumers retain
their existing outer Provider error.

In development source, a gateway's request-auth lookup follows the containing
native request's deadline and cancellation. It adds no shorter transport-phase
deadline around Home admission or OAuth materialization. Failure reports retain
their existing recovery and quota-report lifetimes.

In development source, a refused request-auth lookup reaches the pinned gateway
SDK as an HTTP refusal rather than an untyped transport error. Its existing
private broker-reason header survives vendor error formatting, and the Happier
application writes the canonical Provider-compatible refusal body. Unavailable
request-auth returns `broker_unavailable` (503); unauthorized, forbidden or
retired request-auth returns `source_unavailable` (403), with no upstream request
or gateway replay. The detailed credential cause stays in the daemon file log.

The side-effect-free connection description reads Running/Idle from this same
process-custody owner, using the current exact Home, Account, connection and
execution machine. The detail page addresses the saved hub, not a different
machine chosen for inspection. Missing authority, unavailable placement or
uncertain process state remains `not_checked`; endpoint health and an online
machine do not establish peer reachability. The current owner reports peer
reachability as `not_checked`, separately from its process status. Reading these
facts neither starts a gateway nor acquires a consumer claim.
Description reobserves the Account catalog without marking an admitted row as
changed. A confirmed catalog change still withdraws authority through the
Account observer; an unavailable read returns a catalog error.

In 0.3 development, Session spawn revalidation waits for an already-running
Account Provider catalog refresh to publish its readable result. It joins that
read's existing completion signal under the launch's cancellation lifetime,
then validates the current connection and grants. It does not start another
catalog read or treat a loading catalog as a missing connection. A failed
refresh still refuses the launch, and optional history maintenance does not
hold readable catalog admission.

In 0.3 development, a detached `execution.run.start` on the Account's own
Machine can use a personal Connected Account through an Agent's declared
managed Provider purpose. Pass the Agent's catalog model as `modelSelection`
with `providerConnectionId: null` and the source profile in the V2
`connectedServices` binding for that purpose. Pi uses the `meta/` prefix for
Muse model IDs, while Codex uses the unprefixed IDs. The Machine Run uses the
same source catalog and gateway launch owner as Session spawn.
A Session's launch rejoins its gateway at the next request if the gateway ended,
for example when an ended runner of the same Session is cleaned up late. The
address the Agent uses belongs to the daemon that launched it, so a daemon that
starts retires a surviving runner with such a model; the next message launches
the Session again with a new address.

In 0.3 development source, a managed-purpose Session placed in a daemonless
target receives a target-local loopback endpoint before its Agent binding is
materialized. The admitted target channel carries its socket bytes to that
launch's canonical Provider consumer; the target never chooses a host address
or upstream. The same consumer credential, source admission and Session lifetime
apply. Selected Provider environment delivery remains owned by the target-launch
materializer and its private stdin file publisher, rather than command arguments.

The runner keeps its own loopback access endpoint across daemon replacement.
Each new request obtains fresh access through the retained binding.
In 0.3 development source, a binding lookup that cannot connect to the
incumbent daemon waits on the existing readiness publication for the replacement.
On reconnect, the replacement daemon attests the exact Provider source and
checks that the retained requester's grant is still active. For bundled
first-party Providers in a development source snapshot, attestation binds the
recorded plugin root and bundled declaration to the surviving runner's
authenticated source path. If the requester's Provider catalog is cold,
preparation loads it through that
Account's existing catalog owner. For a Gateway on the Session's Machine,
the daemon binds the retained claim to the current physical Gateway activation
of that source. For a Gateway on a peer Machine, it opens a fresh private
broker route. The claim keeps its original occurrence ID across daemon-local
activations. Retained preparation checks the hard-revocation revision and
attests the retained source once. A deterministic reauthorization or
hard-revocation refusal returns HTTP 403 with its specific cause. The runner
keeps that cause in the failed turn's Provider diagnostic. Transport failure
never replays inference or substitutes another source.
Session gateway startup selects and admits the Provider model once. The start
uses the captured binding and checks its current grant and hard revocation
before opening the gateway. Terminal managed Provider authority and runtime
refusals use the existing HTTP 403 response and retain the typed cause.
On fresh Session launch, the existing `client_start` failure carries the
managed Provider preparation phase and the first refusing predicate in its
nested Action cause. The phase uses fixed host-authored identifiers.
When a ready daemon cannot provide the runner's authority, the affected turn
reports the daemon authority refusal. A Pending message refused for that cause
before acceptance shows its cause and holds its place until the person sends it
again or removes it. Other `broker_unavailable` failures from the managed
Gateway proxy keep the broker code under `provider_endpoint_unavailable`.
The native Agent can independently retry a broken response stream within its
existing turn. Codex reports that decision with `willRetry: true`; its codec
supersedes unfinished assistant text without resubmitting the host input or
removing earlier completed messages. In 0.3 development source, the host's
stream finalizer reconciles both the durable checkpoint and terminal live
snapshot under the original item identity, including an empty correction.
Loaded outage replay after a CLI host reload remains required; physical
Gateway restart alone does not verify transcript recovery.
An access refusal withdraws that consumer projection while the Session retains
its Provider invocation; later access must freshly authorize before rejoining.
An unavailable exact executable source remains unavailable: retained declaration
attestation alone does not load an older plugin runtime. The chosen-hub path
uses the existing machine carrier and broker with a personal Account-connection
source, not a fabricated Team resource. Its distinct protocol epoch signs the
Home, Account, initiator, target, consumer and application, while the target
daemon admits the current private catalog and purpose bindings. Unsupported
negotiation or hub failure cannot fall back to local execution. These are
development-source contracts; composed live validation remains pending.
The requester may execute its Session on another Account's currently granted
Machine. Both source arms read that initiator's endpoint and presence under its
actual Machine custodian while retaining the requester as the signed Account;
the personal hub must still belong to the requester. Exact Session/AccessKey
admission (or Machine Use admission for a sessionless Run) remains current at
open, refresh and request admission, including after presence discovery.
In 0.3 development, personal and Team opens and refreshes sign inside their
final authorizing transaction; personal request admission also finishes there.
Before the deciding reads, that transaction takes the existing sorted Account
admission cohort with serializing intent: the requester, the initiator Machine's
custodian, and the Team arm's existing resource and Session audience. Custody
and authority are rechecked under those held locks at ReadCommitted. This orders
signing against grant withdrawal and custodian Machine revocation, replacement
and physical Account erasure without expanding those writers' publication
audiences. A signature may be delivered after withdrawal if it was already
created while admitted, but signing cannot follow completed withdrawal.
Both personal and Team opens apply one shared topology rule to the resolved
Machines and endpoints. Coinciding identities return `resource_unavailable`
before signing (and before Team model projection); strict signing schemas remain
unchanged. Team Pool selection applies that same rule before source-eligibility
checks, so an inadmissible initiator member does not hide another eligible peer.

For Machine-placed Provider Actions in 0.3 development, Machine admission resolves
the same native RPC route as the Provider executor. A public Action name is not a
second RPC policy. Raw operations that use the daemon's private Account catalog,
credentials or legacy profiles remain custodian-only, including model listing,
probing, binding status, loading, model-settings mutation, and raw Team-source
request-policy support, resource-test candidate and broker eligibility reads.
Raw connected-service quota-credit consumption also remains custodian-only: it
uses the custodian's recovery state and returns its private quota snapshot. Requester
Account-owned catalog writes keep their separate Account authority.
On a shared Full Machine, signed local Provider Load and Cancel Load Actions
use the requester's connection, Machine grant and Saved Secret context. The
existing model-management service resolves the source and matches cancellation
to that Account's admitted load. Restricted Machines continue to apply their
scoped requester-custody policy.
Foreign Machine Use admits only the existing Team-model worker compatibility
projection; it does not admit generic or competing-source projection of the
custodian catalog. That Team slice neither reads custodian settings nor borrows
custodian compatibility consent; the requesting Account supplies its own consent.
For another person's Machine, the model picker lists saved personal Provider
connections from the requester's Account catalog in the app. Choosing a source
sends its selected connection facts in the existing Action invocation sealed to
the addressed Machine installation. The existing Provider projection owner reads
those facts for the selected connection's current model list. Account Settings
and the Account content root stay with the requester. The app refuses the
request before dispatch if the installation key is missing. Refresh requires
the existing Provider operation authority. This behavior is in unreleased 0.3
development source.
Session launch on a shared Machine uses the already admitted requester's Account
context for current-only reads of personal Provider models on that Machine.
Local model projection uses the same Saved Secret admission as a catalog probe
to qualify cached observations for the requester's connection.
The Account model projection owner supplies the source observation, and launch
uses the local Agent adapter and requester consent to authorize the binding.
Source reads targeting a different Machine use the exact-Machine transport.
For a personal gateway placed on a hub, the admitted requester read scope follows
the existing source-read transport. The hub supplies source membership and
currentness without requiring the worker's Agent to be installed there. The
selected worker owns Agent compatibility and launch authorization through its
existing model assembly; ordinary picker output retains one group per connection
and the source's slot presentation. Source load controls and retained
current/default/favorite rows remain available through the canonical projections;
freeform current-selection recovery follows the selected worker's capability,
not the hub's Agent installation.
Ordinary requester projection remains current-only and does not implicitly start
a managed runtime. Explicit Refresh uses the existing forced catalog refresh,
including when an observation is already fresh. Its probe and managed-runtime
owners consume the admitted requester's credential, purpose and operation
authority; missing authority or retired custody refuses without falling back to
the worker custodian's Account.
The CLI preserves a typed Home target refusal instead of reporting unavailable
authentication.

In unreleased 0.3 development source, OpenRouter declares an Anthropic Messages
destination for Claude Code alongside its OpenAI endpoints. Adding that
destination changes the connection consent fingerprint. The existing grant
flow asks for renewed consent before using a previously confirmed connection.

The consumer's published loopback base path comes from the admitted hub runtime
endpoint, through the same signed application's private metadata operation. It
does not infer `/v1` from the protocol or disclose the hub origin or credentials.
CLIProxyAPI therefore retains `/` for Anthropic and `/v1` for Responses/Chat;
unavailable or invalid metadata retires the unpublished consumer access.
Team consumers use the same endpoint metadata projection and reader. The signed
application and current Home metadata authorization admit the selected model's
runtime materialization before its endpoint path is published; this demand does
not forward inference, expose upstream credentials or create a UsageEvent.
A brokered Session start with no overlap between the selected Agent's runnable
efforts and the Team policy is refused before the broker opens the source.
After authorizing the current job and selected model, the broker returns
`reasoning_effort_not_allowed` to the requester with both effort sets.
The Team catalog and resource editor do not project this refusal.
Ordinary inference still passes through the request-policy and Home admission
owners, including the canonical Anthropic `/v1/messages` route.

In unreleased 0.3 source, the custodian sends a brokered same-protocol saved
Provider Connection request directly to its admitted upstream endpoint. The
member still receives the declared broker application base path. The custodian
joins the protocol-relative path to the vendor base, dials the admitted addresses
using the vendor's TLS identity, and inserts the source's configured headers and
per-request Saved Secret. A source-declared query value replaces every caller
value for the same parameter and preserves the other parameters. The broker
refuses redirects and streams a filtered, redacted response through completion
or cancellation. Managed subscription adapters such as Muse use CLIProxyAPI for
upstream authentication and protocol translation.

The direct transport reports the upstream HTTP status to the request credential
lease when it provides a response callback. The Connected Account request-auth
owner classifies refreshable failures for the next explicit request. Each
billable request makes one upstream dispatch.

Run source preparation uses the admitted controller occurrence and its issued
Account reader, not the process-global Account snapshot. The existing catalog
owner projects that exact Account and purpose context with `current_only`, using
the same scheduler and store; static declarations do not require a fabricated
probe. A missing owned reader or withdrawn source refuses rather than consulting
another Account. Launch preparation does not trigger a cold upstream catalog
refresh before admission: an unavailable dynamic observation requires a normal
picker/probe and retry. Direct materialization rechecks its source before final
commit as well as its existing authorization ticket.

In 0.3 development source, Session-owned Run admission and personal-Provider
materialization reach that owner over the existing authenticated runner-to-daemon
service, borrowing the Run's retained executable registry rather than acquiring
a daemon registry inside the runner. Home admits a fresh Session-scoped Run
start on this owner-bound carrier only for the Session's Account. Session edit
grants allow collaborators to submit input. Starting a fresh Run through this
carrier as another Account returns `RPC_FORBIDDEN` before provider preparation.
The snapshot retains preparation cleanup;
the runner receives only the scoped launch environment, binding and exact
diagnostic-redaction values. Incompatible and unverified inherited routes retain
their existing child-choice result. This is a source contract, not loaded-runtime
certification.

Issued credentials for the same Account can have a different cache scope from
the daemon's token. The trusted credential/context producer supplies the Account
identity; the source compares that identity and reads the issued scope exactly.
A cache path or token digest is not proof of Account identity. The signed target
source continues to read its own credential-bound Account catalog.

In 0.3 development source, managed connections store additional model selections
in `roleModels`, keyed by the selected Agent adapter's declared `modelRoles`.
The portable Agent Provider requirements project those same plugin-owned roles
to editors. Launch admission resolves and checks only the selected adapter's
roles alongside its main model, before acquiring credential material.
Claude declares `fast`, `default`, and `strongest` and maps them into the
Session's scoped Haiku/Sonnet/Opus model-pin environment; omitted pins use the
actual selected Session model. Explicit full-id native Agent definitions retain
Claude's own precedence. External/custom connections reject these managed
configuration fields. Edits affect future materialization, not a silent rebinding
of running Sessions. See [Claude configuration precedence](agents-catalog.md).

Managed subscription-backed routing is experimental and explicit. Upstream policy or enforcement can change and may make the route stop working. Happier surfaces an upstream policy or authentication rejection as an ordinary failure and does not conceal it, manufacture entitlement, or silently fall back to another credential.

This product-risk posture is not a legal-compliance determination. It does not authorize request cloaking, prompt replacement for client impersonation, identity confusion, tracking-identity disguise, or other enforcement-evasion behavior. Managed gateways remain fail closed, and their security, privacy, credential-handling, platform, and correctness gates still apply.

### Stored credential details and removal (development only)

In unreleased 0.3, Credentials account details use the same Account-owned stored
profile as the list, including client-decrypted E2EE metadata. Missing live plugin
discovery leaves live information unavailable; it does not hide stored identity or
Remove account. Removal needs no online Machine: the shared revoke Action uses the
existing authenticated Account credential DELETE with the displayed revision and
the existing pool-reference cleanup and managed-resource review. An explicitly
selected Machine retains provider-side revocation. The removal confirmation says
that the account is removed from Happier and that fully revoking provider access
also requires signing out at the provider. The descriptor does not declare remote
revocation support, so this notice accompanies every removal. Successful local
removal does not show a remote-sign-out alert.

Removing an account also cleans up Saved Secrets created by its connect form.
The Home records those resource IDs when it commits the secret and credential
together. After revocation, the shared Action passes them to the Saved Secret
owner, which retains independently selected keys, keys still in use and keys
with active grants. An older connection without recorded provenance retains
its secrets. If the client cannot read machine presets during cleanup, it keeps
the affected secrets and explains why in the removal dialog. If cleanup cannot
finish, the app directs the user to Saved Secrets.

Pool membership does not disable Remove account. The controller decides from the
loaded memberships before invoking the Action: one confirmation names the pool
when there is exactly one, or names the account when there are no pools. Accepting
invokes revoke once, with pool-reference cleanup for a pooled account. A later
group-reference conflict is an inline error with refresh/retry recovery, without
another prompt. Cancellation and declined Action approval retain the account and
its memberships silently. Managed-resource removal retains its separate review.
The member menu and Manage members share one membership commit handler, which
confirms removals once before invoking the existing membership Actions. The
separate Remove from pool action on account details remains available.

### Team credential resources (development only)

A pool can contain an owned Connected Account or an exact brokered Team share.
The Home puts a pool's first enabled member in use when that member is added or
turned on, so a new pool serves Agents and Team members without a further choice.
Sharing a mixed pool uses its existing Team credential resource. If the pool
selects a borrowed member, the worker opens the upstream share as the actual
Session or Run requester. That share owns the request admission, limit and usage
attribution. A requester with access only to the pool receives the upstream
refusal while the borrowed member is active.


Current 0.3 development source contains the protocol, server routes, and UI foundations for
sharing an existing Connected Account, Connected Service Pool, or Provider Connection as a
Team credential resource. Provider Connection sharing requires an external deployment.
This is not a released capability. It is bounded by
`teams.credentialResources`, which depends on `teams` and is enabled by default with
`HAPPIER_FEATURE_TEAMS_CREDENTIAL_RESOURCES__ENABLED=0` as the operator opt-out; the
independently exposed Internet API additionally requires
`teams.credentialResources.externalApi`, on the same default-on shape. Those bits are Home
capability boundaries, not rollout stages, and an enabled bit proves nothing about the
end-to-end broker, direct-delivery, selection, usage, recovery, and revocation journeys.

The source Account keeps credential custody. A Team resource stores a typed reference to the
current source plus audience and use policy; it does not copy a Provider definition or create a
second credential store. In the credential editor, choose a computer to see
the Provider Connections its daemon can offer. The editor keeps the Home's
other computers available for selection and uses the chosen offer's exact
Machine when reading its model catalog.

The custodian controls whether recipients can see quota for a Team resource. A change
applies at the next brokered inference request, including requests made with a Team
external API key. Home returns the disclosure decision with admission. The broker uses
that decision and the source provider's `quotaTelemetry` declaration to filter response
metadata while forwarding inference output. A shared pool can expose its aggregate
quota when the custodian allows it. Brokered inference through a shared pool always
withholds quota for its individual sources.

Each E2EE quota read is admitted at Home against the recipient's current access
and the quota visibility of the exact shares contributing to the signed route.
Home releases the source bindings encrypted to the selected broker after this
decision. The broker reads and combines the quota locally. Withdrawal takes
effect at the next read, and a read that already passed admission can finish.

In 0.3 development, the Home's qualified Usage batch endpoint
(`POST /v4/connect/qualified/provider-account-usage/day-summaries/read-batch`)
can carry several quota reads in one request. A quota-head item uses
`{ source, includeCurrent: true }` and returns the exact source and current
record from one read snapshot, including recorded refresh metadata. A
`{ quota: { ref } }` item returns the same status, source, quota and refresh
metadata as the scalar `/v4/connect/qualified/quotas` read. A
`{ teamQuota }` item carries the scalar Team quota-open request and returns an
indexed `team_quota` frame. The frame carries the scalar quota-open result and,
when available, the same freshness value as the scalar response header. Home
admits each share for the requester and reports refusals in that item's frame.
E2EE quota routes go to the lender's broker, where the quota numbers are read
and encrypted for the requester. Signed quota reads bind the initiator
Machine and Session to the execution proof. A signed scalar Team quota Action
binds its exact share, while a personal Usage Action can submit several shares
for Home admission.

CLI Usage groups eligible quota heads under the same signed quota effect used
by the scalar query. The daemon batches due profiles that can be read together
and applies each result through its existing profile admission and polling
schedule. A confirmed missing route or unsupported daemon quota arm uses the
scalar reader. An authorization refusal keeps its typed result. The signed
batch requires a matching 0.3 Home and CLI cut.

For a brokered Team model, pass the current entitled catalog row's
`selection` as the Run's top-level `teamCredentialModel` and omit
`modelSelection`. The shared model selection projection maps the Session's
`team_resource` ref to this operand. This applies to both detached and
Session-owned Runs. A fresh broker open uses the current revision for the
selected resource and model. Home checks the requester's grant at that open.

In 0.3 development, signed Action admission allows a person with Machine Use
to start their own detached Run on a shared Machine. For a detached Agent Run,
use `intent: 'agent'` and `sessionId: null`. The signed Start carries the
requester's Account custody to the installed receiver. Direct Run starts,
Workflow starts and guest Sessions use their requester's Account and Home to
read the Team Provider catalog, open the broker, or acquire Direct material.
When a daemon joins a retained brokered Session, the first Send can reopen
the expired local endpoint before Provider dispatch. The replacement daemon
uses the original requester's Account and Home and the current revision of
the Session's accepted binding for that resource. The same queued input
continues after the binding opens. Inheriting Runs use the revision the
Session opened.

An exact brokered model read reports `model_not_allowed` when current Team
policy excludes the selected model. A withdrawn grant reports
`access_removed`. The recipient catalog still accepts the earlier query
shape for mixed-version clients.

For a detached Workflow step using a Team model, put the Team in the step's
`modelSelection.ref.teamId`. Use `primaryTeamId` only for Session launch placement.
If the recipient catalog returns no row for an exact Team Provider offer, the
Session or Run reports `access_removed` before opening credential material.
A detached Workflow's failed invocation carries that same reason in
`progress.reason.failureCause.nativeErrorReason`.
A detached reviewer using a Team credential also inherits
the credential-policy context of its Workflow’s admitted source Session for
both Brokered and Direct delivery. Home resolves that Session using the
requester’s Account and the authenticated installation assigned to the live
Workflow Run. It applies current Team visibility and context policy on each
fresh credential open. If Home cannot resolve an origin, the resource’s
Session-use policy applies to the detached Run without a Session context.
An inline Workflow can set `source.visibleTeamId` to run in that Team's context.
For Direct delivery, Home returns `team_context_required` or
`team_visibility_required` to an entitled requester when the corresponding
policy refuses the Run.
The development Home and worker must both support the Workflow Run
attestation to use the origin Session.

In 0.3 development source, a native tunnel-start failure during Team model
binding open returns the retryable `broker_unavailable` cause. Check the Team
credential broker connection, then retry the Session with the same model.
The Session runtime issue carries the native error code under the
`providers.team_credential.tunnel_start` phase.
If Home has no usable endpoint for the Machine running the Session, broker
admission carries `initiator_endpoint_missing` in its existing failure detail.
The Session prompts the person to check that Machine's connection and retry.

When a brokered request fails during a turn, the Session issue preserves the
broker's refusal code and includes recovery guidance. If the broker omits
the selected resource, the issue carries the reason in `failureCause.code`.
The transcript uses that reason with the existing credential recovery action.

In 0.3 development source, Codex turns that receive an HTTP 403 without a
more specific cause report `permission_denied`. The failure retains the HTTP
status and omits the response text. The status alone does not trigger credential
reconnection.

Automatic LLM-task runner discovery on a Machine uses the Session launch
purpose default and native sign-in evidence. When neither supplies a usable
route, it can carry a compatible personal connection or a brokered Team model
offered to the requesting Account on that Machine. Run startup resolves the
selected credential through the existing admission path.

Finite declared Actions in unreleased 0.3 use Home's Team operation admission
owner for the selected delivery mode. For brokered V3 Actions, Home reads the
declaration from the Account that owns the exact Machine installation running
the Action. It admits the requester's Team entitlement separately and returns
the specific Action, purpose, or source declaration refusal if one applies.
Use matching 0.3 development Home and CLI builds to read these refusal codes.
Home signs the requester, declared purpose, source and input digest and records one admission
in the existing RepeatKey store until the signed grant expires. The first
custodian carrier request atomically consumes that mark; another carrier using
the same grant receives `operation_not_current`. This consumption does not
recheck Team membership: an admitted Action may finish after withdrawal, while
a fresh open must pass current entitlement. Brokered custody stays on the
custodian Machine. Loaded provisioning and SCM journeys remain separately
validated development behavior, not a released support claim.

The recipient catalog includes the source owner’s public display label for recovery
instructions. It does not include their Account id, source binding, grants or broker
placement. The same canonical Account label projection supplies administration lists
and exact detail reads. An unreachable broker has one role-specific instruction:
the custodian can start it or change its location; recipients are directed to the
named source owner. Custodian detail and Edit use the same Home-qualified Machine
inventory label, including its name disambiguation.

This is an unreleased 0.3 contract addition: reload the development server and UI
together because recipient catalog readers remain strict. Older payloads without
`sourceOwnerDisplayName` still decode with a null label and use the existing generic
owner handoff. There is no 0.2 Team credential-resource predecessor contract.

The vendor-native source prerequisite in 0.3 development extends that same
Provider source-catalog operation with an explicit private native request. Only
the source custodian's controller can return the exact model's authorization
ticket, HTTPS endpoint and header transport; broad Team catalogs retain only an
opaque ticket reference. It reads current resource disclosure policy
without opening key material or requiring a Happier
broker. Before an installation renders headers, the canonical Saved Secret
operation refreshes the selected record against Home, then rechecks the ticket
and resource before and after materialization. Withdrawal or rotation refuses
the old selection. The transient header/redaction lease has awaited cleanup;
catalog reads never render credentials. This prerequisite alone does not certify
the managed install, guest launch or complete vendor-native journey.

In 0.3 development, the qualified account profile's optional `statusReason`
projects the existing credential health `lastRefreshFailureKind` when its status
is `needs_reauth`. The server list owner supplies the same field to account lists
and the Account profile; consumers do not classify provider errors themselves.
The field reuses the Protocol refresh-failure enum. Current reauthentication
producers emit `invalid_grant`, `invalid_client`, `provider_401`, `provider_403`
and `missing_refresh_token`. An explicit plugin reconnect result without a typed
cause uses `unknown`. PostHog status checks record `provider_401` or `provider_403`
and the corresponding HTTP status when the provider refuses the credential.
Unsupported legacy authentication modes and unrecognized legacy metadata can
require reconnection without an observed failure reason. A connected account does not expose
a retained historical failure as `statusReason`. These categories do not establish whether a token
expired, was revoked, or was signed out elsewhere. Pool exclusions and individual
authentication-attempt errors remain separate facts, not account sign-out causes.

The same owner-only metadata projection includes stored health observations
`lastRefreshFailureAt`, `lastRefreshSuccessAt` and `providerHttpStatus` only when
present. It does not expose credential content or raw provider error text and
does not backfill missing observations. Spawn reconnect diagnostics keep their
existing code and may include `diagnostics.reconnectCause`: `credential_missing`,
`listed_needs_reauth` or `stored_health_rejected`. The last value identifies the
exact stored-health refusal; an otherwise unclassified provider rejection does
not acquire that cause.

In 0.3 development, Team native export support is a refreshable public projection
of the current connected-account authentication declaration and the account's
observed credential kind. The custodian daemon refreshes it through the existing
fenced credential-health writer at registry startup/reload and natural credential
acquisition. Home source lists and disclosure checks consume that stored
projection. An account connected before an export declaration appeared does not
need to reconnect. Declaration withdrawal clears export support; this metadata
publication preserves credential content and its revision and does not refresh
or disclose OAuth tokens. The UI portable runtime does not publish a competing
projection from its descriptor copy.

Qualified refresh settlement records the attempt time and the observed success
or failure time through the existing health writer. Codex token-endpoint
failures also carry their numeric HTTP status into that writer. Status-only
observations do not establish a refresh, and a refresh that returns unchanged
credentials does not establish a successful token rotation. Historical missing
fields remain unknown. Plugin-reported expiry still drives daemon scheduling;
the list's nullable expiry is the stored public row observation, not a read of
private credential values.

Once a qualified renewal is admitted, caller cancellation no longer interrupts
the lease, provider exchange, replacement preparation, credential CAS, or
successful health settlement; another Session may be waiting for the same
renewal. A requester runtime that retires first waits for running renewals, so
a rotated single-use refresh token reaches its Home. Runtime currentness admits
the exchange; registry retirement after a successful exchange does not veto its
replacement. Account-mode authority, credential and configuration CAS, and
refresh-lease checks still apply during settlement.

Codex and Claude token-endpoint 4xx failures (except 429) use cli-common's
`classifyConnectedAccountTokenEndpointFailure`, projected through the Plugin SDK.
Only the OAuth body's `error` code participates: `invalid_grant` and
`invalid_client` take precedence, then HTTP 401/403, otherwise `unknown`.
Plugins carry the existing kind in `diagnostic.details.credentialRefreshFailureKind`;
the daemon's credential-health writer persists it as `lastRefreshFailureKind`.
Response bodies, error descriptions and token fields are not retained in that
diagnostic. Existing records without a cause stay unchanged until a later
refresh failure; no backfill is attempted.

In unreleased 0.3 source, Codex uses the same owner's structured
`parseConnectedAccountTokenEndpointFailure` result to retain an explicitly
allowlisted OAuth code in `diagnostic.details.providerErrorCode`. Health stores
that code in its existing `providerErrorCode` field, falling back to the plugin
diagnostic code when no safe provider code is available. The normalized failure
kind and authentication outcome stay unchanged. The parser's fixed allowlist
excludes descriptions, unknown codes and response bodies. Credential-health
write logs identify the qualified account and credential/configuration revisions;
refresh-lease logs identify the machine, daemon owner and returned acquisition
result. These observations do not prove the cause of a provider invalidation.

In development source, a selected Connected Account in `needs_reauth`, including
the actual active member of a Connected Service Pool, retains
`connected_service_credential_reconnect_required` through source catalogs,
readiness, broker admission and Session failure projection. The source still
exists: this is an authentication repair, not a missing model or unreachable
broker. Shared-credential surfaces ask the source owner to reconnect it; where
the viewer already receives a custodian display name, that name accompanies the
handoff. In 0.3 development, a confirmed health transition into `needs_reauth`
also asks the existing Pool switch coordinator to rotate to a healthy eligible
member. The Pool's automatic-switch policy, auth-expiry opt-out and Manual
strategy remain authoritative; auth-expiry switching is enabled by default within
that policy. The coordinator commits the same lease/CAS/generation transition
used by usage-limit rotation. A member stays excluded until its health recovers.
When a Session, message, background Run or the model list for one needs a Pool
whose active member was already marked signed out, for example because someone
made it active by hand, the same coordinator is asked once before the selection
is read again. An unreachable service or a gateway that did not start never asks
for that move.
Passive reads reflect the committed active member and never choose an alternative
themselves. If rotation cannot select a healthy member, they retain the typed
reconnect reason. Ordinary rotation preserves Team resource/model selections;
the next read observes the new member. Genuine upstream `model_not_found`
responses remain model failures. This source contract is not loaded-runtime or
release certification.

In 0.3 development, an admitted Session keeps its selected Connected Account
when a credential save advances that account's revision. Its next credential
acquisition reads the current value. An Agent that receives credentials when
its process starts uses the existing turn-boundary restart to pick up the save.
If the selected account becomes unavailable, the Session receives a credential
failure with recovery guidance.

For brokered Connected Account and Pool sources in development, the daemon's model
projector uses the exact selected source Account's native model observation. The
source plugin's unique Agent declaring that Connected Account service supplies
the existing native-listing path; the Session's worker Agent need not be installed
on the broker. A missing or ambiguous source mapping retains the CLIProxyAPI
contribution's pinned declarations as explicitly unverified, without merging them
into an observed list. This read requires a current selection from the Connected Account purpose-binding owner;
the custodian's personal Provider-connections catalog need not be loaded for
this source-only read. An explicit Account context uses its own purpose resolver
and currentness proof. Ordinary personal Provider projections still require
their admitted catalog. Browsing and explicit Refresh reuse the native observation
owner's demand, cancellation and source isolation; they never start a Gateway,
deliver material to a recipient, or switch the selected Pool member. Native
executable listing retains that Agent's existing executable requirements. Admission
reads use the same owner's current-only observation without dispatching a fresh
model-list request. A saved Gateway does not replace this source catalog. Ordinary
saved Gateway model reads retain their probe path.
Source-any readiness uses the same unbound source selection;
it does not enumerate broker-local Agents. Saved Provider sources retain their
own connection/security/grant and observed-catalog admission.

External Provider requests, public model listing, resource Test and request-policy
support read that same source catalog without an executing Agent. Their application
identifies the source implementation, endpoint and protocol; registering another
Agent on the broker does not change the available routes or models. A canonical
model id stays listed when protocol presentations use different display names.
Aliases that identify different canonical models remain ambiguous. Session and Run
launches still carry their actual Agent target and apply its compatibility rules.

In 0.3 development, the managed wrapper uses Go 1.27.5 and CLIProxyAPI SDK
`/v8` v8.1.19 as pinned in
[`managed-runtime/go.mod`](../packages/plugins/cliproxyapi/managed-runtime/go.mod).
Build and notice verification use that same toolchain and module graph. Catalog
generation derives the TypeScript compatibility rows and the wrapper SDK identity
from that selection. The private
wrapper contract remains v3. If a readiness refusal and cleanup failure happen
in the same start, the shared Provider failure carrier retains the primary
readiness cause. Connected Services remains the credential acquisition
and refresh owner: SDK entries contain registration sentinels, skip Claude profile
lookup, and treat upstream 401s as request-scoped failures so a later daemon lease
is usable. The SDK key-value store is disabled; no SDK credential store is enabled.
The catalog is compatibility evidence, not Account entitlement.

For a broker-admitted gateway replay in 0.3 development, set
`HAPPIER_CLIPROXYAPI_WIRE_PROJECTION_CONNECTION_ID` in the QA daemon's launch
configuration to the exact saved gateway connection ID. Start the gateway from
that configuration with the matching wrapper build. Its private, per-instance
runtime directory contains `managed-wire-projection.jsonl` after the first
admitted `POST /v1/messages` or `POST /v1/responses`. Messages records pair the
upstream status, event types and block metadata with the Anthropic response
fields. Text lengths count UTF-8 bytes. For Responses, compare
`upstream[].argumentNumbers` with `downstream.argumentNumbers` using the event
and output index. Each observation lists argument paths as JSON Pointers and
classifies numeric spellings as `integer`, `decimal-with-fraction`, or
`exponent` for exponent notation without a fractional part. Streamed argument
deltas and completion snapshots have separate observations. The projection
omits argument values and keeps CommercialMode enabled. Capture the file while
the instance is live and clear the selector after the replay.

The selector changes the managed gateway's launch environment. An active
gateway keeps its admitted specification until its consumers release it.
If a later start requests a different specification for that gateway, the
owner reports the differing field through `plugin_managed_service_spec_conflict`
under `provider_endpoint_unavailable`. The diagnostic omits environment keys
and values. End or release the gateway's active consumers, then start the
Provider service again with the desired configuration.

The managed HTTP Responses gateway recognizes the native app-server's
`happier_cli` originator and User-Agent so the embedded SDK applies its existing
Codex tool schema rules. The Meta executor sends its own User-Agent to Muse.

On the managed Muse HTTP Responses route, the 0.3 development wrapper uses the
function schema sent upstream to emit whole-number values within the native
64-bit integer range as integer JSON tokens for top-level parameters declared
as `integer`. This applies to streamed argument fragments and completion
payloads. A decimal at ingress can therefore appear as an integer at egress
even when the two sides represent the same value.

For native Codex Responses clients, the development managed codec presents MCP
namespace children, including deferred tool-search catalogs, as ordinary
`mcp__<server>__<tool>` functions on the Codex-wire upstream route. It translates continuation calls and explicit tool selection to
the same names, then restores the offered `namespace` and child `name` on returned
calls before Codex decodes them. This keeps compatible models from interpreting
a namespace as a dotted function name. Other namespaces retain their protocol
shape; the dispatcher gains no alias. The codec is installed after SDK plugin
initialization and before the managed listener starts.

In 0.3 development, explicitly selected Codex upstreams disable the native
ChatGPT Account apps server (`features.apps=false`). The Codex provider-config
owner applies this to both per-thread app-server config and native/ACP launch
overrides, including gateway families, selected API keys and local providers.
The native OpenAI Account path keeps its own app configuration. Session-selected
MCP servers and Happier Actions keep their existing exposure policy. Codex
0.162.1 defers MCP tools only when the model metadata supports tool search;
unknown custom models use eager schemas, and its removed tool-search feature
flags cannot enable deferral.

In 0.3 development, the managed Meta transport presents a subscription-quota
429 as OpenAI-compatible `insufficient_quota`. It recognizes Meta's structured
rate-limit error with a reset and its subscription-quota marker, retains the
reset and `Retry-After`, and leaves transient throttling unchanged. This lets
Codex settle exhausted quota instead of sleeping until the reset. The gateway
does not add retries or shorten the upstream reset.

The managed-family owner is the plugin's
`src/provider/managedContract.ts`. Its executable rows generate Go executor descriptors,
registration seeds and static catalogs in the same pass; Provider contributions
and launch snapshots consume the matching TypeScript projection. Run
`pnpm --dir packages/plugins/cliproxyapi run catalog:generate` after changing a
row or the SDK pin. The generated families are ChatGPT/Codex,
Claude, Muse/Meta, Gemini API keys, Antigravity, Kimi and xAI. Meta uses an existing
inference key with its API-version header at the final HTTPS transport boundary;
the child never mints a key. Kimi registers the bound account's device and domain,
xAI its API mode and base URL, and Antigravity its project and a far-future sentinel
expiry. Those non-secret scalar facts come from the service's materialization
result and update through the existing registration path when the binding changes.
Real credential headers are supplied only at the final transport hop; registration
contains no refresh token. Antigravity uses the pinned generated static catalog;
its sentinel-only live discovery probes remain enabled and can return no models.
A pool mixing accounts with different facts can send mismatched facts and receive
a visible vendor rejection; choose an account with matching facts to recover.
Devin remains a typed unavailable presentation row because its embedded request
credential needs upstream SDK support. It supplies no executable purpose or
request-auth slot.
The development Muse service owns device sign-in, explicit selected-Machine
native import and manual key credentials in the existing qualified account
lifecycle. Device sign-in mints once at connection. Each native Session requests
one nonblocking subscription-usage refresh on its existing MSP host only when
its launch has no Meta API key; native Muse may mint a key for that refresh.
Status acquires nothing. When the existing quota owner asks for stale usage
while someone is viewing, or a person requests Refresh, native quota uses a short
OAuth-only host with the same credential materializer and an isolated home.
Measured Muse 1.4.15 cost is about 2.3–2.8 seconds and one fresh key mint, plus
local native initialization files; the host and temporary home are disposed.
Selected native launches
retain the private OAuth credential file and deliver `META_API_KEY` when that
Account has a key, replacing any conflicting inherited key. Catalog listing and
Sessions consume this same launch declaration, preserving native contributor
model IDs. Muse's key lane cannot refresh subscription usage (-32081), so
Sessions skip that request. Account allowance comes through the OAuth-only quota
host even when Sessions use a key. OAuth-only Sessions retain their refresh.
Native -32080 supplies retryAfterMs to the existing quota next-allowed boundary;
-32081/-32082 retain typed unavailable causes. Missing usage shows Unavailable.
Native refresh failures retain their safe retry/mint classification without an
automatic retry, additional timer, cache or store. Other model-source consumers retain
their declared environment/header outputs.
The existing native-home owner prepares the private XDG overlay and removes it
through local account cleanup. Initial normalized mint usage is transient until
successful settlement delivers it to the existing usage writer; subsequent
native refresh and notification samples use the same parser and writer. Missing
observations stay unknown; `no_usage_observed` reads project to the existing
not-loaded quota state. Contributor variants are model ids chosen
through the existing picker, with no account observation or setting. This
integration is unreleased; see [Muse accounts](../apps/docs/content/docs/accounts/connected-services.mdx#muse-accounts-in-03-development)
for user-facing behavior and the single terms notice.
Each executable row declares its private allowed origins and credential-header stripping
names. The public request-auth materialization retains one declared `origin`.
The final transport checks each outbound host against that origin list and
replaces sentinel headers with the daemon's request-local material.

Gemini uses the SDK's API-key executor with `x-goog-api-key` at
`https://generativelanguage.googleapis.com`, including upstream token counting.
Chat Completions, Responses and Messages share that family row; the child reads
no native Gemini credentials and performs no OAuth acquisition. Service-account,
Vertex and native Interactions remain outside this managed family.

The pinned CLIProxyAPI serving registry is also a route constraint. Managed
custody passes the admitted projection's exact ids, purpose and source revision
through its private consumer document. The wrapper registers those ids using
the pinned SDK's public per-client registration mechanism; it neither fetches
another list nor aliases or rewrites model ids. Consumer admission/currentness
and settlement own those registrations, so simultaneous sources cannot borrow
one another's models. The coupled private wrapper health contract is v3; startup
refuses an older wrapper whose strict consumer reader cannot admit observations.
Changed or stale projections withdraw admission. A
successful empty observation admits no models. With no observation, the existing
static serving registry remains an explicitly unverified fallback, not evidence
of Account entitlement. This is development implementation, not release certification.

The Team model DTO carries the source catalog's optional `confidence` and
`sources` facts separately from route readiness. Static Connected Account rows
remain `account_unverified`; picker descriptions, accessible names and Team
catalog summaries show the existing “Not checked” label. An available route
does not establish that this Account serves the model, and an Experimental
badge does not change that observation. Older source projections may
omit these presentation facts; omission supplies no verification evidence.
Direct declaration browsing retains its route marker even before a material
reference exists, so it cannot share a brokered observation through RPC
deduplication. Connected Account declarations on that pre-execution route stay
unverified and browsing does not initiate material delivery.

For a saved external Provider connection, catalog discovery and launch include
the Agent’s declared Direct API-key applications. The custodian projects every
endpoint the shared key serves; an endpoint that needs a second key stays with the
custodian. The execution Machine qualifies the chosen endpoint against its Agent
adapter and opens that entry of the Direct material. An incompatible application reaches
Session launch as `provider_incompatible_with_agent`.

After Direct delivery, the running Session uses its execution Machine's accepted
source context and existing in-session model publication path. An Agent's model
observation replaces the prior declared list in the Session picker, including a
successful empty list; publication does not redeliver material or reopen the
Session. Codex native Connected Account Sessions obtain that observation from
their authenticated app-server's model list. Provider-bound Sessions retain
their authorized Provider catalog owner, rather than borrowing a native
Account's list. There is no additional pre-launch discovery seam. These are
development-source contracts, not loaded-runtime certification.

In development source, a Connected Account authentication mode may explicitly
declare access-only Direct delivery with a finite future expiry and declared
non-secret metadata. Muse declares brokered-only sharing for all connection
methods. Its opaque account token has no knowable expiry, and the incumbent
Team snapshot opener does not re-acquire from the custodian on vendor rejection.
Codex/Claude runtime rejection recovery refreshes the current Account's own
stored credential; it does not provide recovery for delivered Team snapshots.
No new recovery mechanism or synthetic expiry is added. Existing Muse accounts
pick up the current export declaration at registry publication and natural
credential acquisition; reconnecting does not enable native sharing.
Brokered-only Muse selections still follow the existing early native Agent
compatibility refusal.

Team-share explanations use the same Agent declaration fact as the brokered
source picker: a resolved Agent without Provider requirements needs its own
native login. Connected Account projections carry the affected Agents' qualified
identities and declared display names in `nativeLoginRequiredBy`, derived by the
canonical Team credential demand owner. Both Machine and Account declaration
publication supply this presentation fact for bundled and installed plugins;
missing Agent declarations remain unknown. The UI does not maintain a service
identity exception or a separate roster of compatible Agents.

Withdrawal clears delivered credential files from retained daemon materialization
homes at the next existing Team reconciliation. The materialization manifest
records the admitted Team resource and exact secret paths; replacing the source
replaces that ownership. Session and Run settings and resume state remain intact.
An already admitted Agent process removes its selected native credential file
when it exits through the existing Agent identity cleanup. For Muse that file
contains both the delivered access token and the member's derived inference key.

Brokered usage limits block brokered choices only. Current Direct model rows
remain selectable under that limit; reconnect, withdrawal and missing or stale
Direct material still refuse selection. UI and CLI consume the same Protocol
delivery-readiness rule. Experimental compatibility stays separate.
The actual worker's admitted adapter computes compatibility at selection and
launch. Source-reported compatibility is not worker authority.
A present refused model retains the worker's typed reason through launch and the
public spawn result; `provider_model_not_found` denotes a missing exact model row,
not a compatibility refusal.
Experimental Agent/model pairings require no confirmation, for a personal Provider
or a Team credential, across brokered, Direct and vendor-native delivery.
Their informational Experimental badge is separate from Not checked catalog
evidence. The worker still computes actual compatibility and refuses hard
incompatibility. Retained confirmation records are ignored at the storage read
boundary. No database migration is required.

Team runtime admission retains the captured requesting Account for resource
entitlement and transport authority.
The daemon's shared Session/Run binding composition also uses that captured
Account's bearer and Home for the entitled-resource catalog and broker-open
requests, and its Account identity for the signed machine-carrier tunnel.
Changing only the Home URL would leave the daemon Account's bearer in use and
can hide a Team resource available to the requester on a shared Machine.
Home catalog reads and broker-open revalidation both request the source-only
projection, so the offered source revision is not recomputed with the custodian's
Agent adapter or consent. Closed broker-open refusal codes remain typed through
the daemon/runner boundary and construction diagnostics; they are not daemon
authority failures.
For Execution Run broker admission, Home reports `execution_run_authority_unavailable`
when the worker cannot supply a readable authority reply. An explicit terminal
Run or mismatched authority still receives its existing refusal.
The daemon uses the saved Run marker to reach its live owner. For a detached Run,
that owner checks the requester Account recorded at Run admission. This covers
standalone and Workflow Runs on shared Machines. An unattributed Run uses the
installed Account's scope. The live owner also decides whether the occurrence
is current, including while a retained Run resumes before its updated activity
marker is written.
In unreleased 0.3, a verified Session broker refresh reports `access_removed`
when the member loses brokered access or the custodian deletes the share. A
request on an already admitted job also reports `access_removed` after deletion.
Home checks entitlement before comparing
the requested resource revision. An entitled member using an old revision gets
`resource_changed`. A fresh Open keeps the generic resource refusal when access
is absent. For an entitled detached Run, the refusal carries the specific
Session-use policy when its missing Team context or visibility prevents use.
Detached Project Runs carry the qualified Source from Run Start. Home resolves
its Team owner for credential admission. Detached Workflow Runs use the Team
recorded when the Workflow Run was admitted, on its verified assigned Machine.
Both use the same Home membership and Session-use policy as a Session. A
visibility requirement still needs an eligible origin Session grant.
Use matching Home, CLI and app builds to read the closed broker refusal code.
The Agent receives the local machine-carrier capability through its declared raw
credential header, not a public-header/config literal; signed Home authority
remains with the admitted stream. Security/currentness fingerprints continue
to bind the admitted source and transport.

Team policy and current source membership decide what is offered; actual worker
compatibility decides selection/launch admission without experimental consent.
Launch reads an application-qualified catalog through
the accepted Session/Run binding. Source support alone does not prove a working
native turn; loaded-runtime replay remains a separate integration check.

The development daemon launch composition normalizes a fresh Session's
service-purpose Team selection together with its effective model before
Session binding admission. It uses the declared Agent/Provider application
and an exact currently offered Team model row, not a personal Provider
connection or a model-name inference. Explicit model-source choices retain
precedence; an unavailable or ambiguous model source is refused rather than
falling back to native authentication. A fresh brokered Start can use a newer
revision of the same Team resource when the current entitled catalog still offers
the selected model and route. Session creation and broker open use the current
revision for Home admission. A Team model source with no selected model refuses with `team_credential_model_selection_required` and asks the
person to choose a Team model; the daemon does not infer one. A named model whose
shared account offers no route by itself gets the same refusal; picking the model
from that account names the route. Pool member
rotation preserves the selection while its resource and exact model remain
available. Catalog, broker and reconnect refusals retain their existing typed
codes through the launch result and the shared UI failure presenter. Broker
software incompatibility retains `update_required`, rather than a missing-model
diagnosis. Runtime opens use the selected delivery mode: an exhausted brokered
allowance does not block an offered Direct model, while a confirmed source
reconnect requirement still refuses both modes.
A Team model launch commits its Session
before native-auth preflight. Owner detail projects the Home-written model-slot
witness into the protected attach snapshot; rejoin reads that Session's accepted
selection rather than treating a new caller intent as accepted. The attaching
host consumes the snapshot before capturing native runtime inputs. An accepted
Direct, brokered, or vendor-native inference binding satisfies native-auth
preflight. The Session runner opens Direct material through its accepted
model slot. On another person's Machine that material is the Session's own grant, and with
Restricted access the offer is read on the signed start. An ordinary Session with
a brokered pick uses the same start to sign open and refresh for the member's
Account. The daemon reads the Provider application from the offered model row and
can reopen from the retained start after a restart. Broker open admits the job
against current resource, source and consumer authority, including Run custody for
supported Run consumers. Each later request checks that the admitted job is still
active. See [Encryption on Machines](encryption-machines.md) and Brokered.

A fresh Pi or OpenCode Session that selects a brokered Team Muse Account and an
exact model resolves the worker's CLIProxyAPI `meta-upstream` offer through the
same Team model catalog used by explicit model selections. The daemon submits
the resulting Provider-model slot to Home for admission. The Muse Agent reports
`provider_incompatible_with_agent` when asked to use the brokered share.

The running route display reads the runtime-opened source from the existing
`sessionModelsV1.activeSelectionV1` carrier. Its closed V2 witness retains the
accepted Team model identity alongside the exact model tuple and runner; native
and Account Provider witnesses retain V1. The legacy carrier name does not make
a V2 witness readable as V1. Both owner metadata and client stored readers retain
the same witness, and a missing or mismatched open cannot supply active proof.
V1 intent or `sessionAppliedModelV1` with a null Provider connection cannot by
itself distinguish a Team source from native sign-in. Pending choices remain
separate from the applied source; retained proof may describe history without
authorizing a replacement runner. This is unreleased 0.3 development behavior;
the daemon, Home metadata reader and UI must load the matching source together.
In the development composer, the local restart marker bridges only the wait for
the durable model intent echo, whether V1 or V2. After that echo, the shared
selection disposition decides whether a transition is still pending. A Team
selection applied from another device therefore clears the marker and the armed
Send continuation from its actual runtime witness, without comparing it to a
native-only selection key.
New Session credential readiness uses the selected current Team model's binding
facts and the Agent's admitted authentication-isolation declaration, as Account
Provider selections do. When that binding replaces native authentication, native
sign-in is not a launch prerequisite; installation and worker compatibility
remain required.

In 0.3 development, `session.status.get` uses fresh Session runtime evidence
for conversation readiness when the caller can submit Agent input and the
Session is working or ready for input. CLI and Agent Actions use that same
evidence. For stopped Sessions or when live evidence is incomplete, the reader
consults the selected Machine's Agent inventory on demand. For an
accepted, available Team model, the CLI uses that Machine's Agent declaration
to apply the same Connected Account suppression as Provider launch. Retained
bindings that the Provider suppresses do not require native sign-in. A
remaining unresolved authentication prerequisite is reported as `unknown`.
Send and Resume perform their own admission using the current facts.

In 0.3 development, use `teams.credentials.entitled.list` with the exact Agent
and Provider `application` and the borrower's `executionMachineId` to read the
Team model catalog. The native `agents.models.list` probe refuses qualified Team
credentials before acquiring material. Its `connected-service-preflight-failed`
response carries `team_credential_session_admission_required` in
`failureCause.actionCause.nativeErrorReason`.

The picker retains the last successfully admitted Team catalog choices during a
background refresh, including a matching Home wake. Refresh freshness is separate
from picker eligibility: an explicit invalidation, observer gap, failed read or
refusal withdraws eligibility until a successful reread. Retained choices do not
authorize credential use; launch and broker open recheck the current grant,
resource and source through their existing owners, and each request checks that
the admitted job is still active.
In development source, picker and spawn catalog reads share the protocol catalog
merger. An application refusal outranks generic available discovery with no
models. A completed broker model read with no models settles as the existing
`broker_unavailable` / `catalog_empty` refusal and offers Retry; generic
credential discovery and current Direct material remain independent of broker
model availability.
Native Connected Account purposes remain limited to the Agent's declared
services. A resource from another service can still supply Provider models when
their complete application matches an application supported by that Agent;
that does not offer the resource as native authentication. Workflow engine
authoring uses this same exact-Machine catalog and preserves the selected Team
resource, application, execution Machine and model in its provider-model binding.
The new-Session model picker's existing Refresh also reloads this Team catalog,
alongside native/configuration and Provider observations. Favorites runs that
shared refresh once across its Agent collectors.
In development source, a selected Team Connected Account binding (brokered or
direct), or a Team Provider model for the current Agent, uses this Team catalog
instead of native model discovery. The shared model preflight hook suppresses
the native request and its cached rows/failure state; native and Account
selections retain native probing. The CLI still refuses Team model operation probes
without admitted Session authority, and browsing never materializes Team credentials.
Finite managed provisioner and SCM hosting Actions use their separate admitted
Action consumer at the shared Team operation owner; that contract preserves
the resource's brokered or direct mode (see [Teams](teams.md#brokered-provider-credentials)).
The runtime's entitled-catalog read derives its applications from the worker's
leased Agent requirements and uses the same paginated Session catalog transport
as launch normalization. The composed recipient Pool → Action/CLI spawn →
native-turn journey and loaded-runtime replay still require integrated validation.

Managed Team credential use identifies its known source through the existing
spawn/admission presentation: “uses <Team>’s shared <account>”. The grant supplies
those source facts at admission. The adapter selected afterwards is an internal
runtime detail and adds no separate disclosure or approval. The generic credential
warning and a direct plugin's declared operation disclosure remain in place.

#### Vendor-native Team delivery (development contract)

The unreleased 0.3 delivery contract adds `vendor-native` alongside brokered and
direct. Integration is in progress; these contracts do not establish loaded
availability, completed isolation or a real Vercel turn. Focused tests exercise
explicit Action/HTTP source composition. The approved first-use contract extends
ordinary spawn approval to that Session's exact custodian-authorized native binding;
terminal lifetime removal does not require a live spawn or turn ingress. Current
source and loaded integration evidence are tracked separately; loaded integration
remains parked. A resource's custodian
owns one ordered `preferredAllowedModes` allowance; new resources default to
`['brokered']`. Audience grants contain independent allowed route sets. Native
permission must be explicit in both; legacy `both` never includes future routes.
Team administration alone cannot authorize vendor disclosure.

Native allowance, native source replacement and native audience grants require
person-reviewed confirmation through the canonical Action admission, even when
ordinary Action prompts have a persisted waiver. The existing host-owned,
same-Action confirmation can carry the editor's reviewed vendor consequences;
an explicit Ask preference still applies. Unchanged disclosure authority does
not make an ordinary metadata edit a new disclosure decision. This uses the
existing approval/replay mechanism, not a separate native consent setting.

The existing Provider Team-binding owner selects the custodian's most-preferred
allowed, entitled mode supported by the exact Machine and current source/runtime
facts. Picker, CLI and launch consume that result. There is no member route
chooser or per-Session override. Native installation requires a supporting
provisioner, qualified tenant/runtime, compatible HTTPS header transport, exact
managed placement and lawful co-located source custody. Missing declaration,
unknown support or unavailable installation authority makes native unavailable;
an allowed lower mode may be offered by this same owner, never silently selected
during an admitted launch.

A computer made from a Preset qualifies by the same rules as a one-off computer
when the Home can read the Preset's content, which is the case for an Account
without end-to-end encryption. A sealed Preset hides from the Home which provider
the computer runs at, so native delivery isn't offered there.

Installation is the ordinary `machines.managed.credentials.install` Action on the
exact controller. The host recomputes the complete policy from current active
bindings, keyed per binding, and the provisioner applies one logical replacement.
Home distinguishes retained owned rules from currently authorized desired uses;
the controller consumes that classification. Disabled resources and withdrawn
audiences are omitted from desired policy without losing their owned descriptors.
Withdrawal alone does not block a binding's release or require opening the
withdrawn source. The controller's confirmed completion reports the actual
post-submission owned and desired binding keys applied to the vendor; Home does
not reconstruct that cohort from entitlements that may have changed during IO.
The exact released binding is retired, while acknowledged omitted confirmed
peers return to prepared with their accepted selections intact. Unknown or
submitted effects remain retained and block ready use across the managed
resource. An exact prepared, never-submitted binding can still report known
absence without opening credential material or requiring a new Use grant.
For Vercel, running and saved policy acknowledgements are both required. Partial
or unknown IO, including an abandoned remote mutation after local cancellation,
remains unconfirmed. Compensation alone does not establish remote settlement.
The same composer owns lifecycle reconciliation and awaited owning-Session cleanup;
unimplemented transitions refuse before new use. No event replay, new timer or
controller request occurs for each inference request on an unchanged installed
binding.

The member guest receives the final Provider endpoint and a random placeholder.
Vercel substitutes the admitted headers outside the guest; the real inference key
is intentionally disclosed to Vercel's control plane. The separate Vercel
provisioning credential never becomes Agent authentication. Native delivery is
not a general OAuth-refresh, request-signing, external-key or detached-Run route.
Future vendor adapters must implement and qualify the same public provisioner
seam before advertising support.

**Upstream key rotation/revocation is the hard stop; controller-offline policy
removal is not guaranteed.** Installed rules may continue working while the
controller is offline; new installs and changes need control-plane reachability.
Native traffic bypasses Happier's per-request membership, body/model policy and
request/token/cost limits. Existing Agent usage remains observation, never native
quota enforcement or authenticated per-member billing identity. Configure verified
Gateway/vendor restrictions at their own owner. Vercel's current
[vendor documentation](https://vercel.com/kb/guide/vercel-sandbox-vs-e2b)
includes Hobby in credential-transformation availability; Happier must still
qualify the actual tenant and exact resource rather than infer support from a
plan label. Vercel's [matchers](https://vercel.com/docs/sandbox/concepts/firewall#credentials-brokering)
select substitution, not an arbitrary request-body firewall.

Placeholders permit use within their sandbox. Co-members sharing one Agent OS
user can read each other's placeholders until per-member users and private
execution material are implemented and verified. API projection filtering is
not OS isolation; same-Account Sessions and privileged owners remain trusted.
Separately granted direct access still permits intentional material disclosure.

Resource access therefore has three distinct delivery/privacy contracts:

- **Brokered** access keeps usable credential material on one exact broker Machine. A custodian
  can configure that Machine directly or choose a personal Machine Pool. For a genuinely new
  Pool-backed open, the source-owning daemons return only current eligibility status, the Home
  applies the canonical Pool selector once, and the ordinary exact-Machine broker path continues.
  In 0.3 development, the worker may use its own Machine as the broker, including
  through a Pool. The native carrier uses that endpoint's active local Machine
  admission instead of an unsupported Iroh self-connection. Fresh signed authority,
  per-request admission, target capabilities and acceptor withdrawal still apply.
  Separate daemons on one host retain distinct Machine and endpoint identities;
  another Machine claiming the initiator's endpoint is refused with
  `resource_unavailable` before model projection or signing.
  An external API key's retained operation must stay on its selected exact Machine. Pool tier
  reordering, disabling and removal affect future opens only. Lost presence, unavailable source
  readiness or a failed RPC is not proof of retirement and must not trigger reselection.
  In 0.3 development, the Home seals the exact Machine on the key before inference dispatch.
  Daemon custody cleanup retires that binding by matching its operation identity.
  Catalog reads before the first inference authorize a standalone disclosure and leave
  custody unset. The daemon-facing catalog authorization relays `update_required`
  when the selected broker lacks a compatible ingress capability. Later catalog
  and inference calls through a retained operation verify the
  key and exact operation. Inference reserves usage against that operation.
  The Home admits the current Account, Team resource, Session or execution run, policy
  and placement once per job, at broker open. Each later request reads only whether that job
  is still active (signed credential epoch, resource row and revision, the active Session,
  or the Run occurrence) and admits its usage and limits. In 0.3 development, a Session request
  may precede its first or next turn-begin publication. An available in-progress turn witness
  must match the admitted requester/resource and supplies usage attribution; before publication,
  usage retains its Session, requester and resource attribution with no turn id. A completed
  previous turn is never used for the next request's attribution. The custodian's source and member are
  not re-read per request or on a source-change notification: the admitted operation
  retains its capture, and the next acquisition re-admits against the current source.
  Grant withdrawal advances the resource revision in the same transaction. The
  admitted resource revision is bound by the existing signed broker admission
  fingerprint. The cheap active-job lookup refuses a changed revision on the
  next request and never renews that job. A new stream's refresh is the consumer's next
  admission boundary: the Home decides it through the ordinary open admission at the
  revision the request names, so a withdrawal is refused as `resource_forbidden`, a
  stale revision as `resource_changed`, and a restored or edited resource admits a new
  job, as a fresh Start does. Already-open response
  bodies finish. This deliberately also interrupts
  unaffected recipients at their next request: they re-admit at their next Start,
  an accepted rare, visible and recoverable glitch. Connected Account catalog
  publication does not change the Team resource revision. Tightening the Team sign-in policy (or removing the factor that
  qualified the credential) is decided at admission only: admitted routes run to their natural end,
  and the next fresh open or turn re-qualifies. Renewing an admitted job's transport
  proof checks job activity without repeating qualification. Signing the credential out ends the route on
  its next request. A source that needs reconnecting is refused by the broker's own source owner
  before it asks the Home. Recipients do
  not receive credential bytes, the private Pool roster, or Pool-management authority.
  Source-member currentness is checked by `resolveTeamCredentialSourceMemberCurrentnessInTx`
  with brokered delivery: the account or enabled Pool member must still belong to the pinned
  source lifetime, but need not support direct export. Native OAuth/device accounts therefore
  remain usable through the broker without becoming exportable.
- **Direct** access deliberately discloses usable current material to an authorized recipient for
  a source that supports export. Future revocation can stop new retrieval, but cannot recall
  material already delivered or enforce later out-of-product requests.
- **Vendor-native** access discloses the admitted key to a supporting cloud vendor,
  whose external egress rule replaces a guest placeholder. It preserves the
  source/entitlement owners while giving up Happier per-request enforcement.

In 0.3 development, the installed controller replaces the complete current
vendor-native policy. Admission and fresh secret acquisition remain separate:
withdrawal refuses a new use or acquisition, but does not turn a completed vendor
write into an unknown result. A later confirmed replacement settles earlier
unknown outcomes and abandoned submission markers; an actual partial live/saved
write still reports unknown.

Session, binding, resource and Account deletion do not retain rows solely as
native cleanup proof. Before cascading those rows, the server publishes the
existing managed-policy invalidation. The controller re-reads the current set,
including an empty set, at start/reconnect and on that invalidation through the
same per-resource writer used by explicit installation. Vercel recognises its
rules by the existing `x-happier-attribution` header, refuses unmarked rules and
writes only changed policy projections. An offline controller cannot remove a
rule until its next connection; deletion is not immediate vendor revocation.

Broker placement has one interpreter. The resource row carries two nullable columns,
`brokerMachineId` and `brokerPoolId`, and `readTeamCredentialBrokerPlacement` in
`apps/server/sources/app/teams/credentials/brokerPlacementResolver.ts` is the only code that
reads them: exactly one set names the broker location, neither set is an unplaced resource,
and both set is `resource_corrupt` rather than a silent preference for one column. Every
placement, eligibility and selection decision starts there, so no caller compares the raw
columns, and `teamCredentialBrokerPlacementPinsMachine` is the one answer to "is this
resource pinned to this Machine" — a Pool placement never pins. Saving a Pool placement
mirrors the saved exact-Machine rule: the Pool must be the custodian's and carry at least
one enabled member that is a compatible persistent broker. Presence is not required to save,
because an offline Pool is repairable while an empty or incompatible one is simply not a
broker location.

The resource `revision` is an **authority** revision, not a row version. Every durable Session
binding and signed broker open compares it, so `resourceUpdate.ts` advances it only when an
authority fact changes: the source binding, disclosure ceiling, placement, enabled state,
Session use policy, request policy, audience, or usage limits. A presentation-only edit — a
display-name change — keeps the current revision, so renaming a resource does not invalidate
live bindings. The optimistic-concurrency precondition is independent of that: `expectedRevision`
is still required and a stale value still answers `resource_changed`, whichever kind of edit it
was. Direct delivery tracks its own narrower authority set and clears stored direct source
versions when the source, the disclosure ceiling, or the direct audience changes, or when the
resource is disabled.

For normal Sessions and execution runs, the runtime admission owner supplies the authenticated
accountable Account independently of message authorship. Background work must not guess that
authority from Machine ownership, the last human message, or Session storage ownership. External
API keys identify one resource and accountable API client; they do not let a caller select a
Machine, source member, Pool member, internal bearer, or loopback endpoint.

The assigned member is also the external key's authentication principal. A self-assigned key
captures that Account's current authentication evidence at creation. A key created for another
member carries no manager proof: the assignee authorizes the exact resource/key through
`teams.credentials.externalKeys.authorize`. The existing key row stores the canonical Lane 03
evidence snapshot. Public bearer verification evaluates current identity, Team policy,
membership and resource entitlement once before placement. The seal confirms the
key, resource and selected Machine. Later Home calls on the retained operation consume
that admission, and the next public open evaluates current entitlement again.
Authorization never returns or replaces the
bearer. Qualified managers list all safe key summaries; entitled assignees can list their own
summaries to repair authentication, without source or audience internals.

Recipient catalogs expose only selection and recovery facts. Source identity, broker placement,
grant internals, revisions, limits, and encrypted material remain manager/source-owner data.
Readiness and failures use the typed Team-credential result unions; clients must preserve the
reported recovery action and must not silently fall back to a personal connection or from direct
to brokered delivery.

In 0.3 development, the recipient catalog asks the managed Machine's controller
whether it supports native credential delivery. If the qualification check is
unavailable, the catalog offers Retry. An answered check that does not establish
native delivery support tells the recipient to choose another resource.

In development 0.3, the Shared credentials page combines the member's custodied
administration rows with the existing least-privilege recipient catalog. Entitled
resources remain visible with their typed readiness and owner-recovery guidance,
including Brokered-only resources whose source needs reconnect and has no selectable
models. This does not widen administration disclosure or change model eligibility.
Saved-resource Test results carry their typed cause and existing request ID into
the collapsed Details disclosure: the broker request ID after dispatch, or the
HTTP request ID for preflight answers. Optional `failureDetail` preserves only
the closed application refusal code, carrier stage and actual HTTP status when
one was received. It contains no upstream body or arbitrary headers. These
optional output fields are a direct development contract change; matching
producers and readers reload together. New readers accept old replies without
diagnostics; older strict readers reject replies with the additional fields.
Optionality does not establish compatibility in that direction. The generic
`upstream_unavailable` result alone does not establish a vendor outage: the
carrier also uses it for incomplete or malformed application responses. Closed
broker application refusal codes remain available to Test Details.

The development readiness owner preserves typed source-projection failures.
Generic recipient catalogs, application-qualified catalogs and credential
administration consume the launch placement resolver through the Team broker
readiness projection. An offline selected broker returns `broker_unavailable`;
unknown presence retains `projection_unavailable`. Reads select the demanded
Machine presence rooms, without changing resource revisions or adding a poll.
Current direct material remains independently usable when brokerage is unavailable.
The strict Session creation adapter preserves a closed preflight cause carried
by `SPAWN_VALIDATION_FAILED`, so retained operation results and the Session error
presenter can explain broker recovery using the credential owner's guidance.
These are development-source behaviors; loaded-runtime validation is separate.

In 0.3 development, a cold private endpoint request from an admitted Team
Session reads the source binding and request policy in the same Home call that
checks the signed broker job's activity. The custodian checks the exact
application and model against its local catalog before opening the source and
projecting the endpoint path. Each ordinary brokered Team Session request
uses a fresh carrier stream, so a client that keeps connections alive still
receives Home's current refusal after a revision change. Removing the
selected model offers **Choose model** in the Session. Home still checks the
route and model when the share has no reasoning limit and forwards native
reasoning fields as supplied. Home enforces any configured reasoning effort
limit. The provider handles Messages thinking budgets. If Home refuses a
request under the share's policy, the Session receives the broker's reason.

For a placed Session, the Team broker projects its controller endpoint through
the Session's existing guest loopback and preserves the discovered application
path. The holder passes the admitted late credential overlay to the native
Agent through the guest launch environment. The scoped capability travels
through the private launch stream without an environment file or command-line
value. Closing the broker binding closes its guest listener.

An application-qualified catalog read distinguishes an unavailable transport,
an invalid response, missing source authorization, incompatible rows and a
current empty catalog with bounded `broker_unavailable.reason` values. These
failures do not become an unexplained empty model list reported as available.
Usable rows from another evaluated candidate retain their availability; a
configured usage limit or structural resource failure still takes precedence.
Request-policy support, administration and saved-resource Test share one
broker-refusal interpreter. A Pool-wide application or model refusal requires
every candidate to agree; mixed, missing or malformed observations remain
`broker_unavailable`.
A Restricted Machine is never an eligible broker: its sign-in is refused at the
admission routes a broker calls for every request, and it holds no Account key.
The Team source list reads live presence once for the eligible broker Machines.
An observed Machine can be `available` or `offline`. A missing observation
carries `not_verified` with `broker_presence_unknown`. A Pool in the create
picker carries `source_eligibility_not_checked` until there is a source to check.
Saved resource administration uses the same Machine projection and reports
the reason when a Pool's presence or source eligibility cannot be verified.
Placement presentation alone grants no access and carries no credential details.

`teams.credentials.sources.list` enumerates Connected Accounts and Connected
Service Pools from Home. It advertises support for external Provider connections,
which the authenticated custodian's app adds from the daemon's Provider source
offers. Managed Gateway connections are for personal Provider use. To share
Muse through the Team broker, select the custodian's Muse Connected Account
(or a qualified Connected Service Pool) and choose a live broker Machine.

Saved-resource Test connection failures also leave content-free `stage` and
`code` records in the server logger: `team-credential-resource-test` identifies
placement, candidate, dispatch and response-body failures; `provider-broker-carrier`
identifies feature, signing, authorization, initial write, incomplete or invalid
response headers and application refusals. Application-response records include
the HTTP status and only a schema-admitted broker code; unknown headers become a
constant diagnostic. The daemon logs source-open/currentness and application
failure stages as well. These records omit request/response content and exception
text. Unexpected application exceptions return the existing typed
`broker_unavailable` refusal with retryable HTTP 503. Authority and policy
refusals generally use HTTP 403. The file diagnostic includes only recognized error
names and system, Fastify or Axios error codes, a closed failed phase and an
application request id. Private broker requests also carry the host-generated
broker request id used for Home admission, distinguishing Home admission,
source opening and upstream forwarding without logging URLs, headers or bodies.
In 0.3 development, the initial provider-broker open on the daemon runner
service returns HTTP 403 for a Machine carrier admission refusal, including the
carrier's reason code. The runner preserves that code when binding preparation
fails.
In 0.3 development, the existing `[provider-broker-application]` file records
also distinguish fresh carrier admission, target HTTP receipt, phase settlement,
upstream HTTP status and completed responses. A context record joins the target
HTTP request id to the existing broker request id used by Home admission and source forwarding;
the Home-generated grant UUID and consumer id join carrier admission to target
receipt. Non-UUID grant ids and arbitrary exception codes are omitted. A carrier
admission success proves a fresh witness, not successful native forwarding;
a missing target receipt still needs native transport evidence. These diagnostics
perform no additional admission, source or upstream requests.
In development source, a fresh Home admission refusal on an already-open
carrier answers the Agent's local HTTP request with a typed broker error body,
including its closed reason and selected Team resource. Private Responses
requests carry `access_removed` with HTTP 400 so Codex settles the turn on the
first refusal. The same status projection applies to fresh Home refusals and
request admission at the broker. External broker HTTP refusals retain HTTP 403.
The initiating host captures its existing admitted Session turn before the
fresh Home check and retains only the closed reason, selected resource and
allowance facts for that turn. The canonical Session lifecycle reads this
evidence before publishing a failed turn, so the named Team denial survives
Agents that discard the HTTP body. Daemon runners use their existing private
service channel; temporary-computer runners read the same host evidence owner
in process. A successful fresh admission clears that turn's refusal, and a
late response cannot attach it to a successor. Cancellation stays cancellation.
The same file logger records capture attribution, the daemon evidence-read
decision, the runner's private-read outcome, failed-turn enrichment and
begin/terminal publication.
These records carry only Session/host-turn ids, available PID-generation facts
and closed stage/outcome codes. They distinguish capture attribution skips,
missing evidence, turn or PID-generation mismatch, unsupported runner reads,
failed reads and failed mutation or marker custody without logging the
refusal body, selected resource, Agent diagnostic or exception text. Publication
acceptance means local durable custody and any installed marker notification succeeded; it
does not prove Home applied the mutation. These observations add no admission,
evidence or upstream requests. Loaded-runtime replay remains necessary to
identify which link failed in a particular incident.
The existing Agent-body classifier remains an ingress for Agents that preserve
the typed envelope. The local native callback carries the
refusal without opening a remote stream; cancellation and unexpected callback
failures retain their existing close behavior. A matching rebuilt Iroh addon
consumes the local status metadata before writing the HTTP response. Earlier
addons that support refusal headers still return HTTP 403 with the typed body.
Streamed responses also record one `response_body` settlement with a closed
`completed`, `failed` or `cancelled` outcome and the number of upstream body
bytes read into forwarding. This distinguishes a body failure after successful
HTTP headers from a completed response; it does not prove delivery to the Agent.
No body content, exception text or per-chunk record is logged.
In development, broker resource reads and Home admissions follow the containing
request's cancellation rather than a separate ten-second HTTP cutoff. Runner
broker readiness likewise follows its caller's signal without an independent
thirty-second Axios deadline.
For a saved Provider connection, source-level broker readiness requires a
current, usable model in a broker application. It uses the same source catalog
as an exact model read with no application or model selected.
Team administration determines whether the saved source still matches through
the custodian daemon's connection description. An unusable broker route can
leave the connection intact and the Machine available as a placement choice.
In 0.3 development, the Test
result's optional, closed `code` preserves the
exact admitted application refusal or the carrier's public failure classification;
`source_unavailable` alone does not establish an absent or expired credential.
A trusted broker update refusal retains the existing `incompatible` readiness reason.

The development Temporary-computer flow resolves its Team credential before a Session exists. It
authorizes the named resource through the planned-Session admission owner before it discovers any
broker, because Pool selection reads the custodian's Machine presence and asks their daemon whether
it can run the source. A caller who is not entitled to the resource reaches neither step and cannot
tell a resource that does not exist from one they may not use: both refuse with the same reason.
The reviewed `RunnerCredentialSelectionBindingV1` pins the exact resource, broker Machine, resource
revision, Provider application binding, and source/catalog revision. For direct placement that is
the configured Machine. For Pool placement, the server intersects current generic Pool availability
with source-specific content-free eligibility, selects once, and emits the same exact binding; the
Runner never lists, joins, manages, or reranks the Pool. It deliberately does not own the chosen
model or initial prompt: those remain inside the creator-reviewed sealed launch manifest. Resolution
creates no Session, sends no paid inference request, exports no credential, and retains no broker or
managed-service lease.

Readiness does not turn that review result into durable authority. Immediately before materializing
the Machine and Session, the activation owner revalidates the signed readiness statement, reviewed
selection, current resource and source, exact broker Machine and endpoint, application protocol,
Agent installation, and current creator consent. Any mismatch returns a typed unavailable or
conflict result before Session creation; it never substitutes a newer model, source, or Machine.
Pool membership changes after exact selection do not become a new Runner ACL. Resource relocation
or Pool deletion changes the resource revision and invalidates the binding; source, Machine,
endpoint, policy, and usage controls remain current through their existing owners.

## Model catalogs, visibility, and stale references

In 0.3 development, signed Model List and native Run admission request the
native inventory projection for selected Agent Connected Account bindings.
It reads the selected Agent catalog and skips alternate Provider discovery.
Full picker requests, including requests that omit the mode, continue to
include compatible alternate Provider rows. The added mode requires matching
development Protocol and daemon readers. On earlier development daemons, the
signed Model List falls back to native preflight if the projection is
unavailable. Saved model selections keep their existing format.

In 0.3 development, the open app model picker can ask the Machine for saved
Provider connections and the selected Agent's managed sources in one
projection. Each section retains its typed result. Rows from an available
section stay selectable if the other section fails. A saved catalog revision
from the Machine satisfies the initial Home arrival only when the revisions
match. The closed launcher reads the exact saved source required by its
selected model. Use matching 0.3 App and daemon builds for the combined
projection.

In 0.3 development, a managed guest can use its controller's Connected Account
catalog when Home's exact enrollment names a controller under the same Account.
This covers dedicated daemon users, guest processes, and opaque Machine presets
with sealed enrollment details. Without a same-Account controller, the guest
uses the local catalog path.

In 0.3 development, `providers.models.list` reads current model metadata without
refreshing a managed source. With `happier actions invoke`, `--machine-id` selects
the Machine's observed catalog for `providers.connections.describe`,
`providers.models.list`, and `providers.models.projection`. The app picker uses
the same Machine projection. A Machine Describe for an exact saved connection
returns `provider_connection_not_found` when the requester's admitted catalog
has neither that connection nor its display tombstone. Enumeration can return
an empty list. A request that includes an authoring preview can also return an
empty saved connection list with the draft preview. Without a Machine in the
request, these Actions read the Account's declaration. Opening a saved
connection's **Models** in the App can also fetch a supported public HTTPS
catalog using the saved Account grant. Home stores the connection and the App
opens the key and fetches the catalog. An endpoint that requires a Machine
uses that Machine's catalog reader. The existing `providers.models.refresh`
Action also accepts an exact connection operand to
refresh its declared sources. That operand
can contact the Provider. Both the connection and Agent model-picker refresh
operands use the shared dangerous-Action approval default for agents. Explicit
approval preferences still apply. A connection without a
supported source refresh returns typed unavailable rather than reporting success
from its cached metadata. On another person's Machine the refresh uses the
requester's own connection, sealed to that installation like every other
operation, and never the Machine owner's catalog or accounts. A connection the
requester hasn't enabled there returns `provider_not_enabled_on_machine`. A
refresh with `scope: 'account'` runs in the person's own Account.

In 0.3 development, a saved managed Gateway can register models from its bound
Connected Account's observed catalog. The Gateway probe carries each observed
upstream's models into managed custody and records which purpose served them.
Opening the saved Gateway uses that current, purpose-tagged list. A connected
purpose launch uses the catalog that admitted its selected model.

Refreshing saved Provider usage (`providers.usage.refresh`) reads current
spend and credits at the connection's requested scope using the shared read
approval defaults. The operation has no Provider configuration or credential effects.

In 0.3 development, the Connected Account detail can read Vercel AI Gateway
credits through the same App usage reader. The Account action opens the exact
personal credential through the established Connected Account runtime and uses
the Provider's declared usage endpoint and parser. Shared Team credentials do
not confer access to the owner's personal balance.

The canonical model catalog merges sources in this order:

1. user-entered manual model metadata;
2. verified static plugin metadata;
3. external catalog metadata;
4. live probe observations;
5. unknown metadata, which remains unknown rather than guessed.

In 0.3 development, an OpenAI-format catalog can declare image input for an
exact model through its input modalities. That evidence stays with the model
when a manual display name or a static entry shares its ID. Pi uses the
resolved model's image-input declaration in its native configuration for a
bound Provider connection. Earlier records without the field still load.
This uses the unpublished 0.3 direct cut, so load the catalog producer and
strict readers from matching development builds.

In 0.3 development, a catalog model may carry an upstream reference with
`vendor` and `vendorModelId` when the source establishes both. The picker can
group exact matches while keeping each route independently selectable, with
usage from that route's connection. Models without a reference keep separate
entries regardless of their display names. Compatible hidden sources with an
exact match count as connected when the source can serve the model. Known
signed-out routes and routes that need a new key appear in the source menu and
are excluded from the count. A connection's usage summary shows the measured
window with the lowest remaining percentage when one is available.

In 0.3 development, the Muse model catalog supplies the `meta` vendor and the
exact Meta model ID for native Muse, the managed CLIProxyAPI Meta family, and
OpenCode's Muse Account route through CLIProxyAPI. Team shares carry the source
profile's reference. Contributor variants keep their own upstream IDs because
the catalog does not establish equivalence to the plain IDs.

The managed CLIProxyAPI fallback catalog carries the upstream vendor and model
ID declared by its pinned registry for the Claude, Codex, Gemini, Kimi, and
Grok families. Antigravity rows keep their separate route identities because
their owner metadata names the gateway. Live model lists carry an upstream
reference only when the producer supplies one.

The native catalogs declare exact upstream IDs for DeepSeek V4 Pro, the
listed MiniMax models in both regions, and the current Z.AI Coding Plan
models GLM-5.4, GLM-5.3 and GLM-5.3-Flash. Each of those three GLM model
entries declares the vendor's 1M-token context window. The Coding Plan Chat
declaration exposes Low, High and Max thinking with Max as the default. These
three GLM models always use thinking. [Z.AI Chat Completion API](https://docs.z.ai/api-reference/llm/chat-completion)

DeepSeek Flash remains a separate route because its moving alias does not
establish equivalence to another catalog's pinned model.

In 0.3 development, probe rows and resolved model descriptors share the same
model fields and validation. A probe row can omit its display name and carry
observed Connected Account purposes. The descriptor presented to an Agent
defaults an omitted name to the model ID and retains the source's aliases and
other model facts. Earlier probe rows remain readable. Hosts and parser
plugins that send the additional optional fields use matching 0.3 builds.

The New Session and existing Session Agent pickers share the Account preference.
Starring a concrete model saves its current Thinking level through
`models.favorite.set`. Changing Thinking changes the Session. Updating the
favorite saves the new level to the Account. Brokered Connected Account and
Team model favorites keep their qualified model references. A Team favorite
identifies the Agent, Team, share and model. The current Team catalog supplies
the selection and its availability. Withdrawal or lost membership leaves the
favorite visible with the unavailable reason. Search and the Agent palette
compare the favorite with the applied source when marking it Current.
Search uses the Team catalog’s loading and availability states. Choosing
the available Team favorite already applied to the running Session confirms
it as Current when no model transition is pending.
A favorite targeting the native source from a running brokered Session shows
the native source and the existing restart label.

On web and desktop, Command or Control plus 1–9 selects a favorite for the
displayed Agent in saved order and closes the picker after applying it.
New Session passes the exact model and supported Thinking override to
`session.draft.agent.set`. An existing Session applies the model through
`session.model.set` and any saved Thinking level through
`session.config_option.set`. Favorites saved without Thinking still select the model.

The merger preserves provenance. A model that disappears from a current probe leaves normal picker results but remains renderable when referenced by a favorite, draft, or historical session. Missing definitions and tombstoned connections produce explicit stale states and actionable errors; they never trigger a native fallback.

In 0.3 development, both regional MiniMax contributions list M3.1 Flash first,
followed by M3 and M2.7. This catalog order does not hide older models or replace
an existing selection. Importing an unpersisted built-in MiniMax profile uses
Flash for the implicit model and newly materialized tier defaults. Explicit
model aliases, completed model selections and saved custom profile bodies retain
their existing values; historical source-recognition expressions stay unchanged.

Model visibility has one owner, keyed by structured model reference:

- native models can be hidden per Agent;
- provider models can be hidden per Agent or for all Agents using that connection;
- an intentional all-hidden state remains an honest empty state with **Show hidden** and **Reset visibility** actions.

Visibility affects discovery in the picker, not the validity of an already-running session.

In 0.3 development, Agent Models keeps an already admitted Account catalog visible
read-only during refresh and transient read failures. Mutations resume only when
that catalog is current and writable. Authorization, encryption-mode/material,
and invalid-content failures withdraw the catalog at its existing read owner;
the screen does not preserve its own copy after that withdrawal.

The Provider, connected-account configuration and connected metadata catalog
owners retain their admitted snapshots during ordinary transport refresh; an
equal result publishes nothing. Explicit invalidation still marks retained data
stale, and admission failures still withdraw private content. Provider Machine
target presentation subscribes to label and eligibility facts at the Machine
owner, while execution resolves the current raw inventory.

Large catalogs must use the app's virtualized option-list path. OpenRouter-scale catalogs must not render hundreds of model rows through a direct `.map()` of pressables.

Catalog and health refresh is demand-driven. Enabling a connection, a semantic connection-detail or model-picker read, or an explicit Test/Refresh schedules work through the canonical Provider probe scheduler. Concurrent identical demands share one operation, and each caller can withdraw independently. The last caller leaving aborts cancellable work; a boundary that cannot abort retains its pending work until settlement. A settled failure does not impose a local retry delay; an endpoint's actual `Retry-After` remains observable and manual Refresh can retry immediately. There are no Provider-specific concurrency ceilings, freshness TTLs, background crawlers, or retry timers. Catalog refresh already publishes health for the endpoints it observes, so the same demand does not request those observations twice.

In 0.3 development, the connection header and Test row consume the same current
Machine health projection. Test re-reads that projection after settlement;
its success is not retained as a separate health verdict. A later observation
can change the result while the last-known model catalog remains visible.
Mounted detail and Machine readers consume updates from the shared check owner
without replacing the Account catalog an open editor read. A failed refresh
marks retained model membership stale; it does not make its count zero. Models
leave active membership only after a successful catalog omits them. Until a
model list is available, the detail uses the Machine's retained count rather
than the Account's static/manual-only count. Selected shared-secret admission
accepts unrelated Account-preference advances while the Account scope and
Provider catalog authority remain unchanged; actual authority changes still
refuse admission before HTTP dispatch.
In 0.3 development, connection readers derive Account rows from the shared
catalog snapshot rather than issuing their own Account describe Actions. The
catalog loader owns observation and pushed invalidation. Local write receipts
advance all readers, including an editor's revision basis; an unrelated remote
refresh does not overwrite an open draft. Machine checks remain keyed by their
exact Home, Account, credential, Machine and connection query. Refreshing one
query does not fan out private describes to neighboring panes.

In 0.3 development, Connected Service pool detail, the index and choosers share
the Account profile's `connectedAccountGroupsV4` projection. Remote edits update
an open detail through the existing profile push; detail does not fetch or retain
a separate pool list. The server projects optional pool policy fields through
the same Home feature decisions for profile pushes, list reads and mutation
replies. A successful edit returns its acknowledged CAS revision for a draft's
next member write without replacing the pushed profile with a private copy.

Authenticated HTTP 401/403 retains `provider_endpoint_unauthorized`; HTTP 5xx
needs attention, while a transport failure is unreachable. Usage-source
credential results remain separate: a successful public catalog read does not
establish that the inference or billing key is accepted.

In 0.3 development, an Agent may declare an ordered native endpoint and credential target for that same catalog observation. The host reads declared environment or native-home sources and executes an eligible user settings helper under the containing request's lifetime. It routes the target through the existing Provider observer, parser, cache and refresh scheduler. Claude uses this path when no selected Connected Service supplies the catalog credential; its account setting and environment kill switch run before credentials, helpers, cache or network are touched. The helper runs as a shell command on the execution machine in the selected workspace directory. A configured helper failure shows the built-in catalog with a failed refresh without substituting another account's credentials; a saved native OAuth login is eligible only for the default endpoint. [Agent catalog ownership](agents-catalog.md) describes the native preflight settings and gateway contract.

A model-picker read waits for the demand it schedules only when a connection is **cold**: it has no catalog observation yet and would therefore contribute no row at all. Answering that read immediately would be a silently empty picker with nothing to follow it, because the projection response is the only completion signal the client has. A connection that already holds an observation—even an empty, stale, or failed one—renders from that observation and keeps its refresh advisory, so an unreachable endpoint never blocks a later read. Waiting and advisory reads use the same single-flight scheduler. Explicit model Load requests one fresh catalog observation after its effect; an older in-flight GET cannot confirm the load.

Launch admission validates against current catalog evidence. Test, Refresh, and semantic catalog reads produce that
evidence.

For OpenAI-compatible catalogs, OpenRouter and Kilo report a model's supported
request parameters. A nonempty, valid list is evidence about tool calling for
that model. A model without the `tools` parameter cannot be used with an Agent
that requires tool round trips. Models with missing or empty metadata retain
unknown support and use the existing confirmation flow.

### Manual reasoning-effort declarations (0.3 development)

In unreleased 0.3 development, a manual model can declare optional
`reasoningEffortLevels`, for example `['low', 'medium', 'high']`. The shared
Protocol reasoning-effort schema owns the closed level vocabulary. Author the
declaration through `providers.models.manual.add` in each model entry, or the
friendly CLI:

```sh
happier providers add-model <connection-id> --models custom-model --reasoning-effort-levels low,medium,high
```

The existing add operation also replaces the manual metadata for an existing
model id; omitting `reasoningEffortLevels` on that update clears its declaration.
The Account Provider Action writer persists it with the manual model; catalog
merging remains owned by `packages/protocol/src/providers/catalog/merge.ts`.
Import and migration conflict review compare declared effort tiers alongside the
model id and name, while ignoring provenance timestamps. Explicit imports preserve
existing tiers when the incoming model omits that declaration and refuse conflicting
declared tiers rather than silently discarding them.
The merger fills absent reasoning facts with `reasoningControls: 'supported'`
and the shared `reasoning_effort` option. Probe-reported reasoning facts and
curated/static reasoning facts take precedence, including explicit unsupported
or unknown controls. A model listed by a probe without reasoning facts can use
the manual declaration. When a Provider augments a static catalog, an exact
probed model can fill missing reasoning controls on its static entry while
preserving other curated metadata. Without a source of evidence, reasoning controls
remain unavailable. Effort controls appear only when the selected Agent can
apply the selected model's declared tiers. Anthropic API compatibility alone
does not enable Claude Code's Ultracode control.

An Anthropic-compatible endpoint can supply the same evidence in each
`/v1/models` row's `capabilities.effort`: `supported: true` plus supported tier
objects such as `low: { supported: true }` and `high: { supported: true }`.
An explicit `supported: false` reports no effort support. A manual declaration
does not override this report or prove endpoint health or Agent compatibility.
Tier declaration is currently authored through the Action or CLI.

Session and Execution Run admission refuse an explicitly requested, non-null
`reasoning_effort` when the selected model declares different allowed values,
explicitly reports unsupported reasoning controls, or the Agent cannot apply
Provider effort. Absent effort facts remain unknown: admission preserves the
requested value for the Agent rather than inferring unsupported capability.
The shared Provider authorization owner returns
non-retryable `provider_model_config_option_unsupported` before runner startup;
retrying the same explicit launch choice preserves that requirement. Clearing or
omitting the option leaves inherited/default configuration to the Agent's
normalization. A model switch does not make retained effort a fresh explicit
choice; for example, Codex omits unsupported inherited effort at startup.

For OpenCode Provider bindings, the adapter writes the admitted model’s
declared effort tiers as native model variants. Sessions and Execution Runs
select the requested variant through the OpenCode runtime.

## Session lifecycle

In unreleased 0.3, CodeBuddy, Devin, Antigravity and Goose from the ACP Registry
use the native mode on Default and restore the mode reported at open when
switching back. Droid's Default prefers Auto (Medium), then Auto (Low), then
its reported opening mode. FX uses `auto` from a fresh native profile because
its saved mode has no provenance. FX applies permissions by process argument
and restarts on a permission change with the next message. Droid and FX use
their asking mode for Default when an accepted tool list requires it.

In unreleased 0.3, Provider authorization retains the selected model's generation
settings in the Session binding metadata. Managed Agent launches use those
admitted values when opening a fresh or retained binding, including through a
remote gateway. A model switch carries the newly admitted model's own settings.
For OpenCode, this preserves explicit temperature and output limits on managed
Ollama Sessions. Earlier bindings without saved generation settings use the
native defaults when retained.

In unreleased 0.3, the CodeBuddy Agent requires a bearer credential for
Provider-bound ACP Sessions and execution runs. Its Provider capability
declaration marks keyless offers unavailable. The adapter supplies the selected
endpoint and credential in the child environment. CodeBuddy's bearer-token
setting sends a single `Authorization` header through the Team credential broker.
The ACP launch selects the admitted model and uses a settings overlay with an
empty `env` so saved CodeBuddy settings cannot replace the Provider environment.

In 0.3 development, the public managed Provider startup coordinator retains its
original failure code and any startup cause when launch rollback also fails.
Managed Connected Account materialization likewise retains its original typed
failure if rollback fails. The daemon file log records rollback failures
separately using sanitized diagnostic fields.

The Auggie External Sessions contribution reads the native 1.2.3 `sessions-v2`
journals and the earlier local JSON store. Auggie and Pi use the SDK's v3 journal
tree fold and transcript projection. Auggie owns its file layout, native session
identity, and title mapping. A journal rename updates the candidate title
without adding a transcript message.

In 0.3 development, the Kiro CLI 3.10 local source lists the Machine's Sessions
and replays settled history through ACP. The host checks the native source
scope, loads the selected Session on the same connection, and owns transcript
paging and append verification. The Kiro launch selects an empty agent config
directory to avoid upgrading the person's saved profiles during a history read.
The earlier chat store retains its own source identity and content search.

In 0.3 development, a model-scoped failure (`quotaScope: model`) stays a model
problem, including model availability, plan restrictions and model usage limits.
Connected Services recovery does not mark an account as needing attention,
switch accounts or schedule account retries for it. The Session retains the
typed model failure so the person can choose another model. Account-scoped
authentication, credit and usage-limit failures retain account recovery.

In 0.3 development, Codex app-server turns bound to a Provider connection map
structured upstream HTTP 401 evidence to `provider_endpoint_unauthorized`.
The native turn diagnostic carries the existing `ProviderErrorV1` with the
connection id and `replace_secret` recovery; the Session issue preserves the code
for the existing Saved Secret presenter. Native Codex sign-in failures retain
their separate recovery. HTTP 403 alone, a missing HTTP status, or error prose
does not establish an invalid Provider credential.

Claude applies an admitted Provider endpoint and credential through its existing
private settings file for the native launch. The launch-scoped settings take
precedence over user and project settings for Provider-owned environment keys.
Keys cleared by the binding remain cleared in the native process. The existing
launch cleanup owns the private file's lifetime.

For managed gateway launches, Happier can supply the key after writing the
private settings file. Claude reads the gateway address and credential from the
started process's environment through `CLAUDE_CODE_PROVIDER_MANAGED_BY_HOST`.
This switch also filters proxy and TLS environment variables from Claude's
settings files. Happier carries the affected network values into the launch
environment from the enabled user settings source and the local managed files.
For the same variable name, the local managed files take precedence over user
settings, which take precedence over the inherited environment. Direct Provider
connections use the private settings file for their endpoint and credential.

For a gateway, Happier adds `127.0.0.1` to `NO_PROXY` and `no_proxy`, alongside
any existing exclusions, so a configured proxy doesn't get its requests.

For Claude SDK turns using a Provider binding, the first foreground native
`api_retry` event carrying HTTP 401 settles the turn with
`claude_authentication_failed`. The shared failure cause carries the HTTP
status and authentication classification to Session readers. The turn uses
the existing failure and retry flow after a person corrects the credential.

Structured Codex endpoint connection/stream failures without an HTTP response
map to `provider_endpoint_unreachable` for the admitted Provider connection,
with the existing retryable `retry` recovery. A retry-exhaustion marker alone
does not establish reachability. This attribution does not change Codex's native
request/stream retry policy; Session input settlement owns whether a retry
control can safely resubmit the retained input.

In 0.3 development, a failed model switch reports the Agent's actual running
model and a visible failure; it never silently switches back. If runtime
application succeeds but Home refuses its active facts, the existing
reconciliation result retains the known applied selection and prompt admission
stays fenced until the facts recover; a withdrawn publisher may require the
existing explicit runner restart. A Home that does not answer stops nothing:
the Agent keeps running and restarting, and its next restart or model report
saves the model that runs by then. When the publisher check itself gets no
answer, a message waits and is sent again by itself. A running model that is
unknown, or that changed on its own, still refuses a restart, with a sentence
that says so. A next-prompt configuration is not proof
that the running model changed. Runtime-origin drift likewise reports the
observed model without automatically restoring a previous selection.

Home validates the current publisher before dispatching a model transition.
Once the operation returns, Home relays its exact result; a later publisher
change does not turn a known applied switch into an unavailable outcome.
On another person's Machine, the requester of a Plain Session or their
authenticated Agent can sign a model change using the Session's retained
custody. The request carries no new Account credentials or Settings.

At launch, Happier persists the structured model selection plus exact non-secret resolution metadata: connection revision, chosen protocol, `compatibilityFingerprint`, `bindingSecurityFingerprint`, and the materialization kind. It does not persist a transient compatibility status, a derived materialization fingerprint, or credentials in session metadata.

In 0.3 development, a continued Session is admitted like a new one, on the
connection as it is now. Only the Account that owns a connection can change its
address, headers or key, so that change is its answer: no comparison with the
binding of the last launch and no second question follow. The grant for the
current address, Agent compatibility and the model are still checked, and the key
goes only to the current address. The persisted next-launch intent supplies the
model. A Session that had a Provider and has no readable selection is refused
instead of starting on native authentication. Stored fingerprint formats are
unchanged.

In the development Session-creation Action path, a daemon Provider rejection retains its validated `ProviderErrorV1` in the `spawn_failed` result, including the Provider's retryability. The ordinary New Session composer uses that result for its existing inline recovery controls. Recovery stays bound to the original launch context; changing the Home, Machine, or Provider selection must not retry the previous request against the new target.

Development Resume alerts use the same Provider-error presentation as Session
creation and retain the specific Provider code in Technical details. Arbitrary
private validation diagnostics remain outside the alert message.

In 0.3 development, a requester Session's protected local custody retains its
Account identity across Stop and physical runner exit. Cold Resume rebuilds the
requester runtime through that custody and uses the same Account-qualified
Connected Account homes as birth. Runner cleanup releases the live runtime, not
the retained Session's private birth. Unavailable requester custody does not
authorize another Account's runtime. Historical custody already deleted by an
older daemon cannot be reconstructed from native transcript files.
For ordinary owner Sessions without private requester birth, a new Resume or
runner native-launch admission captures the currently stored sign-in through
the ordinary Session custody owner. Same-Account bearer renewal does not change
the Session's Account; Home still qualifies the exact Machine and Session, and
a different Account or unavailable retained birth refuses admission.
Resume and Session creation share the existing Connected Service diagnostic
presenter, including `provider_session_state_unavailable_for_resume`; local
paths and native Session ids remain outside the alert.

In 0.3 development, a Connected Account pool keeps its existing
`no_eligible_member` control refusal and per-member pool-selection exclusions.
When every enabled member is excluded for exhausted quota, the same spawn result
presents the existing `usage_limit` launch code and failure cause; finite execution
runs retain that cause too. Mixed authentication and quota refusals retain the
generic code and their member-specific reasons. The start-error presenter groups
those reasons using the usage pool's reason-copy owner. “Sign in again” opens the existing Connect sheet
for a member excluded for invalid authentication; “Use another account” opens
its saved-account selection and updates the composer's existing binding. Neither
action automatically retries Start. A Session committed before this refusal
follows the existing [pre-runner archival and retry contract](./cli-architecture.md#session-spawning).

In 0.3 development, unexpected launch preparation, Agent activation and model
projection failures use the existing `agent_error` result. They do not establish
that the Agent lacks Provider runtime support. The daemon's local file records
`[PROVIDER] Unexpected failure` with the operation, exception class and source
coordinates, or `[PROVIDER] Agent activation refused` with plugin identities and
diagnostic codes. These records omit exception messages, causes, absolute paths
and request/credential content; validated Provider refusals retain their own code.
The shared `[RPC] Request completed` record also retains a structured error
result's bounded code; an unclassified error result is never logged as success.
For model-probe `capabilities.invoke` results, its `modelProbe` projection also
records the closed `source`, `refreshError`, `availableModelsCount` and, when
present, `spawnFailure.code` (the canonical spawn-failure reason). An outer
`ok` result can therefore be distinguished from a nested unavailable probe.
No model rows, names, OS error text or credentials enter this record.

Agent plugins own model-switch policy. A same-session switch may be permitted only when the adapter can apply the new provider/model safely. Otherwise the UI offers restart/fork semantics. Resume and fork re-resolve the exact stored connection and refuse actionably when it was deleted, disabled, changed incompatibly, or lost its required grant/secret.

Deleting a connection creates a tombstone. Existing running child processes are not retroactively rewritten, but new spawn, resume, fork, probe, or model-switch operations must not resolve the deleted connection. Secret access is revoked for future operations.

## Feature gates

Provider surfaces use the canonical feature system:

- `providers` gates first-class provider settings, registry, and resolution;
- `providers.localDiscovery` depends on `providers` and `localServices.inventory`;
- `providers.localModelManagement` depends on `providers`. Load is available on a Machine when a local Provider contribution's external connection resolves the declared management endpoint and any declared credential has one matching management transport. The catalog and Load admission use this same destination. Managed deployments start and supervise their runtime through the managed Provider lifecycle.
- `localServices.managed` gates the daemon Local Services UI product (inventory launch actions, previews, and related controls), not Provider managed-runtime start or supervision.

Dependencies are declared in `packages/protocol/src/features/catalog.ts` and applied centrally. Missing or malformed server bits fail closed before settings, secrets, network, or processes are touched. See [Feature gating](./feature-gating.md).

## Migration and retained compatibility

The migration from overloaded launch profiles is versioned and atomic through account-settings compare-and-swap updates.

In development 0.3, remembered profile evidence comes from the Account authoring-memory row, not the Settings document. After a successful Settings migration, its removal disposition conditionally clears that row only if the remembered profile still matches the captured choice. A repeat run repairs an interrupted clear without overwriting a newer choice. The three shipped 0.2 authoring-memory keys are imported destination-first and retired with exact Settings CAS; unrelated Settings roots are preserved.

- legacy DeepSeek, Z.AI, and OpenAI routing profiles migrate to provider connections;
- Anthropic, Codex, and Gemini machine-login placeholders collapse to **Default Environment**;
- Azure OpenAI remains a legacy V1 launch profile until its richer endpoint/auth model has a dedicated typed provider contract;
- Gemini API-key and Vertex profiles remain Agent-auth configurations, not generic model-provider connections;
- ambiguous user-created routing profiles remain visible and enter a guided migration flow rather than being guessed or deleted.

In development 0.3, retained 0.2 Profiles preserve `defaultBackendTargetKey` at the legacy boundary. Current logical Profiles use `preferredAgentTargetKey`; the shared Profile preference owner also derives an Agent from a native model-only preference. Explicit Session target choices remain authoritative. Exact qualified or configured-definition compatibility overrides win; custom and native Profiles otherwise remain permissive, while historical built-ins remain restrictive. Released configured-container compatibility is read only on its retained legacy shape.

Provider conversion counts an Agent default as a real preference, so a default-only Profile survives conversion. A matching Provider model and Agent preference are retained together. A conflicting initial mapping returns the existing `migration_conflict` refusal before any write, preserving both inputs for a coherent guided mapping. The RPC exposes this as `provider_profile_migration_conflict` with the existing retryable error presentation. Machine-login prerequisites and legacy configured-container wildcard compatibility retain their V1 definition because V2 cannot represent those contracts.

After conversion, a person's current retained Profile preference takes precedence over a historical migration default. A model tied to another Agent remains in migration history and becomes applicable again when that Agent is selected; it cannot retarget the current Profile. The current native model choice likewise precedes migration history. These are current-source semantics, not a mixed-version or rollback promise.

Migration descriptors are plugin-owned provider facts. New writes use provider connections; compatibility readers are boundary-owned and narrowly preserve the deployed legacy shapes.

In development 0.3, resume and respawn restore an omitted Launch Profile identity from the Session owner metadata. An explicit empty identity selects Default Environment. The daemon then uses its existing Account-scoped Profile defaults and saved-secret materialization owners; retained legacy Profile environments are restored through that same defaults owner. Missing, disabled, or migrated Profiles refuse the launch. Saved-secret materialization retains its canonical policy: required bindings and exact one-shot references fail closed when unavailable; optional defaults may be omitted. Persisted Provider resume selection remains authoritative over current Profile model defaults. This requires the updated CLI daemon and adds no new wire or persisted format.

Connected Account resume admission verifies Session files when materialization
relocates the Agent's native home. Credential-only launches, including brokered
Team delivery, retain native Session storage; the Agent runtime owns resume
against that storage. The materializer reports no relocated target for these
launches, even when the Agent declares a native home. A temporary credential
directory is not a relocated Session store. Missing catalog facts continue to
fail the existing reachability check.

In 0.3 development, an isolated member's Session handoff imports native
transcripts into the same Session home that the destination Agent launch uses.
The home uses the retained Session materialization identity when present and
the Session ID otherwise. The Agent's state-sharing declaration supplies the
native-home environment key for both import and launch, including launches
without Connected Account credential files.

For FX and Kimi Provider bindings on an isolated member launch, the launch
materializer publishes the binding's selected config in the Session's native
home, without including the Machine custodian's native config.
`FX_HOME` selects the `.fx` profile within that home, and `KIMI_CODE_HOME`
selects Kimi's home directly. The native process writes history beside its
config. Stop can retire the selected config files while keeping the Session's
history for resume. Separate isolated Sessions start with separate vendor
histories. Kimi's ACP observer reads the index and follows the selected journal
through the admitted member filesystem in that same home. Missing or degraded
Kimi resume state retains the Provider's typed continuity refusal.

In 0.3 development, daemon startup reconciles pool-owned Agent homes against
confirmed Connected Account pool deletion. A live Session or Execution Run
defers removal until it releases the home. Cleanup then deletes the home in
place. Legacy quarantine entries remain discoverable for credential revocation.

In development 0.3, Claude reports `codex_continuation_unreachable` in the
existing `connected_service_resume_unreachable` detail's `reason` when a
completed lookup of the selected native home finds no matching conversation.
A filesystem lookup failure reports `resume_reachability_check_failed` in that
field. The daemon and Claude plugin load together for this change.

In development 0.3, that continuity hook can also inspect a native Session through
`nativeInspection.withDeclaredJsonRpcClient`, using the already-prepared launch
environment and existing probe lifetime. Returning `{ ok: true, proof: 'native_session' }`
proves resume reachability only. It supplies no file path or import authority;
the file-copy path omits native inspection and requires a host-verified declared
path for the legacy `{ ok: true }` result. Muse uses this protocol path to read
the exact native UUID without acquiring or resuming a conversation. An MSP
not-found response marks the native Session unavailable. A failed inspection
or a response for a different UUID reports `resume_reachability_check_failed`
with the existing retry action.

In development 0.3, a refusal from that hook may also carry
`proof: 'conversation_gone'`. An Agent sets it only after a completed lookup of
the store it reads finds no such conversation (Muse: the MSP not-found
response). A failed, unavailable or unimplemented check omits it. An execution
Run's materialization reports `provider_session_state_unavailable_for_resume`,
which offers continuing with history, only for a refusal that carries the
proof; any other refusal is an ordinary blocked materialization. The spawn
path's `connected_service_resume_unreachable` detail still carries the reason
alone.

## Adding a provider plugin

1. Create `packages/plugins/<providerId>/src/provider/contribution.ts` and a schema-validation test.
2. Declare stable identity, endpoint templates, wire protocols, capability facts, credential transports, and catalog sources. A wire protocol is the rendezvous key between this Provider's endpoint and an Agent's `acceptsProtocols`; both sides are contributed, so declaring a protocol Happier does not bundle is ordinary — the host matches the two declarations and never interprets the value.
3. Keep an ordinary Provider descriptor-only. For a local descriptor-only Provider, add only bounded declarative detection facts and a provider-specific availability probe. A command-output catalog fallback names its own output format the same way an HTTP catalog probe does, and the declaring plugin implements it with the same registered parser.
4. When the Provider owns a supervised local runtime, declare its single cold `managedRuntime` facet and register exactly one matching runtime with `api.providers.register(localId, runtime)`.
   In 0.3 development source, a runtime that always supplies its declared client credential may set `managedRuntime.credentialRequired: true`, derived from the same canonical client-access declaration used by its runtime. The shared source-fact owner then marks the existing credential slot and transports as required for `managedLocal` compatibility. External connections retain the contribution's ordinary credential requirement. Omit the managed field when the runtime has no such guarantee; `false` is not a declaration value.
   In 0.3 development source, a Provider Connected Account purpose may declare `endpointTemplateIds` for its supported broker routes. Each endpoint must belong to that Provider and be unique within its purpose; different upstream services may support the same endpoint. The broker validates the signed implementation, exact endpoint/protocol and source service against the current Provider registry, requiring exactly one matching purpose before selecting the declared account. Missing or ambiguous declarations make the route unavailable. CLIProxyAPI projects its proven downstream translations from the same upstream-family contract used by ordinary managed serving; an endpoint alone never selects a vendor or authorizes an unbound account.
   In 0.3 development source, `managedRuntime.unavailableConnectedAccounts` declares passive family identities, titles and localized reasons for the gateway's family presentation. The family projection reads these alongside executable `connectedAccounts`; gateway selection, request-auth uses and endpoint admission consume only executable purposes. Derive both projections from the plugin's one family declaration so displaying an unavailable family cannot activate its adapter.
5. When the Provider's catalog endpoint answers in a wire format Happier does not bundle, name that format in the catalog probe's `parser` and register its implementation with `api.providers.registerCatalogParser(localId, format, parse)`. Happier bundles `openai-models`, `anthropic-models`, `ollama-tags`, and `lmstudio-native-models`; every other declared format is implemented by the declaring plugin, and a format with no reachable implementation fails the probe with `provider_contribution_unavailable` rather than being read by another Provider's parser. Set the probe's `reportsModelLoadState` when the format carries per-model load state, which is what makes model loading available — not whether the host bundles the format.
6. Register every arm the contribution declares. Activation validates the complete declared-vs-registered composite: a Provider that declares a managed runtime and a contributed catalog format must register both, and registering a managed runtime or catalog format the contribution does not declare is refused. A partial registration fails activation instead of silently publishing the half that registered.
7. Add explicit compatibility overrides only for verified pair-specific quirks.
8. Add a legacy-profile migration descriptor only when a deterministic built-in legacy profile exists.
9. Export the contribution through the plugin's generated contribution descriptor path; never register it by filesystem scanning or host-core branching.
10. Test schema invariants, registration correspondence where applicable, endpoint safety, compatibility, catalog merging, connection identity, secret/grant refusal ordering, and any real external integration behind an opt-in lane.

Third-party plugins use the same `contributes.providers` family. Built-ins receive no privileged host path, and the bundled vocabularies below name what the host already implements rather than what a plugin may contribute (the two exceptions that are still closed are listed after them):

- **wire protocols** — `anthropic`, `openai-chat`, `openai-responses`, and `ollama-native` are the protocols Happier bundles an implementation for. Any other protocol id is contributable by a Provider plugin and an Agent plugin together;
- **catalog formats** — `openai-models`, `anthropic-models`, `ollama-tags`, and `lmstudio-native-models` are the HTTP catalog formats Happier bundles, and `ollama-list-table` is the bundled command-output format. Any other format is declared and implemented by the contributing plugin;
- **credential transports** — a plugin declares an HTTP header or query parameter of any validated name in `raw`, `bearer`, or `{secret}`-template form. The five `credentialStyle` presets and three protocol presets in the in-app *custom provider* form are a person-facing authoring vocabulary for endpoints with no plugin behind them, not a plugin ceiling.

Two optional declarations still carry a bundled-only vocabulary. Both are narrow, both are recorded here so an author is never surprised by them, and both name the condition that reopens them:

- **local-readiness shortcut** — `discovery.presenceCheck.parser` accepts `exit-zero-running` or `lms-status-json`. `exit-zero-running` is the general mechanism and is available identically to every Provider plugin, while `lms-status-json` exists for one CLI whose exit code is not a readiness signal. It only refines a discovery status label (`app_running_server_off` versus `installed_not_running`); readiness itself is decided by the required, open-format `availabilityProbe`. Replace the pair with a declarative success criterion if a plugin needs a readiness signal that neither an exit code nor an availability probe can express.
- **model loading** — `modelLoad.request` accepts only `json-model-id-v1` and `modelLoad.confirmation` only `refresh-catalog-load-state`, so a local Provider whose load API takes a different request shape cannot declare model loading today. Everything around it is already open: the endpoint protocol, the catalog format, and the `reportsModelLoadState` fact that makes loading *available* are all contributable. Open the request vocabulary the same way catalog formats were opened — a plugin-registered load requester keyed by the declaring plugin's own id — when a Provider needs a load call the bundled shape cannot express.

`packages/plugins/*/src/provider/verification/*.json` is a first-party review record asserted at build time, not a runtime capability: an external Provider declares the same `compatibilityOverrides` evidence inline and is not subject to that assertion.

External third-party Provider authoring is experimental until a packed plugin completes the generic install, trust, projection, runtime-use, reload/update, collision, and uninstall graduation suite. This does not make bundled Providers or in-app custom Provider connections experimental.

## Validation map

In 0.3 development, the CLIProxyAPI static catalog generator preserves the
pinned SDK's declared `context_length` as `contextWindowTokens`. Managed catalog
enrichment supplies it when a live model row omits the window, making the same
descriptor available to every Agent. Codex provider materialization writes that
descriptor's window as `model_context_window` for app-server configuration and
native CLI overrides; undeclared windows leave the native default unchanged.
Happier does not set a separate auto-compaction threshold. Codex 0.162.1 clamps
this override to its native model's `max_context_window`, including the 272,000
fallback maximum for unknown models. Supplying the override alone therefore
does not establish an effective larger native window or reduced compaction.
See the [pinned native override implementation](https://github.com/openai/codex/blob/rust-v0.162.1/codex-rs/models-manager/src/model_info.rs).

For an active Team Provider model, the Session Context Window uses the
admitted descriptor's window when the native runtime confirms the model
and usage telemetry has yet to report an effective window. An effective
window reported by the runtime takes precedence.

In 0.3 development, accounting distinguishes a witnessed native model source
from a Provider connection with `providerSource`. Request-bound attribution is
captured from the accepted host runtime binding or the Agent's actual native
request-auth boundary, validated by the host, and retained through Usage ingest and
contribution projection. A later account switch or current Session metadata
cannot relabel an earlier response. Without proof the contribution remains
unknown; a null Provider connection alone never proves native routing. Coach
and Plans consume these response-bound contributions, not current selections.

Codex supplies its immutable identity at native `turn/start` and qualifies exact
`rawResponse/completed` usage only against that native attempt. The pinned
`rust-v0.160.0` and `rust-v0.162.1` app-server contracts emit this internal native
notification with the same response id persisted for collector deduplication.
Its numeric usage becomes a `codex-app-server-response-usage` request delta with
partial history; cumulative
`thread/tokenUsage/updated` counters and context remain readable but never
certify a native request/account, including last-only compatibility inputs.
Natives without the exact completion event retain unknown native-account
attribution. Older scalar servers receive only the unchanged cumulative stream;
its legacy projection excludes the supplemental exact stream because scalar
replacement cannot reconcile it. An in-turn auth application,
refresh or contradictory native account read withdraws that attempt's proof,
including an A → B → A transition. Combined counters remain unknown. An explicit
unknown native witness also prevents substitution of launch proof for a
contradicted response or a last-only snapshot.

The prospective Codex native attribution also carries optional `accountScope`
(`personal` or `workspace`) from the supported native Account plan contract at
that dispatch. Missing or unrecognized plans stay unknown; a later plan read
cannot classify historical Usage. Refresh must not attach the failed Account's
plan hint to replacement tokens. This extends the same request attribution,
not a separate subscription collector or provider-independent attestation.

The connected-service materialization result now has optional, credential-free
`usageAccountScope` in 0.3 development. The service classifies the actual admitted
credential revision; the shared host snapshots the unambiguous actually used
Account at dispatch. If selection remains ambiguous and a workspace-plan
Account is a candidate, the host conservatively records workspace scope so the
request stays excluded from public profiles. Claude subscription
`pro`/`max` classify personal, `team`/`enterprise` workspace, and missing or
unrecognized values unknown. Setup tokens and API keys provide no plan proof.
The protected daemon bootstrap and foreground claim carry this classification;
current Session metadata is never an evidence source. Host-turn-attributed
`turn_delta` usage consumes the snapshot; a native response witness takes
precedence, but a missing native plan scope does not erase captured workspace
scope. Public eligibility excludes known Happier Team credentials and
proved workspace-plan usage. Unknown plans and ownership, API-key usage,
imported native history, unturned observations and cumulative residuals count
through the same reconciliation as private Usage; supplemental deltas and
whole-call totals cannot double count them. The Session model is Account-owned;
Team/Group grants and authored Team context are not Team ownership.

Runtime accounting carries the existing host runtime incarnation and event
sequence as optional ordering evidence. Equal-clock response deltas and counter
snapshots from that same incarnation reconcile in native event order even when
HTTP writes arrive backwards. Other runtime streams and rows without a witness
keep their existing chronological slots. A duplicate may restore its earlier
witnessed position and actual source instant, but cannot change stored counters
or upgrade its native-account proof.

Session admission also carries the exact admitted Connected Account references
beside its materialized launch environment. Foreground admission uses the daemon
claim; daemon-started Sessions use the protected runner bootstrap, written after
successful exact-purpose Account materialization. For that protected daemon
transport, the CLI scoped-environment consumer preserves the materializer's
selection controls alongside the native home; the explicit-key marker alone
does not authorize them. Profile/provider overlays and launches without the
validated bootstrap still cannot supply those controls. Their startup readers forward
the references to the same private late native-open input; the Codex plugin
consumes them as the attribution service identity. A declared target, an
unresolved group or a native home alone does not produce a daemon launch reference.
A credential environment alone does not replace the missing reference or establish personal
scope. Codex attribution still requires the materialized native auth identity
and the exact request's native account-scope read, just as hot-auth application
does. Missing bindings remain unknown rather than being inferred from a current
subscription or used to relabel history.

Provider tests are distributed by owner:

- protocol schemas, settings, migrations, selection, compatibility, and catalog merge: `packages/protocol/src/providers/**/*.test.ts`;
- daemon resolution, probing, discovery, materialization, catalog projection, and lifecycle: `apps/cli/src/providers/**/*.test.ts`;
- provider UI/settings/picker behavior: `apps/ui/sources/providers/**/*.test.ts(x)` and provider-focused UI E2E;
- built-in facts: `packages/plugins/<providerId>/src/provider/contribution.test.ts`;
- real end-to-end flows: `packages/tests/suites/core-e2e/**` and `packages/tests/suites/ui-e2e/**`, gated with the canonical provider feature ids.

Tests mock only system boundaries. Security-sensitive refusal tests must prove that failing enablement, grant, compatibility, or endpoint checks happen before secret lookup and network/process activity. See [Testing](./testing.md).
