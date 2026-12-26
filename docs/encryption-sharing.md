# Shared Resource Encryption and Key Delivery

[Encryption rules](encryption.md)

## Saved Secret recipient envelopes (0.3 development source)

The recipient census reports when a Team peer needs to finish encryption
setup. A Saved Secret grant can already deliver to ready peers. The existing
repair flow delivers the pending envelope after enrollment.

With the current-recipient writers enabled, the shared census sealer checks a
client's own Account row against the X-Wing public key derived from its local
content root. Saved Secret repairs, private labels and managed Machine preset
writes carry the acting Account identity even when key custody is unavailable.
A missing or mismatched local key refuses its owed envelope. Peer rows use the
captured Home's admitted bindings. Already prepared envelopes are retained
for same-DEK repairs.
Home-generated MCP OAuth token labels use the same sealer with the recipient
binding admitted by the Home's private-label census.

Personal vault-backed secrets extend the same resource content and envelope.
The existing `v: 1` inline content remains readable; `v: 2` external content
holds the plugin contribution identity, account and field reference, never a
Machine selector or a copied vault value. The executing Machine reads selected
fields at the existing asynchronous operation admission, then synchronous
consumers share that operation's acquired material. List, link and metadata
inspection do not read the vault; a later operation observes rotation. There is
no durable value cache or background refresh.

Deployment service log masking retains the original delivered-secret lease in
memory. In development, Agent/MCP and Machine Use-grantee `logs.read` refuse
before native log I/O when that lease is absent or closed, with the
`secret_redaction_unavailable` error, `secret_redaction_redeploy_required` cause
and `redeploy_environment` remedy in the Action result. Only the Machine owner
or an admitted Manage requester making a verified direct present-user host
invocation can receive an explicitly incomplete-masking page. Approval replay
and unknown requester authority retain the refusal. Normal redeploy restores
masking; retrying or reopening current grants cannot recover that lease.

The bundled 1Password source is `happier.secret-source.onepassword/onepassword`.
Its declaration supplies the editor's source choice; the personal Saved Secret
stores the account and `op://` field reference. The executing Machine's native
ExecService runs `op read` with captured output. For headless reads, the plugin's
**Service account token** setting links an inline Saved Secret and supplies it as
`OP_SERVICE_ACCOUNT_TOKEN`; it refuses an external-source bootstrap rather than
recursively acquiring another vault value. Acquisition failures expose closed
repair codes instead of native diagnostics. Installation/link metadata does not
prove a live vault read; actual account unlock and token behavior remain separate
platform validation. Published setup is under
[Saved Secrets and profiles](../apps/docs/content/docs/agents/profiles.mdx#link-a-personal-secret-to-1password-development).

The bundled `happier.secret-source.vault/vault` and
`happier.secret-source.infisical/infisical` sources store the server address as
the account and a path to one field as the reference. They call that server over
HTTP from the executing Machine. Address and sign-in come from the plugin's
Account settings, with the sign-in linked as an inline Saved Secret. A reference
naming another address is refused before any request, so a shared reference cannot
send the reader's sign-in elsewhere. See
[External Saved Secret sources](plugin-platform.md#external-saved-secret-sources-03-development).

Catalog rows expose optional value-free `storage` metadata: `{ kind: 'value' }`,
`{ kind: 'passkey' }`, or `{ kind: 'external', provider: { pluginId, localId } }`.
External provider titles come from the existing secret-source declarations. This
descriptor carries no value, passkey identity/key, vault account or field reference.
It is sealed alongside each new stored-content envelope and projected by the
existing metadata reader. Saved Secret name/kind metadata is already server-visible;
there is no separate encrypted row header, so this descriptor has the same visibility
in both resource modes. It supplies presentation only, never use/link authority.
Retained encrypted envelopes without it remain readable and have unknown storage
kind until their next explicit content write; listing does not open them to backfill
labels. Retained Plain content can supply the descriptor without decryption.
Client catalog reads may add `storage.providerLabel` (for example `1Password`)
from the existing Account availability declarations, matched by both provider
identifiers. This is a client-only presentation projection: it is not written
to the resource header or sent as new server-visible plaintext. Missing or
conflicting declarations retain the generic vault label. The join reads no
credential material and issues no additional network or native request.

External reference-only content can be shared through the existing Saved Secret
audiences and envelopes in unreleased 0.3 development source. Recipients receive
the provider identity, account, field reference and optional vault/item/field
metadata, never a copied vault value. Each acquisition uses the requester's native
vault access on the executing Machine; a recipient without that access receives
an unavailable result, with no fallback to the sharer's or Machine custodian's
vault identity. Team brokering is unsupported. Linking one's own resource is the
grant, while another person's resource retains the existing consent flow. Native
vault acquisition on a shared Machine requires Manage access before native code
runs. There the source receives the requester's plugin settings and secrets. It is
not called unless one of its declared Account secrets is configured by the
requester, so a vault command's own session on that Machine is never used for
somebody else. Work that carries no requester Account, and listing or storing
from the App on somebody else's Machine, get `source_unavailable`. So does every
link of an encrypted Account there: its Settings are withheld from that Machine
(`createWithheldRequesterAccountSettings`), so no sign-in counts as configured.
A Session started from the App can carry a Saved Secret with its own value
instead, because the person's device opens it and seals the value to that Machine;
a link has no value to seal.
If the Home catalog withdraws a recipient's access, the next launch
refuses the reference as `reference_forbidden`, even when the binding pins a
revision. The descriptor follows the Account-mode and Home-managed edit rules below;
Plain Accounts remain keyless.

In the 0.3 development source, a Saved Secret owner or an eligible Team admin
can allow unattended automations through an existing share. The scope belongs
to that share. Home checks it when arming and checks it again before a queued
Run starts, including when cloud policy selects a Full Machine. Revoking the
scope blocks new starts and leaves the ordinary share in place. Home's
hosted-worker permissions still govern whether Home can read a secret. The Saved Secret access editor displays
this permission per existing share. Changing the switch updates that grant
without reading the secret or replacing its audience.

A Team Credential's existing all-members, group, or member share can also
allow unattended automations through its brokered route. The Automation pins
both the exact Team Credential resource revision and its connected Account
credential revision. Arming and the next start require the same current pin
and sharing scope. An opted-in sibling resource or a direct delivery route
cannot satisfy the permission.

Imported software passkeys use one `SavedSecretResource` per key, through the
same `secrets.create` writer and envelope. Their `v: 2` source contains the RP id,
credential id, user handle, PKCS#8 private key, ES256 algorithm, source signature
counter and backup flags. On E2EE Accounts these fields exist only inside the
encrypted resource content; Plain Accounts use the plain envelope without client
Account encryption material. Existing `v: 1` inline resources remain readable.
Ordinary passkey edits preserve the imported identity and key; rename still
performs the existing convert-on-edit policy. Deleting the Saved Secret removes
retained custody; purging the browser profile removes its native activation.

In this development implementation, activation uses Chromium's profile-bound
software authenticators and the shared `browser.profile.logins.import` Action.
The person's confirmation, or their explicit Allow setting, supplies verification;
this is not biometric verification. The Machine administrator and same-OS-user
processes can read an active software key. Plain Account custody and Plain
Machine exchanges are server-readable. The confirmation must disclose these
accepted Q-PASSKEY costs. Native activation requires Machine Manage access.
Accepted Q-PASSKEY limitation: only zero-counter credentials activate. Before
native effects, a nonzero counter receives `source_format_unsupported` with the
closed reason `this passkey tracks a usage counter`. The source key and counter
remain unchanged; the person keeps normal sign-in for that site. No requester
counter-writeback mechanism is required for this flow.

Shared resource creation seals the content and its owner's key envelope through
the existing Saved Secret resource owner. Account, Team and Group grants define
the reviewed audience; the resource's envelope census resolves its current
recipient Accounts and their content-key readiness.

In 0.3 development, a Saved Secret grant means "Give them the value": recipients
can see, copy and use it without the owner's Machine. Only the owner can rename,
rotate, delete or manage access and disclosure history. Reveal and Copy use the
resource owner's qualified grant admission for the present user and exact
revision; their activity and Agent/MCP results contain metadata only.
Team grants exclude guests; a direct or explicit Group grant admits them.
Removing a grant stops the next material read, but
cannot recall a disclosed copy; invalidate that copy with the credential's
provider. "Let them use it" describes brokered Team credentials instead.

Plain recipients receive the existing Home-readable Plain content. E2EE resources
retain ciphertext and recipient-bound key envelopes; a recipient without E2EE
readiness sees `recipient_mode_unsupported`, with no automatic mode conversion.

The UI's sharing repair and CLI shared-save custody use the same
`prepareSavedSecretResourceRecipientEnvelopesV1` decision in Protocol's
`savedSecretResourceContentV1` owner. It seals only missing envelopes for ready
recipients. Already-prepared envelopes and recipients without current E2EE
readiness are left to the existing sharing lifecycle. Repair uses the exact
resource revision and does not change that revision. A repair failure does not
undo or repeat an acknowledged creation. Plain resources need no recipient
envelopes or fabricated Account encryption material.

A Team or Group grant follows live membership, so a member who joins later is
owed an envelope only the custodian can write. The custodian's app asks the
custodian-only owed census (`GET .../envelope-census/owed`) when Saved Secrets
opens. In 0.3 development source, the active Home also starts these repair
reads after initial load, when the durable feed replays a Team change, or on
manual or snapshot recovery. A reconnect with no Team change or snapshot gap
adds no repair reads. The app needs Account encryption material to run the
resource and Team label repairs. A failed label read retries independently of
the Saved Secret, Task, Artifact and Machine Preset censuses. Until a custodian
client is online, the member sees "Preparing encrypted access".

After the owner replaces their recovery key, their own envelope is owed too. The ordinary
materials read withholds it, because it is sealed for the replaced key. When the census names the
app's own Account, the app's repair sends the optional `x-happier-saved-secret-predecessor: read`
request header. The Home then returns the retained envelope only on Saved Secrets the caller owns.
The app opens it through recovery history and reseals the same data key. If that read is refused,
the app repeats it without the header, so other people's envelopes are still repaired.

### The owner's record of shared items (0.3 development contract)

An encrypted Account records whom its owner chose for each shared item, in one encrypted
Account KV document per kind of item: `workspace:item-shares:<kind>:v1`
([`itemShareRecordV1.ts`](../packages/protocol/src/teams/itemShareRecordV1.ts)). It follows
the Key-value store envelope and Account conversion rules. An entry names the item and the
chosen Accounts, Teams and Groups. The kinds so far are `saved_secret`,
`artifact`, `task`, `discussion` and `collection`.

- **Deciding.** The census says who is owed an envelope; `admitItemRecipientsV1` says who
  may have one. An entry that names a Team or Group admits the roster the Home reports for
  it. An item without an entry gets no new recipients, and prepared envelopes stay. The
  owner's own envelope needs no entry. A repair pass reads the document once.
- **Writing.** The Action executor writes the entry when the owner creates, promotes or
  shares a secret: it removes people before the Home is asked and adds them after the Home
  accepted. A clear refusal restores the previous entry. After an unknown outcome only what
  both versions allow stays. If the record is damaged or its read fails with a confirmed outage,
  an owner can still end a share through the Home. The unread record admits nobody.
  Once the Home accepted, the entry is narrowed too if the record can be read again.
- **Account conversion.** A Plain Account keeps no document. When it becomes encrypted, the
  records of Saved Secrets and of Team credentials start empty. The `task` record starts with the
  grants of each shared Task, which the Task inventory carries (`audience`), and the `discussion`
  record in the same way with the grants of each shared Discussion. The `artifact` record starts
  with what the Account shares at that moment: the inventory that the conversion reads carries
  the item grants, the folder of each item and the folders with their grants, and the
  recipient census adds whoever comes through a folder the owner can't see.
- **Finish sharing.** Pressed in the sharing editor, it records the audience the editor shows
  and then delivers. It is off while the audience has unsaved changes. An Agent's
  `secrets.shared.repair` delivers to recorded recipients only.
- **Not recorded.** A share made on a Plain Account, without the Account key, or by the Home
  alone stays unrecorded: the secret shows its recipients as waiting until the owner presses
  Finish sharing. The same holds for such a Home-managed secret when it becomes encrypted.
  Changing the secret returns `preparation: pending`, and the App then opens the sharing
  editor. Ending a share without the Account key, or while the record can't be opened,
  removes it on the Home and leaves the entry in the record, so then only the Home keeps it
  ended.
- **An older copy.** The Home can return an older genuine record, as for Team credentials.
  A person removed since is then admitted again if the Home also lists them.
- **Tasks** use the `task` document. An entry's id joins the owner's Account id and the Task id
  (`buildTaskAddressKeyV1`), because two owners can have Tasks with the same id. Sharing or
  unsharing a Task writes the entry; an Agent's or the CLI's `tasks.internal.prepare` only reads
  the record and delivers to the people in it. *Send keys now* in the Task's share sheet records
  the people the sheet lists and then delivers. On the Team-change wake the owner's App reads
  each owed Task once and seals the key that opened it, after the content named that Task.
  Somebody who shares a Task they don't own keeps their choice in their own record; only the
  owner's App delivers later by itself. A new member who still waits reads that the Task opens
  after the person who shared it opens Happier again.
- **Discussions** use the `discussion` document. The encrypted title names its Discussion
  (`discussionId`), and a title that names another one is unreadable. The id of a new Discussion
  follows from its creator and the creation id
  ([`sealedIdentityV1.ts`](../packages/protocol/src/discussions/sealedIdentityV1.ts)), so the
  creator's device seals it before it asks the Home and refuses an answer with another id. Naming
  people at creation, inviting, sharing and removing write the entry; Sessions and models hold no
  key and are not recorded. A title without an id admits nobody: it opens as before, and sharing
  the Discussion seals the id into it first, through the ordinary rename. When somebody still
  waits, opening the Discussion delivers to the people in the opener's own record only. The thread
  of a Happier Task has no key of its own and follows its Task.
- **Collection items** of a plugin, such as a saved query or a connection in Database Workbench,
  use the `collection` document. An entry's id joins the plugin, the Collection and the row. The
  encrypted content names its row under `$sealedFor` (owner, plugin, Collection, row), beside the
  plugin's own fields and never shown to it; content that names another row is unreadable. Content
  without that entry still opens, and its key goes to somebody else after the next save. Only the
  owner shares an item and only the owner's client hands out its key: somebody who may edit it no
  longer does. When a later Team member waits, the owner's client delivers as the owner reads the
  item or lists the Team's items; there is no background pass. The client reads the record once per
  page, and only when somebody waits. A row's first share starts from an empty entry, so an id that a
  plugin uses again after a delete doesn't bring back the earlier audience. Fields the plugin declares readable for the Home are not
  part of the sealed content. The staged conversion of an Account's Collections has no client yet;
  its first client has to write `$sealedFor` and the entries.
- **Comments on a Document or canvas** open with the item's own data key. The commenter's device
  seals the thread key with it when it creates the thread (`Discussion.artifactWrappedKey`,
  [`taskKeys.ts`](../packages/protocol/src/discussions/taskKeys.ts), shared with Task threads), and
  the sealed value names its thread. A reader without an envelope of their own gets that value and
  their own copy of the item's key, and opens the item's key with the same checks as the item
  itself. An own envelope always comes first. The commenter, the item's owner when the encrypted
  header names one, and the people named with a comment or invited later get envelopes; the latter
  follow the Discussion entry above. Nobody passes a key on later. The Home sends the value only to
  callers whom it lets open the item now, accepts it only for a comment thread on an Artifact, and
  clears it when the item is converted between encrypted and unencrypted storage. When an Account
  turns encryption on, its device seals the new thread keys of its comments on its own items with
  the new item keys (`artifactWrappedKey` of the conversion), and the Home stores them after that
  clearing, in the same transaction. Two things stay behind: other people's threads on a converted
  item, and the converted Account's threads on somebody else's item, open for later readers only
  with an envelope. A Discussion is a comment when its anchor and its first
  message name the same Document or canvas (`readCommentedArtifactIdV1`, for clients and Home).
  When `discussion.create` names no anchor, the client takes it from the first message
  (`withDiscussionCreationAnchorV1`). A Document
  without encryption has no key, so on an encrypted Account only the people named with the comment
  get the thread key.
- **Artifacts and shared folders** share the `artifact` document. Besides items it lists
  folders: an item entry can name its folder, and a folder entry names its parent and the
  people its owner chose for it. `admitItemRecipientsV1` follows that chain. The Action
  executor records the access presses and the folder presses
  ([`artifactShares.ts`](../packages/protocol/src/actions/executor/artifactShares.ts)). If the
  record can't be read, a press that adds people is refused before the Home is asked.
- **Placing an item or moving a folder in one's own folders** records the link and nobody else.
  The record already names whom the owner shared the folder with. `splitFolderAudienceV1`
  leaves those in `accessGained` and puts everybody else the Home lists into
  `accessWaiting`: they get no key, and the App, the CLI and Action results name them. A
  preview reads the record for the same answer and saves nothing. Sharing the item or the
  folder with such a person records them, also when the Home already lists them.
- **Below somebody else's folder** the press records, besides the link, exactly the people it
  names as new (`shown` in the entry). The Home says so with `insideOthersFolder`, which
  covers parent folders the person can't see, and lists the people in `accessGained`,
  calculated from the same audiences that decide whose keys it asks for. The App names
  them in its question before a move that takes access away, otherwise in the notice after the
  move, and records only the ones its preview had; an Action result and the CLI name them
  afterwards. They leave the record when the item or folder
  leaves. What the owner recorded for a folder changes only when they share that folder.
  Creating a folder inside another one records its parent, if the record doesn't know the
  returned folder id yet.
- **Whose item it is** is decided by the item, not by the Home. In a folder press, somebody
  else's item follows the folder's own share; after that press the item owner's record
  decides. An item counts as somebody else's only if its own header names another owner and
  its key was not sealed by this Account for itself. Every other item follows its own entry.
- **What an Artifact header says.** Every encrypted Artifact header carries
  `sealedFor: { artifactId, ownerAccountId?, teamId? }` inside its ciphertext
  ([`artifactSealedForV1.ts`](../packages/protocol/src/artifacts/artifactSealedForV1.ts)).
  Readers split it off when they open the header, and a header of another item is unreadable.
  The owner's saves write `ownerAccountId`. `teamId` is written instead when somebody creates
  the item for a Team; a save copies what the opened header says. Such an item needs no
  record: the Home owns the Team's roster.
- **Before a key goes to somebody else** the item is opened with that key
  (`admitArtifactRecipientsV1`). An item that can't be opened, names another item or carries
  no name yet is delivered to nobody. This holds for the background pass, an open or save, a
  share and a folder press. The key of the private save details goes along only if the stored
  details name the same item. A header from 0.2 or an older 0.3 build opens as before; a share
  or placement, or the next save, adds the name, and until then new recipients wait. That save
  prepares the header like a restore does (`prepareArtifactHeaderForRevisionV1`), because a
  Workflow's header states its own version.
- **Approvals** are sealed to their requester at creation. If the requester has no usable key
  at that moment, the owner's record names them, so a later repair delivers it.
- **Machine presets** have no document. The encrypted content names its preset and, for a Team
  preset, the Team. A client opens the content before it wraps the key for anybody else, and wraps
  it for others only when the content names a Team. An edit is refused when that Team and the owner
  the Home shows differ. The Home reports the Team's members and their keys. The content does not
  prove who wrote it, so an edit relies on the Home returning the genuine content and owner. The
  App shows both when it opens the preset. A form that is already open keeps its "Can use" value,
  while saving uses the owner from the latest read. The CLI and Agents show neither before saving.
- **Private labels** have no document. An Account's own label is sealed to that Account alone. A
  Team's label names its Team in the encrypted content, and a later member gets the key only when
  the Home names the same Team. The names behind shared usage go to the member and the Team's
  owners and admins; they name no Team, so nobody else gets their key later. The Home reports who
  is in the Team and who manages it.
- **Project content** (a Project's setup, deployment defaults, Environments, target links,
  receipts and telemetry pins) is stored as Artifacts and uses the same document. One entry per
  Project, `project-source:<id>`, holds its audience; `project-source-owner:<id>` says whose Project
  it is: the person's own Account, or the Team they gave it to. `projects.sources.create`,
  `projects.sources.update` and an Environment that creates its Project write them in the same
  press. A Project from before gets its owner entry with the owner's next save. If the record
  can't be saved then, creating or saving the Project still works, and the next save adds the entry.
  A new Team Project gets no owner entry, because the Home picks its id.
  If the Home answers a new Project with the id of one that is recorded, that one's entries stay.
  The encrypted header names the Project (`projectSource`), and a save keeps its id, so the
  Home can't move content into another one. The owner entry comes first, whatever owner the header
  names: for the person's own Project their record decides, and for a Project they gave to a Team
  that Team does. Without an owner entry the header decides. When a device passes keys on by
  itself and can't read the record, it gives nobody a Project's key, because the record may hold
  an entry; a device that can read it delivers later. A press on a device that can't read the
  record gives a Project's key only to whom that press names. A computer that passes a deployment's
  content on to the Project's Team follows the same order. An Action that shares an item with the
  Team only because the Home names it as the Project's owner says so with `projectSourceId`
  (`artifact.access.grants.set`; attaching a Design System does). If the record names somebody
  else or can't be read, the share is refused with `share_record_unavailable` before the Home is
  asked; the Home doesn't get the field. In a shared folder somebody else's item goes to the
  folder's people, but whose Project it is still comes from the sharer's own record. If the record still calls the Project the person's own while the Home names a Team, for
  example after a move on a device that couldn't save the record, the Project's page offers
  Finish sharing beside the Team's name. That press writes the entry. Three cases follow:
  - The Project is the person's own: its audience gets the key, and so does anybody they shared the
    item itself with. A receipt also names the content of its target link, whose guests read it.
  - A Team owns it: everybody the Home lists for that Team's Project gets the key. For somebody who didn't give
    it to the Team themselves, that the Team owns it is the Home's word when the content is created.
  - Somebody else owns it, as for a receipt of a member's deploy: that owner gets the key, and
    so does anybody the author's own record names for the item or the Project. The owner's devices
    then deliver by the owner's record. A receipt takes the owner's name from the opened
    Environment. Setup, defaults and telemetry pins that a manager adds to somebody else's
    Project take it from the Home, and the manager's App shares them with the Project's current
    audience in the same step, unless the manager's own record calls the Project theirs.
  Who may deploy an Environment is one more entry of the same document,
  `environment-deployers:<Environment id>`. `deployments.environments.create` and
  `deployments.environments.update` keep it in the press that changes the choice. When a person
  deploys on the owner's computer, that computer can't use the person's keys. It then opens the
  Environment, its targets and its earlier receipts with the owner's keys, but only if the
  encrypted header names the admitted Environment and the entry names the person. "Project
  members" means the Project's audience entry; for a Team's Project the Home's list counts. The
  person's receipt gets a key that the computer derives from the owner's content root, the
  Environment's id and the receipt's id. It is sealed to the person like a share, so the computer
  can save the receipt again after a restart.
  Without an entry only the owner deploys there, until they choose again who may deploy; that is
  also so for an Environment made from a template or a preview. A computer that holds no Account
  key (a restricted or hosted one) can't open it for anybody else. Changing an Environment's
  addresses (Domains) and rewriting it in a promotion stay with the owner.
- **An Environment's secrets** are saved for one Environment content. The encrypted content holds
  `secretAnchor`: a value derived from the saving person's content root and the Environment's id,
  and the repository of the last variables save. The Home can't read it. A create, a copy, a
  template and each preview get their own value; an older Environment gets it at its next
  variables save. If a deployment is running then, the content also records its digest
  (`runningDeployment`). While another deployment is in progress, or if the saving computer can't
  read these facts, the value waits for a later save; the save itself goes through. That is also so
  for the save inside a backup or telemetry setup and for a save that the CLI runs without a daemon.
  The value is made only when the content has none. After that every save copies it from
  the content, so replacing the recovery key or a save by another Team member keeps it. An ordinary
  content update can't change it.
  Everything that lets code or a target use the secrets carries a mark made from that value
  (`environmentSecretAnchorV1.ts`): the sealed grant of a computer, the encrypted header of a
  platform target, and the encrypted receipt of an own-server deployment. The computer that
  deploys compares the marks with the content it opened, in `environmentSecretAnchor.ts`:
  - A grant with another mark isn't opened, and a platform target with another mark gets no
    variables. A grant without a mark was saved before the Environment had a value and still works.
  - Deploying another repository than the recorded one waits until the variables are saved again.
    The App names the new repository when it asks for that, or its address if only that changed.
  - The running deployment is replaced, backed up, restored and rolled back to only if its receipt
    has the mark or is the one recorded with the value. A rollback checks the whole earlier receipt
    while it is prepared, and the new receipt gets this Environment's mark. An automatic restore
    checks the receipt it starts, not the one it replaces. For any other deployment from before the
    value, deploy once.
  - A promotion needs a source receipt that has the mark of its own source Environment, if the
    destination has a value. The new receipt gets the destination's mark. A receipt also names the
    repository its source was read from (`sourceRepository`). If the destination has secrets, that
    repository must be the one its variables were last saved with. If only the source deployment is
    older than the Project's present repository, deploy the source once.
  A refusal is `client_required` and names the step: save the variables again, link the target
  again, or deploy once. An ordinary deployment, an automatic one, a setting change and a
  promotion need no extra step.
  The value stays the same when access changes or encryption is turned off and on again. While the
  content is plain, a save changes neither the value nor its repository, and the repository isn't
  compared: the Home can change plain content itself. The value says which Environment something
  was saved for, not who may use it: everybody who can open the content can make the marks. The
  marks don't cover: a different commit of the same repository, a Project whose repository was added after the last
  variables save, and platform rollbacks and promotions, which only name a deployment that the
  platform already has.
  A Project made together with its first Environment has the id `project-<Environment id>`, because
  the content is sealed before either exists. Content without a Project name waits for its next
  save, except a Project setup, which its owner names by attaching it.
- **A Review started in a Project** names that Project in its encrypted header and follows the
  same rule as a Session started there. In a Team's Project, everybody the Home lists for the
  Review gets its key, for example through the Team's default for new Reviews. In the author's
  own Project, the people in the author's record for it get the key. In somebody else's personal
  Project nobody else gets it until the author shares the Review. A Session there doesn't take
  the Project's audience either. If the author's device can't read whose Project it is, the
  Review starts, the CLI and daemon log a warning, and the Team waits until the author shares it.

`Account.encryptionMode` governs Saved Secret writes too (0.3 development
source). `savedSecretResourceService.ts` is the one writer. On an E2EE Account
it accepts a Plain write only when the update carries the owner's confirmed
Home-managed directive (`toMode: 'plain'`). That is either the "Make
Home-managed" conversion or, when the owner renames or rotates a resource that
is still Plain, the in-place "Keep Home-managed" choice. Nothing is stored:
the choice is re-confirmed at each such write, and the Home storage policy
decides both cases. Every other Plain write is refused with
`account_mode_mismatch`, including a Plain create. Clients re-seal such writes
to E2EE. When the owner edits a resource that is still Plain, the App asks for "Keep
Home-managed" or "Encrypt" and has no default, because only the Home could say
whether it was allowed to use the key before. Where the Home policy allows no Plain
storage, the App says that saving encrypts the secret and asks for agreement. The
`secrets.update` Action keeps the form on a rename. With a new value for such a
resource the caller names `storage: 'home_managed'` or `'encrypted'`; without it the
Action changes nothing and answers `saved_secret_storage_choice_required`. It never makes
an encrypted secret Home-managed (`saved_secret_encrypted`); the owner does that on the
Secrets page. Recipients
without E2EE readiness then see `recipient_mode_unsupported`. The legacy empty-only
`PATCH /v1/account/encryption` runs the same Saved Secret migration step
without a reseal. It refuses a switch that would strand an owned, ungranted
resource.
The Account-mode migration reseals every resource the Account owns with no
Account, Team or Group grant in the same transaction as the credential reseal.
Those include the records holding converted Connected Account keys. The
client seals each one to the target mode, with the owner's envelope sealed to
the verified target content key. The server checks the directive against its
own census and refuses the switch if any such resource is missing. Shared
resources keep their mode until their next edit. A Connected Account
credential whose key is held by Saved Secret records keeps exactly that record
set. The credential writer refuses any write that swaps or empties it, which
covers an Action edit, a daemon reconnect and a promotion. V4 answers 409
`connect_credential_saved_secret_held`, and the new key is written by rotating
the held record. Removing a Connected Account cleans up its known
connection-created resources through the normal Saved Secret deletion census.
The client supplies the Account-mode reference proof. The Home checks live
references and grants without opening E2EE secret material.

## Shared Workflow projections (0.3 development)

Each encrypted Workflow Run has its own data key. During Run preparation, Home
projects the admitted owner recipient from the Account write policy. On the
post-quantum policy, the host matches the projected X-Wing public key against its
current Account content root and seals the owner envelope for `workflow-run`.
Home rechecks the envelope suite and signed binding fingerprint under the Account
write fence. The owner opens that envelope with its Account content root. Stored
classical owner envelopes still open with the retained classical read material.
When an installed Automation cannot seal a new Run key to the Account's current
recipient, the exact claim settles the unstarted Run as failed. The Run owner
reads `recipient_key_unavailable` and the next step to restore Account encryption
on the executing Machine, then start a new Run. The failed Run is terminal.

A retained encrypted scheduled or manual Run stays queued and cancellable when
its first writer is still waiting for the Account recipient or its admitted
Machine’s key delivery. The exact Run detail carries Home’s current reason.
Account enrollment wakes the workers on the admitted routes to check the
waiting Runs. A selected Machine’s verified acknowledgement refreshes the
open detail and wakes that Machine’s worker. A ready writer can publish the current Run snapshot
while another installation still delays the Account-wide write switch.

With the protected writer profile active, the Run’s authorized Team census
carries each Account’s signed current recipient. The writer verifies it against
the captured Home and seals for the existing Run purpose. The fenced commit
rechecks the live Team audience, owner envelope and current recipient binding.
Account mode conversion uses the already admitted target owner recipient while
the Account is still Plain. Existing Team recipients can open retained classical
Run envelopes, and rolling back the writer switch preserves reads of both formats.

An encrypted Run carries its Team (`visibleTeamId`) in the accepted content and
in the row summary. The starting device writes it only when it knows the Team:
the start or the saved trigger names it, a repeated Run takes it from its source
Run, or the Workflow's sealed header or its owner's share record names the Team
that Home reports (`confirmWorkflowRunTeamV1`). Every later delivery compares
the sealed Team with the one Home reports. Without a match the key goes to the
Run's owner alone and the Run still starts. The Sessions that the Run's steps
start are shared with the sealed Team, or with nobody when there is none. On a
cloud computer made for the Run, and in a guest's encrypted Run on somebody
else's computer, the Sessions its steps start stay the person's alone. To let
the Team read one, share that Session yourself. If you
start a Workflow somebody else shared with your Team and don't name the Team,
only you can open the encrypted Run. A Group in the share record names no Team. A Run started
before this field existed opens for everybody who already has its key.

A saved Workflow's Action-check definition (including its Only-when filter) uses
the Workflow Artifact's associated-content codec and existing recipient keys.
The stored trigger carries a `workflow` envelope containing that resource's
plain or encrypted content, bound to the Automation, trigger and revision.
For checks admitted as `reachesOthers`, the authorized Workflow index delivers
this envelope to the Workflow's readers. Each actor opens it with the same
resource key used to read the Workflow and evaluates it locally. E2EE filter
plaintext never enters the server or an Account-plain duplicate carrier. Inline
checks retain the Account-scoped trigger codec. No additional sharing grants or
filter key distribution are introduced.
The author-only index can carry an own trigger's stored envelope. Opening uses
the existing Account or Workflow key, trigger binding, and structural projection.
For private list and matching reads, the host may open under its authenticated
connection's Account witness. It checks the live Account mode and key identity
before returning the result.
The Artifact's existing mode/key conversion inventories these attached definitions
and replaces their envelopes in the same transaction as the Workflow key,
including checks authored by other people.
Writes carry the Artifact revision used for sealing and use its existing
publication lock and revision check, so key replacement cannot strand a delayed write.
An author can re-save a retained Account-sealed check's definition to move it to
the Workflow key, even when the filter and other settings stay the same.

Shared Action-trigger consent tracks the root revision and the child Workflow
body revisions in the private consent. When the root revision matches, one
authorized batch of child Artifact headers can establish that all pinned body
revisions match. Equal revisions skip the step comparison and read no Workflow
bodies for currentness. A mismatch compares the executable steps and their
identities once. Equivalent steps renew the root and child pins in the same
consent write. Earlier private consent records remain readable and can learn
Action block identities on their next comparison.

An Account Action Link can leave the saved Workflow unassigned. Its Automation
recipe has the structural placement `action_invocation` and omits the workspace
from the protected Workflow definition. Home freezes the Machine admitted for
the Action occurrence into the Run. Without an admitted Machine, the Action
shows that the Workflow needs a Machine and starts no steps. The link adds no
resource subject or audience.

Artifact reads project `sharedTeamIds` only for direct Team grants admitted by
the existing effective-membership policy. The Workflow library carries this
actor-filtered audience to the Team overview; it never exposes another owner's
inaccessible Team ids or infers a Team grant from a personal share.

In current 0.3 development, `review.v1` uses the same Account-mode Artifact
content and authenticated grants. Both anonymous and signed-in links are
unavailable for Reviews in Plain and E2EE modes. The server applies the canonical
kind policy to the stored kind even when it cannot open E2EE content. Review
metadata contains identifiers, enum values and lifecycle timestamps; titles,
comparisons, summaries and round/run evidence remain in the Artifact content.
The kind policy permits addressed `artifact.get` reads for authorized recipients
while keeping Reviews out of the generic document browser. Triage opens the
recipient's title through that same Artifact reader. By default, `review.get`
returns server-readable Review and human-request facts. Its explicit content
projection reuses the exact Artifact reader, so E2EE bytes stay opaque and the
recipient must have the same readable key envelope as for a standalone read.

Team-visible schedule summaries use the selected Run audience, not personal
definition-sharing access. The Account recipe-seal owner also writes optional
`visibleTeamId` structural metadata outside the private Workflow envelope. A
Team viewer receives only trigger summaries, their structural Automation/trigger
ids for History navigation, and the next scheduled time through
the existing definition-scoped Automation query, after the Run audience owner
admits the current membership and source grant. Private names, workspace,
assignments, execution context and private Run details remain Account-scoped.
Automation definition and schedule-cursor changes notify that audience through the existing bodyless Artifact
changefeed so mounted library consumers refresh; private Automation events are
never forwarded to teammates. Retained
plain recipes expose the same audience from their explicit plain content arm;
encrypted predecessors without audience metadata stay private until resealed.
An owner can reseal through `workflow.trigger.update` with the current
`expectedRevision` and `patch: { visibleTeamId: <current Team id> }`. An unchanged
private context is resealed when its outer audience metadata is missing; the
execution target, schedule and trigger revision stay unchanged. Once the
metadata matches, the same save does not reseal again.

### The sharer's own record of Team shares (0.3 development contract)

Sharing a connected account, a pool or a Provider key with a Team keeps one record in
the sharer's Account. The sharer's daemon opens a shared source only for what that
record allows; the Home decides who may use the share.

The record is one encrypted Account KV document, `workspace:team-credential-shares:v1`
([`shareRecordV1.ts`](../packages/protocol/src/teams/credentials/shareRecordV1.ts)),
under the Key-value store envelope and Account conversion rules. Each entry contains the
common [`ShareStatementV1`](../packages/protocol/src/teams/shareStatementV1.ts) with the
exact source, the allowed delivery routes, and whether recipients with a Plain Account
are included. That is off unless the sharer turns it on. A pool entry names every account
of the sharer's own in the pool; an account added later needs a new share. An account
borrowed from another share is decided by its own owner's record.

- **Account mode.** `Account.encryptionMode` decides. A Plain Account keeps no record. An
  encrypted Account shares from a device that has its key, and can end a share from any
  device.
- **Writing.** The Action executor writes the entry on the person's own App or computer
  after the Home accepted a new or wider share, and narrows or removes it before it asks
  the Home to do the same. A clear refusal restores the previous entry. After an unknown
  outcome only what both versions allow stays. Two devices are reconciled with the KV
  version check.
- **Checking.** Model requests, model lists, plugin Actions, event watchers, quota reads,
  external API keys, the Test of a share, Direct delivery and vendor-native delivery pass
  `admitTeamCredentialShareV1` once per request, before the source or its model list is
  read. Readiness asks the same decision about the share itself, over any recorded route;
  Test runs over the brokered route and says so when a share has none. The daemon keeps the record in memory
  until it changes, the Account changes or the connection is renewed. A computer that
  receives the Account key starts a fresh daemon, and one paired again after a new
  recovery key opens the record through the recovery history.
- **Plain recipients.** Turning them off withdraws copies already stored for them. The
  withdrawal covers every stored copy of that account, so the same reconciliation
  seals it again for the other recipients.
- **Refusal.** Without a matching entry the caller gets `share_again_required`.
  `share_record_unavailable` means the record can't be read now.
- **Shared through the Home alone.** A remote MCP client runs the Action on the Home. For
  an encrypted Account the answer is `share_again_required` with the share's ID, and the
  sharer completes it from the App or their own computer.
- **What the Home enforces alone.** Ending a share from a device without the Account key
  removes it on the Home and leaves the entry in the record, so then only the Home keeps
  it ended. The Home stores the record and can return an older copy of it; the record's
  encryption doesn't show that a newer one exists.

## Access-only Team subscription delivery (0.3 development contract)

A subscription authentication mode can explicitly declare an access-only Direct
export. The existing custodian snapshot owner projects only its access token,
finite future expiry and declared non-secret metadata before recipient encryption.
Configuration secrets, refresh tokens and the custodian's inference key are not
part of this projection. Existing Direct consent, recipient Account encryption,
Home admission and withdrawal apply without a separate transport or credential
store. Withdrawn Direct material is deleted by the existing reconciliation path.

Muse's device-login declaration uses this contract. Its member-side materializer
writes access-only `muse/auth.json` into the Happier-managed isolated native home;
native Muse acquires its own inference key. Missing or expired access-token
expiry refuses acquisition. Reacquisition uses the next launch or existing
acquisition after authentication failure, with no timer. A long-running Session
that outlives the token may require Resume. Startup was characterized against
Muse 1.4.15; authenticated inference remains a loaded-runtime check.

## Vendor-native Team credential disclosure (0.3 development contract)

Vendor-native delivery is explicit custodian consent to disclose an admitted
inference key to the selected supporting Machine's cloud provider. In the first
Vercel vertical, lawful company-controller source custody and cloud-operation
authority remain separate; the member's guest receives only a random placeholder.
The actual header material is transient in the admitted controller/provisioner
invocation and in the opted-in vendor's live/saved policy. It must not appear in
Happier Action inputs/results, retained operations, logs or guest materialization.
The development source contract does not certify the composed guest isolation or
real vendor behavior.

Account `encryptionMode` remains authoritative. This route creates no new Account
mode, key hierarchy, personal-key relay or inference vault. Existing source
readers still enforce Plain/E2EE envelope and custody rules before disclosure.
Native selection does not remove a recipient's separately granted Direct rights.

Ordinary spawn Ask authorizes only its exact already custodian-authorized native
binding. The installed guest signs the child after approval; Home remints it
through the existing Action issuer for the exact controller. The private birth
association constrains identity and replay, not consent. Owning-Session terminal
release only removes access and does not borrow an ended ingress or disclose key
material to the guest. These rules apply equally to Plain and E2EE Accounts.
Vendor-disclosure review remains required; experimental Team Agent/model pairings
are informational and require no additional compatibility confirmation.

An installed vendor rule may continue serving requests while its controller is
offline. Disabling the resource or requesting removal does not prove vendor
withdrawal, and removing a rule cannot erase key bytes already disclosed to the
vendor. **Upstream key rotation/revocation is the hard stop; controller-offline
policy removal is not guaranteed.** Unknown or partially acknowledged live/saved
updates remain unconfirmed, including after local cancellation.

A placeholder permits use of its sandbox binding. Until per-member OS users and
private execution material are implemented and verified, co-members sharing one
Agent OS user can read each other's placeholders. API projection privacy alone
does not provide that isolation; same-Account Sessions and privileged owners are
not hostile isolation boundaries. See [Provider delivery](providers.md#vendor-native-team-delivery-development-contract).

## Artifacts
- E2EE Artifact `header` and `body` are encrypted bytes encoded as base64.
- Protected Artifact creation refuses a legacy owner content-key envelope after
  the owning Account rotates. Current SELF owner envelopes remain admissible.
- With the protected writer active, Artifact creation and Account encryption
  conversion require an owner key envelope whose tag and length match the
  Protocol format table. This validates framing at Home. The key holder still
  authenticates the envelope when opening it.
- In 0.3 development, `Artifact.kind` is plaintext coarse metadata visible to
  the Home (the kinds in `artifacts/artifactKindV1.ts`, including the separate
  widget layout, definition and saved-group families). The Protocol
  `deriveArtifactCoarseKindV1` function derives it from the header at the writer.
  It is an inventory search hint, not content or access authority. Names,
  bodies, and other E2EE header fields remain encrypted. Plain Accounts retain
  their existing explicit Plain envelopes.
- Historical rows may have null kind. The client inventory writer backfills
  only headers it already opened, through an authorized metadata-only update
  fenced by the current header version; header/body bytes and their versions
  stay unchanged. Filtered listings report unclassified rows; inventories with
  predecessor content use the full inventory until classification is complete. The inventory writer also
  repairs a stored kind that no longer matches its header (for example a Board
  stored as `other` before `work_board` existed). Board listing requests
  `work_board`, using the shared full-inventory fallback while unclassified rows
  remain. An opaque header edit
  without a kind invalidates the previous hint, including edits from old clients.
- Shared folders store their server-readable name, placement and People grants
  separately from the private Artifact organization catalog. Parent-folder grants
  contribute access at most at `edit`, with `comment` allowing Discussion posts.
  The server applies the Protocol People-sharing policy to the exact persisted
  kind. A missing or coarse kind suspends inherited access without dropping the
  placement or any direct grant. The existing header-version-fenced kind repair
  restores eligible inheritance through the Artifact grant and recipient owners.
  Recipients use existing Artifact key envelopes and the later-member repair path.
- Widget inventories request only their specific coarse kind, before opening
  any keys or headers. These families originate in the one-way 0.3 cut, so
  unrelated null-kind predecessor rows do not trigger a widget-wide fallback
  scan. Existing pre-cut development widget rows stored as `other` need the
  canonical inventory writer's classification repair before filtered discovery.
  The coarse hint never substitutes for opened header, ownership or mode checks.
- Plain Artifact values are base64-encoded `{ t:'plain', v }` envelopes with the
  canonical plain data-key marker.
- Stored as `Bytes` in the DB.
- Emitted in `new-artifact` / `update-artifact` events as base64 strings.

In 0.3 development, Bot templates use the existing Account-mode-aware Artifact
codec. A private authoring Artifact and a separate released Artifact share the
`bot_template.v1` kind. Only the reviewed release can be shared through the
template adapter; private autosaves and revision provenance stay in the draft.
Released writes explicitly omit saved-by provenance. Portable bytes contain no
source Session, private draft address or connection binding; channel provenance
is supplied separately by the admitted reader. Generic document browsing omits
templates, while explicit typed selection remains available.

The template kind's grant-inspection policy is owner-only. The existing server
Artifact access owner returns the full roster only to the owner and projects
nonowner census/envelope and grant reads to the caller. Team access does not
disclose the Team roster. Nonowner envelope commits accept only the caller's own
recipient tuple, so their result cannot reveal another recipient's current grant.
Content authorization and the Account-mode/envelope
owners remain unchanged; Can copy grants only view access to the released
Artifact, never access to its source Session.

Instantiation reads the admitted release through that same transport and stores
the recipient's accepted base as an owner-private released `bot_template.v1`
Artifact. Its address and minimal lineage live in the recipient Session's
owner-private `work.templateInstance` binding. Neither the portable content nor
the binding carries source connection credentials or link-opening secrets.
Normal grant-backed copies retain follow; applying updates is a later operation.

Template birth preserves ordinary initial access, manager, primary Team and Team
credential bindings. Its optional signed initial-access admission carries only
selected recipient references and roles. Before birth it authorizes public-key
reads only for selected direct Account recipients; after birth, envelope reads
and commits require the birth-reissued root bound to the actual Session ID,
creation tag and Account. The existing Session access owner still authorizes
the audience and envelope tuples. E2EE envelope preparation uses the new Session
key and settles before copied content and the first Pending input.

Setup selections contain the recipient's Connected Account and saved-secret
references. Secret inputs use the existing Connect/ValueRef acquisition path;
the portable release supplies declarations and reviewed literals, not the
author's resolved credentials. Software setup travels through the existing
immutable birth/resume recipe and admitted requester context, separately from
the private template-instance binding. Update review reads the retained accepted
base and the recipient's bound instructions/skills at the keyholding host; it
does not read or merge learned Memory. Chosen writes keep their owner revisions,
and the accepted base/version changes only after their successful settlement.

An E2EE signed-in template opened by a Plain Account returns the existing
`recipient_key_unavailable` failure with reason `plain_account`. It offers no
copy or durable grant. The UI explains that updates and copies need an encrypted
Account and asks the recipient to have the author publish to the Store, which
serves recipients in either Account mode.

After a successful direct copy or accepted update, the recipient makes a best-effort
accepted-version report through the Artifact access owner. The server records the
source Artifact, authenticated recipient Account, existing private copy routing,
accepted SemVer and report time; it reads no recipient Session or content. Only the
template owner receives version/count/time summaries on existing direct Account
grant rows. Empty summaries mean no report, not non-adoption; several copies may
report different versions. Team/group rows have no inferred aggregate. Recipients
receive no summaries or audience roster. Store templates send no report.
Reports describe last-reported acceptance and do not track
offered versions, skipped versions or following preferences.
Pending birth acceptance does not report completion. Deferred activation reports
after successful runner start with the already loaded private instance and the
resumed requester's credentials.

The 0.3 development UI keeps a header-only device inventory and its Account-change
cursor through `warmCachePersistence`, written by `syncArtifacts.ts`. It uses the
incumbent encrypted native MMKV store; web and Tauri retain the existing plaintext
browser-cache policy, where credentials already live in local storage. Home,
Account and a digest of the current credential identity and content material bind the cache;
sign-out removes that Home's inventory. It contains opened headers and structural
row metadata, never bodies, content keys, key envelopes or private revision provenance.
Hydration publishes last-known rows without complete/current coverage. The writer
captures the existing Account cursor as its read frontier and revalidates changed
rows through authenticated Artifact reads before admitting the inventory as current.
It does not wait for unrelated Account writes to stop. An unknown or expired cursor
requires a full listing.

Development Inbox notices use this same Account Artifact custody. The host stamps
a plugin notice's source from its admitted plugin id and stable item id; the
per-send request id is not its persisted identity. The Account codec derives
private item identity, and updates use Artifact revisions while preserving the
person's dismissal and read state. Plugin resolution changes that same notice.
Stored readers may drop retired presentation fields, but source identity and
plugin page routing remain closed schemas in both header and body. These
notices cannot be shared or published, and their mode is never inferred from
key presence. Plugin item types feed the shared attention delivery decision;
preview formatting remains the existing source/channel contract rather than a
generic redaction of arbitrary plugin payloads.

The 0.3 development Home layout is an Account-owned `home-hub-layout.v1`
Artifact. Its body contains built-in order/visibility, setup dismissals and
independently configured widget instances with width/frame overrides. The
semantic owner is `packages/protocol/src/home/homeHubArtifactV1.ts`; UI and CLI
use the existing Account-mode-aware Artifact transports. Rendering defaults
does not create the record; the first real edit materializes them. After Account,
mode and Artifact-kind admission, the shared reader normalizes missing layout
arrays to empty arrays, drops unknown layout presentation fields, and uses
unpersisted defaults for invalid layout content. Transport and ownership
refusals remain errors. The retired
0.3 `homeHubLayoutV1` Settings document has no reader, writer or migration.
The 0.3 development UI keeps a device-local copy of the last verified Home
layout and its Artifact revisions in `home-hub-layout-warm-cache-v1`. The cache
key binds the Home and Account. Native uses the existing encrypted warm-cache
store and can paint the layout while Account and Artifact admission are pending.
Web stores the serialized projection in IndexedDB and waits for live admission
before displaying the layout. Editing and widget activation require their live
owners. Sign-out, credential rejection, and revocation retire the
affected Home cache, and switching Accounts retires the previous Account's
record. Switching Homes withdraws the previous preview.

Qualified instance refs identify placements, not access grants. Session Board
content remains Session-owned, while direct Companion instances stay in existing
device-local preferences. Viewer connection choices use Connect's existing
purpose selection, not a per-widget selection store.

Reusable 0.3 development widget definitions are Account-owned
`widget-definition.v1` Artifacts. Their declaration bodies use the same plain/E2EE
Artifact codec; widget code does not derive mode from keys or introduce another
envelope. Captured Account ownership and currentness are checked before opening
or mutating a definition. Explicit publication copies the opened declaration
into Session Board content before approval, without exposing the private
Artifact reference or Connected Account selections. Frozen snapshots use the
existing Session Board record encryption and upsert owner; their inert preview
and as-of/provenance metadata are shared content, not credential material.

Shared Project dashboards carry widget titles in the existing instance
`displayName` field inside the `widget-area-layout.v1` body. Sharing a dashboard
discloses those titles to its recipients, including when the referenced widget
definition remains private. The canonical layout writer materializes names when
sharing and when adding widgets to an already shared dashboard; instance renames
use that same writer. It copies no definition body, connection or credential.
Names retain the layout's existing Plain/E2EE Artifact protection and never
enter the coarse server-visible kind metadata.

These stored readers drop unknown fields after mode and ownership admission,
without weakening required identities, private-selection checks or strict write
admission. The [stored-reader policy](compatibility.md#widget-and-organization-stored-readers-03-development)
also covers the generic Artifact body and separately bound private-revision
envelope; stripping an obsolete body field never makes it private attribution.

The in-progress 0.3 binary extension keeps the opened body inside this same
envelope: it is either text/null or a strict `{ blobId, mime, sizeBytes, sha256 }`
reference. MIME and the plaintext integrity hash stay inside the document's
encryption boundary. The private storage owner holds the referenced bytes;
E2EE payloads use the existing per-Artifact key and AES-GCM byte framing, while
plain payloads use the existing server-managed at-rest policy. Neither path
uses the public uploaded-file URL owner. Authenticated blob reads recheck the
Artifact's current authority and Account mode, and key-holding clients check
the opened bytes against the reference before preview or download.

**In 0.3 development.** Machine-scheduled Social posts keep their Account-key
E2EE Collection row. A person who explicitly opts in to Cloud scheduling for a
Cloud-placed site allows Home to read a server-sealed copy of the approved post
and its publication receipt. The scheduled Run carries a wrapped Artifact key
bound to its media revision, requester, Team, post, time, provider and worker
recipient for E2EE Accounts. The Growth worker (`growth_worker`) opens that key
for the admitted attempt. Plain Accounts instead bind the same Artifact revision
without an Account key or worker recipient; Home opens its server-managed at-rest
blob only for the admitted Run. For Meta posts, the public API checks the delivery
grant against the active Run on each fetch and serves the pinned revision in memory.
The stored Artifact blob retains its Account-mode storage policy. A settled Run or revoked grant
returns 404. Home acquires only the explicitly selected, consented Cloud
credential for that requester; it cannot open an Account-key E2EE credential.

After post-quantum writer activation, Home publishes the configured Growth
worker X-Wing draft-11 public key to authenticated clients. The CLI and UI use
the shared OTHER envelope with the Artifact purpose, and Home admits the
current worker's key ID. The worker's seed stays on the worker. When the current
worker public key is unavailable, new E2EE media handoff preparation fails with
`growth_worker_recipient_unavailable`. The worker dispatches stored envelopes
by their parsed suite so occurrences queued before activation can still open
with the configured classical recipient.

The development API mounts `/v1/growth/media-delivery`. The issuer accepts an
admitted Artifact revision, its opened worker key, and the occurrence and attempt
cancel signals. The Growth worker's Social publishing helper issues the URL
for the admitted media and revokes it when publication settles. The
worker and API can run separately against the same database and server at-rest
key. The existing `RepeatKey` store holds the capability digest and expiry,
and server at-rest encryption seals the Artifact key and metadata. The
existing expiry retention removes expired rows.

Issuance requires a configured public HTTPS origin and explicit positive limits
in `HAPPIER_GROWTH_MEDIA_MAX_STORED_BYTES`,
`HAPPIER_GROWTH_MEDIA_MAX_PLAINTEXT_BYTES`,
`HAPPIER_GROWTH_MEDIA_CONCURRENT_BODIES`, and
`HAPPIER_GROWTH_MEDIA_REQUESTS_PER_GRANT`. Request and memory budgets depend on
the vendor fetch pattern and the deployed worker's memory headroom.

Rejected private uploads retain their exact storage path in the existing
Account-owned `UploadedFile` custody with the `artifact-blob-rejected-v1:`
reuse-key namespace until private deletion succeeds. The next binary upload
retries cleanup; Account erasure also treats those paths as private objects,
including candidates whose Artifact was never created. The blob lifecycle
owner classifies this custody; it adds no cleanup timer or public URL.

Development writers validate candidate paths through the canonical private-key
owner before recording custody, so unsupported legacy Artifact ids cannot leave
undeletable cleanup records. Before a candidate's private write begins, they
capture a pending write in the same Account-owned custody under the Account fence and current
active-status admission. It stays pending until admission or terminal discard;
conversion stages become ready only after their private write completes.
Account erasure checks this custody under the same Account fence and refuses
retirement or physical deletion while any candidate is pending. The Account
stays active with its token epoch unchanged, so the writer can finish and the
owner can retry erasure with the same credentials. Pending state
is never cleared by an arbitrary expiry. Recovery after a process failure leaves
a write's terminal outcome unknown and remains an unresolved development
follow-up; this fail-closed phase does not claim complete crash recovery.

Development Account-mode conversion stages each distinct current/retained blob
privately before submitting the existing signed Account transition. A stage is
Account-owned `UploadedFile` custody in the `artifact-blob-conversion-v1:`
namespace, not a readable Artifact or a mode change. The signed directive binds
the source bytes' SHA-256, target stage identity, target bytes' SHA-256 and target
envelope kind; it carries no inline binary bytes and retains the owning signed
request's 8 MiB budget. The Account transaction rechecks source custody and the
complete retained set, then atomically replaces head/history, resource keys,
recipient wraps and private blob locators. Displaced files become rejected
cleanup custody in that transaction. Exact replay verifies target bytes as well
as the committed document versions; cancellation cannot delete an activated
stage. Account erasure treats both staged and rejected custody as private.
These development contracts do not certify a deployed binary-capable server.

The same development Account conversion refuses with the existing
`artifacts` / `migration_incomplete` result while an Artifact has an active
anonymous or signed-in link, or a retained Happier Cloud Design publication.
That publication stays encrypted after expiry because the owner can renew it.
The migration inventory carries the Artifact
sharing owner's retained-audience projection, so client preparation stops before
content encryption or private uploads; the transaction owner also refuses before
any Artifact write. A Plain link has no client data-key envelope, and the server
does not hold its URL fragment to wrap a replacement E2EE key. Existing E2EE link
envelopes likewise cannot open the conversion's replacement key. Refusal preserves
the content and links. Revoke the links through their existing sharing controls,
retry conversion, then issue new links. Already joined named grants keep their
independent lifecycle. Keeping previously issued URLs across an active-link
conversion requires a separately approved fragment-acquisition flow; it is not
supported by this development transition. An older inventory without the audience
projection is unavailable, rather than evidence that no links exist.

The owner-scoped Artifact conversion
inventory includes a data-key purpose derived from the stored Artifact kind.
The client opens a Home Account Notice with the `account-notice` purpose,
checks the opened header's kind and uses that purpose for the replacement key.
A mismatched purpose refuses conversion before the affected row is written.

Development ordinary Artifact body history uses `ArtifactRevision` rows keyed
by Artifact id and body version. Successful updates retain the displaced stored
body bytes in the same transaction; plain server-sealed history uses the same
Artifact/body at-rest key path, and E2EE history uses the document data key.
Revision reads and restores recheck current grants and the owner's persisted
Account mode. Restore atomically advances the current header and body versions,
using the key-holder's kind-owned header projection for the restored body,
and preserves historical rows subject to the operator's retention count
(default 10) and the [Project Design source pin policy](actions.md#ordinary-account-artifacts-development).

Development ordinary Artifact create/update/restore/retirement transactions use
ReadCommitted with the existing ordered Account publication locks acquired
before reading Account mode, the head or storage budgets. The owner is included
even for an unshared Artifact. Audience discovery is repeated after locking;
a newly observed recipient replays the transaction through `inTx` rather than
extending its lock order. These locks serialize Account quota and document
revision changes while avoiding Serializable conflicts with unrelated cursor
publications. SQLite retains its single-writer transaction boundary.

The development restore request may additionally carry a key-holder-sealed body
envelope for the selected revision. Omitting it retains the previous restore
contract. Plaintext replacements must preserve the selected body content; E2EE
replacements remain opaque to the Home. Both paths retain the selected blob
identity and use the existing grant, mode, quota and header/body CAS owner.
Development revision actor/restore metadata is stored separately from that
shared body: `Artifact.provenance` and retained `ArtifactRevision.provenance`
carry a versioned envelope bound to the Artifact id and body version. Writers
with an admitted actor stamp that person or Agent/session; restore records the
restoring actor and selected version. A generic update without an admitted actor
retains the existing private provenance when a skill creator is present, rather
than inventing a new revision actor. Missing metadata means unknown attribution,
not the last known actor. Header-only edits do not invent a new body save.

For newly written skill records in 0.3 development, optional
`ArtifactRevisionProvenanceV1.skillCreator` uses the existing `ArtifactSavedByV1`
shape to retain the admitted record creator independently of `savedBy`. The
key-holding Artifact create/update/restore owners initialize or preserve it;
editing and restoring never substitute the latest writer. Legacy absence stays
unknown. A new written copy uses its recipient-side admitted creator, rather
than inheriting the source's private attribution. Registry and plugin origins
keep their upstream source semantics.

Skills list/read and acknowledged create summaries expose this field as
`creator` through the same authorized private-metadata reader. It is absent
from bundle files, ZIP exports and template content. Knowing a creator Session
id grants no access to that Session. Creator attribution follows the private
provenance envelope and grant-key boundary below, including plain Account mode;
it adds no server-readable creator index or Account setting.

Prompt Library's development read adapters retain this opened revision actor.
`prompt_doc.get` discloses only `provenance.savedBy`, without workspace source
paths or restore details. Approved Action replay stamps the original admitted
author rather than relabeling the body as authored by the deciding UI. The
Instructions footer reads an approver separately from the existing executed
approval receipt matched to the exact Home, Artifact and body version; it does
not add an audit ledger or write approval metadata into shared document content.

The owner's persisted Account mode controls this private envelope. Plain mode
uses the ordinary plain stored-content envelope and the server's existing
at-rest sealing, without client key material. E2EE uses an independently generated
data key: `Artifact.provenanceDataEncryptionKey` wraps it for the owner and
`ArtifactKeyEnvelope.encryptedProvenanceDataKey` wraps it for authorized grants.
It is never derived from or wrapped by the publicly shared content key. Public
link responses contain neither the private envelope nor its key; owner/grant
reads and history open it through their existing authorization boundary.
If a grant has its content key but no delivered private key, the server omits
private metadata for that caller; ordinary content remains usable with unknown
attribution. Supplied but inconsistent private metadata fails closed.
Authenticated header-only inventories carry the current body version and the
same recipient-private envelope independently of whether document bodies are
requested. The Artifacts browser opens this metadata on a cold list refresh;
background Session and Inbox indexes defer attribution. Demanded skill headers
open private provenance without reading bodies: the CLI header port carries it
with the actual body version, and UI filtered skill and bundle reads open it
through the existing captured Action reader. Unfiltered background UI inventories
still defer attribution. Unreadable private metadata does not erase a readable
classification header. Body and exact reads retain private-metadata validation. Background body hydration
is limited to open approvals and private Account notices consumed by the Inbox;
settled approval bodies are demanded by their mounted transcript. Worker
failures propagate to the existing sync retry owner rather than publishing
locked replacements; completed cryptographic refusals still produce locked
rows. Background decrypt failures stay in developer diagnostics. Ordinary
document bodies remain lazy. Public-link inventory/content paths do not gain
this metadata or its key.

In 0.3 development UI source, an unchanged header refresh retains an already
opened body only when the header/body revisions, raw header, storage mode,
owner and caller access match. E2EE retention also requires the exact content
and private-metadata key envelopes that opened the row; missing custody or a
locked incoming row discards the opened body. This is an in-memory presentation
projection, not another persisted format or authorization source.
When a view needs a body or binary/HTML preview, one finite captured Home/Account
operation opens the head, performs the existing recipient preparation and reads
the preview content. Only that operation's opened row is reused for its blob or
isolated-shell read. Later downloads and retries obtain fresh authority; cached
presentation rows never replace those reads or their mode, access and integrity
checks. Account retirement and cancellation suppress unsettled results.

Live Artifact create/update events carry the same private envelope and the
recipient-qualified wrap projected by the existing access owner. An editing
grant's wrap is not substituted for the owner's. An incomplete update without
private metadata leaves an already-loaded attribution unchanged; a delivered
envelope for a newer body revision replaces it after authenticated opening.
Host-stamped workspace publication facts (Session, run, Machine, workspace path
and source hash) are part of the same private revision provenance. The shared
file-publication owner returns them separately from the public preview header;
UI and CLI key holders preserve them through rewrite, restore and Account-mode
conversion. The public header carries preview metadata such as title, kind,
MIME and byte size. The Artifacts browser reads source attribution from the
private envelope.
Workflow's kind-owned public-header projection removes historical `savedBy`
from new writes, restores and list results; private metadata alone owns saver
attribution. Workflow write admission rejects that undeployed header field;
stored readers discard it without making the remaining known header unreadable.
Earlier unfinished 0.3 writers placed attribution inside shared content.
The one-way 0.3 upgrade does not preserve or migrate these development
intermediates, and this change cannot recall bytes already disclosed.

The Account encryption transition carries every retained body and private
revision envelope through the same signed Artifact migration item, checking the
complete revision set and source bytes before replacing the head, independent
keys, recipient wraps and history atomically.
Older documents with no history supply an empty revision set. History is never
silently discarded or interpreted under the target mode without conversion.
The key-holding migration opens raw header metadata, not the Artifact viewer's
display-normalized header. Crypto conversion preserves arbitrary metadata except
the obsolete public Workflow saver field;
strictly admitted Workflow headers advance their embedded revision with the
physical head versions. Display defaults are not persisted by this migration.

The development Settings transition drains the Account-owned
`GET /v1/account/encryption/artifacts` inventory, rather than treating an ordinary
Artifact list page as the complete census. Its pages include raw head content and
every retained body, including archives linked to inactive retained Plugin UI and
Package Asset releases. Availability qualifies those rows against the exact
immutable release link and archive descriptor; the keyholding client verifies
opaque archive content after opening it. This transition-only reader does not
make protected archives visible through ordinary Artifact APIs or reactivate
hosting. The captured Home/Account producer rejects changed authority, mixed-mode
content and non-advancing pages. Blob preparation and the final complete-set,
version and source-byte checks remain with the existing signed Artifact migration
owner; paging is not a new inventory ceiling or a second commit authority.

Development document sharing uses `artifactAccessService.ts` as the common
HTTP, socket, write and audience authority. Direct Account, Team and Group grants
resolve against current membership; owners and admin grantees change grants,
while only the owner may assign admin. Other grantees may inspect them.
Grant mutations report the caller's resulting access. A committed self-revocation
that removes all access succeeds with `access: null` and an empty `grants` roster;
subsequent reads remain unauthorized. This mutation response is final; opening
the document and preparing recipient keys require remaining access. Grant-list
responses still require live access. This is an in-place development-only grant contract; the 0.2
predecessor has no document grant endpoint.
Shared documents retain the owner's Account encryption mode
and plain at-rest storage path. Grantee changes use content-free AccountChange
wakes and a fresh authorized read, not the owner's legacy Artifact payload event.

Plain documents require no client data key or recipient envelopes. E2EE documents
stay opaque on the server: a current key-holding client seals the same document
data key to each eligible recipient's verified content key. The recipient census
binds preparation to the caller's opened envelope; the separate envelope commit
rechecks the document key, live access and canonical
`content-public-key-sha256:<hex>` fingerprint. Reads project only that caller's
current envelope, never the owner's envelope to a grantee. Missing or rotated
recipient keys leave content unavailable, and the existing document encryption
transition invalidates old recipient envelopes. The development UI and CLI use
the same Artifact access Action owner and workflow, role and Launch Profile kind
adapters. The UI's captured Account context supplies the grant HTTP transport;
its Artifact sync opener runs recipient preparation on encrypted grant-aware
opens and after grant list/set/remove. Plain documents do no recipient-key work.
An exact read of a granted encrypted Artifact by a Plain Account returns
`recipient_key_unavailable` with reason `plain_account` when content cannot be
opened. Home classifies this from the persisted recipient Account mode after
grant admission. A Plain Account can read a granted Plain Artifact without
client key material.
A signed Session's grant set or remove carries the requesting Account through
the Artifact read, grant write and recipient-key preparation. Home checks the
requester's Artifact grant-management access and, for a Deployment Link, the
requester's current Environment management access.
A member who joins a granted Team or Group later gets their envelope from the
owner's app on the Team-change wake and reconnect that also repair Team labels,
Saved Secrets and Tasks, through the same owed loop
(`prepareOwedResourceRecipientKeysV1`). The app asks the owner-only owed census
(`GET /v1/artifacts/access/recipients/owed`). The server considers owned Artifacts
with direct grants and Deployment content that can inherit Project Source readers.
Source readers admitted as Accounts or Team members can open the full Deployment receipt history.
Group Guests can open receipts for a Link whose Artifact grants them access and for its successors after a relink or Move.
These Source scopes include receipts created before the grant. A Group share on an Environment Artifact also grants direct access to receipt Artifacts published for all of its Links.
A receipt outside the Guest’s scope returns 404. Revoking a Link grant ends inherited access on the next request and the next repair wake. Previously delivered keys cannot be retracted.
Home reads one candidate page per request and returns the continuation cursor
even when the page owes no envelopes. Each item is the owner census narrowed to
the recipients still owed envelopes, using live membership, Source attachment
and custody, and the stored envelope rows. The owner's app follows the cursor
and seals and fence-commits only the keys from returned censuses. A Plain Account
skips this repair. Until the owner's app is online, the member sees the Artifact
as locked.
The 0.3 development startup selected-detail batch returns exact authorized
content and the recipient census under one read-only capture. Its opener shares
the exact-read key-preparation owner: a changed caller envelope still fails
before detail publication, and any prepared keys still use the canonical fenced
commit. Header-only inventory reads and unopened document bodies retain their
existing lazy behavior; Plain batch results require no recipient census or
client encryption material.
The development Account-transition builder reads the recipient census through
its captured Home/Account request and wraps the replacement Artifact key even
for recipients whose old envelopes were current. The signed migration item
carries the required source owner-key token (the explicit plain marker for a plain
source) and required prepared subset, which may be empty. Under the existing
Account transition fence, the Artifact migration owner checks that token and
content revisions, replaces ciphertext and key, deletes old recipient envelopes,
and uses the same commit owner to insert only recipients with live access and
matching verified content-key fingerprints. Unprepared or changed recipients
remain locked until a later key-holder pass. Plain targets carry an explicit empty
recipient-envelope list. This is an in-place 0.3 development contract: requests
omitting either field are rejected, and the 0.2 transition had no Artifact directive.

Plugin Account-hosted UI and Package Asset archives use this same mode-aware
Artifact envelope, not a separate encryption format. The client requires explicit
Account hosting consent before publishing bytes; install and trust are not
consent. Package Asset publication seals the verified archive through
`activePluginAccountHostedArtifactRead.ts`, and its protected reader opens it
through `activePluginAccountPackageAssetRead.ts`. Release links and integrity
descriptors remain server-visible metadata in both modes. Availability owns the
qualified release link: disable-and-remove atomically removes the link and its
Artifact, while disabling hosting alone prevents later publication.
Current plain archive publication, immutable-slot rejoin and qualified reads do
not require an older component's stored-content declaration. The same Account
mode, access, hosting-consent and archive-integrity owners still admit them;
removing a component-version guard does not bypass those checks.

The release link keeps the contribution selection and generated `artifactId`
separate from the Account storage carrier's `accountArtifactId`. Byte providers
(daemon, packaged app, or Account hosting) are interchangeable sources for the
selected digest; none can admit a release or renderer. Clients verify the selected
digest before adoption, and persistent physical bytes are partitioned by server and
Account rather than by projection generation or app/runtime compatibility metadata.

In 0.3 development source, an E2EE web plugin frame reads its selected hosted UI
archive through `activePluginAccountHostedArtifactRead.ts`, opening the existing
encrypted envelope on the client before digest-qualified adoption. No decrypted
archive is sent to the server frame endpoint. The initial guest document receives
verified files and public mount bootstrap facts, never client keys or host
credentials. Those files enter the existing opaque HTML bundle frame under its
generated-only nonce profile intersected with its no-network CSP URL ceiling;
this permits sandbox-local runtime code creation through readable nonces and
`data:` modules, unlike the stricter plain server frame's `script-src 'self'`.
This accepted difference adds no frame, network or host-storage escape, and Host
API access remains limited to the plugin's own grants (see
[the plugin-frame security contract](plugin-platform.md)).
Account retirement, release withdrawal and disable
pushes revoke the same selected lease and remove the document. Plain Accounts
retain server-issued browser frames and require no client data-encryption key.
This adds neither another archive/encryption format nor a public share, and does
not broaden the general caller-authored HTML CSP.

## Access keys

For shared-Machine Workflows in unreleased 0.3, background execution retains the
starting Account's Settings and saved-secret operation context. Connected-service
materialization borrows that admitted Workflow's requester bootstrap only when
its Run, process generation, Home, Machine, installation and attribution match.
Capability preflight carries the same in-process Workflow Run identity.
It cannot substitute the custodian's credential, and an ordinary detached Run
cannot borrow another Account's Workflow custody. The runner-identity and
requester-context owners are `daemon/connectedServices/runs/runnerIdentity.ts`
and `requesterAccountContext.ts` under CLI source. This permits the requester's
own selected Agent credential on the admitted installation; it grants neither
new admission authority nor server read access to another person's private Runs.

A direct start on another Account's Machine requires the requester's confirmation
before Home mints the relayed authorization. Home binds the confirmation to the
Run ID and checks the Machine's custodian and the requester's effective access
class against the confirmation. For plain Accounts, Home also compares the
normalized start input against the confirmation. For E2EE Accounts, Home uses
the Run ID for the input binding and cannot compare the encrypted start input.
The receiver can still require its own review. Home rechecks the custodian and
class at admission, and the Run claim receipt prevents reuse even after deletion.
A direct start has no time limit of its own. A Restricted grant withholds the
requester's Account credentials.

- `AccessKey.data` is treated as an **opaque encrypted string**.
- The server does not decode it or inspect its contents.

The 0.3 development schema binds an AccessKey to the exact requester
`(accountId, machineId, sessionId)` tuple. Its Machine foreign key references
`Machine.id`, not the Machine custodian's Account: Session ownership and Machine
custody are separate. The schema transition preserves existing key bytes and
versions. This structural preparation does not admit foreign requesters by
itself; grant admission and a verified requester runtime channel must authorize
that flow before it can create or use a tuple.

Requester bootstrap remains development work. Its ordinary owner metadata is
sealed with the requester Account's crypto material, separately from the Session
DEK. Ordinary startup/model updates can change that owner projection; retaining
an unchanged owner envelope therefore does not make a Session-only key sufficient
for the full runtime. The selected documented D3 path prepares the ordinary
requester's credential in per-Session private custody, with truthful Account-wide
sign-in and OS-visibility disclosure before launch. It is not Session-scoped auth,
a failure-triggered credential upgrade, or permission to use the custodian's
sign-in. Plain Accounts remain token-only and never acquire fabricated E2EE keys.
This selection alone establishes neither reachable shared launch nor cleanup.

Browser-created Sessions in unreleased 0.3 retain the same installation-sealed
requester bootstrap on their admitted onboarding Pending record. The server
stores only the sealed box, excludes it from ordinary Session and Pending
projections, and exposes it only to the receipt's authenticated Machine
installation while that Pending row is queued and undelivered. Reconnect discovery uses
that existing Session–Machine binding, so the browser can close before the
daemon starts. The existing requester custody owner opens the box, verifies the
bound Session and requester admission, and persists its ordinary protected local
custody before acknowledging consumption. Consumption or Pending termination
clears the server copy; local custody keeps its existing lifetime. An unreadable
or conflicting local custody record cannot fall back to the capsule or the
installed owner's sign-in. Plain requesters carry their token without E2EE keys.

In unreleased 0.3 development, shared-Machine Workflows reuse this ordinary
requester context. A Machine `use` grant admits Workflows and schedules through
the same Machine access owner as requester Sessions. The requester's client seals
it to the selected installation. Trigger authoring delivers the sealed message with
`daemon.workflowRequesterCustody.v1`, carrying `scope: 'workflow_trigger'`,
the trigger id and its Automation id. Direct one-occurrence starts retain custody
under the Run id. The existing requester credential owner uses the same local at-rest handling as
Session custody. The full-sign-in disclosure states that trigger custody stays
on this Machine until the trigger is turned off. A direct Run retires at terminal;
disable/delete retires trigger custody after its admitted Runs finish. A
definite admission refusal retires newly introduced custody; an unknown reply
does not pretend admission failed.

An owner starting on their own Machine keeps the existing daemon credentials;
no requester context delivery is required. Ordinary Run Account operations keep
their existing Account authorization, including Start's lookup and encrypted
recipient census before a Run exists. The canonical storage operation classifier
applies the admitted-installation requirement only to execution. Signed Actions
still require their existing purpose and target authorization. The admitted
installation is execution authority, not a new human read grant.

An encrypted Account's schedule on somebody else's Full Machine also needs its
Workflow there, because that Machine never receives an Account key or recovery
key. At save, the person's device seals one copy to the installation's X-Wing key
(`sealKeptWorkflowStartV1`): the Workflow and the Workflows inside it, the folder,
the launch facts a start reads from their settings, the public key each Run is
sealed for, and the AI accounts its steps use: those a step names, or the person's
default for its Agent. An account comes along as it does for a Run they start
there: an access token without what renews it, or an API key. No other saved secret
is in it, and never an account of the Machine's owner. The box opens only for that
Home, Account, Automation, trigger, Machine and installation, and it is kept in the
trigger's own requester custody, so turning the trigger off or losing access
deletes both. A step such a start always refuses is named at the save
(`readWorkflowSessionContentPlacementRefusalV1`). For each due start, and for "Run now", the Machine derives one Run
key from its installation key, bound to the Account, trigger, Run and due time, and
seals it to the person. A step whose account's token has ended stops and names that
account; the schedule stays on.

The trigger's encrypted content records what was sent: the versions of the Workflows,
which version of which account, and the Machine, installation and public key it was
sealed to, and the person's Off and Ask choices for what the Workflow does. When a Workflow, an account
or one of these choices changed, or an account was disconnected, the
person's App saves the trigger again as it is (`observeAccountsKeptElsewhere`). Their own
computer does the same after it replaced an account's token, and once when it starts
(`renewKeptWorkflowAccounts`), and so does a command that changes one of these choices
(`renewKeptWorkflowStarts`). It needs their saved sign-in with the Account key, so a
Restricted or hosted computer, or one that only holds a guest's sign-in, never does. Without
the person, that goes only to exactly the recorded Machine, installation and key, and
only with Workflow versions they or their own Agent saved. Otherwise nothing is sent,
and the trigger says that it needs their save. Only schedules work this way. A trigger visible to a Team
and every other kind of start stay refused there.

A schedule can belong to a Session of the person that runs on that Machine. Then the
box also names the Session and a digest of its key (`digestScopedSessionKey`), which
the person's device computes from the Session it opened itself. The key is not in the
box. The Machine compares Session, Home, Account, Machine, installation and digest with
its own kept record of that Session, when it takes the box and again at each start
(`keptWorkflowSession.ts`), before it opens or writes anything. It then opens the key as
it does to run the Session again; the key stays in that Run's requester custody until
the Run ends. If the Session is gone from there, or has another key, nothing is written
and the Run ends with `workflow_conversation_unavailable`. A Session that isn't running
is started for the waiting message like any other.

The box also names every other Session of the person on that Machine that a step or an
input value of this start names (`namedSessions`, `readNamedSessionIdsV1`), in the same
way and with the same comparison. If one of those can't be opened when the start is due,
the other steps still run, and the step that uses it ends with
`encryption_material_unavailable`. A named Session on another Machine never goes in. The
save succeeds. The trigger's encrypted content lists the steps that need those Sessions,
open the person's private Project records, or send to their notification channels
(`failingSteps`, `listStepsFailingWithoutAccountKeysV1`). That Machine can't open the
records those steps need. The App names the steps when the schedule is saved. A Session
that only an earlier step finds has no key there either. The folder in the box says where the Run works; the
person's own reference to a Project beside it isn't used there, because that Machine
can't open it.

Accepted limits: whoever controls that Machine can read the Workflow from the save
on, and can work out the keys of the Runs it started for this schedule. The Home
decides when a start is due, and so also when and how often the Workflow of a Session's
schedule writes into that Session. It names the installation key it is sealed to, as it
does for a Run the person starts there themselves. Whoever controls that Machine can
use the AI accounts in the copy until their token ends, and an API key until the person
replaces it at the provider. The Home can show the person's App an older copy of the
trigger's content, so a renewal could go to a Machine they chose earlier for this
trigger, never to one they didn't choose. After the person's Account key
changes, the schedule waits until it is saved again.

The Automation association stays inside the sealed message and protected local
custody record. Existing guest Account-change and reconnect observation reads
the exact Automation inventory to retire deleted or disabled triggers after
admitted Runs drain. A new trigger's custody stays pending locally until its
enabled binding appears in that inventory. A read before publication preserves
the same protected requester context. The author still cleans up a confirmed
save refusal.

When the requester's access to the Machine ends, the Home's access-loss message
(`daemon.machineAccessLoss`) retires all their trigger custody there; an admitted
Run keeps it until it ends. A Machine that was off names the people it keeps
trigger custody for when it reconnects, and the Home answers for those without
access. No answer keeps the custody. A Machine that never reconnects keeps its
copy. The trigger's schedule reads as
held with `machine_access_ended`.

A schedule on another person's Machine runs with the sign-in it was saved with. Without it no
occurrence starts, and `readScheduleComputerHolds` says why: `machine_restricted`, `sign_in_ended`
(Restricted access ended it and access is Full again) or `signed_out` (the person ended it). When
Restricted access ends the sign-in, the same transaction adds a `machine_restricted` row to the
schedule's History. Only that row leads to `sign_in_ended`, and only `sign_in_ended` lets the
person's App or terminal save the schedule again by itself.

Known limit: the sign-in of a Session that stopped stays on that Machine until the
Session is next used after a clear refusal, or is deleted. The person can end it by
deleting the Session. A resume brings no new sign-in, so access given back finds it.

Each direct start and occurrence uses the existing Machine admission owner as
the requester. The accepted Run assignment retains its admitted installation.
Only that installation's daemon receives the content-free wake/cancel hint.
The verified Machine connection owner replays the same hint for active admitted
assignments on connect, including when a daemon reset has lost all requester
custody. Heartbeats do not repeat this inventory read. A missing context can
only fail that installation's admitted Run through the existing content-free
refusal; it grants no read, claim or execution authority. Existing terminal
outcomes remain unchanged, and unfinished child custody remains pending.
The daemon selects the custodied requester credential before claiming, so Run
ownership, accepted-snapshot Account binding and Account-recipient envelopes
remain unchanged. Executor storage calls bind the installed proof to that
assignment and the requester's active Run; they do not re-evaluate the human
grant per step. Session steps reuse ordinary requester bootstrap and the exact
Session–Machine access-key binding. Revocation refuses the next admission;
already-admitted Runs may finish.

Missing local custody is a visible, recoverable refusal:
`requester_custody_unavailable`. The same installed proof may settle only a Run
admitted to that installation into that terminal refusal. This power discloses
no Run content and grants neither claim nor execution authority. The person
starts again, or follows what the schedule says; no retry loop is added.
Machine custody never makes the custodian an API reader or key recipient for
the requester's private Runs, nor gives the requester access to the custodian's
private Runs. Guest Agent steps must select the guest's own Connected Account
credentials. A custodian-owned profile or native login is refused rather than
borrowed; a missing selected profile preserves the typed
`connected_service_auth_group_authority_active_profile_missing` cause and asks
the person to select a profile in their own Account and update the Workflow.
As with Session custody, people with local terminal or agent access can inspect
credentials deliberately delivered there.

Admitted requester Account effects use host-local ports on the existing
`ExternalActionExecutionAuthorizationV1` carrier: the requester's Project-row
cipher, qualified Artifact reader, captured-Home HTTP signer and fresh custody
checks. These ports are non-enumerable and are not part of its strict wire
schema, approvals or serialized outputs. They do not expose the custodian's
bearer or turn Machine access into private Session access. An original Session
Action additionally carries its installed source's Home-authenticated origin;
the receiving host retains that caller's permission ceiling and automation
authority rather than treating the ordinary Account credential as a present
user. Current source publisher, Session tuple, installation and grant checks
remain at their existing owners. This is development integration, not a claim
that every requester lifecycle or a loaded cross-account journey is verified.

Ordinary Action-driven Session creation reuses that admitted requester's full
encryption-currentness fact through a host-private input. If no admitted fact is
present, its existing signed requester reader supplies the observation; birth
and creation-key rejoin consume the same result. Plain requesters remain
token-only even on an encrypted custodian's Machine. The existing private-effect
authority owner refuses `template.instantiate` and `session.spawn_new` with
`requester_account_material_unavailable` when the admitted requester is E2EE and
the executor still holds another Account's credentials. A readable template
source supplies no requester encryption custody. Prepared requester executors
and ordinary own-Account E2EE creation retain their existing custody path.

In 0.3 development, a host process shares one encryption-currentness
observation across live requester custody and its authenticated Machine connection
for each exact Account and Home. The portable sync-client observation is the
single fact owner; CLI/UI wrappers translate transport and Settings/Follow events,
not a second settled mode cache. Each admission owner confirms the
credential's Account with the authenticated profile read before registering
that observation. The existing authenticated
`update-account` publication carries the committed mode and key fingerprints;
the HTTP currentness route uses the same server projector. A subscription or
reconnection reads that fact once, and a known connected observation avoids
recurring encryption reads. Disconnect, explicit withdrawal and a malformed
matching publication make the fact unknown and refuse existing private
decisions. A subsequent admission can re-read unknown state. Unrelated profile
updates and other Accounts do not change the observation. The last custody
holder releases the channel when its invocation, Session runtime or Machine client retires.
When the channel cannot be constructed, the existing fresh HTTP path remains.
Descriptive Account storage and daemon memory, connected-account, Project-row
and Machine-key readers can consume that encryption identity while a holder exists;
their content, credential, signed-request and native-effect admission remain
independent. Exact Account-cursor witnesses use fresh HTTP. The UI can scan
Settings history using the connected encryption witness and the independently
observed Settings head. A gap or unknown head requires a fresh read. History
rewrites confirm mode, key fingerprints, write format and Settings version
against fresh Account currentness before sealing. The existing CAS checks mode,
key fingerprints, Settings version, recorded content and transfer revision. An
encrypted replacement keeps its recorded storage mode and uses the admitted
Account write format. The Home checks that format under the Account write fence. A subscribed unknown/disconnected fact
refuses identity reads; it does not consult a settled mode TTL. Final private
disclosure and sealing phases retain fresh authority. Scopes without a holder
retain fresh HTTP. Workflow Trigger reads can open their saved content using the
captured Action Home's connected witness after the Action carrier is admitted.
The host still takes a fresh currentness witness before disclosing each result.
Workflow Definition lists summarize structural Automation trigger facts without
opening private Automation display labels.
Workflow Run display opens content using the same read owner and validates the
key fingerprint before opening sealed content. Overlapping HTTP fallback reads
with the same captured Home transport, credential scope and mode revision share
pending work. Each reader can cancel independently, and the last departure
cancels the request. An exact authority read starts a fresh request. Saved Secret
material reads use the same owner for their post-read mode check.
The Machine client registers only after its authenticated Profile matches the
credential subject; an initial missing currentness route releases its holder and
leaves the existing readers usable with older Homes. Transient initial failures
stay unknown and recover at the observation's next read or reconnect. This is a
development source contract, not evidence of a loaded daemon's idle traffic.

Requester Session custody distinguishes a rejected authorization from unavailable
Home evidence. Transient HTTP or transport failures during fresh Profile, Session
or Machine verification refuse the operation with
`project_requester_home_unavailable`; they do not retire the captured Saved Secret
snapshot. A subsequent operation must verify current authority again before using
that snapshot. An explicit denial or changed Account, Session or installation
still retires the captured material. The Machine verifier's existing boolean/null
adapters remain fail closed; requester custody uses its error-preserving reader.
Workspace Sync source and target custody make the same distinction. An
unavailable exact-credential Account observation preserves the private recovery
record without admitting execution; definite Machine access withdrawal still
retires it. Another valid credential's observation does not prove withdrawal.
Cold binding consumes its own fresh HTTP identity when it has no registered
holder. When it borrows a live observation, the observation owner keeps that
exact credential reference and identity current through the binding's other
reads; a surviving peer cannot extend a retired borrower's lifetime.
This is a development-source contract, not loaded-runtime certification.
Signed-root, Session, grant and installation checks remain at their existing
admission and effect owners; observing encryption currentness does not replace
those checks.

In development managed Machine preparation, bootstrap material and native
credential headers are acquired once for the admitted invocation. The file
materializer admits acquisition under its existing owner lock before writing
private bytes. Subsequent local steps preserve cancellation and private-material
cleanup without rechecking the same remote admission; a later invocation must
acquire authority again. Managed finite wake likewise admits the original
requester, signed root and exact guest once, then carries that admission through
local preparation. Every actual destination server request still authorizes its
own operation. These are source contracts, not loaded-runtime certification.

Installed external Action admission preserves the same typed unavailable-Home
failure for a retryable Account read. Its existing pre-open transport reports
`target_unavailable` before opening protected input or running an effect.
Authentication and envelope refusals retain their existing fail-closed results.
This applies to plain and E2EE Accounts without changing their envelope or key
requirements.

Requester identity reads consume the Account self-profile projection through
the existing profile HTTP owner. Unrelated connected-account catalogs and pool
policies do not participate in identity admission. The requester identity must
still match, and persisted Account-mode, encryption-currentness and material
checks remain at their existing owners. A profile parse failure reports
`internal_error` with a sanitized `requester.profile` Action failure cause before
protected input is opened. A validated HTTP 426 upgrade requirement retains its
`client-upgrade-required` cause; neither refusal is evidence of a ciphertext
failure or permission to reinterpret encrypted content as plain.

Installed Action custody separates its local installation and observed
encryption checks from fresh Home identity and signed-root verification. After admission, private
HTTP preparation consumes that same custody; Home still verifies each signed
request's exact effect, principal/grant and epoch at the destination. This does
not cache a Home authorization. Preparation retains the admitted exact Home
binding; fresh effect verification rechecks its live identity. The installed finite runtime carries the
admitted context through local preparation and explicitly revalidates Machine
and original-root authorization before worker-copy admission and native setup,
Script or Exec effects. A pushed mode/key change, disconnect or retired custody
refuses local preparation, including after an awaited native-tool probe; a
revoked root refuses the final native admission. Session bootstrap and the
distinct SOURCE/controller preparation proof retain their existing checks.

In 0.3 development, deployment health, drift and log reads carry a closed
`deploymentReadAdmission` projection in the existing Action envelope and signed
binding. It contains only the Action, Environment, receipt, target-link, Machine
and installation ids, plus drift revision or log kind. The binding remains the
sole Home authority; service names and full native operands stay inside the
Account-mode input envelope. The client opener and installed receiver compare
the projection with decoded input before acceptance. Each signed read or exact
root relay rechecks current Source authority and the selected stored references;
Artifact reads are limited to references derived from those records. Health and
drift require the active runtime receipt and installation. Historical log reads
retain the selected receipt after a builder change or Environment tombstone;
the native log owner must still prove captured placement and occurrence and
apply redaction before native I/O or disclosure. This binding is not evidence of
native health, drift or log availability.

Semantic database Actions in 0.3 development use that same signed read admission
for deployment credential custody. Its `databaseTarget` is the canonical
structural selection: Home, Project Source, Environment, target link and either
the native receipt/service/database or managed contribution/project/branch/database.
SQL and parameter values remain inside the Account-mode Action input. The opener
compares the selection with decoded input; Home admits Source access and the
executing installation once. Later signed reads and credential acquisition spend
that finite scope without rechecking requester membership. Native acquisition
must name the selected receipt and service; managed acquisition must name the
selected data link and its controller. Existing custody owners select the stored
content and grants. This projection adds no independent database permission or
Environment revision requirement.

In 0.3 development, the database connection Resource carries its semantic
describe input in the protected `resourceContinuation`. The surface launch
input must equal that original describe input. For an Environment, Home
checks the current Link and installation when a page opens a watch, including
for a Link-only Guest. The receiver binds the admitted target to the daemon's
current plugin occurrence. Pages for the same requester Account and exact
Environment database share one producer and receive matching own-write
invalidations through their existing subscriptions. The producer uses the
requester's admitted custody for deployment and secret access. Closing the
last subscription releases the producer and its connection.

The 0.3 development Publish and Prepare Actions use a separate closed
`deploymentPreparationAdmission` on that same envelope and binding. It projects
only the reviewed Source revision, optional existing Environment reference
(and Publish revision), Publish candidate Artifact reference and CAS, or Prepare
workspace-reference key. Repository identity, Compose content and workspace
paths remain in the Account-mode input; the signed binding alone supplies Home.
The opener and installed receiver compare these references with decoded input.
Home rechecks current Source access and captured revisions for the exact signed
preparation reads and root relay. This purpose permits only selected Source and
Environment reads, Publish's exact candidate and existing admitted Machine
inventory, Prepare's exact workspace row, and their Account codec reads. It
does not grant Source or Artifact mutation, a private census, native I/O or Run
storage authority; subsequent effects retain their own approved operation owner.

In 0.3 development source, `machines.setup.apply` uses this carrier to admit
every selected native Machine before the combined Run starts. Its `setup` arm
also projects reviewed app references: each exact Environment and runtime-link
revision, prepared candidate Artifact reference and CAS. Setup Plan carries
only its reviewed app references. Home checks requester Manage access once at
root admission. The receiver compares the projection with opened input; Compose
content stays in the Account-mode envelope. Preparation reads grant no
deployment mutation or Run storage authority.

Ordinary public development setup Apply requests, including Docker-only plans
without app children, retain their requester Account custody. An installed
Workflow's admitted finite Setup leaf instead carries a fresh invocation codec sealed to the selected receiver's
installation key, without the requester Account bearer or key. The publisher
signs the Workflow origin; Home binds the child to a Machine in the parent's
admitted target set and its current installation. Every child preparation operand
must be present in the signed parent scope; minting retains that narrowed scope
without evaluating requester grants again. Both paths preserve the signed
parent identity rather than substituting the publisher's credential kind.

The same installation-key encrypted requester box can carry a closed private
invocation for UI Account-machine Actions: caller provenance and permission/input
ceilings are retained independently of the credential. This is not a public
authority field or a new encryption mode. Missing required provenance fails
closed. Installed RPC signatures authenticate the exact encrypted box, not just
its root and purpose. Account and API-token root issuers capture the persisted
Account mode; neither infers it from keys. A verified API-token root can admit
finite Session effects with its own captured grant without creating Account
credential custody; see [the canonical Action admission owner](actions.md#canonical-owners).

Finite worker, reviewed Service Start and Service Move Sync preparation reuse that same box with a closed
`workspace_sync_prepare` purpose. It binds the exact controller installation and
source/target ref request while preserving the original Action root.
The shared Project preparation classification includes Script, Compute, Service
Start and Move; approval replay retains the original signed input for each.
Only the verified installed sender reseals its admitted requester custody to the
Home-proved controller. The receiving private owner requires the verified SOURCE
request to remain current; it cannot fall back to the controller's credentials.
Service Start also checks the source declaration and selected destination against
the original input before copying; native review still rejects changed effects.
Plain Accounts stay keyless, and protected original inputs are opened with the
requester's existing Account material. These are unreleased 0.3 contracts.

Move's exact incumbent snapshot/Stop and selected-destination status/Start reuse
the signed SOURCE packet and original envelope on the existing RPC carrier.
The root's target and installation stay unchanged. Its private `machine_rpc`
purpose binds the receiving Machine/installation together with the method and
input digest. The closed reviewed-child owner also admits the existing
second-opinion model-spawn child and a Section archive's exact member
`session.stop` child; this is not general cross-Machine execution authority.
The receiver rechecks the retained SOURCE proof and current requester access at Home, opens
the original input with requester material, and compares the exact child before
effects. Move additionally checks its current linked refs. A changed service,
Machine, effect or revoked grant cannot reuse that proof. Private native-preparation HTTP ports expose only
the original requester's required Project/metadata reads while that proof remains
current; they neither lend the custodian's credentials nor mint a new grant.
For Section archive, the unchanged root retains its captured member selection;
the signed child names that exact Session, and Home rechecks its Account and
destination-Machine relationship. Its recipient's read port permits only
encryption/currentness and exact-member detail observations. Ordinary Stop
policy and native admission still apply, followed by the ordinary archive
writer; no bulk writer or borrowed approval is introduced.
Account and paired-terminal requester custody retain their original provenance
and authority across the child carrier.
Plain Accounts remain keyless. This admission extension is development-only and
does not establish loaded-runtime or released verification for these flows.

These seals carry the requester’s Account-wide sign-in to the admitted
Machine installation. Home vouches for the receiving key. The 2026-11-23
owner rule allows the use of an admitted Machine held by another person without
a separate confirmation for sign-in delivery. The first-use notice called for
by that rule still needs verification across callers. Existing target, action
and Account custody checks continue to govern admission. The Machine’s
custodian can inspect sign-in material delivered there.

The installed terminal runtime consumes these same admitted original requester
ports for an accepted Project standalone shell and an exact own local Session
workspace. Current Machine Use and requester custody remain required for each
operation and reconnect; guessed or foreign terminal ids refuse. A read of a
terminal on another person's Machine is admitted once per terminal session:
its signed root binds the Account, Machine installation and terminal id instead
of one page. For each later page Home checks that root's signature and binding,
the request's own Account credential and token epoch, and runs one current
Machine access lookup (current grants, the same custodian and installation, and
the current role). It runs no new admission or mint, and a removed or narrowed
grant takes effect at the next page. A V2 read that opts into a session carries
the terminal id as a plaintext operand (`terminalId`, an opaque per-PTY id),
which receivers check against the sealed input. No app sender opts in until the
Machine-side continuation that consumes the root lands; envelopes without the
operand stay ordinary per-request reads that cannot bind or use a session root.
Writes keep per-request admission, and the
Machine refuses a session root for finite output, which then falls back to it.
This creates
neither an Agent nor a borrowed custodian credential. The original-caller refusal
at the signed finite Project-script ingress remains unchanged.

Cold delivery uses the nonsecret exact placement on the existing Session row,
committed by its admitted runtime publisher. This fact contains only Home,
requester Account, Session, Machine and installation identifiers; it contains no
key, bearer, prompt, title or native conversation content. Publisher close retains
it, and an admitted publisher move replaces it. Pending input and Workflow origin
delivery recheck the exact tuple and current Machine access before using it.
AccessKeys and encrypted metadata never choose cold placement, and a retired
placement cannot redirect delivery to another Machine or installation.

Development work-summary attribution also contains only the admitted Home,
Account, Machine and installation identifiers. Execution Run budget custody and
its existing markers/private lifecycle and terminal-delivery records retain that
tuple; Automation claim and Workflow coordinator custody retain their host's
admission. It is an observation fact, not a credential, Session disclosure grant,
execution authorization or replacement placement owner. Current public Run
projections and Agent launch options exclude the host-local field. Authored Run
requests cannot select it, and missing legacy attribution remains unknown.
Session-owned Run admission takes this fact from the same decoded protected
child credential object, paired with its exact Session, Home and token Account.
An ordinary daemon-launched Session can use its accepted marker only after the
current process generation and command hash match. Metadata and public Run
input never fill a missing or mismatched tuple; the private in-process Action
context can carry an already admitted Workflow tuple without serializing it.

## Embed key handoff (development)

Embedding is an unreleased 0.3 Developer Preview contract; source-level key checks
do not certify the composed browser flow. See [Embedded sessions](embed.md) for
the authority, browser-origin and host-backend trust boundaries.

The Embed frame generates an in-memory X25519 keypair. For an E2EE Session, the
backend SDK opens only the Session copy addressed to that Embed. The recipient
address leaves the sealer's identity unverified. The SDK seals the key to the
frame with the 105-byte `EncryptedDataKeyEnvelopeV1`. The host page ordinarily transports
the opaque envelope without reading the Session key. Plain Sessions carry no
key material.

A limited API token on an encrypted Account uses the same recipient address and the
same delivery. Its record is version 2 of the Embed's binding and also carries the
person's signed statement; see
[Limited API tokens on an encrypted Account](encryption.md#limited-api-tokens-on-an-encrypted-account).

The SDK verifies the opened Session key against its layout-1 shared metadata
before resealing it to the frame. Account-secret-keyed Sessions and layout-0
Sessions return `session_key_not_transferable`. An E2EE backend without content
access returns `encryption_credential_required`.

Only a full-access API token can receive an Account key. An Embed's
`encryptionAccess` (`v: 3`) contains the Embed's X-Wing public key and the owner's
target binding. Its private recipient key derives from the `hapc` wrapping
secret. Home serves the opaque copy for the admitted Session and Embed parent,
regardless of the key format of the owner's copy. An in-scope layout-1 Session
owned by the Embed's Account returns `session_key_pending` while delivery is outstanding.

On an encrypted Account, an Embed starts Sessions with the statement its owner signed
([Limited API tokens on an encrypted Account](encryption.md#limited-api-tokens-on-an-encrypted-account)).
An Embed made before that statement existed returns `client_required`: create a new one.
`embed.listSessions` returns `client_required` too, because a list opens the title of
every Session with the Account's keys, which an Embed never has. For an existing Session,
model and permission selectors stay in Happier.

Delivery requires the owner's proof. When the owner creates an Embed key or changes
its targets, the App or a computer holding the Account content root seals `embedSessionRecipientBinding`
(`embedSessionRecipientBindingV1.ts`): a digest of the Home, Account, Embed ID,
public key and targets, in a `self` envelope with its own purpose. The Home stores
it beside the key, returns it unchanged and refuses new targets without a new one
(`embed_session_binding_required`). Before the App's pass seals a key it checks the
binding and that the Session is in the proven targets. For a Machine target, that
Session's sealed owner metadata must name both the Machine and the Session.
The owner can still allow a Session by its ID when that proof is unavailable.

When the owner replaces the recovery key, bindings sealed to the retired root
stop receiving new keys. The Embed keeps the keys it already received. Its
settings page asks for a new key for further delivery.

The credential-serving backend and active host-page code are trusted. The
backend holding the Embed's `hapc` can open the Sessions delivered to it. The
host page supplies the recipient public key to the credential endpoint. Allow
only Sessions whose content you trust the dashboard backend and page code to access.
Revocation stops future credential access; it cannot erase keys or plaintext
already disclosed.

For a new chat in the frame, the SDK returns `proof` in place of `sessionKey`: a secret
sealed to the frame's key, what the Embed signed about this visitor, and the public key
that checks the owner's statement. The frame seals and signs its start with them. The
computer gives the new Session's key to the Embed, whose backend passes it on when it
exchanges the credential.

## Guest Artifact review in 0.3 development

The Home admits the viewer origin, consent, expiry and first use before recording
a hash of the browser's guest capability. Later requests carry that capability in
a header. It is scoped to the current publication and its Discussion. Rotation
clears the capabilities, and revocation removes the publication. Each admitted
full visit adds a row to the owner-only access log. An admitted return by the
same guest leaves the link use count at its previous value. The existing
consent setting controls whether the row includes the IP address and user
agent. The guest response reports whether the comment belongs to this browser.

An E2EE review uses a fresh Discussion key, wrapped to the link fragment and to
the owner's current Account content key. Comment text, display names and pin
coordinates ride in the same encrypted Discussion body. A guest who provides
email seals it separately to the recipient that the Home admits for current
Account writes. Before the Account's PQ write cutover, the guest uses the
verified classical recipient. After cutover, including after recovery
replacement, the guest uses the current signed X-Wing recipient with the
Artifact review email purpose. When the Home cannot provide a recipient, the
guest can still comment. The authenticated owner read opens retained addresses
with available Account custody, including authenticated recovery history on
the Home. An unavailable address leaves its comment readable. A plain Home
stores Discussion content and optional contact information as plaintext over TLS.

When a keyholding host has the owner's current Account recipient, creating an
encrypted anonymous link with an explicit comment mode prepares review keys,
including when that mode is Off. The Home retains the review binding while Off;
the guest response hides the Discussion key and review email capability. The
owner can later select View only or Open on that publication without supplying
the guest bearer.

The CLI create caller sends Off explicitly when an anonymous link's comment mode
is omitted; explicit Open and View only choices are preserved. Other keyholding
callers that omit comment mode retain the existing default and refusal-driven
key preparation. An encrypted publication without a review binding still needs its
exact fragment to enable comments in place. The Home checks that the lookup
identifies the current bearer before accepting wrapped Discussion keys. The
fragment stays with the host. A host without that fragment receives
`public_share_review_key_required` and can explicitly issue a replacement link.

The optional Happier Cloud Design link in 0.3 development uses the connected
Cloud Account and its Artifact storage allowance. The keyholding Home client
freezes the preview and encrypts the copy to the Cloud Account before publishing
it. The guest fragment wraps the copy's Artifact key and the review Discussion
key. This applies to previews from Plain Homes too. The guest form omits email
and the Discussion owner rejects email submissions when the source Home has no
Account content key at publication. Studio review operations address the exact Cloud
publication through that Account's Directory sign-in.

Refreshing a Cloud preview goes through Design's `previewPublish` Action. After
freezing Home content, it invokes `artifact.public_link.update` with the captured
Artifact, share ID and Cloud destination, even when Home content is unchanged.
The Directory owner read includes encrypted body content only when explicitly
requested. The keyholding host compares the decrypted header and body, excluding
destination-local blob IDs, before sealing or uploading; an unchanged public copy
causes no write. A changed copy keeps its existing URL, recipient key and review
Discussion. A replaced share is refused instead of refreshing another link.

The App and fixed Account execution host retain the admitted requester across
Account Action children, including agent Session calls. For a linked Home, the
host reads only the requester's row for the Directory issuer with the requester's
Home credential. For the same service, it compares subjects directly. A
mismatch refuses before a Directory request. Directory authorizes the
publication with its existing Account and share checks.

The owner’s What guests see preview opens the already-published revision from
Home or Cloud. The explicit Cloud read selects the current blob through the
admitted Artifact and body version. It supplies ciphertext and opens it with
the owner’s existing Account content key. Opening this preview leaves guest
visits unchanged. A Cloud refresh refusal leaves the last published revision
on the card and at the guest link.

If the Cloud step fails, the typed failure includes the saved Home reference and
revision. The owner can retry once the requester's Directory sign-in is available.

The Home indexes the review Discussion by its owning Artifact independently of
the active publication. The owner can find past Discussion IDs through
`GET /v1/artifacts/:artifactId/public-review-discussions` and open their messages
through the standard Discussion reader after rotation or revocation.

Ordinary Artifact Actions keep creation acknowledgement separate from later
reads: the keyholding UI returns the revision admitted by the existing create
response, including an existing same-id document, without a follow-up GET. The
Workflow id-returning adapter consumes that same creator. UI and CLI list Actions
use the Protocol-owned decrypted header selector for private title search, kind
filtering, ordering and logical cursors; omitted limits drain the existing
structural pages. Workflow readers retain their structural page and body contract.

The development UI file-publication and upload Action paths require an
authenticated Session caller bound to the captured Home and Account. A Session
selector alone supplies no authority. The existing Session control-target owner
derives the machine and workspace root; the authenticated transfer producer
enforces the existing realpath-based restricted-root policy, including symlink
confinement. UI and CLI reuse one Protocol-owned file classification/provenance
preparation before committing through their existing keyholding Artifact store.
The UI refuses a retired scope or a changed source target rather than publishing
under another Home. Content validation precedes mutation; acknowledged create or
update results do not depend on a subsequent preview read.

### HTML Artifacts (0.3 development)

An exact raw header `kind: 'html'` selects the HTML viewer. A document can carry
HTML text or a phase-B private blob containing HTML or a strict
`application/vnd.happier.html-bundle+json` bundle. A bundle has a version, a relative
HTML entrypoint and a path-indexed set of MIME/base64 assets. Every asset lives in
that one blob, so encryption, integrity, budgets and retained-version lifetime
stay with the existing Artifact blob owner; there are no independent asset grants.
UI and CLI writes use the same Protocol HTML-content parser before committing an
HTML Artifact. Invalid bundles are refused without a document mutation; changing
an existing binary Artifact to HTML also opens and validates its retained content
through the canonical mode and integrity reader. A later preview failure remains
distinct from this pre-write validation and does not replay a committed write.

Private viewers open the current authorized content through the existing
Account-mode and blob-integrity readers. Opened bytes remain a private bundle
passed directly to the shared opaque local frame transport, without a location
request or private `/a/:artifactId` shell. No isolated preview host is required for
this private read/render path; public viewer-origin admission remains separate. Web frames use an opaque
sandbox, while native frames register the document in a process-local registry
and pass only its token to the native view. No bytes travel in a navigation URL,
and previewing does not create a public share. Artifact Actions acknowledge the
saved id and revision without serializing the bundle or returning an empty shell
as a functioning preview URL. A preview failure does not undo or replay an
acknowledged create/update.

Public viewers retain the stored-content publication authority, consent and
fragment-key custody. They open the current document and optional blob in the
browser before constructing the same sandbox. The trusted Happier shell keeps
its real viewer origin and decrypts in memory; it is not itself sandboxed.
Main-origin shell and static-asset navigation may carry automatic browser cookies,
but those routes ignore them and never authenticate or personalize. Authorization
is rejected. Isolated shell navigation retains credential rejection, and public
content, blob and visual APIs refuse credentials on both origins. The shell
and static client use only the configured viewer host: available, expired,
spent and revoked links receive the same generic HTML without share/content
database reads or visitor-bucket charges. Every content, blob and visual request
independently enforces publication, consent, use limits and rate limits. The viewer
fetches with `credentials: omit`, `redirect: error`, `cache: no-store` and
`referrerPolicy: no-referrer`; the shell retains no-store and no-referrer headers.
Only validated opened HTML reaches the guest: no fragment secret, Account token,
Session grant, host service or Action bridge is passed to it. Other content stays
in literal-text, restricted declarative or raster-image rendering paths.
Executable HTML lives only in a nested iframe with `allow-scripts`
and no `allow-same-origin`, storage authority, bridge or message receiver.
Inherited shell CSP blocks network-frame navigation; the guest CSP also denies
network connections, forms, nested frames and workers. Asset references declared
in HTML and CSS are rewritten locally; external assets are refused. The shared
bundle document owner resolves local module imports, dynamic imports, fetch and
XHR resource reads without a host network or filesystem service. Cyclic CSS
imports skip the ancestor edge, preserving each entrypoint's remaining cascade,
as observed in the opaque-browser checks. Missing local assets fail visibly.
Grid previews are static and never execute the content.

Like every disclosed document, an opened preview cannot be recalled from a
recipient who already obtained its bytes. This is development-source behavior;
loaded-stack and native-device validation remain separate evidence.

Private Account-owned Saved Secret resources in current 0.3 development source do not require
Teams. Account catalog and source writes remain Account-mode fenced; a Saved Secret resource's
own stored encryption mode governs its material, including independently converted resources.
Plugin Account secret creation uses this same resource custody. Its
`pluginSecretBindingsV1` Settings entries contain only the selected reference and
cleanup provenance, changed on explicit set, bind, remove or erase. The binding
root follows the Account Settings structural and document budgets, with no
separate aggregate byte ceiling. Replacement
and unbinding clean up unused binding-created resources through the resource
owner's current reference census; selecting an existing recipient-visible resource
does not acquire deletion ownership. An unknown binding-write outcome retains the
resource until the outcome is resolved. Account retirement withdraws cleanup
authority without changing an acknowledged binding result; the resource remains
with its owner. Retained Settings-based SavedSecrets stay
readable through the existing source importer.
Standalone plugin `secrets.saveShared` resources store optional `createdByPlugin`
identity inside their canonical plain or sealed resource content, independently
of `pluginSecretBindingsV1`. Saving creates no binding. Rename and rotation retain
that provenance. The existing plugin-created-resource census can therefore list
an unbound generated resource without manufacturing a Settings binding. Its
explicit resource-census read combines opened provenance with the Home's current
Deployment reference state; ordinary material reads do not query Environments.
The older two-argument Settings projection remains a cleanup-candidate projection,
not independent authority to delete a resource.

The App marks the entry it creates for an Allow. When the Allow ends, by Withdraw,
by removing the connection or, on an encrypted Account, by a changed sign-in, the
Home deletes that entry too. It keeps one the person made or renamed, and one that
still carries another permission, is shared, or is named by a computer or an
Environment.
Genuine Team-qualified credential operations retain their feature and authentication checks;
their composed product activation remains unverified. Brokered Team
credential use does not publish usable credential bytes to the recipient. Direct delivery does:
an E2EE recipient receives material encrypted to its current verified Account content-key binding,
while a plaintext recipient receives an explicit plain stored-content envelope that the live Home
can read. A plaintext Account never receives fabricated Account E2EE material. Source, recipient,
credential revision, configuration revision, authentication mode, and encryption binding are
rechecked when material is written and read so a stale preparation cannot replace current material.
An Account that has completed its content-root upgrade remains eligible for Direct
delivery to its verified classical key until it rotates its recovery key. Recovery
rotation retires the classical recipient key. The source census omits that key, the
access census reports `recipient_binding_changed`, and new commits targeting that
key are refused. Direct delivery to the rotated recipient requires a current X-Wing
delivery path. Previously delivered material stays readable.

In 0.3 development, a signed `session.spawn_new` can page the requester's entitled
credential catalog for the primary Team bound at mint and the admitted execution
Machine. This preparation read uses the Team catalog without a resource filter.
The requester can name that Team or derive it from the Source owner or a single
initial Team share.
Home signs the Team ID as routing metadata even when the request has no Project
or Source. For an E2EE spawn, the executor requires an exact match with the
sealed input. A request without the signed Team operand skips optional Team
credential defaults and discloses that limit in the approval review. A locked
Team credential default still prevents launch. Scoped catalog reads apply Team
membership, sign-in qualification, and resource entitlement.

The 0.3 development user-facing preparation read is the canonical
`teams.credentials.preparation.get` Action, used by the UI and exposed to session
agents and MCP. It aggregates the existing recipient census decisions into a
ready/not-ready observation, a typed pending reason and the UI's pending-recipient
count. Its strict result contains no recipient bindings, keys, envelopes or
ciphertext. The daemon's material preparation and delivery paths are unchanged.

A shared Saved Secret has one mutable resource value and Account, Team, or Group use grants. It is
not copied into each recipient's personal Settings. Promoting a personal Saved Secret must create
the shared resource and rewrite every owner reference atomically, leaving either the old personal
record or the new shared record—not two mutable sources. E2EE resources use a resource data key
wrapped for eligible recipient Accounts; plain material uses the canonical server at-rest codec.
Mixed plain/E2EE audiences are prepared per recipient, and one recipient's missing encryption
readiness does not reinterpret encrypted material as plain.

Deleting a shared Saved Secret starts with a reference census for the current Account. The Home
checks current Connected Account credentials in both Account modes and checks Plain bindings in the
deletion transaction. The keyholding client checks the E2EE owner's encrypted bindings and reports
where the resource is used. Recipient Settings are outside the owner's census. A recipient's
reference to a deleted resource resolves as deleted and offers replacement.

Deployment bindings additionally retain their validated resource ids and exact
revisions as non-content metadata on the existing `DeploymentEnvironment` row.
Only the incumbent binding CAS publishes that set atomically with its Artifact
reference and delivery grants. Grant retirement on rotation or access withdrawal
does not erase the binding's reference. The existing opened-content preparation
owner admits only empty bindings on creation and unchanged bindings on ordinary
content updates, in both Account modes. New Environments therefore start with an
empty capture; ordinary content/placement edits retain it. This is the same
trusted-client projection boundary used by the E2EE binding CAS, not a claim that
the server can validate private ciphertext semantics.
The resource owner queries only requested ids and refuses deletion for a live
reference or unknown capture, including cross-Account/Team references. Unknown
retained legacy captures can temporarily prevent cleanup; they are not interpreted as empty.
Unbinding through the same CAS publishes the empty set, making otherwise-unused
plugin-created resources eligible for the ordinary resource-owner delete again.

Registry tokens join the existing catalog census through the prompt-library
`registry-sources` row. Deletion and personal-source promotion capture its revision;
a changed or unreadable row refuses the operation. Promotion rewrites the token
reference through that row's existing CAS in the same resource transaction. Disabled
sources still retain their token binding and therefore remain in the census.
Ordinary token-bearing row writes carry the existing SavedSecret reference and
resource-revision proofs. The canonical prompt-row transaction derives Plain
references, accepts the authorized client's E2EE declaration, and rechecks current
use permission and revision before the row CAS. Missing, stale or unentitled
resources return `invalid-reference`; unrelated prompt rows and tokenless registry
writes keep their existing mutation shape.

Possessing an envelope or a previously disclosed value is not current authorization. Every read
rechecks the current grant and Home-local Team/Group membership. Revocation stops later reads but
cannot erase material a direct recipient already obtained.

The 0.3 development person-disclosure data path uses `secrets.shared.reveal` with an
exact resource reference and revision. It requires a current trusted app person and
resource-management authority, not merely use permission. An Agent or MCP request
only proposes it; the value opens in the approving person's app after their Allow. The existing material
reader performs client-side opening; plain Accounts require no fabricated E2EE key.
The Action result is value-free. Display custody remains transient in the mounted
client controller and is retired on Hide, close, background, scope/key retirement
or a changed resource identity, revision, mode or management capability. An
allowed request displays in a sheet holding the same shared value row as Settings.

Explicit Copy rechecks that same current subject and records its requested/result
on the existing disclosure entry. It never runs automatically on Reveal. The
incumbent credential-activity table also holds Account-scoped disclosure metadata:
actor, host device identity, exact resource revision, time and outcome, never the
value. This history survives resource deletion until owner-Account erasure. Its
separate content-free wake refreshes visible history without advancing the resource
revision, resealing material or invalidating secret catalogs. Existing Team history
wire projections, authorization and keyset cursors remain unchanged.

## Confidential fill consumer (0.3 development)

Confidential entry uses the existing authenticated Machine RPC and Account mode,
not a new vault. A one-time value is ephemeral and never belongs in an approval
Artifact, Action input/result, Session transcript or replay. Plain transport may
have authenticated transient relay ingress; E2EE delivery must remain encrypted.
Transport routing alone does not prove that error, telemetry or recording
boundaries suppress the value; those boundaries require their own evidence.

The Saved Secret picker sends a value-free catalog revision fingerprint. The CLI
materializer independently checks its private material fingerprint at acquisition;
the two are not interchangeable. The current consumer can resolve only its bound
Account's catalog and rejects another or absent deciding Account instead of
borrowing the Machine custodian's personal material. Foreign Saved Secret use
requires a requester-owned catalog context from the existing admission producer.

The private continuation admits immutable Home identity and current Account mode.
The approved 0.3 simplification reuses acquired material through delivery and
keeps the bridge's final physical target proof after the last await; it adds no
mid-operation material re-read. Its integrated live/security validation remains
separate from this target contract (2026-10-29 owner rulings).
Equivalent client-local Home aliases do not change the reviewed request. Remember
is explicit and off by default, uses the existing mode-aware Saved Secret writer,
and reports persistence separately from physical entry. Save failure or uncertain
acknowledgment must never replay the fill or claim that the value was saved.
Mutable delivery buffers are wiped after settlement; managed strings do not offer
forensic erasure or isolation from an Agent with same-user shell access.

Session data-key persistence:

- Each newly created E2EE Session has one standalone Session data key (DEK),
  including when its creator authenticated with a retained recovery secret. The
  creator derives the same Account content recipient used by current data-key
  credentials and seals the fresh Session DEK to it; the recovery secret is not
  used as the Session key. Session content is encrypted once with that DEK, and
  sharing wraps only the DEK for each authorized Account rather than encrypting
  the transcript again.
- Retained E2EE Sessions that were created directly under an Account secret and
  have no owner envelope keep their owner-only compatibility reader. That
  Account-scoped material is not a transferable Session DEK, so those Sessions
  are not made shareable or silently rekeyed by recipient preparation.
- `SessionDataKeyEnvelope(sessionId, recipientAccountId)` is the only owner of a
  Session data-key envelope. It holds the Session owner's envelope and every other
  recipient's, so no reader branches on ownership to decide which column to read.
- Direct, Team, and Group grants all resolve through the access owner to Account
  recipients. If several grants authorize the same Account, they still require only
  the one `(sessionId, recipientAccountId)` tuple. Plain Sessions have no Session
  data-key envelope at all.
- `Session.dataEncryptionKey` and `SessionShare.encryptedDataKey` are removed. Their
  bytes were copied forward exactly by an expand/backfill migration and the columns
  dropped by a following contract migration; that contraction is irreversible for a
  predecessor binary, so a managed rollback past it is not supported.
- Malformed persisted bytes are preserved rather than discarded, so a recipient
  reaches a truthful repair state. Structural admission applies to new writes only.
- Access is always decided before projection. A retained tuple after revocation is
  inert: it is simply never projected again, and it never grants access.
- `PublicSessionShare.encryptedDataKey` is a separate owner and is unchanged.
- The released `session-shared` socket event no longer carries key bytes; clients
  targeted-hydrate the Session projection instead.

Feature gates:

- `encryption.plaintextStorage`
- `encryption.accountOptOut`

Do not gate plaintext behavior on raw env vars or `capabilities` fields.

## Recipient key delivery (development)

Resource grants and content-envelope preparation share the server owner
`app/teams/resourceGrantAccess.ts` and Protocol vocabulary
`teams/resourceGrantAccessV1.ts`. Storage adapters supply the resource's current
owner, persisted mode, grants and recipient tuples. In 0.3 development, the shared
owner returns independent matched Account/Team/Group grant contributions. Its batch
admission reads the resource facts once through the storage adapter and evaluates
each distinct resource once; single-resource admission wraps a batch of one.
Session and Machine owners project their own capabilities from the shared principal
policy, preserving same-grant delegation, history horizons and controller inheritance.
The same principal iterator serves recipient census. Envelope preparation projects
that census against verified recipient bindings, fences preparation against the owner
key and checks each recipient before applying envelopes. Artifact adapters retain Artifact content/provenance
validation, storage and change publication; their public grant Actions and wire
shapes are unchanged. This extraction does not make a link or an envelope an
access grant, and does not replace Session access or permission delegation.
Key-holding clients use `teams/resourceRecipientKeyPreparationV1.ts` for verified
binding checks, sealing, caller-envelope currentness, owner exclusion and the
fenced commit sequence. Artifact's client adapter composes its independent
provenance key around that owner. Resource identity checks and authorized
recipient-census reads remain with each resource's transport adapter.

While protected writers are active, Task and Collection promotion, shared key
delivery, and later-member repair use the signed current Account recipient from
the admitted resource census. The client verifies the Home and recipient before
sealing. Home admits the same binding under the resource grant and content
fences. Authorized historical reads still accept predecessor envelopes. Managed
Tasks use the admitted target Account binding during Plain-to-E2EE conversion.

Staged Collection mode conversion carries the direct Account mode producer's
`targetAccountRecipient` in the Collection stage request. Home verifies and
retains that exact proof on the transition, then rechecks it under the Account
fence before applying Collection rows or flipping the mode. If the admitted
binding is unavailable, the source rows and mode remain authoritative.

Unpromoted Collection private payloads use the admitted Account storage policy
and content material. Promoted Collection rows retain their private payload
format under the row data key.

An owner can edit or change the sharing of a promoted row created before
replacing their recovery key. The client opens the existing row and refreshes
the owner's copy of the row key as an OTHER recipient envelope. Ordinary
Collection writes and shared-item writes use the same refresh.


`GET`/`PATCH /v2/sessions/:sessionId/data-key/envelopes` is the one surface for
preparing recipient envelopes. The server's `sessionDataKeyEnvelopeService.ts` owns its
behavior and `registerSessionDataKeyEnvelopeRoutes.ts` is a thin transport that maps one
stable error code to one status. The service composes decisions it does not own:
effective access from the Session access owner, recipient readiness from the Account
encryption owner, and envelope structure from the Protocol codec. It is not feature
gated, because it is the envelope owner for every access kind including plain direct
sharing and owner repair.
When the protected writer is active, both Session and membership-history repair
reject predecessor envelopes for a rotated recipient. Historical opens continue
through the stored-envelope reader.

The canonical record is the `(Session, recipient Account)` tuple, and three owners keep
it coherent. `sessionDataKeyEnvelopePersistence.ts` stores and projects the opaque bytes.
`sessionDataKeyRecipientProjection.ts` is the one wire projection of a recipient's
content-key binding, shared by the per-Session collection and the membership-history page
so the readiness columns, their reason vocabulary, and their encodings are never answered
twice. `classifySessionDataKeyEnvelopeItemV1`, in the Protocol module
`sessions/encryption/sessionDataKeyEnvelopes.ts`, is the one owner of summary-bucket
precedence, so the aggregate a manager sees and the rows beneath it are the same
classification applied twice, not two rules. That module also owns the strict boundary
shapes; effective access, the recipient audience, Account content-key readiness, and the
tuple read/write stay with their own owners. See
[session-collaboration.md](session-collaboration.md) for how access, key delivery, and
personal state divide the Session surface between them.

Access is answered first, and the two answers stay distinct on purpose: a Session the
caller cannot read reports `session_not_found`, so it is indistinguishable from one that
does not exist, while a readable Session the caller cannot manage gets an honest
`forbidden`. A plain Session then settles as `not_required` before any recipient key
material is read, so a keyless Account is never asked for key state it does not have.

When management depends on a restricted Team authentication policy, the envelope
collection preserves the operation-specific recovery result:
`session_access_authentication_required` or `session_access_authentication_unavailable`.
A direct View grant keeps the Session readable but does not satisfy the separate
`manageAccess` operation. After qualifying Team authentication, refresh the Session and
explicitly retry preparation; a refused mutation is never replayed. Genuine loss of
read access remains concealed as `session_not_found`.

`GET` returns one bounded exception page plus a Session-scoped summary over the whole
current authorized audience — including the Session's owner, whose envelope lives in the
same tuple. The audience is walked in bounded chunks through the same readiness and
codec owners the rows use, so the summary cannot disagree with the rows a manager
expands. `action_required` is the default working page and carries exceptions only;
`all` is the same audience as a diagnostic view. Automatic delivery uses `owed`, which
returns only missing or invalid envelopes for ready recipients. An empty first
page ends the automatic pass after one request. The manager and creation passes
keep their final recheck. The `owed` selector requires a matching 0.3 development Home.
Envelope state describes stored bytes alone — `prepared`, `missing`, or `invalid` —
and unavailable recipient readiness
outranks it, because an inert tuple left behind by an earlier preparation must not
report a Plain or inconsistent Account as prepared.

`PATCH` applies a bounded set atomically: every check runs before the first write, so one
bad entry leaves the collection exactly as it was rather than half prepared. The caller
must itself hold a structurally valid envelope for the Session (`session_data_key_unavailable`
otherwise), because only the invoking client can prove it opens that Session's standalone
key. A recipient that lost read access answers `recipient_changed`; one whose Account is
not wrapping-ready answers `recipient_key_unavailable`. Replacing a structurally valid
envelope is allowed and is the repair path: randomized ciphertext for the same data key
is equivalent, so last write wins without a revision or digest.

After replacing their recovery key, the owner can still open their Session
data key through recovery history. Before writing, the CLI checks that the
recovered key opens the stored Session metadata, then uses
`refreshOwnResourceKeyCopyV1` to seal the same key as an OTHER recipient
envelope for the owner's verified current recipient. The owner submits just
that entry with `expectedOwnerDataEncryptionKey`. The Home updates the copy
only while the stored envelope matches the expected one. The Session content
and other recipients' envelopes keep their existing data key.

The shared GET/PATCH page boundary is 500 recipients. It is not a total audience
limit: larger audiences continue through the same Account-keyset cursor. The bound
was validated against the canonical 100 MiB server request boundary and the real
SQLite tuple-write plus private AccountChange owner at 24, 100, and 500 entries;
the observed atomic service times were approximately 253 ms, 1,023 ms, and 3,444
ms. Those measurements establish a supported request size, not a latency SLA.
Client sealing remains cooperatively sliced by its existing crypto batch owner.

A tuple is never authorization. `sessionDataKeyEnvelopePersistence.ts` stores and projects
opaque bytes and never grants, opens, or synthesizes a data key, and a retained tuple
after revocation is inert — simply never projected again. Account mode, recipient
readiness, and successful envelope opening remain separate facts. The Home owns mode
and readiness and validates envelope structure; only the recipient can authenticate
and open the envelope.

For a 0.3 development Session, the stored owner tuple opens the Session key.
The Home selects the suite for each admitted direct recipient. After opening
the key, the app or CLI asks `/v2/sessions/access-grants/list` for the
recipient's wrapping material. Session birth uses
`/v2/sessions/access-grants/prepare-initial-recipient`. The Home checks actor
authority and share eligibility before returning the signed current binding
for OTHER or a typed unavailable reason. An Account that hasn't enrolled gets
`encryption_setup_required`, including when it has a signed classical content
key. The host saves that grant without a wrap, and the recipient stays pending.
Session reads still open predecessor envelopes stored before enrollment.
An inconsistent signed binding results in unavailable.
The clients verify the returned binding before sealing. OTHER verification
uses the pinned Home, exact Account, and projected locator. Ordinary grant
inspection and Session reads omit the preparation proof. A dishonest Home can
cause the client to seal a direct grant classically for an enrolled recipient
with a valid classical binding, as it can with the Team recipient census.

Grant commit and Session birth use the same recipient selection. For OTHER,
the grant transaction checks the current binding fingerprint before writing
the grant and envelope atomically. An OTHER regrant supplies a fresh wrap.
Exact Session demand opens OTHER with the Account's scoped X-Wing
material. iOS and Android pass Protocol-validated OTHER bodies and one
recipient seed per batch to the native crypto worker, which uses libsodium
1.0.22 X-Wing. A shipped phone reports native worker failures by default and
returns a typed error for OTHER opens. Development builds may use the JavaScript
opener. The Web Worker uses the same Protocol envelope contract. Phone clients
seal OTHER in JavaScript. Finite transfer downloads, Home QR enrollment, and
Account Directory Home approval pass their admitted context and OTHER body to
the same native worker on phones. If the worker is unavailable on a release
build, these flows return `native_crypto_worker_unavailable`. Home enrollment
asks the user to update the app. Notifications for shared OTHER Sessions use the generic preview.
Activation follows the protected Session birth writer.

In the 0.3 development writer migration, the Saved Secret admitted-audience
census adds `signedXWingRecipient` for eligible Accounts when protected writers
are enabled. Clients verify that proof against their admitted Home, Account and
locator before sealing an OTHER data-key envelope. For creation, grants and
repair, Home compares its fingerprint and suite with the current binding
resolved for the authorized audience. The classical readiness fields still
carry the predecessor binding for compatibility.

A protected Plain-to-E2EE request signs `targetAccountRecipient` as part of the
mode-change request. Under the Account fence, Home verifies that it matches the
persisted enrollment and uses that target for Saved Secret, private-label and
managed-preset conversion envelopes. If the target binding is missing or stale,
Home returns `recipient_key_unavailable`. The Account mode controller asks the
captured Home for the retained proof, checks the Home and Account identity,
and verifies the locator and X-Wing public key against the restored Account
key. The prepare operation returns only an already enrolled binding while the
Account is Plain. For a truly keyless Account, the client signs a first X-Wing
recipient with its proposed Account key and includes it in the request that
fresh external authentication authorizes. Home verifies and admits the recipient
before converting the content. The proof, recipient, and mode commit together.
The existing exact read-only replay still applies after a successful conversion.

The predecessor Session and membership-history repair preflight covers each
target tuple and its Session owner's tuple under the same fence. A stored SELF
or OTHER in that set returns `recipient_changed` before any envelope update or
invalidation, including when a protected Session recipient has no tuple yet.
The predecessor repair path can still replace v0 or malformed historical bytes
on a predecessor Session.

The released 0.2 direct-share routes (`/v1/sessions/:id/shares`) were removed under the
one-way 0.3 upgrade: no 0.3 client calls them, and a 0.2 client is not a supported peer.
Direct grants, their envelopes, Team, Group, and history preparation all go through the
current Session-access owner and this tuple owner. Direct shares and envelopes a 0.2 Home
persisted stay readable through the same owners.

An absent envelope is not the same as a present unopenable one. Only the Session's own
owner may resolve genuine absence through the retained cli-v0.2.11 Account-scoped reader.
Those Account keys are historical content material, never a transferable Session data
key, so a recipient must not reach that path and a present unopenable envelope must never
be normalized into absence in order to reach it. The client resolves absence into pending,
setup, or that owner-only reader; the server does not decide it.

Implementation status. The per-Session collection, its persistence owner, and the
invoking-client preparation passes exist in development source; the passes share one
host-neutral Protocol page → seal → commit owner and differ only in worklist. The Team/Group
membership-history surface now has one server service mounted from the existing Team
and Group membership routes plus one client preparation host. It pages only Sessions
that both the caller and target may currently read and writes through the same
`SessionDataKeyEnvelope` persistence owner; it does not create Team/Group keys or a
second preparation store.

Recipient keys reach a later Team or Group member without a manager opening a sheet.
When a membership or Account transition gives a non-owner read access to an E2EE Session,
the shared access-transition owner publishes the existing `share` Account change to the
Session owner. The owner's daemon consumes it from the Account change feed and runs the
one Session pass, `runSessionRecipientEnvelopePass`, over the per-Session collection. The
wake names no recipient: the collection's audience census alone decides who is owed, so
the membership history horizon, removal and recipient readiness keep their owners. An
offline daemon catches up from its cursor. When an existing Team or Group recipient's
Account publishes a ready binding, the Session envelope owner finds the collective
grants that already reach that Account and publishes the same `share` wake for
Sessions that owe it an envelope. With current-recipient writes enabled, the Session
tuple records `recipientContentPublicKeyFingerprint` for the verified X-Wing binding.
A recovery rotation keeps the classical Account content key and changes the signed
X-Wing binding. The post-commit wake, the per-Session collection and membership history
all treat a tuple for an earlier binding as repair work. Each protected fanout commits
the canonical X-Wing envelope and current fingerprint together under the Account and
Session fence. Delivery is
best effort and never holds the daemon cursor. A refused or failed pass leaves the
recipient `key_pending`, which a manager can resolve from the access editor or member sheet.

A client seals a Session key to someone else only when a key holder chose them. Before a
share reaches the Home, or at creation, the key-holding device names the Team or person in
`teamShareStatementV1` in the Session's shared metadata. Removing a person's direct access
withdraws their name. The statement is sealed with the same Session key it lets out, so the
two always belong together. If the key holder's statement write fails, the App and CLI
stop an add before dispatch. If the statement write fails after an acknowledged access
removal, the client reports the warning alongside the completed access change.

`teams/shareStatementV1.ts` owns the statement's shape and its one check. It knows nothing
about Sessions; a Session is its first user. What each path asks:

- The daemon delivers only when the statement names a Team. It does not compare that Team
  with the Home's current audience: the census already excludes removed Teams.
- The access editor's pass and the creation-time pass deliver to a person the statement names,
  or to the Home's audience once it names a Team. Someone it doesn't name shows as
  waiting for a share. Choosing that person names them first, then seals. People who got
  access before statements existed, including in 0.2, use the same action.
- When preparing history for a new Team or Group member, the App seals keys only for Sessions
  whose sealed statements name that Team. A Session carried over from 0.2 gets that statement
  when a key holder shares it with the Team.
- The App's own pass at start, on reconnect and after an Embed changes delivers to Embeds with
  a valid binding and waiting people named in the sealed statement.

When a key holder removes a Team or Group grant or changes the primary Team,
the App and CLI update the sealed share statement from the current grants.
A Team stays named while it has a direct grant, one of its Groups has a grant,
or it is still the primary Team. The last route ends further key delivery
through that Team. A key already delivered remains usable by its recipient.
An older valid statement can be replayed.

Every path that seals a Session key the Home served to someone else first proves the key is
that Session's. The Protocol predicate `readSessionKeyBoundSharedMetadataV1` accepts only
bytes that decrypt into this Session's strict layout-1 shared metadata. The CLI opens such
keys only through `openSessionDataEncryptionKeyForReseal`: the daemon's Team delivery, a
direct grant, the creation-time recipient pass and the statement writer. The app applies the
same predicate through `readTransferableSessionDataKey` and
`openSessionKeyBoundSharedMetadata` on each of its reseal paths: a direct grant, a public
link, the share statement writer, the manager's current-Session pass over the recipient
collection, and membership-history preparation. The current-Session pass opens the key from
the served Session row, not from the hydrated key map. Each membership-history item carries
its Session's stored `metadata` and `metadataLayoutVersion`. An item without them, sent by an
older Home, is not resealed, and neither is an item whose key does not open that metadata.
The manager sees these Sessions as history this device cannot share (`sessionKeyUnprovenCount`).
This proves key possession, not who a person is. The Home stores the statement but cannot
forge it, so a forged wake for a private Session, or a Saved Secret, Workflow or Machine key
served as a Session key, seals nothing. Layout 0 proves nothing, because that layout accepts
any record. On the CLI, a layout-0 Session therefore keeps the manager path: a direct grant
falls back to the recipient's retained envelope, and the CLI error names
`session.access.layout.update` as the repair. The app moves a layout-0 Session to layout 1
once, through the same tuple owner as `session.access.layout.update`, before a direct grant
or its first current-Session pass seals the key. Membership history skips a layout-0 Session
until its owner's ordinary sync upgrades it.

Two residuals are accepted for 0.3 (`.project/OWNER-RULINGS.md`, 2026-10-31):

- The Home owns Team rosters, so an active Home can add a ghost member to a Session already
  shared with a Team and receive its key.
- A statement binds a key, not a Session's identity. While one person Team-shares a
  Session, or grants it directly, an actively malicious Home can answer with another
  Session's key and metadata under the shared Session's id. The statement is then written
  under the other Session's key, and the Home can release that key to a member it added.
  This needs an active Home and that person's share action, reaches one Session per share,
  and is not reachable from a database dump. The full fix seals each Session's identity into
  its metadata, with a backfill for existing Sessions; it is planned after 0.3.
  The same change will also bind owner metadata, which names a Session's Machine, to its
  Session.

Withdrawing access does not invalidate an earlier statement or binding for a recipient the
owner had chosen before.

A direct grant wakes every Manage holder through `sessionAccessGrantService.ts`, not only
the owner.

Fresh Workflow Step Sessions (development) carry the Run's frozen view Team
through the ordinary creation-time `initialAccess` writer. They omit
`primaryTeamId` except for `team_required`, which selects the existing Team
policy writer and its edit floor; the explicit grant never delegates permission
approval. Both physical CLI creators prepare collective E2EE recipients through
the shared pass and verified envelope helper before returning to runner startup.
They open the returned Session's standalone key, including on rejoin, rather
than sealing the proposed create key. Plain Sessions perform no key preparation;
unready or unverified recipients stay truthfully pending at the canonical collection.

Client surfaces (development). The mounted Collaboration/Access editor renders one
Session-scoped `Encrypted access` aggregate from the Home's own summary — it never
recomputes counts from grant rows, because a Team grant is one row and many Accounts.
Opening or refreshing the editor discovers current work, so an existing grant whose
member finished setup on another device is found without mutating that grant. The same
`createSessionDataKeyEnvelopeClient` transport serves default discovery, the explicit
`Show all recipients` diagnostic over `state=all`, and the preparation pass, so the
aggregate and the rows below it cannot disagree. Healthy audiences stay quiet, and the
diagnostic's healthy rows are requested only when a manager opens it.

Preparation is owned by its exact Home/Account/Session-or-membership scope and encryption
generation, not by the sheet that started it: closing the sheet detaches presentation
while the in-flight pass continues, and only a real scope or generation change stops the
next write. There is no durable job, progress store, or operation registry. Determinate
progress counts committed tuples against the Home's own actionable total (`pending +
invalid`), which only grows — the one final first-page recheck may reveal work committed
behind the cursor. That recheck now runs after every traversal, including an initially
empty first page with no writes, because an empty page proves only what the Home saw at
that instant.

In 0.3 development, equivalent overlapping Team/Group membership-page GETs share
only their parsed acquisition through the common pending-read owner. Each caller
still admits its own Home/Account lifetime and expected recipient. Membership,
recipient and opaque cursor identity remain distinct; PATCHes never join, and
issued or settled writes separate later reads even when the write outcome is unknown.
No completed page is retained by this sharing owner.

This makes preparation process-local but resumable: an app exit or interruption loses
only in-memory progress. A later pass derives the remaining work again from canonical
access, Account readiness, and missing or invalid tuples. Missing tuples stay pending;
invalid or locally unopenable tuples reach repair UI instead of being treated as absent,
plaintext, or unauthorized.

Member detail keeps the two server exception buckets separate all the way to the copy:
repairable caller envelopes get repair guidance, while permanently non-transferable
released Account-secret Sessions get an explanation and no futile repair instruction. A
locally empty failure set never erases either. An `incomplete` pass is remaining work
with a retry, not an error; `recipient_changed` refreshes the canonical membership before
anything is retried. Choosing to include existing history at member or Group-member
addition continues at that member's detail, where the same operation starts once.

Authorized Sessions whose content is still locked stay visible. `isUserFacingSession`
keeps a row whose access projection names the viewer as a recipient even when its
encrypted metadata cannot be read, and list and detail share one owner for the locked
title: a safe cached title is kept, and only its absence falls back to the translated
`Encrypted session`. Owners remain fail-closed there, because hidden-system facts are
layout-1 owner-private keys and are genuinely unknown when the owner view is unavailable.
Every locked, readable or blocked decision (list row, detail surface, Session info, route
data) reads the content fact through one UI reader,
`encryptedContentAvailability.ts#readSessionContentAvailability`: a plain Session defaults
to readable, while an explicit settled owner-metadata-unavailable shell stays locked even
when its Session content is plain. An absent E2EE fact is *unsettled* — never readable and
never a settled block. The list, exact-Session and socket readers keep the same blocked
shell while owner metadata is unavailable. In 0.3 development, an authenticated owner
payload the App cannot interpret sets `update_required`. A failed open still reports
`encrypted_content_unavailable`. A later successful read restores the Session view.
The device-local warm cache keeps the row's `encryptionMode` and last settled availability
(enums only, beside the decrypted row metadata it already holds), so a cold reload shows an
own readable Session as readable; an unsettled row persists nothing, and hydration
re-derives the fact.
In 0.3 development source, a successfully opened display can also persist a compact
display proof: a nonsecret fingerprint of its Home, credential, Account-currentness,
Session-key, mode, layout and recipient admission, plus its actual opened metadata
revision. A fresh compact list row must match that admission before reusing the display.
Last-known display at an older revision remains visible while the batch reader obtains
the newer revision; its opened revision stays unchanged until that read succeeds.
An observed remote revision cannot promote retained owner metadata from an older
revision; any held owner-admission witness must agree. Entries without a matching
proof hydrate through the existing batch reader. The cache retains compact work and
activity presentation, not full metadata, Agent state, request addresses or owner
continuation authority. Its display proof never establishes full-Session readiness;
mutations and controls still demand the authoritative full snapshot.
Cold-display cache leaves follow the same compact projection: usage recovery
keeps display state and authentication-selection kind, not profile or connected
Account identifiers; fork context keeps only its admitted presentation fields.
Memory-only request identity and Agent target remain absent from persisted
display. A rendered consumer that needs these private full-document facts must
request them through the existing scoped readers rather than infer authority
from a display leaf.

In 0.3 development source, the Account Follow candidate cache stores its
complete display projection, membership and Changes cursor as one Home- and
Account-scoped record. On web this covered record uses the existing IndexedDB
records store so it can exceed the Web Storage quota. Ordinary prepaint
memberships still load synchronously, and native coverage uses encrypted MMKV.
The existing envelope keeps E2EE projections encrypted and permits plaintext
only when every row is plain. Credential removal and Account replacement retire
the record. A missing or unreadable record, a Changes gap, or a changed pruning
floor requires a complete candidate read before the client can save new coverage.
Plain Sessions and Plain Accounts require no recipient-key collection: it settles
`not_required` before any recipient key work and the editor renders no encryption row.
An unavailable Account-owned layout-1 envelope can still lock a plain Session's
owner view until a later successful open.

Development Usage Coach evidence uses these same Session owners. Selected
transcript reads require readable Session content and transcript access under
the captured Home/Account authority; each message is opened through
`readStoredSessionMessage`. Host request identities are scoped opaque digests,
not retained prompt text. MCP witnesses retain binding/catalog IDs, revisions,
counts and window sizes, not configuration, native names or tool arguments.
These events remain Session-protected and are not copied into plaintext
accounting. Unopened rows and incomplete pages never establish complete private
model-request coverage. Coach suppressions live in Account JSON KV at
`workspace:usage-coach:suppressions`; Settings holds only the deliberate
`disabledChecks` and `modelSuggestion` preferences. A suggested digest becomes an ordinary approval-gated Automation,
whose existing owner protects its stored recipe and schedule.

The ordinary Account-backed Follow runtime now observes, hydrates, re-admits, injects,
and acknowledges exact source updates through the canonical Session runtime. In current
development source, restricted Runner Follow also has one consumed scoped source-key
carrier: the qualified producer opens only the physical standalone Session DEK, the
server rechecks the exact Follow/source/destination/Runner/Machine authority, and the
restricted runtime keeps copied source material only in process-local zeroizing custody.
That path remains unreleased and not live-verified. The creator-authenticated scoped
Runner-Machine key binding it depends on is implemented and verified on both sides
(see [Machine metadata and daemon state](encryption-machines.md#machine-metadata--daemon-state)); the composed preparer-disconnect/
reconnect/revocation/cleanup journey is still required before activation can be
called complete. No loaded
Teams/Runner/native, cross-provider, or release validation is claimed complete here.

Board/System Records and Follow context reuse the Session encryption context and
ordinary Session DEK. First-class Home Discussions are being migrated to their own
resource DEK and grants, as described in [Home Discussions](encryption-sessions.md#home-discussions-development).
Retained encrypted legacy Discussion bytes remain unavailable without recipient envelopes;
they are preserved without a rekey path or Session-key fallback.
External API request/result encryption is different: it is Lane 05's whole-Action
transport contract, using [optional Account API-credential material](encryption-keys.md#optional-api-credential-content-material-development),
and does not create, return, or replace a Session envelope. The restricted Runner path
remains subject to the explicit unreleased and unverified boundary above.

Runner Connected Services remain development-only. Endpoint-native selections carry no
Account material. Account-backed and Team-resource selections are rejected before
activation and by the strict review manifest until Lane 10 supplies a scoped
Connected-Service broker producer. The runtime bootstrap rejects direct Connected
Account credential and configuration material; the creator never opens that material
for Runner delivery. The endpoint retains the ordinary purpose-scoped plugin capability
with no Account bindings. Built-in and external plugins use the same SDK authority;
this restriction concerns Account-secret custody, not plugin trust. Ordinary Session
and SDK Connected Account behavior is unchanged. The scoped broker integration and
loaded Runner journey remain unverified and are required before claiming support.
