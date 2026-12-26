# Machine and Installation Encryption

[Encryption rules](encryption.md)

## Owner authorization for a shared Machine (unreleased 0.3)

The App and CLI record each owner's grant, role change, and removal in
`ownerShareStatement` on the encrypted Machine metadata. The seal names the
Home, owning Account, Machine and installation. The installed daemon checks
the record at guest RPC admission, while the owner's delivery pass uses it
to constrain who receives the Machine key. Home supplies current grant and
Team membership facts. The installed sign-in identifies the owner's own work,
including a creator working on the Full Machine they enrolled through another
Account's controller. Controller Manage still covers start, stop, delete and
limits on the controller. A direct share from the Machine's owner determines
who may receive its encrypted content key, for Full and Restricted Machines.
A Full daemon also checks the share record at guest RPC admission. Restricted
installations use the Machine content key for ordinary RPCs and retain their
existing scoped Session birth path. When Home has admitted a direct share and
the daemon is still receiving its metadata, the guest is prompted to try again
in a moment. When a signed Action needs a higher role than the owner record
allows, the owner can apply the intended role again with Share again.

Some calls carry nothing under the Machine's key, so the record isn't asked and
their own handler decides. `RpcHandlerManager.isContentFreeRequest` is the one
list:

- a person's Stop of a Session they started;
- a controller's activity read and drain confirmation for a computer it created;
- an Environment member's telemetry reads from the collector and saved health
  reads, which are sealed to the installation. Home's Environment admission
  decides them.

The download of a built image to another person's computer, sealed to the
installation, isn't asked either. The requester's build on this computer already
passed the record, and the archive handler serves only the image of the signed
deployment step.

Every other call of an Environment member needs the owner to share the computer
with them or their Team: live health, drift, build and runtime logs, the
database list, database pages, queries and edits, data size, changes to
telemetry (clearing it, for example), and a deployment comparison that starts on
that computer. Until then it is refused with `machine_owner_share_required`.
Reading or stopping one's own operation needs Use in the record; the operation's
owner then answers only the person who started it. Somebody the record doesn't
name can still find, by its exact request, and stop their own running
Environment read.

A paired owner device can write with the Account content root. After recovery-key
replacement, the existing Account history opens earlier records and edits use
the current root. If history cannot open the record, removal still reaches
Home and the next grant starts a fresh record for the selected recipient.
An older 0.3 development grant can be issued again by the owner on the original
Share controls.

Somebody with Manage who doesn't own the computer can't seal the record. Their
App or CLI saves the change at Home, then sends the same change to the computer
as `machines.ownerShare.change`. The computer's Happier holds the owner's
content root and writes the record. It accepts the change only when both sides
agree: the owner record names the caller with Manage, directly or through a
Team, and Home's saved grants already show that change. Neither Home alone nor
a caller Home refused (an API token without the right, an Agent without the
person's permission) can change the record. A call in the owner's name is
refused, because the owner's own App and CLI write the record. The owner's own
access can't be changed. The computer then delivers the content key in the same
request.
If the computer is offline, or its limited sign-in holds no content root, the
grant stays saved and pending. The person who shared it reads that it isn't
finished. Share again completes it later, from them or from the owner. A
manager whose own sign-in holds no keys reads the same. A program that calls
Home's access route directly gets only the pending state, and Share again
finishes it the same way.
As with every request to a shared Machine, Home says who is calling.

A removed person has no row left to share again. Home refuses them at once, and
the next change anybody makes to the record also takes out the people and Teams
Home no longer lists. Home's list can only take entries out, never add one. A
wrong list could take out somebody the owner still wants; Share again puts them
back. A role lowered to Use while the computer is off stays Manage in the
record until that row is changed or shared again. Home applies the lower role
meanwhile.

A Group grant is sealed as a grant to its Team. Home controls Group membership,
so it can widen the Group audience within that Team. The grant's Full or
Restricted setting is also a Home decision. Someone who still has an old
recovery key can produce a record the Account history will open while that
history still accepts the old key.

## Material entrusted to a shared Machine (unreleased 0.3)

Browser login import uses private Machine RPC for selected native cookie values;
public Action operands and results contain selection and outcome metadata only.
E2EE Machine RPC protects these values from Home, while Plain transport is
server-readable. Source and destination can be different Machines. Native source
enumeration/reads and destination insertion require Manage on a shared Machine.
The selected managed profile owns imported browser state and its existing purge
lifecycle. The Session agent and anyone who can drive that browser can use the
imported logins; this feature does not isolate them from same-UID processes.
See [Browser login import](actions.md) for the current development adapter scope.

On macOS, managed Chromium launches use `--use-mock-keychain` in headless and
window presentations, including persistent profiles. Chromium's cookie encryption
then uses its fixed mock secret instead of the person's login Keychain. Imported
cookies and other data protected by that secret therefore rely on the profile's
filesystem permissions, OS account isolation and disk protection for confidentiality
at rest; possession of the profile bytes is sufficient to decrypt them. This does
not change the explicitly selected native-source importer's OS authorization.
Existing managed cookies encrypted with a real Keychain secret may require a fresh
sign-in or import; launch does not read that secret or migrate those records.
The flag does not disable native certificate-trust queries to Keychain.
Linux and Windows keep their existing launch arguments and platform storage behavior.

Account encryption mode governs storage envelopes, not confidentiality from the
computer selected to execute work. The enrolled Machine owner administers its
daemon and trusted Session runner and can inspect keys and selected credential
material actually delivered there. This remains true after separate member OS
identities are introduced; it does not imply automatic access to every
credential in a member's Account. Removing access cannot retract bytes already
obtained.

Signed-in Actions and requester bootstraps that carry a sign-in use a
credential containing the device bearer and optional Account public X-Wing
key. `serializeRequesterAccountCredentials` (App) and `encodeRequesterCredentials`
(CLI) keep private Account material on the device. A daemon's private
`requester-session-credentials/` custody retains that bearer while it is valid.

- **Own encrypted Machine.** Signed-in Actions, requester bootstraps and raw
  starts prove the exact request (`crypto/accountKeyProofV1.ts`). The daemon
  identifies its Account from its installed sign-in and checks the proof with
  the key it holds (`ownMachineAccountKeys.ts`). Before a recovery-key
  replacement, 0.2-paired senders can use their existing content key. After
  replacement, the current root is required. A missing or mismatched proof
  asks the sender to update. A root proof received by a Machine that still
  holds the predecessor key asks the person to pair that Machine again.
- **Calls to the person's own Apps.** A daemon or another App that asks an open
  App to run a client Action, answer a Voice Action or capture its browser adds
  the same proof on an encrypted Machine. The answering App
  (`handleInboundMachineRpcRequest` in `apiSocket.ts`) checks it with the key it
  holds before any handler runs, and answers `METHOD_NOT_FOUND` otherwise. A
  device that still holds the predecessor key after a recovery-key replacement
  counts as not reachable until it is paired again. Plain Accounts, and an App
  that kept its keys after moving to Plain, need no proof.
- **Another person's Machine.** The encrypted Action transport uses a
  one-request key sealed to the installation. Scoped Session and Review
  starts seal only Session material and selected secrets. A background Run that
  an Agent starts from inside a Session, or
  an unconfirmed Workflow start that needs Account content there, returns
  `pq_account_foreign_machine`. An Account whose enrollment is incomplete
  receives upgrade guidance. Plain Accounts can continue with either CLI
  sign-in.
- **An encrypted guest's background Run on another person's Machine.** Needs
  Full access. The guest's App or CLI checks the installation's signed keys as
  for a Session start and seals to its X-Wing key a sign-in for that Machine and
  the connected accounts this Run uses: those it names, or the guest's default
  for its Agent (`runSignIns`, read by `readBackgroundRunSignInNeedsV1`). Each
  account is cut to what a Session start may lend; its own settings, such as a
  region, go along in the same sealed content, secret ones only for an account
  lent as a whole key. No Account or recovery key goes along. A Pool lends the account it uses at the start (`pools`), and the Run
  keeps to it. When an account can't be lent, as with an empty Pool or a Team's account,
  the start is refused before anything runs. When the Run names one of the guest's own Agents,
  that one definition goes along (`ownAgents`) with the values of its secrets
  beside it, never in it. A secret that belongs to somebody else isn't sent, and
  the start names the variable. The values reach only that Agent's process, and Happier masks
  them in what the Agent writes. The Machine never uses its owner's Agent of
  the same id instead. A Run in the guest's Session there gets the Agent too, see
  [encryption](encryption.md) (`startsSessionRunOnPersonsAccountV1`).
  The Machine keeps the accounts and Agents in
  memory with the Run's requester custody and never writes them to the Run's
  record, so after a daemon restart the Run can't continue and the guest starts
  a new one. It can't read the guest's Settings: a Preset's Agent, model and
  accounts count, its environment values and instructions don't.
  The guest's own App or CLI runs `review.start`: it asks that Machine for its
  Agents and the Session for its changes, creates the Review record and sends
  the reviewer as such a Run, together with that one record's key
  (`ReviewRunKeyV1Schema`). The record's own copy of the key must be sealed with
  the Account's root and the key purpose `review`, as App and CLI do for a new
  personal Review; a record without such a copy doesn't lend its key.
- **An encrypted guest's Workflow on another person's Machine.** The guest's
  device confirms the start, makes the Run key and seals it to the
  installation's X-Wing key together with the guest's sign-in, start limits and
  the saved Workflows this start uses (`WorkflowRunBirthV1Schema`,
  `workflowRunSourcesV1.ts`). When the start names a Session the guest owns on
  that same Machine, that Session's key goes along too (`namedSessions`); a
  schedule's kept start names those Sessions without their keys, see
  [sharing](encryption-sharing.md). The
  guest's device decides this from its own opened Session record. A Session on
  another computer, or one only found while the Run goes on, gets no key: the
  step then says that the key is missing. The conditions of the guest's own Automations for
  starting a Session go along too (`sessionStartRules`), so that Machine can check
  them before each step's Session; its owner can read them. No Account or recovery key goes along.
  A start in the guest's App also brings a key for this Run's questions, derived
  from the guest's content root for this Home and Run
  (`deriveWorkflowRunQuestionKeyV1`). When one of those Automations waits for an
  answer, each question gets its own key derived from it, and the guest's App
  derives the same key before it shows the question or seals the answer. A
  question under another key, or from before the guest renewed their Account key,
  stays closed and the guest starts the Workflow again. The Machine counts an
  answer only when it opens with that key. The Run's record and its Team never
  get the key. A scheduled Run on the person's own Restricted Machine has no such
  key, so a step that needs an answer ends there. A guest can't schedule one. The
  requester custody of that one Run keeps the sign-in, the Run key and the
  guest's public key named in the sealed start until the Run ends. A different
  key named by Home later ends the step with `recipient_changed`. The held Run
  key proves an encrypted Account, so that Machine refuses a Home that reports
  the Account, the Run or a Session as plain. It seals the Run key to nobody
  else Home lists; the guest's own device shares the Run later.
- **Sign-ins that Run borrows.** Starting a Workflow on another person's
  computer lends that computer the connected accounts its steps use until the
  Run ends: those the steps name, plus the guest's default account for each
  Agent they name (`workflowRunSignInsV1.ts`). A Pool lends the account it uses
  at the start, and the Run keeps to it (`pools`). An empty Pool or a Team's
  account is not lent. The guest's device cuts each account to what a Session start may lend.
  The guest's own Agents that the steps name go along the same way (`ownAgents`); one that is gone
  stops only its step. A step's Session gets the values of its Agent's secrets as its own sealed
  grant. A schedule saved for another person's computer holds its own Agents in the same sealed start as its
  accounts. `armedWorkflow.ownAgents` names the version of each Agent and saved key, so the person's App or own
  computer saves the schedule again when one changes (`readKeptAccountsStateV1`).
  They are kept with the Run key, and each step Session gets only its own as a
  sealed grant.
- **That Run's step Sessions.** The Machine starts them as scoped Sessions of
  the guest, without the sign-in in the Session's process. Session key and
  owner-metadata key derive from the Run key and Session id
  (`workflowStepSessionV1.ts`). Home admits such a birth only for a Run of that
  guest which this Machine is running. When the guest's App opens the Session it
  opens the Run with its own Account key, compares the derived Session key, and
  only then writes its own owner metadata
  (`claimWorkflowStepSession.ts`). The key copy stays a received one: that
  Machine made the key, so nothing sealed with it counts as written by the
  guest. Anything else stays locked. When the guest turns encryption off, a
  step Session keeps its folder and computer. It loses them only when its Run
  no longer exists and nothing the guest holds opens them; any other doubt
  stops the change (`readStepSessionOwnerFactsForPlain`). The owner
  metadata may not name one of the guest's own Machines. Anyone who can open the
  Run can derive the keys of its step Sessions; Home still decides who receives
  a Session's encrypted content.
- **Restricted credentials.** The sign-in transport lends no Account keys to
  scoped or API-token credentials. API-token V1 inputs, the origin of
  Workflow Runs and first messages using `own_content_root_v1` have their
  existing admission rules.

The daemon reopens its own admitted private records with the installed
current keys. These records are separate from request credentials. A queued
request proof has no age limit. Start and Action operation owners handle
duplicate delivery under their existing identifiers.

The Machine's daemon publishes an optional `installationKeySelfBindingV1` during
registration. It contains a SELF-sealed, versioned digest of the Home, Account,
Machine, installation, Ed25519 public key and X-Wing public key, under a dedicated wrapping purpose.
The computer that creates a Restricted one seals this binding for it with a
digest word of its own (`restricted`). Such a binding confirms the keys of the
person's own computer (`readOwnMachineRecipientV1`), and never one that may
receive their sign-in (`readOwnMachineExecutorKeyPinV1`), whatever access class
Home reports. Once the person signs in on that computer, its daemon replaces the
binding by an ordinary one at its next start. After key delivery, the fresh daemon can publish the binding during registration.
See [Machine installation binding](#machine-installation-binding-unreleased-03)
for its verification and retirement rules.

The host refuses requester bootstrap and custody credentials that carry a
recovery secret. A private custody file that fails validation uses the existing
requester-custody refusal.

Before UI or CLI Workflow trigger authoring prepares or seals requester custody
for another person's Machine, the shared Machine access owner requires an
explicit `full` effective access class. A present row with Restricted or missing
access class returns `access_denied` unchanged through the Workflow Action failure projection;
no bootstrap is delivered. An absent Machine keeps the existing unavailable
result. Own-Machine authoring needs no custody delivery. Removing or disabling
a trigger never delivers credentials; the receiving daemon retires its custody
from the Account change stream and reconnect reconciliation.

MI-1 uses the shared `happier-agent` UID for members and the owner's isolated
Agent. Direct-delivered keys, selected Provider credentials and readable Session
MCP context can be copied between processes using that UID. Protection of
daemon-private source files is therefore distinct from confidentiality of
material selected for an Agent. Full Account confidentiality and cross-member
selected-material separation are not MI-1 guarantees; MI-2 owns the separate-user
and private-checkout boundary.

The shared-Machine Direct-delivery selection and existing review must explain
owner visibility and this peer visibility before delivery. They consume the
canonical Machine-authority presentation: desired policy, unknown/stale state
and setup in progress cannot establish member separation. Current effective
isolation still names `happier-agent`, so it retains the peer warning. Separate
member identities may remove only that warning when actually observed; owner
trust remains. Neither this disclosure nor OS separation changes explicit
plain/E2EE envelope admission or authorizes borrowing custodian credentials.

MI-2 development adds explicit reviewed per-member provisioning and an own-only
execution-protection read. It must not equate desired policy, a retained UID
binding or an existing OS account with effective separation: the native launch
and private consumers must work under that member. The explicit reviewed
template also selects a separate derived identity for the owner's Agent;
owner-person access and the named legacy owner transition remain distinct.
Historical enablement is
not consent to create users. This in-progress wiring has not yet established
the composed Linux confidentiality guarantee; the Machine-owner disclosure
and any unresolved shared-user peer warning remain required.

## Environment installation grants (0.3 development source)

Production telemetry extends Environment routing metadata with nullable
`telemetryMachineId` and `telemetryTokenHash` (unreleased 0.3). The former selects
the collector; the latter is SHA-256 of the high-entropy ingest token. Neither
contains telemetry content. The token remains an ordinary Account-mode Saved
Secret, accessed through the application's admitted runtime installation grants. The
collector receives assignments containing hashes, never token secret grants.
The same binding CAS projects the Environment's three deliberate telemetry
choices (`metrics`, `appLlmCost`, `exceptions`) as operational booleans, all off
when absent. The private Environment content owns those choices; their projection
travels with the hash to the selected collector without granting that collector
access to the Environment Artifact or its Source. Changing a choice publishes
through the existing Machine change feed and keeps the delivered token hash.
The signed successful deployment settlement carries the delivered collector id
and hash together; Home applies the hash only while that collector remains the
Environment's selection. Rotation retains the previous hash until redeploy.
Ingest authorizes before reading the body and attributes the batch from the
matched assignment, never from caller-supplied resource attributes. Raw spans,
logs and query text stay in the collector's Machine-local capture store.

To attribute database findings, the collector reads Environment bindings as
its Machine's Account through ordinary Home admission. It resolves admitted
Saved Secret revisions locally and keeps only the endpoint tuple and database
binding identity in memory. Binding changes refresh that projection through the
existing Account change feed. Home receives sanitized findings scoped to a
database identity. A refused binding read or an unresolved or ambiguous
endpoint leaves the finding local.

For an Environment capture read, Home admits the caller through R16 and binds
the request to the Environment's current collector installation. The client
seals the invocation key to that installation. Home relays the sealed request
and response, and the collector uses the signed Environment scope without
receiving the reader's Account credentials. A new presentation of the signed
root passes through the existing admission boundary.

Home delivers the executor's installation keys with the admission, in one
answer for every kind of request (`installationRecipient`). Before
sealing, the sealing owner compares the Ed25519 key with the expected fingerprint.
It uses `installation_key_mismatch` and `installation_key_unbound` for pin
failures.

**One format.** Actions, requester Session starts, Handoffs, Workflow triggers
and kept schedules seal their installation packets to the computer's X-Wing
key. They share the installation key check and box opener. The pin names the Ed25519 key, so the
X-Wing key beside it needs its own proof (`assertXWingKeyNamedV1`):

- A pin from the Account's own binding names both keys. Another X-Wing key is
  refused.
- For every other pin the computer signs its X-Wing key with its Ed25519 key,
  under a purpose of its own (`signMachineInstallationXWingKeyV1`). It sends the
  signature at each registration, Home stores it beside the keys and hands it out
  with them, and the sender checks it against the pinned Ed25519 key. Home hands
  it only to somebody who may send that computer work: beside a request it
  admitted, or in the read of that one computer by its id. A list has neither.

A Full computer sends that signature at every daemon start. A Restricted
computer sends it once, when it enrolls. For a hosted one Home made the row
before the computer existed, so the confirmation of that enrollment stores it,
after checking it against both keys in the confirmed binding
(`confirmHostedRestrictedEnrollmentInTx` and its route). A Restricted computer
enrolled without it cannot add it later and has to be made again.

Without a pin the sender uses the delivered keys, as described at the end of
this section. Where the answer carries the custodian Account's signed
installation binding, that signature must match the keys. It never replaces a
missing computer signature behind a pin: Home names that Account in the same
answer and could have invented it. A Machine that has not registered an X-Wing
key yet gets no sealed request; it registers one at its daemon's next start.

Limit: the pin and that signature are Ed25519. Recorded traffic stays closed to
a later quantum computer. Somebody who can forge an Ed25519 signature while the
request is sent, and controls the Home, is not stopped by it.

For the Account's own Machine, requester sign-ins, managed codecs, finite wakes,
prepared Session starts and workspace steps take the pin from `installationKeySelfBindingV1`, which the
Machine's daemon seals with the Account content root at its start
(`readOwnMachineExecutorKeyPinV1`). A missing or non-matching binding refuses
with `installation_key_unbound`. The daemon replaces a binding from an earlier
root by itself. A computer paired before 0.3 gets the root from an App that
holds the recovery key and publishes the binding at its daemon's next start. A
sender without the content root cannot check the binding and reads the Machine's
content instead.

Prepared Session starts, handoffs and workspace steps always need the binding. A
sign-in, codec or wake sent with an Action needs it as soon as Home reports the
Account as enrolled (`pqEnrollmentAvailable`), or the sending device knows it
itself: it holds keys that replaced the recovery key's, or, on a computer, the
Account signing key it verified and kept while pairing. Until then the pin comes
from the Machine's content, so a computer paired before 0.3 keeps working. Known
limit: before an Account has the new keys, the device takes the Home's word for
that.

Where the pin still reads the Machine's E2EE content, it detects a Home
that changes only the delivered key, since Home cannot write content under
the existing Machine data key. Under the accepted 2026-09-23 residual (in
"Machine metadata + daemon state"), a Home can replace an OTHER-wrapped data
key and the metadata together. A reader that can open the substituted
envelope can then read the substituted installation key.

- **Environment collector reads.** When the telemetry writer installs or moves
  the collector, it pins `telemetryCollector` (the collector Machine id and a
  domain-separated SHA-256 fingerprint of the installation key the collector
  publishes in its own E2EE Machine metadata) in the Environment's private
  content. A collector whose E2EE content publishes no key refuses setup with
  `installation_key_unbound`. Plain collector content falls back to the Machine
  row key. Turning telemetry off removes the
  pin. An E2EE reader opens each admitted Environment's content with its own
  Artifact opener. A missing pin refuses with recovery `telemetry_setup`: run
  telemetry setup again, which writes the pin.
- **Environment saved health reads.** When a manager saves a check in the app,
  the app pins the check's watcher Machine, installation and installation-key
  fingerprint in the Environment's private content. An encrypted reader opens
  that content and checks the pin before sealing the invocation. A missing or
  mismatched pin leaves the result unavailable. The manager can save the check
  again or retry a failed pin write. The watcher returns the admitted checks'
  status and retained measurements without the check configuration or
  credentials. The watcher trusts Home's Environment admission, as the
  telemetry collector does. A dishonest Home could admit its own reader and
  receive that limited projection, or the Environment's collected telemetry.
  On an encrypted computer this holds for exactly these two kinds of read. The
  owner's share record decides every other call (see "Owner authorization for a
  shared Machine").
- **Every installation seal (executor pin).** The daemon publishes its own
  installation public key in its E2EE Machine metadata on every metadata
  refresh. The one installation sealer (`sealInstallationContext`) checks the
  recipient Machine's pin for every purpose of an E2EE Account: requester
  credentials, managed controller and creation codecs, finite wakes and
  retained checkout teardown. The sealer reads the pin from the Account's own
  binding or from that Machine's content, as described above. Content that
  publishes no key refuses with recovery `restart_daemon`. Callers that pass a pin today: requester
  operation reads; app dispatch of requester credentials, controller codecs
  and finite wakes to a Machine whose content the app has opened; and CLI
  dispatch of requester credentials, codecs and finite wakes to an own-Account
  Machine, read from its installed publication. Requests sealed for
  an installed Machine (`sealInstalledRequest`) take the same pin: the app's
  prepared Session start and the CLI's handoff and workspace requests.
  An operation reader compares
  the minted root's `accountEncryptionMode` with its own persisted Account mode
  and refuses a mismatch, so Home cannot skip the check by minting `plain`.
- **Content of an own Action.** On an E2EE Account, the content that accompanies
  an Action to an own Machine (a plugin's selected input, a reviewed deployment
  input) is encrypted with the Account key, in the same envelope as the Action's
  input (`invocationContent`). The box for the installation key carries the
  sign-in and the facts of the call.
- **Workspace content.** `createWorkspaceSyncTargetContent` checks the same pin
  before it seals to the destination Machine. The source daemon reads that Machine
  once per workspace step on an encrypted Account. An own destination needs the
  binding. For a destination the Home reports as another person's, the pin comes
  from its content, or from the Home when that content cannot be opened.
- **Built image of an encrypted deployment.** The computer that receives the
  image seals its calls in the same box (`createInstalledDeploymentContent` in
  `machineRpc.ts`), bound to the signed deployment step and the image's origin.
  The two computers can belong to different people, and the request carries no
  Account keys. The box doesn't prove who sent it. So the holder opens it only
  for the image calls and hands out only the file whose exact hash the request
  names, also when the Home says that its owner asks. That hash is kept in the
  sealed deployment receipt, which the Home can't read. When the receiving
  computer belongs to a plain Account, its own calls aren't sealed, so there the
  Home learns the hash and with it could fetch that one image. A computer with an
  older Happier asks to be updated.
- **Steps of an encrypted deployment.** The computer that steers a deployment
  seals each step (`DAEMON_DEPLOYMENT_CHILD`) in the same box, bound to that signed
  step, also when it runs the step itself. The Home checks the step's signature.
  The computer that runs the step opens the box and compares the step with the
  facts that were signed. The box doesn't prove who sent it. For its own owner the
  computer therefore requires the owner's key proof, with every kind of sign-in
  (`requireOwnMachineAccountKeyProof`). For another person it checks the owner's
  share record.
- **Forwarded work on another person's computer.** A deployment step or a moved
  service runs with the role that computer's owner gave the requester, also when
  the requester's own computer steers it (`receivingAdmission`). The computer
  can't open an encrypted requester's root request. For a deployment step it
  relies on the source computer's signature, which the Home checked, and on the
  request's digest.

The delivered key stays Home-vouched in two cases. Plain-mode readers and plain
Machine or Environment content are server-readable by contract. A Machine whose
content the reader cannot open, such as a foreign custodian's managed
controller without a content grant, has no unforgeable source. The owner
accepted that residual (2026-11-20). Not yet pinned (open, 2026-11-22): CLI
finite wakes through another person's controller, scoped managed controllers, the managed creation codec, the
codec of a remote Setup receiver, and the daemon's requester-projection seal.

The Environment pin is trust-on-first-use: it is only as trustworthy as Home was
when the writer read the key. A collector reinstall changes the key and refuses
reads until setup runs again. A Home that hides a Machine row or misreports its
access also leaves the delivered key Home-vouched.

Environment Duplicate prepares one opaque create-intent commitment at the
Account crypto owner before allocating new content Artifacts. It binds the exact
source revision, explicit copy choices and resolved reviewed configuration. Plain
Accounts use a canonical digest without Account material; E2EE Accounts use a
fixed, domain-separated Account-keyed HMAC, not an unkeyed private-value hash.
Only that commitment and source identity/revision reach the create storage
projection; choices and selected values remain private. The existing create
request-key owner compares semantic intent rather than random Artifact identities,
without another result store or authority. After Account recovery rotation, a
CLI with the original Account key derives the same commitment locally. A
re-paired CLI that holds only the current content root refuses preparation with
`rotation_requires_fresh_create` and the Environment name before publishing
Artifacts. Signed Actions do not read Account key history.

`deployments.bindings.set` commits the prepared Environment Artifact reference,
complete Saved Secret revision captures and installation-sealed grants in one
transaction. The private grant repository stores ciphertext only; unchanged
subjects and ciphertext cause no grant write. Grant identity excludes the
Environment revision and binding author.

In 0.3 development, a template's initial Environment create or content update
records actual post-generation Saved Secret identities without completed
`requiredBindings` routing while the binding child remains pending. The existing
capture format treats that missing routing as incomplete. Updates retain prior
reference identities, including unplaced/shared uses, until the binding writer
commits the complete next bindings and grants. Incoming identities use canonical
Saved Secret reference admission; a caller cannot retain another person's
unavailable resource. This uses the private storage projection, not the public
Action input. Template authorization admits that field without unrelated copy,
prepared-grant or authored-digest operands. The global Used-by census continues
to see known identities rather than treating unrelated resources as unknown.
The final template metadata write preserves the committed captures. Deploy and
candidate preparation consume Home's typed `secretScope` result once at
admission, before native acquisition; a missing result refuses with
`secret_scope_requirements_unavailable`. They do not inspect private content or
recompute grant coverage. That `secretScope` covers only the purposes deploy
launches (variables, registry access and backup destinations): Domain credentials
and data roles are delivered by their own operations through private exact
destinations, so their routing summaries never make deploy readiness unknown.
Retained captures without routing still do. A controller-admitted signed preparation child consumes
that admission instead of checking readiness again on its builder. Ordinary
binding-free creates retain complete empty captures. This does not retroactively identify incomplete older installs whose
captures were already recorded as an empty list.

New secret content contains only `{ kind: 'secret', value }` inside the existing
authenticated subject envelope. That subject binds the Environment, Machine,
installation and exact Saved Secret resource revision. A renamed binding can
retain the same subject's seal without reacquiring Account material. The current
admitted binding owns purpose, phase and registry access; a duplicated use list in
ciphertext is not another authority. The same opener accepts older ciphertext and
discards its historical `uses` field while preserving subject/kind and installed-key
authentication. Non-secret definitions retain their existing comparison.

New development captures also carry a `requiredBindings` routing summary beside
each resource id and revision: variable purpose/phase, registry target relation
and pull/push access, or an operational purpose family. This metadata is visible
to the Home in both Account modes in the existing capture JSON. Variable names,
registry origins, Domain/service selectors, role addresses and binding values
are not copied into it. The protected binding content remains the exact private
selector used by the sealer. Retained captures without the summary remain
readable, but their resource union alone cannot establish which installations
require a secret. This metadata does not establish complete Move readiness or
supply the missing operational destination producer described below.

The shared `projectEnvironmentSecretBindingRequiredUsesV1` projects only resource
id/revision and Machine/installation subjects. The server's
`readDeploymentEnvironmentRequiredSecretUsesInTx` supplies live selected runtime
and build installations and live registry relations in batches; retained grants
for already accepted builders never define future placement. Consumers must
require its `complete` result before using these facts for readiness. Legacy
captures, unavailable current installations and operational purpose summaries
produce `incomplete`, even when some other subjects are known. Operational
families cannot recover the protected destination selector, so no operational
readiness is inferred until the real exact destination owner supplies that fact.
For Domain binding preparation, the caller supplies only the exact Domain ids
selected by its current and candidate protected bindings. The Domain owner
projects those desired native captures to installation tuples and keys; the
existing Machine admission owns current installation access. Missing captures
remain explicitly incomplete. This private projection supplies Domain grant
destinations, without turning operational-family summaries into selectors or
readiness evidence for other operations.
Plain-Account binding CAS derives summaries from opened content and rejects
supplied routing mismatches. E2EE CAS preserves schema-admitted routing metadata;
the full binding content remains protected.

The public Action also accepts an authored purpose-specific `set`/`remove` patch.
Selecting one's own Saved Secret and saving that link is the approval; there is
no separate post-link prompt or per-use Saved Secret server authorization. The
bindings CAS records the installation seals after exact resource/revision
admission. The resource owner's own link supplies workload consent without a
separate Team catalog share. A secret owned by another person still needs
that owner's consent to the workload principal; the configurer's personal access
alone cannot grant it to a Team. Unresolved selection still asks the person to
choose, and explicit Reveal retains its separate default Ask.
The in-memory binding projection's `secretDisclosure` identifies delivery to
Environment Machine controllers, including `{ kind: 'teamEnvironmentMachines',
teamId }` when the current Environment owner is a Team. It applies to newly
selected secret references as well as saved bindings, without reading their
values. This is disclosure information for the editor, not another approval or
a grant to the Team's Saved Secret catalog. Nonsecret rows have `null`; missing
owner context retains the general Machine disclosure fact rather than implying
that a secret remains private to its selecting person.
Its `person_selects` secret source is pending Action input, not a Saved Secret
reference or a persisted Environment binding. Approval narrowing can replace
only those pending sources with exact shared-resource references and positive
revisions; the signed Home, Environment, CAS revision, row identities, row order,
removals and all settled inputs remain unchanged. Prepared callers retain the
strict Artifact-reference and complete-capture shape. Installation envelopes
remain private storage input.

Grant envelopes do not authenticate the sender: the Home can substitute a value.
Only the holder of the recipient's installation key can open a grant, so the
sealer checks that key first. In current development source,
`proveSecretRecipient.ts` decides that for Environment bindings, the copy-restore
backup password and the Cloudflare tunnel token of an E2EE Account:

- **The person's own computer.** The sealer verifies the exact X-Wing key with
  that Machine's `installationKeySelfBindingV1` under the person's content root.
  A missing or different binding refuses with `installation_key_unbound`, names
  the computer and seals nothing. Updating or restarting Happier there publishes
  the binding. A daemon that receives its content root while running saves
  it and hands over to a fresh daemon at once, or at a later heartbeat while a
  Session is starting; that one publishes the binding and confirms the root to
  the Home. A message sent meanwhile waits at the Home for the fresh daemon.
  A Session host that started without the root takes no new Sessions from then on.
  It hands its Sessions over to a new host once their answers have finished, as
  after an update. A Session with a process of its own is reopened when it is idle.
  Sessions started in a terminal and those that can't be resumed keep running.
- **Another person's computer.** This binding exists only for own computers. The
  Home vouches for the key and for whose computer it is (accepted 2026-11-23). The
  `deployments.bindings.set` and `deployments.environments.update` results
  therefore list every computer that received a new seal and its owner in
  `secretRecipients`. The tunnel setup result does not.
- **Known limits for another person's computer.** The approval is made before the
  Home names the computers and does not list them. When a person links such a
  computer or saves variables for it, the Environment's content keeps the
  Machine, installation and exact X-Wing key that received the seal
  (`confirmedSecretRecipients`). The Home and other Team members can write that
  content, so each person's list is a separate blob sealed with their own Account
  secret (`deployment_secret_recipients`, kind byte 56) and names its Home and
  Environment. A list that is missing, can't be opened or names another
  Environment counts as empty. Which template a preview names is content the
  Home or a member can write, so a list the same person made for another
  Environment is accepted when this content claims that Environment as its
  template; it still only reaches a computer and key that person confirmed.
  A Workflow step has nobody present: it may seal
  to exactly a listed recipient again, and so may the pull request previews made
  from that Environment, except previews of forks. For any other computer, or
  when the Home names another key for the same one, it refuses with
  `secret_recipient_review_required`: "This would send secrets to a computer of
  Grace. Nothing was sent. Save the variables yourself to allow it." That save
  replaces the remembered key. Saves by an Agent or through an approval are not
  remembered. A computer that was linked before it received any secret, and the
  tunnel token, still wait for a person. An Agent call nobody approved gets the same refusal when the person
  can't see the computer at all.

Secret-launch proofs carry no freshness nonce or
timestamp. Deployment requests remain bounded by the current queued/running
receipt and operation; review and binding preparation admit current authority
once per request, and binding preparation pins the Environment revision. CLI
and app preparation reuse that admission while sealing; later local checks
observe cancellation/release rather than repeat the preparation POST.

The private `secret-launch-admission` deployment transport authenticates the
installed receiver with its existing Ed25519 identity and an exact request-body
signature. A new review or binding preparation uses its existing current
Environment authority. Own Server Deploy preparation carries the signed Action
requester's authority to Home for the admitted candidate and installed receiver.
An admitted deployment read uses installed custody and the active accepted
operation, without re-admitting the original requester. Selected
runtime/build membership, installation and local cancellation remain enforced.
Query uses this transport with its signed read admission, exact Environment
revision, serving deployment, target and installed receiver. Its `dataRole`
acquisition names the service, while the signed read admission carries only
placement and revision references. The server returns only that receiver's
Environment seals. The host owns protected template/native-service selection and opens
only the exact `readOnlyPassword` binding. A missing role seal requires an
explicit reviewed `deployments.bindings.set`; it does not acquire an admin
credential. Binding preparation supplies native service destinations to the
existing sealer and provisions the role before publishing the prepared binding.
Finite Query preparation consumes that signed admission for exact Environment,
receipt, Artifact and role-seal reads; it does not re-evaluate Source or Team
permissions between phases. The installed signature, content-envelope custody
and local cancellation still apply, and a new Query requires fresh admission.
Domain application uses the same signed transport with its exact desired capture,
Domain revision and admitted operation. It returns only the requested resource
revision from the link-admitted installation grants. The host
opens the exact protected Domain binding and enforces its role through the
existing materializer. Acquisition happens once per role; admitted native work
then uses local cancellation. Domain verification and removal acquire no Saved
Secret binding values; connector comparison and retirement use the scoped
connector path described below.
An accepted Domain child also carries a private `domainAdmission` projection:
the controller's verified Machine/installation/public key, the captured target's
Machine/installation/public key and the admitted operation. The canonical Domain
projector consumes the controller key already verified by child authentication;
it does not look up another key or derive authority from the Source owner.
A facts-only controller request omits `use` and returns this projection with no
secret grants. It requires the authenticated accepted child, not merely an
installed body signature. Target `use` requests remain the separate secret path.
Secret delivery returns only that installation's link-admitted grants, not a resource catalog
or a fresh Saved Secret principal evaluation. The host uses the
authenticated opened grant value rather than constructing another resource
resolver. Ordinary Environment, binding and receipt reads do
not return this ciphertext, resource bodies or Account key envelopes.

Explicit binding preparation uses a manager-only branch of that same private
transport, pinned to the current Environment revision. It returns current target
installation public keys and existing Environment ciphertext so the host can
retain unchanged seals. The canonical Account Artifact reader opens the candidate
and incumbent bindings; the invocation's Saved Secret owner supplies material
only when preparing a changed seal. Complete candidate revision captures are
checked before the single binding transaction. Launch admission does not acquire
an author identity or depend on this preparation context.

Operational binding preparation requires destinations from the current owning
backup, Domain or data/native-service configuration. That producer integration
is incomplete in development source: host preparation refuses those rows, and
the plain-content CAS now also refuses them instead of accepting a resource-id
substitute for ownership. Encrypted content remains opaque to the server; this
narrow refusal does not establish complete operational-purpose admission.

The existing host-private launch materializer also accepts one selected S3
destination's exact role group. Every role still requires its own authenticated
current installation grant; the same opaque Exec attachment selects only
`configKey: 'destination'`, not caller-supplied roles or values. Repository password
bytes go into an operation-private protected file (0600 on POSIX, verified private
DACL on Windows); AWS credentials go only to that operation's process environment.
Existing Exec settlement disposes the owned file and redacts delivered values.
This custody support does not close the owning backup configuration/native
execution integration above, and does not authorize application-env delivery.

The target reader requires a bearer token and installed identity, without Account
decryption material. Its host-private phase materializer opens selected grants
with the installed seed, rechecks admission before spawn, and passes values only
through the opaque execution attachment. Secret-only redaction custody belongs
to the detached generation; ordinary values such as `PORT` remain visible.
In ordinary Compose runtime, a Happier binding wins only for a name that service already uses in `environment` or `env_file`, including interpolation within that file.
After native activation, the canonical Exec handoff retires the application
environment and its materializer references. Detached observation retains the
original authorized Docker connection environment, secret-only sanitizer and
immutable resource revision references, not the application overlay. Controls
address the witnessed container identities without re-interpolating Compose
with retired application values. The original runtime port registers raw and
JSON-escaped secret representations through `credentialRedactionValues.ts` in
that same lease before native log byte clipping; no second redactor is created.
This in-memory handoff does not establish
daemon-restart sanitizer recovery. Current exact-reference grant authority alone
cannot prove the bytes originally delivered: an anonymous first-read envelope
can contain a different value for the same subject and admitted use. Under the
2026-10-30 C12 ruling, development runtime-log reads use any surviving original
in-memory sanitizer. After that material is lost, only the Machine owner or an
admitted Manage requester can read native logs with `secretMasking: 'incomplete'`
and the plain note “secret masking may be incomplete until the next deploy”.
Machine Use grantees and Agent/MCP reads refuse with
`secret_redaction_unavailable` before native log I/O. Incomplete pages require
a verified direct present-user host invocation and the canonical requester
identity's `owner_person` result; approval replay and unknown authority refuse. Signed Home ingress qualifies only through
its existing self-bound host verification proof and the requester identity
owner's shared source classification; Session/Agent and inherited automation
cannot become a person by carrying an outer UI context. Approved UI log reads
send the existing `account_automation` ceiling; other automated UI log reads
preserve it. Genuine terminal transport already arrives as Account automation.
Approval replay retains this refusal, so neither
its waiting caller nor its approval Artifact receives an unmasked page.
While activation still owns the original launch, cold log selection can borrow
that same sanitizer before managed-service registration. Known values are
masked even during Compose readiness settlement; completeness still requires
the original activation's exact service/container proof. Borrowing neither
copies secret values nor retains or extends the launch's masking lifetime.
The next normal deploy restores masking. Cold log discovery supplies only a
read-only target, not a mounted service, source capability or control authority.
Service shells, finite commands and command streams require the original active
generation lease. When that custody is missing or closed, their shared output
owner refuses before PTY/process creation with the non-retryable
`secret_redaction_redeploy_required` reason. Redeploying the Environment through
normal binding acquisition refreshes masking; reopening current grants alone
does not prove the secret bytes delivered to the retained generation. Cold
first-use service recovery only fills absent or ended observations: it joins a
live observation instead of superseding it, so a later recovery read (including
one whose Home view still names the previous receipt) cannot replace the
redeploy's leased observation with a lease-less one. Terminal
RPC preserves this domain reason in its existing error envelope. This remedy is
development behavior, not automatic sanitizer recovery after daemon restart.
Launch, prepare/build source checks and cold reads share the own-server native
identity resolver: the Home's
stable server id qualifies the Environment instance and Compose project, and
releases live under that Home's saved profile directory. A matching Environment
id on another Home cannot select the original Home's containers. This derives
placement from existing identities; it adds no label, receipt or retained map.
No retained binding producer, new persistence or Home secret-admission request
is added; no settled-generation grant-read arm is enabled.
Withdrawal refuses later launches and does not stop an already running service.
Changing a Saved Secret's value or name, or adding a share, keeps its existing
Environment installation seals. A binding save while a deployment is serving
keeps earlier seals for the same secret so the incumbent can stay up or be
restored after a failed rollout. With no deployment serving, a binding save
replaces obsolete seals. Each seal applies to one exact revision, Environment,
and installation. A newer binding needs its own seal. Revision changes still
clear stale Session ciphertext, and resource deletion uses the foreign-key
cascade.
Development-source Saved Secret payload, label and mode updates first consume
existing Environment use facts. A current-revision backup repository-password
pin refuses the update with `backup_rekey_required` before advancing the
revision. Older captures with incomplete routing require refreshed binding-use
metadata before replacement. The refusal
names only Environments the caller can read; other uses remain a boolean.
Internal Account-mode migrations preserve the value and re-seal it when
switching between Plain and E2EE, so they bypass this replacement refusal
after the existing transition and key checks. Explicit backup re-keying creates
a separate Saved Secret from the entered replacement, adds and verifies its
repository key while the old password is available, then changes the Environment
password binding by CAS. The original Saved Secret can be replaced once all
affected backups are re-keyed.
Environment admission derives the current Account or Team principal from its
Source. A Team workload needs that Team's explicit Machine grant. For a Saved
Secret, its actual owner can consent by linking it; a non-owner configurer needs
the secret owner's grant to that Team, not just personal secret access. Private
deployment Artifacts must carry an admin grant to the same Team. The binding CAS
uses the canonical resource reader's ownership result and checks Team consent
for somebody else's secret. Launch consumes its exact installation seals;
it does not re-list resource ownership, audience or key envelopes. Removing a
share withdraws that Saved Secret's Environment seals in the resource
transaction. Removing an Environment or withdrawing an installation also removes
its seals, so the next acquisition gets no withdrawn material. New binding
preparation still requires the current manager's admitted resource access.
Source visibility and audience administration alone do not confer workload
management.
For an already admitted deployment operation, installed secret delivery uses the
current Source principal's Machine grant without requiring the daemon custodian's
Source membership. Candidate review and binding preparation still require the
requester's current authority. Receipt settlement and private Artifact mutation
remain requester-admitted; the complete departed-custodian lifecycle and Move to
Team composition are not yet verified.
These are development owners and tested custody boundaries; the complete S0
Action/daemon journey and loaded guest validation remain separate evidence.

Machine connector tokens use the same installation-envelope table, subject-key
encoding and installed-identity opener. The private Machine connector transport
has no Environment operand. An admitted configure invocation seals to the exact
Machine, installation, built-in or plugin provider reference and connector; storage checks the
actor's effective Manage access on both the executing host and subject Machine,
even when another Account owns them, and the signed executing-host identity.
Reads additionally require the exact receiving installation. Replaying an unchanged ciphertext
does not write the row; replacement and removal address that exact subject.
For an accepted Domain child, the same route instead consumes the authenticated
request's `domainAdmission` and captured job operation: an add permits C's SET
and A's comparison READ; removal permits C's REMOVE and A's comparison READ.
C signs the exact controller effect against captured target A's installation;
only A can read and open that installation's sealed grant. The existing active-job
lookup is the authority; the grant owner does not repeat Account equality or
target Manage. The HTTP filter requires the accepted Domain job and exact route;
the grant owner alone binds the operation, signer and subject to the admitted
facts and verifies the installed body proof. Completion or withdrawal refuses the
next request; a non-job caller cannot borrow this scope. Direct callers retain
the existing Account and Manage checks. The existing host writer seals to A and
returns only `grantRef`; plugins still supply token bytes and the connector
subject, never signer keys. Admitted host work retains local cancellation and
release, not repeated requester or provider permission evaluation.
An elevated setup read carries its original `machines.setup.apply` authorization:
its HTTP purpose admits only a connector-grant read on the same Home, Machine
and installation. The installed route still verifies the signed body and current
Machine authority; that setup read permission cannot replace or remove a grant.
The same private route admits set, read and removal under the original signed
machines.reachability.configure root on that exact Home, Machine and installation.
The installed P21 owner retains provider/configuration currentness; the Home does
not introduce another provider registry or selection admission. Plugin grant keys
retain their bytes. Built-ins have distinct tagged keys and explicit null plugin
ids in the existing installation-grant storage columns.

At P42's finite acquisition boundary, the transport consumes its supplied parent
invocation and P21 connector admission once, then makes one signed grant request. The same
captured installation identity signs that request and opens the returned subject;
it is not reloaded during materialization. Later checks on those admitted bytes
observe only local cancellation or release, not another grant read or authority
evaluation. Rotation or withdrawal is enforced at the next acquisition; already
admitted finite work may finish unless cancelled. The elevated parent's separate
operation/requester admission and private control dialogue remain parent-owned.
The protected-file materializer
opens locally, keeps the installed seed within the custody owner and returns
owned bytes with that local lifetime and disposal to the P20 file boundary. P10's fixed
elevated entry uses an explicit private stdin dialogue for these files. It
receives token-only transport credentials and the existing installation identity
file location; the installed seed remains local. The parent retains the admitted
P21 and requester projections, answering private currentness and exact signed-read
header requests without forwarding them into task events. P42 opens the grant
inside the child. The existing file writer installs it atomically with mode 0600,
checks the admitted bytes' local lifetime before writing and activation, and
disposes owned buffers.
Byte comparisons stay private; neither review nor native facts carry a content
digest. Ordinary requests retain their EOF-before-effects rule.

Ordinary Environment reads continue to reject connector grants. This is
development source behavior. P21 configure and connector reboot/isolation
validation remain separate co-landing consumers; this contract does not establish
their end-to-end readiness or expose a token through an Action result.

## Managed-resource birth relationship (0.3 development)

Managed guests retain their own Machine grants. Controller Use confers no guest
listing, viewing or execution access. Controller Manage also grants Manage on
its enrolled guests, including nested controllers; below Manage, the guest's
own grants decide. The Machine access owner applies this same decision to
managed-resource reads, ordinary Machine access, recipient key work and grant
withdrawals. Inherited authority does not create encryption envelopes: E2EE
guest contents remain unavailable until a current key holder publishes the
recipient's actual guest envelope. Exact native control can use its signed
managed-resource scope without granting ordinary controller access.

A guest signs in to its enrollment Account. When another Account is the custodian and the
enrollment Account is encrypted, that sign-in is Restricted, whatever
`cloudMachineDefaultAccess` says: `readManagedEnrollmentAccessInTx` decides it for the
unattended answer and for the Inbox one. The member's own device answers the pairing with
the `restricted` response: an installation binding signed by the Account and no Account key.
It needs the active recovery key and an Account with post-quantum keys. Without them
nothing is sent (`controller_pairing_required`) and the question stays open. An app from
before this change offers a Full answer, which the Home refuses with
`present_user_required`. Plain Accounts, own computers and Machines already registered
keep the access they have.

Such a Machine gets Full access only from its member, on the Machine's own page.
`machines.managed.bootstrap.retry` with `signInAgain: true` pairs the same Machine once
more, and the member's press answers that one pairing with `fullAccess: true`. The Home
accepts the field only from the member as a present user, never from an Agent, a token or a
Run. The Restricted sign-in stays in use until the new one has registered, so a failed
attempt changes nothing. The key is sent through the Home, so the person has to trust
whoever runs it. Pairing the computer over SSH
remains possible. Machines the Home itself provides have no Full road yet.

Session creation can carry `managedCreation` with the Home, managed-resource and
controller ids. The Session birth transaction validates the admitted, enrolled
resource and the creator's controller access, then records `Session.managedCreationId`.
This relationship is server-visible non-content metadata in both Account modes.
It contains no title, path, prompt, user text, credentials or creation recipe.
The encrypted immutable recipe retains its copy for client-side retry comparison;
that copy is not the server's query index.

The recorded birth remains independent of controller Moves.

For archived managed-checkout cleanup, the Session owner may publish an opaque
`workspaceId` for the currently accepted exact checkout. The Home can select
matching and unpublished Session rows before pagination, but cannot read the
checkout path, repository, Project contents, or private creation recipe. The
owner clears this hint in the same metadata tuple update when the accepted
checkout changes. Legacy and unproven rows retain a null hint and require the
client's broad, fail-closed occupancy check before any cleanup.

Durable task creation carries the same closed `managedCreation` ids through
Workflow Run admission. The Run owner validates the relationship and writes
`AutomationRun.managedCreationId` with the accepted Run.

The `machines.managed.birth.get` Action (`POST /v1/machines/managed/actions/birth.get`)
reads both indexes in one authenticated, Account-scoped request for the exact Home and
managed-resource ids. A unique Account-owned Workflow Run wins; otherwise it returns a
unique Session id, across active and archived Sessions; otherwise null. It returns ids
only and never opens accepted snapshots, checkpoints, results or Session bodies.
Machine detail can therefore
show the task's creation scope while Keep has no FIN trigger, and after a
Stop/Delete rule is cleared. FIN remains the only rule and effect owner.

The additive migrations leave historical rows, including 0.2-created Sessions,
without these relations. The server cannot backfill encrypted recipes. When no
unique indexed relation exists, the source remains unresolved unless an existing
FIN rule names it. The Machine-detail reader never scans Session or Run
inventories or opens private content to infer a relationship. Missing lookup
operations are treated as unavailable; malformed responses, authorization
failures and other lookup failures remain refusals. No read-triggered backfill
is performed. This is development behavior, not a claim about a published release.

## Automation managed-target relationship (0.3 development)

The Automation definition's outer Workflow V2 recipe may carry `managedTarget`
as `{ homeId, managedId }` or `null`. The single Account recipe-seal owner derives
these structural ids from the inline managed Stop/Delete Action. It seals the
private Workflow and writes the relationship in the same definition CAS.
The Home stores indexed relationship columns and projects this field on bounded
definition lists; this applies equally to plain and E2EE Accounts. Names, paths,
prompts, effect configuration and other private Workflow content remain inside
the existing content envelope. The relationship selects a candidate; the opened
recipe remains the authority for the Action and its effect.

An omitted field means unknown, while explicit `null` means known unrelated.
An authorised client's one-shot Account startup pass selects only unknown rows
and reseals readable current recipes through the same definition CAS. UI startup
first consumes its existing feature-admitted Automation page: disabled, missing
or unavailable Automation support makes no migration request, and a complete
all-known page proves no work remains. An incomplete or unknown page permits
the existing exact unknown selector, not an inventory traversal. The daemon's
existing feature-admitted worker startup remains a separate host adapter to the
same codec and CAS owner. Committed
rows are excluded on the next pass, including after a lost acknowledgement or
crash. Conflicts and locked content remain unknown without a hot retry. Renders,
subscriptions and polling do not start this backfill. Older recipe writers that
omit the field preserve the stored relationship ids and mark the index unknown;
a current seal restores its meaning.

Machine rule reads select the exact target and temporarily include unknown rows
for the existing private recognizer. Known unrelated definitions are never
opened. This fallback is removable once no supported writer can omit the field
and retained readable definitions have been indexed; locked or conflicting rows
remain unresolved until an authorised startup can backfill them. This does not
change the independent Session/Run birth relationship or its no-scan contract.

## Machine-local Agent native-resume records

Same-Session Agent transition can return to an Agent used earlier in the same Session by resuming
that Agent's own native session. The record holds the Agent's own conversation id and the transcript
seq it last saw (`{ v, vendorResumeId }` plus `departureSeqInclusive`) — **not a continuity proof**;
the proof mechanism was removed, so there is no pre-check, no `stat()` and no liveness probe. It is
machine-local because a vendor session on one machine cannot be resumed on another, and it is
deliberately kept off the wire. It is machine-local state, not Account data.

`apps/cli/src/session/handoff/metadata/localSessionHandoffMetadataStore.ts` owns the record:

- path `<activeServerDir>/session-handoff/agent-native-resume/<hash>.json`, where `<hash>` is
  SHA-256 over a domain-separated tuple (`happier.local-agent-native-resume.v1`, Session id, Agent
  id). Filenames therefore disclose neither the Session nor the Agent, and the plaintext keys inside
  the record are re-verified against the request before it is used;
- written and read through `writeProtectedLocalStateFileAtomic` /
  `readProtectedLocalStateFile` (`apps/cli/src/utils/fs/protectedLocalState.ts`): directories `0700`,
  files `0600`, forbidden bits `0077`, and an atomic tmp+rename replace whose verification is of the
  path's permissions, not a content read-back. `writeAgentNativeResumeRecord` returns `void`: every
  read `safeParse`s, so a partial file already reads as absent and a read-back could only restate
  that;
- a corrupt or unreadable record resolves to `null` and the target Agent starts fresh. It is never
  silently rewritten;
- the record is **not** discarded when the target Agent starts. A discard was not observable and was
  not garbage collection either, since nothing sweeps the directory; a later departure overwrites the
  record instead. Orphaned records after Session deletion are a disclosed residual — no Session-delete
  signal reaches this store.

This is file protection on one machine, in the same sense as [device-local sealing](encryption-keys.md#device-local-secret-sealing): it is not
Account material, it is not portable to another device, it is never uploaded, and it confers no
account-scoped confidentiality. It is distinct from device-local *sealing* — the record's contents
are not encrypted with the device-local key; its protection is filesystem permissions plus a
non-identifying filename. Do not promote it to an Account-scoped identity or reuse it as a recovery
mechanism.

`../0.2` has the same device-local record in
`apps/cli/src/session/handoff/metadata/localAgentNativeResumeRecordStore.ts`. Its dedicated module
and dev's combined metadata store are a file-layout difference only: both use the same protected
path/strict stored shape and byte-compatible record. The record never crosses the wire, so a return
on a different machine still starts fresh with full bounded context.

## Machine installation binding (unreleased 0.3)

`machines/identity/machineInstallationBindingV1.ts` owns one Account-signed fact per
Machine installation: `{v:1, homeId, accountId, machineId, installationId,
installationEd25519Pk, installationXWingPk}`, signed with the Account ML-DSA-65 key
over `J({domain:"happier:machine-installation-binding:v1",binding})`. It extends the
Runner's creator-signed binding to persistent Machines, so a Home that substitutes its
own receiving key cannot pass a sealer's check.

For a newly acquired hosted guest, native bootstrap can read the same persistent public
installation facts with `happier machine installation-public-key --format=installation`.
The response contains the installation ID and the Ed25519 and X-Wing public keys.
Restricted bootstrap rejects a guest that returns only its Ed25519 key. The Home gets
these facts from the exact resource admitted by the provider. Account authorization
still requires a verified Account-signed installation binding.

A guest reached over SSH (a rented Hetzner or DigitalOcean server) gets its sign-in key
and its host key from `deriveHostedServerSshKeys`: the Home derives each from its own
secret, a separate purpose and the managed Machine ID, and stores neither. The sign-in
key stays valid on the server for the server's life, as the key a device makes does.
Before its first Agent starts, such a server turns on Agent isolation from its own
sign-in, naming its creation: the Home admits that only to the server itself and only
while it has no controller. If the server can't be prepared for isolation, its Machine
page says so and the Agent runs unprotected, as on a server a device makes.

- **Transcript.** The terminal sends its installation facts with `POST /v1/auth/request`
  as `installationBindingCandidate`, tagged with HMAC-SHA256 under the out-of-band pairing
  secret and bound to the terminal's ephemeral key. The Home stores the candidate and
  returns it on the status read, but it never sees the pairing secret, so it cannot alter it.
  The terminal chooses its Machine id per Account only after sign-in. The candidate
  therefore offers the id kept for the Account it last used on this Home, keyed by an
  Account digest, and the id it will use for any other Account.
- **Signing.** The approving app (`approveTerminalPairing`) verifies the tag and signs
  with no prompt, but only when it holds the active recovery key. Any other approver (a
  CLI, or a browser without the recovery key) pairs the Machine as Full. For a managed
  Machine that has to start Restricted it is refused instead; see
  [Managed-resource birth relationship](#managed-resource-birth-relationship-03-development).
  `POST /v1/auth/response` accepts `installationBinding` only when it verifies under
  `Account.pqSigningPublicKey` for exactly the stored candidate and the approving Account
  (`installation_binding_invalid` otherwise). Before the Account has post-quantum keys
  nothing can be restricted: the Home stores no binding and the pairing completes Full.
  The approval receipt carries `installationBinding: "stored"` only when the Home stored
  one. The claim returns the binding to the terminal, which keeps it in its Machine
  registration file (`installationBindingByMachineId`) until it registers.
- **Storage.** `POST /v1/machines` admits `installationBinding` only for the installation
  keys the same registration proved (`machine_installation_binding_invalid` otherwise). It
  is stored as `Machine.installationBinding`, beside `installationXWingPublicKey`. An
  authenticated personal terminal that proves the incumbent installation can register
  Full after Account-key rotation. The Home clears the matching retired binding and
  returns `installationBindingStatus: "installation_binding_stale"` so the terminal
  discards its cached copy. A pairing claim without a binding drops the terminal's
  previous copy for that Machine, Home, and Account. A later
  registration that replaces the installation without a new signature clears it, so a
  binding for the old keys is never served again. Re-pairing writes the new one.
- **Readers.** The prepared-birth Machine projection and the `session.spawn_new`
  installation carry the stored binding. A sealer to an installation key verifies it with
  `verifyMachineInstallationBindingV1` against the Account ML-DSA-65 key from its own
  verified Account binding, never against a key taken from the Machine row. The sealers
  for Restricted delivery adopt this check as they land; no current sealer requires it yet.
- **Unsigned Machines.** Machines paired before this change, or paired by an approver
  without the recovery key, have no binding. They stay Full and are signed at their next
  pairing. There is no prompt and no migration job.

Restricted Machines require this binding. Signing becomes reachable only once the
Account has enrolled its post-quantum keys.

An ordinary own-Account E2EE Machine also publishes an Account-root SELF binding on
registration. The current binding authenticates a length-delimited digest of the
version, Home, Account, Machine, installation, Ed25519 public key and canonical
X-Wing public key. An identity-only reader accepts the earlier Ed25519-only digest
or the current digest with its matching published X-Wing key. To seal to the
recipient, a reader needs the current binding for the exact published key or a
verified Account-signed pairing binding.

Home includes the stored recipient in the exact own-Machine detail and the own
Action bootstrap projection. If the recipient or proof is unavailable, update and
restart the Machine's daemon. Its normal registration refreshes the binding.

## Installation-sealed data keys (unreleased 0.3)

A Restricted Machine holds no Account content material. It receives the data keys it
needs sealed to its own installation X-Wing key, and opens nothing else.

- **Format.** `machines/identity/machineInstallationDataKeyV1.ts` owns the envelope. It is
  the existing OTHER suite (tag 2) with purpose `session` or `machine`. Its context is
  `J({domain:"happier:machine-installation-data-key:v1", purpose, homeId, accountId,
  machineId, installationId, sessionId?})`, the exact tuple the Account signed in the
  installation binding, plus the Session for Session keys. The sealer re-verifies the
  binding against the Account ML-DSA-65 key from its own trusted scope and seals only to
  the signed `installationXWingPk`. The opener uses the daemon's own Home, Account,
  Machine and installation, so an envelope sealed for any other tuple returns null.
- **Session keys.** `AccessKey.machineEnvelope` holds one envelope per Account, Machine
  and Session. It is written at creation or by `PUT
  /v1/access-keys/:sessionId/:machineId/machine-envelope`, and is read on `GET
  /v1/access-keys/:sessionId/:machineId`.
- **Machine data key.** `Machine.installationDataEncryptionKey` holds the Machine data
  key beside the Account seal in `dataEncryptionKey`. The custodian Account reads it
  with `GET /v1/machines/:id/installation-data-key` and writes it with `PUT` on that route.
  A registered Restricted bearer can read its own Machine's detail (`GET /v1/machines/:id`),
  installation-sealed key and maintenance choices (`POST /v1/machines/maintenance/get`). Home matches the route Machine ID to the verified
  registration. Other Machine IDs and Account-wide lists are outside this authority.
- **Admission.** Both writers accept only an OTHER envelope for a Machine that
  `readMachineInstallationRecipientInTx` (the Machine arm of the recipient owner) admits:
  current, not revoked or replaced, with a stored binding that names exactly its stored
  installation keys. Each envelope is set once per installation, so a credential cannot
  replace a working envelope with one that does not open. While the post-quantum writer
  switch is off, the arm refuses every write.
- **Staleness.** When the installation identity owner writes a new installation
  recipient, the same transaction clears that Machine's envelopes. A trusted device then
  delivers them again.

Session secret grants (`machineSessionSecretGrantV1`) also bind the Home and the issuing
Account into their X-Wing context, and so do their Account refresh envelopes. One
installation key is shared by every Home and Account on a CLI install, so a grant
issued under one of them cannot open under another. In an encrypted Session the grant's
subject and content are first sealed with that Session's data key, in the Session's own
V0 AES-GCM framing, and then to the installation. The Machine opens them with the key it
uses for that Session's messages. A grant that does not open with it refuses the start.
A plain Session's grant is sealed to the installation only.

For a scoped Session from a plain Account, the Home can read the start values beside the
input it signs for the receiving Machine. For an encrypted Account, those values travel
inside the installation-sealed start. On the receiving Machine, the daemon keeps the
start values it needs in the Session registry, including the stopped-Session record.
Anyone who controls that Machine can read the values it receives and retains.

| What the start names | What the Machine receives |
| --- | --- |
| Custom ACP Agent or Preset | The chosen launch definition or values. Saved-secret references are handled by the Session's secret selections. Selected literal credentials travel in the Session's environment grant. |
| Provider connection or connected-account model | The chosen connection without its credentials, or the chosen model descriptor and credential kind. Credentials use their own grants. |
| Starting Role | The selected Role and its usable instructions, or the existing reason its instructions could not travel. |
| Skills | Names and version digests for the selected or rule-added Skills. Selected library files travel in the Session's Skills grant. |
| Prompts | The rendered prompts used for the start and an incomplete indicator when a source could not be read. |
| Tool servers | For a plain scoped start, only the names and IDs of the selected servers, so the Session can report them as unavailable. |
| Project | An indicator for a matching Project. The rows, variables and approved setup steps travel in the Session's Project grant. |
| Commit identity | The requester's configured Git name and email. |

These are launch inputs. Prompt text, instructions, command arguments and other
ordinary launch input are readable by the receiving Machine. Keep credentials in
Saved Secrets so their values go through the grant for the resource that uses them.

The Session owner issues selected Saved Secret revisions and connected credentials
through the Session grant endpoint using a signed-in app credential. Home checks
the current Session placement and the Account-signed recipient binding of its
Restricted installation. A Team member with effective Restricted access on a Full
Machine can publish through the same endpoint for an exact, signed Restricted
Session birth. The proof binds the Session and current installation. The
installation's custodian receives only the resources selected by the Session
owner. A Machine read must prove possession of the exact admitted installation
key. A cross-Account read also requires the Session-scoped invocation authority.

A connected-account grant on another person's Machine needs the person's signed start,
with Full and Restricted access alike. The start names the picked accounts, or without a pick
the person's default for that Agent (a Team's default needs a pick), and the
person's own device seals exactly those. Their device can later seal the same accounts
again for that Session; another account needs a new start. A plain Account's start works
the same way, with grants sealed to the installation only.

A Team credential goes the same way when the Team allows direct handover. The person's own
request records the pick at Home, which asks the Team's rule there and again at each read:
a member who lost the credential gets it no more. A brokered pick hands nothing over.

Direct and brokered Team models in ordinary Sessions work with Restricted access, where
the person's sign-in never arrives. The Machine uses the signed start to read the pick
Home recorded in the Session's detail (`acceptedTeamCredentialBinding`) and the Team's
current offer for that pick (`teams.credentials.entitled.list` with `sessionId`).
For a brokered pick it also signs the open and refresh requests for that Session.
Home binds each signed request to the exact method, path and body and admits it for
the Session, Machine and installation of that start. The broker tunnel uses the
member's Account. A connection proof cannot open a broker tunnel. API-key starts,
Workflow steps, and background Runs with their own Team model cannot use this broker
route with Restricted access. See `admitRestrictedMachineActionRoute` in
`apps/server/sources/app/api/utils/apiTokenRouteAdmission.ts`.

The person's device opens the picked account and seals only what
`projectConnectedAccountLendableMaterialV1` returns, the same owner that limits Team
delivery. An `accessOnlyExport` mode gives its access token, expiry and declared
public metadata, never its refresh credential. A `directExport` mode gives its key as
saved. Any other mode, and an expired sign-in, is refused before the Session is
created. The daemon reads the account only from the Session's grant
(`apps/cli/src/daemon/connectedServices/sessionGrants/sessionGrantConnectedAccounts.ts`).
It reads no Account for it, never falls back to the Machine owner's account, and never
refreshes it.

The daemon launches that Session with its granted values only. The installed
Account carries the requests and supplies nothing else: no Settings, Agent
sign-in, connected account, Provider, launch profile or Custom ACP definition
(`apps/cli/src/daemon/spawn/scopedSessionLaunch.ts`). A start without a credential
for its Agent is refused with `agent_signed_out` before the Session is created.
A Custom ACP Agent declares no credential, so it starts with what it was given and
reports its own missing sign-in. Reopening follows the same rule. The values are not
kept after the start, so a reopening that lacks them is refused.

Every launch without the Machine owner's native sign-in, Restricted or admitted,
gets an environment built up from its own values and host facts such as the path,
language and temporary folder
(`apps/cli/src/daemon/spawn/withheldHostEnvironment.ts`). Any other variable the
owner exported is withheld, whether or not an Agent declares it. The Agent's private
home is named by the Session, kept for reopening and removed with the Session. The
Agent still runs as the Machine's operating-system user, so a program that
deliberately looks for the owner's real home can find it. Agent isolation on the
Machine is what prevents that.

The Restricted Workflow alpha uses a separate arming grant on the existing Automation
definition. An author seals the selected credentials to the Account's current signed
X-Wing public key. The context binds the Home, Account, Automation, armed revision and
a fresh arming ID. Home stores the ciphertext privately with the exact resource
revisions. Disarming withdraws it. An advanced definition revision, new Account key or credential epoch
or changed resource revision requires a new arm.

A trigger can also be held by one of the person's own computers. The authoring
device seals the Workflow definition, launch facts and Run recipient projection to
that installation's verified X-Wing key. The installation attests its per-arm
delegate key with its enrolled Ed25519 key. The Account signs the exact delegation,
including a digest of the sealed content. The scoped Account client checks the arm's
Home, Account, Automation revision, resources and expiry, then verifies the
attestation against that arm's admitted installation before signing. The Account
signing callback stays on the authoring client. A computer of another Account never
receives such a start: a Workflow on somebody else's computer runs as a guest Run,
with the sign-in the guest left there. When the person's own computer makes a cloud
computer for the due Run, the Home sends it the Run as frozen
(`ArmedWorkflowRunFrozenInputsV1Schema`). The pinned opener
(`useTeamArmedWorkflowFirstStart`) checks both installation keys and the current
Account recipient before it releases the scoped material.

For a held Workflow started by hand, the requester's device checks its inherited
Skills and prompts at Run birth. Only the incomplete flags go along. The step
Session also sets the corresponding flag for a Skill or prompt selected by the step.

Private trigger evidence can also carry one optional copy for that installation.
The writer uses the same X-Wing recipient-envelope codec as the arm. The Account's
current ML-DSA signing key binds the copy to the signed arm, exact trigger revision
and occurrence, and installation fingerprint. The installed reader checks current
admission and verifies the Account signature before opening the copy. The copy
carries the trigger's approval-profile selection. A verified omitted selection
allows normal Workflow precedence. An explicit null suppresses the fallback for the trigger source.
Missing or unverifiable evidence requires rearming. Account rejoin continues to
use the original Account ciphertext.

For the first cold Run, the user's Full controller verifies the guest's installation
keys over its pinned native provider connection and opens the grant with its existing
Account custody. It re-seals only that selection to the installation and signs the
exact Run, arm and delivered ciphertext. The Home-managed provider worker has no role
in this alpha handoff. For a selected resource shared by another Account, arming
requires automation consent on the applicable Saved Secret share or the pinned
brokered Team Credential share. Home rechecks that consent before the next start.

For the device arming alpha, the captured Account client
reads its current recipient proof and verifies the X-Wing key against local
custody. The Home returns the selected controller's signed installation and
current public Account proof only after Workflow-purpose admission. The Account
client verifies that binding, seals the arm to the exact installation, and asks
the installed daemon to attest the ciphertext digest. The Account client signs
the per-arm delegation only after verifying that attestation. The Home stores
the device arm as ciphertext. The paired computer runs the armed Workflow with
its installation keys. The signed Workflow arm stays current until disarm or
a change to the Automation revision, requester binding, or a scoped
credential revision. The Home checks those bindings when admitting a Run.
The captured Account client arms only an installation of the same Account,
which yields personal device custody, including for a Team-owned Workflow. A
Team Preset that another member's computer manages can't start a trigger: the
Home decides that once with `canManagedControllerAcquirePresetForRequesterV1`,
refuses the save, and ends a due Run with
`placement_preset_managed_by_other_member`. Pressed starts are not affected.

A supported Action step in an own-controller encrypted Run can ask its owner
to approve the exact invocation. The approved step uses a derived child
record, the existing Workflow review wake, and the same Run key as its
parent. The App signs the answer with the Account signing key. The start
carries the public key the computer uses to verify the answer.

The planned **Held by Happier** option sends scoped arm material to the Home,
protected by TLS in transit. The server can read this material and seals it with
its keyring at rest. The Home opens it for the current arm's exact preset, named
resource revisions and first Run. Restricted installation and Run proofs still
bind the exact guest keys for verification by the guest and other clients.
The Account's server-readable Automation setting defaults to off, including
when the Account has a retained arm. Enabling it allows controllerless arming
and start admission. An arm sealed for the private broker counts as **Held by
Happier** too: it needs this setting and the person's Allow, and the device reads
both before it asks for the Broker's key. Happier Cloud uses `hosted_secret_delegation` Terms
acceptance. A self-hosted Home skips that legal confirmation. Both check the
selected resources' `hostedWorkerConsents`. Account opt-out, sign-out
everywhere (which recovery-key rotation and disabling an Account include) and
retirement delete the arm this Home holds and fail its queued starts through the
queued-start owner. For a private Broker arm this deletes only the Home's record,
so the Home no longer asks the Broker to start it. The Broker's copy ends only when
the App turns the Workflow off (see [private Broker](#an-encrypted-workflow-with-every-device-off)). After a
disabled Account is enabled again, these arms must be saved again. The arming
device requires
two records before it opens the preset, and reads both each time: this setting,
through `GET /v3/automations/settings/hosted-escrow`, and the person's own Allow,
`hostedWorkflowCustodyAllowed` in the encrypted Account settings. The Home
can't write the second one, so its word alone never releases content. When
either is off the save refuses with `automation_hosted_escrow_not_enabled`;
when either cannot be read or opened it refuses with
`automation_hosted_escrow_unavailable`. It sends no Workflow or preset content.
An encrypted settings copy doesn't prove it is the newest one: a Home could
answer with an older copy from while the person had it on.

On an encrypted Account the arm's material carries `workflowCopy`
(`ArmedWorkflowCopyV1`): the saved Workflow the trigger names and every Workflow
inside it, each with its revision and who saved it. The computer that starts the
Run can't open the person's Library, so it runs exactly these versions. Paired
controller, Home and Broker pass the copy on through
`useArmedWorkflowRunClaimV1`; it can't be changed apart from the signed arm.
The App renews the copy when it reads the triggers after a Workflow changed. A
renewal without the person takes only versions their Account or their own Agent
saved (`isWorkflowVersionOfOwnerV1`, with `readArtifactSavedByV1` deciding whom a
version may name). A device never replaces a version with one whose number is
older; the number itself is the Home's word, so a Home could show an older body
of the person's own under a newer number. The renewed arm goes only to whoever
held the last one the person saved: the same computer and installation of the
person's own Account, whose keys are checked with the person's own key, the Home
or the same Broker. That holder (`armedWorkflow.holder`) is kept in the trigger's
own encrypted content, so a changed preset doesn't move the start. The keys of
another Account's computer, such as a Team's, come from the Home, so an arm held
there is never renewed without the person. Two limits remain: a dishonest Home can
show an older trigger of the person's own, and somebody holding a replaced recovery
key could, together with the Home, still write trigger content that a renewal takes.
If anything doesn't qualify, the arm keeps its version and the trigger list
reports `armedWorkflowOutdated` until the person saves it.

A schedule held for another person's computer or for a Home-managed cloud computer
includes the requester's scoped Roles for that Workflow. The due reader uses those
same Role sources at materialization. Automatic renewal keeps the approved Roles.
If a named Role selects a Provider connection, the connection and its version go
through the same grant and key-lending checks as a Provider selected directly in a step.
When a Role is edited or deleted, or a schedule names a Role and has no saved digest,
save again to replace that copy. Until then, the schedule still uses its saved Role.
If the Role library can't be read, the earlier copy
stays and the read failure doesn't mark the schedule outdated. Save names steps

The arm holds no connected account. A paired controller reads the accounts at the
due time: `readDueStartSignIns` takes the wanted ones from the opened start, never
from the Home, reads each through `lendConnectedAccount` as a start by hand does,
and seals only the access part into the same delivery to the new computer. A refusal
goes in instead of the access, with the account's label, and stops the step that
needs it. So does an access part that ran out before the step began
(`access_only_expired`).

In v0.3 development, the App also seals a Run key seed into each new encrypted
arm for a computer to be made later. It derives the seed from the Account content
root, Home, Account and Automation. The controller, Home escrow or private Broker
that opens the arm derives a key for the Run ID. The guest receives only that
Run's key. The App checks the received key against the same derivation before
recovering the step Session's owner metadata. A saved arm without a seed must
be renewed before it can start a Run.

On a computer the Home or its Broker makes, no device of the person is there, so the
Home hands the accounts over (`heldRunSignIns.ts`). The signed `resources` name each
one without a revision; that means "as it is when the Run is due". When the enrolled
computer claims its Run, the Home reads each named account through the person's Allow
(`cloud_session`) and its copy, and seals them to that computer's key beside the
start (`sealedRunSignIns`). They are never stored with the Run or the claim receipt.
An account without a current Allow goes as `hosted_worker_use_not_allowed` with its
label, and the step that needs it stops. The Home can therefore read these sign-ins
and sees which Workflows name them; it can't read the Workflow. The Home supplies the
content of these sign-ins, so the person relies on their Home for which sign-in arrives
under the account's name.

The person's defaults and the account of each Pool travel by name in the sealed material
(`signIns`), as they were at the save, and their accounts are in the same `resources`
list. A holder that hands no accounts over starts the Run
with those names only, so a step that needs one stops instead of starting without it.
Before the save the trigger asks for each missing Allow (`useHeldWorkflowSignIns`, one
road with `useHomeCloudConsent`) and refuses a step whose account the Home can't hold.

`account.encryption.hostedWorkflows.set` changes both. The Allow is written
after the Home's setting and cleared before it. If only one write succeeds, the
app says the change is half saved, refuses new arms and offers both answers
again. Only the signed-in
person in the app can run it: agents, MCP, the CLI and plugins have no binding
for it, and the Home refuses a Machine's sign-in. The app asks before each change
and, on Happier Cloud, records the Terms acceptance before it turns the setting
on. Turning it off is a `DELETE`, which withdraws every hosted arm, including
scheduled delivery arms.

Definition details and trigger sets carry an optional `arming` summary, so the
app can say who keeps a saved set's access. It holds only the arm's kind
(`hosted` or `device`) and scope (own or Team). A private broker's arm reads
back as `hosted`. The arming owner derives it from ids; the read returns no
grant or sealed bytes.

#### An encrypted Workflow with every device off

This Workflow gets its computer from the Home's ordered provider list, through the
operator's private Broker. One Allow covers all of the person's Workflows; nothing
is pinned or enrolled per Workflow. The person's signed arm names the Workflow
version and its schedule, and says in clear that the Home provides the computer,
its size, who pays and the longest time (always 24 hours). `setupDigest` covers the sealed
setup, including its random copy key, so the Home can't guess the setup from it.
The arm names no provider and no launch.

**Which Broker.** The App seals only to a key it trusts, and
`apps/ui/sources/sync/ops/settings/provisionBroker.ts` is the one place that decides
this. For Happier Cloud the key ships in the App; as long as it holds none, the save
refuses with `automation_hosted_escrow_not_supported`. A later App may carry a new
key: the next save uses it and the Allow stays. A self-hosted Home publishes its
Broker's key at `GET /v3/automations/private-provision-broker/key`. The Account keeps
the first one it sees in its encrypted settings (`hostedWorkflowCustodyBrokerDigest`),
and Workflows' Run settings shows its fingerprint. When the Home later names another
key, the save refuses with `automation_broker_changed`, the Allow goes off and the
person decides again. This doesn't protect against a self-hosted Home that was
already broken into when the person allowed it, with the Broker on another computer:
that Home could name its own key from the start.

**Due times.** `derivePrivateProvisionBrokerIdsV1` derives the Run, operation and
computer ids from the arm and the due time, on both sides. The Broker checks with its
own clock that the due time is one the signed schedule names, isn't before the signed
start and isn't in the future. Two requests for one due time have the same ids, so
they can't make two computers. An interval stays on its signed times.

**Turning off.** Each arm has its own withdrawal key. The public half is in the signed
arm; the secret half is in the encrypted Workflow, never in what an Agent or a plugin
reads. After a withdrawal signed with that key the Broker never starts the arm again and
answers with a signed receipt. It keeps that receipt, to give it again, and deletes the
sealed copy: at once, or when the last computer of that arm is gone. A new recovery key therefore doesn't stop a withdrawal. Until
the receipt is there, the trigger set carries `turnOffPending` and the App shows
**Not turned off yet** beside it. An edit withdraws the old version first, and so does
a delete: without a receipt neither is saved while the content opens, and the Workflow stays paused and marked.
Taking back the Allow turns off every such Workflow this way. When one can't be saved
as off, the others still go off, the Home's setting stays as it was, and Run settings
says the change was only half saved and offers to turn it off again. The saved recipe
says outside its sealed content that a private Broker may start it. That counts only for a
Workflow whose content can no longer be opened: the Home turns it off without a receipt,
the Home's setting goes off too, and the Workflow stays listed as **Not turned off yet**. When
the content opens, the signed form inside decides, also if the Home left that word out. A Broker that lost its database can't answer
with a receipt, and starts nothing either unless a Home sends it the arm again.

Only the Home asks the Broker for a due time; the Broker has no timer. A Home does that only for a Workflow
that is on, so one that is paused, marked or deleted doesn't start there, with or without a receipt. The receipt is about a Home that
somebody has broken into: until the Broker has confirmed, such a Home can still ask it for the signed due times.
**Sign out everywhere** and a new recovery key don't change that. Both make the Home refuse the arm, but the
Broker hears of neither.

Only a Workflow whose content no longer opens can be deleted without a receipt. The device must have the
Account's current key and, after a new Account key, have read the earlier ones too, and still not open it
(`contentLost` in the trigger set). A device without one of them doesn't delete it. The App asks one question, which says that this Home won't start the Workflow any more and
that the Broker can't be told, and `workflow.trigger.remove` carries `mayStillStart`
for it. When the content opens, that word changes nothing: the Broker is asked first.

Home reserves cloud computer hours for the signed size, payer and time, picks an
entry with the same policy as for a plain Account, and sends the Broker only the
entry's name. The Broker checks the signature, that the sealed setup, size, payer
and time say the same. It takes provider,
key and launch from its own settings and refuses a name it doesn't have there. It
records the entry it used. It accepts another entry only after it has recorded
that provider's refusal as the first answer, and tells Home so with
`nothing_made`. Without an answer it stays at that entry. Start, Stop and cleanup
use the recorded entry, also when the operator changed the order or stopped using
that entry for new computers. The key of a removed entry must stay in the
settings until its computers are gone.

For each due time the Broker makes the Run's key itself. It seals the key for the
person to the public key in their own arm, seals the start with that key to the new
computer's installation, and wipes its copy. The Home passes both on and can open
neither. `useArmedWorkflowRunClaimV1` and `sealRestrictedWorkflowRunDeliveryV1` make
this start for the Home, the Broker and a paired controller alike. While it makes the
start, the Broker could read this Run's steps and content; whoever operates the Broker
is trusted with that.

The start also carries the preset's setup as `creationSetup`: the preset's id, its
two revisions and the setup, copied from the arm the person's device made. The new
computer takes it from the opened box only and checks the preset's id against its
signed delegation. `finishArmedCreationSetup` runs it before the first step with the
same setup owner as any other computer (`applyMachineSetup`), but asks the Home for
nothing and tells it nothing: no setup Action, no record on the Machine or the
managed row, no progress. A failure ends the Run with its typed code alone. Half a setup
isn't continued: a Run that is claimed again before its first step ends as a failed
setup. A paired controller's arm holds no preset copy, so nothing runs there.

A Broker that runs from source needs `HAPPIER_DEV_GUEST_CLI_EXPORT=1` and
`HAPPIER_FIRST_PARTY_REMOTE_CLI_PAYLOAD_METADATA` in its own environment, for the
same Happier files its Home serves, or it makes no computers.

The Broker caps the allocation at
the earlier of Home's lease expiry and the signed longest time. While the Run goes on and
the computer reports in, Home holds the next hour when half an hour is left and asks the Broker with
`managed.lifecycle` and the intent `renew`. The Broker moves the provider's own delete
time first, then signs the same receipt again with the new deadline. That deadline never goes past the due time plus the
signed longest time, 24 hours at most. Home takes no other change in that receipt, and no
key or content is part of the request. A repeated request gets the present receipt. If the
hours are used up or the longest time is reached, Home ends the Run with
`workflow_machine_hours_used` or `workflow_machine_time_limit` and deletes the computer. Customer
metering begins after the Broker confirms guest setup. Managed Machines Stop
and plan lapse suspend the sandbox through the Broker. Home deletes the computer once
the Run it was made for has ended (a Run that waits for an answer hasn't) and no Session on
it is still answering. A Session whose Agent waits for its person's answer isn't counted: the Run it asked for
is over. When the person stops that Run, Home ends it at once and deletes the
computer without waiting for its answer; only a cleanup step that can still run there comes first.
A turn's end reaches Home behind that turn's messages, so they are there by then. What a stopped turn hadn't sent yet, and a usage report that failed to arrive, can't be
known from Home. A Session that never reports its turn's end, or a failed delete, leaves
the computer until the hold ends, because the next hour is held only while the Run goes on. After confirmed cleanup,
the ledger records measured provider spend even if setup failed. A failed setup
releases the hold without using any of the person's hours.

Account erasure sends the retained exact cleanup request from Home with the
retired Account identity. After the Broker confirms cleanup, it records the
acknowledgement in the existing operation and clears the sealed arm once all its
admitted operations are cleaned. Retries read that acknowledgement without
opening the arm or calling the provider. A Broker that does not recognize this
request leaves the existing Home erasure step pending until a compatible Broker
can acknowledge it.

Scheduled hosted Data View delivery (`hostedDelivery`) is exempt from the
Account's hosted escrow setting and uses the View's delivery consent. Opting
out also withdraws existing scheduled delivery arms. Current View consent can
authorize a new scheduled delivery arm while the setting stays off.

On the arming device, managed preset custody opens the exact selected revision
with the current Account key. The source preset data
key stays on the device. Trigger add and update accept the custody choice and
any applicable Terms acceptance. After resolving the final Workflow definition
and next template version, the Action requests a scoped arm before sealing the
definition. Managed preset custody generates a fresh key for the arm's
encrypted copy and uses the captured Account to authorize the grant. The Home uses that copy key to verify opaque placement
and seals it on the computer's row (`hostedTeardownCopyDataKeySealed`), bound to that row's Home, Account,
computer and request.

With it the Home stops, starts and deletes exactly that computer, also by itself when nobody has used it
for the time that was set. It extends its time at the provider and asks there whether it still exists. `openHostedPresetSnapshot`
is the only place that opens the copy. For stop, start and extending, only the provider and the
computer's identity there leave it, through `readHostedNativeTarget`; the key is cleared
afterwards and the opened content isn't kept. The Home never uses the key to make a computer, start a Run, work inside the computer or
rewrite its report, and never where a private Broker holds the computer. If the copy can't be opened,
Stop and Start are refused with `computer_unreadable`. The cleanup owner erases the key with
the terminal record: when the computer is deleted, or when the Home gives up at most 30 days after the first
failed try. Two rows have no such end: a creation that was never confirmed (`may-exist`), and one where the try
stops before it asks the provider, for example because the row names no provider key.

The provider's own key is a separate permission. A token saved as a Saved Secret stays usable. When the
key belongs to a connected account, the Home takes it from the saved trigger to make the computer, and in
the same write seals a copy on the computer's row (`hostedWakeCredentialSealed`), bound to that row's Home,
Account, computer and request. Only `openMadeComputerCredentialInTx` opens it, and only for stopping,
starting, keeping and deleting a computer that was already made. Making a computer and starting a Run still
need the saved trigger. The copy is erased in the same writes as the snapshot key.

The copy stays when the person withdraws **Held by Happier**, changes the Workflow or deletes it, so the
computer can still be stopped and deleted. Erasing the Account deletes the computer with it first. It holds for a key
that doesn't change by itself, such as a pasted API token. If the account is disconnected, gets another key or renews a
browser sign-in, the copy no longer fits: the effects end with `computer_key_unavailable`, and the person is told to end
the computer at its provider. A refresh token is never copied. A computer made before this copy existed
still takes the key from the saved trigger and can end with `automation_rearm_required`.

On an Account without end-to-end encryption, the Home renews a browser sign-in (Vercel, Railway,
DigitalOcean, Boat) itself. `openHostedProvider` is the one place where every provider effect gets its key, from
making to deleting. The read in the transaction reports when the sign-in ends; within ten minutes of that,
`renewHostedMachineSignIn` renews it outside the transaction, and the effect reads the account again.
It takes the same refresh lease as the devices, so a refresh token that works once is used once, and a
renewal that a device just made is taken as it is. If the provider refuses, the account is marked
`needs_reauth` for every device and the effect ends with `connected_service_credential_reconnect_required`.
If the renewal didn't get through, a creation or a Delete is tried again; a person's Start ends with
`provider_unavailable` and can be pressed again. A renewal keeps the account's key the same key
for a computer that was already made with it.

For a controllerless Restricted guest, native registration delivers the
installation binding and its scoped sign-in. When that installation is ready,
the Home seals the retained Workflow material to the guest's X-Wing key and
signs the box with the current arm's delegation. The bind and the signed first
claim verify the same installation. Only that claim returns the box. A stale
arm or a mismatched installation requires rearming.

For a linked cloud wake credential, the owning device opens the selected
Connected Account and includes the provider token in the TLS-held arm.
Home checks the Saved Secret's cloud wake consent and exact revision,
the linked login's revision, and the allocation's current arm before
handing the token to the provider worker. Replacing or withdrawing those
inputs requires a new arm. The original E2EE preset and login stay encrypted.

For planned scheduled Telegram delivery, the hosted View publication records
consent for the exact View revision, destination and owned Saved Secret revision.
The Home validates the delivery material against that consent and seals it under
its keyring with a server-generated seed for the custody row. Home rechecks the
active Cloud Run lease, the View consent, the arm and the current connection
revision before opening custody or using the credential. Withdrawal stops further
acquisitions, and a new View revision requires fresh consent.

The delivery uses the Channels supervisor's ordinary Account Collection. For
E2EE, Home derives only the key for the exact scheduled custody row. The first
write commits that row and a wrap to the current Account recipient together.
Re-arming changes the key, leaving rows from previous arms readable by the
Account. The Account content key and conversation rows stay outside the arm.
Home can read the scheduled content it is authorized to deliver. Plain Accounts
use the same adapter and the Plain collection codec. In both Account modes the
requested destination must match the consent digest.

Terminal pairings that advertise support in the authenticated installation candidate can
receive an Account ML-DSA-65 public key inside the sealed terminal provisioning response.
The terminal keeps that pin only with the matching Account-signed installation binding.
A Restricted Machine uses the pin to verify the Account's X-Wing recipient proof before
refreshing a connected service. The write-back signs the Home, Account, Session grant
subject, recipient fingerprint, and sealed payload with the installation's Ed25519 key.
The Account authorizes refresh at issuance with a separate ML-DSA-65 signature over the
exact Home, Account, Session, Machine, installation, service, connected Account, authentication
mode and credential revision. The Machine carries the authorization through re-seal and
write-back. The Account importer verifies the installation signature, the grant authorization,
and the installation's currency from trusted Account state before writing the refreshed
credential. The staged refresh owner requires a fresh proof read using the paired installation before it
contacts the provider. The Home must refuse revoked installations. Restricted Machines
must re-pair after recovery rotation. A Home colluding with a holder of the retired
Account root can still present the old proof to a Machine that has not re-paired;
the current Account importer refuses that generation. Wiring the trusted installation currency
source and activating refresh import are pending.

Restricted terminal provisioning has a terminal-v3 `HPM4` frame with plaintext tag
`3` and the 32-byte SHA-256 digest of the current Account PQ binding signing input.
The authenticated frame contains no Account secret. The claiming terminal must opt in
to open it. Before saving Restricted custody, it verifies the digest against the public
Account binding proof, verifies that proof, and checks the signed Machine installation
against the verified Account signing key. Issuance remains pending.

## Restricted Machine Action admission (unreleased 0.3)

The signed Environment telemetry collector codec carries scoped Action material.
It refuses requester Account credentials. Home rechecks the requester's Source
access when relaying Queries reads, including for readers whose Machine access
class is unresolved. Unresolved Machine access continues to withhold Account
credentials.

For a foreign Session read, the originating Session host evaluates the qualified
Action policy and completes any required Ask before it sends the sealed read.
Home verifies the originating installation's signature over the relay body and
includes the source Machine, installation, request ID and envelope digest in the
authenticated daemon dispatch. The receiving collector uses that projection to
accept the decision carried by the codec. It retains custody of the selected
Environment and read effect. If an older Home omits the source projection, the
collector returns `approval_context_unavailable` before executing the read.

A Home-signed delegated preset acquire can use its foreign controller's
installation codec without a Machine grant. The controller receives the scoped
acquisition material and the admitted invocation. The requester Account bearer
and encryption keys stay with the requester.

Home admits a Restricted installation's foreign `session.spawn_new` relay when
the enrolled installation bearer and the existing signed Action root name the
same Home, custodian, Machine and installation. The signed proof also binds the
Action, request ID and request envelope. The relay uses the requester's identity
with `account_automation` authority. A missing or mismatched installation on a
signed relay receives `credential_scope_denied`. The installation bearer also
authorizes enrollment and reads of its registered Machine detail and key
envelope. The existing signed currentness check for
the exact Action returns status. Live use requires a Restricted daemon consumer
that presents the installation bearer alongside the signed Action proof.
Its Machine connection also publishes that Machine's own capabilities and can
deliver the signed first message of a guest's Start. Home refuses every other
Session message on that connection.

For the first foreign native Session, the same signed spawn authorizes one
originless layout-1 birth. The Session's creation tag is derived from the exact
signed spawn. Home uses that tag and the requester Account to bind the
Home-assigned Session ID to the invocation. The birth transaction commits that
installation as the Session's runtime placement using the publisher's placement
writer. A replay returns the same active Session. The trusted requester then
writes the AccessKey and issues any selected grants. The enrolled installation
can then read only that Session's placement
key envelope or selected grants. The grant read also proves the exact request
body under the installation key. The Home checks current placement for both
reads. The installed transport exposes neither the Account's AccessKey data
nor grant writes. The daemon must present both authorities for all three calls.

Before an E2EE foreign Restricted spawn, the requester’s Account executor
evaluates its Before-Action rules and sends the selected Automation, trigger
and trigger revision to Home. An empty list records an evaluated selection.
Home verifies the selected references and signs them with the exact spawn
authorization. The requester’s Account executor still settles its Before runs.

The requester then seals the new Session's key, its owner metadata and the key
that opens the first request to the installation's X-Wing key
(`sealManagedControllerActionCodecV1`, purpose `requester-bootstrap`). The box
context is the signed authorization's token and binding, so a packet can't move
to another start. The daemon opens it once with its installation seed, at
admission, and later launch steps read that result. The packet never holds the requester's bearer, content
root, recovery locator or a secret value.

For first attach, the installed daemon signs `GET /v2/sessions/:sessionId`
with the same spawn authorization and its installed bearer. Home binds the
Session's creation tag, requester Account and current committed placement to
that spawn. The response carries `restrictedRuntimeAdmission: { v: 1 }` and
the installation envelope for an E2EE Session. The first Socket.IO connection
signs the separate bodyless logical GET `/socket.io/restricted-sessions/{sessionId}`.
Home checks the same tagged placement and the existing Session-bound publisher
tuple before admitting Session rooms and runtime packets. The installed
credential's sign-in stays the revocation authority for the live connection.

An enrolled Restricted installation can read a Session it runs for a person at
`GET /v2/sessions/:sessionId` after publisher registration when the committed
placement matches the same Home, Machine and installation. This read uses the
installed bearer and the persisted placement. It returns Session runtime detail with
`session.dataEncryptionKey` set to null and a top-level
`accessKey.machineEnvelope` containing the Session key sealed to the installation,
or null when no installation envelope exists. Another placement receives
`403 credential_scope_denied`. The installation envelope proves the recipient, not
who made the key. The daemon therefore keeps a digest of the Session key from the
person's signed start in its Session registry, and `resolveRestrictedDaemonSessionAttach`
compares it at the first start and at every reopening. The person's next message
reopens an ended Session through `scopedSessionReopen`, also after a daemon restart or
a crash. No other path opens an existing Session on a Restricted Machine:
`resolveExistingSessionAttachContext` refuses it with
`restricted_machine_session_requires_trusted_fork` before it reads from the Home, and
the CLI asks for a message in the Session, which opens it again.

That computer can't read the permission mode in the person's record. `keepSessionStartLimits` keeps
a start mode stricter than `default` for the whole Session, and a reopening starts at no more than
`default`. The person's own typed message lifts a stricter mode, to `default`. After a stop, until
the person said something newer, a message of theirs that the Home verified (`verifiedPresentUser`)
sets the Session to the mode it names, sealed with the Session's key. The mode they saved
reaches a running Session with `session.personChoices.follow.v1`, sealed with the Session's key: the
person's App, or the terminal they signed in to, sends it when they change the mode and with their
own messages. The Home passes it on only for the Session's owner, and the Session follows it only
from the person, never from an Agent, a Workflow, somebody who may steer or a paired terminal.
The daemon keeps a mode followed this way for the next start. Known limits: a Session that somebody
else's message starts again runs at no more than `default` until the person writes, and a change made
while the computer can't be reached waits for the person's next message.
A Session whose Role was changed while it ran starts again without a Role, until the
person picks one.

For a Run pinned by an armed Always-On Automation enrollment, the installation
can sign a Workflow claim, resolve the accepted snapshot, and initialize that
Run at attempt one. All three requests carry the same sealed Run grant. Home
matches the grant to the registered Home, Machine, installation and managed
enrollment, then verifies the installation signature over the request body.
The queued notification reaches the Machine after the assignment commits. The
Run transaction checks current arming, assignment and lease, and initializes
only at the committed snapshot revision. The installed transport admits only
the Account recipient envelope for that snapshot. While it holds that Run it can
also ask Home to sign the start of one of its steps (`enrolledWorkflowRunStep`).
That signed start covers the step's Session and its key, the step's task and
answer, and taking a waiting task back. Before the first step the installation
reads plugin availability and `session_defaults`. Other operations receive
`present_user_required`.

Another built-in Action of the Workflow is signed the same way, one step at a time, for
exactly its Run, step record and input. The sealed start holds a random value that every
save makes new. The signed arming delegation holds one hash per Action of the Workflow
(`armedActionCommitmentV1.ts`), so Home sees how many Actions there are and not which. For a
step the installation shows the key derived for that Action (`deriveArmedActionKeyV1`), and
Home signs only when a hash matches. Without a match, or in a trigger saved before this
existed, the step ends with `automation_rearm_required`. The sealed start also holds all of
the person's Off and Ask choices, because an Agent or code in the Workflow can use any
Action, and one without a choice would count as never changed. Off refuses the step, and
Ask refuses it too, because nobody can answer there yet. The person's own controller puts
the current choices into each start. For a start Home holds, a device renews the trigger
when a choice for something the Workflow itself does changes (`selectWorkflowActionChoicesV1`:
its Actions, and what its Agent and Code steps work through). A change made while no App is
open applies once one opens; `actions.policy.set` and `reset` then answer with
`schedulesKeepEarlierChoice`. A changed choice for any other Action
reaches such a start only when the trigger is saved again. A trigger that can't be renewed
by itself says that it has to be saved again (`armedWorkflowOutdated`). An Action that has to open
encrypted Account content fails there, since the computer has no Account key. Limit: Home learns an Action when its step
runs, and which step of the Workflow asks, and with what input, is the installation's word. It
can't get an Action signed that the saved Workflow doesn't have.

A stopped Run's waiting tasks are removed by Home. When Home took back the task of
every step that was still open, nothing can run any more, so it also settles the
Run's custody. The Run can then be deleted while the computer stays off.

An enrolled bearer can open a Machine-scoped daemon socket after proving the
exact registered installation. It receives RPCs and realtime events addressed
to its own Machine, can publish only that Machine's state, and can report
terminal state for Sessions placed on that installation. Account-wide updates
and RPCs are refused.

## Finite Machine transfers

Transfer setup selects the envelope format under the existing PQC writer
seam. The prepared operation or admitted carrier carries that choice through
the byte phases. The existing prepared recipient and manifest encodings
identify the format on the wire. Exported file-review Undo uses the admitted
workspace download and retains the preimage locally before offering Undo.

The 0.3 finite transfer profile puts one X-Wing draft-11 envelope for the
stream key in the authenticated start record. Direct carriers bind the Iroh
grant from the admitted handshake. Routed Machine RPC binds the existing
operation ID. The key envelope and each AES-256-GCM chunk also bind the Home,
Account, transfer ID and direction. Chunks authenticate their sequence and
whether they end the transfer. Resume retains the same admitted manifest and
stream key. Restart uses a new transfer context and key.

With the protected writer profile active, the daemon serves direct and
routed prepared export manifests and chunks only through an admitted finite
carrier. The CLI reports `machine_carrier_unavailable` before opening a local
destination when the download lacks finite admission. The filesystem
publication remains releasable when admission fails.

With the protected writer profile active, the prepared filesystem upload
owner advertises a finite recipient for the Action's staged import, including
native filesystem custody. An admitted carrier is required to send data and
finalize the import, including empty uploads. The CLI acquires finite admission
before opening a local source to calculate its digest.

With the protected writer profile active, Session handoff returns
`transport_unavailable` when the admitted carrier cannot open. The admitted
direct carrier serves that format for the agent bundle and managed seed.
Same-Account classical relay and per-chunk envelope readers remain available
under the predecessor profile.

The headless filesystem client requires finite admission for downloads and
copy source reads when the protected writer profile is active. It reports the
refusal and uses the existing completion path to release the prepared export.

The UI uses the same finite admission for remote prepared filesystem
uploads, copy destinations, Composer media and Session attachments while
the protected writer profile is active. If admission is unavailable, the UI
aborts the staged import before reading or sending data.

### Classic transfer routes

The App reads the exact Machine's finite publication before an ordinary
prepared transfer. Found and Registry skill downloads, Composer media staging
and inspection, and prepared Computer recordings already use that carrier.
The publication declares support for the carrier. Each prepared operation
supplies its own transfer recipient and admission.

The following users still reach the classic chunk format:

- Session owners and guests upload attachments and preview them through the
  Session RPC. Guests can lack the Machine inventory. A prepared Machine upload
  returns a path. Session preview consumes an opaque handle issued by the
  Session's attachment owner, and the prepared export has no handle request.
  Moving the pair requires preserving the Session's requester and file custody.
- Agents and CLI Actions read Found skills on another computer through their
  requester-scoped Machine RPC. That caller has no finite publication in its
  existing transfer input. Reads against its own computer use the local reader.
- Voice users export captured diagnostic audio through the daemon's confirmed
  artifact export. The prepared export has no request for that artifact and
  confirmation. Legacy bundled speech inference audio also has its own stream
  and result contract.
- Deployment operators upload restore files through the restore-specific raw
  Machine RPC. The restore Action consumes the resulting upload handle.
- Older Apps and computers use their original bulk file, attachment and skill
  RPCs. The Home retains the classic Machine relay for older computer-to-computer
  handoff clients. A 0.2 endpoint uses the contracts it shipped. In particular,
  its asset download uses an asset reference and its attachment upload returns
  a path. The current Found bundle and Session attachment handle require their
  own contracts. A daemon can also stage Composer media through a classic local
  call whose bytes stay inside the process.

A recording of Home traffic for a classic transfer can expose the contents of
files, attachments, skills and voice recordings if the classic key exchange and
any enclosing transport encryption are later broken. File names and sizes
follow the protection of the metadata envelope carrying them.

## Machine metadata + daemon state

The 0.3 Machine data-key reader dispatches by the exact stored envelope tag
and byte length. It opens released NaCl-box envelopes (tag `00`, 105 bytes),
Machine-purpose SELF envelopes under the Account content root (tag `01`, 73
bytes), and admitted X-Wing draft-11 recipient envelopes (tag `02`, 1169
bytes). OTHER uses the pinned Noble 0.7.1 provider and a purpose-bound
secretbox. A present envelope that fails to open leaves the Machine key
unavailable. The released absent-envelope history read continues. Protected
writes require the enrolled Account and the applicable recipient custody gate.

The protected explicit Machine content-key conversion uses the signed current
Account recipient from the custodian snapshot. The proposal names that
binding’s fingerprint. Home checks it and the exact installation’s root
acknowledgement before committing the new envelope and ciphertext together.

When protected writes are enabled, a Machine key holder verifies each
recipient's signed Account binding against the captured Home. The existing
Machine commit fence rechecks the audience, holder envelope, content versions
and current recipient fingerprint before writing the X-Wing envelope.
Authorized reads continue to accept retained classical envelopes and check an
X-Wing envelope against the Account's current signed binding.

An Account's first post-quantum enrollment makes the Machine keys owed to it
deliverable. After that write commits, `publishMachineRecipientReadinessWake` publishes
the existing recipient-access change to the people who manage each Machine another
person shares with that Account. Their daemons then prepare the key as they do after an
access change. Until then, a Session start there is refused with
`recipient_key_pending`.

An encrypted Account's Full Machine works only under a key it can confirm locally.
`installedMachineKey.ts` keeps a fingerprint per Account and Machine in the Home profile's
folder (`installed-machine-keys.json`). A new Machine records its key before it registers.
On a first start or after a damaged record, a released 0.2 Machine can confirm the key it
already holds in its Account sign-in. A key the Home supplies needs a matching local record.

When a row carries a different key, the daemon makes one replacement through the existing
content-key transition, for example after encryption was turned on and the computer was paired
again. It first confirms the current Account key to the Home, which refuses the new key without that
(`confirmOwnAccountKey`). The daemon records the proposal before publishing it and promotes
it when the row confirms it. If the reply is lost, the next start can recognise the same
proposal. Remote calls stay closed while the key is unconfirmed or when the row names a
different Account. The RPC refusal gives the existing recovery action for missing Account
material or incomplete setup. Restarting Happier on the computer allows one more
replacement.

After a recovery-key replacement, a Machine key made earlier opens only with the Account's
recovery history. When the computer is paired again, the daemon's first registration confirms
the current Account key to the Home and then moves the Machine key to the current recipient
through the same transition. The pairing command leaves the key where it is.

A Restricted Machine enrolled by a trusted Machine makes its own key and records it
before it registers. The daemon compares the row with that record at every start and
reload. It holds no Account key, so it can't replace a different key: remote calls stay
closed until the computer is enrolled again. The Home makes the key of a hosted Machine
(`delegate.kind: 'home'`) and can know it. Arming the enrollment accepts this, so the
daemon has nothing of its own to compare and skips the check.

With the protected writer profile active, the Home refuses classical recipient
key writes after Account recovery rotation. Machine grants, signed-in Artifact
links and Workflow Runs use the same Account check. Task and Collection
promotion check the owner envelope before saving the promoted body or grant.
Task, Collection and Discussion mode conversion validate the complete recipient
set before replacing content or key envelopes. Retained envelopes remain
readable under the released custody rules.

Account notices and plugin webhook deliveries use
`readAccountSealRecipientInTx` to select plain content, LEGACY to the classical binding before
the Account write switch (refused if a recovery rotation proof exists without
the switch), or OTHER to the current signed X-Wing binding once
`accountScopedWriteV2At` is set. Account notices wrap their key with purpose
`account-notice` under the Account content fence. Only the Home notice writer
may use an OTHER owner key for `account_notice.v1`, and the Inbox opens it
with that purpose. Plugin webhook
deliveries store `{ t: 'encrypted-other', c }`, an X-Wing box with purpose
`webhook-delivery` bounded at 36,701,297 bytes; `{ t: 'encrypted' }` stays the
BOX bundle to the classical key. Admission re-reads the recipient under the
Account content fence and refuses an envelope whose kind or key fingerprint no
longer matches. A pending webhook sealed to the classical binding can reach
`content_unavailable` after the worker re-pairs with the rotated Account and
loses access to that binding. The sender can submit a new delivery after the
worker re-pairs.

In 0.3 development source, new E2EE Machines use the verified Account resource
recipient as soon as the Account enrolls. Ordinary Full Machines with the
admitted local Account root seal their new key with Machine-purpose SELF.
A new Full Machine with only a classical key after enrollment must re-link
from a trusted device that holds the current Account content key.
The Home seals new hosted Machine keys with Machine-purpose OTHER to the
same Account recipient. Restricted Machine enrollment uses OTHER for both the
Account and the explicitly bound installation. The existing classical Machine
registration is available for genuinely unenrolled E2EE Accounts. A pending
Account settings and KV write switch still allows enrolled Machine registration.

At the unreleased 0.3 cutover, a legacy Home bearer can reconnect an existing
Machine with its stored installation identity. It cannot register a Machine,
attach or replace an installation key, or retire a different Machine through
registration. Ordinary contemporary registration installs or changes a key
with its verified current sign-in bound in the same transaction. An offline
0.2 E2EE Machine with an unchanged registered key can enter the predecessor
cohort. The migration records predecessor installation provenance once.
Registration and key changes establish current provenance, which replacement
and undo preserve. A later upgrade request requires a current legacy sign-in
of the same Account and a signature from that installation. A retained 0.2 Machine
without an installation key requires re-pairing.

- In unreleased 0.3 source, an Account-authenticated registration with a valid
  installation signature may rebind that Account's existing Machine id to a
  different installation id or public key. Registration preserves the incumbent
  metadata, daemon state and content-key envelope; content-key compatibility
  checks still apply. Reconnect uses the exact stored recipient fingerprint,
  including an absent fingerprint. A deliberate re-pair after recovery-key
  rotation uses the current fingerprint. Replacement between different Machine
  IDs can follow the same Account's verified initial classical-to-X-Wing
  enrollment. A different Account cannot claim the Machine id. Controller-bound
  managed resources retain their Machine id and follow its new installation in
  the same transaction, so the owner can admit Stop or Delete again.
  Existing Machine sockets close after commit. A displaced installation receives
  `410 machine_revoked` at its next authenticated socket connection. The CLI
  rotates its local Machine id without making the rebound Machine a replacement
  candidate, then uses normal daemon restart/registration (or the next manual
  daemon start). No installation history is retained: a later explicit, valid
  same-Account registration with the current bound sign-in can rebind again. Missing/invalid legacy socket proof
  remains unverified and cannot authorize installation-bound RPCs.
- The Kept local-history review date travels in the existing Machine metadata
  content. The daemon writes it through the Account-mode Machine codec and the
  same share-wide content admission as the former daemon-state date. Only
  the already-authorized Machine content audience receives it. Home uses the
  date to demand history individually when due, and Machine Storage can read
  the retained daemon-state date for a legacy row. There is no separate clear
  index, history record, or route.
- In unreleased 0.3 source, the existing Machine census, exact GET and
  read-batch projection carry the requester's effective `accessClass` (`full`
  or `restricted`) when the reader sends `X-Happier-Machine-Access-Class: 1`.
  Clients send the header when that Home reports `machines.accessClassRead`
  enabled. Older Homes continue to return their ordinary Machine rows.
- A sharer sets the default class for a direct, Team, or Group Machine grant.
  Existing grants without a class default to Full. A recipient can restrict
  their own access through a grant or return to its default. Any applicable
  Restricted grant, recipient preference, or Restricted Machine takes
  precedence over Full.
  Full allows the requester's Account credentials to be sealed to the receiving
  installation. Restricted uses the scoped Session birth path where available.
  An Action that needs Account material on a Restricted installation returns
  `requester_account_material_unavailable` before sending it. A daemon with
  retained Automation custody rechecks the class at Home before using it again.
- A computer made Restricted becomes Full when its person signs in on it: its
  registration with that sign-in and the installation signature changes the class
  and drops the signature made for the Restricted computer
  (`resolveInstallationIdentityUpdate`). Grants keep their own class, so a grant
  with the Full class then gives Full access there.
- In unreleased 0.3 source, approving an Account, Terminal, or Home device pairing
  requires an interactive sign-in with present-user authority. A sign-in bound to
  a current Full Machine can approve. A Restricted Machine receives the typed
  `present_user_required` refusal, as do calls made with automation authority.
- Account Security changes such as recovery-key rotation, password changes and
  encryption migration require a current unbound Account app sign-in with
  present-user authority. Home returns `present_user_required` for Machine-bound,
  terminal, legacy and automation credentials on those writes. In 0.3
  development, direct API-token creation also accepts an ordinary recorded
  terminal sign-in. A Machine-bound terminal needs current Full custody on the
  authenticated Account. The v2 content-key wrapper requires direct execution.
  PQ enrollment preparation (`prepare_pq_enrollment`), PQ enrollment (`enroll_pq`),
  and Account-scoped reseal completion (`reseal/complete`) instead accept any
  person-class credential (CLI and daemon included), because the incumbent-key
  enrollment proof and server-verified reseal state are the barrier; mode changes
  and the other Account Security writes keep the unbound app sign-in requirement.
- An unbound Account app sign-in can read or save `cloudMachineDefaultAccess`
  using `GET` or `PUT /v1/account/cloud-machine-default-access`. The stored
  preference starts at Full and applies to eligible newly enrolled cloud
  Machines. With the PQC writer active, eligible first-person daemon acquisitions
  read the preference during enrollment. A
  Restricted Machine never holds the Account key. Its runs use scoped grants. For Restricted enrollment, the Full controller signs the
  new guest's Ed25519 and X-Wing keys from the pinned bootstrap with its own
  installation key. No recovery key is needed. The signed form
  (`MachineInstallationBindingV3`) carries the controller's own Account-signed
  binding, and Home accepts it only while that is the binding it holds for the
  Full controller. The controller also seals the guest's keys for the person's own
  devices; Home stores that seal once, when the guest registers. Home issues an exact
  installation credential, and the guest registers one Machine data key sealed
  for the Account and for the installation. A controller without a current
  Account-signed binding or without the Account's content key is refused with
  `controller_pairing_required`; `no_trusted_machine_online` means there is no
  Full controller. An armed Workflow also carries its
  separately authenticated Run box over the same bootstrap.
  Happier-operated infrastructure requires Restricted access.
  Without a Machine online, the Home itself sets up a cloud computer. For a plain
  Account it pins the guest's installation keys during bootstrap and issues an
  ordinary Machine sign-in of that Account, bound to the enrolled Machine and
  revoked when the computer is deleted. On this path a Restricted choice of a plain
  Account is refused with `no_trusted_machine_online` before anything is created; a
  Full Machine of that Account creates it instead. No signature is needed there,
  because the Home can read a plain Account's content anyway: the Full Machine names
  the guest's installation, and Home issues a Restricted sign-in for exactly that
  one. If the Account is encrypted later, this Machine has no signature, receives
  no keys, asks to be paired again, and nobody else can start work there. After the person makes a new recovery key, a
  computer signed for by another computer has to be created or approved again. If
  the Full Machine is paired again before an interrupted creation is retried, delete
  that computer and create it again. For an encrypted Account the Home never issues that sign-in: it needs the
  arming grant the person's own device signed.
  Unavailable or concealed Machines stay absent. The projection confers no
  installation or key-transfer authority.
- In unreleased 0.3 source, the existing Machine census and exact-row projection
  carry `recipientWorkPending` and `recipientWorkCursor` for current encrypted
  Manage holders. The access owner derives pending work through the same
  verified-binding/envelope predicate as the `action_required` recipient page,
  using one set query per portable database bind chunk. The cursor is the
  existing `machineRecipientAccess` Account change cursor, not a new queue or
  durable progress marker. UI refreshes prepare only pending work or an advanced
  recipient cursor; the per-Machine pass still rechecks its first page and every
  conditional key write still verifies current access, binding and content
  versions. These scheduling facts confer no key-transfer authority.
- In 0.3 development source, `machines/machinePublishedContentV1.ts` owns one
  share-wide opened-content shape for the custodian and recipients. CLI registration,
  daemon publication, and UI metadata, policy, Runner and Account-conversion
  writers consume its write admission before serialization. It
  permits declared host identity/version, OS-home and installation-root facts,
  host-maintenance diagnostics, capability/readiness, nonsecret endpoint facts, and
  Local Services count/readiness. Private Sync relationship ids, controllers, paths
  and status, foreign work ids/commands/content, and undeclared peer/transfer native
  bags are not part of that projection. This is producer-side admission, not
  recipient-specific UI redaction, and does not claim an arbitrary path-free blob.
  Plain socket updates validate the incoming metadata or daemon-state field
  against its published shape. A read by another Account still requires both
  retained fields to satisfy the share-wide content contract.
- The development machine-resources contracts admit `metadata.resourcesPolicyV1`
  and `daemonState.resources` through that same share-wide content owner and
  Machine-mode encoding. The resources policy, including its Storage section, and
  the resources projection are visible to admitted Machine recipients, not private custodian
  overlays. Resources contain host/reporting facts, attention reasons (including
  volume labels), and typed automatic-action facts such as counts and bytes;
  they exclude session titles, raw samples, chart series and retained history.
  A reporting summary requires observed host facts; typed unavailable summaries
  include host facts only when previously observed, including on first-read failure.
  Live sampled metrics and history remain at the daemon and are disclosed through
  admitted Machine RPC reads, not written into server-published Machine content.
  Storage scan/index paths, category items, suggestions, per-Account Pile refs and
  Trash manifests likewise leave the daemon only through admitted Machine RPC:
  E2EE for encrypted Accounts and the explicit plain envelope for plain Accounts.
  They are not Machine metadata or daemon-state projections. The user's
  `storage.protectedFolders` list is the intentional exception: it is synced in
  the share-wide resources policy using the existing Machine-mode codec and CAS
  writer, not a private custodian overlay. Whole-disk reads and protected-folder
  mutations remain custodian-only even though that policy is share-wide.
  These are development-source contracts, not released feature availability.
- The development C1 `service_health` source uses the same private Account
  Artifact codec and audience admission. Service conditions retain the service
  owner's canonical identity and `machine_service` page. Platform, deployment,
  aggregate, backup and Domain conditions use a matching Environment page;
  a platform target needs no fabricated Machine. Fixed condition tuples keep
  Domain availability separate from certificate renewal and each backup check
  separate from the others. A configured check uses its subject and check id,
  independent of observation host. Receipt ids, configuration revisions, actors
  and observation times do not enter the notice key. Header and body must agree on
  that source, target and `healthPhase`. Recovery updates the same Artifact as
  an unread `update`; the private Inbox acknowledgement may settle only that
  recovered content, with its revision check intact. It cannot edit the service,
  target or evidence, or resolve an active failure. Plain Accounts remain
  keyless and E2EE Accounts retain the normal Account-key checks. The deployed
  service adapter admits Source access once per attachment, then passes an
  acknowledged Production opening to the existing dispatcher on that admitted
  controller. A remote controller hop carries only Machine/Home ids, Artifact
  id and revision. The receiver admits the same-Account installed target once,
  opens the exact private committed notice once, and derives delivery content
  from that notice. Destination HTTP requests do not repeat Home admission or
  reopen the Environment. Source-access withdrawal takes effect at the next
  deploy or teardown; admitted observations on the user's Machine continue.
  Cancellation and Account-scoped settings custody
  remain in force throughout the bounded delivery.
  Equal retries, evidence-only changes and recovery do not admit another default
  push. Remote delivery uses the existing channel dispatcher and never falls
  back to the target or discovers another Account's channel credentials. A trusted
  plugin's exact `artifact.get` may read private owned notice evidence in its
  host-admitted Account. This read grants no notice creation, acknowledgement,
  deletion, sharing or export authority; foreign/shared/mismatched evidence and
  external credentials remain refused. This describes
  the development storage contract, not released deployment-monitoring availability.
- Development machine-vitals alert delivery uses the existing Account notification
  and Artifact owners. The strict `resource_limit` notice includes machine/volume
  identity and witnessed condition evidence, not Session titles or command lines.
  Current writes use the private `account_notice.v1` Artifact kind with an
  admitted host topic; retained `usage_notice.v1` records remain readable through
  their existing codec. Both use the same Account-mode Artifact owner and are
  excluded from sharing and the ordinary browser. This creates no second notice
  store or share-wide Machine metadata. Push preview policy remains independent of the
  private Inbox body, and unavailable live-work counts are omitted rather than
  fabricated. The Account's keyed machine-offline opt-in is consent, not a
  per-machine resources-policy field. In development source,
  `settings.set` at `notifications.machineOffline` changes one Machine id in
  `machineOfflineAlertsV1.machineIds` through the Account settings mutation owner.
  Its derived `accountRemoteAlertPolicy.machineOffline` discloses the opted-in
  ids to the Home, bound to the Account settings version; it does not grant
  remote Session-alert consent. The separate strict `MachineRemoteAlertV1`
  payload carries Home, Account and Machine ids, an offline/recovered phase and
  preview policy, never Machine names, metadata or encryption keys. Device
  enrichment retains the existing authenticated Account-mode custody checks:
  exact admitted Machine identity, current custodian, revocation/replacement,
  current Account encryption state and matching Machine storage mode. Optional
  names are opened through the incumbent plain-envelope or AES-GCM Machine
  codec, not the Session payload codec. The server payload stays content-free.
  Recovery dismisses only strict matching Home/Account/Machine notices; the
  JavaScript background owner re-admits that scope before each outward OS
  dismissal. Consent is default-off per Machine, with no historical-working
  eligibility or additional presence flag. Delivery remains custodian-only;
  shared recipients cannot enroll the custodian through their own preference.
  The existing presence-timeout transition supplies the server sender, which
  rechecks current custody and settings-version-bound Account consent before
  applying existing Account/device policy. Admitted Machine alive normally
  submits quiet, content-free recovery through the same push owner. An opt-in
  written while the Machine is offline records a one-shot return request in
  the remote-alert owner's existing server storage. Recovery consumes that
  request and may carry generic visible "back online" copy under the same
  delivery policy, without changing the strict payload or disclosing a name.
  Opt-out clears the request; ordinary enrollment keeps quiet recovery. No
  Session history or private metadata enters eligibility. These development-source contracts do
  not claim released offline-alert availability or physical push certification.
- Machine Sync publication carries only engine/carrier readiness. Its existing
  daemon-state version advance invalidates demanded private status/conflict reads
  for the exact Home and controller. Those reads remain at the admitted relationship
  owner; the existing UI status store and conflict paging owner preserve last-known
  values and reject responses begun before invalidation. No private status is
  hydrated from the Machine channel.
- Tolerant stored readers can discard retired fields, but their output is not proof
  that retained bytes are safe to disclose. Recipient preparation must open both
  entire current blobs and consume `isMachinePublishedContentSafeV1` before sealing;
  delivery commits bind the checked metadata/state versions. Retained unsafe
  ciphertext still requires an authorized custodian publication that commits
  rewritten content. The content-key conversion preserves the opened content and
  does not establish this privacy transition. A projected cache, a valid key alone,
  or a metadata-only Manage write cannot establish that transition. These are
  development-source contracts, not certification of a loaded or released runtime.
- Development Machine access-loss effects compare the canonical effective-access
  union before the mutation and after its final state. The Team membership wrapper
  captures Machine and Session impacts together around the enclosing transaction;
  a surviving grant prevents intermediate loss from becoming final revocation.
  Final loss publishes Account invalidation and, after commit, disconnects the
  actor's exact Machine/AccessKey-bound Session sockets. Session history and
  AccessKey bytes remain intact. A final Manage→Use downgrade uses the same
  custody cleanup dispatch, carrying Home's remaining Use role: the terminal
  owner closes only that actor's Machine-custody interactive terminals, preserving
  Project/Session terminals, member identity and already-admitted finite work.
  It does not disconnect the still-entitled Project/Session sockets.
  A change of the final class from Full to Restricted uses the same dispatch with
  `remainingClass: 'restricted'`. The daemon lets the turns and Runs that work with
  the requester's sign-in finish, ends those Sessions through the normal Stop and
  deletes that Account's stored sign-ins, Workflow scopes and Agent-home sign-ins
  there (`storedRequesterSignIns.ts`). A Session on a signed start wakes from it at
  the next message, now without the sign-in; one without a signed start is refused.
  Sessions born Restricted continue. Full loss deletes the same files. After the daemon answers, or at
  once when the Machine is offline, the Home ends the sign-in it made for exactly
  that Machine (`endSignInWithoutFullMachineAccess`), after reading the class again
  in the same transaction. The person's other sign-ins are untouched. The reconnect
  recovery below covers a change that came while the daemon was off. While the class
  is Restricted, recovery keeps a sign-in that never connected: it was only issued for
  a signed start, which must still open after the daemon restarted.
  Reconnect recovery unions those historical subjects
  with exact requester attribution from the daemon's existing live-work inventory,
  revalidates current access and closes open-ended interactive access. Already
  admitted finite Session, Action and Service work retains its existing settlement
  and explicit Stop; withdrawal refuses subsequent requests rather than cancelling
  that work. Unknown inventory coverage or unavailable cleanup is reported
  incomplete; socket invalidation alone never proves process cancellation.
  Private managed-Service previews are open-ended interactive access: the same
  access-loss push reaches every API process and retires viewer credentials and
  streams. Their runtime also retires in-flight viewer/starter mint attempts begun
  before admission. Public-exposure creation joins that same attempt owner, so a
  late URL, native credential or public exposure cannot survive the sweep.
  This request lifetime ends on completion and does not block a fresh admission
  after access is restored.
  The UI consumes `machineRecipientAccess` as an invalidation, then withdraws
  persistent Machines omitted from the complete access-filtered census even when
  `Machine.revokedAt` is null. The census owner checks its existing pre-request
  Machine snapshot and revisions, including omitted rows, before replacing either
  inventory or display membership; an older read merges instead. Exact Session-bound
  Machines remain outside ordinary discovery membership.
- Physical Account erasure in 0.3 development source admits the current direct,
  Team and Group recipients of its owned Machines and authored grants before
  lifecycle locking. It captures access before deleting those Machines or grants,
  then reuses the same `machineRecipientAccess` publisher after their removal.
  Recipients refresh the census after commit; Home/Team directory changes alone
  do not invalidate Machine discovery. The Account-erasure owner still removes
  AccessKey tuples and owned Machines while retaining foreign requester Session
  history; ordinary grant withdrawal retains its existing AccessKey behavior.
- The development access projection preserves each audience member's compatibility
  and key recoverability. Current Manage authority permits Team/Group level edits
  independently of a member's readiness. Incompatible Plain members are explained
  without offering a futile key Retry; initial preparation and Retry consume the
  same canonical `canPrepareKeys` fact for recoverable members.
- In 0.3 development source, stored Plain Machine envelopes are opened through
  the canonical stored-read projection: extra envelope fields are dropped,
  required `{ t: 'plain', v }` content remains validated, and re-encoding emits
  only the canonical envelope. Encoded metadata/state mutation admission stays
  strict; tolerant reads never reinterpret encrypted or malformed content as Plain.
  A recipient cannot read retained unsafe Plain content before actual safe
  custodian publication. That refusal is `content_unpublished`, not a pending
  encryption key: Plain Accounts neither fabricate keys nor retry key delivery.
  The optional closed Machine `access.reason` preserves that cause for clients;
  it is presentation evidence, not additional access authority.
- E2EE Machines retain the client-encrypted per-Machine branch. In current development
  source, a present `dataEncryptionKey` envelope selects the exact Machine content key
  for metadata and RPC. Account content material opens that envelope, including the
  existing content-key derivation for recovery-secret credentials; it does not replace
  the selected key. Only a genuinely absent/null envelope retains the historical
  credential-specific Account-key or legacy-secret reader, and only for the
  authenticated custodian. An admitted recipient uses the Machine access projection's
  resource mode and its own envelope; pending, refused or malformed access cannot
  reach the historical fallback. The persisted custodian Account mode is the storage
  authority, not possession of keys or the viewer's Account mode.
- New persistent E2EE registrations use a random 32-byte Machine content key for
  both credential forms. Registration adopts the returned winning envelope before
  opening content. Repeated or losing proposals cannot replace existing metadata,
  daemon state or envelope through registration. Plain registration remains keyless.
- CLI `ApiClient.prepareMachineContentKey` and UI `Encryption.prepareMachineContentKey`
  consume the same Protocol `prepareMachineContentKeyV1` owner lifecycle and
  `createMachineDataEncryptionKeyV1` resource-key producer. With the protected writers active
  the proposal is SELF under the caller's admitted Account content root (CLI:
  `resolveCliAccountScopedCryptoMaterial`; UI: the rotated or paired root, which is
  the whole material of a rotated-only Account); without a root it fails with
  `encryption_material_unavailable` instead of sealing LEGACY. A SELF proposal also
  names `accountXWingPk`, the Account X-Wing key derived from the sealing root. Under
  the Account fence the Home admits it only when that key is the current binding's and
  the Machine's installation has acknowledged that binding, so a proposal sealed under
  an earlier generation stays refused after rotation and re-acknowledgement. They prepare historical owner content through
  `POST /v1/machines/:id/content-key/transition`. The transaction compares the exact
  existing owner envelope and both content revisions, then commits the matching new
  envelope and opaque metadata/state together, advancing both revisions even for
  null state. The server never opens content. A lost acknowledgement is resolved
  only by observing that exact proposed post-state; it does not replay the write.
  Conversion preserves the entire opened blobs, including display name and finite
  policy, and does not itself authorize wider disclosure. In current 0.3 development
  source, the same owner also recovers an encrypted predecessor Machine whose
  custodian Account is already plain. Its authenticated custodian-only
  `GET /v1/machines/:id/content-key/transition` returns the raw stored snapshot that
  ordinary mode-aware readers keep locked. Upgrading or restarting the CLI on the
  computer retaining the old key triggers recovery before Machine registration.
  That client must open both blobs with genuine retained historical material before
  submitting a plain marker and plain
  envelopes through the existing whole-content CAS. The persisted Account mode
  chooses the target; a missing key, failed opening or stale basis leaves the row
  untouched. Recovery clears the obsolete content-key fingerprint and reuses the
  normal Machine invalidation and daemon content-context refresh lifecycle.
  Subsequent registration keeps a physically plain Machine fingerprint null, even
  when the installation retains a historical key. The server verifies the original
  installation proof before normalizing the stored pin; encrypted predecessor rows
  keep their existing pin until the complete content conversion commits.
  Account-mode migration uses that same whole-content CAS. Each Machine directive
  includes the observed `expectedDataEncryptionKey` alongside both content versions;
  a different envelope at unchanged versions refuses the complete inventory before
  any replacement. Conversion validates known metadata/state fields while preserving
  the entire opened JSON blobs in both directions, including predecessor extensions.
  Machine recipient preparation captures the Home/Account transport. The shared
  preparation owner observes the authenticated Machine and runs this custodian
  conversion before requesting the strict current-key-holder recipient census,
  so a genuinely envelope-less predecessor Machine can complete its first share.
  After recovery-key rotation, an owner using current Account custody can open
  an envelope-less E2EE Machine with the authenticated recovery history for that
  Home and Account. The conversion releases the borrowed history before returning
  the independently wrapped Machine key. Account mode conversion uses the
  same scoped reader for exact owned Machine rows before transforming the
  retained metadata and daemon state. It preserves the observed wrapper
  and revisions for the conversion’s compare-and-swap.
  Foreign Manage holders cannot convert custodian content; they use their current
  delivered key tuple. Preparation refetches the
  current worklist after conversion, and checks the exact owner fingerprint, caller
  wrapping and both content revisions. The entire raw metadata/state must satisfy
  the published-content safety predicate before sealing; retained private bytes
  remain pending until actual safe custodian publication. Current Manage holders
  service later recipient changes through the existing AccountChange feed. The
  canonical Machine access owner publishes the focused
  `machineRecipientAccess` kind for the affected Machine; clients refresh that
  Machine and advance recipient preparation only from this fact. Generic
  `machine` content changes, including metadata and daemon-state revisions, do
  not imply recipient demand. Owner-envelope, access and mode changes remain
  direct preparation inputs. The client reuses the Session preparation pass
  rather than creating a separate queue.
  Background preparation excludes published revoked or replaced Machines even
  when their retained access projection still says Manage/ready. The shared
  preparation owner also rejects an observed retired row before custodian
  conversion or recipient census. Historical display reads are unchanged;
  current Machines still retry unavailable recipient preparation through the
  existing invalidation lifecycle.
- Encoded Machine metadata/state writers carry `expectedDataEncryptionKey` with
  their expected content revision. `keyBasis` projects that owner-envelope identity
  separately from the caller-openable `dataEncryptionKey` recipient wrapping.
  A retired-envelope writer fails even with current content revisions. Ordinary
  update carriers project committed basis revisions; conversion also changes the
  opening envelope. Only affected Machine caches and contexts retire. Results begun
  under a retired context cannot install it again; an already-issued RPC retains
  its captured reply codec without effect replay or a universal process drain.
  Exact Machine reads may admit that context before the fleet store hydrates its
  presence-only row. Socket hints compare with the encryption owner's admitted
  context, using stored facts only when none exists. An unchanged hint retains
  the cipher. Omitted patch fields retain that admitted envelope, owner basis,
  mode and access; explicitly malformed, null or changed fields do not. A changed
  key, mode or access context still retires it through the
  same encryption owner before content can be reused.
- A malformed or unopenable present Machine envelope fails closed. UI hydration locks
  the Machine and retires its previous cipher and decrypted Machine cache; a later
  valid envelope can hydrate it again. The CLI's
  `callExactMachineRpc` accepts `expectedEncryptionMode: 'e2ee'` captured from verified
  context. It rejects a substituted plain marker before payload emission and never
  follows Machine replacement redirects. Ordinary
  `callMachineRpc` retains its existing replacement behavior.
- In 0.3 development, `POST /v1/machines/read-batch` transports selected exact
  reads through the same access/opening owner as `GET /v1/machines/:id`, including
  ephemeral runners. Absence and unavailable access remain indistinguishable.
  This does not turn the ordinary persistent-Machine census into an exact lookup.
  UI readers share only pending parsed observations for the same captured
  Home/credential and demand; each borrower keeps its key/access/currentness
  checks. Fresh maintenance, custody and mutation-confirmation witnesses do not
  borrow an earlier ordinary read.
  Projection and Action-schema readers admit each borrower through the canonical
  Machine RPC owner before joining a server acquisition or reusing a retained
  declaration. Joins require the exact captured credentials, material, carrier,
  Machine context and question revision; a predecessor's successful admission
  cannot admit a replacement borrower. Each borrower can retire independently;
  only the final departure cancels the shared physical read.
- In 0.3 development, the normal Machine census can publish pending display shells
  before fresh keys open. Activity-ordered hydration uses the existing concurrency
  owner and releases the JavaScript thread between cohorts. After publishing
  shells, the same admission and hydration owner finishes currently online
  content before offline background cohorts, so those cohorts cannot hold its
  key or content batch; exact reads still await key admission.
  Retained opened content is re-admitted before reuse. Pending
  shells grant no decrypted-content or RPC authority. The
  Account encryption owner shares exact envelope openings within its captured
  Home/Account generation as described in [UI material-opening ownership](encryption-account.md#ui-material-opening-ownership-03-development).
  Each caller's currentness is rechecked before returning its result. Machine key, access and
  creator-trust admission still precede decrypted publication.
  An opted-in census may carry only the facts of a revoked Machine. Those
  rows do not admit a content key or supply recipient repair input. Visible
  historical labels open content through the exact reader. See
  [compact revoked Machine census rows](compatibility.md#compact-revoked-machine-census-rows-unreleased-03).
  A current scoped row with admitted content can qualify for exact execution while
  unrelated rows are still hydrating; whole-list settlement still joins all jobs.
  Retained display content awaiting newer versions does not carry that readiness.
  When the socket opens newer content under the same key/access context, list
  hydration can finish the other field and preserves each newer opened version.
  A newer key-basis hint keeps execution pending until its versions open; current
  opened display fields may finish independently. Content-only socket patches
  retain the unchanged capability projection rather than replacing its identity.
- Successful opening and the expected-mode check do not authenticate the provenance
  of a published scoped key, so scoped Machine-content keys for a Temporary computer
  carry their own signed binding. In current development source the creator seals the
  Runner runtime bootstrap and the Runner opens it with
  `openVerifiedRunnerRuntimeBootstrap` (`apps/cli/src/ephemeralRunner/runtimeBootstrap.ts`):
  the bootstrap must name the exact Home identity, activation, creator Account, Session,
  Machine, installation and launch-manifest commitment, its binding must equal the one
  the creator already reviewed, and `verifyRunnerMachineContentKeyBindingV1` must verify
  the `happier.ephemeral-runner.machine-content-key` payload — including the content-key
  fingerprint — against the creator's activation signing key. That activation key is the
  proof root: it is derived locally from this Runner's own activation package and
  recorded by the Home when the creator created the activation, never taken from a
  relayed field, so a DataKey-only or token-only creator needs no Account signing
  authority. Any mismatch zeroizes the key material and fails closed with
  `runner_runtime_bootstrap_binding_invalid`. The server verifies the same binding
  before review (`activationProgress.ts`) and before materialization
  (`materializeEphemeralRunner.ts`), and persists it as the Machine's
  `runnerContentKeyBinding`; a Plain endpoint must carry no binding at all. The feature
  remains unreleased, and its composed release checks do not make this implemented path
  absent.
- The creator seals the launch manifest and the runtime bootstrap to the Runner's
  installation X-Wing key (`packages/protocol/src/ephemeralRunner/sealedPacketV1.ts`).
  That key is in the claim, which the activation key signs, so the Home can't name
  another one. The box context is the whole claim payload and the step, so neither packet
  opens for another activation, installation or step. There is no classical form.
- Runner endpoint facts are sealed to the creating Account's signed current X-Wing
  recipient when available. The immutable activation binding selects the tagged
  X-Wing box or the retained classical bundle. The X-Wing context is the exact
  activation binding. Home admits the recipient from the same Account census used
  for resource envelopes. A rotated Account cannot create a classical activation.
- The protected Runner birth writes both the Session owner envelope and the Machine
  envelope to that Account's current signed recipient. The creator signs the two
  exact envelopes and reserved identities with the activation key. Home verifies
  this proof under the publication fence and writes the creator's owner tuple in
  the same transaction as the paired resources. The sealed Machine verifier fact
  follows the Account's admitted write policy. Readers open either Account frame
  and require the exact activation and Machine identities.
- Which branch a published Machine key takes is never decided by the Home's own `kind`.
  `resolvePublishedMachineDataEncryptionKeyV1` classifies a Machine as a Runner when the
  reader supplies a Home-independent `trustedMachineKind` — creator-device custody,
  resolved for *every* Machine by
  `apps/ui/sources/sync/domains/machines/runnerMachineContentKeyTrust.ts` rather than only
  for rows the Home labels a Runner — **or** when the row carries a
  `runnerContentKeyBinding` at all, the field the server writes only at Runner
  materialization. Either fact makes the released absent-envelope Account-key fallback
  unreachable, so relabelling a Runner `persistent`, or omitting `kind` entirely, fails
  closed instead of disclosing a Home-chosen key. A genuinely persistent Machine keeps
  both released behaviours. Every reader shares that one decision owner: UI Machine sync,
  the `new-machine` socket hint, the server-scoped exact-Machine RPC pool, the CLI daemon
  reader and the SDK. None of them keeps a local "is this a Runner?" rule of its own.
  The development UI awaits durable creator custody before selecting E2EE Machine
  semantics, including after a cold start. Failed or corrupt custody is unavailable,
  never cached absence; a later read can retry. The scoped RPC cache shares the
  published row and opened envelope, then verifies each caller's current trust through
  the same resolver, including callers joining an in-flight lookup. Unavailable
  resolution retires the previous Machine cipher and rejects with
  `MACHINE_ENCRYPTION_UNAVAILABLE` before socket creation or payload emission.
  A scoped call whose Home, Account and credential are exactly Sync's applied active
  runtime reads no row: it uses Sync's push-maintained Machine projection and cipher
  (`apiSocket.captureBoundMachineRpcContent`, the same selection and currentness as
  `apiSocket.machineRPC`) and re-asserts that binding immediately before emission. A
  locked projection (including a downgrade-pin lock or non-ready access) refuses with
  `MACHINE_ENCRYPTION_UNAVAILABLE` and never falls back to the row read; only an absent
  Machine, a Runner row or a key Sync has not opened reads the row. Secondary and
  scoped-only Homes read the row on each call. Only
  an explicitly resolved legacy Machine uses the released absent-envelope fallback.
- **Accepted residual (ruled 2026-09-23): a device that did not create the Runner inherits
  the released persistent-Machine trust level.** Such a device holds no device-local
  creator custody, so it supplies no `trustedMachineKind`; it can open the creator-sealed
  `runner_machine_content_key_verifier` fact with Account material, but that fact
  identifies nothing until a binding names it. If a malicious Home strips **both** `kind`
  and `runnerContentKeyBinding` from the row, that device sees an ordinary persistent
  Machine and accepts an envelope the Home sealed to the Account content public key it
  already publishes. The root cause is not Runner-specific: released
  `encryptedDataKeyEnvelopeFormatV1` is one version byte plus a box bundle around exactly
  one 32-byte key, with **no AAD and no `machineId`**, so nothing inside an opened
  envelope says which Machine it was written for. Every Account-sealed per-Machine key has
  this property. Blast radius: that one device would read and write that Machine's content
  under a key the Home chose, which discloses what it sends for that Machine and lets the
  Home forge what it reads. It does not reach the Runner or the creating device — the
  Runner uses the key from its binding-verified bootstrap, the creating device classifies
  from its own custody, and the server verifies the same binding before review and
  materialization — so substituted key material cannot be laundered back into the
  Runner's own content. The SDK degrades further to Account sealing on such a row
  (denial of service, not disclosure), because its Runner path requires the row's kind.
  The settled Home-independent verifier fact does not close this: it travels only as
  `creatorVerifierFactCiphertext` on the same strippable `runnerContentKeyBinding`, so a
  Home that strips the binding strips the fact with it, and a non-creating device has no
  `trustedMachineKind` of its own. The only change that closes it is binding released
  `encryptedDataKeyEnvelopeFormatV1` to its `machineId` — a released-format change for
  every Machine, not a Runner change — and that is why the residual is accepted.
  (0.3 is a one-way upgrade, so old-writer erasure of a replicated map is not the
  reason.) This residual is only the doubly-stripped non-creating-device case; it does
  not cover Session→Runner correspondence for protected SDK requests, described next.
- A protected external Action can target that Runner. The API Token-authenticated
  `GET /v1/machines` bootstrap projection names a Runner Machine with its kind, winning
  installation, Account-sealed `dataEncryptionKey` envelope, that same
  `runnerContentKeyBinding` and the activation's persisted `runnerClaim`
  (`RunnerClaimV1`, the endpoint's activation-signed claim, which carries public keys
  and signatures only, never a credential); a persistent Machine keeps the released
  content-free projection. The SDK opens the envelope with its Account
  `{ type: 'dataKey', machineKey }` material and resolves the key through
  `resolvePublishedMachineDataEncryptionKeyV1`. The Home identity and creator Account
  come from the SDK's own locally pinned credential (`encryption.pins`). A `machine`
  target names the Machine directly. A `session` target selects the Runner only
  through its claim (`packages/sdk/src/machines.ts#resolveMachineProtectedActionMaterial`):
  the resolver opens the verifier fact, verifies the claim under that same activation
  signing key, and accepts the key only when the claim's `activationId`, `machineId`,
  `sessionId`, Home, creator Account and installation equal the verified binding, the
  selected row and the requested Session. The Machine-key binding signs no Session, so
  an authentic key for Runner B is not proof that B holds Session A; without this check
  a request for A sealed to B's key would be disclosed to B's key holder even though an
  honest B refuses the foreign Session before opening it. A Home that rewrites the claim
  breaks its signature; two rows claiming one Session fail closed; a Session no Runner
  claims keeps the released Account sealing, which a Runner cannot open (denial of
  service, not disclosure). The SDK then seals the V2 request with the resolved Runner
  content key. A substituted binding,
  verifier fact, envelope or Machine fails closed with `invalid_encrypted_envelope`;
  the SDK never downgrades a Runner target to plaintext or to Account-only sealing. The
  Runner opens the request with the same key it received in its verified bootstrap and
  executes only inside its own Session, so the Home relays bytes it cannot read in either
  direction.
  An endpoint that serves no bootstrap projection at all — a daemon-hosted Action API —
  keeps the released Account sealing, which discloses nothing and simply cannot be
  opened by a Runner.
- Plain Machines carry base64-encoded `{ t:'plain', v }` metadata/state and use the
  corresponding plain marker in `dataEncryptionKey`.
- Machine RPC uses the persisted Machine row mode. Token-only callers never enter the
  account-cipher path.
- Used in:
  - `POST /v1/machines`
  - WebSocket `machine-update-metadata` / `machine-update-state`
  - `update-machine` events

## Personal Machine Pool administration (0.3 development)

Personal Machine Pool names and optional descriptions follow the [private-label
contract](encryption-account.md#private-labels-and-server-readable-exceptions-03-development). New labels
for an E2EE Account are sealed for that Account. Plain Accounts write plain
envelopes, and pre-envelope labels remain readable until an ordinary save. The Home
can read member Machine IDs, priority tiers, enabled bits, revisions, timestamps,
and the availability projection to validate membership, apply optimistic
concurrency, observe generic Machine presence, and resolve an exact Machine.

That boundary does not change Machine or Session content encryption. Pool membership
does not disclose encrypted Machine metadata or daemon state, grant Machine RPC or
Session access, carry credentials, or widen Account authority. After selection, the
client binds the returned Machine ID to its captured Home and the existing exact
Machine and Session encryption checks apply.

Pool change notifications preserve that boundary: `AccountChange` carries only the
Pool ID as an invalidation, and an authenticated client rereads the definition from
the same Home. The optional Session `placementOrigin` carries only the Pool ID. Pool
names, descriptions, member IDs, tiers, availability observations, request keys, and
candidate lists are never copied into shared Session content as placement metadata.

A personal Machine Pool also has no relationship to a Connected Service Pool. The
latter selects a credential source; the former selects an execution location. Pool
membership grants neither credential access nor broker authority. Current development
source can use a personal Machine Pool as a Team credential resource's broker
location, but the Pool is resolved server-side to one source-eligible exact Machine.
Only a content-free eligibility result crosses the daemon RPC boundary; source
settings, credentials, endpoint material, and the private Pool roster do not become
recipient-visible. The exact Machine then uses the existing encrypted carrier and
resource admission path.

## Own-Machine Session key birth (unreleased 0.3)

The protected layout-1 birth path generates a fresh Session DEK before Home
allocates a Session id. The constructor places the Session-purpose SELF envelope
in the existing `dataEncryptionKey` field. The existing Session launch header
carries the exact Machine and installation ids. Home checks the current Account
X-Wing binding and the selected own Machine's durable content-root upgrade in the
birth transaction, including the installation X-Wing key when registered. A
stale or unready installation returns
`session-content-root-upgrade-pending` before a new Session is written. A
scoped start on another person's Machine also stores the starting person's SELF
envelope, without this check: that installation opens its own sealed copy of the
Session key and never the person's envelope. Rejoining
reads the existing owner envelope and preserves its key. When an authenticated
creation response echoes the submitted envelope, the creator reuses the key it
just generated. If the returned envelope differs, the creator opens it. The
attaching daemon reuses the verified launch response for its initial Session
snapshot. A protected birth can publish initial Team and Group grants or name a
primary Team in that transaction. For a direct Account grant, the creator reads
that eligible recipient's signed current binding before birth and seals the
Session DEK as OTHER. Home rechecks eligibility and the binding fingerprint in
the birth transaction. A changed binding refuses the whole birth with
`recipient_changed`, so the creator can prepare again. A new owner envelope for
an enrolled Account uses the current format even while the Account blob write
stamp is unset.

A managed Session with a PQ-enrolled owner seals its fresh DEK to the
owner's verified current Account recipient as OTHER before Home allocates
the Session id. The committing installation signs the request body, including
the recipient fingerprint. The resource-bound or in-place controller signs
when it commits the birth, and the enrolled guest signs when it commits. Home
checks that installation against the managed allocation and compares the
fingerprint with the current Account binding before storing the Session and
its owner envelope in one transaction. Rejoins preserve the committed
envelope. The CLI's one Account envelope reader opens this OTHER envelope with
the local content root, so resume, attach, memory, Fork, replay and Session
lists read a managed Session like any other. Bootstrap credentials remain
subject to the existing shared admission gates. Plain and unenrolled births use their existing formats.

For an enrolled Account, a signed-in CLI requester seals an own-Machine Session
DEK as SELF with its current local content root. Home supplies the signed
Account binding, which the requester verifies against that root before sealing.
Home uses the same installation admission to decide Machine readiness for both
the app and CLI requester.

This covers an ordinary CLI start, a replay Fork, Continue with replay, a start
with another Session's context, and an external Session link. Home checks the
Account recipient admission inside the birth transaction. It refuses a missing or
predecessor owner envelope with `metadata_privacy_upgrade_required` on new
encrypted Sessions for enrolled Accounts. Existing Session tags keep their
committed envelopes when clients rejoin them, including when a CLI reopens an
archived external link with a predecessor credential before recovery rotation.

A Session that names no computer, such as Voice history or another hosted
system Session, is opened only by the owner's own devices. Once the Account
enrolls, the app verifies the current local content root and seals the DEK as
SELF. Home requires the enrolled Account recipient admission and confirms that
the request names no computer, including through a launch header, a signed,
restricted, managed or Cloud Machine birth, or a Discussion launch. Requests
that name a computer still require the launch-Machine admission. An unready
installation returns `session-content-root-upgrade-pending`. Before Account
enrollment these hosted Sessions use the predecessor envelope.

For browser-prepared onboarding, the existing private Pending admission has an
`own_content_root_v1` descriptor carrying only the installation id. The admitted
own Machine opens the Session DEK with its local content root. The descriptor
contains no key material and is available only through the existing installed
Pending admission. Home rejects the predecessor startup bootstrap for an existing
SELF owner tuple.

After the Account write policy switches, ordinary layout-1 birth and private metadata
updates use the current Account root for the owner metadata and owner display
envelopes. Each operation uses its existing scoped Account currentness. The layout-1
reader shares the admitted Account material across its finite batch, while shared
projections remain under the Session key and require no Account proof per row.

## Terminal pairing authentication

Terminal pairing v3 and both Home QR v2 display directions protect Account content material with
the 32-byte secret shared through the QR code or deep link. The requester retains the secret only
in private pairing state. The relay sees neither that secret nor the derived encryption key.

Both flows derive an XSalsa20-Poly1305 key with HMAC-SHA-256 over a length-delimited transcript.
The transcript binds the suite, direction, receiver public key, and validity window. For terminal
pairing, the receiver public key also identifies the request at the relay. Home QR additionally binds
the pair ID and Home identity. Each seal uses a fresh random nonce. A recorded response stays
confidential if the receiver's X25519 private key is later recovered and the pairing secret stays
private. The envelope header identifies the root-bearing `HPV4` format. Its key derivation
uses the `happier/pairing/provisioning/xsalsa20-poly1305/v2` domain. The encrypted content profile is a one-byte marker followed by the 32-byte legacy
content scalar and the 32-byte Account content root. The requester stores the two keys together
in the existing Home credential. Plain Accounts use a one-byte token-only marker. A content-only
device whose credential predates the root must re-link from a trusted device with current custody.
Account Security and Account Devices both open the same re-link flow for the exact
Home and signed-in Account.

Current pairing clients distinguish unsupported envelope formats, failures to authenticate the
pairing transcript, and expired provisioning responses. When an approving CLI has a
pre-upgrade data-key credential without the content root, it reports `re_link_required`
and records that outcome on the bound Home pairing. The waiting requester sees the same
outcome. The embedded QR scanner offers a fresh scan. Finish the security upgrade in the
Happier app or sign the CLI in with the recovery key before requesting a fresh pairing code.
`auth request --json` persists the terminal's complete private pairing context for `auth wait`.
An in-flight request using the retired format needs a fresh pairing link.

The 0.3 Home QR and Account Directory X-Wing token writers are prepared
behind the shared Account Activation selector. The existing X25519 token box
remains the fresh writer while that selector is off. Activation selects the
variable-length X-Wing draft-11 OTHER envelope (tag `0x02`) for ordinary Home
bearer tokens. Both Plain and E2EE Accounts use a fresh requester key per
exchange. The existing out-of-band provisioning envelope keeps its 32-byte
X25519 recipient and its existing content material.

Home QR binds the full requester key into the existing pairing proof and uses
its SHA-256 commitment in requester-displayed invites. The Home only returns an
authorized response after checking the exact Home, pair ID and requester key.
That response carries the Home Account ID independently of the ciphertext.
The `qr-token` envelope contains the raw UTF-8 token and binds the Home,
Account, pair ID and Home-to-requester direction.

The Account Service signs the requester's full key in its Home login assertion.
The destination Home returns the linked Home Account ID with the approval
receipt and redemption result. A resumed requester checks that both agree.
The `home-directory-approval` envelope contains only the JSON `{ token }`
payload and binds the Home, Account and direction to the approval ID. An
exchange that the Home admits without interactive approval binds the signed
assertion signature as its exchange ID. QR `tokenEncrypted` uses padded base64.
Directory `sealedHomeTokenBase64Url` uses unpadded base64url. The pairing row
stores the full requester key, and MySQL widens that field to `TEXT`. The
Account auth request lookup keeps its 64-character index width by indexing the
full requester key's SHA-256 digest.

The authenticated pairing record or Directory approval binds the recipient
profile for an admitted exchange. When the activation selector changes,
requests that lack that admission use the fresh profile. The release claim
requires composed QR and Directory exchanges over the loaded public Home
transport.

The development UI preserves a terminal request across sign-in before an Account scope exists,
then binds it to the matching hydrated Account without renewing its expiry. Web pre-auth custody
uses tab-local session storage; native custody uses the existing pending-terminal storage owner.
Both platform adapters delegate claim, cancellation, and migration decisions to that owner.

V4 terminal links carry a Home descriptor while retaining v3 sealed provisioning. The descriptor's
Home identity and canonical URL remain the request target; the UI must never substitute the active
Home when a different loopback target is rejected by URL-selection policy. It retains the
target-bound request and reports the unavailable path instead of opening sign-in for the wrong Home.
First-time authentication to a different Iroh-only Home is not completed by this continuation fix:
it still requires descriptor-aware authentication-entry transport integration. Post-auth descriptor
approval does not establish that pre-auth capability.
The optional `machineName` in a V4 link is display text from the link's author, used to title the approval
screen. It identifies no Machine and takes no part in authorization.

Native-app QR pairing provides relay-independent authentication
because the secret travels camera-to-app. Web pairing cannot make the same guarantee against a
hostile self-hosted relay: that relay also serves the JavaScript which receives the secret, so the
web flow necessarily trusts its web origin.

The terminal-v3 provisioning union has one semantic owner and admits these material results:

- `tokenOnly` carries no Account E2EE material. The claim endpoint independently returns the new
  terminal bearer under claim-secret authorization, and the terminal persists a token-only
  credential without fabricating a secret.
- `dataKey` carries the exact 32-byte Account content private key. A data-key credential is validated
  against its own public key before sealing; a legacy recovery-secret credential derives the same
  content private key through the protocol derivation owner rather than a second formula. The
  terminal persists the data-key fields without collapsing them into a legacy secret.
- After recovery rotation, `rotatedContent` carries only the new 32-byte Account content root and
  the original 32-byte recovery locator. The Home checks the current Account binding when it
  accepts and when it releases this pairing response. The terminal persists the current root and
  locator after comparing them to authenticated Home currentness. The signed Machine
  acknowledgement verifies the exact current installation. Predecessor keys remain in the
  explicit recovery-history operation. Ordinary CLI Settings use current Account custody for
  both the outer Settings envelope and nested Saved Secrets. Warm reuse requires the exact
  custody and Account revision; refreshed bearers for the same custody can continue to share it.
  Historical Settings normalization can open retained snapshots through authenticated recovery
  history. Requester Action admission on such a daemon proves custody by matching the current root to
  `rotatedContentKeyFingerprint` through the canonical Account storage owner
  (`resolveCliAccountContentStorageForIdentity`). The stable predecessor `contentKeyFingerprint`
  plays no part, and the requester's Project rows open with the admitted root. Profile migrations,
  Account catalog writes, and Connected Account credential updates seal under the Home-admitted
  write rule.

The approver's persisted credential shape is the material authority: a keyed credential — data-key or
legacy recovery secret — yields `dataKey`, and a token-only credential yields `tokenOnly`. A requester
capability such as `supportsTokenOnly` is admission only: it may refuse an unsupported result but can
never choose or downgrade the material. Existing Account recovery credentials remain readable at their
own storage boundary, and terminal pairing still neither reads nor writes a raw or unbound legacy
response.

In 0.3 development, recovery-key login can acknowledge the content-root upgrade
after registering the same installation. It binds the current sign-in, Home and
installation to the recovery proof while the entered key is still in memory.
The Home verifies the current recovery-key signature before making that exact
Machine's slot ready.

For an admitted Plain Account, terminal approval requires the target Home’s Plain storage
feature (`encryption.plaintextStorage`); `e2ee.keylessAccounts` governs keyless Account
creation only, and the Home’s `evaluateProvisioningResponsePolicy` remains the admission
authority for `tokenOnly` terminal responses. If `encryption.plaintextStorage` is disabled,
the approver returns `plain_pairing_disabled` before issuance.
