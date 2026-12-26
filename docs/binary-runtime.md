# Binary-Safe Runtime and Bundled Workspaces

Happier ships binary installers. First-party runtime paths must work on machines that do not have system `node`, `npm`, `npx`, `pnpm`, `yarn`, or `bunx`.

## Native language-server acquisition (0.3 development source)

The bundled `lang-typescript` plugin declares native TypeScript 7.1.0-beta as a
managed-first internal prerequisite through the existing `managedDependencies`
family. Each Linux, macOS and Windows x64/arm64 npm platform archive has a pinned
SHA-256 digest. The pinned-archive installer verifies that digest and retains the
complete archive root. The selected executable is `package/lib/tsc`, or
`package/lib/tsc.exe` on Windows; its adjacent `lib.*.d.ts` files remain available
to the native server. It is not a package-manager launcher or project binary.

`contributes.languageServers` references that dependency and declares
`['--lsp', '--stdio']`. Automatic type acquisition is disabled through its
initialization options; external-code execution and telemetry are not enabled.
The Machine host starts the process for an explicit language query or when the
person enters Edit, using the existing managed executable resolver, protocol
client and supervisor. View and Changes keep on-demand startup. Entering Edit
shows the server's starting state while initialization completes; it does not
authorize project code.
Declaration and acquisition ownership apply equally to external plugins; a
`systemTools` reference uses the existing declared system-tool owner instead.

The development `lang-web` plugin declares JSON, CSS/SCSS/Less and HTML servers
from `vscode-langservers-extracted@4.10.0` through the generic
`managedJavaScriptPackage` dependency source. An explicit dependency install
uses the existing managed package coordinator, pinned package version and
`--ignore-scripts`. Launch reads that installed package's exact npm `bin` entry
and runs it with the existing managed JavaScript runtime's absolute executable.
It does not execute the npm shell shim, search PATH, install a missing runtime,
or fetch a package when a file opens. Missing prerequisites use the ordinary
Install flow. External plugins use this same source and resolver.

Clawpatch uses the same managed JavaScript package source with the npm
`latest` dist-tag. The existing install and upgrade operation resolves the
tag and records the exact package version in the promoted workspace. Machine
Tools reads that version from installed npm metadata. An explicit update check
reads the vendor's current stable version. Launch uses the installed package.

The development `lang-markdown` plugin declares native Marksman 2026-02-08
through the checksum-pinned executable-asset path. Its release supplies Linux
x64/arm64, universal macOS, and Windows x64 assets; Windows arm64 is unavailable.
The plugin retains the MIT license notice. It requires no Node or .NET runtime.
Cross-file Markdown features use an existing Git root or `.marksman.toml`;
opening a document does not create a project marker.

Project diagnostics run only on an explicit request. When workspace diagnostic
pull is unavailable, a language-server declaration may supply `projectCheck`
with its own declared executable, arguments, root-relative `projectFile` and
output codec. The bundled native TypeScript checker uses `--noEmit --pretty
false --incremental false -p tsconfig.json`. It shares managed execution,
cancellation, plugin retirement and Processes custody with the LSP host.
Diagnostics stream independently of the supervisor's retained output preview;
no result-count or output-size cap is imposed by the checker.

## Configured binary dependencies (0.3 development source)

A managed dependency with a `githubReleaseBinary` source can declare a
`configured_binary` launch: its executable override, configuration arguments,
and ordered legacy executable paths belong to that selected contribution.
The generic release adapter uses the selected descriptor for status, launch,
installation and updates; it does not select a built-in Agent implicitly.
Machine tools and update views use that declaration's capability and display metadata.
Release asset targeting remains optional; status and installation share the
same release selector. Explicit overrides retain priority, followed by the
requested system or managed preference. Existing install consent and dependency-keyed install state remain
with the runtime installable owner.

Codex ACP declares its historical npm shims through this same launch contract.
Windows tries `.cmd`, `.exe`, then the extensionless shim; POSIX tries the
extensionless shim. Each historical shim requires the existing managed
JavaScript runtime, while the current native release binary does not.

## Runtime contract

The Windows installer runs a copied CLI executable while promoting its original
payload. For the Node single-executable CLI it supplies the original payload as
`HAPPIER_CLI_PACKAGE_ROOT`, so the copied runtime can load `package-dist/index.mjs`
and its adjacent support files. The runtime consumes this launch variable before
entering the CLI; child processes resolve their own installed payload. The
installer keeps the existing command arguments for older Bun-compiled CLIs.

In 0.3 development source, native Agent CLI detection, install checks and launch
share `resolveAgentCliCommandForRuntime` in `cli-common`. For an Agent that
declares executable aliases, each candidate must resolve to the declared primary
filename. This keeps standalone Cursor's `cursor-agent` and `agent` names bound
to the Cursor executable when Grok Build also publishes those names. Detection
checks the filesystem without starting a process. Explicit binary overrides
remain deliberate user selections. [Cursor installer](https://cursor.com/install)

The shared installer can run the vendor updater or reuse the vendor install
recipe on explicit update after consent and install ownership checks. Grok Build
uses the public unified stable recipe for both acquisition and update because
the legacy updater's channel switch can require sign-in. Cursor uses its own
standalone channel. Both report the detected executable version through the
existing Agent CLI snapshot. Update verification reads the deployed version
against the declared vendor release source when the executable version is
unchanged. [Vendor channel migration](https://docs.grok.com/build/whats-new#how-to-update)

In current development source, `scripts/pipeline/release/bun-standalone.entitlements.plist`
owns the macOS hardened-runtime permissions for shipped standalone executables: the
Node single-executable CLI (0.3) and the Bun-compiled server and helper binaries. Its
only entitlement, `com.apple.security.cs.allow-jit`, serves both JavaScript engines.
Standalone signing consumes it directly. Desktop sidecar preparation derives
`apps/ui/src-tauri/Entitlements.plist` from this policy plus the desktop's
camera and microphone permissions; the committed projection also serves bundle-only
finalization. Tauri applies that file when signing the app and external binaries,
including `hsetup`.
The desktop's shared `apps/ui/src-tauri/Info.plist` also declares camera,
microphone, and speech-recognition usage descriptions for macOS privacy prompts.
Signature validity and notarization alone do not prove startup: release validation
must inspect the bundled helper's JIT entitlement and execute `hsetup --help` on
the native target without disabling JIT.

The daemon owns Plugin UI compilation and invokes the SDK's bundled esbuild
implementation from the published workspace dependency closure. Shipped hosts
do not spawn Vite, Re.Pack, Metro, Node, or a package manager to load a plugin.
They evaluate the verified CommonJS bytes in the app realm through the fixed
host-module map.

Do not introduce direct product-runtime calls to:

- `spawn('node', ...)`
- `npm`, `npx`, `pnpm`, `yarn`, `bunx`
- shell installers from UI/daemon/runtime code
- PATH-only agent/runtime detection as the sole source of truth

These calls require the canonical runtime/tooling owner. Happier-owned prerequisites
use managed runtimes; explicitly configured external commands retain the user's
chosen executable and its prerequisites.

In current development source, Windows command discovery and invocation share
`packages/cli-common/windowsCommandInvocation.mjs`. Release tools and CLI smoke checks
use the same resolver. Command lookup skips directories and continues to the
next executable candidate. A recognized npm wrapper that
only forwards arguments to an existing native `.exe` resolves to that executable,
avoiding `cmd.exe`'s smaller command-line limit (including Claude Code's native npm
installation). Other command scripts retain shell execution and its existing
quoting, including npm JavaScript wrappers and wrappers whose target is missing
or still a text placeholder. Recognition does not choose a different installation
or modify the subprocess environment.

In current development source, the PTY provider uses the existing Python relay on
POSIX Bun; shipped 0.3 CLI processes run on Node and select native `node-pty`. Both native packages use `tty.ReadStream` for a nonblocking PTY master;
Bun 1.4.2 can return a successful spawn without working input/output
([upstream issue](https://github.com/oven-sh/bun/issues/25822)). Module-load success
therefore cannot establish backend usability. Re-enable native POSIX selection
only after the bundled runtime passes interactive input/output and cleanup checks.
The relay requires Python 3. It sets the child's `TERM` from the requested PTY
name when provided, applies the initial window size, and reports
`terminal_resize_unavailable` for subsequent resizes. Node-hosted and Windows
backend selection are unchanged. Holder-backed interactive shells receive the
same terminal type through the holder's command environment.

In 0.3 development, remote SSH machine setup installs the selected CLI through
the canonical first-party payload installer after host trust and before relay
installation, service inventory, or Home enrollment. SSH command execution and
both payload strategies share the path-quoting owner in
`packages/cli-common/src/ssh/shellQuote.ts`: only the leading `$HOME` expands;
the remaining path and caller-supplied command arguments stay literal.

Managed-machine bootstrap in 0.3 development uses that same payload installer
and `remote.ssh.bootstrapMachine.v1` task recipe for SSH and native transports.
Native transport supplies admitted guest exec and binary file delivery only;
the host retains the resource identity, task lifetime, prompts and normal v3
Home enrollment. Native enrollment requires only buffered exec: normal finite
`auth request` retains claim secrets in protected guest pending state, the task
obtains approval, then `auth wait` registers the same guest. Live output observers
are optional and apply only to the selected guest process, not prerequisite
inspection processes. Provider-reported SSH key
evidence must match a fresh scan but cannot approve replacing saved host trust.

Image preparation can bake the CLI into a root-owned `/opt/happier`. At
dedicated enrollment, the account bootstrap confirms the locked non-root
`happier` account and transfers the root-owned install tree to it without
following symlinks. An install root owned by another account or linked to a
different path stops enrollment with `dedicated_identity_unconfirmed`.

The bootstrap carrier protects command, file and enrollment-secret delivery; it
does not reverse-forward the controller's Home listener. The guest independently
uses the admitted Home descriptor's application endpoint or Iroh route. In 0.3
development, shared managed-machine qualification warns with
`home_not_guest_reachable` when that descriptor offers only loopback, and the
host refuses an unsubmitted allocation before bootstrap credential preparation
or purchase. Native
provider availability remains independent so retained-machine operations stay
usable. A non-loopback endpoint or advertised Iroh route is a possible path,
not proof of guest connectivity. Guest enrollment projects observed network
failures as `home_not_guest_reachable` with the selected, credential-free Home
application origin. HTTP responses, TLS failures and Home identity refusals retain
their own causes. The existing managed creation presentation includes that origin
with its Home endpoint guidance. HTTPS loopback entries do not preempt a
non-loopback application endpoint. Existing controllers need refreshed CLI
code for qualification and refusal; endpoint-order selection also needs the
updated guest CLI. No SSH tunnel or public ingress is created automatically.

The transferable Home-target owner also drops a URL profile's controller-local
application override. Remote enrollment persists the canonical URL and web app
route instead; descriptor-backed profiles retain their Home identity and select
the declared reachable application endpoint after a guest restart.

In 0.3 development, Add Machine's remote command and SSH admission consume the
shared Home carrier policy. Another computer uses a declared non-loopback HTTPS
application endpoint or the Home's Iroh descriptor; a controller-only Home
reports `home_not_guest_reachable` before installation. Same-computer setup can
still use its loopback endpoint. SSH tasks that create a Home on the target and
managed enrollment with a provider-owned local bridge retain their existing
topology and qualification behavior.
Copied commands for an Iroh descriptor provision a public temporary descriptor
file on POSIX or PowerShell and pass it through `--home-descriptor-file`; they
require no separately downloaded file and leave installer stdin available.

In 0.3 development, SSH bootstrap command failures retain their closed command
phase, exit status and stdout/stderr presence through the task and Action error
message. Process facts that were not observed are reported as unknown. The
shared SSH failure reader accepts only these formatted facts and drops arbitrary
diagnostic prose. For failed daemon-service commands it also accepts the closed
presentation reasons `launchctl_io_error`, `launchctl_domain_unsupported` and
`launchctl_service_missing`; unknown reasons are discarded. The controller uses
the same closed native-line classifier as CLI service recovery. Native output,
commands, paths and credentials are not copied.
This includes service installation and startup after Machine registration, so a
registered Machine alone does not establish successful background-service setup.
Current development service failures also emit a closed guest CLI error identifier,
the reached plan step (preflight, cleanup bootout, bootstrap, kickstart, ownership
wait or another command), its failure status and a known service reason. The shared
SSH reader admits only the known identifiers and enums from the CLI's JSON error
envelope; a syntactically valid but unknown code is not diagnostic content. Older
guests that emit only prose retain process-presence facts. Both the controller CLI
and guest CLI payload must be refreshed for the additional service facts.

Streaming `auth enroll-remote --json-lines` failures use the existing V1 CLI error
envelope with a closed terminal-auth identifier and category. The controller retains
its observed command elapsed-time bucket, whether valid request and final-result
events arrived, and its own abort/deadline category. In particular, a guest auth
timeout remains distinct from controller cancellation or pairing expiry. Unobserved
process facts remain unknown; neither raw event content nor stderr is forwarded.
The Action message and retained operation use the same shared reader, with no new
Protocol epoch or failure-details schema. This requires both updated CLI roles;
it does not change service placement, enrollment flow, deadlines or retry policy.

In 0.3 development, when the single Iroh acquisition fails before HTTPS fallback,
the optional `carrierFailure.irohAttempt` retains its typed `unavailable` outcome
and closed reason alongside the final HTTPS failure. The code-only file log and
controller message retain both attempts; endpoints, native error text and
credentials are excluded. Refresh both guest and controller CLI payloads to see
these diagnostics. An absent prior attempt means unobserved, not skipped.

The remote enrollment recipe shares one budget across request, consent and wait.
In 0.3 development, service installation and startup also consume the remaining
enrollment lifetime through the CLI's `--wait-timeout-ms` service argument. The
service owner charges its preflight and launch against that budget, waits for a
slow active service to publish the selected Home's owner, and ends the ownership
check without adding its standalone grace window. The supplied budget is a
remaining duration; guest CLI bootstrap before service-command entry is outside
this check. On macOS, start/restart retries recognized launchctl readiness failures
within that same deadline, with native commands and materialization probes bounded
by its remainder. Permanent failures settle immediately. Persistent missing-service
kickstart failures are reported rather than accepted as success; GUI placement is
unchanged. This service recovery requires an updated guest CLI payload.
An observed service exit
or incompatible published owner ends this finite wait early. A discovered daemon
process without an ownership file remains pending; it cannot yet prove its
version or service identity. Systemd's inactive restart transition and a previous
run's exit properties alone do not prove startup failure. Finite failures report
the predicate code, elapsed ownership waiting and available budget separately.
Standalone service commands
keep their existing startup checkpoints and platform defaults. The controller
and guest CLI must both be updated for this propagation.
In current development source, macOS install/start/restart select kickstart-only
only when the native launchd activity reader confirms that the service-owned
daemon's job is loaded. A surviving process marker alone cannot skip bootstrap.
This correction requires an updated guest CLI payload and retains GUI placement.
The command executor requires bootstrap itself to succeed before kickstart. A
successful job lookup after a bootstrap I/O failure can describe the previous
job while bootout drains it; it does not prove the new job was admitted. Bootstrap
therefore uses the existing retry cadence within the containing service deadline.
The consent prompt ends at the earlier recipe deadline or Home request expiry,
with `auth_enrollment_timeout` or `auth_request_expired` and a request to Retry
setup; late consent cannot authorize the expired request. Finite `auth wait`
failures project a credential-free code through the buffered enrollment error,
including local expiry and argument/state validation. These are development
source changes. Buffered auth failures also retain the auth phase, HTTP status
and known Home database availability code through the shared diagnostic
allowlist. Arbitrary server error values, response bodies and native output
remain excluded from that cause projection. Transient Home HTTP, network and
timeout failures are classified
as `AUTH_WAIT_HOME_UNAVAILABLE`; the wait does not replay the one-shot claim.
After a successful claim, buffered and streaming enrollment retain that response
and retry transient authenticated Home observations and Machine registration
within their existing lifetime, using the existing polling cadence. Admission
refusals remain terminal, and managed enrollment saves its bearer only after
registration succeeds. Retry after an unsuccessful attempt requests fresh
approval while retaining the guest's Machine identity. Feature-read diagnostics
preserve the HTTP status or transport failure for the shared recovery policy.
During managed enrollment, the controller reads the retained acquisition at admission
and before pairing approval can register the guest. These boundary reads use
the same Home retry policy and the remote recipe's existing deadline and polling
cadence. Intermediate SSH/native steps use the linked abort signal; registration
and linking remain authoritative in the server transaction. Native effects,
submission and report mutations are not replayed. Native installation starts
this existing budget before
`ssh.installCli`, and sign-in consumes its remaining time rather than renewing
it. If the budget expires during installation before sign-in starts, the
operation fails with its Home diagnostic and the retained machine supports
Retry install. Connection-loss Prisma errors (`P1001`, `P1002`, `P1017`) use
the server's existing `503 database_connection_unavailable` classification;
that availability result does not establish rollback or permit transaction replay.
If Home remains unavailable after sign-in starts and the lifetime ends, Create or
bootstrap Retry retains `action_outcome_unknown` as an `outcome_uncertain`
operation rather than claiming the guest failed; enrollment may already have
committed. This controller-side recovery requires a controller refresh.
Shared offline warnings use stderr, keeping finite command stdout valid JSON
when post-claim machine registration fails.
A failed wait process without a usable diagnostic code reports
`AUTH_WAIT_PROCESS_FAILED`, distinguishing absent output from an invalid
diagnostic envelope. An invalid envelope identifies the first failed check
(`parse`, `v`, `ok`, `kind`, or `code`) without copying rejected values. Safe
unrecognised error codes remain reportable data; they do not need a controller
allowlist. The recipe retains the exit without exposing native output or
inferring an authentication cause. When native execution ends before a usable
finite response, the existing terminal failure retains the validated termination
kind, exit status when observed, truncation flags and allowlisted diagnostic
code. Native stdout, stderr, diagnostic messages and signal values are excluded;
no HTTP cause is inferred from termination alone. Controller and guest CLI reloads
are required; the server's
terminal-request TTL policy is unchanged.

For source-built guest QA in 0.3 development, an operator can set
`HAPPIER_FIRST_PARTY_REMOTE_CLI_PAYLOAD_ROOT` on the controller to a prepared,
target-compatible CLI payload directory, or a directory containing target-named
payloads such as `linux-x64/`, `linux-arm64/`, and `darwin-arm64/`. The installer
selects the exact guest OS/architecture subdirectory when present; a flat payload
remains supported. Native ELF and Mach-O entrypoints must match the guest ABI;
explicit operator scripts run through the guest's interpreter. The shared payload installer consumes
this input for managed native, managed SSH and SSH setup, using the same archive,
delivery and promotion path. A bad local payload fails with `invalid_payload`
instead of falling back to a release. Managed acquire, repair and Update read the
Home's explicit `capabilities.guestCli` identity through the shared supplier.
`source: 'home-payload'` selects the admitted source Home archive when advertised,
or the existing controller-local payload, and reports `guest_payload_missing` when
neither is available. In current 0.3 development, preset Prepare and its recovery
identity lookup also select this advertised target pin. Builders receiving inline
files get the Home archive through the controller; explicit guest-download builders
keep downloading from the advertised Home HTTPS endpoint. Prepare needs finalized
controller-local metadata only when Home has no advertised archive; without either
source it retains `guest_cli_identity_unavailable`.
In 0.3 development, source-built Homes can opt in with
`HAPPIER_DEV_GUEST_CLI_EXPORT=1` before source-runtime preparation. Preparation uses
the existing CLI payload and SCP archive owners, retains one archive per produced
target with the server runtime, and advertises its exact SHA-256 and Home download
path in `capabilities.guestCli.payloads`. A source Home can also retain an archive
built by this same producer on another native host. For example, build Darwin
arm64 on mac-host, transfer its retained archive through Stack's existing runtime
file transfer, and register its producer entry (`target`, `sha256`, `archivePath`)
in `HAPPIER_FIRST_PARTY_REMOTE_CLI_PAYLOAD_METADATA.archives` before Home server
preparation. The path must be absolute on the Home's preparation host. Preparation
copies registered foreign-target archives into its own retained output and verifies
the copied bytes against the producer's SHA-256. Targets being built locally keep
the local producer. Bundle reuse includes the registered target/digest list;
removing or replacing a registration requires preparation again. After every
mac-host rebuild, re-register its new archive path and SHA-256 before preparing
the Home again. No Linux-to-Mac
cross-build or public fallback is introduced. Home captures its own descriptor in the
existing Create admission. Update/Retry receives a new Home-owned snapshot through
its admitted root or the existing authenticated Account context response; requester
descriptors never choose the retained archive. The installer verifies the pinned
archive digest before extraction or execution. For native managed enrollment without
a byte channel, the guest can fetch a reachable, credential-free HTTPS archive
from the admitted Home directly into private staging. If the guest cannot resolve
or connect to Home, including a TLS handshake failure, or has no curl, the
controller fetches the same admitted archive over verified HTTPS and delivers it
over the existing native file transport. A guest certificate verification refusal
stops enrollment. SSH and plain HTTP Home
URLs use controller delivery. A cold Session or workspace target with an admitted
byte channel streams the gzip archive directly into private staging. Its install
root retains one compressed archive for digest-verified reuse. The guest verifies
the admitted SHA-256 before extraction under the install root. A fresh POSIX
managed guest with a finalized CLI payload publishes the version with a
same-filesystem rename and writes the standard release markers and command links
without starting the installer CLI. Existing installations and payloads without
the finalized CLI manifest use `self __install-payload`.
The guest's Home profile still consumes the existing remote-carrier decision.
Copied Add Machine commands for
This machine and Another machine capture the same server-supplied pins and use
the same download, verification and promotion owner before running personal setup.
Only exported Linux/macOS targets are offered; an unavailable target never falls
back to a public installer. This is integrity from a trusted development Home,
not a publisher signature. Export defaults off, and released server builds compile it unavailable
even when the setting is present. The released server artifact and Docker
image advertise `source: 'public-release'`; they need no embedded guest archive.
That source selects the newest published signed CLI in the advertised major.minor
`line` and `channel`, then acquires its exact immutable version. Stable Homes
select stable releases; preview and dev Homes select only their own channel.
The controller's channel cannot choose a different line or channel. Before either
source promotes a payload, the managed guest installer reads an existing guest
CLI's version and refuses a downgrade; an
unreadable installed version refuses instead of being treated as absent.
Standalone SSH setup retains its own verified release acquisition contract. A missing target executable or release archive reports
`guest_payload_missing` during installation, and a mismatched native executable
reports `guest_architecture_unsupported`, before upload or guest mutation.
Build the directory through the existing
`buildCliBinaryArtifactPayload` owner; it is an explicit trusted operator input,
not a release publication. Existing controllers need the input in their daemon
environment and the shared installer change needs reload.
The Stack placed-daemon launcher forwards this explicit payload-root input to
the execution target without translating the path; the directory must exist on
the creating daemon's host. In 0.3 development, source-runtime preparation builds
the current host's canonical native guest payload when no payload root is configured.
Both bundle and revision-tree reloads build guest payloads from the daemon's
selected sources through `source_guest_payload`. On each host, revision-tree
reloads without a local overlay share the completed native payload for matching
captured inputs, dependency installation, native support, and compiler recipe
and target when the selected revision exports code preparation with input identity.
Older revisions build directly into the selected Stack tree. Each selecting
Stack tree retains its base and payload. The same
producer retains a checksum-verified archive when a Home opts into export.
The completed `source-bundle.json` record and launch environment
(`sourceRuntimeLaunch.env`) publish the selected root and metadata.
A revision-tree Home that opts into export is the exception: its reload doesn't build
the guest package. The started Home builds it from its own selected tree through
the same producer, then adds the archives to its answers without a restart
(`apps/stack/scripts/build/source_guest_package.mjs`). Until then it advertises no
archive, so guest setup refuses with `guest_payload_missing`; it never offers
another version's archive. The Server log reports `[guest-package] ready` with the
identity and root, or `[guest-package] failed` with the cause. A failed build leaves
the Home running; reload to retry. In a checkout that names workers
(`git config happier.workerConfig`) the build runs on a worker from the served commit,
with the declared overlay as a patch. The Home's computer only
checks the archive's checksum, unpacks it beside the target and renames it into place. It
waits for a free worker and never builds the package itself instead. A trial boot never builds the package. A committed
development daemon carries no guest payload of its own and installs its Home's archive.
A daemon reload with `--managed-guest`, and bundle reloads, still build before the switch.
Preparation preserves the operator's input directory. The daemon consumes
the replacement root, and reload READY records its identity and source capture in
`identities.daemon.guestPayload` alongside the loaded daemon identity. A payload
build failure leaves the incumbent runtime selected.
Custom interpreter-script roots without canonical target metadata remain manual
overrides and do not receive a source-build identity.

Hot-source controllers also consume the completed source producer's guest tree.
`resolveCliEntrypoint({ preferSource: true })` retains the authored TypeScript
entry and returns its payload environment in `resolved.env`; custom source
launchers must merge that environment when spawning the CLI. The Stack wrapper
does this for `hstack happier --source`. An explicit operator payload root takes
precedence. CLI launch does not compile a guest payload; when no completed tree
is available, the existing supplier still reports `guest_payload_missing`.

The development preset-preparation supplier exposes
`prepareManagedGuestCliBuildInput` through
`cli-common/systemTasks/nativeRemoteSshBootstrap`.
It requires an explicit image OS and architecture, and reuses the same Home
source and release-line decision. For inline image builds, Home payload input
uses the finalized `HAPPIER_FIRST_PARTY_REMOTE_CLI_PAYLOAD_METADATA` identity for
the matching root and target. Source daemon restart forwards that metadata with
the payload root. Hetzner and DigitalOcean declare guest download for their
size-limited cloud-init builds. The supplier reads the admitted Home's published
HTTPS endpoint and matching OS/architecture archive pin from its features
response. The Build context carries an installation script with that URL and
SHA-256 and an empty file list. The guest verifies the digest before extracting
and promoting the CLI. Prepare needs a Home HTTPS endpoint the build guest can reach.
The unreleased cloud plugin declarations and their strict readers ship together.
Public-release input retains the exact selected version's signed integrity
checks. The result contains only the CLI identity/version, binary path,
installation script and archive files. It reads no Account, provider,
enrollment or pairing material. Image installation uses `--managed-guest`,
which checks the staged CLI's actual version before replacing an installed CLI.
The image promotion command also sets the existing
`HAPPIER_CLI_SKIP_INSTALL_PAYLOAD_MIGRATION=1` switch so an older base CLI cannot
repair or start a daemon during the build. Ordinary CLI promotion retains its
existing migration behavior.

The same supplier exposes `resolveManagedGuestCliBuildIdentity` for the current
target identity without constructing an archive. Prepare recovery and acquisition
both use the provider's declared delivery mode. For guest download, they compare
the selected Home archive's SHA-256 with the prepared image's recorded identity.
The Node filesystem adapters
`readManagedGuestCliLocalBuildPayloadMetadata` and
`prepareManagedGuestCliLocalBuildPayload` live behind
`cli-common/systemTasks/kinds/remoteFirstPartyPayloadInstaller`; the portable
bootstrap entry does not re-export that Node-only module. Identity reads and
actual image builds share the finalized source and target selection.

Standalone released SSH setup retains verified release acquisition when no payload
root is supplied. Released CLI 0.2.17 predates the dedicated
bootstrap interpreter and shared `HAPPIER_FIRST_PARTY_INSTALL_HOME` layout, so it
cannot serve this current-source dedicated-user bootstrap. Current payload
promotion passes that install-home input to the newly delivered payload's own
installer, independently of its private daemon home. Interpreter failures retain
only phase, exit, response classification and safe result reason in current
operation diagnostics, never native output or administrator input.

The Home's guest identity is produced by its existing release/capabilities owner,
independently of diagnostic `capabilities.serverRelease.version`. The current
source program explicitly declares line `0.3`, even while development package
versions retain `0.2.10`. Stack source builds advertise `home-payload`; release
binary, standalone server bundle and Docker producers stamp `public-release`.
The identity also carries the Home's public release channel (`stable`, `preview`,
or `publicdev`, the dev channel); release packaging supplies that channel.
Older Homes without a valid identity report `guest_cli_identity_unavailable`;
the supplier does not infer a release line from their package version.

Managed guest recovery uses the same source decision even when the guest daemon
cannot connect. A `home-payload` Home does not expose that controller-local
archive as a guest download. Restore a compatible controller with the Home's
payload and its retained Account/Home profile, then run the existing managed
Machine Update/Retry install. Keep the guest's enrollment and data; copying a
payload or selecting a public release is not this recovery path. For a
`public-release` Home, the existing native/SSH supplier can acquire the exact
same-line, same-channel signed release without a running guest daemon. The
standalone `self update` command retains its installed-channel contract; it is
not an automatic Home-aware managed-guest upgrader.

On a managed SSH guest, service verification runs `happier daemon status --json`
under the admitted guest account. The SSH call uses the setup operation's
remaining readiness budget. If setup failed after Home registered the Machine,
Retry confirms the saved Home and Machine identity, then completes and verifies
the existing guest service with the installed payload.

HTTP 200 from `/health` or `/v1/features` proves that the route responds, not
that the CLI can decode the Home protocol. The Home identity readiness owner
preserves `HOME_FEATURES_UNREADABLE` and `HOME_FEATURES_ENDPOINT_MISSING` through
the connection supervisor's existing non-retryable failure metadata. The public
identity probe settles that refusal before authenticated readiness, rather than
retrying it as a network outage. A missing endpoint counts only with the Home's own JSON
`error`, an unreadable one only as JSON; a proxy's page is retried like an outage. Use a compatible CLI/controller, or repair the Home endpoint,
then retry. Development package version strings alone do not identify the
loaded source payload.

The invoking UI's Account-native and native SSH enrollment use the same source
and version decision. For `public-release`, the existing signed installer runs
on the guest and requires no controller-local filesystem access. For
`home-payload`, the invoking app requires a selected controller before Account
admission unless its enrollment host supplies an actual payload installer.
A native HTTP bridge alone does not supply payload bytes. An unreadable Home
CLI identity also refuses before admission. The Add chooser and configurator
consume the same availability decision and existing controller selector. Copied
connection commands use the same Home-advertised identity, independently of how
the Home profile was added. Both transports retain the
existing signed checksum verification, exact archive-version check and ordinary
Home enrollment lifecycle. Public acquisition reports typed unavailable,
line-mismatch, invalid-version or downgrade refusals through the operation.
Add Machine's command handoff makes the same refusal for a Stack-configured Home
(`stack-env` profile source), on POSIX and Windows, instead of emitting a public
development-channel installer. Native task execution remains available through
its existing installer. SSH transfer failures preserve the OpenSSH exception's
exit status in the existing closed diagnostic grammar; native error output is
not copied into the public operation summary.
Linux ARM64 source payloads can also be built on Linux x64 when the canonical
support producer's ARM cross-toolchain prerequisites are installed; a foreign
launcher alone is insufficient because each target needs its native support.

For an already enrolled service-managed native guest, the admitted managed
bootstrap Retry updates the CLI through that same installer and reinstalls its
background service through the CLI service owner. It retains the existing Machine
registration without another pairing request. Native-process guests instead
retry their retained boot configuration without reinstalling or pairing.

Managed Start and Resume also restore an enrolled native-process guest through
the shared bootstrap owner once the native observation says running. They reuse
the installed CLI and existing enrollment identity; they do not install or pair
again. A daemon-start failure preserves the confirmed native power result and
reports the guest startup failure separately. Dedicated-user background services
retain their service owner's reboot behavior. This recovery applies to product
Start/Resume; it does not add a boot service for an out-of-product reboot.

The shared payload installer publishes preparation, archive creation, transfer
and promotion through the existing installation operation. Native archive delivery
reports confirmed bytes at its existing chunk boundaries. Pinned Home archives
and controller-uploaded archives share checksum verification before extraction.
Managed POSIX installs extract under a private directory on the install
filesystem and promote eligible fresh installs in the guest shell. The embedded
CLI handles upgrades and other installs that need the full installer. The
controller's Session launch promotion phase records `promotionBranch` as `shell`
or `embedded` once the guest reaches that decision. Public-release self-download
reports preparation and transfer because download and promotion share one remote
command. Command failures retain a typed code, phase and exit facts without
including native stdout or stderr. These changes are development-only and require
the current controller source to be loaded.

The shared remote Home enrollment recipe recognizes the ordinary `auth request`
JSON emitted by `cli-v0.2.16`, and its status-1 `Unknown auth subcommand: enroll-remote`
response with auth help, returning `remote_cli_update_required` before approval.
The SSH executor preserves the process status and stderr for that shared decision.
Managed native, managed SSH and SSH Home setup consume that same
boundary. Older ordinary requests are never accepted as enrollment, and their
stdout is never included in errors because it can contain claim and pairing
secrets. A completed streaming command's nonzero exit reports
`remote_command_failed` with the auth phase, exit status, and whether stdout and
stderr were present; output contents remain excluded. The shared Action failure
normalizer retains these closed process facts. Shell status 137 is reported as
`SIGKILL-compatible`, not as proof of an OOM kill or a minimum guest-memory
requirement; other statuses leave the signal unknown. Buffered native enrollment
uses the same classification for status 137 and retains its existing typed Home
diagnostics for other request/wait failures. A successful command with
no pairing request retains `invalid_cli_response` and the same process facts.
Malformed or unrecognized protocol events remain `invalid_cli_response`.
This behavior is development-only and needs reload on existing controllers.

Before adding or changing an agent runtime, managed dependency, install, or update flow, classify it as one of:

- system-first agent CLI
- managed-first internal prerequisite
- managed package
- vendor install recipe
- managed JS-runtime dependent

Agent detection, install status, daemon validation, runtime spawning, and UI/managedDependencies must reuse the same source of truth. Agent CLIs should prefer user/system installs by default over Happier-managed installs unless an explicit setting says otherwise.

The managed Agent installer follows the vendor stable channel when it installs
or updates a built-in runtime. Registry packages resolve the npm `latest`
dist-tag through managed pnpm, which records the exact selected version in the
promoted workspace. The release-age exclusion applies to the named vendor
package. For a GitHub release, the installer selects and verifies the current
stable asset for the target OS and architecture and records its tag and digest
alongside the executable. Update inventory shares that asset selection. An
explicit managed install or update refreshes the GitHub release lookup even
when the update inventory already has a cached release. Plugin-managed release
binaries promote their recorded version together with the executable, so the
background updater can compare releases even when a binary lacks `--version`. A
cross-platform acquisition reuses an existing staging directory when it already
contains the selected release, or refreshes it at the next acquisition.

In 0.3 development, a GitHub-release Agent CLI (`github_release_binary`) can also be staged for another platform than this Machine's, for a Session target (container, VM) of another CPU architecture: `installAgentCliForTarget` (`packages/cli-common/src/agents/install.ts`) plans with the target platform, selects the asset for the target architecture from the same catalog declaration (`assetNameByPlatform`, else the conventional names), downloads and digest-verifies it through the same managed installer and promotion, and keeps it under `tools/targets/<platform>-<arch>/providers/<id>` (resolved by `resolveAgentCliManagedInstallRootForRuntime(..., { target })`; the host's own platform resolves to the ordinary root). A staged release is never this Machine's CLI; detection is the same managed command path. The Session target launch step places its declared files in the target (`docs/cli-architecture.md`).

In 0.3 development, managed Agent installation publishes the providers directory, install
root and promoted runtime code for separate execution users through the same
permission publisher as first-party payloads. POSIX runtime directories are
readable/traversable and executable files remain executable; scratch directories
and install logs stay private, and publication does not follow symlinks. Existing
private managed installs need a forced Agent reinstall after the corrected
daemon payload is loaded; refreshing inventory alone does not change permissions.

In current 0.3 development source, Pi's vendor-managed launcher is a system-install
candidate declared by its plugin: `PI_CODING_AGENT_DIR/bin/pi`, then
`~/.pi/agent/bin/pi`, when `PATH` has no matching executable. Explicit
`HAPPIER_PI_PATH` remains exclusive and the existing Happier-managed source
preference remains authoritative. Detection, version probing and launch consume
the shared Agent resolver; the vendor launcher owns its pinned Pi release and
JavaScript runtime environment.


In current 0.3 development, Codex's plugin manifest allows 384 MiB per archive
file and inherits the shared 1 GiB expanded archive budget. The digest-verified
Windows x64 `rust-v0.175.0` archive expands to 566,964,961 bytes and its largest
file is 378,520,880 bytes. Restricted Codex fails closed with
`codex_tool_restriction_unsupported_runtime` until the App Server can prove the
session's native tool inventory. Happier's own small text tasks (titles, dictation cleanup,
commit messages, memory hints, deployment suggestions, summaries of older Sessions) are no person's
limit: they run on Codex read-only, without approvals, MCP servers, hooks or a saved Codex
conversation. Codex 0.175.0's native collaboration switch
removes its collaboration tools, while the App Server's MCP inventory still
covers only MCP tools. Shared extraction accounts
for all members and retains its path, link, count, digest, and decompression
protections. For the Codex tar packages, the extractor writes only the runtime
files declared in the plugin manifest. A total-size refusal is carried from the extractor through the
installer and typed daemon job as `archive_expanded_byte_limit`. The existing
install-job presenter explains the size refusal in Agent and Updates
surfaces. A refused archive never replaces the previous managed runtime.

In 0.3 development, Agent install/update jobs wrap the canonical managed installer
in the daemon; browser, phone, and dedicated CLI callers submit to that same owner.
Vendor recipes stay inside this abstraction and require explicit consent. Muse
uses its ordinary vendor recipe and the canonical executable resolver. Managed package
acquisition uses the managed pnpm selection/bootstrap owner: if no usable
managed or explicit override command is available, it fails rather than falling
back to `pnpm` on `PATH`. See
[Agent install and update jobs](./agents-catalog.md#agent-cli-install-and-update-jobs-03-development).

In current 0.3 development, the OpenCode plugin manifest declares `@opencode/cli`
and approves that package's vendor build through the generic managed installer.
OpenCode's postinstall owns native platform selection; Happier does not duplicate
its CPU, libc or native-package selection. Other managed packages keep scripts
disabled unless their canonical metadata explicitly approves them. External
`@opencode/cli` and legacy `opencode-ai` installs retain their proven package
identity for version lookup and manual updates; managed updates use the current
manifest package. This is development behavior, not a published release claim.

Managed pnpm bootstrap in 0.3 development fetches the exact release asset and
pinned SHA-256 digest declared in `packages/cli-common/src/agents/pnpmRelease.ts`,
using the same platform/libc resolver, verified downloader, install lock and
promotion owner as managed installation. It does not discover the latest GitHub
release. Existing managed installs and valid `HAPPIER_PNPM_BIN` overrides return
without network access; the bootstrap pin follows the repository's
`packageManager` version. This internal prerequisite is prepared on first use
for Happier-owned managed package installation, rather than eagerly at every
daemon start. Tar extraction preserves hardlinks to earlier accepted files through
the shared archive validator; symlinks remain rejected and other callers retain
their existing link policies.

In unreleased 0.3 development, managed pnpm and JavaScript runtime bootstrap
honor cancellation through lock waiting, download and extraction. Bootstrap
reports waiting and installation work through the existing installation
progress/log callbacks, and propagates failure through the owning install flow.
This adds no elapsed-time cutoff, persistent cooldown, or download resume.

MCP servers and configured ACP command launches share
`packagedRuntime/packageRunner/normalizePackageRunnerInvocation.ts`. In unreleased
0.3 development, it resolves the configured executable using the effective
environment while preserving its arguments, including configured Node and uv
commands. MCP working-directory settings remain authoritative; without an
explicit setting, package-runner commands use the Session directory. A missing command
produces an actionable prerequisite failure; optional MCP failures use the
existing capability notice, while strict MCP and ACP launches fail. This
normalization never acquires or substitutes managed pnpm, uv, or a JavaScript
runtime, including after execution errors. Happier-owned bridges and managed
package definitions retain their own runtime and installation flows.

Checksum-pinned runtime archives that retain the full extraction root, including
Lima, preserve contained tar symlinks on Linux and macOS in 0.3 development.
The shared extractor validates the link graph before publication and refuses
escaping targets with `archive-symlink-target-outside-root`. On Windows it
refuses archives that require symlinks, consistent with its ZIP handling.

Registry uv Agent installation uses Happier-managed uv. Its pinned release assets
and publisher SHA-256 digests are
owned by `packages/cli-common/src/agents/managedUv.ts`; acquisition uses the
existing verified downloader, archive extractor, install lock and promotion
owner, without a GitHub latest-release API request or system uv fallback.
uv's cache, tool and managed Python directories live under the Happier home.
Registry uv Agents install through the existing definition job/first-use path
into their Account/definition/version root, including their managed Python,
tool environments and launchers. Removing shared uv bootstrap/cache state does
not remove a retained Agent's interpreter. Their virtual environments stay at
that final location because they embed absolute interpreter paths. Install and
uninstall commands use the existing process-tree cancellation owner. Runtime
overrides contain only the owned directories and managed Python preference;
authored index and authentication settings retain their normal child-environment
priority.

One request-scoped exception exists: `AgentCliSourcePolicy` (`packages/cli-common/src/agents/resolution.ts`). Passing `sourcePolicy: 'managed_only'` to the canonical resolver, install preflight, or `prepareAgentCliForRuntime(...)` restricts that single request to the managed install under its own `HAPPIER_HOME_DIR`: environment overrides, system/global installs and vendor recipes are ignored, and a retry may reuse a valid current managed install. It is a per-request argument, never a persisted or environment-configurable preference, because a composition that may run only what it installed itself (the temporary-computer Runner) must not be widened by the endpoint's environment. Such a composition passes the returned resolution unchanged into the launch through `buildAgentCliLaunchSpecFromResolution(...)`; resolving again at launch would let an override or system binary substitute itself between readiness and launch.

The isolated-member launch path uses the same owner with `sourcePolicy: 'member'`. It ignores endpoint path overrides and inherited `PATH`, then resolves the member's declared user install locations or the managed install. The native member launch boundary qualifies that selected executable before launch, so a vendor-recipe Agent installed for the member can run without allowing an owner-private binary or configuration to substitute.

Configured Agent bin directories such as `PI_CODING_AGENT_DIR` resolve relative
paths against the resolver's working directory. The launcher receives an
absolute executable path.

Model Provider endpoints are not Agent executables. Provider discovery may use only the bounded detector and local-command declarations owned by the Provider contribution and the canonical local-services/runtime abstractions. An adopted local service is observed but never stopped or restarted by Happier. A Provider process started through the managed-local-service path is owned by that path; Provider code must not spawn `node`, package managers, or vendor commands directly. See [Providers](./providers.md#local-discovery-and-process-ownership).

In current development source, vendor installers preserve the Windows process
environment's `Path` spelling; cloning that environment and replacing it with an
empty `PATH` prevents executable resolution. Only POSIX recipes prepend user
install directories. Windows recipes declare `powershell.exe` in their owning
Agent plugins, which also supply the copyable installation guidance.
In current 0.3 development, a vendor install succeeds only when the launcher can
resolve the CLI using the caller's environment and source policy. A recipe that
exits with an error can still succeed if it made a previously unavailable CLI
resolvable. A failed native update reports the updater's error.

In current development source (not yet released), Windows x64 CLI and hstack payloads carry
`happier-service-launcher.exe`, the native task launcher described in
[CLI architecture](cli-architecture.md), beside their executable; the npm CLI and stack packages
carry it under the bundled cli-common package at `native/windows/bin/windows-x64/`. It is a
release-time artifact built from `packages/cli-common/native/windows/service-launcher.cpp` by
`scripts/pipeline/release/build-windows-service-launcher.mjs`. The CLI native Windows matrix
builds and tests it before packaging; HStack and npm packaging consume their exact-source
Windows artifact. The standard cli-common `files` inventory carries its native resource directory.
The existing CLI build manifest records both the service launcher and the managed wrapper.
Single-asset predecessors retain `runtimeAsset`; multi-asset payloads use `runtimeAssets`
and the same integrity reader verifies each requested leaf. Ambiguous mixed shapes and
repeated paths are rejected. Finalization refreshes every recorded native asset.

Installed hosts never compile it, and source checkouts must run the build script before installing
a Windows service. Runtime asset placement has one shared owner:
`packages/cli-common/src/firstPartyRuntime/resolveSelfContainedCliRuntimeRoot.ts` and
`runtimePaths.ts`. The CLI adapter at
`apps/cli/src/packagedRuntime/assets/resolveCliRuntimeAssetPath.ts`, daemon tasks, relay hosts,
and Stack consume that root. A `~/.happier/bin/happier|hprev|hdev` shortcut is a hardlink or copy,
so it maps to the active payload under that shim's install home. The default `happier`
shortcut follows that home's `default-cli-release-channel.json` (stable when missing); channel
shortcuts and legacy aliases retain their own channel. Asset reads, packaged child entrypoints
and launched-process identity share `resolveInstalledCliRuntimeRootPath`, which reads
`current.version` through the existing install-layout owner to bypass Windows junctions and
retains `current` for legacy installs. The process's private data home and ambient installation
home do not redirect an already-launched shim. Bundled-plugin custody validates that selected
payload against the same shim-owned installation. Loaded immutable versions retain their
identity after channel/version pointers change; roots outside that installation and the configured
installation still fail validation. A direct self-contained binary uses its own
directory. Embedded Bun sessions use their already-admitted physical CLI root. Ordinary Node
and Bun package execution uses the package asset. Windows hstack has no supported shortcut
installer today, so a binary hstack resolves the launcher beside itself; a future Windows hstack
shortcut must be added to that runtime-root mapping.

## CLI GitHub release lookups (0.3 development)

The CLI's `capabilities/cliUpdate/githubReleaseLookup.ts` owns demand-driven
release metadata caching for Agent version views, dependency checks, managed
installers and relay doctor checks within one process. Repeated Machine-agent
refreshes share release facts for the configured installables update-check
interval; concurrent requests share their HTTP operation. An exhausted REST
budget blocks further requests to that API origin until GitHub's reported reset.
Cancelling one observer leaves other observers' requests active.

This owner adds no polling. Managed runtime update checks retain their existing
launch-triggered policy and persisted cooldown. Relay doctor checks retain their
existing explicit refresh and offline cache behavior. Separate daemon processes
still have separate caches and can share one anonymous GitHub quota behind a NAT.
These are development-source behaviors, not a claim of released availability.

## Installer GitHub authentication

In current development source, the standalone Bash and PowerShell installers prefer
`HAPPIER_GITHUB_TOKEN` over `GITHUB_TOKEN`. A token rejected with HTTP 401 triggers
an anonymous retry and a visible warning, including outside verbose mode. Other
failures retain authentication for the existing retry policy. Bash buffers metadata
responses so a failed transfer cannot contaminate a later successful response.
The canonical request helpers live in `scripts/release/installers/install.sh` and
`install.ps1`; website copies are generated by `release:sync:installers`.

## Installer state home

In current 0.3 development source, `HAPPIER_FIRST_PARTY_INSTALL_HOME` selects the
managed payload, shims, default-channel records and activation-lock home
independently of private `HAPPIER_HOME_DIR` state. Dedicated enrollment uses this
input for an Agent-readable, daemon-writable installation. The existing service
installer retains that install home through service replacement and Updates;
it is an installation input rather than an Account preference.

In 0.3 development, managed Workspace Sync workers validate the executing CLI
against the prepared guest's install home. Preparation and execution select the
Mutagen release ring from the guest CLI's install path. The worker reuses the
verified engine from that install home or acquires a missing engine under the
guest user's `~/.happier`, which also holds Workspace Sync state and retained
Copy-once baselines.

Personal Linux separate-user setup writes the tools-only location to the private
`install-layout.json`. CLI configuration reads it at the next process startup
into `HAPPIER_MANAGED_TOOLS_ROOT`; tools and installed plugin code consume that
single selection. It does not move first-party CLI payloads, shims or private
daemon state. The existing elevated setup recipe owns creation of the external
directory; startup reuses the generation store to stage retained plugin code.

In current 0.3 development source, managed runtime custody accepts filesystem
aliases of the same install parent, including symlinked homes, Windows junctions
and macOS `/var` → `/private/var` aliases. The shared version-root identity owner
resolves parent aliases before layout membership checks. `current` and `previous`
still require their canonical `.version` markers, and the selected physical root
must remain an exact immutable child of the physical `versions` directory. A
version symlink that escapes that directory is rejected.

Both shell installers resolve the data home from an explicit `HAPPIER_HOME_DIR`,
otherwise following `HAPPIER_INSTALL_DIR` or the default `.happier` directory.
In current development source, the POSIX installer uses that same resolved home
for daemon commands and shell startup-file exports, preserving an explicit data
home when the binary install directory differs.

In current development source, `install.ps1` persists its resolved state home as
the user-scoped `HAPPIER_HOME_DIR` and applies it to the installer process before
post-install CLI commands. The background service and new terminals therefore
read the same credentials. An explicit `HAPPIER_HOME_DIR` selects the data home;
otherwise it follows `HAPPIER_INSTALL_DIR`, falling back to `%USERPROFILE%\.happier`.
The binary install directory can remain separate from an explicit data home.
On Windows, `HAPPIER_NO_PATH_UPDATE` skips PATH changes only, not state-home persistence.
This does not copy or migrate credentials from a previous data home.

## Desktop component cleanup

- **Desktop cleanup is implemented in development source, not yet released.** Machine settings ›
  Terminal offers cleanup before app removal; success quits the app. The native owner excludes
  running setup tasks and blocks new ones through shutdown. Windows NSIS/MSI removal invokes the
  same `hsetup desktop uninstall` owner before deleting app files; updates preserve components.
  Real Windows removal refuses a running Desktop app; quit normally and retry. If a native
  system task is active, including a tray status refresh, the desktop shell keeps the Quit request
  and reruns its normal shutdown policy after the last executor or component cleanup finishes.
  Older NSIS installers can invoke a newer uninstaller in place during replacement without an
  update flag. Those ambiguous in-place invocations preserve components; explicit in-place
  administrative removal therefore needs the settings action or helper cleanup first.
  Moving the macOS app to the Trash or deleting a Linux AppImage does not invoke Happier's
  component cleanup in the current implementation: use the settings action first. macOS supports
  bundle-contained helpers through `SMAppService`, but Happier currently uses external LaunchAgent
  definitions and separately installed CLI files; app deletion does not run their cleanup owner.
  Explicit `--uninstall-desktop-components` also requires quitting the app first.
- `desktopInstallations.ts` records the native bundle identity and the actual state/install homes (including separate `HAPPIER_FIRST_PARTY_INSTALL_HOME`)
  in the app's platform data directory before acquisition, then records the selected CLI executor.
  `desktopResourceOwnership.ts` records creation and participating Desktop consumers beside CLI
  roots and service definitions. Attribution and `managedBy` alone never authorize deletion.
  Existing unclaimed resources remain user/legacy controlled; a standalone install relinquishes
  its Desktop claim, while owner-controlled updates preserve it. Service claims bind the exact
  definition, so an unrecognized replacement fails cleanup visibly.
- Cleanup first invokes the installed CLI's capability-advertised Desktop service selector for
  every recorded data home, then refreshes surviving launchers before removing any shared CLI.
  The app's existing installation record saves that successful service-cleanup result before
  deleting executables, so a subsequent record-write failure can be retried without reacquisition.
  Only after those CLI children exit does the shared component uninstaller release CLI claims
  and remove the last consumer's files.
  Surviving services protect their CLI dependency. Scoped PATH cleanup uses the existing exposure
  owner and retains entries for surviving CLI installations. Failed targets stay retryable;
  successful targets are removed from the app's installation record. Credentials, settings,
  sessions and other user data remain intact.
- Older Desktop versions do not register consumers. Their legacy resources are retained without
  an ownership claim; arbitrary older portable apps cannot be inventoried reliably. Do not infer
  their absence from the new consumer list. Windows enterprise removal as SYSTEM cannot clean
  another user's resources; perform cleanup as that user before removing the app.

The private Electron evaluation app has no installed bundle identity or packaging contract; its
cleanup action remains unavailable. Packaged Tauri Desktop owns the lifecycle described here.

## Desktop executable identity

In current development source, desktop builds retain the full dev/preview semantic
version in Tauri's app configuration, matching the updater feed on every platform.
The Windows build pipeline sets the separate `bundle.windows.wix.version` numeric
MSI version; converting the app version itself would make the updater offer the
installed build repeatedly. Build preparation and bundle finalization use the same
version projection in `scripts/pipeline/tauri/build-updater-artifacts.mjs`.

Current development source configures `mainBinaryName` per desktop channel:
`happier-desktop`, `happier-desktop-preview`, and `happier-desktop-dev`. These names
keep Linux executables and icons distinct between channels and from the `happier`
CLI. The Tauri configs own the names; candidate transfer, AppImage diagnostics, and
macOS updater architecture inspection read them through the shared channel-config
resolver instead of assuming the Cargo template name `app`.

After an upgrade, open the app once so it can observe the computer's login-start
setting. The existing autostart writer re-enables the same channel's login item
with the current executable and `--menu-bar`, or removes it when login start is
off. An unknown setting leaves the item untouched; failures remain visible in
the tray and retry on the next setting observation. This reuses the existing
login-item migration rather than adding another startup preference or writer.

## Linux desktop rendering runtime

In development source, the desktop release pipeline prepares WebKitGTK 2.54.1
for AppImage bundling. The trusted Linux finalizer opts into
`.github/actions/install-tauri-linux-dependencies`; its checksum-pinned source
recipe builds on Ubuntu 22.04 with Clang 18 and GCC 12's standard library.
An exact Actions cache reuses the staged SDK. Missing helpers, unresolved native
dependencies, the wrong engine version or a newer libc ABI fail validation rather
than falling back to the distribution engine. The AppImage artifact audit repeats
the runtime validation after bundling.

Candidate compilation keeps Ubuntu's native WebKit headers. DEB and RPM packages
continue to use the installed distribution runtime; the SDK and additional GPU
helper are bundled only into AppImage. Direct Tauri development commands retain
their system-runtime behavior; the pinned runtime contract belongs to the release
pipeline. This source change does not establish availability in a published release.

WebKit can migrate IndexedDB when opening an existing desktop profile. An older
engine may then be unable to open that database; replacing the executable does
not reverse the migration. Follow the downgrade warning on the
[downloads page](../apps/docs/content/docs/getting-started/get-the-apps.mdx),
preserve pending drafts and messages, and do not delete the profile to diagnose
rendering performance. No second storage writer or profile migration is added.

## Native computer driver (0.3 development source)

The built-in `computer-cua-driver` installer selects the newest stable-form tag
in the vendor's Cua Driver release family, excluding withdrawn versions. It acquires
the official platform archive over HTTPS and requires a SHA-256 digest from the
same release before promotion. Native launch and capability repair share the
resolved version, install receipt and executable validation. The stdio client
accepts a supported MCP version returned by the driver, checks the tool catalog
before use, and reports a typed compatibility error if a required tool is absent.
Explicit repair uses the admitted `machines.capabilities.install`
Action with `dep.computer-cua-driver`, sharing the native launch installer's
retained `tools/computer-cua-driver/current` directory and executable validation.
Discovery refuses a missing provider with `computer_provider_unavailable`; opening the picker
does not install software. Installation remains with the admitted capability
Action and the installable descriptor's required consent.
The Computer picker and viewer re-read native grants and source/control facts
after repair; successful installation alone never grants permission or input.
`daemon/computer/driver/nativeTransport.ts` launches that installed absolute executable
directly in embedded MCP mode; no system Node, package manager or second launcher is involved.
The contained Agent Desktop trial installs the latest stable `computer-agent-desktop`
through the same archive owner, with checksummed Linux, macOS and Windows archives
for x64 and arm64. Happier launches the installed absolute executable directly and
accepts CLI JSON 2.x envelopes whose payloads pass the schema for the command.
Sibling native helpers remain in the retained archive. Each selected source has a private temporary ref namespace,
removed on close. Agent Desktop retains qualified snapshot refs for semantic
element click/set-value; frame-only screenshots do not replace those refs.
The native driver resolves an already available platform tool and writes UTF-8
through stdin: `xclip` on the selected X11 connection, `wl-copy` on the selected
Wayland connection, or `pbcopy` on macOS. It retains the selected desktop's
environment and existing native-process settlement/close owner. It never
installs a tool or falls back to another desktop. Missing tools and Windows
return `input_not_supported`. Typing and element set-value pass text in argv,
which other local OS users can inspect. Use Cua for confidential typing. Cua
sends typing and clipboard text over its existing MCP stdin channel. Clipboard reads remain
available for both drivers. These are development-source limitations.

Machine-keyed Account preferences `computerUseByMachineId` enable providers and
select a default (Cua when absent). The provider resolver admits each Computer
Action once: explicit provider when supplied, otherwise the default, requiring
it to be enabled and installed. Enabling installs through the capability Action
before saving the preference. A missing/disabled explicit provider returns
`computer_provider_unavailable` with its install hint. The existing driver
factory consumes that decision; capture sources stamp the producing provider.
An element action bound to another provider or an obsolete observation returns
`computer_element_stale`; the agent captures again. Input approval is unchanged.
Desktop connection/authentication/session variables are forwarded only on Linux.
An explicit X11 connection receives `DISPLAY`; a selected Wayland connection
receives its inherited `WAYLAND_DISPLAY`, runtime/session-bus environment and
compositor identity (`HYPRLAND_INSTANCE_SIGNATURE` or `SWAYSOCK`). The transport
enables Cua's native Wayland backend and omits XWayland's `DISPLAY` from that
process, so X11 metadata cannot masquerade as native desktop geometry.
The macOS bare `-binary` executable serves the embedded MCP line (observed on macOS 26 with 0.37.0:
`initialize`, `tools/list` and tool calls work; the 0.36.0 "run `CuaDriver.app`" notice is not
raised by that line, and embedded status reflects the host process's Screen Recording and
Accessibility grants). The transport requires `initialize` to report exactly the pinned version. Accessibility-tree reads
send `full_output: true`; since 0.37.0 the driver's default response omits the structured
`elements` array and uses lower walk limits.
On Linux, run the daemon in the intended desktop session, with its `DISPLAY`
and any required `XAUTHORITY` already set. When no display resolves, the existing
Computer desktop owner lazily starts its managed Xvfb/D-Bus/accessibility desktop
using the installed `virtual-display` recipe prerequisites. Both providers consume
that same owner and environment; installing a provider does not install the recipe.
The owner starts installed Openbox, or installed Fluxbox when Openbox is absent,
with private window-manager configuration. Agent Desktop's native window proof
requires a running window manager; bare Xvfb is insufficient for its window picker.
The daemon captures its inherited default display when constructing
the Computer routes, so exporting `DISPLAY` in a later CLI does not update an
already-running daemon. The operator must reload that daemon with the intended
desktop environment. Callers that supply `computer.targets.list.displayId` can
inspect that exact X11 display without changing the default; the selected target
retains the same explicit display identity. Happier does not select an unrelated
display merely because its socket exists.
The same driver validates window/primary-desktop PNG dimensions and retained capture
geometry. Its viewer process cannot evict the model process's one-shot action binding.
In 0.3 development, Computer viewer PNGs can also carry the capture's native bounds
and scale in an ancillary chunk. The bytes travel with the image through its existing
relay and encryption path. Existing PNG readers display the image without using
the chunk. The viewer reports native geometry only when the capture driver supplies
it, and an image at the negotiated frame limit can still arrive without it.
Unknown input completion quarantines the source without replay. Explicit target
reselection waits for actual exit of the old native process before replacing
the source; the replacement needs a fresh capture before input. Requesting
process termination alone is not retirement proof.
Windows uses the driver's native `primary` desktop without requiring a display
environment variable. Its screen dimensions, screenshot pixels and desktop input
coordinates are physical pixels even at high DPI; the reported DPI scale does
not rescale those coordinates. Windows has no separate capture permission prompt;
the native `post_message` capability reports ordinary input availability without
requiring elevation. Native capture, UIPI and delivery failures still refuse.
Window input stays in background mode. Only the pinned pre-dispatch class refusal
is known nondelivery; an unresolved UIA call carrying the same
`background_unavailable` code retains unknown completion. No automatic foreground
escalation is performed.

On a Wayland desktop, the default connection is the daemon's inherited socket,
ahead of its XWayland connection. Explicit X11 targets remain exact. The driver
lists only native pid/window identities it can enumerate; it offers a desktop
only when its native size read supplies valid geometry: `get_screen_size`, or from
0.86 on `get_desktop_state` with `metadata_only: "display"`. In Cua 0.37.0
that content-free Wayland desktop metadata is Hyprland-specific. Other compositor
window paths may be available, but a working screenshot alone does not establish
desktop selection or safe input coordinates. When no target can be enumerated,
`wayland_target_unavailable` explains the compositor limitation. Cua's enabled
Wayland-session flags establish backend availability; they do not certify a
particular compositor's capture/input protocols or bypass native portal grants.
No compositor, plugin or portal helper is installed automatically.
Archive availability is not source readiness. Native Windows and compositor
capture/input certification remain release checks requiring interactive native
Machines; process-boundary tests do not supply that evidence. The portable
primary desktop is not a per-monitor identity catalog.
See [Computer target consent](actions.md#computer-target-consent-03-development-source)
for the current source, approval, independent native grants and confidential-entry limits.

## Development/QA first-party release mirror

In current development source, QA can set `HAPPIER_FIRST_PARTY_RELEASE_API_BASE_URL` to an
HTTP(S) origin on `127.0.0.1` or `[::1]` when `NODE_ENV=development`. The existing first-party
release resolver uses that origin for GitHub-shaped tag metadata; metadata supplies the asset URLs.
Paths, URL credentials, queries, fragments, malformed values and non-loopback hosts are rejected
visibly. GitHub tokens are never sent to the mirror. Build the QA hsetup with
`NODE_ENV=development node apps/bootstrap/scripts/buildBinary.mjs` after building its dependencies;
normal builds freeze `NODE_ENV` to `production` and reject the override even if the launched
process sets `NODE_ENV=development`. This is a development/QA seam, not a released setting.
The mirror must serve the publisher's unmodified archives, checksums and minisign signatures:
the existing checksum and official-public-key verification is unchanged, with no environment key override.
The vendor-owned, exact-version Mutagen engine follows its existing separate acquisition contract.
Source-runtime stacks and shipped CLIs share its pin in
`packages/cli-common/src/firstPartyRuntime/mutagenEngineArtifact.ts`, mirrored by the
source-build policy `packages/cli-common/mutagen-engine.json`. Workspace Sync validates
the selected manager/agent payload against that pin before broker startup; an older
installed version triggers exact-version acquisition rather than running a mismatched
engine. The Sync-wait engine is `0.18.1-happier.13`, published from fork commit
`cf42513354a158df665847b96057dafa4092c346` with signed checksums for all five policy
targets. Separate install homes acquire it independently, using fixed
`https://github.com/<owner>/<repo>/releases/download/<pinned-tag>/<asset-name>`
URLs. Windows uses the published ZIP; Linux and macOS use TAR.GZ. The acquisition
owner does not request GitHub REST metadata or consume its anonymous shared-IP
quota. The existing Minisign signature, archive SHA-256, payload and commit
validation remain unchanged; no GitHub token is needed. Both the controller and
the receiving Machine's agent must use the same version and build identity;
updating only the controller does not update a running receiver. See
[Workspace-sync handoff rollout](compatibility.md#workspace-sync-handoff-rollout).

Workspace Sync acquisition and retained private-worker recovery run as optional
background startup work. Ordinary daemon composition returns while they are pending;
settled engine failure publishes `engine_unavailable`. The sidecar's existing startup
deadline includes artifact resolution. Transfer admission, handoff input reads and
ingress await that same private recovery before consuming captured execution state;
stop drains the same startup work before releasing runtime resources.

## Source-built Runner packages (0.3 development)

Released Homes and apps trust only the fixed release minisign key for temporary-computer Runner
packages. A source QA Stack can add one extra **public** key, fixed when its server and web app are
built; nothing at runtime (environment, setting, Home projection) can add or change a trust root.
`resolveRunnerArtifactTrustRoots` in `packages/release-runtime/src/releaseArtifactVerification.ts`
owns the decision: a missing, empty, malformed or secret-key-shaped value yields the fixed key alone.
The checksum, size and archive-entry checks are unchanged.

1. Generate a key for this Stack on a trusted machine: `minisign -G -p runner.pub -s runner.key`.
   Keep `runner.key` off the Stack, out of the repository, its environment and any log.
2. Build the package on the Stack's checkout: `node scripts/pipeline/release/build-runner-binaries.mjs`
   (Linux x64; no `MINISIGN_SECRET_KEY`). It writes the archive and
   `checksums-happier-runner-v<version>.txt` to `dist/release-assets/runner/`.
3. Sign that checksums file where `runner.key` lives:
   `minisign -S -s runner.key -m checksums-happier-runner-v<version>.txt`, and copy only the
   resulting `.minisig` back beside it.
4. Prepare the Stack with `HAPPIER_BUILD_SOURCE_RUNNER_PUBLIC_KEY_FILE=/path/to/runner.pub`. The source
   server builder compiles the key and that publication directory in; the source web builder
   (`build_source_web_ui.mjs`) compiles the key into the app as
   `EXPO_PUBLIC_HAPPIER_SOURCE_RUNNER_PUBLIC_KEY`. A file that is not a public key fails the build
   without echoing it.

With a source key compiled in, the Home reads that directory in place of the GitHub release and
serves exactly the verified files at `/v1/ephemeral-runners/source-publication/<name>`; without
one, the route does not exist. Every other UI builder (release web bundle, Tauri, EAS, OTA, Docker,
Stack web and Tauri exports, the Stack Metro dev server and `hstack mobile`) blanks the variable, which also stops `apps/ui/.env*` supplying it;
the shared owner is `scripts/pipeline/release/lib/source-runner-trust-root.mjs`. A source-built app
trusts the key for every Home it talks to; a release app never does.

## Internal workspace packages

In 0.3 development, `apps/stack/scripts/provision/.bun-version` is the single
Bun build/provisioning version owner, currently 1.4.4. The shipped 0.3 CLI does not use
Bun (see "Bundled Node runtime"); server, relay and helper binaries still do. This includes the
[GHSA-26q8-h657-pf84 TLS trust-store correction](https://github.com/oven-sh/bun/security/advisories/GHSA-26q8-h657-pf84);
standalone executables compiled with an affected Bun must be rebuilt.
CI setup reads that file; managed Lima
readiness and streamed Lima/WSL provisioning consume the same value. Downloaded
Ubuntu provisioning needs the companion file from the script's same source ref,
or an explicit `HAPPIER_PROVISION_BUN_VERSION` override. Component builders still
resolve the selected executable and record its actual version in build identity;
this pin is not a managed Agent runtime or a change to installed product state.
The shared `resolveBunCompilerCommand` owner checks the selected executable's actual
version against this file before every standalone compile, including Prisma migration
support and directly invoked Bun build runners. Callers that omit `repoRoot` use
the compiler module's checkout root, independent of their working directory.
`HAPPIER_BUN_PATH` selects an executable strictly and does not waive the pin.
Without that override, a matching PATH Bun wins; if its version differs, the
compiler selector checks existing user Bun executables under `HOME/.bun/bin`,
`USERPROFILE/.bun/bin`, then `BUN_INSTALL/bin`, and uses the first pin match
(`bun.exe` on Windows). Exact compiler paths supplied by callers, including a
build runner's own executable, remain strict. If no candidate matches, the
existing mismatch error reports the required and observed versions; install or
select the pinned compiler and rebuild. Isolated
QA build recipes must acquire the archive for that version rather than reuse an
unversioned `bun.zip` without checking its contents.

In 0.3 development, `dev-targets host prepare NAME --toolchain` also prepares
user-local Rust through `packages/iroh-native/scripts/ensure-rust-toolchain.mjs`.
Its streamed Ubuntu toolchain profile installs `build-essential` and `pkg-config`
when native prerequisites are absent, and verifies `cc`, `c++`, `make`, `ar`, and
`pkg-config` before reporting readiness. The profile also verifies Node/npm,
Go and ripgrep; already ready hosts skip installation. Source dependency bootstrap
installs the exact, integrity-checked pnpm version from the root `packageManager`
pin after synchronization through `scripts/ci/setup-pnpm.mjs`.
On macOS, setup also verifies the published switch entry for that version. If
older pnpm left its native promotion incomplete, setup runs the pinned package’s
installer and verifies the entry directly before reporting readiness.
The controller streams that installer and the package's `rust-toolchain.toml`
pin to the selected SSH account, including after `--create-user`; Rust installation
runs without elevation and adds no mobile or WASM targets. A ready pinned compiler
is reused. The native addon builder runs Cargo from `packages/iroh-native` so
Cargo selects that package's toolchain pin. It appends the provisioned user
Cargo bin directory to the child path while preserving existing path precedence
and Windows `Path` spelling; this does not install a compiler during construction.
Worker source mirrors exclude Iroh's `native/` and `native-test/` outputs so a
later synchronization barrier preserves the worker's architecture-specific addon.

The 0.3 native release profile uses panic unwinding. The native lifecycle JSON
boundary catches operation panics before they cross the C ABI and returns the
existing typed `unavailable` error, with a fixed message that omits the panic
payload. Safe Rust lifecycle entries use that same boundary. Optional Iroh
failure can therefore settle through the caller's existing unavailable path
without terminating the daemon. This does not recover poisoned lifecycle state;
a later explicit restart recreates that process-local state.

In 0.3 development source, the same builder (`buildNodeAddon`, which calls
`buildSessionHolder`) also builds the per-Session holder executable from
`packages/iroh-native/rust/happier-session-holder` and stages it beside the addon
as `native/happier-session-holder.<platform>-<arch>[.exe]`. It is one cargo
workspace member with no new crates (libc, serde_json, windows-sys are already in
`rust/Cargo.lock`). The holder's own cargo invocation adds
`-C target-feature=+crt-static` for `*-linux-gnu` and `*-windows-msvc`, so the
executable needs no glibc or MSVC runtime in the target; `--musl` builds are static
by default and macOS links libSystem. The addon build never receives that flag.
The holder ships through the addon's existing path: the package `files` entry,
the CLI payload copy of `node_modules/@happier-dev/iroh-native/native`, the per-target
pruning in `finalizeRuntimeArtifactPayload.ts`, macOS signing of every Mach-O in
the payload, the payload checksums and minisign signature, and the Cargo.lock
release evidence. Source runtimes retain it with the addon. The runtime resolver is
`resolveSessionHolderExecutablePath` in `src/nodeNative.ts`. Every build also ships the
holders for Session execution targets (Linux containers and sandboxes driven through a
Machine provider, whatever the host OS): `buildSessionTargetHolders` cross-builds
`x86_64-unknown-linux-musl` and `aarch64-unknown-linux-musl` with the toolchain's own
`rust-lld` (no C cross toolchain) into `native/targets/happier-session-holder.linux-<arch>-musl`
(pruning keeps both in every payload; `resolveSessionTargetHolderExecutablePath`), and
`stageProcessCustodyTargetRuntimes` cross-builds the Go helper static for both
(`tools/unpacked/targets/happier-process-custody.linux-<arch>`, called by the payload
builder and source runtimes). The two musl standard libraries come from the Rust
toolchain owner (`ensure-rust-toolchain.mjs`, platform `session-targets`). The holder is a required
part of every build: an Agent launch on a build without it is refused with the typed
`session_holder_unavailable` error; nothing spawns an Agent without its holder. Source
checkouts get it from the one CLI source native preparation (`prepareNativeCustody` in
`apps/cli/scripts/prepareNativeCustody.ts`), which builds the Go process-custody helper
and then the holder through this builder. Direct Stack daemon starts use it for the host
executables before replacing a running daemon and reuse the source bundle's Cargo cache.
Direct Stack CLI and daemon commands use the configured checkout even when a previous
source bundle's launch and selection are still recorded. Each is ready
only when its recorded input identity (the holder: crate sources and manifest, workspace
manifest and lock, Rust pin, target and flags, `readSessionHolderInputIdentity`) and its
output digest match (`isPublishedNativeArtifactCurrent`, records in
`apps/cli/.project/tmp/`), never because the file exists. Source-only test collection
does not compile: it refuses when a program is missing, and warns when one is older than its
sources, with the command that builds it. A CLI Vitest command on a worker builds them first.
The holder uses the Go helper for Windows Job membership, peer identity, the secure pipe
relay, and confined file operations. The CLI release
matrix has no musl target yet, and Windows payloads have no Authenticode signing,
for the holder as for every other CLI native file.
Resource-bound Machine sandbox targets consume these same Linux target
artifacts, or a matching macOS controller's published Darwin holder and custody
helper, without enrolling a guest daemon. Their Session holder can use the
provisioner's native stream or its admitted SSH bootstrap carrier. SSH shares
the existing credential materializer, host-key decision and row-scoped trust
record; observing a key does not approve it. The channel is non-PTY and byte
preserving, and the existing Session target lifetime closes it. This adds no
system Node/package-manager requirement. Agent CLI placement shares the native
payload owner's ELF/Mach-O interpretation and the Agent install owner's target
release or vendor recipe. The custody helper holds the Session's existing
`.live` file lock through Agent execution on Linux and macOS; no guest `flock`
installation is required. Target MCP uses that staged helper for kernel peer
identity and the holder's single Agent-tree predicate; Darwin ancestry comes
from the helper's process census. These are 0.3 development source contracts,
separate from real-provider qualification. Darwin native compilation and the
real macOS guest journey require the corresponding toolchain and host during
release validation.
Apply changed exclusions to existing mirrors through the routing producer's
`dev-targets sync-service start --detached`; ordinary flushes use the existing
project's rules.

Private workspace packages such as `packages/protocol`, `packages/agents`, `packages/cli-common`, and `packages/release-runtime` are not published independently, but they must ship inside published npm packages that import them at runtime.

Published hosts and bundled libraries currently include:

- `apps/cli`
- `apps/stack`
- `packages/relay-server`
- `packages/support`
- `packages/plugin-sdk`

Their `prepack` scripts run package-local `scripts/bundleWorkspaceDeps.mjs` adapters. The shared publisher stages each workspace with its external runtime dependency tree and publishes the internal dependency closure in dependency-first order. In 0.3 development, Stack prepares its producers before taking publication custody, then calls `scripts/workspaces/syncBundledWorkspacePackages.mjs` for copy verification and repair through the same per-package publisher.

Current 0.3 workspace bundling preserves runtime package-local `imports` declarations and their conditional order, alongside `exports`. Compiled bundled copies omit the development-only `happier-source` condition at every level of both maps, so source-enabled callers still resolve their complete compiled runtime. Authored source tools continue selecting workspace roots through the canonical source resolver. The existing workspace copier and bootstrap sync include exact retained relative import targets outside `dist`; external package targets still use the package's declared dependency closure. Live bundle health checks compare the retained import map and target files. Stack uses the canonical copier's content verification for producer outputs, package-root targets, declared resources, vendored dependencies and destination bytes; unchanged repeats copy no bodies and write no destination files.

In 0.3 development, CLI testkit and publisher runtime-tree checks share the
workspace health owner. Third-party declaration-only targets (`types`, including
nested export conditions) do not determine runtime health: some published
dependencies omit those files. Executable targets and dependency versions remain
required, as do first-party declared output files, including declarations.

Publication has two explicit modes. In current 0.3 development, live preparation preserves consumer symlinks or junctions to the canonical workspace producer, including its `happier-source` exports and package-manager-owned dependency links. Exact reconciliation (`pruneStale`) does not change that source authority. Physical live copies keep their package directory mounted, publish complete files with `package.json` last, retain prior targets for in-flight module resolvers, and roll back already-published files if a later replacement fails. Links to other trees are detached before private publication, so preparation never writes through them into producer inputs. Artifact publication, selected by npm `prepack` or `--artifact`, detaches canonical workspace links too and prunes retained targets so obsolete generations cannot enter a tarball. Both modes use the package build owner's content record to admit current `dist` outputs, including source additions and deletions, build inputs, compiler identity, and declared output bytes. Health checks accept canonical workspace manifests and require current runtime targets and dependencies; physical live trees may retain extra targets.

Public npm/SDK publication retains the workspace package-build owner, dependency
graph admission, captured package inputs, compiler state, currentness records and
publication locks. Strict packing/publishing still requires checked declarations
and valid runtime outputs. In current 0.3 development, every workspace package
build, including strict builds, compiles from the same private input capture.
Successful output is published with that capture's input identity even if authored
source changes during compilation. The next preparation rebuilds stale output;
there is no workspace trailing compiler pass or drift fallback to older output.
Installed dependencies are shared with the capture, so a dependency writer that
overlaps compilation still rejects the candidate before publication. Plugin UI
manifest preparation uses the same canonical writer inside the package's private
capture, so the serialized manifest and compiler share its authored inputs.
The public CLI package keeps CommonJS/ESM exports with
matching declarations. Its strict native compiler emits the checked declaration
graph once; pkgroll bundles that graph into public CommonJS/ESM declarations,
with internal aliases resolving inside the checked graph rather than reopening
TypeScript source. Pkgroll remains an npm-publication tool, not a prerequisite
for native executables or source QA.

In 0.3 development, explicit workspace preparation through
`ensureWorkspacePackagesBuiltCli.mjs` refreshes the controller checkout and
configured dev-target replicas that can accept the build. It logs each skip
when source admission refuses an unready mirror or SSH reports a connection
timeout or unreachable host. Worker build failures still fail the command.
Each checkout uses the same package-build currentness and publication owner
for its own ignored outputs. Dispatch prepares required workspace outputs on
the selected host before a validation payload runs, including after a worker
reconnects. Current outputs are reused. Source-runtime resolution continues
to use authored workspace exports independently of finite preparation.

Remaining workspace dist consumers share build-mode selection and compiler
arguments through `packages/cli-common/workspaceChildBuildEnv.mjs`, including the
generic package emitter and cli-common's atomic compiler. `source-dev` and
`qa-runtime` use incremental unchecked emission; ordinary builds default to
strict, and public packing/publishing forces semantic checks before replacing
last-green output. This policy concerns package outputs, not native source
construction or the public no-emit typecheck.

In current 0.3 development, admitted package builds retain the shared foreground
process custody until cancellation settles. Cancelling a running build reaps its
compiler and preserves the prior `dist`; cancelling a queued build releases its
waiter without disturbing another publisher. The build reports the caller's
actual signal, while ordinary numeric compiler exits remain numeric.

In current 0.3 development, the explicit `happier-source` condition resolves
first-party source. Native CLI construction and retained source QA share the entry
authority in `packages/cli-common/sourceRuntimeEntries.mjs`: CLI exports/imports,
bundled plugin daemon entries and declared Agent runner leaves join one esbuild
graph. Native code construction rejects first-party dist/generated runtime inputs.
The `happier` executable that loads the emitted physical ESM graph from its own
payload is built as described in "Bundled Node runtime" below. Construction does not
run pkgroll, the public declaration compiler, or a prior CLI dist build.

### Bundled Node runtime

In 0.3 development, the shipped CLI, daemon and Session host run on Node, not Bun
(owner ruling 2026-11-14). `packages/cli-common/src/componentArtifacts/nodeSingleExecutable.ts`
builds `happier` (`happier.exe`) as a Node single-executable application for each CLI
target; `buildCliBinaryArtifactCodePayload` calls it in place of the former Bun compile:

- The Node version is the repository's `.node-version`, the same runtime CI and
  development use. The module pins the SHA-256 of each official release asset for that
  version (`node-vX-{linux,darwin}-{x64,arm64}.tar.gz`, `win-x64/node.exe`); a version
  without digests fails the build. Verified binaries are cached by digest under the
  checkout's `node_modules/.cache/happier-node-runtime/`.
- The build host must match the target (as for the native support payload). The
  official binary is copied, stripped on Linux, and the embedded main is injected with
  `postject`. macOS output is ad-hoc signed;
  release signing re-signs it with hardened runtime and the JIT entitlement above.
- The embedded main accepts two forms with Node semantics:
  `happier [--no-warnings] [--no-deprecation] <absolute .js|.cjs|.mjs> ...args` runs that
  script (CLI children, Claude hook forwarders, relays), and `happier ...args` runs the CLI
  from `package-dist/` beside the executable. Its `execArgv` already applies the two flags.

The Node package's `bin/happier.mjs` validates bundled dependencies and
imports the selected runtime in the same process, preserving the invocation
path and arguments. That launcher uses the invoking Node's warning settings.
The standalone executable applies its embedded flags at its own entrypoint.

Packaged and source Node CLI invocations that load the command graph enable the
V8 compile cache by default, including daemon startup and the Session host.
The default directory is `cache/node-compile-cache` under the active Happier
Home. On POSIX the CLI gives the identity cache directory owner-only permissions.
Windows uses the Home directory's inherited access controls. On POSIX hosts the
stack's `configureStackCliIdentityCompileCache` instead points the CLI processes
of every named identity of any stack, Session runners included, at one owner-only
`cache/qa-node-compile-cache-<uid>` under the stack's canonical home, passed as
`HAPPIER_STACK_QA_CLI_COMPILE_CACHE_DIR`; a stack's default identity keeps its
Home cache. Operators can set
`NODE_COMPILE_CACHE` to choose a directory or `NODE_DISABLE_COMPILE_CACHE=1` to
disable caching. If cache initialization fails, the CLI reports
`HAPPIER_COMPILE_CACHE_UNAVAILABLE` on stderr and continues startup.
- Runtime selection: `resolveHappierScriptRuntimeCommand` in
  `packages/cli-common/src/agents/managedJavaScriptRuntime.ts` returns the running Node
  executable, including the single executable, for Happier-owned scripts; apps/cli reaches
  it through `resolveJavaScriptRuntimeExecutable`. The managed JavaScript runtime download
  is therefore no longer needed for Session spawn or Claude hook forwarders. It remains
  for third-party npm-installed Agent CLIs, which need a binary named `node` on `PATH`
  (`resolveJavaScriptRuntimeCommand`, `resolveJavaScriptRuntimePathEntries`).
- Official Linux Node binaries require glibc 2.28 or later.

The 0.3 CLI bootstrap adds Node's system CA certificates to its existing
TLS defaults before command dispatch, including daemon startup. HTTPS and
WebSocket clients using Node's defaults share those roots and keep Node's
certificate and hostname verification. The bundled runtime reads the Linux
OpenSSL trust store, macOS keychains, or Windows certificate stores. The
default roots also retain certificates supplied through `NODE_EXTRA_CA_CERTS`
at process launch. The daemon service definition carries that path from the
installing shell and keeps it on repair and update (`daemon/service/plan.ts`). Externally supplied Node runtimes need
`tls.setDefaultCACertificates` for this behavior.

Checkout Stack entrypoints use the same authored workspace resolver. In current
0.3 development, successful `localSourceRuntimeBootstrap.mjs` registration owns
that entrypoint's workspace imports, so its ordinary commands do not prepare or
publish workspace `dist`. Entries using compiled dependencies retain their
existing bundled-workspace preflight. Component build and publication commands
still prepare their required outputs through the canonical build owner, and
emitted product children retain their own runtime imports.

That checkout tooling (`apps/stack/**`, `scripts/workspaces/**`) runs live, but
the product package modules it imports (`packages/**`, and `apps/**` outside
`apps/stack`) load at the checkout's committed revision:
`apps/stack/bin/localToolingPackagePin.mjs` keeps every module URL but replaces
the bytes of a module that differs from HEAD with HEAD's, so another lane's
half-landed package edit cannot break `stack start` or a reload. Source-runtime
registration installs that same pin before loading workspace modules or tsx,
including when a tooling child inherits the raw source-runtime preload before
the Stack bootstrap. A process registers the pin once, even when a namespaced
TypeScript loader re-imports source registration, so its load hook always stays
below tsx. Product entrypoints remain outside tooling pin scope. When HEAD moves,
the controller writes HEAD's bytes of every module the checkout changed, then
HEAD's blob manifest, into the Git-ignored `.happier-tooling-pin/`, which the
source mirror carries to execution hosts.
`HAPPIER_STACK_TOOLING_PACKAGES=live` (test entries set it for their children)
loads the checkout's packages instead.

These two emitters and their bundled executable sidecars also share the output
policy in `sourceRuntimeEntries.mjs`. esbuild removes whitespace and ordinary
comments, lowers tagged templates before ASCII emission, and retains exact legal
comments in adjacent `.LEGAL.txt` files. Identifiers stay unminified, preserving
named stack frames and emitted file/line/column locations. This avoids widening
whole V8 Script source strings for Unicode comments or raw template text. esbuild
does not escape Unicode regular-expression literals; first-party regex owners
use equivalent Unicode escapes to keep those source graphs Latin-1-safe.

In 0.3 development, retained source server and daemon builds always emit linked
external source maps for their main executable graphs, split chunks and daemon
sidecars. Main graphs and native preparation helpers resolve workspace exports
with `happier-source`, so captured workspaces need no installed `dist` products.
Maps embed the captured TypeScript source text, which remains available
after the temporary input view is retired. They share the runtime's retention,
read-only publication and emitted-byte identity. The existing build-input
fingerprint includes the emitter, so preparing current source replaces an older
unmapped candidate; an already selected runtime stays pinned until its normal
reload boundary.

In current 0.3 development, source-bundle phase diagnostics separate reuse/adoption
from host admission, then time entry preparation, main esbuild, Plugin resources,
Plugin UI, author packages, runtime resources, identity, probe and publication.
Failed emission records the interrupted phase and elapsed time. Remote preparation
and narrow Stack-command failures include redacted worker output and the exit
outcome, preserving the failing file and compiler or loader diagnostic.
Source reloads retain these diagnostics, including author-package output and
forwarded remote worker phases, in their existing `logs/run.reload.*.log`.
Daemon source capture includes the UI files reached by the Plugin UI compiler,
its generated projections, and the workspace manifests needed for resolution.
Expo-only configuration and scripts remain inputs to the Expo build. Pinned
source builds with a component inventory keep its selected authored membership
and capture-local generated inputs.
When a daemon rebuild matches a selected runtime's recorded author-package
inputs, it reuses that package's sealed files by hardlink where supported and
recreates its directories and symlink topology in the new runtime. Windows and
filesystems that refuse the hardlinks reuse the package through a private copy.

Source daemon command-load probes share their enclosing preparation or recovery
request's cancellation and add no separate default deadline. Installed CLI dist
integrity checks retain their existing timeout contract.

In current 0.3 development, revision-pinned and source-snapshot daemon bundles
copy their emitted external dependency closure into the bundle, including runtime
and peer dependencies. Packages are copied once per physical installed package;
version and peer edges resolve within the capture. This closure contributes to
the bundle identity. Agent children and plugin/runner entries therefore load
captured first-party code and captured external packages. Shared checkout source
or dependency publications cannot refuse a new Session on these bundles; an
explicit reload selects a replacement. Existing bundles need one reload to adopt
this capture behavior.

Live source-development CLI/daemon readiness checks the installed dependency publication
captured in `source-bundle.json` before probing or launching its selected graph.
In current 0.3 development, new daemon captures also record the installed package
closure selected by their emitted external imports, including executable sidecars.
The daemon author-input owner (`source_author_inputs.mjs`) supplies the same
installed-file walker for this runtime closure, following installed runtime and peer
dependencies rather than compiler or unrelated workspace module roots. A completed
dependency refresh outside that closure (for example UI-only wiring or a Metro
patch) leaves the retained CLI launchable. Runtime file identities use cached
content digests, so replacing identical files or changing their timestamps during
an unrelated install does not invalidate the CLI. Author-build identities keep
their existing metadata proof. Changed or removed closure inputs still
require reload. Finite build/publication checks retain the installation-wide
identity; server and Expo preparation are unchanged. Older captures without a
runtime closure retain the installation-wide launch comparison.
An unavailable publication record, changed runtime closure, or older capture
without its publication locators returns `SOURCE_RUNTIME_RELOAD_REQUIRED`, with
phase `dependencies` and `retryable: false`. Reload the Stack from current source
to prepare and select a new graph. The refusal preserves the selected runtime;
it does not automatically restart the Stack. This development-only check reads
the existing preparation identity on launch demand and adds no background watcher.
A completed reinstall with the same content identity remains launchable even when
its install generation changed. Current captures recheck the runtime closure on
that generation change, since an unchanged dependency manifest can still have a
different installed layout. Bundle preparation invalidates its retained result
on a generation change and resolves imports again through their importer.
Launch waits for an active refresh through the
dependency preparation owner's existing cancellable lock-release wait, then
checks the completed content identity. An interrupted, unfinished publication
remains unavailable and requires explicit reload after dependency repair.
Reading the selected record for recovery does not perform this check: explicit
reload can inspect and replace older captures that predate the publication locators.
The daemon's existing source-launch preflight returns the same refusal before
starting an Agent child. Its spawn result retains `SPAWN_FAILED` and carries
`launch_error.code: SOURCE_RUNTIME_RELOAD_REQUIRED` with the reload instruction.
Existing child-exit diagnostics remain available for failures after launch.

Checkout source-dev Agent launches do not build or publish workspace `dist`.
The source child resolves every first-party workspace import through the
workspace source hook (`registerSourceRuntime.mjs`), which refuses `dist`
targets, so a stale or uncompilable checkout dist is not part of its runtime.
The daemon's launch preflight checks the installed runtime dependency identity
above and, for a child running from an admitted flat copy, that copy's recorded
outputs. Bundled Plugin loads from a retained flat copy use the same admission
check. `syncSharedDepsForDev.mjs` remains the explicit developer command.

Workspace package fingerprints consume their installed runtime dependency bytes,
compiler installation and workspace/external type inputs through the existing
installed-input identity owner. The complete lockfile and workspace policy file
are installation inputs, rather than inputs to every package build. External
development and peer dependencies contribute TypeScript and JSON inputs through
logical dependency paths, so a pnpm JavaScript-only patch relocation with
identical type inputs does not rebuild unrelated packages.

Retained source daemon bundles also compile bundled Plugin UI graphs through
`prepareSourcePluginUiArtifacts.mjs`, the same SDK compiler/inventory owner used
by native CLI construction. The generated manifests and complete file sets live
beside the emitted plugin packages and participate in the bundle's code identity.
Source daemon projection resolves those package-local graphs before linked
checkout dependencies: republishing checkout `dist` must not change bytes served
for a retained projection's digest. Selecting a newer source bundle replaces the
projection; genuine integrity mismatches still fail closed. Bundle reuse and
pending source preparation share the compiler/inventory input list, including
the UI package metadata, so correcting these inputs can resume preparation.

Retained source server and daemon bundles build the Iroh Node addon through
`packages/iroh-native/scripts/build-node-addon.mjs` from their captured Rust
workspace and pinned toolchain inputs. The JavaScript loader resolves the
physical addon under that bundle's `iroh-native/native` directory, never the
live worker mirror. Native inputs and emitted bytes participate in runtime
identity and reuse checks. Cargo intermediates share an
`iroh-cargo-target/source-runtime/<native-input-digest>` partition beside the
runtime output directories, outside the watched checkout and completed
read-only bundles. Source-runtime construction owns this cache location;
the standalone addon command retains its `CARGO_TARGET_DIR` override.
Each completed bundle retains its own addon file, so another build cannot
replace a running bundle's bytes.
`source-bundle.json` identifies the runtime root and captured input digests;
the retained addon can be checked with SHA-256 at that root.

Retained source daemon bundles build the first-party process-custody helper and,
when CLIProxyAPI is bundled, its managed wrapper from captured current Go source
through their existing native staging owners. They do not borrow a checkout's
previously built first-party executables. Native sources, module files, build tools
and licenses participate in the bundle's existing reuse checks and startup
preparation watcher. Managed executable resolution admits physical executables
from the exact executing source root; prepared distributions retain their packaged
asset-integrity checks. Go source diagnostics use the existing drift classifier,
so correcting a failed native build resumes pending preparation; configuration and
OS errors still fail fast. Installed vendor tools retain their lifecycle.

The development CLIProxyAPI companion gets its SDK and exact Go toolchain
versions from the managed-runtime `go.mod`. Catalog generation projects the
SDK version into the wrapper health identity and plugin compatibility catalog.
Notices are generated from the compiled dependency closure, including published
module replacements. Machines run the staged native companion without a runtime
Go installation. Updating this companion requires the ordinary daemon/runtime
reload to load the new executable; source validation alone does not reload it.

For a new CLI native build, release preparation resolves the upstream stable
CLIProxyAPI release once before the platform jobs fan out. The selected version
must match the authorized source's Go module, wrapper health identity and
TypeScript catalog. Each platform verifies that its compiled wrapper contains
that exact SDK dependency and checks the notices against the packaged binary.
If upstream advances, update the source pin and regenerate the projections and
notices together, then rerun conformance.

Native server construction resolves `main.light.ts`, `main.ts`, and the packaged
migration entry through that same source export owner. Bun bundles the authored
graph directly, including the Iroh JavaScript loader; binary construction and
support discovery do not prepare workspace dist. Server support owns generated
Prisma clients, the migration tool, Sharp assets, and the exact-target Iroh addon
with its package metadata.
The server runs Prisma 7: each generated client carries its query compiler as
embedded WASM and reaches the database through a JavaScript driver adapter, so
there is no per-target query-engine library, `binaryTargets` list, or
`PRISMA_QUERY_ENGINE_LIBRARY`/`TOKIO_WORKER_THREADS` setting. Support stages the
default client from `.prisma/client` beside the server's resolved `@prisma/client`
(`apps/server/scripts/prismaInstallLayout.mjs`), that package's dependency
closure (`@prisma/client-runtime-utils`), and the generated SQLite/MySQL clients;
each payload client must contain `query_compiler_fast_bg.wasm-base64.js`.
`happier-server-migrate` (PostgreSQL, PGlite, MySQL) runs a Bun-compiled Prisma
6.19.2 CLI with its schema engine (`c2990dca`), declared by the server as the
`prisma-migrate-cli` alias: the Prisma 7 schema engine applies a PostgreSQL
`migration.sql` statement by statement rather than as one implicit transaction,
which breaks migrations using `ON COMMIT DROP` temporary tables and loses
whole-file atomicity. That CLI reads the URL from the schema, so support stages
the migration schemas with `url = env("DATABASE_URL")`
(`prepareFullRuntimeMigrationSchema.mjs`); the server's own schemas stay URL-less.
Source tooling uses the same migrator through one owner,
`apps/server/scripts/prismaMigrateCli.ts`: `migrate:deploy` (the Docker image's
`RUN_MIGRATIONS` entrypoint and hstack), the DB-contract templates, and the
`migrate`/`migrate:reset` authoring scripts. It migrates an OS-temp copy of the
schema with the URL line and points the CLI at the real migrations directory, so
nothing is written into the source tree. This is a transition (owner decision
2026-11-17): it ends, together with the alias and the URL staging, once Prisma's
own migrator applies a migration file as one transaction again, which
`prismaMigrateCli.postgres.dbcontract.spec.ts` checks.
The server Sharp projection resolves each
package from its actual consumer, including the server's installed Sharp version
for foreign-target acquisition, then stages one adjacent native/libvips cohort.
The Bun server builder selects Sharp's public CJS entry and redirects only its
actual native addon import to that staged file. Sharp retains its own platform
selection, CPU checks, and error reporting. Package-JSON autoload is enabled for
the server executables, as for the CLI binary: the Prisma 7 runtime loaded from
the payload requires the exports-only `@prisma/client-runtime-utils`, which a
standalone Bun executable resolves only with package metadata.
Optional foreign-platform native imports stay virtual until selected at runtime;
guarded libvips resolution hints remain external so unselected platform libraries
are not embedded in the server executable.
The server compiler embeds `pglite.data`, `pglite.wasm` and `initdb.wasm` from the
server workspace's PGlite 0.6 package. Both server executables use that compiler.
It also embeds separately named PG17 data and WASM assets and `pg_dump.wasm` for the
0.2 database upgrade. Only the format conversion loads the old engine. The configured
database path keeps its identity. The adjacent lock guards the directory switch and the
PG17 backup remains next to the database for operator recovery.

The thin CLI continues to load its physical source graph and uses its existing
runtime dependency vendoring and target acquisition owners; its executable is the
bundled Node runtime, so no Bun compile option applies to it.
Standalone compiler defaults come from `DEFAULT_BUN_COMPILE_OPTIONS` in the
existing compiler owner. The ordinary compiler and both Sharp/Prisma build
adapters disable implicit project `bunfig.toml` loading, preventing local preload
scripts from running before the tool starts. Dotenv policy remains separate.
Server typechecking and public npm/SDK declaration tasks remain separate.

Explicit web artifact construction and source QA share
`build_source_web_ui.mjs#withSourceWebUiInputs`. It compiles authored plugin UI
through the SDK compiler and existing inventory generator into private inputs.
In 0.3 development, artifact reuse follows executable UI inputs and the artifact
compiler; the evaluated manifest value is fingerprinted separately. App-provided
external modules and declaration-inventory dependencies do not invalidate
unchanged artifact bytes. Retained input membership is rediscovered when its
compiler or graph policy changes.
Preparation first captures the authored UI, workspace and build-tool inputs via
the source build owner and existing `captureBuildInputFiles` primitive. Plugin
compilation and finite Metro exports consume that same copied input view;
additions, removals and edits in the live checkout belong to the next build.
Installed external dependencies keep their existing lifecycle. This is build-input
consistency, not a release snapshot or certification. Interactive Expo keeps
reading live source. Preparation
then supplies that inventory to Metro through
`HAPPIER_UI_PLUGIN_ARTIFACT_INVENTORY`. Expo exports browser code and assets
through the existing project-local staging and final-output owner. This source
path does not prepare workspace dist or public declarations. In 0.3 development,
ordinary Expo uses that same source plugin-UI compiler and inventory generator
without the finite-export input capture. Each consumer publishes its own inventory
atomically, referencing verified content-addressed assets beside that inventory. Managed Expo uses
its existing isolated state directory; standalone Expo uses `apps/ui/.expo/hstack`.
Other source preparations and exports never rewrite that consumer's inventory.
While serving source, Metro's existing batched file-map changes trigger that
same producer for bundled-plugin and compiler inputs. The workspace input
owner supplies source/dependency membership, including added source files;
generated inventory assets do not trigger another preparation. Pending edits
share serialized preparation. Bundle and artifact requests await the source
changes already observed by this owner, including input discovery and compilation,
before admitting the selected inventory. A reload during preparation therefore
consumes its successor instead of keeping the previous graph in an HMR-disabled
tab. Routine source saves require no explicit preparation command.
The inventory producer materializes each distinct
plugin byte graph once, using the canonical file-set digest, and does not rewrite
unchanged assets. Completed or failed compiler invocations remove their own
`.happier-plugin-ui-stage-*` scratch, including generated tooling and temporary
manifests. That existing staging prefix is excluded from Metro's crawl, so
retiring it cannot race Metro's fallback directory watcher.
Live refresh materializes the candidate's verified assets under the consumer's
content-addressed `artifacts/` root after Metro's initial watcher is ready. The
inventory producer atomically publishes complete new subtrees and individual
updates; existing identical files retain their paths and mtimes. A populated
subtree can arrive as a directory-only notification on macOS, so the native
watcher must enumerate its children through the existing file-event handler.
The patched fallback watcher attaches before listing new directories.
Admission checks file existence, lexical and real project/watch roots, blocklist
and indexed extensions before waiting for Metro's file map. An
unindexable candidate reports `plugin_ui_inventory_unindexable` with its inventory
and asset path, preserves the serving inventory and releases the refresh queue
for subsequent source edits. An admitted candidate waits on Metro's existing
file-map change events until every crawl-dependent asset is indexed before atomic publication.
In current 0.3 development, locale bundles consume the canonical locale store
directly for resolution and transformation, including Metro's transform hash.
They do not wait for the file map: CI Metro has no watcher, and another source
preparation can publish a new locale map after its initial crawl.
Bundle and artifact-asset requests consume the admitted last-green inventory
while a background refresh runs; they do not wait for that refresh queue.
Plugin compilation runs only for changes in its compiler, declaration or artifact
inputs. Locale and other source-asset changes use the same preparation queue and
asset publishers while retaining the Plugin UI inventory.
Bundle and artifact-asset requests also use that readiness check for inventories
published by warm-start or explicit one-shot preparation, including Expo's
`/assets?unstable_path=...` route. Ordinary image requests do not read the plugin
inventory. There is no polling or new deadline.
Older browser/native bundles can request their asset URLs later: Metro 0.83 reads
those files on request, and an inventory swap does not acknowledge that every
client has retired its previous graph. Distinct served graphs therefore remain
with the consumer's state, whose lifecycle owner decides when it can be retired;
they are not reclaimed by a guessed age or generation count. This does not retain
compiler scratch or duplicate identical graphs. The listener and any pending
indexing wait end with Metro.
An already-running Expo must first load this
configuration at its owner's chosen restart; merely restarting a borrowing
server or daemon does not update the Expo configuration or its inventory.
To explicitly refresh an existing consumer without restarting Expo, run
`HAPPIER_UI_PLUGIN_ARTIFACT_INVENTORY=<absolute-inventory-path> node apps/ui/scripts/ensureWorkspacePackagesBuilt.mjs`
from the checkout on the Expo-owning machine (PowerShell: set that environment
variable before invoking the same Node command). This is the normal source
preparation owner, not package dist construction.
When a new Metro consumer has no private inventory but the producer has usable
last-green plugin UI, the same inventory producer seeds the private file with
absolute references to retained artifacts. Metro starts from that file while
source preparation runs in the background and observes its next atomic green
publication without a restart. In 0.3 development source, a plugin manifest
evaluation or UI compile failure reports that plugin's error and retains its own validated
last-green artifact. Without usable retained bytes, only that UI is unavailable;
healthy plugins still publish and source preparation continues. The existing
inventory producer validates retained manifests and complete file digests before
admission. Native source construction materializes those verified bytes into its
own retained output graph, or leaves the unavailable plugin's output root empty.
Source preparation loads each declaration through the existing source loader
inside that per-plugin boundary, so a malformed declaration cannot abort an
aggregate tool import. The graph's successful build-input record also retains
its manifest for this failure path; it does not authorize new source or skip
graph validation. Source-preparation diagnostics remain in Expo's log; neither
the app's byte inventory nor `hstack stack info` carries them.
The source daemon retains that inventory beside its emitted runtime. Its next
shared build feeds the selected incumbent inventory to the same compiler and
inventory producer, which revalidates the candidate graphs and copies admitted
bytes into the replacement's own plugin outputs.
Host preparation failures still leave the serving inventory available and report
the problem. Explicit package artifact publication remains strict.
Metro readiness requires the inventory and every referenced asset, not the CLI's SDK dist/materialization
record: Metro already resolves authored platform-specific workspace exports.
Stack dispatches dev/mobile to their component preparation owners before any
global workspace publication. Explicit package artifact preparation retains its
dist and declaration prerequisites.

In 0.3 development, `apps/stack/scripts/utils/proc/dependency_refresh.mjs`
owns dependency readiness. Remote bootstrap, Stack startup, the dev reload
coordinator and local validation refresh mismatched install inputs with
`pnpm install --frozen-lockfile`, in place under the existing refresh lock.
Finite admitted builds and validations share dependency reader custody for their
consumption lifetime; source-runtime preparation also protects module evaluation.
A refresh excludes new readers and waits for admitted readers to leave before
writing. Resource admission happens before reader custody, and prerequisite
repairs happen before consumption. Installer children inherit the writer's
custody so their own prerequisite loading and repair can proceed. Turbo forwards
that custody through its existing build-environment transport.
Pending source starts and foreign Expo processes do not refuse installation.
Explicit skip/disable refresh flags and resource admission retain their owners.

After a successful refresh, output and dependency readiness record running Stack
names as `stacksNeedingRestart`; their owners restart those Stacks at the next
boundary. Development Expo keeps its serving process across dependency writes,
output repairs and forced installs. Metro watches workspace source edits and
refreshes Plugin UI artifacts through its inventory watcher. Metro/Babel
configuration and installed dependency fingerprints are reconciled at the next
owner-managed startup or explicit restart. QA Stacks keep their loaded code
until their next reload.

A reader waits for an active installer through the existing dependency lock.
A failed install leaves the readiness marker unchanged and records its safe pnpm
error code on that attempt. Later readers receive the same typed installation
failure with its fix-and-retry instruction, rather than a generic unfinished
installation refusal. A successful retry settles the attempt and publishes
readiness; a failed attempt never certifies possibly partial installed bytes.
An interrupted writer without a recorded failure reports the existing unfinished
installation error with the same preparation remedy.

Frozen validation errors for inconsistent lockfile
importers or patch configuration leave the existing tree intact. A later linking
or lifecycle failure may already have changed installed files; correct the cause
and rerun preparation. The refresh owner never deletes or renames `node_modules`.
Verification-only preparation leaves the publication generation and marker
unchanged. Real mutations mark a generation before writing; successful root
preparation publishes its completion. The publication state exposes unfinished
writer activity to source-runtime launch checks. Long-lived Stacks retain their
loaded-code and owner-managed reload lifecycle; finite reader custody does not
reserve dependencies for a Stack's entire lifetime.
In 0.3 development, `hstack dev` admits each component's runnable last-green
output before refreshing current inputs, including with `--no-watch` (one
background refresh). Server-only admission validates only the server's retained
payload; an unavailable CLI/plugin publication or another producer's publication
lease does not veto it. CLI observers discover inputs without enforcing the
bundled-dependency publication contract; that validation stays in the background
build. A cold component's startup failure is reported without exiting the runner
or stopping available siblings. Infrastructure, authentication, ownership and
output integrity remain prerequisites for the component that needs them.
Development server startup and reload use the existing retained source-runtime
builder when a compatible native snapshot is unavailable. Server code and its
first-party dependencies are captured and emitted together; startup does not
combine moving server TypeScript with older workspace dist. Atomic selection
pins the completed graph, so startup reads it without waiting on publication
custody. The existing server reload coordinator builds replacements in the
background and owns readiness and process activation. These development builds
reuse protected local jobs placement, without entering
validation's capacity queue or the shared CLI dist publication lease. Interactive
Expo's private Plugin UI preparation uses that same development-runtime policy
at startup and on Metro source refresh. Finite web exports retain their containing
build's admission. The development path retains local jobs scheduling and resource
custody; it does not request a separate validation capacity reservation. A first
startup without retained output still needs a cold build. Retained startup and
availability recovery do not replay an older migration ledger; current source
replacement remains the migration owner.

A newer development Stack start supersedes the earlier activation request. The
shared source producer can finish and publish its candidate for the successor.
The successor reuses the candidate when it still matches its source and dependency
inputs. Only the current activation request can retain or select it for that start.
Source QA uses the same startup admission policy, including nested compiler
leaves. A warm start reads the retained role without producer custody and prepares
current source through the existing pending-start owner in the background. That
preparation preserves the QA selection; explicit reload checks and activates the
replacement. Retiring the Stack cancels its background preparation. Cold roles
still need their first build, while ordinary validation keeps capacity admission.
The automatic refresh reapplies and verifies installed patches. Metro can serve
installed bytes and its retained source inventory while those inputs move. Missing packages
and broken source fail the importing bundle rather than stopping Metro. Its dev
supervisor keeps retrying exits and failed starts with the existing capped backoff,
and replaces an unresponsive owned process using Metro's existing readiness budget.
Until the heap leak is resolved, the supervised main isolate recycles at 90% of its
configured old-space limit, after all HTTP requests complete and its listener stops
accepting work. It logs the observed heap, watermark, limit and restart reason.

Dependency identity includes the lockfile, workspace YAML, registered patches,
manifest dependency fields and install lifecycle scripts, `packageManager`,
`engines`/`os`/`cpu`, and the Node ABI, platform and architecture. Root lifecycle
inputs also include `prepare` and `prepublish`. Exports, main/types, unrelated
commands, UI build-tool source and Prisma schemas do not require reinstallation.
UI `installFreshnessInputs` instead belong to the UI postinstall output check;
an edit reruns only its affected task. Prisma schema freshness belongs to the
server's generated-client producer.
Authored UI/Protocol source is excluded: generated password/atmosphere
workers and WebView bundles own their source compilation and retained files.

The server’s public profile and share viewers and the UI’s hosted guest and
stream WebView are generated browser bundles. The Server and UI preparation
commands generate the four ignored modules from the current build inputs.
The source runtime prepares server renderers inside its capture and includes
their generator inputs in build freshness. Expo preparation builds its
bundles in the source tree it exports. CI prepares and carries the modules in
the current run’s workspace archive. Rolling TypeScript prepares them inside
the admitted worker’s checked-out tree.
Dependency-only postinstall skips those compilers. UI source preparation reuses
the existing producers; development may retain usable prior files with a diagnostic,
while strict source asset preparation still rejects compiler failures.

Local validation uses the same refresh and output-repair owner as worker
bootstrap. Healthy installations stay warm. UI readiness verifies applicable
patches in hoisted and app-local copies, enriched-markdown's generated
JavaScript/WASM, and mandatory assets; failed checks run the existing postinstall
repair owner. Worker installs prepare server-generated clients for every role
before publishing readiness. Local preparation follows the consuming
component's prerequisites; source server preparation calls the client producer
before capture or compilation, including after schema-only changes. The server's
`generateClients.ts` owns schema stamps, required outputs and patched private
runtime freshness; Stack delegates checks and repairs to it. Stale clients
regenerate under the dependency writer without retiring loaded servers. Producer
failure withholds readiness. On workers, schema synchronization is check-only
and generation does not access the database. Component output preparation stays
separate from install identity.

Finite source bundles, web exports and captures check dependency marker identity
and writer activity at construction and publication. If the identity changed or
a writer ran in between, they discard the candidate and rebuild once rather than
publish a mixed-install artifact. They do not retain dependency custody while
capturing or compiling. Package publication leases and resource admission remain
with their existing owners; lockfile and workspace YAML remain bundle inputs.

In current development source, source exports, web artifacts and release web
archives share `apps/stack/scripts/build/precompress_ui_web_assets.mjs` for
Brotli/gzip sidecars. It compresses JS, CSS, HTML, JSON, SVG, WASM and source maps
only when the encoded bytes are smaller. Export owners complete compression
before returning or publishing the directory. The server's `enableServeUi`
negotiates those sidecars for static assets, including exported HTML files,
varies on `Accept-Encoding`, and serves identity when no accepted sidecar exists.
Dynamic SPA entry responses retain the server readiness marker and identity
body used by Stack readiness checks. HTML retains `no-cache`;
asset cache rules and the existing absence of ETag/Last-Modified validators are
unchanged. Compression happens at export time, not in the request path.
The full managed-infrastructure `ui_gateway.mjs` forwards UI requests to the
configured backend, preserving paths and headers. `buildServerRuntimeEnv`
configures the backend's UI directory and mount; the gateway has no separate
file-serving policy or `--ui-dir`/`--no-ui` configuration. `enableServeUi` owns
sidecar negotiation, SPA readiness, cache and security headers at both ingresses.

Metro resolves workspace code from explicit authored package exports. Nested
`browser` or `react-native` source targets take precedence over the portable
`happier-source` target, preserving the package's platform implementation.
Resolution does not infer source paths from `dist` filenames or rewrite absolute
dist imports. Public default exports still select package outputs.

First-party JavaScript, JavaScript sidecars, plugin resources and UI package files
belong to code. Target-specific external/native dependencies, tools and Go payloads
remain support. Support contains `node_modules` and `tools`; JavaScript sidecars
and source-derived plugin failure diagnostics remain code-owned. Stale checkout
publication failures neither select static support nor replace the code build's
private diagnostics during support linking. The 0.3 CLI dist manifest follows
relative links from the emitted CLI graph to entries in its declared bundled
workspaces under the payload's `node_modules`. It fingerprints the reached files
and refuses links outside the CLI dist and those package roots.
Native construction does not require a prepared workspace-publication signature
or a copied CLI source generation. Source-resolution, syntax and bundler/process
failures abort construction; typechecking remains separate validation. Release
automation still owns self-contained target binaries, native assets and checked
public package declarations.

The bundled-plugin generator reads authored source for ordinary projection writes
and checks. `--mode check --scope projections` validates the semantic projections;
it does not compile a workspace dependency graph or prepare installed plugin runtime
bytes. Ordinary writes publish the source-owned projection set through that same
writer. There is no generator completion record, private compiler orchestrator or
prepared Agent-facts child protocol.

In 0.3 development, captured daemon source builds add `--daemon-projections` to
that check. This selects the generated locator table and normalized manifest
assets consumed by `readCliSourceEntries`, including runner leaves derived from
real authored Agent registration. UI, Voice, locale and Agent catalog projections
remain covered by the full semantic gate. The daemon selector is check-only and
does not repair captured inputs or publish package artifacts. Its captured
declarations share one inspection process and module graph for that invocation;
full publication retains per-plugin inspection processes.

Aggregate final-artifact publication deliberately reads serialized plugin declarations.
Both authored and serialized inputs must validate before replacing semantic membership;
invalid declarations fail visibly and leave the prior projection intact. Optional
runtime-preparation failures remain governed by the existing publication policy, not
silently reclassified as invalid semantic inputs.

Repository source tools run with the source condition and shared registration leaf:

```sh
./apps/stack/bin/hstack-exec -- node --conditions=happier-source --import ./packages/cli-common/registerSourceRuntime.mjs apps/cli/scripts/build-owned/generateBundledPluginEntries.ts --mode check --scope projections
```

The registration leaf loads the TypeScript adapter and registers the canonical
workspace source resolver before the tool entry is linked. In current 0.3
development it selects the cache before loading the adapter. CLI entrypoints in
Stack's immutable source revision trees reuse tsx's content-keyed transforms from
a private directory inside that tree. The tree's existing retirement removes its
cache. Daemon-hosted CLI roles in mutable checkouts use the checkout's ignored
`.happier/tsx-cache` directory, with expiry owned by tsx. Only tsx registration
uses the scoped temp directory. The disk cache releases completed transform
payloads after successful writes and serves warm payloads from disk across
process restarts. When the scoped directory cannot be created, the CLI logs the
failure and uses in-process transforms. Finite CLI commands in mutable checkouts
use the shared tsx disk cache. Source tools use in-process transforms. During a multi-plugin publication,
isolated inspectors reuse tsx transforms within that render's private scratch
directory. The gate removes it when the render ends. Installed
runtime artifacts use built JavaScript. Public/npm preparation
explicitly requests `--package-artifacts` when installed plugin manifests and
runtime bytes must be materialized. Its workspace compilation and strict declaration
checks remain owned by `buildSharedDeps.mjs` and the package-build owner, not by the
projection generator.

Stack's database environment and retained-data helpers import the existing storage
configuration and Personal Home layout leaves directly, keeping unrelated Home
activation and account-schema graphs out of long-lived controllers.

All workspace/package publication that shares the CLI dist path uses the canonical cli-common lock implementation. Development waiters continue while an authenticated owner's heartbeat is fresh, even beyond the elapsed contention budget; the existing staleness policy governs owner recovery, while unknown or unreadable owners still have a bounded wait. Nested build processes inherit an owner-authenticated lease containing both the normalized path and a random owner token; a path alone never proves ownership and cannot bypass a successor process. Publication and the prepared consumer that reads the published graph are one locked transaction: reconciliation replaces the dependency tree entry by entry, so a compiler, API-surface, or prepack reader released early could resolve one module from the new generation and its import target from the previous one. The prepared consumer therefore runs inside the same held lock and receives that lock's lease, which is what lets a prepared script that republishes the graph itself — `prepack` — reenter instead of waiting for its own owner. Dependency builds preserve that lease but remove the parent package's staged-output override so one workspace cannot compile into another workspace's publication directory. If compiled cli-common helpers are unavailable during bootstrap, the repository sync script stages and vendors a complete package off-path before publishing it, and propagates failures without modifying the previous live package.


Package admission and staged compiler publication validate all exported runtime
entrypoints in one local-import traversal. Shared modules are read once per
validation, rather than once per export. Each admission and retry starts a fresh
traversal so missing imports, changed output and recovery remain observable;
visited state also terminates cycles without an arbitrary graph-size cutoff.

The stack pack sandbox copies the shared workspace scripts, materializes the complete internal build-tool workspace closure, and links the repository's installed root dependency tree for external build-tool resolution. Build-time workspaces remain separate from the package's declared runtime bundle closure, so tooling-only packages cannot leak into the tarball. The root dependency link is outside the packed package root and is removed with the sandbox.

`packages/support` is the library precedent for this pattern. `packages/plugin-sdk` follows the same doctrine: its packed tarball bundles the internal workspace closure needed by its public declarations and runtime helpers.

## Source, managed-runtime, and release boundaries

The same source tree serves four deliberately different policies:

The live/artifact workspace publication modes described above concern package source outputs and
their dependency closure; they are not managed runtime-snapshot publication.

In current 0.3 development, Stack daemon commands execute the launch command
admitted by the runtime snapshot, including profile reconciliation before startup.
A snapshot's separate Node entrypoint remains available for bundle-closure inspection
and provenance; it does not replace an admitted native launcher. Source launches
without an explicit command still use the managed JavaScript runtime.
CLI launch-context resolution, including Stack auth, follows a matching live
Stack owner's recorded source basis before persisted runtime-mode defaults.
If a source daemon has already loaded that basis, a missing retained CLI
fails closed rather than rebuilding different source for the running stack.
Explicit `--runtime=built` requests still validate the built snapshot, and
deployment selection does not inherit this implicit CLI-mode decision.
Explicit-runtime Stack start, daemon lifecycle and CLI commands consume their
admitted snapshot without first preparing the moving source workspace. Source
commands retain the existing workspace preflight.

Controlled daemon-only workers consume their forwarded Home through the same
server-connection owner as source development: `--no-server --server-url=<url>`
does not resolve, start, adopt, or probe a local server database. Runtime admission
still requires the worker's daemon artifact; it does not require a server component
that runs on another host.
The controlled worker retains foreground custody after detached daemon startup,
including adopting its own already-running daemon through the existing lifecycle
owner. It records loaded runtime identity without forcing a healthy matching daemon
to restart, and the existing signal/shutdown path releases that custody.

Detached daemon launch from an admitted JavaScript closure runs the existing
managed JavaScript-runtime bootstrap before resolving that child, including when
the foreground launcher is native. It retains the admitted closure rather than
reusing an unrelated incumbent runner or requiring system Node.
Subprocess executable resolution uses the same requested environment as closure
admission, including its Happier home and explicit runtime selection; a detached
or successor launch does not borrow the parent's runtime selection.
Bundled-plugin custody also recognizes a Stack snapshot's daemon artifact. The
CLI custody owner resolves the snapshot's `cli` link to the physical
`artifacts/daemon/<fingerprint>/payload` root and binds its identity to the
producer manifest's component, payload directory and artifact fingerprint.
Native and JavaScript launches share that exact artifact identity. Managed
installation pointers retain their canonical version-marker checks; Stack
artifacts do not require or manufacture managed-install markers.
On Linux, Stack's listener observer prefers the kernel socket table (`ss`) for
exact-port PID evidence instead of scanning process files with `lsof`. Existing
ownership verification remains authoritative; missing process identities are
inconclusive. Process-group probes and hosts without `ss` retain `lsof`, and
Windows retains its `netstat` adapter.

- Source validation reads authored source and checked-in/generated compiler inputs. Typechecks, ordinary tests, lint, and searches do not publish CLI, server, UI, daemon, plugin, runtime-snapshot, or runtime-support artifacts.
- Source development starts from any valid last-green output when one exists, then refreshes changed source outputs through the existing service reload owners. Source startup, reloads, UI preparation and remote readiness do not request native runtime publication. Explicit artifact/build commands own that separate path; publication and selected/loaded runtime identities remain unchanged by source reloads.
  In 0.3 development, `ensureWorkspacePackagesBuilt.mjs` owns startup admission:
  an intact recorded dependency closure admits a source server before refresh;
  cold or damaged outputs still require preparation. Daemon import probes and
  Expo's atomic source inventory describe their own runnable outputs to the same
  startup policy. Server and daemon refresh/restart stay with the existing reload
  coordinator; Expo refreshes its inventory in the background. Strict/artifact
  preparation continues to await checked current output. Cold watch-mode source
  failures retry when their affected inputs change; configuration and OS failures
  abort, and cancellation closes the preparation watcher. Finite
  `stack start --runtime=source` QA bundles resolve authored source directly and
  have no workspace-dist startup gate; their explicit reload boundary is unchanged.
- Managed named-stack publication probes the existing component source/toolchain identities and artifact manifests before bundled-plugin preparation. When every selected web/daemon artifact matches, bundled-plugin preparation is skipped. A web or daemon miss uses the canonical selected preparation closure and then recomputes identities after generated-input writes. Publication builds only the requested runtime component(s), reuses unchanged component artifacts and owner-specific support artifacts, and commits a complete runtime snapshot whose component paths reference canonical producer payloads. A consumer selects that snapshot; it does not build or copy a second payload, and selection does not restart a running process.
  Daemon-only preparation retains plugin-owned UI artifacts distributed with daemon code, but does not generate the UI application's app-preseed registry. The web consumer owns that registry; combined web/daemon preparation still generates it once.
  Web identity includes the projection producers and their build inputs. The bundled-plugin generator owns its authored-source closure, including esbuild-resolved transitive imports; web identity consumes that closure, while daemon code resolves its source entries through the shared source runtime owner. Reuse admission checks payloads through the manifest owner: entrypoints must be non-empty files, web requires existing local assets referenced by its entrypoint, and declared component support must resolve. Builders, admission probes, latest-artifact selection and snapshot construction/selection share that check. Missing daemon support is repaired through its existing builder. Historical physical or retained self-contained snapshot components share payload health without requiring a current support binding; a rejected live canonical reference cannot fall back to historical reuse. These checks detect incomplete payloads, not arbitrary byte corruption.
- In current development source, daemon code is bundled directly from source.
  Its independently reusable support artifact contains target-specific external
  runtime packages, tools and Go payloads, not a copied first-party JavaScript
  dependency frame. JavaScript sidecars and plugin resources/UI package files stay
  with code. Component manifests bind code to the admitted support reference.
- Release/self-host packaging remains the existing per-target direct boundary. Each target builder materializes its target's complete self-contained component/support payload from settled component inputs; it does not consume or flatten a host-target managed snapshot. The resulting package must not depend on the checkout's `node_modules` or a system package manager.

In current development source, explicit artifact builds enter the component build owner's admission directly,
without a competing launcher-wide workspace publication. Requested components' preparation failures are
recorded in the producer's existing `runtimePublication` projection. Queue and lock-wait progress uses stderr,
including with JSON output. Native component builds commit a complete snapshot by composing
their built artifacts with the target's current unrequested components and return `snapshotId`.
Publication without activation preserves every stack's selected runtime, including the producer's
native pin. Composition validates component payload/support closure, execution target and
server flavor; component generations need not share a whole-checkout source fingerprint. Initialize a
native target with `--all` if it has no complete snapshot yet. Explicit foreign-target server-only builds
can publish a server subset without fabricating web or daemon artifacts. Service-specific consumers
validate the required subset; default admission still requires all three components. The consumer adopts the publication through
`stack runtime <consumer> select`, with no rebuild; other consumers use the same command. Selection
and publication do not restart services. `--activate-runtime` selects the requesting consumer
and the matching native producer snapshot.
Explicit `runtime activate` discovers stored artifacts under producer admission and delegates composition
to the same `publishBuiltRepositoryRuntimeSnapshot` owner; its launcher does not prepare source workspaces.

Explicit built-runtime requests build only their requested components, from the checkout and on the
computer that runs the command. There is no source capture/upload, publication flight, merged
demand or persisted start sequence. Source development and default source QA do
not request native publication.

On Linux the launcher (`hstack-exec`) starts the whole build once, with its memory limit. To build on
another computer, run the command there. A `runtimePlacement.build` entry in an older
`dev-targets.json` is ignored. Compilation runs outside the short producer publication lock.

Requested components' terminal outcomes remain in `runtimePublication`.
Publication without activation preserves every stack's selection. Explicit
activation/selection continues through the canonical snapshot owner; neither
publication nor selection restarts a running service.

Complete snapshot selection and retention are target-aware,
and a foreign-target publication does not replace the producer's native current pointer.
Server and web artifacts can be built on another operating system or architecture through their explicit target-aware builders.
Server support installs the exact installed Sharp version with npm's CPU/OS selection in an
isolated target dependency tree, while Bun and Prisma use their existing explicit targets.
Linux x64 workers can also build Linux ARM64 daemon support when npm, Python, make and the
`aarch64-linux-gnu` C/C++ toolchain are available. The CLI support owner acquires target runtime
packages in isolated npm CPU/OS-selected trees, cross-builds node-pty through node-gyp, and
runs FFmpeg's installer with its target architecture. Host build dependencies remain native.
The existing finalizer projects esbuild, Iroh and bare prebuilds as well as PTY/Sharp onto the target.
Linux CLI artifacts retain the Sharp builds for both glibc and musl. When the
POSIX esbuild command is a byte- and mode-identical copy of its target esbuild
executable, the finalizer points the command in the package manifest at that
executable and ships one copy. The Windows command shim remains available.
Other daemon cross-target pairs still require a matching native computer; missing cross prerequisites
are reported before the build starts.
Transfer archives are staging files, not retained runtime artifacts. Downloaded
final artifact archives and private stores are released after import. Remote
cleanup failures remain visible without replacing a build failure. Controlled
snapshot uploads retain the same cleanup owner, including partial upload failures.
The worker's source mirror, installed dependencies and package-manager cache remain
with their existing owners; native builds do not create another retained source
checkout. Worker disk admission and custody-safe reclamation remain at their
existing owner.

Unavailable or incompatible workers are excluded visibly before compilation dispatch. A busy worker's
actual host-global request stays queued against OS available memory and unused live class reservations, while
no-wait alternative attempts use that same admission owner. The original waiting request is released
only after an alternative has actual admission. No admission-check preflight or busy result authorizes
local compilation. A dispatched build failure is
authoritative and is not replayed locally. WSL uses the POSIX transport; native Windows remote build
placement is not supported. These native publication rules apply to the explicit built-runtime option,
not the default source QA path. In 0.3 development, new QA stacks use `source-snapshot`:
the existing supervisor flushes each executing host's mirror, then `run.mjs` requests
the repository producer's captured server or CLI graph on that host and starts managed JS without watchers.
Bundling has no workspace dist/typecheck, publication flight, demand, archive-transfer or native
snapshot-selection prerequisite. Joint server/daemon preparation captures both complete
source input sets together. Server captures also include generated Prisma clients and
their `@prisma/client` runtime; completed server graphs retain private copies, so later
provider generation cannot replace their clients. Unrelated installed dependencies
and target-native vendor tools remain host-owned.
During initial source-snapshot preparation, finite Metro drift failures are reported
and keep startup pending until affected inputs change through the development reload
coordinator's classification and observation. Runtime producer failures return a typed
refusal with a recovery action; configuration, dependency admission and OS failures
still fail fast. Cancellation releases the pending preparation.
Source CLI bundles also carry the public author SDK's JavaScript in a private,
bundle-owned package closure. The source-runtime producer emits JavaScript with
esbuild and retains the captured authored inputs, declaration configuration and
resolved ambient type dependencies in each package. Ordinary daemon preparation
launches no declaration compilers.
Plugin authoring resolves that physical closure; its existing temporary workspace
materializer emits declarations from those captured inputs, dependency first, only
when an author operation needs them. Published SDK packages continue to provide
their published declarations. The CLI's source-runtime provenance is unchanged.
The author producer reuses individual packages from the selected bundle through the
workspace build's existing input fingerprint owner. It compares each package's captured
sources, shipped resources, compiler/tooling and declared external dependencies.
Unchanged packages copy their prior physical output; changed packages emit JavaScript
and retain their updated declaration inputs. A workspace dependency's implementation
edit does not require its consumers to emit JavaScript again. This reuse stays inside
the captured-source bundle lifetime. The replacement daemon still binds the current
dependency publication and inventories current host bundles; no separate author cache
or service is retained.
Plugin UI preparation fingerprints its resolved executable import graph and
declared shipped resources, including hosted-static inputs. An unconsumed plugin
daemon source edit does not recompile its unchanged UI; a consumed UI edit still
rebuilds that plugin through the same compiler and inventory owner.
The compile key uses the compiler's artifact references and the declaration
fields embedded in portable Collection migration bundles. Each consumer's
inventory validates the graph and attests the full manifest it receives.
A generated Protocol host-module list edit invalidates an executable graph
when a specifier resolved by that graph changes between external and bundled.
Development TSX subprocesses select `apps/cli/tsconfig.runtime.json` through
`resolveCliTsxTsconfigPath`. It retains the compiler project's strict options but
limits path aliases to the CLI's source alias: compiler-only SDK declaration
aliases must not override the workspace packages' executable source exports.
Build-owned source generators consume that same runtime configuration. This
does not change packaged binary execution or compiler selection.
Node-backed MCP bridges and stdio launchers consume the same source-runtime flags.
`resolveNodeBackedMcpServerCommand` owns the existing
`HAPPIER_E2E_PROVIDER_USE_CLI_SOURCE_ENTRYPOINT` opt-in; an explicit
`preferSourceEntrypoint` argument overrides that environment preference. Without
the opt-in, packaged entrypoint selection is unchanged.
The shared source-input inventory captures each consumed workspace package's
authored `files` entries, including README/API documentation and resource directories.
The strict workspace copier consumes those captured bytes; generated `dist` remains
the current source-emission owner's output, never a checkout capture input.
In 0.3 development, revision-pinned QA stacks run Server Light, the daemon and
its Session Hosts from an authored source tree by default. A Stack reload
selects one committed revision plus its declared overlay and prepares the tree
on each execution host. Daemon-hosted
processes inherit the selected CLI entrypoint. Committed repo-dev also serves
its Server and daemon from pinned source. Metro and its shared runtime and Web
publications run the commit of the Home that answers: once a new Server
answers, the supervisor sets the local ref `refs/happier/repo-dev-app` to its
commit, also when that commit is older, and the App follows. If the Server fails to start,
the App stays where it is. Nobody sets this ref by hand, and the log names the
commit. A `--restart` leaves the App's checkout alone too until the new Server
answers. The restart runs the Stack launcher from that checkout, so a commit
that changes the launcher itself takes effect at the next restart after it.
The Server and daemon prepare a replacement when the operator moves the local
`refs/happier/repo-dev-serving` ref. Create the ref before the first full
activation and move it to later commits with the same command. A serving
revision outside the generated ref’s history produces a warning in the
existing reload log. A revision that is refused, or that fails at a restart so
that the previous one comes back, isn't tried again by itself. The next move of
the ref or a restart does that. `stack info` shows it with the reason in
`runtime.committedHead`, and `HAPPIER_STACK_BOARD` gets one entry. The note named
by `HAPPIER_STACK_NOTE`, relative to the primary checkout like the board, has a
line about it until the Server runs what the ref names.

```sh
git update-ref --create-reflog refs/happier/repo-dev-serving <chosen-commit>
```

The existing runtime reload leaves Metro running and trials the replacement
Server with an isolated database while the incumbent serves. The serving
Server starts after the incumbent listener is released. In a moving checkout,
`hstack dev --watch` continues to follow source edits. Local daemon recovery
starts the selected runtime, and a moving checkout can prepare a cold-start
bundle when it has no selection. Finite source tooling can execute authored
source.

The existing rolling repository producer prepares publications when HEAD
or the dependency installation changes. An explicit reload of a revision
that has no usable publication requests it from that same producer. The
producer rechecks under its existing locks and publishes the missing work
once for the revision, overlay and target inputs. Subsequent Stacks adopt
the completed records without taking a build lease. The retention owner keeps
the latest committed publication per service configuration available across
repo-dev checkout builds.

After startup admission, a default App or Home seat uses the controller’s generated
revision and fetches that commit through the worker’s existing shallow source
mirror. A missing ref keeps the worker’s `origin/v0.3` selection. An explicit
commit or named Home keeps its selected source.

Managed QA Stacks use the shared authored revision base by default. Reload
with the desired `--rev` and `--overlay`, and reload again to apply changes
to the declared overlay. Set `HAPPIER_STACK_SOURCE_TREES=0` to select
compiled publications explicitly, or set it to `1` to opt another source
Stack into authored execution. Use `hstack dev --watch` for a moving checkout
and Metro hot reload.

Authored daemon launches preload the selected revision's source resolver into
Node so daemon worker threads can load workspace source. The same preload
applies when the daemon starts a detached process or restarts itself.

`apps/stack/scripts/build/source_revision.mjs` owns the revision contract. On
the controller it resolves `--rev` and the overlay (`--overlay`, else the
Stack env `HAPPIER_STACK_SOURCE_OVERLAY`). An explicit
`--rev` or controller revision descriptor wins, and an overlay selects HEAD.
Otherwise a reload takes the newest built revision, else HEAD. `stack dev` keeps its live
source-dev capture. Execution-host mirrors carry no Git metadata
from the controller. The controller marks mirror Stacks and producers with
`HAPPIER_STACK_SOURCE_MIRROR=1`. A direct command can select revisions from local
Git only when HEAD contains `pnpm-workspace.yaml`. A mirror whose local Git
contains only Session checkpoints uses the checkout capture path.
For placed commands, the controller writes a finite revision description (revision tree listing,
Git blobs for tracked paths within the selected workspace owners, untracked authored paths,
overlay digests), and each host's worker deletes it after use. In committed-mode
development, worker startup checks and flushes each target's primary checkout
mirror. The committed worktree supplies the revision description and Git bytes.
Every host keeps
its existing capture (installed dependencies and ignored generated outputs
unchanged) and then applies the description: tracked paths must equal the
revision's blob and are restored from it; a difference with no shipped blob is
mirror lag and fails as capture drift into the existing trailing pass;
untracked authored paths are dropped; overlay paths must equal their declared
digest. `sourceCapture` records `revision` and `overlayDigest`.

In 0.3 development, a plain `hstack stack start` of a stopped source Stack
with a retained component selection or an earlier reload record refuses with
`source_start_requires_explicit_selection`. This includes remote reloads whose
component selections live on their execution hosts. Name `--rev=<sha>` and the
desired `--overlay=<paths>` to select source again, or use `hstack stack reload`
to request the normal reload selection. An explicitly requested retained-runtime
recovery continues to consume the existing selection; start never silently
replaces it with a checkout capture. A fresh source Stack still selects its
initial revision normally.

For revision-tree reloads in 0.3 development, a described base is a cache
candidate, not a required build target. If that ancestor fails preparation,
`source_revision_tree.mjs` prepares the requested commit directly through the
same preparation owner, then applies the declared checkout overlay. The reload
logs this fallback; failure of the requested commit still refuses preparation.

The revision tree's `source-bundle.json` declares its pinned shared dependency
install. Runtime dependency resolution for the tree, including Plugin SDK
preparation for `plugins dev install`, accepts physical paths in the tree and
its declared install. Paths outside those roots are refused.

In 0.3 development, successful source-bundle publication and shared maintenance
also invoke the revision-base retention owner. Bases keep the newest fallback.
Revision install publication also runs install retention on its execution host
after releasing the per-install lock. Installations keep the two newest completed
entries, plus retained tree, bundle and live process references. Finite producers
pin their installation from
admission through consumption. On Linux, maintenance also reclaims abandoned
install staging directories after checking the install lock and live process
references. A dry run reports eligible roots and allocated bytes without taking
revision-retirement locks or deleting data. Reclamation logs the roots removed
and bytes freed.

Selection is by revision. The exact revision (+overlay) has its own candidate
locator; otherwise the producer captures the revision first and adopts any
completed capture whose consumed-input digests equal the revision's bytes (the
94ce557e60c digest adoption, now against the revision instead of the checkout).
Only then does it build, once, under the existing producer and fingerprint
locks. A non-overlay build also becomes the producer's current candidate (the
"latest built revision"); an overlay build never does, and retention keeps it
only while its Stack references it. The producer's own development Stack keeps
following its live checkout unless a revision is requested.

On the server host, checkout-based producer preparation checks the checkout's
shared-database migration catalog before requesting build admission. Revision-bound
preparation leaves migration admission to the existing server launch owner, which
checks the selected capture's catalog against the source ledger before spawning.
Untracked migrations in the live mirror cannot refuse a revision reload. A required
migration missing from that ledger refuses with `ESHAREDDBMIGRATIONSMISSING`.
Completed captures still adopt without build admission.

`--source-after=<ISO timestamp>` remains accepted as an additional capture-time
boundary, forwarded unchanged to every execution host and any explicit UI
export.

Daemon-only `start` and `restart` use the Stack's selected source daemon for
the default and named CLI identities. This includes checkout captures with
current linked dependencies. With no usable live selection, the normal
producer prepares the daemon. A daemon start with `--source-after` asks the
producer for a capture that meets that boundary. Whole-Stack startup and
reload still select their components together.

Daemon replacement admission also requires the canonical bundled-plugin
publication failures to be empty or unchanged from the incumbent. Missing,
malformed or changed replacement failure evidence refuses preparation before
cutover and preserves the incumbent with the reason.

The replacement daemon's existing readiness wait also requires its new log to
show `Machine registered` without `registration unavailable`, and its loaded
Agent catalog count to be at least the incumbent's. It also performs one
authenticated `/v2/sessions` read using that daemon's existing server-scoped
credentials. A failed read retains the route and HTTP status in the readiness
reason. A failed check reports
`NOT_READY` with the reason after cutover. The lead re-adopts the previous green
capture; this does not provide automatic rollback or overlapping handover.

`--allow-older-source` remains accepted; an explicit `--source-after` still
applies when both flags are present. A producer capture older than the required
boundary is refused; a timestamp in the future requires retrying after that time.
A source start on an execution host that received no revision description
(remote starts outside a reload) still captures its mirror and logs
`capture source=checkout`; that path is not yet revision-bound.
Preparation prints the adopted revision, capture time and input identity. The repository
producer is resolved by `resolveRuntimeBuildAuthority`; its local product is not
a portable locator for a daemon or server placed on nl3.

The existing dev reload coordinator triggers rolling preparation when HEAD
moves (the Git HEAD reflog) or installed dependencies are republished, and at
initial refresh, using the existing executor for eligible remote execution
hosts, nl3 first. It builds the current HEAD only: runs are one at a time per
host and triggers coalesce through that coordinator, so a burst of commits
builds the newest one. Other lanes' uncommitted edits do not trigger it. No additional periodic timer is used. SDK
emission and Plugin UI artifacts remain inside the daemon producer's captured
closure. `buildSourceRuntimeBundle` remains the compiler/cache decision owner;
consumer selected and pending records retain adoption, independently of producer
updates. An unavailable producer reports a typed failure with its reason and next
action. It never falls back to a consumer compiler.

In 0.3 development, a daemon dependency admission refusal is published as
`sourceRuntimeReloadRequired` in its existing local status record. Stack info,
remote status, daemon participants, and dev-target readiness consume that fact.
The source identity projection reports `reloadRequired` and clears `loaded` for
that component, so equal retained identities cannot claim readiness after a
`closure_changed` refusal. Human info prints `reload-required`. A later successful
admission clears the fact; an explicit source reload replaces the daemon record.
Status observation performs no dependency detection or polling.

Remote source reload workers preload the canonical source resolver before their
static Stack tooling imports. Their existing source-test preparation path does
not commission an emitted workspace closure. Installed dependencies still use
the canonical dependency-publication owner; runtime bundle production consumes
its authored capture under that custody.
Execution hosts require initial provisioning and dependency admission. On an
already admitted remote host, the existing dependency refresh owner handles
changed package inputs before producer capture; unavailable or failed refresh
is reported as a producer refusal.

Reload preparation adopts local and placed-host products before local smoke and
admission, then runs the existing remote and local activation sequence. The
producer prepares co-located server and daemon roles from the same Protocol
capture and publishes their current candidates after both complete. The
coordinator holds no capacity reservation while requesting producer work.
Incumbent retirement remains with the restart owner after replacement validation;
failed preparation preserves the running graph.
For a local source `stack dev --restart`, the restart owner selects the sealed
development components before requesting the incumbent stop. The gated runner
carries those identities through the Stack environment overlay and opens the
selected records on launch. When the development stack preserves its daemon,
the new runner asks the incumbent to restart through its control endpoint. The
successor loads the selected source and keeps the daemon's Machine socket
runtime identity, so it can reclaim its lease after a server backend restart.
A selection refusal leaves the incumbent serving.

The shared build-input inventory owns fingerprint membership; the bundle's emitted-code
hash owns runtime identity. Bundle directories are private allocations; their
fingerprint prefix binds producer custody, not runtime identity or proof of captured
input bytes. Edits during preparation do not reject successful output; a changed cache
fingerprint prevents reuse, and captured input digests also reject stale reuse after an
edit followed by Undo. This is a finite bundle of the bytes read, not an atomic checkout
snapshot. The producer uses source/tool fingerprints and captured consumed bytes
for exact reuse. QA adoption checks completed product configuration and dependency
publication without requiring moving source to match. Stack names, runtime URLs,
ports and Account credentials do not distinguish server/daemon build products.
The source checkout/mirror, runtime component, server/database variant, guest
payload targets, compiler/runtime platform and installed dependency identity remain
material inputs. Host-local dependencies and outputs are not shared by path across
hosts. Captured daemon dependencies reuse a sealed local predecessor when the
emitted import roots and the installed dependency graph match. Each bundle keeps
its own package links and reads its own payload paths. The capture owner copies
from the installation when the predecessor is unavailable or cannot be linked.
Unchanged adoption takes fingerprint and short publication custody and builds
nothing. Producer builds keep their input-fingerprint custody. Retention uses short
JSON-metadata publication custody, not a compiler/workspace lease. The sole
selection writer runs only after completion and read-only conversion succeed;
failed construction or publication preserves the previous coherent selection.
Stack-scoped CLI commands reuse an existing daemon selection, including a graph
selected by startup before its UI export or daemon launch completes. A CLI command
adopts a producer product only when no selection exists, rechecking that condition
under publication custody before selecting its result. An unavailable selected
graph fails closed and requires an explicit restart to select current source.
Fingerprint custody stays held through publication. Retention protects active
unfinished graphs and reclaims abandoned fingerprint-bound allocations on a later
publication; old unfinished allocations without that custody binding remain
conservatively retained. Source preparation surfaces an admission refusal without
replaying the producer. Native helper staging shares the admitted source-bundle
envelope.
Source bundles use the measured 10 GiB worker envelope;
web preparation/export keeps its separate validation envelope. A newer pending source start
supersedes only that stack's previous pending start. The bundle owner retains live/selected
bundles, and a current and previous
completed product for each service configuration. If the newest server or daemon
product is a checkout capture, the previous slot favors the newest committed
product so QA can reuse it. Immutable completion records establish product order.
The owner reclaims unreferenced bundles when the operating system can observe
their users. Linux uses procfs and macOS uses lsof for shared runtimes. An
exited process during inspection releases its pin. An unreadable process
keeps the affected products. Windows keeps shared products until an equivalent
process observation is available.
Source-bundle preparation measures free disk on the producer's write
filesystem after admission and before creating build data. Controller producers
return `COMMIT_GATE_DISK_LOW` below the same emergency floor as revision archives.
Local repository producers that route commands to workers also budget the
measured size of the pending capture. Placed producers keep their configured
worker floor and report `WORKER_DISK_FLOOR_NOT_MET` when it is unmet.
The controller's optional revision publisher checks its temporary filesystem
before describing a revision. It removes the descriptor after its last consumer
settles. On POSIX, the next allocation reclaims descriptors and revision input
staging left by exited publishers. Live publishers keep their scratch.
Placed upload cleanup remains on the worker.
The controller revision archive transport also uses process-owned scratch on
POSIX. It keeps the archive through upload settlement and reclaims an interrupted
producer’s archive on the next archive allocation.
A finalized Stack stop invokes the same owner after releasing source selections.
Reload settlement does so after releasing its rollback incumbent, including
reloads that adopt an already published product. Local dev daemon launch settlement
also checks retention on failure, and a failed source-runtime producer checks it after
the worker releases build custody. Linux reclamation reuses the filesystem
owner's open-descriptor, mapping and inode census, with no age boundary. Read-only previews
do not acquire publication locks or create directories. Placed servers' reported
UI paths belong to their worker's retention census. Emitted code remains unchanged between restarts. The existing
server can also serve a finite source web export with `--ui=export`.
Source revision-tree retention keeps the base selected by checkout HEAD and
the most recently completed predecessor, together with their guest payloads.
Mirrors without a local Git checkout use completion order. Build
locks and live tree or payload references can also keep bases. Maintenance also
keeps the recorded authored selection and rollback of a stopped Stack. A guest
cache whose base is missing can be reclaimed after the owner checks the base
lock, guest build locks, clone references and live readers.
For a functional-only export, add `--ui-export-functional-qa` to the
start or reload. The producer reuses a completed standard export when available.
Otherwise it skips precompression and the server sends the original asset bytes.
Use the standard export for performance evidence. A subsequent standard request
for the same revision adds sidecars to the captured output in the shared
producer without running Metro again.
Exports first adopt an existing destination publication, then try the
configured nl3 producer's completed publication for the selected revision and overlay. The controller relays its static
export through the existing SSH artifact transfer; the source-web reader verifies
revision identity, payload health and every published asset digest before publishing
it in the destination's ordinary source-bundle store. Imported exports use the same
lookup and retention owner as local exports. A confirmed nl3 miss requests that host's existing primary producer once and
then relays its publication, so another serving host never elects itself as a
second cut builder. The primary host and installations without a configured
remote producer retain their existing finite producer path.
An unreachable publisher or a failed transfer refuses preparation with
`source_web_transfer_failed`; retry the transfer rather than rebuilding on another host.
Source QA
defaults to borrowed Expo from its configured producer; `--no-ui` keeps a source
worker headless. Successful replacement smoke is retained in the Stack's writable
`source-runtime` state and reused for the same captured server input identity, exported UI input identity (or no
export), and database provider. Missing identities and failed smoke never reuse
a receipt. Receipt publication failure is logged and preserves the successful smoke result.

In 0.3 development, borrowed UI readiness waits through an owned repo-dev restart.
The restart controller attaches its actual successor before stopping the incumbent;
the successor adopts the existing owner-exit observer before background handoff.
Expo readiness or a terminal controller, runner, or Expo failure settles that
restart result, including remotely placed services. QA verification receives the
producer's typed failure. A source selection without an attached restart publisher
remains an unavailable UI observation.

Same-host Stacks sharing
the configured source-products store reuse completed read-only web bytes when
effective build options and installed dependencies match and the complete exported payload
still validates. A hit performs no Plugin UI/SDK preparation, Metro export or
precompression. A cold producer uses the existing joint capacity/workspace admission
owner and pins completion in its caller's pending-start marker before releasing its
build lease. Pending, selected and serving references share source-bundle retention.
Executable app-local configuration remains a semantic build-option distinction;
it does not permit consumer compilation. Expo cache/state uses the producer source root;
Metro retains its physical-project-root cache partition for route correctness. The
server reads through a Stack-owned serving link, so a web-only reload can select a new
export without changing another Stack's shared bytes. Export mode has no Metro
process or hot reload. `--ui=borrowed` explicitly selects the default moving Expo
producer. Code preparation precedes an explicit UI export,
and one-shot bundlers release their services rather than retain idle heaps in the Stack lifecycle owner.

On a live checkout, `hstack stack daemon <name> start|restart`
prepares current daemon and plugin code on the observed host. A revision-pinned
Stack relaunches the selected daemon and uses a Stack reload to change revision.
Both launch paths use the Session-preserving replacement owner.
A replacement daemon keeps the environment of the daemon it replaces; under a Stack
it leaves out settings that belong to the Server. To apply a changed daemon environment, run `hstack stack daemon <name> stop` and then `start`.
Status and stop use the recorded source CLI launch or the Stack's selected
daemon bundle. If the bundle is unavailable, status reads daemon state and
stop uses retained process custody. Native artifact activation serves built
runtimes.
The existing daemon lifecycle owner retires the incumbent before selecting and attesting
the successor; recovery consumes that canonical selection instead of stale runner arguments.
`hstack stack build <name> --web --runtime=source` prepares only the web export and
publishes the validated export through the existing directory-swap owner at the server's
retained UI path. Current source starts swap their Stack-owned serving link; an older
loaded Stack with a private serving directory keeps its path-based publication until
explicit restart. Server and daemon processes remain running during a web reload;
failed preparation leaves the served export available. Reload the browser after publication.
These commands reuse the synchronization/SSH and source-build owners, without selecting
native artifacts or restarting the complete Stack. Borrowed Metro retains its live reload path.
`stack.runtime.json` projects each role's selected/loaded source-code identity, and loaded identity
is meaningful only with actual service/custody readiness. Daemon startup, including manual
post-auth startup, attests the retained bundle at the shared launch owner after that exact
entrypoint starts successfully. Merely adopting a healthy daemon does not infer a loaded
source identity. In 0.3 development, `stack info` observes placed source server and
daemon roles on their target through the canonical runtime probe. Their selected/loaded
identities and process health come from the target's stack-info reader, including after
self-reload, automatic recovery, and daemon-only restart; the controller's last supervisor
projection is not fresh process evidence. One request observes each relevant target once,
without a timer or another persisted identity cache. An unavailable target reports unknown
process health and no confirmed loaded identity. Stop and retirement state retain their
existing lifecycle authority. The existing pending source-start marker also
projects preparation: `queued` while waiting for capacity or preparation custody,
`building` only once the finite producer is admitted, and `checking` during reload
smoke validation. `stack info --json` exposes `runtime.sourcePreparation`, including
independent remote-host phases during a reload; remote starts carry the same facts
over their existing worker stdout transport into `remoteTargets`. Final publication
after service readiness, or failure/cleanup disposal, retires the marker;
runtime-state publication alone does not. A dead requester supplies no active preparation.
An incumbent serving HTTP 200 remains degraded while its replacement prepares,
and selected/loaded identity agreement plus actual readiness is still required.
Preparation phases and selected/loaded identities do not replace service readiness
or runtime lifecycle ownership.

Successful watched server and daemon replacements also run source-bundle
retention after activation. This gives retention a fresh view of the old
process's references after the replacement. Selected, rollback and live
process references continue to protect their bundles.

The same pending request aggregates concurrent local-component phases. A component
waiting on failed source input is inactive; a completed sibling does not keep that
failed wait pending. When watched inputs advanced during a failed source attempt,
the reload coordinator makes one immediate retry through its existing bounded retry
episode. A failed retry waits for another affected edit. Failed products are never
selected.

In 0.3 development source, a source-runtime daemon publishes `happier` under its
Stack CLI home's `source-runtime/bin` and prepends that directory to its PATH.
The existing first-party shim publisher binds the command to the same absolute
runtime and source entry selected for the daemon; it performs no separate CLI
lookup. POSIX uses an executable shell wrapper; Windows uses `happier.cmd` and
preserves the inherited PATH/PATHEXT identity while admitting `.CMD` discovery.
Ordinary Session children inherit this PATH through the existing environment
owners; explicit Session PATH overrides and unsets still apply. Source reloads
replace the wrapper atomically. The retained source launch carries this same
PATH/PATHEXT projection to a Session-preserving daemon restart, including when
the incumbent predates source command exposure. The restart adapter admits only
those command-environment fields and still derives its source roots from the
validated selection. Installed shims and isolated launches retain
their existing owners.

In current 0.3 development source, Machine elevation also consumes that selected
source launch through `machines/adminAccess/machineEffectCli.ts` and the CLI's
existing subprocess invocation owner. It passes the absolute JavaScript runtime
and retained entrypoint to sudo, including for fixture identities with separate
private homes. It does not require a second managed CLI installation. Installed
daemons retain their channel's managed executable from the first-party install
owner. Setup, administrator-policy transitions, Updates, reachability and
self-hosted deployment effects share this resolver; native executable
availability is still checked before sudo.

Agent isolation (Separate users) uses the identity's installed managed CLI
(`<install home>/cli/current/happier`) for the elevated setup interpreter. The
reviewed setup publishes the CLI and its companion files to a root-owned Linux
runtime for member `agent-launch`. The shared Agent uses the same runtime when
the managed CLI lives under a private daemon or user home. Each RunAs rule names
the selected installed launch path exactly. In 0.3 development, the Agent's
Happier MCP relay runs the Session holder shipped beside that selected CLI.
Isolation requires a managed CLI
installation. A missing or unreadable payload reports a typed unavailability,
and an older installed payload runs older isolation code under a newer daemon.
In 0.3 development, member launch admission uses the selected managed CLI's
private `HAPAGT1` directory control frame. It resolves the cwd and member-owned
Workspace roots after verifying the retained OS identity. The daemon compares
the original and canonical paths before passing the admitted cwd to the launch
shim. A helper that rejects the control frame leaves member launch unavailable
with `workspace_not_ready` until a matching managed payload is installed.
The selected daemon's runtime record publishes the revision-matched native
payload path as `guestPayload.root`. On a committed development Stack whose Home exports guest
packages, use the root and identity from the Server log's `[guest-package] ready` line.
Reload keeps any managed CLI already
installed in an identity's CLI home. The reload verdict checks that the managed
CLI is present at its existing path.
Before a Separate users Agent turn on a source Stack, install that payload for the
identity with the first-party installer (it consumes its `--payload-root`, so
pass a fresh copy, never an installed version directory):

```bash
stage=$(mktemp -d "<identity CLI home>/payload-stage.XXXXXX")
cp -a "<selected daemon guestPayload.root>" "$stage/payload"
node apps/stack/bin/hstack.mjs stack happier <stack> --identity=<name> -- self __install-payload \
  --component happier-cli --channel <identity channel> --payload-root "$stage/payload" \
  --version local-<guest payload identity> --managed-guest
```

Controller CLI/auth uses its own retained
source bundle without replacing the remote role identities. Built QA uses `--runtime=built` and the
existing target-compatible selection instead. New `--qa`/`agent-qa-*` stacks request linux3, linux2 and linux1 through
their stack environment. The service-placement owner chooses the largest observed available-memory budget
after live reservations and persists one explicit daemon pin, because its Machine owns sessions, resume and
workspaces. Live Expo/browser/daemon RSS is already reflected in available memory. Add windows1-linux only
after its outer Windows C: disk is healthy; it is not a default candidate. Heavy validation remains on hosts
fitting its existing class envelopes, independently of this QA pool.
Existing stacks retain their placement until their owner explicitly changes it at the next restart.
QA and command pools cannot override that pin. Shared-db presets preserve the consumer's daemon choice.
Remote retirement accepts an unreadable runtime record only when its last write predates
the host's current boot; that prior process lifetime cannot survive the reboot. Unreadable
current-boot records still fail closed, and readable records retain the canonical process
ownership checks. Runtime identity probes report structured missing, empty or invalid
state errors with the exact state path and Stack recovery action.
The existing supervisor connects a daemon-only worker through its existing reverse forward.
Only built mode transfers the selected native per-service closure. An unavailable pinned daemon host
stays on its assigned target and retries through the supervisor's existing lifecycle backoff.
Shared workspace preparation is published by the registered daemon reload
watcher, including when a local daemon and remote daemon run together. Remote
consumers retain its latest success or failure; a recovery timer does not start
another publication after a source failure.
Synchronization status/flush, daemon preparation and tunnel failures leave independent local
server and UI services available while that target recovers. The borrowed synchronization
project remains owned by the independent sync service. A newly opened reverse forward gets
its initial readiness retry; if the reused forward still fails after the controller server
is ready, the supervisor replaces that owned transport through its existing lifecycle backoff.
Recovery reuses the retained source runtime selection. Its runtime observer
publishes typed native sign-in/running facts on the existing stdout channel;
fresh source startup opens no daemon-readiness SSH probes. Retained attachment
and transport reattachment probe once, then consume that same channel. The
worker and attach probe share the native auth/PID projection. In 0.3 development,
source daemon readiness also waits for the native runner's selected identity to
be published as loaded; a live PID alone does not settle startup. Background
start uses its existing readiness budget and preserves a live runner when that
budget expires with readiness still pending. Runtime identity probe failures
carry their structured reason code to the supervisor's error message. HTTP server and
Metro readiness retain their existing polling owners. Attachment uses the same
scoped runtime environment prelude as startup, not inherited controller identity.
Remote server/data admission still
fails closed when the retained-data placement contract cannot be established;
retained local server data still requires explicit handoff. The full split-host browser journey
remains unverified. Producing another architecture requires a compatible native/support
build, not relabeling bytes. Targetless predecessor snapshots remain host-local inputs rather
than proof of foreign-target compatibility.

Explicit retained-server handoff checks stopped state under the existing Stack
start claim and fingerprints the source tree once. The worker verifies the staged
tree against that fingerprint before activation and refuses a different existing
destination. The source remains retained. SQLite health stays with the database
owner; handoff verifies the complete captured transfer, including file modes.

Before a fresh source invocation publishes its replacement launch, the daemon retirement owner
captures recorded PIDs and discovers unpublished starting daemons by exact stack, CLI home and
daemon process kind. Retirement verifies process incarnation through the shared ownership owner;
sessions and other stack homes are excluded. Attaching to an existing outer Stack owner does not
launch another generation.

QA host provisioning reuses managed JavaScript/Agent installers and the existing browser, power and
disk-retention owners. The service-placement owner selects the QA pool host with the greatest
observed unreserved memory for each browser lifetime, independently of the daemon pin. It does not
write placement or fall back to the controller. Host selection only observes: it prepares no
dependencies and synchronizes no workspace. Browser startup retains its source-readiness barrier. The browser lifecycle returns a loopback CDP endpoint to the controller.
When `observeSharedLoopback` verifies the same Linux boot and network namespace, the controller
attaches to Chromium's own CDP listener and Chromium connects to Home and Expo directly.
Otherwise, the lane owns an SSH CDP forward and a reverse SOCKS forward to reach the controller's
server and borrowed Expo ingress. Chromium proxies
loopback traffic through that route, preserving the original origins and canonical Home address even
after authentication adopts the Home descriptor. Temporary-port URL rewriting is not used. The foreground browser handle owns cleanup; it does not register another runtime
or copy user Agent credentials. Linux service memory observes daemon/browser process trees alongside
server/Expo trees for diagnostics. Their resident pages already reduce OS available memory;
admission reserves only the unused portion of admitted command envelopes.
Controlled artifact imports stage their closure on the destination Stack filesystem and remove that
owned staging directory on success or failure; system temp may be quota-limited tmpfs even when the
Stack store has space. Artifact admission and retained data are unchanged.
Dedicated QA-host browsers use `--no-sandbox` under the approved policy for Happier's own QA app.
The worker remains alive until its custody owner signals shutdown, including when payload stdin is closed.
Normal SIGINT/SIGTERM/SIGHUP shutdown requests `close` through custody's existing stdin control
channel and keeps the transport alive until `agent-browser close` and profile removal finish;
only then are the SOCKS/CDP forwards retired. Transport loss still uses remote execution's
process-group cancellation. In 0.3 development, a browser forward that disconnects after readiness
restores its SOCKS/CDP bindings at the same controller address using the supervisor's existing
growing retry delay. Cancellation or worker exit interrupts that wait; successful readiness resets it.
Each failed transport reports its canonical SSH unavailability reason. An authentication refusal
settles without retrying, and a forward lost before initial readiness requests worker cleanup.
Browser start remains a retained foreground owner: keep its handle alive while using its browser,
and stop only that owner when the lane finishes. In current 0.3 development, the experimental
identity-path gateway is parked; fresh starts publish the ordinary loopback HTTP base URL.
Sign-in and perf discovery share one reader that preserves the full returned URL, including paths
from already-running gateway sessions. No running browser is migrated by this source change.
A retained profile can be recovered on its original target through
`qa_browser.mjs --cleanup <session> <profile>`: the same worker cleanup owner closes that exact
session before removing its named QA profile beneath the target's temporary directory. A failed
close retains the profile and reports failure.

In 0.3 development, the managed Codex Linux recipe also publishes the selected
stable release's `codex-resources/bwrap` with executable permissions. Codex resolves
this bundled helper beside the package's `bin` directory when system bubblewrap
is unavailable; Happier does not require installing a system package for this
helper. Existing managed installs missing it need a forced reinstall through the
normal Agent install Action after the corrected declaration is loaded. Linux
hosts must also permit the user namespaces used by Codex's sandbox. macOS
and Windows keep their platform-specific package members.

Managed runtime support is component-owned, not a generic dependency-layer registry, and its references are a development/QA snapshot concern only. A server manifest may reference an immutable server-support artifact containing its generated Prisma/native closure; a daemon manifest may reference its immutable daemon-support artifact containing external/native runtime dependencies, tools and Go payloads; JavaScript sidecars and plugin resources/UI package files remain code-owned. The component builder computes and validates its own support identity. The CLI support owner builds every native output it ships from current sources: the Go process-custody helpers and, when the CLI bundles `@happier-dev/iroh-native`, the Iroh lifecycle addon, the host Session holder and both Linux target holders through `build-node-addon.mjs` (`stageIrohNativeRuntime.ts`). It never ships a checkout's `native/` outputs, its identity hashes the Rust inputs instead of those outputs, and it refuses a payload missing any of them. `buildCliBinaryArtifactCodePayload` alone is code only: a runnable payload is that code plus its support (`buildCliBinaryArtifactPayload`, or a daemon artifact linked to its support artifact). Snapshot validation follows those references, and retention follows the graph from retained snapshots through component artifacts to referenced support artifacts before deleting anything. Existing self-contained release/runtime artifacts remain readable until ordinary retention removes them. Release/self-host builders discover and embed their own complete target support closure directly.

Server support hashing and staging share the server-sidecar owner's membership rule. Workspace `dist/.happier-build-inputs.json` records are preparation evidence and are excluded from both: refreshing their timestamps or dependency fingerprints cannot invalidate unchanged runtime bytes. The workspace output owner defines the record filename; actual emitted code and native support still participate in support identity.

The managed server code artifact is independent of static web UI. Runtime launch supplies the selected web artifact through the existing `HAPPIER_SERVER_UI_DIR`/Stack UI-path owner. Borrowed Expo is a controlled-live development/QA UI provider; strict snapshot UI requires an explicit web artifact. Release and self-host builders may combine web and server into their own self-contained target payload, but managed server publication does not embed or regenerate web UI and release builders do not consume a managed snapshot.

## Dependency ownership

### Managed browser acquisition (0.3 development)

The CLI selects the Chrome-for-Testing archive from Google's Stable channel on
install. It downloads from Google Cloud Storage, verifies the published checksum
before extraction, and records the selected version and archive SHA-256. It checks
the installed executable when resolving the managed browser. An older install
without an archive digest in its receipt is reacquired from Stable.

Managed Chromium executables exceed the generic extractor's per-file allowance.
This source reuses the extractor's existing total-expanded-byte budget for each
file; total expansion, entry/path admission, compression-ratio, and extraction
deadline policies remain enforced. This describes development source, not a
published-release guarantee.

On Linux, managed Chromium keeps its namespace/seccomp sandbox. If Chromium
reports `No usable sandbox!`, the launch owner checks AppArmor's
`apparmor_restrict_unprivileged_userns` setting and a real user-namespace probe.
When both establish the restriction, browser launch returns `sandbox_unavailable`
with the recovery action `happier browser sandbox install`.

Run that command on the machine that executes the browser. It reuses the managed
Chromium installer if needed, then performs one sudo action to install and load
an AppArmor `userns` profile attached to that installed executable's literal path.
In 0.3 development, agents can request the machine-scoped `browser.sandbox.install`
Action, subject to default human approval (waivable in Action settings). The daemon
uses this same installer with noninteractive sudo: Action approval does not grant
OS privileges. When sudo authorization is unavailable, the Action returns
`os_authorization_required`; run the local command with OS authorization and retry.
`--print` displays the profile for an already-installed browser without applying
it. This follows [Ubuntu's per-program user-namespace profile](https://ubuntu.com/blog/ubuntu-23-10-restricted-unprivileged-user-namespaces).
The command does not restart services or change a global sysctl. A different
Happier home/executable path needs its own profile; run the command using the same
Happier home as the browser runtime. Retry browser open after installation.

### Railpack on build Machines (0.3 development)

Applying the reviewed Railpack Machine Setup recipe on Linux x64 or arm64
selects the latest stable Railpack release from GitHub and verifies the vendor
checksum when published. The root-owned `/var/lib/happier/railpack/current`
installation records the resolved version and executable checksum. The daemon
checks them before admitting a build. BuildKit uses the matching frontend
version by registry digest. Opening the recipe or selecting the strategy only
reads local setup facts.

The reviewed Cloudflared Machine Setup recipe also resolves GitHub Stable at
install time. It records the selected release and checks the retained executable
when resolving the tunnel connector.

The Coder server setup recipe uses the administrator interpreter to resolve the
latest stable vendor Debian package on a supported systemd Machine. It verifies
the same-release SHA-256 before invoking the package manager and reads the
installed Coder version from the package database.

Machine Setup Checks read the installed recipe tools locally. Machine Setup
Updates compares installed Railpack, cloudflared, Coder server, and Chrome
for Testing versions with stable vendor releases. Older releases appear in the reviewed **All
updates** plan. Apply rechecks the reviewed release before downloading and
runs each update under its existing execution user. Vendor updates without
a security classification do not enter **Security updates**. A vendor that does
not answer leaves only its own tool unknown: the operating system's security
updates and restart need stay valid, and the total is left out rather than shown
as nothing waiting.

### Optional CLI payloads (0.3 development)

The npm package carries one process custody archive and one executable Session
holder for each of the five CLI platforms, plus the two static Linux target
holders. Postinstall verifies and extracts the custody archive for the current
system. The per-system installer carries the native custody executable, Session
holders, ripgrep, Zellij, and the Iroh native addon. Source checkouts,
development stacks, and Docker images keep using their bundled tools.

Difftastic, ripgrep, Zellij, and the CLIProxyAPI gateway are available as signed
components for the invoking CLI version. The CLI uses a bundled copy first and
ripgrep can also use a system installation. Otherwise it uses the matching
installed component or fetches it on first use. A retained Runner uses the
version recorded in its own CLI snapshot. Each shared fetch writes one
`fetching <tool>` line to standard error. These four tools can be acquired on a
Machine before Account settings load. A known Machine preference can turn off
automatic installation. If a download fails, retry when online or install the
tool in machine settings before going offline.

The npm CLI uses the signed `happier-iroh-native` component for direct
connections and managed Home certificates when a local addon is missing. It
downloads only the component matching the running CLI version. The daemon can
start on HTTPS while the download runs and uses the addon on its next start. It
waits for the download when the Home has no HTTPS route.
Session runners and terminal enrollment wait for the addon when they select
Iroh. Finite file transfers and temporary computers wait when they open an Iroh
Machine endpoint. Managed Home HTTPS using a system-store certificate also waits
for the addon before opening the connection. After a failed download, retry when
online or install the addon in machine settings.

Local semantic-memory inference and native voice inference use the signed
`happier-memory-runtime` and `happier-voice-runtime` components. Their first
packaged acquisition requires the release service and Account settings that
permit automatic installation. Source CLI and retained source-bundle voice
inference use the CLI's installed Sherpa dependency through the same resolver.
A validated installed version can be reused offline. Local memory startup does not hold daemon readiness while downloading,
and disabling memory prevents late activation. When `deleteOnDisable` is enabled,
it removes late-written model cache after pending initialization settles. The shared optional-runtime download is not
aborted on behalf of other callers.

The base per-system CLI omits Transformers, Sherpa, Difftastic and the
CLIProxyAPI gateway. Dependencies declared by trusted plugins and SDK packages retain
their own closure. FFmpeg remains in the base CLI because both voice decoding and
browser recording consume it; moving it would make the non-voice recording path
depend on voice installation policy. Voice worker entrypoints, SDK declarations,
public author docs, examples, API and capability references, licenses, and
executable dependency source maps are retained. The public SDK packages'
generated governance records (`api-declarations.md` and `api-surface.json`) are
CI and release inputs. npm packages omit them. The workspace bundler filters
them using the list in
`PUBLIC_SDK_GENERATED_GOVERNANCE_RECORDS` in `packages/cli-common/src/workspaces/index.ts`. The binary
finalizer applies the same list plus the Plugin SDK's release-governance `scripts/`
subtree, atomically removing those entries from each packaged `package.json#files`
inventory first. Target projection
removes foreign ONNX and PTY prebuild directories, preserves the selected native
sidecars and source-built PTY fallbacks, and removes the opposite platform's exact
PTY terminal modules and native source directories. The development CLI no longer
ships ps-list or its fastlist executables: Linux process observations use the TS
procfs census, while macOS and Windows use `process-census` in the existing native
process-custody helper. A missing helper makes the native census unavailable; it
does not fall back to shell process listings. Native helper execution failures
write recognized OS error codes and numeric exit codes to the diagnostic file;
exception messages, paths, arguments and stderr remain excluded. The helper returns typed census rows
with start-generation, OS-principal, CPU and explicitly named memory evidence;
the TS census decoder is the shared reader boundary. Raw own-principal commands,
paths and owner markers remain daemon-private until the ownership projection
redacts authorized Happier rows. Windows owner-held Session/PTY Jobs use the same
shipped helper's one-shot `job-join`; session custody adds no resident helper and
does not enable kill-on-close. Managed-service/finite-PTY custody keeps its existing
holder. See [machine process ownership](cli-architecture.md#machine-processes-03-development)
for holder-death fallback and the one shipped tree terminator.
The binary finalizer consolidates identical physical dependency trees with
matching permission bits. An incoming copy can reuse the next package Node
would resolve when the surviving tree sees the same declared dependencies and
peers. Identical leaf packages can share the root when their dependency
bindings stay the same and previously absent optional dependencies stay absent.
Divergent copies and shadowed versions retain their local placement. SDK
declarations, licenses, and the Babel compiler used by packaged Plugin
authoring remain available in the resulting tree. The binary CLI's root `package-dist`
also drops its unused CJS build and declarations. Declaration maps and incremental
compiler metadata are removed from both the host and isolated components. Host dependency
declarations remain available for plugin authoring; isolated inference components omit their
unused declarations. Executable source maps remain available for Bun and Node diagnostics.
Runtime JSON, JS, licenses, and docs stay.

First-party acquisition reports phases and actual transferred bytes through the
existing system-task events. These samples are presentation data, not install
authority: unknown or malformed samples fall back to the normal task display.
This describes current development source, not a published-release guarantee.

The release verifier checks each optional component's signed checksum envelope and
uses the managed first-party extractor and catalog to validate entrypoints on every
target, including with `--skip-smoke`. Existing archive topology, metadata, and privacy
admission remains in force. Matching hosts also run `difft --version`, import the
Transformers Node entrypoint to construct an ONNX-backed tensor without downloading
a model, and import the Sherpa native entrypoint to verify an inference constructor.
`--skip-smoke` skips these optional executions; the matching base CLI still
has to attest both binary and Node-entrypoint versions, load the native command
catalog through `--help`, and run its isolated
MCP client/server, Sharp, and PTY runtime smoke. The smoke clears `NODE_PATH`, so
repository-hoisted dependencies cannot hide an incomplete archive, and it checks the
stable target-projection invariants, including absence of Transformers, Sherpa, and
the retired embedded voice archive/loader, the unused Claude Agent SDK, and
Windows-only PTY inputs.

Add dependencies to the package that imports them:

- If `packages/protocol` imports a library, add it to `packages/protocol/package.json#dependencies`.
- If `apps/cli` imports a library directly, add it to `apps/cli/package.json#dependencies`.
- Do not mirror protocol-only dependencies into `apps/cli` merely because CLI bundles protocol.

Bundled workspaces are copied into the host package and are not installed by npm as independent workspace packages. The bundler vendors their external runtime dependencies based on each bundled workspace's own `package.json`. When an installed third-party dependency is outside its requester's declared range, vendoring requires the same physical pnpm installation's lockfile to record both an exact override pin and the matching requester dependency edge. Package identity remains mandatory.

## Internal dependency closure

`bundleWorkspacePackagesWithRuntimeDependencies(...)` is the normal host bundling path. The lower-level `vendorBundledPackageRuntimeDependencies(...)` helper vendors external dependencies only and intentionally ignores `@happier-dev/*`; use it only when updating an already-published package tree independently is specifically required.

If a bundled workspace imports another internal workspace at runtime, the host package must also bundle that internal dependency. For example, a host that bundles `@happier-dev/cli-common` may also need `@happier-dev/agents` and `@happier-dev/protocol` if they are in the runtime import closure.

### One module instance for the plugin-shared runtime

Development source bundles borrow installed support from their host checkout.
The source resolver compares the authored importer and host resolutions under
the same import/require conditions. Matching dependencies remain bare imports,
so Node resolves them after an install relayout rather than loading a path baked
into the export. Importer-local dependencies that differ from the host are
bundled into the source graph, including lazy imports; a root-hoisted package
cannot replace a plugin-local dependency. Emitted plugin entries share the
CLI host's package-local lookup tree before falling back to the checkout root.
Native payloads retain their explicit support closure, while external installed
plugins bundle dependencies through the existing plugin authoring owner.

The npm package goes through the same selection as the installer payload (`projectRuntimePackageContents`): one copy of the build in `package-dist`, without the checkout's `dist`; bundled Plugins without their source and declarations, except files their manifest names as resources; and shared dependencies once. The npm package also leaves out `esbuild` and `cbor-extract`, which carry a program for the packing computer: npm installs the CLI's own `esbuild` for each system, and `cbor-x` works without the other.

For public npm publication, the CLI's pkgroll build inlines its bundled internal workspaces into `package-dist`, except `PLUGIN_HOST_SHARED_RUNTIME_PACKAGES` (`apps/cli/scripts/pluginHostSharedRuntimePackages.mjs`: `@happier-dev/plugin-sdk` and `@happier-dev/protocol`). First-party plugin daemon bundles leave the same packages external, and the bundled-plugin generator reads the same list. Host and plugins therefore resolve one module instance of each from the shipped `node_modules` closure. An inlined host copy is a second instance: it duplicates the Protocol schema graph actually admitted by that runtime and gives host and plugin code different schema identities. Owner-level schema deferral reduces unused construction; it does not make duplicate identities safe.

Because these imports stay external, a `package-dist` whose workspace publication lacks an export it imports fails when the daemon links the module, not when pkgroll runs. The canonical build publishes the workspace closure before pkgroll and refuses a mixed closure (`build.mjs`).

In current 0.3 development, native construction emits host, first-party plugin and
child entrypoints together with esbuild's shared ESM chunks. Bun compiles only the
launcher; it imports the physical `package-dist/index.mjs` beside its executable.
The host and plugins therefore use the same physical shared modules instead of
an embedded host copy plus physical plugin copies. The payload carries that ESM
graph and its target support; execution does not require system Node or a package
manager.

The retained source daemon and native guest emit private plugin worker entries
inside the owning plugin package. When a shared chunk imports one of those
modules, the common source build projects a relative ESM forwarder to the
physical entry. The native CLI puts these forwarders in `package-dist/chunks`,
where the CLI dist manifest follows them to their declared plugin package.
Database Workbench uses the physical entry's module URL to resolve and start
its SQLite Worker.

Split CLI builds never bundle a literal `require()` of an ES module source. esbuild
would wrap that module's whole import graph in lazy initializers, and shared
chunks could then read Protocol schemas before they were initialized. Each
lazily required module is declared in `LAZY_SOURCE_ENTRIES`
(`sourceRuntimeEntries.mjs`) and emitted as its own entry under `package-dist/lazy`.
Node loads it on demand, sharing module instances with the rest of the CLI. An
undeclared require fails the build.

### Package names Bun substitutes (0.3 development)

Bun 1.4.4 resolves these bare specifiers to its own builtins even when the
package is installed: `undici`, `ws`, `node-fetch`, `isomorphic-fetch`,
`@vercel/fetch`, `utf-8-validate` and `abort-controller`. `Bun.build` with
`target: 'bun'` keeps the same names as builtin imports, so the Bun-compiled
light server (`buildServerBunBinary.mjs`) gets the builtins too. The native CLI
payload bundles with esbuild, which inlines every one of them, so the shipped
CLI executable runs the declared packages. The pkgroll `package-dist` and
source runs leave bare imports to the runtime, so under Bun they get the builtin.

Bun's `undici` builtin is not a compatible substitute: its `Agent` has no
`close`/`destroy`, and its `fetch`/`request` ignore the dispatcher (socket path,
timeouts, connector). Undici importers therefore name the package's physical
entry, `undici/index.js` (Undici publishes no `exports` map, so Node and bundlers
resolve the same file): `apps/cli/src/utils/loadUndici.ts`, which every CLI
runtime importer uses, `packages/sdk/src/http/undiciHttp.ts`, and the server's
peer-pinned outbound transport `apps/server/sources/app/net/outboundIdentityFetch.ts`
(with the builtin, the light server's fetch skipped the pinned connector and
resolved the hostname itself). Bun's `ws`
builtin matched npm `ws` on the features the CLI uses (custom `createConnection`
over a Unix socket, `unexpected-response`, `maxPayload`, headers); `node-fetch`
reaches Bun's builtin only through `expo-server-sdk`, which is constructed
without an agent.

## Adding a bundled internal workspace to a published package

When introducing a new `packages/<name>` that must ship with a published package:

1. Add it to the published package's `package.json#bundledDependencies`.
2. Add it to that package's `package.json#dependencies` with workspace version `"0.0.0"`.
3. Add it to the package's `scripts/bundleWorkspaceDeps.mjs` bundle list.
4. Update bundling and published-dependency tests.

For `packages/plugin-sdk`, source and integration validation must prove through the canonical governance and consumer fixtures that external consumers resolve only the supported public surface and do not require independently published internal workspaces. Do not create a local archive/install gate for feature completion; release automation owns the archive it publishes.

## Missing `dist` / invalid exports

In 0.3 development, Protocol's export map is generated from its compiled source
inventory by development tooling before workspace capture.
Renamed and directory-index entrypoints are owned by
`packages/protocol/export-aliases.json`; tests, declaration inputs and fixture
support stay private. Run Protocol's `generate:exports` command after adding or
moving a public module, or let local workspace preparation refresh the map before
capture, then commit the resulting map. AUTO prepares the primary checkout's map
on the controller before synchronization. With `--repo`, the executing worker runs
the existing Protocol preparation/verification after dependency bootstrap, so the
controller's selected worktree needs no local install for that preparation.
Workers verify the synchronized map without writing it.
Preparation delegates to the same atomic,
idempotent generator, which requires the development TypeScript tooling. CI and
artifact/package publication verify the committed map without writing. Captured
builds and Metro consume the map without running its writer. The canonical
workspace input inventory includes the alias configuration; explicit builds,
typechecks and `check:exports` reject stale maps.
For automatic publication while authoring source modules, run Protocol's
`generate:exports --watch` development command. It updates the authored manifest
through the same generator and existing watcher/lock owners, before subsequent
capture and Metro consumption. It is never launched from a captured runtime.
The map publishes every public module through one `"./*"` subpath pattern
(source, types and JavaScript targets) plus the explicit aliases; test-like
suffixes (`.test`, `.spec`, `.testkit`, `.test-d`, `.d`) and the few remaining
private files map to `null`. Node re-reads the nearest `package.json` for every
loaded file, so the former enumerated map (3,000+ entries, ~750 KB) cost about
5 ms CPU and 0.6 MB transient memory per Protocol module on Node. Adding a public
module no longer changes the map; adding a private file outside those suffixes
does. Repository resolvers (source runtime, Metro, Vitest) select export keys
through the one Node-precedence matcher in
`packages/cli-common/packageExportMatch.cjs`.

Ordinary published package exports include `dist/**` targets. If `dist` is missing,
public package consumers can fail with invalid-export errors. Native construction
and source QA explicitly select `happier-source` and resolve authored entrypoints
through the shared source owner instead.

Fix by building the workspace, for example:

```bash
pnpm --filter @happier-dev/protocol run build
```

Public package preparation must build missing internal workspace outputs through
the package-build owner. Native source construction must fail on missing authored
inputs rather than preparing or falling back to dist.

In current 0.3 development, package and shared source-bundle publication jointly
acquire their existing leases and compiler admission through the native Stack
owner, rather than queueing a compiler while holding a dist lease or charging a
payload envelope while waiting for that lease. See [testing ownership](testing.md)
for the ordering and inherited-envelope contract.

`hstack auth login` and `hstack stack auth <name> login` dispatch directly to the
auth owner without first publishing Stack's workspace closure. The selected CLI
entrypoint still owns any missing CLI runtime preparation; that preparation
finishes and releases its build leases before importing login/pairing. The
interactive pairing wait does not own a workspace dist lease.

## Bundling sanity checks

In 0.3 development, CLI password crypto imports sodium through
`apps/cli/src/auth/passwordSodium.cjs`. Its literal require selects the package's
public CommonJS export in the source and esbuild graph. Externalizing that
require would let Rollup convert it to an ESM import, selecting sodium 0.7.16's
incomplete ESM export. The canonical CLI pkgroll preparation therefore inlines
this bundled dependency through the same mechanism used for bundled internals,
preserving its working CommonJS export inside the emitted ESM graph. Other
dependencies remain external; in particular, Ink's top-level-await modules
must retain async ESM loading. The canonical CLI binary code builder starts
the emitted `index.mjs` graph through its native launcher.
The physical ESM graph keeps module-URL `createRequire` calls relative to its
payload dependency tree. The focused crypto bundle test runs the self-contained
prebundle away
from repository dependencies and checks the canonical Argon2id/HKDF vector without
building the full CLI or requiring Bun in the unit-test environment. The installed sodium 0.7.16 ESM
wrapper references an absent sibling, so this boundary deliberately uses its
CommonJS export.

The daemon dependency owner test additionally runs canonical pkgroll preparation
and Bun's real resolver, then checks an async ESM dependency and the password KDF
from an isolated bundle without adjacent dependencies. It checks the bundle
failure boundary without building the full CLI or changing production compiler
limits.

When touching bundling or dependencies, run the relevant source-level script and dependency-closure tests. For CLI changes, the check should prove that protocol dependencies are projected under the bundled protocol workspace path, not duplicated at the host root unless the host imports them directly. Feature QA does not produce or install a local release archive.
