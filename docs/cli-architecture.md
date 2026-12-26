# CLI Architecture

## Agent Git identity at native launch (0.3 development)

Retained Agent Sessions and Execution Runs use the requesting Account's
`scmGitIdentity` and the verified Machine custodian decision. At native launch,
the host uses the admitted workspace runner to resolve Git identity once and
applies the result to the final process environment. The same resolver owns the
precedence for SCM commands.

A guest's Git author and committer variables use the launch repository's valid
local or worktree identity, followed by the requester's personal identity if the
repository identity is absent or invalid. With neither identity, the variables
are empty and Git refuses to commit. The guest's overlay stays in effect when
the Agent runs Git in a different repository, where it can override that
repository's configuration. For the Machine custodian, Git handles repository
identity and native fallback directly. The custodian's personal identity supplies
the overlay when configured and there is no valid repository identity.

A Session's Agent keeps running while different people send it messages, so the
launch gives Git settings instead of the four author and committer variables:
the Session person's overlay, then an include of that Session's turn file
(`apps/cli/src/scm/gitTurnIdentity.ts`), both through `GIT_CONFIG_PARAMETERS`.
The daemon writes the file when it admits a turn, before the message reaches the
Agent. It is empty in the Session person's own turns, which therefore behave as
described above. In another person's turn it outranks the repository's own name,
which is usually the owner's, and without a name of that person Git refuses to
commit.

The other person's name comes from their own Settings, with each message and
sealed: `meta.sealedGitIdentityV1` can be opened only by the daemon of the
computer that runs the Session (`packages/protocol/src/scm/sessionGitIdentityV1.ts`,
[Encryption](encryption.md#a-guests-git-name)). The App and `happier session send`
add it in somebody else's Session when Settings have a name, so a name removed
there is gone from the next message on. The daemon opens it with the turn's own
Session, person and message id (`runnerAgentTurnAdmission.ts`) and puts the name
into the turn file, which loses it when the turn ends: a turn the Agent starts by
itself names nobody. With the Agent in another computer or container the end of a
turn is written there without waiting: while that connection hangs, or after the
write failed, a commit the Agent makes by itself can still carry the name. The next
message corrects it or is refused. The name is what the sender says it is; nothing
checks it.

A Session Action that commits names only the Session, person and message its turn was
admitted with (`gitIdentityOfTurn`), never an input of the Agent or of whoever
approves. An Ask keeps the same three, so it can be approved after the turn has
ended. When the commit runs, the SCM owner reads that message again from the Home and
opens its sealed name for this one commit (`apps/cli/src/scm/requesterGitIdentity.ts`).
It does so only for the Machine's own Account. If the message is gone, is another
person's or doesn't open, Git refuses. A Run's launch reads the name from the turn file
(`readGitTurnIdentity`). On another Machine there is no such file, and Git refuses.

The file is in the Happier folder, or on a computer with separate system
users in the shared tools folder, which the Agent's user can enter and only the
daemon's user can write. Where separate users were set up before that folder
existed, the Agent starts without the file and another person's turn is refused
until the setup runs again. Deleting the Session removes the file. A Run keeps
the identity of whoever asked for it from its launch. The file can be read by
this computer's user alone. An isolated Agent is another system user, so there it
is readable by path, in a folder nobody else can list.

An Agent placed in another computer or container gets the same settings, and no
other Git setting of this Machine. The name from Settings isn't among them when
the checkout on this Machine names its own author. Its turn file lies in the Session's own
directory there. After the daemon admits a turn, the runner copies the file over
the Session's relay when it changed since its last copy
(`createSessionTargetGitTurn`). If the copy fails, the turn doesn't start.

When background work ends, some Agents start a turn themselves, and nothing is
admitted for it. Unless that turn has the limits of the Session's own person, the
runner takes every name out of the turn file until the turn ends
(`createGitTurnFile`), so Git refuses to commit. Then the file gets back what it
held, unless another turn was admitted meanwhile. The Agent isn't held up for that
write, nor for its copy to another computer: a commit in the first moment, or while
that connection hangs, can still carry the name that was there. So can one while a
message sent during that turn is being refused.

## Guest Git sign-in (0.3 development)

When a person from another Account works on a Machine, the Git network commands
Happier runs for them use only their own Connected Account for that host, through
the host's repository relay. The Machine owner's Git configuration, credential
helpers and native logins are never used. `selectScmRequesterCustody` in
`apps/cli/src/scm/accountScope.ts` decides custody once per request; Project Open
applies the same rule on the daemon when Agent isolation is off.

A guest with no account for that host, who didn't choose one, can clone or open a
repository the hosting provider reports as public over HTTPS without any sign-in.
The provider's `describeCloneTargets` decides that: without an account, GitHub,
GitLab, Bitbucket and Azure DevOps are asked without a sign-in. A chosen account they don't
have, an account that can't be opened, an account the host refuses, a private
repository and every push end in "authentication required". Happier never retries
without a sign-in. Fetch and pull follow the same rule.

A Session placed on a managed target clones its repository with the account the
start names, or else with the requester's own default account. The installed
Account's default serves only starts of that same Account. Without an account,
a public repository still works.

GitHub Review Prepare uses the Connected Account selected for the pull request
when fetching the approved source from the matching repository over HTTPS.
The host opens that account for the fetch and keeps the credential in the
repository relay. Ordinary Git commands by the Machine custodian may still
use their existing native sign-in.

## The clone or copy an Agent works in (0.3 development)

A Session or Workflow Run that starts with a repository opens it through
`projects.open` with `managedSessionCheckout`. Where the Machine gives Agents
their own user, that user makes the clone, in the person's own workspace folder:
the daemon's folders are closed to it. `resolveAgentCheckout` in
`apps/cli/src/workspaces/activation/openProject.ts` decides this, and the private
checkout guests already use does the work. A clone someone makes by hand stays in
the folder they chose, and a Machine without separate users keeps its clones.

Files copied from the person's other computer, once or kept in sync, go the same
way when their target is the folder the daemon reserved for the Session. The
same reserved name is then used in the person's own workspace folder, and the
Session keeps owning it. The other computer asks with the Account's own sign-in:
its calls reach only the copy that Account opened (or the link it already has),
never another Account's.

The owner's Agent signs in with the account this computer is connected with;
another person's Agent only with their own. The credential stays in the
repository relay. An account is required only when the start names one: a public
repository needs none.

## Project launch environment composition (0.3 development)

`workspaces/projectSetup/projectLaunchEnvironment.ts` owns Project launch inputs.
Project setup preparation passes its captured private input to the existing native
setup launcher. Deliberate Project, Profile and invocation selections override
private declared-name dotenv values and assigned runtime defaults, with invocation
selections winning. The requester secret-reference owner still supplies selected
secrets; private dotenv values never enter review, consent or Action output.

`projectDotenv.ts` reads the selected checkout's `.env`, `.env.development`,
`.env.local` and `.env.development.local` in that order, only on demand. A
preparation retains one private snapshot for declared-name projections; a later
preparation reads fresh bytes. Same-family references never expand the daemon's
ambient environment. These values stay out of review, consent, Action output and
logs. Explicit `.env.example` import exposes optional variable names only.
Declared secrets still require the requester's selected references.

The admitted service launcher calls the SDK `serviceLaunchEnvironments`
contributions once before final native authorization. Already-active contributions
can read their declared names from the same original snapshot. After opt-in and
eligibility, `requestListenerPorts(keys)` assigns contributor-scoped listener
names through the same worktree-port owner and returns its typed result. It
retains ordinary port slots; listener demand alone does not enable `PORT`
defaults. Contributions bind those local listeners inside that call. Their defaults fill absent values; eligible
replacements transform the original value, and conflicting replacement claims
retain that original value. Secret-bound names are excluded. No contribution sees
another's rewritten input. The service supervisor retains contribution cleanup
until its owned process settles. Missing activation or failed preparation leaves
the service usable and reports capture unavailability; launch does not wait for
plugin activation or upstream connectivity.

This development-source implementation has composed PostgreSQL,
daemon and native-launch validation pending; it does not establish release
availability.

The effective Project definition declares the ordinary slot count in
`worktreePorts.slots`. `readProjectWorktreePortSlotsV1` is the shared read owner;
disabled or absent configuration supplies no count. Discovery retains that count
with each opted-in root and the selected launcher snapshot exposes `declaredSlots`.
L8's live feed and Project-file editor expose `worktreePortSlots`; they never infer
it from the retained assignment or named listener ports, and supply no default.

## Unconfirmed SSH transitions (0.3 development)

An unconfirmed SSH transition retains its native failure kind, reason, step and
phase through the approval result and public read, together with any captured
recovery or verified restoration. The CLI result says that SSH access is
unconfirmed and the firewall change may remain installed. The approval UI keeps
its unknown-outcome status; native diagnostics remain in the structured result.
A null saved posture is not proof of an absent firewall or closed SSH. Inspect
and reconcile the owned rules, effective table and boot service through the
Machine's administrator recovery path before a fresh review; an unknown result
does not authorize replay. A failure before the staged callback may have no
returned recovery snapshot. Existing approvals whose details were discarded
cannot recover those details from storage.

Wildcard SSH rules select the address family through their source expression;
the renderer omits redundant `meta nfproto` selectors that nft removes from
its effective listing. The native owner's exact foreign-table refusal remains
in place.

Network review can widen a saved SSH source range. The first native stage
keeps the observed SSH rules. The final stage replaces the source range on
the reviewed external listeners for the selected port. Other listeners keep
their observed rules.

Setup and Network read the Firewall footprint through the same protected
check. Setup records first absence when the check confirms all owned state
is absent. An item with that origin can remove the exact rules it installed,
including the effective table and boot service. A conflicting footprint or
unknown first origin leaves removal unavailable.

Domain setup and private sharing need no saved Network posture and never turn
Happier's firewall on. To review a Machine's first posture, use
`reviewCurrentPosture: true` in the
`machines reachability inspect` Action input to review that Machine's protected
firewall facts. Submit the returned `initialPostureReview.configureInput` for an unchanged first save when
available. If native rules and the effective table disagree,
review itself refuses: administrator or provider-console reconciliation of
the inspected rules, table and service must precede a fresh review. Updating
the renderer prevents recurrence but does not repair an already inconsistent
table, and an unknown approval must not be replayed.

Inspect's unavailable facts about the rules carry that administrator remedy even
when there is no plan to configure; a fact about the computer itself, such as its
open ports, only names what could not be read. The remedy identifies `/etc/happier/firewall/rules.nft`,
the effective `inet happier` table, and
`/etc/systemd/system/happier-firewall.service` with its enabled/running state.
The administrator reconciles them against the intended policy and available
prechange evidence while preserving management access, then runs
`machines.reachability.inspect` with the intended posture again. Configure
requires the resulting fresh reviewed plan; it is not a repair for missing facts.

## Clean image setup (0.3 development)

The existing `machine effect-internal` entry accepts a closed preparation Apply
operand before Account or daemon initialization. This path requires UID0,
the invocation's exact operation id, no installation id, and end-of-input before
observing or changing the image. It compiles the supplied recipe declarations
through the existing native backend and interpreter against the image's actual
filesystem and OS facts. Online Check and Apply requests reject preparation
bases; this operand grants no Machine, Account, enrollment or credential access.

`prepareMachineSetupPreparationV1` selects only a whole, credential-independent
recipe prefix from the supplied catalog. The exact completed prefix can be
recorded as baked setup; the remaining recipes, toolchain and scripts stay on
the ordinary acquire path. Its current source integration still requires a real
catalog caller and a successful provider build before that baked claim is valid.

## Managed bootstrap settlement (0.3 development)

Dedicated daemon account preparation reports `dedicated_identity_unsupported`
when the guest lacks systemd, loginctl, runuser or the running systemd environment.
This local prerequisite refusal happens before payload installation and Home
enrollment. Account preparation failures retain `dedicated_identity_unconfirmed`;
only observed Home transport failures become `home_not_guest_reachable`.

Agent37 native shell failures retain their exit status and output through the
shared bootstrap transport. Agent37, E2B and Maritime use the SDK guest-command
success check before decoding successful prerequisite output, preserving failed
mktemp/bootstrap exits as command failures. Failed prerequisites retain the
existing closed native cause, with exit status and a redacted stderr tail bounded
by the native diagnostic envelope; incomplete output retains its truncation flag.
The managed controller preserves that cause in the operation failure. Truncated
binary envelopes that cannot be recovered remain command failures; malformed
responses retain their provider's `invalid_response`. In 0.3 development,
Agent37 retains each binary envelope in a private guest temporary file. If the
native text response is truncated, it reads the complete envelope in pages of
512 KB, matching the per-stream cap documented in
[Agent37 exec](https://www.agent37.com/docs/agents-api/exec.md) (observed
2026-11-14). It never re-executes the guest command to recover output. Full stderr
therefore reaches the existing redaction owner before diagnostic tail bounding.
The file is removed on completion, with best effort cleanup after failure or
cancellation. E2B returns native byte streams directly. In 0.3 development,
Maritime's agent-box, computer and sandbox text APIs use the SDK shell envelope
to preserve binary output and exit status.
Payload promotion reports
`remote_command_failed` with the exit status and a redacted stderr tail using the
existing command capture budget. Storage exhaustion keeps `remote_storage_full`.

Controllerless Account provisioning checks, options and acquisition from a
stored-session CLI use the matching Account/Home daemon's native runtime through
signed-root ingress. They retain Account placement without inventing a controller
Machine. A named CLI identity does not itself start a daemon. If its matching
daemon is unavailable, the CLI returns `daemon_unavailable`,
`effectAttempted: false`, and `managed_machine_daemon_ingress` details with
guidance to start that identity's daemon and retry. Account row and intent
operations retain their Home HTTP transport.

Session spawn starts the Happier controller in the custodian's accessible cwd.
The admitted Session directory travels through the existing requested-directory
carrier; native Exec passes that directory and the member's home through the
existing UID delegate. The custodian controller never needs to enter a member's
0700 home before that switch. Shared-agent placement uses the same handoff.
Fresh and resumed path Sessions retain `~` home intent until native directory
preparation resolves it under the selected execution identity. Ordinary daemon
placement resolves that intent locally through the same canonical path helper.
Inactive resume compares persisted carriers only when both are absolute; home
intent retains the metadata workspace precedence and the same native resolution.
The folder picker sends typed and saved home intent unchanged, including browse
requests. Native filesystem browsing expands it through the canonical CLI path
helper in the selected filesystem process; Machine home metadata is display data.
Foreign inactive resume recovers the retained requester's Session credential
custody before native launch. A refusal preserves its source-specific launch
detail and closed runtime cause through resume and pending activation; this
credential gate does not decide isolation readiness or conversation availability.
A regular start with no PID retains `SPAWN_NO_PID` and its structured spawn cause,
including the OS code, numeric errno when observed, and final physical spawn cwd.
These diagnostics do not grant launch or retry authority.

Isolation Apply compares the reviewed policy and target native plan. The native
digest binds desired effects, native principal identity (including retained
account UID/GID and home) and whether workspace Git configuration is required,
while the field CAS owns policy comparison. Publishing the
requested enable, a changed user-manager PID or a new workspace tree snapshot
does not change that target. Native owners still check prerequisites, provenance
and each effect before mutation. CHECK/APPLY differences are retained in the
daemon log as field names and hashes; a later re-review also names its stage.
After Apply, one finite native CHECK observes the applied effects. Satisfied
effects proceed through native launch qualification to effective readiness.
An unchanged target that remains pending settles unavailable with its native
required fact and observed cause (such as a starting user manager or stale
manager groups), plus the registered `machines.agentIsolation.preview` repair
that reviews the remaining setup. It does not remain `applying.workspace` or
request a new review merely because a fact is pending. An unavailable CHECK
retains its typed cause. Changed target effects still require review.
For pending traversal, that result names the reviewed ancestor path and whether
its ACL entry or mask denies access. Recovery Preview and status retain the
current native cause; the reviewed plan grants traversal before Apply checks it
again. Internal CHECK and RunAs entry, including successful child termination,
do not initialize Account configuration or reset that grant's ACL mask.
A member setup refusal retains closed native failure, readiness and operation
causes through the Session result. Its remedy consumes the already admitted
Machine role: Use requesters see informational guidance to ask the Machine
manager for separate-user setup; Manage requesters can open the existing
Machine Security page. This presentation neither grants setup authority nor
creates a member repair Action.
A successful member setup followed by failed native launch qualification keeps
the readiness owner's reason instead of claiming member setup is missing. The
existing unavailable status and Session refusal retain the fixed probe's check,
exit code or transport classification, and selected username, UID/GID, home and
cwd. Raw native output and environment values never enter this diagnostic.
These closed diagnostic fields require matching development Protocol, daemon
and UI readers; the inspected 0.2 frontier has neither isolation contract.
Unrelated Machine
metadata publications rebase through field-semantic CAS and do not invalidate
the review. Action admission does not repeat Preview, and Set retains its own
signed effect identity. Security and Sharing keep Review available after a
successor publishes unavailable isolation; Preview supplies the actual native
prerequisite and remedy.
The shared authority presenter exposes separate-user availability as available,
can-turn-on, repairable, or unavailable with a reason. Configured member placement
whose reported readiness is neither effective nor applying is repairable through
the existing Preview → Set flow. Security and Sharing consume that decision;
an unavailable native setup observation does not make a supported platform
unsupported.

Creation-time Agent isolation initializes only an absent policy field. Check now,
an enrolled acquire replay and Retry install preserve any stored isolation policy,
including a later disable or a change to member provisioning. The guest Set owner
settles that completion without native APPLY or requesting Session replacement.

An isolation conflict during first completion does not undo the installed CLI or
stop the enrolled daemon. The bootstrap operation remains failed and retains
the isolation Set refusal in `managedAgentIsolation` details: the reviewed and
current metadata versions and policies. A changed native plan retains those
same facts without copying native paths or setup plans. The person reviews the
Machine's current Agent isolation settings before applying; bootstrap never
retries the effect automatically. Matching, effective isolation already settles
without a Set request.

The portable driver saves `bootstrap.incomplete` through the existing Home
report before guest IO. Typed installation, daemon-start, pairing and enrollment
expiry failures replace it with `bootstrap.<producer code>` and any existing
privacy-projected native cause; raw exception text is never stored. These facts
live in the managed row's durable `observation`, independently of the host's
in-memory operation. Successful enrollment retains its `enrolledMachineId` and
clears the diagnostic. Check now refreshes native facts without replaying guest
setup: an unenrolled guest retains its bootstrap cause; a running guest reports
incomplete when no prior cause exists. A native absence or newer native failure
still takes precedence. This is 0.3 development behavior.

In 0.3 development, the Machine client's acknowledged core RPC registration
publishes daemon-local readiness immediately through the existing lifecycle
lock owner. `daemon status` and `doctor` read that current fact; they need not
wait for the next heartbeat after registration or disconnect. Cached Machine Setup
receivers attach before connection, and this same readiness fact waits for their
registration acknowledgments before managed enrollment dispatches Setup children.
This also applies when the Machine's Sessions role is inactive; optional native
observations still settle independently of readiness. On reconnect, a transient
Machine snapshot failure lets the authenticated socket restore registration.
The daemon waits for a fresh snapshot before unlocking RPC content and
publishing readiness on that connection.

In 0.3 development, optional Account catalog or plugin initialization failures
settle as unavailable diagnostics while the daemon continues to register and
serve its control listener. Reattached connected-service credential reconciliation
runs after registration completes and does not hold daemon readiness. Personal Home
readiness receipts likewise retain authenticated readiness with
`teamsBootstrapStatus: 'teams_unavailable'` when Teams is disabled; authentication,
identity and governance integrity failures still prevent readiness.

Bootstrap retry keeps the retained allocation and reuses the acquisition
driver's shared bootstrap recipe. A durable retry approval with a captured
Machine target returns to that controller, including from a public approval
projection. The controller performs ordinary replay admission and owns the
new operation; choosing its location grants no authority. Retry failures use
the same durable bootstrap observations described above. An admitted retained
native retry waits for daemon registration within its operation's cancellation
lifecycle, without the standalone setup cutoff. Initial enrollment continues to
supply its remaining pairing lifetime; callers without a containing operation
keep the standalone readiness timeout. A retained native payload update installs
the promoted CLI and explicitly restarts its existing daemon through the process
or service lifecycle owner before waiting for registration. A healthy daemon,
unchanged service definition or matching CLI version does not prove that its
running process adopted the promoted payload. Native boot recovery continues to
reuse its retained installation without another install or pairing. In 0.3
development, initial remote enrollment and retained native updates share the
remote daemon lifecycle selector. If service installation's existing preflight
reports `service_manager_unavailable` with `preflight`/`unavailable`, setup uses
the daemon process lifecycle instead. Other install/start failures remain fatal;
bootstrap progress identifies service installation before readiness verification.
For initial dedicated-user enrollment, service installation activates the unit
and the controller then waits for Home to acknowledge machine control. This
avoids restarting a daemon that is still completing its first registration.

Approval replay in 0.3 development retains the credentialed executor's captured
Account and Home. A mutable default profile cannot replace that identity: the
installed daemon supplies its existing credential holder to replay and nested
effects, including registry plugin-source projection. The replay selector accepts
refreshed credentials only for the same Account. Unavailable custody or a mismatch with authenticated ingress returns
`account_mismatch` before reading the approval or attempting an effect, with a
remedy to sign in to the recorded origin profile and retry the same approval.
This uses the existing in-memory holder and credential files, without another
credential store or automatic Account switch.

Admitted deployment roots retain their exact signed request envelope through
daemon ingress and private approval-origin capture. Mint decides child-dispatch
eligibility once from the root and preparation admission and seals
`deploymentChildRoot: true` on the execution binding. Ingress, approval origins
and dispatch consume that fact; preview and apply without deploy intent do not
acquire it. Mint also seals the root's reviewed child plan from the declared
table, and a reviewed child is admitted only on an exact entry of it. Native child transport still verifies the requester, reviewed child
input and the root's Environment and exact request path. Once a receipt accepts
the root, signed controller calls use its captured custody rather than repeating
requester eligibility and Machine admission. Daemon work retains its local abort
signal across credential-file changes and uses the receipt's admitted placement;
activation retains the approved-basis comparison for encrypted content.
Native deployment children receive installed Account material from the owning
`ApiClient`'s captured credential holder and are unavailable when that holder is
absent. Operation snapshot publication separately checks current Account custody
before publishing private state.
Accepted Environment and receipt reads carry the verifier's exact read scope to
the Source owner instead of repeating Team membership checks. Artifact recipients
and current content heads retain their existing disclosure checks; acceptance
does not grant access to newly changed content.

Agent isolation is an optional enrollment capability. An unavailable isolation
preview does not fail acquisition or retained bootstrap retry. The guest publishes
its typed unavailable status and prerequisite reason through the existing Machine
daemon-state owner; the controller preserves that same closed cause when reporting
an isolation failure. Native recovery payloads are excluded. Authentication,
admission and unknown failures still fail the operation.

During managed enrollment, isolation Set's admission preview retains the signed
Set effect on its exact Machine installation. It is a read within that admission,
not another independently authorized Action. Home admits the retained creation's
exact guest and controller scope; the receiver verifies the signed child input
and consumes that admission without reading private enrollment policy from Home.
In current 0.3 development, a managed creation child restores its declared parent
review from the installation-sealed invocation. The controller custodian may differ
from the requester; the receiver consumes their admitted bindings without another
published Machine custody lookup. For a Session-originated Acquire, the guest
uses its installed Account credentials to apply reviewed enrollment policy only
when Home resolves their profile to the signed requester Account. Undeclared
child policy still uses ordinary guest approval, with the requester's existing
replay credential custody.
Enrollment copies the ready preview's metadata version into Set, including a new Machine's
version zero. Stale versions settle as a conflict before approval.

Preparation refusals before native CHECK carry `status.prerequisite` with a
closed `reason` and `requiredFact`, plus a concrete `remedy`. The intent owner
distinguishes an unavailable workspace census from a valid empty one and reports
filesystem inspection failures without publishing paths or OS error text.

## Typed Machine firewall effects (0.3 development)

The Machine setup interpreter in `packages/cli-common/src/machineSetup` owns
protected file publication and the native firewall. Connector-token grants are
root-only files: literal root owner/group, mode 0600, and root-owned ancestors
without group/world write or symlinks. Metadata checks precede target-content
reads and grant materialization. Portable non-secret recipe files retain their
declared ownership contract. The originating daemon identity comes from P10;
a root daemon cannot satisfy isolation from root-owned files.

The firewall persists only `/etc/happier/firewall/rules.nft` and the independent
`happier-firewall.service`. Its boot command is the trusted system executable
`/usr/sbin/nft -f /etc/happier/firewall/rules.nft`, not an updateable Happier
helper. The native owner confines the candidate to `table inet happier`, rejects
includes before native validation, validates and activates the same candidate,
and checks persistence, effective owned-table state and boot enablement. Native
syntax remains nft's responsibility. Unsupported or failed observations never
establish a closed posture.

Native SSH observation includes systemd socket activation before `sshd` starts.
For PID 1 listeners, it joins the actual socket address to its activated service
and verifies that service's protected `sshd` executable. It does not infer SSH
from port 22 or a unit name. Unreadable activation facts remain unavailable.

Adding a Domain or a private share never turns Happier's firewall on. The firewall
is on when its saved rules exist and its service is enabled or the `inet happier`
table is loaded; it is off without saved rules, and after someone disabled the
service and removed the table. The daemon asks this without root first, so a
firewall that is off never asks for administrator access. The root helper asks the
same owner again inside its one CHECK and answers a `preserveSsh` intent with no
plans, before SSH, Caddy or private-network facts are read. Only the Firewall recipe
turns it on. The recipe keeps live SSH and the addresses Happier's Caddy
already serves; it refuses with `caddyFirewall` when it cannot read them. While the
table is absent it also takes the private shares that Happier's deployments serve
now, instead of the saved ones. The daemon reads them in `captureMachineFirewallScope`
and sends them with the step, and each share keeps its Environment, so that the next
deploy or removal replaces it.

The port of a Home on this computer stays open at every address. The daemon sends
the ports of the Home it uses; root keeps those that a program here listens on, and
every port of a running `happier-server`. No name is looked up. Ports that Happier's
own Caddy serves are left to its addresses. The kept ports are saved in the rules
(`# happier-kept-ports`), so a later deploy or another daemon does not drop them.
They are cleared by removing the firewall and turning it on again.

The UDP port of a WireGuard interface is kept and saved the same way, because
someone may be connected through that tunnel. The kernel holds it, not a program,
so while a WireGuard interface exists every UDP port without a program counts as
its port, unless another tunnel interface names the port as its own.

SSH is recognised by the listening program, or by the service that a systemd socket
starts, including one service per connection (`Accept=yes`). When no listener is
recognised, the port of an SSH connection that is open now counts as SSH. Another
listener whose program can't be read, such as a kernel file share, does not stop the review.
When SSH answers at every address and from everywhere, its port is also kept (`ssh` in the
kept-ports line), so it stays open on a network that the computer joins later. Every apply
works these ports out again from the current listeners. A `retainSsh` intent that closes or
limits SSH takes them all out in its final stage. A scope that is already
narrower is never widened by applying the recipe again.

Setup applies a firewall plan after its other plans and through the same
`executeRetainedSshTransition` as deploys and the Network page: apply, ask the Home
whether it still reaches this daemon, then keep or undo. A daemon that is not reached
returns `required_fact_unavailable` with the restoration. With Ask, one password covers
both parts.

The table also lets a DHCPv6 server's answer in (from the local network, to port 546). The
question goes to a group address, so the answer is not an established connection.

Domain Caddy reconciliation uses `preserveSsh`: both firewall stages preserve
the observed SSH addresses, ports, interfaces and accepted source ranges.
A first Domain can pass through a firewall that is on before any reachability posture has
been saved. Reconciliation leaves the stored posture alone. Only an explicitly reviewed
`retainSsh` posture-transition intent may remove those allows or ensure a declared new endpoint.
The broad host/Docker closure from Plan 21 remains in effect for undeclared
ingress; foreign tables are preserved. Domain setup does not authorize closing
an existing management path.

The Network public-SSH switch and `machines.reachability.configure` posture
input retain their explicit close choice. Inspect binds the actual SSH facts,
setup revision, Docker impact identities and all configured owned Caddy
publications (including a stopped container) into the review. Configure rebuilds
that basis before its one native admission, then executes the existing
`retainSsh` transaction: retain SSH in A, verify Home-routed daemon ACK and native
enforcement in both stages, and write posture only after FINAL verification.
Existing Domain permits survive; unavailable private scope refuses the change.
Without confirmed independent recovery, the review warns that Happier may be
the only management path and offers Keep SSH open. It consumes the reviewed
native close intent even when saved metadata already declares SSH closed.
Posture saves that need no native transition remain metadata writes. While Happier's
firewall is off, a closed choice is saved with `saved_not_enforced` and
`nextStep: 'apply_firewall_recipe'`; the Network page leads to Machine setup instead
of offering Close SSH. Opening a
changed saved SSH posture remains unsupported rather than reporting a native
effect it did not apply.

`runElevatedMachineFirewallPlans` uses P10's existing installed root entry and
the original reviewed `plans[]`. Stage A and FINAL share one elevated invocation;
indexed private control frames cannot substitute later plans. The interpreter
keeps the original undo through caller verification and posture CAS. Failure,
cancellation or closed input unwinds FINAL then A; only final commit releases
the complete undo stack. Ordinary typed firewall Apply verifies and commits
without leaving a retained stage. P21 owns the actual posture transition and
reachability verification, not this native port.

The staged caller can verify the current native firewall through the same
installed root invocation before committing its posture transition. P21 owns
reviewed rules, interface/source-range/posture facts and reachability; the native
interpreter applies the exact reviewed steps and retains their undo until
settlement. Recipe declarations do not include the unused `portRequirement`
vocabulary or a separate port-to-firewall renderer. The P21 caller and live
Linux reboot/Docker qualification remain separate integration boundaries.

In 0.3 development source, interactive turn silence produces a file-only notice
through the host-owned [turn lifecycle observer](runtime-core.md#session-and-turn-lifecycle).
The linked contract owns its native-ingress classification, default interval,
disable setting and resource lifetime; it authorizes no automatic recovery.

This document describes the Happier CLI (`apps/cli`) and its daemon. The CLI is both an interactive tool and a background session manager that keeps machine state in sync with the server.

## Managed Linux Computer desktop (0.3 development)

The existing Computer route owner starts one desktop on demand when Linux has no
resolved X11 or Wayland display. The `virtual-display` Machine recipe supplies
Xvfb, Openbox, AT-SPI, D-Bus and GLib tools; discovery resolves these installed
executables without installing software. Missing prerequisites settle as
`computer_display_unavailable` with the recipe name.

Xvfb chooses a free display through `-displayfd` with TCP disabled. A private
session D-Bus and runtime/config directory enable accessibility; a small window
manager is required and starts in that session. List and select use this display as an ordinary Computer target,
including its explicit display id. Apps must target that display deliberately:
Agent shells do not inherit `DISPLAY` or the private bus environment. The desktop
survives Session closure and ends with daemon disposal, including its D-Bus
activation children. Restarting the daemon loses its windows. Existing displays,
Windows and macOS retain their current paths.

Computer selection belongs to a typed Session or Machine-person source in the same capture
registry. A person can open Computer on a Machine without starting an agent Session; the
existing owner/Manage route or guest personal-desktop route derives the person from verified
RPC admission. Capture, stream and native input use the same source. Session closure retires
only Session-owned selections. A Machine-person selection lasts until Stop sharing or daemon
disposal, and a still capture returns an ephemeral inline PNG without a Session media record.

Use guests get a separate Linux bot desktop per person, Home and Machine
installation, even when placement uses a shared OS user. The Computer route
consumes the existing requester identity and execution placement owners; its
private `computer-effect` child runs the same desktop and driver owners through
authorized Exec/native preparation. Member placement runs as that person's
`hpm-` user, with the X cookie under their private runtime folder. Other Linux
placements still create separate Xvfb, D-Bus, WM and cookie instances. Guest
requests through Happier's Computer controls cannot select the custodian's real
display or another person's desktop. These controls do not restrict OS display
access: in fallback mode, a guest's Agent runs as you and can do anything you can
do on this Machine, including seeing your screen.
The raw person-facing Computer RPC remains Manage-only; the scoped personal RPC
admits Use and delegates target scope to this same route owner. macOS and Windows
guest requests return `computer_display_unavailable`. Desktop lifetime remains
daemon-owned; closing a Session retires its drivers without stopping the desktop.
The existing live-stream mint consumes an installation-signed admission for the
guest's exact personal capture-source occurrence. The actor can view that admitted
source through the existing relay and shared-Machine cipher; owner displays and
other people's sources cannot supply that admission. Capture retirement still
ends the stream through the existing source lifecycle.

Linux X11 input checks OS grants once per native driver connection; native input
still enforces the OS boundary, capture-bound geometry stays checked, and explicit
permission/status reads stay fresh. Reselection opens a new connection.

Standing Session/turn ownership is documented in [runtime core](runtime-core.md); declaration, activation and projection ownership is in [plugin platform and SDK](plugin-platform.md). Those pages describe the current 0.3 development source rather than release readiness.

In 0.3 development, automatic Guard stops re-admit the selected target and current policy before
the native stop; an unrelated inventory edge wakes the loop without vetoing an
otherwise eligible due stop.

## Claude pool launch settings (0.3 development)

Claude's existing plugin launch-settings overlay merges `autoContinueAtUsageLimit: false`
for connected-account pool launches. The pool's optional
`claudeCodeAutoContinueAtUsageLimit: true` preference instead lets Claude wait and
continue when its native limit resets. Absence keeps Happier-managed recovery.
The plugin reads the existing admitted selection environment before subprocess
isolation strips its metadata, and merges the preference with permission, hook,
and ultracode settings through `resolveClaudeLaunchSettingsOverlayArgs`.

Native terminal, unified terminal, SDK queries and resumed local terminal launches
consume that same owner. The setting applies to newly launched Claude processes;
individual connected accounts and native login keep their normal behavior. It
does not rewrite shared Claude settings. The data-only Claude UI declaration
renders the optional pool control through the qualified pool's existing policy
mutation owner. Qualified pool readers use the stored-read policy projection,
which drops unknown additive policy fields for predecessor readers.

## Usage-limit recovery (0.3 development)

Claude's plugin-owned usage mapper reads structured reset timing from
`apiErrorParams.rate_limit_info` and `quotaLimits`, converts epoch seconds to
milliseconds, and carries the allowance identity into failure classification.
An explicit usage-limit rejection remains a usage limit even when utilization
is below 100 percent. Claude's request owner captures credential provenance before
issuing a request. Native credential files supply their own account provenance. For
an environment-only launch, Happier uses the admitted account and revision carried
with the materialized token. Its transcript owner separately reads
`credential_org` attachments; a failure uses the latest organization observation
at or before its timestamp. Intake resolves that organization through pool-member
credential identity. Unknown, ambiguous or contradictory evidence remains
unattributed and produces a default local warning; recovery cannot exhaust a
guessed member. Organization evidence alone establishes neither a credential
revision nor a pool generation.

Fresh group-bound observations use the strict public SDK
`connected-account-identity-observed` event and the existing admitted runtime
daemon service channel. The daemon checks the current runner, qualified service,
native session and requester context before resolving the account. Historical
replay and profile-only observations do not publish live account changes. Failed
delivery produces a default warning; it does not alter failed-request identity.
Observation delivery preserves observation order independently of transcript
durability and checkpoints. Retiring the loop cancels its pending observations.

The failed request's classification stays separate from the recovery intent's
pending or adopted target. Report replay and scheduled retries retain that source;
current registration can authorize recovery without replacing an issued tuple.
Session group metadata carries optional `appliedProfileId` for the observed
account. Session labels retain the pool name and show that account when available;
`profileId` keeps its fallback meaning and the pool's active member remains desired
state. Auth-choice writes omit the observation.

Accepted live qualified quota polls reconcile persisted member blockers through
the existing positive-evidence owner. Evidence must be fresh, identify the failed
allowance and follow the group's policy cooldown. Passive hydration and pre-turn
quota reads do not perform this persisted clear.

On this Machine, a fresh live observation that restores headroom can wake a local
usage-limit wait before its scheduled reset. Native and directly selected account
waits use a provider check with the Session's own launch credentials. Group waits
use the existing group recovery policy for the failed account, organization,
allowance and generation. Passive hydration leaves the recovery schedule alone.

Codex app-server 0.162.1 was observed to omit account and organization identity
from turn/error events. Current-account and quota reads describe the current
account. The 0.3 request owner captures accepted auth after asynchronous
request preparation; an in-turn auth change invalidates attribution until the next
request rather than restoring a previous account's proof.

In 0.3 development, the Machine custodian can approve a saved reset for the
current usage-limit issue in an active or stopped Codex app-server Session using
its native ChatGPT login. The plugin uses the Session's admitted native home and
the existing Codex credit client. Retries reuse one redeem ID per native account
and exhausted limit window. The plugin needs the absolute reset time of each
exhausted window to identify the latest one. When one is missing, the plugin
refuses before calling the credit provider. The redeem key rounds that time to
the nearest five minutes. Recovery timing and display use the original time.
If the provider receipt is lost, the spend outcome is unknown. A Connected
Account reset goes through `connectedServices.quota.reset` and its quota coordinator.

Standard account-switch continuations use neutral resume
text; only continuations after a reset claim that limits are lifted. Custom
resume text and disabled continuation retain their existing behavior.

The host Session lifecycle is the accepted-failure reporting owner for user and
provider-started turns. The runner sends sanitized evidence directly to the
local daemon. If delivery fails, the runner reports again on the next failure.
Daemon source authorization decides whether a tracked Connected Account binding
permits recovery. An unattributed provider-started failure may
select its registered pool, but it cannot identify a failed member. The switch
pipeline preserves that null attribution and never persists a limiter for an
unproven member. Pool wait projections likewise permit a null profile.

With no Connected Account binding, intake returns `not_applicable` before
allocating a runtime-auth recovery attempt. Ordinary native-login waits stay
with the Session controller.
Ordinary Session waits schedule only a reported reset or retry-after deadline.
A credential shared by a Team names no reset in its own answer; the wait takes
the reset from the share's quota, unless its owner hides that quota.
Unknown timing and unavailable readiness remain held for an actual recovery
edge or an explicit Check now, without polling feature configuration. Check now
has no additional host throttle, and cancellation stays attached to the exact
intent until supersession or explicit rearming. Runtime-auth recovery retains
its separately owned quota backoff. A newer accepted failure replaces an older
wait through the canonical usage-limit metadata merge; the presence of an older
daemon attempt alone cannot suppress it.

Everybody who may read a Session learns that it waits. `projectSessionSharedMetadataV1` derives
`usageLimitWaitV1` from the owner's `sessionUsageLimitRecoveryV1` on every owner write: the status,
the reset and next-check times, the attempt count and the identity an exact Cancel names. The account,
its pool, a check's error and the resume choice stay in the owner metadata. A wait that is cancelled or
used up leaves the shared metadata. A retry from a daemon that still spelled the account in its id, 0.2 included, stays with
the owner until it ends. `readSessionUsageLimitWaitFromMetadata` is its one reader.

The Home keeps one `SessionUsageLimitWait` row per Session, written with the owner
metadata tuple. While it is armed and a check is due, Pending materialization
claims only explicit `send_now` and `steer_now` input for the Session's own queue
and defers the rest with `waiting_for_quota_reset`. The reset continuation is `send_now`, so it passes
an armed wait; when input is already queued, the Home suppresses the continuation,
the recovery settles as cancelled and the cleared wait releases that input. A
blocked message doesn't count here: the end of the wait doesn't release it, so the
continuation is stored and goes out before it, and the message stays blocked.
Archive and Machine removal clear the row, the latter only for Sessions whose
committed placement is that Machine. An archived Session's row cannot be armed
again by a late owner write. A Session account switch cancels the old account's
wait in the same metadata write, and the continuation after the switch takes that
wait's fingerprint and resume prompt mode. If that continuation can't be sent, the
switch still succeeds with a warning. A suppressed continuation for an inactive
Session arms the start of the first queued input that its sender may still start.
With resume prompts off, the daemon asks for only that start
(`queued_user_input_only`), which stores no input of its own.
Queued input that waits for the Session's helpers (`after_runtime_idle`, helpers still active) starts nothing,
so the daemon then sends the continuation without that condition: the stopped turn goes on and the queue keeps waiting.
`sendSessionContinuationMessage` decides this once for account switches and resets.
A wait run by a connected account's own recovery is projected the same way; every
settlement of that recovery wakes the delivery that writes its end to the Home. A
recovery that its computer no longer has, or that was superseded, ends its wait
through `settleLostRuntimeAuthUsageLimitWait`, at the latest on reconnect.
`doesUsageLimitWaitHoldMessagesV1` decides
whether the wait holds input: after a failed check nothing is due that could end
it, so it stays visible but holds nothing.

A runner that holds only the Session key can't write this wait. It sends the wait
its limit started, and the new turn that ends one, to its daemon as the
`usageLimitRecovery` owner runtime fact. The daemon compares the turn with the one
Home accepted, writes with the Session Account's custody and schedules the check.
Enable, Cancel and Check now for such a live Session go to the daemon:
`ownsProtectedSessionUsageLimitRecovery` names it as the owner there, and the
runner answers `unsupported_session_runtime_method`.

Registered Session `check_now` controls route a current daemon-owned intent to
the Machine's existing recovery endpoint, including for active Sessions. The
current failure fingerprint qualifies that route; a superseded attempt cannot
capture a new failure's check. An unavailable daemon check retains its custody
instead of starting another provider-local scheduler. The wait of one connected
account asks that account at every check, by the person, a new limit reading or
the timer, so a token refresh in between doesn't end it.
`ConnectedServiceQuotasCoordinator.checkAccountLimit` answers with a fresh usage
reading, for every Agent, and only while the Session's latest failed turn still
waits and the Session isn't archived. Before the reset the wait continues only when
that limit and the account's other limits are free. A limit of one model counts only
when it stopped the turn. While a limit is used up, after a temporary error, or while
the daemon can't read accounts yet, the wait keeps its reset time, or asks again
after the unknown-reset backoff. Some accounts give no usage reading, or their
sign-in isn't allowed to read usage: their wait goes on at the reset, and without a
reset time the next backoff check tries the turn once. The wait ends with the
reconnect answer only when the refresh owner settled the refused sign-in; a refresh
that failed for now, or that another process holds, leaves it waiting.

After local daemon-state publication, runtime-auth recovery re-arms persisted
deadlines and initial in-band attempts restored from a previous process. Initial
attempts created in the current process stay with their live in-band owner.
Replacement keeps the same durable attempt and continuation identity. Startup
also drains failure reports in process through the HTTP route's same
authorization, intake and report-ID custody. Machine bootstrap likewise re-arms
inactive usage-limit waits after installing their runners. Hydration only arms
the existing durable timers; recovery never runs synchronously during it.
The inactive recovery owner spaces automatic probe admissions on each daemon by
native service, connected profile, or connected group. A saved native wait
without a service id uses the agent id from its issue fingerprint. The durable
scheduler carries the delay on its existing retry timer. Explicit Check now and
Resume controls use their direct paths.

A scheduler retry for an inactive failed pool member observes the current
member's quota through the existing probe owner without selecting another
account or attributing the old failure to it. Unavailable quota proof retains
the wait through the existing unknown-quota backoff, extended to a later retry
boundary supplied by the qualified quota owner. Per-profile probes and scheduled
polling honor that owner's provider-directed backoff. The quota owner makes the
final admission decision synchronously at the provider quota callback, after
awaited source initialization and credential/currentness work; a concurrent
Retry-After suppresses a prepared provider call. An explicit quota-refresh request
still passes current credential/source admission and publishes an
`error_last_known_good` deferred outcome with the existing retry boundary, without
provider HTTP or extending backoff. Ordinary scheduled work remains deferred.
The outcome retains the last provider observation and meters; a failed attempt's
diagnostic time settles the request independently of provider freshness.
Confirmed resets retain the existing transient-backoff bypass and still honor
provider-directed backoff. Observing another member
does not inherit the probed member's boundary. Fresh exhaustion waits on
the current member's own evidence. A different current member never inherits
the failed member's reset or prior wait. Continuation requires
exact runtime adoption through the generation consumer and carries its actual
settled target, including a redirected newer generation. Both settlement paths
enter the provider-proof wait; provider activity still owns recovery success.
Initial intake and replacement replay use one durable continuation origin.
Quota-reset receipts and fresh quota snapshots establish eligibility only; they
do not change the target-based continuation identity. A late in-band report
against an already-adopted successor returns superseded without authoring,
including when the report omits its generation. Only an admitted scheduler
recovery can continue that interrupted work on the current group.

The daemon starts quota hydration at startup. A Home read timeout leaves
activation pending until Machine reconnect or a live inventory change. Other
transient Home failures can also retry on the existing quota cadence. A Home
retry delay takes precedence over these wakes. Sign-in refusals and unreadable
account or pool inventory end startup activation.
Requester background hydration starts when the requester's bound Session has a
live quota target. Bound credential refresh continues while quota hydrates.
In-band work and manual recovery keep their own admission.

Quota observations retain their source's `staleAfterMs` through Pool selection
and lifecycle projection. The daemon polls a qualified account every freshness
interval (`DEFAULT_CONNECTED_SERVICE_QUOTA_FRESHNESS_MS`) and publishes each polled
reading with twice that window, starting the replacement one interval before the
deadline: a reading reads as old only after a refresh was missed, never while its
on-time replacement is in flight. Spawn and daemon startup do not impose a second
freshness ceiling. A Pool's deliberate pre-turn probe preference may request
an earlier observation without shortening the retained observation's validity.
In 0.3 development, the read-only qualified Pool selector reads shared windows
through the same recipient quota grant and freshness as Team Services. The
existing `usage.query` Action and Plans can request those windows for the
admitted members. Each row has the share's remaining percentage, window and
provider reset when available. Team shares disclose percentages without
absolute caps. Plans shows a member count when any member lacks a comparable
measured cap, and computes a pooled percentage only from a complete cohort.
The Plans view uses the selector's pick for its next-account line.
A same-account credential refresh retains the authorized group generation in
the continuation identity, including on replacement replay.
Same-account quota fan-out reads effective Pool bindings from the runtime
registry for both the reporting Session and its siblings. Exact application
adoption updates those bindings even when launch selections were absent or
older. A provider-observed account change alone leaves its applied generation
unknown; launch selections cannot restore that proof. Shared-surface candidate
proof excludes unknown or mismatched generations and retains the live
credential-surface probe. A captured failed generation remains the comparison
basis when the reporting Session has since advanced. Committed Pool convergence
remains with the existing generation consumer, independent of candidate count.
Pending admission protects newer consumed user work, while a delayed projection
of the same failed turn remains retryable until its failure is visible.

The revision recovery awaits comes from exact recipient application proof when
available, otherwise from the credential actually materialized and handed to
that recipient. A handed target does not establish provider adoption: restart
and weaker account verification still require later provider activity. Pool
observations and commit revisions cannot substitute for either fact. If neither
fact is available, the target stays unproven until the existing retry and
recipient-settlement path reconstructs it; a null revision never matches any
activity as a wildcard. Restart completion currently carries process identity,
not the replacement's credential selection. Its pre-restart staged revision is
therefore not returned as a handed target: replacement launch resolves credentials
again, and recovery reconstructs its target through retry and registration.

After successful Codex work, the native runtime re-reads a previously
`usageLimited` goal and reactivates it through the same status-only setter used
by Goal controls. The native objective, budget and accumulated counters remain
intact. A fresh Pause, Complete or Clear is authoritative; failed or interrupted
work cannot reactivate the goal. This is development-source behavior, not a
release-availability claim.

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

In 0.3 development, local daemon state/listener publication and Machine-control
RPC readiness are separate milestones. `ApiMachineClient` registers handlers
after any required reconnect content refresh, without waiting for connection-owned
Account identity warming. Registration does not grant execution authority:
existing request admission and currentness checks remain in place. The running
publication still requires core registration acknowledgements, current operation
capabilities and successful daemon-state publication. The server's existing
packet-admission owner holds early packets until its handlers and admission are
ready; the client does not add another handshake or readiness owner.

Memory initialization is a separate readiness boundary in current 0.3 development.
Daemon composition obtains the Memory worker handle, binds deletion/revocation/
reset consumers, and connects without joining Memory's settings read or indexer
process and policy initialization. The Memory owner retains that work in its
existing serialized settings operation. Memory RPCs, including status and
settings reads, wait for that operation; they do not report disabled or ready state
before admission. Pre-ready purges join the same queue immediately, ahead of waiting
readers; admission failure remains visible until an explicit settings recovery
succeeds. A failed authoritative withdrawal stays blocking until its replay
succeeds; unrelated changes or settings reload cannot clear it. Searchable indexes
still require retained-access and archive-policy qualification. Shutdown cancels
and joins the worker's work before releasing its process and observations.

When the daemon admits an exact Session for indexing, it forwards the Session's
wrapping inputs with that observation on its existing local Memory process
channel. The indexer opens them with its scoped credentials and can skip a
duplicate Session detail read. When inputs are missing or cannot be opened,
the existing indexer read path resolves current material. V1 metadata tuple
commits also publish a Memory locality proof when the owner envelope is
unchanged, allowing the existing cursor consumer to reuse its prior admission.
The daemon requests unresolved eligibility in batches from the Account change
page. It uses the runtime snapshot projection for the Session inputs the
Memory worker consumes. The worker's existing idle scheduler runs these
observations when the daemon has no admitted launch in flight. A launch cancels
an active eligibility read and its settlement wakes the scheduler. A deferral
that lasts a full Session birth Action budget logs a warning once. Memory records
the affected Session IDs in its existing durable unapplied record before
acknowledging the page. The shared Account cursor can advance while Memory
waits. Later deletion and revocation pages continue to purge retained rows, and
an interrupted Memory observation resumes by rechecking exact Session authority.

For deep indexing, a local Session host can hand off decrypted append rows after
Home acknowledges their commit. The daemon accepts them over its authenticated
loopback channel from the tracked host for a Session the Memory worker has
already admitted for its Account. The rows are held in memory and consumed with
the existing Account change observation. When they cover the incremental read
through the observed frontier, the indexer uses them directly. A gap or an
Account wake that arrives before the batch uses the existing Home read
immediately. A live Account change can also prove that its transcript tail has no
rows eligible for a Memory page. The indexer checks that tail without a page read
once it has accounted for every preceding sequence. Missing proofs and reconnect
recovery use the Home read. Initial snapshots and transcript revisions still
resolve through their existing owners. Snapshot reads and transcript revisions use their existing paths.

In 0.3 development, `persistence.ts` stores observed Home state in
`server-profile-observations.json` beneath the CLI home, keyed by profile ID.
Profile reads and CLI bootstrap project saved descriptors and inferred Tailscale
Serve routes. Exact and advisory descriptors retain their original authority.
Profile APIs and diagnostics read `lastUsedAt` from the same observation record.
Selecting an already-selected Home updates usage without publishing settings or
changing the profile's `updatedAt`. Deliberate edits and active selection remain
in settings. The persistence owner imports the 0.2 usage timestamp and any
older 0.3 descriptor before the next settings write retires those fields.
Removing a profile removes its observations.

In 0.3 development, the CLI Machine identity owner stores the local registration
in `servers/<profile-id>/machine-registration.json`, beside that Home's credential
file. The record holds the allocated ID, Account bindings, last observed Account,
Home confirmation, and any pending replacement candidate. Commands, daemon
startup, and Workflow Run publishing read the same Account-scoped registration.
On upgrade, the CLI transfers the released 0.2 fields from settings before any
settings write can retire them. An existing registration file, including an
explicitly cleared record, takes precedence.

In 0.3 development, `persistence.ts` owns the local Account changes-feed
checkpoint in `changes-cursors.json` beneath the CLI home, keyed by server and
Account. Cursor acknowledgements atomically replace that file only when progress
changes; they do not rewrite `settings.json`. Machine catch-up advances its
in-memory cursor per fully materialized page and checkpoints once at operation
exit, including the last complete page on failure or cancellation. A crash before
publication resumes from the previous checkpoint and replays those invalidations.
Follower and requester recovery cursors stay in memory and do not advance the
Machine checkpoint. Machine catch-up requests only its consumed change kinds
through the shared server query owner, retaining Session/share transcript hints,
access witnesses and durable removals. Older servers may ignore the optional
selector and return the ordinary feed; the client still consumes that response.
Equal acknowledged live wakes retain their zero-read path; a physical reconnect
re-establishes currentness. Connect/reconnect recovery (the connected-services
reconcile and the reconnect Machine snapshot fallback) runs once per transport:
when the feed read then fails, the retry owner retries only the feed, with the
cursor unadvanced and reconnect page semantics retained; the next transport
recovers again. Logout clears the selected server's
checkpoint, profile adoption copies it through the same owner, and diagnostics
read the checkpoint directly. The first access imports 0.2 cursor fields from
settings when the checkpoint file is absent. Settings publications preserve that
import before removing the legacy fields; an empty checkpoint prevents a cleared
cursor from being imported again.

The 0.3 controller-Agent workspace tool contract uses the retained Session
recipe to select the exact managed WorkspaceSource. Path admission and
repository checkpoints use facts from that source. The workspace shell
requires an approved Action from the originating controller-mode Session. It
runs through the target holder, uses the caller's cancellation, and returns
bounded output tails and the exit code. Controller-Agent launch currently
returns `controller_workspace_agent_unavailable` before guest launch
acquisition while provider tool confinement is being integrated.

Workspace replacement in 0.3 development calls the same
`commitGuardedFileReplace` owner as editor saves: the replace handler authorizes
each rooted path and supplies raw bytes plus the reviewed SHA-256 expectation;
it does not own another filesystem writer.
The same apply owner accepts semantic edit sets: zero-based UTF-16 ranges
address each file's original text, and successful writes return the existing
post-coordinate inverse edits for Undo. File renames and their inverse moves
also require a current source hash and an absent destination. Results remain
per file; semantic edit sets and inverse file-move sets stop at the first refused or incomplete file and
mark dependent files unattempted. Earlier files remain applied, as required by
the negotiated LSP abort failure mode.
If a rename succeeds before its content write fails, the result preserves the
move and its hash with a failure reason so the caller retains Undo custody.
Replace apply uses the shared Socket RPC `waitForResultOnCancel` opt-in: the
existing correlated cancel stops work between files while the caller and relay
retain that call's own ACK for partial results and Undo edits. The existing
deadline and transport-loss handling still apply; ordinary callers keep their
immediate cancellation behavior.

## Claude unified questions and approvals (development)

`packages/protocol/src/agents/claude/settingsPolicy.ts` owns the independent
question and permission response-location policy. The Claude plugin's
`agentSettings` contribution declares the controls and projects their values to
the runtime. The existing explicit bridge opt-out is translated before plugin
defaults are applied. The controls apply only to unified sessions and do not
select another execution mode. SDK permission handling and classic runtime
selection retain their existing owners. Permissive classic sessions have no app
permission-hook producer in 0.3.

The plugin's shared permission-hook handler uses the existing app request flow
for `app_only`, shown as **App prompts**. Questions wait for the app in that
flow. Ordinary permission controls remain Claude-owned and can accept terminal
responses while the app hook waits; observed native results must retire the
outstanding app request. The setting does not disable Claude's terminal controls.
For native delivery, the handler returns the hook and passes the correlated
occurrence into the unified dialog owner. Sidechains and calls requiring host
permission enforcement retain that authority rather than using native passthrough.

For a unified terminal launched under a Machine ceiling below Accept Edits,
the existing permission bridge handles native editor tools and Bash before they
run. Its `PreToolUse` response asks for consent when Claude reports Accept Edits
and includes the ceiling reason on the first affected tool call of the turn.
Claude’s ensuing `PermissionRequest` follows the configured response location.

The existing `createClaudeUnifiedResumeChoiceStartupHandler` in the plugin's
`terminal/unified/resumeChoice/startup.ts` also owns the native question and
permission dialogs. Authenticated hooks and live transcript rows reach its
`observeSessionHook` and `observeTranscript` through `turnOperations.ts`.
Native questions reuse the actual tool-use ID, joining the transcript and request
into one card. Permission choices use a separate structured-question projection
to preserve Claude's exact displayed scopes. Original plan controls require a
live matching request, including for reconnect fallback and at fresh dispatch.

The owner uses the rich Session permissions `requestDecision` and
`acknowledgeDecisionApplication` flow. App question answers require a matching
correlated native result; terminal writes alone do not prove acceptance.
The optional `settleObservedDecision` operation delegates observed local outcomes
to the host permission coordinator, guarded by the request's source, owner, and
runtime occurrence. It records the Agent's observed decision without creating a
new permission grant. Successful native answers retain their structured values;
native cancellation retires the waiter. The screen parser and terminal drivers
preserve multiple questions, checkboxes, freeform answers, exact permission scopes,
and plan-revision feedback. Unknown forms and conflicting terminal drafts require
terminal interaction.

Failed native answers log their specific conflict or verification reason and the
existing capture's structural state: page, focus, answered tabs, notes state,
text lengths and line counts, and last input action. Question, choice, answer
and terminal text are excluded; no additional capture is taken.

After native `ExitPlanMode` acceptance, the Claude plugin calls the optional typed
host operation `modes.complete({ modeId: 'plan' })`. The existing
`createNativeAgentSessionPublications` owner uses the current Session metadata
publisher and shared ACP mode-intent reader/writer to clear a matching saved Plan
intent. A different current mode remains untouched. Completing Plan does not infer
or assign Claude's next permission policy.

Runtime integration and live validation remain in progress in 0.3. This section
describes the development contract, not a released-channel guarantee.

In 0.3 development, Happier planning runs can include structured tasks in their
`plan_output.v1` transcript result. Each task uses a plan-local ID and can name
earlier tasks as blockers. A task can also designate one blocker as its branch
predecessor. The existing **Adopt plan** message carries these fields to the
Session as model-authored plan content. The lead still receives the prose
sections when a planner emits a result without structured tasks.

## Public-profile maintenance (0.3 development source)

The native daemon bootstrap attaches `daemon/account/publicProfileRefresh.ts`
directly from its daemon bootstrap and lifecycle owner. It uses the captured Account's
shared Action executor, not a second publication writer. Published, unrestricted
profiles become due 24 hours after snapshot computation; startup and reconnect
wake the participant, offline scheduling pauses it, and Account retirement or
shutdown aborts and drains its work. Requester Session bootstrap does not attach
this Account maintenance participant.

Publishing covers daily refresh, and the canonical refresh Action defaults to
Allowed on CLI as on other surfaces. Explicit CLI Off or Ask overrides still
prevent unattended execution; the existing Action executor refuses interactive
review without opening a background prompt. The participant consumes that
admission rather than evaluating policy a second time. It refreshes permitted
facts only and cannot apply private drafts, widen consent, publish or resume.
The captured Account's retirement signal cancels work without repeated credential
reads at each preparation step. The shared preparation owner now builds eligible
facts through `UsageQuery.population: 'public_eligible_personal'`, and the server
serves the applied edition through its anonymous renderer. This source wiring
does not establish loaded daily-daemon execution or supported mixed-version
behavior; those integration checks remain open. Unavailable preparation returns
a typed refusal rather than uploading invented totals. See the
[development user flow](../apps/docs/content/docs/accounts/public-profiles.mdx)
and [compatibility boundary](compatibility.md#public-profile-integration-boundary-03-development).

## On-demand language intelligence (0.3 development source)

`src/lsp/languageServerDefinitions.ts` reads `languageServers` from the current
admitted contribution registry, retaining every matching definition in qualified
plugin/id order. Bundled and externally installed plugins follow that same
normalization and projection path. A reload changes the registry supplied to the
reader; the definitions reader does not retain an installed-plugin snapshot.

`src/lsp/languageServerHost.ts` owns Machine-local language-server sessions,
document synchronization, queries and diagnostics. Explicit language requests
and entering Edit start the managed process on demand. View and Changes retain
query-driven activation, and declaration discovery does not activate a plugin. The host uses the existing
managed protocol client and process supervisor, rather than a separate spawn or
JSON-RPC implementation. Native acquisition and companion-file layout are owned
by the [binary runtime](binary-runtime.md#native-language-server-acquisition-03-development-source).

The same query family carries completion and resolve, signature help, formatting
and organize-import previews, type/implementation navigation, occurrences,
selection ranges, visible-range inlay hints and semantic tokens, call hierarchy,
workspace symbols and explicit project diagnostics. Per-server support and
trigger characters come from `initialize`; merged capabilities advertise only
observed support. Semantic tokens retain their server's legend, and delta
requests require that server's advertised delta support. Native TypeScript
currently provides range/full tokens without deltas.

Completion and call-hierarchy native payloads stay inside the server session.
Opaque item references are valid only for their captured document version and
generation; edits, close and restart invalidate them. Agent call-hierarchy
queries can prepare and follow incoming/outgoing calls in one request by source
position, so they do not depend on a transient session surviving between Actions.
All queries share version/generation fencing and transport cancellation; typing
uses incremental synchronization before a query rather than resending full text.
The session owns the accepted document version: open, snapshot or incremental
sync with unchanged text and language retains it, including another holder's
different local counter. Sync acknowledges that accepted version, shared across
the document's selected servers. Real text or language changes advance it even
when a client reuses a counter, so edit-then-restore cannot revive an old answer.
Equal acknowledgements also retain the UI holder's query identity; unrelated
syncs do not invalidate an unchanged document's in-flight query or native items.

Formatting previews can address the held unsaved buffer. The normalized edit
set carries that buffer's hash and never writes or saves it. Disk-based Actions
continue to reject unsaved editor changes and apply reviewed edits through the
existing guarded writer. Project checks use workspace pull when advertised,
otherwise the definition's declared checker through managed execution. They
settle as completed (including completed with problems), failed or cancelled;
the controller derives checking only while the explicit request is in flight.
The checker parses all output without a diagnostic-count cap. The host returns
complete normalized references and diagnostics through the server-routed RPC;
Socket.IO's transport owner enforces its own payload limits. The host does not
slice results against another transport's budget. References and Problems retain
the response's completeness fact, including genuinely partial answers.

## Root command dispatch and the implicit Agent launch (0.3 development)

`apps/cli/src/cli/dispatch.ts` decides what an argument vector means. `--json`,
`--server-id`, `--machine-id` and `--request-id` written before a known command
move behind it, so `happier --json auth status` runs `auth status --json`. After
command lookup, a lone unknown word such as `happier sessoin` gets the existing
unknown-command error and exit 1. In a terminal, bare `happier`, a quoted
multiword prompt, and flag-first input can still launch the default Agent and
start a long-lived Session runner. Explicit `--started-by` and hosted Session
starts can also use the default Agent. A `--json` request that falls through
gets a `cli_dispatch` envelope with `unknown_command` and exit 1. A script needs
to name a command or explicitly start a Session. On 2026-11-18 one-shot calls such as
`--json auth status` and `info --json` started Session runners and stayed alive
for hours on a QA host.

## Explicit session creation targets (0.3 development)

Foreground daemon handoff carries the original native Agent arguments in
`session.spawn_new.agentArgs`. The array is launch-only and preserves order,
spaces and empty values. The daemon's shared Session-control argument builder
encodes it as `--agent-args-v1` JSON; the ordinary CLI argument partitioner
restores the array directly to Agent passthrough without interpreting its
contents as Happier controls. Browser-safe server-start drafts and persisted
runner respawn descriptors omit this raw launch input.

A person's standalone Machine terminal keeps its shell working directory. When
the terminal launches Happier without a selected folder and the foreground start
hands off to the daemon, it carries the home intent used by a fresh app start.
Session directory preparation expands that intent under the selected Agent's
execution identity. Explicit folder and Workspace selections carry their paths.

A native fork keeps its source workspace. Its private foreground admission
marks continuation locality without copying the source into public spawn input.
Directly policy preserves the existing local fork path; a sandbox policy
returns `target_unavailable` before allocation or local Agent authority rather
than converting the continuation into a fresh Session.

Fresh Workflow Session birth requires the installed startup Action context and
prepares `session.spawn_new` once before creating the Session. An unattended
start carries its accepted cause, Account attribution and approval Profile choice
into that Action. When the selected Profile differs from the admitted default,
review settles before launch, unless the Run's owner saved that Profile in the
step or its Workflow themselves. A person's Run Now retains its direct admission.
Discussion model birth reuses its reservation's Workflow context. Missing
admission context is refused as `approval_context_unavailable` and cannot fall
through to direct creation. Recovery observes an already admitted startup
operation without admitting or launching another birth. Resuming an existing
inactive Session continues through its existing Session-resume owner.

Session creation and spawn-nonce recovery use the exact-machine RPC transport.
An unavailable explicit target cannot redirect a new launch or its recovery to a
replacement machine. Existing Session operations that follow a recorded Machine
replacement retain their separate replacement-aware transport policy.

The shared RPC acknowledgement owner distinguishes typed pre-execution refusals
from uncertain submissions. A launch with an unknown outcome retains its submitted
nonce and returns `pending`; callers retry with the same creation key to recover
that launch. A proven refusal remains a definite error, and cancellation of a
proven unsent request remains cancelled.

The development Action-operation owner also supports per-observer committed
Session receipts when Machine spawn protocol epoch 3 is negotiated. An opted-in
observer can receive accepted `pending` with the committed, attached `sessionId`
before native startup finishes, then observe its exact operation address once
through the existing terminal-waiting get. This never re-executes a spawn; a
same-key creation call remains an explicit user Retry. CLI, MCP, Workflow, Voice
and current live manual-creation callers remain unopted and terminal. Ordinary
CLI authoring rejects the observer preference through its declared whole-input
schema, including raw Session Action execution. MCP discovery and standalone
named/generic admission use the same Action-owned terminal projection; the
standalone factory checks it before either Account or API-token dispatch.
Bound Session callers keep their existing Agent authoring rules. A receipt never admits the initial input or
converts a later startup refusal into success. See [the wire contract](compatibility.md#action-operation-observation-epochs-development).

Seeded creation commits the Session before launching its runner. The private
spawn transport accepts that existing-row attach without requiring another
fresh-create outcome; ordinary fresh creation still requires its authoritative
create-or-rejoin settlement. This is unreleased 0.3 source behavior.

Admission refusals that need no persisted Session, such as an unavailable target,
permission denial or an unknown Agent, return before either creator commits.
Credential materialization that consumes a Session binding follows commit. A known
failure before its runner starts retains that row and records the typed terminal
cause through the shared turn lifecycle before archiving this launch's new row.
Host-seeded managed-target acquisition failures follow that post-binding rule.
An uncertain launch outcome retains its existing pending/recovery semantics.

When the daemon's current Account checkout census confirms a fresh Session has
no Project, it records an explicit no-Project association at birth, including
for unregistered Git checkouts. Prompt preparation skips Project context for
that association.
When startup or pre-turn preparation cannot open the Session's Project
association or access its selected Project Source, the Session reports
`project_association_unavailable` or `project_source_unavailable` with recovery
guidance. Temporary Home read failures keep the existing `preparation_pending`
recovery behavior.

Fresh daemon admission resolves an omitted connected-account choice through
`resolveSessionSpawnConnectedServicesDefaultsPayload`, the same fresh Account
purpose-catalog owner used by CLI and Workflow creators before they commit their
Session rows. This covers direct UI Actions, Voice carriers and Agent-created
children without requiring each caller to supply the saved default. Requester
launches resolve under their captured Account invocation custody.

An explicit bindings object, including native-only or empty bindings, remains
the caller's choice. Existing Session and vendor resumes retain their recorded
authentication rather than acquiring today's default. An admitted empty purpose
catalog means native sign-in; unavailable default authority refuses the launch.
Defaulted Team resources keep the existing current-recipient and Session-slot
admission: the default and its slot intents are resolved together before Session
creation, and explicit slot choices win. These are 0.3 development semantics;
the wire retains its existing distinction between omitted and explicit bindings.

New Voice carriers commit their hidden marker, scope, initial binding and
startup-instructions marker with their Session row. The Voice UI verifies the
committed owner metadata before opening media. This keeps first-start carrier
initialization out of the Session tuple used by runner metadata publications.
The initial selection is tied to the existing creation key and protected by
the Session owner envelope in both Account modes.

## Requester native home retention (0.3 development)

Foreign requester Sessions keep their materialized Agent homes beneath
`daemon/connected-services/materialized/requester-accounts/account-<encoded Account id>`.
The retained Session materialization identity selects the same home on initial
launch and inactive Pending resume. The daemon's custodian Account sweep excludes
the `requester-accounts` namespace: its own Session inventory cannot prove that
another Account's homes are unreferenced. Restarting before requester recovery
therefore does not authorize deleting that namespace. Ordinary custodian identity
and staging-attempt cleanup retain their existing retention rules.

When a fresh spawn receives its canonical Session ID, the runtime registry carries
that spawn's selected Agent launch material into the Session target. Adoption
changes the address of the prepared target; credential identity changes still
retire its selected material through the registry's existing lifecycle.

Isolated native launches share `XDG_CACHE_HOME` at the executing Agent identity's
private home `.cache`; separate member identities never share that cache. Finite
operations keep their own `runtime/operations/<materialization-key>` home until
the native-operation preparation releases, after its child processes settle.
Release uses the same managed RunAs shim to retire that exact operation home as
the executing UID through pinned, no-follow directory access. Retained Session
homes keep their existing retention policy. This unreleased development contract
requires matching daemon and installed shim bytes; it adds no background reaper
and does not sweep historical operation directories.

Native launch preparation keeps isolation admission strict. Missing Session
launch material, the managed Happier binary, or the Session MCP context is
reported with a content-free cause token (`session_launch_material_missing`,
`managed_binary_missing`, or `session_mcp_context_missing`) through the existing
launch failure projection. These diagnostics describe 0.3 development source;
guest daemons need updated code before they can report the specific operand.

Piped isolated Agent launches retain a redacted native stderr tail within the
existing Session runtime-issue preview budget. The shim reports the first
observed failure stage (frame read, exec, child exit, or stream) and preserves
native exit code or signal separately from caller cancellation. It emits the
bounded failure diagnostic through stderr so outer exec capture and the existing
`failureCause.providerErrorMessage` projection retain the same reason. Successful
piped children emit their retained stderr tail when they settle; protocol stdout
remains binary and streams normally. Interactive terminals retain inherited
stdio. This is unreleased 0.3 behavior and requires updated guest shim bytes.

## Compose service prerequisites (0.3 development)

Declared Compose Services use the native Compose lifecycle under the daemon's
managed-services supervisor. Start checks Docker engine access during review and
again with the final authorized launch environment before spawning Compose.
An unavailable engine returns `native_tool_unavailable` with a strict,
content-free prerequisite naming the machine and whether Docker is missing,
unreachable, or inaccessible to the daemon user. Native stderr stays private.

Stop first tries to recover the exact container identities. If observation is
unavailable and this occurrence never started a process or captured containers,
the managed binding can be cleared. An occurrence with a started process or
captured container identity retains incomplete cleanup until termination can be
confirmed. The launcher feed and existing Services row presentation consume that
same custody result after reload.

## Service establishment diagnostics (0.3 development)

Declared Service Start retains process exit evidence under the existing
`plugin_managed_service_establishment_failed` refusal. Its strict optional
`establishmentFailure` includes the observed exit code or signal and a meaningful
retained stderr line, sanitized against launch environment values within the
existing diagnostic bound. Selection prefers the latest retained error summary,
then the latest substantive line, skipping known runtime footers, stack frames
and traceback source excerpts. If only those structural lines remain, the
optional stderr line is omitted. A recognized
address-in-use failure also names its declared or observed port. The existing
platform listener census and workspace containment owner supply a same-project
association when available; an occupied port alone does not explain an unrelated
process exit. The existing Services failure dialog and Details action consume
this evidence. Start does not terminate the listener occupying the port.

In 0.3 development, launcher `denied` results precede Service establishment;
once the native starter runs, an unsuccessful result is `failed`. Service Move
settles a pre-establishment refusal with its typed cause after the confirmed old
Stop. A failed or unacknowledged establishment retains an unknown destination
outcome until inspection or confirmed cleanup. Cancellation requests reach the
active coordinator's existing abort owner; after that coordinator retires with
an unknown outcome, its snapshot advertises cancellation as unsupported. The
SOURCE and destination daemons need reload to consume these corrections.

In 0.3 development, Move includes incoming setup in its existing confirmation.
The canonical SOURCE setup inspector supplies the reviewed commands, native file
facts, toolchain and environment effect. The Move input retains that exact review;
its compound Action review includes `projects.prepare` policy without launching a
separate preparation. The Services confirmation and agent/Action approval show
those setup facts together with the Move destination. Cancel performs neither
Move nor setup and writes no remembered Project trust.

Before saving placement or stopping the old Service, a passive `projects.inspect`
checks consent through the ordinary setup admission owner. That owner consumes
only the private admitted Move root and its exact effect digest; a public parent
projection grants no consent. An empty or stale destination manifest therefore
does not require a separate prepare flow. Normal Action Move reads the Account
graph once for pre-review selection and once for the retained route used at
execution; it does not reselect the destination after Stop.

The existing signed Start child carries that prepared `setupReview` to WORKER.
The receiver reconstructs the prepared Move root and SOURCE's existing live Start
claim checks the exact admitted input, including the review, before native Start
can consume consent. The original signed request envelope remains unchanged;
the public Start field alone grants no consent.

Clean copying and setup remain after confirmed Stop. The destination's setup
owner remeasures the copied effect before execution. A changed platform, native
resolution, toolchain or environment returns `project_setup_effect_changed`
instead of approving different effects. The current seam reviews incoming setup
on SOURCE, so a destination whose resolved effect differs may need a new review
after Sync; that refusal can occur after the old Service has stopped. The native
starter retains its ordinary current-effect and service-launch checks.

Current Move snapshots retain their original qualified Source and selected
destination separately from native custody. Services projects those received
snapshots for the authenticated Account and checkout, including CLI-origin work
and after navigation. Definitive Start denial publishes `stopped` with its typed
cause; uncertain establishment remains unknown. The existing row and controls
show progress, Inspect and native-corroborated stopped recovery without replaying
Move. These are development semantics and require both daemons plus the UI to
load the updated Protocol/source.

A forwarded Move Start also consumes a permission from the SOURCE's existing
Action-operation runner through `actionOperation.serviceMoveStart.claim.v1`.
The Account-scoped claim checks the exact request, reviewed input, installation,
active coordinator and `starting` phase, then admits one Start. Cancelled,
settled or retired coordinators and a second Start are refused before the
destination handler. A missing SOURCE or claim method fails closed. The claim
lives only in the active invocation; it adds no durable replay ledger. The Home
server must load the current RPC route policy alongside both daemons.
An acknowledged refusal before destination establishment, including unavailable
SOURCE claim transport, settles the original Move with that typed cause and
retains the confirmed old Stop. An already-claimed response can follow an earlier
admitted Start and therefore retains uncertainty, as do a lost destination Start
acknowledgement, cancellation during establishment, or a malformed response.

## Session permission flags (0.3 development)

`--auto` is an alias for `--permission-mode auto`, resolved by the common session
argument parser through the existing permission-intent owner. It is consumed by
Happier instead of forwarded to the native Agent. Permission flags preserve their
command-line ordering, with the last flag taking effect. For OpenCode, automatic
mode approves reads and edits; other tools may still require approval. `--yolo`
requests full access. The managed Session's permission policy takes precedence over
the native Agent's defaults.


The Codex plugin's `runtime/appServer/permissionProfile.ts` keeps explicit
approval policy when selecting a native profile. Read-only requests send
`permissions: ":read-only"` with `approvalPolicy: "never"`, preserving restricted
network access for sandboxed commands without inheriting approval escalation from
native configuration. The existing legacy adapter retains the same approval
policy; omitted legacy read-only network access defaults to disabled in Codex.
Workspace policies continue through the existing adapter when their explicit
approval or sandbox settings cannot be represented by a named profile.

## High-level layout

In 0.3 development, Linux daemons release glibc-retained free pages from the
existing heartbeat after startup and at most once per ten minutes. Maintenance
requires an idle decision from the canonical managed-activity inventory; busy,
unknown and shutting-down daemons skip it. The existing Iroh Node addon runs
`malloc_trim(0)` as a NAPI async task, leaving the JS event loop free and avoiding
Iroh runtime startup in standard-only daemons.
Failures are logged and do not stop heartbeat publication. Musl builds return a
no-op result; macOS and Windows do not schedule this maintenance. This changes
allocator residency, without forcing V8 garbage collection or changing live
Session state.

The Linux daemon process also starts with glibc allocator settings (two arenas,
64 KiB trim and mmap thresholds; `daemon/runtime/daemonAllocatorEnvironment.ts`).
The launch owners add `GLIBC_TUNABLES` (the systemd service definition and the
detached `daemon start-sync` launch) unless the person already set it, and the
daemon removes its own value from its environment at start, so Session hosts,
workers and Agents never inherit it. glibc reads it once at exec; musl ignores it;
macOS and Windows launches do not carry it. An existing service definition keeps
starting the daemon without it until the definition is next written.

- **Entry point:** `src/index.ts` parses subcommands and routes execution.
- **API client:** `src/api` handles HTTP + Socket.IO, encryption, and RPC.
- **Daemon:** `src/daemon` runs in the background, spawns sessions, and maintains machine state.
- **Persistence/config:** `src/persistence.ts` + `src/configuration.ts` manage local state in `~/.happy`.
- **Agents:** `src/agent/catalog` projects agent commands from bundled plugin contributions; agent-specific runtime code lives behind catalog entries instead of top-level `src/<agent>` trees.
- **Model Providers:** `src/providers` owns provider-neutral connection resolution, catalog assembly, probing, credential materialization, local discovery, and launch continuity. `src/cli/commands/providers` is the CLI adapter over those owners; it must not become a second settings or mutation implementation.

Executable Agents and model Providers are different domains. `happier agents ...` manages Agent runtimes; `happier providers ...` manages configured model-source connections. Provider contributions, connections, grants, settings, and structured model selections are protocol-owned. See [Providers](./providers.md) for the complete ownership and safety contract.

### Personal Saved Secret commands (0.3 development)

The generated `secrets` leaves execute the same personal Saved Secret Actions as
the UI. Create and value rotation read piped stdin or the existing hidden terminal
prompt; plaintext values are not accepted in argv or whole-input JSON. Rename-only
updates do not consume stdin. Name/id selection resolves metadata through the
canonical catalog and supplies the observed private-resource revision, exposed by
the Action as `expectedUpdatedAt`, not a timestamp.

Personal Saved Secret Action delivery uses the existing CLI HTTP budget,
`HAPPIER_SESSION_CONTROL_HTTP_TIMEOUT_MS` (60 seconds by default), for the complete
response wait. The shared `api/deliverExternalActionRequest.ts` owner returns
`outcome_unknown` with `details.category: transport_timeout` when that deadline
expires, without retrying the write. The Secret may already exist: reconcile its
metadata with `secrets.list` before retrying a create.

Registry token options select an existing Saved Secret's canonical ref rather
than accepting a token value. The authenticated Action executor retains the
originating Account context through private-resource reads and registry mutation.
No Settings secret writer or separate CLI secret store is introduced. See
[registry ownership](registries.md) and [input approval custody](actions.md).

### Connected Agent homes (0.3 development)

Codex native startup admission is owned by the plugin's `nativeStartupLock.ts`.
Executable resolution, feature discovery and host launch preparation finish
before taking admission in both stdio and shared-socket starts. The required
`exec.withSpawnAdmission` operation acquires it immediately before OS spawn,
after Project setup review, trust/consent, secret acquisition, native toolchain
preparation and final input checks. A pending person-facing card or feature
probe cannot hold another app-server's initialization behind the OS-user lock.
The containing Exec cancellation signal also cancels pending acquisition.
Admission ends at
successful initialization while the native process stays alive; failed startup
retains exclusion through native shutdown, then releases it.
The completion boundary is the `initialize` response followed by the
`initialized` notification, not the first turn. Config, auth-file and model
catalog verification runs after admission is released and still fails closed
before a restricted client is returned. Shared-process exit cancels a pending
first connection/initialize handshake even when a descendant keeps its socket
open; Exec also settles pending notification writes on transport exit/disposal.
Caller or host cancellation also ends the wait for pre-spawn Exec preparation;
late preparation releases its resources and cannot spawn a native process.
For an explicit, resolvable SQLite root in a direct launch it pins
`sqlite_home` to that canonical root. For a held launch under another OS user,
the native launch shim supplies that user's selected SQLite environment.
Both stdio probes and shared-socket servers defer to the shim in that case.
A fresh database or a different Codex version takes the existing
OS-user startup lock through native readiness; a successful start records the
version at the SQLite root. Warm resolved starts with the same version bypass the lock. Failed
starts never publish a successful version. The pinned native contract has no
separate public migrations-complete signal, so first-start history backfill
may remain inside this exclusion.

Native managed requirements can replace even a command-line SQLite pin, and
cloud requirements can depend on credentials. Starts whose effective root
cannot be established before launch retain the predecessor OS-user lock for
that start, without recording a root version. Sharing this single lock with
resolved cold starts prevents the two paths initializing the same DB concurrently.
The current resolver takes this
conservative path for authenticated homes, uninspected config layers and
non-Linux platforms. A contended start logs the holder PID and lock age once;
waiting has no separate timeout. This describes development source and requires
a daemon/runner reload before existing managed stacks consume it.

`daemon/connectedServices/materialize/materializeConnectedServicesForSpawn.ts`
owns home materialization for launch and credential reapplication. Agents opting
into a durable native home reuse the existing account/group home resolver and
update managed files in place under the existing serialization owner. A group
declaration may instead select its active member's account home. Refresh, failed
launch and cancellation must not replace or recursively remove that durable
home. A home that belongs to one Session or Run is staged and renamed into
place once. Every later start and refresh renews the accounts and settings in
that home and leaves everything else as the Agent left it, including files no
descriptor names, such as a database's write-ahead log after a crash. A start
that fails or is cancelled leaves such a home in place too. A login the person
makes inside the Agent stays in the Session's home until the Session is
deleted. A probe does not import into durable or shared history.

Before a Session gets a new runner, `resolveExistingSessionSpawnPreGate` has
proven the last runner gone. It then ends the managed servers that runner left
behind, so that two servers never write one conversation.

Codex's descriptor declares `CODEX_SQLITE_HOME` as its state-root environment
key for materialized homes. The canonical descriptor application selects
the native source's configured SQLite root in shared mode, falling back
to its native `CODEX_HOME`. Isolated, probe and degraded launches select their
own materialized home. When launching under a selected native UID, the daemon's
materialization owner binds the descriptor-declared state-root environment key
to that UID's selected native home, alongside its credential-home environment
key. Controller-owned shared SQLite paths cannot carry into that projection.
Complete `sessions`
and `archived_sessions` trees remain linked in shared mode; live SQLite files
and their WAL/SHM companions are never copied or linked. This matches 0.2's
native shared-home contract and avoids rebuilding the same history index for
each pool home. Sharing includes native pending inputs, global memories and
Account-tagged diagnostic rows across the machine user's connected accounts;
credentials remain in each isolated authentication home. Pool rotation may
continue a thread's pending input under the next selected account.

That same descriptor application emits both the launch environment and the
selected state-root environment in the existing home sharing manifest. Private
roots are stored as `.` so staged-home promotion preserves their meaning. The
SDK exposes only a read-only affinity projection of that manifest; the remaining
history-entry, import and lifecycle contract stays host-owned. Codex's single
runtime-home environment owner consumes this projection for native transcript
and candidate reads, hooks, handoff, takeover launches, index reads and resume
reconciliation.
Predecessor shared manifests without the new affinity fact retain native
configured/default SQLite selection; isolated and uninitialized connected homes
do not inherit ambient SQLite state. Malformed root projections fail with
`connected_service_state_sharing_manifest_invalid` before use. Existing private
pool databases are retained without merging their pending queues into the
shared root.

The serialized native-home preparation (private directory, declared state,
requested history import and sharing manifest) is one filesystem effect with
fresh requester authority before and after it. Cancellation remains checked
between its substeps. Credential release, credential writes and final promotion
keep their separate authority checks; preparation does not retain an admission
result for later effects.

In 0.3 development, transformed config copies create their destination parent
with POSIX mode `0700`. The config-copy owner also repairs that direct parent
on an unchanged replay, without changing the native source directory. Windows
retains its existing ACL semantics.

Execution Runs keep the native home separate from their disposable request-auth
root. Fresh admission consumes the materializer's `requestAuthMaterializedRoot`;
restart adoption resolves that same per-Run root through the existing Run-root
owner. Capability validation, activation and retirement use that root, while the
retained `materializedRoot` continues to identify the native home. A durable
native home is never used as a substitute capability root or removed on release.

Run rematerialization reads its native conversation identity from the existing
sealed Run record, including after Stop and Session resume. Every isolated
native-home preparation, including an ordinary Session spawn, inventories
retained conversations before detaching a borrowed state link. The catalog verifier selects only
the authorized retained conversations before detachment and the existing
importer retains their exact files in the prepared home. The sealed records
must belong to the same Session or requester scope, and recorded Connected
Account selections must resolve to this native home. Another Account's records
cannot authorize importing its history. Spawn, refresh and auth-switch callers
carry their existing requester attribution to this shared home owner. An
incomplete retained-record read or missing requester identity for a matching
retained conversation refuses preparation before detaching the source. Agents that
declare a local resume verifier are checked against the prepared home before
native launch; Agents without that declaration retain their native continuation
contract. A definite missing conversation retains the typed continuity cause
through the daemon transport and becomes the existing permanent
`execution_run_provider_state_missing` outcome, with restoration or a new
conversation from the saved result as recovery. Other materialization failures
remain indeterminate. Credential-failure recovery uses the same preparation path.

A `linked` entry whose native source is missing remains local. The descriptor
must explicitly declare `createIfMissing: 'directory'` to create a native
directory. Shared mode imports declared private history before establishing
shared links; isolated mode keeps local state in the account/group home. Existing
resume roots feed the same import owner, and adoption does not authorize deleting
the previous root. Agent declarations own the state inventory and configuration
inheritance separately; no refresh-specific copier or migration registry exists.

Home preparation also reimports declared state directories displaced under the
owner's `.local-<timestamp>` names. A native process can keep appending through an
open file descriptor after that move; neither turn completion nor process exit
performs a sync-back. Replacement preparation adopts those writes before normal
resume verification, retaining the displaced directories and skipping symlinks.
Codex's existing state codec appends an exact complete-line rollout extension at
the canonical path, or keeps the existing rollout when the incoming file is its
prefix.

If isolated-to-shared import finds divergent bytes at the same destination path,
the existing importer retains that destination and preserves the incoming file
under a `.happier-import-*` name. Both versions survive, but no conversation merge
or conflict-resolution decision is made. Antigravity's shared view therefore does
not make the incoming version authoritative at the original path.

A SQLite database is the exception, because two databases can't become one. A home
that already has its own keeps it, with its write-ahead log, and that entry stays
private when the shared place has another database. OpenCode's first Session on a
fresh computer is this case: Happier never creates the shared `opencode.db`, since
OpenCode imports its older conversations only while that file is missing. Sessions
that start once the shared database exists use it.

In isolated mode, adopting a legacy per-session or per-Run root retains its
declared private state. Between durable account homes, materialization imports
only the requested conversation verified by the existing Agent catalog; absent
a resume identifier, it imports no other account's state. Source paths are
canonicalized before exact-file matching so configured base-directory aliases
do not prevent adoption. Agent continuity policy still decides whether an
account transition is permitted; this import does not traverse borrowed state
links or authorize bulk import from the native home.

Execution-run isolation preserves the user's ordinary cache, data and state
locations rather than creating per-run XDG stores. Selected-purpose environment
removals travel through the existing bootstrap/execution-run unset channel and
are applied case-insensitively after environment overlays. Native launches keep
their inherited environment.

Authentication reapplication uses the same Account authority as initial launch:
the daemon's primary Account may retain native sharing, while a requester
Account is isolated from the custodian's native home. The Session control owner
passes that decision to the authentication-selection materializer; absent
authority remains isolated. Reapplying credentials must not force a primary
Account's shared home into isolation and detach the transcript needed to resume.

In 0.3 development, the refresh coordinator compares each target's recorded
credential revision before applying an external credential projection. Unchanged
targets cause no credential acquisition, home rematerialization or authentication
application. A target with a changed or unknown revision follows the existing
application owner; other Sessions sharing the same profile keep their applied state.

Codex app-server authentication is process-local after token application. Its
runtime records the account actually accepted at startup or hot application.
Connected Account credit observations use that accepted access material. The
daemon's existing runtime-auth refresh owner
returns access material only for the exact settled credential revision after
current-target and materialization checks; the plugin does not reread a previous
account's launch home after a switch. This proof carries no refresh token. These
development-source contracts do not establish successful provider token rotation.

In 0.3 development, the Codex plugin's shared Unix app-server waits for native
socket readiness until Session cancellation or native process termination.
The plugin prepares a missing default Codex home before launching the shared
server for the current OS user. Codex 0.162.1 needs that directory for its native
control lock. The launcher reports a typed local failure if the path is occupied
by a file or directory creation is denied.
The initialize RPC budget does not bound this phase: a new connected home can
backfill its linked history before publishing the socket. Stopping that work at
the RPC deadline can leave Codex's native backfill lease running and make a
subsequent native start fail. Startup diagnostics carry typed refusal codes,
closed native termination facts, and fixed previews for known refusals. Native
paths, stderr, and JSON-RPC response prose stay out of Session, Run, and Action
diagnostics. This wait does not repair native databases or change Codex's own
backfill policy.

The Unix JSON-RPC client has one npm `ws` transport and lifecycle on Node and
the pinned Bun 1.4.4 runtime. Its custom `createConnection` connects to the owned
Unix socket. Bun 1.3.11 fails this connection even with the real npm `ws` alias;
rebuild older QA payloads with the canonical compiler pin before replaying this
path. No runtime-selected transport or stdio fallback is used for this correction.

Unix connection failures retain a closed transport identity and classify whether
the UTF-8 socket pathname fits Darwin's or Linux's AF_UNIX capacity. A native
syscall is preserved when supplied; a runtime that omits it is recorded as
`unavailable`. Paths, addresses and native output do not enter this startup
diagnostic. This diagnostic context does not change transport selection or
socket-readiness retries.

### Exact Session creation targets (0.3 development)

CLI Action Machine discovery reads the authenticated Account inventory through
`listCurrentAccountMachines`; saved local server profiles remain the inventory
for `servers.list`. Both outputs publish the portable Home identity as the server
id that callers copy into inputs such as `executionTarget.serverId`:
`machines.list` items carry the executor's `serverIdentityId`, and a
`servers.list` item's `value` is the exact descriptor's `homeServerIdentityId`
(its `id` stays the local profile id). A profile id (`env_<hash>`,
`stack_<name>__id_default`, a chosen name) is local to one CLI home, so another
Machine of the same Home cannot resolve it. Inputs keep accepting the local
profile id, so saved 0.2 values still work. Fresh Session creation, directory preparation and spawn-nonce
observation address the selected Machine through `callExactMachineRpc`. A missing
or unreachable target returns an error rather than spawning on its replacement
or the caller's Machine. Historical Session control retains replacement-following
RPC because those Sessions still refer to their predecessor Machine ids.

After a submitted spawn loses its acknowledgement, the creator retains the nonce
when the shared RPC disposition is `outcomeUnknown`. Retry observes that nonce on
the same target without submitting another spawn. A disconnect before submission
does not claim nonce custody.

The common CLI argument partitioner consumes `--auto` as `--permission-mode auto`.
The canonical permission policy allows reads and edits; other tools can still
require approval. `--yolo` requests full access. This is current development
behavior, not a claim of released or live OpenCode validation.

### Machine sandbox placement (0.3 development)

Machine metadata `isolationPolicyV1` holds configured provisioner/preset references
and independent choices for Sessions, bots/channels, and automations/workflows.
The receiving `session.spawn_new` owner resolves the choice from admitted execution
context. Public origin labels, environment variables and transport surface do not
select a work kind. A Directly override requires the existing signed present-user
confirmation and Machine Manage authority; it belongs only to the current New
Session draft and is excluded from templates and synced defaults.

New Session describes a stored Machine policy through the same pure
`selectMachineIsolationWorkChoiceV1` owner. Its `sessionIsolation.proposedOutcome`
is a proposal, including a draft Directly choice pending confirmation; it grants
no authority and does not assert preset or native availability. An absent or
unopened policy has no proposal. Explicit cloud placement and Account/Team/Home
defaults remain with their existing authoring owners. The receiver alone derives
trusted work kind and validates overrides and admitted Workflow references.

An accepted Workflow run can retain a saved Session placement in its host context,
separate from the portable Workflow definition. A saved Machine selects the target
and keeps that Machine's workflow policy; a saved configured sandbox selects its
qualified preset reference and lifecycle through the same receiving resolver.
Missing or changed configured references fail unavailable. Cloud presets use the
existing remote Machine acquisition. The continuation keeps the captured Project
files source separate from the guest workspace. The guest materializes the
selected files before validating the workspace for a new Run.

The canonical creation owner checks existing creation correspondence before
allocating a policy-selected target. Local placement uses the incumbent managed
acquire/reconcile owner in resource-bound mode, without enrolling another daemon.
An inherited remote preset uses the same enrolled acquisition continuation as
Workflow placement. Home binds the reviewed Session child to the selected preset
revision. The enrolled daemon re-enters `session.spawn_new` with the original
requester and Session creation tag, and prepares the workspace on that Machine.
For a Can-use member, the installed controller opens its Account-owned configured
preset. Home binds acquisition to the signed Session child and its exact
controller, and the member remains the Session requester.
Retry retains that mode and resource identity. The reviewed shared-kept Machine
policy uses Keep until Delete for its Session guest. Shared-kept selection uses
the existing managed row and Session association, scoped to the same custody,
preset revision and controller. A nonarchived Session keeps its association occupied.
For a Fresh resource-bound guest, Archive and direct Delete end the exact
admitted Session scope so Home can admit the retained cleanup policy.
Archiving or deleting the final Session on a Can-use member's guest releases the
member's birth binding. A new acquisition may rebind the held guest after
admission. Retrying the original acquisition cannot restore the binding.
The atomic Session birth owns the exclusive association before target
installation or execution.

Provisioner `sessionPlacement` supplies locality and native-sandbox support;
billing and transport do not. Providers' `resolveManagedAgentSandbox` consumes
the admitted target facts and the policy's native preference. Missing preference
means OFF for an isolated target, and an incapable explicit ON reports its typed
unavailable reason before Agent launch. For controller-held sandboxes, the
qualified preset callback resolves native intent before managed admission;
Session birth consumes that result. Setup, connected-account materialization,
host-key trust and Session target lifetime keep their existing owners. These are
development-source contracts; focused and loaded-runtime evidence are reported
at the Machine-sandbox integration boundary.

### Checkout directory mapping (0.3 development)

`workspaces/activation/resolveDirectoryInCheckout.ts` owns mapping a selected
source subdirectory into an SCM-materialized checkout. Session target preparation
and Workflow workspace realization consume it; neither maintains a separate
directory mapper. It preserves the selected relative subpath and checks both
lexical and filesystem-resolved destination containment, including symlinks above
a not-yet-created descendant. An escaping destination is refused rather than
redirected to a guessed directory.

SCM still owns checkout realization through
`scm/workspace/workspaceCheckoutOperations.ts`. The mapper does not materialize a
checkout, grant filesystem access, run setup, accept a WorkspaceRef, or start an
Agent. Session-private managed directories retain their Session lifecycle owner.
Pre-spawn refusal or cancellation retains a prepared checkout: a historical
`created` receipt does not prove that no other consumer has since accepted it.
File removal remains an explicit operation at the canonical SCM owner.
These internal development-source contracts do not establish that agent-free
Project Open is available; its accepted-ref, setup and client integration are
separate required parts of that flow.

For Session Code on a managed cloud target, the authored Git choice carries an
explicit hosting repository and branch. Project Open prepares the checkout on
the admitted target, without requiring the requester's original Machine to be
online. The native Machine owner supplies a retained repository root only for a
requester-owned resource whose identity is safe to reuse; older opaque resource
reports use a fresh Session clone until rebound. The SCM Git owner fetches a
verified retained clone and creates a separate worktree for each Session by
default. A finite repository-presence result can prefer a machine within a pool
tier, but does not authorize checkout or credentials. A selected Home or Team
GitHub App repository stays bound to its exact installation and repository IDs;
the server grants a repository-restricted token through the credential-free
target Git transport, never through the guest environment. The Session records
its checkout path. A reopened Session goes on in that folder as it was left, on
whichever branch. If the folder is gone, it is cloned again at the same path; a
branch that archiving kept is checked out again. A GitHub App clone can't be made
again, because its token is granted only to a new Session.

Archiving a managed sandbox Session wakes its daemon to reopen the exact guest
target. The SCM owner removes only that Session's clean worktree after current
Session and Project use is excluded, and retains its branch. Dirty, occupied or
uncertain checkouts stay in place. Ordinary Machine checkouts without managed
sandbox identity keep their existing SCM retention behavior.

In 0.3 development, Project Open target admission uses
`server/serverProfiles.ts#isServerProfileHomeIdentity` to relate a daemon's local
profile id to the caller's qualified Home identity. An alternate identity requires
the profile's exact Home connection descriptor and an unambiguous profile binding;
names, URL equality and advisory descriptors cannot authorize it. Open and its
private Sync source route retain the local profile for credentials and requester
custody, while Workspace and Source addressing uses the admitted Home id. Current
Machine admission and requester authorization remain required. If the installed
target refuses those checks before calling the Project handler, it returns
`project_open_unavailable` with `effectAttempted: false`. Its failure cause
identifies whether admission, admission currentness, Home identity, saved profile
binding, or target currentness failed. An uncertain result after dispatch still
uses `outcomeUnknown`.

The Session Action owner stamps its authenticated requester Account into approval
context. Project Open retains the approved Agent's exact Session requester bootstrap
when selecting execution identity. In 0.3 development, an Agent acting for the Machine
custodian's own Account may attach the approved raw folder directly. Agents for
other Accounts, including Team members with Machine access, still require a
Workspace ref or clone and the existing private-root isolation; the deciding
person's approval does not replace the original requester's identity.

Finite Project script/preparation, declared Service admission, passive definitions
and readiness, and local saved-review Actions use the same exact Home admission
helper. Project execution/review keeps the original local profile for
requester credential/custody validation, then uses the admitted Home for Account
rows and Workspace refs. Private Account row and setup-trust readers admit that
Home through the exact binding without relaxing requester Account/HTTP custody
equality. Saved-review filesystem access instead receives the active local profile
after admission; retained directory and Session authorization checks still apply.

Account Project listing and metadata keep the admitted Home in refs and row keys.
Project Open and its source-host Sync phase resolve that Home through
`server/serverProfiles.ts#resolveServerProfileHomeIdentityId`, even when the caller
selects the local profile id. They refuse an unbound or ambiguous profile before
checkout effects. Local and portable selectors read and edit the same Project rows;
the local profile remains the credential and requester-custody scope.
Sync reads recover that Home from the accepted endpoint row before topology checks;
usage transport receives the admitted request Home. The private requester Artifact
projection validates qualified refs through the same exact binding while its HTTP
route and credentials remain attached to the original local profile.

Worker Status, preferences, source inspection and clean-copy preparation also
admit the qualified Home at their CLI host adapters. Snapshots, worker candidates
and dequeue route checks retain that Home; local executor and HTTP credentials
retain their captured profile. The shared Account Action target guard applies the
same exact binding without replacing signed-request or cryptographic Home checks.

For forced CLI sign-in to a previously enrolled Home, first contact keeps the
saved Home identity and credential destination. The public Home descriptor may
omit private Iroh endpoints. Any advertised Iroh endpoint must already be pinned,
the HTTPS destinations must match, and the acquired carrier must be allowed by
the saved target. Verification after claim requires the full destination to match.

Daemon authenticated startup establishes an exact descriptor for a saved URL-only
profile through `server/serverProfiles.ts#refreshServerProfileHomeConnectionDescriptor`
before exposing Project Open. This covers credentials seeded, copied, or restored
without interactive enrollment, including retained 0.2 profiles. The authenticated
feature projection supplies both identity and descriptor; public predecessor fallback
does not acquire exact authority. Startup then resolves its pinned profile again so
downstream owners consume the established Home binding. Ordinary networking remains
available when an older Home has no authenticated descriptor projection. For a plain
`http://` address, that exchange saves the Home's identity through
`persistence.ts#saveHttpHomeIdentityId`. `savedHttpHomeAnswer.ts#assertSavedHttpHomeAnswering`
compares it before the daemon's Home transport sends the sign-in; the Machine, Session
and registration readiness probes make the same comparison. Startup does not wait for
that Home, so local control stays available. When several entries save one address,
an entry without its own identity expects the Home of the others, and entries that saved
different Homes are told apart by the sign-in being sent. An entry with a connection
descriptor compares that descriptor's Home. At an address where signed requests are held
back this way, another Home, a Home that leaves out its identity and any other program are
outages: the daemon keeps running, retries with the ordinary steps and asks again who
answers. Only a refusal by the matching Home (401 or 403) ends it. Elsewhere, as over
`https://`, another Home still ends the daemon. `daemon status`
reports `homeRoute.waitingReason` as `home_unreachable` or `home_identity_mismatch`.

CLI Action target resolution reads that persisted exact identity for explicit and
ambient saved profiles while retaining the local profile id for credential routing.
Widget Account scope, areas, and input admission consume the qualified Home identity
from that target; a routing profile id is not substituted for an available Home id.
The existing Action context carries that identity independently of its routing
profile id. Protocol's shared widget admission compares the target and context
against the captured Widget Account scope. The UI supplies its existing
server-profile identity comparison so a local profile id and that profile's
portable Home id identify the same Home; hosts without aliases retain exact
comparison. Account identity, captured lifetime and Artifact document identity
remain independent checks. Approval replay preserves its original input and
origin rather than rewriting them to the answering device's routing profile.

Retained Project Open intent belongs to Protocol's
`projects/openProjectDraftV1.ts` and the existing V2 draft repository at
`apps/ui/sources/sync/ops/sessionDrafts/sessionDraftRepository.ts`. Its
`project-open/<draftId>` address is Account-owned, not a Session or Composer.
Incomplete selections are draft data; only confirmed submission is admitted as
the complete `OpenProjectInputV1`. Uncertain and late outcomes stay associated
with their captured input rather than granting setup authority or choosing a
different checkout. This development draft contract is separate from completing
the Open screen and its live Machine/setup composition.

Open consumes the passive `prepareProjectSetup` owner for setup classification;
it never launches setup or records completion. The `prepared` classification
means the reviewed execution plan is ready with consent, not that setup completed.
Completed setup remains the exact target-local success owner's fact, and Agent
launch still performs the independent setup admission/recheck.

Saved-Source Open uses `projects/sources/projectSourceV1.ts#admitProjectSourceSelectionV1`
at the admitted daemon boundary. The UI submits its captured Source selection
through `projects.open` without a separate Source-read preflight. The existing
authenticated Source read route rechecks current visibility on the exact Home.
Admission compares effective hosting/repository/clone-protocol selection, ref
and contained subdirectory, applying explicit overrides to captured and current
defaults alike. Metadata-only revisions and overridden default changes remain
usable; changed execution selection or withdrawn access refuses before
materialization while preserving the draft. Accepted refs record the current
admitted Source revision through the existing private-row writer. Revision is
provenance and metadata-write CAS, not an Open freshness gate. Source-based
copy also reauthorizes at the existing source-host Sync route. Foreign or
restricted requester Open still requires the original requester carriers and
cannot borrow the daemon's full Account credential.

In 0.3 development source, the Open chooser offers accepted checkouts on the
selected Home by Source provenance or resolved hosting repository identity,
using `findWorkspaceProjectCandidatesV1`. Remote strings and folder names are
not identity evidence. Multiple candidates require an exact choice. Confirming
an existing checkout uses the same `projects.open` attach and private-row writer
to record Source provenance without changing its accepted Project anchor.
Attached dashboards open directly within an accepted Source-bound checkout.
Without one, clicking an attachment on a repository Source opens that same retained
Source Open chooser, carrying the dashboard selection. Only explicit Open confirms
the checkout through `projects.open`; after acceptance the client opens the selected
dashboard. Changing to another Source drops the original dashboard intent. Choosing
a repository candidate alone does not bind it or grant Artifact access.

Open keeps request and pre-effect admission. Once Account-row acceptance is
acknowledged, later revocation does not turn the completed Open into an unknown
outcome; a new Open is admitted afresh. Cancellation and lost row acknowledgements
retain the existing unknown-outcome recovery. Account-switch display isolation
remains the UI lifetime owner's responsibility.

In 0.3 development source, Source clone uses the contributed Git materializer
and GitHub's existing REST metadata owner. Public GitHub repositories can be
discovered anonymously for HTTPS cloning only when the credential owner reports
no bound Connected Account. Missing credential services do not establish that
fact. Metadata discovery prefers the requester's bound account; unavailable or
rejected bound credentials do not fall back to anonymous or ambient machine
credentials. The forge's observed public visibility, not the saved locator,
authorizes no-auth cloning.
Known failures before checkout publication refuse with their typed code.
For a fresh clone, the optional `initialCheckout: { branch, commit }`
operand establishes local `main` when `branch` is `'main'`, or a detached HEAD
when `branch` is `null`, at the reviewed full commit before the private clone
is published. It never repoints an existing destination. The SCM clone
route verifies the returned snapshot without another Git read. A mismatched
branch/head returns `SCM_SOURCE_CHANGED`; missing head evidence returns
`COMMAND_OUTCOME_UNKNOWN`. Both preserve the created `destinationPath` for
reconciliation. The internal Project materializer forwards this operand and
skips its later branch checkout. A full commit in Open's `ref` uses this same
operand with a detached HEAD; branch names retain ordinary branch selection.
The branch-only `initialCheckout: { branch }` instead checks out that remote
branch with its upstream before publishing. `authentication: 'connected_account'`
requires the GitHub provider's bound-account HTTP materialization. The controller
keeps the header and forwards smart HTTP for the admitted repository over the
holder's binary streams. Target Git uses an operation-local, credential-free
loopback URL rewrite; no account token enters target arguments, environment,
files or output. The native endpoint ends with the Git operation. Target push
and branch publication use this same transport and connected-account owner;
ordinary local Git credential behavior is unchanged. Authenticated clone output
is omitted from its result.
Managed Session preparation runs this same controller-side clone owner through
the native holder's workspace-only stdio channel, before starting an Agent.
Reservation, Git, publication and readback share the target workspace source.
A terminal branch-selection failure after cloning returns `refused` with its
SCM code and a content-free `failureCause` naming `project_open.checkout_ref`.
The retained operation carries the same cause and original Open receipt.
Unconfirmed publication, uncertain worktree effects, and Account row submission
retain `outcomeUnknown` rather than authorizing replay. Open's existing redacting
file logger records failed and uncertain settlements, including the underlying
materialization error. Forge throttling stays `REMOTE_RATE_LIMITED` through SCM,
Open and its retained draft. GitHub repository discovery retains the HTTP status
and provider cause for permission refusals and throttles. A forbidden response
with `Retry-After` alone stays `REMOTE_REJECTED`. An anonymous quota refusal can
suggest connecting GitHub. An identified secondary throttle gives a retry time
without that prompt.
The person retries with a new explicit Open. Compact Open pages expose the
same cancellation path as desktop Cancel through the canonical page header,
returning to the origin while retaining draft choices. These source contracts
do not certify the loaded daemon.

Git's `activate(api)` registration is captured by the SDK's existing static SCM
snapshot owner, including entry history and commit capture/settlement handlers.
The host still rejects advertised capabilities without their handlers; Open
does not bypass that registry or fabricate repository visibility for saved
locators. The canonical clone parser supplies the provider URL-safety defaults.

In unreleased 0.3, failed hosting-repository reads retain the canonical Action
failure cause through `scm.hostingRepository.get`. Public Profile metadata
preparation returns that cause instead of replacing an authentication refusal
with an unavailable-visibility result. Private and unknown visibility keep
their existing handling; no provider exception prose is added to public metadata.

Where the daemon's incumbent Action Operations observer is available, the
receiving Open route observes the original attempt once and `outcomeUnknown`
retains that operation id. The mounted Open controller's Check invokes the
existing `action.operations.get` Action against the captured Home and Machine,
not the currently edited destination. Only the original scoped `opened` or
`refused` settlement clears the retained uncertainty; a running, missing,
mismatched or still-unknown observation never replays Open or deletes files.
The operation owner keeps its existing retention and unsupported cancellation
contract. Without an original handle, the screen offers inspection of the
destination folder and Projects list, not a guaranteed Check, resume or cancel.
An edited selection may retain a settled original attempt without focusing it.

In current 0.3 development source, finite Sync preparation and a true same-Workspace
linked no-op retain that same private caller context through the existing handoff
adapter's preparation and finalization. Requester rows remain invocation-local;
they do not replace the daemon's Account snapshot. Persistent relationship
creation, reuse or a linked route needing synchronization requires a lifecycle
and native transport that preserve the original caller authority. Where that
producer is unavailable, the initial preparation owner refuses with
`workspace_sync_update_required` before Account or workspace mutation. Project
Open reports that exact initial prerequisite refusal as not started; later,
replayed or uncertain failures retain their existing effect/outcome classification.
No background requester controller or custodian-credential fallback is implied.

### Reading and stopping an admitted operation (unreleased 0.3)

The requester can call `action.operations.list` with the retained Home and
Machine to discover their operations and terminal outcomes, including those
admitted through a Team grant. Get and Cancel also take the operation id.
Home routes the signed request from either an Account bearer or a paired-terminal
credential to the current installation. Terminal credentials retain their
automation authority. The daemon's operation owner lists and looks up operations
under the requester's Account and signals cancellation to a supported active
operation. List omits another Account's operations. Get and Cancel return
`not_found` for those addresses.
The requester operation uses a per-invocation sealed codec. It needs no grant on
the executor Machine or access to its content keys. The carrier is scoped to
the addressed Machine and requires the current 0.3 Home and daemon.
On the receiver, the exact local call uses the verified requester proof
retained on the current authorization. The installation may also sign the
exact Machine lookup under the signed operation purpose. The lookup applies the
requester's own Machine access when selecting its response.
For a pending Deploy, the daemon can sign the existing pending-cancel request
for that same opened Cancel address. Home's pending owner matches the stored
requester, operation and installation before applying its Source and revision
checks.
0.2 Homes retain the ordinary Machine RPC.

### Presented workspace observation (0.3 development)

Presented Session composers, Git panes and Reviews, and Project Changes/Git
retain the same workspace observation through `ScmStatusSync`'s existing
`ScmAutoRefresh` demand owner. The authenticated Machine's
`scm.workspace.watch.v1` request holds native observation until its last
presented consumer releases it. Changes enter the existing
`invalidateCoalesced` workspace queue; Session and Project refreshes consume
that queue. File details consume the resulting snapshot revision, including
edits whose Git status and line counts stay equal. Unchanged fallback reads
retain snapshot identity.

The selected SCM backend supplies ignored paths and observation inputs. Git
owns its administrative/configuration paths and ignore rules. Linux enrolls
one directory watch per visible directory, including new directories, and
re-filters after ignore-rule changes. macOS and Windows use native recursive
observation without a traversal filter. Named metadata inputs reuse the shared
file-watcher owner. Hidden workspaces release this observation; existing
agent-mutation refreshes keep their own lifecycle.

An OS watch-limit failure (`ENOSPC` or `EMFILE`), unsupported backend or older
Machine settles as typed unavailable with the existing SCM error presentation.
The incumbent external-editor fallback remains available. Observation adds no
retry timer, watch cap, setting or persistent state. These development-source
contracts do not certify a loaded daemon or a platform not exercised by QA.

### Accepted Session checkouts and the private Project library (0.3 development)

The daemon's `sessions/onHappySessionWebhook.ts` enrolls a checkout only after
the canonical Session report is accepted. Ignored reports, failed readiness and
PID placeholders do not enroll anything. `registerAcceptedSessionWorkspace.ts`
checks the authenticated Session ownership before using the private Account row
writer; a shared-machine custodian cannot write the requester's library through
its own credential. An unavailable requester channel is reported, not redirected.
SCM's inspected repository root is enrolled while the Session keeps its selected
nested directory. Proven hosting facts come from the selected SCM contribution,
not a second remote parser. Non-repositories are not enrolled automatically.

For a new native linked checkout, Git's ordered worktree registration proves the
main checkout (or bare repository) root. The shared WorkspaceRef materializer
accepts that main root first and uses its existing parent inheritance for the
linked checkout. Open applies the same proof before the first daemon report;
creating a worktree from an accepted checkout inherits that exact source's
Project. Explicit managed-child parents take precedence. Existing accepted refs
keep their anchors without recreating an absent main ref. An administrative
directory alone, including an unproven separate-git-dir main, supplies no parent.

Protocol's `projects/projectListProjectionV1.ts` is the shared UI/CLI projection
of accepted refs and Home-qualified organization rows. It groups by retained
Project anchors, never by guessed repository identity. Hide/Show changes only
`hidden` on the anchored organization row through `projects.visibility.set`
and caller-revision CAS, retaining pins and context.

Grouping (owner 2026-11-08) is decided at two moments, both by
`resolveWorkspaceProjectKeyV1`: when a checkout is accepted, and when an
accepted checkout that is still its own Project first learns its repository
identity (`enrichWorkspaceRefV1` with the accepted census). It joins the anchor
of the earliest-added checkout with the same Source or upstream repository
(`repositoryIdentity`, resolved by the SCM owner from the branch's tracking
remote). Checkouts without a remote stay separate, and forks separate by their
own repository. A known identity never regroups a checkout again. The person's
grouping is the checkout's explicit key: `projects.workspace.update {projectKey}`
joins an existing Project of the Home, and `projectKey: "self"` separates the
checkout (`resolveWorkspaceGroupingV1`). Existing duplicates are joined this way,
never merged automatically. Nothing else is rewritten: Sessions keep the key they
were stamped with, and a Project's Sessions, memory and usage are selected by
`projectScopeKeysV1(group)`, the anchor plus each member's own id. The other
direction has one owner too: `resolveSessionProjectKeyV1` maps a stamped key (or a
stale `metadata.projectId`) to the Project it belongs to now through
`createProjectAnchorOfKeyV1`, so context, prompt stacks, reach and saved
`projects` facets follow the group. Home queries (`projectSessionListFilterHomeQueriesV1`
with `workspaceRefs`, `usageQueryToAnalyticsRequest` with `projectScopeKeys`) send
the whole scope, and Usage options and the work ledger roll member keys into the
Project.

For a protected Session in 0.3 development source, the runner requests its
Prompt Library attachments and any selected Project prompt in one
`admitted_facts.read` operation. The daemon checks the current runner and
requester Home, reads the admitted Session, and renders the prompt layers in the
requester's Account scope. The layers share one Prompt Doc reader for that
preparation. The runner places Project text between inherited and Session
attachments. Account rows and encryption material stay in the daemon. A missing
optional Project context produces a Session notice. Required prompt failures
settle with a typed reason, and temporary transport failures can retry. Runners
that survive a daemon replacement can still send the two earlier requests to the
same daemon owner.

`projects.list` is an Account Action that lists the Projects the person added.
A Project is listed when its organization row exists and is not hidden, or, with
no row, when it was opened or set up from a Source. Opening adds it: the host
`projects.open` owner sets `hidden:false` on the requester's organization row
(keeping its other fields) when it accepts an Open invoked directly by any
caller (UI, CLI or an agent), but not when Open runs as a reviewed child of
another Action, such as a Session's project files. A folder only a Session
brought is unlisted ("From your sessions" in the + menu, newest first) until
`projects.visibility.set {hidden:false}` adds it. `includeUnlisted:true` returns
those too (each item carries `listed`), and hidden Projects are omitted unless
`includeHidden:true`. Exact checkout addresses stay separate from presentation
keys, and incomplete or explicitly limited results report their coverage.
The Projects renderer opens full checkout addresses and does not enroll folders;
folder selection goes through the admitted Open workflow.

### Workspace source (0.3 development)

Readers and writers of Project and Session workspaces reach files, metadata,
commands, tools and change events through one port, `WorkspaceSource`
(`apps/cli/src/workspaces/source/`). The source is chosen once per admitted
request by `selectWorkspaceSource`: this Machine's disk (`localWorkspaceSource`,
today's native leaves) or, when the Session placement owner supplies
`resolveWorkspaceTarget` to `createFilesystemEffectAdmission`, the Session's
execution target or an attached managed Project. The filesystem RPC registrar, the daemon filesystem Action
executor, the SCM registrar and the native-transfer registrar bind that decision;
Session runtime work reads the hosted Session scope's `workspaceSource`
(`bindHostedSessionWorkspaceSource`). Consumers read `currentWorkspaceSource()`.

For an existing remote workspace, the selected controller invokes the
`machineProvisioners` contribution through `machines.managed.acquire`.
Coder lists workspaces for the selected Connected Account and binds the selected
`existingWorkspaceId`. The SSH contribution binds a saved `remoteHostId`.
`prepareManagedWorkspaceAttachment` establishes the native transport and probes
the guest for holder support before Home admits the prepared attachment.
Home records an existing resource with manual lifecycle responsibility and
`until-delete` retention; policy admission (`admitManagedPolicy` and
`prepareManagedPolicy`) refuses retention sweeps on `until-delete` rows with
`permission_denied`. The bootstrap path uses the guest's existing user.
See [SSH credential custody](encryption-account.md#private-remote-host-catalog-03-development).

After the folder picker returns a path, `projects.open` uses
`materialization.targetManaged` to write the managed V2 Project workspace row.
The runtime address includes the Home, Project workspace ID, managed resource
ID, controller Machine and installation IDs, and guest root path.
Clients route the effect to the controller. `readWorkspaceSourcePlacement` and
`selectWorkspaceSource` use the exact managed address at admission.
An unavailable attachment settles as `workspace_target_unavailable` when there
is no target to bind. A matching directory on the controller cannot satisfy
that address. A warm target is bound to that exact managed address (including
the controller `installationId`) and requester Account; a different requester
Account or a replaced controller installation settles as
`workspace_target_unavailable` rather than reusing the channel or falling back
to local disk.

`sessionTargetWorkspaces.ts` owns the attached workspace source by exact
address and requester Account. Its Agent-less holder runs in `workspace` stdio
mode over the provisioner's stream. In-flight work, watches and Project PTYs
hold the channel while they use it. The last release closes the channel and
the holder exits. A later demand opens a fresh channel, including after a drop.
The retained attachment by itself opens no channel, and stopped or idle
managed Projects perform zero background provider polls or retry timers; a
stopped provider refusal (`managed_power_required`) settles after that single
demand attempt until an explicit user action or active-surface reconnect. An in-place Session
with workspace Agent placement uses its own holder in the guest, independently
of the Project's panel channel.

With controller Agent placement, the Agent process and its credentials stay
on the selected Machine. The admitted Session recipe supplies the guest
checkout address. The daemon gives the runner a relay bound to that exact
workspace holder command and root. Agents advertise support through
`capabilities.sessions.controllerWorkspace: true` in their manifest. The daemon
carries the declaration in its V2 Agent projection and uses the selected
Agent's runtime hook to restrict tools to the Session workspace file Actions.
A missing declaration or unavailable tool policy yields
`controller_workspace_agent_unavailable` before guest acquisition. On a Machine
whose policy runs Sessions in a sandbox such a start is refused with
`machine_isolation_agent_on_machine_refused`, because this Agent would run
outside it; the App doesn't offer the choice there. After a
daemon restart the runner marker identifies the local holder and relay socket,
and the accepted recipe supplies the address again.

An Agent that starts only on the computer it is installed on declares
`capabilities.sessions.sessionTarget: 'unsupported'`. Without that line,
`canAgentCliRunInSessionTarget` decides: a release or vendor recipe the target's
user can install, or a native program on this Machine that can be copied. The
start refuses with `agent_cli_target_unavailable` before it touches the sandbox
or server folder, and the Machine's Agent inventory publishes the same answer as
`runsInSessionTarget` so New Session can say it before Send. The inventory
assumes a Linux target; whether a copied program fits the real target is checked
at the start.

This optional declaration is part of the unreleased 0.3 Session capability
schema. A reader that understands the field treats omission as unsupported.
An earlier strict reader requires matching Protocol and manifest builds to
accept an affirmative declaration.

Applying a saved Session workspace Return to a managed Project reads the
requester's accepted workspace row, then uses that Account's registered
Project holder. If the attachment lifetime ended, the Project target owner
restores it on demand. The controller streams the reviewed entry to the
holder's native confined writer, which stages it in the guest's private
workspace-sync directory and uses the same preimage and recovery rules as
local Apply. Staging uses the native helper's filesystem operations and
requires the helper provisioned by the controller.

The binding uses AsyncLocalStorage because the canonical Action dispatcher
rebuilds the admitted context into the protocol-owned `ActionExecutorContext`,
which must not carry host-private objects; other host-private request facts
(server URL, requester credentials, SCM command runner) ride the same mechanism.
Work outside a request or Session is Machine-level and reads this Machine's
disk. Deferred work captures its source: upload finalize uses the source chosen
at init, a workspace watch keeps its source for its lifetime, and watch
subscriptions and the SCM status-snapshot cache are keyed by source id plus path.
Tests replace the unbound default with a failing source
(`replaceUnboundWorkspaceSource`), so a consumer that escapes its captured source
fails instead of reading this Machine. The default resolves at call time; a
chunk-split bundle test (`workspaceSource.bundle.test.ts`, the shipped CLI
bundler settings) proves it whichever module enters the graph first.

The local source returns bytes from regular files only. `open` and `readFile`
open non-blocking and check the opened handle, so a FIFO, socket or device
(including one reached through a link) settles as `workspace_file_not_regular`
instead of parking a daemon filesystem thread or streaming `/dev/zero` into
memory; directories keep their `EISDIR` reads. `open(path, { noFollow: true })`
also refuses a final link, which export hashing uses because its scan already
classified the entry as a regular file. This matters where the daemon reads a
folder another person can write, such as a Manage viewer browsing a Can use
member's folder.

A managed Project's presented Files and Git demand survives a controller disconnect.
The authenticated Home reconnect signal reattaches the current watch and revalidates
both sources through their existing admission paths. The first ready reply from a
managed watch also refreshes Files. A retained Project can therefore recover a
listing refused during controller startup even when Git is already current. A
Project without a usable Git watch still revalidates on the reconnect signal.
Git keeps the last successful snapshot while the replacement watch attaches and
the recovery read settles. Closed surfaces release demand.

See [managed Project recovery states](surface-states.md#managed-project-recovery-03-development)
for the presentation of these observations.

Path policy stays in `filesystemPathAuthorization.ts`: it uses this Machine's link
facts only for the local source; a target confines each operation to its root
with its own facts (`confineWorkspaceTargetPath`) and never falls back to this
Machine's disk. The target implementation is `createHolderWorkspaceSource`
(`holderWorkspaceSource.ts`): commands run as holder streams in the target
(`resolveExecutable` = holder `which`, tools = the target's own `rg`/`difft`),
and file operations run the process-custody helper in the target through a holder
stream: the confined read exchange (the helper's 1 MiB preview budget),
`workspace-confined-meta` (lstat, stat and realpath following links only inside the
root, list, readlink), `workspace-confined-write` (put with an `absent`/`any`/sha256
expectation published by no-replace rename, mkdir, rename) and observe+delete for
removal. Watches are holder `watch` streams. Creating symbolic links has no operation
and rejects with `workspace_source_operation_unavailable`; none falls back to this
Machine.

A managed Project's provider refusal keeps its typed code through target preparation
and the workspace holder channel. Files and Git can use `managed_power_required`
from the provider to offer the existing Start action for the admitted workspace.
If the Coder channel closes during an external Stop, the replacement stream
admission can receive the settled power state through Coder's workspace watch.
That observation ends when the Stop settles or the admission is cancelled.

Streaming producers (checkpoint materialization from `git cat-file`) write through the port's `openWrite` stream; workspace-export readers (manifest scan, file hashing, transfer resolution) read the exported workspace through the source, while export import/promotion into a sync or handoff destination stays this Machine's directory owner. Copy installs through `installWorkspaceTree` (stage beside the
destination, swap, restore on failure); folder ZIP download, prepared entry
exports and prepared entry imports stage through host temp space and reuse the
existing ZIP and confined capture/apply owners. Language servers of a target Session start inside the target through the source's long-lived `spawn` (`apps/cli/src/lsp/sourceProtocol.ts`); LSP sessions and roots are keyed by source. Machine members working in a target Session are served by the target's source: no per-member OS identity exists inside the container, so the container boundary, the source's workspace-root confinement and the member's Session access admitted at ingress gate the request (owner ruling 2026-11-12); without admitted Session access a member is refused, and this Machine's disk keeps the requester-isolated native channel.

In 0.3 development, Copy once supports unborn Git repositories, copying the
named branch and working files without requiring a first commit.

### Project definitions and guarded files (0.3 development)

`.happier/project.json` is a user-authored repository file. Protocol's
`workspaces/projectSetup/projectManifestV1.ts` owns its versioned known fields;
`projectManifestDocument.ts` keeps the known-field projection, original object,
exact text and diagnostics together. Unknown keys are diagnosed without disabling
otherwise valid declarations. Missing or invalid required fields remain invalid,
and unknown content supplies no execution authority. Structured field edits splice
the original text rather than serializing the stripped projection, preserving
untouched known and unknown values. Raw saves submit the intended text unchanged.

CLI `workspaces/projectSetup/projectDefinitionInspection.ts` owns passive native
detection. It returns tool/file/target references and separate toolchain and
Devcontainer selections, never copied command bodies. Unreadable, invalid or
dynamically unresolved sources produce per-file partial diagnostics while keeping
successfully detected entries. Inspection does not evaluate project code, launch
a tool, import declarations or write the project file. Package discovery and
package-manager selection live in `nativePackageScripts.ts`, shared with Local
Services rather than reconstructed by each consumer. Detection is not proof of
installed-tool availability or completed setup.

In unreleased 0.3 source, the strict `projects.inspect` Action takes the qualified
checkout address `{serverId, workspaceId, machineId, rootPath}` under `workspace`.
The `applications` read also returns the native owner's observation time. At the
existing UI Action acceptance boundary, the requesting Account records a compact
`repositoryObservation` on its exact private WorkspaceRef through the existing
mode-aware Account-row writer. The daemon's read Action receives no new write
authority. The observation contains
the observation time, coverage, checkout-relative application framework/runtime
declarations, and presence of the conventional Dockerfile/Compose files at the
checkout root. `absent` requires an observed absence; refused or uninspected files
remain `unknown`. The Source binding is captured at publication, and later row
reassociation cannot relabel the saved observation. A partial inspection retains
an existing same-Source observation and its original timestamp; the first partial
observation may be recorded when none exists. These are last observed facts, not
current repository state or deployability. Your code opts into the Source read
owner's join over the existing opened private checkout census: it selects the
latest observation whose saved and current Source id/revision both match. Missing
or unavailable Account data stays unknown. Other Source pickers demand no such
facts, and no row starts an inspection, scan or timer.
Its optional `read` selects demand at the same query owner: Overview and rail pass
their displayed `detectedRows`; Scripts (the default) reads every undeclared finite
Script reference (name and file, no per-row native resolution) and named Script
availability. Package discovery inside a repository skips paths its SCM ignores
(Git's standard exclude sources; tracked force-added files stay); a folder without a
repository is walked completely. A repository that cannot answer (for example Git's
`safe.directory` refusal) also keeps the complete walk, and
`scm/readRepositoryIgnoredPaths.ts` logs one warn per root to the local log file.
The ignore read does not wait behind the Git worktree mutation queue. Every result carries a `revision` hash of its
projection; a caller that passes the `revision` it holds as `ifRevision` gets
`{unchanged: true, revision}` with no body when the current projection is equal.
The UI keeps the last-good Scripts read per checkout and credential (a credential
mutation evicts it) and revalidates it that way on revisit.
`imports` reads complete compact offers across usages; `guidance` reads known
Script/Service declarations and exact native counts, files, coverage and diagnostics.
The editor reads only the lossless author document. Explicit `create` reads the
lossless document and complete qualified offers for available, unambiguous
preselection. Opened native rows request `detail` with exact `{source, usage}`
selections, while `tools` reads toolchain alternatives and every observed tool
requirement, including package managers, without native invocation rows.
Services selects service invocations; setup reads requester-bound review/readiness;
placement reads the manifest projection; execution reads an exact named command's
execution-input hashes and selected toolchain hashes. An execution read without a
command needs only the toolchain basis. Editor, Create, import/detail/tool/guidance,
placement and execution reads do not request setup readiness; their execution
owners retain fresh admission checks.
Overview and rail return only displayed detected rows when the project file is
absent or invalid, with aggregate counts, displayed file-group counts and distinct
source filenames in `detectionSummary`. Valid compact Scripts views keep script,
toolchain and setup facts but omit unrelated Service declarations; the Services,
editor and execution readers retain their own complete manifest. A valid declared
widget needs only named script invocations and fresh readiness. Full discovery still owns coverage and
diagnostics; selecting fewer rows does not hide a partial read or change import
ambiguity. Every read retains the exact absent/present file basis. Import, detail
and tools reads explicitly mark their declaration projection
`definitionScope: 'statusOnly'`; consumers cannot treat that status as a complete declaration list.
Only editor and Create reads include lossless raw text/original fields; Add requests
the editor read on click before its guarded write. Compact Scripts/import reads
omit invocation previews, and presentation reads omit execution hashes. The shared
UI reader keys demand by
checkout, credential scope and read selection so a preview cannot satisfy editor
demand. CLI
`projectNativeResolution.ts#inspectProjectImportCandidates` owns the import
selection projection: offers are available, unavailable, unresolved or ambiguous,
and only verified available, unambiguous offers are preselected. Passive PATH
resolution proves tool presence, not a pinned version; an unproved requested
version stays unresolved. Plugin detection offers also stay unresolved until
admitted effect resolution. Inspection runs neither version commands nor plugin
command/toolchain effects. Native import offers and named manifest native
commands carry optional `invocation` facts (`tool`, native `args`, `cwd`, requested
version), supplied by the same static intent owner as launch, even when the
installed tool is unavailable. They never copy a package script body into argv.
Tool rows derive from those references, detected toolchains and static Mise
tool declarations, not a fixed prerequisite inventory. `requestedVersion` is
the declaration; optional `version` is an observed installed fact, and
availability reports host presence, not satisfaction inside a native toolchain.
The managed JS-runtime owner resolves installed npm/yarn/pnpm metadata to the
actual JS entrypoint and an absolute runtime tuple, preserving its PATH overlay;
arbitrary PATH/Corepack shims do not establish installed manager/version facts.

`workspaces/projectSetup/projectManifestFile.ts` owns project-file reads and
updates through the existing filesystem `writeFileForRpc` owner. Creation requires
an absent-file basis; editing requires the observed file's SHA-256 basis. Invalid
intended documents are refused before writing. A changed basis returns a conflict
and the current file, so a caller can retain its draft, reload and review before
another save. This is the filesystem owner's best-effort check-then-write guard;
external editors can race the check, and it is not an atomic lock.

`projects.manifest.update` takes that same qualified `workspace`, `expectedBasis`
and intended `bytes`, returning saved/conflict/refused. It is classified as a
dangerous write and uses the shared configurable Ask-first default. The editor
model's Form, raw, native/plugin import, remove and reorder operations share this
Action through `projectManifestActionClient.ts`; none owns a second file writer.
Invalid raw drafts remain text and disable Form/save until valid. The Action
catalog projects these operations as `happier project inspect` and
`happier project manifest update` through the existing CLI compiler.

These are development-source contracts, with integrated package and loaded-runtime
validation pending. Visual editor composition is a separate integration step.
Setup consent, preparation and process execution have separate owners; inspecting
or saving this file grants none of them.

### Project preparation and finite commands (0.3 development)

`workspaces/projectSetup/projectSetupPreparation.ts` owns current-effect review
and preparation. It binds the accepted Home, Machine, checkout and qualified
Project from the canonical Account rows; a working directory is not Project
identity. Review includes selected native definitions, raw setup-input bytes and
revision-qualified environment binding references, not secret values. Configured
Action invocation approval and actual human setup consent remain independent.
The approving-Account client in `projectSetupTrust.ts` consumes the reserved-row
and persisted Account-mode contract in [encryption](encryption-account.md#project-setup-trust-03-development-source).
Finite setup admits consent once at entry and carries it through the run; withdrawing
a remembered grant affects the next invocation that needs setup effects. Exact
reviewed-byte comparisons, adapter leases and local Stop/cancellation still apply
before each command. If every command succeeds but the final review finds changed
bytes, the run returns success without recording completion, so the next invocation
reviews and runs the new setup. Environment-only preparation still refuses changed
configuration.

The safe `reviewedEffect.presentation` carries authenticated saved-secret display
names and explicit provenance availability. In current 0.3 development, the
preparation owner consumes the host-selected execution identity: only an
unrestricted host owner reads repository HEAD, branch and modified/untracked
state through the incumbent SCM backend. Member or unknown identities receive
unavailable provenance without daemon SCM execution. Open, passive inspection,
Services and Agent preparation share that owner; later execution reviews reuse
the admitted presentation. Missing labels stay null. Repository HEAD is context,
not proof that the reviewed file bytes were committed; clean or ignored files
without that proof remain unknown. These labels and repository context are
excluded from the semantic effect and execution-environment digests. Renaming a
secret or committing unrelated files does not invalidate consent; exact binding
references and relevant command, configuration and setup-input bytes still do.

Built-in native resolution keeps the semantic invocation from its static intent
separate from the installed tool's target-local runtime prefix and launch PATH.
Review and queued-command freshness use that semantic invocation and the actual
installed tool identity/version; execution still consumes the complete resolved
launch tuple. Equal installed versions in different directories do not invalidate
cross-Machine setup consent. Selected config overlays and contained executable
bytes remain reviewed inputs. The ordinary setup-authoring prompt and read-only
GUIDE disclosure consume `projects.inspect`'s `guidance` selection: known
declarations, exact native counts/files and partial-read diagnostics, alongside
current worker preferences. They do not qualify native invocations or guess
installed versions, and advisory facts never supply admission.

The strict `projects.prepare` input can retain a review preference as
`consentScope:'thisTime'|'untilChanged'`, only beside the existing
`expectedEffectDigest`. The canonical D18 review projection preserves it, but
the preference is not authenticated human consent, a Trust write or an invocation
approval waiver. A held operation keeps its original input and awaits the actual
human continuation owner; choosing a scope cannot silently resume it.

An explicit human one-time or Skip decision includes `heldOperationId` and the
current `expectedEffectDigest` on `projects.prepare`, addressed to the retained
operation's actual target checkout. Before any new finite admission, the same
operation runner validates requester, checkout, phase and active review, then
asks its existing producer to remeasure the current SOURCE/copy/target effect.
Only a matching decision resumes that invocation under its original reservation.
This prevents a one-slot operation from queuing its own preparation, including
when SOURCE and worker differ. Automation cannot supply this human decision.
Skip bypasses setup only for that invocation and writes no completion record;
normal native tool, environment, binding and final-effect admission still apply.
For an Agent's launch, the daemon remembers the person's Skip answer for that Session,
checkout and effect. A Run in the Session follows it instead of asking again. A one-time
answer is spent on the start it answers. Another person, another checkout, changed setup
or a restarted daemon asks anew.

The Scripts review's explicit human “Until it changes” decision separately uses
`projectSetupConsentDecision.ts` and the approving-Account Trust API to remember
the exact accepted Project and current producer-reviewed effect. For a held finite
operation, authorized V2 inspection refreshes its review before the Trust write
and rechecks consent afterward; the runner resumes the original retained invocation
without submitting a different preparation request. A missing current review
producer is typed unavailable, not permission to grant the displayed old effect.
This is not authority supplied by the Action's scope field or an invocation-approval
waiver. Scripts, Services setup and Session cards share this decision owner and
the same This time (default), Until it changes and Skip control. A skipped Service
setup declines the waiting Service intent; it does not report setup success.

`projectSetupSuccess.ts` stores confirmed setup progress under the target's Happier home,
outside the checkout and Workspace Sync. Reuse requires the same qualified
target, platform, reviewed effect, setup inputs and environment references.
In development source, each observed zero exit checkpoints the confirmed command
prefix; an explicit retry skips that prefix only after matching its reviewed basis
at admission. Setup is complete after every declared command and required native
environment finishes successfully. A new explicit Setup request reviews and
runs the setup again when it was already complete. An exact completion produced
while the request was waiting can satisfy it. Dependent Script, Agent and
Service launches can reuse an already completed setup. Changed bases and
explicit teardown invalidate prior progress. A checkpoint write failure leaves
the outcome uncertain and does not emit setup settlement. A settled setup process
releases its worker slot even when its checkpoint cannot be saved. The worker
does not automatically rerun that setup. Consent is not completion.

Development-source SCM removal, PR temporary-worktree disposal, Storage checkout deletion/retirement and committed
Sync-copy retirement consume
`projectCheckoutRemoval.ts` at their existing filesystem effect boundary. The
owner captures the accepted Account workspace and Project association before
bytes or references move, and runs `projects.prepare` with `phase:'teardown'`
under the containing removal operation's review, Stop and output lifetime.
Cleanup failure preserves the checkout; the removal's explicit `skipCleanup` choice
removes it without executing cleanup. Storage's final Trash collection and
restoration do not repeat teardown. Member-owned managed allocations reuse the Session
native member preparation and read bridge for cleanup; the original Account and
operation remain in the host, and Storage retains its existing native Trash move. Successful removal publishes the existing
Machine Service observation after filesystem and reference effects settle,
using the captured original root and identity; an unassociated folder has null
workspace and Project fields. Private managed Session deletion carries its original
requester and removal operation to the directory owner while the Session exists;
cleanup and the exact native removal closure are prepared before Home deletion.
After Home confirms deletion, that retained closure removes the directory and
settles the fact. A Home refusal preserves the directory. The post-deletion listener
supplies no executable authority. Remote Sync retirement carries the same live
operation through its admitted target request, so target cleanup review, output
and Stop remain part of the source retirement operation.

Development `projects.inspect` readiness uses `projectSetupPreparation.ts#inspectProjectSetupReadiness`
to compare target completion with the current passive `successBasis`, using the
captured requester's private review context, never custodian settings. Retained
operation success is history, not current readiness. Inspection captures contained
files, native references and adapter versions, with SCM provenance only for an
unrestricted host owner, without acquiring native
production or invoking a plugin's effect-capable command resolver. When those facts
cannot establish readiness, including unresolved plugin-native setup, it returns
typed `unknown`. Native evaluation belongs to the admitted execution lifetime after
setup consent; inspection neither evaluates setup nor grants consent.

Development-source SCM removal, PR temporary-worktree disposal, Storage checkout deletion/retirement and committed
Sync-copy retirement consume
`projectCheckoutRemoval.ts` at their existing filesystem effect boundary. The
owner captures the accepted Account workspace and Project association before
bytes or references move, and runs `projects.prepare` with `phase:'teardown'`
under the containing removal operation's review, Stop and output lifetime.
Cleanup failure preserves the checkout; the removal's explicit `skipCleanup` choice
removes it without executing cleanup. Storage's final Trash collection and
restoration do not repeat teardown. Successful removal publishes the existing
Machine Service observation after filesystem and reference effects settle,
using the captured original root and identity; an unassociated folder has null
workspace and Project fields. Private managed Session deletion carries its original
requester and removal operation to the directory owner while the Session exists;
cleanup and the exact native removal closure are prepared before Home deletion.
After Home confirms deletion, that retained closure removes the directory and
settles the fact. A Home refusal preserves the directory. The post-deletion listener
supplies no executable authority. Remote Sync retirement carries the same live
operation through its admitted target request, so target cleanup review, output
and Stop remain part of the source retirement operation.

`projectFiniteAction.ts` owns `projects.prepare`, `projects.script.run` and
`projects.compute.exec` intake through the shared Action policy and authenticated
requester/currentness boundary. Ad-hoc argv and cwd retain their exact semantic
input and require the current Project opt-in. Worker execution inspects the
immutable SOURCE declaration, reserves before canonical clean Sync, then reviews
copied TARGET bytes; changed demand never silently widens a held reservation.

CLI and UI finite delivery share
`actions/executor/projectActionPlacement.ts#resolveProjectActionMachineV1` in
Protocol. The shared composition reads current SOURCE declarations and Account
execution preferences through the same Action executor, then delegates exact or
pool placement to the existing worker owners. Clients retain their captured
Home/Account and original request identity; selection does not grant execution
authority or replace the receiving daemon's admission and preparation checks.

`projectSetupExecution.ts` consumes final host-authorized tuples and the existing
held PTY/process-tree owner. Accepted work is not success: sequential setup and
the requested command settle only on actual exit. Unconfirmed Stop or native
cleanup retains custody rather than settling cancellation. These finite commands
do not manufacture Sessions or enter Agent-start admission. The incumbent mounted
`session.terminals.run_script` path consumes this same finite owner instead of a
private shell startup command. Current terminal writers use typed launch intents.
The shared request parser accepts the 0.2 `initialCommand` field only as a reader
seam and normalizes it to `shell_command` before admission. The same platform
shell resolver and PTY owner consume that intent; it does not grant Agent
interactive authority. An older daemon's rejection of a typed `package_script`
request surfaces the existing daemon-update result for that operation, without
retrying as shell text or disabling ordinary shell and attach operations.
These are development-source contracts, not a claim of released availability or
completed package and loaded-runtime certification.

Development `machines.services.exec` enters the same Action-operation lifecycle
for finite service commands. Its default is Ask with `danger` safety. The target
daemon selects the current mounted service and exact generation, checks the
requester's current Environment permission, and repeats that check at the native
spawn boundary. Literal argv reaches the existing Compose/Exec owner without a
PTY or caller-selected host context. Finite results retain the existing bounded,
redacted stdout/stderr and exit code; Workflow completion classifies a nonzero
exit as a command failure while preserving that output.

Cancellation or a lost native exit acknowledgement is `outcome_unknown`, not a
successful cancellation or permission to replay. The existing native admission
retains uncertain custody. Withdrawal of requester/read authority withholds
finite output even when the native effect has settled. The closed wire target
also names a Deployment candidate, but candidate execution and current-service
`run` remain typed unavailable until P41 admission and P42's application-versus-host
environment carrier are consumed by this same executor. This is an unverified
development-source slice, not a claim of released or loaded-runtime support.

A watched, not-yet-deployed Machine service (an adopted Machine watch) takes
finite `exec` commands and `service_shell` terminals too (Plan 30 §3.2c). The
Machine-scope approval that selects the watch, the same admission used for its
control and logs, is the only caller check; there is no Environment to check.
An optional `service` on the `current` exec target and on the `service_shell`
launch selects one Compose member of a project-level watch. The watched plugin's
optional `ManagedServiceNativeLifecycleV1.serviceExec` role validates it against
that resource's own members and requires it when there are several. It also
returns the literal launch, which the plugin's own invocation Exec authorizes
and the existing `admitNativeServiceCommandForHost` /
`withAdmittedServiceShellForHost` owners run. A watch receives no Happier
secrets, so the launch carries an empty masking lease. One-off `run` stays
unavailable, and an Environment service refuses a `service` selector because it
is already a single member. An adapter without the role keeps exec and shell
unsupported.

Fresh Project-custody interactive terminals and Restart use that same current
preparation owner before opening a shell. The PTY consumes B4's complete
host-authorized command, arguments, cwd and environment rather than reconstructing
a login shell or restoring variables removed by native resolution. Restart reviews
before Stop and revalidates after retirement; refusal leaves the incumbent intact.
Warm exact-custody reuse does not reactivate setup. Literal non-Project terminals
retain their existing launch behavior.

Interactive Machine terminal RPC requires host-stamped `present_user` authority;
a current Machine grant does not turn Agent automation into a person, and a
Session-origin call cannot borrow interactive custody. This applies
to discovery, reconnect/output, input, resize, restart and close at the same PTY
owner. A typed `package_script` launch still delegates to `projects.script.run`
and its finite approval/output lifecycle rather than granting interactive custody.
Its installed runtime passes the same held isolation context through setup,
native environment evaluation, Script and explicit-argv final launch; unavailable
isolation refuses the effect rather than falling back to the custodian identity.
After person, requester and root admission, Project shells pass the daemon's same
held isolation context to the shared Exec finalizer. The host-private
`person_break_glass` kind is reserved for the present Machine custodian under the
shared-Machine contract below; SDK requests and terminal DTOs cannot supply it.
Installed native plugin and built-in environment helpers retain the admitted
request's local cancellation and physical custody. They do not re-read Home
authorization at each helper effect; the next request observes revocation.
The raw Machine Bash RPC likewise refuses automation, including Action-bound
requests; finite Agent commands must use their owning Workspace execution path.

### Shared-Machine execution and filesystem custody (unreleased 0.3)

The Workflow Run composer identifies the selected Machine's custodian before
Start through `WorkflowRequesterDisclosure`; this is presentation of admitted
Machine facts, not a second admission check. `Can manage` includes Machine use
and administration, but neither Use nor Manage adds a private Run reader.
Revocation is enforced at the next Start or fresh Machine read. Already-admitted
finite work is not cancelled by withdrawing the grant. In an accepted Run, a step
that is running finishes, and so do later steps that need no Session. The next use
of a Session is where the withdrawal takes effect: a later step that opens one, or
continues an earlier step's, ends the Run with `machine_access_withdrawn`. In the
Session of a running step, its own computer may still ask for what the step needs;
the person's App needs current access to start new Agent work there.

Machine `use` admission also permits requester-owned Workflows and schedules.
Each direct Run and scheduled occurrence consumes the existing Machine-grant
owner; revocation refuses the next admission while admitted Runs finish. The
review discloses full Account sign-in custody for the Run or trigger lifetime.
The daemon selects the guest's retained context and own Connected Account
credentials, never the custodian's profile or native login. Lost custody returns
`requester_custody_unavailable`: start a direct Run again, and a schedule
[says what it needs](encryption-sharing.md#access-keys). Machine access grants neither Account server access to the
other's private Runs. See [requester custody](encryption-sharing.md#access-keys) for
delivery, lifetime and terminal cleanup.

MI-1 extends that existing launch boundary to admitted non-owner execution,
including person PTYs, raw argv/shell execution and third-party stdio MCP Test,
probe and ordinary Session launches. Ownership comes from the verified Machine
admission's requester and custodian on the same Home/installation; a Team role,
Manage grant, caller-selected username or Session editor does not establish it.
Only an authenticated present custodian may receive the host-private
`person_break_glass` path. Non-owner execution selects the canonical requester
identity before policy-off, neutral-cwd and trusted-system-tool exemptions.
The 2026-11-02 owner ruling amends MI-1's mandatory member placement: sharing
is for trusted people, not a sandbox against malicious guests. Localhost reach
is accepted, including other people's development servers.

`resolveHostRequesterAgentPlacementForHost` consumes the shared
`resolveMachineAgentExecutionPlacementV1` policy projection. Linux with enabled
`memberProvisioning: 'linuxUsersV1'` selects `member`; otherwise every requester
uses the owner's Agent placement (`sharedAgent` when isolation is enabled,
`daemon` when disabled). macOS and Windows do not provision member users.
Native readiness is still required for an enabled isolation transport; a broken
member setup never silently falls back. Unknown requester custody still refuses.
When Machine policy selects `daemon` (the owner turned isolation off), Machine
RPC uses that placement for every Home-admitted grantee's own work, Use as well
as Manage, person or Agent (owner ruling 2026-11-23): open, files, Project
scripts, Services and source control, including Git push and forge actions such
as opening a pull request. `isRequesterOwnWorkPlacedOnDaemonForHost` is the one
decision; `machineRpcAuthorization`, Project Open and the MCP stdio admission
(`assertMcpStdioExecutionSupported`, which starts a guest Session's own MCP
servers) consume it. An unread
policy, an enabled policy and an enabled-but-unavailable policy never select it,
so Use keeps working inside isolation or keeps its typed refusal
(`agent_isolation_unavailable`, `machine_manage_required` for source control).
The policy is unread until the daemon's Machine registration settles. A Session
start that arrives then (`createSessionAgentIsolationMemberPreparation`) waits
once for that registration through the launch context's `awaitReadable`, bounded
only by the request's own cancellation, and then decides on the real policy;
a settled daemon pays no wait or extra read. A start cancelled first, or a policy
still unread, refuses `agent_isolation_unavailable` with reason
`metadata_unavailable`, which the spawn result reports as retryable ("this
Machine is still starting").
Placement binds nothing by path: on such a Machine the guest's Agent already
runs as the owner's operating-system user. Other people's Sessions stay behind
Home's Session proof, their terminals behind terminal custody, their Services
behind Services requester custody, and their Projects in their own Account rows.
Machine administration (host commands, installs, setup, desktop control) stays
Manage at Home and at its own owners. Route-specific admission, approval and
credential checks still apply.
Placement changes neither requester credentials nor Session ownership or the
Session's role at the Computer gate. Happier's Computer controls require Manage
to access the owner's real display. In fallback mode, a guest's Agent runs as you
and can do anything you can do on this Machine, including seeing your screen.
The grant controller exposes this same policy projection and the existing
preview/set Actions for the disclosure and Linux separate-user setup; visual
composition is a separate UI pass. Older daemons keep returning their typed
isolation refusal, which newer clients present without a private-RPC retry.

Public `session.spawn_new` preserves the original receiving Machine ingress through
the existing Session lifecycle owner, including its requester attribution and
launch currentness verifier. An ordinary custodian Session without private requester
birth still uses the same independent Account, held Home, physical Machine and
installation, and exact Session-owner qualification for native invocation. Any
retained attribution must match those qualified facts; its presence alone neither
grants authority nor makes that ordinary owner unknown. Scoped credentials and
foreign, malformed or incomplete private birth cannot take this ordinary Account
path. Qualification does not rewrite historical birth or create a second stamp.
Owner Agents retain isolated Agent custody with `separationRequired: false`;
direct or Team-brokered model selection does not confer person break-glass.

When a scoped Start or Resume has no selected requester credential, the daemon
still returns `agent_signed_out`. In 0.3 development its existing launch detail
carries `requester_agent_credential_required` in the authentication cause. The
Action and App use that cause to direct the person to their own credential.
Earlier replies that omit the cause retain the usual Machine sign-in recovery.

The installed Session Account Action preparer projects captured Account readers
from either admitted private birth or that independently qualified ordinary owner
custody. The latter still requires literal absence of the private capsule and
retains the exact Home, Session, installation and credential-currentness checks.
Home's wire authorization alone carries no private Account reader; Projects and
other Account consumers do not recover one from ambient daemon credentials.

Cold resume acquires any original retained requester runtime before Account or
Provider preparation and before constructing the child environment. The same
runtime/bootstrap publishes the exact existing Session's private credential
path, and automatic resume's final eligibility read uses those original
credentials too. Failed recovery never selects ordinary sign-in merely because
its Account matches: ordinary fallback requires independently qualified exact
owner custody and literal absence of the private capsule. Retained, foreign,
incomplete or withdrawn custody refuses without a child; historical Home facts
are not reconstructed from today's profile. Final launch rechecks that same
runtime before and after the private automatic eligibility read and after the
captured caller hook, so withdrawal there cannot reach child birth.

Home capability admission does not block ordinary verified Machine-custodian
person or non-Session Account automation solely because the new daemon
enforcement leaf is absent. This applies across the guarded families, not only
typed Session minting. Genuine Session-origin raw/file deputies still require
enforcement; an owner Account stamp cannot lend copied Session custody an old
daemon's file authority. Finalized typed Project/Session payloads consume the
existing canonical family/root proof and retain their native baseline, with
independent approval, scope/currentness and native-effect checks. Protected
non-owner Session admission still requires the leaf.

In current 0.3 development, guarded routed SOURCE and seed raw deputies consume
Home's admitted `receivingMachineAdmission`, not the role on the retained SOURCE
child. The receiver matches the original requester and its actual physical
Machine and installation before consuming receiving `manage` as full Machine
control, including for a non-custodian; Home already owns the carrier's
custodian fact. The fact comes only from the
authenticated Home socket or the existing peer-admission verification result;
there is no second grant lookup. Use, foreign and mismatched receiving claims do
not grant raw execution. Typed native children keep their existing member
isolation. The identity owner reconciles retained roots through one receiving
child projection from the WorkspaceSync witness, reviewed-child issuer proof or
admitted deployment child's existing private facet; that projection alone never
promotes a Session/Agent or a non-custodian to unrestricted owner custody.

Detached approval replay reacquires private requester custody through the
shared `daemon/externalActions/approvalExecutionAuthorization.ts` preparer and
the incumbent ingress owner. The Action executor decides Service Start approval
once, consuming the host-issued exact operation for a reviewed Move child.
The admitted Start consumes that decision without routing Ask again; explicit
reviewed-effect digest mismatch refusals remain in force.

A Workflow-origin Ask replays with its Run's retained requester custody,
whatever the Run principal: approval-origin currentness admits the exact
recorded invocation, and `acquireWorkflowApprovalRequester` reopens the Run's
Machine admission and requester bootstrap, the same custody the live Run
transport spends. Only a host-principal Run also carries the host Workflow
requester marker; the receiving authorizer still selects and separates the
requester from the installed Account.

Prepared review workspace materialization consumes the serving Machine's
Agent isolation policy at filesystem admission. A replayed Session-principal
Action can materialize a worktree on the host filesystem when its requester
has host workspace custody and the policy places the work on the daemon.
A guest Session requiring separate custody receives
`filesystem_identity_custody_unavailable` before Git touches the workspace.

When a replayed Machine Action invokes an Account-targeted Action through the
SDK, the runtime dispatcher uses that admitted requester's Account custody.
The parent replay keeps the Machine and Session recorded on the approval.

The existing Machine capability publication owner advertises enforcement/refusal
only after its existing resolved Home snapshot accepts protocol v1. Older, malformed or
unavailable Home facts omit only this leaf; native readiness is a separate fact.
This projection reuses the incumbent feature-refresh owner and adds no direct
feature request, timer or independent publication owner.

The metadata-only `capabilities.describe` response supplies protocol descriptors
for Run support preflight; it grants no execution authority. In current 0.3
development, capability definitions classify their detect and invoke effects at
the existing capability-service owner. The service resolves the selected method
or effective checklist/overrides before shared discovery, then consumes the
requester effect executor once for the complete operation. Private reads, file
writes and native probes consume the canonical Machine placement or the existing
requester-native filesystem-effect child. The disabled-policy fallback uses the
daemon's operating-system user while retaining the admitted requester. The child
receives the selected Account id and launch PATH, not daemon credentials or
settings; Account-backed probes without requester material remain unavailable. Machine installation consumes the admitted Manage role at its
existing owner. Unclassified effects remain
protected. Memory-only facts do not require filesystem custody; a model-list
probe is not assumed public merely because its result is a list. Finite work
observes local cancellation without a second effect-admission decision.

First-use requester-native operations prepare the member identity through the
existing reviewed `linuxUsersV1` policy and setup owner before probing that
identity with the native member-readiness owner. Their operation snapshot carries
that observed member readiness; an unavailable shared-user readiness projection
does not prevent member preparation. This does not publish global effectiveness,
infer member consent from legacy enablement, or admit a failed native probe.
Retained Session launches use the same member readiness projection when their
prepared native lease matches the requester and the guest's shared-user startup
proof is still unqualified. Exec keeps the member's RunAs and Session material
checks.

In current 0.3 development, a Session's native attachment channel retains its
exact admitted requester alongside its workspace, upload state and issued
handles. RPC authorization consumes that custody for upload continuations and
issued-handle downloads after the Session runtime binding is released; another
requester cannot consume it. A fresh native upload still requires a bound
runtime. Ordinary owner uploads without a native channel retain their existing
Home admission path. This describes source behavior, not loaded guest validation.

The direct Machine Action transport retains the accepted Action context's
authority when no separate authority argument is supplied, together with its
Session/Workflow caller provenance and original Machine receipt/currentness.
Local execution alone establishes neither owner nor person authority. This
preserves owner inventory probes without lending copied Session or member
contexts the daemon's filesystem/process authority. These source contracts are
not proof of complete registered-ingress enforcement or native readiness.

The shared `selectHostRequesterExecutionIdentity` selector qualifies the custodian
and admitted Manage grantees on the physical Machine for unrestricted execution. A present person consumes
the existing `owner_person` classification; no native isolation provisioning is
required for their other Machine execution. The 2026-11-27 owner ruling amends
this for interactive terminals only: `resolveHostRequesterTerminalPlacementForHost`
places a present Manage grantee who is not the custodian (`machineManager`) as
their own member user wherever the Machine policy selects `member` placement,
and `resolveHostRequesterTerminalIdentityForHost` runs that terminal, its Machine
shell root and its native sign-in scope as the same separated member identity a
Use guest has. An unread policy refuses with `agent_isolation_unavailable`. The
custodian, isolation-off or shared-Agent placement, service shells, package
scripts and Manage's other host operations keep the person placement. Use retains its
requester custody and consumes the Machine placement policy; unknown requesters
still refuse. Non-Session Account
automation retains its existing filesystem, SCM and Machine MCP operations; it does
not become `owner_person` or receive interactive break-glass. Existing local
caller/attribution, requester bootstrap and signed Session origin survive the
manager-to-authorizer projection and disqualify Agent/Session execution from
that owner-automation path. Filesystem and MCP effect owners consume this one
qualification, rather than deciding ownership independently. Existing Agent
Bash and person-only interactive-terminal restrictions remain unchanged.

The installed Machine filesystem admission consumes the receiving connection's
authenticated Home together with its physical custodian/installation and the
original verified requester custody. Raw Machine RPC carries Home's derived
requester receipt outside encrypted operands. The HTTP Action relay retains the
same Action-aware receipt under its exact installed-daemon guard; its reserved
transport is not reinterpreted as a new raw grant. The canonical external-Action
owner verifies the original principal, Home, installation, envelope, effect and
target before producing its host-private requester facet and currentness closure.
Supported older-Home and direct authenticated Action HTTP callers without a raw
receipt use that same verified root, reconciled with the actual physical receiver;
no Machine role or custodian requester is invented. Mere authorization-object
presence, unsigned local control, or a mismatching supplied receipt cannot take
that path. Currentness rechecks the original effect/target and local installation,
and Session/Agent provenance still goes through the one requester selector.
Approval replay retains that original requester proof on its host-private
authorization carrier, including the existing private Account execution ports;
it does not adopt the approving person's identity. Physical filesystem effects
check both the receiving context's currentness and the original requester proof,
including when the original Action context is nested in a Machine RPC context.
The proof establishes requester custody, not permission for a different effect:
the existing signed approval-origin and Home effect verifier still authorize the
actual requested operation. Serialized authorization alone carries no private
proof and must pass canonical preparation again.
A missing advisory saved-profile Home
descriptor does not discard that held identity. This single admission covers
legacy and semantic file IO, browser/search, diagnostic log bytes and mounted transfer
preparation; a caller-selected root does not supply custody. Missing or foreign
Home, non-owner or genuine Session-origin custody, and withdrawn admission still
refuse before private bytes or mutations. Refusals retain a typed error and a
closed file-only phase/reason diagnostic without paths, contents or credentials.

Protected owner calls targeting a Session retain the existing Home-stamped
Machine receipt, checked against the physical Machine custodian and current
Session binding, rather than assuming that the target's Session owner is the
caller or the Machine owner. The receiving Session uses the held Home and local
installation for the existing currentness verification. Genuine Agent sources
remain restricted, and absent receipt/identity facts are not adopted as owner
authority.

The immutable requester attribution's `serverId` identifies a saved CLI server
profile, not the canonical Home. The existing private requester custody,
bootstrap and credential scope therefore carry a separate optional
`homeServerIdentityId`, captured from the held or verified Home at birth.
Recovery preserves and compares that retained Home; a historical record without
it cannot acquire a Home identity from the currently selected profile. This is
host-private custody, not a new public Session birth field or SDK serialization.

Requester Session custody survives a daemon restart when the retained Session,
Account, Machine, installation, server profile and Home still match current
admission. In 0.3 development, spawn refusal diagnostics name the mismatching
field or unavailable Home through the existing launch failure cause. They carry
no identity values or credential material.

A Session's marker also keeps `commandSecretCustody`: the Account, and for a guest
their own user and folder on this computer, that may receive a secret its Agent asks
for. It holds no secret. A restarted daemon can therefore still deliver one, including
for a request made before the restart. For a guest it reads the current isolation
policy and the existing member user again and never sets one up. A guest whose Agent
runs as the daemon's own user gets the file as the owner does. Only the guest can
answer, a saved secret is opened with the guest's own sign-in, and the request carries
`sharedComputerUser`, so the App says before sending that people with access to the
Machine can read it too. Without this field (another Account, or a guest whose Agent
runs as the separate `happier-agent` user, which can't read the daemon's file) it
refuses with `target_unavailable`.

Ordinary native owner Sessions can lack requester-child custody, including on
resume, but absence of in-memory scope does not bypass an existing protected
custody file. MCP and native Exec/SCM share the exact-file discriminator: only
genuine `ENOENT` or the exact retained original tuple/Home with the same original
credentials can constrain an independently proved current Account/Machine/exact-
Session source. Malformed custody, missing or foreign birth Home/Account, and a
different unrecovered bearer refuse before MCP effects. Successful canonical
scoped recovery, including a different bearer, retains its existing path.
The Session-open context supplies its original held profile id and Home, not
the ambient profile, to that exact read. Nothing adopts old credentials, a
different catalog or today's Home. This produces owner-Agent identity, never
present-person authority.

That same qualified ordinary owner custody enters the existing Project native
launch preparer for accepted associated Projects as well as unassociated
directories. Project trust, setup review, selected-secret resolution and native
environment preparation still run; missing historical birth is not manufactured
to satisfy them. The preparer captures settings from that qualified runtime's
Account and held Home, never an ambient Account snapshot.

Native invocation resolves identity lazily after requester recovery, before
native preparation hooks or execution, and reuses that qualification within the
invocation. This identity requirement is independent of the optional native
isolation-policy port: an absent port supplies no policy snapshot, not a claim
of disabled or effective isolation. Qualified owners remain usable; members
without the required transport and unknown requester custody refuse.
It rechecks the tracked Session, held Home, local credentials and
installation at use; their withdrawal cannot retain the qualified identity.
Existing requester attribution or private scope, including malformed or
incomplete historical custody, cannot fall back to the ordinary-owner path.
Enabled or applying isolation still requires observed readiness and its supported
launch transport. Loaded replay and usable member isolation remain unverified.

Grant-based PluginExec and resolved-Agent native launches carry that same
host-private invocation identity into the existing Exec owner. A plugin's process
grant is not requester identity. The Machine policy alone selects the shared-user
or daemon fallback when separate users are not enabled/available; a plugin grant
cannot turn unknown custody into an owner identity. Cold requester recovery and a subsequent
invocation preserve the original custody rather than creating an owner fallback.
Project launch refusals retain the outer error code and their closed causal leaf
through the existing private `{code, stage}` carrier. Runner startup file logs
project only the closed reason at `agent_runtime_open`; callback qualification
logs identify the refused phase and Session without credential or path values.
These diagnostics do not establish the cause of a loaded failure until that
Session's actual launch is replayed.

The canonical Machine reader also recognizes the complete validated response
generation of the supported `.17` owner-only exact GET. That private legacy
proof preserves ordinary Account-Session startup against an older Home without
inventing an access grant. Missing access on a modern/mixed row is not proof;
the same exact installation, held Home, Account currentness and revocation
checks remain. API automation does not use this legacy Session seam.

Closed local API-token custom-tool commands qualify their own Account through
the existing authenticated Self reader and the same exact Machine-row/local
installation boundary before catalog access. Opaque API tokens are not decoded
as Session JWTs. This path carries owner Account automation through the existing
MCP source reader; it cannot replace retained Session custody or grant person
break-glass.

Filesystem admission is the corresponding no-spawn boundary. The existing
filesystem path/effect owners must consume requester identity and host-granted
extents through actual read/write/search/copy and transfer byte custody. Explicit
roots, additional directories and accepted Workspace references do not grant
host rights. Session MCP and legacy aliases retain their transport shapes but
delegate to these same owners; copied Agent context cannot acquire unrestricted
present-owner filesystem authority. Until identity-bound effects are supported,
a typed no-effect refusal is the safe result, not effective usable isolation.

The daemon and trusted Session runner retain credential, transport and lifecycle
custody. The Machine owner can inspect keys and selected material actually
delivered there, including after per-member identities are introduced. MI-1's
isolated payloads still share `happier-agent`, including the owner's isolated
Agent: selected Provider material, Direct-delivered keys and readable Session
MCP context can be copied by peers. This is not full Account confidentiality.
MI-2 owns separate requester users and private checkouts. Native readiness and
the composed Linux execution/file/MCP journey remain required evidence; desired
enablement, a registered adapter or a typed refusal does not close that gate.

MI-2's unreleased development wiring carries the admitted requester and separate
canonical Home through the existing setup, selected-material and Exec owners.
The explicit reviewed `memberProvisioning: 'linuxUsersV1'` template authorizes
provision-on-use; historical `{ enabled: true }` alone does not. The existing
P10 member provisioner owns the deterministic `hpm-` user, private home and
checkout root, exact fixed-binary RunAs rule, and host-private pinned UID
binding. Session birth remains authoritative on resume. Owner-person and
supported owner legacy execution do not adopt another member's identity.
Under the explicit reviewed template, the owner's Agent also receives its own
derived identity. Historical enabled-only execution uses the shared Agent user
for owners and use guests alike; disabled isolation uses the daemon user. An ordinary owner Session without private birth uses
its exact admitted Session and physical Account custody; failed requester
recovery never supplies permission to borrow the current viewer's credentials.

An admitted Manage grantee can open or restart their own unqualified Machine
shell without an accepted Project checkout or provisioned isolation. Machine
custody retains the requester; Manage does not permit attaching to another
person's live terminal.
An unqualified shell remains Machine intent even when its working directory is
inside an accepted Project.
Explicit Project and Session targets keep their requester Account owners.
Use retains its admitted Project/Workspace Sessions, requester terminals and
finite Project operations. In development source, Project Open Sync uses only the
requester's prepared private checkout; its target bootstrap and Sync agents run
through the native member process, and the requester-owned relationship retains
that captured identity for later transfers and reconnects. Its credentials use a
Sync relationship scope in the existing private requester-custody store;
automatic conflict recovery
requires that exact retained relationship capture at daemon ingress.
Project Open worktree creation also runs in that captured native member process
in 0.3 development. Its source must be the exact accepted checkout in the
requester's private root, and its reviewed destination is another direct child
of that root. SCM owns Git worktree creation and metadata inspection. A linked
worktree can be reopened when its shared repository metadata remains inside the
same member root; a host or another member's repository is refused.
Add Machine uses this same path for a Can use destination (owner ruling
2026-11-14). `resolveWorkspaceSyncDestinationPlacement` in
`apps/ui/sources/sync/ops/workspaceSyncRelationshipCreate.ts` reads the
published Machine access fact (`canManageMachine`) once. For a Can use Machine
other than the source, it runs `projects.open` on that Machine with a `sync`
materialization that creates the relationship. The source-run
`workspace.sync.relationship.create` is not used. Home admits Project Open with
Use, the native member owner admits only a direct child of the person's own
member folder, and a cold member is provisioned on this deliberate Open. Later
writes run as that member. Arbitrary Machine paths, replacing a non-empty
folder, relationship replacement and worker clean copies still need Manage.
Add Machine shows `machine_manage_required` for the last two instead of
offering them.
The remote Session handoff payload uses the prepared finite-transfer listener
over Iroh `happier/machine/1`. The target installation signs its Home carrier
request and opens the tunnel with its locally generated proof key. The source
binds its retained Agent bundle and managed seed to the grant. If Iroh
acquisition is unavailable, the receiving daemon returns `transport_unavailable`
for both same-Account and cross-Account handoffs.

For an original Account Handoff, managed wake preparation and readiness read the
exact admitted destination's Machine presence through the current requester
Account on its Home. The signed Handoff admission still authorizes the effect
and binds the Session and both installations.

Session handoff with a workspace copy or new Sync link uses the same capture
owner (owner ruling 2026-11-15). Before any workspace effect, the SOURCE
coordinator calls `daemon.sessionHandoff.workspaceCapture.v3` on the TARGET.
That is the one TARGET-only phase of the Home-admitted `handoffPreflight`
family, and it carries the sealed requester bootstrap. The TARGET decides once
with `requiresRequesterWorkspaceCapture` from its admission. The custodian and
Manage grantees get `not_required` and keep native placement. Anyone else gets a
member capture in their own folder, created by the Project Open capture owner
(`preparePrivateProjectOpenCheckout` and `retainPrivateSyncCapture`). That
capture writes both endpoint WorkspaceRefs with the requester's own credentials
and returns their ids, which the SOURCE uses for its Sync phases. Any other path
gets the checkout owner's one refusal, `workspace_private_checkout_review_required`
(the same code Project Open uses), before anything is written. Ingress and the
same-Machine in-process entry refuse a SOURCE-writer preflight or prepare that
does not reach a matched capture with `machine_manage_required`, using the same
predicate. The SOURCE's terminal call (`release: true`) releases the capture
unless a link it created now owns it. A newer capture of the same Session by the same person replaces an
abandoned capture, and a daemon restart drops it.
For the same requester on a separate-users Machine, the handoff's Session import
and its working-directory creation run as the member. When the TARGET admits
PREPARE_TARGET_V3, it prepares `prepareMemberSessionHandoffImport`
(`apps/cli/src/session/handoff/agentBundle/memberImport.ts`). That decision uses
the same capture predicate. The job runs a `session_import` effect in the one
member Workspace effect child (`happier workspace-effect`, the child Project
Open, Sync and Can use SCM reads use), with the member folder as its working
directory and the member's HOME. All of these effects launch and talk to that
child through `workspaces/activation/workspaceEffectProcess.ts`. The child loads
only the admitted Agent plugin, creates the contained cwd, runs the Agent's
`importBundle` and returns its native result, which the host projects once. A
target outside the member's folder gets the checkout owner's
`workspace_private_checkout_review_required` before any job starts. Host plugin
services are not bridged into the child, so an Agent whose import needs them
fails with a typed error.

In 0.3 development, target preparation fetches the Session bundle before it
starts the member child. The Machine socket relay resolves both Machines
within the socket's Account. If that lookup refuses a transfer open, the
requesting socket receives a transfer abort for that exact request. Handoff
publishes `transport_unavailable` through its prepare result and retains
the source recovery path.

Machine-level shell, setup scripts, package installs,
service execution/control, reboot, elevation and firewall configuration require
Manage. Home decides the role once; the terminal intent/custody owner consumes
that admitted role to distinguish Machine shells from Project terminals.
For managed Project shells, a signed List, Open or Restart reads the exact
workspace row from the requester's Account on the bound Home. The daemon
requires the full accepted address on its current controller installation
before discovering or opening a shell in that checkout.
Raw command Actions retain the same Home admission and requester classification
while preserving captured stdout and stderr. Manage permits host execution;
requesters without Manage retain their native execution protection. Project package-script terminals
consume the requester's accepted Project and finite Action owner.
Machine Manage is full Machine administration, not ownership of another
Account's Saved Secrets or Sessions on other Machines. Default member separation
does not restrict a privileged Machine administrator.

In development source, routed Project SOURCE and seed transports keep their
original root context and carry a separate receiving Machine admission. Only an
admission matching the requester and actual receiving Machine/installation
supplies that authority; a role for another Machine or actor cannot substitute.
Typed-native bind phases retain their existing admission without a second
receiving-role lookup.

Single-actor Machine admission, opening and role queries project only that
actor's direct grants and Team/Group memberships. Grant editing, recipient-envelope
preparation and publication still read their complete audiences through the same
role evaluator.

The own-requester isolation-status read uses the existing Home admission even
when invoked from the owner's local CLI or daemon root-control path. The
receiver accepts the selected profile label or its held canonical Home identity;
the read neither provisions an identity nor infers native readiness from access.

The member workspace is mode `2770`, owned by the member and the daemon's
primary group. Operators should use a daemon-only primary group: unrelated
local accounts in that group retain workspace read/write access. Root and the
Machine owner remain trusted; member identities do not restrict ordinary
world-readable host files.

Set and own-status qualify native readiness through the real noninteractive
launch shim. Native operations consume the admitted member binding, and Agent
CLI resolution consumes the selected managed runtime, without a readiness probe
per operation or tool resolution. Missing member bindings retain the existing
owner setup flow. A shared-agent successor whose only missing fact is its
withdrawn runtime publication demands one observation from that same native
readiness owner at explicit launch admission. The owner publishes the result;
later launches consume the held fact. Classified native failures remain
terminal, and background folder reads do not trigger this observation.
An actual failed launch can invoke the same readiness/repair
owner; Ask may prompt and None may refuse. A repaired launch remains a visible
failure for retry, with no automatic payload replay. RunAs authorization is
enforced by the actual shim launch, without a separate `sudo -l` query or
privileged sudoers-file comparison.

In 0.3 development, Agent exec requests declare transient launch dependencies in
`requiredFiles`. The Pi argv owner pairs every extension and tools config with
that declaration. Before a Unix native identity switch, the exec finalizer
selects declared generated files for publication by the existing native shim.
Direct file arguments are rebased into transient `files/` material; dependencies
under a materializer-projected native config root retain that root and relative
layout. Arguments and JSON environment config consume the same path projection.
Already selected native bytes are reused without reading the member home back
through the daemon. An unreadable source fails with
`agent_launch_required_file_unavailable` (`materialization` / `unreadable` and
the filesystem cause code). The native adapter still requires every declared
file in the selected material, refusing `not_materialized` before RunAs or Agent
spawn when its producer or native root is missing. The shim owns publication
and native cleanup; the plugin retains its host-file lifecycle. Ordinary host
launches keep their existing file lifecycle.

Managed Session targets consume the same required-file selector. Exec carries
the declaration through the supervisor and holder to awaitable target launch
preparation, including workspace PTYs. The target publisher rebases generated
files into launch-specific directories under the Session's existing private
guest directory, with POSIX destination paths independent of the runner OS.
It uses the existing managed channel file transport and verifies delivered
bytes before starting the Agent; carrier closure alone is not publication.
Files remain mode 0600 and existing Session cleanup owns their removal. Only
the target launch environment reaches the Agent; host environment values are
used for path projection and never forwarded. Source and publication failures
retain `agent_launch_required_file_unavailable` with their materialization reason.

In 0.3 development source, managed-target acquisition also publishes the Agent's
`IS_SANDBOX=1` environment assertion only when the creating provider recorded
`resource.origin: 'created'`. Placement merges that admitted Agent environment
after credential-path projection. Happier-created isolated containers and VMs
therefore retain root/bypass support; personal Machines, adopted SSH hosts and
targets without creation provenance receive no generated sandbox assertion. The
Claude launcher does not decide target ownership or add its own root check.

Claude declares its generated MCP configuration and startup-instruction files
through that same `requiredFiles` contract for SDK queries, unified terminal
hosts and SDK-to-terminal presentation. Terminal plans carry the declaration
as data; the Session's captured native Exec authority owns finalization and
file selection before the terminal process owner starts the finalized launch.
PTY hosts pass its private stdin preamble to the existing
`createTerminalNativeLaunch` framing owner, which keeps startup markers and
selected material out of visible output. At the Exec-to-terminal boundary,
transports without frame support refuse a nonempty preamble with
`terminal_preamble_transport_unsupported` before launching. This includes
tmux, zellij, private launch-spec runners and same-pane inherited stdio;
launches without a preamble retain their existing behavior.
The matching unreleased 0.3 SDK and host readers reload together; older strict
development readers reject the terminal-plan field rather than ignoring it.

Requester identity and placement are admitted once per operation and carried
through preparation. Member preparation checks local custody once without
rereading Machine policy. Prepared native material and workspace roots feed the
same admission. For member-separated Happier CLI terminals in 0.3 development,
the prepared native operation supplies the admitted Home's application address.
Open and Restart pass it as a CLI argument for typed commands, Session attach,
and ACP sign-in. The member signs in with their own Account, and daemon control
and credential variables are excluded from the native launch. If the Home
address is unavailable, the terminal returns `requester_home_unavailable`
before PTY spawn.

For a fresh Agent command in a member terminal, Open and Restart also carry
the admitted portable Home identity and Machine ID into the CLI launch. The CLI
consumes that execution target once and requests `session.spawn_new` through the
signed Action owner with the member's Account. Session creation has its own
admission and preserves its refusal. The member's CLI and local control daemon
use the URL-selected profile for local settings and state.

The separated member's CLI and its autostarted daemon use the member's
Happier home for writable install, tools and plugin state. The published
CLI payload under `/opt` supplies the executable and bundled code. The
Machine can register and serve its control API if its plugin runtime is
unavailable. Foreground Agent admission needs the daemon-applied Agent
registration and returns `PLUGIN_DAEMON_RUNTIME_UNAVAILABLE` when that
runtime is unavailable.

Withdrawal applies at the next admission and cancellation stays
local. The ACL owner writes the complete access ACL, closing normal group/other
grants and replacing directory defaults in the same `setfacl` invocation. Its
nonzero exit detects unavailable ACL support; no `getfacl` read-back is required.
Access loss closes open-ended interactive access; already-admitted
finite work finishes before native retirement. An idle terminal viewer's byte
read may stay one held RPC for up to half its RPC budget, so it never outlives
its next Home admission by more than that. A Manage→Use downgrade closes the
requester's Machine-custody interactive terminals through the existing Home
access-change cleanup, with the existing typed stop cause; Project/Session Use
terminals and member identity remain available. Reconnect cleanup consumes the
same current-role projection. Full Machine access loss ends every held
read of that requester's terminals at once, including a finite PTY that keeps
running, and only a Machine-admitted read with an RPC budget is held. An idle hosted Session is not
an exited process. PID-map absence alone does not prove forced-death material
cleanup. These source-level boundaries do not themselves prove kernel
confidentiality; the composed Linux and loaded-runtime checks own that evidence.

Machine-native lifecycle captures use a separate host-private `machine_native`
execution kind at the existing Exec finalizer. Only their declared system tools
with no requested cwd or Agent/Project launch intent retain daemon identity
without a Workspace proof. Plugins cannot supply this classification in an SDK
request. Explicit cwd, Agent launches and package/managed binaries retain their
normal isolation admission; this is not the person's terminal break-glass path.

The existing operation attachment separates original admitted
`sourceWorkspace` and actual Script `{name?,source}` from the current output
Home/Machine/checkout/cwd/terminal. Script identity survives its setup steps;
standalone preparation and ad-hoc execution do not invent a Script. After the
real PTY exit observation, that same attachment retains a numeric `exitCode`
when one was observed, including failed setup and Script runs. Unknown exit
observations are not converted to zero. These facts feed Account-qualified
operation selectors for runs started by any client, not a client-local run log;
arbitrary executor failure details remain private.

Ordinary Action Wait returns an already-recorded uncertain observation even while
the operation retains process custody. Retirement still waits for actual physical
settlement; observing uncertainty neither claims an exit nor releases that custody.

### Managed resize (0.3 development)

Managed resize uses the finite `machines.managed.resize` Action and the existing
Manage admission, approval and operation owners. Its approved input captures the
desired size once; execution does not re-evaluate policy, declarations or a
current-intent fingerprint. The portable managed driver sequences any required
stop, native resize and restart, then settles from the provisioner's observed
size. A successful native command alone does not establish the requested size.
The provisioner declares support and restart requirements per CPU, memory and
disk dimension. Missing support returns a typed unsupported dimension instead
of replacing the managed resource. Resize adds no retained desired-state loop.

### Managed guest display names (0.3 development)

The portable managed driver in `packages/cli-common/src/machines/managed/`
owns paid submission, retained-identity recovery, native bootstrap readiness and
enrollment sequencing. The CLI supplies its Home transport, selected credentials,
native role invocation and private system-task adapters rather than a second
driver. `runManagedMachineEnrollment` in the shared system-task owner is the one
SSH/native install and ordinary pairing recipe; CLI source-payload upload remains
an installation IO strategy, not another recipe. These source contracts do not
by themselves establish a complete app-host creation journey.

`reconcileManagedMachine` accepts a `ManagedReconciliationTransport` from the host.
Enrollment receives resource-bound native exec and file I/O or the selected SSH
carrier. A hosted caller can supply a worker-issued `bootstrapRegistration`
scoped to the managed machine and guest installation. The transport receives it
as a separate private argument for guest delivery. The worker and authenticated
socket path own issuance, consumption and readiness.

The same portable owner validates submitted and recovered native identity facts
against their captured Home row and provisioner schemas before factual reporting.
It also joins each host's selected role-purpose declarations to the admitted
launch's exact Account selections, retaining configuration revisions; host adapters
do not resolve another default or duplicate either decision. Transport authority
and operation lifetime remain with the invoking host.
The shared `prepareManagedMachineSetupApplyInput` constructs the reviewed preset
setup operand for both hosts, and `applyManagedMachineEnrollmentIsolation` derives
the enrollment isolation change from its preview. Their existing checks remain
one owner rather than separate app-side planners.

In 0.3 development source, `machines.managed.inspect` accepts an explicit
`includeGuestDiagnostics: true` read from the managed receipt. CLI, browser Account
and daemon adapters use the same portable disclosure owner. It admits only the
custodian, invokes the installed `doctor --json --include-daemon-log` collector
through native exec with `allowWake: false`, and returns selected redacted daemon
tails only after the reported daemon Machine id matches `enrolledMachineId`.
Ordinary inspect performs no diagnostic read. This path never bootstraps, installs
or wakes the guest. A missing installed CLI, absent identity, unsupported offline
SSH transport or an unavailable ambient guest namespace yields typed unavailable.
Unavailable diagnostics retain the failing phase and inspect request correlation;
an absent `enrolledMachineId` is reported as `guest_not_enrolled` in `guest_identity`.
Installer operation phase/failure facts remain separate from installed daemon logs.
A Machine made from a preset without a controller offers the App no native exec.
For its custodian the App reads the same collector through the enrolled daemon's
bug report diagnostics; an unanswered read is reported as `machine_unreachable`.

Managed enrollment supplies the retained launch name as the guest Machine's
initial `displayName`. Both streaming SSH and buffered native request/wait
enrollment use the existing Account-mode-aware Machine registration writer;
the label does not change the guest's OS hostname. Retried registration keeps
incumbent metadata, and daemon refreshes preserve the person's later rename.

Managed sandbox enrollment uses the admitted `guestProcess` identity to start
the daemon as a process, on both SSH and native carriers. It does not require a
user-service manager. Dedicated server and deploy-target identities retain their
user-service lifecycle. Retained native installation retries reuse the existing
Machine identity and readiness owner rather than requesting new pairing.

Enrollment preparation and installation have no fixed initial time budget;
the person can still cancel them. Once the pairing request exists, its actual
expiry bounds enrollment. A slow installation does not consume pairing time
before that request is created.

Once native Delete confirms that a managed Machine is absent, the controller's
existing Account-scoped operation runner requests cancellation of that Machine's
in-flight acquisition or bootstrap retry, including work started in another
Session. The operation's existing signal ends its isolation-approval wait.
An uncertain Delete does not establish absence or trigger this cancellation.

### Desktop SSH tunnel task dispatch (0.3 development)

Desktop `hsetup` forwards the protocol-owned SSH tunnel task kinds to the installed
CLI's `daemon system-task --json` process adapter, passing the specification on
stdin. The adapter and the live Machine system-task runner consume one tunnel task map,
whose handlers call the local daemon control client and supervisor. hsetup preserves
the task's data and typed failures; it does not implement tunnel lifecycle or
maintain another list of kind strings. Electron and Tauri share this hsetup path.

The delegated `daemon system-task` process follows the task's operation lifetime
and explicit cancellation, including CLI startup. The generic local-command
capture deadline does not terminate it while the daemon may still apply its effect.
Unexpected local-control failures retain the shared diagnostic owner's safe error
class, allowlisted code and source locations in the correlated request log. Request
content and exception messages are not included in that diagnostic.

OpenSSH masters stay alive until the existing tunnel lease lifecycle or scoped
operation closes them; a separate SSH idle expiry cannot end an active lease.
Closing an already-exited master settles successfully when its control socket is
absent. Spawn errors and failed closes with a remaining socket still surface.

All hsetup tasks execute through the shared system-task registry runner. A prompt
event leaves the task pending while hsetup reads its JSON answer from stdin,
including first-use SSH host trust. Hosts without an answer transport retain the
typed `prompt_required` refusal. Task cancellation interrupts the stdin wait.

Bootstrap host trust, CLI host trust and daemon SSH tunnels resolve their default
app-managed trust store through `cli-common/ssh`'s `resolveDefaultKnownHostsPath`:
`ssh/known_hosts` beneath the configured Happier home. Thus a remembered key is
available to Connect even when its request omits `knownHostsPath`. An explicit
store path remains authoritative; system trust remains an explicit mode for the
SSH operations that support it. Host-key checking stays strict.

### Standalone SSH identity (0.3 development)

`machine enroll --ssh` accepts an explicit personal, adopted, sandbox, server or
deploy-target role. Dedicated server/deploy-target enrollment uses the same
installer, bootstrap recipe and elevated interpreter as managed creation, with
the standalone task's admitted identity as its basis; it never manufactures a
managed resource. The captured role and administrator choice cannot change
after task admission.

`cli-common/systemTasks/ssh/installRemoteCli.ts` owns the installation placement
and bootstrap sequence. Managed and standalone SSH bootstrap both pass the selected
Home application URL (or the legacy enrollment relay URL) to the shared Home CLI
source supplier; a public release from another Home line is never a fallback.
Only managed admission carries a pinned Home export into installation. Generic
host CLI installation without a selected Home retains its release-channel selection.
Its shared `dedicatedDaemonBootstrap.ts` composes the
same setup steps and transient IPC codec for the CLI, desktop `hsetup` and mobile
SSH adapters. The adapters provide command execution, payload transfer and prompt
identifiers; they do not choose another identity or implement another installer.
An enrollment that installs a user service as the enrolling account (not the
dedicated `happier` user) also has that account enable its own systemd-logind
linger over the same SSH session, so the service survives the end of that
session. Hosts without a running systemd skip it. When logind refuses, enrollment
fails with `daemon_service_not_ready` and the remedy (an administrator enables
linger, or the Machine enrolls with a dedicated daemon user); it never reports an
enrolled Machine that goes offline when the session closes.
`machineSetup/userLinger.ts` owns the linger command and marker check for this
step, the dedicated bootstrap and rootless Docker.
Node-only SSH/file operations stay in `openSshRemoteCliTransport.ts`. The general
SSH JSON executor owns ordinary enrollment commands' dedicated-user invocation;
both streamed and labelled commands consume the captured identity.
The shared `sshCommandFailure.ts` owns closed SSH failure codes and process
facts, not reflected native output. CLI service adapters contribute only their
daemon-owned service reason; payload probes and transfers use the same classifier.

Server SSH drafts Ask with a named non-root administrator. An attended root
bootstrap asks for that name; headless Ask refuses before starting the task.
Preauthorized and None are explicit alternatives. Human CLI output explains that
None requires an administrator terminal or console recovery for later
administrator work, before starting the task. Ask uses the chosen existing
administrator's sudo password when privileged work runs; setup does not replace
that account's password. Only an administrator account created by setup receives
a named new-account password prompt. That establishment uses the existing
transient secret prompt, never a password flag, generated
command or retained draft. Dedicated enrollment fixes its user-service
lifecycle rather than accepting a service-mode override. An omitted identity
keeps the existing personal enrollment path and generated-command arguments.
App Ask uses the existing Action attendance boundary: unavailable interactive
presentation refuses before execution, while a present person answers through
the secure prompt. A cancelled answer sends no password, and a later response
to the same still-pending question obtains a fresh answer. The password crosses
the finite CHECK/prompt/APPLY flow only in APPLY's transient stdin, not its plan,
arguments or events. Native SSH can carry that initial stdin without a new
interactive-stdin channel. Loaded native-platform validation remains separate
from these development source contracts.

### Preset controller labels (0.3 development)

On Plain Accounts, an explicit author Save of a delegated Team Preset records
the locally known controller display name in the Preset's existing content.
E2EE Accounts and Account-owned Presets never publish this label. Delegated clients
consume the saved label only
for the same controller and installation; they do not read the controller's
private Machine metadata or substitute an Account name. The label follows the
same visibility and content protection as the rest of the Preset and remains
author-asserted, not a verified Machine identity. A missing label uses the neutral
Team-shared Machine presentation; it never triggers a metadata grant or decryption path.
Readers accept older Presets without the optional field. A controller change
without a replacement label clears the previous controller's saved name.

### Agent isolation review and recovery (0.3 development)

The target-daemon handler in `rpc/handlers/daemonMachineAgentIsolation.ts` owns
`machines.agentIsolation.preview` and `machines.agentIsolation.set`. Preview
returns the exact workspace/ancestor effects, replacement count and administrator
requirement without applying them. Set consumes the reviewed policy, metadata
version and plan digest, then uses the common Machine-field CAS and existing
elevated-effect owner. CLI and UI use the shared isolation Action deadline policy:
Preview awaits its native review without a short RPC acknowledgement deadline,
and retains the existing cancellation signal. A policy conflict or changed plan requires its returned
current review; an unavailable or uncertain outcome is not permission to replay
host effects. Desired enablement and accepted work do not establish effective
isolation while replacement or native observation remains incomplete.
Apply finishes before a daemon group refresh. If the running daemon still has
stale groups, Agent isolation reports the host refresh prerequisite and the
operator can review it again after reconnecting.
With administrator access Ask, Preview never waits for a password: it returns
the requested effects with `requiresAdmin` and no native facts. Set then asks for
the administrator password once, on its own operation, and one root dialogue
checks and applies the reviewed effects. `machines/adminAccess/attendedMachineTask.ts`
owns that password question for this change, administrator access changes, member
setup and the administrator security check.
For member provisioning, preview and Repair consume the requester's retained
binding qualification used by launch. A missing native user returns the typed
`agent_user_missing` status, even when shared-user setup is already satisfied;
an unchanged policy does not establish member readiness. The UI presents that
unavailable status as the repair result.

When a new Session is started from a person terminal and Agent isolation selects
a separate member user, the CLI hands the start to the daemon and attaches after
creation. The daemon uses the member user's Agent runtime. If that runtime is
missing, install the Agent for the member on that Machine and try again.

Before the requester has a retained member binding, the read-only
`machines.agentIsolation.status` reports `setup_pending` with
`member_not_prepared`. The first Agent installation or Session launch prepares
the member user and workspace. Once a binding exists, the own read checks its
native identity and launch readiness before reporting `member_separated`.

An Off review inventories the shared bootstrap and member RunAs rules derived
from the existing private bindings, even when desired policy is already disabled.
An unresolved binding scope or incomplete inventory adds one retained
`native_check_unavailable` item; Off remains ready and does not claim the member
rules were fully inspected.
Its optional `plan.retirement` lists native presence, exact
managed RunAs removal, and typed remedies for retained resources. The legacy
bootstrap recorded neither exclusive user/group ownership nor prior permissions
or Git values. Those identities, shared tools and authored home/workspace data
are retained with explicit administrator guidance. A changed or foreign sudoers
file is retained too; removal requires the producer's exact content digest,
root:root ownership, mode 0440 and no symlinks through the native file owner.
Member revoke withdraws that exact rule after the natural lifecycle boundary
even if account or binding state has drifted; retained identities and data remain.
Accepted/unchanged results report removed
step ids and retained remedies. Off inventory uses the same read-only elevated
CHECK owner as enabling. If identity or elevation is unavailable, Off stays ready
with uninspected resources retained and no native removal; the policy can still
be disabled. This is an unreleased 0.3 development contract.

A failed or partial Apply keeps the desired policy and publishes the typed
unavailable status with its setup failure; it does not roll back or replay host
effects. Under Linux member provisioning the owner's Sessions also run as the
owner's member, so they refuse with `agent_isolation_unavailable` rather than
running unisolated. The refusal carries its closed reason, native cause and
`open_machine_security` remedy through Session spawn and through the creation
directory preflight: the preflight's filesystem admission prepares the member
before the read, so its registration settles that refusal as the
`agent_isolation_unavailable` preparation result with the same launch
diagnostic, instead of a PluginError reply that carries only its code. New
Session then offers Security, where the person reviews and reapplies Separate
users or turns it off. Older strict 0.3 readers report that result as
`target_preparation_invalid_result`.

An unavailable preview may include `setup`, the existing elevation owner's typed
`not_applied` result and recovery. Preparation preserves that result instead of
collapsing it to a missing plan. The sharing offer names its prerequisite and
remedy; native unavailability does not hide the read-only review entry. Older
preview results without `setup` retain their typed isolation-status explanation.
Preview never prompts for an administrator password or applies setup effects.
When administrator access is None, the read-only elevation CHECK returns
`setup.recovery: { kind: 'configure_admin_access', mode: 'preauthorized' }`.
The person can open the Machine's Security settings, choose Preauthorized under
Administrator access, review/save that change, then retry the preview. This
mode permits administrator commands without asking; the preview does not change
it. Ask remains supported for attended effects, but cannot satisfy this
password-free CHECK.

`machines.agentIsolation.status` reads only the admitted requester's protection.
Its member-separated result is distinct from the aggregate shared-user Machine
observation. Under Linux member provisioning, the Machine owner and admitted
Manage requesters also receive their own member projection: administrator
filesystem authority does not select the Agent's execution identity. Other
placements retain the trusted-administrator result for administrators. It neither
provisions members nor supplies a new launch authority. Windows reports
unsupported isolation and macOS has no supported provisioning path here; these
results do not remove ordinary personal-Machine functionality or imply root
power. The common observed-power presenter, not desired admin mode or isolation
availability, owns that separate disclosure. Admin attention, approved SCM
Actions and person terminals keep their existing owners and approval policies;
an Agent cannot gain the person's terminal authority through copied context.

Session-less Project SCM (the Machine-scoped `scm.*` RPCs) runs where the
admitted viewer may run. The SCM handler resolves the requester through the
filesystem-effect requester owner. In 0.3 development, native comparison
capture can carry the authenticated local root's requester to the same
Machine receiver. The receiver matches the private custody against its Home,
custodian Account, Machine and installation before placing the capture. A
fresh hosted comparison can use the originating Action's source reader for
the exact selected pull request. This lets a detached Review capture the
forge's head and title under the originating requester's admission.

An admitted Manage requester or the custodian
runs Git as the daemon user, unisolated, like its file effects and shell,
except in a member folder: there every local repository read and write runs as
the member who owns the folder (named by the committed member binding), in that
member's `workspace-effect` child, so daemon Git never runs a member repository's
config or hooks. Writes there (stage, commit, branch, stash, conflicts,
worktrees, remotes, fetch/pull/push) use the member's own Git identity and
credentials; Happier adds no `safe.directory` exception. A clone into a member
folder (its `destinationParentPath`, spec mark `hostingCredentials`) is refused
as `credential_scope_denied` before any Git. This is a consistency guard: clone
writes a new directory with this Machine's hosting credentials, and Git cannot
check ownership of a directory that does not yet exist. The refusal protects no
other person and is not a credential or security boundary.
A native Run started by an admitted Manage requester or the custodian in a member
folder runs as that member only when the folder is the requester's own. In
another person's member folder `executionRunNativeOperation.ts` refuses it as
`credential_scope_denied` before any preparation, because the launch carries the
requester's own secrets and that person's OS account could read them.
Development-source member checkout removal calls the same host
`projectCheckoutRemoval.ts` owner through the existing private child bridge.
The original requester's Account projection and containing operation stay in
the host; definition reads use member-side WorkspaceSource services, and native
cleanup runs with the folder member's execution identity. The child performs
the destructive Git effect only after cleanup allows it. The host publishes
removal settlement once after the child reports success. No Account credentials
or encryption material cross into the child.
Browser and Computer recording saves follow the same placement. Record START
(`daemon/recording/sessionMediaHost.ts`) asks the filesystem-effect owner where
the requester's effects run (`resolveActionEffectPlacement`). For a native
placement, the recording file and a later draft discard are written by the
requester's own `filesystem-effect` child, confined to the Session workspace.
The daemon reads its captured bytes, stages them through the child's private
`upload.*` custody, and the child's `session.media.persist` runs the usual
Session media owner. The file is then owned by, and readable to, that person's
OS user. Authorization and the `recording_session_not_owned` refusal are unchanged.
Other hosting work runs as it does elsewhere:
methods on an existing repository are refused by the daemon Git's ownership
check before any hosting call, and address resolution reads no folder.
A person with Can use (or their own Account automation) gets local repository
reads and the own-folder local writes, in their own member folder, as their
member user (owner rulings 2026-11-23 and 2026-11-26). The SCM Action specs mark
each Git-only repository method `localRepository: 'read'` (status, log, history,
branches, stashes, commit and file diffs, file content, blame, worktree
enrichment, backend describe) or `'write'`, and mark `memberFolderWrite` on a
write whose whole effect stays in that repository with no network and no
credential: stage, unstage, discard, commit, undo and back out a commit, branch
create and switch, merge, rebase and their continue/skip/abort, conflict
resolution, stash, worktree prune, remote add/set-URL/remove (local
configuration; a URL with embedded credentials is refused as clone refuses it),
repository init, stale index-lock removal and applying review suggestions (whose
Machine RPC has no route row, so Home still keeps it to the custodian). Hooks those operations run are
the member's own and run as the member. `isScmMemberFolderRpcMethod` (every read
plus those writes) is the one projection ingress and the handler's member
routing consume, and `isScmLocalRepositoryRpcMethod` both kinds for the
member-folder placement. In the child, Action-spec repository methods (blame, commit outcome)
run directly, because the daemon already admitted them and the child holds no
Account credentials. The handler runs the whole read (Git and every
repository metadata read, such as rebase/merge state files and `shallow`) in
the member's `workspace-effect` child, the Project Open/Sync member owner,
launched as the member through `prepareNativeOperation`. The daemon never
opens a path in the member folder, so a symlinked or FIFO state file only
reaches what the member itself can read (SEC-FORKC-1115F F1). When the daemon
user runs Git in a repository the member owns (a Manage viewer's forge or other
non-repository method there, or registering a member Session's Project), Git itself refuses with
`detected dubious ownership` before the backend opens any state file, so those
reads fail closed rather than reaching member-planted files (MEMBER-PATH-READS-1115).
A `safe.directory` exception in the daemon user's Git config removes that refusal. The child
resolves `cwd` against the selected Project root and confines it to the intersection
of that Project and the member folder, so a path outside either is `INVALID_PATH`.
On a Separate-users Machine, Session Actions with Manage admission use their
own member user for these local repository methods. The repository can also
be in that user's private home. An exact-Machine Account read selects its own
private home from the committed member binding. The existing member child
resolves the repository and Project paths as that user. Can use stays confined
to its member folder.
Member placement uses the operation's effective `cwd` (or clone destination parent),
even when the Project root is an ancestor of the member folder. The child has no
daemon credentials. Captured comparisons and commit-plan repository effects use
the same member worker through a host-bound comparison port; the host retains
the requester's saved-result authority and supplies only the selected comparison
or result operation. In 0.3 development, a retained Can use requester can
capture a comparison for a Session they own on the shared Machine. The
receiver consumes the Home-resolved Session ownership and binds capture to that
Session. With Separate users, capture runs as the member user. With isolation
off, it runs in the Session workspace as the daemon user. In both placements
the capture uses the requester's Account.

Every other `scm.*` method (fetch, pull, push, publish,
forge, hosting, clone, saved results and comparisons, Agent runs, worktree
create and remove, which run through the host Project lifecycle) is refused at
ingress with `machine_manage_required` for a requester without Manage, until the
guest's own hosting and model credentials reach those owners; Agent and Session sources keep
`agent_isolation_unavailable`. The daemon-level isolation port carries no
launch material. Without a selected requester, a Project read inside a
Workspace root on an isolation-enabled Machine is refused before Git starts.
Machine SCM keeps that typed refusal as the response's `actionErrorCode` beside
`BACKEND_UNAVAILABLE`, instead of a Git probe message.

In 0.3 development, automatic folder selection consumes the canonical execution
placement policy. With isolation disabled, shared-Machine Sessions run as the
daemon user: the most recent folder, or that user's Machine home, is the default.
An unavailable isolation observation does not leave this non-isolated folder
loading. Member-separated placement instead consumes the requester's projected
workspace and home; it never substitutes the custodian's history or home.
The separated filesystem worker also projects its home and native working
directory as browser starting roots. The picker waits for those roots before
expanding preview paths, so traverse-only parents need not be listed. These
navigation roots do not change the existing filesystem access policy.
Before Send, the composer checks an explicit separated-user folder through the
existing directory preflight RPC under that Agent identity. An inaccessible path
returns `invalid_directory` and a visible blocked reason; missing accessible
folders retain the existing creation-approval flow. If the folder disappears
between that preflight and launch, the daemon still refuses to create it without
consent, and creation reports `spawn_failed` with launch cause
`SESSION_DIRECTORY_MISSING`, which the UI names ("This folder no longer exists").

Deliberate Session launch sets `prepareAgentIsolationMember: true` on that
preflight request. The host validates the request before effects and lets the
existing native preparation owner establish the requesting person's member
binding, including the Machine owner, before the folder worker starts.
Background folder and isolation-status reads omit this intent and consume only
an existing binding; they never provision a member.

In unreleased 0.3, Agent inventory also remains read-only. A requester without a
member binding receives `preparation: member_not_prepared`, with the declared
install options still available; this is not a failed probe. Deliberate Agent
install admission uses the same native preparation owner as Session launch to
prepare that requester's member once, then runs the installer under that held
identity. Subsequent inventory probes that member's installed executables.

Machine Shell and Workspace Sync directory availability also remain read-only.
For an absent member binding, the native identity owner projects its deterministic
home/workspace directories with `preparation: member_not_prepared`; the existing
UI presents these as available to start. Open Shell, Restart and Add Machine use
the existing native-operation preparation owner at deliberate admission, retaining
the selected root and requester custody. Corrupt or foreign bindings remain
unavailable; availability reads never repair or provision them.

The daemon's Session spawn path also prepares the requesting person's native
identity before creating a checkout or checking the Session folder. It passes
that held identity into the existing native filesystem worker, which runs the
directory and admitted SCM owners under the selected identity. Connected-service
preparation consumes the same held identity rather than selecting another one.
Ordinary daemon placement and managed-directory allocation retain their existing
owners.

### Sessionless Project Services (0.3 development)

The canonical CLI commands `services copy-url`, `services open` and
`services launcher open` continue the admitted Machine Action on the present
user's CLI. Copy prints its destination to stdout and preserves
`data.destinationUrl` in JSON output. The daemon returns that same typed
destination for direct CLI execution and for its recorded approval continuation.
Declared-service destinations use the
configured web app's stable Home/Machine/declaration landing URL. Open uses the
existing OS browser opener and returns `browser_unavailable` when it cannot open
the browser; a daemon eligibility receipt alone is not a completed client effect.
Agent and MCP callers still require an answering client for these presentation
effects. Public-preview clipboard presentation remains client-owned.

`daemon/local/services/launch/projectDeclarations.ts` owns reviewed declaration
Start and fresh-review Restart. It consumes the accepted WorkspaceRef and exact
Home/Machine/requester, B1's declaration/native resolution, the setup preparation
owner above, and the existing final host Exec authorization. A reviewed service
effect is not a setup-trust grant. Restart reviews the current declaration before
Stop and then uses the independent full Start Action; it never replays captured
argv after a changed declaration or treats failed replacement as rollback.

Launcher Start completes omitted Workspace address and declaration operands from
the target already published by the launcher snapshot, through the same request
completion owner for agent approval and direct execution. Caller-supplied operands
are preserved. Approval binds the completed request and its reviewed effect. Start
does not rediscover unrelated Machine packages; the declaration owner still reads
the selected accepted workspace and current declaration. After daemon observation
is lost, clients refresh the launcher snapshot before selecting a target again.

Approval preparation and Start each admit the receiving requester once. The
selected declaration carries that request's runtime through its finite preparation;
passive reads and effect reviews keep local cancellation without repeating Machine
entitlement or undefined-demand eligibility reads. Each Home call authorizes its
own request, and actual Service admission retains memory and drain checks. Later
revocation refuses the next request; accepted finite work may finish. Worker Start reviews
SOURCE at approval, launcher admission and executor entry. After that invocation's
clean copy, destination reviews compare current manifest and execution inputs with
the approved SOURCE basis, while rereading placement, linked roots, setup and native
invocation facts. A held setup resume reviews SOURCE and performs clean preparation
again. The basis belongs only to that accepted Start and is not reused by another
operation or Restart.

`managedServicesOwner.ts` and `managedProcessSupervisor.ts` retain the one actual
service lifetime and requester attribution. An endpoint-none owned process can
be Running without being HTTP Healthy. Native resource custody requires an actual
native instance and its lifecycle witness; starter-process exit is not native
resource termination. Unsupported or unconfirmed native Stop retains custody.
Plugin-native foreground commands (no `nativeInstance`) use the same owned-process
supervisor as builtin foreground commands. A detached result carries an exact
manifest-declared native instance; the selected lease supplies its lifecycle codec.
Project-native lifecycle callbacks receive admitted invocation services in the
optional third `context` argument, after `instance` and cancellation options.
The host binds the reviewed root and environment, retains the invocation until
native settlement, and reacquires only the lifecycle role for recovery: it never
replays command resolution or Start to obtain inspection/Stop services.

For owned Project processes, the daemon retains private instance and requester
identity, the reported endpoint, and a PID with its native process birth witness.
After daemon restart, the same Services owner reconciles each retained instance
once through the process/platform owner. A matching live process is re-adopted as
Running with Open and Stop available; a gone or replaced process settles Stopped,
with its exit cause unknown. Stop on a settled-stopped instance succeeds without
an effect; a truly unknown instance retains the visible `unknown_managed_service`
refusal. The UI consumes this reported state without deriving process liveness.
This development-only recovery stores no launch command, environment, credential,
or permission to replay Start, and does not apply to plugin-scoped services or
replace native-resource lifecycle recovery.

Owned Project processes launch through the native support helper's `service-io`
command. It owns the child's stdout/stderr pipes, forwards output to the daemon's
existing redaction and log owner while connected, and drains output after that
daemon disconnects. It stores no output and exits when the child exits. This
prevents a surviving Service from exiting on a broken output pipe at its next
request after daemon replacement; recovery still uses the same process witness.

Development-source Service controls resolve a published managed-instance selection
through the retained service owner. Omitted `cwd` and declaration operands use that
instance's authoritative Project binding; explicit qualifiers must match it. Agent
and UI Stop therefore share the same resolution path without rediscovering or
re-admitting the Start declaration.
Foreign Machine Use actors resolve controls through the requester's visible
managed Services; detected inventory entries, including Forget Undo, stay with
the custodian. Minimal Start approval and Start result snapshots use the same
requester projection as launcher reads, so another person's declaration path
cannot appear in the requester's Ask or refusal snapshot.

Builtin Compose uses detached `up` under a stable requester-scoped project name,
then the same native supervisor observes immutable Docker container IDs. Successful
starter exit is not container death. Recovery inspects surviving containers before
considering Start; unknown observation forbids replacement. Stop addresses those
same IDs and needs a fresh stopped/absence witness, not just an accepted command.
Inspection, native stdout/stderr log diagnostics and Stop use the admitted Docker
tuple and do not depend on the YAML continuing to exist. Native published-port
observation supplies an optional loopback endpoint; absent/ambiguous ports do not
invent an address or prevent a portless service from running. Normal Stop preserves
Compose containers, networks and volumes; fixture cleanup removes its own resources.
This is development-source Linux qualification for Docker 29.9.0 / Compose 5.6.0,
not stable/preview availability or macOS/Windows certification.

Environment deployments use the same Compose codec with an explicit admitted
Compose-service selection. Their Docker listing, inspection and diagnostic logs
retain that service's container identities, so another service's failure does not
become its health or log output. P41 owns one project activation; observation
captures accept its Compose prefix without issuing `up`. Existing-generation
controls use [Compose start](https://docs.docker.com/reference/cli/docker/compose/start/),
[stop](https://docs.docker.com/reference/cli/docker/compose/stop/) and
[restart --no-deps](https://docs.docker.com/reference/cli/docker/compose/restart/)
for the selected service. A replaced or absent generation refuses Start/Restart and
requires deployment recovery. Workspace declaration restart retains the separate
fresh-review path described above.

Builtin Flox 1.18.1 uses the owned-process mode: Happier owns a foreground
`flox activate --no-start-services -c ...` which starts only the selected service,
streams `flox services logs --follow`, and observes that service through real
`flox services status --json` array output. The activation recipe exits on native
Stop or completion and propagates a failed service's exit code. An already-active
selected service is refused before taking cleanup custody. A log follower alone
remains alive after service exit because Flox keeps its internal service
manager running. The recipe therefore uses the incumbent Project supervisor's
observation cadence, with no separate deadline, restart policy or durable registry.
Stop signals the activation root first so its signal/exit cleanup can ask Flox
to stop the selected service inside that activation. The incumbent process
supervisor then confirms owned-tree settlement; signalling descendants first
can kill Flox's cleanup watchdog and strand its internal manager. The existing
termination join budget still bounds the caller's wait, not resource custody.
Graceful daemon restart
retires this owned activation; a fresh admitted Start creates a new occurrence,
rather than adopting it as a starter-independent native resource. Optional endpoint
discovery remains the existing owned-tree observation; no address means no HTTP
health claim. This is development-source Linux qualification for the installed
1.18.1-gf264cf2 binary, not stable/preview availability or macOS/Windows certification.
Portable native and non-host Service starts on a worker first use canonical Sync
preparation, then review that destination's native command and setup/environment
facts. SOURCE inspection supplies the selected command/config file hashes; the
copied files must match before native resolution or setup. Changed copied inputs
or a retired selected adapter refuse rather than falling back to the host.
Literal host commands keep their pre-copy declaration review. Both paths use the
same final launch authorization and managed supervisor; Service lifetime holds no
finite worker slot. Native platform/version qualification above still applies.

Service placement reuses the finite Run New Machine offers and the managed
acquisition/enrollment owner. The retained Services host shares one ephemeral
continuation between list and detail; selection alone has no effect. Explicit
Start or confirmed Move acquires, then waits for an enrolled Machine before
submitting the existing Service action. Start addresses that receiving Machine
while retaining the SOURCE workspace and declaration. Move remains SOURCE-owned
and leaves the incumbent untouched during enrollment. Cancellation, Account or
declaration retirement prevents late continuation; unknown acquisition reuses
its request identity, and an enrolled intent cannot replay Service Start. This
path does not create a Session or a second service supervisor.

The existing launcher feed projects that same managed occurrence and exact
workspace/declaration/cwd. Hide and history clear change only presentation, not
process custody. History Clear retains explicit Workspace scope through the
shared Action and Machine RPC adapters. The history owner dismisses only the
selected feed's recorded targets; an explicitly empty Workspace scope never
clears the Machine-wide history. Its receipt updates only the matching subscribed
Workspace feed. An unresolved Session-to-Workspace lookup refuses the mutation
rather than adopting the feed's Machine-wide read fallback. Snapshot Actions and
qualified Start receipts also retain Workspace scoping through their adapters.
The mounted UI callback retains the initiating Account and
cancellation through the same Artifact continuation as other controls.
Managed controls use the shared Action catalog and approval
policy through their individual Machine RPCs; the retained aggregate control
RPC delegates to those same handlers rather than bypassing approval. CLI, tools
and nonvisual UI adapters retain the actual target, with configurable Ask-first
defaults for dangerous operations.

Authenticated final effective Machine access loss retires serving authority
immediately and attempts exact-resource cleanup through this same owner.
Overlapping grants preserve effective access; uncertain termination does not
keep preview disclosure alive. Protected preview read/wait binds the current
Machine installation, actual starter and exact retained occurrence, as detailed
in [peer mediation](peer-mediation.md#sessionless-managed-service-admission-03-development).
These source-tested contracts are not completed package, loaded-runtime or native
device qualification, and the later Services visual composition remains separate.

### Project native toolchain preparation (0.3 development)

`workspaces/toolchain/prepareProjectNativeToolchain.ts` owns admitted native
toolchain effects, separately from passive definition inspection. Its ready
result is the complete environment, not an additive patch: launch integration
must replace the inherited environment so native removals survive, then apply
exact Saved Secret bindings. Development-qualified Linux x64 contracts are Mise
2026.10.4, Devbox 0.18.4, devenv 2.4.0, Flox 1.18.1-gf264cf2 and Nix flake
(Nix 2.35.2); uncharacterized tools, versions and platforms refuse without
a host fallback. The selected config must be resolved and reviewed before this
call. It reuses the passive owner's contained-file reader before evaluation;
missing or escaping files refuse. Config paths are resolved against the reviewed
Project root, separately from a command's nested working directory. Native process IO retains the incumbent
process-tree custody owner, not parent-only cancellation. Unverified native
cleanup remains `outcome_uncertain`; a structured termination error is preserved
as the host-private `ProjectNativeToolchainUncertainError`, never a settled
cancellation refusal. Operation-local IO retains the actual supervised resources,
publishes uncertainty and keeps production pending until physical settlement;
repeated Stop reaches that same capture. Consumers retain accepted reservations.

Plugin toolchains consume a real retained production from the canonical admitted
occurrence lease. Command and toolchain preparations retain their own selected
invocations, including when they belong to different plugins. Toolchain-only
preparation omits launch intent; supporting adapters return a complete environment
without a wrapper. Wrapper-only adapters explicitly refuse that intent, and a
wrapper returned without an admitted command is never silently discarded or run
with a fabricated command. Its optional managed launch wrapper and reviewed file facts
belong to final host resolution before authorization; they are not PATH guesses
or plugin-supplied launch authority. Public fixture conformance does not qualify
the corresponding installed native tool.

`projectSetup/projectNativeIo.ts` composes passive command lookup with admitted
native process IO. It preserves installed argument prefixes and characterizes
actual versions through each descriptor's installed version-only CLI command
(`version` for Devbox, `--version` for the others) using the same operation-scoped supervised IO as environment production;
the retained invocation covers the version probe too. It does not probe during inspect, infer
a version from a declaration or download a missing tool. Only the qualified
versions are activated by the toolchain owner above. Passive inspection never
runs version probes or activation. Machine-global installation remains Mise-only;
Project toolchain qualification does not imply a native global-setup contract.

Devbox `shellenv` emits shell export statements, while devenv/Nix
`print-dev-env --json` emits typed variables and shell functions. These plans do
not capture the complete post-hook environment. The producer instead runs the
installed activation (`devbox run`, `devenv shell`, `flox activate -c`, or
`nix develop --command`) and captures a framed NUL-separated full export.
Flox's characterized bash shell-command mode includes common/bash profiles and
suppresses service auto-start with `--no-start-services` (service lifecycle is separate);
direct exec would omit them. The fixed probe restores the consumer's actual cwd
with literal arguments and separates hook diagnostics from environment entries.
The selected native config filename must be supported rather than evaluating an
unrelated default file. Native macOS and Windows remain unqualified.

`plugins/runtime/invocation/services/exec.ts` owns final tuple production for
admitted Project effects. The host-only authorization entries take the prepared
current-effect binding; ordinary SDK Exec options and purpose text cannot opt
into it. Native production and exact secret overlays run before the final
command/argv/cwd/env tuple is captured. Managed wrappers resolve through the
selected native adapter's admitted executable owner, not the original Agent's
namespace, while the installed Agent identity remains separate from that tuple.
Resolver environment overlays cannot revive native removals. Refusal returns no
authorized launch, and executable leases remain exactly-once released.

Cold Agent launches in 0.3 development source use
`projectSetup/projectAgentNativeLaunch.ts` for Project association, current setup
facts and final launch admission. The Session's Project is prepared before its Agent
counts as opened, also when the Agent starts its own process later, as Claude does.
A Session startup retains its original operation
through native open; setup review reuses that occurrence and its worker
reservation. One-time consent and Skip do not persist Trust, while Until it changes
uses the approving Account's existing Trust writer and remeasures that same
producer. Cancellation cannot revive the original startup through a late decision.
A Session that comes back with nobody to ask (its own restart after a crash or a
daemon restart, or a wake) starts without setup that would still need an answer
or a run, and without the Project's toolchain; nothing unapproved runs. When steps
were left out, one line in the Session says so. A resume
that carries a person's operation asks as a start does. A Run in another person's
Session can't ask them and starts the same way. A Session whose content this Machine
can't read isn't restarted by it: its person's message opens it, also one that already
waits when the process or the daemon ends, and without the unanswered setup. A message
sent while the process still ran asked for no start. When that process ends by itself, the
Machine starts the Session for it too, once per message. If the startup occurrence
of a new Session has already settled or retires during Setup review,
native launch returns the current typed Setup consent refusal. The review owner
releases the worker reservation when it can no longer publish and receive a decision.
Detached Runs carry admitted requester/bootstrap context through their backend
parameters, not daemon-global credentials; the existing Run controller owns setup
review and Action Operations projects it. These are development-source contracts,
not loaded-runtime certification.

Session-hosted Runs project their existing pending daemon native-launch invocation
under the original Run id. Human choices use the Account Action `projects.prepare`
with `heldOperationId`; its existing decision route reaches the retained producer
and resumes the same native request and reservation. The Session-write RPC does
not grant Account setup consent. Run Stop closes that invocation and aborts its
review; native authorization does not establish that the Run has finished.
Without current requester custody or the installed operation owner, cold setup
refuses before native setup effects.
Zero-step and already-completed setup still use final native launch preparation.

Workflow Session startup observes that same original operation until native open;
a physical spawn acknowledgement is not step success. Setup review projects
`needs_attention` on the existing step, and accepted input restores its original
Session/Run correspondence. An interrupted observation rejoins the original
operation without another creator; an already-aborted fresh request admits no
startup. Run setup observations likewise retain the existing Run id rather than
starting a separate preparation Action.

In 0.3 development source, a proven failure of that original startup fails the
step and settles its failed parent when the authored failure policy stops the
run. Reclaim preserves the same failure; it does not leave an inputless startup
interrupted for input reattachment. A host-proven unavailable native mode records
refusal through the existing runner-open attestation and fails that same startup
operation while the runner can still serve late-input refusals. The Workflow
does not offer an original input or start another Session for that failed leaf.
A rejected native Session construction before its factory returns uses the same
attestation to settle its original startup as failed, retaining its typed code
and safe failure cause while the controller remains available. Native fork cleanup
uses that same observed runner witness to preserve a replacement generation. No original input
is offered for that failed startup. Missing diagnostic acknowledgement and
unknown effect outcomes continue to retain uncertain custody.
After a required parallel branch fails definitively, the Workflow sequence runs
its `runWhen: always` cleanup and retains the failed outcome. Authored failure
handlers and `collect_outcomes` policies can recover or collect failures. Operation discovery,
Get, Wait and Cancel on the executing daemon use its installed exact-Machine
transport. An operation retained on another Machine still routes to that original
Machine through Home. Home storage remains required for durable Workflow writes;
local operation evidence does not turn an unavailable write into settlement.
Read-only Session directory admission precedes spawn. Recognized transport
deadlines retain their redacted `launchError` cause in the existing creation
result; a spawn already issued with a lost acknowledgement remains pending
under its original creation key.

Before native Session startup completes, the runner's failure report also carries
the existing content-free runtime cause through child stderr capture into optional
`launchError.failureCause`. Its code, phase and classified reason use
`SessionRuntimeFailureCauseV1`; native messages, paths and credentials are excluded.
The same spawn-result owner serves separated members and the shared isolated Agent.
The Session start Action exposes the launch refusal's diagnostic code and phase
through its existing `failureCause`. When the launch already carries an Action
cause, settlement passes it through. For native isolation, the cause includes
the Machine isolation phase and its closed reason. The existing launch detail
supplies recovery copy and the existing spawn outcome supplies retryability.

In 0.3 development, `CHILD_EXITED_BEFORE_WEBHOOK` retains optional closed
`launchError.childExit` presentation evidence: observed code/signal, a redacted
stderr head within the existing 2,048-byte child-diagnostic budget, and a
`module_not_found` cause containing only the missing specifier's basename when
recognized. The process observer and startup custody share the same projection;
the existing stderr listener owns capture. CLI JSON, CLI errors and the Session
creation failure presenter retain this reason. Missing evidence remains absent;
it does not authorize a new launch or automatic retry. The existing failure code
and message remain available to older readers. This is an optional extension of
the unreleased closed V1 launch-error object, with no wire epoch, SDK ABI,
persistence or released-client update-floor change.

In 0.3 development source, source-runtime reload refusals retain their existing
code and optional `launchError.subtype` through source preflight, Session spawn
serialization and the Action operation result. The subtype distinguishes an
unfinished writer, missing closure evidence, a changed closure and a failed
check. It adds diagnostic context without changing admission or retry behavior.

In 0.3 development source, saving startup correspondence may outlast the
Workflow claim. The original Action operation's cancellation signal owns its
admitted launch after that handoff; claim loss ends only Workflow observation.
Explicit Run cancellation and authorization loss still request startup cancellation.
If reclaim finds an admitting step without input correspondence, it snapshots
the exact Session input before waiting. Missing materialization becomes visible
`needs_attention` with `workflow_admission_ack_uncertain`, without replaying input
or inventing an observation timeout. Proven input retains its authored lifetime.

If a lost input-admission acknowledgement leaves only the startup receipt,
Workflow recovery verifies its request, Machine and immutable Session birth
identity, then observes the deterministic Workflow input in that Session. It
uses the existing completion subscription for a later result; startup success
alone cannot complete the step. Interrupted uncertainty remains in the recovery
index until exact terminal evidence resolves the child. This observation leaves
the interrupted parent and its explicit recovery controls unchanged.

In unreleased 0.3 development source, an offered `fresh_agent` invocation retry
with `input: { kind: 'original' }` consumes the frozen authored input, including
its retained `renderedText` when present. It does not re-render the input from
current Workflow content or append newer Discussion context. Completed effects
remain recorded rather than being replayed by recovery.

Cancellation recovery keeps an exact-Machine parent with pending custody in its
index after the root becomes cancelled, even when every child has already
settled. Invocation facts and parent settlement are separate writes; a later
startup or reconnect pass can finish the parent after a failed settlement write.
A cancelled child alone does not establish whole-Run cancellation. The existing
recovery reader verifies the root and current child custody before committing
the terminal parent state, after which ordinary history deletion is available.
For a terminal parent, this same recovery pass also retires remaining structural
frames, including a running loop under a cancelled Run. Startup recovery does
not restart the interpreter; unresolved native custody and owed publication
still retain custody. A terminal uncertain Action with no stored execution
correspondence can retire custody: the coordinator records correspondence
before dispatch, and a failed write never releases the Action. Recovery keeps
the uncertain outcome and the invocation's stored content unchanged.

In unreleased 0.3 development source, retrying Delete on a terminal Run with
pending custody wakes its originally admitted Machine through the existing
Run update transport. The worker rejoins the same custody recovery owner for
same-Account and requester-scoped Runs. Delete still returns `custody_pending`
until observation and publication settle custody; it neither replays authored
work nor changes an uncertain outcome into cancellation. A later confirmed
Delete uses the settled Run's current revision. No polling is added.

In 0.3 development source, the same recovery owner publishes accepted Discussion
results before retiring custody. Its publisher projects the accepted tagged
result destination into the strict committed-origin envelope used by the Machine
transport. Accepted Session leaves also return through the installed Machine
after the native Session exits, using the closed V2 terminal-return packet and
the existing installation/Session binding and original-input/turn/attempt checks.
They do not resume the Session or acquire a live Session publisher. The same
receiver retains V1 reviewed and non-Session Workflow publications. A definitive publication refusal on a terminal
Run records a Run/invocation-qualified failure diagnostic and permits custody
settlement while preserving the accepted result. Pending approval, unavailable
transport or encryption material, and a lost append acknowledgement retain
custody and the same publication identity for recovery. A missing publication
hook also retains custody. A successful Machine publication of a Workflow's
original-input return wakes the existing indexed recovery reader, including
approval replay after the coordinator has exited. The reader rechecks every
owed publication before settling custody and preserves a cancelled parent.
This wake adds no polling or retry timer; unavailable or unknown publication
outcomes still wait for a later return or ordinary lifecycle recovery.
A publication failure affects its own Run; recovery
continues through independent candidates and pages. These source contracts
still require the integrated loaded-runtime replay.

Toolchain-only setup uses the same preparation body without inventing a
command. The plugin request's launch is optional; an adapter that returns a
wrapper without a real command explicitly refuses
`native_toolchain_launch_required`. When finite Script/Exec preparation has no
setup commands, it retains consent/current-effect checks and defers toolchain
preparation to the actual final launch. That prerequisite does not record setup
completion. Explicit `projects.prepare` retains toolchain-only preparation;
nonempty setup still prepares each actual setup command. Finite PTY launches preserve the complete final environment under
the existing token-filtering policy, without interactive prompt defaults. On
Windows, an already-rendered verbatim argv passes unchanged as a command-line
string rather than being escaped again by the PTY codec. This does not replace
the canonical Windows renderer or establish native Windows tool qualification.

`settings/secrets/secretReferenceOverlay.ts` owns exact binding materialization
for Profile, Execution Run and Project launches, delegating value admission to
the existing Saved Secret catalog. The historical Profile module re-exports
the generic API and retains only Profile-specific defaults and recovery policy.
In 0.3 development, daemon Session launch and inactive Session control await
`resolveLaunchProfileSavedSecretEnvironment` before launch effects. It refreshes
shared bindings through the admitted Account's Saved Secret catalog and uses that
snapshot for materialization. A required unresolved binding refuses with the
existing typed Provider secret error; an unresolvable optional default may be
omitted after a successful catalog read. Persisted defaults follow the current resource revision, while explicit
one-launch overlays retain their selected revision checks.
Stored binding readers discard additive unknown fields; ingress remains strict
and malformed known references refuse rather than acquiring launch authority.

This producer neither grants setup consent nor captures launch authorization.
Cold-launch integration, plugin adapter qualification and composed process
validation remain separate obligations; this internal source contract does not
establish an available end-to-end Project execution flow.

### Preset Machine setup (0.3 development)

The existing `ManagedMachinePresetV1` record carries its name, creation launch,
setup and optional controller display label inside tagged private `content`.
Plain Accounts write `{t:'plain',v}` without Account encryption material; E2EE
Accounts write `{t:'encrypted',c}` with a fresh per-revision data key wrapped for
the author and eligible Team Accounts. The controller daemon opens the envelope
with its custodian Account key; there is no Machine recipient. The server keeps
ownership, controller routing, admission and revision/CAS outside the content.

Opened content can contain creation, setup, or both; at least one part is
required. Creation requires `launch`; a personal Account-owned portable launch
may omit `controller`. Installed local providers and delegated Team creation
still require the actual Machine/installation pair. The controller validates
the local declaration, launch choices, credential availability and Team fixed
shape at acquire. The server does not construct a plaintext launch review.
Setup-only Presets use the same Account/Team CRUD, revisions
and list/get results without inventing a provider or controller. Saving them
requires Preset-owner authority, not creation-provider validation. Removing
creation explicitly clears both fields and withdraws delegated acquisition;
the existing controller-authority checks still protect that withdrawal. A
setup-only Preset cannot acquire a Machine. Existing JSON columns retain the
tagged content and recipient envelopes. Legacy raw rows remain readable through
a transient Plain projection, including rows authored by E2EE Accounts. The next
normal save seals them according to the author’s persisted Account mode; reads
do not rewrite stored rows.
Presets owned by an archived Team inherit that Team's archive timestamp in
get/list results and cannot be selected for a new Create or Apply. Active lists
omit them; archived-inclusive lists retain them. An explicit archive by a retained
Team administrator is an unchanged success: it neither rewrites the Preset nor
increments its revision. Restoring the Team restores only Presets not independently
archived. Already admitted creation keeps its exact captured setup snapshot.
Preset mutations authorize once after locking the mutation Accounts; an admitted
save may finish when access is withdrawn, and the next mutation re-reads access.
Audience locking and revision comparison still protect publication.
For an explicit Machine preset Review, Plan and Apply project the Home's
candidate-copy refusal through the same Machine setup boundary. A superseded
revision returns `plan_changed`. An archived or inaccessible candidate returns
`required_fact_unavailable` and leaves the existing attachment in place.
These are development schema/CRUD contracts, not a claim that the setup-only
editor or the complete live journey has been verified.

#### Machine setup and bootstrap ownership

An admitted native Tailscale membership change keeps its current request, or its
step of a Run, through one transport disconnect. Joining or leaving replaces the
computer's routes whatever address its Home has, and the socket may notice only
while the result is being saved. The daemon's connection supervisor supplies the
reconnect result. The Machine content key must match before the owner can publish
confirmed native results through the refreshed metadata port and its existing
revision check. A write that was lost with the connection is sent once more only
while Home still holds the revision it was based on. Caller Stop and the
operation deadline still apply. If the admitted result remains unconfirmed,
the operation settles with a typed unknown and a warning. Network displays
the native membership it can observe, and a further change requires review.
The retained operation never reruns the native command. Network offers reviewed
Leave even for membership established outside Happier. Leave runs
`tailscale logout` and confirms the machine needs to authenticate again before
joining. A reviewed switch still disconnects the previous login with
`tailscale down`.

Bound-target Setup reports use the existing managed resource identity and controller
installation, without an enrolled guest Machine. The existing Setup report owner
retains lifecycle state and operation identity. Retry source facts belong to the
admitted preset's private content and use its existing Account-mode envelope and
recipient keys. `prepareBoundSetupReport` seals those facts before reporting;
the preset hydrator restores them only into the local target view. Home rejects
plaintext facts for opaque targets and mode-mismatched content; no fallback or
separate completion ledger is used.

After Session birth, `target.sessionId` is the actual committed Session ID,
separate from the holder key. The original spawn authorization reports only to
that active Session's existing managed-resource association. The exact-daemon
launch transport retains this authorization in its host-private local Action
context; startup carries that same requester and signed purpose into target
hydration and Setup. Installation-only
completion reports retain the existing `bootstrapInstalled` admission fact even
when the preset has no Setup; they do not create Setup progress or change the
private preset snapshot.

In 0.3 development, controller-held, unenrolled targets use
`apps/cli/src/machines/setup/boundMachineSetup.ts#applyBoundMachineSetup`.
It runs the existing Setup interpreter with the controller's admitted operation,
target environment and tool resolver. The bound transport supplies
commands and configuration writes; no target daemon or terminal is required.
The controller selects the target principal and administrator permission before
this stage. Nested recipe and script steps inherit that decision. Existing
Setup progress and typed failures remain available to the containing operation
for Retry; the caller publishes Ready only after Setup succeeds. Happier CLI
installation remains with the managed guest CLI supplier, separate from Setup.

Bound recipe planning uses `prepareBoundMachineSetupRecipePlans`: the controller
resolves the admitted recipe selections, and native Check observes and compiles
them on the target through `machine effect-internal`. The resulting multi-recipe
plans carry the existing managed resource, committed Session and operation IDs
as a `boundSetup` basis. `prepareMachineSetupStages` and `applyMachineSetup`
consume that association under the original controller admission. The installed
CLI path and bound transport suffice; no enrolled guest identity or admission
digest is manufactured. Missing Machine-only facts remain typed unavailable.

Enrollment is a bootstrap flow owned by
`packages/cli-common/src/systemTasks/flows/enrollMachineFlow.ts#runEnrollMachineFlow`
and its executor adapters. It configures the Home connection, authenticates and
establishes the daemon service through existing system-task custody. Its private
historical “setup recipe” names do not define the public Machine recipe contract.
Bootstrap task ids, events, prompts and transport mechanics retain their owners.

#### Preset image preparation (0.3 development)

The installed `machines.presets.prepare` host port calls the preset owner's
`settleManagedMachinePresetPreparationOperationV1`. Native build, inspect and
destroy run as qualified children of that original Action through the existing
reviewed-child issuer. They do not require a managed Machine row or mint another
Account root. The same Connected Account purpose owner materializes the selected
provider credentials outside the credential-free image input.

The shared preparation installer gives the CLI supplier a temporary Happier home
and discards its startup state when the installer exits. The supplier still
installs to the provisioner's selected image path. In Lima, the bootstrap user
can create its own `.happier` directory after cloning and run the shared CLI
from `/opt/happier`. The privileged Setup interpreter also uses disposable
Happier runtime state during image preparation, dedicated daemon bootstrap and
bound guest Setup. A directly elevated interpreter without an explicit Happier
home allocates its own temporary directory before loading CLI configuration.
Enrollment runs the daemon with its own account and home.
[Shared installer](../packages/plugin-sdk/src/machine-provisioners/guestShell.ts)

The shared preset owner compares authored launch, setup and source-review content,
and the required captured Connected Account configuration revisions. Names and
operational preset revisions do not invalidate an image. Reconnecting the same
Account with a changed endpoint therefore makes the preparation stale. Stale
preparation, an unsupported variant, or a native observation that confirms
absence or failure takes the ordinary cold launch path. The preset's Rebuild
action remains available. Pending or unknown inspections and typed refusals
stop acquisition with the existing error. A supplier CLI identity change alone
keeps the physical launch warm and selects CLI replacement through the existing
installer. Fresh Session and standalone Create machine consume the same prepared
execution decision. Standalone enrollment reuses the matching executable when
present and still prepares the daemon account, pairs and verifies the service.
The retained build identity is provenance, not image freshness. The encrypted
preset's `preparation.whenHappierUpdates` defaults to `update-at-start`. With
`rebuild-automatically`, first use after a CLI identity change runs the existing
finite Prepare only when the Session starter can Manage the preset, under their
own admission and the normal cost review. A Team Use member keeps the warm image
and CLI replacement. There is no background timer or poller. Running Prepare
requires retained requester Account custody. A foreign controller with only its
existing codec keeps the warm image and CLI replacement even for a starter who
can Manage; the controller never borrows author or daemon sign-in for this action.
A new Prepare replaces the old owned artifact within its new admission. Archive removes the preset’s
prepared image through the same operation owner and native destroy, while the
preset rows, revisions and capacity retain their reversible behavior. Restore
returns it cold; only an explicit Prepare rebuilds the image. When native
cleanup observes that the exact artifact is absent and the Build identity
remains uncertain, Archive completes and keeps the private cleanup reference.
A later Prepare reconciles that reference before building a replacement.

Preparation reports may retain native `artifactSizeBytes` beside the artifact in
the existing private preset envelope. The preparation hook exposes this measured
storage size; an omitted native value stays unknown. Prepared-artifact cost uses
the managed-cost owner, separately from Machine compute pricing. An unpriced
result can be presented as “Provider charges apply”. Startup savings require
paired measured cold and warm starts; unknown durations supply no estimate.

In development source, the same admitted Prepare run reports named input,
image-build and private-save steps through Action phase progress. Step states
and observed times come from that run; opaque native build internals are not
invented. The prepared-preset hook exposes these steps and a ready summary from
the private artifact's optional `builtAt`, `builtFromRevision` and native size.
The revision is historical provenance, never an image-freshness input. Older
artifacts without these fields remain usable and report unknown values; there
is no new store, timer or background rebuild.

Home checks Machine and preset authority at admission. The original signed binding
retains `presetPreparationAdmission` with Home, preset and initial revision;
Prepare also binds its selected Machine. Archive spends the same finite admission
through exact-preset reads, cleanup content CAS writes, and the final Archive at
the last successful cleanup revision. An encrypted request exposes only this routing scope; the existing
envelope digest and opener bind it to the private operand. Later signed preset
reads and content writes spend that admission. The initial revision guards the
building write; subsequent status writes use the current preset CAS revision.
They preserve encryption mode and recipient identities. Stop uses the existing
operation cancellation owner: it ends new build work while retaining that same
admission through private cancellation status and owned native cleanup.
A Retry after interruption uses a new admission to inspect the retained native
operation with its original launch. It adopts a current artifact or deletes the
leftover before building the newly admitted target.

Native image Prepare requires the target Machine's custodian. At Archive cleanup
admission, the native preparation bridge requires the signed requester Account to
match that custodian before invoking any native preparation role. Client-authored
preset content cannot transfer another Account's artifact. A Can-use carrier
therefore cannot destroy the custodian's image; the custodian must perform that
cleanup. Account-target cloud preparation retains requester credential scope.
The refusal keeps `credential_scope_denied` and carries
`prepared_image_custodian_required` through the existing Action cause. Recovery
text identifies the host and its requester-visible custodian name, falling back
to their IDs; private host metadata and credentials are excluded.

The private prepared binding retains the original Prepare host for Machine-native
image cleanup. UI and CLI Archive share the Common preparation owner's target
selection and place the whole root on that host before admission, so its reviewed native
children keep their in-process custody. The Archive Action declares requester Account
content demand only for that explicitly admitted Machine target; its existing private
carrier supplies the Account's material without fabricating E2EE keys for plain Accounts.
Deferred approval replay retains that admitted
Machine target through the canonical approval executor, including public reads
that omit private replay authorization. Metadata-only Archive and Account-target
cloud image cleanup remain Account-placed. Missing legacy placement or a different executing host returns
`controller_unavailable` while retaining the image and preset for recovery.
CLI, agent, Account and UI Archive entry points consume the Common preparation
owner's cleanup-only settlement. A settled cold preparation needs no provider
acquisition when the restored preset is archived again.
If canonical Machine availability reports the original Prepare Machine revoked or replaced,
Archive proceeds without retrying native cleanup, retains the private image
references, and warns that the image must be deleted manually. Restore returns
the preset cold; only an explicit Prepare rebuilds the image.

In current 0.3 development, the terminal-auth verifier identifies a
`HOME_AUTHORITY_MISMATCH` with a closed comparison label, verification phase,
carrier kind and observed-descriptor-present boolean. The shared SSH failure
projection preserves those same facts through controller approval tasks and
streaming or buffered guest commands into current Action operation details.
Unknown diagnostic values are omitted; URLs, identities, tokens and native
output are never part of these facts. Released V1 operation projections omit
the details. These diagnostics explain the existing refusal without changing
endpoint authority or authorizing an enrollment retry.

Managed enrollment verifies the service's existing `daemon.healthy` observation
before completing bootstrap: a running local process and valid credentials do
not prove that Home has admitted its socket and acknowledged machine-control
RPC registrations. This finite native-process observation uses the remaining
enrollment/pairing lifetime, not the standalone setup's shorter local-service
deadline. Missing readiness remains unproved; cancellation ends observation.
Only then may the controller dispatch the enrolled guest's creation-policy
Actions. A later bootstrap retry of an already-enrolled guest does not regrant
its creation administrator policy; recovering that policy uses the ordinary
reviewed `machines.setup.adminAccess.set` Action on that same Machine.
The enrolled service-managed update path likewise waits for acknowledged
machine-control readiness after replacing its service, and confirms the same
retained Machine ID before dispatching policy children. It repeats only the
existing native status observation, never the installation or sign-in effect.

Dedicated Linux bootstrap and online isolation provisioning share
`daemon/service/userManagerGroups.ts` for the final user-manager credential
check. The cli-common native `userManagerGroups` check compares current account
membership with the active manager's actual `/proc` credentials. An active but
stale manager is drifted, not ready; the existing system service owner refreshes
`user@<uid>.service` after group effects. A cold or activating manager is also
drifted: the same synchronous refresh starts it and waits for startup before
the interpreter verifies its actual credentials. This replaces the old active-unit-only
bootstrap check. The setup interpreter reobserves subsequent steps after an
effect, so an initially satisfied credential check cannot survive a preceding
membership change. Unknown process identity fails closed. Online manager
replacement may interrupt the requesting daemon; lost confirmation retains the
existing unknown outcome, never automatic replay or synthesized effective
isolation. This source contract still requires loaded-runtime qualification.

In 0.3 development, dedicated Debian/Ubuntu bootstrap also makes
`multi-user.target` want that account's `user@<uid>.service`, while retaining
lingering and the daemon's enabled user unit. This explicit system boot
dependency covers images where a retained linger marker does not activate the
manager after Resume. The existing systemd manager template requires and orders
its runtime-directory service; bootstrap does not create a second daemon
service or a reconnect timer. See the upstream [manager template](https://github.com/systemd/systemd/blob/v255/units/user%40.service.in)
and [add-wants contract](https://github.com/systemd/systemd/blob/v255/man/systemctl.xml).


Managed admission retains one server-derived `enrollmentAccountId` from the admitted
requester; historical rows without it retain custodian enrollment. This is separate
from the guest OS role in `enrollmentIdentity`. Registration, replacement and linking
check that exact Account before creating the ordinary Machine. The CLI registers
managed enrollment before persisting its credential. Custodian-created Machines
keep controller-local `auth/terminalAuthApproval.ts` approval.

Opaque preset enrollment keeps two views of the same admitted correlation: the
full local resource for native bootstrap and the structural Home correlation for
enrollment-context, installer responses, guest pairing and registration. The
Protocol projection uses the original Home row; CLI hydration and UI Account
enrollment consume it before sending those requests. Home applies one retained-row
resource matcher to enrollment and installer admission: opaque rows omit the
resource, while ordinary rows retain the existing resource match.
Once a readable resource is bound, enrollment and progress reports prove its
identity by matching the retained resource. First binding applies the
provisioner's strict resource schema when recording the new identity.

In current 0.3 development, the strict acquire schema requires the reviewed
`enrollmentIdentity`; downstream enrollment does not repeat its presence check.
The controller reads the retained acquisition at entry and once before releasing
requester pairing context or approving pairing locally. SSH/native installation
steps use the linked abort signal. Registration and managed linking still share
the server transaction that refuses retired acquisitions before Machine writes
or guest credential persistence.

For a non-custodian creation, the existing managed installation approval Action
delivers the guest's terminal-pairing v3 context only to the admitted requester's
authenticated client. To read a pending question, call `action.operations.get`
with the controller Machine ID, operation ID, and the guest's
`managed: { homeId, managedId }` scope. The nonsecret question and task ID are in
`operation.domainRef.bootstrapTask`. Set `waitForTerminal: true` together with
`includeManagedPrompt: true` to wait for the question or settlement. Copy the
current question and task ID into `machines.managed.bootstrap.respond` and
confirm the answer.
The CLI refreshes its approval route over the authenticated Home connection
that admitted the Action. Pairing verifies the selected carrier against that
Home’s current descriptor before sending the response.

An acquire that the requester's own daemon admits needs no second confirmation
(owner ruling 2026-11-26). The person's approval of that acquire, or their
"allow" setting for it, covers signing the guest into their Account. After the
effect returns the accepted operation, the daemon follows that one operation
and answers its `auth.approveRemoteProvisioning` question. It answers through
`answerAdmittedManagedAcquireSignIn` in
`apps/cli/src/machines/managed/installationResponse.ts`, using its own sign-in and
data key. `respondToManagedInstallation` takes the admitted
`{ homeId, managedId, operationId }` as `admittedAcquire` and refuses any other
operation, row, question or Account. It also refuses the custodian's own row,
because that controller signs its own guest in. The owner's controller receives
only the answer. Every other installation question stays with the person. If the
daemon restarts while following, the question expires visibly and Retry setup
asks again.

The same yes covers a Session start by an Agent, assistant or program with a Team
Preset whose computer belongs to somebody else, because that start makes the
guest on the way and answers only at its end. `awaitAdmittedStartSignIn` finds the
operation while the start runs: Home lists the person's waiting sign-ins, and
`machines.managed.get` with the start's request ID names the one computer made
for it. Only where both name the same computer does the daemon answer, through
the same function.

The same `CAPABILITIES_INVOKE` / `tool.systemTasks/respond`
transport carries a transient result, not an Action operation or task observation.
Home checks the current creation, authenticated requester, controller installation
and retained resource correlation once, then relays the purpose only over the
custodian controller's authenticated Home socket. The requester's paired CLI
credential can answer the terminal-pairing question. Other installation questions
require the requester's present-user Account token. The
controller accepts that stamp from no other ingress and makes no callback to Home;
the live task closure
additionally binds the managed row and operation/task/question. Both delivery and the final
answer are checked. No controller Machine grant, key copy or new pairing issuer is
created. Home necessarily sees this transient context over its authenticated
transport; it must not be logged or retained.

The client calls `auth/terminal/approveTerminalPairing.ts` inside the existing Create
confirmation with its own captured Account credentials and authenticated encryption
currentness. Plain Accounts provision token-only credentials; E2EE Accounts provision
their own current machine key. The existing guest claim/registration flow resumes.
Missing/rejected/expired/cancelled or mismatched approval fails closed, including
unsupported older components; it never falls back to custodian sealing. Pairing
context is absent from retained prompts, task events/snapshots, settings and Action
results. A person with guest shell access can read the guest's own persisted
credential, never the company controller's bearer or Account key through this flow.

The requester owns and can use the resulting ordinary Machine. The company retains
the managed resource/controller and its cloud credential, resource status and native
stop/resume/delete for cost control. Resource custody grants no automatic access to
requester Sessions, keys or guest shell. Scoped creation progress/cancel/recovery
belongs to delegated acquisition, not a controller Machine grant. This is unreleased
0.3 development work; integrated requester UI and package/live validation remain
tracked in the VD-GUEST/VD-DELEG lane reports, not a claim of shipped availability.

Machine-wide setup uses the existing strict `MachineSetupV1` value at
`packages/protocol/src/machines/managed/machineSetupV1.ts` and the online owner
below. The [unreleased recipe/Presets extension](plugin-platform.md#machine-setup-declarations-unreleased-development-contract)
adds typed effects through that setup owner. It does not add a generic serialized
system-task runner or make raw task starts an online setup entry point.

#### Existing toolchain and script path

`machines/setup/applyMachineSetup.ts` owns Machine-wide setup. The development
`machines.setup.plan` Action reads the Machine's current desired setup field.
Without an explicit `mode`, unchanged attached-copy reads require no catalog or
native observation. Explicit `check`/`effects` modes prepare the exact retained
recipe selections as well as new ones, returning their unchanged effect plans
and desired revision. An explicit empty plan is returned as `recipePlans: []`.

Opening or refreshing Machine Security uses unprivileged host probes. Protected
facts the daemon cannot read are shown as needing administrator access. To read
them explicitly, call `machines.setup.plan` for one Machine with
`{ mode: 'check', checkAccess: 'administrator' }`. It uses that Machine's
administrator policy and the existing setup operation, including the private
password prompt for Ask, and returns the resulting grade and facts in
`result.security`. The check leaves the saved setup and host configuration
unchanged.

The development API also accepts a combined `targets` list and returns each
target's plan plus the existing Workflow host review. An API token's call may
list only the computer it runs on: another computer's plan travels with the
Account's own sign-in, so the call is refused with `one_computer_per_plan`
before anything is sent. The accepted Setup Run is watched with the hosting
computer's sign-in, so withdrawing the token doesn't hide how it ended. Exact reviewed app children
travel in that target's existing Plan request. The receiving target prepares new
catalog apps through its local P45 template owner, using its real installation
and admitted requester. It returns the unchanged executable children and actual
typed app reviews; the parent only aggregates them into one review and approval.
Apply materializes one literal template-instantiation child on that app's target.

In 0.3 development, APT prerequisite checks, repository changes and package
effects share `cli-common/machineSetup/nativePackageBackend.ts`'s lock observer.
When `lslocks` cannot resolve another process's file path, the observer compares
the kernel lock table with the APT lock files' device/inode identities. An
unrelated unresolved path does not make APT unavailable. Unreadable evidence
retains `needs_admin_to_check`; an observed APT lock retains
`package_manager_busy`. Inspection never acquires or removes a lock, and APT
still owns locking at the actual effect.

OS updates use the same development setup owner. A Plan request with
`updates: { scope: 'security' | 'all' }` checks the target's native package
metadata; `mode: 'effects'` also returns exact candidate versions for review.
`machines.setup.updates.apply` consumes that reviewed plan through the existing
finite setup task and administrator interpreter. It never rewrites desired
Software and never reboots. Package updates may restart services; review reports
possible downtime when packages will change.

To hold or release one package, an agent first calls `machines.setup.plan` with
`mode: 'effects'` and `updates: { scope: 'all', hold: { name, operation } }`.
`operation` is `hold` or `release`. The agent submits the returned exact plan
to `machines.setup.updates.apply` using the same Machine and scope. The
administrator interpreter changes the native APT selection or DNF version lock.
DNF must have versionlock available, and a release preserves overlapping rules
created outside Happier. Rollout accepts upgrade plans and uses the same native
selection that excludes held packages on an individual Machine.

The 0.3 development Action `machines.setup.updates.rollout` composes exact native
plans into ordered batches on one selected controller. Callers resolve all,
manual, or active approved-role selections through `machines.list` and
`machines.roles.list`/`machines.roles.get`, then review the resulting exact plans
once. The existing setup admission checks Manage for the entire target set
before starting the Run. Workflow parallel blocks own each batch's failure
policy and join accepted update operations through terminal settlement before
advancing. An optional reboot uses `machines.reboot` only after the receiving
Machine's check positively reports `rebootNeeded`; an unavailable observation
keeps its reason in the retained check result. The Workflow builder
`createScheduledMachineUpdatesRolloutWorkflowV1` supplies one rollout Action to
the existing Workflow Trigger schedule, so each occurrence admits its exact
fleet together. Saved automatic consent preserves ordinary root approval
policy, including Require. Targets and plans stay frozen; the native owner
refuses a stale plan rather than choosing unreviewed updates. If the controller itself reboots, ordinary Run persistence,
interrupted/uncertain status and Workflow inspection/recovery apply; acceptance
of a reboot is not proof of successful Run completion.

The native owner publishes counts, the reboot-needed fact, optional `heldPackages` and optional `checkedAt`
at `daemonState.setup.updates`, through the normal Machine publication owner.
`checkedAt` is Unix epoch milliseconds when a successful native update inspection
completed, never when its observation was read. Each completed check therefore
updates its reported time even when package counts are unchanged. Republishing
the same observation produces no publication. Reads occur on explicit Security demand
(open, reconnect or refresh), before an updates Apply, and after native
setup/Software/updates settlement, without a polling timer. A missing count or
reboot fact stays unknown. Native unavailable/unverifiable observations retain
last-known counts, holds, reboot state and successful check time at the publication owner; the Security hook
labels those facts stale, as it does during refresh or while offline. The data port also exposes explicit refresh for the separately composed P30
reboot consumer to call after reboot settlement.
Linux APT reads a simulated `apt-get dist-upgrade` (phased updates included) for
the waiting packages and which of them come from a security suite, and the
`/var/run/reboot-required` marker. A computer whose package lists were never
downloaded reports `package_lists_missing`, never "nothing waiting"; its restart
marker is still read. The Security grade names what the computer can't see: the
public-routes row says `public_addresses_not_included` and carries no weight,
while a failed read of a readable fact keeps the grade incomplete. A computer
whose default route has only link-local addresses is reached through its
provider's host alone, so the firewall's own review refuses it there. The App
offers the firewall Fix on a server, never on a sandbox: `readHappierFirewallFix`
reads that from the provisioner's declaration. DNF4 uses its security advisory query and
`needs-restarting -r`. Missing native inspection support is typed unavailable;
unrepresentable package candidates are not silently omitted. macOS, Windows and
unsupported native managers return typed unsupported. These are 0.3 development
contracts; the Security page composition is owned separately from the data hook.

An admitted finite Apply captures its installed runtime and desired snapshot
once. Its native stages and accepted-app association read consume those admitted
facts plus the local cancellation signal, without rereading desired policy or
Account currentness between stages. The root helper still admits its policy and
validates the reviewed native plan at the privilege boundary. Final desired
publication retains the revision-aware CAS and fresh incumbent observation merge;
a competing desired edit is a publication conflict, not a mid-operation veto.
Actual secret acquisition and Home requests retain their owning custody and
signed-request boundaries.

Target observations live in the optional `MachineSetupDesiredV1.sourceFacts`
sibling map, not inside Home-certified source copies. The owning Machine is the
target; map entries use the canonical source-origin key. Each entry can carry
`firstPresence` keyed by the canonical setup/software item and `acceptedAppRuns`
for exact app intent/accepted Run-child correspondence. After a confirmed partial
script Apply, `pendingScripts` retains unfinished original script indices through
the same desired-field CAS, outside the full certified copies. Plan and receiving
Apply use the source-change execution projection to skip confirmed completion;
changed script operands/positions, secret references and toolchain changes
invalidate the corresponding completion. Execution retains the original coordinates used
by finite-command failure details, and successful completion clears the pending
facts. An explicit full Reapply after success still runs the scripts. Unconfirmed
native outcomes retain their existing recovery refusal. Literal scripts have no
live per-step progress producer; recipe progress remains on its existing owner. Setup Workflow leaves
carrying app children use the existing sealed requester Account path, also used
by deployment leaves, so the native correspondence reader retains the
requester's custody rather than borrowing the installation custodian's Account.
The receiving Plan RPC opens and reviews its target child once; catalog
preparation consumes that target's admitted Manage role rather than reviewing
the transport ciphertext again. A catalog composite Workflow leaf uses the
normal template authorization mint before dispatch, retaining its template
preparation admission through the same sealed requester path.
Home admits cross-Machine Workflow placement from the existing accepted Run,
its assigned publisher and the active receiving installation. This is the same
placement owner for Setup and Deployment in plain and E2EE Accounts; Home does
not open the accepted snapshot to decide child approval. The receiving daemon
opens that Run through its existing key owner, matches the exact invocation and
uses the existing reviewed-child issuer before native effects.
Source copies contain
only certified content, so no observation stripping or reinitialization is
needed when certifying or replacing them. Only receiving native settlement
writes facts through the existing desired-field CAS, preserving fresh incumbent
facts while disregarding caller provenance. First-presence values are `present`
or `absent`; a missing entry is unknown and later observations never promote an
incumbent unknown item. There is no legacy-Boolean reader or row migration.
Native uninstall requires first-`absent` evidence; first-`present` and unknown
are never uninstall authority. Removing an explicitly added direct recipe clears
its desired entry even when native software stays installed. Detaching a preset
defaults to keeping its native items in the implicit direct source, carrying their
facts at the same canonical owner. Both decisions belong to source-change review;
Remove publishes its reviewed sources through the desired-field CAS.
The existing UI setup preparation accepts per-target `removeItemKeys`, asks the
same effects Plan, and carries its exact selection and `removalPlans` into
Apply. Preset updates use the canonical source-change projection before that
Plan, so default-kept detached items do not look like substituted source copies.
Optional Plan `recipeTitles` contains only exact referenced declarations from
the catalog that Plan already admitted; it creates no extra catalog demand and
missing titles remain unknown. These localized labels are review data, never
persisted eligibility or executable Apply operands.
Catalog app continuity uses its existing catalog source/item identity, not its
version or content pin. The sibling-map writer retains the native correspondence
when only that pin changes; it preserves ambiguous candidates rather than
selecting the first one. A newly authored non-catalog app receives an
`authoredKey` when it joins the editor draft; Save persists it with that item,
and copying or editing the item preserves it. Opening, Cancel and retained
reads do not assign keys to legacy items. Those keyless items remain unknown.
The target Plan derives compact `appOrigins` from its current admitted copies:
only a genuinely new identity can use a new reviewed app child; a retained app
with missing or ambiguous correspondence is unknown, not permission to replay.
App references are addresses, not deployment completion. The CLI setup
`acceptedAppRuns.ts` reader matches the requested app through
`readMachineSetupAppIdentityV1` within its Home and Machine, then authenticates
the retained intent and optional authored key against the accepted native leaf.
It opens that Run and follows its current invocation ancestry and deployment
completion contract. An optional Environment id comes from the authenticated
accepted Action input. It shares reads for apps in the same Run within one
operation; a missing reference or legacy Compose key causes no private Run
read. Missing or unreadable evidence stays unknown, and template preparation
does not prove a completed deployment. This remains an unreleased development
contract.

The target Setup Plan consumes those native facts, batching outcome
reads once per target through the admitted requester's Account executor (or the
local credentialed Workflow owner). Explicit review projects the authenticated
outcome and optional Environment destination in `review.apps`. Only native
`appOrigins.new` entries can dispatch explicitly reviewed new app children;
retained, ambiguous and legacy-unknown apps stay attached without a new deploy.
Their unfinished work remains under the existing Run's recovery owner. Plan
returns the executable child subset while preserving every authored source
copy. Apply preparation re-reads the native facts and refuses a changed reviewed
subset instead of silently rewriting the approved input. Omitted-mode reads do
not open private Runs, and no completion cache or Environment scan is involved.

Explicit Plan modes also return optional per-target `review` facts: the exact
Home/Machine operand, the existing native execution requirement for administrator
access, and downtime as `none`, `possible` or `unknown`. Support remains the
indexed native `support` observations, not a second readiness decision. Declared
Docker-engine or Service impacts mean downtime is possible; arbitrary scripts,
toolchain work and uninspected effects are not claimed safe. These facts do not
grant execution authority. The public scalar review can include the same
Workflow host choices used by the combined review; an unavailable Account roster
does not invalidate an otherwise valid native Plan. Omitted-mode current-copy
reads do not fetch host choices or add native observations. This remains an
unreleased development contract, not a shipped installer or availability claim.

`machines.setup.apply` uses `{ homeId, machineId, targets }` for both one and
several targets. Root `machineId` is the reviewed existing Workflow host; each
target carries its own Home/Machine, exact sources, desired revision and ordered
`recipePlans`. Each source list includes one implicit direct source. New Account
Preset copies with personal Saved Secret references retain the existing Home
resolver's source-Account custody check. Other ordinary approved copies need no
live Preset certification; retained copies do not require the original Preset
revision to remain current or a revision-history store. Managed creation still
resolves its exact admitted snapshot through that same Home owner.
The parent uses the existing Workflow materialization, exact approved snapshot,
storage and coordinator. Its native children use the identical public shape
with a singleton target list. They re-plan before effects, preserve completed
target outcomes on recovery, and keep current target policy and Manage checks.
An explicit terminal native failure settles as failed even after earlier steps
applied, retaining its typed step, exit cause and restoration result. Missing or
unconfirmed native outcomes remain uncertain.
Prepared app children retain their canonical deployment input and receipt
owners, run after setup children release native admission, and do not create a
second setup consent store or app writer. Catalog preparation runs inside each
existing target Plan child, using that target daemon's ordinary P45 dependencies;
the routing host only aggregates the prepared results. The parent review retains
each target-prepared catalog child's actual preparation facts, indexed by target, source and item,
including resolved creation defaults and finite capacity observations. It reuses
the existing preparation read without creating resources. Each catalog app is one
P45 `deployments.templates.instantiate` composite with `deploy`; Setup refuses
definition-only children before catalog preparation reads, without restricting P45's
standalone definition-only use. P45 owns its Environment creation and accepted
deployment child, rather than Setup appending another deployment block. The signed
setup preparation projection carries only the selected catalog Source references
and existing stored-deployment references.
Its finite read purpose admits those exact Sources, their deployment defaults
and the defaults' named private Artifact, never a Source or Environment inventory.
These are unreleased development contracts.

The native owner preflights the whole source list, merges equal toolchain and
Saved Secret declarations, and refuses conflicts before effects. It writes the
selected native tool's global configuration as the Happier OS user, then runs
native installation once and each `setup.scripts` item in attachment order
through the existing finite terminal/process owner. Each item carries its exact
`body` and optional `affects`/`check`; bodies are not concatenated or trimmed.
The canonical stored reader translates a retained singular `setupScript` and
its metadata into one list item without rewriting the row. Current writes use
only the list. Each script/check receives only its own source's Saved Secret
overlay. Capturing several sources into one new Preset copies every script in
order and combines compatible declarations into that Preset's one reviewed
overlay; it does not retain separate source overlays inside the new Preset.
The mounted Save as preset and the agent's `machines.presets.create` Action
pass the Machine, desired Setup revision and selected source references. The
captured Account opens the same admitted Machine Setup field in both paths.
The saved Preset uses the existing Account-mode authoring path, and the Action
returns the new Preset ID and revision.
This toolchain/script stage does
not create a Project or Session, escalate privileges, or install a missing native
adapter binary. The native install may download the runtimes requested by its
configuration.
Global installation is characterized only for the same Linux Mise version as
native environment production above. A script without a toolchain uses the
ordinary platform shell. Exact Saved Secret bindings are added only to the setup
process after native environment production, never to tool installation.
Omitted script impact stays unknown; explicit Docker-engine, `none` and exact
managed-service impacts use the same single full-key native admission. Service
keys are read again under that admission before execution. A satisfied script
check skips that body; an explicitly unsatisfied check runs and verifies the
unchanged body.

Recipe plans also accept literal `script` steps with `shell: 'sh' | 'bash'`,
exact `body`, optional `check: { body, unsatisfiedExitCodes }` and optional
`affects`. Their bodies and checks remain verbatim in Plan and its digest; they
are not templates. The Machine review and agent/MCP approval card share one
renderer for those literal Plan bodies and checks without resolving Saved Secret
bindings. The existing elevated recipe interpreter passes those bytes
to the selected shell on stdin. Native Apply compares each reviewed recipe's
source/item coordinates and digest with the installed recipe plan before app
preparation, secret acquisition or native effects; changes return `plan_changed`.
A zero check skips the effect; a declared
unsatisfied exit runs and verifies it; other check exits are unavailable.
Script and check output is drained without retention or an output buffering limit.
Without a check, successful process exit completes that step, and a later Apply
executes it again. Windows reports these POSIX shell steps unsupported.
Ordinary `setup.scripts` remain daemon-user processes. Script checks do not
invent installation presence: removal uses the existing native footprint's
proven initial absence; script-only presence stays unknown. Explicit
recipe-script Docker impact uses the existing native engine impact owner,
including a positively missing Docker executable on a fresh host. These
additions are unreleased 0.3 development contracts.
The bundled Coolify and Dokploy recipes keep the official installer bodies
literal and check Linux eligibility before the interpreter makes any change.
Their removals name only vendor resources and retain Docker and shared networks.

Recipe plans use the one setup interpreter and one operation's
elevated process: all reviewed digests are checked before its first mutation,
then validated programs execute in order without rejecting their own preceding
changes. After an effect completes, remaining steps are observed again, including
steps that were initially satisfied: changing account groups can invalidate a
running user manager's credentials within the same program. Unsupported native facts refuse execution; schema admission is not
native support. App intents remain in the saved source copies but execute only
through the separately admitted app children.

Managed acquisition retains the admitted setup on its existing creation
row. Set up follows Join; the original first-message continuation waits for
observed success or an explicit skip. Retry addresses the enrolled guest rather
than acquiring another resource. Failed-setup Delete reviews the actual Machine
reference census and uses the ordinary Delete Action on that same retained row.
Declining review preserves recovery; an acknowledged Delete retires the local
composer continuation without creating a Session or discarding its prompt.
The controller reads one signed current row at each setup or Agent-start phase
boundary. That row supplies enrollment/setup facts and detects changed intent;
unavailable Home reads retain their transport or status failure. Finite setup
uses local cancellation, while child Actions, secret acquisition and Session
start retain their own admission boundaries.
Apply uses the ordinary Ask-first
`machines.setup.apply` Action and exact-Machine authorization; managed
creation delegates through its existing signed creation proof, without granting
Session admission. Its current-only Plan read supplies the actual desired
revision; an exact retained-source effects Plan prepares the child without
granting report or unrelated-source authority. The singleton child Apply is
restricted to the admitted creation snapshot and
an empty direct source. Installation and setup output remain associated with that
same Action operation and actual guest, not a fabricated Workspace.
The current toolchain/script path runs as the host-admitted internal task
`machine.setup.apply.v1`. Its id is retained in `machineSetup.setupTask` alongside
the existing installation/setup terminal associations; raw system-task start
does not expose or accept setup task kinds. Task cancellation reaches the same
native process owner, which stops the interpreter's owned subprocess tree before
confirming cancellation. Unverified process termination retains native admission
and a nonterminal uncertain operation observation. Cancellation leaves already
created vendor Docker resources in place. The task does not add another native admission or
replay interrupted work.

Correlated `machines.setup.adminAccess.set` reconciliation uses that same task
owner. Ask adds the existing nonsecret `sudo.password` descriptor to
`machineSetup.setupTask`, keeping the original operation running until its answer,
cancellation or currentness loss. The shared reboot/setup response validator
consumes Home-admitted person authority and exact original admission; Account
automation is not person attendance. The password travels only through the
existing private capabilities response to local sudo. Legacy operation pushes
remain projected: the existing qualified V2 read supplies the current descriptor
to the semantic response hook. In current 0.3 development source, that hook sends
`action.operations.task.respond` through the captured Account's ordinary Action
executor. Its live-only approval custody keeps the answer in the current
invocation; approval review and retained observations contain only the qualified
operation, task id and displayed prompt. The shared operation question owner
also supplies finite SSH trust questions. Before sending to the incumbent private
`tool.systemTasks/respond` transport, the executor reads the current qualified
operation and matches its Account, Machine, task and exact prompt. A settled or
replaced question is unavailable; a transport refusal exposes its typed code and
allows the person to retry. This source contract does not establish loaded-runtime
qualification.

Before native effects, Apply rechecks the captured desired field; unrelated
outer metadata writes remain compatible with the existing field CAS. Equal
desired sources do not republish metadata. An optional operation Preset reference
identifies only a real managed creation origin, not an arbitrary attachment.
After a failed completion report, reviewed retry can read that exact pending or
failed snapshot's origin through the existing signed Home Resolve purpose. This
read neither certifies supplied attachment copies nor reloads a live Preset.
Retained snapshot reads require access to the managed row's controller; setup
stage reports require controller Manage as well as guest Manage. A guest-only
grant does not disclose a private controller preset or mutate its creation row.

These are development-source contracts. Shared-development migration deployment,
integrated package validation and composed loaded-runtime qualification are
owned by the corridor integration boundary, not evidence of released availability.

### Privileged Machine effects (0.3 development)

Administrator access is the desired Machine policy. Preauthorized permits
unattended elevation when Linux recognizes the daemon as root or the daemon's
passwordless sudo probe succeeds. Set records the reviewed preference before
attempting native reconciliation. Inspect and Set report the native
`observation` separately. The optional `preauthorizationIssue` describes why the
Machine could not establish passwordless access. When the daemon observes a
denial for a known sudoers principal, its console remedy provides the command
and exact rule for the target Machine's administrator. A manually added rule
stays under that administrator's control. The native effect refusal carries the
same issue. `mode_none` identifies the distinct policy refusal.

Administrator-access sudoers files are scoped to the daemon's native username
by cli-common's `managedSudoers` owner. The standard `happier` user retains
`/etc/sudoers.d/90-happier-daemon`; other users receive that prefix followed by
their hex-encoded username, so sudo does not skip a filename containing a dot.
Setup, policy changes, removal and native observation use the same path owner.
Each user's effect retains exact-content, root:root, mode 0440 and symlink
checks; a grant belonging to another daemon user is neither replaced nor removed.
None is saved before its grant is removed. Setting None again finishes an
interrupted removal while the leftover grant still gives the daemon passwordless
root, also after a restart; a changed file stays and the refusal says so. A
daemon that sees its file but can't read it reports `managedDropIn: valid` while
passwordless root works; the elevated owner compares the bytes.
This is an unreleased 0.3 correction, with no change to the native frame grammar.

The fixed `machine effect-internal` entry consumes one closed CHECK or APPLY
request on stdin and delegates to cli-common's Machine setup interpreter and
digest owner. Already admitted administrator transitions and reboot send their
closed native intent in one APPLY frame. The same interpreter observes current
native state and executes it, without a host CHECK→APPLY round trip or fabricated
plan observations. Isolation retains its reviewed native-identity dialogue.
Bootstrap binds retained enrollment admission; online requests
also correlate Machine, installation and operation. Isolation uses its reviewed
Machine field intent (`enabled` and `expectedPolicy`), not a fabricated
desired-setup revision. Its own subsequent metadata CAS does not change that
accepted basis. For setup, bootstrap, administrator transitions and reboot, the
digest binds the operation's basis, steps and selected checks; native
observations do not change it. An edited operation refuses before native reads.
Each elevated batch entry carries its plan and that plan's single digest.
Accepted Workflow and approval inputs with the earlier full-plan digest remain
readable through the same integrity owner, without rewriting their recorded
input. New plans use the operation digest.
Apply observes the current native state once before its first effect, and native
ownership, identity and support refusals still apply. Isolation retains its
existing observed-facts digest until its retained UID/home and retirement-lock
proof moves into the root-side admitted intent.
This development wire does not establish isolation runtime readiness or native
material-lifetime correctness.

In 0.3 development, connector-token retirement uses the existing file step with
`state: 'absent'` and `content: { kind: 'secretGrant', grantRef }`. The same
invocation-private grant session and installed materializer open the expected
bytes once per Apply invocation, reusing that opening for comparison, mutation
and verification until the invocation disposes it. A separate Check has its own
opening. The native file owner requires the existing root:root `0600` protected
path and removes only an exact byte match; a foreign file stays a typed conflict
and a missing file is already satisfied. Current and expected private buffers
are zeroed and the materializer disposed on success or refusal. No secret-derived
digest, plaintext, new grant kind or retirement store enters the plan or events.
Ordinary nonsecret file retirement retains its prior reviewed-digest contract.
This is the existing closed V1 development grammar, not a released compatibility
or loaded Domain-consumer claim; earlier strict readers refuse the new pairing.

An ordered reviewed package-source change may establish availability for later
packages using that manager. Preflight retains the admitted operation and
defers that specific package-availability refusal until after the
source effect, when the interpreter rechecks the package before installation.
An already satisfied source does not excuse missing packages, and packages still
unavailable after the source update remain refused. Manager, pin, architecture,
authority and native-lock refusals retain their existing checks.

If effects change after the desired-field CAS, the existing Action operation
retains the committed intent and fresh exact-Machine review. Resubmission uses
the same Action request identity: its declaration admits only the newly reviewed
policy, version, requested value and digest, then resumes that operation rather
than creating another receipt. Unknown elevated outcomes are not replayed.
Isolation's unconfirmed native result uses the shared `outcome_unknown` failure
contract, retaining the original operation's uncertainty. A successor daemon
observes current native facts through a fresh CHECK; a newly reviewed request
does not repeat already-satisfied native effects. No restart receipt or
successor reconciliation store is introduced.
The existing V1 operation projection omits these development-only observations.

The isolation review also binds canonical Workspace references, exact ancestor
traversal additions and the current runtime-replacement count. The target daemon
rechecks that review before the field CAS and the same elevated interpreter
checks native facts before APPLY. The typed workspace effect preserves owners
and executable bits while configuring shared group access. Exact Git trust and
shared-repository configuration apply only when Git metadata exists at that
reviewed Workspace root. Plain folder Workspaces need no Git configuration;
initializing a repository changes the native review basis. Setup never configures
an enclosing repository outside that root and does not enroll another path.
Provisioning publishes `applying`, not
`effective`: native launch, custody, socket/bearer and admin-denial observations
remain necessary. In the current 0.3 development source, the daemon's ordinary
isolation Apply path then invokes `observeAgentIsolationNativeReadiness` only
after a fresh satisfied setup CHECK and zero unreplaced Sessions. It uses the
same managed RunAs shim/frame and local socket ACL/bearer owner for a finite
native capability probe: separate UID/groups, HOME and umask, binary access,
private-state/root-sudo/host-Docker denial, binary output, authenticated socket
access and shared Workspace create/edit. The probe endpoint has no Session
tools or Account authority, retires before publication, and creates no Session
record. Missing native tools or a failed boundary stay typed unavailable; no
timer retries the probe. The handler rechecks current admission, policy and
Workspace census before publishing through the existing daemon-state field.
Already-effective/satisfied Apply does not probe or republish. A daemon reload
still needs fresh qualification; retained prior-runtime facts never admit a
launch. Connection-ready publication claims the current daemon runtime and
withdraws predecessor isolation proof; reconnecting that same runtime retains
its qualification. Once that running publication and isolation route attachment
are both ready, the incumbent daemon automatically performs the same finite
native qualification for configured shared-user or separate-user isolation.
It does not reapply setup, provision member users, change consent, or probe an
Off policy. Native failure remains typed unavailable; no readiness polling or
timer retries it. The replacement census counts every retained Session until
the existing actual-exit observer completes retirement, including stop-requested
and paused runners. Equal satisfied Applies waiting on those Sessions publish
no artificial phases. Probe cleanup failures are logged separately while
preserving the native refusal or cancellation, and cannot establish effectiveness.
This source contract is not a completed loaded-native certification.
Native Session launch consumes the incumbent materialization
lease and live Session MCP context through the host-issued native qualifier and
private runner transport; the public Exec request cannot supply either authority.

A successor daemon starts with unknown readiness: a predecessor's proof never
counts. `agentIsolationReadiness.ts` owns the check. Daemon startup runs it once
the policy and the folder list are known, and every isolated launch asks for it
while readiness is still unknown; concurrent launches share one check. A finished
refusal stays until a reviewed change. A Preview that could not finish changes no
published status while isolation is on. Folders that no longer exist are left out
of the check, and a launch in one is refused. Folders below a member's own
workspace are never part of the shared Agent user's plan or check.

In 0.3 development, Separate users publishes the current installed CLI payload,
including companion files, to a root-owned, read-only runtime on Linux. The
reviewed Apply and existing member setup use the same publisher. Readiness,
RunAs, Session launch, and finite operations use that runtime while the owner's
home keeps its existing permissions. Terminal open and restart also use the
published runtime for Happier CLI commands placed under a member account. The shared Agent also uses the protected
runtime when its installed CLI lives under a private daemon or user home. A
reviewed Apply can replace its exact legacy RunAs rule in place. A reviewed Off
can remove either known version of that rule after checking its bytes, ownership
and mode. Packaged custody uses the executing
generation of that protected member store for bundled Account settings and
plugin loads. Retained loads can reopen a generation in the same store by ID.
After the managed installer switches
releases, the existing member setup refreshes the runtime before a new member
launch. Member retirement removes either exact managed RunAs rule during the
path migration. Agent install replies and failed jobs carry the same closed
isolation refusal used for Session launch.

Turning isolation off reviews the current replacement count and retires only the
verified managed bootstrap and member RunAs sudoers drop-ins through the reviewed
elevated plan. Member inventory comes from the existing private bindings. Revoke
withdraws the exact producer-derived member rule at its natural lifecycle boundary;
damaged account or binding state does not prevent exact-file withdrawal. Every
removal requires matching Happier content, root:root ownership, mode 0440 and no
symlinks through the existing native file owner. An
unavailable checkout census, daemon identity or elevated CHECK does not block this
explicit policy recovery; unavailable native inspection leaves every resource
retained with `native_check_unavailable` and removes nothing. Other residue is
reported with retention reasons and administrator remedies; existing permissions
are not rolled back or reported as such.

Dedicated enrollment uses the same entry for Ask's reviewed administrator
account. APPLY carries a nonsecret step/user selector, followed by one transient
`administrator.establish` stdin frame bound to the operation, plan digest, step
and username, then EOF, only when setup creates that account. Existing accounts
keep their OS password verifier; the ordinary sudo-password prompt uses their
existing credential. Plans, argv, environment and retained events contain no password.
After Join, the creation driver records the reviewed mode through the ordinary
`machines.setup.adminAccess.set` Action on that exact guest. It extends the
existing managed-creation continuation, keeps its request correlation, and uses
field comparison against the absent field, whose effective mode is None. A
stored policy takes precedence, including an explicit None. Home checks
plaintext policy against the retained review. The receiving daemon opens E2EE
input under the signed admission for the exact guest before metadata CAS. Desired publication
does not prove a host grant or native launch readiness. If requester Home becomes
unavailable during this handoff, Check now preserves the failure after the guest
comes online. Retry install resumes the reviewed policy on the same enrollment.
The signed recovery request uses the initial-only comparison. Older receivers
reject that comparison before updating the policy.

Administrator and isolation children can require ordinary Action approval.
Creation observes the exact child's recorded execution through the existing
requester-private approval observer and Account change push path. An approval
Artifact or dispatch ACK is neither a mutation receipt nor an unknown native
effect; acquisition waits for the actual decision and execution result. Missing
requester observation context refuses rather than bypassing consent.

Dedicated server and deployment-Target creation also initializes desired Agent
isolation through the guest's ordinary preview/set Actions, after administrator
policy recording and before the first Agent. New dedicated managed Machines
(cloud, Lima and Lume) request `{ enabled: true, memberProvisioning: 'linuxUsersV1' }`
from the canonical enrollment policy producer, following the 2026-11-07 owner
ruling. The creation children consume that same reviewed policy; existing Machines
retain their saved policy without migration or a changed enrollment-record parser.
The Machine's separate-users policy remains adjustable per Machine: omitting
member provisioning while retaining `enabled: true` selects the shared Agent user
through the existing placement owner. A preview matching the effective policy, with no administrator effects
or Sessions to replace, completes this bootstrap step without set or approval.
The isolation set Action refuses an outdated reviewed metadata version as a typed
conflict at admission, before requesting approval. A daemon restart retains the
policy and native setup but invalidates readiness proof from the old runtime.
When preview finds the unchanged shared-Agent setup needs no administrator
effects or Session replacement, it runs the existing finite native qualification
and publishes its actual result; it never resets native setup to make status fit.
Cancelling the containing bootstrap withdraws an open child approval through the
approval owner's conditional transition, without overwriting a completed decision.
Retry recovers the retained original
creation identity and uses that same isolation initialization. When recovery
first enrolls the guest, it records the reviewed administrator policy first;
an already-enrolled retry never replays that writer or regrants a deliberately
changed policy. The new retry request id and retained original creation id stay
distinct. Home and the receiving guest check the retained
dedicated role, controller installation, intent revision and enrolled target.
Both signed and local Account creation carry the existing managed-continuation
marker. At the field owner, this restricts automatic initialization to an absent
policy or resuming its own enabled policy: an explicitly stored off policy returns
conflict, including during field-CAS rebasing. Personal/adopted enrollment keeps
the ordinary missing-field off default. Initialization can remain `applying`;
native readiness and runtime replacement still own effective status and first-Agent
admission. A previously enrolled guest whose administrator policy was never
established still needs that existing administrator setup prerequisite.

Daemon startup or reload does not upgrade an enabled-only isolation policy into
member-provisioning consent. An explicit bootstrap Retry can apply that reviewed
policy to an already-enrolled dedicated guest through the same preview/set
Actions; a fresh Create is not required.

The native apt observer treats dpkg's known `not-installed` rows as installable
drift even when their version and architecture columns are empty. Installed
rows still require both fields; malformed observations remain unavailable.
The shared setup interpreter, not enrollment, owns the resulting installation.

### Automatic maintenance (0.3 development)

The Home stores one maintenance policy per Machine (`machineMaintenancePolicy.ts`): a window and
three grants. It decides and runs nothing. The Machine's daemon owns the decision and the work in
`daemon/lifecycle/machineMaintenance.ts`, called by the existing heartbeat. It reads the policy once
per connection and again after its Machine row changes, evaluates it with
`admitMachineMaintenanceJobV1`, and waits while `readMachineMaintenanceAdmission` reports work. It
then calls the existing owners in this order: the security-updates Action, `machines.reboot`,
and the `cli.update.v1` task. Attempts live in memory. After a restart, the boot time and the
recorded update outcome tell which jobs this window already had. A failed update sends one
`notify_me` notification; a server that stays away is reported by the Machine offline alert.

### Machine reboot admission and recovery (0.3 development)

`machines.reboot` is the sole reboot effect, bound to the reviewed Home,
Machine and `expectedInstallationId`. It uses the existing dangerous-Action
default Ask policy and P10 `runElevatedEffect`, never a raw reboot command or
carrier power operation. Linux/systemd is the implemented native path; other
platforms explicitly refuse unsupported effects rather than using a fallback.

The existing confirmation preparation reads the initiating Account's exact
deployment references and ordinary Machine service observations. Its
`machineRebootReview` includes the reviewed installation, paged deployment
Environment names and roles (including edge), and the service-list result.
Missing or partial reference coverage remains visible; it is not proof of no
roles and does not create another approval floor or maintenance veto. This read
does not require managed-allocation, Artifact, Profile or pool access. The current
service observation does not supply a restart-policy fact; presenters must not
infer one from a running service or a native unit name.

Before reading fresh maintenance eligibility, the target acquires its own
temporary contribution at the existing `DaemonAdmissionDrain` and closes the
same native-effect admission owner. Incumbent asynchronous Session/Execution
Run startup remains visible to the all-owner inventory. Only the requesting
reboot operation is excluded; other finite work, transitions and unknown
maintenance coverage block. Settled long-running services do not. Ask's final
dispatch boundary rechecks maintenance and the exact installation. Pre-dispatch
refusal or cancellation releases only this operation's contribution; possible
dispatch retains closure until OS handoff. It is never automatically retried.

Only an accepted restart is a successful Action result. A refusal fails with its own reason as
`errorCode` (`machine_restart_blocked` while work is running) and keeps the receipt in `details`, so a
Workflow step, the CLI, an Agent, Activity and the restart control report the same outcome.

Acceptance identifies the existing Action operation and the captured pre-boot
`host.bootedAt`; it does not mean the Machine or its services have recovered.
Before the irreversible dispatch frame, the existing encrypted/plain operation
push carries that boot fact and the expected running service identities to an
admitted holder outside the rebooting host. The target daemon's in-memory
operation store is expected to disappear. A surviving initiating client
(`useActionOperation`) or controller re-observes ordinary admitted Machine boot
and service facts after reconnect: changed boot, the same installation and
positively restored expected services settle success. Healthless running is
reported as running-unverified, not invented health. Missing before-facts,
unavailable or failed restoration, or loss without a surviving holder remains
explicit `outcome_unknown`. Service and Domain recovery stay independently
observable. There is no reboot ledger, persisted token, timer, replay or new
server-visible operation fact.

An administrator password question is the existing parent-operation
`sudo.password` continuation, answered through the live-only operation task Action. Its task
reference and nonsecret administrator username are operation presentation data;
the password is transient through the existing admitted system-task response
path, never saved in operation metadata, argv, environment or logs.

Development Software Apply retains the elevation owner's closed failure kind and
optional native reason in `error.details` with `kind: 'machineSetup'`. Combined
Workflow setup preserves that diagnostic through the public operation owner.
An `outcome_unknown` settlement stays unknown even when a native failure is known;
the diagnostic does not establish which mutations completed. Native output,
submitted plans and recovery payloads remain private. Historical failures that
discarded these details cannot recover them from the retained operation.

Development Software Apply uses the same lifecycle owner to expose group refresh
in review. A daemon group grant (including a user
declaration's supplementary groups) adds `review.requiresSessionRefresh` and
possible downtime to Plan. When automatic refresh is unavailable, Apply returns
`requires_session_refresh` with a typed `requiredStep` instead of running later
scripts or reporting readiness. A no-op retry still requires recovery when the
account membership is correct but the daemon's kernel groups are stale.
Pending setup scripts need fresh groups before they run. Setup with scripts, a
bound managed creation report, a system-service or manual installation, or an
invocation without a retained observer uses the typed recovery instruction.
Review and reapply Software after refreshing the session.

For recipe-only Docker access on Linux, a daemon inside `user@<uid>.service`
can finish Setup through the existing administrator user-manager restart. Once
the caller observes the admitted Setup receipt, the target retains that exact
operation and its native result in the encrypted device-local receipt store
before dispatching the restart. The operation stays running. The replacement
daemon verifies the active user manager and its own refreshed kernel groups
and waits for Home to acknowledge its Action receiver registration. It then
settles the same operation. The held Workflow observation can follow the same
receipt across reconnect and allows the next App child only after success.
Unknown outcomes retain their existing Workflow recovery rules. The refresh
interrupts all of that account's user services, and restarting only the daemon
leaves the manager's groups stale.

The Docker Software recipe and dedicated bootstrap consume one shared Docker
setup declaration. On Ubuntu and Debian, a missing Docker executable selects
the distro packages and service startup; an existing engine keeps its package
source and only needs the target daemon user's Docker membership. Its review
discloses root-equivalent administrator power.
Installed lists recorded Software copies only; there is no native Software census.
Successful explicit Apply publishes its recipe outcome once through Machine daemon
state. Current-copy Plan reads use that last-known observation for the same desired
revision; opening Setup or checking again does not poll packages or repeat native
execution. New effect reviews still observe their selected declarations. A failed
publication retains the previous last-known or unobserved facts; it does not turn
completed native effects into a failed installation. Reboot dispatch alone
does not establish recipe readiness.
Shared Docker state has no automatic Remove.

### Devcontainer native roles (0.3 development)

`packages/plugins/devcontainer` contributes through the existing
`machineProvisioners` family. Its acquire role runs Devcontainer `up`; native
Docker inspection and child execution then establish the actual container id,
OS user, workspace root and named volumes. Placed containers use their own
filesystem; Project files delivers Copy once, Git clone or explicit sync.
For a local source and a managed target, the guest admits the target root
before requesting the private SCM snapshot over the worker channel. The snapshot
has a manifest and one transfer per unique file digest. The guest receives up to
two blobs at a time and verifies each size and SHA-256 digest before
materializing the workspace. A failed transfer cancels the other receive and
waits for its writes to settle before discarding the staging files. Populated
kept workspaces retain their own working copy.
In current 0.3 development, Git clone can omit the repository and branch to use
“From the folder” and “The folder’s current branch”. Session preparation resolves
those facts through the captured original Source’s admitted `projects.open`
attachment (`cloneSource: true`), using SCM’s `detail: facts` hosting/upstream
selection and named branch. Only a credential-free repository selector and branch
cross that seam; raw remote URLs and credentials do not. Missing repository facts,
a detached branch when inherited, or an unsupported managed Source refuse before
destination cloning. An explicit repository or branch keeps its selected value.
Enrolled and native destinations consume the same concrete resolution before
materialization and Git Account credential selection. For a managed clone, the
controller uses the existing finite operation binding from the requester Session
runtime or its own Account when it is the requester. Missing custody returns
`project_files_connected_account_selection_unavailable` before cloning. SCM’s
host-side `repositoryTransport` remains the credential owner. Private Source facts are read
in the captured requester checkout child; its finite result never causes a
controller traversal. An unchanged creation-key retry reuses its authenticated
retained repository and branch without reopening Source or cloning again. Explicit
operands remain part of the immutable creation comparison. The image path creates a per-Machine workspace volume. Advanced configurations use
a generated native override beside the authored configuration, retaining its
relative build paths while replacing the default workspace bind with a volume.
Native effect review refuses resolved host binds and returns typed unavailable
for opaque additional mount declarations or mount-bearing run arguments. Discovery never runs
initialization or lifecycle hooks. Retained-resource inspection uses Docker
facts and remains passive for running, stopped and paused children. Private
bootstrap exec/file roles address the retained container id and recheck its
namespace before delivering bytes. That namespace check uses Devcontainer exec,
which may evaluate configured environment-probe shell startup, so its reviewed
effects are checked before the native command. Binary
installation, credentials and registration remain with the ordinary managed
enrollment owner in `machines/managed/enrollment.ts`.

Native Stop retains the container and named volumes. Legacy bind resources
remain inspectable and deletable, but cannot restart or execute Agent commands. Exact container
deletion uses no volume-removal option. The reviewed rebuild role rechecks the
retained id and selected config's container inventory, removes only that exact
container without deleting volumes, then realizes and observes its replacement.
It does not use Devcontainer's broader remove-existing-container selection.
Unknown or canceled native outcomes retain their recovery reference rather than
confirming absence or acquiring again. These source-level roles are development
implementation, not a released child-open or rebuild availability claim. Managed
admission, enrollment, root resolution and lifecycle remain host responsibilities.

The admitted managed row produces the nullable top-level `devcontainerChild`
field in the canonical ordinary Machine publication: managed kind/id, exact
physical controller and observed native user/root/storage. One Protocol owner
applies that server-derived fact after decoding metadata. The metadata copy is
enrollment context, not authority: an older client's whole-metadata write can
erase it without erasing the retained-row relationship. Content-access readiness
also governs disclosure of this field. It is not a second relationship store.
Fresh protected enrollment checks the current row and actual child namespace
before installation or credential delivery. Retained-home rebuild refreshes the
ordinary daemon metadata through its existing metadata writer.

Project Open resolves the child before accepting a Workspace. Bind-backed Sync
preparation resolves to the existing physical parent endpoint while preserving
the child's execution WorkspaceRef; independent child storage stays independent.
Missing/stale native facts or unavailable bind control refuse preparation instead
of creating a host/child mirror. The existing same-row intent reconciler owns
Start, Stop and the reviewed `machines.managed.rebuild` Action. Replacement needs
fresh enrollment and never retargets an existing Session or erases its history.

In current 0.3 development, creation-scope Stop/Delete policies are ordinary FIN
triggers placed on the admitted controller, not fields on the managed row. Their
single managed Action selects the row's current revision when it fires. The
installed controller operation owns after-idle waiting even after FIN accepts
the leaf. Its signed Action root retains the assigned FIN Run and exact request;
Home admits the canonical trigger revision, exact workflow recipe receipt and
source occurrence once for the finite operation. Native roles consume that
admitted custody and local cancellation, without another managed-row read.
Replacing or resealing that stored recipe before admission retires the old
unused effect; Home does
not decrypt it or infer content equivalence. Clearing or changing the trigger,
unarchiving its source Session, or withdrawing authority refuses the next
admission. A later archive cannot revive the earlier occurrence.
Home admission precedes the final guest idle confirmation; FIN source retirement
is checked through the requester source projection after that confirmation,
without another managed-row read. A controller change during an admitted drain
does not reopen it: the drain completes under its captured controller, and the
next request refuses. Fresh and recovered accepted Delete share one observer
with one authoritative row read per deadline wake. Explicit cancellation still
stops local work. A definite pre-IO refusal retires its submitted tuple and
reopens the drain; an uncertain issued effect retains recovery custody. Reporting
the exact already-submitted native fact is permitted without renewing effect
authority. Existing FIN lifecycle, Action operations and Account socket changes
own cancellation and wake-up; there is no second scope store or watcher.
This source path requires the requester and controller custodian to be the same
Account under the owner-only Automation placement contract. On a shared
controller, creation offers Keep and reports automatic archive Stop/Delete as
owner-only unavailable before any FIN write; ordinary creation remains usable.
Requester Manage still permits manual native Stop/Delete. Actual failed or
unacknowledged own-controller FIN writes remain incomplete rather than being
reinterpreted as this intentional unavailability. A custodian sign-in does not
substitute for requester authority.

### Shared planet presentation (0.3 development)

`@happier-dev/brand/planet` owns the dependency-free planet model: palettes,
light/terminator shading, atmosphere, choreography and the 2×4 Braille-cell
projection. CLI setup and progress adapt its frames to terminal color; installer
generation projects the same model into standalone Bash/PowerShell, without a
JavaScript runtime requirement. Legacy Windows consoles retain readable text.
The animated step spinner uses Braille in capable terminals; redirected,
no-animation and dumb-terminal output stays linear.

Voice's dot microphone/planet projection consumes this same Brand owner through
the UI's native Skia and web canvas adapters. Its atmosphere follows actual microphone/output levels;
production silence does not synthesize a breathing level. Terminal choreography
keeps its existing recipe. Onboarding artwork and the website hero scrim remain
consumers of the Brand artwork tokens.

### Voice conversations and speech (0.3 development)

The UI's admitted Voice attempt owns its Account, Home, exact conversation/session
binding and microphone lifecycle. Top bar, Island, Orb, composer and Companion
consume the same attempt-control projection. Changing a container or navigating
does not change the authority for End, Retry or a submitted input. Dictation is a
separate input purpose: it returns editable draft text without sending a turn.
Native recording owns its existing capture lease during platform preparation,
so cancelling preparation releases capture and late completion cannot stop a
retry. WebSocket PCM startup preserves its typed capture failure or cancellation;
callbacks and cleanup from a retired capture cannot affect its replacement.
When the UI runtime remounts, its replacement waits for the prior controller's
existing cleanup before admitting a new capture at the requested target. The
retiring provider host can finish its exact ending snapshot, while a new attempt
remains fenced from late cleanup even when session and attempt ids are reused.

Local conversation Agent work uses the daemon-backed Agent/session owner on the
canonical execution machine. `voice/settings/executionMachine.ts` owns initial
Automatic selection, the Account's sticky machine and explicit fixed selection;
an unreachable selected machine produces recovery rather than silent failover.
Model Provider configuration remains in the ordinary Agent/Provider selection
seam, including migrated predecessor direct-chat settings. There is no second
Voice-owned HTTP chat runtime.

Local readiness checks the configured-Agent catalog only for a fixed Agent;
Follow session resolves the Agent from the bound Session. Home and the Voice hub
passively observe the model catalog's last actual check for the current Account
and Machine. Account retirement or daemon projection invalidation withdraws that
observation. Catalog and readiness inspection Actions publish through the same
observation owner; successful model mutations withdraw its old facts, whether
invoked from a mounted row or an Action. Only active checking surfaces recheck.
Opening Home does not probe the daemon, and a past successful turn does not
substitute for current readiness.

Coding and Voice prompt preparation load the selected Profile before demanding
the Account prompt inventory through its existing catalog loader. Profile
preparation can observe a newer Account wake that withdraws earlier prompt
rows; `loading` must await that loader rather than terminate Session
construction. Completed unavailable reads retain their typed failure, and
Account retirement still prevents admission.

Cancelling a Voice response also aborts that turn's pending prompt and Follow
preparation, including the Session socket observation and source HTTP reads.
Those reads retain the native Session lifetime as an outer bound; a cancelled
turn cannot wait for an unrelated context read or acknowledge undelivered
context. The microphone conversation remains connected while its response
stops. End separately retires the conversation and its capture.

Mute suspends microphone delivery without submitting buffered input. In 0.3
development, daemon STT finalizes its current stream on Mute and retains the
final text in the local capture owner until Send; Unmute opens a fresh stream
and preserves that text as the turn's prefix. A muted buffer therefore does not
depend on the daemon's abandoned-stream expiry. Local
capture exposes the existing Send operation while listening: it drains only the
current admitted capture, including a deliberately muted buffer, and cannot open
a new microphone after End. The legacy local turn toggle delegates submission to
that same owner. End discards unsubmitted capture; development media QA Stop uses
the same End path rather than finalizing a turn during cleanup. Hands-free input
must remain unmuted through its endpoint silence window to submit automatically.

The default shell/keyboard Start reuses the same Account's presented ended
attempt target. Dismissing that ended moment returns to the configured idle
policy; explicit Home/global and composer/session starts retain their own scope.
Setup completion reads both canonical realtime input/reply pairs and Local
capture input followed by the daemon's retained Voice Agent reply.

An explicit Brief request carries its privacy-projected Inbox facts together
with the text request through the active context channel. A connected Local
Voice Agent can initialize on that request without prewarming; ambient Session
updates remain daemon Follow's responsibility.

Voice text inputs retained by Pending have one transcript writer: Pending settles
the original envelope after the Voice stream accepts it. Native Voice turns
suppress their separate user-transcript write while retaining the local input id
for provider correlation; assistant transcripts remain native. Session titles,
summaries and excerpts are presented as quoted reference data, separate from the
current Voice request and Profile instructions.

In 0.3 development, host-spoken permission questions, acknowledgments and
result announcements enter the same ordinary Session transcript before playback.
The write acknowledgment supplies their sequence alongside native Agent turns;
they remain in that chronology after reload. A failed write follows the existing
Voice failure path before speech starts. The first accepted human utterance also
publishes an initial title through the Session display-title writer when the
conversation is untitled. Dictated all-capital text is formatted for that title
without changing transcript content, and an authored title retains precedence.
History and Actions consume the resulting Session title without reading message
bodies to derive another name.

For a session-sourced Local Voice Agent, the bound coding root owns the Agent,
currently applied model, connected-account selection and Launch Profile. Its
hidden Voice conversation owns transcript and RPC custody. Carrier creation
uses the root's declared Agent and rematerializes its connected selection;
reuse requires the same Agent target and connected selection.
In 0.3 development, native Session open uses the runtime descriptor captured
by launch admission before falling back to retained Session metadata. The
captured driver and starting mode therefore remain paired even when retained
metadata lacks that descriptor or Account settings change before open. This
does not bypass terminal transcript-follow admission.
For a retained carrier, the UI asks the existing Session resume owner to adopt
a serviceable runner or resume that exact Session before returning its RPC
endpoint. This applies to coding-root lookup, global reuse and an explicit Start
on the synced carrier; an active list projection alone is not runtime proof.
In 0.3 development, a fatal Session-loop startup, prompt-loop or terminal-follow
admission failure closes the Session through its existing close owner after
accepted transcript/lifecycle writes drain and before native cleanup. Close withdraws runtime controls and
cancels pending RPC handlers while their reply channel is available; the
original startup failure remains the runner's failure. This does not archive
the Session or authorize replay. Pending Voice Run creation/resume carries that
request's cancellation into the existing Voice startup occurrence, prompt
preparation and provisional native disposal. It joins native cleanup before
returning failure and detaches the request signal once startup accepts, so later
caller retirement cannot stop an accepted retained Run. Abrupt process or
transport loss after an issued request still carries an unknown outcome when no receipt arrives.
Carrier metadata writes use the canonical Session tuple writer. A failed Voice
title/scope publication retains the underlying rejection through non-enumerable
error causes in the shared UI metadata publisher and Voice wrapper. Public Voice
failures still project only their bounded code and reason; a successful Session
read does not establish that a subsequent metadata mutation can commit.
The current model catalog is validated against the daemon's actual runner process identity; pending
intent and historical accepted-turn models are not current-model evidence.
Missing execution facts fail closed rather
than selecting another Agent or an Account default. Configured global Voice
Agents retain their explicit settings selection.

Daemon Voice run retention follows its effective native-session transcript
configuration, not the raw Voice-memory preference. The current daemon transcript
is persistent and therefore uses resumable run retention; the raw memory setting
continues to govern cross-attempt replay and provider-resume eligibility.

An Agent may ask to open or recover Voice through the existing danger/Ask-first
Actions; approval does not give it control of the conversation. The execution-run
dispatcher admits caller turns and run Actions for `voice_agent` only with
`present_user` authority, including transcript-aware streams. Agent/MCP execution-run
calls retain automation authority through the existing Session/Machine socket
`authorityCeiling`; no caller-authored request field can elevate it. Other run
intents keep their existing admission policy.

Speech capture and inference retain their existing application/attempt authority.
The daemon's `voice.daemonInference` local policy defaults on, with
`HAPPIER_FEATURE_VOICE_DAEMON_INFERENCE__ENABLED=false` as the operator opt-out.
Bootstrap and Machine RPC registration use the same feature decision and catalog
dependencies. Startup creates a lazy inference handle; model downloads require an
explicit install, and native runtime loading/worker spawning waits for a model
operation. The Account's Machine speech preference remains separate and defaults
on in 0.3 development, independently of Experiments; explicit off choices remain
respected. Effective availability still follows the canonical feature dependencies.
In 0.3 development, daemon STT admission resolves an explicit recognition
language through the model catalog's language declarations. A matching selected
pack is retained; otherwise a published matching pack is selected. Missing model
files return `model_not_installed`; a language with no matching pack for the
requested batch or streaming mode returns `runtime_unavailable`. An English
pack is never substituted for an explicitly requested French language.
The 0.3 development streaming and native-device STT default is the published
`sherpa-onnx-streaming-zipformer-en-2023-06-26` pack (chunk-16/left-128 int8,
72,703,581 bytes including notices), using the existing
`sherpa_zipformer_streaming` runtime family. New daemon Dictation neural-engine
selections default to `sherpa-onnx-nemo-parakeet-tdt-0.6b-v3-int8` for batch
recognition. `voice/modelPacks/catalog.ts` owns both defaults; Dictation's engine
selection materializes the appropriate model using the host execution policy.
Existing selections, including June rows with an implicit/missing model, retain
June; explicit persisted pack choices, including February 2023 20M, are preserved.
No model is installed automatically; the Settings installer fetches the canonical
integrity-declared manifest. In 0.3 development, Parakeet TDT 0.6B v3 int8 is
the multilingual **batch** STT default through the same installer and daemon
runtime. It does not provide streaming partials or replace the conversation
default. Its archive is 487,170,055 bytes and its normalized files total
670,498,712 bytes. June remains selectable as the smaller option. Parakeet's
normalized files, CC-BY-4.0 license and attribution notice are
published in the existing model-packs release. Parakeet v2 remains unavailable.
Catalog language codes and compressed upstream archive bytes are distinct from
the normalized install transfer size, loaded model-file bytes and process memory.
Unknown catalog facts stay unknown. The daemon model-status snapshot's optional
`inUse` fact comes from its existing active/queued inference and stream leases;
selection and loaded readiness do not imply use, and older omission is unknown.
The model picker and model-inspection Action consume the same catalog projection;
Download and Retry share the existing install operation, and Delete shares remove.
Binary speech grants authorize the speech application, not a TCP destination port;
see [peer mediation](peer-mediation.md).
In 0.3 development, local conversation STT keeps one speech admission and binary
tunnel across utterances while the selected Machine stays the same. A deliberate
Machine change retires that tunnel and admits the next utterance on the new
Machine. Each utterance still owns its stream, cancellation, content key and
finish cleanup, and reads its current model, language and diagnostics settings.
Ending the call or retiring its Account closes the retained tunnel.
Streaming PCM capture shares the sender's existing packet coalescer on binary
and JSON/RPC transports. Each transport supplies its admitted PCM packet capacity;
the JSON/RPC capacity derives from the consumer's existing Base64 schema bound.
Capture callbacks do not each consume a packet while acknowledgements are pending.
The sender's in-flight byte credit counts the encrypted carrier envelope,
including the authentication tag and Base64 expansion, against the application
substream owner's existing pending-dispatch budget. Raw capture-buffer accounting
remains separate, so PCM admission cannot exceed the daemon's encoded-byte credit.
Opted-in STT diagnostics capture completed input while the worker still owns the
upload or upload-bridge WAV, after successful recognition and cancellation checks.
The inference lease is released before that capture; the worker removes the input
after capture settles, including capture failure. Failed or cancelled recognition
does not start diagnostic capture, and diagnostic storage failure does not fail a
successful transcription. Native streaming retains its separate diagnostic WAV
through the stream owner's existing cleanup.
Streaming STT retains a shared model lease between chunks, while creation,
append and finish acquire the existing per-model inference slots only for their
native work. Explicit model warming uses the same shared model-use admission,
so a receiver's preflight can reuse the loaded model while the sender stays live.
An open microphone therefore does not prevent another client from starting on
the same Machine. Model removal, replacement and eviction still
wait for retained streams and in-flight native work to retire. This permits the
continuation receiver to connect before the sender observes its continuation
note and ends its own microphone; it does not arbitrate microphone ownership.
Authenticated transport-loss cleanup also aborts a pending native stream start,
so a result that arrives after its client retires is closed before publication.
Sender-start and PCM-delivery failures retain their original exception as a
non-enumerable local cause. The explicit media QA wrapper preserves the matching
canonical runtime failure and its cause chain; the public machine projection and
serialized diagnostics remain redacted.
Semantic output segmentation and character/UTF-8 budgets are owned by the shared
Protocol speech policy and the selected provider's declaration, described in
[plugin platform](plugin-platform.md#batch-speech-output-03-development).

In 0.3 development, the file-transfer owner enforces the STT upload byte limit
when admitting an upload. Live PCM streams, including the batch-inference upload
bridge, use outstanding frame/byte credit rather than a cumulative upload limit;
the worker validates the resulting audio file without reapplying upload admission.
Provider settings catalogs preserve valid results without host-invented item,
serialized-byte or preview-URL length ceilings. Preview URLs still require HTTPS
and cannot contain username/password credentials.

Model-pack downloads accept HTTPS mirrors, including private-network destinations,
without DNS pinning, origin fences or a custom elapsed-time deadline. Cancellation,
streamed SHA-256 and declared-size verification remain at the installer. Installed
packs are read without repeated file hashing or fingerprint caches; explicit
adoption from another directory retains its integrity admission. A pending public
pack promotion from another Account/Machine scope remains untouched until that
scope returns to recover it, and does not block unrelated Voice worker startup.

Public daemon model-pack metadata retains optional `lastUsedAt` (epoch
milliseconds), exposed by `DaemonPublicVoiceModelPackRuntime.list()`. The voice
worker records it through that owner after a fresh successful native model load
and cancellation checks. Installation, integrity probes, listing and cached
runtime reuse do not refresh it; older metadata remains readable with the field
absent. Owner change subscriptions invalidate cached Storage facts after a load,
installation or removal, separately from plugin-reload runtime invalidation.

In 0.3 development, `voice.canApproveRequests` defaults on for Local Voice and
realtime modes that expose host decision tools: the Voice agent may approve or
deny any pending request on the person's behalf through the incumbent decision
owners. Prompt guidance tells it to read the request within the current
sharing policy, ask, and follow the person's answer. Decisions are attributed to
the Voice agent acting for the person. Turning off **Voice agent can
approve requests** requires a tap in the request UI. Other automated callers keep
their existing authority floors. End leaves pending requests reachable.
Native Codex Realtime is excluded from this delegation. Its agent should read the
request within the sharing policy, explain that it cannot decide there, and ask
the person to tap the request or switch to Local Voice; see
[plugin platform](plugin-platform.md).
Android's ongoing microphone notification opens the
app; it does not own conversation state. The existing iOS Focus activity is
session-attention delivery. A dedicated Voice Live Activity remains deferred.

### Storage sizing, pile and Trash (0.3 development)

The daemon mounts `daemon.storage.summary.get`, `category.list`, `size.refresh`
and `watch` through its existing Machine RPC attachment owner. Attachment dynamically
constructs one `storage/storageService.ts` owner and initializes maintenance;
reconnects reuse it, while Home/installation retirement and daemon shutdown dispose
it. Category sizing remains demand-driven, with owner edges invalidating its cache. Actions
use `machines.storage.*` and authenticated exact-Machine transport, not local
invocation without Home admission. Custodians can read all categories and explicitly
resize; recipients receive shared capacity/Happier totals and only Session folders
whose Account custody is proven by the incumbent requester owner. Inventory and
scan paths remain in Machine RPC payloads, not Machine metadata or broadcast Sync;
the user's protected-folder policy is the exception described below.

In 0.3 development, `machines.storage.path.capacity.get` reads an exact existing
folder through `daemon.storage.path.capacity.get` on the selected Home/Machine.
Manage admission protects arbitrary filesystem paths. The Storage service
`capacityForPath` owner resolves the folder and reads that filesystem once; it
does not scan, substitute root-volume capacity or create a capacity policy. Its
`StoragePathCapacityV1` result preserves known zero bytes and reports native
unavailability as unknown with its reason. Backup capacity review consumes this
read before save; configure still rereads at its own admission boundary. Unknown
capacity alone does not refuse an otherwise valid Keep everything choice.

Explicit Manage summary and refresh Actions also return optional `docker` facts
from `storage/dockerStorage.ts`; constructing the owner, Use reads and parked
watches perform no Docker work. Watches retain the last explicit observation.
The finite Engine `/system/df` read uses the existing `system dial-stdio`
transport, including Docker contexts, TLS and Windows named pipes. Image totals
use native layer occupancy; volume and build-cache usage remain separate from
filesystem totals because their storage can overlap. Unknown native sizes stay
unreported. Candidate reclaim bytes include only measured exclusive layers.

Deployment retention supplies expired owned aliases and retained previous-release
counts per Environment. `dockerImageCustody.ts` is the shared read/prune decision:
running, retained, foreign-aliased and unproven identities cannot be candidates.
The inventory binds an exact receipt through its config id or single-manifest
descriptor without saving image archives. Prune still verifies native custody at
effect time. Volumes are always kept; unproven build cache reports zero reclaim.
Unavailable native inventory or deployment custody is typed and an explicit retry
can recover it; native sizes remain visible when only custody is unavailable.

Storage summary and category discovery skip paths denied by native `EACCES` or
`EPERM` while retaining readable items and totals. Their optional `incomplete`
issues identify only the affected category, `permission_denied`, and the remedy
`grant_admin_access_or_run_as_machine_owner`; they never disclose the denied path.
Each summary volume also reports optional `cleanup`: `available`, or `unavailable`
with `system_partition`, `permission_denied`, or `read_only`. The protection owner
supplies boot/EFI paths to both scan admission and Trash; these partitions remain
visible for capacity but are never scanned or offered a Trash root. Cleanup reads
observe writability without creating Trash directories. A denied or read-only
volume does not prevent healthy volumes from loading; Size again retries the
observation after access changes. Absent `cleanup` means unreported, not available.
Affected category sizes are lower bounds, not known-empty storage. The UI keeps
readable data visible with the permission explanation and access remedy; retry
replaces the incomplete result once access is restored. Effect failures still
settle at the Storage RPC owner as `storage_permission_denied`, retaining the
native code and `storage.owner` phase in the existing Action failure-cause carrier.
The shared Action result projector carries legacy typed
`details.kind: actionException` into `failureCause` before an RPC wrapper can
replace it; an explicit current `failureCause` takes precedence. The UI translates
typed `EACCES`/`EPERM` causes into the same permission explanation and retry remedy.
An old daemon may instead return only an untyped error string. Storage displays
that Machine's error reason without inferring a native code, and adds the existing
CLI update guidance when the published version is below the supported minimum.

Scan reads apply the same partial-read contract to the selected volume's Trash.
Each platform's native filesystem classifier also applies to the selected scan
root, including resumed scans. On Linux, read-only and pseudo/cloud filesystem
boundaries are skipped before directory enumeration. Darwin's sealed root remains
scannable; this change adds no Windows read-only volume policy. A refused root
retains its native reason and incomplete coverage,
instead of a completed empty scan. The UI explains that reason and offers a
writable folder or disk. Trash discovery never creates per-mount Trash directories;
mutating Trash operations retain their existing eligibility and permission checks.
Storage parses incoming RPC inputs at the request boundary and returns the
service's typed replies without re-validating its own results. Recipient filtering
and the canonical public-item projection still remove private owner bindings
before disclosure; removing redundant reply parsing does not remove that projection.

The pile store retains dropped-item reasons until explicitly acknowledged; summary
and detail reads never consume them. The existing dock's Done action sends the
displayed item ids through `machines.storage.pile.set` (`acknowledgeDropped`),
clearing those reasons in the Account's machine-local pile for every projection.
A prune detected by a read advances Storage once; reading retained reasons again
does not advance the revision or wake parked watches.

Storage keeps the dispatcher's initial Home admission, then verifies current
Machine authority at two boundaries: the service's effect callback, after local
owner initialization, policy and Session-custody awaits, and the RPC handler
immediately before result disclosure. Passive reads only need the disclosure
verification after dispatch. Local target, installation, actor, role, custodian
and request-lifetime checks remain around local awaits. Parked watches verify
before returning their answer. Accepted cleanup retains its detached authority
checks when the requesting transport closes. Each subsequent effect and reply
requires current Home authority at its own boundary.

The category catalog borrows current managed-session, Project/SCM, model-pack,
recording, process-use and temporary-custody facts. Worktree retention goes through
the canonical SCM registry and repository queue. Main checkouts, live use, changed
files, unpushed commits, unsaved drafts and open pull requests produce Keep reasons;
unknown change facts remain unavailable rather than an invented stable fingerprint.
Deployment roots and their release/shared bytes remain Forbidden to generic
Storage, including aliases into active or retained server-profile deployments.
The deployment path owner supplies their placement; Storage may resolve a symlink
leaf only to recognize this exception. Cleanup still retains the original leaf
identity, and ordinary symlink leaves keep their existing no-follow behavior.
Deployment retention, not the generic pile or Trash, owns removal of these bytes.
An unavailable or partially resolved Project snapshot marks affected category
sizes `atLeast`; it is not reported as a known-empty catalog. Resident model packs
borrow the actual inference worker's ready/warming state, including paths passed
over IPC rather than visible in process arguments.
Unknown ownership remains Check; known retained data is Keep or Forbidden rather
than inferred disposable from age. `disk-measure` in the existing process-custody
helper owns allocation and hard-link accounting. Most-specific requested roots
attribute nested categories; owned-root remainders, including the current-user
temporary parent and its sibling markers, remain noncollectable own data.
One measurement returns the catalog sizes and the requested category and Safe-volume
unions from the same traversal. Ordinary single-link files contribute directly to
aggregates; only sharing and physical-root overlap evidence needs retained identity state.
The common temporary-directory owner resolves the trusted OS temp parent to its
physical path (including macOS `/var` aliases), while still rejecting a symlink
for the private current-user leaf. The native helper's no-follow rule is unchanged.

Snapshots retain their last successful sizes across owner invalidation. Summary
reads return those figures immediately with `measurement: {status: 'measuring',
hasMeasured: true}` while the single demand-started measurement runs. Before the
first measurement, the same fact has `hasMeasured: false` and no measured rows;
consumers keep showing Sizing rather than a measured zero. Settlement publishes
one new watch revision with `status: 'ready'`, or `status: 'failed'` with an error
and the last figures retained. Failed background work does not retry on every read;
an owner change or explicit Size again retries it. Size again and category-detail
reads still await sizing. A standalone summary can start one shared measurement
and leave it running to completion. A Storage watch takes over that demand while
it waits for the next revision, including scan progress and changes from other
clients. A reply lets the measurement continue until the next watch takes over.
When the last watch or sizing reader cancels a measurement held by readers,
Storage signals the measurement and waits for its Git children to exit. If a
reader returns during cleanup, the next measurement starts after those children
exit.
Vitals alone publishes capacity changes. Mounted Storage consumers
join its existing shared Vitals subscription with the measured Storage snapshot;
capacity changes neither advance Storage's revision nor project actors, enumerate
processes or walk the pile. One-shot Storage reads join current Vitals capacity
without publishing it again. Mount/reportability edges still invalidate Storage.
Storage reads current mounts for scans, Trash, and Put back even with monitoring
Off. AC-only scheduled scans remain pending while AC or mount facts are unavailable.
Every explicit actor summary and new watch disclosure observes fresh protection;
there is no retained cross-request protection snapshot. Between Storage events,
capacity updates retain the displayed suggestions and pile figures, so a newly
used folder may stay suggested until an explicit read or Review opens.
Review always observes current protection and classifies an in-use item as Keep;
Apply checks current facts again at admission and immediately before each effect.
The existing Keep confirmation/approval rules still apply, and Forbidden is
never removed.
The daemon projects the ownership runtime's existing census through
`daemon/resources/projectStorageProcessUse.ts`: cwd and registered workspace
holds protect the folder, its ancestors and ordinary descendants. Only an exact
SCM-resolved child worktree root may bypass an ancestor cwd/workspace hold;
ordinary folders, worktree descendants and sibling paths receive no exemption.
A cwd or explicit dependency inside that child still keeps the worktree in use.
The census exposes cwd only for same-principal processes on Linux/macOS; Windows
has no per-folder cwd protection for other programs. The private
`StoragePathUse.cwdPaths` observation carries cwd/workspace holds separately from
executable and absolute-argument dependency `paths`, retaining live Session
attribution. The physical-protection owner decides the exact worktree exemption
for Review, Apply and scan projections.
This projection performs no second census.
Summary RPCs and watches publish two previews of at most eight rows each: the
largest verified suggestions and the largest Safe suggestions. Eight matches the
largest bounded Suggestion widget presentation; the Storage tab shows three.
Safe-only widget readers use `suggestionsSafeTop` (falling back to the mixed
preview on older replies), so larger Caution items cannot imply no Safe items exist.
The Safe preview's total count and summed frees bytes retain the Suggestion
widget's full-inventory headline while its rows and collect operand stay bounded.
`suggestionsTotalCount` reports the full eligible count after Account visibility,
fresh protection and declined-item filtering. The existing `suggestions.list`
Action serves the full inventory. The service retains its verified inventory with
the sizing observation so filtering precedes preview selection and does not
truncate category or per-volume Safe-union measurements.
Resource proposal cards, pile group/range sweeps, low-disk preparation and Review
share `storageVerdictSelection.ts`: only Safe starts selected. Caution, Keep and
Check start unticked; Forbidden is listed as staying, without a checkbox.
An unchanged verdict preserves an explicit Review choice across a re-check;
a changed verdict takes its new default. Category and protection loss facts
are merged at `storageOperations.ts`, retaining detailed holder facts once.
While Review is open, the pile dock uses Review's selected-plan frees preview,
including its native full-selection union rather than summing exclusive root sizes.
Outside Review, the pile remains the daemon's collected-inventory forecast.
Folder shortcuts come from the daemon's verified existing directories: known OS
folders, project roots and tracked session folders. Historical client session paths
are not a second shortcut source. These checks run with measured Storage summaries,
not on a client timer or once per rendered row.
`parkWatch` parks on revision edges without a storage sizing timer. Scan progress
advances that watch cursor, while the producer retains independent content revisions
for each category, item lists and the Account-scoped pile projection. The UI storage
data store shares demand/subscriptions through `createSharedSubscriptionStore` and
uses those producer revisions to refresh only changed details. Scan pages still
follow scan progress; unchanged Logs, Trash and pile facts require no detail reads.
Storage forwards `availableIncludingPurgeableBytes` only when that sampler reports it.
The capacity bar distinguishes this reclaimable space from free-now space and from
Happier's cleanup candidates; an absent fact remains unknown. Review's disk-attention
copy uses the selected items' volumes and the canonical configured disk threshold,
not a separate percentage rule, and still initially selects Trash.
Each measured summary volume also reports optional `canGoBytes`: the native
reclaimable union of its verified-Safe suggestions, including hard links across
categories only once. Volume attribution borrows the daemon's current mount facts;
clients do not infer it from item paths. Caution, Check, Keep and Forbidden items
do not contribute. Missing means unreported, not zero; capacity-only edges retain
the last measured value, and recipient summaries omit this inventory figure.
The same lazy service owns the per-Account Pile, current review and mutation RPCs.
Volume `pileBytes` and `trashBytes` retain allocated occupancy for the chart;
optional `pileFreesBytes` and `trashFreesBytes` carry measured exclusive bytes for
the cleanup forecast. Capacity-only updates retain both. A reader with no exclusive
figure omits the forecast rather than promising allocated/shared bytes as free space.
Collection stamps identity and attribution from current admission, not caller facts.
Review measures the selected union once, absorbs nested selections and uses identity,
worktree change facts and current loss facts (including each Session holder) for `expect`;
overlapping Caution loss facts remain visible even when Keep takes verdict precedence.
Size growth does not invalidate an otherwise
unchanged reviewed item. Forbidden is never executable. Keep carries the loss facts
for the person's confirmation or the agent's proposal. Approval belongs only to the
ordinary Action policy: no Caution floor, Safe-only waiver, or verdict-dependent
approval rule. Trash, Empty and Delete now ask first by default for agents; a waived
Action can act on Safe, Caution and Keep items whose execution facts still match.
An indexed container composes its owned descendants through the catalog and retires
them child-first through their existing lifecycle adapters. Their current identities,
worktree fingerprints, protection tiers and loss facts participate in the parent's execution check.
Intrinsic item facts remain separate from descendant presentation so successful child
effects can continue without accepting a new or changed descendant. Only exact reviewed
loss contributions of successfully retired children are normalized; a fresh Safe empty-folder
proof can account for the generic unknown-content fallback becoming empty, but cannot
hide changed holder or protection facts.
The catalog owns descendant verdicts and nested worktree fingerprints; category readers
produce intrinsic facts. Pile selection, Review and Apply share the Pile owner's minimal
physical union. Each cleanup operation acquires one initial catalog inventory, then uses
page-scoped current target/descendant facts and lifecycle binding at subsequent effect
boundaries. It does not reuse an old file identity, SCM fingerprint or protection verdict
as effect authority. Suggestion reads observe Account declines once per candidate batch;
person-facing suggestions do not read decline history.
Batch Undo restores the container before its nested owners. For a supported Git main
checkout, Review reports observed loss facts and prepares its workspace references
through the Project retirement owner. Trash moves the checkout and its common Git
directory together. Dependent registrations remain intact and become usable when Undo
restores the original path. Review exposes a typed limitation when checkout facts or
the reference owner are unavailable.
Existing `scm.worktree.remove` and `session.delete` keep their own policy and behavior.
Storage Actions declare the shared approval-narrowing seam: a signed subset can remove operands,
refresh `expect`, and reduce `emptyAfter`, but cannot rewrite immutable operands.

Happier Trash records a protected same-volume manifest before the owner retires an
item. The Trash category, summary, and per-volume Trash total sum retained entries;
an empty Trash reports zero bytes, excluding the root directory's own allocation.
Category adapters preserve managed-session/model-pack/SCM ownership rather
than bypassing it with generic filesystem mutation. Restore uses the existing native
helper's atomic no-overwrite operation; an occupied destination is refused. Move,
empty and Undo receipts consume the shared Activity log, not a storage-local journal.
Manifest receipt flags suppress ordinary retries. A crash between Activity append
and manifest/cleanup settlement may replay a deterministic receipt ID; the Activity
reader folds that ID once, so receipt writes do not reread the retained journal.
Generic temporary-directory retirement moves the validated sibling owner marker
beside the payload inside that entry. Put back moves the same marker to the restored
path without replacing an existing file, preserving the creator's process witness
and cleanup classification through Undo; it never creates a new witness.
An entry whose protected manifest is missing, malformed or identity-inconsistent is
retained and reported in the local file log; it cannot block healthy entries from
listing or reconciliation. Unknown payloads are never restored or deleted on that
evidence, and root-level protection checks still fail closed.
Recipient projections and effects require current proven Session-folder ownership;
accepted effects detach from request cancellation but continue revalidating authority.
The data-layer Pile hook exposes optimistic pending deltas without introducing a
second cleanup owner. The separate visual lane owns Storage rendering; these
development-source contracts do not establish released or loaded-UI availability.

Managed configured ACP installs are indivisible Account/definition/version/source-kind cache items.
Pin changes install side by side through the existing archive/npm owners. A complete ready
daemon-Account catalog identifies removed definitions, displayed as
`<name> · removed agent` from retained install metadata. Exact items use the same
live-session-protected version remover as install jobs and successful catalog sweeps;
the automatic sweep considers only the custodian Account's namespace and removes
only versions no longer referenced by its complete catalog. Storage binds an exact
namespace/version/source kind so removing one item cannot remove another Account's
install, another pin, or a retained item from a different distribution kind;
ancestor and descendant paths cannot bypass it. Cache containers expand to expose
managed children without withholding unrelated cache cleanup. These installs do
not acquire generic Trash restoration.

#### Storage policy and protected folders

[`MachineStoragePolicyV1`](../packages/protocol/src/storage/storageV1.ts) is the
`storage` section of the one resources policy, not a second settings file. It holds
whole-disk opt-in (off), protected folders, log age (30 days), Trash age (7 days), a
weekday/local-time scan schedule (off, only on power), and the unused-item suggestion
age (30 days). Day values are positive whole numbers, not preset enums; `null` means
Forever for logs, Never for Trash, or no schedule. The admitted custodian edits them
through `machines.resources.policy.set` and the existing metadata-field CAS owner.

In 0.3 development, Machines › Storage › Agent sessions uses the External
Sessions contribution to list native logs and hydrate the displayed page. Local
History Actions require Machine Manage. Codex archives are also available through
External Sessions. Native history is protected from Storage pile collection,
Trash and Delete now while the machine cannot establish custody of standalone
sessions. Existing Agent session Trash entries stay available for explicit
restore or emptying. They have no automatic expiry. If an older empty operation
was interrupted, remaining history stays in the payload for machine-local recovery.

When a retained Session recorded a materialization identity and the Machine
still has its native home, link and transcript reads use that home. The daemon
resolves it from owner metadata and the Agent's native-home declaration. A
managed reader started for that home is released when the read settles.

Previously saved per-Agent automatic cleanup periods have no effect. The daemon
refuses cleanup writes, and the page hides their controls. Claude retention can be
lengthened at once. A shorter period first has `local_history.status` count the
logs Claude would remove at its next start, Kept ones included, and then needs the
person's approval through the `local_history.setRetention` review. Happier deletes
nothing itself. Each numeric write re-reads Claude's settings under the settings
write lock and applies only while the period still equals the one the person saw
(`expectedCurrentDays`). Claude Keep moves the selected log's timestamp
forward. Happier persists a private reminder and publishes its next due date.
The Local History owner recomputes kept deadlines from current native retention
on review and connection. While kept records exist, it uses the host's file
watcher on the Agent-declared retention paths, including settings changed by
Account policy fan-out. Only the aggregate review date reaches Machine metadata.
The Claude settings document offers no shared conditional write, so an edit Claude
makes between that re-read and the rename can still be overwritten. Claude can also
sweep application data beyond the histories visible to Happier.
OpenCode history remains browsable. Happier declines native deletion because
OpenCode activity is instance-local and native deletion can cascade through the
shared database.

The service's readiness-aware reader is the sole Storage policy source. Unavailable
or locked policy never becomes default retention or an empty protected-folder list.
Policy-dependent reads and effects return `policy_unavailable`; per-item failures
preserve that code when an earlier item already committed. The UI data store retains
the last good summary with status `policy_unavailable`. Explicit Empty Trash and
Restore with no matching entries need no policy and remain allowed, subject to the
same Account and entry authority checks. A nonempty Restore requires classification
against current protection before it changes the filesystem.

`machines.storage.protected.add` and `.remove` use
[`storageProtectedFolders`](../apps/cli/src/storage/protection/storageProtectedFolders.ts)
to normalize physical paths and submit a minimal protected-folder patch with the
observed revision. Contention returns the current policy; there is no alternate
list writer. Additions mean Keep, not Forbidden. Removal checks the classifier's
actual built-in rules and refuses to remove those protections. Suggestions and
low-disk preparation consume the same classification and never collect Keep or
Forbidden items; declined fingerprints affect non-person proposals, not the
person's visible list.

#### Retention and scheduled work

[`storageMaintenance`](../apps/cli/src/storage/maintenance/storageMaintenance.ts)
owns one due-time timeout for logs/traces/reports, Trash entries, recording expiry
and scheduled scans. It runs at service initialization, re-arms after passes and
policy/volume/recording/idle/power edges, and steps delays at the platform timer
boundary rather than capping a retention setting. Changed Trash age is applied to
already-retained entries. Git-touching owner work and scheduled scans wait for
canonical live-work/SCM idleness; scheduled scans also wait for power. Ordinary
file expiry does not require the machine to be idle. Failed or blocked due work
waits for a change edge, not a retry interval. Under the approved development
folding contract, scheduled scans include present volumes that have never been
scanned or requested by a client; prior client geometry is not an eligibility rule.
While policy is unavailable the owner clears its timer and skips reconciliation,
retention rewrites, Trash emptying, log pruning, recording expiry and scheduled scans.
The policy subscription wakes it when ready, and every effect rechecks availability
after intervening awaits. Opening the Trash store itself performs no reconciliation.

[`logRetention`](../apps/cli/src/utils/logs/logRetention.ts) and the shared
[`pruneLogs`](../apps/cli/src/utils/logs/pruneLogs.ts) replace the separate
managed-service pruner. The daemon applies age to the known log roots, preserving
current/live logs and the crashed-session exemption. Session-process startup keeps
only explicit `HAPPIER_*_LOG_KEEP_COUNT` caps; plugin-declared managed-service count
caps still use the shared pruner. Recording `expiresAtMs` remains owned by the
recording service. Its former 60-second scheduler is removed; the existing
`browser.recording.cleanupExpired` Action remains a manual trigger of that owner.
A pass that removes anything writes one `housekeeping` Activity record; a no-op
pass or scheduled scan writes none, and housekeeping does not light the Guard dot.

#### Whole-disk index and reads

Whole-disk scanning is custodian-only and requires `storage.wholeDiskEnabled`.
The protocol owns `STORAGE_CHART_MAX_DRAWABLE_NODES`, derived from the approved
largest-desktop Map/Rings geometry: the maximum of the Map's 203 nodes and Rings'
180 arcs. The runner supplies this shared budget for every interactive, direct-folder
relist and scheduled native scan; the index uses it for folding thresholds and default
paging. Clients do not send `drawableNodes`; there is no separate headless cap,
unpruned mode or first-client prerequisite. The approved chart-culling contract
consumes the same export; visual chart integration is a separate development lane,
not established by the scan runner's wiring or a released-runtime certification.
[`scanRunner`](../apps/cli/src/storage/scan/scanRunner.ts) owns the native invocation;
[`scanIndex`](../apps/cli/src/storage/scan/scanIndex.ts) persists completed directory
records through the existing protected SQLite owner. A volume has at most one
current `storage/scans/<sha256(volumeId)>.sqlite` database and one
`.previous.sqlite` database under the daemon's persistent `activeServerDir`,
independent of its install or source-runtime directory. Initialization reopens
retained indexes and marks a running scan without a live invocation as interrupted,
so finished folders remain readable and the same scan can resume. An unavailable
or locked resources policy blocks scanning but preserves the indexes. Once policy
is ready, disabling whole-disk scanning deletes every index; while enabled, a
reported volume census removes indexes only for volumes established as absent.
During an incomplete replacement, the latest complete
baseline stays inside the current database; it does not advance the previous
complete scan. Prior-size hints are streamed into a transient NDJSON projection
for the helper and disposed after the invocation, not retained as a third index or
loaded as a daemon-side tree.
Completed child scans retain their parent's complete comparison snapshot while
the replacement baseline and completed target both belong below that parent.
Returning to the parent
uses that snapshot for both `previousScanAt` and node deltas; repeated child
scans do not silently advance the parent's baseline. This reuses the current
database's baseline tables and the existing previous database. A retained
snapshot of another target does not supply that target's comparison date;
existing row-level comparisons still admit independently readable subtrees.
While a scan runs, its progress is at least the committed target-root size and item
count already visible in the index; a late native heartbeat cannot reset that
visible work to zero. Interrupted and completed scans report the retained target.

Replacement admission still copies the retained baseline, so its total work is
proportional to that baseline. It yields by a row count derived from the actual
SQLite page size and leaf-cell layout, without JSON-encoding rows to schedule
them. The writer transaction retains atomic rollback while existing readers
continue to see the committed tree.

The current development index stores each entry once. Folder/chart and Large/Old
file queries project that same relation; folding does not create a second full
file payload. Integer references share exact paths between entries, parents and
physical observations, and stored JSON omits fields already held in columns.
Native leaf kinds remain stored so symlink/other chart leaves do not become
ordinary Large/Old file-query facts merely because their wire kind is `file`.
Large files has no size floor, including zero-byte files, so a folded file still
has queryable metadata. Index statistics distinguish the physical `entryRows`
from the overlapping logical `nodeRows`/`fileRows` and the smaller `chartRows`.
Completed, interrupted and failed replacements reclaim unused current path
references and retired SQLite pages without removing the retained baseline;
an existing development index is normalized in place without dropping its facts
or previous complete baseline.

The native helper also spills its work frontier, directory headers, prior hints and
physical-allocation winners to invocation-local files. It streams individual
entries and allocation facts, then completed directory aggregates, rather than
retaining completed child lists or encoding a whole wide directory at once.
Verified developer artifacts are atomic folder summaries. The existing recognizer
table supplies their names, manifest requirements and SCM-proven ignored paths;
the native walker checks those descriptors during enumeration and prioritizes them
on a first scan. Hidden scalar directory edges preserve real ancestry for subtree
replacement, while ordinary file facts remain queryable in Large and Old files.
Completed descendant chart and coverage summaries are suppressed within the atomic boundary.
Raw file metadata remains in SQLite before chart folding; zero-byte rows keep the
same folding rule. Full physical keys and exact path bytes determine allocation
ownership; a hash only locates an on-disk slot.
The adapter creates this scratch through the marked Happier temporary owner and
removes it only after the child's actual close, including cancellation and parser
or consumer failure. The helper reports its own scratch as an explicit unscanned
boundary instead of recursively scanning its growing implementation files.
Actual stdout chunks share an immediate SQLite transaction without collecting a
record array or adding a batching timer. Queued-path Skip checks use indexed SQL
membership rather than loading the complete frontier into daemon memory. Failed
prior-projection acquisition or close also removes its marked temporary directory.

A folder scan replaces only its subtree in the containing volume index and records
per-folder coverage with `scannedAt` and `complete`. Unscanned neighboring trees do
not become measured zero. Initialization marks orphaned running scans interrupted,
and reconciles databases against the current canonical volume list. An unavailable
volume report preserves indexes; only a known absent volume is removed. Opt-out or
known volume disappearance cancels affected native work, waits for settlement and closes
the database before removing its owned index files. A returning volume needs a new
scan; no separate index-retention setting or target-per-folder database exists.

`scan.get` serves paged SQL views rather than sending the tree: Folders at the
requested chart depth, Large files without an implicit size floor, Old files by
modified time, Find, and comparison insights. Old-file filters accept custom days;
mtime at 0 or 1 second is unknown age, not old. File and age facts are accumulated
before visual folding. Find ranks name prefixes before substring matches and
reports the indexed fold threshold instead of pretending it searches every folded
entry. Ordinary pages compare only their returned rows; sorting by change compares
the requested candidate scope, while Insights requests the full comparison including
disappeared rows. These queries expose coverage-qualified deltas and keep growth and reclamation
separate. The stored unreadable boundaries and coverage remain part of that read,
not evidence that missing files occupy zero bytes.
At a known whole-volume root, canonical reserved bytes are a separate synthetic
node. APFS container-wide capacity never produces a per-volume hidden-space
remainder. Synthetic space and folded aggregates are excluded from trusted
filesystem-node lookup; they are not cleanup operands.

In current 0.3 development, the same native scanner reports an observed
`apfsLocalSnapshotCount` from a read-only `tmutil listlocalsnapshots` query for
the APFS mount. Zero means the query observed no local snapshots; omission means
the count was not observed. This fact supplies no byte estimate or deletion
operation. Folder shortcuts use daemon-reported Downloads and cache paths from
the existing protection/environment facts, plus admitted Project roots on the
selected Home and Machine. They start the ordinary scan Action. Shortcut paths
are omitted from recipient summaries.

Resume uses the persisted pending frontier for the same root, not a fresh scan of
every completed folder. Retained allocation observations are supplied to the new
helper invocation so already-observed hard links and clones remain one union.
Skip records the selected active/frontier path and retains that skip history for
same-scan resumes; a fresh start clears it. A blocked worker retires with an
interrupted frontier before the runner starts the same helper again. Completed
subtrees remain readable. Packages stay atomic when recovering an interrupted
package walk. Cancellation waits for the native child's actual close/settlement.
The frontier itself streams into temporary SQLite replacement state and is swapped
only with the terminal summary; an interrupted stream preserves the existing
pending work. Resume streams frontier rows through the same transient prior
projection, rather than materializing them as a daemon-side array.
Drilling a folded or unmaterialized folder can request a one-folder relist through this same runner
and fresh effect admission. Once that level is materialized, ordinary reads remain passive,
including after sibling navigation; explicit scan requests still refresh it.
Drilling an atomic summary uses the existing recursive scan to materialize its subtree,
preserving nested file facts and later explicit subtree replacements.
There is no second scanner or journal-based incremental
rescan guarantee.

The native `disk-scan` stream also owns permission observations. On macOS it emits
`unknown` with `waitingForConsent` before no-content access probes of Desktop,
Documents and Downloads. A readable TCC database and at least two local data-vault
directories prove `granted`; a permission denial is `not_granted`; absent evidence
stays `unknown`, never an inferred grant. The observation names the actual helper
binary needing access on the scanned Mac, not a binary on the viewing device.
Other platforms report `not_applicable`. A blocked permission probe has no
invented timeout; cancellation retires the helper. Signed-build TCC prompts and
Settings behavior remain a release check, not a claim of these source contracts.

The helper does not follow symlinks or open cloud placeholders; foreign mounts are
leaves. Each native scan resolves sibling APFS devices once from the canonical
mount-volume reader, using the same real-device identities as enumeration; startup
System/Data firmlinks remain traversable while foreign containers remain leaves.
Progress names the longest-inactive in-flight directory only after ten seconds
without a metadata batch. A fresh batch clears that stalled observation; the index
replaces these transient progress facts rather than retaining an earlier stall.
Whole-volume progress uses that volume's measured `usedBytes`, including an
observed zero. Folder scans omit `progress.usedBytes` because their total is
unknown; the index reader normalizes retained folder denominators to absence.
Progress without a denominator remains indeterminate, and a measured zero is
never replaced with a fictitious denominator for percentage arithmetic.
Allocated and logical bytes remain distinct; hard-link/clone allocation facts
support union accounting rather than summing overlapping rows. A POSIX name that
is not UTF-8 retains base64 `nameBytes` beside its display name. Native path operands
use a canonical `bytes:<standard-base64>` encoding for such absolute paths, not a
lossy display string; relative paths, NUL and noncanonical encodings are rejected.
Windows does not admit byte-path operands. This representation is an identity
carrier, not permission to bypass current Pile admission or physical classification.

### Local-service Machine summary (0.3 development)

Adopted native-service intent lives in Machine metadata's `serviceWatchesV1`
field. Its closed declarations contain a watch id, name, plugin-qualified native
identity and deliberate lifecycle purpose, not observed health, generations,
logs or Environment ownership. Writes use the existing metadata-field CAS owner;
the UI reads the retained field through `useMachineField`. The managed-services
owner places adopted observations in its existing semantic entries. Unwatch and
daemon observation disposal detach without stopping the native resource; an
unsettled admitted control retains custody until it settles.

In unreleased 0.3, Watch accepts one reviewed `selection` of candidate ids and
their expected revisions. Singular inputs retain their existing result shape;
a selection returns an ordered per-candidate mutation result. The Watch owner
discovers each selected adapter once and saves accepted watches with one
metadata-field mutation. Stale or refused rows keep their own outcomes. Initial
supervision consumes those admitted native observations once; later inspections
use the native lifecycle normally. Systemd reads property sets in one query per
manager rather than one query per watch. Matching App, daemon and Protocol builds
carry the new closed selection contract; persisted watch declarations do not change.

In development source, native Compose observations share an event connection
per resolved Docker endpoint and reconcile changed container ids in batches.
Disconnect makes observations unknown; recovery uses the existing health
cadence only while disconnected. Native accounting is a finite, demand-only
sample of admitted full container ids, distinct from host process attribution.
Concurrent readers share only the pending sample, not a metrics cache; list and
snapshot reads do not sample. Missing native metrics remain null. This source
contract does not establish built-in Machine adapter availability, P41 readiness
window integration, Processes-tab attribution or loaded-runtime certification.

Plugin managed-service lifetime remains at
`plugins/runtime/invocation/services/managedServicesOwner.ts` and the incumbent
`managedProcessSupervisor.ts`. An owned endpoint-free process is Running without
an invented port or HTTP-health claim. Native mode retains its exact resource
after starter exit and consumes the admitted `projectNativeAdapters` lifecycle's
phase/readiness/endpoint observation. Definitive stop is authoritative;
accepted-only stop needs a stopped observation, while unsupported or uncertain
stop retains custody. Runner transport is not a second native-lifetime owner.
These contracts do not establish that the Project declaration starter, accepted
root discovery, requester attribution or shared sessionless previews are complete.

Retained Session-runner managed-service cleanup also retries on the daemon's
existing serialized heartbeat. The durability owner requires fresh native
ownership proving the exact server generation belongs to an ended owner; live
Session replacements, unknown ownership and independently live descendants
prevent retirement. It rechecks that authority before signalling and retains
the projection until process/containment absence is verified. This does not stop
idle Sessions or enable Guard's separate Left-behind policy.

The daemon pushes `daemonState.localServices` through the existing Machine-state
transport. `LocalServiceMachineSummaryV1` is a small strict presentation union:
`ready` carries a nonnegative `runningCount`; `unknown`, `error`, and `disabled`
carry no count. Missing or malformed projections remain unknown to readers.
This is a retained presentation observation, not an independently refreshed live count.

The local-service inventory runtime owns the projection and its stable reference.
It counts recognized development-server listeners through the same Protocol-owned
candidate rule as the Services launcher, combining loopback/wildcard bindings with
the shared listener grouping rule. Unclassified and low-signal sockets are not Services.
Preview registration alone does not establish a listener. The Machine publisher
subscribes passively to that runtime; publishing a Machine row does not demand
inventory polling. Parked inventory readers demand the existing scan loop, and
ordinary inventory/Guard reads refresh through its single-flight owner. Identical
summaries produce no change notification;
reconnect and Machine-client replacement republish the current projection. Deferred
transport/CAS handlers read the current runtime summary when they execute.

### Agent installation commands (0.3 development)

Installed plugin generations remain at the plugin store's admitted code root.
The install owner makes code directories readable/traversable and code files
readable by member UIDs, preserving executable files; members cannot write them.
State, credentials, settings, logs and caches remain custodian-private siblings.
The existing isolation provisioning owner grants named member UIDs execute-only
ACLs on the code root's ancestors, including private Happier-home containers.
These grants permit known-path traversal without directory listing or reading
other entries. Later store initialization, CLI configuration reload and settings
publication preserve that execute ACL mask. Protected-file operations also retain
it on the file's immediate parent, so the daemon can reopen its private device
key after restart. Files remain owner-only; directory-listing admission and
private child directories retain their strict protection.
The admitted SCM loader uses the original code root and entry; it does not copy
or project code into member homes. Store initialization retains the daemon's
existing optional-plugin failure handling.

Managed Agent binaries, runtime dependencies, archive/wheel installs and the
configured ACP install inventory share
`packages/cli-common/src/agents/managedToolsRoot.ts#resolveManagedToolsRoot`.
It appends `tools` to the first-party install-home owner's result. Dedicated
installations therefore use `HAPPIER_FIRST_PARTY_INSTALL_HOME` for both CLI and
tools payloads while `HAPPIER_HOME_DIR` continues to locate private daemon state.
Without the install-home override, personal installations retain their existing
`<Happier home>/tools` layout. Installation, validation, detection and launch
consume this resolver; consumers do not construct a private-home fallback.

This layout agreement is a development-source contract, not proof of native
payload permissions or update continuity. The daemon must be able to replace its
managed payload while the Agent can read/execute it without writing tools, CLI
versions, activation links or shims. The existing person-triggered Updates task
`cli.update.v1` remains the updater; there is no automatic-update path implied
by this layout. The composed managed-update check must observe the replacement
daemon and a new isolated Agent while the same deployed app continues serving.

The dedicated `happier agents install <agentId>`, `happier agents update <agentId>`,
and `happier agents setup` commands submit software mutations to the local daemon's
single install-job owner. `src/cli/commands/agents/installJobClient.ts` consumes
cursor reads through the authenticated daemon control client; human output streams
steps, download bytes, and logs to stderr, while `--json` returns one result envelope.
These remain dedicated command adapters over the job owner. See
[Agent install and update jobs](./agents-catalog.md#agent-cli-install-and-update-jobs-03-development)
for ownership, outcomes, dependency steps, and reconnect/restart behavior.

`--dry-run` uses the canonical local install planner without submitting a job or
starting the daemon. Real installs require an already-running daemon; an absent
daemon returns `daemon_unavailable` with `happier daemon start` guidance. The
commands do not automatically start or restart it. Vendor recipes require
`--yes`, `--allow-vendor-recipe`, or an interactive confirmation whose default is
No. `--force` requests reinstall with install intent rather than substituting
update intent. SIGINT/SIGTERM request cancellation, then read the owner's terminal
outcome; a completed success that wins the race remains success.

### Review verdict ownership (0.3 development)

The canonical review start input distinguishes default `scope: 'changes'` from
`scope: 'repository'`. Repository scope resolves the repository root without a
changed-path selection, and the generic review prompt includes unchanged files.
It cannot be combined with a captured comparison or selected pull-request scope.
The development built-in `builtin:repository-review` binds this scope to one
`review.start` Action with the saved reviewer roster, instructions and optional
steps. A Hunt uses ordinary workflow placement, schedules and run controls;
the engine owns scan progress, usage and partial-result evidence. Matching
development Protocol and CLI readers reload together; older readers cannot
establish this scope. No Hunt entity, scheduler or host-side per-file fan-out
is added.

For change reviews in 0.3 development, `changeType: 'committed'` selects
commits since the merge base of the selected base and head, rather than staged
changes. Optional `headRef` names the branch or commit under review and defaults
to `HEAD`; reviewing another branch never switches the checkout. The base is
explicit `baseBranch`/`baseCommit`, otherwise the repository's branch upstream
or remote default branch. If neither exists, the caller must select a base.
The canonical Review selector captures that branch comparison, and subsequent
rounds recapture the retained base/head selectors. Generic reviewers consume
its pinned evidence; native reviewers retain their explicit supported-scope
checks. `uncommitted` still selects pending working-tree changes and `all`
selects both index and pending changes. An explicit captured comparison keeps
its own source selector. Matching development Protocol and CLI readers must
reload together because older readers can ignore `headRef`; this adds no
migration, compatibility adapter or new SCM comparison kind.

`review.start` uses the Protocol-owned ordered `reviewers` union. The CLI's engine
shorthand emits engine selections, while `--input-json` accepts the complete mixed
roster. Per-selection launch settings stay with that entry, including two entries
for the same engine. Session and model entries retain the executable-participant
owner's exact identity and launch contracts. Person requests create no Run.
Historical retained inputs carrying `engineIds` are translated by
`decodeLegacyReviewStartInput` before canonical validation; current callers emit
`reviewers`. Accepted historical Workflow definitions retain their authored graph.
Mixed and staged requests compose ordinary Workflow blocks for one authored pass.
Coverage settlement uses the admitted reviewer receipts, and the final
`review.get` reads the canonical finding counts and requested-person verdicts.
Failed, partial or missing reviewer output cannot become complete-empty coverage.
An explicit `then: fix` sends one fix request without starting another review;
New round is a separate admission.
New round and follow-up child Runs retain the original requester and authored Role id. Detached UI and CLI callers use the existing signed Account Action transport so the Machine resolves current Role content from the admitted requester, including on the person's own Machine. Role content comes from the admitted Action's start context; an unavailable authored Role returns `target_unavailable` before implicit Role resolution (0.3 development).

The start composer's “Report to this session” choice uses the existing optional boolean `notifyParentOnCompletion`. Review/Plan/Delegate Action starts and the rowless first-Send start preserve explicit `true` and `false`; malformed values are refused rather than silently dropped. When omitted, `resolveExecutionRunNotifyParentDefaultV1` defaults bounded work to On and long-lived conversations to the existing Account preference (Off unless enabled). The runtime uses that one resolved value for state and the daemon marker. `review.start` requests `retentionPolicy: 'resumable'`, but continuation still depends on the Agent's retained resume support.

`review.follow_up` admits a successful review only when the runtime lifecycle owner proves that its exact retained provider session can resume. It never substitutes a fresh reviewer. Running or retiring reviews return `execution_run_busy`; cancelled, failed or timed-out reviews return `review_follow_up_ended`; ephemeral reviews return `review_follow_up_not_resumable`; missing or mismatched resume handles return `review_follow_up_resume_unavailable`. The card's retention pre-check is advisory; runtime admission remains authoritative. `review.new_round` never returns these refusals: a reviewer that cannot continue, or whose session does not come back when the round starts, reads the code fresh (`resolveReviewRunContinuityV1` decides it for the App's row and the Run host). `execution.run.cancel_turn` uses the existing `execution.run.cancelTurn.v1` RPC and cancellation owner, addressing an exact Run occurrence and turn without stopping the Run.

The execution-run host bridge materializes successful review findings through the existing signed ReviewComment transport before publishing terminal evidence. A detached native reviewer records an `executionRun` author with its Agent and actual Run id; it does not fabricate a Session or Workflow identity. Home binds that author's Run and Agent to the existing signed materialization intent and the signing Machine's workspace, using ordinary Review access. Session and Workflow reviewers retain their existing actor shapes. This additive actor arm is unreleased 0.3 source and requires matching Protocol readers. ReviewComment, not a transient review overlay or a Judge response, owns persisted dispositions. Findings retain the returned comment reference so triage can read and CAS-update the same comment after the execution run leaves memory. A finding decision (Implement fix · Ignore · Decide later) is one `reviews.comments.transition` built by `buildReviewTriageTransitionRequestV1`, whether the review card writes it (user principal) or `review.triage` does (agent principal); `review.triage` no longer rewrites or republishes the run's `review_findings` result, so the result carries no decision copy (0.3 development). Review scopes may use a Project or a machine/path workspace; semantic identity is separate from the reviewed worktree fingerprint and line range.

In 0.3 development, an attached Review Run admitted through a signed Account
action by its Session owner uses the Session runner's Account for findings and
round settlement, including cancellation when the Session exits. On a shared
Machine, Home verifies the finding signature against the installation in that
Account's committed Session placement before applying ordinary Review access.

In 0.3 development, a detached Workflow verifier can read durable findings and
write verdicts through the installed Account's Review ports when Home admitted
that Account as the Workflow requester. Its child Action carries that admission.
A guest Workflow needs its own requester-scoped Review access on a shared Machine.

In unreleased 0.3, `readReviewFindingDecisionV1` projects a dismissed comment as Ignore even when a transition retained an older acceptance. UI decisions and Apply selection consume this projection without rewriting the saved status or hiding the finding. Choosing Implement again uses the existing transition to reopen the comment; a pending choice keeps its optimistic presentation. Resolved comments retain their existing status mapping. This correction changes no wire or persisted format; matching development Protocol and UI readers consume the shared projection.

Review human Actions use `createReviewHumanActionExecutorV1` in both CLI and UI. Home HTTP responses retain stored verdict envelopes; the transport opens every historical verdict through the admitted Review Artifact codec before the strict Action output schema accepts opened prose. CLI prose submission uses that same resource codec and identity binding. Prose-free submissions need no Artifact material unless the response contains retained prose. This unreleased 0.3 adapter correction changes no server or persisted schema, permission, or plain/E2EE mode rule.

In unreleased 0.3, `review.start` captures the admitted requesting actor in the
sealed Review header's optional `requestedBy`, using the Action attribution
owner independently of effect approval. Both native and composed starts write
through the same Review record port. Later rounds and settlement retain the
initial requester; historical records without this fact remain unknown. Machine
custody and mutable Artifact provenance are not requester evidence. The linked
Review and its Inbox notice resolve that recorded person's name through the
existing authorized principal resolver. Triage reads the requester with the title
in its existing Review header batch and carries it as optional
`reviewAttention.requestedBy` in the recipient's private Account notice.
The linked Review and the Inbox show the requester as unknown when the header
lacks it. Load matching 0.3 Protocol, SDK, CLI and UI sources for the closed
Review and notice contracts. The existing Home database schema, encryption
envelope and access grant apply.

At review launch, the bridge reads the worktree fingerprint through the SCM owner and stores it in the run's intent input. Terminal outputs retain that launch value on success, failure, cancellation, timeout and invalid findings; they never replace it with model-supplied values or a later SCM read. An unavailable fingerprint is recorded as null and does not suppress review.

`review.start` stamps one `display.groupId` on every engine Run in its panel. Materialized comments retain panel membership in `metadata.reviewGroupIds`; a later panel that deduplicates to an existing semantic finding adds its membership through the same signed CAS transition, without changing the finding's verdict. Group membership grants no access. Dispute detection compares the actor of the latest state-changing dismissal with the reopening actor: the same principal, or another user on the user side, can change their mind without creating a dispute. Same-state triage annotations do not replace dismissal provenance.

The run pane shows a panel as one result. It lists the Runs that share the opened Run's `display.groupId` (through `execution.run.list`/`get`), merges their findings on `ReviewComment.findingIdentity`, and derives the headline ("2 reviewers · N findings · N high") from the merged rows. A merged row shows the most severe source's finding. Read-only viewers see the same merge. A finding several reviewers reported is one row: its decision is written once per distinct canonical comment, including a shared comment first created in an earlier round; a question goes to each reviewer as `review.follow_up` in that reviewer's own thread. Members that did not finish are listed, and members that never started are named when the start returns. Follow-up questions use the one composer (`AgentInput` behind `ReviewFollowUpComposer`), mounted either in the dock or the open finding thread, with the question draft retained under the opened Run. Comment reads, writes, reviewer RPCs and write announcements retain the exact Home and Account. A Home/Account switch withdraws the previous projection, and an older in-flight reload cannot overwrite a confirmed newer revision. `reviewRunComments.ts` announces confirmed writes to the SCM review panel and review results holding that comment (0.3 development).

Apply and delegated file comments use the Protocol-owned verification input builder. Its data is untrusted review evidence: dismissal uses `reviews.comments.transition` with a reason, and uphold uses `reviews.comments.setDisposition` with `blocking`. Writes carry scope, current revision, mutation identity and (for transitions) current state; a conflict requires a fresh read and reconsideration. No `review_publish_request.v1` marker authorizes a write. Agent/MCP callers require host-bound session identity; workflow moderation uses the server-owned origin session and cannot invent origin authority.

Agent reads and verdict writes may target their own Session or a currently readable led Session, as proved by the Session relation owner. Verdict writes also require existing `submitAgentInput` access; relation membership adds no grant. Default listing stays on the principal Session, with an explicit `sessionId` selecting an admitted led scope. Workflow verdict authority remains limited to its server-owned origin Session. Unbound manual comments remain private Account records. In current 0.3 source, comments attached to a retained Review instead consume that Artifact's admitted capability and resource envelope; sharing a Review does not grant access to its source Session.

This is the current development contract, not a released availability claim. The canonical comment transport selects the explicit plain or encrypted envelope through the Account-mode owner. In E2EE mode, the existing codec seals finding bodies, snapshots, edit history and typed finding evidence; Review-bound content uses the Artifact resource key, while private unbound content keeps its Account binding. Plain paths require no client Account encryption material. The retained typed finding omits its mutable comment reference and is removed with body redaction. Package and loaded-runtime validation of the integrated review path is still pending.

### Execution result ownership (0.3 development)

SCM explanations have one saved result under the starting Account on the Machine,
separate from the disposable
analysis cache and personal Account-KV reviewed marks. Capture/generate Actions
resolve authenticated source evidence before admitting a retained analysis Run;
read/edit/refine/Undo and accepted commit progress use that result's revision
owner. Review narration publishes through the same store after findings, without
replacing ReviewComment's disposition authority. The Git plugin owns ordinary,
stacked and accepted-plan publication; CLI checkpoints share only temporary-index
mechanics. [SCM comparisons and walkthroughs](scm-diff-summary.md) owns the detailed
source, coverage, persistence, Git-version and truthful recovery contracts and
names the unfinished UI/live integration.

On a Machine with separate users, the native-operation owner selects the folder
member's OS identity for repository evidence, commit-plan effects and the analysis
Agent. Manage permits another member's folder without transferring that member's
Account data. The requester retains Run attribution and result visibility;
comparison shelves and Git retention namespaces use the same Account scope.
The existing Action and Session admission ceilings still apply.

On such a Machine, a plugin's accepted-worktree dotenv and existing-file reads run
as the requester's own OS user, so another person's folder gives nothing. The
placement owner answers once per invocation, and
`context.services.databaseEngines.mayUseComputerFiles` carries that answer to the
database workbench. There a requester who isn't the Machine owner can't open SQLite
or DuckDB files, a local database socket, or a PostgreSQL address that relies on
certificate files or a password saved on the Machine
(`database_shared_computer_refused`). Network addresses with their own login still
open. The Machine owner is unaffected, as is everyone when separate users are off.

`workflow.run.wait` parks in the shared Account Run Action owner. The CLI uses
the existing user-scoped Account socket; the UI uses its captured Home Account
change feed. A change or reconnect wakes an exact durable snapshot read from
the server's Workflow Run owner. The server does not hold a database polling
loop. The optional caller deadline remains observational: it returns `timeout`
without cancelling or mutating the Run, and paused, attention and terminal facts
take precedence when the deadline's final read observes them.

In 0.3 development source, `conditions` selects a nonempty unique set from
`terminal`, `attention` and `paused`; omission retains first-of-any observation.
The server applies the existing Run/invocation attention predicate. A match
returns `matchedCondition`; a terminal Run with no selected match returns
`not_matched_terminal`, retaining the terminal summary and available result.
An attention-only wait therefore skips an ordinary pause and ends with a typed
non-match if the Run settles without attention.

The same admitted Action accepts the host-only `onWaitSnapshot` callback for
passive observation. It delivers `{run: WorkflowRunSummaryV1}` from the exact
summary/attention projection, awaits each callback to preserve output order,
suppresses unchanged snapshots, and catches up current state after reconnect.
Passive observation continues through matches and terminal state until its
deadline or cancellation. Cancellation releases its observer without changing
the Run. This is a current-state feed: coalesced invalidations do not promise
replay of every intermediate state. This seam is available to INT's generic
`watch`; the callback is never serialized as Action input or carried by a new
transport.

Blocking Artifact approvals use the shared `blockingApprovalCoordinator`.
Each host supplies durable Artifact reads and its existing Account change feed,
including reconnect catch-up. Local approval notifications remain supported by
that same coordinator; there is no periodic reread loop. Built-in approved
requests still wait for execution settlement, while target and Execution Run
host Action approvals retain their existing decision semantics. Abort, captured
Home retirement and settlement release the demand-scoped subscription. These
are 0.3 development contracts; loaded-runtime validation remains pending.

`packages/protocol/src/execution/runs/resultContract.ts` owns result normalization,
prompt instructions and raw-text/typed-value validation. Task and Agent profiles,
long-lived prompt sends and the Workflow coordinator consume that owner. The
coordinator keeps its `invalid_result_contract` failure classification; the codec
returns a typed failure reason and, for schema mismatches, RFC 6901 path issues
from the existing plugin JSON Schema compiler.

Raw text is preserved exactly for a text contract. JSON and decision text is
parsed once, accepting a single whole-answer JSON code fence as well as raw JSON.
Surrounding prose, multiple blocks and schema-invalid contents remain typed
failures. An already-decoded value is validated directly, so a JSON string
value is not parsed a second time. The V1 contract schema remains separate from
the runtime compiler. Session custody and recovery observation belong to the
CLI; moving the codec changes no persisted or wire result shape.

Workflow Session observation treats the Session owner's successful
`terminal_no_result` / `missing_final_assistant_text` as exact empty text; failed,
cancelled or unavailable inputs keep their separate outcomes. Required JSON and
decision contracts still reject missing output. Custody recovery opens the
accepted definition and bound invocation ancestry, resolves the authored leaf
through `workflowScopeBinding.ts`, and runs the same codec before committing a
result. A row's optional display contract is not authority. Usage and exact input
correspondence are retained; an unavailable frozen contract stays unresolved,
and capturing a result never reopens a terminal parent. Integrated package and
loaded-runtime validation of this development path remains pending.

In development, a long-lived Execution Run publishes a failed input turn together
with its classified Agent error. Workflow's exact-input observer can therefore
retain an authentication or execution failure's code and message on its first
terminal observation, before the Run finishes its remaining cleanup.
If provisioning refuses a detached initial instruction before native admission,
the start owner retains that instruction's failed identity in both its live
controller and retained state, so the public projection does not hide the refusal.
Existing-Run Actions preserve their admitted causal permission witness and current
caller ceiling through the same private direct transport as start. That private
context cannot fall through to a public Machine transport that cannot carry it.

In 0.3 development, Run error projection and native error sanitization share
one HTTP diagnostic collector. It records Axios failures from native execution
and host publication before discarding their private transport objects. File diagnostics
retain the Run id, method, origin, redacted route, HTTP status and an identifier
domain code when present. The shared URL redactor removes credentials, query
values and token-shaped path segments; headers and request/response bodies are
not copied. This host boundary serves installed and bundled Agents, and does
not retry a rejected request or change the public error shape.

HB-4's development causal-loop work is partial, not a completed guarantee.
The server's `automationTriggerCauseChain.ts` reads retained Run causes, exact
Workflow turn origins and Session-birth origins before lifecycle trigger-budget
reservation. A later user turn is not attributed to the Run that created its
Session. Generic write-origin persistence remains blocked: current database
cause-arm constraints do not admit the proposed host wrapper around Account
evidence, and HB-4 has no migration authority. Legacy raw/null envelopes remain
unchanged. History clearing uses the same walker to retain ancestors referenced
by actual live Run/turn custody. Signed execution origins use the existing
Run-lifecycle cause JSON arm; they do not wrap private Account evidence.
Execution-Run retention/observation and local plugin callback Action provenance
carry host origin, never event-payload claims. Producer completion and integrated
validation remain open. Delayed cross-Machine Stop needs an approved durable
actor-authority contract; external GitHub deliveries need a proven outbound
correspondence. Neither gap is replaced by a cap or payload-based inference.

Workflow Action leaves validate bound input against the accepted snapshot before
admission and use the real executor's prepared one-shot invocation. The private
correspondence retains the Action request id and original input; an Action that
declares Execution Run completion additionally retains its immediate output and
every launched Run id before native observation. Live completion and recovery
consume Protocol's Action completion owner, not get/wait Actions. Lost invoke
responses remain uncertain and replay never invokes the Action again. An approval
receipt retains its exact Artifact correspondence, then joins the existing pushed
recorded-execution observer for core and plugin Actions. Approval alone is not
terminal execution. The recorded result enters the same completion owner, including
retaining native launch ids before observation; no manual Resume is needed while
the coordinator holds the invocation. Typed
terminal output is checked against the frozen schema. The exact-machine
materialization host reads host catalog contracts through its host adapter and
Machine-placed plugin Action schemas through `daemon.plugins.actions.schemas.read`,
bound to the merged catalog's current `occurrenceId`. For Account-placed
plugin Actions the host adapter reads the Run starter's Account contract.
Missing, unavailable, stale or output-schema-less contributions fail
preparation. The one-shot executor and completion owner still decide
invocation and terminal settlement.
Proven pre-invoke validation failures, prepared refusals and finished typed Action
failures are ordinary failed leaves that `collect_outcomes` can collect. For a
declaring Action, a typed terminal failure is collectable only after native
observation proves completion and the launch projection contains no failed
launches. An invocation failure with unproven launch custody remains
`outcome_uncertain` and fail-stop, including on replay. Fresh detached
conversations use the native start owner's resumable,
long-lived settings so subsequent generation can send a new input to that Run.
The coordinator persists an authored absolute observation deadline when the
adapter supplies the actual acceptance timestamp and preserves it on rejoin;
row allocation does not start it. Initial and retained native inputs project the
`input-accepted` event's `emittedAtMs` through the host-private Workflow
observation sink. The detached adapter persists that timestamp before arming its
existing observation timer, including when acceptance follows the start response.
Preparation consumes none of the authored budget. Loaded-runtime validation of
this development deadline path remains pending.

An inline Workflow leaf selects the accepted frozen child definition and sidecars
by source key. Its resolved inputs are retained as `frameInputs` in the existing
sealed body progress before child effects, so reclaim cannot change an admitted
round bound by rereading live context. It appends a Workflow scope segment,
creates a separate lexical and conversation root, and resumes its body cursor
inside the parent Run; it allocates
neither a child Run nor another worker slot. Its resolved workspace becomes the
child frame's project base. Authored workspace provenance distinguishes a leaf's
explicit selection from an inherited frame default, avoiding duplicate worktree
creation. These are development contracts; composed loaded-runtime validation
remains pending.

In unreleased 0.3 development source, every Workflow block may carry an optional
authored `name`, independent of its prompt, Role or Action name. Protocol trims
the name; blank input restores an unnamed block. The shared block-label owner
uses the authored name for editor headings, read-only cards, Flow/Map nodes and
Run rows, with the existing derived label as the fallback. Inline heading edits
use the canonical draft callback and its Undo/Redo history. Fresh step Sessions
receive a creation title from the accepted definition: `{ordinal} · {step name}`,
plus ` · {item}` for per-item work. The ordinal matches the block heading and
map. Unnamed steps omit the creation title; retained Sessions and later human
renames remain under the existing Session naming owner.

An explicit **Run workflow again** is a new Run, not custody recovery. In 0.3
development it uses the existing inline `workflow.run.start` source with
`replay.runId`. The Account Run owner opens that Run's authenticated accepted
snapshot and passes it to the same materializer: roles, child definitions and
references, workspace facts and per-step targets stay frozen. Only declared
inputs and one optional `replay.agentOverride` engine group change. Current
Agent-start policy and target availability still apply. Accepted source lineage,
including a saved definition's revision and `savedBy`, is retained rather than
read from the current Artifact. The reviewed inline definition is not authority
to replace a replay's stored graph.

In 0.3 development, a lost Machine reply to `workflow.run.start` is an unknown
admission outcome, not a refusal. The shared UI start controller reads the exact
caller-allocated Run UUID through `workflow.run.get`; an admitted Run opens
without resending Start. If the exact read returns `run_not_found`, the controller
rejoins Start with the same Run UUID and the immutable reviewed input and target.
Absence does not prove rejection while the original request may still commit;
canonical admission deduplicates both deliveries. If the read or rejoin remains
unconfirmed, active progress ends with an unresolved-outcome message. A later
press retains the same request rather than allocating a replacement Run.
An explicit transport `notSent` witness remains a typed, retryable failure when
no earlier admission is unresolved. The Account lifetime retires retained inputs
and fences reads, projection and navigation.

In current 0.3 development source, Workflow cancellation ends authored work
even when a child's launch or stop outcome remains unknown. The canonical
coordinator transitions the Run to terminal `cancelled` while retaining
`pending` custody and the unresolved child facts. It does not claim that the
child stopped or that a missing launch record proves rejection. Terminal Runs
are no longer reclaimed; the existing indexed recovery reader observes their
child custody and settles it only when genuine evidence permits. This source
contract does not certify cancellation in an already-loaded daemon.
Recovery uses the installed exact Machine Action transport for detached reads,
stops and waits, as normal Workflow execution does; raw remote execution-run
RPC methods need not be exposed by the daemon.
In current 0.3 development, shared Machine Use also admits detached Run get,
list, wait, send and stop through the authenticated Machine RPC route. The
daemon's request-scoped Run store restricts these operations to the starting
Account; another Account's Run has the same not-found result as a missing Run,
including when the caller is the Machine custodian. Attached Runs retain their
Session authorization. Machine admission refusals preserve the typed permission
reason in the existing RPC `failureCause` envelope.
The direct transport preserves the admitted Workflow caller and original Action
request identity through the host-private RPC context. Native start uses that
identity for its existing deterministic Run id, so observation after a lost
reply or reclaim addresses the actual input rather than an unrelated Run.
For a terminal parent, a successful read of its exact detached Run in a terminal
state with no active input also proves that custody has stopped when historical
input correspondence is unavailable. Recovery administratively cancels that row
with `uncertainPriorEffects.activity: stopped`, preserving the unknown effects
without attributing a Run-wide error or result to the missing input. This permits
custody settlement and history deletion. Interrupted parents and observation-only
reads retain their ordinary exact-input recovery semantics.
The server's existing Stop control also ends authored work when the incumbent
claim lease has already expired, retaining `pending` custody and signalling the
same Machine. A concurrent lease renewal prevents this transition. Historical
claimed Runs whose cancellation was already requested need another user Stop;
this is not an automatic orphan sweep or evidence that their children stopped.

The successful claim grants the Automation executor its existing lease duration;
renewals use the existing heartbeat endpoint and retain its server-returned expiry.
Current development claim and renewal requests honor the requested positive
integer duration, without a separate local minimum or maximum lease policy.
Transient transport/server failures keep observation alive only within that
confirmed lease; a successful renewal replaces the expiry. Definitive lease refusal,
worker cancellation or expiry ends observation. The heartbeat's one
timer also observes expiry while a renewal request is pending, so a lost
or late response cannot extend the lease or resurrect an expired claim.
In 0.3 development, healthy renewals retain the configured cadence (15 seconds
for the default 30-second lease). A claim delivered with less than one cadence
remaining renews immediately. Publisher-proof waiting and HTTP share the
confirmed lease expiry, without a shorter attempt or HTTP ceiling. Proof
preparation consumes that same remaining budget. After a transient failure,
the next serialized attempt uses the configured cadence or half the remaining
lease, whichever is sooner; there is no separate minimum retry interval.
Requests never overlap.
Neither an unavailable server nor a late proof extends the confirmed lease.
New Run and Action admissions authorize their caller at the owning ingress.
Already-admitted Workflow leaves and lease renewals do not re-list API tokens
or re-evaluate accepted authority. Input release retains the server's active-Run
admission check; pushed Stop closes the executor's local abort signal, including
during preparation. Revocation is enforced at the next new admission.
Local-file observations carry the Run, Machine and claim attempt with each
failure, expiry, stop and late response; healthy starts and successes stay quiet.
Timer due time, last confirmed expiry and pending renewal state distinguish a late
timer from a pending request. The existing transport separately records
publisher-proof preparation, HTTP dispatch, response or decode failure, using
only timings, status and structural error classification. No proof, token,
request body or response body is logged. These diagnostics do not change the
lease duration, cadence, request deadline or stale-writer refusal.

In 0.3 development, Automation-origin Workflow claims materialize the accepted
snapshot only on first admission. Subsequent claims carry the Run-owned snapshot
through the claim client and executor into the origin-neutral coordinator, so
Continue and daemon replacement preserve frozen definitions and per-run keys.
The signed claim receipt excludes private snapshot bytes and reads them from
the canonical Run row on replay.

Before that first snapshot, a failed Workflow-source or materialization-host read,
including a nested child definition, required Role inventory or external-plugin
source, returns a typed admission refusal. Known source/content/target refusal
codes are preserved; other read failures become `source_unavailable`. The executor settles the current occurrence
through the existing pre-start failure transport after rechecking Account content
identity and claim lifetime. Required inventories never become empty defaults.
Exceptions during accepted-snapshot resolution/storage and subsequent execution
retain their existing recovery semantics; this classification adds no retry loop
or lease change.

A computer made for one Run is that Run's only executor, so an exception there
always leads somewhere (`runInstalledRestrictedWorkflowFirstStart.ts`). When the
Home refuses the start, the computer reports the reason, the Run fails and the
Home deletes the computer. After a lost connection or an unknown error it takes
the Run again once its own lease has ended. If the second start breaks off too,
the Run fails with a reason. A report that doesn't arrive is sent again with the
next start. While Workflows are off on the Home, the computer looks again after
each lease. When the Home refuses the report, because the Run was paused, stopped
or taken over meanwhile, the computer lets go of it until the Home gives it out
again. A Run whose steps have begun continues from its saved steps. Its
coordinator fails it when the error can't pass; a lost connection never ends it.
Errors outside the steps, such as a bill that can't be read yet, are tried again
after each lease until they pass, a person stops the Run, or the time or hours of
a cloud computer made for the Run end.

Such a computer may name only the saved Workflow stored on its own Run
(`sourceArtifactId`). Another Workflow, and one for a Run made without any, are
refused with `run_access_denied`. It sends the Team that the person saved with
the trigger, and the Home checks it with `resolveWorkflowRunVisibleTeamV1` as for
every other start. Without a saved choice, one Team that shares the Workflow sees
the Run. With several, or when the chosen Team no longer has the Workflow, the
start is refused with `visible_team_not_granted` and the Run fails with that
reason. Of all Teams the computer can read only the one that sees its own Run
(`teams.get`), signed by itself and while it holds the Run. That Team can open
the Run once a device of the person has given it the key.
With one Team and no saved choice, the Team sees that the Run exists, but can't
open it until the trigger is saved again. The Sessions its steps start stay the
person's alone; `docs/encryption-sharing.md` says how to share one.

Accepted snapshots also freeze `targetSessionIds`: resolved `origin_session`
and explicit `existing_session` destinations from the materialized leaves.
`workflow.run.list` accepts `targetSessionId` alongside `originSessionId`.
The Account Action owner opens the existing list sidecars and filters privately,
advancing past nonmatching pages with the server's bound keyset cursor. The
server never learns E2EE destination content. Definitions and Automation trigger
sets derive their destinations through the same Protocol walker and authorized
definition resolver; unresolved references remain explicit.

Project-scoped `workflow.run.list` uses the same accepted-snapshot restriction as
`workflow.run.get`. It returns only Runs whose private accepted Project matches
the caller's target, including exact-id selections; unreadable snapshots cannot
prove that match and are omitted. The existing private page filter advances past
nonmatching pages without sending Project content to the server.

The 0.3 development UI consumes this same relation for the Session Work tab's
**Writes here** group. Upcoming rows consume `workflow.trigger.list { scope: 'account_all' }`, including
Account-inline, saved-workflow and Session-scoped sets. The existing trigger
projection retains `scopeSessionId`; leaf labels use `workflowBlockReferenceLabel`
and visible ordinals use `listWorkflowBlockOrdinalsV1`, continuously across
containers within each definition. Nested definitions number their own leaves;
persisted sibling `memberOrdinal` is unchanged. This UI path does not walk the graph.
Concurrent Account trigger reads share pending work while keeping consumer
cancellation independent. Data remains in the incumbent Automation store.

Relative occurrence and history labels register their formatter's next display
boundary with the existing shared runtime clock. Scheduled, Trigger and Board
leaves keep their own snapshots until that boundary; no per-row timer or whole
Board minute invalidation is introduced. Calendar-day labels wake at local
midnight, while minute/hour countdowns and elapsed ages use their rounding rules.

Habit history uses the shared Run window filtered by `automationId`; last
results page the shared Account window until the relevant latest Runs are
known, rather than issuing a request per trigger row. Active destination rows
retain the destination Session id and show that destination's accepted
`step N · title` labels alongside aggregate Run progress. The lean row shows the
Run's canonical lifecycle word once; individual step outcomes remain in Run detail.
The existing root `stepProgress.destinations` projection carries each accepted leaf's last observed
invocation lifecycle, physical record identity and revision. Unopened observations
survive reload; missing observations remain unknown. An observed completed loop
iteration does not claim that the whole loop is complete. The Home stores each
destination as its own Run-key-sealed row. A root fact commits the changed rows
and the root's aggregate counts and snapshot digest together. Run list and
detail return the authorized root and ordered destinations from one read
snapshot so clients can open and verify the projection without reading invocation history. Active rows reuse R22 and
the existing viewport-demanded live map. Neither scheduled
occurrences nor transcript event order manufacture a Run or step identity.
In 0.3 development, the executing store also projects `stepProgress.skipped`:
within settled authored stages, only observed completed leaves count as finished;
untaken alternatives and unexecuted empty-loop bodies count as skipped. Run detail
and lean rows consume that projection without inferring skips from a count gap.
Older retained projections without the field leave the skipped count unknown.
The durable coordinator indexes authored stages once and applies invocation
facts to their affected stage and destination entries. Recovery reconstructs
from admitted top-level rows; progress never probes future authored slots.
Workflow Session context requests the needed committed turns through
`fetchSessionTurnsProjection({ recentCommittedTurns })`. The existing turns HTTP
owner selects visible committed rows by `startedAt`, then returns them oldest
first with their transcript anchors. Unselected history is not transferred to
the daemon. Requests without the selector retain the complete projection.
The reader admits Session transport and Account encryption currentness once per
context read, then reuses that transport and crypto context for transcript pages.
Each HTTP request retains its server authorization and cancellation signal.
This selector is an unreleased 0.3 contract; an older Home that rejects the query
leaves context preparation unavailable until Home is updated.
Upcoming occurrences open the existing trigger or workflow detail; admitted
occurrences open their Run. Transcript first display batches exact Run ids and
invocation references through the same lean `workflow.run.list` owner, including
host-numbered messages whose private result provenance has not been opened.
Its optional private provenance sidecar opens only those invocation envelopes
and derives the visible number through `workflowBlockOrdinalV1` in the frozen
definition (including frozen nested workflows), never from sibling position or
event sequence. A host-stamped number takes precedence. Resolved facts merge
into the existing Account Run/invocation maps; only pending batch reads are
shared and Account retirement cancels/discards them. Chip selectors read their
exact title and ordinal, without replacing messages or subscribing the transcript
list to Run changes. Public snapshots and other-Home transcripts issue no private
hydration. The Account-change reader retains its lean exact-summary read and
refreshes only already-hydrated invocation references in the same response;
neither path pages invocation history or loads full Run detail to decorate messages.

Notify me's quiet-report option composes the existing `onlyWhen` condition
with a whole reachable text result not equal to `''`. It adds no execution or
notification delivery path and retains independently authored conditions.
In the 0.3 development implementation, the coordinator records the actual
Notify me `onlyWhen` evaluation against the whole text result's physical
invocation id. The mutable private root retains `resultProvenance`, so a later
condition does not rewrite a completed result. The authorized list provenance
sidecar exposes `notificationCondition?: 'matched' | 'suppressed'` on that exact
invocation fact. A matching consumer wins over a suppressed consumer of the
same result; absence means unknown, not quiet. This is condition provenance,
not notification-delivery success. New writes remain strict and retained
progress reads tolerate extra fields. Transcript rendering can consume this fact;
it must not infer suppression from empty text, a sentinel or the last step.

The Automation worker reserves Machine start capacity for accepted Workflows
that start an Agent within the Run, including Session-triggered Workflows that
start a new Session or detached Run. A Keep going occurrence from the origin
Session's completed turn can continue that Session at the outer Run cap. Its
Judge and Second opinion use the detached execution budget when dispatched.
A composed Review dispatcher delegates capacity to its child Workflow. At a
full budget, the worker still claims Workflow recipes to classify the private
graph. New starts that need a slot wait with claim cancellation and heartbeat
active. Older snapshots without a capacity projection use their frozen leaves.

At a full start budget, the coordinator records a typed wait on the same sealed
Run root and clears it when it acquires a slot. Authorized Run detail and list
reads project the reason from the root they already open.

A Run whose steps only wait for a person's answer holds no slot and doesn't
count toward the claim limit. After the answer it takes a slot again before its
next step; a Session that goes on by itself has its slot back at once.

In 0.3 development source, initial direct Workflow Run admission freezes its
per-Run Machine assignment and publishes the queued hint to that exact Machine
after commit through the existing Automation Run publisher. It needs neither an
Automation definition nor a managed-controller target. The separate managed
controller wake retains its power-activation purpose; it does not deliver work
to an ordinary Machine's claim loop.

Machine startup, reconnect and publication resume request authoritative work
catch-up through that same worker claim loop. Machine endpoint, metadata and
transfer capability publication and orphan settlement can proceed while the
worker catches up. Changes-feed recovery delivers one work invalidation per consumed
Automation or Workflow Run batch, including cursor resync and an accepted prefix
before a later-page failure, before acknowledging its cursor. Broad settings,
provider and webhook invalidations do not request claims. A later real work batch
can request another catch-up; these hints carry no per-Machine queued-state proof.
Successful assignment reads arm no periodic reconciliation. Push carries assignment
changes; reconnect and changes-feed recovery request authoritative catch-up. The
worker's single claim timer serves scheduled assignment deadlines, retained direct
Run lease deadlines, and error-triggered recovery through the incumbent retry policy.
The worker tracks requester-specific Run wakes separately from custodian wakes.
Each claim consumes work for its own authority. A requester custody release
failure is logged and the claim loop can still service the next wake.

An Automation-origin Run with an accepted Workflow snapshot can reclaim its
expired lease after its causal Session or turn disappears. Claim admission reads
cause depth only before the first accepted snapshot exists; recovery uses the
depth already frozen there. Current Account, Machine, envelope and accepted
authorization checks apply at admission. Session steps and approval replay consume
that admission and retain their exact identity and receipt bindings. Deleting a
definition does not revoke its accepted Runs, and a failed authorization read
remains unknown rather than revocation. Recovery and settlement stay with the
existing Workflow coordinator.

A Run an Automation started on a Machine its Preset made ends at once as `cancelled` when it is stopped while that
Machine is offline; so does one whose Machine goes offline after the Stop (`settleStoppedWorkflowRunsOnMachineOffline`). Of every other Run,
only one with authored cleanup does; the rest keep showing the requested Stop until the Machine is back, or
until they are stopped again after their lease has run out. The custody of an ended Run stays `pending` until that Machine
is back and has ended what it left there. The Run holds no place meanwhile, so the next Run of a Preset can wake
that computer. `automationRunClaimExclusionsCte` keeps the next Run, also one a person started there, from being claimed until the custody has
settled, so two Runs of a Preset never work in one folder. The waiting Run says so (`preset_limit_reached`). When that Machine
is back and has no record of a detached Run any more, that Run has ended. A step nobody stopped then has an unknown outcome
(`uncertainPriorEffects`) and can be run again. That needs a confirmed start on exactly this Machine and a Run folder that could be read.

The V3 assignment response optionally carries `directRunClaimDeadlines`, a list of
closed `{ runId, nextClaimAt }` facts projected by the server claim service for
retained direct Runs this Machine may reclaim. `nextClaimAt` is the later of the
retained lease expiry and the Run's due time. Reclaim can start at lease expiry
once the Run is due. The executor owns its lease while active. The worker retains
the authoritative deadline snapshot so a failed dispatch that leaves a lease
reclaimable can wake after execution releases local work. Catch-up replaces the
snapshot; another Machine's lease or a released claim leaves no wake armed. Each
deadline requests a fresh signed claim, never execution authority or replay of an
earlier empty claim receipt.

The field is optional on read. Omission means no known direct-lease deadline on an
older development server; it does not install a fallback poll. Such development
skew cannot guarantee retained direct-lease recovery after an empty catch-up.
Released 0.2.17 CLIs use V2 assignments, whose response is unchanged. This is a
0.3 development contract, not a new released availability claim.

Failed assignment reads and lifecycle-source wait, parse or report failures use
the same error-triggered assignment recovery. The incumbent retry policy honors
Retry-After, and a later observer failure cannot shorten an existing read deadline.
A successful refresh rearms the failed observer, preserves unrelated source
subscriptions and disarms recovery without clearing an independent claim retry.
An aborted observer requests no recovery. Null-claim cooldown runs only while an
assignment or retained direct-lease deadline is due; a future or empty refreshed
snapshot clears it. Drain, cancellation, capacity and claim currentness retain
their existing owners.

Automation warnings use the single daemon telemetry owner. Error messages,
causes and transport payloads remain redacted; diagnostics retain a typed error
name/code, the failing operation and recognized repository, packaged-runtime or
Node code locations. Absolute user paths and function labels are not logged.
Assignment-refresh failures preserve the last successful assignment cache. The
single claim timer owns error-triggered recovery and stops it after the first
successful read; a settled worker with no deadlines makes no reads or claims.

In 0.3 development, Workflow Action failures keep their typed public result. The shared failure
normalizer emits `workflow_action_failure` through the CLI file logger when
that result is `storage_unavailable` or Account role-override preparation fails,
retaining only the projected and original error codes,
HTTP status, operation and measured duration. The storage client attaches the
operation and duration to the original exception, and storage translation keeps
its cause; request bodies, headers, messages and stack traces are excluded from
this diagnostic. Unreadable Account role overrides project before admission as
`content_unavailable` with the closed detail reason `account_role_overrides_unavailable`.
The shared presenter explains that Account role settings could not be read and
offers Retry; this is separate from an unusable selected role. The diagnostic
retains `account_role_overrides_unavailable` as the original code.

Accepted replay and Another round spend the original `workflow.run.start`
authorization on invocation-history reads before admitting the next Run. The
server's Workflow HTTP-purpose owner permits those reads with the same exact
publisher and request-signature checks as snapshot reads; it grants no worker
mutation authority. An untyped HTTP 401/403 from Run storage projects
`run_access_denied`, while recognized typed domain refusals keep their code.

A transient requester-Home read failure before an external Action envelope opens
is `storage_unavailable` with HTTP 503, not `target_unavailable`. The daemon,
generic relay parser and HTTP error projection share that closed pre-open code.
Workflow feature/currentness reads likewise preserve transport failure for the
existing Workflow failure normalizer rather than relabeling it as unreadable
content. These are error classifications, not additional automatic retries.

In 0.3 development, a Session startup failure becomes a failed Workflow leaf
only after the daemon's existing startup-cancellation owner proves the launch
wrapper and runner exited and finishes custody cleanup. Its strict
`launch_retired` detail binds that proof to the exact spawn nonce and wrapper
PID. The Session executor checks the nonce and returns failure to the existing
coordinator fact writer (`applyWorkflowInvocationFactV1`); no Workflow input is
sent. Stop and recovery then consume the ordinary failed-leaf fact. A generic
`SPAWN_FAILED`, incomplete retirement or missing execution correspondence still
leaves custody unresolved. Older stuck Runs without a decisive fact are not
automatically settled merely by a daemon reload or Machine reachability.

Workflow conversation reply handoff reads a fresh owner-bound Run-key census
through the authenticated storage client and uses Protocol's per-run key
resolver before opening the final result. It refuses missing recipient material,
foreign Run/owner binding or changed Account currentness. Ordinary Automation
results and conversation reply context retain their distinct Account envelopes;
they are not Workflow content-key fallbacks.

Workflow authority is checked at the new Run or Action admission, not again
by the coordinator, plugin leaf, Session Role mutation or lease heartbeat.
The server's input admission checks that the admitted Run is still active;
pushed Stop reaches the executor's local abort signal. Revoking the original
principal takes effect at the next new admission, not while observing an
already-recorded result. Recorded approval observation always binds the
Account, origin, target and Artifact access; managed requesters additionally
retain their host-local custody predicate. Session Role transport signs the
captured Run/start baseline, and the receiver verifies the exact Home-bound
Account, Session, request, Run and accepted authorization proof.
The Account-wide change cursor is not revocation evidence: Workflow initialization
and ordinary fact writes advance it. Ordinary Automation work admission retains its
own permission owner, while Account content uses the same mode/key identity
comparison at claim, start, Session dispatch, Event admission and reply custody.
The witness's transported change version is informational, not revocation;
claim/start/reply responses do not capture a post-publication successor, and
transport-bounded Event requests do not chain successor versions. Exact Run
claim/attempt/revision/state/lease correspondence and actual mode/key changes
still refuse stale work. Unrelated publications cannot prevent unchanged starts
or leave a deterministic refusal available for reclaim.

In 0.3 development, a successful Run claim starts the existing lease-duration
budget, and successful renewals supply the server's next expiry. The shared
heartbeat owner retains that lease through transient request failures and retries
on the existing heartbeat cadence, logging each failure. The HTTP request deadline
does not independently revoke a valid lease, including on its first renewal.
Server refusal or expiry of the last granted lease aborts the execution,
including when a renewal request remains pending; a late response cannot revive
it. Direct Workflows and Automation-origin Workflows, including Session-scoped
triggers, use this same owner.

Workflow review keeps one private result on the invocation. Publication through
the Account Run Action owner validates against the frozen contract without
completing the row. Human completion requires host-stamped `present_user`.
Use checks current controller authority before committing `completed`;
Generate records intent on the still-held row without a live continuation or
controller-currentness preflight. The claimed coordinator, not the Action caller,
admits the deterministic same-conversation replacement through `replaces`.
After a pre-input refusal, the next explicit Generate resolves the last retained
correspondence through the same slot's same-conversation attempt lineage; it
does not fabricate correspondence on the refused attempt or cross a fresh-agent
boundary. The worker checks live continuation/material, without a cached
capability fallback. The answering caller is authorized at the new Generate
Action boundary; preparation and input release do not repeat that permission
evaluation. Server active-Run admission and the local Stop signal still apply.
A typed pre-input refusal re-holds the replacement without fabricating execution
correspondence. A Wait-for-you
leaf holds without an agent input and cannot Generate. Row writers carry exact
`contentRevision`; a stale background fact reloads and applies the closed
Protocol-owned `applyWorkflowInvocationFactV1`, while a stale human decision
must be reconsidered explicitly.

Held pipelines retain authored concurrency occupancy. Pending Session-context
reads and Action-context preparation stay in flight for the same hold owner;
they cannot be mistaken for quiescence. The coordinator confirms
quiescence by reading the parent revision and then exact held rows, and the
worker parks using that confirmed revision rather than a later refreshed one.
The parked parent releases the worker slot; durable Run custody stays pending
and retention protection remains. Human decisions wake through the existing
claim owner. Person boundary Resume requeues a paused Run without opening its
private snapshot when unrestricted or restricted only to a Machine. A project
restriction opens the accepted snapshot through the existing requester-content
Action path and checks the retained Machine and project before requeueing.
Automation boundary Resume uses the existing requester-content Action
path to open the accepted snapshot and compare the actual admitted controller
through `assertControllerDominates` before requeueing. The server
records `workflowResumeRequestedRevision` in the same CAS that requeues Resume.
The successful claim clears it atomically and carries the consumed revision to
the worker through the existing V3 claim/receipt. Only that claim checks the
original source's currentness; denial settles paused with "Couldn't resume: …".
The worker never reconstructs a controller from the Run's accepted authority.
Initial claims, review wakes and subsequent reclaims do not acquire Resume
semantics. Generate retains its own live authority and continuation checks and
"Couldn't generate: …" disposition. The composed real-database and loaded-runtime review checks remain
pending; this describes current development ownership, not release readiness.

### Workflow loop decisions and context (0.3 development)

Goal controls use `sessionGoalExecutionCapabilities` to choose the opened
runtime's goal RPCs or the Machine goal route. Without native controls, including
a retained Session absent from the UI's current Session map, the daemon's
`sessionGoalControlRouter` can use `happierSessionGoalControlAdapter`; Happier
owns the goal and Keep going supplies continuation. This requires a reachable
Machine advertising daemon goal controls. Native goal ownership still excludes
a second Keep going attachment.

Workflow Session reuse treats omitted retained `profileId` as the authored
no-profile choice; it still rejects a different named profile. Run detail uses
the canonical final result for its producing invocation, rather than that
invocation's intermediate progress result. Start failures pass through
`resolveWorkflowProblemPresentation`, whose technical details retain the typed
Workflow code and a supplied reason; unrecognized transport failures remain
generic rather than acquiring an invented code.

Collaboration patterns use this same Workflow coordinator, catalog and accepted
snapshot materializer. Input-bound participants resolve through the canonical
selection owner and preserve exact target Machine and Session identity. A
Discussion start carries its qualified address and addressing message; context
reads and publication recheck their existing source authority. A bounded
Discussion context read does not erase retained native conversation history.

`workflowDiscussionPublication.ts` is the leaf-result publication owner for
execution and recovery. Session results consume C2's original-input return;
Action/detached outcomes carry typed result values and actual Workflow execution
provenance through the existing installed-Machine C3 append. Authored
`discussionReplyTo` resolves an exact accepted producer into host progress before
reviewer admission; caller-editable retry input does not supply that authority.
Private held drafts are not published merely because an Agent turn ended.
Recovery repairs publication without executing a completed native effect again.

Public start/control/capture calls use the same Action front door. Capture
reconstructs only explicitly selected authorized messages at the Workflow
definition owner, then the normal editor/create identity owns saving. Another
round is an explicit new `workflow.run.start` with retained participants and
authorized previous-round context, not a second scheduler or continuation mode.

Agent-step engines may bind a declared input or the current item value, with an
optional field path. `resolveWorkflowStepSelectionV1` resolves those choices at
the existing accepted-snapshot materializer. Finite item choices and repeated
child inputs retain their concrete selections in the leaf's sealed
`engineBindings`; invocation admission selects only a matching accepted value.
Role changes after admission cannot replace that selection. Restart uses the
existing loop source and frame inputs to recover the same item. Result text
cannot introduce a new executable identity. Participant pickers and composed
live Pattern validation remain separate, pending integration work.

An Action that starts an Agent can name a Role inside its own input, for example
a `review.start` reviewer's `roleId`. The materializer resolves each such Role
once at acceptance and freezes the definition in the leaf's optional
`inputRoles`, keyed by Role id. It covers the starts that
`readWorkflowAcceptedAgentStartLeavesV1` lists, and the field is absent when the
input names no Role. The leaf's `role` stays separate because that Role also
selects the step's engine. Dispatch, approval replay and Run replay use only the
frozen definition, so a later Role edit or deletion doesn't change an accepted
Run. A Role that's missing, or that the requester can't see, refuses the
Workflow Start with the Role and step named.

Three cases have no frozen definition. The Agent start refuses them with
`role_target_unavailable` instead of looking the Role up:

- a Role id taken from an earlier step's result
- a Role id a called Workflow receives through its inputs
- a Run accepted before `inputRoles` existed; start the Workflow again

An approved step runs with its Run requester's retained sign-in. The approval
gives up that sign-in once the Start is answered. A detached Run started by the
approval keeps its own hold on it until the Run ends, however it ends. A refused
Start keeps none. An attached Run uses its Session's own sign-in instead.

The coordinator reads the root checkpoint and each entered body, If, loop or
inline Workflow cursor. It does not rebuild completed siblings to recover a
result map. Completed container selectors expand only when a declared dependency
or final output selects them; nested Workflow exports select the frozen child's
final producer through the same lexical binding owner.

An eligible top-level Action publishes its terminal fact and next checkpoint
in one Home transaction while the current claim and Run revision still admit
work. Home can keep the terminal fact alone when the checkpoint loses
currentness. The coordinator then uses the regular Pause, Stop or recovery
path, with the terminal row available to rejoin completed work. The signed
storage acknowledgement carries the committed revision for Follow delivery.

Parallel cursors record started members, not a completion watermark. Opaque
current-member indices retain unfinished earlier pipelines, including held
ones, ahead of never-started work. Branches and items share authored capacity
and definitive-member release policy; an item loop persists only its next
unstarted capacity waiter. An omitted cap does not create a workflow slot limit.
The durable store's process-local record and slot indices are projections, not
another persistence owner. Content reuse requires matching row currentness,
not merely an unchanged lifecycle. Integrated and loaded-runtime frontier
validation remains pending.

The same durable progress owner publishes the Run's lean authored-step aggregate
on its sealed root progress record. The denominator is top-level authored blocks:
a loop or If is one block, not its expanded children. Completed current attempts
advance the numerator; an active loop has a separate completed-item projection.
Its total uses persisted item/count facts or the accepted materialized round
bound, never the admission cursor or an unresolved authored input reference.
After interrupted native reattach, the recovery writer reuses this aggregate
publisher with exact interrupted-Run revision and root-content CAS. The narrow
`root_list_progress` fact resolution cannot change the root or Run lifecycle.
No second aggregate store or public invocation-index count is introduced.
Loaded-runtime count verification remains pending; this is development-only behavior.

Decision contracts declare their own values. The shared Execution Run codec accepts
a declared JSON string or a strict `{decision, reason?}` object; only a loop
evaluator must declare `continue` plus a terminal value. Any declared value other
than `continue` closes that loop, preserving its reason and evaluation history.

The admission materializer freezes an `until`/`evaluate` round bound from a
positive safe integer or a declared number input. Reaching it completes the loop
with `{kind:'exhausted', rounds}`, not a failure. `WorkflowContainerClosingV1`
records a decision, stop condition (including the first matching top-level `any`
arm), or exhaustion. The canonical producer binding exposes it through a result
reference with path `['outcome', ...]`; an empty path still selects the existing
iteration-results array. Restart reads selected results without re-evaluating
committed iteration decisions or stop conditions.

Result paths also accept `last` on arrays, so a bounded Repair seed can select
`['last', 'check']` without copying the final iteration into a second result.
Item references may project a path from `item.value`; missing fields are absent
for `exists` and fail a required binding. Item index/position/count remain scalar.
These forms share the existing reference schema and input resolver.

Protocol owns the built-in Workflow catalog and the separate editable example
seeds. Keep going requires an origin Session and returns its recorded loop
outcome. Stopping for budget, strikes or exhaustion leaves the goal incomplete.
Review & converge takes a Session to review, which defaults to the origin
Session when available. The current starter runs one round and settles coverage
through the Review owner. Review steps use the
shared verification instructions and ReviewComment Actions under CAS. The Plan
with a panel synthesis review and the Open a pull request disagreement Wait
are effect-gating holds. Both Workflows can start without an origin Session.
This is current-development source, not released or loaded-runtime certification.

Session-scoped Habits keep scope, lifecycle source, execution placement and
conversation destination separate. `session.trigger.add` authorizes its scope
Session and defaults omitted `project` to that Session's project; an explicit
project may repeat that authorized placement. A conflicting project returns
`session_trigger_project_mismatch` rather than changing the execution Machine.
Managed scope-end Actions retain their existing resource-controller placement.
A B-scoped Habit may target A, while a lifecycle trigger's `sourceSessionId` must
still name B. Invalid trigger inputs retain `invalid_input` with a specific
closed `details.code`, such as `session_trigger_source_mismatch`. These are
0.3 development semantics; they introduce no new stored format or migration.

Workflow archive Actions carry the host-stamped caller's `originRunId` through
the archive service, including its inactive-session retry, to the existing
Session archive HTTP route. The CLI signs that exact request with its current
Machine installation. Before passing the origin to the canonical archive
transition, Home verifies the publisher proof, Run access and assignment to that
Machine. The existing trigger ancestry owner then suppresses ancestor triggers
and retains the origin for unrelated triggers. Human archives remain originless;
Session creation origin does not identify who caused a later archive. This is
a 0.3 development transport correction, with no new Action input or stored format.

Original CLI archive and unarchive Actions use that Home record service directly.
An inactive Session remains archivable by its authorized Account after its worker
grant is withdrawn or the worker daemon becomes unavailable. Home still rejects
an active archive; the existing archive service then requests Stop through its
normal runtime admission before retrying. This is current 0.3 development behavior.

Session PR-comment and CI-failure triggers use the Channels binding writer to
attach an authenticated GitHub pull-request endpoint to the scoped Automation.
Native SCM credential selection, connection creation/reuse and principal resolution
stay with that owner. The binding is also the Session↔PR link: the Protocol
trigger read receives the Channels projection of distinct selections in binding
creation order through `session.trigger.list`, including retained disabled links.
That read lists ordinary scoped trigger sets even when the PR-link reader is
unavailable or rejects the request. Its `pullRequestLinks` result is either the
successful link array (which may be empty) or
`{ status: 'unavailable', code: 'target_unavailable' }`; failures never become an
empty link array. Both CLI and UI consume this result from the Protocol executor,
while caller cancellation and ordinary Session authorization failures still
reject the overall read. The Session UI keeps ordinary rows usable and offers
a separate retry for the unavailable links.
A successful `scm.pullRequest.openOrReuse` with an origin Session writes through the
same binding owner; an originless call writes no link. Replay rejoins the existing
binding. Removing a trigger disables its ingress binding while retaining the link.

Channels carries typed observation identity and repository-write evidence into
the Automation conversation admission owner. Only explicit write access admits
either scoped kind; unknown, denied or mismatched identity returns a checkpoint-safe
typed refusal. The Run's conversation cause retains the scoped `triggerId`, so
the existing trigger coalescing and claim policy apply. PR-comment content enters
the Workflow input as labelled untrusted data, not instructions. These are 0.3
development contracts; loaded-runtime validation remains a separate check.

Origin context uses the authorized Session/transcript readers and the existing
usage query owner. It does not use native goal usage. No usage records means
`{kind:'unavailable'}`; a missing budget or usage field cannot satisfy a comparison.
Trailing strikes are computed from committed loop results, without a stored
counter. Session-context input drops oldest turns to fit the canonical 256 KiB
materialized-input bound, keeps the goal, and marks `truncated`; if no turns remain
and input is still too large, preparation fails with `workflow_input_too_large`.
When a native Agent step exceeds the Execution Run instruction limit, Workflow
reports `workflow_input_too_large` before launching the Agent.
Context bindings and `origin_session` inputs without an origin are refused at
Run admission, before leaf effects. The Session-step producer renders the exact
input, including frozen role and result-contract instructions, into admitting
progress. The origin's context-only consumer uses that text verbatim rather
than rendering it again. Definition authoring does not require a future Run origin.

## Streamed transcript recovery (development)

Raw Session transcript and history reads preserve complete stored tool results by
default. `session.transcript.get` also accepts `maxRawPayloadChars: null` for a
complete raw read; an explicit numeric preview limit retains `rawTruncated` and
payload-truncation diagnostics. Complete reads use the existing Action response
transport limit rather than a second per-message or raw-page cutoff. A caller
can select one message by `messageId` or page history to narrow a response that
exceeds the transport limit.

`api/session/streamedTranscriptWriter` retains a closed segment until the existing
session outbox accepts its full snapshot into durable local custody. Its original
completion or interruption intent and local id survive a failed admission; later
output uses a separate segment. The keyed bridge releases only drained writers,
including when output arrives during a flush. Unresolved terminal admission is
recorded in the default file log and can be retried by a subsequent flush.
Before local admission succeeds, that retained text is process-local. Once admitted,
the existing session outbox owns reconnect delivery and restart recovery.

The writer batches live appends on a 100 ms default interval. Set
`HAPPIER_STREAM_LIVE_INTERVAL_MS` to tune it. Opening snapshots and terminal
publications bypass the batching window.

A transcript snapshot can carry optional top-level `happierHolderReplayV1` metadata.
Each range names the holder instance and the first included and first excluded
positions, measured in bytes within the holder's existing stdout frame sequence.
On replay the writer reads the covered ranges from the Session's committed rows.
Older readers continue to read the existing message fields and can ignore the
replay metadata.

## Request publication recovery (development)

`AgentStateRequestStore` retains unacknowledged best-effort permission and dialog
publications in the running process. The Session's existing online event retries
them through the owner-authorized metadata tuple CAS writer, preserving the
original occurrence and newer terminal answers. The deferred Session adapter
forwards the same event after attachment. Push delivery follows acknowledgement;
failed attempts report `publish_request` with sanitized context in the default
file log. Disposal, Session replacement and admitted cancellation retire retained
work. Pre-effect cancellation still requires its ordinary acknowledgement, and
`publishRequestAndWait` still reports failure to its durable interaction producer.
Ordinary observed local retirement passes the retained occurrence to the existing
cancellation journal even when publication reached Home but its ACK was lost.
Publication retention does not survive process exit and adds no broker retry,
timer or disk journal.

## Permission cancellation recovery (development)

The permission coordinator distinguishes a cancellation that still precedes
provider or waiter effects from an already observed local retirement. A reset or
scope cancellation with live coordinator entries keeps its acknowledged-write
contract: a failed write leaves the request live and does not defer cancellation.
An abort after the last local waiter has detached, or plugin retirement with no
local entry, may retain exact unclaimed request cancellations in the existing
runtime mutation journal before attempting delivery. The caller still succeeds
only after acknowledgement; a failed attempt is reported while the journal
retains the cancellation for later delivery and same-Session reconstruction.

Journal and dead-letter reads treat only a missing file (`ENOENT`) as absent.
Other filesystem failures reject startup or the pending persistence operation
without replacing unread data. This includes queue reads used to retain
dead-letter prerequisites. Startup failures include the filesystem error code in
the normal file log. Once access is restored, reconstructing the runtime retries
the original journal. Existing handling of readable malformed data is unchanged.

The journal replays exact request occurrences through the canonical owner
metadata tuple CAS, preserving newer requests, claims and neighboring background
work. When no request remains, the first acknowledged terminal completion wins
over later stale replay. Pre-effect approvals, policy closures, response targets and already-applied
native choices keep their existing acknowledged permission lifecycles. Native
choice identity and receipt recovery remain owned by the bound request store.
No additional native-tool event or historical transcript replay is introduced.

New private intents use the device-local secret storage owner with a distinct
`device_local_v1` content format, including on keyless plain Accounts. The reader
also accepts the 0.2 predecessor's explicit `encrypted` format using retained
credentials bound to the same owner token, and its `installation_encrypted_v1`
format using the original installation identity. The latter derives the key
with the existing KeyTree owner and the exact predecessor purpose, journal
profile, bound JWT Account id and Session id. A same-Account token refresh keeps
that scope. Recovery reads the existing identity without creating a replacement.
Missing or changed predecessor material leaves a logged, retryable journal entry;
it does not invent Account keys or discard the pending recovery intent. This is
local runtime recovery. This change does not add unattended daemon takeover.

Fast startup keeps the same owner: the deferred Session adapter forwards the
acknowledged Agent state snapshot and queues retirement behind request publication
until the real client attaches. It cannot report a dropped retirement as saved.

An authenticated, decoded settlement that violates the intent schema is retained
as encrypted bytes in the existing permanent dead-letter path, allowing later
mutations to proceed. The default file log records only Session and mutation
identity. Missing credentials and ciphertext that cannot be decrypted remain
retryable, so restoring the correct bound-owner key can recover them.

## CLI entry flow

```mermaid
flowchart TD
    Start([happier ...]) --> Parse[Parse subcommand]

    Parse --> Doctor{doctor?}
    Parse --> Auth{auth?}
    Parse --> Connect{connect?}
    Parse --> Agent{agent command?}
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
- Parses subcommands (`doctor`, `auth`, `connect`, plugin-projected agent commands, and default run flows).
- Ensures auth and machine setup when needed (`authAndSetupMachineIfNeeded`).
- Starts the daemon or runs an agent directly based on subcommand/context.

### Action-derived command arguments

In 0.3 development source, `happier notify` is generated from
`notifications.notify_me`, including its `-p`/`-t` aliases and channel selection.
It no longer bypasses Activity policy with a direct push call. Delivery and
channel discovery share the Activity dispatcher and the executing host's current
plugin notifications owner. The standalone CLI does not initialize that daemon
runtime; reaching its plugin channels, and credentialless Agent/MCP delivery,
still depend on the shared Account-placement relay. Missing Account credentials
fail closed rather than borrowing ambient authority.

An explicit Notify action returns `notification_delivery_unavailable` with a
readable failure when no channel accepts delivery after an attempt or when an
explicitly selected channel requires a destination and none was selected. Policy
suppression and an already-delivered request replay still return zero attempts.
The Activity file receipt retains a plugin sender's typed failure code so missing
configuration can be distinguished from a provider refusal without logging
notification content or credentials.

An Action-backed command must not own a second description of the input the
Action already defines. The ownership boundary is:

| Fact | Owner |
| --- | --- |
| Meaning and validation of Action input | `packages/protocol/src/actions/actionSpecs.ts` schema |
| Field title, widget, choices, dynamic option source | `ActionInputHints` |
| Friendly command path, positionals, flag aliases, caller-shape binder | non-serialized `ActionSpec.cli` (`actionCliProjection.ts`) |
| Argv mechanics, global flags, TTY layout, JSON envelope | CLI |

`ActionSpec.cli` is deliberately excluded from `serializeActionSpec` and
`ActionDefinitionV1`: friendly paths and binder functions describe one packaged
binary, not a cross-version wire contract. Remote discovery publishes the canonical
JSON schema and hints needed to compile an equivalent field grammar without
shipping executable binders.

`apps/cli/src/cli/actions/` compiles those declarations into one descriptor per
friendly path. Parsing (`parseCommandInput.ts`), help (`commandHelp.ts`) and
completion (`commandCompletion.ts`) all read that same object, so a flag cannot
exist in help or completion without existing in the parser. `compileActionCliFields`
supplies the same field derivation to `happier actions invoke <action-id>`, which
therefore accepts ordinary `--field value` flags while retaining
`--<field>-json` and `--input-json` for nested or scripted input. A contributed
Action is first discovered through `action.spec.get`, then compiled from that
strict definition through the same field owner; only a Home that explicitly does
not support definition discovery receives the legacy JSON-only fallback. A denied,
malformed, or mismatched definition never falls back to looser parsing.

In 0.3 development, the credentialed CLI Action executor uses the ordinary
authenticated Home executor for an untargeted Account Action when no local
daemon is live and neither the Action declaration nor the invocation requires
Machine execution or daemon ingress. A Machine ID used to look up Account-held
metadata, as in `machines.roles.get`, is a resource identifier.

When `actions invoke approval.request.decide` receives a failed execution
receipt, the CLI exits 1 and projects the receipt's error code and diagnostic
in its existing failure envelope. The approval record remains available for
inspection.

Input precedence has one rule: `--input-json` supplies the base object, distinct
field flags and positionals overlay it, and a second source for the same field is
rejected in either order rather than silently winning.

When `--input-json` receives a JSON object rejected by the Action schema, the
JSON failure carries the Action error code and repair details, for a named command
as for `actions invoke`.
CLI syntax failures use `invalid_arguments`.

In current 0.3 development source, generic `actions invoke` accepts the CLI-owned
`--wait` flag for deployment deploy/rollback/promote/teardown and
`action.operations.get`. It never becomes deployment input. Direct operation
reads use the existing `waitForTerminal: true` transport; deployment calls retain
their existing receipt-settlement path. The CLI does not resubmit an effect or
invent an operation handle when a receipt has none. Finite mode exits 0 for a
settled successful operation or a `succeeded`/`running_unverified` deployment
receipt, 1 for failure/cancellation,
3 for an observed approval hold, 4 for `machine_unavailable`, and 5 when settlement is
unconfirmed; unexpected CLI failures remain 2. JSON failures retain their typed
code and details. Without `--wait`, existing invocation behavior is unchanged.
This is not yet the compact Environment/SHA CI helper: its candidate producer,
Environment-only operation custody and emitted step remain separate integration
prerequisites. The existing operation wait does not yet return early for every
active approval phase, so this slice does not certify the full CI Ask-exit flow.

The same compiler owns the one-shot execution-run lifecycle commands (`list`,
`get`, `start`, `stop`, `wait`, and bounded stream `start`/`read`/`cancel`).
Their friendly `--agent`, `--intent`, permission, retention, class, and I/O
flags bind into the canonical `execution.run.*` Action schemas; there is no
separate CLI-only `--backend` interpretation or hand-written lifecycle parser.
In current development, `start`, `get`, `wait`, and `stop` declare `--machine`
as a friendly spelling of the existing exact `--machine-id` transport selector.
The compiler projects the same transport flag list into parsing, help, and
completion; neither spelling becomes strict Action input. `start --cwd` without
an authored Session selects detached scope. An explicitly authored Session in
canonical JSON remains selected when `--cwd` is an overlay, and explicit
`sessionId: null` remains detached rather than borrowing an active Session.
The multi-step `session run action` workflow remains dedicated because it
selects and invokes another Action dynamically.

The development Workflow command family follows the same rule. Its catalogued
`workflow.*` paths are `ActionSpec.cli` projections compiled by
`apps/cli/src/cli/actions/`; there is no Workflow-specific parser or transport.
Nested definitions and sources use the ordinary JSON-field grammar, opaque
cursors remain strings, and decimal-string wire values are never coerced to
JavaScript numbers. `--machine-id` routes `workflow.run.start`; it is not added
to that Action's strict input.

Development Workflow effect presets remain ordinary Action leaves. The
Protocol `stepActionsV1` family declares `webhooks.call` and
`machines.command.run`; the Action catalog supplies CLI/MCP discovery and the
editor's typed fields. Workflow schema admission requires literal command text
in every block dialect; dynamic bindings are permitted in `env`, not shell
syntax. The CLI host routes commands through the existing Machine BASH RPC in
the resolved step workspace, inheriting the Machine environment and passing
the containing cancellation signal. Explicit zero disables BASH's incumbent
legacy caller deadline; the new Action adds none. Only an observed process exit
can satisfy the Action's accepted exit codes. A launch or admission failure
returns a failure without a process exit, and isolated cleanup errors are
reported separately from an already observed command result. Workflow callers opt into
suffix capture at the same process owner, using the existing complete stored
envelope ceiling rather than a new output quota. Durable fact admission fits
command tails to the actual plain/E2EE envelope, including input, metadata and
duplicated cancellation output; `stdoutTruncated`/`stderrTruncated` expose lost
prefixes. Small output is unchanged. Direct standalone Action calls keep their
incumbent response owner; Workflow starts and reads through Actions/MCP see the
same persisted tail. Integrated verification of this correction remains pending.

Webhook Actions and Activity notifications share destination admission and
pinned POST in `sendWebhookActivityNotification.ts`. JSON Actions collect the
response without redirects and fail on status 300 or higher; notifications
retain their existing delivery deadline and signing behavior. Authored Actions
accept HTTP or HTTPS, while automatic notifications still require HTTPS for
public destinations. Both retain the same SSRF and DNS-pinning decisions. Workflow Action
request identities are `run/logical-invocation/attempt`, while the Session input
identity remains separate. Definitive JSON Action failure details are sealed
as invocation output without changing the failed lifecycle; a lost or malformed
post-effect acknowledgement remains uncertain rather than authorizing replay.
An authoritative Stop retains a known immediate effect response and closes the
leaf as cancelled; the durable CAS owner merges only the exact admitted Action
identity into refreshed cancellation custody, without retrying admission.

Development authoring's `runWhen` is owned by the canonical Workflow block
schema and coordinator's ordered-list execution. Omission means success;
failure inspects the preceding row's persisted lifecycle in the same sequence.
Ordinary success follows the persisted frontier, and always needs no predecessor
read. Normal top-level Action and Session completions can record the exact terminal
fact and advance the frontier in one Home transaction when the current admission
predicate and checkpoint revision still match. Fresh structural frames with
capacity can start as running in the same admission that records their membership.
Native input still needs its own signed admitting fact before release.
Only definitive, collectable failure can enter a handler. Holds,
cancellation, runtime interruption and uncertain outcomes retain their owning
control flow. Failed rows and the completed-with-failures aggregate remain
visible after a handler succeeds. Loop evaluators must make a decision every
round and do not admit conditional skipping.

The daemon can request a fresh Workflow snapshot on the signed worker claim.
Home emits it only at the claimed revision and with the same accepted envelope.
The snapshot stays out of stored claim receipts. A successful leaf/frontier
write supplies the running revision for the terminal transition, which still
compares both the parent revision and root lifecycle and content revision.
Recovery continues through the exact Run snapshot after a conflict or lost response.

An Account-owned Session runtime snapshot can also attest that the Session has
no Workflow origin binding. The session host skips Workflow delivery reads
while that finding is current. The existing Session-addressed change and
reconnect signals invalidate it. Older Homes omit the field and the host uses
the existing delivery reader.

The editor's in-place Test run admits `source: inline` with the reviewed editor
document, as Run now does, and binds a saved Workflow as `sourceArtifactId`. Its results use the existing
`workflow.run.invocations.list` Action's opt-in `includeContent` page, incumbent
mode-aware progress opening and Account-scoped invocation fact store. The
default page remains an index-only read. No new activity stream or per-card
detail requests are introduced; exact invocation reads still own recovery
decisions. Card timing is the recorded creation-to-last-update interval,
including waiting, not a fabricated execution-only duration.

In 0.3 development, that same list owner supports an exact `invocationId`, a
newest direct-member slot (`parentRecordId` with `memberOrdinal`), or the
direct-child history of `parentRecordIds`. Batched child history includes
superseded attempts; it is distinct from the newest-member window. These
selectors remain bound into the cursor and can include progress through the
same mode-aware opener and response-byte budget. Review parking reads the Run
revision first, then can confirm multiple exact physical invocation IDs through
the same storage page. It keeps the earlier revision when parking so a concurrent
control or Review change can win the CAS. Workflow Action scope opens
only its logical attempt, current retry slot when needed, and accepted
ancestry. Its `workflow.run.get` sets `includeUsage: false` to avoid aggregating
unrelated history; ordinary Run detail reads continue to include usage.
Discussion round projection selects the previous projection or current
collection, then reads descendant frames in batches by parent. It preserves
recorded reply custody and sequence order without opening other rounds or
issuing one request per participant.
Selected conditionals retain the same invocation scope, so the narrow reader
follows their admitted branches when locating peer collections and preparation.
Protocol's `readWorkflowInvocationMembersV1` owns structural recovery for
the round projector, Action retry binding and the durable coordinator's
slot/member reads. Action binding
resolves superseded ancestors to their current physical slots before selecting
the requested logical Action attempt, preserving exact Run, Action and envelope
binding and fresh typed Session authorization. A replacement
parent inherits its predecessor's nearest unreplaced slots through
`previousAttemptRecordId`; newer and skipped slots mask older ones. A
root replacement updates the checkpoint's `rootRecordId` in the same recovery
write. `readWorkflowInvocationRootV1` verifies root predecessor correspondence
for both binding and the durable coordinator. A retained checkpoint pointing to
a superseded root uses the existing newest-member selector with explicit
`parentRecordId: null` and `memberOrdinal: '0'`; omitted parent selection still
means Run history, and cursors distinguish the two. The selector opens one
root body and then only its exact predecessor chain. Binding walks
current slots, including inherited Actions whose physical parents remain in
history. `readWorkflowCurrentInvocationAncestryV1` owns that correspondence for
both binding and recovery eligibility. Recovery derives causal parents from
the selected ancestry, so an inherited child can fail and retry after a root
or intermediate parent replacement without replaying completed effects.
Physical parent ids remain unchanged in authenticated stored envelopes.
The durable coordinator uses that checkpoint root for control and
member reads; the original-root list projection does not replace it. Independent
retry stops at a healthy ancestor, while a fail-stop group retains its complete
causal closure and eligibility checks. Completed
descendants survive a replaced parent, while skipped and superseded children
contribute no round outcomes. Recovery ancestry is read in batches, and unavailable
ancestry or incomplete declared collection membership fails closed rather than
reporting that everyone passed.

The Agent/MCP catalog derives the direct `workflow_run_start`,
`workflow_run_get`, `workflow_run_wait`, and `workflow_run_cancel` tools from
those same Action bindings. All other Workflow operations remain discoverable
through generic Action discovery/execution, with the same policy and errors.

Development Plan review recovery compares the child Run's authenticated
`authoredDefinition` from `workflow.run.get` with the held proposal through
`matchesWorkflowAcceptedDefinitionV1`, the same normalized source comparison
used by start rejoin. A different earlier proposal is disclosed instead of
attached to Use; running the new proposal uses its own derived admission id
through the existing seeded editor. The Account review owner also refuses a
`run_started` follow-up whose child's authored definition differs from the
accepted review value. The materialized execution definition remains a separate
read projection, and no second proposal store or admission transaction is added.

In development, Session MCP Account Actions use the existing authenticated
`/agent-runtime/session/services/v1` channel to their own daemon. Account
credentials remain with the daemon's credentialed Action executor. The daemon
admits a Session caller, never a host caller, and applies Agent policy and
approval rules. Approval replay preserves that caller and its original admitted
depth facts while rechecking current Session authority and Account policy.
The host-owned turn witness supplies admission facts; missing depth refuses
depth-dependent Actions rather than assuming zero. Missing daemon authority,
including a daemonless restricted runner, returns typed `target_unavailable`.
An uncertain dispatched outcome is not automatically retried.

Current 0.3 development source routes marked Agent `happier tools` and friendly
Action commands on POSIX through the host-private Session MCP client before any stored
Account credential read or local Account executor. `startHappyServer` owns
authenticated local transport and retirement. Cross-UID Linux Sessions and the
native isolation probe place their private socket directories under `/tmp`,
independent of a custodian-private `TMPDIR`. The existing ACL admits only the
selected shared Agent or member UID to that Session leaf and socket; the Session
bearer and tool authority remain unchanged. No custodian ancestor permissions or
daemon group membership are widened. Every host-owned local MCP listener has a
per-endpoint bearer (`mcp/runtime/localMcpBearer.ts`, timing-safe). The Session
MCP Unix socket admits a connection once, by that bearer (out-of-tree consumers
such as plugin services, which receive it in memory) or by the kernel peer proof
below for this Session's Agent tree. The context the Agent can read
(`HAPPIER_SESSION_MCP_CONTEXT_FILE` and isolated launch material, both written
through `agentVisibleSessionMcpContext`) names the socket only, so an Agent's
shell context carries no Session MCP bearer. In current 0.3 development, each
local Agent relay receives its own bridge registration's bearer only in its MCP
client config env (`HAPPIER_SESSION_MCP_BEARER`). Codex supplies that config in
the app-server's `thread/start`, `thread/resume`, and `thread/fork` requests.
Restricted launches apply the native confinement policy at process startup and
bind the allowed MCP servers on the thread. The bearer selects the parent or
Run's exact catalog when both bridges belong to the same Session holder.
An Agent shell whose native sandbox disables network access cannot reach the
Session MCP socket when that policy blocks local connections. Use the Agent's
native Happier tool to run the same Action in that Session.
Anonymous peer proof still refuses ambiguous registrations. The Session message writer
(`buildOutboundSessionMessagePayload`) redacts each live registration bearer by
exact value before storage. On Windows the Agent's own tools use the 127.0.0.1
endpoint, which stays bearer-only. A command in the Agent's shell uses a named
pipe with a random name per host endpoint (`pipePath` in the same context), opened through
`utils/ipc/ownerOnlyLocalEndpoint.ts`: only the same Windows user can open it,
and its native relay proves the caller's process. If the pipe can't start, the
Session runs on without it and such a command is refused; it never uses the
person's stored sign-in. Placed Sessions retain their target holder transport
and receive no Machine endpoint bearer. Their relay MCP config carries only
`HAPPIER_SESSION_MCP_REGISTRATION_ID`, the SHA-256 projection of that bridge's
registration bearer. This selects the registration within its hosted scope after
the target holder's peer admission; it grants no connection authority.
Plugin-hosted loopback MCP servers' bearers
ride only the private remote-bridge config written by the MCP materializer (its
path, not the bearer, is in the bridge's MCP config env), and the same transcript
redactor covers them while they are live. The session hook server
(`plugins/runtime/hooks/session/service.ts`, 127.0.0.1) is the same case: its two
secrets reach the Agent only as private secret files named by `--secret-file` in
its hook config, never the Agent environment, and the service registers them with
the transcript redactor until the hook server is disposed. The same redactor runs
once at the Agent-state commit (`ApiSessionClient.updateAgentState`), so permission
request arguments carrying an echoed secret are stored redacted too. No bearer
is logged.

A Session's launch secrets reach the same redactor in the process that writes its
transcript. For a daemon-spawned Session the daemon writes its launch redaction
lease (Profile saved secrets, Provider binding credentials, managed and
request-auth credentials materialized before spawn) into the runner's private
environment, never into the bootstrap file; the runner takes them out of its
environment and registers them before it starts the Agent.
A foreground Session registers secrets from its Profile, Connected Account and
Provider admissions, including material acquired for late or retained launches.
`beginSessionLaunchSecretRedaction`
(`plugins/runtime/providerBindings/runtimeDiagnosticRedaction.ts`) registers the
admitted values for diagnostics and the hosted Session's transcript. Provider
materialization supplies the acquired credential, its rendered forms and any
explicitly protected values. The Agent's owned environment keys govern launch
isolation. Public switches and headers keep their original text.

Agents launch the Session MCP as `happier-session-holder mcp-relay` (the shipped
holder binary; no Node bridge process per Session). The relay reads the
context file named by `HAPPIER_SESSION_MCP_CONTEXT_FILE` (and its registration's
bearer from `HAPPIER_SESSION_MCP_BEARER` when supplied), upgrades one HTTP/1.1
connection on the Session endpoint (`Upgrade: happier-mcp-relay`, the bearer when
present, the Agent's tool-name budget from `--tool-name-max-length`), then pipes MCP stdio
framing both ways. The host serves that connection in-process as one MCP session
(`mcp/runtime/sessionMcpRelayEndpoint.ts`): each request binds a fresh request
server for the current admitted catalog, as Streamable HTTP requests do, and
tool-name aliases resolve in the host (`mcp/bridges/forwardingMcpServer.ts`, also
used by the public `happier-mcp --url` bridge). On Unix the endpoint admits a
bearer-less relay or HTTP client (the `happier` CLI in the Agent's shell) only when its kernel-proven peer (SO_PEERCRED / LOCAL_PEERPID through the
process-custody helper) runs as the Session's Agent uid and is in the process group
of one of that Session's held Agents or descends from one of its holders or from a
managed process whose custody owner names the Session (an Agent server such as
OpenCode's, registered at its managed Exec spawn in `subprocess/supervision/sessionHolder.ts`)
(`mcp/runtime/sessionMcpAgentPeer.ts`), once per connection, so another
Session's Agent and a managed process no Session owns are refused. The Windows named pipe applies the same proof, with the Windows Job a holder or managed
process was started in as the counterpart of the process group; so a command whose own parent
has ended (a script started from a script in Git Bash) is still found. The Windows loopback
endpoint stays bearer-only. Relay memory
(Linux x64, static-pie): about 0.17 MiB USS / 0.33 MiB PSS per Session. Standard MCP source metadata is
handled by the existing tool-handler decoration owner and delegates selected
custom profiles to `resolveRunnerMcpServers` and its permission/currentness
adapters. Native advertisements remain separate from explicit custom discovery.
The development `happierToolsEnabled` MCP-selection field defaults to enabled
when absent. Strict CLI authoring uses `SessionMcpSelectionAuthoringV1Schema`;
stored V1 ingress remains tolerant. The existing capability-selection carrier,
spawn environment, metadata codec and coalescer preserve the field. The applied
baseline reader owns built-in delivery through startup and pending restarts.
`createHappierMcpBridge` omits native built-in advertisements when disabled;
the shared inventory and native-extension descriptor owners omit registrations,
including resource-backed `watch`, and prompt owners omit unavailable tool
guidance. A required local Session transport remains for independently selected
custom MCP tools and ordinary explicit CLI operations. Empty native inventory
still uses the existing MCP cache/custom dispatch owner. This changes delivery,
not Action authorization. Older 0.2.17 runners at
`a2c45c86804b24e60ac0b76146a3ef36dfcaa15b` ignore this field, so the opt-out
requires an updated target daemon as well as the initiating CLI.
Native-extension bridge launches now forward the current opaque Agent
environment. Generated POSIX shell commands no longer inject custodian Home/server
context. Windows retains the existing opt-in `home`/`full` shell context mode for
its current-user credentialed bridge; this does not enable Windows isolation.
Foreground and Session-owned Run preparation, opaque bridge environments,
recovery and awaited context cleanup have source integration coverage.
`publishAgentLaunchMaterials` atomically replaces only selected files through
the existing file publisher, preserving provider-created native state and
unchanged file identities. Shim exit cleanup removes only lease-transient
`files/` and the Session MCP context; the incumbent materializer retains native
home lifetime and currentness. Native launch wiring and actual guest containment
still need their remaining gates. Genuine
detached Pi Runs remain unchanged: supplied MCP servers only, with no owning
Session bridge. Existing non-isolated Windows transport and credentialed command
delivery remain separate compatibility paths; Windows isolation is unavailable.

The local HTTP owner now offers an SDK-issued MCP notification-session id while
retaining fresh request servers and catalogs. Its watch scope, not the subscribe
response, owns passive feeds; unsubscribe, notification-stream disconnect and
Session retirement release them. The Session-native Run adapter forwards the
existing snapshot sink to the canonical wait owner. Bound Session/Run watches
stay on that live host; a single-result daemon Action channel is not a watch
transport for other targets. Focused authenticated Unix HTTP coverage verifies
later updates, fresh reads, unsubscribe/disconnect cleanup and no idle feed reads;
broader package and loaded-native integration remain separate gates.

In 0.3 development source, Happier MCP input discovery and native Session tool
descriptors share `projectMcpToolInputJsonSchema`. It presents an object root
without root `oneOf`, `anyOf` or `allOf`, including Action-backed plugin tools.
Union fields stay at their existing argument paths, with only common required
fields; intersection requirements combine. This is provider-facing presentation:
the original Action/plugin schemas still validate calls strictly, including
variant correlations and unknown fields, and canonical dispatch still owns
normalization. String enums exceeding either 250 values or 15,000 combined
characters are advertised as strings with `action_spec_search` discovery guidance;
smaller enums remain inline. This applies recursively to input schema definitions
and nested fields without changing literal defaults or constants. Cyclic input
references are presented as unconstrained objects or arrays (preserving primitive
alternatives for recursive JSON values), with `action_spec_get` guidance. This
imposes no input depth limit; the original parser validates nested values.
Non-strict input discovery also caps expanded schema nesting at ten levels for
Meta: deeper subtrees become opaque objects with `action_spec_get` guidance.
Shared references remain compact; a shared subtree is cut to fit its deepest
advertised use. MCP output schemas and Action discovery schemas are unchanged.

Draft-7 positional tuple `items` are advertised as an item-schema union for xAI,
which accepts object or boolean `items`. References into tuple entries and their
additional-item schema follow the projected locations; literal data is unchanged.
The original parser retains positional and length validation. This projection
applies at the shared discovery owner, without a provider-specific sanitizer.
For Gemini function declarations, discovery omits non-string `enum` and `const`
constraints while retaining the original JSON types; Gemini's schema represents
[enum values as strings](https://googleapis.github.io/js-genai/release_docs/interfaces/types.Schema.html).
String choices remain advertised, and the original validator still enforces
boolean and numeric literals at call time.

The development definition family delegates to Protocol's
`createWorkflowDefinitionActions`; CLI Artifact transport is a host adapter,
not a second definition owner. Same-id create rejoins only matching normalized
definition and metadata, including after a lost response; different content
conflicts. Stored definitions are semantically validated before disclosure.
Create/update/edit may stamp the optional private `savedBy` field from the
host's Account and caller context; a matching create rejoin preserves the
original provenance. These source contracts do not certify the still-in-progress
UI Account adapter or all-daemons-offline controls.
Run admission always freezes the observed authorship in `source.savedBy` for a
saved source, using explicit null when its header has no author; accepted Runs
do not repair that fact by rereading the mutable definition.
Agent definition writes resolve selection and policy facts through the same
Protocol materializer without constructing a runnable snapshot or binding future
origin context and input-dependent loop limits. Run admission still binds and
validates them against the actual Run context before execution; saving an unbound
definition does not bypass Agent start policy.

Friendly Session commands resolve an ID, unambiguous prefix, or tag once at the
CLI transport boundary and pass the resulting exact Session ID to both Action
execution and presentation. A missing or ambiguous selector returns its typed
failure (including candidates where applicable); it is never retried against a
different Home, Session, Machine, or Run. A global `--server <saved-home>` (or
the documented explicit URL compatibility flags) selects the Home before
credentials and command dependencies are constructed. Action-derived commands
that support local selection also accept `--server-id <saved-home>`; both paths
resolve the same qualified Home identity, credentials, and endpoint as one tuple
for the invocation.

`createAccountServerActionDeps` makes that tuple structural: `serverId` and
`serverHttpBaseUrl` form one `AccountServerActionFixedHome` value that is either
wholly absent (follow the process default) or wholly present, and an incomplete
pair fails construction with `fixed_action_server_target_incomplete` rather than
combining one Home's identity with another Home's URL. Once an executor or
long-lived dependency (MCP servers, the daemon, a `--server-id` invocation) has
captured that pair, it keeps both halves for its whole lifetime: a later change
to the focused or active Home cannot retarget it, and a fixed URL never borrows
`configuration.activeServerId` after construction. A locally saved profile id is
routing identity only — external invocation authority still compares the explicit
`serverIdentityId`.

`--json` is CLI-owned and produces the standard single success/failure envelope
with a stable `kind` and `error.code`. `--` ends option parsing: later tokens
such as `--help` and `--json` are Action positional bytes, not CLI controls.
Shell completion is generated from the same admitted descriptors. Static paths,
flags, aliases, and enum choices therefore cannot drift from parsing; dynamic
choices use the canonical `action.options.resolve` Action and degrade to static
completion when authentication, connectivity, or the option source is absent.

Interactive CLI execution always supplies `present_user` authority explicitly;
it never inherits the executor's automation default. Discussion reads and Agent
posting remain usable by Account automation, while create, rename, archive,
restore, and personal read-state mutation are interactive UI/CLI operations.
Those interactive-only operations remain real user features but are omitted from
PAT/public-SDK and host-stamped plugin catalogs whose principals cannot satisfy
`present_user`.

In 0.3 development source, `cli/commandDescriptors.ts` owns static command
surfaces and their lazy handler references. The bundled-plugin generator
projects Action paths and bundled Agent/plugin command metadata from the same
canonical declarations into its data-only locator module. Root registration,
help and completion share the admission/collision owners; command execution
loads the implementation and Action field compiler only when needed.
`ACTION_CLI_ROOT_HELP` supplies the friendly Action-family help lines. Trusted
externally installed and bundled plugin commands retain the same Action-derived
field compiler and host authority, not a private parser or capability path.

Exact root `--version`/`-v` returns the invoked CLI's version without loading
configuration, credentials, schemas or command dispatch. Exact `--help`/`-h`
renders the shared static/bundled descriptors without loading command
implementations or executable plugins. With installed plugins, help reads the
current committed installation catalog and its already-admitted manifests through
the canonical installed-registry reader. It checks storage framing and revision
references, without rescanning source, revalidating whole manifests or activating
plugins. Missing admitted manifests contribute no executable-looking help entries;
the installation identity and unavailable diagnostic remain available to listings.
This is the existing admitted state, not a help cache or second stored projection.
Command invocation and activation retain their full canonical validation,
approval, source-custody and currentness checks.
Prefix options and real commands continue through normal bootstrap and dispatch.
Manager-family help and aliases use the same descriptor-owned help references,
including after prefix normalization in dispatch. Dedicated help text stays with
its command; Action help consumes generated models from the canonical field
compiler. Released JSON envelope spellings are pure presentation metadata shared
by execution and the help publisher, so rendering help does not load presentation
callbacks, executable catalogs or Agent runtimes.

An ordinary `hap_v1` API Token may cross the existing one-shot child/tmux
continuation. A compound `hapc_v1` credential contains process-local wrapping
material and is rejected before any child is spawned rather than reduced to its
bearer. Whole-Action protected transport remains an in-process SDK capability.

In 0.3 development, external MCP's generic `action_execute` accepts a
qualified contributed Action ID with an API token. It sends the contribution
identity and its input through `action.invoke`. Home admits the Action and
selected Machine under the token's grant. An admitted Action on the requester's
own Machine can use that installation's Connected Account purpose bindings for
the declared operation. The CLI uses the discovered schema to compile flags
and sends contributed input through the same invocation owner. JSON failures
carry that owner’s typed refusal.

Genuinely local, interactive, streaming and multi-step commands — authentication,
installation, daemon lifecycle, transcript follow, provider configuration — stay
dedicated. They are not turned into synthetic Actions.

Session input addressed to a Session-owned execution run is not a separate
command family: `happier send <session> <message> --run <run>` is the ordinary
send command with one optional destination, and `happier session run send` is a
deprecated compatibility argv alias over the same `session.message.send`
invocation and its result. Omitting `--run` constructs no recipient. The CLI runs
no capability preflight for a targeted send and never strips the recipient to
retry into the parent Session; the canonical Session-input owner returns the typed
refusal. Detached input through `execution.run.send` requires explicit
`sessionId: null`. The 0.3 development Side Question flow uses the same Action
with the exact Session id and `resume: true` after [promotion](runtime-core.md).

The refusals the CLI presents for a targeted send are the canonical admission
codes, not CLI inventions: `session_input_target_update_required` when this
server, this exact target Machine's `sessionInputAdmission` revision, or the
nested execution-run pending resource cannot carry the target (no row is
created), and `session_input_target_unavailable` when the daemon's Execution Run
registry positively proves the target cannot accept input. Both are members of
`SESSION_INPUT_ADMISSION_REJECTION_CODES_V1` and reach `--json` unchanged in
`error.code`. `--wait` on a targeted send observes only that admitted turn, so a
lost correlation surfaces the canonical `outcomeUnknown` result with its
`localId` retained instead of a codeless failure. See
[Pending delivery architecture](pending-delivery.md#execution-run-targets) for
the queued/blocked lifecycle behind those codes.

## Session child environment (0.3 development)

`finalizeSessionChildEnvironment` removes Stack-internal `HAPPIER_STACK_*`
configuration after environment overlays for daemon-spawned runners and
agent/tool children. A session's Stack commands therefore resolve their own
checkout instead of inheriting the daemon's repository, Stack home or Stack
name. The finalizer retains the rescue priority flag and the three documented
tool-tracing controls; launch owners explicitly supply the session process-kind
marker. Canonical session controls such as `HAPPIER_HOME_DIR` remain unchanged.
An explicitly configured `HAPPIER_STACK_REPO_DIR` still selects another checkout
when invoking Stack directly; the Stack launcher contract is unchanged.

## Automatic session-runner refresh (0.3 development)

Public runner status, model transitions and restart guards identify the executable
runner through `resolveTrackedSessionRunnerIdentity`: its PID, process birth and
command hash travel together. For a wrapper launch, V1 status and its V2 birth
witness describe the reported child, never the launcher paired with the child's
birth. Restart admission rechecks that executable witness through the final signal
boundary. The launcher retains separate physical custody: the tracking-map key,
restart reservation, completion/exit observation, remainder-tree root and signal
target still belong to its own PID and birth witness. A changed executable or
launcher refuses the restart before signalling; source-cutover guards use the
same executable identity. This is current 0.3 development behavior.

An npm update replaces the CLI files in place. Runner status and planned refresh
compare the CLI version the Session reported at its start with the version in
the installed `package.json`. A different version is stale; without a reported
version, npm runner currentness is unknown. The installed build ID remains
available to Session bridge authorization.

Connected Service switching retains the planned restart's closed refusal in
`diagnostics.restartRefusalReason` alongside the existing `restart_failed`
error. Manual switching, automatic generation application, unchanged-binding
rematerialization and the automatic restart fallback share this diagnostic
owner. An executable replacement reports `runner_identity_changed` with
`retryable: false`: the captured attempt cannot safely be replayed. The refusal
emits no signal and preserves the existing rollback of staged bindings.

`hdev daemon restart-session-runners --on-update on|off` changes the optional local
`restartSessionRunnersOnUpdate` setting through the existing locked settings writer,
without contacting the daemon. It defaults off. Once startup reattach and control
runtime composition finish, `startDaemon` invokes the session-control runtime's
nonblocking startup pass. That pass delegates `if_stale` and reason
`restart_session_runners_on_update_config` to the existing bulk/per-runner restart
owners, preserving exact process witnesses, Agent-runtime currentness, resume
eligibility and known turn custody. A runner that is busy, or whose work can't be
read, stays; the pass asks it again when it reports through the daemon's live-work
producer that its work is finished, once for each such report, until it has moved or
ended. This lives in memory only, without a timer. Missed notifications, including during daemon downtime, can leave activity
unobserved; this opt-in does not provide fresh runner-owned idle admission.

The planned signal primitive checks the daemon admission owner's shutdown state
after its awaited identity/activity probes. Bulk passes stop before the next
runner once shutdown begins. The existing shutdown spawn-drain budget also covers
pending refresh handoffs, including the interval after signal and before a spawn
awaiter exists. Restart reservations and the respawn owner's existing intended-cycle
state also cover connected-service restarts. Only the current intended respawn cycle
may complete before control-runtime disposal; a version handoff must match its exact
predecessor. Ordinary spawn/resume stays closed. Begin-marker
observations temporarily inhibit restarts without publishing rejected lifecycle
input into the turn queue; accepted terminal lifecycle precedes slow recovery cleanup.

The runner preserves a terminal transcript-follow refusal before launch, or a
typed `project_requester_credentials_unavailable` refusal, as exit 79.
The daemon treats that typed admission failure as terminal and leaves the Session
available for an explicit later Resume, rather than repeating the same failed
launch. In 0.3 development source, requester recovery preserves a transient Home
read failure as `project_requester_home_unavailable`. It retains exit 1 and the
existing restart/backoff policy; an unavailable Home cannot grant requester
authority or become a deterministic credential refusal. Follow loss after a binding became active remains an ordinary crash under
the existing restart/backoff policy. Other failures retain exit 1 and required
continuation refusals retain exit 78; all three remain nonzero direct-CLI exits.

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
- `serverUrl` is the canonical public Home URL used for first-contact key-challenge audience checks. `apiServerUrl` is the request transport: `HAPPIER_PUBLIC_SERVER_URL` selects the canonical URL, while `HAPPIER_LOCAL_SERVER_URL` selects a local/forwarded transport without changing that audience.
- In 0.3 development, a saved Home descriptor retains its application route across CLI restarts. Home target resolution and profile startup use the existing carrier policy, which prefers declared public ingress over a loopback endpoint. An explicit local/forwarded route still takes precedence; the profile id and canonical Home identity stay unchanged.
- For legacy URL-only terminal pairing, a verified reachable enrollment address is included in the web and mobile links when the configured canonical URL is loopback. Descriptor-based pairing carries its saved Home descriptor.
- In 0.3 development, `HAPPIER_LOCAL_SERVER_URL` and `HAPPIER_WEBAPP_URL` also override the selected saved profile when no canonical URL override is supplied. Daemon startup, reconnect and status consume those invocation endpoints without rewriting the saved Home identity or endpoints.
- In the 0.3 development stack, stack-scoped CLI invocations pass both URLs and reconcile the stack-stable active profile through `server set`, including on a fresh CLI home. The wrapper verifies the persisted profile before forwarding the requested command and fails closed if reconciliation did not apply.
- In 0.3 development, recovery-key sign-in can restore an exact saved Home profile after its canonical address moves. A Stack invocation can supply the new address and carrier for the existing profile. An ordinary install can learn the new address while the saved route still answers, then contacts the new address directly. Both paths verify the saved Home identity and the selected challenge origin before sending a proof. The authenticated Home descriptor updates the existing profile after sign-in, preserving its scope. A kept-Machine re-pair uses the registration in that scope.
- Recovery-key login failures retain the originating error code and operation phase (plus HTTP status when present). The CLI writes a local-only, redacted error diagnostic; attached HTTP bodies and credentials are never serialized into that diagnostic.
- `HAPPIER_VARIANT` and `HAPPIER_EXPERIMENTAL` control behavior.
- In 0.3 development source, the Machine’s `resourcesPolicyV1.guard.keepAwake` selects `off`, `on`, `on_power` or `while_working`, with `on` the default. The daemon owns the system inhibitor and lets the display sleep. macOS uses `caffeinate`, Linux uses logind’s stdin-bound `systemd-inhibit` where available, and Windows uses the shipped helper. On power follows the platform AC fact even with monitoring Off. Unknown power releases the hold. While working follows the aggregate managed activity decision, including incomplete coverage, until the inventory proves the Machine idle. macOS enforces its AC-only behavior in the OS. Closing the lid follows the OS. Daemon shutdown or pipe closure releases the inhibitor.
- Keep-awake reconciliation follows policy changes, AC changes in On power, and aggregate demand edges in While working. The native holder publishes readiness and release. While working observes the existing producer groups and needs no periodic reads or retries.
- The same development-source resources document owns the full Guard policy. The daemon's Guard composition shares the existing minute sampler, live-work inventory, native ownership verdicts and parked-watch primitive. Guard Activity is a local 30-day append-only journal; only committed guard-kind effects light the shared automatic-action indicator. Activity-only pages and widgets use `daemon.guard.activity.watch` through the shared subscription store, scoped by Home, Account, Machine, range and filter, without Guard preview, sampler or census demand. The log's projection revision changes only after committed appends, including Undo outside Today's displayed rows. Range filtering uses the current query time, but midnight, expiry and a future-dated row becoming visible do not republish an otherwise unchanged journal. The numeric cursor carries no receipt timestamp. A successful Session start consults Activity only when that Session carries an existing Guard stopped/requested marker; failed-wake receipts and replacement-before-stop-receipt recovery remain owned by the same restoration observer, not a launch gate. Undo invokes the receipt's original Action with fresh admission and that Action's approval policy. Recipient views expose their own work totals and Activity, plus counts for other work; withheld or unavailable left-behind sizes are `null`, not measured zero. Guard row identity and its Process Action ref use the same native `processRef` encoding. The visual Guard tab and composed loaded-daemon certification are separate integration work.
- In Linux development source, Guard estimates a Session's releasable memory from the proportional set size (PSS) of its birth-matched owned processes. A provider and its holder belong to the Session when their marker identifies a live logical Session on the shared host, or a managed server which the managed-service records say that Session started. The host process stays under daemon custody. Guard reads `smaps_rollup` only for those selected process generations and omits the Session from the memory ladder if any member's PSS is unavailable. After stopping a hosted Session, Guard verifies the exact Session custody ended while the shared host can continue serving other Sessions.
- Automatic memory Guard observes accepted minute records and meaningful policy/owner changes; another surface's live demand does not accelerate candidate reads. Unrelated inventory edges can retire an auxiliary plan read without vetoing due memory admission, which still checks current policy and fresh target-specific identity, eligibility, pressure and sustain. Post-action verification uses the next eligible sample. If sampling stops during cooldown, Guard records the confirmed stop with its memory measurement unavailable. Auxiliary policies use the sampler's minute frontiers and reporting-state edges, including failed-reader retries; cheap Guard-state refresh remains on every completed tick. A viewed ladder consumes the sampler's summary cadence without inheriting a simultaneous Overview's two-second clock.
- After an awaited stop notice, the Session actuator performs the final exact-runner admission rather than re-reading every Session first. It pins the captured native root across same-object runner promotion or replacement and retains fresh draft, work and resume checks. Ceiling enforcement reads eligibility once after its notice and notification settle; PTY closing similarly leaves final native foreground, activity and policy admission with the captured terminal owner. Initial planning's conservative unknown-work veto is unchanged.
- Development-source idle Session, left-behind, Session ceiling and idle-terminal rules share that same Guard loop and earliest deadline. Session stop requires current draft, subagent, question and resume eligibility plus an acknowledged runner marker; next-message activation remains the existing activation owner's decision. Left-behind grace consumes the Processes owner's confirmed identities and cleanup Action, including its original Account approval. Linux Session ceilings use `MemoryHigh`, not `MemoryMax`; live enforcement requires a canonical Session-scope containment verdict, never an arbitrary runner cgroup. The root owner joins retained physical launch custody to the exact runner generation and observed native containment, including fresh launches whose unit name does not encode the accepted Session ID; Guard consumes that verdict without reclassifying the unit name. macOS and Windows expose an unavailable reason. Plain terminals have no count eviction or background reaper: the Off-by-default rule closes through the PTY owner, preserves its left-behind retirement, and records Activity without lighting the Guard-acted dot. Missing native foreground or authenticated notification facts prevent a commanded-terminal close.
  Near-ceiling notices carry the observed usage and actually applied limit from
  that existing ceiling owner. Preview-disabled notifications omit those
  measurements from both the message body and routing payload.
- The development-source service rung stops only Project services with captured Stop/Start again, no client connection observed on any listener throughout the sustain window, and no working Session in the same workspace according to that inventory (unknown is busy). Session-plugin services are excluded; stopping their idle Session ends its services and the Session wakes on its next message.

### Simulator device pools (0.3 development)

The Devices role admits executable `devicePools` registrations with
`partOf: 'devices'`. `machineRoles` still declares role metadata. The pool
runtime port is private to the daemon. The composed simulator adapter discovers
eligible pools on picker demand and qualifies their resource IDs with the
installation and contribution identity. Listed device operations use the
producing adapter. Explicit local operations on unlisted devices still go to
the corresponding native tool owner.

The existing personal simulator relay admits pool attachment for the signed
requester. The attachment gives the capture and input owners their live
source. Closing a stream or failing after allocation releases that allocation
through the provider. The existing typed failure projection redacts provider
diagnostics before returning them. Provider expiry handles an allocation left
by a daemon crash.

### Account-managed MCP configuration

In 0.3 development source, Account-managed MCP definitions and reach rules share
`@happier/account/mcp/v1/catalog` and one row revision. The
[Protocol catalog owner](../packages/protocol/src/mcp/servers/serverCatalogV1.ts)
owns admission and semantic mutations; the CLI `mcpServerStore`/`hydrateMcpServerCatalog`
and UI `apiMcpServerCatalog` consume that same contract. This Account row is
distinct from the daemon's executable plugin-contribution catalog.

Package-backed stdio MCP launches use the shared managed-tools normalizer and
may prepare the pinned pnpm prerequisite on first use. In 0.3 development,
managed pnpm download failures are scoped to the affected server: non-strict launches omit
that server and publish its typed failure in the Session capability notice;
strict MCP mode refuses startup with the server name and the original download
failure code. Unrelated materialization errors still propagate. Acquisition is
not retried in a loop. Existing managed pnpm or a valid explicit override needs
no network request.

Creator-reviewed ephemeral runner material requires the complete admitted server
selection. That path delegates to strict materialization and retains the same
typed refusal, even when ordinary Account MCP profiles are non-strict.

Current development definitions use the neutral
`valueRefs/valueRefV1.ts` owner for literals, personal or qualified shared Saved
Secrets, and single-pass templates. Only used template variables resolve;
rendered secret bytes are never reinterpreted as templates. Base working folders
select the Session folder or an explicit path; per-Machine overrides configure
values and an explicit folder, never enablement. Resolved env values stay in
private launcher files, not Agent configuration. Remote bridge env is applied
at process startup, while headers stay in its private configuration file.
A person's own native Session and Execution Run inherit what they exported on the
Machine, so native MCP children retain the host's additional trust roots and tool
installation paths. Explicit launch values and unsets still win. Happier's own
controls are not inherited, and work that anybody else starts never receives the
owner's exported values; see [Launch environment](runtime-core.md#launch-environment).

The `mcp servers` command tree and help are compiled from Action specs. Add
stamps an entry and uses the observed catalog revision before invoking the same
create Action as the UI. The 0.2 `add --name --transport --command --arg`,
`detect --provider --dir`, and `list --dir` spellings remain terminal adapters:
flag-looking argument values stay literal, Detect invokes `mcp.found.list`, and
List still reads the Account catalog independently of the accepted directory.
Project-scoped detection rows can report the absolute root that provided the
configuration. Found adoption uses it with the source Machine for each new
server's default Reach in the catalog mutation. Older rows with project scope
and no root start with empty Reach. Explicit destination rules take precedence.
The adapters do not write Settings or probe servers themselves; `mcp serve`
remains the handwritten runtime entry point. The retired `mcp.servers.probe`
Action and `mcp.servers` feature gate are absent from current development source.

For explicit Home selection, `mcp serve` uses the runtime origin chosen by
`configuration/serverSelection.ts#resolveServerProfileApiUrl`, also consumed by
CLI selection application and daemon Home transport. A saved `localServerUrl`
can reach the Home through a forward when the profile's server URL matches the
descriptor's canonical URL; it changes neither the descriptor nor the credential
audience. For identity-bound profiles, MCP observes Home identity anonymously at
that runtime origin before reading credentials, and refuses missing or mismatched
identity.

`mcp.servers.test` has one daemon pipeline; the retained CLI spelling dispatches
the compiled Action instead of running a second probe. A saved-server Test
captures the row revision, initializes and lists all tool pages through the MCP
SDK, then writes metadata and per-tool token estimates through the catalog CAS.
The remote stdio bridge accepts initialization after connecting upstream, then
forwards each `tools/list` request and cursor instead of discovering every tool
before initialization. It preserves upstream pages, server identity, version
and instructions; the probe follows `nextCursor` until discovery is complete.
A conflict is reported, not retried against newer configuration. Draft Tests do
not persist snapshots. OAuth Tests borrow the daemon's existing request-auth
issuer with the captured Account and RPC lifetime, without fabricating a parent
Session. The Test awaits capability retirement and private configuration cleanup
before returning, including on materialization or probe failure. Diagnostics use the existing bounded stderr and Saved
Secret redaction owners; a wrapped stdio spawn failure retains its typed runtime
diagnostic. `mcp.servers.tools.list` reads the checked snapshot without launching
a server; unchecked cost is unknown (`null`), not zero. Per-Agent control/loading
facts come from the target Machine's admitted plugin projection; absent control
declarations remain unproven, not guessed as host approval.

`mcp.servers.tools.set` patches server defaults and named tool overrides through
the same CAS owner. `inherit` removes an override; its returned `previous` patch
supports Undo without replacing unrelated overrides. The compiled CLI adapter
supports `mcp servers tools <name>`, `<name> set <tool> off|ask|allow|inherit`,
and `<name> default ask|read-only|all`; id matches take precedence over names.
The list-to-change flow retains its captured Home and Account. Approval is declared on
the Action spec: reversible present-user UI changes are direct, while Agent,
CLI and MCP callers ask by default. The pure per-tool resolver owns decisions;
with an admitted current Account-domain context, known MCP identities are checked before broad session grants and again when a
pending request is answered. The SDK carries typed `mcpToolPolicy` beside
`mcpServers`; host-controlled Agents never receive native Allow projections.
In 0.3 development, an interactive MCP request for an admitted wire key waits
for its captured catalog owner's existing admission when the catalog is loading
or not yet observed, then resolves against the newly published snapshot. The
foreground Account adapter joins or demands the existing hydrator; completed
unavailable reads do not start a retry. A failed admission, missing current
catalog authority or absent Account server row leaves the request unresolved.
In the default permission mode it asks
without a catalog identity for Always allow, rather than turning a missing catalog
read into an automatic denial. Independent role, causal and tool restrictions
still apply. A later request resolves against the recovered catalog normally.
Captured foreign Session/Run reads publish their admitted MCP row through the
existing invocation operation context, without replacing the focused Account.
The Session's authenticated Account-change socket, reconnect cursor callbacks,
and the daemon's existing MCP row-change branch demand that same owner; the
captured credential lifetime and identity map stay paired. Ordinary CLI Sessions
bootstrap Active state in their own child process and retain that scope/lifetime
adapter rather than borrowing a replacement Account. MCP publication does not
invent a scalar Settings version change or a second catalog cache.
First-party Agent leaves are a later integration unit. Native detached-Run leaves must
prove actual revocation before declaring native approval; these additions alone
do not certify that later leaf contract.

Kilo's ACP leaf resolves a native MCP alias only when its injected server key
is unambiguous and its tool suffix preserves the raw identity. A sanitized
underscore may stand for a raw underscore or a replaced character, so such
aliases (including `file.read` and `file_read`) are cancelled before policy
lookup or tool execution. A birth tool-policy projection is not a complete
identity catalog. Built-in Happier spellings remain with the Action owner.

The stored `bindings` array holds rules; configuration overrides live on each
server's `configOverrides`. Configuration saves preserve reach rules. The shared
[reach owner](../packages/protocol/src/reach/resolveReachV1.ts) resolves Agent-qualified
rules before general rules, then workspace, project, machine and Everywhere
specificity within that Agent scope. Session overrides are applied afterwards
by [the capability resolver](../packages/protocol/src/reach/resolveSessionCapabilitiesV1.ts).
Workspace comparisons use the target-platform path owner; Windows paths ignore
case and comparisons keep separator boundaries without rewriting stored roots.

Project rules follow the Account Project across checkout roots and Machines.
The CLI's [session Project adapter](../apps/cli/src/workspaces/resolveSessionProjectKey.ts)
and the UI's [Session context reader](../apps/ui/sources/sync/ops/actions/readUiMemoryInheritedContext.ts)
use the shared [Session association owner](../packages/protocol/src/workspaces/workspaceRefResolutionV1.ts)
to resolve the Account WorkspaceRef used by Project context and Memory. A directory-only Session or preview selects the
unique exact checkout on its Machine and canonical Home identity; it does not
infer a Project by containing-folder prefixes. An explicit workspace id must
still agree with that checkout and any explicit Project id. A fresh Session's
directory intent is sufficient: association is derived from those Account rows,
not a second persisted birth marker. The same holds right after a move: the start drops the old checkout's stamp,
so the folder it starts in decides, although Home's Project key is still that of the folder it left until the new
checkout is registered. In 0.3 development, Save as decision uses
that same Project context before falling back to Account Memory.
Reach asks for this association only when a
receivable item has a Project rule. An unavailable association remains
`project_association_unavailable`; it does not become an absent Project or an
Off decision. The existing MCP preview accepts an explicit `projectKey`, including
at the Machine level without a directory, through the same capability resolver.

`mcp.rules.set` is the rules mutation Action. The current user's reversible UI
changes are direct; Agent and CLI callers require approval by default through
the shared Action policy. The Action returns previous rules for ordinary Undo.
Every create path uses the shared create-reach owner, which defaults new MCP
servers to Everywhere On. Retained 0.2 bindings keep their rules and effective
configuration: the transfer folds Everywhere overrides into the base and adds
compensating configuration overrides for narrower bindings.

Current 0.3 launch, execution-run, workflow, Automation, ephemeral-runner and UI
draft carriers use one `capabilitySelection: { mcp?, skills? }` value. The
selection owner admits each kind and applies exclusions before inclusions; a
skill's native name exclusion remains case-sensitive. Released MCP-only carrier
spellings are folded at their retained ingress boundaries, with an explicitly
present current carrier taking precedence. Invalid current input does not fall
back to a valid legacy value. The released MCP preview RPC retains its old
`selection` input, while current callers supply `capabilitySelection` to the same
resolver. The generic `sessions.spawn.capabilities.preview` Action reads that
producer's safe MCP item projection and the resolved skill plan. An omitted
directory means Machine-level reach and Agent user-root scanning; an explicit
Project remains applicable without a directory. The released MCP-only preview
Action projects the same producer and retains its response envelope.

`reach/sessionCapabilityMetadataV1.ts` owns desired selection and applied-baseline
metadata. Existing `mcpSelectionV1` and `mcpSelectionRestartRequiredV1` keys remain;
skills use `skillSelectionV1` and `skillSelectionRestartRequiredV1`. Active edits
retain the initial applied baseline until the desired selection returns to it or
a new process positively acknowledges that selection. Attaching to a preserved
Agent process does not clear either marker. If desired selection advances while
startup is acknowledging a captured configuration, that captured policy becomes
the applied baseline and the newer desired policy stays pending. Daemon-committed birth metadata uses
this same writer; child environment variables do not provide a second selection
writer. These are development-source contracts, not certification of the later
composed live capability journey. `session.capabilities.set` uses this codec
inside the fresh Session metadata tuple mutation, preserving runtime acknowledgments
and refusing intervening desired-selection edits. It returns the previous override
for Undo. `session.capabilities.get` reaches the Session's Machine
preview producer even when the Session is stopped. The compiled CLI declarations
provide `session capabilities <session> list|add|remove|reset` and `session preview`;
they share Action approval and execution with the app.

Persisted Account encryption mode admits Plain content or domain-bound
`account_mcp_catalog` ciphertext (43). Unavailable material, a mode mismatch or
an incomplete reference inventory supplies no runtime authority. The scalar
`mcpServersStrictMode` remains an Account Settings preference, not a second
definition catalog.

An inactive `mcpServersSettingsV1` source is transfer input only. Actual personal
SavedSecret references require canonical promotion before first-row admission
at a fresh Settings baseline; empty or literal-only MCP sources do not require
unrelated credential imports. Source cleanup preserves strict policy and uses
the existing typed history owner. Finite MCP operations and capability previews
return after current destination admission, including first-use activation;
Account hydration owns optional retained Settings/history cleanup. Capability
previews read skill rules through the same finite prompt-library reader and
prepare independent Artifact, plugin and native inventories concurrently within
the captured Account and caller lifetime. Account catalog admission and exact
Session reads overlap the read-only Artifact inventory. Selected preview skill
bodies use the Artifact owner's existing batch reader; Off items remain in the
complete header inventory. This path does not initialize or test MCP servers.
Active or deleted rows never reseed from the
retained root. Runtime readers use the admitted catalog and canonical materializer;
mode conversion preserves the complete admitted stored payload and envelope metadata.
These are development-source contracts, not completed package or live-stack certification.

In 0.3 development source, a host-stamped plugin invocation of
`session.spawn_new` may supply `attestedContext` with `externalPrincipalId` and
`sourceMessageId`. Other caller surfaces receive the typed
`session_attested_context_forbidden` refusal. The canonical creator commits
these birth facts in the private owner metadata before dispatching the runner;
they are not Machine spawn RPC fields or shared Session presentation. A
creation-key rejoin keeps the original facts, even when a later message caused
the retry. The shared metadata mutation owner rejects post-birth addition,
removal or replacement with `session_attested_context_read_only`.

Remote MCP headers can select `{ t: 'sessionAttested', field: 'externalPrincipalId' }`,
`sourceMessageId`, or `sessionId` through the same value-reference schema as
literals and Saved Secrets. The runtime materializer reads the actual Session
ID and protected metadata snapshot, never launch hints, environment templates,
or model tool arguments. Missing facts omit that header even in strict mode.
Portable preparation retains symbolic references until the runtime has its
Session identity; Session-less environment materialization cannot invent one.
This is a model-facing authority boundary, not isolation from trusted plugins,
the Account owner, or the operating-system user. The integrator must separately
authorize its credential to assert the originating principal.

In 0.3 development, unused-MCP Coach evidence follows the actual runtime
selection: `resolveRunnerMcpServers` captures the selected, materialized enabled
binding's catalog IDs and row revision. Claude's native SDK tool inventory and
successful, settled foreground stream witness per-binding invocation counts.
Missing or changing inventory, unlisted/ambiguous tool mapping or hidden delegated/task activity
cannot prove zero usage; other Agent boundaries without equivalent evidence
remain insufficient. Native schema sizes are not exposed and stay `null`.

The host correlates native names transiently, then commits strict
`mcp-binding-usage` events through the existing Session transcript owner.
Retained evidence contains only IDs, revisions, counts, optional sizes and the
witnessed window, not server names, configuration or tool arguments. It follows
the Session's existing mode-aware content protection, not plaintext accounting.
A partial transcript page never establishes complete query coverage. Coach
reports observed-unused bindings across complete windows of the latest witnessed
catalog revision; it does not infer token savings or causal overhead. Apply is
offered only for one matching, currently enabled rule at that same catalog
row revision. Apply uses `mcp.rules.set` for that server and place, and Undo
resends the previous rules returned by the same Action. MCP Undo follows the
ordinary rules Undo contract rather than retaining the retired binding-specific
enabled-state reversal receipt.

### One default channel per Happier home

In current 0.3 development, an explicit `HAPPIER_FIRST_PARTY_INSTALL_HOME` moves
this installation state together: payloads, shims, default-channel selection and
activation locks share that home. Private credentials and daemon state remain
under `HAPPIER_HOME_DIR`. Service installation and replacement preserve this
install-home input, so the existing updater and Agent tools
resolver continue to address the same public payload roots after a restart.

A Happier home has one default `happier` command and one default-following background service, and
both belong to the **default release channel** (`default-cli-release-channel.json`; the service runs
that channel's `~/.happier/bin/happier` shim). Installing another channel never takes the default:
`installVersionedPayload` keeps the recorded default channel (marker and `happier` shim) whenever that
channel's managed CLI is installed, and the installed channel only gets its own shim (`hprev`,
`hdev`). It becomes the default on a first install into an empty home, or when the user chose it
explicitly — the official installers' `self __install-payload --channel` passes
`selectAsDefaultReleaseChannel`, and `self release-channel use` switches it. So a desktop app's CLI
acquisition, a `self update` of another channel or any other second-channel install never changes
which CLI the user's terminal and the service run.

### One CLI update transaction (plan R13 f)

In unreleased 0.3, a provisioned guest's Update delegates to
`machines.managed.bootstrap.retry`, the same enrollment and payload-transfer owner
used by acquire and Retry install. Session-initiated Update retains the original
requester and cancellation across the answering app. Controllerless Retry uses
Home's retained controller context and the existing enrollment. The connected
Home's `capabilities.guestCli`
selects its source payload or signed release line and channel. A source Home can
opt in to exporting its producer archives; Create retains the advertised target
list and archive hashes in its existing admission, and Update/Retry captures a new
snapshot for its own operation. The guest verifies the selected archive hash before
extracting or running it. See [source guest payloads](binary-runtime.md#runtime-contract).
Missing Home payloads or transports without Home-payload transfer settle as
`guest_payload_missing`. When creation settles with a typed install failure
before allocation, its progress disclosure keeps that cause and the Action's
request ID. Explicit Retry install replaces a retained native-process
guest's payload before restarting its daemon; ordinary boot recovery only repairs
the retained boot configuration. The guest keeps its enrolled Machine identity.

`runManagedCliUpdate` (`packages/cli-common/src/firstPartyRuntime/runManagedCliUpdate.ts`) owns
release-channel CLI updates. `happier self update`, the desktop's
bootstrap `cli.update.v1` (`updateManagedLocalFirstPartyComponent`) and the daemon-hosted remote
`cli.update.v1` all run it, always from the version being replaced:

1. **One target version.** The ring's newest release (or `--to <exact version>`, tag
   `cli-v<version>`) is resolved once by the acquisition owner
   (`prepareFirstPartyComponentPayloadFromGitHubRelease`, every OS including Windows) and downloaded
   with its minisign-verified checksums; a version that does not belong to the ring is refused.
   Every later step is bound to that version. The transaction takes the two locks of step 3 before
   this download (admission, `onAdmitted`), so a concurrent update is refused before it downloads.
2. **Smoke.** The staged executable's `--version` must equal the target, or nothing is activated
   (`cli_update_smoke_failed`).
3. **Capture, reclaim superseded versions, then activate,** under two locks of the one lock owner
   (`withFirstPartyPayloadMutationLock.ts`, `proper-lockfile`): the install root's
   (`<installRoot>.mutation.lock`) and the home-wide activation lock
   (`<home>/first-party-activation.lock`), always in that order, because launchers (`<home>/bin`) and
   the default-channel record are shared by every channel. `installVersionedPayload` takes both for
   any component with launchers or the default-channel record. A busy lock is waited for within the
   owner's retry budget; an update still refused after it fails `cli_update_in_progress` and records
   nothing. A release that fails after the outcome is settled never changes it (reported through
   `onWarning`); a lock compromised during the transaction is still an error. The capture (`captureActivationStateForUpdate`, `restoreInstalledPayloadState.ts`)
   records the `current`/`previous` markers and the default-channel record, and moves every launcher
   the activation will rewrite into this transaction's own `<home>/bin/.update-rollback/<id>/`
   (renaming works on a running Windows `.exe` where deleting it does not). If moving one fails, the
   ones already moved are put back first. Nothing removes another transaction's set-aside entries.
4. **Restart and prove,** only when the service's own daemon was running before the update, through
   the CLI service owner (`service restart` run by the activated binary — its ownership wait is the
   budget); the owner must then report the target version. `last-update.json` says
   `pendingReconnect` meanwhile.
5. **Commit** (drop this transaction's set-aside launchers, prune to current + previous) **or
   recover:** restore everything captured, restart the previous binary and prove it, and only then
   report. Rollback happens only when activation or that local proof failed — never because the relay
   is unreachable. `rolledBack` means the previous daemon is back and proven (or none was running); a
   restore that failed, or a restored version whose service did not come back, is `failed` and says
   which. The desktop kind maps them to `cli_update_rolled_back` and `cli_update_failed`.
6. **Record every end** in `<installRoot>/last-update.json` (`CliUpdateLastResultSchema`) through its
   one non-throwing writer — failures before activation included (`targetVersion` is `null` only when
   no release could be resolved). A record that cannot be written never blocks recovery; it is
   reported on stderr.

In current development source, local and remote payload installation apply the same retention policy
before staging and after successful activation. An existing incoming version is preserved until
promotion verifies its immutable bytes. Retention keeps the named current and previous
versions (the update transaction uses the latter for rollback), without reserving an arbitrary
extra version when no previous version exists. POSIX deletion additionally requires a native
PID observation without a command referring to the immutable version root, plus a complete
`lsof` observation with no open files anywhere in the payload. Warnings about inaccessible mounts
outside the payload tree do not invalidate that observation; warnings affecting the tree or its
containing filesystem, unknown diagnostics and unavailable observations still retain candidates.
This also protects JavaScript
hosted by a separate Node payload after its module file closes. Open files, unavailable native
observations, or inconclusive results retain that version until a later install can
prove it unused. Local activation and remote pruning share this file-use rule; Windows retains
its existing locked-file deletion handling. No free-space estimate precedes staging, and native
ENOSPC still reports `remote_storage_full`. Failed uploads also attempt to remove their own
staging directory without the cancelled install signal; unreachable cleanup preserves the original
failure. Promotion and self-download retain their remote shell cleanup traps.

In current development source, admitted post-update service repair runs through the activated
managed CLI. It also runs when the doctor inventory finds an installed local relay on the updated
channel, even if the daemon needs no repair. Repair displays relay versions and asks before
updating a running stale relay. The diagnostic inventory identifies each relay by channel and scope
in its relay ID. The action and printed retry command use that channel and scope and preserve the
active server selection. A successful update ends the invoking guided repair walk, discarding its remaining
stale findings and pending plan and directing the user to rerun repair against the updated CLI. The service row
displays the same inventory version used by the report's findings; it does not override that value
with the independently gathered daemon snapshot.

**What recovery covers — and what it does not.** Recovery covers activation and restart failures this
process catches. It does not cover the updater itself being killed or the machine losing power
mid-transaction (a set-aside directory may then be the only copy of a launcher), and it does not
supervise the service manager beyond the one restart it performs.

The service restart policy is shared by the CLI and desktop update consumers through
`planServiceDaemonsRestartAfterCliUpdate`. The CLI observes the daemon owner before the update
(`planServiceDaemonRestartAfterUpdate`: the service serving this CLI's current server selection on
this channel, never a manual daemon or another channel's service), and observes other servers'
services of this home and ring through `planServiceDaemonsRestartAfterUpdate`: when
the update stops them (the Windows quiesce, in `self update` and the installer's `__install-payload`),
each one observed running under its own service comes back and is proven. Only the services the
update owns judge it — the default-following service and pinned services the desktop manages
(`managedBy: desktop`); a pinned service the user installed that does not come back is named on
stderr with the exact `--server` and `--instance` restart command and never rolls the update back.
Where nothing stops them, they move onto the installed CLI at their next start.

**Desktop-managed services (R15, 0.3 development).** Desktop setup and repair ask the CLI to mark the pinned service
they create for a Home (`HAPPIER_DAEMON_SERVICE_MANAGED_BY=desktop`, set only by the scoped setup
executor, honored only by `service install`, baked into the definition on every platform, kept by
every rewrite, stripped from session environments, and reported as `managedBy` by `service list
--json` and the service inventory). A Home's own pinned service that the user installed is never
marked. Removing a Home in Settings first runs `daemon.service.relay.disconnect.v1`
(`disconnectHappierHomeService`): it uninstalls that Home's desktop-managed pinned service through
`--server <id> service uninstall`, proves it is gone, never acquires a CLI, and leaves a user-owned
service in place. An unreadable inventory before uninstall asks before removing anyway, and so does a
command or verification failure once uninstall is attempted (`service_uninstall_failed`); that question
names the service left behind and the `service uninstall --ring` command that removes it. Every path that forgets a Home takes this one decision (`disconnectThisComputerBeforeForgettingHome`):
removing a Home (including the Personal Home's row) in Settings, and erasing the Personal Home —
there the erase owner (`useLocalRelayRuntimeControl.erasePersonalHomeData`) runs it after the person
confirmed the erase preview and before the task destroys any data, answering the erase "not
confirmed" when the person declined to go ahead after a failed uninstall or without an inventory. The desktop kind reads
the addressed Home's `daemon status --json` (scoped by `relayUrl`) once the CLI is known to be managed,
and proves `daemon.startedWithCliVersion` after `service restart`.

**Service login triggers and desktop attribution (0.3 development).** `service install
--autostart at-login|on-demand` changes the existing platform service's login trigger; it does not
create a second service or change the separate manual start/stop commands. Omitting the flag keeps
an installed preference, or uses the existing at-login default for a new terminal installation.
`--keep-disabled` still preserves a disabled service during repair rather than activating it.
`daemon status --json` reports `service.autostart` from platform enablement and triggers, or `null`
when the service is absent or the manager cannot be queried.
When the platform has yet to report installation after service takeover, `service.installed` can use
the expected service label from a daemon publication whose control listener answers authenticated `/ping`.
`service status` uses the evaluated daemon owner for both the displayed process and the JSON owner
metadata. A retired publication with a reused PID does not identify the daemon on this Home.
Windows user tasks use the invoking user's SID in both the principal and the logon trigger, with
`InteractiveToken` and `LeastPrivilege`; registration needs no password or all-users logon trigger.
On-demand tasks register no trigger and omit missed-start catch-up. The existing task namespace,
hidden PowerShell wrapper, service policy, and explicit Run lifecycle remain the same.

Status and start/restart resolve their expected launcher through the installer's canonical
`resolveDaemonServiceInstallRuntimeTarget` policy without acquiring a JavaScript runtime.
Explicit runtime paths take precedence. When a managed shim is available, start/restart refresh
an older version-pinned managed bootstrap
launcher to that shim. With no stable launcher available they retain the already-resolved runtime
target. Installed autostart, desktop attribution, relay configuration and Home carrier policy
continue through their existing preservation owners.

The desktop status task publishes `serviceAutostart` from one common-mode fact:
every desktop-managed service in this Happier home and ring, independent of the requested Home.
An unreadable inventory fails with `service_inventory_unavailable`, and an unknown/mixed mode yields `null`.
The shared `discoverHappierServices` owner supplies both the CLI's installed-service projection and
Home lifecycle discovery. It reports named Happier definition read failures, and on Windows it
enumerates Scheduler tasks even without a wrapper directory. A registered task with a missing
wrapper remains an installed candidate; failed task inspection requires a successful fresh listing
before disappearance can be inferred. A readable definition remains an installed repair target when
its Scheduler registration is absent.
Home disconnect refuses an unverified matching pin before uninstall; an installed candidate found
after uninstall also prevents the Home from being forgotten.
The requested Home does not redefine the global preference. Individual service modes remain in
the existing inventory entries. Successful service controls refresh the same row/status projection.
The status owner calls the shared `readDaemonServiceInventory`; there is no separate
`daemon.service.servers.v1` task. Pinned rows use the service definition's public URL (falling back
to its transport URL), so a Personal Home's local transport does not replace its saved identity.
Row actions share the executor's installation/authentication eligibility. A lifecycle command error
is settled only when its status reread proves the requested postcondition; otherwise it is reported.
CLI server-selection follow-up uses the same installed pin/default selector. The default daemon's
separate standby check still asks whether a pin is active before yielding its lifecycle lock.
`runningManagedServiceCount` counts running managed targets before relay-row dedupe, or is `null`
when a managed target cannot be read. A default and a pin on the same relay can both be stopped;
one visible row alone cannot prove that the app can see every affected machine/account's sessions.
The same full inventory supplies `managedServiceInstalled`: `true` when a managed target is
present, `false` only when complete inventory proves none, and `null` otherwise. Desktop Settings
consumes this fact rather than inferring global absence from serving rows, which can hide a managed
default behind a user-owned pin. Missing or malformed presence is unknown to the UI.
The existing `daemon.service.start.v1` task accepts
`onDemandOnly: true` for an unscoped app-open request. Its aggregate owner starts each stopped
managed on-demand service through the shared lifecycle kind, skips other targets, and succeeds
when none is eligible. Manual Start keeps its existing behavior.

Native tray rows accept an optional known `activeSessionCount`; missing facts make no session
claim. Incomplete rows cannot prove that no managed service runs. Electron's host holds Quit and
window close for the same `desktop_app_exit_requested` / `desktop_finish_shutdown` handoff,
with `menuBarSupported: false`; the shared web owner decides consent and aggregate stopping.
Electron retains its normal window for a keep-open answer and uses its existing process/Iroh
shutdown for final exit. Its evaluation target adds no tray or menu-bar lifecycle.

The native updater records `updater-relaunch.json` beside `tray-state.json` before installation,
including `fromVersion`. Startup consumes and deletes it before choosing window mode; only a
different running version overrides a login-started menu-bar launch. Failed installation clears
the marker and retains the downloaded update for retry. Native tray pointer activity shares the
existing 15-second admission throttle: with a window it emits `desktop_tray_refresh_requested`
with `trigger: 'tray-pointer'`; without one it refreshes native status. Service-action notices
remain separate from login/status notices and settle after a successful action on the same relay.

An install-only `HAPPIER_DAEMON_SERVICE_BUNDLE_ID` request must be a reverse-DNS identifier. The CLI
records it in the service definition for later preview, repair and lifecycle rewrites; launchd also
receives `AssociatedBundleIdentifiers`. Attribution applies to default-following and pinned services
independently of the `managedBy` ownership marker. Bundle, ownership and login-preference metadata
are stripped before launching daemon and session children. Desktop setup forwarding and the composed
live platform checks are separate integration gates; this CLI contract does not assert they ran.

**Windows.** `happier self update` stops the payload's processes before activation
(`quiesceInstalledCliWindowsPayloadOwners`). Its daemon stop omits `--kill-sessions` and its
force-stop omits `/T` to preserve runners. Windows service/task shutdown can still terminate
descendants; this is not a guarantee of session survival. The
desktop's `cli.update.v1` relies on the launcher move-aside and does not end sessions; it is
unverified on a real Windows host. Remote update is disabled on Windows (below).

In current development source (not yet released), self-update and direct `self __install-payload` CLI promotion reject
invocations below a Happier daemon or daemon-started session before downloads, locks, launcher
capture or service shutdown. The update owner uses the daemon's process census and ancestor traversal and
shared session-command classification to walk the calling process's ancestors. Run the update
from an independent terminal after saving work. Failure to inspect ancestry also refuses the
update without modifying the installation. `self update --help` and `-h` print help before update
dispatch. This prevents self-termination during quiescing; the recovery limits above still apply.

**K5 — per-machine update facts.** `readCliUpdateFacts` (`apps/cli/src/cli/runtime/update/cliUpdateFacts.ts`,
schema `CliUpdateFactsSchema` in `@happier-dev/protocol`, the same wire shape the 0.2 line publishes)
reports `currentVersion`, the ring-filtered cached `latestVersion`, `channel`, `installSource`
(`managed` only when the running executable is inside its ring's recorded install), `updateCommand`,
`canUpdateRemotely` and `lastUpdate`. Every daemon publishes it in its encrypted machine metadata as
`cliUpdate` on its first connect after start and again whenever `last-update.json` changes (the
daemon watches its install root; `watchLastCliUpdateResult`). The desktop's own status fact
(`readLocalCliUpdateFact`, the flat `cliUpdate` of `daemon.service.status.v1`) and every other
reader use the update-check cache's one ring-filtered reader (`readCachedCliUpdateState`,
`packages/cli-common/src/update`); `self check` is its only writer (`recordCliUpdateCheck`) and
doctor repair never writes it or calls npm itself.

The development Updates UI labels cached CLI release answers, with their channel when known.
Check for updates refreshes app and capability checks, not that cached lookup. A cached version
equal to or older than the running CLI therefore leaves latest-version status unknown; a known
newer cached release keeps the existing update action. Both desktop shared status and remote
metadata feed the same row builders; the local status does not currently report a channel.
The grouped popover uses that row presenter for a single cached unknown result, and manual-only
unknown rows remain visible on the Updates page with the producer's command and interruption
warning. Remote completion follows the changed outcome and running target version separately
from release freshness. After a successful install, `readCliUpdateFacts` publishes
`restartRequiredVersion` if the ring's active install marker matches that attempt and the daemon
still runs a different version. The remote Updates row shows that installed version and asks for
a restart on the machine. A daemon started on the target version omits the optional fact. Remote updates also use these facts for managed Windows CLI installs.

An explicit Updates check stays busy until the app check and every requested machine fact refresh settle. Helper update runs keep their running state through the canonical post-update capability refresh; Agent update settlement awaits the install-job owner’s existing inventory refresh. The local desktop CLI already holds its shared rereading state until status is published. Remote CLI admission remains distinct from completion: its row stays reconnecting until daemon-owned metadata reports the result and running version.


In current development UI, an explicit failed update remains failed even when the answering CLI
already reports the target version; equality settles only a reconnecting outcome. Retry still
follows the existing remote-capability decision. CLI actions show the existing session-reconnect
note by the item's machine identity, including this computer, on both the full Updates page and
the grouped popover. A grouped note describes only the CLI included in that row's action, not
unrelated updates on the machine.

In the current development UI, an explicit Update all or group press gives the already-discovered
plan to the shared in-memory update-action owner (`machineUpdateRuns`), scoped to its initiating
server and account. The Updates page and popover adopt its progress and Stop intent after navigation;
detail discovery remains lazy. Disjoint machine groups may run concurrently, but overlapping plans
cannot start a second batch. Stop prevents subsequent items without cancelling work already started.
The existing helper → agent → CLI order remains per machine, and all started branches settle before
the batch is released, including failures. This state is not persisted across app restarts.

Queued "this computer" CLI actions retain their planned task spec, server/account scope and machine
identity. Switching Home or account does not redirect the update, its original-Home status reread or
its completion attribution; the reread replaces shared status only while that initiating scope is
still active. Newly planned actions rebuild their context when the canonical Home snapshot changes,
including an endpoint refresh, while callbacks already queued retain their original context.

In the current development daemon, `tool.systemTasks` advertises `wait` alongside
its existing task methods. Consumers discover that method before starting an
operation that requires terminal completion; an older daemon without it is not
treated as a completion-capable executor. `wait` resolves the canonical task result.
Completion is kind-specific: a detached CLI update completes this task at updater
admission, whereas a Home runtime restart requires the reported runtime health
before settings reload. Losing the connection is not evidence that the runtime is up.
An invocation without an authored acknowledgement deadline uses the server's
existing caller-lifecycle forwarding policy (the Socket.IO platform maximum),
not the generic capability timeout. Authored finite invocation budgets and
capability discovery budgets retain their configured floor and ceiling. Waiting
observes the daemon's existing in-memory task settlement; it does not add task
cancellation, reconnect recovery or cross-daemon-restart persistence.

**Remote.** The daemon's `tool.systemTasks` capability lists `cli.update.v1` only when
`canUpdateRemotely` (presence = capability; older daemons never list it). The kind starts
`self update` detached from the daemon's own binary (output to `logs/cli-update-<ms>.log`) and answers
`{ started: true, currentVersion, channel, logPath }` only once the updater reported its admission on
its admission channel (`updaterAdmission.ts`, one JSON line). A refusal such as
`cli_update_in_progress` fails the task. The updater outlives the daemon restart. On Linux and
macOS it reports on fd 3 and survives through systemd's `KillMode=process` or launchd's
`AbandonProcessGroup`. On Windows the installer owns launcher hardlinks and copies by install
home and release ring. An older copy still reports its running version. Managed Windows
updates use the separate `Happier\happier-cli-remote-update` scheduled task with the same
`InteractiveToken` and `LeastPrivilege` principal as the daemon task. The updater writes admission
to a file and runs the existing `self update` ancestry, Session and service checks. If Windows cannot start the
task, for example when the service user is signed out, the App receives `cli_update_start_failed`
with the local update command. npm and Homebrew installs keep their package manager commands.

### Explicit-Home scope (desktop setup and "this computer")

Desktop setup, repair, `daemon.service.*` and `cli.update.v1` address one explicit Home, never the
terminal's active server (R10 D3). `packages/cli-common/src/systemTasks/executors/serverScope.ts` owns
the scope: `readLocalServerProfileScope` resolves the Home's saved profile read-only
(`server list --json`, which lists each profile's recorded `homeServerIdentityId`) — by identity
when the task names one, else the single profile on that URL; an ambiguous match fails
`server_profile_ambiguous`. In 0.3 development, saved-profile parsing and identity selection live in
`packages/cli-common/src/systemTasks/executors/serverProfileScope.ts` through
`readLocalServerProfileIdentity`. Browser enrollment consumes this pure reader; Node service scope
and disconnect use the same result before observing host services. The Node scope selects from the OS service
inventory: the Home's own pinned service if it exists, else the default-following service when it
already serves that Home, else a new pinned one. Commands then run as `--server <id>` with
`HAPPIER_DAEMON_SERVICE_TARGET_MODE`. Setup saves the profile with `server set --no-use` only after
proving the flag read-only from the CLI's own `server help` usage line; released 0.2 CLIs ignore
unknown flags, so without that proof setup fails `cli_capability_missing` before any write. A Home
whose profile was resolved is used as saved and never rewritten: the CLI's URL upsert only adopts
identity-free profiles (a URL-only write would save a second profile beside an identity-bearing
one), and an endpoint write would replace the Home's recorded canonical URL with the loopback URL
the app reaches it on. `server set --no-use` runs only for a Home with no profile yet. Its JSON
result includes the saved profile and `used: false`, with `active: null` when no profile is selected.
In the UI, `buildLocalDaemonServiceSystemTaskSpec` scopes every daemon task to the app's active server
(URL and identity) unless the caller names a Home (the Personal Home bootstrap names its own).
The scope is also the one context rule for inherited selectors (0.2 R13 a): `scopeHappierJsonExecutor`
drops `HAPPIER_ACTIVE_SERVER_ID`, `HAPPIER_DAEMON_LIFECYCLE_SCOPE_ID`, `HAPPIER_SERVER_URL`,
`HAPPIER_LOCAL_SERVER_URL`, `HAPPIER_PUBLIC_SERVER_URL` and `HAPPIER_WEBAPP_URL` from every scoped
command, so a stack-launched app pinned to another relay cannot put the Home's daemon state and lock
in that relay's lifecycle directory (`--server` alone replaces the URL/profile selectors but not the
lifecycle scope). The SSH enrollment approval (`auth approve --home-target-from-request-json`) already
binds its credentials to the Home target the request names.

During Personal Home signup closure, the installer captures its internal recovery
snapshot with the closed signup policy once the incumbent origin and loopback
binding match. Public backups require the running Home's signup policy to be closed.

In 0.3 development, local and SSH Home relay stores, CLI commands and bootstrap
tasks consume the cli-common relay-access selection owner. Native executables
resolve in the addressed host's environment.

Managed Personal Home installation runs the SQLite migration phase with the
updater's forward-recovery contract. Ordinary start and restart of an installed
Personal Home start the service with SQLite auto-migration disabled and require
a fresh startup receipt for the same Home identity and listener.
Packaged PostgreSQL, MySQL and PGlite migration deploys also require the
updater contract when an irreversible migration is pending. A release
migration already recorded as finished and not rolled back in the target
Prisma ledger needs no updater handoff.

SSH Personal Home setup and management use the installed remote CLI. The shared
installer reads that binary's root help before invoking a Home command. If the
selected release lacks the Home command, the task returns `remote_cli_update_required`.

The retained `secureAccess.tailscale.v1` native codec shares its Protocol
contract across bootstrap and UI. Current writers require an explicit Serve or
Funnel method. Only the incoming 0.2 native-task reader translates an omitted
method/target to local Serve; remove that translation when 0.2 native-task
interoperability is retired. It does not import legacy relay configuration.

In current 0.3 development, `home pair-device` also accepts an authenticated
URL-only profile retained from 0.2 or created by Stack auth seeding. The shared
terminal enrollment carrier verifies its selected HTTPS or loopback origin;
the authenticated features projection supplies the complete Home descriptor.
`serverProfiles.adoptServerProfileHomeConnectionDescriptor` persists it on that
same immutable profile before pairing starts. Public fallback observations,
inconsistent Home identities and existing advisory profiles cannot authorize
pairing. Stack seeding does not manufacture a descriptor or copy routing trust
from another Home.

Managed enrollment in 0.3 development extends this normal terminal ceremony.
The admitted Home, optional controller pair, intent revision, request and retained resource
are carried through protected guest stdin into normal Machine registration;
the server validates and links the managed row in that registration transaction.
The guest receives the ordinary terminal bearer (`terminal` kind,
`account_automation` authority), not a resource-restricted guest credential.
The existing pairing task asks for Account-wide automation approval. Managed
enrollment persists the credential only after registration succeeds; ordinary
pairing retains its existing path. Prepared SSH/native tasks share the live
system-task runner, so existing setup status/respond/cancel consumers retain
prompt and cancellation custody without a second installer or task controller.
SSH retains its single-process streaming ceremony. Native exec needs only a
buffered process result: finite normal `auth request` and `auth wait` share the
existing protected pending state. The request returns a non-secret profile id;
wait selects that exact profile without focusing it until successful enrollment.
Both lifetimes use the credential owner's same managed registration-before-save
policy and emit only non-secret bootstrap completion facts.

Creation progress in current 0.3 development uses the existing managed row and
Action operation. A bound `allocation` with its `resource` records allocation;
the shared native installer reports `bootstrapInstalled: true` through the
existing controller report owner after installation succeeds, before pairing.
Normal Machine registration writes `enrolledMachineId`. Reads and list
publications expose the same row facts. Missing `bootstrapInstalled` means
unknown; it does not prove installation failed. Rebuild clears the old
resource's installation fact. A bound, unenrolled row with no running creation
on the initiating device (and no active creation operation) is interrupted;
there is no durable paused state or separate progress channel. Daemon SSH
creation keeps its existing Action operation phases.

In current 0.3 development, ordinary `auth wait` success returns authentication
and Machine facts without the saved bearer. Default API-token creation output
contains token metadata only; the existing documented `--encryption` option
explicitly requests the one-time encryption-capable credential output. Use that
full credential with the SDK to act on your own Machine on an encrypted Account.
The daemon admits the request when it opens the Action frame with the installed
Account keys: the Account root, or the content key while the Account still waits
for a computer with an older version. Approved requests reopen their original frame. Session input on
someone else's Machine retains its separate, one-time Session transport.
Native email provisioning retains Account material locally and omits recovery keys
from both human and JSON success output. Authentication error presentation uses
the shared diagnostic redactor and excludes attached HTTP request/response
objects even under DEBUG. The short-lived terminal pairing challenge remains
part of the documented approval ceremony; it is not an issued Account bearer
or Account encryption material.

Stack's named-profile endpoint reconciliation refreshes an existing descriptor
through the requested HTTPS or loopback carrier using that profile's credential.
The authenticated Home publication supplies routing facts; the existing descriptor
adoption owner enforces the saved Home identity and revision. Public fallback
cannot refresh exact authority. The requested public URL may differ from the
Home's canonical URL, so URL equality is not an identity or publication check.

In the current 0.3 development UI, the system-task runner retains setup prompt answering after
navigation. Reopening adopts that run only for its initiating Home and account; an initially
identity-free Home uses the canonical saved-profile URL resolution, with ambiguous matches refused.
The same runner admits pending and running setup across Home, checklist and Settings, so a second
same-scope start adopts rather than launches another task. Enrollment owns cancellation on leave
and requests a non-adopting start; an existing setup is refused, never borrowed and cancelled.
Settings adopts the runner's activity; the local daemon owner retains only outcomes and post-success
inspection. Its status readback keeps the setup spec's original URL and backend identity (including an
originally absent identity), while publication checks the current Home's canonical profile
equivalence and account. Before pairing is sealed or posted, the explicit Home credential's token
subject must match the initiating account. A failed retained prompt continuation emits a default-on
diagnostic without prompt contents or credentials and remains retryable by its owner.

In the 0.3 development implementation, finite-output subprocess deadlines use
`packages/cli-common/src/process/execFileWithDeadline.ts`, including Bash argv RPC
and Herdr execution. An event-loop stall does not turn an already completed command
into a timeout; a deadline that actually interrupts the child remains a failure,
even if its SIGTERM handler exits successfully. Caller-owned cancellation and tree
termination hooks remain in effect. Bash argv stays literal and keeps its existing
uncapped output behavior.

## Machine processes (0.3 development)

These owners describe the current development build, not stable/preview availability
or a completed authenticated Processes journey. The daemon owns process evidence;
clients and Actions consume that evidence rather than classifying commands as ownership.

### Census and ownership

[`processes/census/processCensus.ts`](../apps/cli/src/processes/census/processCensus.ts)
owns asynchronous process observations for identity, Doctor, execution-run statistics,
terminal custody, session correlation and local-services inventory. Linux reads procfs
without spawning; macOS and Windows call the shipped native helper's `process-census`
subcommand. Shared reads coalesce only while in flight; identity-sensitive callers
request a fresh read. Persisted start witnesses retain their existing derivation, with
exact native generation evidence alongside them. Missing helpers, unreadable fields
and failed reads remain explicitly unavailable; there is no shell-listing fallback.
Private argv, paths and the narrow daemon-ownership environment projection are read
only for the daemon's OS principal.

On macOS, Session Resources and Happier process views keep targeted metric reads when
the OS refuses a process owned by another user. The helper reports a partial PID
observation, and the daemon keeps any previously proven generation as uncertain.
Only an actively watched All processes view permits the helper to use one inventory
read after that refusal.

Linux consumers select the optional observation fields they need. Local-service
inventory keeps the full principal, lineage and ownership table, while command
and cwd enrichment follows listener PIDs and their ancestors; it does not sample
unused CPU, memory or executable fields. Run-state, parent and birth probes read
only identity/state; Doctor requests command/ownership evidence and execution-run
telemetry requests memory/CPU. Procfs reads use an asynchronous file descriptor
and a small transfer buffer reused to EOF, including files larger than that buffer.
Successful process-local page-size observations are reused; command lines,
ownership environment, credentials and containment are observed anew. PID/start
equality does not make argv or the current exec environment immutable. Shared
captures coalesce only identical field and command-root demand. These changes
neither add a census timer nor alter the inventory/watch owners' cadence.

In 0.3 development, Local Services observes native listeners at the inventory
runtime's existing cadence while a consumer is subscribed. One cancellation-owned
`inventory.watch` request with `observationOnly: true` holds that demand across
the ordinary value-watch replies. Last-consumer departure or transport disconnect
releases it; real replies do not dispose and re-enroll declaration watches.
Machine declaration observation follows accepted Workspace roots and only the
directories of the declaration paths read by discovery. Retained Session paths
alone never admit recursive observation, including home, filesystem-root and
cache paths. A successful scoped package-discovery read admits only requested roots
inside a current accepted project Workspace to the existing package traversal.
A Session ancestor does not inherit its child project's watch scope. Admitted scope identities
survive an inactive interval, but their native watches do not. The updated 0.3 UI
and daemon load together for the optional observation-only request field.
Inventory does not probe
every listener's HTTP protocol or page title. Preview Open resolves the selected
listener under its caller's cancellation, without a separate probe timeout or
cross-request endpoint cache. Happier control endpoints remain excluded.

The Services launcher admits detected listeners only when the shared process
classifier recognizes a development server. Generic runtimes, agent CLIs, browsers
and SSH/tmux listeners do not become Services merely by opening a socket. Project
declarations and managed Services retain their own existing discovery and lifetime,
including URL-less workers. Raw listener inventory remains available to Processes,
Guard and Provider discovery. A failed Open retains the endpoint owner's typed
reason rather than replacing it with a generic unknown-scheme result.

An admitted guest Account's launcher read uses the existing Machine Service
disclosure owner to show only its own managed Workspace Services, including
their native control targets. This metadata read excludes the Machine owner's
listener inventory, declarations and private preview registrations. Credential
reads and Service control retain their own admission and approval paths. This
unreleased 0.3 correction needs the updated daemon; no wire format changes.

The first launcher read discovers its requested workspace roots. Later ordinary
reads project those admitted observations without repeating discovery. Explicit Machine scope discovers declared Services without
walking package trees or offering automatic package-script suggestions. Workspace
scope retains that checkout's package suggestions; declared package-script Services
and supervised occurrences remain visible at Machine scope. The feed owns this
scope policy for both fresh discovery and retained projections. Shared declaration
notifications still include Workspace package changes.
The feed retains admitted projections for native
publications and ordinary reads, without a discovery TTL. Mounted inventory subscriptions
attach declaration filesystem observers until their shared observation is cancelled;
the last viewer releases them. Each new observation reconciles edits made
while detached. Material replies re-arm value watches within that observation;
there is no periodic unchanged reply or renewal. Unrelated
file-content events perform no declaration discovery. Observation failure adds
an explicit warning while retaining native listener facts; a fresh attachment
reconciles and clears it. Managed starts and stops reproject supervisor facts.

The registry advances `generatedAt` and wakes that Machine's watch only for
material inventory or launcher changes; observation timestamps alone stay quiet.
Missing-listener transitions use the latest observation, not the last publication.
Action identity probes consume the existing fresh native observation stage;
neither their freshness proof nor discovery admission uses the material cursor.

[`processes/tree/processTree.ts`](../apps/cli/src/processes/tree/processTree.ts) owns
pure ancestor, descendant and containment queries over those rows, without per-hop
reads or a lineage-depth limit. Synchronous `cli-common/processInstance` lock
fingerprints retain their separate package/lock contract; they are not a process view.

[`daemon/processes/ownership/resolveProcessOwnership.ts`](../apps/cli/src/daemon/processes/ownership/resolveProcessOwnership.ts)
is the one process ownership decision-maker. The root projector reads existing Session,
terminal, service, Execution Run, sidecar and daemon-helper owners, not a new registry.
Local-services listener provenance consumes the same result; its socket discovery and
listener re-probe remain local-services responsibilities. Role classification and
command redaction are shared under `processes/classification` and `processes/redaction`.
Owned rows retain the classifier's catalog/tool `displayName` alongside the native
process name, role and generation reference. External rows retain their existing
name-only privacy boundary.
Ownership evidence records containment, parent chain, host marker and group/port hints,
each as met, not met or unavailable.

In current unreleased 0.3 source, admitted built-in Compose observations also feed
that same root projector through `readNativeContainerSources()`. The strict Process
owner's `container` arm retains the actual Home, Machine, service and full native
container identity; it is not a process marker or a new requester. Environment
witnesses have no requester. Their process rows require current Account read access
to the exact Home/Environment as well as current Machine admission, including for
the machine custodian. Each disclosure rechecks that authority, shared once across
the Environment's members, without retaining a permission fact or taking another
census. Workspace services retain their actual admitted requester attribution.

Owner totals sum each attributed member once; they are not cgroup/Job accounting totals.
CPU is the cumulative-time delta as a percentage of the whole machine and is absent
until a valid interval exists. Execution Run reads use the same counter-rate owner
as Processes, including its 120-second observation horizon; on-demand reads impose
no periodic cadence. Memory retains its OS kind: Linux resident bytes,
macOS footprint where available (otherwise resident, explicitly named), and Windows
private bytes. Unreadable values are unknown, not zero; shared pages may count in more
than one process's memory figure.

| Label | What it means |
|---|---|
| Proven | Live-owner attribution supported by native containment, an exact live-root chain or the admitted owner marker. |
| Likely | A live owner is suggested only by group/port evidence, not proven containment, chain or marker. |
| Left behind | Evidence points to an ended owner and the same process generation is confirmed in two observations at least 60 seconds apart. |
| Not Happier's | No Happier ownership evidence applies; this is not the result of a failed or unreadable observation. |

Unknown/unreadable evidence is a separate protected result, never a kill target.
The host-private [`HAPPIER_PROCESS_OWNER`](../apps/cli/src/processes/ownerTag.ts) marker
contains a version, Happier-home scope, owner kind and owner id. The host applies it
after native/Provider/plugin environment composition; plugins cannot replace it.
Children inherit it, including a Run-specific owner for Run execution. It is not sent
to clients or logged. A generic short-lived native-IO root without Run/service identity
belongs to Happier itself. An uncaptured detached descendant carrying only that shared
daemon marker remains Proven Happier's, not Left behind: its spawner's end is unknown.
Never sweep a shared daemon/session tag to clean up such work; its spawner's existing
abort/timeout owns automatic cleanup, and people can use the normal process Actions.

### Native containment

Linux's launch-spec builder gives supported roots systemd user scopes. Agent
Sessions and detached daemons use `happier-critical.slice`. Installed Linux user
services use that same slice. Finite native jobs use `happier-jobs.slice`.
Session and job scope names include the Happier-home scope and a unique launch
suffix. systemd collects those scopes when their last member exits.
Membership comes from the census cgroup path, not a persisted containment registry.
Unavailable user-manager/cgroup support is an unavailable fence, not fabricated proof.
macOS has no such fence and uses exact tree, marker and group/port evidence.

In unreleased 0.3, a finite daemon-owned managed service, such as a catalog
probe server, binds its Linux scope to the current daemon's exact scope in the
same Home. systemd ends that service when the daemon scope exits, including
after a hard kill. Session and independently retained services keep their
own lifecycle owners across daemon replacement.

In unreleased 0.3 source, a Stack command that runs on a Linux worker gets its scheduling
priority from `apps/stack/scripts/utils/proc/native_process_priority.sh`. A missing user
manager falls back to niceness; relative `nice` adjustments do not accumulate across
nested launches.

The Ubuntu provisioner's `resources` profile owns the existing user slice
definitions. Host toolchain onboarding runs it through a fresh SSH connection as
the final worker account, after any account change, separately from root package
installation. It reloads an available user manager even when noninteractive SSH
does not export an explicit bus address. Existing processes are not migrated.\nEffective CPU/I/O weights require the corresponding delegated cgroup controllers;\nmissing delegation does not refuse ordinary jobs or add per-payload weight probes.

On Ubuntu controller hosts, run `linux-ubuntu-provision.sh --profile=resources --controller`
as the Happier worker account with sudo. The provisioner persists `CPUWeight=50`
and `IOWeight=50` on that account's `user-<uid>.slice` in the system manager.
It also writes the existing `happier-jobs.slice` weights in the worker's user
manager. The full `happier` profile accepts the same controller option.


Native Compose attribution joins an admitted engine observation's PID and full
container ID to the same census's exact process birth and cgroup membership.
The Linux reader currently decodes cgroup v2. The root projector recognizes only
the complete ID at the documented cgroupfs `/docker/<longid>` or systemd
`/system.slice/docker-<longid>.scope` boundary, including descendants within that
fence ([Docker's primary contract](https://docs.docker.com/engine/containers/runmetrics/#find-the-cgroup-for-a-given-container)).
A PID alone, an ID prefix, an engine inspection on another host, Docker Desktop's
VM or an unsupported/unreadable cgroup supplies no host-process containment proof.
Native detail ancestry and classification stop at that proven fence rather than
disclosing host or another container's ancestors. This consumes the existing native
observation lifecycle and launch-discovery invalidation, not another Docker reader,
census, timer or publication stream. It does not establish P41 activated-resolved-
configuration attribution or freshness.

In 0.3 development, an available systemd user manager supplies the scope for
ordinary launches as well as Sessions with a memory ceiling, even if the jobs
slice lacks the provisioned governor policy. Manager observation is shared with
the ceiling capability; ordinary containment does not require its memory
controller. Unbounded launches add no memory properties. An explicit ceiling
adds `MemoryAccounting=yes` and the requested `MemoryHigh`, never `MemoryMax`,
and must be enforced before the target runs. Without a usable user manager,
ordinary launches can run uncontained. Agent Sessions and detached daemon starts
refuse to inherit the jobs slice. A detached daemon uses the critical slice whenever its
user manager is reachable, including before `MemoryLow` is provisioned. The memory
ceiling can still attach to pre-existing Session scopes in the jobs slice.
Only observed containment, chain and marker evidence authorizes attribution.
An explicit ceiling cannot silently become unbounded.
Accepted-spawn persistence still requires a fresh PID and process-start witness
before the launch can succeed.

Linux launch custody retains the exact physical scope name in the incumbent
in-memory tracked Session. A fresh launch can encode the launching Happier owner
before its runner reports a canonical Session ID. The canonical process-root
projector joins that captured name to the runner's exact PID/start witness, the
daemon's principal and its current census cgroup membership, then exposes
`containment: { kind: 'linux_unit', prefix }` for that Session. The prefix ends at
the captured unit, not an arbitrary parent cgroup; a failed migration or recycled
PID supplies no such verdict. Consumers use this verdict rather than requiring
the physical unit's encoded owner ID to equal the later Session ID. This is a
development-source contract, not a new Session identity or persisted scope map.

Windows session runners hold their own named Job handle; PTY Jobs are held by the
process owning the PTY host. The one-shot helper's `job-join` transfers custody into
that existing holder, with no extra keeper per Session or persisted handle registry.
Session Jobs omit `KILL_ON_JOB_CLOSE`, so restarting the daemon does not kill a Session
whose runner is still alive. Managed services and finite PTYs retain their existing
helper-held custody. Once a runner holder dies, the Job name can disappear while its
members live; owner-tag and captured-tree evidence then feed the same remainder and
Left-behind paths. Job absence is not evidence that all its former members exited.

#### Per-Session Agent holder (0.3 development source)

Long-lived Agent processes are started by a tiny native holder
(`happier-session-holder`, see [binary runtime](binary-runtime.md)) instead of
directly by the runner. The holder owns the Agent's stdio pipes and makes the
Agent the leader of its own process group; the runner talks to it over a
same-user local socket (Unix socket created 0600 in a 0700 `happier-h` directory
under the owner-only socket root described for the local Session RPC channel; on Windows a local named pipe with an
owner-only DACL that rejects remote clients). No network port is opened.
`happier-session-holder attach --socket <path>` bridges a holder to stdio for exec
channels and exits when the holder closes that connection.

- One placement decision: `resolveSessionProcessHolderLaunch`
  (`src/subprocess/supervision/sessionHolder.ts`) routes every placed Session Exec
  launch through the target, including managed services and finite helpers.
  `resolveAgentSessionHolderLaunch` retains the unplaced long-lived Agent holder
  qualification; ordinary unplaced helpers keep their local behavior. The Exec
  owner (`spawnAuthorizedHostExecLaunchForHost`), native Agent terminals, MCP stdio
  adapters and pre-launch probes consume this decision. Workspace shells and
  tools use the admitted holder workspace source. Host jobs, cgroups and
  service-output wrappers cannot replace target custody. A missing holder executable is the typed launch refusal
  `session_holder_unavailable`; there is no direct-spawn path. A Windows verbatim
  command line is passed with `serve --windows-verbatim` and appended unquoted.
- Terminal-mode Agents (the PTY terminal host, `terminal/pty/hostAdapter.ts`) are
  held the same way: the host adapter starts the Session's primary Agent through
  `resolveAgentSessionHolderLaunch` with `serve --pty <cols>x<rows>`, so the holder
  runs it as the session leader of a pseudo-terminal. Its terminal output is the
  `o` stream on the same outbox (replayed on reattach), input is `i`, and the
  primary client resizes it with `resize {cols, rows}` (no `stream`; workspace
  clients cannot). It stores `{role:'primary', terminal:'pty'}` as its adopt state,
  so the daemon spares it on a runner crash, and the respawned runner's host
  adapter adopts it through the same launch decision. On adopt the screen is
  rebuilt by a resize nudge (one row smaller, then back on the TUI's first redraw).
  In a placed Session this Agent is the target's primary holder at the placement's
  primary address (not a workspace-client stream). Windows (ConPTY) is not yet held:
  an unplaced Windows terminal Agent still runs on the in-runner node-pty provider.
- The PTY host's screen model is `@xterm/headless` (`terminal/pty/terminalScreen.ts`,
  scrollback 0, grapheme-cluster cell widths), loaded by the first PTY Session of a
  process. It is fed raw bytes and `capture()` resolves after everything written before
  it is parsed. Captures carry `styledText` (the visible rows with SGR attributes, the
  `capture-pane -p -e` shape), so style evidence such as Claude's dim placeholder works
  on this host too; submit verification keeps reading the plain text. The recorded Claude
  streams in `terminal/pty/__fixtures__/claude-tui/` pin its decisions to tmux's
  (`terminalScreen.claudeParity.test.ts`).
- One spawn owner: the ACP transport (`AcpBackend`) starts its Agent through
  `spawnSupervisedPluginProcess` like every Exec launch (detached POSIX group,
  stdout/stderr read by ACP and not retained by the supervisor), and Stop and
  recovery dispose that supervised handle instead of a separate tree kill.
- `SessionHolderChild` is a `ChildProcess` whose pipes run over the holder socket,
  so the process supervisor, protocol clients, Stop and tree termination are
  unchanged. Its `pid` is the Agent's pid for local holders; target process IDs
  never enter this Machine's process census or tree terminator.
- Replay: holder output frames carry a sequence number and stay in the holder until
  the runner acknowledges them; the runner acknowledges once the bytes left its
  stream buffers for their consumers, which hand Agent output to the Session's own
  durable outbox. While no runner is attached the holder stops reading the Agent
  (pipe backpressure). A new attachment replaces the previous connection and
  receives every unacknowledged frame; delivery is at-least-once only for frames
  delivered but not yet acknowledged when a runner died.
- State: a dropped channel is "state unknown, reattach" (`holderDisconnected`);
  only the holder's exit frame means the Agent exited. The one local exception is
  that the holder and the Agent are both observed gone.
- Target placement (container/sandbox, no daemon inside): a launch may carry a
  `SessionHolderTarget` (the target Machine provider's finite `exec` and its
  optional `stream` channel). `ensureManagedGuestSessionHolder`
  (`packages/cli-common/src/machines/managed/nativeBootstrap.ts`) places the static
  holder and the process-custody helper in `~/.happier/holder/<version>/` once,
  sha256-verified in the guest before promotion (Linux guests; the shared
  `probeManagedNativeGuestPlatform` picks the architecture). One `exec` starts
  `holder serve` detached (`nohup`, readiness through a private FIFO); every
  attachment is `holder attach` over the provider channel. This Machine's
  environment is never forwarded to the target. A target child has no local `pid`
  (`remoteAgentPid`); Stop goes through the holder (TERM to the Agent's group, KILL
  after the supervisor's grace). A dropped target channel reattaches once per live
  channel and replays under the ack rule; a channel that never reached the holder
  is reported, not retried. Holder stream processes (`spawnStream`, `O`/`E`/`X`
  frames per stream id) carry commands run next to the Agent, terminals (`pty`:
  a session-leader process on a new pseudo-terminal, `resize`) and change watches
  (`watch`: inotify, pushed JSON lines, new directories joined as they appear).
  The bootstrap's artifacts are the build's own target holders and helpers
  (`readSessionTargetHolderArtifacts`).
- Placing a Session on a managed target in 0.3 development source uses the
  daemon spawn option `managedTargetPlacement {managedId, workspaceRoot}`.
  - The controller daemon keeps custody and opens the channel after Home returns
    admission for the requester through the signed controller policy read.
    `openSessionTarget` allows `exec`, `putFile` and `stream` against that resource.
    Calling `exec` leaves a stopped target stopped.
    Dedicated enrollment uses the same guest user and home as managed Exec for
    holder placement, file delivery and channels. Other targets use their provider login.
  - Project workspace and Sync opens request the retained preset carrier in their
    exact signed target census. Home includes it for the selected installed
    controller after requester admission. The controller opens the same
    mode-tagged payload locally. Earlier 0.3 daemons omit the request and receive
    the structural response. The new open path requires a matching Home.
  - Every Session on one target runs as the same guest user and can reach the
    others' holder sockets and files. Home resolves ordinary target access from
    custody and current Machine grants, including Team grants. A requester
    outside controller custody can use a resource-bound target through its
    active committed Session. Relevant Home change events can withdraw open
    access, at which point the controller aborts the channels.
  - Lifetime: `prepareSessionTargetPlacement` (`daemon/spawn/`) registers the
    placement on the spawn's launch resource scope: a refused spawn ends it at once;
    a launched Session's placement ends when its runner has exited, also when a Stop
    retired the launch resources before signalling the runner (the runner stops its
    target Agents through their holders over the relay). "Runner exited" is decided by
    `observeSessionTargetRunnerExit`: a Session in the daemon's session host ends when
    the host ended that Session (`hostedSession.observed`; it has no process of its
    own), a runner process at its `exit`. The placement (`managedTargetPlacement`) is
    kept in the Session marker's respawn descriptor, so a daemon that reattaches the
    runner after a restart, or respawns it, knows the Session is placed: a crashed
    runner's held Agent is probed and spared or ended through the target. The runner
    records its relay address with its held primary Agent (`heldAgentsV1[].relaySocketPath`
    in the marker); a restarted daemon serves that relay again for each reattached placed
    runner (`createSparedHeldAgentCustody().restoreRelays` → `restoreSessionTargetRelay`:
    only an address of this Machine's holder directory, only that runner's pid, under a
    Session authority of the daemon's own), and the runner's next use of a holder whose
    reattach met no relay attaches again. The restored relay is released at that runner's
    exit (a crash: the respawn places the Session anew). A reattached runner whose relay
    could not be restored and that leaves without a spare has its Agent ended in the
    target (`endStranded`). A Session opened again later reads its
    placement from its private creation record (`readRetainedSessionPlacement`):
    the accepted in-place Workspace, the target its start named
    (`recipe.managedTargetPlacement`), or the sandbox that Machine policy or a
    preset chose (`managedCreation` with its origin). The request need not name
    it, and `happier resume` in a terminal asks the Session's Machine to run it.
    A guest can write the record of their own Session, so a guest's reopen that
    would run on the Machine itself also asks the Machine's current isolation
    policy and is refused when that policy runs Sessions in a sandbox.
    A fork goes on in its parent's target and files there. If the target or the folder
    can't be reached, the start is refused; it never falls back to the Machine. Only a
    handoff leaves the target, and that is recorded there (`managedPlacementEnded`) once
    the Session runs in its new place. Its end runs the
    placement's Session-end steps (`onSessionEnd`), then the authority and relay end.
    Each call of the authority is its own provider operation (the Agents' held
    channels stay open next to finite calls).
    In current 0.3 development source, a committed placed Session retains the
    managed owner's pushed allocation observation through its runner lifetime,
    including after delete intent has revoked target IO. Only that row's
    `confirmed-absent` allocation invokes the daemon's existing Stop owner for
    the exact tracked placement, using the Session's Account metadata context.
    The signed controller read for an exact managed id includes that terminal
    row, even after archival; the fleet census still selects only pending work.
    Restored relays carry the committed Session id separately from their holder
    custody key. A dropped channel, unavailable Home read or admission revocation
    alone does not establish native death; holder reconnect remains recoverable.
  - Workspace path: the launch step fixes the workspace's two names once
    (`SessionTargetLaunch.workspace {hostRoot, targetRoot}`; equal or disjoint, else
    `workspace_root_unsafe`). The Agent is told only the target path: the native
    Agent Session owner opens every Session and control context with
    `resolveSessionAgentPath` (`sessionTargetRelay.ts`), so protocol `cwd` /
    `workspaceRoot` name the target workspace for every provider. Exec admission on
    this Machine resolves an Agent-facing target cwd to the Session path
    (`resolveSessionHostCwd`) and the holder launch maps it back. A fork source's `cwd`
    goes through the same mapping. A skill delivery (`resolveSessionAgentSkills`) is
    passed with target paths only when every path is inside the workspace; otherwise it
    is withheld (skill folders are materialized on this Machine and not delivered into
    targets).
  - Session MCP: the endpoint is a socket on this Machine, which nothing in a target
    can reach. Every Agent's holder in a target (the primary and execution runs) starts
    with `serve --session-mcp`: it binds `<socket>.mcp` (0600) and writes the relay
    context `<socket>.mcp.json`. A placed Session's Agents are named no context file
    (`resolveSessionAgentMcpContextFile`; this Machine's socket and bearer never cross):
    the Agent's `mcp-relay` uses the context of the nearest ancestor that is the same
    holder executable serving `--session-mcp` (`/proc` ancestry). It connects there; the holder
    admits only its own Agent tree (SO_PEERCRED uid, then the Agent's process group or
    `/proc` ancestry), answers the upgrade, and carries the connection on its existing
    client channel as a numbered stream (`M` opens it, then `O`/`X` and `I`/`C`, under
    the channel's sequence and replay). The runner hands that stream to the Session's
    MCP registration (`registerSessionMcpRelayAcceptor`, `serveSessionMcpRelayConnection`).
    The relay sends its registration selector in `X-Happier-Mcp-Registration`; the
    holder preserves it as `registrationId` in the `M` opening. Dispatch requires
    exactly one matching registration within that holder's hosted scope. A missing
    selector serves only a sole registration; unknown or ambiguous registrations
    close the stream. Reload matching CLI and native-holder source together for
    placed Runs to select their own catalog. It serves the stream like a relay
    upgrade on the local socket. No listener but
    that socket exists in the target, and no second relay process.
  - The runner holds no custody. The daemon serves a relay
    (`subprocess/supervision/sessionTargetRelay.ts`: one `exec` per connection, or a
    piped channel) on the owner-only local endpoint (`ownerOnlyLocalEndpoint`, pipe
    prefix `happier-session-target-` on Windows) and admits only the Session runner's
    kernel-proven pid (same rule as the local Session RPC channel). Its address goes to
    the runner in `HAPPIER_SESSION_TARGET_PLACEMENT`; `resolveAgentSessionHolderLaunch`
    starts every Agent of that Session in the target through it, the primary Agent at
    the daemon-chosen `primarySocketPath`. Target commands cross as the provider exec's
    input, never as provider argv.
  - Files/Git: the daemon's filesystem admission resolves a target Session
    (`daemon/sessions/sessionTargetWorkspaces.ts`) to a workspace client of its primary
    Agent's holder (`<socket>.ops`), addressed by the Session's own path and mapped to
    the workspace's path in the guest (`guestRootPath`). Before the Agent's holder runs,
    requests are refused; this Machine's disk is never a fallback.
  - Launch step (`deliverSessionTargetLaunch`): only the entries the Agent's provider
    declares as its auth material (`authIsolation.secretEntries` of its native-home
    descriptor) are copied from the Session's connected-service Agent home to
    `~/.happier/sessions/<key>/agent-home`; config, hooks, MCP settings and plugins never
    cross. Env entries pointing into that home are rewritten for the Agent. Selected
    Provider and connected-service materializer environment names also accompany the
    placement, including explicit unsets; their values come from the admitted runner
    launch. Holder startup and target CLI installation deliver those values through
    the existing stdin file channel into a 0600 file in a 0700 directory. The target
    shell sources and removes the file before launching; values never enter provider
    command arguments. A refused launch removes the file through the same target
    authority when it remains reachable. Holder and installer environment files live
    in the Session directory, so its existing cleanup and sweep also remove leftovers.
    The directory is removed by a Session-end step of the placement (it runs before the
    authority ends) unless an Agent of the Session still holds its `.live` lock (a
    crashed runner's spared Agent keeps its credentials for the adopting respawn);
    leftovers are swept when a later Session is placed, unless an Agent holds the
    directory's `.live` lock (`flock -s`, taken by every Agent of the Session) or this
    daemon is placing it. The Agent CLI is placed once per content digest
    (`~/.happier/agent-cli/<sha256>/`) when it is a Linux ELF for the target's
    architecture, streamed over the channel and verified in the guest with the digest
    computed on this Machine (transport integrity only: the guest user can replace its
    own files). Otherwise, when the Agent's CLI ships as a GitHub release (catalog
    `github_release_binary`), the release for the target's platform and architecture is
    staged on this Machine by the install owner (`installAgentCliForTarget`: the same
    asset declaration, digest-verified download and promotion as this Machine's managed
    install, under `tools/targets/linux-<arch>/providers/<id>`, reused once staged) and
    every declared file of it (e.g. Codex's `bin/codex`, `bin/codex-code-mode-host`,
    `codex-resources/bwrap`) is placed the same way: one directory per digest of the
    files' `sha256sum` list, streamed into a staging directory, verified there with
    `sha256sum -c`, then moved into place. Otherwise (a launcher script such as Muse's, no
    release) the provider's own Linux install recipe from the Agent's CLI descriptor
    (`planAgentCliInstallForRuntime`, no-admin vendor recipes only) runs in the target
    as its user, once per target, with this Session's delivered credential environment
    (Muse's installer downloads with the login), and the CLI is found in the provider's
    declared user bin directories. A missing recipe tool (e.g. `bash`/`curl` in a slim
    image), a failed recipe, a managed package (needs this Machine's runtime) or a
    release that cannot be staged or is not an executable for the target's architecture
    is refused (`agent_cli_target_unavailable`). A custody hand-over of the row (pushed row change or
    the per-call re-check) ends the Session authority and its channels. `exec` and
    `putFile` never wake a stopped target. Request-auth materializations (a loopback
    proxy on this Machine) are refused (`connected_service_target_unsupported`).
    The target launch maps the command and working directory and passes only that
    environment; nothing else from this Machine's launch crosses.
  - What keeps a full Account daemon out of a target is that no Happier or Account
    credential is ever delivered there; refusing `exec processConfig` under the
    Session authority is not a boundary on its own (plain `exec` runs guest commands).
  - The holder and helper in the guest are writable by the Agent's user: every
    holder frame and helper result stays untrusted data on this Machine.
- Custody: the holder inherits the runner's custody unit (the Linux session scope,
  the Windows session Job), and neither ends when the runner dies, so the Session's
  Agent tree stays in the same unit. Agent isolation is unchanged: the holder runs
  the finalized `sudo … happier agent-launch` tuple and its stdin preamble.
- Roles: only the Session's own Agent is `primary` (its native launch qualifier is
  issued with that role in `nativeAgentSession.ts`; ACP receives it through
  `createPublicAcpSession`). Execution runs, probes and replay backends are
  `auxiliary` and end with their runner as before.
- Runner crash and respawn (adopt):
  1. A primary launch reports its holder to the daemon (`POST /session-holder`).
     The daemon records it on the tracked Session and in the Session marker as
     `heldAgentsV1`.
  2. On an unexpected runner exit of a daemon-started, server-backed Session,
     `onChildExited` asks `sparedHeldAgents.ts`. That owner checks that the holder
     is the recorded one, its Agent is alive, and adopt state is stored (hello
     `meta.role`). If so, `endOwnerRemainder` ends the rest of the Session's
     processes but spares that holder tree (`spare`).
  3. The respawn owner hands the Agent over through
     `SpawnSessionOptions.adoptSessionHolder`, which becomes the single-use runner
     environment token `HAPPIER_SESSION_HOLDER_ADOPT_V1`.
  4. In the new runner, `resolveAgentSessionHolderLaunch` consumes the token on its
     first primary launch. It returns `{ kind: 'adopt' }` while the holder and the
     Agent are alive, and spawns otherwise.
  5. If the respawn gives up (no restart, Stop, already running, startup failure,
     respawn not attempted), the spare owner ends the Agent through its recorded
     holder socket and PID pair (`sparedHeldAgents.end`). This still works after
     the runner's process-census roots disappear.
  6. A Session placed on a target: its holder and Agent run in the target, so the
     runner reports the target's pids, and the daemon probes and ends the spared
     Agent there (`reachHeldTargetAgent`, a short Session authority of its own; the
     crashed runner's authority ended with it) instead of as processes of this
     Machine. The respawn's placement keeps the adopted holder as the Session's
     `primarySocketPath`, and its runner adopts through its own relay
     (`{ kind: 'adopt', target }`).
- Adopt contract (`sessionHolderAdoption.ts`): the one owner every protocol seam
  uses, each with its own frame codec:
  - the host JSON-RPC client (`createJsonRpcProcessClient`: Codex per-Session
    app-server);
  - the ACP stream adapter (`createAcpNdJsonStream`, below the ACP SDK, which is
    never edited);
  - the host JSON-stream client (`createJsonStreamProcessClient`), with the codec
    the spec declares: `streamJsonControl` (Claude Code `control_request` /
    `control_response`, whose control `initialize` is answered locally) or
    `commandResponse` (Pi RPC `{type, id}` commands; nothing to skip, held output
    is released after the adopter's `get_state` answer).

  It stores state in the holder with the `meta` op: handshake results, in-flight
  request ids, the next free numeric id and an adopt generation. That state is
  written on the holder socket before the request bytes.

  On adopt:
  - the handshake is answered locally (ACP `initialize`, plus `session/load` of
    the same Session);
  - new ids move away from every id the Agent has seen;
  - an Agent answer to an id nobody knows is dropped, never delivered;
  - the previous runner's in-flight requests stay available as `heldRequests()`.

  Without this, a new client's ids restart at 0 or 1, and the replayed answer to the
  old in-flight request resolves the new request with the same id.

  Which backends are adopted:
  - Host JSON-RPC and JSON-stream Agents opt in per spawn (`adoptsHeldAgentTurns`,
    declared by Codex, Claude and Pi). Only an opted-in primary Agent stores adopt
    state, so only it is spared. Pi's Session spawn carries no `nativeLaunch`
    qualifier today, so it is not held and its opt-in has no effect yet.
  - The ACP host runtime always opts in.
  - The Session host starts Muse turns. After host loss Muse reopens the retained
    native Session. Runner exit and cold reattach release a surviving local
    primary Agent recorded for the dead runner through its holder before a
    replacement starts. A native Muse Session still open in
    another process reports a typed contention error. Close it there and use
    Resume again to keep the same native Session.
  - OpenCode runs a local HTTP server and retains its existing process sweep.
  - An Agent whose model address closes with its runner is never spared: a Connected
    Account model, a brokered Team account or a saved gateway. It is ended and the
    respawn starts a new one with a new address (`modelAddressEndsWithRunner` in
    `sparedHeldAgents.ts`), also when the runner ended while no daemon ran.
- Adopting runtimes learn it from the Session host service `adoptsHeldAgent`
  (set while the runner holds the adopt token). Pi then joins turn output that
  arrives before any turn it began as one provider-started turn. Claude, whose
  queries are otherwise per prompt, starts one query when the runtime is first
  watched; that launch adopts the Agent, control requests use it, its first output
  becomes a provider-started turn, and a prompt that finds it silent ends it.
- One turn owner across a respawn: every backend surfaces the adopted Agent's
  answer as a provider-started turn. The Session's turn invariant
  (`agentSessionTurnInvariant.ts`, `takeAdoptedTurnId`) maps the first such turn
  onto the Session turn the crashed runner admitted. The adopt token carries
  that turn id, and the daemon does not end the turn while the Agent is spared:
  the exit clears it from the dead runner's retained marker, and orphan settlement
  leaves a Session alone while its respawn (or the respawn's terminal settlement)
  is pending (`hasPendingRespawn`). ACP resumes a held `session/prompt` as its
  current turn; the Agent output held while no runner was attached is released
  only after the Session runtime opened that turn (`releaseResumedHeldOutput`),
  and the held prompt's answer stays in order behind that output (it settles when
  the ACP SDK has read every frame before it). Delivery of the replay waits for
  the adopter's consumer: the process supervisor does not start piped stdout
  flowing before the caller reads it, so nothing replayed is dropped or
  acknowledged unread. The adopt launch skips the stdin launch preamble, which
  the running Agent already consumed.
- Not held for adopt: the shared Codex app-server. It listens on a unix
  WebSocket, not holder stdio, and it is shared by Sessions, so no one Session can
  spare or adopt it. Its clients reconnect to the socket (`connectJsonRpcClient`).

- Streams: `q {op:'spawn', argv, cwd, env}` starts an extra process in the Session
  root (cwd must stay inside it) as a numbered stream with `O`/`E`/`X` output and
  `I`/`C` input frames under the same sequence and acknowledgement window, so it
  replays on reattach; `kill` signals its process group and `which` resolves a
  command on the holder's PATH. Streams end when the holder leaves.
- Confined file operations are never reimplemented in the holder: a target runs
  the process-custody helper's `workspace-confined-*` exchange as a stream. The
  same helper is the one confinement owner for workspace sync read, observe,
  measure, capture, delete, apply and recover on every platform, Linux included.
  The only Node-side descriptor walk left (`withConfinedWorkspaceSyncParent`)
  serves the deployment archive read that must keep its file descriptor in-process.

### Runner start graph

Every runner evaluates the static import graph of
[`runHostSessionRuntime.ts`](../apps/cli/src/agent/runtime/session/loop/runHostSessionRuntime.ts)
at start, and each evaluated module stays resident for the Session's lifetime.
Rare paths load at first use instead: the shared-Provider HTTP application
(Fastify) when a shared Provider run starts, the Session MCP client side
(`mcp/runtime/sessionMcpLocalClient.ts`, used by `happier tools`;
the runner hosts only the listener in `sessionMcpLocalTransport.ts`), the SDK
client for API-token automation custody, and Triage sources for a health-check
auto-start investigation. Module-level work must not read derived Action facts
for the whole catalog: `ActionSpec.contextualDefaults` derives from the input
schema, so reading it for every spec builds every Action input schema.
`runHostSessionRuntime.importGraph.test.ts` and
`listBuiltInHappierTools.lazySchemas.test.ts` hold these contracts.

### Sessions hosted in one process

A runner is a host with one Session; the code path is the same for several.
[`hostedSessionScope.ts`](../apps/cli/src/agent/runtime/lifecycle/hostedSessionScope.ts)
gives each Session an async scope that `runHostSessionRuntime` and the CLI runner
command enter. The scope carries the Session's process environment: the daemon
handoff keys (runner bootstrap, daemon-service authority, attach file, requester
credential custody), the `HAPPIER_PROCESS_OWNER` tag and policy overlays. Session
code reads and writes `sessionProcessEnvironment()`, never `process.env`, so a
child inherits only its own Session's owner and credentials. Today's runner passes
the live `process.env`, which keeps its behaviour unchanged.
[`runnerTerminationHandlers.ts`](../apps/cli/src/agent/runtime/lifecycle/runnerTerminationHandlers.ts)
owns process signals, fatal errors and exit for every Session in the process: one
listener set, signals end every Session, a fatal error raised inside one Session's
async work ends only that Session, an error no Session can be named for is logged
and ends none while several run, and the process exits after its last Session.
The scope also carries the Session id and working directory once the runtime
knows them: log lines written inside a Session end with `[session <id>]` (one
process logger and file, no sink swap), and working-directory fallbacks use
`sessionWorkingDirectory()` instead of the process cwd (never `process.chdir`).
Session-owned async work must be awaited by the Session's root task or own its
failure at its start site (`.catch`); every detached start in `runHostSessionRuntime`
and the session loop lifecycle does, so attribution of that work does not depend on
the runtime. Only a promise nobody handles reaches the process handler:
Node attributes it to the scope, Bun 1.4.4 cannot (it attributes thrown errors in
timers and I/O callbacks only), so on Bun such a rejection in a multi-Session host
is logged and ends no Session; the fix belongs at the producer that dropped it.
Start-up failures are typed errors (`StartupMachineIdMissingError`), not
`process.exit`. Still process-wide, owned elsewhere: the Windows Job cache (holder)
and the active Account settings snapshot (one Account per host).

#### The daemon's session host (0.3 development)

A daemon spawn of a headless Session does not start a runner process. The
spawn owner (`spawnRegularProcessAndWaitForWebhook.ts`) asks the daemon's one
session host
([`daemonSessionHost.ts`](../apps/cli/src/daemon/sessionHost/daemonSessionHost.ts))
to add the Session. The host starts through the same launch owner as runners (`launchDetachedHappierProcess.ts`: binary-safe command, Linux user scope,
OOM score, sanitized stderr) as `happier session-host`. Headless Sessions on Windows
use the shared host too. Launches bound to tmux, a Windows terminal or an adapter
host use a dedicated runner. Windows local RPC clients verify the connected pipe
server's same-user SID before sending input. The exact
internal host invocation brings up the Home transport and local listener before
loading general CLI dispatch. An admitted add loads that dispatch in the host
when the Session starts.

The daemon adds and ends Sessions on the host's owner-only local endpoint, the same
peer-checked endpoint as the local Session RPC channel
(`localSessionRpcChannel.ts`: one `session-host-<pid>.json` descriptor per host
process, only the daemon's kernel-proven pid is admitted). An add carries the tracking key, the runner argv,
the Session environment and working directory; the request stays open for the
Session's life and returns its exit code when it ends. The host
([`sessionHost.ts`](../apps/cli/src/agent/runtime/lifecycle/sessionHost.ts)) runs
the ordinary CLI dispatch for each Session in its own hosted scope and holds one
Account carrier for all of them. For launches admitted against the daemon's
stored sign-in, bootstrap uses the admitted Machine ID and the host's epoch-checked
credentials. It can initialize the Session without consulting local Machine
registration or daemon state. A Session's command failure or termination ends
only that Session (`endSessionCommand` and the termination owner report the end
through the scope instead of exiting the process); the host holds its own
termination registration, so signals still reach every Session and the process
ends with its last registration. An on-demand host can be reused after its last
Session and hold end. A process signal or runtime handover can also end the host. On daemon shutdown, the daemon asks the
idle host to exit. Sessions that continue across daemon shutdown keep their host
for reattachment. Runner daemon-service authority is atomically published as
protected local state and bound to the exact live runner. A replacement daemon
can reuse it while the runner is alive, so publication relies on the OS page
cache for that lifetime. The warm Session host has an idle budget of about 320 MiB
PSS. When its last Session ends, it requests one in-process Node Inspector
low-memory collection if there is no New Session hold, pending prestart, or Add
admission. If Inspector is unavailable, the host logs that once and skips reclaim.
The 2026-11-28 P03 owner decision accepts the roughly 300 ms delay for an Add
that lands during collection. In six paired Linux SEA measurements, median Add
admission was 89 ms without reclaim and 389 ms during reclaim. The Linux spike
used 305.7 MiB PSS after one Open and 322.7 MiB after ten.

Machine Guard’s **Keep a session host ready** setting uses the existing
`resourcesPolicyV1.processes.warmSessionHost` policy. On and Off are explicit
choices. Automatic reserves about 224 MiB of RSS only when the Machine’s
available RAM after that reservation stays above the existing Guard scarcity
line. A Machine without a current memory reading defaults to Off. The daemon
uses its normal host launch owner after readiness and requests the same
credential-free module preload as New Session intent. It releases the hold
immediately after the host acknowledges it and the standby remains idle.
The daemon’s usual peer-checked Add is the first point that binds a Session and
resolves its Account credentials. While Sessions run, they share that host. When
a used standby is empty, the daemon retires it and can warm a fresh process.
Turning the setting off retires the idle standby and lets active Sessions finish.
The policy uses the existing Machine readings and events instead of an idle
lifetime timer.

When Memory Guard is enabled, its existing sustained-scarcity planner can reclaim
a measured idle host before acting on user resources. The daemon observes
idleness over the peer-checked local endpoint. That same host rechecks for
Sessions and holds when asked to stop, including an Add waiting for admission.
Guard confirms native process exit and observes its usual cooldown before the
next memory action.

Prestart on intent: while New Session is open with one of the person's own
Machines selected, the app holds one `daemon.sessionCreation.intent.v1` Machine
RPC to that Machine (`useNewSessionIntent.ts`; server-routed, custodian only).
The daemon's handler (session RPC family) calls `DaemonSessionHost.prestart`,
which ensures the host through the same single-flight launch as an add and opens
`/v1/session-host/hold` on it. A held host loads the runner code its first
Session command runs and builds the process-wide built-in contribution registry
that Session's first Agent catalog readers use before its Agent starts
(`preloadSessionRunner` in `agent/runtime/lifecycle/sessionRunnerPreload.ts`), so
that work runs during think time. Each Session loads its turn lifecycle after
attaching to Home, when runtime controls start. The host stays alive while held.
The hold lasts while the call is open: picking another
Machine, closing New Session, the app disconnecting, daemon shutdown (the daemon
work signal) or the daemon process ending closes it. Releasing the last hold
makes an empty host eligible for retirement. A Start arriving as the host closes
retries admission on the daemon's single replacement host when the old host is
known to have refused the Add before admission.

A fresh Start or CLI create that commits its Session before launch also prestarts
the same host once headless placement is resolved. Its hold lasts through
durable birth while any sharing caller remains. On birth, the launch takes
ownership of the hold through host admission. Runner admission and credential
preparation still run at their existing boundaries.

Each hosted scope captures its runtime Configuration policy from the admitted
Session environment once. The pure `SessionRuntimeConfiguration` parser owns
the existing policy defaults; direct `configuration` reads select that scope's
policy, including connection/recovery timing, replay, Files/media budgets and
the client encryption requirement. Home, credential paths, installation identity
and daemon lifecycle policy remain owned by the host. Admitting or reading a
Session policy does not initialize host storage. Explicit Configuration reload
retains its Home/server refresh and refreshes only the current Session's policy;
other admitted Sessions retain theirs. Transcript recovery coordinators belong
to the Session scope, so Sessions sharing one Home retain independent recovery
policy and request scheduling.

On the daemon side a hosted Session is tracked with `pid` = the host's pid and a
`hostedSession` handle. Its end is observed for that Session only
(`ChildExit.trackingKey`); Stop asks the host to end it and waits for that
observation, never signalling the host pid; startup cancellation does the same. A
planned restart (connected-service switch, runtime refresh, request-auth source
cutover) goes through the same restart primitive as a runner's
(`requestConnectedServiceSessionRestartSignal`): for a hosted Session it asks the host to
end only that Session instead of sending SIGTERM, keeps the Session's logical owner
capture instead of the host's process tree, and the Session's end takes the ordinary
planned-restart respawn, whose add lands back in the host. Restart bookkeeping
(requested restarts, scheduled respawns, terminal-publication cycles) is keyed by the
Session's tracking key, so a restart of one hosted Session never reads as, or clears,
another's.

If an admitted Add or Watch response breaks while the host is running, the daemon
rejoins that Session's end through the existing Watch by tracking key. It never
replays Add. When that Watch is unavailable, Stop reports incomplete and the daemon
retains custody. A later Stop reopens the Watch. If the host no longer runs the Session, the observation ends without
an exit code. This is insufficient to confirm a successful Stop.

Host crash: when a host dies, each of its Sessions ends with the host
process's own exit code or signal (`HostedSessionEnd.hostLost`), so a killed host is
an unexpected exit of every Session it held. Each one then takes the ordinary
runner-crash path in `onChildExited`: its adoptable primary holder is spared
(`sparedHeldAgents.ts`) and the respawn owner re-spawns it with the adopt token in
its Session environment. Those respawns are adds, so one new host takes all of them;
a Session without an adoptable holder resumes cold or gives up exactly as a crashed
runner does.

Daemon restart: markers of hosted Sessions carry the host's pid, birth and command,
The daemon lends its push-maintained Account delivery presence to the installed
Account on the existing local Account-currentness stream. The host can skip
delivery reads while that observation establishes an empty result. Invalidation
or stream closure restores Home reads. An independently loaded notification
catalog keeps its own Account change subscription. Exact Follow policy still
comes from Home when there is a destination, including explicit Unfollow.

so startup reattach rebuilds them as for runners. The daemon session host then
adopts every reattached Session whose live process command is `session-host`
(`adoptReattachedSessions`): it gets its `hostedSession` handle back (Stop goes
through the host), and its end is re-observed through `/v1/session-host/watch`,
which returns that Session's exit code like its add. A Session the live host no
longer runs is observed as ended. Loss of the host itself is unexpected
(`process-missing`, respawn as above). A live host of the daemon's current runtime
takes new Sessions.

Startup also discovers host descriptors in the active server directory when there
are no Session markers or no Session watch was admitted. The replacement daemon
requests retirement over the authenticated host endpoint. The host only accepts
if it has no Sessions or holds.

For each admitted watch, re-adoption reads the Session's recorded Archive and
explicit Stop hold in its Account context. It uses the ordinary exact-runner
Stop to end only that Session. An offline Archive response can carry a
`physical_stop_unconfirmed` outcome with reason `target_daemon_unavailable`
alongside the committed Archive timestamp.

Host update uses the crash path, without its loss. When a reattached live host runs
an older runtime than the daemon (`isCurrentRuntime`, the runner staleness owner
`resolveProcessCommandVersionState`), the daemon first re-observes each of its
Sessions and applies recorded Stops and Archives, then asks it to hand over
(`/v1/session-host/handover`). The old host goes on until the live work of all its
Sessions is settled and none of their Runs is working. Until then messages, Stop
and approvals keep working there, and new Sessions start in a current host. Each
Session reports its changes through `bindHostedSessionLiveWork` and
`bindHostedSessionActiveRuns`; the host reads again on each report and when a
Session ends, without a deadline. A host whose Sessions are never all settled at
the same moment, or that holds a Session whose live work stays unknown, therefore
keeps the older version until that Session ends. Once all are settled, the host stops
admitting, removes its descriptor, pauses the attached holders and flushes the
Session transcript writers before closing the channels
(`handOverSessionHolderClients`). It exits with
`SESSION_HOST_HANDOVER_EXIT_CODE` (75) and leaves the Agents running. The daemon
spares and resumes the Sessions in a current host using the same adoption path
as a crash. The flush doesn't wait for the Home: from then on a transcript row that is
stored in the Session's outbox on this computer is enough, and the next host sends it.
The runner termination owner's deadline bounds the flush: a Session that
can't save its last output by then is named in the host's log and the host exits
anyway. The descriptor is gone at that point, so a host that still stays behind can't
be reached. The daemon waits as long as a Stop waits for a runner's exit
(`daemonStopSessionWaitForExitMs`), then ends that exact process
(`endHostWithoutEndpoint`): after its own hand-over request, for such a host it finds
at startup, and for a Stop or runner restart. That is the crash path for the host's
other Sessions. A host that still has its descriptor is never ended this way.
Primary ACP holders retain stdout until the transcript accepts its
records into durable custody. On adoption, an already committed record can
return its existing receipt by byte coverage. A Session can adopt an exited
local Agent to deliver retained stdout and record the terminal turn before
acknowledging the exit. This adoption refuses new Agent requests.

A Session that runs on one signed start (`scopedSessionRequester` without a retained
sign-in: a guest's, or the owner's own on a computer that asks for each start) has its
own runner outside this host, and the daemon can neither open its content nor start it
again. `startsOnlyByItsPerson` is that fact. The same startup pass renews such a runner
whatever `restartSessionRunnersOnUpdate` says, and so does the person's own restart:
`endRunnerForItsPerson` ends it once its runner reports settled work, and the next
message or Resume starts it on the current version. The daemon reads that work on the
owner-only local Session channel (`/v1/session-rpc/live-work`), which answers only the
daemon that owns the runner. Busy or unreadable work keeps the runner and the notice
until the runner reports finished work and is asked again.
A message sent while the runner is ending can stay visibly queued until it is sent again.

A guest's Session connects with the computer's sign-in, which ends within a day. Its runner may
not open the owner's sign-in file, so near that end it asks its daemon for the bearer the computer
has now (`machine_sign_in`, `readCurrentMachineSignInForRunner`), for as long as the daemon runs that
Session. Requests, signed reads and reconnects then carry it; an answer that names another sign-in
is not used.

A process keeps the sign-in it started with. When the Home refuses that sign-in for good
(`auth_failed` from the connection supervisor), the Session's runner takes no new input and
ends after its current turn and its working background Runs, or at once when idle, so that the
next start brings the present sign-in (`runSessionLoopLifecycle`). From then on nothing waits
for the Home's receipt: a finished turn or Run counts as finished once it is stored in the
outbox on this computer, and the next runner sends it. A program somebody opened in their own
terminal stays open.

Only the Home's own answer about the sign-in counts as such a refusal: the socket handshake's
401 or 403, or the readiness check's (`createLoopbackReadinessProbe`), whose body names the
reason. An outage, a 5xx or a proxy's page only reconnects. The same holds for every other 4xx
of the readiness check, on `/v1/features` too: without the Home's own JSON `error` it is a page
of something in front of the Home, and the connection asks again at its usual pace. So is a 200
on `/v1/features` that isn't JSON; JSON this CLI can't read stays final. When a single request of a Session
gets a 401 or 403, the readiness check decides (`initializeSessionClientConnection`).

Not yet built: per-Session memory ceilings and stderr inside the host. Session MCP
needs no per-Session bridge process: Agents launch the holder's `mcp-relay` mode and
the host serves the MCP session in-process (see the Session MCP paragraph). A host
restart ends the relays' connections; the adopted Agent's MCP server then reports
closed (the new host's endpoint has a new context).

An encrypted Session moves between its person's computer and another person's by a recap,
because the Agent's own conversation can't be exchanged with a computer that has only the
Session's key. The App leads the move (`moveSessionByRecap`): it stops the Session and signs a
start whose binding carries `movesSession`, the Session and the computer it stands on. That
start creates no Session. The Home changes the placement when it delivers the start's grants,
and only while the Session still stands where the binding says. The receiving daemon reads the
messages with the Session's key and builds the recap with `buildBoundedActivationBrief`, the
owner that also serves a change of Agent; its runner keeps the recap in memory and puts it
before the next message. Until the Agent has answered there (`answeredSinceMove`), a reopened
Session builds it again. On the way back the person's own daemon does the same from
`moveRecapV1` in the owner metadata (`applyMoveRecapOnResume`), and resumes the conversation it
still has with only the later messages. A recap starts no turn. The computer that was left gets
no new messages or secrets and forgets the start it kept, but it still knows the Session's key,
as after unsharing.

### One tree terminator and owner-end recovery

[`processes/terminate/terminateProcessTree.ts`](../apps/cli/src/processes/terminate/terminateProcessTree.ts)
is the typed entry to the one shipped algorithm in `scripts/process_tree.cjs`.
That file has no workspace imports: the CLI, daemon and runners load it in-process
and pass their own census and process tools as adapters, so it ships unbundled
(about 15 KB) instead of carrying a second copy of the census closure in every
runner heap. The standalone `terminal_launch_spec_runner.cjs` composes the same
owner with its own bundled census, because it runs in a separate process.
Discovery uses the census/tree owner. In development source, each per-PID signal
checks the target's native generation, principal and protection immediately before
effect; the lifecycle callback then checks current ownership. A table admitted for
an earlier target cannot authorize a reused or reowned PID. Parents receive the
termination signal before descendants when ending a tree, so a waiting shell
stops before its child is released. Explicit remainder targets retain their
descendants-first order. Windows uses the existing native Job
termination or root-first `taskkill /T` for a wholly admitted subtree. A failed
gentle Windows request leaves the subtree for the existing force round.
Ownership-sensitive callers establish current ownership and containment
authority through their authorization callback before each effect. Per-PID signals protect
the reader and its ancestors by generation; only group signals additionally protect
groups containing them. A non-detached child sharing the reader's group can still be
ended individually. Listener termination keeps its existing TOCTOU and port-release
checks around this terminator, rather than another descendant/signal loop.

The shared CLI process-tree owner gives Windows `taskkill` at least its ordinary
process-tree budget. A longer termination phase still supplies its own budget.
The target's grace for liveness checks starts after signal delivery. A hung tool
is force-stopped at the same subprocess boundary. Cleanup that cannot prove
containment reports `plugin_exec_termination_incomplete`.

After a runner's confirmed exit, requested or unexpected,
[`endOwnerRemainder`](../apps/cli/src/daemon/processes/endOwnerRemainder.ts) ends only
the Session's remaining proven members, with fresh ownership checks; resumed owners
and replaced generations are not borrowed by an older exit. Likely or unconfirmed
survivors are not silently killed. Owner-end events and the daemon-start pass feed
the same two-pass Left-behind tracker. An instant-exit bare Exec with no Run/service
identity and no observed native subtree settles its existing lease as
`ended / remainder: unobserved`, not a claimed cleanup or a refusal. Captured trees
and explicit Run/service custody retain their normal settlement requirements.
Native subtree capture is observation, so a descendant's different UID/SID does
not refuse capture. Each actual signal retains the terminator's current identity
and principal checks. If capture is unavailable, explicit Stop still uses the
tracked runner's existing authority, preserves the typed native phase/code in
`processFailure`, and releases tracking after normal proven-exit settlement.
Unknown remainder cleanup stays incomplete; retry archive after exit settlement
and inspect survivors through the existing Left-behind owner.

In development source, a member losing ownership enrichment during orderly exit
still consumes the terminator's existing grace for exit observation. That refusal
prevents further signals; a fresh authorized census can confirm the captured
generation absent or zombie without requiring another Stop. A still-live,
unreadable or replaced generation, unavailable final observation, or revoked
execution authority keeps cleanup unconfirmed.

### Watch lifecycle and process Actions

[`createMachineProcessesView`](../apps/cli/src/daemon/processes/view/createMachineProcessesView.ts)
consumes that ownership runtime, the same Left-behind pass, the machine-vitals sampler
and the local-services inventory. An actively parked Processes watch holds one
cursor-aware `demandWatch('summary')` on the sampler, so it follows the Machine's
monitoring interval (2 seconds by default) without Overview extras or a second
sampling timer. Re-arming after a reply continues from the sampler's own read position,
so changed replies and failed first reads do not restart native reads. Each tick refreshes
metrics once for the union of demanded PIDs. Full ownership discovery runs on
open and uses the shared 25-second watch window as its backstop. Host launch owners
also notify the view through the private authenticated control endpoint in
[`launchNotification`](../apps/cli/src/processes/launchNotification.ts); root owners
invalidate after their canonical registration becomes visible. A demanded view
reads fresh ownership and drains notifications received during that read. With no
viewer, a notification only marks discovery dirty for the next watch. Native
census/vitals helpers use their separate sampling execution boundary and do not
generate workload-launch notifications.
Successful targeted observations remove exited or replaced generations immediately;
unreadable identity or changed/unreadable principal observations keep the retained
identity uncertain, with unavailable resources and history points rather than
recycled census figures. Recovery warms only the affected CPU baseline.
Restricted native census reads honor
the requested fields and omit unrelated command, environment, path and inferred
Job discovery; explicit verified Job observations retain their existing boundary.
Ports use the existing local-services watch; no census-triggered socket scan is added.
`daemon.processes.watch` parks through the shared `parkWatch` boundary. Hiding or closing
the surface releases demand; return reads current evidence. At the last unsubscribe,
native tables and private port/requester projections drop immediately. Only CPU
baselines/history survive re-arms until one shared `MACHINE_WATCH_WINDOW_MS` (25 seconds)
passes without re-arm; then they drop. No samples are taken for that retained history
without a consumer. The one-hour detail history is daemon-memory-only; visible owner
aggregates are captured with those same samples, not reconstructed from current members.
Compact `view: 'owners'` reads omit history, including when a detail token is
supplied; Overview and widgets consume current totals only. Tree views retain
their owner sparklines and open-process history. The projection reads only those
visible series. Its first history answer supplies the baseline; `historySince`
then selects newer samples, including empty series for unchanged charts. The UI
joins those deltas and trims the same one-hour window without serializing held
history for comparison. A cursor that outlives the daemon's idle baseline still
receives a gap before the new observations. The metrics owner appends to its
retained arrays and amortizes expired-prefix compaction across the one-hour
window rather than copying each array on every sample.
A summary-only Session Resources sample refreshes the current totals and CPU baseline
without appending process or owner history. An overlapping detail watch continues to
record history for its disclosed processes from the same metric read.
If discovery reassigns the same native process, its new Session starts with a fresh
CPU baseline and no detail history from the prior attribution.
Clients retain last-known rows only for their app lifetime, not across restarts.

Session Resources (0.3 development) uses `daemon.processes.watchScoped.v1` on the same
view. After requester disclosure, each discovery indexes a Session's proven members and
its typed associated owners: the terminals, Runs and services launched for that Session.
A `detail` selector returns one Session's rows, ports and the opened process's history.
A `summary` selector returns totals for a set of Session ids. Both, and the finite
`session-summary` read, use `readScopedProcessTotal`: a value (zero included), warming
until a generation has two CPU observations, or missing, with counts over the proven
members. An unreadable member stays in those counts until it exits, its PID is reused or
discovery refreshes. Associated owners keep their own totals outside the Session's.

Watches over the retained discovery share one grant-list read for requester display
names. A finite list, get or check takes its own census and reads the grants each time.
An admitted scoped watch stays parked while its answer is equal, including when its
last process exits. With monitoring enabled, the existing sampler checks whether discovery
is due after `MACHINE_WATCH_WINDOW_MS` so detached work can appear on the next discovery.
An empty scope does no targeted process reads or port following. The last Processes
viewer releases its sampler demand and any port watch.

The UI hook [`useScopedMachineProcesses`](../apps/ui/sources/sync/domains/machines/processes/useMachineProcesses.ts)
decides the connection state once: live, paused, reconnecting, stale, offline or refused.
A held answer keeps memory and withdraws CPU. Refused access or a Machine leaving the
inventory clears it. The generic transcript tool view renders an agent's
`session-summary` result; it has no dedicated card.

The [protocol process Action family](../packages/protocol/src/actions/specs/machineProcesses.ts)
owns list/get/check, Stop, Start again, Kill and Left-behind cleanup. In 0.3
development, call `machines.processes.list` with `sessionId` and
`view: 'session-summary'` for one observation of the Session's owned processes.
The finite read uses the same membership and CPU and memory coverage as the
Session Resources watch, including warming and missing readings. Use the
associated-work list for linked terminals, Runs and services.

Destructive execution re-reads evidence and checks the daemon-issued generation ref and expected
owner/level. Refs identify processes; they confer no authority. Stop dispatches through
the existing lifecycle owner; deliberate Session end stamps stop intent before signalling
so the respawn owner does not treat it as a crash. Start again uses its own Action
approval setting and keeps the service's original reviewed effect digest on the same stopped-root record; definition changes return the
launcher's existing review-required result and use the existing review flow.
For a Session, Start again returns its next-message wake behavior after an
identity-only read and the same requester/generation checks. Service and browser
restarts reuse their retained reviewed declaration; an enriched read remains
available when native marker evidence is needed to establish that root.
In current 0.3 development source, each owner row's `canStartAgain` comes from
the exact live process root's retained `startAgain` callback. Missing or false
means the UI offers no Start again button. Language-server roots retain a
callback to their existing session restart owner: it starts only that server
and replays its open documents, including unsaved buffers. Closing all documents,
disposing the session or replacing its generation makes the old callback refuse.
Both controls use the existing `machines.processes.stop` and
`machines.processes.startAgain` Actions with their family approval defaults.
Stop and lifecycle-backed tree Kill share the same ended-member accounting:
`freedBytes` sums the admitted members' last measured memory only when a fresh
census confirms those generations ended. Survivors and unreadable disappearance
do not contribute; this is process-memory accounting, not a measurement of the
machine's physical free-memory change.

Each Action has its own user approval setting. Stop/Kill and cleanup default to Ask first
on agent/MCP/CLI; there is no cross-Action approval delegation or extra floor. Set Actions
declare the shared `approvalNarrowing` contract: a person can reduce, not expand, the
reviewed set. The Left-behind selector's count and cleanup refs are the same filtered,
deduplicated set; cleanup never sweeps unseen rows and reports ended/skipped outcomes.
The machine custodian may stop or kill a guest Account's work. On guest-owned rows,
the Action asks by default and the Processes dialog names whose work will end.
Physical custody does not authorize guest Home reads using the custodian's credentials.
When releasing a port ends a Session's own shell, the Action asks by default and
the dialog explains that this closes the terminal. The person's saved approval
setting applies to each of these Actions.

All processes is the custodian-only `processes.allProcessesVisible` opt-in in the one
machine resources policy, changed through `machines.resources.policy.set`. Not-Happier
rows carry name/group and metrics, never command, cwd or owner tag; only a same-OS-principal
single process may be ended explicitly, never its tree or by automatic policy. Use
recipients see their own attributed owners and a count of others' work. Plugin
managed services retain host-admitted requester evidence through their existing
service custody; explicit daemon preflight and shared-provider producers borrow
the startup Machine/Account authority. A missing Session is not requester evidence.
Unavailable requester or display identity withholds only the affected rows,
including their commands and history, while known rows remain available.
An Environment's admitted native-container fence is the explicit exception to
same-OS-principal row visibility: current Environment read authority can disclose
contained process names and resources even when its OS user differs. This does not
assert equal OS principals or broaden procfs command, cwd or environment reads to
other users. Unrelated host processes retain the aggregate-only other-user boundary.
In current 0.3 development, the custodian's Machine view also reports an
`unverifiableCount` for ownerless unknown census rows and withheld requester rows. These rows supply no
commands or cleanup operands; recipients and Session-scoped reads omit the count.
Session ceiling presentation consumes the existing Linux ceiling owner's observed
charged-scope bytes (including cache), limit and five-minute throttle delta.
Until a full five-minute observation is available, the throttle count stays
unknown, not zero. No second census, timer or process-memory estimate supplies
these facts.
The same policy's nullable `processes.toolIdleCloseMs` controls documented tool-idle
environment injection at the next Session start; Off adds nothing, and authored
environment values win over the default five minutes. The variables are documented in
`processes/toolIdleTimeouts.ts`. Session, execution-Run and inactive-Session producers
carry them with the rest of the captured Session environment through
`agent/runtime/launchEnvironment.ts`, which preserves explicit overrides and unsets;
native Agent children inherit those values without a new policy read.
Guard's Agent tools controls
write idle-close and browser concurrency through the existing resources-policy
Action; they do not introduce another policy store or approval floor.

In unreleased 0.3 source, the
[`productSource`](../apps/cli/src/daemon/browser/sidecar/productSource.ts)
launch owner admits agent browser sidecars and finite Design renderers. By default
Happier sets no concurrency limit. Set a positive `processes.browserMaxConcurrent`
in Machine Guard or through `machines.resources.policy.set` to limit new engines.
Use `null` to clear the limit. A limit change applies to the next launch.
Starting and stopping engines occupy slots, and additional views of an admitted
Session reuse its engine. A failed open with no usable views retires its engine
through the profile lifecycle once sibling commands settle.

At the configured limit, the daemon returns `browser_limit_reached` with the
active count and configured limit. Browser commands mark the refusal retryable
with known no-effect completion. Retry after an engine exits or raise the limit.
Close and cleanup settle the engine through its existing launch and profile
owners before releasing its slot. Tool-idle close remains separate.

Doctor's process section projects this owner through `machines.processes.list`; its
cleanup projects the confirmed Left-behind Action with terminal confirmation. Without
a reachable daemon it reports only narrow lifecycle/root facts. Those retained root
classifiers support daemon identity and reattachment, not a second process ownership
or runaway cleanup algorithm.

### Local service command deadlines

Local service install/start/stop/restart commands delegate their execution deadline
to the CLI's service lifecycle owner, rather than imposing the generic 60-second
subprocess cutoff over its OS-command, ownership-wait and recovery budgets.
`resolveLocalHappierCommandTimeoutMs` supplies this policy to both local command
adapters, including scoped Home commands. Task cancellation still terminates the
immediate command child; it does not promise OS-service rollback. Read-only checks,
install dry-runs, authentication claims and SSH execution retain their existing
deadlines. The local adapters keep their distinct release-environment behavior.

The daemon service command runner also has no standalone subprocess cutoff.
Blocking `systemctl` commands defer to the unit/manager's start and stop timeouts;
`launchctl` and Windows Task Scheduler commands defer to their platform managers.
An explicitly supplied containing service deadline still bounds every command.
`HAPPIER_DAEMON_SERVICE_COMMAND_TIMEOUT_MS` no longer imposes a competing limit.
This does not change daemon shutdown grace or the service ownership readiness wait.

In development source, a macOS service stop captures the service PID with
`launchctl print` before `bootout` and waits for the captured process's exit
notification before returning. Relay Host checks its terminal service state after
that wait. The native observer holds an idle-sleep assertion while it runs and
uses the containing operation's cancellation and deadline, when supplied.

Managed enrollment consumes service CLI failures from their `--json` stdout through
the protocol's guest-failure selector. The retained cause carries the service step,
safe command program/action and native exit status, signal or process error code
when available. Arguments, scripts, native output and arbitrary JSON fields are
excluded. An unrecognized response retains a null cause and the CLI exit status;
it is not interpreted from stderr. Previously stored redacted stderr tails remain
readable, as do diagnostics from the separate native-process daemon-start path.

### Desktop startup and renderer admission (development)

In unreleased development source, Tauri's `desktop_startup.rs` owns setup ordering and
required-versus-optional failure handling. Autostart, updater and debug logging failures return
unavailable reasons through the existing tray notice rather than aborting the shell. A failed
Windows configuration-directory lookup retains default chrome and reports incomplete persistence.
Actual main-window creation remains required. Tray setup remains required on Windows and Linux,
where it owns Quit, and for a tray-only launch; the normal macOS window can use its app menu.
The updater retains its setup failure so later checks return that reason instead of accessing
missing plugin state.

Electron's selected renderer origin is shared by its window and IPC admission owner. Main-window
navigation and redirects stay at that origin; new windows are denied and HTTP(S) links open in
the external browser. Only the actual main frame of the owning window can invoke native commands.
Ordinary invocation no longer performs evaluation logging. Both desktop hsetup stdout transports
pass valid first-party JSON lines without the former 16 KiB line cap; protocol validation,
cancellation and retained-event/stderr boundaries remain with their existing owners.

These source contracts still require loaded native-platform validation; they do not establish
release availability or independent security approval.

### Desktop main-window chrome (development)

Current development source keeps compact integrated window controls in the left sidebar by
default on Windows and Linux; macOS keeps its native traffic lights. Windows users can opt into
**Use Windows title bar** in desktop app settings. The UI derives effective controls and drag
regions from the host's returned policy; a saved choice does not claim the frame already changed.

Tauri's native policy in `apps/ui/src-tauri/src/window_chrome.rs` owns its main-window frame. Its
preference owner, `window_chrome_preferences.rs`, loads the channel-local AppConfig file
`window-state/main-window-chrome.json` before creation, including tray recreation. A setting change
applies immediately; a failed save retains the applied runtime mode and exposes the persistence
failure for retry. Both modes preserve Tauri's close-to-tray behavior.

Tauri window geometry is owned by `window_sizing.rs`, separately from chrome preferences.
`WindowSizingState` keeps one app-lifetime normal-frame persistence owner for the main window
and app windows, using their existing `window-state/<label>.json` files. Writes use logical outer
geometry; readers still normalize physical predecessor values. One trailing debounce saves the
latest change, while destruction, admitted Quit, actual exit and Windows updater installation
flush pending frames. Failed writes remain pending, and minimized/fullscreen or maximized geometry
does not replace the normal frame. Controls and persistence share the chrome owner's native
presentation-state read; Linux uses current GDK flags instead of lagging GTK/Tao transition caches.
Restoration selects the remembered connected monitor before
applying its scale and translates outer dimensions to Tauri's inner-size API. Main-window caps and
app-window work-area recovery remain separate sizing policies. Wayland does not support restoring
absolute window positions. This is development-only behavior.

The experimental Electron host uses its main-process `apps/desktop/src/main/windowChrome.ts`
owner for creation and policy replies. It saves the Windows choice in `window-chrome.json` under
Electron's user-data directory. Electron's frame is set at creation, so settings show
**Restart Happier to apply this change.** while the saved choice differs from the current frame.
Changing the preference keeps the current window and webviews alive; a failed save remains visible.
These are unreleased development changes. ActualTitleButtons compatibility has not been tested.

### One CLI per computer (desktop setup, plan R12)

In current development source, local setup and service Start/Restart share
`waitForMachineOnline` in `packages/cli-common/src/systemTasks/executors/enrollMachineFlowExecutor.ts`.
Standalone setup has no readiness phase cutoff: it follows the containing operation's cancellation
and the daemon's existing status observations. A failed native service command or an observed daemon
exit settles the operation with a typed failure and daemon-log guidance. An explicit timeout remains
the caller's containing-operation budget; setup does not add a shorter one.

In current development source, the desktop shell registers each release channel's custom URL
scheme (`happier`, `happier-preview`, or `happier-dev`) through Tauri's deep-link plugin.
The existing single-instance plugin forwards running-app links on Windows and Linux; macOS
receives Opened events. The main-window presentation owner handles revealing or recreating the
window. `installDesktopDeepLinks` subscribes before reading the plugin's startup URL snapshot
and delegates URL interpretation to the existing system-path classifier and terminal-connect owners, preserving V4 Home custody and released
update-required decisions. The renderer uses `desktopHost` and enables this plugin bridge only
for Tauri; the parallel Electron evaluation has no deep-link plugin IPC.
Terminal links reach `/terminal/connect` with pairing material in the fragment, where the
terminal URL reader accepts the bundled webview's `tauri://localhost` route carrier while
server addresses remain HTTP(S)-only. Router-provided fragments are resolved against the canonical
terminal route even when browser history still shows the previous page. Existing confirmation,
sign-in recovery, and URL clearing apply. This adds no automatic pairing approval. On phones,
`redirectNativeSystemPath` sends both link forms to `/terminal`, which asks the same question. Channel-specific schemes allow installed channels
to coexist; the CLI's default
`happier://` link targets stable. Registration and cold/running/tray-only launches require live
OS validation; macOS registration must be checked in the installed application bundle.

In current development source, Tauri opens external OAuth sign-in in the system browser when
the server acknowledges the installed channel's callback scheme. The server binds its existing
OAuth attempt to that registered app URL. The desktop deep-link receiver matches the returned
attempt against the initiating Home or Account Service sign-in before opening `/oauth/[provider]`.
Back from the browser wait clears that attempt's local continuation. An older server can omit
the acknowledgement, in which case sign-in stays in the renderer and keeps its existing return.


A Happier home runs one CLI: the managed one, or a `happier` the person installed (npm, Homebrew, a
manual copy). The answer lives in `<happier home>/cli-choice.json`
(`packages/cli-common/src/firstPartyRuntime/happierCliChoice.ts`) and is read by the one resolver,
`resolveExplicitOrInstalledLocalFirstPartyCommand` (`systemTasks/executors/happierJsonExecutor.ts`):
env override → repo checkout → **own** (the kept CLI; a kept CLI that disappeared fails
`cli_choice_required`, never a leftover or fresh managed copy) → the installed managed CLI → while
nobody answered, the `happier` a new terminal runs first when it is not the managed one → acquire.
So no read acquires a second CLI before the question.

- **The question** (`setup.cliChoice`, step `setup.thisComputer.cliChoice`) is the setup executor's
  first step, before acquisition or any write (`apps/bootstrap/src/systemTasks/happierCli.ts`
  `inspectLocalHappierCliChoice`). It is asked when the terminal's first `happier` is foreign and
  nobody answered, when the kept CLI disappeared (`missing`), when the kept CLI cannot serve setup
  (`belowSetupFloor`), or from Settings (`reconsiderCli`). 0.3 has no version floor: "can serve
  setup" is the same `server help` proof of `server set --no-use` the executor requires
  (`serverHelpSupportsExplicitHomeSetup`). `keepBlockedBy` names a managed CLI that answers first
  through a route Desktop did not create (the installer's link); the executor then refuses **Keep**
  (`cli_choice_unanswered`) as the UI does. A dismissal fails `cli_choice_unanswered` with nothing
  written; **Keep** on a missing CLI fails `cli_own_missing` with nothing written.
- **Manage** records `managed`; PATH exposure (`ensureHappierCliPathExposure`) then writes the
  managed line even though another `happier` resolves (on Windows the managed dir is moved ahead of
  it and the move recorded in `HAPPIER_DESKTOP_PATH_MOVES`). Without an answer, a foreign first
  `happier` means PATH exposure writes nothing and reports it as `existingCommand` (INV5).
- **Keep my own** records `own`, removes only the PATH lines Desktop wrote (Windows moves are put
  back while they still hold), runs every command with that CLI (an `override` pairing, so the
  attended approval applies), and `resolveManagedDaemonServiceShimPath` proposes no managed shim, so
  the service runs that CLI. A kept CLI that cannot serve setup keeps the answer and fails
  `cli_own_below_setup_floor` naming its own update command; it is never replaced.
- Either answer given in a run is the consent to switch the service's CLI: the service disposition
  owner (`resolveBackgroundServiceSetupReconciliationDisposition`, `runtimeChanged`) runs the strict
  `service install` (which rewrites a definition whose launcher differs; its failure fails setup)
  and a restart.
- `daemon.service.status.v1` reports `cliChoice: { mode, otherCli }` (the kept CLI or an old copy,
  with its shown-never-run removal and update commands from `happierCliOrigin.ts`), and a status read
  that fails on the CLI the question is about fails `cli_choice_required`, so the app routes into
  setup instead of a Retry.

Limits: nvm/fnm/volta shims are not detected; machine-level Windows `Path` entries still precede the
user `Path`; desktop setup never rewrites the terminal's own default-following service (D3), so after
**Manage** a user service installed by the old CLI keeps its launcher until it is reinstalled.

### Default-following and pinned services on one server

For a terminal install of a pinned service, use
`happier --server <profile-id> service install --instance <service-id> --autostart on-demand --json`.
`--server` is a root prefix flag and selects the saved Home profile; `--instance` names the service
and does not select a profile. The service id may differ from the profile id. Address later service
status/start/stop/restart commands with the same prefix and instance. If the caller inherits a
`HAPPIER_DAEMON_LIFECYCLE_SCOPE_ID` for another Home, clear it before invoking this command: the
root profile selector updates endpoint/profile selectors, but not the inherited lifecycle scope.

In current development source, status attributes an installed service to this Happier home only
when its definition declares the same home. A default label, systemd unit or scheduled-task name
is global to the OS user and ring; finding that name alone does not establish ownership. On Windows,
the registered task's wrapper decides before a candidate wrapper in the invoking home. Foreign or
unknown homes report no installed service or autostart mode here. Targeted start, stop, restart and
uninstall fail with `foreign_home_service` before changing definitions or OS jobs. Raw inventory
retains foreign services for diagnostics and install-conflict reporting. The desktop's aggregate
controls consume only this home's installed managed identities, so a running manual daemon cannot
authorize stopping a foreign default service.

A daemon's lock is per Happier home and server, so one server has one owner. When the server the
default-following service follows has this home's pinned service (for example after a terminal
`server use <Personal Home>`), the pinned service owns it and the default-following service stands
by. Only a pinned service its manager is running or starting counts (launchd has it bootstrapped,
systemd reports it active/activating/reloading, Task Scheduler reports it running — the state
`service stop` changes; an unreadable state still counts); a stopped one serves nobody, so the
default service serves that server as before. `apps/cli/src/daemon/ownership/daemonServiceInventory.ts`
owns the rule (`selectPinnedServicesServingServer`, `resolveDefaultFollowingStandBy`,
`evaluateDefaultFollowingServiceStartup`; `readBackgroundServiceActivity` reads the manager state):
- at startup (`daemon start-sync` from the service definition, or its self-restart) the
  default-following daemon logs which pinned service serves the server and exits 0, which launchd
  (`SuccessfulExit=false`), systemd (`Restart=on-failure`) and Task Scheduler (restart on failure)
  all treat as "stay stopped" until the service is restarted for another selection or at the next
  login;
- the `server use`/`server set` follow-up (`backgroundServiceFollowUp.ts`) names the pinned service,
  asks no authentication for the new server, and offers the restart only so the default service
  stops serving the server the terminal left; `--json` reports the same follow-up as
  `data.backgroundService` (`servedByPinnedService`, `commands`) instead of skipping it;
- `service install|start|restart` of the default-following service still applies the service plan
  but does not wait for its daemon to own the server: it reports the stand-by (`--json`:
  `standingBy: { serverId, servedByPinnedService }`) and treats the pinned owner of that server's
  lock as no conflict.

## API client architecture

In 0.3 development, Home's packet dispatcher acknowledges an unregistered event
with `RPC_METHOD_NOT_FOUND` and the event's method name after connection admission
has installed all handlers. This includes direct Machine events such as terminal
capture/finalize. The CLI ACK owner preserves the refusal as a non-retryable
`RpcError` before a domain response schema reads it; it adds no timeout or retry.
Registered handlers retain their own operation lifetimes and response contracts.
An older Home without this dispatcher cannot produce that refusal and must be
upgraded.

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
- Session creation (`POST /v1/sessions`) with mode-compatible metadata/state.
- Machine registration (`POST /v1/machines`) with mode-compatible metadata/daemon
  state.
- Other CRUD actions through `ApiSessionClient` and `ApiMachineClient`.

### WebSocket

```mermaid
graph LR
    subgraph "ApiSessionClient"
        S_In[Receive: update]
        S_Out[Emit: message, update-metadata,<br/>update-state, session-alive, usage-event]
    end

    subgraph "ApiMachineClient"
        M_In[Receive: machine updates]
        M_Out[Emit: machine-alive,<br/>update metadata/state]
    end

    Server((Socket.IO)) --> S_In & M_In
    S_Out & M_Out --> Server
```

`ApiSessionClient` (`src/api/session/sessionClient.ts`) connects to Socket.IO as a **session-scoped** client:
- Receives `update` events and parses the Session's explicit plain/encrypted message
  representation, decrypting only the E2EE branch.
- Emits `message`, `update-metadata`, `update-state`, `session-alive`, and acknowledged
  `usage-event`. Usage Events use `POST /v2/usage-events` while the Session socket is unavailable.

#### Session metadata authority

`ApiSessionClient` takes explicit metadata authority and transport dependencies.
The transport supplies the Home URL, Session socket factory, and optional Account
updates socket and token refresh. `ApiClient.sessionSyncClient` composes the
ordinary Account transport, preserving AccessKey provisioning. Restricted runtime
composition supplies its exact Session transport without that provisioning path.
Session HTTP operations retain the injected Home even if the process changes its
active Home. These dependencies are development architecture. The restricted
Runner now has a pre-Session, content-free credential-selection/readiness producer,
but the feature is default-on with
`HAPPIER_FEATURE_SESSIONS_EPHEMERAL_RUNNER__ENABLED` as the operator opt-out —
the ordinary shipped-bit shape in [feature-gating.md](./feature-gating.md). It is
unreleased, not off: the composed Runner, broker and native-host journeys are
release checks, so this is not an availability claim.

Current development Session detail readers keep the negotiated
`accessProjectionVersion=1` response strict. A rejected envelope or current
projection reports `session_detail_invalid_response` with the rejected schema
and structural issue paths/codes, never payload values. A missing negotiated
detail route reports `session_detail_projection_unavailable` with HTTP 404,
not a schema rejection or a legacy-list fallback. The ordinary JSON command
error mapper retains the diagnostic message; these local transport codes do
not extend the public Session-control error union.

The metadata authorities are:

- `{ kind: 'owner', credentials }` — the ordinary CLI/daemon composition. It
  opens and reseals the layout-1 owner envelope, writes owner Agent state,
  converges Account settings, and joins the Account-wide user-scoped socket.
  In 0.3 development source, a Session host shares that stream per Home and
  credential. An active standalone or hosted stream reconnects independently
  of the Session socket and replays missed changes through the Account cursor.
- `{ kind: 'shared_editor' }` — a restricted Session-runtime composition that
  holds only the Session data key and a Session-scoped runtime token. It writes
  the shared projection through the server's `shared_editor` tuple mode, never
  reads stored Account credentials, never refreshes its token from Account
  storage, and does not open the Account-wide user-scoped socket. Owner-only
  operations (owner Agent state, current-publisher metadata,
  Session user-input admission, Account settings) fail with
  `session_owner_authority_required` before any effect.

In 0.3 development source, the daemon can lend a protected Session its
requester's Pending delivery, ready preview and autonomous check-in preferences
over the peer-verified account-currentness stream. The stream binds the same
Home, Account, Session and bearer admitted at launch. The requester's Settings
publication advances the settled revision on unrelated saves without waking
Pending. A claim held by the Settings barrier can wake once the policy allows
delivery. Withdrawal clears the projected preferences immediately. Hosts
without the stream use the typed admitted-facts RPC. If the daemon that adopts
a Session lacks its requester admission, the preferences stay unavailable
until the Session relaunches with that admission.

In 0.3 development source, a current-publisher metadata precondition requires
the existing registration's `publisherGeneration`. Ordinary heartbeats advance
reachability without replacing that registration; publisher replacement or a
legacy lease reclaim invalidates its captured proof. A missing generation is
rejected, not treated as timestamp-only metadata authority. Historical takeover
additionally retains its exact captured `committedFenceMs` precondition.

A shared editor may only write the fields the canonical
`SessionSharedMetadataV1` schema admits (`summary`, `agentPresentation`,
`externalSessionOperationPresentationV1`, `publicAgentState`); owner-only fields
are refused by that schema instead of being dropped. Scoped reconnects recover
through the exact Session transcript and snapshot owners without reading an
Account profile or Account changes cursor.

`ApiMachineClient` (`src/api/apiMachine.ts`) connects as a **machine-scoped** client:
- Sends `machine-alive` heartbeats.
- Updates machine metadata/daemon state with optimistic concurrency.
- Receives machine updates and merges them locally.

In 0.3 development source, ordinary Machine publishers authenticate their
credential once at connect. After joining the revocation room, Auth checks that
the verified token's retained epoch and Account status are still current before
protected rooms or handlers become usable. This closes an in-flight-connect
sign-out window without verifying the token again. Later beats and Machine
publication handlers consume
that admission; Account revocation closes the open stream through the existing
socket eviction owner. Presence still checks the installed publisher's custody,
installation and availability under the Machine write lock, and retains its
monotonic observation/deadline fence. Semantic beats advance only `active` and
`lastActiveAt`, not content timestamps, versions or Account changes, and tell
nobody. Going online, going offline, reconnecting and changed work each push
their own content-free fact to current recipients.

In 0.3 development, any observed daemon socket disconnect withdraws Online
presence immediately, including transport close or ping timeout. The current
socket owner prevents a retiring predecessor from taking its replacement offline.
An authenticated reconnect pushes its existing recovery hint even when the stored
active bit survived, so current recipients can clear a prior unavailable verdict.
Heartbeat deadlines cover loss that Home has not yet observed; native VM power
never supplies daemon presence. A running resource awaiting its started daemon
uses the existing Starting presentation.

Current development UI does not independently expire a Machine from the age of
`activeAt`. The server's Machine-presence deadline owns expiry, commits
`active=false`, and publishes that content-free fact with the last admitted
heartbeat time. A Home/Account transport withdrawal makes retained presence
unknown; a fresh scoped inventory read or activity ingress restores observation.
The UI's intentional visibility pause is not such a withdrawal: retained presence
stays until the resumed transport's fresh presence replaces it.
These rules differ from the released age-based readers above. They do not
guarantee recovery from a failed cross-node Redis publication while the reader's
transport stays connected; that gap belongs to cluster transport reconciliation,
not to a second client expiry clock.

In 0.3 development, daemon-state publication has one in-flight write per Machine
client. Pending owner updates compose against the latest admitted state; newer
values replace older pending values for the same field. A version conflict rebases
those updates on the server's returned version and state. Transport and content-key
failures settle the current demand instead of starting a timed retry loop; a later
owner change or reconnect can request publication again.

Managed activity publishes only changed aggregate decisions. Operation progress
and healthy observations preserve the established idle interval; material work
edges invalidate it. Per-item planners subscribe to the inventory's facts channel,
so one Session settling still wakes its planner while another keeps the Machine
busy. Liveness remains in `machine-alive`, outside daemon-state content versions.

### Encryption

```mermaid
flowchart LR
    subgraph "Client-side"
        Plain[Plaintext Data]
        Mode{Persisted mode}
        Encrypt[encryption.ts]
        Envelope["{t:'plain',v}"]
        B64[Base64 Encoded]
    end

    Plain --> Mode
    Mode --> |e2ee| Encrypt --> B64 --> |send| Server[(Server)]
    Mode --> |plain| Envelope --> |send| Server
    Server --> |E2EE receive| B64 --> |decrypt| Encrypt --> Plain
    Server --> |plain receive| Envelope --> Plain

    style Plain fill:#e8f5e9
    style B64 fill:#fff3e0
```

The CLI enters `src/api/encryption.ts` only for persisted E2EE content with real
matching material.
- Plain Session, Machine, Artifact, and domain-owned KV values use their strict plain
  representations and are intentionally server-readable.
- A token-only credential has zero Account E2EE material. Device-local keys may seal
  local secrets but are never uploaded or substituted for Account material.
- Some plain and encrypted values use base64 on byte-oriented routes; base64 is an
  encoding, not an encryption claim. See `encryption.md`.

## Terminal hosting (development)

### Session terminal workspace (0.3 development)

The client's existing AppPane scope owns device-local terminal tabs, horizontal
SplitCanvas layout, focus and list visibility. These are views, not another
process registry. The daemon's terminal manager remains the PTY authority;
`daemon.terminal.list` projects its current entries without creating or reaping
processes. Older daemons without that method cannot supply the cross-session
Jump group. Borrowed terminal views are read-only at the client's transport
owner, and closing them or an Agent attachment never stops that process.
Closing an owned shell stops its PTY before removing the view; hiding retains it.

Session attach checks the exact owner Session on the requester's Home. A
retryable Home failure while reading its workspace returns
`project_requester_home_unavailable`. Opening a PTY still requires a successful
workspace read under the same Account and Machine custody.

Declining an open records `openCancelled: true` on that same device-local member.
Desktop/phone leaf replacement and renderer readiness retain its not-open state;
only an explicit Open or Restart clears the decline and runs normal admission
again. This is presentation intent, never a reusable approval or a PTY identity.
Closing the member removes the fact with it.

Package-script launch intent is resolved after directory admission by the existing
Local services run-target owner and admitted through the finite Project Action
owner. Its reviewed native executable, argv, cwd and environment reach the same
PTY manager directly; display previews are never executable authority. This finite
terminal execution is separate from starting a long-lived declared Project Service.
The latter, including declared native package scripts, uses
`local/services/launch/projectDeclarations.ts` and the existing managed-process
supervisor without a finite execution reservation. A portless Service can remain
running without an address; optional owned-tree endpoint observation is not a
readiness requirement and ambiguous listeners produce no address. Terminal URL
discovery separately reuses the existing output detector and `terminal_url`
inventory. These are 0.3 development-source contracts, not stable or preview
availability; the redesigned strip, list, Jump and phone controls require the
terminal UI integration.

Finite Project commands use the same `TerminalPtySessionManager` with a direct
executable/argv/cwd and the final native environment. Admission acquires a
`holdUntilExit` on that terminal. There is no terminal-count eviction or
hard-coded idle reaper. The Off-by-default Guard idle-terminal rule skips
finite holds and pending or unconfirmed stops. Its anchor is actual PTY I/O,
not output polling or attachment. Prompt-only shells close after the selected
idle delay; a running foreground command receives the selected warning lead
and Keep running reanchors the same terminal. Unknown foreground evidence
is ineligible. Closure uses the PTY owner and records surviving detached work
with the existing process owner, without a process-tree kill. The
`closed_terminal` Activity receipt offers Reopen and does not publish a
rail automatic-action dot.
Keep running uses the requester's existing Use admission and the warning owner's
attribution: recipients can cancel their own Session or PTY warning, while the
Machine custodian can cancel any warning. Session idle and memory warnings share
the same Guard visibility check and warning record. This does not permit Guard
policy, Session ceiling or Activity Undo writes, which remain custodian-only.
`waitForExit` observes real exit, including nonzero, rather than shell readiness;
abandoning an observer leaves the process running. `requestStop` delegates to
the existing cross-platform process-tree owner and keeps retained output and
the hold while stop is requested or unconfirmed. A root exit after an
unconfirmed descendant stop cannot settle the operation or release that hold.
This manager contract is current development source. Script/setup/ad-hoc
ingress, shared requester authorization and the composed app journey must
consume and verify it before their integration is considered complete.

Standalone Project shells use an exact accepted `WorkspaceAddressV1`, not a fake
Session. Opening or restarting an own-Project Shell uses the existing terminal
approval and prepares its native execution environment without running setup
commands or requiring setup consent. Explicit setup and finite commands retain
their setup-consent flow. The Machine RPC owner resolves the requester's current
Account Project
rows and privately stamps Home, requester, Machine installation and accepted
checkout onto the actual PTY. Logical keys are scoped by that custody; list,
read, input, resize, ACK, restart and close recheck it before disclosure or effect.
Project reattachment and owned-view close use the list request's qualified
Workspace address; a copied logical key and the same physical root cannot
select a shell belonging to a different accepted Project association. Unqualified
listing remains the existing current-authorized Session/Jump census.
Restricted Runner Session terminals retain the existing exact Session receiver
authority. Ordinary own-Account Session shells freshly read the authenticated
owner projection and private root, using the canonical Machine-locality and
replacement proof rather than requiring a Project catalog association. Restart
and close observe process exit after requesting the
existing process-tree stop; detaching a borrowed view does not stop its process.

The Machine page's Open terminal Action opens an unqualified shell in the
Machine's home directory for its current custodian with manage authority.
The same Machine RPC owner enforces filesystem policy and stamps Machine
custody onto that PTY; it does not require an accepted Project checkout.
Explicit Project and Session targets retain their respective authorization.

This is development-source behavior, not loaded-runtime certification. Foreign
Project shells remain unavailable where the transport supplies Machine admission
without requester Account Project-row authority and E2EE material. The daemon
does not substitute custodian credentials. Retained predecessor terminals without
private requester custody have unknown attribution and cannot be selected for
requester-revocation cleanup by guessed paths or logical keys. A freshly proved
Session owner can reuse an existing exact Session/root association; that does not
infer standalone predecessor attribution. Revocation closes stamped interactive
shells even when presented in a Session, while held finite work remains with its
existing finite cancellation owner.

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
The interactive chooser belongs to serialized prompt injection. The injector
freshly checks visibility, sends one Escape when needed, and verifies closure
before writing prompt bytes; failed closure defers delivery through the existing
retry owner. Exact Connected Account application only wakes Pending, even without
a terminal control port. The dialog broker retires inherited app questions for
this chooser and leaves its keys to the injector.
The Rewind message selector owns keyboard input even when its only focused row is
`(current)`, so that row is never treated as a prompt draft. These keyboard semantics
follow [Claude's interactive-mode contract](https://code.claude.com/docs/en/interactive-mode).

Terminal hosting selects where an interactive session runs; it does not create
another Happier session registry. Happier owns session identity, Agent
configuration, transcript ingestion, permissions, and recovery. The terminal host
provides the process and screen; `terminal/attachment` persists their association
and owns attach, stop, and host disposition.

Zellij command panes inherit the native server's environment. The Zellij adapter
therefore passes the same launch environment when creating the server and submitting
the command, through its shared background-server launch path. Launch-only passthrough
values remain in the process environment rather than the one-shot launch-spec file.
Claude's existing spawn owner disables prompt suggestions through that environment;
the readiness parser continues to protect genuine user drafts.
In 0.3 development, Claude's ordinary queued prompts and turn-neutral inputs retain
the terminal host's quiet-period guard without predeclaring `user_typing`.
That deferral reason describes an observed blocker, not a permanent input policy;
stamping it on every input prevents even an empty, ready pane from receiving text.
All native pane discovery, input, liveness, and cleanup actions use the handle's
session name, so a second host cannot query or control another server.

Terminal-host setup failures retain `SPAWN_FAILED` with optional, Protocol-owned
`terminal_host_unavailable` detail. The session spawn action consumes that detail into
its existing non-retryable `incompatible_target` settlement and preserves the optional
`terminalHostError` field. Missing supported Herdr/Zellij installations and an unsupported
running Herdr server are host setup failures, not provider errors. Creation UI offers
installation/update or host selection recovery and retains the draft; other startup
failures keep their existing classification.

Development daemon admission captures the selected runtime's terminal-presentation
result before Session commit. Only `runner` presentation hosts the Happier controller;
`managed_terminal` and `provider_attach` keep it headless and present the selected
runtime's prepared native process. The private runner bootstrap carries
`terminalHostOwner: 'runtime'` for those two presentations. Both normal and deferred
Session initialization still report the controller to the daemon, while the selected
runtime owns attachment persistence, terminal binding, and fallback notices. Existing
bootstraps without that field retain ordinary controller startup behavior. The private
runtime request carries the admitted host context separately from metadata describing
a terminal that actually exists.
Herdr's exact socket is admitted before provider-specific authentication changes the
child environment; an explicit socket never falls back to another ambient server.

For a signed foreground start with plain terminal placement, the CLI opens the
Session's existing Agent-terminal stream on the admitted Machine. When the runtime
offers native provider presentation, the Session switches to local mode and starts
the native client in an auxiliary held PTY through its admitted launch identity.
On Linux with isolation enabled, the auxiliary client borrows the Session's
selected native placement. The primary Agent keeps custody of its launch files,
MCP bridge and provider socket. The same Session retires the client on Switch
to remote or Session shutdown.
Viewer detach ends the stream without stopping the Session.

Optional server-backed presenters use the adapter's single private launch handoff.
Local attachment becomes available only after the native OS spawn receipt, within the
existing Session startup deadline. Failed preparation leaves the admitted controller
remotely usable; an unknown handoff retains its exact custody rather than replaying
creation. The existing daemon heartbeat retires positively dead optional owned
attachments without ending their live controller or automatically reopening a client.
Controller recovery distinguishes these optional clients from session-bearing hosts:
the former can be disposed before continuation, while the latter retain their existing
control and recovery fences. Borrowed shells are never destroyed by this owned-host
supervision. Existing-session continuation leaves the optional client remote until an
explicit Attach request. After that client has retired, Stop still requires positive
daemon ownership and current OS process-identity proof before terminating its headless
runner; a missing session-bearing host remains fenced.

For an optional presenter, normal runner exit retains marker evidence only while an
owned or legacy terminal descriptor is current, or custody cannot be read reliably.
Verified absence and borrowed-shell custody release the marker after terminal-finality
and exit staging complete. The initial attachment's historical publication is not
current custody; unexpected daemon recovery retains its separate existing policy.

The daemon's `spawn/routeSpawnModeAndWaitForWebhook.ts` keeps headless ACP runtimes
headless and routes supported interactive runners into the selected host.
`spawnAdapterHostedSessionAndWaitForWebhook.ts` reuses normal daemon registration
and webhook completion for zellij and Herdr. Agent runtime factories supply the
runtime and its local-control capabilities; `engineRegistry/nativeAgentSession.ts`
binds their terminal or provider-attach surface into the existing mode loop.
For a running Agent, the foreground client uses the Session’s admitted endpoint
and native session identity. Project preparation belongs to the Agent launch. The
foreground attach still admits the requester and checks access to the endpoint.
If the client cannot open, the terminal follows the Session and shows the reason
and how to retry with `happier resume`.

Agent Manager is an explicit terminal-host preference. Its adapter creates a terminal
row, uses the one-shot private launch handoff, and records the row id, its tmux
session and window, and the private server socket. The existing tmux transport
services control and liveness against that exact socket. Cleanup uses the recorded
socket to select Agent Manager’s tmux root for Close and confirms the terminal
is gone at the same target.

Herdr Core is an explicit terminal-host preference for the unified Claude
runtime. The daemon checks the exact endpoint selected by the Session's launch
environment and working directory against Herdr Core's generation and methods
before starting the controller. The runtime adapter checks that same endpoint
before creating the managed terminal, and hands off the private launch through
the shared one-shot terminal launch spec. Headless runtimes keep their usual
presentation. Managed Session targets cannot use the daemon machine's external
terminal host. Herdr Core attach and control use the recorded socket and terminal
address. The managed runner's command and session label distinguish it from a
replacement shell at that address. Confirmed-dead retirement removes a finished
owned terminal and leaves a live replacement shell available.

Initial native configuration options combine persisted metadata and launch preferences
through the canonical configuration-intent writer and snapshot reader, preserving
per-option timestamp precedence. Initial model selection already uses the canonical
public model-selection resolver; it is not a separate terminal-host selector.
Permission startup uses one shared seed-admission owner for the prompt loop and
runtime override synchronization. A saved mode is applied before eager native
startup even when its timestamp was already captured while building the queue.
Subsequent metadata changes still require a strictly newer timestamp; explicit
launch permission intent keeps its existing precedence.
Codex App Server and OpenCode server prepare their native TUI attachment against
the existing Agent session, rather than starting another conversation.

Managed provider-attach declarations retain their target and credential-environment
facts even when the host's access resolver is unavailable; attach fails closed
instead of becoming an unmanaged ambient-credential launch. For an in-runner native
TUI, the private host attach request reuses the same managed-services owner's exact
current Session/plugin/contribution/instance projection. Its client environment stays
runner-local, and currentness is checked again after executable/version resolution
before spawning. Original runtime-occurrence callers retain their existing lookup;
projection consumers use the underlying instance identity, not the projection token.
Independent Plain-account standalone attach still lacks a private daemon-to-runner
credential transport; this runner-local path does not disclose credentials over the relay.
OpenCode native fork/resume retains a canonical explicitly configured external server
origin through its existing runtime descriptor and external managed-service admission.
An observed managed-server URL is not that authority: ordinary managed-local servers
share the native data-root corpus, so the child may supervise a new endpoint without
copying the parent's private credential.

Herdr transport remains in `integrations/herdr`: direct argv launch, styled screen
capture, input, process inspection, and terminal attachment. In development
builds, both the installed executable and the exact running server require a stable
Herdr release at or after `0.9.2`. Opening Herdr, attaching or focusing a terminal,
and admitting a recovered host use the existing client's version check before
control; recovered-host admission never creates or replaces that server. Claude's unified
runtime lives in `packages/plugins/claude/src/agent/runtime/terminal/unified` and
uses the host's terminal service, composer parsing, and prompt-submission
verification. The parser accepts session names and overflow labels in horizontal
composer rules. Successful terminal writes are not Agent acceptance
acknowledgements.
In development source, Claude normal and shell prompts share one active-input
selection and wrapped-text reader. Shell input can verify an authorized `!` request,
but cannot make the terminal ready for an ordinary message or bypass a blocking dialog.
The Claude-native semantic classifier reconstructs exact shell-request identity while
preserving visible shell input/output. The ordered source reader admits acceptance;
a linked native no-query caveat and output parent produce the existing completion
candidate. Other shell output retains the provider lifecycle. Live local-completion
evidence stays binding-owned until output arrives, independently of echo-retention windows.
In current development source, the shared submission verifier observes staging and
consumption under the native Session scope's cancellation signal, separately from
bounded terminal write/capture commands. Slow Agent redraws do not exhaust a
transport deadline. It submits Enter once and reads the arbiter's existing
accepted/retired custody to stop waiting after provider evidence or manual
retirement. A positively foreign composer fails before Enter through the shared
Claude draft classifier; ambiguous capture remains pending. The same classifier
owns leftover-draft clearing, which independently refuses generation and usage-limit waits.
The Herdr client stages large text in sequential Unicode-safe requests within
Herdr's 1 MiB serialized JSON-line limit, including escape expansion and envelope
bytes. Submission still belongs to the existing verifier: it sends Enter only
after staging completes, and a partial failed write retains the existing
ambiguous-write result rather than replaying the prompt.
Herdr uses a shared default server namespace rather than the generated Agent pane
label. When creating a pane, a saved host supplies the default namespace on resume, while an explicit
named server wins; the label remains independent of either placement choice.

`terminal/runtime/inheritedHerdrRuntime.ts` verifies the foreground wrapper's live
Herdr endpoint and pane. `terminal/runtime/terminalMetadata.ts` reconstructs the
existing handle and distinguishes daemon-owned from borrowed shell hosts.
`plugins/runtime/context/terminalHost.ts` launches a managed child in that current
host and applies its existing attachment disposition: borrowed panes remain
intact when the runner stops, while an explicit stop can destroy a daemon-owned
host. The Herdr terminal identity resolves to its current pane without a separate
persistent index. Child termination and attachment release stay with the existing
host service and runtime lifecycle; normal runtime disposal surfaces cleanup
failures rather than reporting successful retirement. After positive exact-runner
exit proof, Stop may continue the same disposal and retirement pipeline with the
captured attachment identity if normal runner cleanup already removed its descriptor.
Unreadable or replacement evidence is not absence. After old-host physical
retirement is proven, a newer remote serviceability projection is left untouched
while only the old captured local evidence is retired. Borrowed-host release never
disposes the user's pane, and exact metadata retirement and hook-artifact cleanup
remain in the existing disposition owner.
If required descriptor removal fails, Stop reports incomplete retirement and retains
the exact local evidence for retry without disposing a borrowed pane.
A released borrowed pane has no descriptor any more. If its runner dies later, explicit
Stop settles the Session once the runner generation and its lock are gone; the pane that
stays alive belongs to the person.

In current 0.3 development, the daemon Session exit-wait grace governs physical
exit observation before escalation. Owned children supply their process exit
event; adopted runners without a child handle require OS death observation.
After positive death proof for every captured runner, Stop joins the canonical
exit lifecycle, including remainder cleanup and durable retirement, without
applying the shorter physical exit grace to that work. The original caller
receives the settled result; concurrent Stops join the same retirement rather
than duplicating cleanup.
Unconfirmed physical exit still returns `runner_exit_timeout`, and incomplete
retirement retains its tracked runner and cleanup custody. Daemon-wide Stop
with Session cleanup reports `session_cleanup_incomplete` when a Session refuses
completion, so the daemon remains available for recovery.

For Claude Runtime Activity, the development unified terminal subscribes to the
current owned host's existing completion path. The foreground launch runner sends
private native-close proof only after its provider child closes. The host drains
that channel before publishing exit evidence, and the unified runtime settles its
task ledger only for that positive proof. Wrapper death or a post-spawn error alone
reports observation loss even if the wrapper has a numeric exit status. The
subscription is fenced by the captured host handle and released by the existing
runtime disposal owner. Retained and external hosts without owned completion
expose no subscription and cannot prove their provider stopped from pane liveness.
The readiness owner's confirmed dead-pane observation demotes unresolved Activity
to unknown through the same reconciler used for unproven process exit. An
inconclusive liveness observation preserves active facts, and readiness does not
fabricate a process-exit failure for that pane observation.

Claude's development SDK local-mode launch uses a separate invocation lifetime
for hook secrets, endpoint and plugin directory through the existing Session hook
service. Its prepared plan remains inert until the host reports the actual child
launch to the captured native Session runtime. That binding owns local task facts
in the same ledger as SDK queries; stale remote hooks cannot borrow its authority.
The generic process owner retains all physical control. The SDK query execution
adapter also receives the builder's optional direct-provider qualification through
the existing system-tool grant and public Exec projection. It combines that exact
invocation fact with observed process exit or signal before publishing
`providerStopped: true`; generic process exit codes retain their root-process
meaning. Runner and daemon resolution forwarders already preserve this optional
fact. Missing qualification, including Windows shell shims, remains unknown.
The Agent CLI launch
builder explicitly qualifies direct native execution, and the host combines that
qualification with actual child termination before reporting provider closure.
Shell shims without positive provider proof remain observation loss. Preparation,
launch and runtime retirement release hook resources at their existing owners;
cleanup failure reports a default warning and preserves the original failure.
Direct and borrowed physical stop handles share one attempt owner: concurrent callers
await the same attempt, a failed attempt permits retry, and successful cleanup remains
settled. Control return records the stop receipt without adding a second retry policy.
Failed shutdown or an inconclusive process error retains the containing operation's
cancellation listener; successful shutdown or observed child exit releases it.
Cancellation cleanup failures use the default file diagnostic; launch cleanup preserves
both the original failure and a failed physical stop.

The development Session-scoped terminal service can adopt an existing owned host
without launching another Agent. Admission requires the current runner's Session
lock, matching metadata and exact local attachment, and positive host liveness;
unknown or replaced evidence remains fenced. Inherited foreground borrowing takes
precedence, and a changed terminal preference does not replace a surviving owned
host. Claude's retained-host path reuses the Session's existing authenticated hook
endpoint and artifacts. The host receipt alone does not establish native identity:
an authenticated primary hook or statusline observation must match the requested
native session, followed by the existing transcript admission. This is distinct
from a fresh resume launch and does not synthesize a SessionStart hook.
The selected runtime's existing presentation result also declares whether it can
adopt a retained terminal. The daemon delegates an absent controller to that
recovery path only with its attachment-bound control descriptor and an affirmative
runtime declaration. Claude unified declares adoption; SDK and optional native
clients do not. Missing descriptors, uncertain liveness and changed attachments
remain fenced. This declaration permits endpoint admission, not a fresh provider
launch or a claim that authenticated recovery has already completed.
For this admitted headless continuation, startup preserves the exact active owned
association instead of publishing the controller's plain placement over it. It
leaves both current and supported predecessor attachment records untouched and
does not bind or report the old host as live before final adoption. Missing,
unreadable or mismatched active custody fails before the startup metadata update.
An owned attachment without a matching Session terminal association is likewise
refused rather than overwritten by the controller's plain placement.
Fresh placement, borrowed hosts and canonically retired associations retain their
ordinary startup behavior.

When a borrowed attachment names its native client, terminal-host disposition ends that
process tree before it publishes the attachment's retirement. Before each signal the shared
process terminator records the exact descendants it saw in the same locked descriptor
(written as v4), so a retry still ends a child whose parent is already gone. A child without
its own verified birth and ancestry is never signalled; it keeps Stop incomplete until it
exits. Until every recorded child has ended, no new attachment replaces the descriptor. A 0.2
descriptor is read and updated in its original file.

Cold Herdr attachment verifies the recorded standard saved namespace through the
native session inventory before starting that same server. It uses the existing
terminal-host startup budget, not the shorter API action budget, and never
substitutes an ambient same-name server. Foreground attachment supplies the exact
socket and named-session environment without `--session`, which would override
that socket under Herdr's released CLI contract. A restored public pane remains
only a candidate until normal Happier resume admission reconnects the Session;
opening it establishes neither authenticated identity nor owned custody.
Unsupported custom cold-start roots require reopening the original server;
already-running custom sockets remain attachable through exact-server admission.

The UI's canonical local-control projection distinguishes retained AgentState from
live controls. Inactive sessions, permanently absent terminal hosts, and preserved
but unservable hosts expose no live local controls, even if historical AgentState
still records an attached terminal or `controlledByUser`. The footer derives both
its local-control capabilities and exclusive-control flag from that projection,
using the session's canonical owner metadata view. Resuming a live runner restores
the current shared or exclusive controls without changing the retained history.

An accepted session identity prevents duplicate nonce launches but is not readiness
proof. Recovered nonce admission consumes the existing accepted runner marker and
process generation, completed startup custody, and current exact-session RPC
serviceability. Terminal-host sessions also require a readable committed attachment
whose handle matches the tracked terminal metadata; a known attachment ID must match
too. Windows window/console launches consume their required regular attachment:
the launch window and unique tab title must match, or the console PID must identify
the accepted runner. An in-runner Windows PTY instead uses its exact host descriptor
and requires the already known committed attachment ID; mode-only metadata is not
an exact binding. Recovery captures the original accepted runner/host facts and
rechecks the marker, local attachment, and current tracked custody after RPC awaits.
Actual plain launches need no host attachment but still require marker and RPC proof.
Unproven recovery stays pending. Normal completed spawn/report correlation remains
authoritative if it settles while recovered proof awaits filesystem or transport I/O.

In the current development source, all child-owned same-pane launches use
`terminal/host/launchSpec.ts` to pass the
final native argv and environment in a private one-shot file to the managed
terminal launcher. A private controller-lifetime IPC channel closes on controller
exit or death; the surviving launcher invokes the same owned-process-tree cleanup
used by normal shutdown. Native attach readiness uses that channel's actual child-spawn
receipt, not the launcher's spawn. Managed-service currentness is checked again after
private handoff preparation, immediately before launch. Normal attach cancellation
forwards SIGINT to the native child over the same channel; the existing three-second
escalation requests owned-subtree cleanup, leaving independent services untouched.
Borrowed shell panes remain intact. OS discovery or
signalling failures can leave descendants running. The cleanup owner still attempts
known-process termination and rejects with `plugin_exec_termination_incomplete`
when completion cannot be verified through its census, direct-child fallback, or
owned process-group/Windows tree proof. The CLI owner records that outcome in its
default file log; the surviving launcher reports a fixed, sanitized stderr diagnostic.
Cleanup cannot run if the launcher is also killed or cannot execute. Independent recoverable hosts
keep their adapter-owned topology and receive no lifetime channel.
An incomplete termination keeps its exact process custody: concurrent callers share
the current attempt, while a rejected attempt can be retried rather than permanently
replaying its rejection. Successful termination remains idempotent.

In development source, the tmux host adapter uses the requested `TMUX_TMPDIR` for
host creation and records it in the attachment for subsequent control and attach.
The shared tmux spawn owner creates a missing socket root before contacting tmux;
passing the root only into the pane's environment would create the host on the
ambient server while recording a different attachment endpoint.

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
Terminal-host creation failures retain the existing `not_created`,
`created_and_absent`, or `created_or_uncertain` evidence independently from
cleanup completion. Only a definitely unsubmitted tmux creation with complete
cleanup permits ordinary-process fallback. An unconfirmed hosted child retains
its private launch and session-attach inputs through the outer daemon spawn
owner; an exact, successfully disposed host permits cleanup. Private artifact
owners remove only their known files and empty directories, treating only
`ENOENT` as idempotent. Other failures emit sanitized default-on diagnostics.
Already ready native launches and completed Claude query outcomes remain
successful despite artifact cleanup failure; failed startup preserves its
original cause alongside cleanup failures. These are current development-source
contracts, not additional retry or recovery guarantees.
An explicit retirement retry continues from proven physical disposition, without
destroying the host twice, and finishes outstanding artifact cleanup and exact
metadata/report retirement. A replacement attachment is not retired by that retry.

Herdr lifecycle reporting projects Happier state. Managed Agent children suppress
Herdr's native Agent hooks, and the resume action uses the current Happier
release-channel executable. The generic `--runtime-context` command prefix carries
the existing resolved CLI context (home, relay profile and endpoints, and daemon
lifecycle scope), because Herdr does not restore the original pane environment
when restarting a saved command. Configuration applies this prefix before
resolving credentials, only at initial startup; later explicit profile selection
is not overwritten. The prefix accepts only the canonical runtime-context keys,
does not copy credential files, and rejects URLs with embedded user information.
Encoding is transport, not redaction. Generic `resume` delegates to normal attachment for
running attachable sessions; stopped sessions retain strict Agent resume. A
recorded local Herdr pane may be opened as a restoration candidate when its
controller is positively absent. A restored command already inside that exact
pane, socket and namespace continues through ordinary same-Session resume even
when relay activity is stale; a present or unreadable controller retains normal
attachment admission. The pane record is placement intent, not Session identity
or owned-host custody. A surviving shared headless controller can admit a native
client in that recorded restored pane through the existing strict Session attach
operation. The selected-session owner checks the current native identity, exact
socket/pane, prepared native invocation and launcher fingerprint/foreground
ancestry before binding the actual borrowed v3 record through the existing
terminal publisher. An absent descriptor requires the authenticated retired
placement's exact attachment ID; absence alone is not admission. Local Switch
and Detach join that same custody proof. Managed Detach retires only the exact
native launcher tree, preserving the borrowed shell, and a subsequent explicit
Attach can reuse the same pane. Ordinary independent clients without this
admitted association still do not claim managed status or Detach. These source
contracts do not establish automatic installed-channel replay or the composed
0.3 authenticated cold-restart live result. When a
preserved host cannot be verified, Resume remains fenced. Reconnect to
the original terminal host and retry Resume, or Stop the session if that action
is available before resuming on a fresh host. There is no parallel Herdr session
synchronization service. These are development-source
contracts, not a claim of release availability.

## Daemon architecture

In current 0.3 development source, each Machine-control connection observes
administrator power after its core RPCs are ready, including when the
administrator routes attach later. The existing native observer publishes
changed facts at `daemonState.adminAccess`; unchanged observations stay quiet.
This read is independent of the saved None, Ask or Preauthorized choice and
does not prompt, elevate or delay ordinary daemon readiness. Unsupported or
unreadable native facts retain the observer's typed unknown/unavailable reason.
Reconnect observes again; reading the pushed facts adds no polling.

In current development source, startup reattachment and resume of an already
running session reconcile the daemon's session access key and the session's
machine routing metadata together. The recovered-session machine-control owner
uses the canonical metadata tuple writer, including owner-envelope encryption
and version-conflict recovery. Routing changes only while the recorded host PID
matches the locally adopted runner; matching workspace-location bindings follow
the daemon identity. Provider identity, paths and unrelated metadata remain
intact. This does not replace or retire the live publisher's old Machine
identity, which must remain valid until its surviving publishers finish or
migrate. A handoff that has published another runner's PID is left untouched.

### Machine roles load their own code (0.3 development)

In current 0.3 development source, a Machine role that has been split out of
machine core has one entry, `apps/cli/src/daemon/roles/<role>/entry.ts`. The
daemon's role activation owner (`daemon/roles/machineRoleActivation.ts`) loads
that entry with `import()` only when the role is in the Machine's active role
set (read from the role-set owner, `daemon/roles/machineRolesRuntime.ts`), and
follows later changes to the set. Code inside a role loads eagerly. The entry
starts the role's runtime and registers its Machine RPC family as one owned
handler set (`RpcHandlerManager.replaceOwnedHandlers('machine-role:<role>')`).

The role runtime stores the last applied policy in a daemon-owned record scoped
to the Home and Machine. It loads that record before role activation, so a
disabled role stays off when Home is unreachable during startup. Managed
enrollment records the policy returned by Home before publishing credentials.
When Home is reachable, its Machine metadata supplies the desired policy.
Older 0.3 development settings entries are discarded on settings publication.

Machine core registers no method in a split role's RPC namespaces
(`daemon/roles/machineRoleRpcNamespaces.ts`). While a role is inactive its
handlers are not registered, and a local, direct-peer or in-process call into
one of its namespaces answers `machine_role_inactive` with the `roleId`; any
other unknown method still answers method-not-found. Calls relayed by the server
never reach an unregistered method, so placement uses the advertised role set.

In the 0.3 development Voice role, the forked inference runtime loader keeps
recognition and synthesis in separate, lazily spawned supervised children.
Cancelling synchronous native synthesis terminates its child; it must not
discard a live recognition session. Model warm, prime and release operations
follow the manifest kind to the same child as inference. Both children remain
owned by the existing Voice worker lifecycle and process-root enumeration.
Streaming STT releases its active application-attempt reservation when the
stream closes, before asynchronous native and file cleanup, so the next
utterance on that admitted call can start while retirement finishes.

Roles come in two kinds:

- **Load-split roles** have their own entry, as described above. Split today:
  `memory` (worker lifetime, Session removal subscription, `daemon.memory.*`),
  `voice` (inference worker lifetime, `daemon.voiceInference.*` and
  `daemon.voiceDiagnostics.*`) and `devices` (simulator preview, computer use
  and the browser runtime with its sidecar, automation, recording and profile
  storage; `daemon.computer.*`, `daemon.browser.*`, `daemon.devices.*`).
  `broker` activates through the same runtime (entry `roles/broker/entry.ts`):
  the provider-broker application starts and advertises `providerBrokerIngress`
  only while the role is active, and turning it off withdraws the advertisement
  and closes the application, so the server stops placing brokered requests
  there. Its application code stays with the daemon's provider-broker owner
  (about 0.2 MiB exclusive, not worth a second seam). `sessions` activates
  through the same runtime (entry `roles/sessions/entry.ts`) and registers the
  new-Session Machine RPC family (`api/machine/rpcHandlers.sessions.ts`: creation
  preparation, spawn, spawn-new, server start, fork, continue-with-replay and
  continuation reads). Stop and running-Session control stay in machine core, so
  turning `sessions` off refuses new Sessions while running ones finish. While it
  is off, the Machine reports running without that family (it is refused, not
  missing) and does not advertise `sessionSpawn`. The refusal every start path
  shares lives at the Session spawn admission owner
  (`spawnSessionWithAdmission` in the session control runtime): Machine RPC,
  control routes and the CLI, workflow starts, host Action ingress and internal
  resume all return `machine_role_inactive` there while `sessions` is off;
  completing a running Session's planned restart and Stop are not refused. The
  RPC namespaces and control-route pre-handler answer earlier from the same role
  set. Loading the session control runtime only behind `sessions` is deferred
  (import-only gain about 1.5 MiB heap / 15 MiB USS on Node, 0.85 MiB on Bun): it
  is still composed by machine core: it also builds core owners (the control
  server, managed-policy adapter, external Action ingress), broker, devices,
  relay and deployments owners, which must move to their own owners before it
  can load only behind the `sessions` entry. `machineRoles.importGraph.test.ts`
  keeps each split role out of the core start graph and out of the other roles.
- **Control routes.** The local control socket is the other half of the same
  seam. Routes owned by a split role are listed in
  `MACHINE_ROLE_CONTROL_ROUTES` (`sessions`: `/spawn-session`,
  `/continue-with-replay`). Fastify fixes its route table at listen, so each
  such route gets one extra pre-handler after its own authentication: while the
  role is inactive in the role-set owner it answers `503` with the same
  `machine_role_inactive {roleId}` refusal as the role's RPC namespaces.
- **Who activates a role.** One activation owner per role, through the same
  runtime: `memory` and `voice` follow the Machine connection (machine bootstrap
  activates them, with the connection's RPC dispatcher, which also owns the
  `machine_role_inactive` refusal for every split role). `devices` lives as long
  as the daemon, so the session control runtime activates it. Its routes reach
  the Machine transport through the route attachment cache, which registers them
  as one owned set (`ApiMachineClient.replaceDevicesRoleRoutes`) and replays it on
  each transport replacement; stopping the role withdraws the set. Machine core
  keeps the requester custody that computer use consumes and the live-stream
  capture registry (plugin capture sources use it too). While `devices` is off,
  the process census, Guard, the control server's simulator routes and the
  browser purge/refresh entry points read nothing from it. Turning `devices` off (not a
  daemon stop) first purges its Session and ephemeral browser profiles through
  the profile store, because nothing can reach or purge them while it is off.
  The broker application follows the registered Machine (bootstrap runtime) and
  survives Machine transport replacement.
- **Policy-only roles** (`relay`, `deployments`, `workspaces`, `intake`) are not
  split for loading. Their code is small (about 1 MiB or less each) and sits
  behind owners that are not role wiring: the Home/iroh carrier that every role
  uses, Session file transfer, the Action executor dependencies shared with the
  CLI process, and Session/project paths. Such a role is enforced by policy:
  admission refuses its work and the Machine advertises its role set
  (`packages/protocol/src/machines/roles/machineRolesV1.ts`), so placement does
  not route to it. Its code still loads with machine core.

Requester custody for Session-scoped work is a machine-core owner
(`daemon/sessionEncryption/requesterSessionAccountContextCustody.ts`). Sessions,
and the devices and broker roles once they are split, consume it, so none of them
depends on another role for it.

### Plugin UI artifacts

The daemon is the single Plugin UI build owner. Manifest artifact references
and exact package exports feed one esbuild compiler, which emits a minified
platform-neutral CommonJS bundle and a V2 digest manifest. Hosted web files are
staged separately as static artifacts. Clients fetch admitted bytes by digest;
there is no platform-specific build selector or parallel Vite/Re.Pack loader.

In current 0.3 development source, the lazy finite-transfer listener defaults
to OS port allocation (`0`), so independent daemons and Stacks do not compete
for one fixed loopback port. The existing lifecycle-owned registry advertises
the actual bound port, including after an idle listener restart.
`HAPPIER_MACHINE_TRANSFER_DIRECT_PEER_BIND_PORT` retains an explicit positive
port override; an occupied explicit port fails without stopping its owner.
This changes no transfer wire shape, authorization or byte-integrity contract.

The same daemon owner also holds one process-local slot per plugin. Managed
third-party packages load from immutable installation generations, bundled
first-party packages load from the exact CLI version root or a pinned runner
snapshot (including a producer's immutable Stack daemon artifact), and trusted development/drop-in plugins load from their selected
source in place. Only a fully prepared candidate replaces its plugin's current
occurrence; a failed in-process edit preserves the incumbent without rotating
unrelated slots. A daemon restart rebuilds current development source and never
claims to restore a historical copied source.

In current development source, `resolveAuthoritativePackagedRuntimeCustody`
binds a Stack snapshot's physical daemon payload to its producer manifest's
artifact fingerprint, using the existing `pinned_runner_snapshot` custody shape.
Native launch and `package-dist` launch resolve the same identity, including
when several snapshots reference that artifact. This is exact loaded-runtime
custody, not selection of a release channel or a managed installation.

Artifact digests identify bytes, not trust, release selection, or slot
currentness. Portable installed UI follows Account release/digest adoption;
bundled and development UI follows the selected daemon projection. Collection
migration callbacks are prepared before slot publication and promoted through
the server's atomic Collection owner. Slot replacement never infers Collection
absence; the server-owned `absenceEpoch` continues to fence deletion and
re-creation.
### Confirmed daemon stop outcomes (development)

Current 0.3 development source distinguishes `not_running` from confirmed `stopped`.
`controlClient.stopDaemon` retains its existing incarnation-aware single-daemon stop owner.
Force stop checks the runtime recorded by that owner rather than the stopping
CLI's runtime directory, allowing a newer CLI to stop a proven daemon in an
older immutable runner snapshot. Matching lifecycle scope, structured lock,
OS process birth and the final process-identity recheck remain required.
Publication presence shares authenticated control probing for PIDs hidden from the caller.
Transient control failures remain unverified. After an authenticated stop is accepted,
confirmation for a visible PID requires process exit. The departing PID can still appear
in the process inventory after releasing its lock. For a hidden PID verified through
authenticated control, confirmation uses release of the captured lifecycle lock. Ordinary exited
publications remain absent when no hidden owner was observed. Stop asks persistence to reclaim
their unchanged state and matching lock,
using its exact-owner file primitive. Reclamation requires proven process absence and captured
lock identity. The canonical parser accepts structured and predecessor PID-only locks. Reclamation
preserves replaced state or lock files, including a replacement lock containing the same PID. Live, inaccessible, unverified and hidden owners are
not reclaimed by the observer. Persistence owns lock parsing and inspection; control transport retains
its canonical token headers. Initial startup-only locks with no observable PID or endpoint
remain outside this namespace proof. Status output preserves unverified publication presence.
`persistence.inspectDaemonLockOwner` classifies structured startup locks through the lifecycle
incarnation classifier, including lock paths supplied by stop-all. When a predecessor PID-only
lock's PID is live locally, ownership stays unverified. That PID may name an unrelated process
in the observer’s namespace. Acquisition and stale-lock cleanup preserve the legacy lock.
Startup reports a nonzero exit if it can neither acquire the lock nor verify its owner.
The refusal names the lock file and its PID. After checking that no other daemon is running, a person
deletes that file. `daemon start` reports the same refusal when its start process has already exited.
A matching version on an unverified publication cannot establish startup success.
Both start commands use the same incumbent verification as lifecycle-lock acquisition.
Bootstrap runs after exclusive acquisition through the startup owner.

Single-daemon Stop waits for accepted shutdown to finish under caller cancellation or an
explicit stop deadline; the generic HTTP timeout and a guessed drain duration do not prove exit.
`restartDaemonAndWait` launches its replacement only after that Stop completes. The detached
`daemon start-sync` reads the explicit takeover request from its launch environment. An incomplete
Stop returns the existing stop-phase failure without launching a competing daemon. Managed
process enrollment and retained Update use this same CLI restart command, whose outer executor
also follows the operation lifetime rather than the generic command timeout.

`multiDaemon.stopAllDaemonsBestEffort` uses its durable servers-directory publication inventory,
including removed profiles and every release-ring filename. Stop-all opts into startup-only
lock discovery, while direct Action ingress retains its published-state-only inventory.
Stop-all attempts siblings after failures, counts only confirmed stopped owners, and repeats
that inventory after shutdown to reject live successors or startup locks before
`auth logout --all` deletes the Happier home folder, except user-mode Homes hosted in it (the install
roots `resolveRelayRuntimeDefaults` names for each public ring) and hstack's Stacks folder. Before deleting it, `--all` (and
`account.credentials.forgetAll`) asks every saved Home that holds a session sign-in to sign this
device out through the account sign-in logout route, then names the Homes that could not confirm
(`unconfirmedServerIds`) instead of reporting a clean sign-out. `auth logout` asks (or, without a
terminal and `--yes`, refuses) only when a key file it deletes can't be read, or holds the Account's recovery key and the
Home reports no enrolled password on an E2EE Account; the Home knows of no other copy, so the text says
"may be the only copy". `--all` asks in every case, once. Removing the last saved Home stores `activeServerId: ""`: configuration then
selects no build or policy default Home (a locked policy still wins), while a settings file without that
record keeps the default. The sign-in service default is separate and unaffected. Normal publication cleanup remains owned by the lifecycle
holder; persistence owns narrowly scoped departed-publication reclamation for both stop paths.
Hidden successor uncertainty is scoped to the exact observed publication and lock
path; unrelated proven-dead release-ring siblings can be reclaimed with the same owner checks.
An empty inventory reports `not_running`, and incomplete stop preserves the home.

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

In 0.3 development, the daemon's shutdown controller records closed fatal reasons
for uncaught exceptions, unhandled rejections and nonzero process exits through
the shared file-only fatal logger. It synchronously drains those records even
when ordinary logging is disabled. Shutdown requests and successful exits also
drain their ordinary file diagnostics. Fatal records omit rejected values,
exception payloads and materialization paths. This is best-effort diagnostic
custody: an external SIGKILL, native abort or unavailable log storage still needs
evidence outside the victim process, and a last materialization phase does not
identify the cause of death.

In current development source, primary CLI runners own Session locks through a lexical scope in
`sessionRunnerLock.ts`. Fresh startup claims the resolved Session id before
constructing its realtime client or committing pending first input; existing
startup claims before attaching. Daemon presence and resume preflight already
read that same lock. A fresh runner can publish its Session row before receiving
the id and claiming that lock. `resolveExistingSessionSpawnPreGate.ts` also
recognizes an accepted child still awaiting its first webhook: it reads the
existing attach metadata, requires the same Machine and Happier home, correlates
the reported runner through the shared webhook PID/parent/exact Windows custody
owner, and verifies `hostProcessStartTimeMs` against the current OS process
generation. Verified identity joins the tracked child through the existing
runner-presence owner. Missing generation or unavailable presence fences Resume;
a positively different generation leaves the child unbound. Acceptance does not
acknowledge startup: the qualified webhook still owns canonical marker adoption,
readiness reconciliation, and the original spawn awaiter. Pending Windows
Terminal launches retain custody when only the launcher exits. The
shared presence owner uses one paired runner PID/generation fact for ordinary
wrappers and exact Windows launches, preserving launcher identity until normal
marker promotion. Webhook and accepted-spawn marker refreshes update the launcher's
birth and command witnesses only from its own PID. A distinct runner's marker
retains its own witness without replacing the launcher's Stop and exit custody.
A distinct reported runner PID stays unproven while its OS generation read is
pending; the dead wrapper cannot prove that runner absent, and pending startup
custody cannot promote it before the paired identity arrives. An older
asynchronous report or OS probe cannot replace or prove absence of a newer
reported runner. Heartbeat, visible-console, and regular-child observations
delegate retirement to the canonical exit owner; retained wrapper custody does
not independently fail startup. Missing process evidence keeps existing startup finalization or
cancellation authoritative, and a reused runner PID cannot be promoted. Stop and
retirement retain their existing lifecycle checks. Startup failure and normal runner exit
release the scope's locks; process-exit cleanup uses the same owner.

In current 0.3 development, descriptor-backed Home transport preparation verifies
the selected Home identity before sending an Account credential or publishing a
runtime origin. Startup readiness uses the existing managed endpoint supervisor:
timeouts, connection failures and 5xx responses remain pending and retry under its
shared backoff policy; identity mismatch and rejected authentication fail closed.
TLS verification remains enabled, and a failed TLS identity request cannot admit
credentials or an origin. Identity requests inherit the fresh feature-request
owner's attempt deadline; authenticated readiness uses that same attempt budget
rather than a shorter phase cutoff. Shutdown cancels startup readiness; transport release
also cancels pending authenticated verification. Live reconnect consumes single
attempts under its existing connection supervisor.

Default runtime HTTP requests resolve their destination through
`api/client/serverHttpBaseUrl.ts#resolveServerHttpBaseUrl`. Its invocation-scoped
endpoint takes precedence over the verified process publication and then the
configured API address. An explicitly admitted destination stays explicit.
Configured Home addresses still identify profiles, credential audiences,
enrollment destinations, diagnostics and child-process configuration; they do
not select the default live HTTP destination after a runtime carrier is published.

In 0.3 development, long-lived daemon consumers use
`captureServerHttpBaseUrl()` to follow replacements of that verified publication
within their captured Home. Machine socket recreation and retained HTTP readers
therefore use the replacement carrier instead of a retired loopback origin.
An invocation-scoped finite destination stays fixed, and a publication for a
different Home cannot retarget the captured reader. Once Iroh is selected,
`daemon/peer/iroh/homeCarrierOrigin.ts` owns one loopback listener until daemon
Home transport release. Verified carrier replacements, including HTTPS fallback,
change only its upstream. Daemon consumers that captured the URL as a string
continue to use it after reconnect; Session runners open their own carrier.
HTTP and WebSocket traffic share this listener. It serves only requests of the
process that opened it (`utils/proxy/homeCarrierAdmission.ts`): the shared owners
of Home requests (`credentialAxios`, the Home fetch, `createHomeSocket`) attach a
private header for this origin, and the listener removes it before forwarding.
This listener refuses a request without it. On Iroh, the native tunnel behind it
(`happier-iroh-core/src/home_tunnel.rs`) still accepts any local connection on its
own port. Existing streams close with their retired carrier and reconnect through
the same origin; the existing Home identity and authenticated readiness probes
still verify each replacement before it becomes the listener's upstream.

When a Session or Machine socket unexpectedly disconnects, the Home transport
closes idle Axios sockets for that destination. Active HTTP requests keep their
connections. When the CLI next verifies Home identity or observes the Session's
connection capabilities, Fetch opens a fresh connection through the selected
direct, CONNECT proxy, or file-based client certificate route. This lets
recovery proceed even when a computer wakes without receiving closure
notifications for its old sockets. OS-managed client certificates go through
their native forwarder, which owns its upstream connections.

A self-restart successor waits for verified bootstrap before publishing its local
control state. The incumbent confirms that state through authenticated local ping
and resumes after an expired confirmation wait if it can reacquire the lifecycle
lock; it never continues serving without that lock. Cold plugin initialization gets
its existing readiness budget after Home verification, so waiting for Home
reachability does not consume that budget before plugin startup begins.

In 0.3 development, the daemon's two legacy approval startup passes persist
completion separately for each Account and active Home in the local server directory.
Complete passes report unclassifiable or mismatched rows once and leave those rows
open. Failed or partial passes retry on the next startup; a completed sibling does
not rescan. Executing-claim recovery remains part of every startup. This local
settlement changes no approval wire format or Account settings.

In current development, `createOnChildExited` releases session-marker evidence only
through the tracked exit lifecycle. An exit notification for an untracked PID does
not authorize marker deletion. A positively dead plain runner may release local
tracking while its Home is unreachable only when its exact persisted Session marker
remains as recovery evidence. Explicit Stop keeps that marker until the existing
startup/reconnect orphan-settlement owner confirms Home finality. That owner admits
only markers attributed to the connected Home before terminal capture, finalization
or permanent-refusal cleanup; another Home may reuse the same Session id. It then ends
the managed servers that runner left behind and retires its terminal-control projection. If requester context is unavailable
after that ACK, it reports the typed unavailable outcome once and releases the
acknowledged marker, without a custodian metadata write or requester credential
custody deletion. Home unavailability or a marker attributed to another Home still
retains the terminal evidence. A replacement runner is not retired.
Caller-local CLI cleanup removes only terminal-owned markers under captured marker
identity; it cannot erase the daemon's retained Home-retirement evidence.
No terminal attachment means final-exit handling needs no Account/plugin catalog.
This requires positive descriptor absence, including when tracked launch metadata
still names a terminal host. Unreadable descriptors and descriptors replaced during
the read retain final-exit custody. A dead runner with no descriptor follows the
same Stop retirement path without attempting to signal or dispose an unknown host.
If tracking has already retired, authenticated same-Machine terminal metadata may
still identify the exact attachment for recovery. A retired projection alone is
not a stopped receipt: the existing host probe must positively establish death;
live or inconclusive observations remain incomplete.
Failed local cleanup or durable terminal-turn staging retains tracking and marker
evidence; visible-console startup awaits that cleanup and reports an
incomplete retirement rather than allowing its rejection to escape.

Development startup recovery uses `daemonProcessScopeIdentity.ts` to keep runners
within their owning Happier home and daemon lifecycle. Markerless recovery,
including PID-placeholder adoption, requires recorded home and lifecycle identity;
older runners without an explicit lifecycle identity require the recorded
active-server identity and a matching server URL. Explicit lifecycle identity
survives endpoint changes. Existing local markers can supply ownership evidence
when process inventory is incomplete, but cannot override recorded foreign-home
or foreign-scope facts. `prepareDaemonSpawnLifecycle` publishes the resolved home
in the protected child environment even without an inherited home override.
Force-stop retains its additional recorded endpoint agreement requirement.

### Connected Account pool option policy (0.3 development)

Explicit CLI `--auth cs:<id>` resolves profile/group identity through the same
inventory with `includeDefaults: false`. It does not consult the purpose-default
catalog; default selection still requires that catalog. Qualified selectors
already name their identity. Every selected identity is admitted by spawn.

Admitted purpose readers consume the last settled Account catalog publication
during a refresh. The first publication awaits the existing loader; a published
clear or refusal replaces the prior value. New admission retains fresh catalog
reads. Selection and reconciliation writers retain fresh catalog/CAS reads and
serialize with each other.

`sessions.spawn.connected_services.list` reads policy from the qualified V4
Account profile's `connectedAccountGroupsV4` rows. The default-authentication
row consumes the same V4 policy through the qualified Session-option projection;
its adoption suggestion requires an enabled member of a ready auto-switch pool.
Neither path fetches a separate V3 policy list. The legacy V2 option builder
reports `autoSwitch: null` because its lightweight profile groups carry no
policy; voice selection/readiness consumers do not acquire policy they do not use.

### Model-capacity recovery (development)

`ConnectedServiceTemporaryThrottleRetryScheduler` owns scheduling after a terminal capacity failure.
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

Feature observations keep caller deadlines and cancellation active through response-body
consumption, including the authenticated-to-public compatibility fallback. No feature-owned
default deadline is added. Diagnostic artifact collection likewise retains its existing
request deadline until the server response body has been consumed.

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

In 0.3 development, ordinary CLI Action dispatch uses that local control path only
when the selected live publication matches the captured requester's Account and
target Machine. Startup publishes the non-secret Account id from its captured
connection credentials alongside the Machine and runtime ids; Machine rollover
and heartbeats preserve that Account fact. A current credential file is not proof
of which Account an already-running daemon serves. Legacy publications without
an Account id require Home's positive own-target check before using the incumbent
local path. Foreign Machine targets retain Home admission and explicit private-custody
consent. Ordinary input to an existing requester Session instead names that exact
Session through Home and reuses its already-admitted installation custody, without
another Account credential box or disclosure. The existing Pending owner admits
the input before native Agent readiness; a different Account, Home, installation,
Session, or retired grant cannot borrow that custody. Original terminal requests
through this requester facade and explicit
automation contexts keep their original bearer, kind, epoch and automation ceiling
through Home's existing Account/Session owners or Machine carrier, rather than
borrowing a local daemon's Account connection.

CLI Stop delegates acknowledgement expiry to the relay's existing finite
forwarding deadline rather than imposing the generic machine-RPC timer. Fork
cleanup uses the same Stop contract. Local `/stop-session` requests follow the
daemon operation by default; explicit caller deadlines and cancellation remain
available. A guarded refusal to signal does not authorize an unsafe kill: Stop
rechecks positive runner exit before reporting incomplete termination. Transport
timeout or disconnect never proves physical termination.

The existing Protocol Session Stop owner classifies a missing runtime separately
from a missing saved Session. CLI and UI both report `already_stopped` with
`no_runtime_session_inactive` only when an authoritative Session read confirms
that the saved Session is inactive. An active Session or an unavailable read
leaves termination unconfirmed; cached UI activity and transport errors do not
prove that a process stopped.

In 0.3 development, dependent Delete and archive Actions retain the Stop owner's
failure code, diagnostic and recovery hint. Unavailable control requests a retry
when the runtime is available; an acknowledged request waits for inactivity.
Neither result permits deletion or archival as a confirmed Stop. The shared
Action confirmation projector also requires the receipt to name the exact
Session. The physical lifecycle and inactive-session proof remain owned by Stop.

In 0.3 development source, Stop diagnostics project the original admitted Action
surface, caller kind, requesting Session and transcript tool-call id when known.
Approval replay retains the requesting origin rather than attributing the Stop to
the person approving it. These fields are diagnostic correlation, never authority;
unknown legacy callers remain unknown and the target Session is not a caller.
The receiving daemon logs each request before physical Stop coalescing, and its
existing physical phase file diagnostics retain the receiver transport and source.
Logs exclude tool inputs, credentials and full Action contexts. Local
`/stop-session` records its HTTP transport without inventing a caller; daemon-wide
administrative shutdown retains the internal unknown-caller path. This does not
change Stop approval policy or the ability to stop a busy Session.

In 0.3 development source, a positively dead runner leaves the daemon's local
inventory once its resources and durable exit staging are complete, even if Home
terminal publication remains pending. Its exact retained Session marker owns
server settlement and control-metadata retirement on reconnect. A disconnected
Machine socket alone cannot keep that local Stop incomplete; missing death or
marker proof and incomplete local cleanup still retain custody.

### Session spawning

In current 0.3 development source, Provider prerequisites retain the original
typed Agent or Provider refusal through the ordinary spawn result. Native
process failures likewise retain their validated OS code in the existing
`launchError` diagnostic. Cleanup after a definite failure to start attempts
both launch-resource and pending-attachment cleanup; a cleanup exception is
logged with a content-free step code and does not replace the original refusal.
This does not relax cancellation or uncertain-child custody: an unconfirmed
physical launch still requires the existing same-key observation.

In 0.3 development, a setup-authoring origin can ride the existing private spawn
request only after `sessionSpawnAuthoringOrigin` protocol version 1 is advertised
by the canonical Machine operation-capability owner. The daemon passes the
admitted origin through runner startup custody; `initializeBackendRunSession`
places it in `work.authoringOriginV1` before `getOrCreateSession`. The existing
Account-mode metadata-envelope builder owns plain/E2EE representation and keeps
this destination out of shared metadata and server-visible creation hints.
The UI's exact owner read proves persistence before the existing checkout
relationship POST. The UI sends no origin PATCH after a birth handoff, including
when confirmation fails. Older-daemon creation and Temporary-computer creation
retain the explicit private checkpoint; recovery consumes the writer choice in
existing local spawn-attempt custody. See the [compatibility contract](compatibility.md#project-checkout-authoring-relationship-03-development)
and [private metadata classification](encryption-wire.md#metadata).

In 0.3 development, the Claude plugin retains its effective native account directory in the existing native runtime descriptor. Its daemon environment hook restores that directory before the ambient daemon default; explicit profile and materialized credential selections still take precedence. No parallel host-owned native-environment metadata is introduced.

Once persisted provider identity is resolved, spawn admission reuses `resolveExistingSessionSpawnPreGate` to check other tracked entries for the same canonical Agent target and provider resume id. The existing process-presence owner determines whether a sibling is absent, live, or unverified. A live or unverified sibling blocks a second launch; ordinary same-entry adoption remains governed by that same gate.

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

In current 0.3 development, `createSpawnedSession` uses the same authenticated
creation-tag proof before dispatch and after a returned or nonce-settled spawn
failure. A unique Account-owned candidate whose immutable correspondence and
requested Replay lineage match is returned as `rejoined`. An absent candidate
preserves the spawn failure; unavailable or conflicting proof fails closed.
This settles durable creation without launching again or claiming runtime
readiness. Initial input still receives its actual Message-owned admission result.

Shared-Machine requester starts in current 0.3 development use the incumbent
original Account Action transport, not the custodian-only raw spawn methods.
Home admission checks the current Use grant, and the receiving installation opens
the requester's sealed Account context. The daemon's existing bootstrap wrapper
prepares requester-owned Session credentials and attribution before physical
launch and cleans prepared custody on failure. An existing requester Session
resumes through `session.open`; its strict optional `resumeRequest` retains the
headless resume options while the private lifecycle owner restores that Session's
protected custody. Neither path borrows custodian Account settings or credentials,
and revoked authority fails closed. See
[Session Account-action authority](./runtime-core.md#session-account-action-authority-03-development).
This describes development source, not released availability or live certification.

Managed provisioning has a different custody contract. Foreign-controller
acquire, inspect, bootstrap retry and exact-resource operation observation use the
existing installation-sealed context with the `managed_controller_codec` purpose.
It carries a fresh invocation encryption key and the existing nonsecret invocation
provenance, never the requester's bearer
or Account content key. The receiver verifies current Home authority and keeps
its own custodian executor, settings and native credential lease, without creating
a requester Account execution context. The admitted requester still owns the
operation's observation and exact managed-resource scope.

Direct UI calls retain their existing confirmation policy. Non-UI Ask policy is not waived:
unavailable requester approval custody fails closed, and a custodian credential
cannot write a private approval Artifact for a different originating Account.
Development: guest pairing consumes an admitted Create parent's review once. The
existing requester-private pairing delivery projects only the F2 issuer's root
Action id, never its input or a public approval flag. The client consumes that one
private response for both review and pairing, without a separate review-only fetch;
its secret may reach the requester's own app before the fallback decision. The
requester's key-holding client still delivers the pairing secret; standalone, absent, forged and unrelated
parents retain the existing pairing confirmation.
Guest setup and Agent-start continuation use a separate fresh child-invocation
codec sealed to the exact enrolled installation and bound to current Home
authority. The guest retains its legitimate Account execution context; it does
not reuse the parent codec key. Missing invocation provenance does not acquire
UI approval authority. Exact native workspace bind phases retain their existing
prepared-map custody; arbitrary commands/files still require normal isolation.
Fresh native acquisition through the real acquire-role lease and signed automatic
setup through the canonical prepared targets-only Apply are source-tested;
the temporary server delegation refusal is removed. The local same-daemon setup
credential gate is a separate M-ELEV-owned integration and is not relaxed here.
An already-enrolled codec replay is distinct from fresh native lease evidence.
These are unreleased source contracts, not loaded-stack or released-availability
claims. Remaining integration checks and visual consent composition are tracked
in the VD-DELEG lane report.

The managed controller admits finite provisioning and control work once. Native
roles consume that admission and the operation's cancellation signal; they do
not reread the managed row before every guest command or bootstrap secret read.
The admitted launch owns exact Connected Account selections. Configuration
rotation takes effect at credential acquisition without withdrawing the managed
operation. Saved Secret access, revision and Account encryption checks still
belong to the secret acquisition owner. Policy follow-ups retain signed
installation, Account and target proofs and use the existing admitted-request
lookup rather than reevaluating the source guest's retention policy. Native
submission CAS and paid-resource settlement remain separate domain transitions.
Provisioner discovery returns its admitted read snapshot; selecting a contributor
starts a fresh admission through the existing invocation owner.

#### Managed session directories (planned 0.3 development behavior)

The approved folderless-session contract is under implementation and awaits
integrated verification. This section describes the intended owner and lifecycle,
not released availability. The public directory intent is documented in
[Protocol](./protocol.md#session-creation-directory-intent-planned-03-development-behavior).

The target daemon owns each managed working directory through
`src/session/creation/managedSessionDirectories.ts`. Its private ownership records
remain under `<activeServerDir>/session-directories/.owners/`, after normal
home/server resolution. Clients choose `{kind:'managed'}`; they never construct
an allocation path. Ordinary allocations retain the private root. A separated
member allocation uses its held member workspace root; a shared isolated Agent
uses the unambiguous accepted workspace root. Ambiguous shared workspace selection
refuses with an instruction to choose an accepted workspace/path. The existing
private record retains the selected placement, so resume, seeding, handoff and
removal use the same owner. Old records keep their original placement.

The daemon creates isolated payload directories and grants only the executing
UID the access needed to work there, including inherited access for its files.
On Linux, the filesystem owner pins directory components without following
symlinks before creating or repairing payloads, applies modes and exact-UID ACLs
to held descriptors, and removes trees relative to held parent directories.
Seed staging and promotion retain the same pinned directory custody. An Agent
renaming a member or shared-workspace directory therefore cannot redirect these
effects onto the Machine owner's files. ACL targets must be daemon-owned;
regular-file targets must have one hard link.
It does not grant access to daemon-private ancestors or the ownership inventory.
Ordinary POSIX root/allocation permissions remain 0700. Windows protection uses
the existing owner + LOCAL SYSTEM ACL boundary in `protectedLocalState`;
protection failure refuses startup.

A new allocation is keyed by the canonical namespaced `sessionCreationTag`, not
the raw creation key. Target preparation only derives its path. Materialization
belongs to the fresh-spawn branch after creation rejoin has found no existing
session. Per-allocation records under `.owners/`, written through
`protectedLocalState`, establish filesystem ownership. The metadata marker and
path are presentation/routing inputs and cannot authorize copy, recreation or
removal. One allocation belongs to one session; a session may retain several
allocations after handoff.

Resume, respawn, queued activation and reattach must prove ownership and retain
the existing directory. A missing or unproven managed folder returns
`SESSION_DIRECTORY_MISSING`, leaves queued input queued and creates nothing.
Only explicit **Continue in a fresh folder** consent, carried by the existing
`approvedNewDirectoryCreation` bit, permits an empty protected replacement while
preserving the session history. This contract does not change missing-folder
behavior for ordinary path sessions.

Same-machine forks receive a fresh allocation seeded from the proven source using
the existing workspace seed materializer. Cross-machine forks receive an empty
allocation and report that files were not copied. Managed handoff allocates on the
live target-prepare path using the handoff operation id, ignores a client-selected
target path, and copies files through the workspace seed export/materialization
step below WorkspaceRef enrollment. It creates no Project or workspace-sync
relationship for those private folders. Source copies are retained; a return
handoff creates a new allocation. Abort removes only that operation's uncommitted
target allocation.

In 0.3 development, an admitted Session Delete on its receiving Machine prepares
the managed allocation from the daemon's protected owner record before deleting
the Session in Home. The signed receiving Machine remains the native target when
the exact Session view omits placement. If the Session's managed-directory marker
is present and allocation selection is empty, the native owner returns
`session_directory_unavailable` before Home deletion.

Managed folders survive daemon restart and archive/unarchive. A raw Home
deletion observer stops the tracked process tree but retains bound allocations
and their requester custody for explicit removal through Storage. Home deletion
removes Session metadata; its later observation has no original requester
admission for a physical checkout effect. Startup and access reset do not retry
physical deletion. Existing deletion cursor replay owns missed runner retirement.
An allocation's absence from the daemon Account's inventory or creation-tag
lookup never proves deletion: a grantee's Session can run on this Machine without
being visible to its owner. Startup binds unbound creations when the existing tag
lookup finds their Session, and otherwise retains their files for normal resume
binding. A cursor gap can therefore leave orphaned files; it must not delete a
retained conversation's workspace.

Member-owned managed allocations reuse the Session native member preparation
and read bridge for cleanup; the original Account and operation remain in the
host, and Storage retains its existing native Trash move.

**Worktree capture and retention.** In 0.3 development, the workspaces
Machine role starts the Telemetry plugin's local listeners for opted-in launches.
PostgreSQL wire observations and OTLP share the plugin's capture store.
Retained worktree data is cleared by the physical-root identity recorded at
launch when the removal event settles.
Daemon storage owns retention. Failed or refused writes contribute to visible
capture-gap counts. The standalone deployment collector uses the same capture
runtime with its own assignment-based admission. See [capture storage and
ingest](plugin-platform.md#database-capture-development-source).

Session deletion delegates the original `session.delete` to the Session's exact
Machine while its Home row and requester custody still exist. Home admits Session
ownership before forwarding checkout deletion on that Machine carrier. The daemon
binds the admitted Session to the decrypted deletion target before teardown;
Machine Use alone only admits detached Run history deletion. One containing
operation owns the existing Stop child and declared teardown, captures native
removal while the Session exists, deletes the Home row, then removes the managed
directory. It publishes the captured worktree-removal fact
after both filesystem and Home effects succeed. A member's payload reads and
removal run in the existing Workspace effect child; Account authority and
teardown review stay in the host. A Home refusal retains the directory and its
private ownership record. A physical removal failure after Home deletion retains
the ownership record for explicit Storage recovery and publishes no removal fact.
Legacy callers that issue Home DELETE directly remove Session metadata only.
The deletion observer stops remaining runners and retains any managed checkout
and its requester custody for explicit removal through Storage. Startup and
visibility resets do not retry physical deletion without an admitted owner.

These private folders are separate working directories, not OS or tenant
isolation. Agents retain the daemon user's filesystem access, including access to
other managed folders. Claude's existing trust policy and user-scope skill/config
materialization remain unchanged. Project-scoped template seeding is deferred.

#### Initial access travels with fresh creation

The development collaboration transport carries the strict Protocol
`initialAccess` draft from Session authoring through `session.spawn_new` and
`createSpawnedSession`. `primaryTeamId` travels separately as fresh Team context;
neither field belongs to immutable creation correspondence or Session metadata.

The daemon places the access draft in a protected, one-shot local file using the
shared platform protection owner. Only its path travels in the private
`--session-initial-access-file-v1` runner flag. The CLI removes that flag from
Agent arguments and consumes and unlinks the file before Agent startup. The
daemon's launch-resource lifecycle retains failure and child-exit cleanup.
Tracked respawn options and persisted respawn descriptors do not retain access.

The host bootstrap and Replay-seeded HTTP creator send access and Team context as
top-level `POST /v1/sessions` fields. Replay attachment to the resulting Session
omits both fields. The HTTP creators use the shared collaboration feature
decision and preserve an explicit server update-required refusal; generic HTTP
errors are not treated as proof that creation had no effect. Recipient-envelope
construction and atomic grant application remain encryption/server concerns,
not transport-side or post-create sharing operations. This describes the
development transport, not release availability or completed live certification.

An exact initial-access `update_required` refusal uses the existing terminal
startup-failure webhook and spawn-nonce waiter. Protocol validates its operation,
reason, and component as a closed detail; both the immediate spawn response and
nonce recovery preserve it. The Action returns `update_required` with
`retryable: false`, rather than turning this no-effect refusal into a generic
failure or an unknown-outcome timeout. The outer daemon error remains
`SPAWN_VALIDATION_FAILED` for consumers that do not understand the added detail.

#### Vendor-native Team launch (0.3 development contract)

The existing Provider Team-binding owner chooses the custodian's most-preferred
allowed route supported by the exact execution Machine, intersecting audience
entitlement and current readiness. Picker and launch consume the same result;
there is no member route override or retry-to-direct branch. Native delivery
extends the accepted Team witness and desired model intent rather than creating
a separate native selection store. The composed loaded journey remains an
integration obligation; these are development contracts, not release availability.
Focused source checks and loaded integration remain separate evidence. Under the
approved native authority contract, approving `session.spawn_new` authorizes only
the exact Session's already custodian-authorized native binding installation. The
installed guest signs that child after ordinary spawn Ask has completed; Home's
existing issuer remints the exact controller Action. A retained birth association
limits the Session and binding, but is not an approval receipt. Installation runs
after the accepted binding commits and before launch acceptance retires the spawn
ingress. Loaded integration remains parked with its runtime owner.

`machines.managed.credentials.install` is an ordinary exact-controller Action.
Home admission validates the accepted Session binding, requester, source revision,
allowance and managed placement; broad controller Use/Manage is not the grant for
this exact admitted effect. The controller reads current active bindings for the
same sandbox, uses canonical source materialization in lawful custodian custody,
and calls the provisioner's declared native apply role with one complete policy.
Cloud-operation credentials remain separate from transient rendered inference
headers. The guest receives the admitted endpoint and random placeholder, never
the inference key or cloud token.

Launch must use the pinned daemon-backed Provider service before any guest-local
registry or credential preparation. Missing/lost Team binding keeps
`team_credential_provider_binding_unavailable`; changed currentness keeps its
existing typed Team/Provider cause. An attached Run without the pinned service
refuses with `execution_run_contribution_snapshot_unavailable`. None of these
failures is native Agent sign-in guidance. Failed attached Run recovery must reuse
a still-current installed binding and placeholder without reinstalling or releasing
the owning Session's rule. Owning Session end/delete/final exit always permits
removal for that lifetime, without replaying a retired spawn or turn ingress.
Release awaits full-policy cleanup through the same controller Action. Only an
exact owning-guest diagnostic proving prepared/no-submission may omit policy IO;
unavailability is not proof of removal, and a prepared observation is re-read at
the next lifetime trigger. Partial or abandoned remote writes remain unconfirmed.
Normal and respawn exits retain the owning Account until removal settles, and
daemon shutdown awaits that settlement. After removal, both paths use the same
terminal-publication refusal classification: temporary failures retain recovery
custody; archived, missing or unsupported publication completes local cleanup.

The same current-state composer owns start/end, source changes, withdrawal,
controller reconnect and pre-resume preparation as those paths land. Unimplemented
transitions must refuse before new native effects. Signals trigger current reads,
not event replay or polling. Reusing an unchanged installed binding performs no
controller policy work per inference request. Controller-offline removal cannot
be guaranteed; upstream key rotation/revocation is the independent hard stop.

#### Daemon Session birth and launch material

In 0.3 development source, the daemon commits a fresh Session through
`ApiClient.getOrCreateSession` using the launch's creation tag. The Home writes
initial access, primary Team and accepted Team slot bindings in the create
transaction. The daemon uses the Account launch witness from that reply to
prepare attachment and open any direct Team material before the runner starts.
From then on the launch is an attach to that exact Session:

- the pre-spawn materialization subject names the Session as its direct-material
  consumer;
- the runner receives `--existing-session` and the attach file, with
  `replace_with_runtime_identity`;
- the daemon-held create-or-rejoin outcome is carried on the tracked Session.

For a fresh Session on the Account's own Machine, the daemon writes Starting and
its timestamp in the owner metadata at birth. A definite refusal or an observed
runner exit settles that same Starting attempt through the owner metadata tuple.
The daemon retains the exact creation tag locally so a restart can settle a birth
that never acquired a runner marker. It retains the attempt while runner ownership
is unresolved. A foreign encrypted birth preserves the requester's sealed owner
envelope and has no daemon-written Starting state.

A runner that holds the owner key writes its own start (running state, process
identity and any replaced placement) while attaching. An encrypted Account's
daemon-launched runner holds only the Session key, so it doesn't attempt that
write. The daemon seals the same facts when the runner's Open commits, using
its own Machine and process identity for the runner and only the paths, host and
version of the runner's report.

For an admitted foreign Restricted birth, the creator offers the pending
accepted receipt once the Home confirms the commit and the launch owner records
the Session ID. An opted-in requester uses that ID to publish installation
grants. The creator awaits post-commit directory binding before attachment,
and the installation must still pass Restricted Session attachment checks.

The creator seeds only the launch intents an attaching runner never takes from
its own process: session mode, configuration overrides and capability selection. A
launch refused before its runner starts archives a Session this call created.
Before committing the row, the daemon validates Agent executable availability
through the same owner used by final child-environment admission. A missing
Agent therefore leaves no Session row or consumed creation key; installing it
and submitting the same key can start a fresh Session. Native authentication
and final environment checks still run after accepted Team material is available.
In 0.3 development source, an authenticated same-key rejoin of a committed,
inactive Session with runtime Activity revision zero and no runner-authored
`hostPid` launches that same Session through the existing committed-row spawn
owner before submitting initial input. Every existing-Session launch, including
this retry and explicit Resume, keeps accepted Team context in daemon preparation,
tracked spawn options and protected attach. Its runner receives the existing
Session id without fresh-creation Team or initial-access arguments; the Session
already owns those birth facts. The Action operation owner also carries
the previous same-input creation's typed launch refusal in its existing
host-only acceptance context. A dying runner can publish Activity and its process
identity before native startup; physical-launch nonce success alone does not
prove that startup completed. Outside the original revision-zero/no-process
baseline, an inactive candidate with a retained launch refusal keeps that typed
refusal and receives no initial input. The receipt cannot safely authorize
automatic relaunch: a separate Resume may have succeeded since it was recorded.
An eligible archived row first uses ordinary tag restoration. A repeated launch refusal keeps its
typed error and admits no initial input. Previously started then stopped
Sessions without a retained failed creation receipt keep ordinary rejoin and
explicit Resume; a resolve-only request
never dispatches another launch. If that request includes initial input while
the Session is still inactive, it retains the existing pending startup outcome
without admitting the input. A resolve-only request without input may still
return the authenticated Session identity. Explicit Resume after repairing setup,
or a new launch, remains the recovery path for a retained refusal. The receipt is
retained only by the daemon's existing operation store; it is not reconstructed
after that store retires or reloads.
No new persisted launch marker is needed.
Creation refusals keep their exact terminal spawn detail, through the same
classification the runner uses.
In 0.3 development source, a typed `session.spawn_new` refusal settles its
operation as `failed`, retaining the exact spawn result for current operation
readers and replay. A retryable refusal still permits an explicit retry with the
same creation key through the ordinary creator. Released V1 operation readers
receive the failed state and error without the result body, which their parser
forbids on failed operations. Updating this behavior requires the daemon payload
and matching current Protocol/requester readers; it does not rewrite retained
historical operation records.
In development source, a Session create/load HTTP 5xx retains its status through
the API client and daemon launch classifier. A validated
`database_transaction_conflict_exhausted` receipt also retains that code; arbitrary
server response content is excluded. The existing endpoint classifier reports a
server failure rather than treating a responding Home as unreachable.

CLI-originated and workflow spawns that default to a durable Team target send
that target's Session Team slot binding with the create request. The binding is
resolved against the same Home catalog read as the default, and an explicit slot
choice wins.

In the 0.3 development implementation, direct Connected Account snapshots use
the contribution's existing configuration target. Per-credential Account configuration
remains revision-bound to the credential; supported service configuration comes
from the source Account's mode-admitted Connected configuration catalog and resolves
its Saved Secret references through the canonical materializer. Active catalog
authority, including an empty catalog or deleted row, never falls back to the
retained Settings source. Only an absent catalog can admit that source; genuine
personal Saved Secret bindings require canonical import and a fresh source snapshot
before admission. Partial or unavailable catalogs refuse materialization.
Ordinary configuration admission supplies declared
defaults and rejects missing required configuration before projection. Account
and attempt configuration still reject
Saved Secret references. The recipient receives resolved values, never source
Secret IDs or a recipient-owned credential/configuration copy.

The existing direct `sourceVersion` combines a Home-verifiable source basis with
the source owner's service-configuration revision and canonical materializer
fingerprints. Pool-member versions preserve that private part. Home admission
checks the source basis, while stored material and recipient opening require the
complete published version exactly. If source resolution or replacement
preparation fails, the source reconciler withdraws the captured publication with
`DELETE` on the existing resource `direct-material` route, fenced by source member,
resource revision and published version. It cannot withdraw a newer publication
or another member's material. Audience edits retain prepared material while the
recipient has another direct grant. These are development-source contracts, not
a claim of release availability or completed live certification.

#### Pool resolution stays outside the daemon target

In the 0.3 development Machine Pools flow, the Home resolves
`machines.pools.resolve({ poolId, requestKey })` before session creation. The client
adds the captured Home `serverId` to the returned `machineId`, producing the existing
`SessionExecutionTargetV1 { serverId, machineId }`. From that boundary onward, CLI
and daemon spawning use the same exact-target checks and RPC route as a directly
selected Machine.

The daemon never receives a candidate list, priority policy, or retry instruction.
When the existing Machine-operation compatibility projection positively supports it,
current components may attach `{ kind: 'machine_pool', poolId }` as informational
`placementOrigin`; without that positive support, the caller omits origin before
the first exact spawn. This does not establish support for mixed 0.2/0.3 components:
0.3 is a one-way upgrade of every component. The origin does not participate in
dispatch, so there is no automatic reselection if exact dispatch fails. Reopening a
draft that already has an exact target, or using a source
Session shortcut, preserves that exact target and does not perform a fresh Pool
resolution unless the user explicitly selects a Pool again.

Pool administration and selection use the six generated Account Actions
`machines.pools.list/get/create/update/delete/resolve` against one explicitly
captured Home. Their canonical CLI spelling is compiled from the shared Action CLI
declarations as `happier machines pools <verb>`, so there is no hand-written
`happier pools` command family, no Pool-specific flag parser, and no second
repository or selection policy in the CLI host. The same
`machinePoolAction` family dependency serves the CLI, the daemon, and the MCP
servers through `createAccountServerActionDeps`. A Home that does not positively
advertise `machines.pools` retains ordinary exact-Machine commands and spawn
behavior; missing Pool support is not interpreted as an empty Pool or as
permission to try another Home.

Resolve failures remain before daemon dispatch. `empty`, `no_available_machine`,
and `presence_unavailable` leave the draft and its prior exact target intact so the
caller can refresh, pick a specific Machine, or deliberately select the Pool again.
Once daemon dispatch starts, its result is authoritative: transport ambiguity or an
offline selected Machine does not cause another resolve or another spawn.

Connected Service Pools are credential-source bindings and do not enter this flow.
Current 0.3 source can use a personal Machine Pool as a Team credential resource's
broker location. The source-owning daemons report content-free eligibility for the
currently available candidates, the Home applies the canonical selector once, and
the broker and restricted Runner paths continue with the selected exact Machine.
This remains development-only with loaded-Provider validation open. Capacity-aware
admission remains deferred. In current 0.3 source a custodian can publish a Machine
Pool to a Team without granting direct controller access. A pool-backed Team preset
binds one eligible exact controller before the existing signed managed-acquire
ingress. CLI, UI and MCP Action consumers use that bound controller through the
existing custody, requester enrollment, preset cap and retention path; downstream
execution never re-ranks the Pool. Team publication does not transfer ownership.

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

In the 0.3 development implementation, `doctor` reports the CLI entrypoint actually executing through
the canonical runtime identity resolver: source, `dist`, `package-dist`, or a Runner snapshot. It does
not assume that a source process came from `dist`. Its daemon status preserves the control inspector's
`running`, `starting`, and `not-running` results. A starting process or unknown control status is not
reported as stale or dead; Machine RPC readiness remains separately true, false, or unknown.
The former diagnostic environment flags no longer bypass Machine sync or Automation worker startup.

In 0.3 development, the `machines.doctor.snapshot` Action reaches the exact
Machine through its authenticated Home route. The Action and the Machine Doctor
UI read the same role-filtered snapshot. The Action retains collection time,
daemon health and service health alongside the snapshot. Shared Use receives
the identity-free projection. Earlier health-only RPC callers retain their
original response shape.

The Machine-placed `machines.cli.updateRemote` Action uses the installed
daemon's `cli.update.v1` system task through the existing capability admission.
It works through CLI, Agent and MCP without an answering Updates view. It takes
a Machine ID and updates the managed CLI on the Machine's existing release
channel. An accepted result records updater admission. The Machine publishes
the activation or rollback outcome in its update facts after reconnecting.
The existing Updates UI and Action retain their local and managed-guest choices.

The Account-placed `machines.activity.list` Action reads through the Session
requester's Home and the Account's exact Machine routes. CLI and app adapters
feed the same Deployment Activity merge, receipt projection, and cursor owner.
Each source contributes its admitted rows or an explicit partial-coverage reason.

Current 0.3 development Doctor inventory also reads the daemon's cached vitals
sample and attention through the authenticated local `/doctor/vitals` control
route. Self memory, heap, active handles and event-loop busy share come from the
existing stall-monitor owner; Doctor does not start another Machine sampler.
Unavailable/older daemon replies leave this optional section absent. Bun's
placeholder busy/handle APIs are reported as null with `runtime_not_reported`,
not measured calm/zero. Real Bun busy/handle telemetry remains an unresolved
machine-resources plan amendment; Node metrics and observed memory are separate
from that obligation.

In current 0.3 development, detached `daemon start` waits for control-server
readiness within `HAPPIER_DAEMON_START_WAIT_TIMEOUT_MS` (60 seconds by default).
At that reporting checkpoint it returns `starting` when local ownership proves
startup is continuing, including the daemon log path when available. This is
neither readiness nor failure: the daemon continues its Home transport retries.
Stack passes its readiness budget to that foreground wait and separately verifies
the daemon. Restart and service readiness waits retain their own policies.
On Windows, the launch adapter preserves the detached daemon PID returned by
PowerShell; the launcher's own exit does not establish daemon failure. It returns
after PowerShell exits and delivers that PID, releasing launcher pipes that the
daemon may retain so readiness does not wait for the daemon to stop.

The daemon acquires its lifecycle lock and publishes ownership before waiting
for credentials or Home transport. Its ordinary local state uses `httpPort: 0`,
no control token and `machineControlReady: false` until the control listener is
available. Inspection reports `starting`. Manual Stop uses the existing exact
process/lock identity checks, while service-owned startup still requires
`service stop`. Startup cancellation and failure clear only that lock owner's
publication. Older positive-port and legacy state remain readable.

Doctor repair's auth context uses the process's selected Home unless an explicit
`--server` target is supplied; reading a scoped report does not change the terminal's
saved selection. It probes only that Home's API endpoint and renders other stored
credentials as unverified. Successful `auth status --json` includes `serverId`.
Plain Accounts report `encryption.type: "none"` in the v1 success envelope.
Otherwise it names the key material this computer holds: `legacy`, `dataKey` or
`rotatedContent`. Session list and status report the same kinds, or `null` without any.
In 0.3 development, SSH enrollment with an explicit Home pairs before using
guest credentials. For a URL-only Home, the authenticated pairing result selects
the guest's saved profile by Home identity before credential persistence. A
repeat enrollment signs in to that profile in place, even when the address
changed. The daemon starts in the profile selected by enrollment. Older SSH
tasks without an explicit Home carry `auth_status_unavailable` from the guest
and pair on the separate signed-out result when credentials are missing.
The identity-free env-derived-profile adoption path carries the credential's machine,
account and reconnect-cursor maps into an empty named profile. It leaves existing
destination state alone and remains disabled after a Home identity is observed;
it does not repair an already-split installation.

### Machine vitals (0.3 development)

macOS free memory comes from `node:os.freemem()` in the host reader, the same
OS counter Lume uses for its capacity receipt. Used memory is total minus free;
this is conservative immediate allocation headroom, not a maximum VM size.
The native helper supplies total memory and pressure independently. Apple's
[`memorystatus` pressure accounting](https://github.com/apple-oss-distributions/xnu/blob/main/doc/vm/memorystatus_notify.md#available-memory)
includes active pages and must not be converted into free bytes. The internal
native sample omits `availableBytes` on Darwin; Windows supplies physical
availability. The current reader also ignores that field from older Darwin
helpers. Deploy matching helper/reader versions: an older strict reader rejects
the new Darwin omission. The public Machine sample and retained format do not
change.

The current, unreleased machine-vitals primitives keep sampling and retained
history at the daemon. The Home transports reads; it does not sample the host or
persist a second history. [`createMachineVitalsReader`](../apps/cli/src/daemon/vitals/createMachineVitalsReader.ts)
selects one platform reader with a stable `MachineVitalsReader.read` contract;
[`createMachineVitalsSampler`](../apps/cli/src/daemon/vitals/createMachineVitalsSampler.ts)
owns that reader's cadence, counter baselines, live ring and minute aggregation.
[`startDaemon`](../apps/cli/src/daemon/startDaemon.ts) creates and starts this
single sampler, attaches its read routes through the existing Machine RPC route
cache, and stops it on shutdown or startup failure. Its history directory is
`vitals` beside the installation's `daemon.state.json`. This is development
source wiring, not released availability or certification of the entire
machine-resource program.

The daemon snapshot and UI live append share Protocol's vitals-series gap and
15-second slot projection. Explicit missing measurements remain gaps; a minute
record covers only its observed minute. Delivery order, not wall-clock labels,
owns the latest observation: a backwards step starts a fresh chart segment but
does not stop updates. A snapshot started before a delivered observation cannot
overwrite it. The qualified UI resource owner retains one observation per
Home/Account/Machine and selects the strongest currently demanded detail; closing
the last detail view leaves any summary consumer live without a second transport.
Summary and Overview share availability facts, so older failure metadata cannot
hide an authorized recovered reading. Their compact/full presentation remains
surface-owned. The Overview's **More from** disclosure requests the Linux
same-principal inotify census on the existing sampler cadence. Ordinary Overview
does not traverse process descriptor trees. These are development-source
contracts, not loaded QA evidence.

Proposal receipts borrow one qualified complete-Trash category projection and
the existing 30-day Activity observation per Home/Account/Machine. The category
owner acquires one revision across its pages; its complete-inventory selector is
UI-internal and is never sent on the wire. Cards retain their own approval result
and truthful per-entry receipt reducer, not another receipt ledger. Move, Restore
and Empty run through the Storage owner so real effects invalidate those shared
facts. Credential resolution stays Checking until the existing identity owner
settles; missing transport material is not itself a failed read. Closing or
hiding the last consumer releases its reads and parked Activity watch.

In 0.3 development, minute history is a local cache. An abrupt power loss can
discard recent samples because appends skip the durability flush. Machine Guard
activity receipts use durable appends.

The sampler uses one unref'ed timer on three cadences. With nothing visible, it
reads once per wall-clock minute boundary: the 7-day minute history is exactly what
the idle cadence must serve, and minute-record aggregation needs a sample after
every boundary. A visible summary (summary watch or Guard preview) reads every
15 seconds on wall-clock quarter-minutes, which include every minute boundary.
The per-Machine resources policy's `monitoring.intervalMs` (default 2 seconds)
applies only while a Live or Overview viewer holds demand; a selected interval of
a minute or more falls back to the summary or minute cadence. UI demand comes
only from `useMachineResourceLiveDemand`, gated by host visibility and layout
presentation; a retained widget scrolled out of view withdraws presentation.
Project workers queued on available memory hold the same Live demand through
[`projectWorkerMemorySource`](../apps/cli/src/workspaces/execution/projectWorkerMemorySource.ts)
and admit only on a reading taken during that hold, so a minute-old sample never
admits one; a worker admitted or cancelled releases it. A departing
viewer's last read is followed by one settling read so its 2-second stamp cannot
age into a stale chart before the next boundary; a watch re-arm within one viewer
interval still counts as that viewer. `monitoring.mode` is `off`, `while_viewing`,
or `always` (the history-preserving default). Off admits no reader calls, timer
fires or new history writes, even with held viewer demand; while-viewing releases
the timer with the last consumer. The existing
resources-policy metadata/CAS owner persists these deliberate preferences and
publishes monitoring-key changes separately from unrelated policy/revision
changes. This is the data contract; rendered controls and the Machine-page Off
state still need the UI lane. Native helper failure retains its
existing one-minute retry spacing, never shortening a longer selected interval.

Summary, in-process live and Overview consumers share that base clock. Live and
Overview demand arriving after a read older than the selected interval reads
immediately; a demand change otherwise inserts no read. Only Overview requests GPU, thermal,
battery and shared-memory detail, on each selected base tick. These values belong
to that observation; no separate extras schedule or cache carries an older value
into a new sample. The base power fact serves keep-awake **On power** and enabled
whole-disk scanning without a viewer: manual scans use it for worker sizing,
and scheduled scans use it for admission and AC edges. The sampler reads their demand from the
canonical resources policy; **On** and **Off** keep-awake modes need no AC facts.
On macOS, the one Darwin reader runs `pmset -g batt` once per wall-clock minute
while a power-dependent policy needs it, reusing that result across summary/live
reads. Overview shares the same power reader on each selected tick.
With no Overview or power-dependent policy, idle, summary and Processes reads
spawn no battery tool. A failed power read
leaves the power fact unknown. Linux's base reader spawns zero processes. Its optional NVIDIA
read first checks for an NVIDIA device and an executable `nvidia-smi` on PATH,
then runs at most one system-tool call per extras read; a missing or failing tool
does not hide the base sample. Non-Overview responses omit extras even when a
concurrent Overview requested them.

Linux estimates file watches from readable same-principal descriptors while
More from is open. Duplicated and inherited descriptors can inflate the
estimate. It does not drive limit attention or alerts. Open files, PTYs, daemon
descriptors and cgroup processes use their direct kernel facts.
The client's history range remains one global device UI lens, held by keyed
persistent UI state rather than Settings; the existing migration owner imports
its retired local-settings value without replacing a current lens.

Observation order, start-to-start live scheduling and ring retention use the
monotonic clock. Wall timestamps remain display/history facts: stepping that
clock backwards does not reject a new sample or strand a retained watch cursor.

[`createCounterRateReader`](../apps/cli/src/daemon/vitals/readers/counterRates.ts)
owns counter validity for Linux and native CPU, cgroup CPU, network, swap/events
and the sampler's minute-counter readers. Each rate uses the newest real
observation at least half the current interval old and at most 120 seconds old
(two always-on minute intervals), averaged over that actual span. This also
applies across watch re-arms, cadence changes, minute frontiers and slow reads;
the scheduler needs no counter-spacing exceptions. First readings, monotonic-clock
regressions, counter decreases and changes to the counted interface set yield no
rate. Excluded interfaces keep their inspectable detail but do not reset machine
traffic rates. Missing or invalid counters remain unreported; no rate is carried
forward or invented. Minute network history expresses the actual-span average in
one minute's byte units, so timer jitter and late reads do not inflate the chart's
per-second rate. A missing minute still leaves a history gap.

Linux container CPU uses one effective capacity: the smaller of logical cores and
the cgroup quota, preserving fractional cores. Live total/user/system percentages,
published host facts and minute history consume that same capacity. Processes,
owner totals and Runs consume the sampler's effective-core host fact through
one per-process CPU sampler, falling back to census logical cores before host
facts are available. A capacity change or unreadable process counter warms a new
baseline. Runs uses the same two-second live cadence, so reads a few milliseconds
apart cannot manufacture a rate below the shared minimum measurement span.

Memory composition belongs to the reader's memory observation. Linux derives
it from every existing `/proc/meminfo` read, and Windows includes it in the
existing native memory call without an extra process or API read. While an RPC
Overview watch is parked, macOS runs `vm_stat` with each two-second memory read
and parses its composition against that read's used bytes (`total − available`).
It retains no VM-stat output between reads and spawns no `vm_stat` for idle,
summary, Processes or Guard demand. macOS `pmset` and `ioreg`, and optional
`nvidia-smi` on supported platforms, run on the selected Overview tick without
a separate extras schedule or cache. Summary RPCs keep composition with its
totals; a sibling UI view never supplies composition for a newer memory observation. Linux
cgroup working sets omit the host-wide decomposition because it describes a
different memory scope; the Overview already leaves absent composition out.
For Linux cgroups that constrain memory below host capacity, each limit is
compared with the working set of the same cgroup. Available memory is the
smallest headroom across the daemon's cgroup and its ancestors. The reader
uses `memory.max` and `memory.high` on cgroup v2 and the hard memory limit on
cgroup v1. If a constraining scope's usage is unreadable, memory is unreported
for that sample.

An explicitly powered-off GPU is a quiet `powerState: 'off'` fact in the existing
More-from slot, without utilization or memory readings. Linux recognizes the
kernel's PCI `D3cold` state before querying telemetry and limits the existing
NVIDIA query to other devices. macOS uses the optional powered-off flag only
when the existing accelerator output includes it; Windows does not infer it
from missing utilization. The current battery APIs do not distinguish optimized
charging from other charging holds, so no optimized-charge reason is guessed.

[`batteryFacts`](../packages/cli-common/src/process/batteryFacts.ts) owns the
Linux power-supply and macOS battery interpretation shared by Home mobility
classification and Overview extras. Peripheral batteries do not classify a
Linux host as portable. Windows keeps native power-status sampling separate
from the Home chassis/CIM presence check. Worker memory admission consumes the
daemon sampler through
[`projectWorkerAdmission`](../apps/cli/src/workspaces/execution/projectWorkerAdmission.ts)'s
`readMemory` port; it has no independent OS-memory fallback. Memory-bound work
is refused as `memory_unavailable` when that owner cannot report capacity.

The daemon's
[`machineResourceSummary`](../apps/cli/src/daemon/resources/machineResourceSummary.ts)
owns the `daemonState.resources` publication, deriving attention through the
shared Protocol attention owner. This share-wide projection contains host and
reporting facts, attention reasons, and typed last-automatic-action facts—not
samples, chart series or session titles. Current numeric values and history
remain transient admitted Machine reads. Reporting requires observed host facts;
an unavailable summary may omit them if no successful observation exists. The
first failed read publishes its typed unavailable state immediately, without
inventing host facts. After reporting, ordinary reader failure becomes unavailable
after one minute; a missing helper is immediate. A policy-dependent nearly-full
warning waits for the policy read instead of guessing the default during startup.
Managed provisioner headroom stays unknown unless the provisioner's contract
establishes execution on this same host with a known storage root; current
provisioners do not establish that contract. The
[`machineResourcesPolicy`](../apps/cli/src/daemon/resources/machineResourcesPolicy.ts)
runtime reads and updates `metadata.resourcesPolicyV1` through the shared
[`Machine metadata-field CAS owner`](../packages/protocol/src/machines/machineMetadataFieldV1.ts).
Alerts, Processes, Storage and Guard consume their sections of this one policy.
`machines.resources.policy.get` reads synced last-known metadata; the single
`machines.resources.policy.set` writer is the admitted target daemon and returns
the current policy/revision on contention. There is no separate alert-policy
setter. The UI's `useMachineResourcesPolicy` sends minimal section patches and
returns to stored truth after failed saves. Alert durations, CPU thresholds and
disk thresholds store plain numbers, including custom values; presets are not
persistence enums. The Account's machine-offline consent is separate from this
share-wide policy. In development source it is stored in the Account's
`machineOfflineAlertsV1.machineIds` and changed through keyed `settings.set`
at `notifications.machineOffline` (`key` is the Machine id, `value` is Boolean),
not through daemon resource-policy RPC. Account and device alert-policy
derivation admit this enrollment independently of remote Session-alert consent.
Consent is default-off per Machine, and is not conditioned on historical Session
activity. Delivery is custodian-Account-only; a shared recipient's preference
does not enroll the custodian. The Account hook reports consent, not delivery
eligibility. The existing server presence timeout submits only Machines whose
inactive transition passed its exact last-heartbeat fence, including ephemeral
Session runners, to
[`submitMachineRemoteAlerts`](../apps/server/sources/app/activity/remoteAlerts/submitMachineRemoteAlerts.ts).
That sender rechecks current custody, revocation/replacement, settings-version
bound consent and existing Account/device notification policy. It reads no
Session activity and sends generic, content-free offline copy. The next admitted
Machine-alive read normally submits data-only quiet recovery. Enabling the
keyed alert while that Machine is already offline also requests one visible
"back online" notice. The Account settings CAS records that request at the
existing remote-alert owner in `SimpleCache`; the sender consumes it when
submitting recovery, so repeated alive reads and later outages stay quiet.
UI and agent settings Actions use the same enrollment producer and server
writer. Disabling consent clears the request. Existing Account/device delivery
policy still applies to the visible notice; a suppressed return retires the
request rather than carrying it into another outage. There is no new presence flag,
timer or notification lifecycle. These development paths do not claim released
availability or physical push certification.
Native optional name enrichment uses the authenticated current
Account and admitted Machine-mode codec, without including the name in the
server payload. A requested return uses the same Expo/native presenter and
Machine notification identity as the offline alert, with the generic body
"A machine you follow is back online." Android and JavaScript data-only recovery
enumerate presented notices and dismiss only matching offline notices after
re-admitting their exact Home, Account and Machine; a later quiet wake preserves
the visible return notice. An iOS thread identifier is only grouping, not the
OS request identity. Background delivery remains subject to platform policy.

[`minuteHistoryStore`](../apps/cli/src/daemon/vitals/history/minuteHistoryStore.ts)
restores the last seven days from protected, UTC-day-partitioned JSONL files.
Minute timestamps are the end of their measured interval; accepted minutes are
strictly increasing, including after a backward wall-clock change. Startup and
day rollover prune whole expired day files. Tolerant stored readers accept
unknown fields, skip malformed rows and ignore an unfinished final append.
Only minute records are persisted. Retired alert and checkpoint rows are ignored;
alert suppression and recovery state are held only for the current daemon
lifetime. Missing minutes remain gaps. The 1-hour projection
combines the live ring with restored minutes, while 24-hour and 7-day projections
use 5-minute and 30-minute buckets with means and maxima and explicit null
buckets. Network buckets carry observed duration separately for received and sent
bytes; rates divide by that coverage, so partial or interrupted buckets do not
turn unmeasured time into idle traffic. Live history points carry their own rate
duration; persisted minute records retain their existing one-minute units.
Today's received/sent byte totals use observed minute deltas since UTC
midnight. [`isSustainedV1`](../packages/protocol/src/machines/vitals/isSustainedV1.ts)
evaluates consecutive minute records; a missing or stale minute breaks both a
firing streak and a predicate-defined recovery streak.

[`machineVitalsAlerts`](../apps/cli/src/daemon/vitals/alerts/machineVitalsAlerts.ts)
subscribes to accepted minute records without holding faster sampling demand.
The pure
[`alert evaluator`](../packages/protocol/src/machines/vitals/evaluateMachineVitalsAlertsV1.ts)
uses that shared sustained-condition check for memory and CPU: every minute must
be observed, CPU uses the minute mean rather than its maximum, and recovery needs
the same covered duration as firing. Disk conditions consume the shared attention
classifier: zero free-now bytes or exhausted inodes mean full, regardless of the
chosen nearly-full threshold, with independent episodes per volume. Missing pressure, CPU or
volume observations never prove recovery. Windows' observed low-memory signal
and exhausted commit feed the shared effective rule level; a negative binary
low-memory signal permits rule recovery without inventing a native pressure
metric for the UI.

The daemon keeps observed minutes in memory and evaluates them even if a disk
save fails. Unsaved minutes can be missing from history after restart. The alert
runtime retains each transition in memory before delivery, so a failed history
prune is reported without blocking delivery or repeating an open episode.
Pruning display history keeps active episodes for that daemon lifetime.
Restarting the daemon begins a fresh alert episode. Its notification
builder calls the existing activity-notification dispatcher using `resource_limit`.
That event and Guard's distinct events share the `machines` channel topic.
Recovery delivery is quiet; machine/rule/volume notification identity is stable,
but the existing Expo transport does not promise collapse/replace behavior.
Working-session counts come from the live-work inventory and are omitted when
unobserved. Notifications describe the condition and say that alerting stopped no
work. The existing `usage_notice.v1` Account Artifact admits the strict machine
notice alongside connected-service notices; Inbox parsing and Account isolation
remain with that existing owner. Notification commands use the canonical Machine
page route and next-step resolver. Alerts-page visuals and the composed loaded
daemon/device journey are separate integration evidence, not implied by these
source contracts.

The [`read RPC owner`](../apps/cli/src/rpc/handlers/daemonMachineVitals.ts) serves
latest snapshots and history immediately after current Machine admission; reads
do not wait for the next sample or hold faster demand. A watch returns existing
newer samples immediately, or uses the shared
[`parkWatch`](../apps/cli/src/daemon/lifecycle/parkWatch.ts) and
[`waitForChangeOrDeadline`](../apps/cli/src/daemon/lifecycle/waitForChangeOrDeadline.ts)
owners for change notification, cancellation and cleanup, without a park expiry. Only a parked
watch holds its summary/Overview demand. The dispatcher admits each request once;
local target binding and cancellation remain checked at disclosure, and the next
request re-admits Home access. Reply objects use their producer's types rather
than re-parsing and cloning the daemon's own samples. Sampling cadence remains with
the producer. Mounted Machine watches use the RPC transport's caller-owned operation
lifetime with bounded connection/setup. Watches answer on a real change or caller
cancellation; transport disconnect retires the request.
Clients add no separate response deadline or transport margin. The protocol's
[`machine-vitals Action specs`](../packages/protocol/src/actions/specs/machineVitals.ts)
declare safe get/history reads and the account-level summaries-list seam. The
published resources projection and admitted transient reads have distinct
privacy and freshness boundaries.

The UI's neutral
[`machineResourceStore`](../apps/ui/sources/sync/domains/machines/resources/machineResourceStore.ts)
reuses [`sharedSubscriptionStore`](../apps/ui/sources/sync/runtime/subscriptions/sharedSubscriptionStore.ts),
keyed by Home, Account, Machine and view (or history range). Multiple viewers share one
in-flight refresh and one outstanding watch per key, with no client polling
timer. Last authorized values survive a failed read; unsupported older-daemon
results remain `not_reported` until daemon-state change permits a retry.
Fresh base samples update both retained views without replacing their distinct
detail payloads. A daemon-state change also refreshes failed, stale or unavailable
views with active demand, allowing a retired watch to resume without a client timer.
For freshness, a reporting sample supersedes an older published reader failure;
a failure published since that sample remains visible.
Summary warming captures the same credential-owned key and reads once without
holding a watch. The shared
[`daemon-read target`](../apps/ui/sources/sync/domains/machines/useMachineDaemonReadTarget.ts)
composes host visibility with destination/layout presentation for Vitals,
Storage, Processes, Guard and Activity. Hidden retained tabs release demand;
visible split panes keep demand even without keyboard focus. Account credential
retirement cancels Vitals demand and withdraws its samples from selectors, and
the existing Sync Account reset clears its retained store. Overview hooks
release demand on unmount or inactivity;
summary and in-process live consumers cannot activate Overview extras. Client
state is a retained projection, not a second persisted history or sampler.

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

### Same-machine Session RPC channel (0.3 development)

`callSessionRpc` (`src/session/transport/rpc/sessionRpc.ts`) is the one router for Session RPCs, with about 25 production callers. Only the **daemon** process takes the same-machine local channel (`enableLocalSessionRpcCalls()` at daemon start), and only when all of these hold:
- the method's Session context is mintable through `resolveSocketRpcSameAccountSessionAuthorizationV1`; Agent starts additionally require the daemon's admitted private context and a receiver that supports it;
- the caller's credential kind is `account`, `account_directory` or `terminal` (a routing filter for honest callers, not a security control);
- a descriptor for the sessionId names the caller's Account; POSIX descriptors and endpoint directories are owner-only, including the parent directory, while Windows clients prove the connected pipe server's same-user SID before sending bytes.

Ordinary requests outside these conditions use the server path. An already-admitted
Agent start with private depth, selection context or workspace-write policy requires
the trusted local route; an unavailable route returns a typed failure before Resume
or Start instead of dropping those facts on the relay.

**The security boundary is on the host side.** A Session host (`ApiSessionClient` with owner authority and a full Account/terminal credential, via `registerLocalSessionRpcTarget`) admits a connection only if the kernel-proven peer is the daemon that spawned or adopted it, under the same OS user. The peer comes from SO_PEERCRED on Linux and LOCAL_PEERPID+LOCAL_PEERCRED on macOS, read through the shipped `happier-process-custody peer-identity` helper once per connection. Windows uses the existing owner-SID-only named-pipe relay's authenticated client PID; clients verify the relay server's same-user SID through `peer-identity --server`. The daemon is identified by its process generation in the daemon's own published state (`processBirth`: pid plus native start identity, stamped by the lifecycle-lock owner on every publication). The host reads the peer pid's birth and admits that daemon generation once per connection; a pid recycled after an unclean daemon exit carries another birth and is refused.

Any other same-user process gets `403 local_session_peer_refused` before dispatch; for example, a sandboxed agent shell posting directly to the socket. This holds even for a sandbox that can read the descriptor. No secret exists in files, env or argv. The router treats that refusal, connect-refused and 404 as "not dispatched" and uses the server.

On POSIX the endpoint is a 0600 unix socket in a 0700 directory under this user's owner-only socket root (`resolveOwnerOnlySocketRoot` in `utils/ipc/ownerOnlyLocalEndpoint.ts`, shared with the session holder). The root is the first that fits the socket-path limit: `$XDG_RUNTIME_DIR`, else the Happier home's private `run/`, else a private `~/.happier-run`, else a per-user `happier-<uid>` under the system temp dir. That last one is created 0700; if it already exists it must be ours, not a symlink and exactly 0700, or it is refused (never repaired). The shared temp directory itself is never used, and callers refuse an endpoint whose parent is not owner-only. Windows uses an owner-SID-only `happier-session-rpc-` named pipe; its descriptor is only a routing hint, with identity verified on the connected pipe before private input is sent.

The local hop carries the plain codec. Both ends hold the Session key, the hop never leaves the machine, and only the daemon is admitted. Callers therefore read no Session record (`{ mode: 'deferred' }` via `deferSessionRpcEncryption` / `withTrackedSessionRpcContext`). Server-path packets stay sealed.

The host re-mints the Session context, stamps `callerAuthority` = min(host credential, caller), refuses server-only fields and enforces the relay's packet budget (413). Handlers keep the Session's real content mode.

For Session-scoped Workflow review starts, the daemon carries its admitted Agent
context separately from the public RPC packet. Only the existing peer-authenticated
local ingress supplies it to the Session's host-private Action context. The Run stays
attached to the selected Session, and its depth and workspace-write ceiling come
from the Workflow admission rather than the Session's active Turn. This local
extension does not make private context available over the server transport.
Windows uses the same private local context after pipe peer admission.

Session marker removal (the daemon's runner-liveness owner) calls `retireGoneLocalSessionRpcHost`. It deletes the descriptor only if it still names that runner's pid, and ends this process's in-flight calls to that pid.

Pre-existing, not changed here: the runner→daemon control path is loopback TCP authenticated by the `controlToken` in the daemon state file. A same-user process that can read `~/.happier` and reach loopback can call it. The proposed fix is to move it to the same owner-only unix socket with peer-identity admission.

Provider-input startup readiness uses the Session client's exact handler availability:
the handler must be installed and either eligible on its published local target or
acknowledged by Home. The existing activity webhook carries that owner's current
Boolean, including catch-up and reconnect publication; foreground environment claims
keep their existing contract. Credential-target registration still happens early.
Admission first tries the canonical RPC, so a delayed pending notification cannot
block an already callable runner. Only a typed missing-method result together with
an explicitly pending producer waits for the ready notification, without a timer.
Retained runners without this producer receive one RPC attempt and a visible typed
unavailable result when unsupported; the person can retry. The short window before
the first readiness notification has the same recoverable outcome.

### Session-log RPC scopes (0.3 development)

Protocol's `rpc/methods.ts` declares method names and `rpc/socket.ts` owns Session
authorization and routing. The server consumes that classification for registration
and dispatch; Machine diagnostics do not register Session-only methods.
The canonical peer-route policy keeps `daemon.session.log.tail` server-required
with Account and Machine scope, like the existing ambiguous diagnostic reads.

| Method | Scope | Owner and input |
| --- | --- | --- |
| `session.log.tail` | Session | The bound Session's transcript Action handler; retains its Action input and `readTranscript` authority. |
| `daemon.session.log.tail` | Machine | Daemon diagnostics; `{ path, maxBytes? }` selects an explicit Session log file on that Machine. |

The Machine method retains the existing `.log` requirement and canonical-path
validation under the Happier home's `logs` or `stacks` directory. It returns
`{ success: true, path, tail, truncated }` or `{ success: false, error }`.
`bugreport.getLogTail` remains a separate bug-report operation: it only reads paths
selected by the diagnostics snapshot and uses its existing `{ ok }` response.
The [one-way upgrade basis](compatibility.md#machine-session-log-diagnostics-v03-development)
requires UI, daemon and server to move together; no Machine alias for
`session.log.tail` is registered or routed.

## Runtime-backed Stack and daemon artifacts

In current 0.3 development, `source_immutable_payload.mjs` shares identical sealed
runtime files, guest payloads and captured runtime dependencies across all completed
retained bundles on the same filesystem. Publication tries the selected predecessor
first, then the remaining bundles, including when there is no selected predecessor.
It recognizes daemon and server products from their canonical runtime directories,
including completion records without an explicit component field.
Executable bits and ownership must match; read-only permission differences do not
prevent sharing. Each new bundle acquires its own hardlinks in writable staging
directories before publication. Copied subtrees that are already sealed keep
their own files and permissions. Windows retains private copies because its
read-only-file removal semantics differ. Stack selections point to the shared
bundle; obsolete per-stack runtime trees remain the runtime reaper's responsibility.
Revision installations retain the two newest completed identities and any older
installation still mounted by a retained build or held by an active consumer.

Shared compiled Server bundles capture their external runtime packages with the
same dependency owner as the daemon, so a producer checkout can be removed after
publication. Selection treats a missing package in the captured closure as
unavailable. The producer rebuilds legacy Server bundles that mount checkout
packages and completed bundles whose captured package paths have gone missing.

Development installs use one pnpm content store per host user under the canonical
Stack home (`pnpm-store`); auxiliary caches and provisioning tools remain scoped
to their existing Stack or worker home. The pnpm installer gives POSIX child
processes a `022` umask so regular and executable files retain hardlink-compatible
read/execute bits. Legacy store permission repair is explicit and previewable with
`package_manager_cache.mjs --store-dir=<path>`; `--apply` changes modes without
removing content or following symlinks.

The CLI daemon is one component of the named-stack runtime format; it is not a
second runtime owner. In current 0.3 development, source validation and default
source QA resolve first-party source through `happier-source`. Repository CLI
wrappers select their authored CLI export through the same source-export owner
and keep the CLI source loader for their process lifetime, including deferred
command dispatch and lazy imports. They neither select nor build CLI dist
snapshots: a compiled closure's integrity does not establish source freshness.
Installed wrappers retain their compiled snapshot selection. Source daemon
startup loads available bundled plugin source directly through that workspace
source loader, without building or materializing workspace `dist` outputs.
When an attested retained first-party Agent belongs to the executing workspace,
its factory and catalog reuse those same source module instances. Other
retained TypeScript graphs use the generation-scoped evaluator, including a
first-party Agent retained from a different source tree.
First-party authoring candidates in the executing workspace reuse the source
host's Protocol modules. Their mutable entrypoints and local dependencies still
use the candidate evaluator so a new evaluation reads the current plugin source.
Retained flat plugin copies still pass their local copy admission before import;
immutable runtime artifacts retain their existing artifact admission. A failed
source admission settles that demand; a later demand may retry through the same
activation owner. Native daemon
construction uses the same CLI/plugin/Agent entry authority and one esbuild graph,
with shared physical ESM chunks. The executable is the bundled Node runtime
(`docs/binary-runtime.md`, "Bundled Node runtime"), whose embedded main loads
`package-dist/index.mjs` beside it, preserving the host/plugin shared module graph. It does not prepare a CLI dist snapshot or run
pkgroll first. First-party JavaScript, JavaScript sidecars and plugin resources/UI
package files belong to code. Target-native external dependencies, tools and Go
payloads remain independently reusable daemon support. JavaScript sidecars and
source-derived plugin failure diagnostics remain code-owned; linking static
support preserves those diagnostics. The daemon manifest owns that support reference.

Live source-development exports borrow host dependencies through bare Node imports;
the source emitter bundles importer-local differences instead of retaining
absolute installed-file paths. Revision-pinned and source-snapshot daemon bundles
copy the external runtime/peer closure through the same dependency inventory owner.
Plugin entries, shared chunks and fresh Agent children resolve those imports inside
the bundle. Shared checkout movement cannot revoke their launch admission; live
source-development exports retain the installed-publication guard. See
[binary runtime](binary-runtime.md) for capture and reload behavior.

Public npm/SDK publication is separate: CommonJS/ESM exports, checked declarations
and their package-build admission/locks remain required. Native emission is not a
typecheck result. See [binary runtime](binary-runtime.md#internal-workspace-packages).

The shared workspace build-mode owner also supplies compiler arguments to both
the generic package emitter and cli-common's atomic compiler. Remaining
`source-dev`/`qa-runtime` package consumers emit incrementally from captured inputs
without semantic checking. Ordinary builds and public publication use the same
input capture with strict checking. Output records identify the consumed capture;
later source edits demand the next build rather than aborting publication or
spending a trailing compiler pass. Unsafe changes to the shared dependency install
still reject publication. CLI shared-dependency materialization consumes the package
owner's valid capture in every build mode; plugin authored-manifest consistency
remains separately checked. Native source bundles do not consume these dist
outputs, and public typechecking remains separate.

In current development source, explicit artifact builds record requested components' preparation and terminal
outcomes through the producer's existing `runtimePublication` state writer. The launcher delegates artifact
admission to that build owner instead of publishing its own workspace closure first. A preparation failure
therefore appears in producer `stack info --json` even before daemon staging. Queued and lock-wait progress
goes to stderr; building an artifact alone does not certify a new selected or loaded runtime snapshot.

Managed server code follows the same boundary. Its generated Prisma/native runtime support is owned by the server component-artifact builder, while static web UI remains a separate selected runtime component. Stack launch supplies the selected UI path through `HAPPIER_SERVER_UI_DIR`; the server artifact does not decide which UI provider to use. Managed support references and snapshots are development/QA inputs only. Release/self-host packaging remains the existing per-target direct boundary that discovers and embeds each target's complete self-contained code/web/support payload; it does not consume or flatten a host-target managed snapshot.

Explicit built web artifacts and source QA share the source Plugin UI preparation
owner. The SDK compiler and existing inventory generator produce private inputs;
the source build owner reuses workspace input capture before preparation, so
the plugin compiler, QA export, web artifact and entry-size measurement consume
one copied authored-input view. Later checkout edits affect the next build;
interactive Expo retains live source and installed external tools retain their
own lifecycle. In 0.3 development, finite source exports, built web artifacts and
entry-size measurements consume `withSourceWebUiInputs` and reuse one captured
project-root path per export context, preserving Metro's Router-bound transform
cache keys. The existing owner-file lock protects capture replacement through
Metro's final read. Each attempt recaptures authored inputs and removes that
capture afterwards; the context retains the canonical compiler's inventory and
validated plugin candidates for the next export. Exported serving products keep
their separate output paths. Metro consumes that inventory for the ordinary Expo browser/asset export. The web
artifact owner retains project-local export staging and atomic final publication,
without workspace dist or declaration preparation. Ordinary Expo and public npm
preparation retain their separate package-output inputs.
Metro reads explicit authored workspace exports, preferring nested `browser` or
`react-native` source targets before the portable `happier-source` target. It
preserves platform implementations without inferring source paths from dist.

A finite web export passes `--max-workers` to Expo only when a caller names a number
(`HAPPIER_STACK_EXPO_EXPORT_MAX_WORKERS`, or a processor budget in `GOMAXPROCS`, at most
eight). Otherwise `apps/ui/metro.config.js` decides. The number of workers does not
invalidate an otherwise identical completed source export.

In current 0.3 development, CLI source-test preparation runs the process-custody
Go build under the separately measured 2 GiB `native-custody` envelope. Go's build
cache still checks source and compiler currentness on every preparation. The
build writes a private temporary payload and releases its capacity before
acquiring `cli-dist-build.lock` for the staged copy. Prebuilt helper publication
replaces a complete sibling file, so an already executing helper keeps its inode.
The existing package-dist and validation envelopes remain unchanged.
Source-test preparation uses the canonical workspace lock's waiting policy
behind a live finite publisher. It preserves the holder and existing helper
while waiting, then publishes the already prepared payload after release without
repeating Go compilation. Preparation adds no retry loop or competing timeout.
In source development, daemon startup uses the existing
`prepareDevDaemonSourceRuntime` → `buildSourceRuntimeBundle` owner to select an
immutable generation before loading CLI commands. Source dev/reload uses that
same owner; publication custody does not span profile or start-to-stable waits.

Runtime snapshots are manifests plus managed references to canonical producer artifact payloads. A consumer selects a valid target-compatible published snapshot and retains only its own mutable state, process lifecycle, and selection pointer; it does not build or copy a payload. Snapshot validation checks component support references, and retention protects support artifacts transitively while a retained snapshot or external consumer selection needs them. Selecting a newer snapshot is non-disruptive: `selectedSnapshotId` can differ from `loadedSnapshotId` until an explicit restart, which is the proof boundary for newly loaded server or daemon bytes.

Generated bundled-plugin projections remain a source-tree publication concern. The projection publisher derives semantic artifacts and facts from authored plugin source, prevalidates the complete small UI/Protocol projection set, stages changed leaves, and commits them through the existing mounted-tree transaction. Known-invalid input is rejected before replacement; a caught commit failure restores the touched tree to last green, and the next canonical preflight repairs an interrupted partial replacement. This is an observable-failure/next-preflight contract, not a generation pointer, journal, or power-loss atomicity guarantee across package-owned source trees.

Ordinary projection writes/checks consume authored source through the canonical
generator. Source validation uses `--mode check --scope projections`, without a
generator completion cache, private compiler scheduler or prepared Agent-facts
child. Public/npm preparation explicitly requests `--package-artifacts`; its
installed runtime bytes and strict declarations retain the package-build owner.

The finite-task graph uses Turbo only as the outer dependency scheduler and read-only validation cache beneath `hstack-exec`. It is pinned through the current repository package manager; the later pnpm migration translates that ordinary development dependency rather than owning or delaying the task graph. Concurrency is set to 50% of the selected machine's logical processors, so a large development machine can use its capacity without imposing the same fixed process count on smaller CI or remote executors. Compiler-heavy inner schedulers remain separately bounded by their own memory profile.

Canonical build tasks do not pass through or restore from Turbo's cache. The root package-build command delegates its complete package set once to the existing workspace build owner, which already performs dependency-DAG scheduling, bounded concurrency, incremental/currentness checks, per-package locking, and atomic artifact publication. Package scripts remain directly runnable for focused diagnosis. Turbo is reserved for read-only source typechecks, API checks, tests, and projection checks whose exact-input results can be reused safely; CI restores job-scoped Turbo caches and Turbo revalidates the task hash before accepting them.

The repository typecheck reuses those canonical builds as the source-compilation evidence for buildable workspace packages. It then runs the six remaining source-only graphs (Terminal Native, Plugin UI, App, CLI, Server, and the cross-package Tests workspace) with `--noEmit`. Their Turbo hashes include the exact emitted declaration roots they consume, rather than every workspace source tree. This avoids immediately compiling the same package a second time, avoids pulling all first-party Plugin builds into a typecheck, and still invalidates a cached source check when a consumed declaration changes. Plugin SDK and the external SDK retain separate test-project typechecks after their public declaration checks.

In the development checkout, run the public `pnpm run typecheck` entry point; it runs on a worker. A compiler started without `hstack-exec` goes through it by itself. See [Testing and landing](testing.md).

The shared TypeScript dist builder excludes test-only roots, including `.test-d.ts` and `.test-d.tsx`, through a build-only configuration extending the package project. It preserves package exclusions and leaves no-emit project selection unchanged. Root typecheck also runs the Protocol and Triage projects with `--noEmit`, in both ordinary and compiler-only modes, because their type tests previously relied on production compilation. Plugin UI's source check and Plugin SDK's test-project check continue to enforce their type tests.

Generated-contract validation and mutable compiler-input preparation are separate finite facts. For example, the Plugin SDK Action-map and external SDK Action-wrapper checks are cacheable exact-input tasks, while synchronizing the physical declaration graph consumed by the Plugin SDK remains non-cacheable. This prevents an expensive semantic generator check from being repeated merely because declaration bytes must be refreshed through their canonical owner.

Incrementality is deliberately owned at the layer that can validate it. Canonical package builds retain compiler worktrees, build-info state, currentness fingerprints, and last-green `dist` outputs behind the workspace build owner. UI and Plugin UI source checks use their TypeScript build-info files; the remaining cold source/API programs use Turbo's exact-result cache rather than a long-lived compiler daemon. Targeted Plugin projection checks and the aggregate comparison are separate source validations; exact-result caching remains with the outer task owner. A cache miss may therefore still construct a large TypeScript graph, but an unchanged candidate does not need to repeat it in the next local or CI invocation.

First-party plugin packages are discovered through the workspace glob and canonical bundled-plugin membership owner rather than an enumerated Turbo list. The canonical first-party template supplies the finite build/projection scripts, so a newly scaffolded package joins the same graph after the normal membership projection. First-party plugin build and projection remain separate tasks: the build always passes through the package owner, the read-only targeted projection check may be cached, and one non-cacheable aggregate check consumes the serialized artifacts. The workspace-derived Plugin test/typecheck runner uses a bounded two-package queue and still attempts every discovered package before reporting failures. The public `happier plugins dev` command does not depend on Turbo: it registers the trusted source with the daemon and renders daemon-owned status. The daemon owns author-source watching, candidate preparation, reload, and diagnostics in standalone plugin repositories.

Public CLI package preparation also isolates Plugin build failures without serializing every healthy Plugin behind them: shared non-Plugin prerequisites build first, then up to two independent Plugin packages build concurrently through the same canonical workspace owner. Artifact publication keeps its fail-closed all-included-Plugins contract and delegates the complete Plugin set to that owner's own dependency-aware scheduler.

Broad unit, integration, database, and runtime suites are not automatically parallelized by the finite graph. Many launch their own Vitest workers or share databases, ports, Stack processes, simulators, or Docker resources. They stay with their existing owner until a focused pilot proves isolation and measures end-to-end benefit; adding another outer fan-out on top of their internal concurrency would otherwise trade a visible serial command for less predictable process and memory contention.

Default source QA uses a retained source bundle for the selected source/tool
fingerprint and does not request native artifact publication. An explicit restart
prepares current source; running code remains unchanged between restarts. Source
development reloads remain with their service owners rather than advancing a
managed runtime publication flight or selecting another stack's snapshot.

In 0.3 development, `packages/cli-common/registerSourceRuntime.mjs` configures
tsx from the source entry's nearest `tsconfig.runtime.json` or `tsconfig.json`
inside the checkout. An explicit `TSX_TSCONFIG_PATH` takes precedence. ESM and
CommonJS share that selection, without exporting the inferred default to child
processes. CLI generators and daemon entries therefore resolve the CLI's `@/*`
paths independently of the launching directory, including UI test prebuilds.
tsx owns path mapping; the existing workspace-source hook continues to select
authored workspace exports ahead of stale installed declarations.
When a UI/workspace build imports the CLI generator in the same process,
the tools-only `cliSourceLoader.mjs#createCliSourceLoader` supplies a scoped CLI graph
using `apps/cli/tsconfig.runtime.json`. The generator's authoring loader and
isolated inspection worker use that same owner. Their namespaces retain their
existing invocation/session lifetimes and do not replace the caller's aliases.
In current 0.3 development, the JSON owner-file lock admits exclusive callers
in completed-registration ticket order, including source-bundle publication.
Overlapping registrations may share a sequence and use their unique ticket
names to break ties. Cancellation and timeout remove the caller's ticket;
departed processes do not block the queue. File
notifications wake waiters, with the existing catch-up for process death or lost
events. Already running scripts retain their loaded helper, so their owner must
relaunch them to pick up fairness. Source-build fingerprint custody remains
with the workspace bundle-lock owner.

Successful source-runtime publication records a current-context candidate and
an exact captured-input candidate. Reuse checks the current candidate first,
then at most one exact candidate on a miss, without scanning retained products.
It verifies the chosen completion's consumed source/tool identity and byte
digests. Unconsumed application edits preserve warm reuse; undoing authored
changes can select the historical captured product. Shared web reuse likewise
looks up its exact captured-input/build-options candidate. Missing or stale
candidates take the cold-build path. The existing fingerprint lock pins
the chosen graph during verification and the daemon import probe, outside
publication custody; short publication sections read completion and select it.
Publication also admits completed products and their consumer pins. Retention
performs tree/process scans outside that lock, rechecks current pins and producer
custody before atomically retiring candidates under it, and removes retired
trees after release. Interrupted deletion is handled by the same retention path.
The detached Stack owner in `apps/stack/scripts/stack/run_script_with_stack_env.mjs`
owns services and logs; the TUI attaches, displays the same state, and sends explicit
controls. An unexpected TUI exit detaches from a healthy owner, while explicit
quit/restart/stop retains the command's lifecycle semantics.

For development services placed on a remote target, the target supervisor owns the worker and its independent SSH tunnel. Worker recovery retains a healthy tunnel and rechecks its lifetime at dispatch, replacing a tunnel that exited during backoff or retirement. Remote Expo readiness reports a degraded service at the existing readiness deadline, including with an attended TUI, and continues readiness recovery through the supervisor. Standalone attended Metro waits retain their cancellation-controlled checkpoints. An Expo heap failure is handled separately by the existing Expo process restart policy; it does not select a different host or start a local duplicate.

In current 0.3 development, a target that depends on the local server probes its
reverse forward once during initial startup. A failed probe returns to the same
target lifecycle recovery instead of ending the Stack runner. Recovery waits for
canonical local server readiness before rechecking the forward, using the existing
readiness policy, target backoff and controller cancellation. This allows the
server's source preparation and admission queue to finish. A live tunnel survives
a refused probe; an exited tunnel is replaced before worker dispatch. Server
authority, preparation refusals and explicit retirement retain their existing
failure semantics. An already running supervisor must be relaunched through the
Stack lifecycle owner to load this correction.

Sibling command routing reads each checkout's declared workspace format. For
the supported Yarn 0.2 predecessor, local validation consumes that checkout's
existing dependency-freshness decision without rewriting its admission marker;
remote bootstrap executes its existing Yarn bootstrap entrypoint. The 0.3
executor owns command placement while the source checkout retains dependency
installation and lifecycle ownership.

Remote dependency bootstrap installs tools without general workspace lifecycle scripts before loading the package-manager owner. Every install that materializes the shared UI dependency tree, including source-test and stage-zero refreshes, completes the canonical UI postinstall under the existing dependency-refresh lock, before publishing the ready marker. Warm prerequisite repair uses the same lock and withdraws admission until repair succeeds. The dependency-free `utils/proc/ui_postinstall.mjs` owner serves both bootstrap and full package-manager preparation; the UI verifier also loads without compiled Stack packages. The mandatory password-worker asset producer compiles the canonical Protocol codec source directly, so cold UI postinstall does not require or consume stale Protocol dist. Scriptless admission still does not certify other runtime lifecycle prerequisites. UI patches and asset-generator sources participate through `apps/ui/package.json`'s `happier.installFreshnessInputs`; changing either reruns postinstall even when pnpm reuses installed packages. Postinstall failure leaves admission stale and fails preparation; an unchanged source-test preparation reuses completed outputs.

In current 0.3 development, dependency writers publish changed outputs without stopping running Metro consumers. The publication owner retains both the global completed generation and the last completed generation affecting Expo's consumed dependency outputs. Installs and UI dependency repairs advance both; server-only generated Prisma clients advance only the global generation. Expo's existing reload owner and Metro cache fingerprint consume its projected generation without scanning or classifying changed files. CLI, daemon and runner launch admission also use the existing Expo-consumed generation; the identity owner classifies the publication output vocabulary once. Shared workspace-package builds use the same non-server generation when checking a staged result before publication. Server source admission retains the global generation because its runtime loads Prisma. Existing captured launch checks require one current-source reload to adopt this correction. Failed writes advance neither completed generation. This follows the dev Expo owner's 2026-10-30 19:59 UTC ruling. Starters wait for an active installer before launching; changing source does not retrofit an already-loaded supervisor. Last-green launch requires a previously admitted coherent installed tree, not equality with newer source inputs: a successful no-install repair retains the old admission inputs, while the normal installer still sees those newer inputs as stale. Failed preparation never admits a replacement against a partial tree.

Remote validation bootstrap has the target's explicit package-manager cache context even when it does not inherit the running Stack environment. Both dispatchers provide `cache=<targetHome>/cache`; consumer discovery uses that target home through the same `dev_targets/stack_paths.mjs` owner as managed worker state, including its `stack-state` directory. It must not search only the remote account's default local Stack home. Consumer discovery supplies restart advice rather than process-lifecycle authority. A crash before successful PID publication remains an ordinary startup failure; user shutdown remains authoritative.

In current source development, the remote Stack supervisor retires the prior target-owned Stack before dependency bootstrap. Its retirement probe includes live recorded Expo processes even when their runner's runtime state has disappeared; the target's canonical Stack stop still verifies process identity and ownership before signaling them. Source and controlled supervisors both invoke target-owned Stack stop before closing their worker transports. This explicit Stack retirement remains separate from dependency publication and its output-scoped Expo reload.

In 0.3 web development, `apps/ui/metro.config.js` rewrites development bundle, source-map and HMR entry requests to `lazy=false`. Dynamic imports are included in the initial graph and still resolve asynchronously; `inlineRequires` defers module evaluation. This prevents Metro from retaining overlapping transitive graphs for each large optional presentation entry. Native development and production lazy bundling retain Expo's existing behavior. Web Babel uses Expo's existing `import.meta` transform so optional dependencies remain valid in Metro's script bundles; the Metro cache-version bump invalidates older transforms on restart. App and vendor source maps remain intact. A running Metro must be restarted to load this configuration change.

In current 0.3 development source, Metro's disk store retains one source revision per file/options/configuration slot and checks the complete content key before returning a hit. Stack selects a cache generation from the actual Metro, Babel, store and dependency inputs at initial launch and supervised restart. Retired generations go through the canonical historical reaper with live cache-root bindings; unchanged inputs keep their cache without mtime expiry. Legacy `metro-cache` directories are not automatically migrated or deleted. Interrupted staging files and slots for deleted sources retire with their generation. Platforms without authoritative process-reference observation retain old generations.

Expo preparation also uses that reaper for abandoned scratch. Plugin-UI cleanup preserves current and per-plugin last-green inventory graphs, and retains all previously served graphs while Expo liveness is alive or unknown, including detached processes with an inventory binding. Once the previous serving process is positively dead, superseded graphs become eligible under the existing historical-age and fresh process/tree checks. Unavailable observations retain data and report the reason. These development-source changes take effect when a newly loaded Stack Expo owner launches Metro; they do not retrofit a running supervisor or Metro, or authorize restarting one.

In current development source, the reload coordinator revalidates each service
against its own consumed descriptors. A daemon-only edit cannot revoke a server
build or activation. Shared-input edits still revoke every affected service,
and edits arriving during preparation coalesce into the existing trailing cycle.
Ordinary shared workspace source edits affect server and daemon reloads; Expo
consumes those edits through Metro's source resolver and watch roots. Expo
uses explicit descriptors while preparing its startup inputs. Once serving,
dependency publications and source edits do not request process replacement.
Metro/Babel configuration and installed dependency fingerprints are reconciled
at the owning Stack's next startup or explicit restart; publishing JavaScript Plugin UI
artifacts is handled by Metro's inventory watcher. This development-source
policy takes effect when the Stack lifecycle owner next restarts its coordinator.
Package currentness and dependency ordering remain with the workspace build owner.
Its scheduling graph shares the manifests already read during workspace discovery
within one pass. Fresh package admission, transitive input/output fingerprints,
lock-wait rechecks, and publication fences are not memoized through that graph.
Manifest movement that invalidates the observed dependency graph rejects that
candidate; the next invocation observes the current graph. No scheduling
observation survives an invocation.

## Implementation references
- CLI entry: `apps/cli/src/index.ts`
- Daemon: `apps/cli/src/daemon`
- Control server/client: `apps/cli/src/daemon/controlServer.ts`, `apps/cli/src/daemon/controlClient.ts`
- API clients: `apps/cli/src/api`
- Persistence: `apps/cli/src/persistence.ts`
- Config: `apps/cli/src/configuration.ts`

## Windows background tasks (0.3 development)

In current development source (not yet released), the shared service planner gives current-user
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
Supported stop requires exactly one registered action and accepts only the expected native
action for that task or the exact legacy PowerShell action; additional actions are refused. A task still registered with the legacy
action keeps working for start, stop and restart, and service status reports it as a launcher
upgrade (`windowsLauncherUpgradeNeeded`), which doctor and background-service repair treat as needing
a reinstall. When uninstall or repair removes a Windows task, the shared CLI installer first
drains tracked Sessions through the authenticated control endpoint of its exact published daemon.
If the drain cannot be confirmed, the installer preserves the task for retry. Only `install` rewrites
the action and verifies it afterwards; start/restart drift
refresh rewrites the wrapper but never the task action. CLI self-update repairs a discovered legacy
user task through that installer before its version-proven restart. It preserves the definition's
autostart and Desktop ownership, and preserves an external CLI command. A custom command prefix
that the installer cannot represent is left unchanged with a warning. SYSTEM tasks still use the
PowerShell action.
