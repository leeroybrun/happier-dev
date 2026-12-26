# Encryption and Data Encoding

This document details how plaintext and E2EE account/session data is represented, how
encrypted blobs are structured, and how those values map onto protocol fields. It is
based on the canonical mode-aware domain owners, `apps/cli/src/api/encryption.ts`, and
the server routes that accept/emit these values.

For transport and event shapes, see `protocol.md`. For HTTP endpoints, see `api.md`.

## References by area

- [Account Encryption and Private Data](encryption-account.md)
- [Encryption Keys, Credentials and Recovery](encryption-keys.md)
- [Machine and Installation Encryption](encryption-machines.md)
- [Session and Transcript Encryption](encryption-sessions.md)
- [Shared Resource Encryption and Key Delivery](encryption-sharing.md)
- [Encryption Transport and Wire Formats](encryption-wire.md)
- [Server At-Rest Sealing](encryption-server.md)

## Authorship of saved executable content

Automatic execution of personal E2EE saved Workflows, Machine Presets and
Deployment Environments requires a SELF data-key envelope that opens under the
Account’s current content root or a verified predecessor root. The opened
content must match the requested kind and identity. The content is proven, the
name of who saved it isn't. Finish updating the device
if it lacks the content root. If proof is missing, open and save the Preset
once, copy the Workflow using **Copy to → Yours** and use the copy, or create
the Environment again. The creating device chooses the Environment ID
before sealing the header. Older clients may omit the ID at creation.

Root-holding writers use SELF for new personal content and new hosted plugin
UI archives. Turning encryption on also uses SELF for the owner’s existing
personal Workflows, Machine Presets and Deployment Environments. A paired
device without the content root continues to use its existing seal. Plain
Accounts and starts initiated by a person retain their
existing admission paths. Released 0.2 Automations retain their existing
migration and admission. Foreign and Team items retain their shared admission
path.

A SELF copy proves the author only when it opened with the key purpose of the
kind in the item's decrypted header (`resolveArtifactDataKeyPurposeV1`): Reviews
use `review`, plugin archives `plugin-archive`, Account Notices `account-notice`
and every other Artifact `artifact`. Older Reviews and archives sealed for
`artifact` still open but carry no authorship, so such a Review's key isn't lent
to another person's computer and such an archive has to be published again.

A saved Trigger keeps the chosen Machine Preset and its owner in its encrypted
context. Before a scheduled or event start acquires a computer, the controller
opens that context and requires the same Preset from the same owner. If an
older Trigger has no saved owner, open the Trigger and save it. A webhook
delivery has no Trigger, so it can only use a Preset the Account itself owns.

A preview enrollment keeps its template Environment and that Environment's owner
the same way. The computer compares both before it opens the Environment, when
the preview starts and again when it is created, and accepts only content
encrypted by the Account. The pull request watcher uses only the Environment
named in its own encrypted definition; turning encryption on copies it there. If
an older enrollment has no saved owner, open the Environment and change a
Previews setting, for example turn Previews off and on.

Hosted plugin loading also requires an authenticated SELF envelope for E2EE
and compares the opened archive kind and logical graph ID with the selected
link. An older genuine version of an item can be shown again.

## What encryption does not cover

These limits are known and accepted for 0.3. Feature pages describe their own
details; this list is the overview.

- **Bots that receive chat messages by webhook trust the Home to check the sender**,
  while a computer that polls gets the sender directly from the chat service.
- **Team membership comes from the Home.** An owner's sealed share record names
  the people and Teams they chose. Who belongs to a named Team is the Home's
  answer. The same is true for the current keys of a person who was named.
- **Which Team owns a Project is the Home's answer when a Session or Review starts there.**
  The author's device puts that Team into the encrypted content, and its key then goes to
  everybody the Home lists for it. A dishonest Home could name a Team at that moment, also for
  a personal Project, and list readers nobody chose. It can't change the Project or Team named
  in a Review later. See [Encryption for sharing](encryption-sharing.md).
- **An older genuine record or request can be repeated.** The content is
  authentic, but encryption alone does not prove that it is the newest one.
- **A Session key from an older version does not prove its origin.** Sessions
  from 0.2, and Sessions from before a key replacement, may have a key that
  anybody with the Account's public key could have made. A message that a
  person or their Agent sends into such a Session is still encrypted with it.
- **A key that was handed out cannot be called back.** Removing a person stops
  new access. What they could already open may have been copied.
- **A withdrawal takes effect through the Home.** When you revoke an API token or
  narrow its rules, a Home that ignores this can keep passing on that token's calls
  within the rules you signed before, until the token's end date if it has one.
- **Items from before a key replacement keep their authorship.** They stay
  usable, so the older key still counts for them. It no longer signs in.
  Somebody who holds the older key and also controls the Home could present
  their own content as such an item.
- **Which computers belong to somebody else is the Home's answer.** When the
  Home says that a computer belongs to another person, it also vouches for that
  computer's key. This applies to Workspace steps, and to Actions and Sessions
  sent there, including a first message.
- **A person you share a computer with is known through the Home.** The Home
  signs that person in. A dishonest Home could act on the shared computer under
  the name of a person you chose, within the access you gave them.
  On a computer added as Restricted, the Home alone says which of the people you
  chose starts something there.
- **What your Agents may do on somebody else's computer arrives on the Home's
  word, like the start itself.** With an encrypted Account your own device sends
  your Action choices there. A dishonest Home could loosen them on that
  computer, never on your own computers. The same holds for the setup steps of a
  repository that you agreed to: a dishonest Home could make that computer run
  other steps for you there.
- **The owner of somebody else's computer can read the prompts and memory your Session
  uses there.** Your own device opens them and sends their text with the start, sealed
  to that computer. The Home can't read it. Memory stays out when it is off for the
  Session. The documents and the design system of the Project you start in go the same way,
  also a Team's, as far as you may open them.
- **The owner of somebody else's computer can also read the settings and secrets of the Project
  your Session works in there.** Your device sends that one Project's setup, with the values of your
  own secrets it uses, sealed to that computer in the Session's `startProject` grant. A secret
  somebody else shared with you goes only to a computer of the person who shared it, or of a member of the
  Team it is shared with. If the App or CLI can't read who is in that Team, the secret stays out. The App sends the newest state at each reopening;
  a wake from the CLI uses the state of the last App opening.
- **The services a Project declares, on somebody else's computer.** The Home can see their
  names and whether they run, not their commands.
- **Which triggers are renewed after you replace a cloud key is the Home's answer.** With
  "Allow" on for encrypted Workflows, the App saves again every trigger the Home lists as
  held by Happier for that key, so a dishonest Home could have a trigger of your own saved
  Workflow renewed that you never made.
- **Computers a Home creates.** When a Home creates a hosted computer (not
  offered yet), it can prepare that computer's first key itself. Use a computer you connected yourself when the Home must not be
  able to read its private data.
- **A Run's key proves who made the Run, not every line in it.** Somebody who
  received the key of a shared Run and also controls the Home could present
  their own content under that Run.
- **Turning encryption on takes over waiting Runs.** They come from the Home as
  it stored them before, and become the Account's own at that moment.
- **Sharing a Run includes its steps.** The recipient gets the keys of the
  Sessions the Run's steps created.
- **An item last saved with 0.2 can leave people waiting.** An encrypted Artifact says
  inside itself which item it is, and its key goes to somebody else only after that
  check. 0.2 doesn't write this. Sharing or placing such an item with 0.3 adds it first.
  A later save with 0.2 may drop it again. Whoever is added after that, such as a new Team
  member, waits until the item is saved or shared with 0.3. At the first share of such an
  item, the Home can put another of your items that has no name yet in its place.
- **In your own folder, only the people you chose get the key.** When you put an item into
  your folder or move a folder there, a person or Team needs a share you made yourself.
  Somebody else can be listed there too, because an admin of your folder shared it with them
  or because you shared it through a token. The App and the CLI name them as waiting. Share
  the item itself with them and they can open it at once. Changing their role on the folder
  also counts as your share; the key then follows when your App or CLI next opens the item.
- **Whose folder it is stays the Home's answer.** If the Home says that the new folder, or one
  above it, belongs to somebody else, everybody it lists as gaining access gets the key of what
  you put in, and you see their names. That is so even if the folder is really yours. The Home
  also says that another person's item is in a folder you share. The people
  you share that folder with then get that item's key too. Folder names also come from the
  Home. It could show one of your folders under the name of another.
- **A Team that joins through somebody else's folder is a snapshot.** When you put a document
  into another person's folder that is shared with a Team, today's members get the key.
  Somebody who joins the Team later can't open the document until you share the document
  itself with the Team.
- **A Task's owner gives its key to later members.** Somebody who joins a Team after a Task
  was shared with it can open the Task once its owner's App has been open again. If another
  person shared the Task on, later members wait until somebody who can share it sends the keys
  again. For such a Task, whose it is stays the Home's answer.
- **The person who shared a Discussion gives its key to later members.** Somebody who joins a
  Team after a Discussion was shared with it can open the Discussion once the person who shared
  it has opened it again. After an owner transfer, or when an admin who shared it leaves, later
  members wait until somebody who can share it shares it once more. At the first share of a
  Discussion whose title doesn't say yet which one it is, such as a review through a link, the
  Home can put another of your Discussions without such a title in its place.
- **Whoever can open a Document reads its comments.** A comment on an encrypted Document or
  Design is sealed with the item's own key, so its readers can open the comments, also those from
  before they had access. The comments are protected as the item's own text is, no more. Two
  changes leave earlier comments behind. After the owner of the item turns encryption off, or off
  and on again, people who weren't named with an earlier comment by somebody else can no longer
  read it. After you turn encryption on, your earlier comments on somebody else's item stay
  readable for the people who could open it then, not for those who join later; your comments on
  your own items stay readable for later readers too. A comment on a Document or Design without
  encryption reaches only the people you name with it.
- **The owner of a plugin's item gives its key to later members.** Somebody who joins a Team
  after you shared a saved query or a connection with it can open the item once your App or CLI
  has opened it again or listed the Team's items. At the first share, the Home could put another
  of your unshared items from the same Collection in its place. The fields a plugin declares
  readable for the Home aren't protected by the item's encryption.
- **Turning encryption on takes over what is stored.** Everything the Home had
  stored for the Account until then is encrypted as the person's own content.
- **Whether an item belongs to a Team is the Home's answer.** Automatic
  deploys follow that answer each time. Only two steps compare it with the owner
  that was saved: reading a preview's template, and choosing its preview.
- **Operational facts stay visible.** The Home sees ids, times, sizes and
  states it needs to route work, including an Agent's own conversation id in
  diagnostics. In 0.2, remote diagnostics enabled by the person could include
  the native Agent resume ID used to verify an older Session.
- **A waiting message starts a stopped Session only when it is the owner's.** On
  an encrypted Account the Session's own computer opens the message before it
  starts the Agent. One of these must hold:
  - The Account made the Session key itself, and from metadata layout 1 on its
    owner metadata names this Session. A missing or failed proof does not matter
    then, because the folder, model or permission mode can change while the
    message waits. Such a key never belongs to layout 0, so a Session the Home
    presents that way is held.
  - The message carries the sender's Account proof. Anyone who knows the
    Account's public key can seal the other kinds of Session key, and a Home can
    write into a Plain Session, so both need it. The proof covers the message,
    its id, the Session, the computer, the folder, the Agent, the model and the
    permission mode. If one of them changes, the message is held.
    In an older Plain Session (metadata layout 0), the App confirms the folder
    and permission mode the Home showed it when the person pressed Send.
  - For an encrypted Session in metadata layout 0, where ids and messages share
    one key, the exact conversation in the Agent's local files also counts.

  The App, the CLI and a full API token opened with the Account's key on this
  computer attach the proof, also to messages written offline. A 0.2 client,
  a guest, an embed, a Follow, and a keyless API token cannot. For a limited token
  (see [Limited API tokens on an encrypted Account](#limited-api-tokens-on-an-encrypted-account))
  the computer that checked its call attaches the proof. Where
  the proof is needed, their message is held: the owner sees it waiting and can
  press **Send now**. The App then asks a reachable computer for the start
  itself, with the owner's Account proof on that request, and the message needs
  none. Workflows and Automations start the Session themselves, so their
  messages are normally not held.

  A computer that comes from 0.2 receives the Account key once the person opens
  a 0.3 App. Until then it starts none of the owner's stopped Sessions for a
  waiting message, also with a proof: the message keeps waiting, and the
  computer looks again as soon as it has the key.
- **Follow starts a stopped Session by the same rule.** On an encrypted Account
  nobody presses anything for a Follow wake, and it carries no Account proof. So
  only the first and the third point above can start the Session, and a Plain
  Session stays stopped. This proves that the Session is real, not that somebody
  follows it: the Home can still cause a wake of a genuine Session. Without that
  evidence a followed message keeps waiting. It can start the Session later once
  the evidence is there, and the owner can start it at any time.
- **A returned answer needs that evidence before it is sealed.** An answer
  carries another Session's text. When the asking Session is stopped, the
  computer checks the same evidence first and otherwise seals nothing: the
  answer stays open and is offered again later. A Session the Home reports as
  running still gets its answer.

### Limited API tokens on an encrypted Account

This is 0.3 development behaviour. A limited token carries no Account key. The
person's own computer accepts its call because two things travel sealed inside it,
and the Home can make neither.

**The person's statement.** It is version 2 of the record that already gives an
Embed key its reading address (`packages/protocol/src/embed/embedSessionRecipientBindingV2.ts`),
stored in the same place on the token. It names the Home, the Account, the token,
the token's two public keys, what the token may do, its end date and the person's
computers with their public keys. A key derived from the Account's own secret signs
it, so only a device that holds this secret can write one. The App writes it when
the person creates the token. The App, or a CLI signed in with that secret, writes
it again when the token's rules change. The App also does so when the person's
confirmed computers change.

The Home's copy of the rules is never the source of a new statement. The App opens
an edit with the rules the person signed last, and won't save when it can't read
them. When the token uses an approval profile, the Actions come from the profile as
its owner opens it (`resolveOwnApiTokenGrantV1` in
`packages/protocol/src/auth/apiTokenGrant.ts`). The Home gives a token its
profile's new rules without a new statement, so the token's calls are refused until
the person opens the token and saves it again, or applies the profile again from the
App or CLI.

An Embed has the same statement. Its rules carry `followsApprovalSettings`, because
nobody picked an Embed's Actions one by one and the approval settings still ask. Embeds
made before this version keep version 1 of the record, which signs no rules. They show
Sessions, but can't start one.

**A token made by another token.** The person signs nothing for it. Its maker does, with
its own proof key: which token it is, what it may do, until when, and the new token's
public keys (`packages/protocol/src/auth/apiTokenChildStatementV1.ts`). The new token's
calls carry both statements. The computer checks the person's statement, then the
maker's, then the call, all in `openLimitedApiTokenRequestV1`. The new rules can't go
beyond the maker's. There is one level: a token made this way can't make another. When
the Home applies other rules than the maker signed, the call is refused, and the answer
is to make a new token. An Embed makes one for each visitor. The visitor's page receives
the secret sealed to its own key, and the Embed receives the key of a chat the visitor
starts. A script's own new token receives its keys itself.

**The token's proof.** The Home sees the first part of a token on every call, so
nothing may be derived from that part. The second part (`wrappingSecret`) is never
sent. A signing key derived from it signs each call: Home, Account, token, Action,
input, target, request id and time.

The caller seals the call for the computers in the statement. For a Session it adds
that Session's key. The computer
(`openOwnLimitedTokenRequest` in `apps/cli/src/daemon/sessionEncryption/ownMachineAccountKeys.ts`)
then checks, in one place:

- its own Account's key signed the statement, for this Home, Account, token and
  computer, and the end date has not passed;
- the token signed exactly this call;
- the statement allows the Action, target, model and permission mode, and equals
  the rules the Home reports. If the two differ, the answer asks the person to open
  the token in Happier and save it again;
- for a call addressed to a Session, the key that came with it is the one the Account
  itself made for that Session. A call addressed to the computer can name a Session in
  its input without that key; it then reaches no content, only Actions such as Stop
  that the statement allows.

A token that names Workflows starts exactly those (`workflow.trigger.run_now`). The
statement carries their ids, so a Workflow the Home adds to its own copy is refused.
The computer then runs the Workflow as it runs any other of its owner's.

`workflow.run.start` works for a saved, bundled or repository Workflow, and the ids
above don't limit it. The computer opens the Workflow and seals the Run with its own
sign-in. A definition the token sends itself is refused. The steps of an accepted Run
need no further proof, also for a full-access token: the computer opens only Runs that
were made with the Account's keys.

The call then runs without the Account's keys. Only creating a new Session, starting
such a Workflow, proving a message so that it can wake a stopped Session, and a
background Run without a Session use the computer's own sign-in. The token's model and permission limits apply to that
Run too. A Session its person stopped stays stopped, and the caller is told so. A start
that names a managing Session or a discussion is
refused, because those bring in documents only the Account's keys open. A creation key
belongs to the token that used it. Afterwards the computer seals the Session key for the token,
so the token can use the Session it started. For a Session the person chose, the App
delivers the key. Permission prompts and approvals are unchanged.

Not covered:

- The end date is the only limit a Home cannot lift. A Home that ignores a
  revocation, or keeps an older set of rules, can let the token go on until then.
- A Home can deliver a genuine call again, without a time limit. The computer doesn't
  check the request's time.
- The Home says which stored key belongs to which Session. A dishonest Home that
  works together with the token's holder can hand out the key of another of your
  Sessions.
- An Agent in a Session the token started works with the owner's own access on that
  computer.
- The Ed25519 signatures are not post-quantum. The sealed keys follow the rules
  for [key envelopes](#key-ownership).
- After the person replaces the recovery key, every statement ends. Create new
  limited tokens.
- A token that makes another one, or an Embed, vouches that a Session it names runs on
  this computer. The caller must still hold that Session's key.
- Reviews, deploys and a list of an Embed's Sessions keep their earlier refusal.
- Tokens created before this version have no second part. They keep their earlier
  behaviour, and the refusal says to create a new token.

## Account-mode invariant

A plaintext Account operates without client E2EE material:

- its ordinary token-only credential contains a bearer token but no private recovery secret,
  Account machine key, Account content key, or other Account data-encryption
  material;
- clients must not fabricate, derive, or require replacement Account material for a
  plain path;
- server-readable account data, settings, and secrets use explicit
  `{ t: 'plain', v }` content envelopes and remain protected by authentication,
  authorization, recipient projection, and TLS;
- optional server at-rest sealing uses separate server-owned infrastructure. It does
  not create or require client Account material and is not client E2EE;
- device-only secrets use a device-local key and are never uploaded or reused as an
  Account key.

In 0.3 development, a device may retain genuine keys after conversion to Plain
or explicitly restore them with Recovery Key authentication. The scoped Home
credential store retains that material with `custody: 'historical'`; it does not
activate E2EE or supply keys to Plain content paths. Restore and conversion read
the same stored credential. Re-enabling E2EE requires that material to match both
registered key fingerprints; missing or mismatched material fails closed with
`restore_required`. Restoring a key never creates replacement Account material.
An Account that has rotated its Recovery Key cannot currently re-enable E2EE
after converting to Plain. The downgrade Action review states this before
confirmation. If the Account is already Plain, the Home's prepare route returns
`rotated_e2ee_reenable_unavailable` only after verifying the retained rotation
binding. The client presents that reason without opening Recovery Key entry.
A Plain Account provisioned through a generated key (Welcome's "First time here")
already has the signing and content bindings that key registered. The provisioning
device keeps that genuine key with `custody: 'historical'` instead of discarding it,
so its later Plain → E2EE conversion proves the registered fingerprints. A device
without that material, such as one joined with token-only credentials, still fails
closed with `restore_required`.
If the device already pins genuine material for the same Account as active, an
implicit restore preserves that pin across credential kinds even when the Home reports Plain; mode admission
continues to refuse the unverified downgrade. Only an explicit custody write
bound to `expectedCredentials` can reclassify that pin as historical.

Persisted `Account.encryptionMode` is the sole Account-mode authority. Neither
`Account.publicKey === null` nor a non-null public key determines whether the Account
is plain or E2EE. Public verification anchors may be retained without granting
decryption capability or changing the persisted mode.

An Account persisted as E2EE must have the required signing and content public-key
bindings, and an E2EE value still requires real client E2EE material. Missing or
inconsistent bindings and unavailable material fail closed as a typed
locked/inconsistent/migration-required state while preserving the stored evidence.
They must never cause an E2EE Account or row to be reinterpreted as plain, create or
attach replacement keys, try plaintext after decryption fails, or return
empty/default content.

The development `GET /v1/account/encryption/currentness` response includes
`recipientEnvelopeReadiness`, projected by the server's
`deriveAccountRecipientEnvelopeReadinessFromRow` owner. It contains only
`{ status: 'available' }` or `{ status: 'unavailable', reason }`, never binding
material. Plain Accounts report `plain_account` even when they retain a valid
public binding. An E2EE signing anchor with both content-key binding fields absent
reports `encryption_setup_required`; partial or invalid bindings report
`encryption_inconsistent`. The latter two remain HTTP 400 `migration-required`
responses with no trusted currentness fields. Clients may consume that error's
readiness explanation for key-delivery UI, but must not treat it as successful
encryption-currentness admission. Missing or malformed readiness remains unknown,
not inferred from key presence. This endpoint is development-only; it is absent
from the inspected 0.2.11 stable/preview and current 0.2 predecessor contracts.

An unrestricted API token may read currentness for its own Account. The response
contains mode, versions, public fingerprints, and recipient readiness. It excludes
Account key material and encrypted content. Restricted API tokens receive HTTP 403
with `present_user_required`. Revoked tokens receive HTTP 401.

With PQC writers enabled, the same read can also return the signed current
X-Wing public recipient and its independently admitted Ed25519 public key for
the authenticated Account or terminal sign-in. Home resolves both from the
actor's Account. A client verifies the pair against its pinned Home and Account
before sealing a new resource data key. A writer requests `?recipient=seal` on
currentness or the private-label recipient census when preparing a new E2EE
envelope. The Home uses the existing authorization and response fields. For an
authorized seal read, missing enrollment reports `encryption_setup_required`
and an invalid or partial proof reports `encryption_inconsistent`. A failed read
remains an observation failure. Ordinary currentness reads continue to report
the underlying Account content-key readiness for callers that do not seal new
envelopes.

That verification does not decide the key for the caller's own Account. After a
recovery rotation the proof is `v: 2`, and the only signature it carries is the
ML-DSA possession signature by the key the proof itself names. Any Home can mint
one for a key it chose. A writer that seals to its own Account therefore goes
through `requireOwnAccountSealRecipientV1`: it seals only when the proof names the
X-Wing key derived from the device's local content root, and refuses otherwise.
The Home-supplied locator plays no part in that decision.
`sealResourceRecipientKeyEnvelopesV1` and the Saved Secret seal step take the sealing
Account as `actor` and apply this rule to its row themselves, also when an item is
shared for the first time.

A Machine acting for another person's Account holds none of that Account's private
keys, neither the content root nor an older content key. So the requester's own
device derives its Account X-Wing public key and puts it in the installation-sealed requester credentials
as `accountXWingPublicKey` (`encodeRequesterCredentials` in the CLI,
`serializeRequesterAccountCredentials` in the App). On the receiving Machine,
`readOwnAccountXWingPublicKey` returns that carried key, and the same
`requireOwnAccountSealRecipientV1` check applies: an Ask the Machine creates in the
requester's Account is sealed only when the Home's signed proof names that exact key.
An older admission without the public key gets
`requester_account_material_unavailable` with reason `requester_readmission_required`.
That requester can ask again from their own device. A token-only E2EE requester
still gets `approvals_not_supported`. Both refusals occur before any Artifact is written. The carried key is public. It
arrives in the same sealed request as the requester's sign-in, so the Home cannot
exchange it.

The Agent in that person's own Session can still run Actions on that same Machine,
such as a command. The Machine makes a new key for each request and seals it to its
own installation key. It opens the request only where it made it. Three kinds are
refused with `encryption_material_unavailable`, because only the person's own device
can do them: an Action on another Machine, one that needs the Account's private
data, and a Workflow start. The Machine can't read that Session's saved permission
mode, so a request the person allows runs in the mode in which the Agent asked.

That Agent can message the person's other Sessions on the same Machine. The Machine
opens such a Session with the key it already keeps to run it (`openOwnSessionHere`),
never with an Account key. A Session on another Machine stays out of reach, also for
a plain Account, and the refusal says to send the message from the App. A stopped
target starts, unless its person stopped it ([Pending delivery](pending-delivery.md)).

That Machine can't open the requester's Account rows either. For a Sync link it runs
for an encrypted person, their own device opens and writes those rows
(`prepareWorkspaceSyncRequestV1` in Protocol). The device writes the new link down
as off, seals the two folders and the link into the request as `workspaceSyncRows`,
and turns the link on, pauses it or removes it once the Machine confirmed. The field
exists only for create, replace, pause, resume, flush, Stop and retiring a Worker
copy, and only for an encrypted requester on another person's Machine. It proves no
permission. The Machine still admits the requester first, takes the rows only for the
link the request names and only with a folder of its own in them, and keeps them in
that link's private record. That lets the link run again after a daemon restart. A
record without rows leaves the link stopped until the person's device sends them.
Stop erases the record with its rows. A request without the rows, for example from an
Agent or a Workflow on that Machine, gets `workspace_sync_client_required` before
anything changes. When an answer is lost, the Account keeps the link as off, and
repeating the Action settles it. An earlier daemon refuses a private record that
holds rows, so after a downgrade that link stays stopped.

The other computer keeps the Home's signed permit for the link's target in the link's
private record, so the link runs again after a restart. When the target is the person's
own computer, it prepares its side only if it finds the same link and both folders in
the person's Account rows. A kept permit therefore can't bring back a link the person
stopped. When the target is a third person's computer, the computer that ran the link
ends it, not the receiving one. A paused link is held back by the computer that ran it
too, whoever the target belongs to. For a person with a plain Account, the record with
the permit stays on the other computer after Stop until its next daemon start; the
person's own target refuses it meanwhile. For an encrypted person the rows are opened with their key, so the word of the
Home or of the other computer isn't enough. A dishonest Home can bring back a link the person deleted, between
exactly the two folders it had. It can't make a new link or change a folder.

A person with Full access to both computers can look at a Sync conflict there, also when
the owners of the two computers have no access to each other. The look travels as that
person's own signed request, and the receiving computer admits them as when the link was
made. The request doesn't bind the file: while it is valid, the computer that sends it
chooses the path inside the link. The receiving computer serves only files the link syncs.

Settling that conflict travels the same way and writes. The receiving computer compares the
file and the chosen version with the signed request where it can read it. It can't read an
encrypted person's request or one confirmed as an approval; there it takes both from the
computer that sends. In every case it writes only a file the link syncs, only for this link
and these two folders, only while the person may manage both computers, and only if its own
file is still the version the person saw.

If the chosen version is on the other computer, the link's own computer fetches it with the
same signed request, because it holds no key of the person and can't call an encrypted
owner's computer in their name. The other computer hands out only a file this link syncs, in
the version the request names. No Account key travels.

The sign-in in those credentials depends on whose Machine receives them. The
person's own Machine gets the sign-in that started the work. For another person's
Machine, the App and the CLI first ask the Home for one, at
`POST /v1/account/sign-ins/other-computer`. The Home makes a `terminal` sign-in and
signs the Machine's id into it (`otherComputer`). Every renewal keeps that claim, and
`resolveEffectiveCredentialAuthority` (Protocol) leaves the sign-in at
`account_automation` for HTTP routes, sockets and local Session calls. If the Home
refuses, nothing starts and its reason is shown. The sender never sends its own
sign-in instead.

After a downgrade to Restricted, the same signed start can prove the retained
Session to its installation. The Home checks the current Account and its epoch,
the Restricted grant, and the original Session's committed placement. The ended
work sign-in stays retired. The installation can use the same scoped Session
routes as a Session that started under Restricted access.

In 0.3 development, when Full access returns after Restricted, the person's App learns it
through the Account change feed or when the signed-in App next opens. It renews a stopped
encrypted Session's work sign-in if messages were already waiting there. Resume
and sending another message use the same renewal. The App seals the scoped work
credential to the Session and installation and names its sign-in ID on the grant.

The Home checks that the ID is the Account's current sign-in for that Machine
before storing it with the grant. For the saved signed `session.spawn_new`
on that exact Session and installation, the Home can use the current grant's
sign-in when the original has ended. The signed request still supplies its
Account, epoch and access context. The accepted grant wakes the same waiting
input the Home already admitted. Withdrawing access removes the grant. Ending
the sign-in retires it and ends automatic renewal for that restoration.

On that Machine, and on no other, the Home takes this sign-in for the person's own
when it starts a Session or a Review: a step of the person's encrypted Workflow gets
its Session this way, and the accounts the person lent the Workflow go to that
Session with the start the Home signed.

An encrypted person's Roles, also those shared with them, travel with their
instructions in the same sealed box as that sign-in, because the other Machine can't
open the Account. `projectRequesterRolesV1` copies name,
instructions, Agent, model, effort and what the Role may do. A Role that uses a
library document, a plugin or a saved provider connection stays behind, and a Run
that needs it is refused with that reason. The box also says when the Roles couldn't
be read; then a Run with a Role is refused. A start that brings no sign-in brings only the
Role it runs as. The Machine keeps them only with that Session's or Workflow Run's
private start record.

For another person's Session that record also names the Role the start chose, with its
notes, so the Session starts again with it (`apps/cli/src/daemon/sessions/scopedSessionRole.ts`).
It takes a Role's text only from the person's own start. A change while the Session runs
removes the Role from the record, whoever sent it, because the call proves no more than
that its sender may write in the Session. What the start limits, such as writing files,
is kept beside it and is never read again from that text.

A start by the person's own API key goes the same way without a token. The Home checks
the key, then signs the start under that same sign-in row; the binding names the key in
`startedByApiTokenId`, which only says who started the Session. The Machine gets neither
the key nor a sign-in. Because the key's limits end at the Home, the Home refuses there a
key that limits models or permission modes, a start that needs an approval or a Before
rule, and a start whose choices only the person's own device can open or seal to that
Machine: a Preset or Role, a connected account, a Team credential or their own Provider (`apiTokenGuestStart.ts`). The person's own Account must be plain; an
encrypted one is refused before a Session exists. The owner's may be encrypted: their
sealed share record then decides, as for a start from the app.

No device of the person follows such a start, so the Home writes the Session's access-key
row for that Machine in the birth itself, with the check a device's own write meets
(`createSessionMachineAccessKeyInTx`). For every other start on another person's Machine
the person's own device writes that row.

The Home signs the first message of such a start too (`verifiedPresentSessionSpawnCreationTag`),
so the Machine can hand exactly that message to the new Session and no other. Its receipt
doesn't call the person present, because a key sent it.

Saved secrets such a start names (`secretReferenceOverlay`) are sealed by the Home too,
because it can read them in a plain Account. Only the person's own standalone secrets at
their current revision count; anything else is refused before the start. The Home puts
their ids and revisions into the binding it signs (`startSavedSecrets`). When the Machine
first asks for the Session's grants, the Home seals exactly those to its installation key
(`publishApiTokenStartSecretsInTx`) and stores them through the same `set` as a device's.
The Machine can't name a secret itself. If the key was revoked or a secret changed before
that first request, nothing is sealed. Connected accounts stay out: the Home has neither
every Agent's statement of what may leave a sign-in nor the code to renew it.

A Review an encrypted person runs on another person's Machine writes into their
encrypted Discussion there. The start, and each new round, is admitted like any other
background Run (`fullRequesterStart`), and the person's device puts the Discussion's
key in the same box as the sign-in, sealed to the Machine's X-Wing key only. The Home
learns nothing about the Review's content. Whoever's computer runs a Review can read that whole Discussion.

The Machine accepts the key only when the opened request is a Review of the Discussion
the box names. A new round names only its Run, so the Machine compares with its own
private record of that Run (`readReviewRunKeyRefusal`), never with an answer from the
Home; without that record the person starts a new Review. For a Review in a Session,
the daemon leaves the key in a private file beside that Session's sign-in only while
the Session reads and removes it. At the end of the call, the daemon removes any file
the Session left behind. The Run holds the key in memory until its round is written,
and the next round brings its own.

When the Review starts, the App seals the person's start choices in
`sealRunStartChoicesReceiptV1`, bound to their Home, Account, the target installation,
and the Run. The Workflow stores the opaque receipt with its accepted snapshot. When
the person starts a new round with unchanged reviewers, their App opens the receipt
for the original Run and Discussion and resolves those choices against their current
Saved Secrets and sign-ins. The new Run receives only the material needed for its start.

A Run the person starts in their Session there on an account they name, on the Agent's
own default, or with one of their own Agents, goes the same way
(`startsSessionRunOnPersonsAccountV1`), because that Machine can't open their Account. Their
device puts the account in the same box as the accounts of a background Run (`runSignIns`),
and an own Agent with its secrets beside it. An own Agent alone brings no account. The daemon
names the account in the request and keeps both, in memory, for the Runs of that one Session
(`keepSignInsForSessionRuns`). The Session's process asks the daemon for the Agent of exactly
its Run (`/connected-service-run/brought-agents`) before it opens it. A start without a
device, such as one by the Session's Agent, can only name an account or own Agent sent
before; the default, or another account, is refused with `connected_account_not_lent`.

For a Run in their own Session, a guest with Full access can choose a Saved Secret or
a Preset with a Saved Secret binding. The App seals the selected start environment for
that Machine in `runSignIns`. The daemon puts only
the matching environment in the same private handover it uses for a Review key. The
Session consumes it for that one request from the person. The Run registers the
selected values for transcript redaction before launching the Agent. Attached and
detached Runs retain the variable names and, if the Account can seal it, a receipt
scoped to the Home, Account, installation and Run.
When the person sends a new message with Resume from the App, the App opens the
receipt, reads the current values for that choice and seals them for the new request.
The receiving Run matches the returned receipt against the one it kept at start.
An Agent's own message cannot bring the values. If the receipt or a required value
is unavailable, Resume reports which variable is missing.

Used directly, this sign-in can't approve a device, create or revoke an API token,
end another sign-in, change Machine access, erase the Account, link or disconnect an
identity, register a Machine or a temporary computer, grant or dismiss a plugin
permission, change who a saved secret is shared with, or ask for another such
sign-in. The routes that only this mark closes use `requireOwnSignIn`.

A step of the person's Workflow that names its Run there carries the mark too. The Home
takes such a request only while the Run is active and the sign-in made for it still
stands (`isWorkflowStepEffect`), so signing it out in Devices ends both. While such a
Run is active, that computer can also write as that Run into the person's own plain
Sessions on their other computers (`isWorkflowRunHeldForGuestInTx`).

Another signed Action request doesn't carry the mark. Work the person approved there can
still share a saved secret, disconnect the Account certificate or revoke an API
token. That computer signs these requests itself. The Home checks its signature, not
the approval, so the computer's owner could send such a request without asking.

A cloud computer with the full sign-in that nobody else may manage can also ask the
Home for further cloud computers, one for each Session it starts on that person's
own unencrypted Preset and up to the Preset's limit. There too the Home checks the
computer's signature, not the approval. With separate
users, the default on a new cloud computer, someone who may only use it can't reach
its sign-in. Without separate users, someone who may use it can reach its sign-in.
Someone who may manage it always can, so then the Home refuses.

Whoever may use a cloud computer that starts for messages can start it without access
to the computer that manages it. The Home checks each Start and names the managing
computer's public key. The request is sealed to that computer with a key made for this
one request. It carries neither a sign-in nor another key of the person.

It is still a sign-in to the Account. Whoever holds it can read and change the
Account's content, share Sessions, make public links, act in the person's Teams
with their role, create, change and delete saved secrets, and change Account
settings. Give Full access only to a Machine whose custodian you trust with that.

An Account has one such sign-in per Machine, listed with the method
`other_computer`. It has no end date and stays until the person signs it out. The
receiving daemon deletes its stored copy with the work it was kept for, but doesn't
end the sign-in, because a moved Session or a running Action can still use it. Work
that moves from there to a third Machine takes the same sign-in along.

Session birth in 0.3 development preserves a failed currentness observation as
`currentness_unavailable`, with a bounded timeout, network, HTTP-status or invalid-response
cause. The same detail reaches daemon startup refusal and the public spawn Action;
it does not establish that the Home is offline. Permanent refusals do not request
another observation, and no Session-create request is sent without currentness.
Authentication refusals retain their existing status-based handling. These
diagnostics carry no response body, request headers or Account identity.
An Account moves to the current formats in two steps: first new Session keys, then
its own content, such as a Session's private metadata. When the Home refuses a new
Session because one of them happened while the start was being prepared, the CLI
reads fresh authority, prepares the Session again in the current format and sends it
once more under the same creation tag, once for each step. The App does this for the
key format of its Voice Session. Neither repeats
with an older or readable form, and a second refusal of the format is reported as
it is. When the Home still waits for this computer to confirm the new key, a
Session the daemon creates waits for the daemon's own confirmation and is sent
once more; if the Home still waits after that, the person is told how to continue.
Session creators outside the daemon don't wait and report that refusal.

In 0.3 development,
`packages/sync-client/src/account/accountEncryptionCurrentnessObservation.ts` owns
the live encryption-identity fact, pending initialization and invalidation state.
The CLI's `api/client/accountEncryptionCurrentnessObservation.ts` supplies its
existing admitted Account/Home lifetime and managed socket; UI adapters attach
the same state owner to the existing focused and concurrent Home sockets.
Only exact credentials independently authenticated by a live admitted holder
can borrow that observation; other credentials use their own fresh HTTP read.
Machine RPC, stream and key-preparation adapters retain that captured request
binding when admitting a legacy row without an access projection. The UI Sync
engine's ambient request, which always travels over the currently configured
socket, resolves that socket's binding when a reader asks rather than capturing
one, so a finite Session hydration over a connected socket borrows its settled
mode; a disconnected socket, a different credential or a withdrawn mode leaves
the hydration to its own fresh read. A reconnect makes one fresh observation, the
socket's connect read, and every identity consumer borrows it, including a UI
Action context captured while the socket was down, which adopts the observation
when it first admits its mode. Before socket admission, concurrent finite Action
identity reads share one pending HTTP currentness read for the same captured
Home carrier, credential and revision. A finished UI Action context holds no credential listener, yet can still vouch
for a shared answer. One per-Home credential epoch makes it report not current
once its Account signs out or is replaced; a same-Account token refresh keeps it
current. A daemon projection read with no Account lifetime is dropped on any
credential mutation of its Home. Reader
cancellation passes separately through the mode owner, so an abort wrapper does
not turn one Account identity observation into a mode GET for every Machine.
When the transport credential loses its last holder, the existing observation
withdraws its fact and reconnects with a remaining admitted credential; stale
transport events and HTTP responses cannot publish through that handover.
The CLI catalog readers for ACP, MCP, notifications, Profiles and Provider
Connections borrow that identity when they admit a read result for publication.
Settings source preparation, cleanup writes and sealing retain fresh authority.
Readers outside a subscribed lifetime retain fresh HTTP reads. A disconnected
or invalidated observation grants no currentness; canceling one reader leaves
other subscription holders active.
The UI's intentional visibility pause (a hidden web tab or a backgrounded app) is
not a transport, Account or authentication loss: disposing the paused socket's
observation does not invalidate the admitted Account mode, and the next
transport's connect revalidates it. Real transport loss, credential replacement
and Account retirement still withdraw it.
An explicit nonretryable initialization failure remains unavailable until the
same invalidation/reconnect owner clears it; repeated borrowers do not repeat
that failed read. Transient failures retain demand-driven recovery. For a
predecessor Home whose currentness endpoint is absent (404), mode-only readers
retain direct `/v1/account/encryption` admission without caching its answer.
That compatibility read grants no currentness/cursor witness. Denied, malformed
or temporarily unavailable currentness never takes that fallback.

Development `account-change` wakes may carry the committed `changeKinds` and
`entityIds` already visible in the Account feed, without private content or
credential material. Development UI readers admit these routing facts once at
`homeAccountChange`, retaining coarse handling for missing, empty, unknown and
Account kinds, including mode, key, credential and Team changes. Domain owners
filter unrelated wakes without bypassing fresh identity or authority admission.
Wake ids are not proof that a feed page was consumed and cannot suppress
blocked-cursor revalidation. A blocked cursor publishes one coarse revalidation
per cursor and connection; rows committed while connected arrive with their own
wake, and each reconnect publishes again for its downtime gap. The separate `feedPageConsumed` observation means
detailed planner dispatch occurred, not that a cursor or materialization is
complete; observed Session records still refresh on advisory Session/share ids.
Saved Secret changes retain their own catalog and dependent Profile projection.
Direct `update-account` encryption-currentness pushes, reconnect, observer gaps
and fresh authority admission retain their existing owners and semantics.
Older kind-less wakes remain readable.
A daemon or session host socket that declares change-row demand receives the
matching committed rows, with the same hints and Session access witness as
`GET /v2/changes`. A fully inspected wake with no matching rows reserves its
contiguous cursor range for the next matching page without sending a frame.
An uncovered cursor gap or matching rows beyond an empty first page still
requires feed recovery. The pushed page contains only facts the credential
could read from the feed. Between server nodes the delivery event carries the
unprojected row hints without content or keys. App sync sockets still receive a
bare wake for Account changes outside their inline row demand. They use that wake
to read the changes from the Account feed.

Ordinary socket loss and resume refreshes (reconnect, foreground, reachable and
manual) withdraw that settled observation, but do not retire a captured finite
operation. Its exact-witness owner discards the withdrawn HTTP
witness and shares one fresh read with the original explicit credential before
publishing hydrated content. An unchanged encryption identity may continue;
changed mode, key fingerprints or encryption identity timestamp, an actual or
malformed encryption update, authentication failure, holder retirement and scope
reset remain terminal. Home, credential and invocation retirement retain their
independent admission checks. A failed fresh read never becomes Plain authority.

Observed encryption identity does not contain `version` or `settingsVersion`.
The former is the Account-wide sequence, not an encryption-only revision.
In unreleased 0.3, selected reseal completion advances that sequence with the
`account-scoped-reseal` Account change. The encryption currentness witness
carries the completion flag. The change leaves the encryption identity and
Settings document intact, so mounted Usage evidence can finish its current read.
Earlier publishers' unclassified `self` changes still request full recovery.
Outside plugin Account Data admission below, UI exact cursor witnesses, sealing, mutation and cleanup-before-write
keep a fresh server observation point; mode/storage
readers identify that phase with `usage:'fresh-authority'`. They do not join an
earlier identity bootstrap or wait for a socket update. One exception: an
Account KV write from the CLI or the App borrows the held observation while that
observation is E2EE. After a mode or write-form change the Home refuses the row, and
replacing the recovery key signs out every credential, so a write under the previous
identity stores nothing. When the Home refuses the write form, the App reads fresh
authority once, seals again and sends the row one more time. A write without a held E2EE observation, including every Plain write,
still reads fresh authority first, so readable content never leaves for an
Account that turned encryption on. The CLI Machine
registration writer makes this same fresh read before sending its prepared
metadata and key material. A read-only catalog or
row read (Profiles, Prompt Library, MCP, ACP, Provider connections, Connected
Accounts, Connected metadata, Notification channels, Remote hosts, Session follow
rules and Follow preview/get/list disclosure, Saved Secret catalog loads and
plaintext disclosure to the same Account, a Home's notification Settings read,
MCP list/tool Actions)
makes one cheap still-active check before disclosing what it read to the
same Account: `resolveAccountStorageContextForDisclosure` (or mode reads with
`usage:'identity'`), which borrows the connection's admitted observation. An unsettled or withdrawn
observation, another credential or a retired Account re-admits over the read's
own HTTP request. A mode, key or credential change committed but not yet
delivered takes effect at the next boundary: the delivered socket push, a
reconnect, or the next read. Envelope kinds stay explicitly parsed against the
admitted mode, so a mismatched row still fails closed. Socket delivery withdraws
or changes an identity in that dispatch; no TTL, polling interval or additional
revocation grace period is introduced. Actual HTTP/RPC authentication and
captured Home/lifetime checks remain independent of the observed identity. CLI
catalog stores still take their final read-only check with fresh authority. CLI
read-only consumers (adopted Automation definition sets, Session follow source
facts, follow rule reads, discussion follow labels, Project row snapshot reads)
use `readAccountEncryptionCurrentnessForRead` or mode `usage:'identity'`: they
borrow the held observation for that exact credential and Home and read fresh
only when none is held. Automation Event admission under an encrypted snapshot
borrows that witness. The server fences the content mode and key fingerprint
before persisting the request. Admission under a Plain snapshot refreshes the
witness before preparing plaintext so a committed conversion can stop it
before the currentness push arrives. Automation authoring uses the write rule
admitted from Home currentness. A root-only daemon can use current Automation
content after its root matches the Home's rotated content-key fingerprint.
Opening predecessor ciphertext still requires the predecessor key. New Event
and Conversation replay tags use the key admitted for the write. A Daemon with
the current content root and the predecessor key also supplies the historical
tag when looking for a retained occurrence. A root-only Daemon supplies the
current tag. Home selects the Run by Automation ID and occurrence key before
checking its immutable cause and either supplied tag. A pre-rotation replay
with only the current tag can return an occurrence conflict and leave the
checkpoint pending. Home's unique occurrence key prevents a second Run.

In unreleased 0.3, the same SEP-3415 provider Event can rejoin its Run after
delivery switches between Machine polling and a signed webhook. The replay
comparison uses the same immutable provider evidence in Plain and E2EE
Accounts. The transport cursor and receipt time stay in stored evidence and
are excluded from the comparison. Earlier development E2EE tags included
those fields. Home can still compare those tags on already sealed requests.
Fresh replays of those retained Runs can conflict until an Account content
migration regenerates the tag from the retained evidence.

Follow rule sealing (`follow.set`), Follow personal
receiver traversal/progress, and the requester Session admission Settings floor
retain fresh authority reads.

For a hosted same-Account E2EE or native Sandbox launch, the daemon passes the
admitted launch preferences and Settings revision over the authenticated local
Session host channel. The result belongs to the exact requester Account, Home
and Session. The runner consumes it in memory and rejects a missing or below-floor
admitted revision with `ACCOUNT_SETTINGS_STALE`. The handoff carries no Account
root, Saved Secret or Settings read authority.

A protected host receives only the Settings revision, Pending delivery timing
and Ready notification preview choice when a live Settings hint or reconnect
requires refresh. The daemon checks the exact admitted Account, Home and Session
and reads the current Settings. The host keeps Pending conservative and hides
Ready preview text until it has a current projection. Reconnect recovers the
exact Session transcript and snapshot without an Account changes cursor.

For a protected originating Session, the daemon qualifies the retained
Workflow content with its current Account authority. The Session receives the
frozen step input or selected worker update through the authenticated local
Session channel. The origin still checks the exact transcript for dispatch
and acknowledges only the accepted worker revision.

When the daemon resumes a protected Session from retained custody, it verifies
the Session, Home and Machine installation before reopening Account Settings.
For the same authenticated Account and predecessor key, it can open Settings
with the root from the installed credential. The daemon keeps that root local.
Session-only hosts use the committed transcript's stable local ID to deduplicate
unchanged MCP capability notices after a restart.

When a protected Session opens its native runtime, the daemon can use the
accepted open attestation from the exact Session runner and bound Agent to
publish the Agent's opened runtime descriptor and native conversation identity.
The daemon writes through the Account-owned metadata writer. The native open
selects daemon publication once. In protected mode, the daemon writes the
opening descriptor and the host skips later descriptor events. On a protected
Create, the daemon also owns native conversation identity from the opening
snapshot and later identity events, including when the Agent has no opening
descriptor.
The Session marker records the
open outcome without the private descriptor. Readiness does not depend on the
metadata write. An immediate Stop observes the in-flight write before retiring
the runner.

In 0.3 development, a protected encrypted runner proves the served Session's
layout-1 shared metadata with the Session key admitted at spawn. The writer
requires the exact admitted Session and Home. Shared edits and Agent state,
including native permission requests, carry the existing Account owner
ciphertext through the tuple CAS byte for byte. The CAS also retains the stored
metadata usage timing when the underlying timing inputs did not change.
Runtime capability and facet updates use the native-open daemon channel after
the exact runner records a successful open. Status Actions use the witnessed
Account Action channel. The daemon seals those private updates with Account
custody through the same metadata tuple writer.

In 0.3 development, a follow-up create attestation carrying the provider
Session ID can request persistence acknowledgement. The daemon acknowledges
only after the Account-owned writer confirms that exact ID in the committed
metadata. A refused write returns the writer's typed cause, such as
`requester_session_not_current`. A missing or other failed write returns
`agent_runtime_daemon_service_provider_session_id_persistence_failed`. The
runner never writes this ID itself. A native transcript follow in a protected
create waits for this acknowledgement and receives its refusal.

A finite CLI requester Account admission takes one fresh observation for the
binding's requester Account. Concurrent admissions each issue their own fresh
read. The same full response supplies its Settings floor; the retained encryption
identity still excludes Account and Settings versions. Settings reconnect recovery
also takes its floor from that observation's one fresh response. Machine Action
snapshots and Automation preflight borrow their connection's own Account
observation, independently of requester custody. A claimed Action or Workflow
opens its frozen Account template and trigger content with current custody first.
If the content predates recovery rotation, a purpose-checked read can borrow
verified recovery history for that claim and clears it before creating Run state
or calling an Action. Accepted snapshots and invocation content use the Run key.
The owner's copy of that key is a SELF envelope, made on the owner's device with
the Account content root. An encrypted Account's computer claims, continues or
recovers a Run only with such a copy. A copy sealed to the Account's public key,
or a Run stored as Plain, stays readable and ends the claim with
`waiting_for_keys`. The same rule applies where a computer passes on Run content
by itself: to the Session that started the Run, as an automatic reply, or to
close a preview. An Account mode change seals the copies of existing Runs the same way.
A predecessor Home's true currentness-route 404 may fall back to its mode route
for descriptive mode only. That fallback never grants a currentness identity.
Artifact owner reads compare stored mode with this admitted mode. Signed Artifact
transport carries that requester mode in a private host-local facet, omitted from
HTTP headers and JSON; it never borrows the Machine custodian's mode. Requester
Approval stores receive that immutable mode through their executor inputs; a
missing admitted mode fails closed. Standalone stores may borrow their exact
credential's observation. Later writes consume the admission, and the server
decides mode inside its write transaction.
A server mode refusal is terminal: no retry or resealing occurs in that admission.
An in-flight plain admission can send one plaintext write after a plain→E2EE
switch; the server refuses it and stores no content. The next admission observes
the changed mode.

UI storage acquisition defaults to identity usage; outside plugin Account Data, sealing, mutation
and local-only identity/digest operations request
fresh authority explicitly. Workflow list projection borrows validated caller material from
that identity, while the server's admitted Run census supplies the content mode,
recipient envelope and owner witness. The list-only material type carries no
Account cursor and cannot authorize execution. Pages within one list pass share
the material read; detail and execution retain their fresh witness resolver.
Profile projection defers its inner catalog check to the final disclosure after
Artifact opening. A skill-seed migration obtains fresh authority at its actual
write callback. These are 0.3 development paths, with no timer, TTL or settled
authority cache.

Plugin Account Data's `prepareCollectionOperation` borrows the exact Home and
credential's admitted socket identity for Collections, Account KV, sharing,
and private UI-query projection. Data requests do not acquire fresh encryption
currentness. Local identity tags alone acquire fresh authority when their
contract declares identity fields and the observed mode is Plain:
a delayed Plain→E2EE push must not mint an unkeyed digest that can become a
persistent row identity. Concurrent Plain tag calls in the same Home, credential
and Account lifetime share only their pending currentness read; settle releases
the promise, so the next burst reads again. There is no TTL or retained result.
E2EE tags borrow admission; the custody pin already
refuses E2EE→Plain downgrade. Socket pushes and reconnect
update or withdraw the existing observation; readers without that observation
still admit through their own HTTP request. Exact Data absence witnesses and
mutation CAS remain independent. The server enforces persisted Account mode,
and client envelope/material checks still fail closed. A server mode refusal
withdraws the stale observation once; the next demand re-admits without retrying
or resealing the refused operation.

Protected plugin Package Asset archives and hosted UI Artifact reads also borrow
the captured Home and credential's admitted identity. Repeated archives and
platform slots keep the bound request intact instead of fetching currentness
for each read. Hosted publication still obtains fresh currentness for key
fingerprint selection. Server authorization and the generic Artifact envelope
opener continue to enforce access, persisted mode and E2EE material availability.

After the Account-mode decision, each persisted row or domain envelope remains
authoritative for its representation until the canonical transition owner rewrites
it. Callers must not infer mode from a token, credential shape, key presence,
decryptability, or a local fallback.

At every Account-scoped read and write boundary, the persisted Account mode and the
domain envelope kind must agree: plain uses `{ t: 'plain', v }`, and E2EE uses
`{ t: 'encrypted', c }`. A mismatch fails with the domain's typed
locked/inconsistent/migration-required result before content disclosure or mutation,
while preserving the stored value; it must not become absence, defaults, or a
fallback to the other branch.

### Terminology and rollout status

Older descriptions used **keyed** and **keyless** as shorthand for whether
`Account.publicKey` was present. That shorthand is superseded because authentication
credentials, Account mode, and the representation of an existing row are separate
facts:

- **token-only credential** means a bearer token with zero Account E2EE material;
- **E2EE credential** means a credential carrying real legacy or data-key material;
- `Account.encryptionMode` authorizes the representation of new account-scoped writes;
- an existing row's persisted representation remains authoritative until an explicit
  migration rewrites it.

Bearer-token, OAuth/OIDC, GitHub, or mTLS authentication is sufficient to authorize a
plain account. It does not create encryption material and must not be used to derive
any.

Current development source contains the token-only credential shape, mode-aware
domain readers, the stored-content caller declaration, and the Session layout-1
path. Clients do not preflight stored-content server versions before Account-mode
reads, authentication, Machine operations, hosted Sessions, Todos or Voice History.
Account currentness, signed identity, storage policy and encryption material still
decide whether the operation can proceed. Source presence alone is not proof that
the complete token-only onboarding flow has passed its persistence, composed and
platform checks. Components update together; readers retain 0.2-created data.

The server's current advertised stored-content implementation is protocol `4`,
while protocol `2` remains the minimum compatibility floor for incumbent
stored-content operations. Current callers advertise the cumulative V4 contract,
which covers both the optional Session-access response witness and Account Settings
writers that preserve complete raw Profile rows, with
`x-happier-account-stored-content-protocol: 4` on HTTP and
`accountStoredContentCompatibility:{v:1,protocolVersion:4}` in Socket.IO auth.
The `/v1/features` discovery request remains header-free. Before discovery, current
clients send their implicit cumulative V4 declaration on ordinary requests so a cold
Settings restore is identified as profile-preserving; explicit operation declarations
remain unavailable until the server advertises support. Missing or malformed
declarations identify legacy callers; they do not reject the connection.
Operations that must read or write the current stored-content representation return a
typed `client-upgrade-required` result to a legacy caller, while operations that remain
safe without interpreting that representation continue to work. There is no operator
`observe`/`required` activation mode for account stored content.

Both `/v1/account/settings` and `/v2/account/settings` require the V4 writer
declaration before replacing the shared Settings document. The server does not inspect
the opaque body for Profile fields: released 0.2 writers normalize whole Profile rows
through an older closed schema and can erase V2 fields even during an otherwise
unrelated Settings write. Reads and unrelated operations remain available, and no
parallel Profile representation or dual writer is maintained.

The settled source boundary is green for genuine token-only OAuth/mTLS, the E2EE-only
Account cipher, corrupt local-key handling, the single UI Settings normalizer, Memory
Settings typed errors, Machine/Todo/Artifact fences and current producers, the global
declaration, Session layout 1 across Protocol/server/CLI/UI/runtime, the
Provider/MCP/Memory/resume/attach/prompt-Artifact consumers, and the final Connected
Services handoff, which reports 226 tests green. Current Protocol, Server, CLI, and UI
TypeScript 7 are green. These results do not by themselves close
mixed-version, live, database, two-client, daemon, or platform proof.
Account-transition amendment
`PLAINTEXT-ACCOUNTS-2026-07-30.7` is source-green at its Protocol, server, CLI, and
UI first-key owner/Settings/callback/storage boundaries. The UI retains one bounded,
server-scoped OAuth or mTLS continuation, expires it explicitly, stores the callback
pending handle before migration, and performs one exact retry from authoritative E2EE
Settings hydration without starting a new challenge. Credentials persist before
custody clears. The root-independent pre-provenance rerun is green at 40/40, and
direct UI TypeScript 7 is green. The final implementation now persists the strict
literal `migrationSubmissionAttempted?: true` marker with the pending handle before
the first migration POST; a failed custody write produces zero POSTs. Only a
definitive first-submission 4xx except 408/429 may clear custody. Ambiguous transport,
5xx, 408/429, commit-observed/post-persist failures, and every later failure retain
custody. The root-independent final rerun is green at 45/45, direct UI TypeScript 7 is
green, and the scoped diff check is green pre-gap evidence. The two source corrections
have since landed: first-key resume owns one exact POST per resume with hidden API
backoff disabled only for this path, and marked active-server mismatch retains custody
before rejection with zero POST/persist/clear while unmarked mismatch keeps prior
cleanup. Module-local mutation serialization and bounded primary→legacy→global lookup
close the stale-state race and legacy-reader omission; root-independent evidence is
67/67 including exact concurrency, direct UI TypeScript 7, and scoped diff green.
Cross-tab/worker serialization remains a platform residual. Approved amendment
`PLAINTEXT-ACCOUNTS-2026-07-31.8` closes the logout/account-replacement decision:
ordinary logout and different-token replacement must fail before credential or app
state mutation and route to **Finish encryption setup** while marked custody exists.
Successful same-token recovery keeps the user signed in for recovery-key backup/copy.
Only a separately confirmed destructive abandonment may exact-clear that marked
record before credentials are removed or replaced; its warning must state that E2EE
may already have committed and discarding the pending key may permanently lose
Account access. Token invalidation is not safe abandonment. Amendment `.9` is the
current approved contract and extends these `.8` outcomes. The
[canonical plaintext-accounts plan](../.project/plans/happier-plaintext-accounts-keyless-external-auth-and-account-data-envelopes-2026-02-23.md)
owns mutable execution status, exact source evidence, and open database/live/platform
gates. Source evidence described here does not by itself activate the feature.

### Key ownership

| Material | Plain account | E2EE account | Owner and purpose |
|---|---:|---:|---|
| Account E2EE material | absent | present | Client-side confidentiality for account-scoped E2EE content |
| Session data key | only for a retained E2EE Session | per E2EE Session | Session transcript/metadata confidentiality |
| Server at-rest key | optional | optional | Server-owned database/backup exposure reduction |
| Device-local key | present per device | present per device | Local secret/cache/daemon restart persistence |
| TLS/auth material | present | present | Transport and account authorization, never content-at-rest encryption |

In current 0.3 development source, a plain Account may retain genuine predecessor
credential material for retained encrypted history, including E2EE Sessions and
their Automation templates. This is historical custody, not active Account E2EE
material: persisted Account mode still controls every Account-scoped read and write.
Ordinary same-Account token refresh preserves genuine retained keys in the existing
scoped credential. An unknown predecessor Account binding refuses refresh without
changing its stored bytes; a known different Account never adopts those keys.
When a retained key comes from after a recovery-key replacement, the app derives
that key's binding from the key itself, because a plain Home names none. It then
opens content from before the replacement through the same recovery-history reader
as an encrypted Account. That reader only reads; it never seals new content.

A CLI token-only credential write for a different Account on the same Home
replaces the credential and drops this computer's stored keys for the previous
Account. The owner accepted this behavior on 2026-11-23 because refusing the
replacement would block Account switching. The previous Account's keys can be
recovered through its Account recovery path. In `cliAccountServiceSetupEntry.ts`,
`commitHomeCredential` uses its own same-Account comparison to distinguish
conflicting key material from missing material during setup.

In the 0.3 development app, Settings checks before recovery-key disclosure.
An enrolled password unlocks the key. A passwordless Account can confirm
disclosure on a device that holds the key. Encryption conversion reuses the
existing password envelope and key-entry flows without storing an entered
secret in a content-key credential.

Terminal and Home QR provisioning read the authenticated target Home's persisted
Account mode: a plain Account provisions typed token-only material even when this
device retains historical keys. E2EE provisioning requires genuine material whose
fingerprint matches authenticated currentness from that exact Home; missing or stale
material refuses before sealing.

In 0.3 development source, a person approves a requester-displayed Home QR invite
in the signed-in app or at an interactive CLI. The approver shows the joining
device, Home, and selected Account. For an E2EE Account, approval releases the
current Account keys to the joining device. Both clients use the shared Home QR
lifecycle to verify the requester proof before sealing and sending completion to
the bound Home. The `account.devices.approve` Action is unavailable to Agents
and MCP.

The CLI supports unattended approval with `auth approve --confirm` for device
codes and `auth approve --json --public-key` for scripted terminal enrollment such
as `home create --ssh`. Any process with shell access on a machine where the CLI
is signed in can run these commands.

The confirmed Forget operation remains an exact credential replacement.
A retained template opens only after its explicit predecessor Session binding is
resolved through that Session's authenticated envelope. Without the key it remains
locked and deletable. Account transition completion and template recovery preserve
historical credentials even when an inventory finds no encrypted dependencies:
another key-holding client can create an E2EE Session after that read. Returned
encrypted trigger definitions and opaque predecessor Run summaries retain their
existing locked/plain-Account reader rules.

In current 0.3 development source, a retained encrypted Automation bound to an
E2EE Session on a now-plain Account is paused and listed with
**Save again: encryption is off**.
An ordinary list read may pause it, but never opens or replaces its ciphertext.
Opening the row deliberately uses that device's authenticated retained-Session
key path to prepare an in-memory Workflow draft. The draft is not published into
the shared trigger-list state. **Save** is explicit consent to write a normal
Account-plain Workflow through the canonical trigger writer; the Session's own
E2EE envelope and key custody do not change. Missing keys, failed authentication
and conflicts leave the template untouched. Automatic Account recovery still
reports `retained_e2ee`, not a plain conversion.

On a plain Account holding historical credentials, **Forget the old encryption key**
uses the client-placed `account.encryption.historicalKey.forget` Action. Settings,
Agent/MCP requests and plugin SDK callers share its scoped credential owner.
Agent/MCP requests cannot waive present-user approval; a headless executor without
the invoking client's credential custodian returns typed unavailability rather than
discarding a daemon's credentials. The device owner always requires destructive
human confirmation and returns `forgotten`, `nothing_retained`, or `cancelled`.
It lists known encrypted Sessions,
templates/trigger sets and Run history before confirmation; incomplete inventory
prevents discard. The warning covers encrypted Sessions created after the listing
as well. It adopts token-only credentials through the existing scoped credential
owner, with Account mode/currentness and expected-credential checks. Server content
is not deleted, and automatic recovery never invokes this action.

For predecessor templates with a plain target or no Session target, the existing
Account transition converter performs explicit one-time recovery to canonical plain
content using genuine historical material and the template-version CAS. Failed
decryption leaves the row locked, and a conflict never overwrites the newer row.
This recovery neither creates Account keys nor changes the retained Session's mode.
The invoking client's `account.encryption.automationTemplates.recover` Action owns
this operation, and the Account recovery control calls that same Action. It reports
each template as `recovered`, `already_plain`, `retained_e2ee`, `locked`, or
`conflict`. It requires present-user authority; Agent/MCP discovery does not waive
the human-approval floor. A client without historical key custody returns typed
unavailability. Recovery retains the historical credentials; only Forget discards
them after human confirmation.

### Account mode admission (downgrade pin)

An E2EE→plain transition carries no proof another device can verify, so a
device does not take a Home's word that its Account became plain while it holds
active Account E2EE material. Each device classifies the material it stores:
**active** (the default, including every credential written before this marker)
or **historical**. The marker is device-local (`custody: 'historical'` beside the
key bytes in the UI credential record and the CLI `access.key`); it never changes
the bytes and is never sent to a Home.

On a plain Account, **Continue in a new session** from an older encrypted Session
carries the App's proof of its historical key in the private request to the person's
own computer. When the computer keeps the same key as historical, it reads that source
Session with it for this one request. The new Session stays plain. Without a matching
kept key the start is refused as `session_data_key_unavailable`.

One pure decision, `admitReportedAccountMode` in `packages/sync-client`, admits a
Home-reported `plain` only when this device's custody is historical or absent.
Active material plus a reported `plain` is the typed, locked, non-retryable
`account_mode_downgrade_unverified`; nothing is written in plaintext. The existing
mode owners consume it (UI `readAccountEncryptionCurrentness` and
`fetchAccountEncryptionMode`, the shared socket observation's refresh and push, CLI
`readAccountEncryptionModeOnce` and `fetchAccountEncryptionCurrentnessFromServer`);
writers keep consuming those owners and add no check of their own. Custody comes from
the credential the caller holds; a CLI caller that holds only a bearer reads the
stored credential for that bearer.

In unreleased 0.3, the unrestricted Account Sync socket receives an initial
`update-account.encryptionCurrentness` snapshot after registering for committed
Account updates. The observation borrows a snapshot already received before demand
instead of repeating the bootstrap HTTP read. If demand arrives first, including
on a Home without this producer, the existing HTTP reader settles it immediately.
Existing sequence handling ignores an older snapshot if a committed push arrives
first; socket withdrawal settles pending readers. There is no push-only wait.
Matching server and app sources load together under the 0.3 direct cut.

In 0.3 development, app email sign-in applies this decision before sending a
password when prelogin reports `plain_password`. Prelogin carries no Account
identity, so active keys for the target Home block the POST. Account Service
sign-in also considers active keys retained for the selected service.

In 0.3 development, the app opens live Account Settings under the mode held by
the matching Home's Account observation. If the observation has no held mode,
including on predecessor Homes, a Plain envelope goes through the same admission
decision with the socket's existing credentials. A refusal leaves the current
Settings in place and records its reason through the existing sync log.
Local Settings persistence keeps authenticated `enc-v2` secret strings in
their original framing. A consumer opens them with the current scoped
Account content root. Predecessor `enc-v1` values use the existing read keys.

Interactive Settings history restore also applies this decision to the chosen
Plain snapshot before merging it into live Settings. Active custody returns
`account_mode_downgrade_unverified` through `settings.invoke` and the app shows
**Encryption change needs confirmation**. Encrypted snapshots and Plain
snapshots with historical or absent custody follow the ordinary restore path.

Own-Account Machine rows migrate with the Account, so a Machine row the Home reports
plain is a Home-reported Account mode. `admitMachineRowPlainMode` applies the same
decision where a row resolves plain: UI Machine sync (which locks the row for every
store-derived Machine writer), owner content-key preparation, the UI server-scoped
Machine RPC row path (`resolveScopedMachineTransport`, shared by scoped RPC and live
streams; custody comes from the scoped credential), the CLI published-Machine codec
(Machine RPC, inventory, requester projection), and the SDK's Action target
(`resolveMachineProtectedActionMaterial`). A foreign custodian's row keeps that
custodian's resource mode.

The SDK applies the same owner to what an API token sends. A token that carries Account
content keys counts as active custody, so it refuses a child-token label for an Account
reported plain (`admitReportedAccountMode`), and a live Session reported plain whose row
still carries an encrypted data key (`admitReportedSessionMode`). A token cannot
reclassify its keys: after a real move to plain, create a new one.

Custody becomes historical only through this device or the person's own sealed statement:

- the converting device, after its own committed E2EE→plain migration, keeps its
  keys and marks them historical; a retained-key plain→E2EE re-enable marks them
  active again;
- with that migration the app sends `encryptionOffStatement`
  (`account/encryptionOffStatementV1.ts`): an Account-scoped blob of kind 57 with the
  Account, the Home and the time. It is sealed with the Account's secret content key or
  content root, so nobody who holds only a public key can make one, the Home included.
  The Home stores it on the Account in the same transaction, never opens it, and clears
  it when encryption is turned on again. Only `/v1/account/encryption/currentness`
  returns it, only for a plain Account and never to an API token. A push doesn't carry it;
  a device whose push is refused does one fresh read;
- a computer or another app device that reads a refused `plain` together with this
  statement opens it with its own keys. If it names this Account and this Home and is
  newer than the last one the device followed (`encryptionOffAtMs` in its saved sign-in),
  the keys become historical through the same writer as below, and work goes on. A
  running daemon then gives way to a fresh one, as it does when the Account key arrives.
  A daemon starting after the change reads currentness before binding its clients. An
  existing Account observation with a witness subscriber refreshes on reconnect. A surviving
  Session host reuses saved credentials only while the admitted encryption identity holds.
  An answer in progress finishes first, and messages wait in the queue. An equal or older
  statement is refused, so an old one can't be used again after encryption came back on.
  If the keys are historical already, for example after a confirmation by hand, only the
  newer time is saved. A new sign-in or pairing that brings active keys saves its own time,
  because a Home hands them out only while the Account is encrypted. No later save lowers it;
- when the Home reports the Account encrypted again and publishes the key a device kept,
  that device marks its keys active and a running daemon gives way again. With another
  key the custody stays historical, and requests from the person's own app get
  `re_link_required`: the computer must be paired again. Until the fresh daemon runs, the
  old one answers its person's requests with the saved sign-in
  (`readOwnSignInForEncryptedRequest`);
- without such a statement another app device shows **Switched to unencrypted on another device** in
  Account encryption settings with one action, **Keep keys and continue**. If the
  app can't open the Home for this reason, it shows **This account isn’t encrypted on
  this Home** with the same action. It asks once per device. This includes an Account
  that never had encryption in 0.2, because 0.2 kept a key in the app for it. It is a
  local human decision, deliberately not an Agent-invocable Action;
- a sign-in in the app that names its method (password, recovery key, provider) while the
  Home reports plain asks the same question with the same words
  (`confirmUnencryptedAccountSignIn`), if this device holds the Account's active keys or
  the person just typed the recovery key. Declining leaves the saved sign-in and its keys
  as they were. Creating an Account on a Home that starts Accounts plain doesn't ask;
- a computer that comes from 0.2 decides it when it reads its key file. If the file
  states no custody and 0.2's own settings cache for the same Account and Home was
  plain, the key becomes historical (`readReleasedPlainAccountSettings`). The next
  write of the key file removes that cache, so later credentials state their own
  custody. Two limits: a computer that was off while encryption was turned on under
  0.2 needs to be paired once more, and the computer believed the Home's mode in 0.2,
  so this carries that belief over once;
- `happier auth keep-encryption-keys` asks one y/N after confirming the Home reports
  plain. A running daemon re-reads custody on its next fresh read and re-admits at
  its next reconnect or restart. It is still needed when the change was made without a
  statement (an older app, or no saved Home identity), when the computer can't open it, for a CLI
  that is signed in but never registered as a Machine and saved no Home identity, when the app device's
  clock was behind the one used for an earlier change, and when a device was away while
  encryption was turned off and on with a new key. A device that was away while encryption was turned
  off and on again with the same key never saw that statement, so a Home that kept it could still have
  it accepted there once. The time a new sign-in or pairing saves comes from that device's own clock: if it is
  ahead, the next change can need the step by hand; if it is behind, an old statement could count there once. A CLI keyless sign-in to the same Account keeps
  retained keys with their current custody, so an active pin stays active, and
  `happier auth email login` refuses a Home-chosen `plain_password` flow with
  `account_mode_downgrade_unverified` before the password is sent while the
  selected Home's stored credential pins active keys;
- a CLI recovery-key sign-in on a Home that reports Plain goes on without a question if
  this computer already keeps the Account's keys as historical. Otherwise it asks **Keep
  keys and continue?**; `--keep-encryption-keys` gives the same yes in the command, also
  through `hstack stack auth <name> login --recovery-key-stdin`. A yes saves the supplied key
  material for older encrypted history and registers an unencrypted Machine. Without a
  yes, for example in JSON mode without the flag, the CLI refuses the sign-in with
  `account_mode_downgrade_unverified` before registering a Machine or replacing stored
  credentials.

An enrolled daemon that detects this refusal while refreshing its Machine
snapshot retires its RPC codec. On the current authenticated Home transport it
returns `account_mode_downgrade_unverified` as a content-free RPC refusal so the
Machine's presentation can surface recovery. The same daemon publishes that fact
on the authorized Machine change feed, where cold readers and readers with
Monitoring Off receive it. The retired codec cannot open or publish Machine
content. A newly admitted Machine snapshot clears the published refusal, including
when the running daemon reconnects after the owner has kept its keys.

Removing the keys stays the confirmed **Forget the old encryption key** Action.

### A guest's Git name

In 0.3 development, a guest's name and email address for commits travel with each
message, sealed to the computer that runs the Session. Everybody who reads the
Session holds its key, a public link's visitor included, so the Session key alone
wouldn't keep the address from them. The Session's process derives an X25519 pair
from the installation's private key, the Home identity and the Session id
(`deriveSessionGitIdentitySeedV1`, its own HKDF label) and writes only the public
key to the shared metadata, as `gitIdentityKeyV1: { v, publicKey }`. It keeps no
private key and passes none on. Clients never write the field, and other writers
keep it unchanged. Every start of the Session writes it again when it differs, so
a move or a renewed installation replaces it.

The value holds its purpose, the Session, the sender's Account, the message id and
the name. The daemon opens it while it admits the turn and compares it with that
turn's own Session, requester and message id. A value that doesn't open or match, a
missing key and an older App all end the same way: Git refuses to commit. The name is
never logged and never written to the transcript or the Session's record; it is in
that Session's Git file until the turn ends. A commit Action of that turn, also one
approved later, opens the message's value again with the same comparison and keeps the
name for that commit alone. Each value is sealed with fresh random
bytes; a message sent again brings the value it already waits or was sent with.

Somebody who may edit the Session has its key and could put another public key
there. They would learn a name and address that also stand in the commits. The
Home can't do that in an encrypted Session. In a plain Session it could, as it
could with everything else there.

The person whose own Session runs on another person's computer sends their name once, with
the start: their device puts it into the sealed start values (`startValues.gitIdentity`), which
only that computer opens. It keeps the name with the other start values. The computer's
owner can read it, as they can read the commits.

## Overview

```mermaid
graph TB
    subgraph "Client (CLI/Mobile)"
        Plain[Domain Data]
        Mode{Persisted mode}
        ClientEnc[Client E2EE]
        PlainEnvelope["{t:'plain',v}"]
        B64[Base64 Encoded]
    end

    subgraph "Transport"
        Wire[HTTP / WebSocket]
    end

    subgraph "Server"
        Store[(Postgres)]
        ServerEnc[Server Encryption]
        Tokens[Service Tokens]
    end

    Plain --> Mode
    Mode -->|e2ee| ClientEnc --> B64 --> Wire --> Store
    Mode -->|plain| PlainEnvelope --> Wire --> Store
    Tokens --> ServerEnc --> Store

    style Plain fill:#e8f5e9
    style B64 fill:#fff3e0
    style Store fill:#e3f2fd
```

## Design goals
- Keep the server blind to E2EE content.
- Keep plaintext accounts genuinely keyless and server-readable by explicit user/server
  policy.
- Use explicit, stable binary layouts so clients can interoperate across versions.
- Prefer simple, consistent base64 encoding on the wire.
- Keep account, Session, server-at-rest, device-local, and transport key ownership
  separate.

## Where storage mode is applied

```mermaid
graph TB
    subgraph "Mode-aware persisted fields"
        direction TB
        S1[Session metadata]
        S2[Session agent state]
        S3[Session messages]
        M1[Machine metadata]
        M2[Daemon state]
        A1[Artifact header]
        A2[Artifact body]
        K1[KV store values]
        AK[Access keys]
    end

    subgraph "Server Storage"
        DB[(Postgres)]
    end

    S1 & S2 & S3 --> |plain or opaque E2EE| DB
    M1 & M2 --> |plain or opaque E2EE| DB
    A1 & A2 --> |plain or opaque E2EE| DB
    K1 --> |domain-owned opaque bytes| DB
    AK --> |opaque encrypted value| DB

    style S1 fill:#e1f5fe
    style S2 fill:#e1f5fe
    style S3 fill:#e1f5fe
    style M1 fill:#e1f5fe
    style M2 fill:#e1f5fe
    style A1 fill:#e1f5fe
    style A2 fill:#e1f5fe
    style K1 fill:#e1f5fe
    style AK fill:#e1f5fe
```

These fields are mode-aware. E2EE branches remain opaque ciphertext to the server.
Plain branches carry a strict stored-content envelope and may be sealed only inside the
server persistence layer.

## Implementation references
- Client crypto: `apps/cli/src/api/encryption.ts`
- Session message format: `apps/cli/src/api/types.ts`
- Server message ingestion: `apps/server/sources/app/api/socket/sessionUpdateHandler.ts`
- Artifact/KV routes: `apps/server/sources/app/api/routes/artifactsRoutes.ts`, `apps/server/sources/app/kv/kvMutate.ts`
